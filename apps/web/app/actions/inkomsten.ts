"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@vtk/db";
import { requirePermission } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { getCashRegisterConfig } from "@/lib/kassas/server";
import { parseIncomeConfig } from "@/lib/inkomsten/config";
import { monthToDate, parseIncomeExport, parseMonth, type ClosestFormat } from "@/lib/inkomsten/parse";
import {
  assignUnassignedGroup,
  importIncomeExport,
  listClosedPeriods,
  loadImportMatchContext,
  lockedMonthTest,
  changeTransactions,
  rematchOpenTransactions,
  saveIncomeConfig,
  setPayoutCheck,
  type ImportSummary,
  type TransactionSelection,
} from "@/lib/inkomsten/server";
import { paramGetter, parseTransactionFilter } from "@/lib/inkomsten/transactionFilter";
import { deleteChannelLending, saveChannelLending, takeOverChannelLending } from "@/lib/inkomsten/lendingServer";
import { deleteTransfer, saveTransfer } from "@/lib/inkomsten/transferServer";
import { cutoffSetting, formatCutoff, parseBankStatement, recognisesBankStatement } from "@/lib/inkomsten/bank";
import { deleteBankStatement, importBankStatement, type BankImportSummary } from "@/lib/inkomsten/bankServer";
import { displayAccount } from "@/lib/inkomsten/labels";
import { formatEuro } from "@/lib/rekeningen/expenses";
import { decodeUpload } from "@/lib/csv";
import type { LendingDays } from "@/lib/inkomsten/lending";
import { CHANNEL_FROM_START } from "@/lib/inkomsten/overview";
import { acceptsAccountingCode } from "@/lib/accounting/codes";
import { accountingCodesFit } from "@/lib/accounting/server";

/** Foutcodes die /admin/inkomsten zelf vertaalt (`messages.ts`). */
export type IncomeErrorCode =
  | "NO_FILE"
  | "FILE_TOO_LARGE"
  | "TOO_MANY_FILES"
  | "EMPTY"
  | "UNKNOWN_FORMAT"
  | "BAD_ROW"
  | "NOT_FOUND"
  | "CODE_NOT_FOUND"
  | "REVENUE_CODE_REQUIRED"
  | "COST_CODE_REQUIRED"
  | "CODE_REQUIRED"
  | "CANNOT_REMEMBER"
  | "LOCKED"
  | "BAD_PERIOD"
  | "PERIOD_OVERLAP"
  | "BAD_DATE"
  | "LENDING_ORDER"
  | "LENDING_TOO_LONG"
  | "LENDING_OVERLAP"
  | "BAD_AMOUNT"
  | "MIXED_ACCOUNTS"
  | "ACCOUNT_REQUIRED"
  | "DEVICE_NOT_FOUND"
  | "PAYOUT_WITH_INVALID"
  | "BAD_CUTOFF"
  | "FILTER_CHANGED"
  | "NOTHING_SELECTED";

/** "1 transactie", "3 transacties". */
function transactions(count: number): string {
  return `${count} ${count === 1 ? "transactie" : "transacties"}`;
}

/** Een export van een kwartaal is een paar honderd kilobyte; dit laat ruim marge. */
const MAX_FILE_BYTES = 10 * 1024 * 1024;
/**
 * Europabank geeft een bestand per dag, dus een semester van één terminal is
 * al gauw honderd bestanden. Samen blijven ze onder de 50 MB die een server
 * action mag ontvangen (`bodySizeLimit` in next.config.ts).
 */
const MAX_FILES = 250;
const MAX_TOTAL_BYTES = 40 * 1024 * 1024;

function revalidate(): void {
  revalidatePath("/[locale]/admin/inkomsten", "layout");
}

async function readFiles(formData: FormData): Promise<Array<{ text: string; name: string }> | { error: IncomeErrorCode }> {
  const files = formData.getAll("file").filter((file): file is File => file instanceof File && file.size > 0);
  if (files.length === 0) return { error: "NO_FILE" };
  if (files.length > MAX_FILES) return { error: "TOO_MANY_FILES" };
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (files.some((file) => file.size > MAX_FILE_BYTES) || total > MAX_TOTAL_BYTES) return { error: "FILE_TOO_LARGE" };
  // Een bankafschrift kan in Windows-1252 komen; `file.text()` las dat als UTF-8.
  return Promise.all(files.map(async (file) => ({ text: decodeUpload(await file.arrayBuffer()), name: file.name })));
}

// -----------------------------------------------------------------------------
// Opladen
// -----------------------------------------------------------------------------

/** Wat opladen met één bestand zou doen, of waarom de site het niet kan lezen. */
export type ImportFilePreview =
  | { fileName: string; ok: true; kind: "income"; summary: ImportSummary }
  | { fileName: string; ok: true; kind: "bank"; bank: BankImportSummary }
  | { fileName: string; ok: false; code: IncomeErrorCode; detail?: string; closest?: ClosestFormat };

export type ImportPreviewState =
  | { status: "idle" }
  | { status: "preview"; files: ImportFilePreview[] }
  | { status: "error"; code: IncomeErrorCode; detail?: string };

/**
 * Lees de bestanden en zeg per bestand wat opladen zou doen, zonder iets te
 * bewaren. Wat een eerder bestand van dezelfde keuze al bevat, telt in een
 * volgend als al gekend, zoals bij het echte opladen na elkaar.
 */
