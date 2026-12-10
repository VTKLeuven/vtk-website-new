import { NextResponse } from "next/server";
import writeXlsxFile from "write-excel-file/node";
import { authErrorResponse } from "@/lib/session";
import { contentDisposition } from "@/lib/contentDisposition";
import { requireCashRegisterAccess } from "@/lib/kassas/server";
import { cashBookPostChoices, loadCashBook } from "@/lib/kassas/cashBookServer";
import { cashBookMonths, ledger, MAX_EXPORT_MONTHS, monthStart, parseDay, parseMonthKey } from "@/lib/kassas/cashBook";
import { codeFilter, dayKey, filterCashBookLines, postFilter, type CashBookFilter } from "@/lib/kassas/cashBookFilter";
import {
  CASH_BOOK_SHEET_STYLE,
  cashBookFileLabel,
  cashBookSelectionWorkbook,
  cashBookWorkbook,
} from "@/lib/kassas/cashBookWorkbook";
import { listAccountingCodes } from "@/lib/accounting/server";
import { accountingCodeLabel } from "@/lib/accounting/codes";

export const runtime = "nodejs";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Het kasboek van Beheer als Excel. Twee vormen:
 *
 * - `?van=2026-10&tot=2026-12` (maanden): een tabblad per maand, met Totaal Kas
 *   en het saldo. Dit stuurt Beheer elk kwartaal naar de boekhouders.
 * - `?van=2026-09-01&tot=2026-12-31` (dagen), met `&code=` en `&post=` zoals op
 *   het scherm: de selectie op één tabblad, zonder saldo (Dopl WEBSITE-107; zie
 *   `cashBookSelectionWorkbook`). De periode mag over boekjaren heen lopen.
 *
 * Enkel voor wie de kassa's beheert, net als het kasboek zelf.
 */
export async function GET(request: Request) {
  try {
    const access = await requireCashRegisterAccess();
    if (!access.canManage) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  } catch (error) {
    return authErrorResponse(error);
  }

  const url = new URL(request.url);
  const fromDay = parseDay(url.searchParams.get("van"));
  const toDay = parseDay(url.searchParams.get("tot"));
  if (fromDay && toDay) {
    return selection(url, fromDay, toDay);
  }

  const from = parseMonthKey(url.searchParams.get("van"));
  const to = parseMonthKey(url.searchParams.get("tot"));
  if (!from || !to) return NextResponse.json({ error: "BAD_PERIOD" }, { status: 400 });
  const count = (to.year - from.year) * 12 + to.month - from.month + 1;
  if (count < 1 || count > MAX_EXPORT_MONTHS) return NextResponse.json({ error: "BAD_PERIOD" }, { status: 400 });

  // Tot en met de laatste dag van `tot`.
  const after = monthStart(to.month === 12 ? { year: to.year + 1, month: 1 } : { year: to.year, month: to.month + 1 });
  const until = new Date(after.getTime() - 86_400_000);
  const { lines, start } = await loadCashBook({ until, locale: "nl" });
  const months = cashBookMonths(lines, start, from, to);
  // Heel de periode ligt voor de startdag van het kasboek: daar zegt de site niets over.
  if (months.length === 0) return NextResponse.json({ error: "BEFORE_START" }, { status: 404 });

  const file = await writeXlsxFile(cashBookWorkbook(months), {
    fontFamily: CASH_BOOK_SHEET_STYLE.fontFamily,
    fontSize: CASH_BOOK_SHEET_STYLE.fontSize,
  }).toBuffer();

  return new NextResponse(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX,
      "Content-Disposition": contentDisposition("attachment", `Kasboek ${cashBookFileLabel(from, to)}.xlsx`),
      "Cache-Control": "no-store",
    },
  });
}

/** "1-9-2026", zoals de datums in het rekenblad. */
function sheetDay(date: Date): string {
  return `${date.getUTCDate()}-${date.getUTCMonth() + 1}-${date.getUTCFullYear()}`;
}

/** De selectie van het scherm, op één tabblad: dezelfde filter, dezelfde regels. */
async function selection(url: URL, first: Date, last: Date) {
  const [from, to] = first.getTime() <= last.getTime() ? [first, last] : [last, first];
  const [codes, posts] = await Promise.all([listAccountingCodes(), cashBookPostChoices("nl")]);
  const filter: CashBookFilter = {
    code: codeFilter(url.searchParams.get("code") ?? undefined, codes),
    post: postFilter(
      url.searchParams.get("post") ?? undefined,
      posts.map((post) => post.value),
    ),
  };

  const { lines, start } = await loadCashBook({ until: to, locale: "nl" });
  // `ledger` laat weg wat voor de startdag ligt en zet de regels op volgorde.
  const shown = filterCashBookLines(ledger(lines, start), { from, to }, filter);
  const code = filter.code
    ? `${accountingCodeLabel(filter.code.selected)}${filter.code.codes.size > 1 ? ", met subcodes" : ""}`
    : null;
  const post = filter.post ? (posts.find((choice) => choice.value === filter.post)?.label ?? null) : null;
  const sheet = cashBookSelectionWorkbook(shown, {
    period: `${sheetDay(from)} tot ${sheetDay(to)}`,
    code,
    post,
    note: post
      ? "Enkel kassa's en vaste kassa's: afhalingen, stortingen, aankopen en ontvangsten van Beheer hebben geen post en staan hier niet in."
      : null,
  });

  const file = await writeXlsxFile([sheet], {
    fontFamily: CASH_BOOK_SHEET_STYLE.fontFamily,
    fontSize: CASH_BOOK_SHEET_STYLE.fontSize,
  }).toBuffer();

  const label = [filter.code?.selected.code, post, `${dayKey(from)} tot ${dayKey(to)}`].filter(Boolean).join(" ");
  return new NextResponse(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX,
      "Content-Disposition": contentDisposition("attachment", `Kasboek ${label}.xlsx`),
      "Cache-Control": "no-store",
    },
  });
}
