"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@vtk/db";
import { deleteObject } from "@vtk/storage";
import { describeChanges, logAudit } from "@/lib/audit";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { brusselsToday, requireCashRegisterAccess } from "@/lib/kassas/server";
import { parseAmountInput, PERMANENT_POST_CODES } from "@/lib/kassas/kassa";
import {
  cashBookKindLabel,
  isCashBookKind,
  MAX_OPENING_CENTS,
  cashBookCodeAccepts,
  needsAccountingCode,
  needsInvoice,
  parseDay,
  parseFirstPiece,
  type CashBookConfig,
} from "@/lib/kassas/cashBook";
import { CASH_BOOK_CONFIG_KEY } from "@/lib/kassas/cashBookServer";
import { raisePieceCounter, writeCashBookEntry, type CashBookEntryFields } from "@/lib/kassas/cashBookEntries";
import { readAccountingCodeField } from "@/lib/accounting/server";
import { acceptsAccountingCode } from "@/lib/accounting/codes";
import {
  formatEuro,
  parseAmountToCents,
  parseDateInput,
  RECEIPT_PREFIX,
} from "@/lib/rekeningen/expenses";
import { bookYearOf, formatBookYear } from "@/lib/bookYear";

/**
 * Het kasboek van Beheer: stortingen, afhalingen, aankopen met cash en
 * ontvangsten van cash, en de instellingen ervan (startdag, beginsaldo, de code
 * van elke vaste kassa). Enkel voor wie de kassa's beheert. Zie
 * docs/design-decisions.md, "Het kasboek van Beheer" en "Kassa's in het kasboek".
 */

const PATHS = ["/admin/kassas/kasboek", "/en/admin/kassas/kasboek"];

function revalidateCashBook(id?: string) {
  for (const path of PATHS) {
    revalidatePath(path);
    if (id) revalidatePath(`${path}/${id}`);
  }
}

function text(formData: FormData, name: string, max = 200): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

async function requireManager() {
  const access = await requireCashRegisterAccess();
  if (!access.canManage) throw new Error("FORBIDDEN");
  return access;
}

