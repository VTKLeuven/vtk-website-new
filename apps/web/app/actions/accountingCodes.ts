"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";
import { requirePermission } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { rematchOpenTransactions } from "@/lib/inkomsten/server";
import {
  chooseCodeSheet,
  planAccountingCodeImport,
  type CodeImportPlan,
  type CodeSheetOption,
} from "@/lib/accounting/import";
import { readCodeSheets } from "@/lib/accounting/importFile";
import {
  accountingCodeKind,
  accountingCodeLabel,
  MAX_ACCOUNTING_NAME,
  parseMainCode,
  parseSubSuffix,
  subCode,
  subSuffix,
} from "@/lib/accounting/codes";

/** Foutcodes die /admin/boekhoudcodes zelf vertaalt. */
export type AccountingCodeErrorCode =
  | "NAME_REQUIRED"
  | "INVALID_CODE"
  | "INVALID_SUBCODE"
  | "INVALID_PARENT"
  | "CODE_EXISTS"
  | "NOT_FOUND"
  | "STALE_LIST"
  | "KIND_CHANGE"
  | "NO_FILE"
  | "FILE_TOO_LARGE"
  | "EMPTY"
  | "COLUMNS"
  | "UNREADABLE"
  | "SHEET_TOO_LARGE"
  | "FILE_ERRORS";

function revalidate(): void {
  for (const prefix of ["", "/en"]) {
    revalidatePath(`${prefix}/admin/boekhoudcodes`);
    // De keuzelijsten die de codes tonen.
    revalidatePath(`${prefix}/admin/tickets`, "layout");
    revalidatePath(`${prefix}/admin/leden`);
    revalidatePath(`${prefix}/admin/kassas`, "layout");
  }
}

/**
 * Een code erbij, of een code die een ander nummer of een andere naam kreeg:
 * de online inkomsten koppelen meteen opnieuw. Een code in de tekst van een
 * betaling ("706200 62005") wordt zo herkend zonder dat Beheer bij Na te
 * kijken op "Opnieuw koppelen" moet drukken, en een hernoemde code geeft haar
 * nieuwe naam door. Wat met de hand toegewezen werd en wat in een afgesloten
 * periode valt, blijft.
 */
async function rematchIncome(): Promise<void> {
  await rematchOpenTransactions();
  revalidatePath("/admin/inkomsten", "layout");
  revalidatePath("/en/admin/inkomsten", "layout");
}

function nameValue(formData: FormData): string {
  return String(formData.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_ACCOUNTING_NAME);
}

/** Een botsing op de unieke code is een verwachte invoerfout, geen serverfout. */
function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

type Tx = Prisma.TransactionClient;

/**
 * Zet `id` op de plaats waar ze volgens haar code hoort, tussen de codes met
 * dezelfde hoofdrekening (`parentId`), en nummert die opnieuw. "Volgens haar
 * code" is een gok: de penning kan de lijst intussen anders gesleept hebben.
 * Daarom vóór de eerste code die groter is, en niet achteraan; een nieuwe
 * 700105 belandt zo naast 700101 en niet onder 760000.
 *
 * Enkel tussen codes van dezelfde soort (opbrengst, kost, overig): het scherm
 * toont elke soort apart, en een nieuwe 610050 hoort na 610010, niet vóór de
 * eerste opbrengst omdat "700000" groter is.
 */
async function placeByCode(tx: Tx, id: string, code: string, parentId: string | null): Promise<void> {
  const siblings = await tx.accountingCode.findMany({
    where: { parentId, id: { not: id } },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    select: { id: true, code: true },
  });
  const kind = accountingCodeKind(code);
  const sameKind = siblings.filter((sibling) => accountingCodeKind(sibling.code) === kind);
  const larger = sameKind.find((sibling) => sibling.code.localeCompare(code) > 0);
  const ids = siblings.map((sibling) => sibling.id);
  const at = larger
    ? ids.indexOf(larger.id)
    : sameKind.length > 0
      ? ids.indexOf(sameKind[sameKind.length - 1].id) + 1
      : ids.length;
  ids.splice(at, 0, id);
  await renumber(tx, ids);
}