export async function previewIncomeImportAction(formData: FormData): Promise<ImportPreviewState> {
  await requirePermission("income.manage");
  const files = await readFiles(formData);
  if ("error" in files) return { status: "error", code: files.error };
  const isBank = files.map((file) => recognisesBankStatement(file.text));
  const shared = isBank.every(Boolean) ? undefined : await loadImportMatchContext();
  const seen = new Set<string>();
  const results: ImportFilePreview[] = [];
  for (const [index, file] of files.entries()) {
    // Een bankafschrift eerst: geen export heeft de kolommen van KBC.
    if (isBank[index]) {
      const bank = await importBankStatement(file.text, file.name, { dryRun: true, userId: null, seen });
      results.push(bank.ok ? { fileName: file.name, ok: true, kind: "bank", bank: bank.summary } : { fileName: file.name, ok: false, code: bank.error, detail: bank.detail });
      continue;
    }
    const outcome = await importIncomeExport(file.text, file.name, { dryRun: true, userId: null, seen, shared });
    results.push(
      outcome.ok
        ? { fileName: file.name, ok: true, kind: "income", summary: outcome.summary }
        : { fileName: file.name, ok: false, code: outcome.error, detail: outcome.detail, closest: outcome.closest },
    );
  }
  return { status: "preview", files: results };
}

/**
 * De gekozen bestanden opladen, na elkaar, elk als eigen import (zodat er één
 * apart weg kan). Eerst worden ze allemaal gelezen: één onleesbaar bestand
 * houdt de hele keuze tegen, in plaats van de helft op te laden.
 */
export async function importIncomeAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("income.manage");
  const files = await readFiles(formData);
  if ("error" in files) return saveError(files.error);
  const isBank = files.map((file) => recognisesBankStatement(file.text));
  for (const [index, file] of files.entries()) {
    const parsed = isBank[index] ? parseBankStatement(file.text, file.name) : parseIncomeExport(file.text);
    if (!parsed.ok) return saveError(parsed.error, parsed.detail);
  }

  const shared = isBank.every(Boolean) ? undefined : await loadImportMatchContext();
  let created = 0;
  let duplicates = 0;
  let updated = 0;
  let open = 0;
  let bankFiles = 0;
  let savedStatements = 0;
  let bankLines = 0;
  let bankUpdated = 0;
  for (const [index, file] of files.entries()) {
    if (isBank[index]) {
      const bank = await importBankStatement(file.text, file.name, { dryRun: false, userId: session.user.id });
      if (!bank.ok) return saveError(bank.error, bank.detail);
      const backfillOnly = bank.statementId === null && bank.summary.updated > 0;
      const updatedText = `${bank.summary.updated} ${bank.summary.updated === 1 ? "Payconiq-regel" : "Payconiq-regels"} aangevuld met transactiedag`;
      await logAudit({
        action: backfillOnly ? "update" : "import",
        entity: "incomeBankStatement",
        entityId: bank.statementId ?? undefined,
        target: `${displayAccount(bank.summary.account)} · ${bank.summary.coveredFrom} tot ${bank.summary.coveredTo}`,
        summary: backfillOnly
          ? updatedText
          : `${bank.summary.providerLines} regels van providers${bank.summary.updated > 0 ? `, ${updatedText}` : ""}, ${bank.summary.lineCount - bank.summary.providerLines} andere niet bewaard`,
      });
      bankFiles += 1;
      if (bank.statementId) savedStatements += 1;
      bankLines += bank.summary.created;
      bankUpdated += bank.summary.updated;
      continue;
    }
    const outcome = await importIncomeExport(file.text, file.name, { dryRun: false, userId: session.user.id, shared });
    if (!outcome.ok) return saveError(outcome.error, outcome.detail);
    const { summary } = outcome;
    await logAudit({
      action: "import",
      entity: "incomeImport",
      entityId: outcome.importId ?? undefined,
      target: summary.fileName,
      summary: `${summary.created} nieuw, ${summary.duplicates} al gekend, ${summary.rules.OPEN} na te kijken`,
    });
    created += summary.created;
    duplicates += summary.duplicates;
    updated += summary.updated;
    open += summary.rules.OPEN;
  }
  revalidate();
  const parts: string[] = [];
  if (bankFiles < files.length) parts.push(`${transactions(created)} nieuw`);
  if (duplicates) parts.push(`${duplicates} al gekend`);
  if (updated) parts.push(`${updated} nu uitbetaald`);
  if (open) parts.push(`${open} na te kijken`);
  if (bankFiles) {
    const label = bankFiles === 1 ? "1 bankafschrift" : `${bankFiles} bankafschriften`;
    const updatedPart = `${bankUpdated} ${bankUpdated === 1 ? "Payconiq-regel" : "Payconiq-regels"} aangevuld met transactiedag`;
    if (savedStatements === 0 && bankUpdated > 0) {
      parts.push(`${label} (${updatedPart})`);
    } else if (bankUpdated > 0) {
      parts.push(`${label} met ${bankLines} nieuwe ${bankLines === 1 ? "regel" : "regels"} van providers en ${updatedPart}`);
    } else {
      parts.push(`${label} met ${bankLines} nieuwe ${bankLines === 1 ? "regel" : "regels"} van providers`);
    }
  }
  return saveOk(`Geüpload${files.length > 1 ? ` (${files.length} bestanden)` : ""}: ${parts.join(", ")}.`);
}