/** Een nieuwe regel, of een bestaande aanpassen (`id`). */
export async function saveCashBookEntryAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const access = await requireManager();
  const id = text(formData, "id", 40) || null;

  const kind = text(formData, "kind", 20);
  if (!isCashBookKind(kind)) return saveError("INVALID_INPUT");

  const date = parseDateInput(text(formData, "date", 10));
  if (!date) return saveError("BAD_DATE");
  if (date.getTime() > brusselsToday().getTime()) return saveError("FUTURE_DATE");

  const amountCents = parseAmountToCents(text(formData, "amount", 20));
  if (amountCents === null || amountCents <= 0) return saveError("BAD_AMOUNT");

  const description = text(formData, "description", 200);
  if (!description) return saveError("MISSING_DESCRIPTION");
  const note = text(formData, "note", 2000) || null;
  // Een aankoop of ontvangst krijgt altijd een code; een afhaling of storting
  // nooit, ook niet als het formulier er nog een meestuurde (Dopl WEBSITE-102).
  const code = needsAccountingCode(kind) ? await readAccountingCodeField(formData, cashBookCodeAccepts(kind)) : null;
  if (code === "missing") return saveError("CODE_NOT_FOUND");
  // Een aankoop op een opbrengstcode (van voor de kostencodes er waren) moet
  // eerst een kostencode krijgen: zo gaat ze naar de boekhouders.
  if (code === "wrong-kind") return saveError("COST_CODE_REQUIRED");
  if (needsAccountingCode(kind) && !code) return saveError("MISSING_CODE");

  // Voor de controles hieronder (de factuur); bij het bewaren wordt de regel
  // in de transactie opnieuw gelezen, onder een lock.
  const existing = id ? await prisma.cashBookEntry.findUnique({ where: { id } }) : null;
  if (id && !existing) return saveError("NOT_FOUND");

  // De factuur: een nieuwe key van onze eigen uploadroute, of leeg = laat
  // staan wat er hing. Enkel een key onder `bonnetjes/`, zoals bij de
  // rekeningen: een ander pad zou een willekeurig object aan de regel hangen.
  const newKey = text(formData, "receiptKey", 200);
  if (newKey && !newKey.startsWith(RECEIPT_PREFIX)) return saveError("MISSING_INVOICE");
  const replaceInvoice = Boolean(newKey) && newKey !== existing?.invoiceKey;
  const invoice = replaceInvoice
    ? {
        invoiceKey: newKey,
        invoiceName: text(formData, "receiptName", 200) || "factuur",
        invoiceMime: text(formData, "receiptMime", 100) || "application/octet-stream",
        invoiceSize: Math.max(0, Math.round(Number(text(formData, "receiptSize", 20)) || 0)),
      }
    : {};
  const hasInvoice = replaceInvoice || Boolean(existing?.invoiceKey);
  if (needsInvoice(kind) && !hasInvoice) return saveError(kind === "RECEIPT" ? "MISSING_PROOF" : "MISSING_INVOICE");

  const data: CashBookEntryFields = {
    kind,
    date,
    bookYear: bookYearOf(date),
    amountCents,
    description,
    note,
    accountingCodeId: code?.id ?? null,
    ...invoice,
  };

  // Enkel een regel met een upload krijgt een stuknummer, en dat ligt vast
  // zodra ze er een heeft; een nieuw nummer komt uit de teller van het
  // boekjaar, die nooit daalt. De regel wordt in de transactie zelf opnieuw
  // gelezen (zie `lib/kassas/cashBookEntries.ts`).
  const written = await writeCashBookEntry({ id, data, createdById: access.session.user.id });
  if (!written) return saveError("NOT_FOUND");
  const { before, saved } = written;

  if (replaceInvoice && before?.invoiceKey && before.invoiceKey !== newKey) {
    // Pas na een geslaagde update: faalt die, dan hangt de regel nog aan de oude.
    await deleteObject(before.invoiceKey).catch((error) =>
      console.error("[kasboek] oude factuur niet verwijderd", error),
    );
  }

  // Een regel die van boekjaar verandert of haar eerste upload krijgt, krijgt
  // een nieuw stuknummer: dat hoort in het logboek, want het oude kan al bij
  // de boekhouders liggen.
  const renumbered =
    before && before.pieceNumber !== saved.pieceNumber
      ? before.pieceNumber === null
        ? `krijgt stuk ${saved.pieceNumber} (${formatBookYear(saved.bookYear)})`
        : `stuk ${before.pieceNumber} (${formatBookYear(before.bookYear)}) wordt ${
            saved.pieceNumber === null ? "geen stuk" : `stuk ${saved.pieceNumber}`
          } (${formatBookYear(saved.bookYear)})`
      : null;
  const changes = before
    ? describeChanges(before, data, {
        kind: "soort",
        date: "datum",
        amountCents: "bedrag",
        description: "omschrijving",
        note: "opmerking",
        accountingCodeId: "boekhoudcode",
        invoiceKey: "factuur",
      })
    : null;
  await logAudit({
    action: before ? "update" : "create",
    entity: "cashBookEntry",
    entityId: saved.id,
    target: `${cashBookKindLabel(kind, true)} · ${description}`,
    summary: before
      ? [changes, renumbered].filter(Boolean).join("; ") || null
      : `${formatEuro(amountCents)}${saved.pieceNumber === null ? "" : `, stuk ${saved.pieceNumber}`}${code ? `, ${code.label}` : ""}`,
  });

  revalidateCashBook(saved.id);
  return saveOk();
}

/** Verwijdert de regel én haar factuur uit de opslag. */
export async function deleteCashBookEntryAction(formData: FormData): Promise<SaveState> {
  await requireManager();
  const id = text(formData, "id", 40);
  const existing = await prisma.cashBookEntry.findUnique({ where: { id } });
  if (!existing) return saveError("NOT_FOUND");

  // Tegelijk door iemand anders verwijderd: geen fout, gewoon niet meer daar.
  const { count } = await prisma.cashBookEntry.deleteMany({ where: { id } });
  if (count === 0) return saveError("NOT_FOUND");
  if (existing.invoiceKey) {
    await deleteObject(existing.invoiceKey).catch((error) =>
      console.error("[kasboek] factuur niet verwijderd", error),
    );
  }

  await logAudit({
    action: "delete",
    entity: "cashBookEntry",
    entityId: id,
    target: `${cashBookKindLabel(existing.kind, true)} · ${existing.description}`,
    // Het nummer komt niet terug: het logboek zegt welk er wegviel.
    summary: `${formatEuro(existing.amountCents)}${
      existing.pieceNumber === null ? "" : `, stuk ${existing.pieceNumber}`
    } (${formatBookYear(existing.bookYear)})`,
  });

  revalidateCashBook();
  // De pagina van de regel bestaat niet meer: terug naar het jaar waarin ze stond.
  // Buiten elke try/catch, want `redirect()` werkt met een throw.
  const base = formData.get("locale") === "en" ? "/en" : "";
  redirect(`${base}/admin/kassas/kasboek?jaar=${existing.bookYear}`);
}

