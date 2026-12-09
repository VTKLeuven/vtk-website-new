import Link from "@/components/ui/Link";
import { notFound } from "next/navigation";
import { prisma } from "@vtk/db";
import type { Locale } from "@vtk/i18n";
import { LinkedRow } from "@/components/ui/LinkedRow";
import { IconAnchor } from "@/components/ui/IconButton";
import { DownloadIcon } from "@/components/ui/icons";
import { hasLocale } from "@/lib/locale";
import { bookYearEnd, bookYearOf, bookYearStart, bookYearTabs, formatBookYear, parseBookYear } from "@/lib/bookYear";
import { formatEuro, formatSpentOn, toDateInputValue } from "@/lib/rekeningen/expenses";
import { listAccountingCodes } from "@/lib/accounting/server";
import { accountingCodeLabel } from "@/lib/accounting/codes";
import { brusselsToday, cashRegisterAccess } from "@/lib/kassas/server";
import { loadCashBook } from "@/lib/kassas/cashBookServer";
import {
  balanceBefore,
  cashBookKindLabel,
  cashBookTotals,
  ledger,
  needsAccountingCode,
  type BalancedLine,
  type CashBookKind,
} from "@/lib/kassas/cashBook";
import { cashBookDownloads, type CashBookDownload } from "@/lib/kassas/cashBookWorkbook";
import { saveCashBookEntryAction } from "@/app/actions/cashBook";
import { CashBookActions } from "./CashBookActions";
import { cashBookErrorMessages } from "./messages";

/**
 * Het kasboek van Beheer: wat Beheer zelf ingeeft (cash van of naar de bank,
 * aankopen met cash, ontvangsten), en wat de kassa's opbrachten, gelezen uit
 * hun tellingen. Per boekjaar van Beheer (augustus tot juli, `lib/bookYear.ts`),
 * met het saldo na elke regel ("Totaal Kas") vanaf de startdag in de
 * instellingen, en per kwartaal en voor juli als Excel voor de boekhouders.
 * Zie docs/design-decisions.md, "Het kasboek van Beheer", "Kassa's in het
 * kasboek" en "Het boekjaar van Beheer".
 */