/** `sortOrder` volgens de volgorde van `ids`, enkel waar ze verandert. */
async function renumber(tx: Tx, ids: readonly string[]): Promise<void> {
  const current = await tx.accountingCode.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, sortOrder: true },
  });
  const orderById = new Map(current.map((row) => [row.id, row.sortOrder]));
  for (let index = 0; index < ids.length; index += 1) {
    if (orderById.get(ids[index]) === index) continue;
    await tx.accountingCode.update({ where: { id: ids[index] }, data: { sortOrder: index } });
  }
}

/**
 * Een nieuwe hoofdrekening (zes cijfers) of subcode (vijf cijfers achter een
 * hoofdrekening). Een subcode onder een subcode bestaat niet in het
 * rekeningstelsel, dus de hoofdrekening moet zelf een hoofdrekening zijn.
 */
export async function createAccountingCodeAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requirePermission("accounting.manage");

  const name = nameValue(formData);
  if (!name) return saveError("NAME_REQUIRED" satisfies AccountingCodeErrorCode);
  const parentId = String(formData.get("parentId") ?? "").trim() || null;
  const rawCode = String(formData.get("code") ?? "");

  let code: string;
  if (parentId) {
    const parent = await prisma.accountingCode.findUnique({
      where: { id: parentId },
      select: { code: true, parentId: true },
    });
    if (!parent || parent.parentId) return saveError("INVALID_PARENT" satisfies AccountingCodeErrorCode);
    const suffix = parseSubSuffix(rawCode, parent.code);
    if (!suffix) return saveError("INVALID_SUBCODE" satisfies AccountingCodeErrorCode);
    code = subCode(parent.code, suffix);
  } else {
    const main = parseMainCode(rawCode);
    if (!main) return saveError("INVALID_CODE" satisfies AccountingCodeErrorCode);
    code = main;
  }

  let created: { id: string };
  try {
    created = await prisma.$transaction(async (tx) => {
      const row = await tx.accountingCode.create({
        data: { code, name, parentId },
        select: { id: true },
      });
      await placeByCode(tx, row.id, code, parentId);
      return row;
    });
  } catch (error) {
    if (isUniqueViolation(error)) return saveError("CODE_EXISTS" satisfies AccountingCodeErrorCode);
    throw error;
  }

  await logAudit({
    action: "create",
    entity: "accountingCode",
    entityId: created.id,
    target: accountingCodeLabel({ code, name }),
    summary: parentId ? "subcode toegevoegd" : "hoofdrekening toegevoegd",
  });
  await rematchIncome();
  revalidate();
  return saveOk();
}

/**
 * Naam en code aanpassen, en bij een subcode eventueel de hoofdrekening.
 * Verandert de code van een hoofdrekening, dan verhuizen haar subcodes mee:
 * hun code is de hoofdrekening plus hun eigen vijf cijfers. Verhuist een
 * subcode naar een andere hoofdrekening, dan komt ze daar op haar plaats
 * volgens code; slepen kan ze daarna verder schikken.
 *
 * Wat al verkocht is, verandert niet mee. Een bestelling bewaart de code en de
 * naam zoals ze in haar betaalinfo stonden, en een event dat deze code gekozen
 * heeft, gebruikt de nieuwe vanaf de volgende bestelling.
 */
