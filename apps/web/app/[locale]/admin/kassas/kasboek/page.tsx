import Link from "@/components/ui/Link";
import { notFound } from "next/navigation";
import { prisma } from "@vtk/db";
import type { Locale } from "@vtk/i18n";
import { Input, Label, Select } from "@vtk/ui";
import { AccountingCodePicker } from "@/components/admin/AccountingCodePicker";
import { LinkedRow } from "@/components/ui/LinkedRow";
import { IconAnchor } from "@/components/ui/IconButton";
import { DownloadIcon } from "@/components/ui/icons";
import { hasLocale } from "@/lib/locale";
import { bookYearOf, bookYearTabs, formatBookYear } from "@/lib/bookYear";
import { formatEuro, formatSpentOn, toDateInputValue } from "@/lib/rekeningen/expenses";
import { listAccountingCodes } from "@/lib/accounting/server";
import { accountingCodeKind, accountingCodeLabel } from "@/lib/accounting/codes";
import { brusselsToday, cashRegisterAccess } from "@/lib/kassas/server";
import { cashBookPostChoices, loadCashBook } from "@/lib/kassas/cashBookServer";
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
import {
  cashBookPeriod,
  cashBookQuery,
  dayKey,
  effectivePeriod,
  filterCashBookLines,
  filterParams,
  filterTotals,
  hiddenEntriesByCode,
  isFiltered,
  resolveCashBookFilter,
  type CashBookPart,
  type CashBookSearchParams,
} from "@/lib/kassas/cashBookFilter";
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
 *
 * Te filteren op een boekhoudcode, een post en een periode die over boekjaren
 * heen mag lopen (`lib/kassas/cashBookFilter.ts`, Dopl WEBSITE-107). Met een
 * code of een post staat er geen saldo maar de inkomsten en uitgaven van de
 * selectie; zie docs/design-decisions.md, "Een filter op het kasboek".
 */
