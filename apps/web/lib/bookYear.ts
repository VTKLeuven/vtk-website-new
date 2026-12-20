/**
 * Het boekjaar van Beheer: van 1 augustus tot 31 juli, in vijf periodes zoals
 * ze naar de boekhouders gaan. Q3 is augustus en september, Q4 oktober tot
 * december, Q1 januari tot maart, Q2 april tot juni, en juli staat elk jaar
 * apart. Heel juli hoort bij het boekjaar dat de augustus ervoor begon: in
 * Beheers "Kasboek 25-26" staan regels van 13 en 18 juli 2026 op het tabblad
 * Juli.
 *
 * Het kasboek, het STUK, de vaste kassa's en de snelkeuze op /admin/inkomsten
 * volgen dit jaar. De rest van de site (rechten, posten) blijft op het
 * werkingsjaar van 15 juli (`lib/workingYear.ts`). Zie
 * docs/design-decisions.md, "Het boekjaar van Beheer".
 *
 * Een dag is hier een kalenderdag als middernacht UTC, zoals overal in de
 * kassa's (`brusselsToday`). Puur: ook bruikbaar in een clientcomponent.
 */

/** Een maand; `month` loopt van 1 tot 12. */
export type MonthKey = { year: number; month: number };

/** Augustus: de eerste maand van een boekjaar. */
export const BOOK_YEAR_FIRST_MONTH = 8;

export type BookPeriodName = "Q3" | "Q4" | "Q1" | "Q2" | "JULY";

/** Een periode van een boekjaar; boekjaar 2026 is 26-27. */
export type BookPeriod = { bookYear: number; name: BookPeriodName };

const PERIODS: ReadonlyArray<{ name: BookPeriodName; first: number; last: number; nextYear: boolean }> = [
  { name: "Q3", first: 8, last: 9, nextYear: false },
  { name: "Q4", first: 10, last: 12, nextYear: false },
  { name: "Q1", first: 1, last: 3, nextYear: true },
  { name: "Q2", first: 4, last: 6, nextYear: true },
  { name: "JULY", first: 7, last: 7, nextYear: true },
];