/**
 * Een bankafschrift wegdoen, met zijn regels van providers. Mag ook in een
 * afgesloten periode: het verandert geen transactie, code of maand.
 */
export async function deleteBankStatementAction(formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const outcome = await deleteBankStatement(String(formData.get("id") ?? ""));
  if (!outcome.ok) return saveError("NOT_FOUND");
  await logAudit({
    action: "delete",
    entity: "incomeBankStatement",
    target: `${displayAccount(outcome.account)} · ${outcome.coveredFrom} tot ${outcome.coveredTo}`,
    summary: `${outcome.lines} regels van providers weg`,
  });
  revalidate();
  return saveOk();
}

/** Een import wegdoen, met alles wat ze aanmaakte. Niet in een afgesloten periode. */
export async function deleteIncomeImportAction(formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const id = String(formData.get("id") ?? "");
  const found = await prisma.incomeImport.findUnique({ where: { id }, select: { id: true, fileName: true, createdCount: true } });
  if (!found) return saveError("NOT_FOUND");

  const isLocked = lockedMonthTest(await listClosedPeriods());
  const months = await prisma.incomeTransaction.findMany({
    where: { importId: id, periodMonth: { not: null } },
    distinct: ["periodMonth"],
    select: { periodMonth: true },
  });
  if (months.some((row) => isLocked(row.periodMonth!.toISOString().slice(0, 7)))) return saveError("LOCKED");

  await prisma.incomeImport.delete({ where: { id } });
  await logAudit({
    action: "delete",
    entity: "incomeImport",
    entityId: id,
    target: found.fileName,
    summary: `${found.createdCount} transacties weg`,
  });
  revalidate();
  return saveOk();
}

// -----------------------------------------------------------------------------
// Na te kijken
// -----------------------------------------------------------------------------

export async function assignIncomeGroupAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("income.manage");
  const key = String(formData.get("key") ?? "");
  const exclude = formData.get("intent") === "exclude";
  const accountingCodeId = String(formData.get("accountingCodeId") ?? "");
  const remember = formData.get("remember") === "on";
  if (!exclude && !accountingCodeId) return saveError("CODE_REQUIRED");
  // Alles in de online inkomsten is een inkomst: nooit een kostencode.
  if (!exclude && !(await accountingCodesFit([accountingCodeId], "revenue"))) return saveError("REVENUE_CODE_REQUIRED");

  const outcome = await assignUnassignedGroup(
    key,
    exclude ? { exclude: true } : { accountingCodeId, remember },
    session.user.id,
  );
  if (!outcome.ok) return saveError(outcome.error);

  await logAudit({
    action: "update",
    entity: "incomeTransaction",
    target: key.split("|").map(decodeURIComponent).slice(2).filter(Boolean).join(" · ") || key,
    summary: exclude
      ? `${transactions(outcome.count)}: telt niet mee`
      : `${transactions(outcome.count)} toegewezen${remember ? ", tekst onthouden" : ""}`,
  });
  revalidate();
  return saveOk(
    exclude
      ? `${transactions(outcome.count)}: telt niet mee.`
      : `${transactions(outcome.count)} toegewezen${remember ? "; de tekst is onthouden" : ""}.`,
  );
}

// -----------------------------------------------------------------------------
// Uitleningen van een toestel
// -----------------------------------------------------------------------------

/** "16 tot en met 23 september 2026", of "op 16 september 2026" voor één dag. */
function lendingDaysText(days: LendingDays): string {
  const day = (ymd: string, withYear: boolean) =>
    new Date(`${ymd}T12:00:00Z`).toLocaleDateString("nl-BE", {
      day: "numeric",
      month: "long",
      ...(withYear ? { year: "numeric" as const } : {}),
      timeZone: "UTC",
    });
  if (days.from === days.to) return `op ${day(days.from, true)}`;
  return `${day(days.from, days.from.slice(0, 4) !== days.to.slice(0, 4))} tot en met ${day(days.to, true)}`;
}

/**
 * Een uitlening bewaren (`id` leeg: een nieuwe). Daarna koppelt de site
 * opnieuw; wat met de hand gezet werd, blijft.
 */
export async function saveIncomeLendingAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("income.manage");
  const accountingCodeId = String(formData.get("accountingCodeId") ?? "");
  if (!accountingCodeId) return saveError("CODE_REQUIRED");
  if (!(await accountingCodesFit([accountingCodeId], "revenue"))) return saveError("REVENUE_CODE_REQUIRED");
  const outcome = await saveChannelLending(
    {
      id: String(formData.get("id") ?? "") || null,
      channelId: String(formData.get("channelId") ?? ""),
      fromDay: String(formData.get("fromDay") ?? ""),
      toDay: String(formData.get("toDay") ?? ""),
      accountingCodeId,
    },
    session.user.id,
  );
  if (!outcome.ok) return saveError(outcome.error);

  const days = lendingDaysText(outcome.days);
  const code = `${outcome.code.code} ${outcome.code.name}`;
  await logAudit({
    action: outcome.created ? "create" : "update",
    entity: "incomeChannelLending",
    target: `${outcome.channel} · ${outcome.days.from} tot ${outcome.days.to}`,
    summary: `${code}; ${transactions(outcome.count)}${outcome.manualKept ? `, ${outcome.manualKept} met de hand blijven` : ""}`,
  });
  revalidate();
  const kept = outcome.manualKept
    ? ` ${outcome.manualKept} die met de hand een code ${outcome.manualKept === 1 ? "kreeg, blijft zoals ze is" : "kregen, blijven zoals ze zijn"}; met dezelfde code neem je ze over in de uitlening (klik erop in de lijst).`
    : "";
  const done = outcome.created ? "Uitlening bewaard" : "Uitlening aangepast";
  return saveOk(
    outcome.count === 0
      ? `${done}: van ${outcome.channel} ${days} is nog niets geüpload dat de regels aan de uitlening geven; wat later binnenkomt, krijgt ${code}.${kept}`
      : `${done}: ${transactions(outcome.count)} van ${outcome.channel} ${days} ${outcome.count === 1 ? "krijgt" : "krijgen"} ${code}.${kept}`,
  );
}