export async function updateAccountingCodeAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requirePermission("accounting.manage");

  const id = String(formData.get("id") ?? "");
  const name = nameValue(formData);
  if (!name) return saveError("NAME_REQUIRED" satisfies AccountingCodeErrorCode);
  const current = await prisma.accountingCode.findUnique({
    where: { id },
    include: {
      parent: { select: { code: true } },
      children: { select: { id: true, code: true } },
    },
  });
  if (!current) return saveError("NOT_FOUND" satisfies AccountingCodeErrorCode);

  const rawCode = String(formData.get("code") ?? "");
  let code: string;
  let parentId = current.parentId;
  if (current.parentId) {
    // Een subcode blijft een subcode; enkel de hoofdrekening mag wisselen.
    const requestedParentId = String(formData.get("parentId") ?? "").trim() || current.parentId;
    const parent =
      requestedParentId === current.parentId
        ? current.parent
        : await prisma.accountingCode.findFirst({
            where: { id: requestedParentId, parentId: null },
            select: { code: true },
          });
    if (!parent) return saveError("INVALID_PARENT" satisfies AccountingCodeErrorCode);
    const suffix = parseSubSuffix(rawCode, parent.code);
    if (!suffix) return saveError("INVALID_SUBCODE" satisfies AccountingCodeErrorCode);
    code = subCode(parent.code, suffix);
    parentId = requestedParentId;
  } else {
    const main = parseMainCode(rawCode);
    if (!main) return saveError("INVALID_CODE" satisfies AccountingCodeErrorCode);
    code = main;
  }
  const moved = parentId !== current.parentId;
  // Een opbrengst wordt nooit een kost of omgekeerd: elke ticketverkoop, kassa
  // en regel in het kasboek die haar of een van haar subcodes koos, zou stil
  // van soort veranderen. Ook niet door een subcode onder een hoofdrekening
  // van de andere soort te zetten. Zie docs/design-decisions.md.
  if (accountingCodeKind(code) !== accountingCodeKind(current.code)) {
    return saveError("KIND_CHANGE" satisfies AccountingCodeErrorCode);
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.accountingCode.update({ where: { id }, data: { code, name, parentId } });
      if (code !== current.code) {
        for (const child of current.children) {
          await tx.accountingCode.update({
            where: { id: child.id },
            data: { code: subCode(code, subSuffix(child.code)) },
          });
        }
      }
      if (moved) await placeByCode(tx, id, code, parentId);
    });
  } catch (error) {
    if (isUniqueViolation(error)) return saveError("CODE_EXISTS" satisfies AccountingCodeErrorCode);
    throw error;
  }

  const changes = [
    code !== current.code ? `code ${current.code} -> ${code}` : null,
    code !== current.code && current.children.length > 0
      ? `${current.children.length} subcode(s) mee hernummerd`
      : null,
    name !== current.name ? `naam "${current.name}" -> "${name}"` : null,
  ].filter(Boolean);
  await logAudit({
    action: "update",
    entity: "accountingCode",
    entityId: id,
    target: accountingCodeLabel({ code, name }),
    summary: changes.length > 0 ? changes.join(", ") : "niets gewijzigd",
  });
  if (changes.length > 0) await rematchIncome();
  revalidate();
  return saveOk();
}

/**
 * De volgorde na het slepen: `ids` zijn alle hoofdrekeningen (`parentId` leeg)
 * of alle subcodes van één hoofdrekening, in hun nieuwe volgorde.
 *
 * Een subcode die in een andere hoofdrekening neergezet wordt, verhuist mee en
 * krijgt de code van die hoofdrekening ervoor; het scherm vraagt dat eerst te
 * bevestigen. Een hoofdrekening wordt door slepen nooit een subcode, en
 * omgekeerd: dat zou haar code van lengte doen veranderen.
 */
