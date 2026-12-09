import { NextResponse } from "next/server";
import writeXlsxFile from "write-excel-file/node";
import { authErrorResponse } from "@/lib/session";
import { contentDisposition } from "@/lib/contentDisposition";
import { requireCashRegisterAccess } from "@/lib/kassas/server";
import { loadCashBook } from "@/lib/kassas/cashBookServer";
import { cashBookMonths, MAX_EXPORT_MONTHS, monthStart, parseMonthKey } from "@/lib/kassas/cashBook";
import { CASH_BOOK_SHEET_STYLE, cashBookFileLabel, cashBookWorkbook } from "@/lib/kassas/cashBookWorkbook";

export const runtime = "nodejs";

/**
 * Het kasboek van Beheer als Excel, een tabblad per maand, voor
 * `?van=2026-10&tot=2026-12`. Dit stuurt Beheer elk kwartaal naar de
 * boekhouders. Enkel voor wie de kassa's beheert, net als het kasboek zelf.
 */
export async function GET(request: Request) {
  try {
    const access = await requireCashRegisterAccess();
    if (!access.canManage) return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  } catch (error) {
    return authErrorResponse(error);
  }

  const url = new URL(request.url);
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
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": contentDisposition("attachment", `Kasboek ${cashBookFileLabel(from, to)}.xlsx`),
      "Cache-Control": "no-store",
    },
  });
}