/** Een uitlening verwijderen; haar transacties gaan terug naar de koppelregels. */
export async function deleteIncomeLendingAction(formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const outcome = await deleteChannelLending(String(formData.get("id") ?? ""));
  if (!outcome.ok) return saveError(outcome.error);
  await logAudit({
    action: "delete",
    entity: "incomeChannelLending",
    target: `${outcome.channel} · ${outcome.days.from} tot ${outcome.days.to}`,
    summary: `${transactions(outcome.count)} terug naar de koppelregels`,
  });
  revalidate();
  return saveOk(
    `Uitlening verwijderd; ${transactions(outcome.count)} ${outcome.count === 1 ? "gaat" : "gaan"} terug naar de koppelregels.`,
  );
}

/**
 * Wat op de dagen van een uitlening met de hand dezelfde code kreeg, in de
 * uitlening zetten. De code verandert niet, dus geen enkel totaal.
 */
export async function takeOverIncomeLendingAction(formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const outcome = await takeOverChannelLending(String(formData.get("id") ?? ""));
  if (!outcome.ok) return saveError(outcome.error);
  await logAudit({
    action: "update",
    entity: "incomeChannelLending",
    target: `${outcome.channel} · ${outcome.days.from} tot ${outcome.days.to}`,
    summary: `${transactions(outcome.count)} overgenomen van met de hand${outcome.kept ? `, ${outcome.kept} blijven met de hand` : ""}`,
  });
  revalidate();
  const kept = outcome.kept ? ` ${outcome.kept} ${outcome.kept === 1 ? "blijft" : "blijven"} met de hand.` : "";
  return saveOk(`${transactions(outcome.count)} overgenomen in de uitlening van ${outcome.channel}; de code bleef dezelfde.${kept}`);
}

// -----------------------------------------------------------------------------
// Overschrijvingen met de hand
// -----------------------------------------------------------------------------