const MONTHS_NL = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function shapeOf(name: BookPeriodName) {
  return PERIODS.find((period) => period.name === name)!;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Het boekjaar van een maand: augustus 2026 tot en met juli 2027 is 2026. */
export function bookYearOfMonth({ year, month }: MonthKey): number {
  return month >= BOOK_YEAR_FIRST_MONTH ? year : year - 1;
}

/** Het boekjaar van een dag (middernacht UTC). */
export function bookYearOf(date: Date): number {
  return bookYearOfMonth({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 });
}

/** 1 augustus, middernacht UTC. */
export function bookYearStart(bookYear: number): Date {
  return new Date(Date.UTC(bookYear, BOOK_YEAR_FIRST_MONTH - 1, 1));
}

/** 31 juli van het jaar erna, middernacht UTC. */
export function bookYearEnd(bookYear: number): Date {
  return new Date(Date.UTC(bookYear + 1, BOOK_YEAR_FIRST_MONTH - 1, 0));
}

/** "26-27", zoals "Kasboek 25-26". */
export function formatBookYear(bookYear: number): string {
  const two = (year: number) => String(year % 100).padStart(2, "0");
  return `${two(bookYear)}-${two(bookYear + 1)}`;
}

/** De vijf periodes van een boekjaar, in de volgorde van het jaar. */
export function bookYearPeriods(bookYear: number): BookPeriod[] {
  return PERIODS.map((period) => ({ bookYear, name: period.name }));
}

/** De eerste en de laatste maand van een periode. */
export function bookPeriodMonths(period: BookPeriod): { from: MonthKey; to: MonthKey } {
  const shape = shapeOf(period.name);
  const year = shape.nextYear ? period.bookYear + 1 : period.bookYear;
  return { from: { year, month: shape.first }, to: { year, month: shape.last } };
}

export function bookPeriodOfMonth(month: MonthKey): BookPeriod {
  const shape = PERIODS.find((period) => period.first <= month.month && month.month <= period.last)!;
  return { bookYear: bookYearOfMonth(month), name: shape.name };
}

export function bookPeriodOf(date: Date): BookPeriod {
  return bookPeriodOfMonth({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 });
}

/**
 * De periode die precies van `from` tot `to` loopt, of `null` voor elke andere
 * reeks maanden (een maand, een kalenderkwartaal met juli erin).
 */
export function bookPeriodFromMonths(from: MonthKey, to: MonthKey): BookPeriod | null {
  const period = bookPeriodOfMonth(from);
  const months = bookPeriodMonths(period);
  const same = (a: MonthKey, b: MonthKey) => a.year === b.year && a.month === b.month;
  return same(months.from, from) && same(months.to, to) ? period : null;
}

/** De eerste dag, middernacht UTC. */
export function bookPeriodStart(period: BookPeriod): Date {
  const { from } = bookPeriodMonths(period);
  return new Date(Date.UTC(from.year, from.month - 1, 1));
}

/** De laatste dag, middernacht UTC. */
export function bookPeriodEnd(period: BookPeriod): Date {
  const { to } = bookPeriodMonths(period);
  return new Date(Date.UTC(to.year, to.month, 0));
}

export function sameBookPeriod(a: BookPeriod, b: BookPeriod): boolean {
  return a.bookYear === b.bookYear && a.name === b.name;
}

export function previousBookPeriod(period: BookPeriod): BookPeriod {
  const index = PERIODS.findIndex((shape) => shape.name === period.name);
  return index === 0
    ? { bookYear: period.bookYear - 1, name: "JULY" }
    : { bookYear: period.bookYear, name: PERIODS[index - 1].name };
}

/** De periode die het laatst helemaal voorbij is. */
export function lastClosedBookPeriod(today: Date): BookPeriod {
  return previousBookPeriod(bookPeriodOf(today));
}

/** "Q3 2026" of "Juli 2027": de naam die Beheer gebruikt, op een knop en in een bestandsnaam. */
export function bookPeriodShort(period: BookPeriod, nl = true): string {
  const { from } = bookPeriodMonths(period);
  if (period.name === "JULY") return `${nl ? "Juli" : "July"} ${from.year}`;
  return `${period.name} ${from.year}`;
}

/** "Augustus en september 2026", "Oktober tot december 2026", "Juli 2027". */
export function bookPeriodLabel(period: BookPeriod, nl: boolean): string {
  const months = nl ? MONTHS_NL : MONTHS_EN;
  const { from, to } = bookPeriodMonths(period);
  const first = months[from.month - 1];
  const last = months[to.month - 1];
  if (from.month === to.month) return capitalize(`${first} ${from.year}`);
  const joiner = to.month - from.month === 1 ? (nl ? "en" : "and") : nl ? "tot" : "to";
  return capitalize(`${first} ${joiner} ${last} ${from.year}`);
}

/** "30 september", "31 juli": voor "tel tegen ...". */
export function bookPeriodEndLabel(period: BookPeriod, nl: boolean): string {
  const end = bookPeriodEnd(period);
  return `${end.getUTCDate()} ${(nl ? MONTHS_NL : MONTHS_EN)[end.getUTCMonth()]}`;
}

/**
 * Een `?jaar=` als boekjaar, anders het lopende. Ruim begrensd (tot vijf jaar
 * vooruit, zoals het werkingsjaar): een jaar zonder regels toont gewoon niets.
 */
export function parseBookYear(raw: string | undefined, today: Date): number {
  const current = bookYearOf(today);
  const year = Number(raw);
  return Number.isInteger(year) && year >= 2000 && year <= current + 5 ? year : current;
}

/**
 * De boekjaren om als tab te tonen, nieuwste eerst: van `firstYear` (of het
 * lopende jaar) tot het lopende jaar, en elk jaar met regels. Een regel met
 * een verkeerd jaartal geeft één tab, geen rij tabs tot dat jaar.
 */
export function bookYearTabs(yearsWithData: number[], today: Date, firstYear: number | null = null): number[] {
  const current = bookYearOf(today);
  const years = new Set<number>(yearsWithData);
  for (let year = Math.min(firstYear ?? current, current); year <= current; year += 1) years.add(year);
  return [...years].sort((a, b) => b - a);
}