export async function reorderAccountingCodesAction(input: {
  parentId: string | null;
  ids: string[];
}): Promise<SaveState> {
  await requirePermission("accounting.manage");

  const ids = [...new Set(input.ids)];
  const parent = input.parentId
    ? await prisma.accountingCode.findFirst({
        where: { id: input.parentId, parentId: null },
        select: { id: true, code: true },
      })
    : null;
  if (input.parentId && !parent) return saveError("INVALID_PARENT" satisfies AccountingCodeErrorCode);

  const rows = await prisma.accountingCode.findMany({
    where: { id: { in: ids } },
    select: { id: true, code: true, name: true, parentId: true },
  });
  if (rows.length !== ids.length) return saveError("NOT_FOUND" satisfies AccountingCodeErrorCode);
  if (rows.some((row) => (row.parentId === null) !== (parent === null))) {
    return saveError("INVALID_PARENT" satisfies AccountingCodeErrorCode);
  }
  // Wie de lijst onvolledig doorstuurt (een tweede tabblad met een oudere
  // lijst), zou de rest achteraan laten staan; dan liever opnieuw laden.
  const siblings = await prisma.accountingCode.count({ where: { parentId: parent?.id ?? null } });
  const arriving = rows.filter((row) => row.parentId !== (parent?.id ?? null));
  if (siblings + arriving.length !== ids.length) {
    return saveError("STALE_LIST" satisfies AccountingCodeErrorCode);
  }
  // Een subcode verhuist enkel naar een hoofdrekening van haar eigen soort.
  if (parent && arriving.some((row) => accountingCodeKind(row.code) !== accountingCodeKind(parent.code))) {
    return saveError("KIND_CHANGE" satisfies AccountingCodeErrorCode);
  }

  try {
    await prisma.$transaction(async (tx) => {
      for (const row of arriving) {
        await tx.accountingCode.update({
          where: { id: row.id },
          data: { parentId: parent!.id, code: subCode(parent!.code, subSuffix(row.code)) },
        });
      }
      await renumber(tx, ids);
    });
  } catch (error) {
    if (isUniqueViolation(error)) return saveError("CODE_EXISTS" satisfies AccountingCodeErrorCode);
    throw error;
  }

  for (const row of arriving) {
    const code = subCode(parent!.code, subSuffix(row.code));
    await logAudit({
      action: "update",
      entity: "accountingCode",
      entityId: row.id,
      target: accountingCodeLabel({ code, name: row.name }),
      summary: `verhuisd naar ${parent!.code}: code ${row.code} -> ${code}`,
    });
  }
  // Enkel een verhuisde subcode krijgt een ander nummer; slepen alleen verandert niets.
  if (arriving.length > 0) await rematchIncome();
  revalidate();
  return saveOk();
}

/**
 * Een code weghalen, met haar subcodes. Ticketverkopen die haar gekozen
 * hadden, staan daarna zonder code tot iemand een nieuwe kiest; verkochte
 * tickets houden de code waaronder ze betaald zijn.
 */
export async function deleteAccountingCodeAction(formData: FormData): Promise<SaveState> {
  await requirePermission("accounting.manage");

  const id = String(formData.get("id") ?? "");
  const current = await prisma.accountingCode.findUnique({
    where: { id },
    select: { code: true, name: true, _count: { select: { children: true } } },
  });
  if (!current) return saveError("NOT_FOUND" satisfies AccountingCodeErrorCode);

  await prisma.accountingCode.delete({ where: { id } });

  await logAudit({
    action: "delete",
    entity: "accountingCode",
    entityId: id,
    target: accountingCodeLabel(current),
    summary:
      current._count.children > 0
        ? `met ${current._count.children} subcode(s)`
        : null,
  });
  revalidate();
  return saveOk();
}

// -----------------------------------------------------------------------------
// Opladen als CSV of rekenblad
// -----------------------------------------------------------------------------

const MAX_CODES_FILE_BYTES = 1024 * 1024;

export type AccountingCodesPreviewState =
  | { status: "idle" }
  | {
      status: "preview";
      plan: CodeImportPlan;
      fileName: string;
      /** Het gelezen tabblad van een rekenblad; null bij een CSV. */
      sheet: string | null;
      /** Elk tabblad met codes, wanneer er meer dan één is: dan valt er te kiezen. */
      sheets: CodeSheetOption[];
    }
  | { status: "error"; code: AccountingCodeErrorCode };

type CodesPlan = { plan: CodeImportPlan; fileName: string; sheet: string | null; sheets: CodeSheetOption[] };

async function readCodesPlan(formData: FormData): Promise<CodesPlan | { error: AccountingCodeErrorCode }> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "NO_FILE" };
  if (file.size > MAX_CODES_FILE_BYTES) return { error: "FILE_TOO_LARGE" };
  const read = readCodeSheets(Buffer.from(await file.arrayBuffer()), file.name);
  if (!read.ok) return { error: read.error };
  const wanted = String(formData.get("sheet") ?? "").trim() || null;
  const chosen = chooseCodeSheet(read.sheets, wanted);
  if (!chosen.ok) return { error: chosen.error };
  const existing = await prisma.accountingCode.findMany({ select: { id: true, code: true, name: true, parentId: true } });
  // Een CSV heeft één tabel, en die heet zoals het bestand: geen tabblad om te noemen.
  const workbook = read.sheets.length > 1 || read.sheets[0]?.name !== file.name;
  return {
    plan: planAccountingCodeImport(chosen.file, existing),
    fileName: file.name,
    sheet: workbook ? chosen.sheet : null,
    sheets: chosen.options.length > 1 ? chosen.options : [],
  };
}