/** "16 september 2026" */
function longDay(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("nl-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Een overschrijving bewaren (`id` leeg: een nieuwe). */
export async function saveIncomeTransferAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("income.manage");
  const accountingCodeId = String(formData.get("accountingCodeId") ?? "");
  if (!accountingCodeId) return saveError("CODE_REQUIRED");
  if (!(await accountingCodesFit([accountingCodeId], "revenue"))) return saveError("REVENUE_CODE_REQUIRED");
  const outcome = await saveTransfer(
    {
      id: String(formData.get("id") ?? "") || null,
      day: String(formData.get("day") ?? ""),
      amount: String(formData.get("amount") ?? ""),
      bankAccount: String(formData.get("bankAccount") ?? ""),
      description: String(formData.get("description") ?? ""),
      accountingCodeId,
    },
    session.user.id,
  );
  if (!outcome.ok) return saveError(outcome.error);
  const amount = formatEuro(outcome.amountCents);
  await logAudit({
    action: outcome.created ? "create" : "update",
    entity: "incomeTransfer",
    target: `${outcome.bankAccount} · ${outcome.day}`,
    summary: `${amount} op ${outcome.code.code} ${outcome.code.name}`,
  });
  revalidate();
  return saveOk(
    `${outcome.created ? "Overschrijving toegevoegd" : "Overschrijving aangepast"}: ${amount} op ${outcome.bankAccount}, ${longDay(outcome.day)}, onder ${outcome.code.code} ${outcome.code.name}.`,
  );
}

/** Een overschrijving verwijderen; ze verdwijnt uit het overzicht van haar maand. */
export async function deleteIncomeTransferAction(formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const outcome = await deleteTransfer(String(formData.get("id") ?? ""));
  if (!outcome.ok) return saveError(outcome.error);
  await logAudit({
    action: "delete",
    entity: "incomeTransfer",
    target: `${outcome.bankAccount} · ${outcome.day}`,
    summary: formatEuro(outcome.amountCents),
  });
  revalidate();
  return saveOk(`Overschrijving van ${formatEuro(outcome.amountCents)} op ${longDay(outcome.day)} verwijderd.`);
}

/** Meer dan een pagina aanvinken kan niet; "alles wat aan de filter voldoet" gaat via `scope=filter`. */
const MAX_SELECTED = 1000;

/**
 * Transacties uit de lijst met de hand een code geven, laten wegvallen
 * (`intent=exclude`) of teruggeven aan de koppelregels (`intent=reset`): de
 * aangevinkte (`id`, herhaald), of met `scope=filter` alles wat aan de filter
 * voldoet (`filter`, de query van de pagina, en `expected`, hoeveel het scherm
 * er telde).
 */
export async function changeIncomeTransactionsAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("income.manage");
  const intent = String(formData.get("intent") ?? "");
  const accountingCodeId = String(formData.get("accountingCodeId") ?? "");
  if (intent !== "exclude" && intent !== "reset" && !accountingCodeId) return saveError("CODE_REQUIRED");
  if (intent !== "exclude" && intent !== "reset" && !(await accountingCodesFit([accountingCodeId], "revenue"))) {
    return saveError("REVENUE_CODE_REQUIRED");
  }

  const query = String(formData.get("filter") ?? "");
  let selection: TransactionSelection;
  if (formData.get("scope") === "filter") {
    const expected = Number(formData.get("expected"));
    if (!Number.isInteger(expected) || expected <= 0) return saveError("FILTER_CHANGED");
    selection = { filter: parseTransactionFilter(paramGetter(new URLSearchParams(query))), expected };
  } else {
    selection = { ids: [...new Set(formData.getAll("id").map(String))].slice(0, MAX_SELECTED) };
  }

  const outcome = await changeTransactions(
    selection,
    intent === "reset" ? { reset: true } : intent === "exclude" ? { exclude: true } : { accountingCodeId },
    session.user.id,
  );
  if (!outcome.ok) return saveError(outcome.error);

  const what =
    intent === "reset"
      ? `${transactions(outcome.count)} terug naar de koppelregels`
      : outcome.code
        ? `${transactions(outcome.count)} toegewezen aan ${outcome.code.code} ${outcome.code.name}`
        : `${transactions(outcome.count)}: telt niet mee`;
  await logAudit({
    action: "update",
    entity: "incomeTransaction",
    ...("ids" in selection && selection.ids.length === 1 ? { entityId: selection.ids[0] } : {}),
    target: "ids" in selection ? (selection.ids.length === 1 ? selection.ids[0] : transactions(selection.ids.length)) : `filter ${query || "(alles)"}`,
    summary: `${what}, met de hand`,
  });
  revalidate();

  const notes: string[] = [];
  if (outcome.notManual > 0) {
    notes.push(
      outcome.notManual === 1
        ? "1 stond niet met de hand en volgde de regels al."
        : `${outcome.notManual} stonden niet met de hand en volgden de regels al.`,
    );
  }
  if (outcome.unlinked > 0) {
    notes.push(
      outcome.unlinked === 1
        ? "Bij 1 is de koppeling met een kassa of een betaling van de site losgemaakt."
        : `Bij ${outcome.unlinked} is de koppeling met een kassa of een betaling van de site losgemaakt.`,
    );
  }
  if (outcome.locked > 0) {
    notes.push(
      outcome.locked === 1
        ? "1 valt in een afgesloten maand en bleef zoals ze was."
        : `${outcome.locked} vallen in een afgesloten maand en bleven zoals ze waren.`,
    );
  }
  if (intent === "reset" && outcome.count === 0) return saveOk(["Niets stond met de hand; de koppelregels gelden al.", ...notes.slice(1)].join(" "));
  return saveOk([`${what}.`, ...notes].join(" "));
}

export async function rematchIncomeAction(): Promise<SaveState> {
  await requirePermission("income.manage");
  const changed = await rematchOpenTransactions();
  revalidate();
  return saveOk(changed ? `${changed} koppelingen bijgewerkt.` : "Alles stond al juist.");
}

// -----------------------------------------------------------------------------
// Mollie-uitbetalingen afvinken
// -----------------------------------------------------------------------------

/** Een uitbetaling afvinken tegen het uittreksel, of het vinkje weghalen. */
export async function setPayoutCheckAction(formData: FormData): Promise<SaveState> {
  const session = await requirePermission("income.manage");
  const reference = String(formData.get("reference") ?? "").trim();
  const checked = formData.get("checked") === "1";
  const result = await setPayoutCheck(reference, checked, session.user.id);
  if (result !== "OK") return saveError(result);
  await logAudit({
    action: "update",
    entity: "incomePayout",
    target: reference,
    summary: checked ? "afgevinkt tegen het uittreksel" : "vinkje weggehaald",
  });
  revalidate();
  return saveOk();
}

// -----------------------------------------------------------------------------
// Periodes
// -----------------------------------------------------------------------------

export async function closeIncomePeriodAction(formData: FormData): Promise<SaveState> {
  const session = await requirePermission("income.manage");
  const from = parseMonth(String(formData.get("from") ?? ""));
  const to = parseMonth(String(formData.get("to") ?? ""));
  if (!from || !to || from > to) return saveError("BAD_PERIOD");
  const overlaps = (await listClosedPeriods()).some((period) => period.from <= to && from <= period.to);
  if (overlaps) return saveError("PERIOD_OVERLAP");

  await prisma.incomePeriod.create({
    data: { fromMonth: monthToDate(from), toMonth: monthToDate(to), closedById: session.user.id },
  });
  await logAudit({ action: "create", entity: "incomePeriod", target: `${from} tot ${to}`, summary: "afgesloten" });
  revalidate();
  return saveOk();
}

export async function reopenIncomePeriodAction(formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const id = String(formData.get("id") ?? "");
  const period = await prisma.incomePeriod.findUnique({ where: { id }, select: { fromMonth: true, toMonth: true } });
  if (!period) return saveError("NOT_FOUND");
  await prisma.incomePeriod.delete({ where: { id } });
  await logAudit({
    action: "delete",
    entity: "incomePeriod",
    target: `${period.fromMonth.toISOString().slice(0, 7)} tot ${period.toMonth.toISOString().slice(0, 7)}`,
    summary: "heropend",
  });
  revalidate();
  return saveOk();
}