export default async function Kasboek({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<CashBookSearchParams>;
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

  const sp = await searchParams;
  const todayDate = brusselsToday();
  // Het boekjaar loopt van 1 augustus tot 31 juli, zoals het rekenblad en het
  // STUK; `?van=` en `?tot=` kiezen een andere periode, ook over jaren heen.
  const period = cashBookPeriod(sp, todayDate);
  const { from, to } = period;
  // Het jaar van de tabs en van wat een leeg datumveld invult.
  const year = period.bookYear ?? bookYearOf(from);

  const [book, years, codes, postChoices, lastCodeRows] = await Promise.all([
    loadCashBook({ until: to, locale }),
    prisma.cashBookEntry.findMany({ distinct: ["bookYear"], select: { bookYear: true } }),
    listAccountingCodes(),
    cashBookPostChoices(locale),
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
  const { filter, unknownCode, unknownPost } = resolveCashBookFilter(
    sp,
    codes,
    postChoices.map((choice) => choice.value),
  );
  // Met een code of een post laat de filter regels weg, en dan zegt het saldo niets.
  const filtered = isFiltered(filter);
  // Vanaf de startdag, met het saldo na elke regel uit het hele kasboek, ook
  // wanneer enkel de periode anders is.
  const counted = ledger(lines, start);
  const shown = filterCashBookLines(counted, period, filter);
  // Waarover de site iets zegt: vanaf de startdag, of niets als de periode ervoor ligt.
  const effective = effectivePeriod(period, start.date);
  const beforeStart = start.date !== null && start.date.getTime() > to.getTime();
  // Begint het kasboek in de loop van de periode, dan is het saldo bij haar
  // begin niet gekend: enkel dat op de startdag.
  const startsInPeriod = start.date !== null && start.date.getTime() > from.getTime();
  const openingOfPeriod = balanceBefore(lines, start, from);
  const closingOfPeriod = shown.at(-1)?.balanceCents ?? openingOfPeriod;
  const totals = cashBookTotals(shown);
  const periodLabel = period.bookYear !== null
    ? formatBookYear(period.bookYear)
    : `${formatSpentOn(from, locale)} ${nl ? "tot" : "to"} ${formatSpentOn(to, locale)}`;
  const tabs = bookYearTabs(
    years.map((row) => row.bookYear),
    todayDate,
    start.date ? bookYearOf(start.date) : null,
  );
  const today = toDateInputValue(todayDate);
  const lastCodes: Partial<Record<CashBookKind, string>> = Object.fromEntries(
    lastCodeRows.flatMap((row) => (row.accountingCodeId ? [[row.kind, row.accountingCodeId]] : [])),
  );

  const unfilteredStats = [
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
      value: beforeStart ? "-" : balance(closingOfPeriod),
      note: beforeStart
        ? nl
          ? `${period.bookYear !== null ? "dit jaar" : "deze periode"} ligt voor de start van het kasboek`
          : `this ${period.bookYear !== null ? "year" : "period"} lies before the cash book starts`
        : nl
          ? `Totaal Kas na de laatste regel; ${startsInPeriod ? `begin van het kasboek op ${formatSpentOn(start.date!, locale)}` : period.bookYear !== null ? "begin van het jaar" : "begin van de periode"} ${balance(openingOfPeriod)}`
          : `Total cash after the last line; ${startsInPeriod ? `start of the cash book on ${formatSpentOn(start.date!, locale)}` : period.bookYear !== null ? "start of the year" : "start of the period"} ${balance(openingOfPeriod)}`,
    },
  ];

  // Met een filter: wat erbij kwam en wat eraf ging, per bron, in plaats van een saldo.
  const selection = filterTotals(shown);
  const partNames: Record<CashBookPart, string> = nl
    ? {
        REGISTER: "kassa's",
        PERMANENT: "vaste kassa's",
        RECEIPT: "ontvangsten",
        WITHDRAWAL: "afhalingen",
        PURCHASE: "aankopen",
        DEPOSIT: "stortingen",
      }
    : {
        REGISTER: "registers",
        PERMANENT: "permanent registers",
        RECEIPT: "receipts",
        WITHDRAWAL: "withdrawals",
        PURCHASE: "purchases",
        DEPOSIT: "deposits",
      };
  const partsText = (parts: Partial<Record<CashBookPart, number>>) =>
    (Object.keys(partNames) as CashBookPart[])
      .filter((part) => parts[part])
      .map((part) => `${partNames[part]} ${euro(parts[part]!)}`)
      .join(", ") || (nl ? "niets" : "nothing");
  const filteredStats = [
    { label: nl ? "Inkomsten" : "Income", value: euro(selection.inCents), note: partsText(selection.inByPart) },
    { label: nl ? "Uitgaven" : "Expenses", value: euro(selection.outCents), note: partsText(selection.outByPart) },
    {
      label: nl ? "Netto" : "Net",
      value: signed(selection.netCents),
      note: nl
        ? selection.count === 1
          ? "één regel"
          : `${selection.count} regels`
        : selection.count === 1
          ? "one line"
          : `${selection.count} lines`,
    },
  ];
  const stats = filtered ? filteredStats : unfilteredStats;

  // Wat de filter op een post weglaat: eigen regels hebben enkel een code. Per
  // code hoeveel aankopen en ontvangsten er op staan, met een link om er zonder
  // de post op te filteren. De codes van een kassa zijn opbrengsten en een
  // aankoop krijgt een kostencode, dus die vind je enkel langs de kostencode zelf.
  const hidden = hiddenEntriesByCode(counted, shown, period, filter, codes).slice(0, 4);
  const costCodeChosen = filter.code !== null && accountingCodeKind(filter.code.selected.code) === "cost";
  const hiddenCounts = ({ purchases, receipts }: { purchases: number; receipts: number }) =>
    [
      purchases > 0
        ? nl
          ? `${purchases} ${purchases === 1 ? "aankoop" : "aankopen"}`
          : `${purchases} ${purchases === 1 ? "purchase" : "purchases"}`
        : null,
      receipts > 0
        ? nl
          ? `${receipts} ${receipts === 1 ? "ontvangst" : "ontvangsten"}`
          : `${receipts} ${receipts === 1 ? "receipt" : "receipts"}`
        : null,
    ]
      .filter(Boolean)
      .join(", ");
  const pageHref = (params: CashBookSearchParams) => `${base}/admin/kassas/kasboek${cashBookQuery(params)}`;

  // De Excel voor de boekhouders hoort bij een heel boekjaar zonder filter; al
  // de rest is een selectie op één tabblad, zonder saldo.
  const downloads =
    !filtered && period.bookYear !== null
      ? cashBookDownloads(period.bookYear, start.date, todayDate, nl)
      : { periods: [], wholeYear: null };
  // Een periode helemaal voor de startdag is geen selectie: de Excel zou € 0,00 zeggen.
  const selectionHref =
    (filtered || period.bookYear === null) && effective
      ? `/api/admin/kassas/kasboek/export${cashBookQuery({ ...filterParams(filter), van: dayKey(from), tot: dayKey(to) })}`
      : null;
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
            // Een ander jaar houdt de code en de post, en laat een eigen periode los.
            href={pageHref({ jaar: String(tab), ...filterParams(filter) })}
            aria-current={tab === period.bookYear ? "page" : undefined}
            className={`rounded-full border px-2.5 py-1 text-xs tabular-nums ${
              tab === period.bookYear
                ? "border-vtk-ink bg-vtk-ink text-vtk-surface"
                : "border-vtk-blue/15 text-vtk-body hover:bg-vtk-blue-soft/60"
            }`}
          >
            {formatBookYear(tab)}
          </Link>
        ))}
      </nav>

      {/* Een gewoon GET-formulier: de filter staat in de URL, dus een gefilterd
          kasboek is een deelbare link, en de Excel leest dezelfde parameters.
          De `key` zet de velden terug wanneer een link (een jaar, "Filter
          wissen") de filter verandert zonder de pagina te herladen. */}
      <form
        key={`${filter.code?.selected.id ?? ""}|${filter.post ?? ""}|${dayKey(from)}|${dayKey(to)}`}
        method="get"
        aria-label={nl ? "Filter op het kasboek" : "Filter the cash book"}
        className="rounded-2xl border border-vtk-blue/12 bg-white p-4"
      >
        {/* Wat een leeg datumveld krijgt: het begin of het einde van dit boekjaar. */}
        <input type="hidden" name="jaar" value={year} />
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[200px] flex-1">
            <Label htmlFor="kasboek-code">{nl ? "Boekhoudcode" : "Accounting code"}</Label>
            <AccountingCodePicker
              id="kasboek-code"
              codes={codes}
              name="code"
              defaultValue={filter.code?.selected.id ?? null}
              // Een filter zoekt in alles: opbrengsten van de kassa's, kosten van de aankopen.
              accepts="both"
              noneLabel={nl ? "Alle codes" : "All codes"}
              locale={locale}
            />
          </div>
          <div className="w-48">
            <Label htmlFor="kasboek-post">{nl ? "Post" : "Post"}</Label>
            <Select id="kasboek-post" name="post" defaultValue={filter.post ?? ""} className="h-10">
              <option value="">{nl ? "Alle posten" : "All posts"}</option>
              {postChoices.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="w-36">
            <Label htmlFor="kasboek-van">{nl ? "Van" : "From"}</Label>
            <Input id="kasboek-van" name="van" type="date" defaultValue={dayKey(from)} className="h-10" />
          </div>
          <div className="w-36">
            <Label htmlFor="kasboek-tot">{nl ? "Tot en met" : "Up to and including"}</Label>
            <Input id="kasboek-tot" name="tot" type="date" defaultValue={dayKey(to)} className="h-10" />
          </div>
          <button
            type="submit"
            className="ml-auto inline-flex h-10 items-center justify-center rounded-full border border-vtk-ink bg-vtk-ink px-4 text-sm font-medium text-vtk-surface hover:bg-vtk-navy"
          >
            {nl ? "Filteren" : "Filter"}
          </button>
        </div>
        {(filtered || period.bookYear === null || unknownCode || unknownPost) && (
          <div className="mt-3 space-y-2 border-t border-vtk-blue/10 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-vtk-muted">
                {nl ? "Filter actief" : "Filter active"}
              </span>
              <ul className="flex flex-wrap gap-2" aria-label={nl ? "Actieve filter" : "Active filter"}>
                {filter.code && (
                  <li className="rounded-full border border-vtk-ink px-2.5 py-1 text-xs text-vtk-ink">
                    {nl ? "Code" : "Code"}: {accountingCodeLabel(filter.code.selected)}
                    {filter.code.codes.size > 1 ? (nl ? ", met subcodes" : ", with subcodes") : ""}
                  </li>
                )}
                {filter.post && (
                  <li className="rounded-full border border-vtk-ink px-2.5 py-1 text-xs text-vtk-ink">
                    {nl ? "Post" : "Post"}: {postChoices.find((choice) => choice.value === filter.post)?.label}
                  </li>
                )}
                <li className="rounded-full border border-vtk-ink px-2.5 py-1 text-xs tabular-nums text-vtk-ink">
                  {nl ? "Periode" : "Period"}: {periodLabel}
                </li>
              </ul>
              <Link
                // Terug naar het boekjaar van de filter, of na een eigen periode naar het lopende.
                href={pageHref(period.bookYear !== null ? { jaar: String(period.bookYear) } : {})}
                className="text-xs font-medium text-vtk-muted underline underline-offset-4"
              >
                {nl ? "Filter wissen" : "Clear filter"}
              </Link>
            </div>
            {filtered && (
              <p className="max-w-3xl text-xs text-vtk-body">
                {nl
                  ? "Geen saldo: Totaal Kas telt elke regel, en deze filter laat er weg. Hieronder staan de inkomsten en uitgaven van de selectie."
                  : "No balance: total cash counts every line, and this filter leaves some out. Below are the income and expenses of the selection."}
              </p>
            )}
            {(unknownCode || unknownPost) && (
              <p role="status" className="max-w-3xl text-xs font-medium text-vtk-danger">
                {nl
                  ? `${unknownCode && unknownPost ? "De code en de post" : unknownCode ? "De code" : "De post"} in deze link ${unknownCode && unknownPost ? "bestaan" : "bestaat"} niet (meer): daarop is niet gefilterd.`
                  : `The ${unknownCode && unknownPost ? "code and the post" : unknownCode ? "code" : "post"} in this link no longer ${unknownCode && unknownPost ? "exist" : "exists"}: nothing was filtered on ${unknownCode && unknownPost ? "them" : "it"}.`}
              </p>
            )}
            {filtered && start.date && (!effective || effective.clipped) && (
              <p className="max-w-3xl text-xs text-vtk-body">
                {!effective
                  ? nl
                    ? `Deze periode ligt helemaal voor de start van het kasboek op ${formatSpentOn(start.date, locale)}: wat toen gebeurde, staat in het rekenblad van daarvoor.`
                    : `This period lies entirely before the cash book starts on ${formatSpentOn(start.date, locale)}: what happened then is in the spreadsheet from before.`
                  : nl
                    ? `Het kasboek begint op ${formatSpentOn(start.date, locale)}: de selectie telt vanaf die dag, wat ervoor ligt staat in het rekenblad van daarvoor.`
                    : `The cash book starts on ${formatSpentOn(start.date, locale)}: the selection counts from that day, what lies before is in the spreadsheet from before.`}
              </p>
            )}
            {filter.post && (
              <p className="max-w-3xl text-xs text-vtk-body">
                {nl
                  ? "Een aankoop of ontvangst van Beheer heeft geen post, enkel een code, en staat er daarom niet bij."
                  : "A purchase or receipt by Administration has no post, only a code, so it is not listed."}
                {hidden.length > 0 && (
                  <>
                    {" "}
                    {filter.code
                      ? nl
                        ? "Op deze code in deze periode:"
                        : "On this code this period:"
                      : nl
                        ? "Op de codes van deze kassa's in deze periode:"
                        : "On the codes of these registers this period:"}{" "}
                    {hidden.map((item, index) => (
                      <span key={item.code.id}>
                        {index > 0 && "; "}
                        <Link
                          href={pageHref({ code: item.code.id, van: dayKey(from), tot: dayKey(to) })}
                          className="vtk-link"
                        >
                          {accountingCodeLabel(item.code)}
                        </Link>{" "}
                        <span className="tabular-nums">({hiddenCounts(item)})</span>
                      </span>
                    ))}
                    .
                  </>
                )}
                {!costCodeChosen && (
                  <>
                    {" "}
                    {nl
                      ? "Een aankoop staat op een kostencode (klasse 6), en die hangt aan geen post of kassa: kies die kostencode bij Boekhoudcode, zonder post, om de aankopen te zien."
                      : "A purchase is booked on a cost code (class 6), which belongs to no post or register: choose that cost code under Accounting code, without a post, to see the purchases."}
                  </>
                )}
              </p>
            )}
          </div>
        )}
      </form>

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

      {selectionHref && (
        <section
          aria-labelledby="kasboek-selectie"
          className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-vtk-blue/12 bg-white px-5 py-4"
        >
          <h2 id="kasboek-selectie" className="text-sm font-semibold text-vtk-ink">
            {nl ? "Excel van deze selectie" : "Excel of this selection"}
          </h2>
          <span className="text-xs text-vtk-muted">
            {nl ? "één tabblad, met de totalen en zonder saldo" : "one tab, with the totals and no balance"}
          </span>
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            <a
              href={selectionHref}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-vtk-blue/15 px-3 py-1 text-sm text-vtk-ink hover:bg-vtk-blue-soft/60"
            >
              <DownloadIcon />
              {nl ? "Downloaden" : "Download"}
            </a>
          </div>
        </section>
      )}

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
        aria-label={
          nl
            ? `Kasboek ${periodLabel}${filtered ? ", gefilterd" : ""}`
            : `Cash book ${periodLabel}${filtered ? ", filtered" : ""}`
        }
        className="overflow-hidden rounded-2xl border border-vtk-blue/12 bg-white"
      >
        {shown.length === 0 ? (
          <p className="p-6 text-sm text-vtk-muted">
            {filtered || period.bookYear === null
              ? nl
                ? "Geen regels in deze selectie."
                : "No lines in this selection."
              : nl
                ? `Nog niets in het kasboek van ${periodLabel}. Kies hierboven Afhaling, Storting, Aankoop of Ontvangst; getelde kassa's komen er vanzelf bij.`
                : `Nothing in the ${periodLabel} cash book yet. Choose Withdrawal, Deposit, Purchase or Receipt above; counted registers are added by themselves.`}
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
                  {!filtered && (
                    <th scope="col" className="w-[116px] px-4 py-3 text-right!">{nl ? "Saldo" : "Balance"}</th>
                  )}
                  <th scope="col" className="w-[56px] px-2 py-3">
                    <span className="sr-only">{nl ? "Factuur of bewijs" : "Invoice or proof"}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-vtk-blue/5">
                {[...shown].reverse().map((line) => {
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
                      {!filtered && (
                        <td
                          data-label={nl ? "Saldo" : "Balance"}
                          className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-vtk-body"
                        >
                          {balance(line.balanceCents)}
                        </td>
                      )}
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