/** Lees het bestand en zeg wat opladen zou doen, zonder iets te bewaren. */
export async function previewAccountingCodesImportAction(formData: FormData): Promise<AccountingCodesPreviewState> {
  await requirePermission("accounting.manage");
  const result = await readCodesPlan(formData);
  if ("error" in result) return { status: "error", code: result.error };
  return { status: "preview", ...result };
}

/**
 * De lijst opladen: nieuwe codes erbij, namen bijgewerkt, en de volgorde van het
 * bestand. Een code die niet in het bestand staat, blijft: verwijderen is een
 * aparte, bevestigde stap, want ticketverkopen en bestellingen hangen eraan. Met
 * een fout in het bestand laadt de site niets op.
 */
export async function importAccountingCodesAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("accounting.manage");
  const result = await readCodesPlan(formData);
  if ("error" in result) return saveError(result.error);
  const { plan, fileName, sheet } = result;
  if (plan.errors.length > 0) {
    const first = plan.errors[0];
    const at = first.cell ? `cel ${first.cell}` : `regel ${first.line}`;
    return saveError("FILE_ERRORS", `Niets opgeladen: ${at}: ${first.message}${plan.errors.length > 1 ? ` (en nog ${plan.errors.length - 1})` : ""}.`);
  }

  await prisma.$transaction(async (tx) => {
    const ids = new Map(
      (await tx.accountingCode.findMany({ select: { id: true, code: true } })).map((code) => [code.code, code.id]),
    );
    // Zonder volledige lijst komt een nieuwe code achteraan bij haar hoofdrekening (of onderaan de hoofdrekeningen).
    const last = new Map<string | null, number>();
    for (const row of await tx.accountingCode.findMany({ select: { parentId: true, sortOrder: true } })) {
      last.set(row.parentId, Math.max(last.get(row.parentId) ?? -1, row.sortOrder));
    }
    for (const code of plan.create) {
      const parentId = code.parentCode ? (ids.get(code.parentCode) ?? null) : null;
      const sortOrder = (last.get(parentId) ?? -1) + 1;
      last.set(parentId, sortOrder);
      const created = await tx.accountingCode.create({
        data: { code: code.code, name: code.name, parentId, sortOrder },
        select: { id: true },
      });
      ids.set(code.code, created.id);
    }
    for (const code of plan.rename) {
      await tx.accountingCode.update({ where: { code: code.code }, data: { name: code.to } });
    }
    // Een volledige lijst bepaalt de volgorde: hoofdrekeningen onderling, subcodes per hoofdrekening.
    const position = new Map<string, number>();
    for (const code of plan.reorder ? plan.order : []) {
      const parent = code.includes(" ") ? code.split(" ")[0] : "";
      const index = position.get(parent) ?? 0;
      position.set(parent, index + 1);
      await tx.accountingCode.update({ where: { code }, data: { sortOrder: index } });
    }
  });

  await logAudit({
    action: "import",
    entity: "accountingCode",
    target: sheet ? `${fileName} (${sheet})` : fileName,
    summary: `${plan.create.length} nieuw, ${plan.rename.length} hernoemd, ${plan.unchanged} ongewijzigd`,
  });
  if (plan.create.length + plan.rename.length > 0) await rematchIncome();
  revalidate();
  const missing = plan.missing.length;
  const kept = missing === 0 ? "" : missing === 1 ? " 1 code staat niet in het bestand en blijft staan." : ` ${missing} codes staan niet in het bestand en blijven staan.`;
  return saveOk(`Opgeladen: ${plan.create.length} nieuw, ${plan.rename.length} hernoemd.${kept}`);
}