// -----------------------------------------------------------------------------
// Instellingen
// -----------------------------------------------------------------------------

export async function saveIncomeSettingsAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const raw = String(formData.get("feeAccountingCodeId") ?? "");
  if (raw) {
    const code = await prisma.accountingCode.findUnique({ where: { id: raw }, select: { code: true } });
    if (!code) return saveError("CODE_NOT_FOUND");
    // De kosten van Mollie, SumUp en Europabank: een kostencode.
    if (!acceptsAccountingCode("cost", code.code)) return saveError("COST_CODE_REQUIRED");
  }
  // Door de parser, zodat enkel bekende bronnen met kosten overblijven.
  const config = parseIncomeConfig({
    feeAccountingCodeId: raw || null,
    separateFeeSources: formData.getAll("separateFeeSources").map(String),
  });
  await saveIncomeConfig(config);
  await logAudit({
    action: "update",
    entity: "incomeSettings",
    target: "Kosten",
    summary: [
      raw ? "kostencode gekozen" : "geen kostencode",
      config.separateFeeSources.length
        ? `aparte factuur: ${config.separateFeeSources.join(", ")}`
        : "geen kosten met een aparte factuur",
    ].join("; "),
  });
  revalidate();
  return saveOk();
}

/**
 * Slaat de basisinstellingen van een kanaal in één keer op: de bankrekening,
 * de standaardcode (indien geen Mollie), het gekoppelde kassatoestel en de
 * optionele eigen naam. Zo hoeft Beheer niet vier losse formulieren per kanaal
 * op te slaan.
 */