// -----------------------------------------------------------------------------
// Instellingen van het kasboek
// -----------------------------------------------------------------------------

/**
 * Waar het kasboek van de site begint (een dag en het saldo op die dag) en de
 * boekhoudcode van elke vaste kassa. Een eigen instelling (`cashBook.config`),
 * los van `cashRegisters.config`: dat formulier schrijft zijn hele waarde
 * opnieuw en zou deze velden anders wissen.
 */
/** Het eerste stuknummer ligt onder wat de teller al uitgaf: rolt de instellingen terug. */
class FirstPieceTooLow extends Error {}

export async function saveCashBookSettingsAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireManager();

  const rawStart = text(formData, "startDate", 10);
  const start = rawStart ? parseDay(rawStart) : null;
  if (rawStart && !start) return saveError("BAD_DATE");
  const opening = parseAmountInput(text(formData, "opening", 20));
  if (opening === undefined || (opening ?? 0) > MAX_OPENING_CENTS) return saveError("BAD_OPENING");
  // Een beginsaldo zonder startdag zegt niet waar het begint.
  if (!start && opening) return saveError("OPENING_WITHOUT_START");
  // Zoals een regel: het kasboek kan niet beginnen op een dag die nog moet komen.
  if (start && start.getTime() > brusselsToday().getTime()) return saveError("FUTURE_START");
  const firstPiece = parseFirstPiece(text(formData, "firstPiece", 10));
  if (firstPiece === undefined) return saveError("BAD_FIRST_PIECE");
  // Het eerste stuknummer hoort bij het boekjaar van de startdag.
  if (!start && firstPiece) return saveError("FIRST_PIECE_WITHOUT_START");

  // De code per vaste kassa, enkel voor de posten die er een hebben.
  const posts = await prisma.group.findMany({
    where: { code: { in: [...PERMANENT_POST_CODES] } },
    select: { id: true },
  });
  const chosen = posts.flatMap((post) => {
    const codeId = text(formData, `permanentCode_${post.id}`, 60);
    return codeId ? [[post.id, codeId] as const] : [];
  });
  const found = chosen.length
    ? await prisma.accountingCode.findMany({
        where: { id: { in: chosen.map(([, codeId]) => codeId) } },
        select: { id: true, code: true },
      })
    : [];
  if (found.length !== new Set(chosen.map(([, codeId]) => codeId)).size) return saveError("CODE_NOT_FOUND");
  // Wat een vaste kassa opbrengt, is een opbrengst.
  if (found.some((row) => !acceptsAccountingCode("revenue", row.code))) return saveError("REVENUE_CODE_REQUIRED");

  const value: CashBookConfig = {
    startDate: start ? rawStart : null,
    openingCents: opening ?? 0,
    permanentCodes: Object.fromEntries(chosen),
  };
  // Het eerste stuknummer wordt niet bewaard: het is een eenmalige opdracht
  // aan de teller van het boekjaar van de startdag. Bleef het in de
  // instellingen staan, dan zette een latere startdag in een ander jaar dat
  // jaar ongemerkt op hetzelfde nummer, en dat kan niet meer terug.
  const firstPieceYear = start && firstPiece ? bookYearOf(start) : null;
  const raised = await prisma.$transaction(async (tx) => {
    await tx.setting.upsert({
      where: { key: CASH_BOOK_CONFIG_KEY },
      create: { key: CASH_BOOK_CONFIG_KEY, value },
      update: { value },
    });
    if (firstPieceYear === null || !firstPiece) return true;
    const ok = await raisePieceCounter(tx, firstPieceYear, firstPiece);
    // Dat nummer is al uitgegeven: niets bewaren, ook de rest niet, en het zeggen.
    if (!ok) throw new FirstPieceTooLow();
    return ok;
  }).catch((error: unknown) => {
    if (error instanceof FirstPieceTooLow) return false;
    throw error;
  });
  if (!raised) return saveError("FIRST_PIECE_TOO_LOW");

  await logAudit({
    action: "update",
    entity: "cashRegisterSettings",
    target: "Kasboek",
    summary: start
      ? `start ${rawStart}, beginsaldo ${formatEuro(value.openingCents)}${
          firstPieceYear !== null ? `, volgende stuk in ${formatBookYear(firstPieceYear)} is ${firstPiece}` : ""
        }`
      : "geen startdag",
  });
  revalidateCashBook();
  revalidatePath("/admin/kassas/instellingen");
  revalidatePath("/en/admin/kassas/instellingen");
  return saveOk();
}