export default async function Kasboek({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ jaar?: string }>;
}) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";
  const base = nl ? "" : "/en";

  const access = await cashRegisterAccess(`${base}/inloggen?next=${base}/admin/kassas/kasboek`);
  if (!access.canManage) {
    return (
      <p className="text-sm text-vtk-muted">
        {nl ? "Het kasboek is enkel voor wie de kassa's beheert." : "The cash book is only for those who manage the registers."}
      </p>
    );
  }

  const { jaar } = await searchParams;
  const todayDate = brusselsToday();
  // Het boekjaar loopt van 1 augustus tot 31 juli, zoals het rekenblad en het STUK.
  const year = parseBookYear(jaar, todayDate);
  const yearStart = bookYearStart(year);
  const yearEnd = bookYearEnd(year);

  const [book, years, codes, lastCodeRows] = await Promise.all([
    loadCashBook({ until: yearEnd, locale }),
    prisma.cashBookEntry.findMany({ distinct: ["bookYear"], select: { bookYear: true } }),
    listAccountingCodes(),
    // Een aankoop heeft vaak dezelfde code als de vorige: het formulier stelt de laatste voor.
    prisma.cashBookEntry.findMany({
      where: { accountingCodeId: { not: null }, kind: { in: ["PURCHASE", "RECEIPT"] } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      distinct: ["kind"],
      select: { kind: true, accountingCodeId: true },
    }),
  ]);
  const { lines, start } = book;

  const euro = (cents: number) => formatEuro(cents, locale);
  const signed = (cents: number) => (cents > 0 ? `+${euro(cents)}` : cents < 0 ? `−${euro(-cents)}` : euro(0));
  // Een saldo onder nul (zonder startdag, of een vergeten regel) in hetzelfde teken als de kolom ernaast.
  const balance = (cents: number) => (cents < 0 ? `−${euro(-cents)}` : euro(cents));
  const yearLines = ledger(lines, start).filter((line) => bookYearOf(line.date) === year);
  const beforeStart = start.date !== null && start.date.getTime() > yearEnd.getTime();
  // Begint het kasboek in de loop van dit jaar, dan is het saldo bij het begin
  // van het jaar niet gekend: enkel dat op de startdag.
  const startsInYear = start.date !== null && start.date.getTime() > yearStart.getTime();
  const openingOfYear = balanceBefore(lines, start, yearStart);
  const closingOfYear = yearLines.at(-1)?.balanceCents ?? openingOfYear;
  const totals = cashBookTotals(yearLines);
  const tabs = bookYearTabs(
    years.map((row) => row.bookYear),
    todayDate,
    start.date ? bookYearOf(start.date) : null,
  );
  const today = toDateInputValue(todayDate);
  const lastCodes: Partial<Record<CashBookKind, string>> = Object.fromEntries(
    lastCodeRows.flatMap((row) => (row.accountingCodeId ? [[row.kind, row.accountingCodeId]] : [])),
  );

  const stats = [
    {
      label: nl ? "Kassa's" : "Registers",
      value: signed(totals.REGISTERS),
      note: nl ? "cash uit de tellingen, vaste kassa's inbegrepen" : "cash from the counts, permanent registers included",
    },
    { label: nl ? "Afgehaald" : "Withdrawn", value: euro(totals.WITHDRAWAL) },
    { label: nl ? "Gestort" : "Deposited", value: euro(totals.DEPOSIT) },
    { label: nl ? "Aankopen" : "Purchases", value: euro(totals.PURCHASE) },
    { label: nl ? "Ontvangen" : "Received", value: euro(totals.RECEIPT) },
    {
      label: nl ? "Saldo" : "Balance",
      value: beforeStart ? "-" : balance(closingOfYear),
      note: beforeStart
        ? nl
          ? "dit jaar ligt voor de start van het kasboek"
          : "this year lies before the cash book starts"
        : nl
          ? `Totaal Kas na de laatste regel; ${startsInYear ? `begin van het kasboek op ${formatSpentOn(start.date!, locale)}` : "begin van het jaar"} ${balance(openingOfYear)}`
          : `Total cash after the last line; ${startsInYear ? `start of the cash book on ${formatSpentOn(start.date!, locale)}` : "start of the year"} ${balance(openingOfYear)}`,
    },
  ];

  const downloads = cashBookDownloads(year, start.date, todayDate, nl);
  const exportHref = (download: CashBookDownload) =>
    `/api/admin/kassas/kasboek/export?${new URLSearchParams({ van: download.from, tot: download.to }).toString()}`;

  const startText = start.date
    ? nl
      ? `Het kasboek begint op ${formatSpentOn(start.date, locale)} met een saldo van ${euro(start.openingCents)}.`
      : `The cash book starts on ${formatSpentOn(start.date, locale)} with a balance of ${euro(start.openingCents)}.`
    : nl
      ? "Het kasboek heeft nog geen startdag en beginsaldo: het saldo begint bij € 0,00 op de eerste regel."
      : "The cash book has no start date and opening balance yet: the balance starts at € 0.00 on the first line.";
  const hiddenText =
    book.entriesBeforeStart > 0
      ? nl
        ? ` ${book.entriesBeforeStart === 1 ? "Eén eigen regel ligt" : `${book.entriesBeforeStart} eigen regels liggen`} voor die dag en ${book.entriesBeforeStart === 1 ? "telt" : "tellen"} niet mee.`
        : ` ${book.entriesBeforeStart === 1 ? "One line of your own lies" : `${book.entriesBeforeStart} lines of your own lie`} before that day and ${book.entriesBeforeStart === 1 ? "does" : "do"} not count.`
      : "";

  const kindLabel = (line: BalancedLine) =>
    line.source === "ENTRY"
      ? cashBookKindLabel(line.kind, nl)
      : line.source === "REGISTER"
        ? nl
          ? "Kassa"
          : "Register"
        : nl
          ? "Vaste kassa"
          : "Permanent register";
  const hrefOf = (line: BalancedLine) =>
    line.source === "ENTRY"
      ? `${base}/admin/kassas/kasboek/${line.id}`
      : line.source === "REGISTER"
        ? `${base}/admin/kassas/${line.id}`
        : `${base}/admin/kassas/vast/${line.id}`;
  const detailOf = (line: BalancedLine): string => {
    // Een afhaling of storting heeft geen code nodig; daar staat dan niets.
    const code = line.code
      ? accountingCodeLabel(line.code)
      : line.source === "ENTRY"
        ? needsAccountingCode(line.kind)
          ? nl
            ? "Geen code"
            : "No code"
          : null
        : line.source === "REGISTER"
          ? nl
            ? "Geen code: kies ze op de kassa"
            : "No code: choose it on the register"
          : nl
            ? "Geen code: kies ze bij Instellingen"
            : "No code: choose it under Settings";
    if (line.source !== "ENTRY") return code ?? "";
    return [code, line.createdByName ? `${nl ? "door" : "by"} ${line.createdByName}` : null, line.note]
      .filter(Boolean)
      .join(" · ");
  };

  return (
    <div className="space-y-5">
      <section className="space-y-4 rounded-2xl border border-vtk-blue/12 bg-white p-5">
        <p className="max-w-3xl text-sm text-vtk-body">
          {nl
            ? "Wat Beheer met het cash van VTK doet: geld van de bank afhalen, cash op de bank storten, iets met cash betalen, of cash ontvangen (bv. statiegeld voor leeggoed). Bij een aankoop hoort altijd de factuur, bij een ontvangst het bewijs, en allebei krijgen ze een boekhoudcode en een stuknummer; een afhaling of storting geen van beide. Wat de kassa's opbrachten, komt er vanzelf bij uit hun telling: een kassa voor een activiteit zodra ze geteld is, een vaste kassa bij elke telling."
            : "What Administration does with VTK's cash: withdrawing from the bank, depositing cash, paying for something in cash, or receiving cash (e.g. the deposit on empties). A purchase always comes with its invoice, a receipt with its proof, and both get an accounting code and a piece number; a withdrawal or deposit gets neither. What the registers brought in is added from their counts: a register for an activity once it is counted, a permanent register at every count."}
        </p>
        <CashBookActions
          locale={locale}
          action={saveCashBookEntryAction}
          today={today}
          codes={codes}
          lastCodes={lastCodes}
          errorMessages={cashBookErrorMessages(locale)}
        />
      </section>

      <nav className="flex flex-wrap items-center gap-2" aria-label={nl ? "Boekjaar" : "Financial year"}>
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-vtk-muted">
          {nl ? "Jaar" : "Year"}
        </span>
        {tabs.map((tab) => (
          <Link
            key={tab}
            href={`${base}/admin/kassas/kasboek?jaar=${tab}`}
            aria-current={tab === year ? "page" : undefined}
            className={`rounded-full border px-2.5 py-1 text-xs tabular-nums ${
              tab === year
                ? "border-vtk-ink bg-vtk-ink text-vtk-surface"
                : "border-vtk-blue/15 text-vtk-body hover:bg-vtk-blue-soft/60"
            }`}
          >
            {formatBookYear(tab)}
          </Link>
        ))}
      </nav>

      <p className="max-w-3xl text-sm text-vtk-muted">
        {startText}
        {hiddenText}{" "}
        <Link href={`${base}/admin/kassas/instellingen#kasboek`} className="vtk-link">
          {start.date
            ? nl
              ? "Aanpassen bij Instellingen"
              : "Change under Settings"
            : nl
              ? "Instellen bij Instellingen"
              : "Set it under Settings"}
        </Link>
      </p>

      <dl className="grid gap-3 sm:grid-cols-3">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-vtk-blue/12 bg-white p-4">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-vtk-muted">{stat.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-vtk-ink">{stat.value}</dd>
            {stat.note && <dd className="mt-0.5 text-xs text-vtk-muted">{stat.note}</dd>}
          </div>
        ))}
      </dl>

      {(downloads.periods.length > 0 || downloads.wholeYear) && (
        <section
          aria-labelledby="kasboek-excel"
          className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-vtk-blue/12 bg-white px-5 py-4"
        >
          <h2 id="kasboek-excel" className="text-sm font-semibold text-vtk-ink">
            {nl ? "Excel voor de boekhouders" : "Excel for the accountants"}
          </h2>
          <span className="text-xs text-vtk-muted">{nl ? "een tabblad per maand" : "one tab per month"}</span>
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            {downloads.periods.map((period) => (
              <a
                key={period.label}
                href={exportHref(period)}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-vtk-blue/15 px-3 py-1 text-sm tabular-nums text-vtk-ink hover:bg-vtk-blue-soft/60"
              >
                <DownloadIcon />
                {period.label}
              </a>
            ))}
            {downloads.wholeYear && (
              <a
                href={exportHref(downloads.wholeYear)}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-vtk-blue/15 px-3 py-1 text-sm text-vtk-ink hover:bg-vtk-blue-soft/60"
              >
                <DownloadIcon />
                {nl ? `Heel ${formatBookYear(year)}` : `All of ${formatBookYear(year)}`}
              </a>
            )}
          </div>
        </section>
      )}

      <section
        aria-label={nl ? `Kasboek ${formatBookYear(year)}` : `Cash book ${formatBookYear(year)}`}
        className="overflow-hidden rounded-2xl border border-vtk-blue/12 bg-white"
      >
        {yearLines.length === 0 ? (
          <p className="p-6 text-sm text-vtk-muted">
            {nl
              ? `Nog niets in het kasboek van ${formatBookYear(year)}. Kies hierboven Afhaling, Storting, Aankoop of Ontvangst; getelde kassa's komen er vanzelf bij.`
              : `Nothing in the ${formatBookYear(year)} cash book yet. Choose Withdrawal, Deposit, Purchase or Receipt above; counted registers are added by themselves.`}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="vtk-kassa-table w-full text-sm">
              <thead>
                <tr className="border-b border-vtk-blue/10 text-left text-xs font-semibold text-vtk-muted">
                  <th scope="col" className="w-[104px] px-4 py-3">{nl ? "Datum" : "Date"}</th>
                  <th scope="col" className="w-[60px] px-2 py-3 text-right!">{nl ? "Stuk" : "Piece"}</th>
                  <th scope="col" className="w-[104px] px-4 py-3">{nl ? "Soort" : "Kind"}</th>
                  <th scope="col" className="px-4 py-3">{nl ? "Omschrijving" : "Description"}</th>
                  <th scope="col" className="w-[116px] px-4 py-3 text-right!">{nl ? "In de kas" : "Cash"}</th>
                  <th scope="col" className="w-[116px] px-4 py-3 text-right!">{nl ? "Saldo" : "Balance"}</th>
                  <th scope="col" className="w-[56px] px-2 py-3">
                    <span className="sr-only">{nl ? "Factuur of bewijs" : "Invoice or proof"}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-vtk-blue/5">
                {[...yearLines].reverse().map((line) => {
                  const href = hrefOf(line);
                  const proof = line.source === "ENTRY" && line.kind === "RECEIPT";
                  const fileLabel = proof
                    ? nl
                      ? "Bewijs downloaden"
                      : "Download proof"
                    : nl
                      ? "Factuur downloaden"
                      : "Download invoice";
                  const hasFile = line.source === "ENTRY" && line.hasInvoice;
                  return (
                    <LinkedRow key={line.key} href={href} className="cursor-pointer transition-colors hover:bg-vtk-blue-soft/30">
                      <td data-label={nl ? "Datum" : "Date"} className="whitespace-nowrap px-4 py-3 tabular-nums text-vtk-body">
                        {formatSpentOn(line.date, locale)}
                      </td>
                      <td
                        data-label={nl ? "Stuk" : "Piece"}
                        data-empty={line.piece === null ? "" : undefined}
                        className="whitespace-nowrap px-2 py-3 text-right tabular-nums text-vtk-body"
                      >
                        {line.piece ?? ""}
                      </td>
                      <td data-label={nl ? "Soort" : "Kind"} className="whitespace-nowrap px-4 py-3 text-vtk-body">
                        {kindLabel(line)}
                      </td>
                      <td data-wide className="px-4 py-3">
                        <Link href={href} className="font-medium text-vtk-ink hover:underline">
                          {line.description}
                        </Link>
                        <span className={`block text-xs ${line.code ? "text-vtk-muted" : "text-vtk-body"}`}>
                          {detailOf(line)}
                        </span>
                      </td>
                      <td
                        data-label={nl ? "In de kas" : "Cash"}
                        className={`whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums ${
                          line.cents > 0 ? "text-vtk-ink" : "text-vtk-body"
                        }`}
                      >
                        {signed(line.cents)}
                      </td>
                      <td
                        data-label={nl ? "Saldo" : "Balance"}
                        className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-vtk-body"
                      >
                        {balance(line.balanceCents)}
                      </td>
                      <td
                        data-row-action
                        data-empty={hasFile ? undefined : ""}
                        data-label={proof ? (nl ? "Bewijs" : "Proof") : nl ? "Factuur" : "Invoice"}
                        className="px-2 py-2"
                      >
                        {hasFile && (
                          // Als bestand, met het STUK in de naam (`invoiceFileName`):
                          // zo gaat het naar de boekhouders.
                          <IconAnchor
                            href={`/api/admin/kassas/kasboek/${line.id}/factuur?download=1`}
                            download
                            label={fileLabel}
                            srLabel={`${fileLabel}: ${line.description}`}
                          >
                            <DownloadIcon />
                          </IconAnchor>
                        )}
                      </td>
                    </LinkedRow>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