export async function saveIncomeChannelAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const id = String(formData.get("id") ?? "");
  const label = String(formData.get("label") ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  const hasBankAccount = formData.has("bankAccount");
  const bankAccount = String(formData.get("bankAccount") ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const hasCode = formData.has("accountingCodeId");
  const codeId = String(formData.get("accountingCodeId") ?? "") || null;
  const deviceRaw = String(formData.get("device") ?? "");
  const hasPayoutWith = formData.has("payoutWithId");
  const payoutWithId = String(formData.get("payoutWithId") ?? "") || null;
  const hasCutoff = formData.has("payoutCutoff");
  const cutoffRaw = String(formData.get("payoutCutoff") ?? "").trim();

  // Het kanaal van een overschrijving heeft een vaste rekening: dat past enkel Overschrijvingen aan.
  const channel = await prisma.incomeChannel.findUnique({
    where: { id, source: { not: "TRANSFER" } },
    include: {
      accounts: { orderBy: { from: "asc" } },
      codes: { orderBy: { from: "asc" } },
    },
  });
  if (!channel) return saveError("NOT_FOUND");

  // Samen uitbetaald met (enkel SumUp): een kanaal wijst naar een kanaal dat zelf
  // naar geen ander wijst, en een kanaal waar andere naar wijzen, wijst nergens
  // naar. Zo blijft elke groep één kanaal met de andere eraan, zonder ketens.
  // Loskoppelen mag altijd. De echte controle gebeurt in de transactie hieronder.
  const editingPayoutWith = hasPayoutWith && channel.source === "SUMUP" && payoutWithId !== channel.payoutWithId;
  if (editingPayoutWith && payoutWithId === id) return saveError("PAYOUT_WITH_INVALID");

  // Zodra een kanaal meerdere rekeningen of standaardcodes per startdatum heeft,
  // wijzigt enkel de gedateerde lijst eronder die regels (anders overschrijft
  // dit formulier stil de oudste regel).
  const editingAccount = hasBankAccount && channel.accounts.length <= 1;
  const editingCode = hasCode && channel.source !== "MOLLIE" && channel.codes.length <= 1;

  if (editingAccount && !bankAccount) return saveError("ACCOUNT_REQUIRED");

  // Het sluitingsuur bestaat enkel bij Payconiq; leeg en 00:00 zijn de standaard van Payconiq.
  const editingCutoff = hasCutoff && channel.source === "PAYCONIQ";
  const cutoffValue = editingCutoff ? cutoffSetting(cutoffRaw) : null;
  if (cutoffValue === "BAD") return saveError("BAD_CUTOFF");
  const cutoff = cutoffValue;

  let code: { code: string; name: string } | null = null;
  if (editingCode && codeId) {
    code = await prisma.accountingCode.findUnique({ where: { id: codeId }, select: { code: true, name: true } });
    if (!code) return saveError("CODE_NOT_FOUND");
    if (!acceptsAccountingCode("revenue", code.code)) return saveError("REVENUE_CODE_REQUIRED");
  }

  let cashMethod: "BANCONTACT" | "PAYCONIQ" | null = null;
  let cashTerminal: string | null = null;
  if (deviceRaw && channel.source !== "MOLLIE") {
    const separator = deviceRaw.indexOf("|");
    const method = deviceRaw.slice(0, separator);
    const terminal = deviceRaw.slice(separator + 1);
    const config = await getCashRegisterConfig();
    const unchanged = method === channel.cashMethod && terminal === channel.cashTerminal;
    const fits =
      channel.source === "PAYCONIQ"
        ? method === "PAYCONIQ" && config.payconiqAccounts.includes(terminal)
        : (channel.source === "SUMUP" || channel.source === "EUROPABANK") &&
          method === "BANCONTACT" &&
          config.bancontactTerminals.includes(terminal);
    if (separator < 0 || !(fits || unchanged)) return saveError("DEVICE_NOT_FOUND");
    cashMethod = method === "BANCONTACT" ? "BANCONTACT" : "PAYCONIQ";
    cashTerminal = terminal;
  }

  const startFrom = new Date(`${CHANNEL_FROM_START}T00:00:00Z`);
  const accountFrom = channel.accounts[0]?.from ?? startFrom;

  const saved = await prisma.$transaction(async (tx) => {
    let payoutWith: { label: string | null; identifier: string } | null = null;
    if (editingPayoutWith && payoutWithId) {
      // Beide kanalen vergrendelen en dan pas lezen: wie tegelijk A naar B en
      // B naar A zet, maakte anders een lus, omdat elk de oude stand zag. Wie
      // een kanaal laat wijzen, vergrendelt ook het kanaal waar het naar wijst,
      // dus ook de telling hieronder staat stil tot de commit. In een vaste
      // volgorde, anders wachten twee zulke opslagen op elkaar.
      const locked = await tx.$queryRaw<
        Array<{ id: string; source: string; payoutWithId: string | null; label: string | null; identifier: string }>
      >`
        SELECT "id", "source"::text AS "source", "payoutWithId", "label", "identifier"
        FROM "IncomeChannel"
        WHERE "id" IN (${id}, ${payoutWithId})
        ORDER BY "id"
        FOR UPDATE`;
      const target = locked.find((row) => row.id === payoutWithId);
      const dependents = await tx.incomeChannel.count({ where: { payoutWithId: id } });
      if (!target || target.source !== "SUMUP" || target.payoutWithId || dependents > 0) return null;
      payoutWith = target;
    }
    await tx.incomeChannel.update({
      where: { id },
      data: {
        label: label || null,
        ...(channel.source !== "MOLLIE" ? { cashMethod, cashTerminal } : {}),
        ...(editingPayoutWith ? { payoutWithId } : {}),
        ...(editingCutoff ? { payoutCutoffMinutes: cutoff } : {}),
      },
    });
    if (editingAccount) {
      await tx.incomeChannelAccount.upsert({
        where: { channelId_from: { channelId: id, from: accountFrom } },
        create: { channelId: id, from: accountFrom, bankAccount },
        update: { bankAccount },
      });
    }
    if (editingCode) {
      const codeFrom = channel.codes[0]?.from ?? startFrom;
      if (codeId) {
        await tx.incomeChannelCode.upsert({
          where: { channelId_from: { channelId: id, from: codeFrom } },
          create: { channelId: id, from: codeFrom, accountingCodeId: codeId },
          update: { accountingCodeId: codeId },
        });
      } else if (channel.codes.length === 1) {
        await tx.incomeChannelCode.delete({
          where: { channelId_from: { channelId: id, from: channel.codes[0].from } },
        });
      }
    }
    return { payoutWith };
  });
  if (!saved) return saveError("PAYOUT_WITH_INVALID");
  const { payoutWith } = saved;

  const deviceChanged =
    channel.source !== "MOLLIE" && (cashMethod !== channel.cashMethod || cashTerminal !== channel.cashTerminal);
  const existingFirstCodeId = channel.codes[0]?.accountingCodeId ?? null;
  const codeChanged =
    editingCode &&
    (codeId ? existingFirstCodeId !== codeId || channel.codes.length === 0 : channel.codes.length === 1);

  const changed = deviceChanged || codeChanged ? await rematchOpenTransactions({ channelId: id }) : 0;
  const summaryParts = [
    editingAccount ? `rekening ${bankAccount}` : null,
    editingCode ? (code ? `standaardcode ${code.code} ${code.name}` : "geen standaardcode") : null,
    cashTerminal ? `toestel ${cashMethod === "BANCONTACT" ? "Bancontact" : "Payconiq"} ${cashTerminal}` : null,
    editingPayoutWith ? (payoutWith ? `samen uitbetaald met ${payoutWith.label || payoutWith.identifier}` : "eigen uitbetaling") : null,
    editingCutoff && cutoff !== channel.payoutCutoffMinutes
      ? cutoff === null
        ? "sluitingsuur standaard"
        : `sluitingsuur ${formatCutoff(cutoff)} UTC`
      : null,
  ].filter(Boolean);
  await logAudit({
    action: "update",
    entity: "incomeChannel",
    entityId: id,
    target: label || channel.identifier,
    summary: summaryParts.join(", ") || (label ? `naam ${label}` : "eigen naam gewist"),
  });
  revalidate();
  if (deviceChanged) revalidatePath("/[locale]/admin/kassas", "layout");
  return saveOk(changed ? `Opgeslagen; ${transactions(changed)} opnieuw gekoppeld.` : undefined);
}

/**
 * De dag waarop een rekening of standaardcode ingaat, als "2026-09-30". Leeg is
 * vanaf het begin: zo geldt de eerste rekening ook voor wat al opgeladen werd.
 */
function channelFrom(raw: string): string | null {
  if (!raw) return CHANNEL_FROM_START;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(Date.parse(`${raw}T00:00:00Z`)) ? raw : null;
}

const fromText = (day: string) => (day === CHANNEL_FROM_START ? "het begin" : day);

/**
 * Vanaf welke dag een kanaal welke standaardcode heeft (de SumUp van Theokot
 * onder de code van Theokot). Zonder code heeft het kanaal vanaf die dag geen,
 * en staat zo'n betaling bij Na te kijken: zo gebruikte de cursusdienst in
 * september de SumUp van Theokot. De koppelregels lopen daarna opnieuw, buiten
 * de afgesloten periodes.
 */
export async function addIncomeChannelCodeAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const channelId = String(formData.get("channelId") ?? "");
  const fromRaw = channelFrom(String(formData.get("from") ?? "").trim());
  const codeId = String(formData.get("accountingCodeId") ?? "") || null;
  if (!fromRaw) return saveError("BAD_DATE");
  const channel = await prisma.incomeChannel.findUnique({
    where: { id: channelId, source: { not: "TRANSFER" } },
    select: { identifier: true },
  });
  if (!channel) return saveError("NOT_FOUND");
  let code: { code: string; name: string } | null = null;
  if (codeId) {
    code = await prisma.accountingCode.findUnique({ where: { id: codeId }, select: { code: true, name: true } });
    if (!code) return saveError("CODE_NOT_FOUND");
    if (!acceptsAccountingCode("revenue", code.code)) return saveError("REVENUE_CODE_REQUIRED");
  }

  const from = new Date(`${fromRaw}T00:00:00Z`);
  await prisma.incomeChannelCode.upsert({
    where: { channelId_from: { channelId, from } },
    create: { channelId, from, accountingCodeId: codeId },
    update: { accountingCodeId: codeId },
  });
  const changed = await rematchOpenTransactions({ channelId });
  await logAudit({
    action: "update",
    entity: "incomeChannel",
    entityId: channelId,
    target: channel.identifier,
    summary: code ? `standaardcode ${code.code} ${code.name} vanaf ${fromText(fromRaw)}` : `geen standaardcode vanaf ${fromText(fromRaw)}`,
  });
  revalidate();
  return saveOk(changed ? `Toegevoegd; ${transactions(changed)} opnieuw gekoppeld.` : undefined);
}

/** Een standaardcode weghalen: vanaf die dag geldt weer de regel ervoor, of geen. */
export async function deleteIncomeChannelCodeAction(formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const channelId = String(formData.get("channelId") ?? "");
  const fromRaw = String(formData.get("from") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromRaw)) return saveError("BAD_DATE");
  const deleted = await prisma.incomeChannelCode.deleteMany({
    where: { channelId, from: new Date(`${fromRaw}T00:00:00Z`) },
  });
  if (deleted.count === 0) return saveError("NOT_FOUND");
  const changed = await rematchOpenTransactions({ channelId });
  await logAudit({ action: "update", entity: "incomeChannel", entityId: channelId, target: channelId, summary: `standaardcode vanaf ${fromText(fromRaw)} weg` });
  revalidate();
  return saveOk(changed ? `Verwijderd; ${transactions(changed)} opnieuw gekoppeld.` : undefined);
}

/** Vanaf welke dag een kanaal op welke rekening stort. */
export async function addIncomeChannelAccountAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const channelId = String(formData.get("channelId") ?? "");
  const fromRaw = channelFrom(String(formData.get("from") ?? "").trim());
  const bankAccount = String(formData.get("bankAccount") ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (!bankAccount) return saveError("ACCOUNT_REQUIRED");
  if (!fromRaw) return saveError("BAD_DATE");
  const channel = await prisma.incomeChannel.findUnique({
    where: { id: channelId, source: { not: "TRANSFER" } },
    select: { identifier: true },
  });
  if (!channel) return saveError("NOT_FOUND");

  const from = new Date(`${fromRaw}T00:00:00Z`);
  await prisma.incomeChannelAccount.upsert({
    where: { channelId_from: { channelId, from } },
    create: { channelId, from, bankAccount },
    update: { bankAccount },
  });
  await logAudit({
    action: "update",
    entity: "incomeChannel",
    entityId: channelId,
    target: channel.identifier,
    summary: `stort vanaf ${fromText(fromRaw)} op ${bankAccount}`,
  });
  revalidate();
  return saveOk();
}

export async function deleteIncomeChannelAccountAction(formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const channelId = String(formData.get("channelId") ?? "");
  const fromRaw = String(formData.get("from") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromRaw)) return saveError("BAD_DATE");
  const deleted = await prisma.incomeChannelAccount.deleteMany({
    where: { channelId, from: new Date(`${fromRaw}T00:00:00Z`) },
  });
  if (deleted.count === 0) return saveError("NOT_FOUND");
  await logAudit({ action: "update", entity: "incomeChannel", entityId: channelId, target: channelId, summary: `rekening vanaf ${fromText(fromRaw)} weg` });
  revalidate();
  return saveOk();
}

/** Een onthouden tekst vergeten: wat ze koppelde, staat daarna weer bij Na te kijken. */
export async function deleteIncomeNameRuleAction(formData: FormData): Promise<SaveState> {
  await requirePermission("income.manage");
  const id = String(formData.get("id") ?? "");
  const rule = await prisma.incomeNameRule.findUnique({ where: { id }, select: { text: true, source: true } });
  if (!rule) return saveError("NOT_FOUND");
  await prisma.incomeNameRule.delete({ where: { id } });
  await rematchOpenTransactions({ source: rule.source });
  await logAudit({ action: "delete", entity: "incomeNameRule", entityId: id, target: rule.text });
  revalidate();
  return saveOk();
}
