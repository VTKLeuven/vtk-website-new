/**
 * Een filter op het kasboek (Dopl WEBSITE-107, december 2026): enkel de regels
 * met een boekhoudcode, van een post, of in een periode die over boekjaren heen
 * mag lopen. Beheer vroeg het voor een audit: hoeveel cash er voor een post
 * binnenkwam, van wanneer tot wanneer. Alles staat in de URL (`?code=`,
 * `?post=`, `?van=`, `?tot=`), zodat een gefilterd kasboek een link is, en de
 * Excel leest dezelfde parameters.
 *
 * - **Een hoofdrekening neemt haar subcodes mee.** Wie 700110 kiest, ziet ook
 *   700110 11001; een subcode is enkel zichzelf.
 * - **Een post is exact voor een kassa en een vaste kassa, en zegt niets over
 *   een eigen regel.** Een kassa weet welke post haar aanvroeg (`groupId`, of
 *   Jaarwerking), een vaste kassa hoort bij haar post. Een afhaling, storting,
 *   aankoop of ontvangst van Beheer heeft enkel een code. Een filter op een
 *   post laat ze daarom weg, en het scherm zegt per code hoeveel er op die code
 *   niet bij staan; wie ze wil zien, filtert op hun code. Zie docs/design-decisions.md, "Een filter op het
 *   kasboek".
 * - **Met een code of een post is er geen saldo.** Totaal Kas telt elke regel;
 *   op een lijst waar regels uit weggelaten zijn, zegt het niets. Het scherm
 *   toont dan de inkomsten, de uitgaven en het verschil. Een periode alleen
 *   laat niets weg: die toont het saldo wel.
 *
 * Puur, zoals `cashBook.ts`: het scherm, de Excel en de tests lezen dezelfde
 * regels.
 */

import { bookYearEnd, bookYearOf, bookYearStart, parseBookYear } from "@/lib/bookYear";
import type { AccountingCodeRow } from "@/lib/accounting/codes";
import { parseDay, type CashBookKind, type CashBookLine } from "./cashBook";
import { isYearlyEvent, YEARLY_EVENT_CHOICE } from "./kassa";

/** Wat in de URL van het kasboek en van zijn Excel kan staan. */
export type CashBookSearchParams = {
  jaar?: string;
  /** `AccountingCode.id`, zoals de codekiezer ze doorgeeft. */
  code?: string;
  /** `Group.id`, of `YEARLY_EVENT_CHOICE`. */
  post?: string;
  /** "YYYY-MM-DD". */
  van?: string;
  tot?: string;
};

// -----------------------------------------------------------------------------
// De periode
// -----------------------------------------------------------------------------

export type CashBookPeriod = {
  /** De eerste en de laatste dag, beide inbegrepen; middernacht UTC zoals een `@db.Date`. */
  from: Date;
  to: Date;
  /** Het boekjaar wanneer de periode er precies een is (1 augustus tot 31 juli), anders `null`. */
  bookYear: number | null;
};

/** "YYYY-MM-DD", zoals een datumveld en de URL het schrijven. */
export function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Loopt de periode precies van 1 augustus tot 31 juli? Dan het boekjaar. */
export function exactBookYear(from: Date, to: Date): number | null {
  const year = bookYearOf(from);
  return from.getTime() === bookYearStart(year).getTime() && to.getTime() === bookYearEnd(year).getTime()
    ? year
    : null;
}

/**
 * De periode uit de URL. `?van=` en `?tot=` mogen over boekjaren heen lopen;
 * wat ontbreekt of geen dag is, komt van het boekjaar in `?jaar=` (of het
 * lopende). Staan ze omgekeerd, dan worden ze omgewisseld: wie 31 december en
 * 1 september intikt, bedoelt de maanden ertussen.
 */
export function cashBookPeriod(params: Pick<CashBookSearchParams, "jaar" | "van" | "tot">, today: Date): CashBookPeriod {
  const year = parseBookYear(params.jaar, today);
  const first = parseDay(params.van) ?? bookYearStart(year);
  const last = parseDay(params.tot) ?? bookYearEnd(year);
  const [from, to] = first.getTime() <= last.getTime() ? [first, last] : [last, first];
  return { from, to, bookYear: exactBookYear(from, to) };
}

export function inPeriod(line: Pick<CashBookLine, "date">, period: Pick<CashBookPeriod, "from" | "to">): boolean {
  const time = line.date.getTime();
  return time >= period.from.getTime() && time <= period.to.getTime();
}

/**
 * Het deel van de periode waarover het kasboek van de site iets zegt: vanaf de
 * startdag (`ledger()` laat weg wat ervoor ligt), met `clipped` wanneer de
 * gekozen periode vroeger begon. `null` wanneer ze helemaal voor de startdag
 * ligt: daar staat alles in het oude rekenblad, en een selectie van € 0,00 zou
 * zeggen dat er niets gebeurde.
 */
export function effectivePeriod(
  period: Pick<CashBookPeriod, "from" | "to">,
  startDate: Date | null,
): { from: Date; to: Date; clipped: boolean } | null {
  if (!startDate || startDate.getTime() <= period.from.getTime()) return { from: period.from, to: period.to, clipped: false };
  if (startDate.getTime() > period.to.getTime()) return null;
  return { from: startDate, to: period.to, clipped: true };
}

// -----------------------------------------------------------------------------
// Code en post
// -----------------------------------------------------------------------------

export type CashBookCodeFilter = {
  /** De gekozen code. */
  selected: AccountingCodeRow;
  /** De codes die meetellen ("700110", "700110 11001", ...): de gekozen en, bij een hoofdrekening, haar subcodes. */
  codes: ReadonlySet<string>;
};

/**
 * De code uit `?code=` (een `AccountingCode.id`) met haar subcodes, of `null`
 * zonder code of bij een id die niet (meer) bestaat: dan filtert er niets.
 */
export function codeFilter(id: string | undefined, all: readonly AccountingCodeRow[]): CashBookCodeFilter | null {
  if (!id) return null;
  const selected = all.find((code) => code.id === id);
  if (!selected) return null;
  const codes = new Set([selected.code, ...all.filter((code) => code.parentId === selected.id).map((code) => code.code)]);
  return { selected, codes };
}

/**
 * De post uit `?post=`, enkel als ze een van de keuzes is (een `Group.id` of
 * Jaarwerking); anders `null`, en dan filtert er niets.
 */
export function postFilter(raw: string | undefined, choices: readonly string[]): string | null {
  if (!raw) return null;
  return raw === YEARLY_EVENT_CHOICE || choices.includes(raw) ? raw : null;
}

export type CashBookFilter = {
  code: CashBookCodeFilter | null;
  /** `Group.id`, of `YEARLY_EVENT_CHOICE`. */
  post: string | null;
};

/** Laat de filter regels weg? Een periode alleen doet dat niet. */
export function isFiltered(filter: CashBookFilter): boolean {
  return filter.code !== null || filter.post !== null;
}

/**
 * De filter uit de URL, en of er een code of post in stond die niet (meer)
 * bestaat: een verwijderde code of een oude link. Het scherm zegt dat, en de
 * Excel weigert: een audit die zonder filter vertrekt terwijl er een gevraagd
 * werd, lijkt op het antwoord en is het niet.
 */
export function resolveCashBookFilter(
  params: Pick<CashBookSearchParams, "code" | "post">,
  codes: readonly AccountingCodeRow[],
  postChoices: readonly string[],
): { filter: CashBookFilter; unknownCode: boolean; unknownPost: boolean } {
  const code = codeFilter(params.code, codes);
  const post = postFilter(params.post, postChoices);
  return {
    filter: { code, post },
    unknownCode: Boolean(params.code) && code === null,
    unknownPost: Boolean(params.post) && post === null,
  };
}

export function matchesCode(line: Pick<CashBookLine, "code">, code: CashBookCodeFilter | null): boolean {
  return !code || (line.code !== null && code.codes.has(line.code.code));
}

/**
 * Hoort de regel bij de post? Een kassa bij de post die ze aanvroeg (of
 * Jaarwerking), een vaste kassa bij haar post. Een eigen regel van Beheer heeft
 * geen post en past dus nooit.
 */
export function matchesPost(line: CashBookLine, post: string | null): boolean {
  if (!post) return true;
  if (line.source === "ENTRY") return false;
  if (line.source === "REGISTER" && post === YEARLY_EVENT_CHOICE) return isYearlyEvent(line);
  return line.groupId === post;
}

/** De regels in de periode die bij de filter passen, in de volgorde waarin ze binnenkwamen. */
export function filterCashBookLines<T extends CashBookLine>(
  lines: readonly T[],
  period: Pick<CashBookPeriod, "from" | "to">,
  filter: CashBookFilter,
): T[] {
  return lines.filter(
    (line) => inPeriod(line, period) && matchesCode(line, filter.code) && matchesPost(line, filter.post),
  );
}

/**
 * Wat een filter op een post weglaat, per code: de aankopen en ontvangsten in
 * de periode op de code van de filter, of zonder code op de codes van de
 * getoonde regels (een subcode telt mee onder haar hoofdrekening). Enkel codes
 * met minstens één weggelaten regel. Bewust per code en niet één getal voor de
 * post: een eigen regel hoort bij geen post, dus "zoveel regels van deze post
 * ontbreken" kan de site niet weten; "zoveel regels op deze code staan er niet
 * bij" wel.
 *
 * Aankopen en ontvangsten apart: de codes van een kassa zijn opbrengsten, en
 * een aankoop krijgt sinds WEBSITE-106 een kostencode. Op de codes van wat er
 * staat, vind je dus ontvangsten en hoogstens een oudere aankoop; het scherm
 * zegt welke, in plaats van "eigen regels" die naar aankopen klinken.
 */
export function hiddenEntriesByCode<T extends AccountingCodeRow>(
  lines: readonly CashBookLine[],
  shown: readonly Pick<CashBookLine, "code">[],
  period: Pick<CashBookPeriod, "from" | "to">,
  filter: CashBookFilter,
  all: readonly T[],
): Array<{ code: T; purchases: number; receipts: number }> {
  if (!filter.post) return [];
  const candidates = filter.code
    ? all.filter((code) => code.id === filter.code!.selected.id)
    : codesOfLines(shown, all);
  return candidates
    .map((code) => {
      const scope = codeFilter(code.id, all)!;
      let purchases = 0;
      let receipts = 0;
      for (const line of lines) {
        if (line.source !== "ENTRY" || !inPeriod(line, period) || !matchesCode(line, scope)) continue;
        if (line.kind === "PURCHASE") purchases += 1;
        else if (line.kind === "RECEIPT") receipts += 1;
      }
      return { code, purchases, receipts };
    })
    .filter((entry) => entry.purchases + entry.receipts > 0);
}

/**
 * De codes van de getoonde regels, om er met één klik op te filteren. Een
 * subcode valt weg wanneer haar hoofdrekening er zelf bij staat: die neemt ze
 * al mee.
 */
export function codesOfLines<T extends AccountingCodeRow>(
  lines: readonly Pick<CashBookLine, "code">[],
  all: readonly T[],
): T[] {
  const used = new Set(lines.flatMap((line) => (line.code ? [line.code.code] : [])));
  const found = all.filter((code) => used.has(code.code));
  const ids = new Set(found.map((code) => code.id));
  return found.filter((code) => !code.parentId || !ids.has(code.parentId));
}

// -----------------------------------------------------------------------------
// De totalen van een filter
// -----------------------------------------------------------------------------

/** Waar een regel vandaan komt: de soort van een eigen regel, of een kassa of vaste kassa. */
export type CashBookPart = CashBookKind | "REGISTER" | "PERMANENT";

export function linePart(line: CashBookLine): CashBookPart {
  return line.source === "ENTRY" ? line.kind : line.source;
}

export type CashBookFilterTotals = {
  /** Wat erbij kwam, positief. */
  inCents: number;
  /** Wat eraf ging, positief. */
  outCents: number;
  /** In min uit. */
  netCents: number;
  count: number;
  /** Per bron wat erbij kwam en wat eraf ging, enkel de bronnen die iets hebben. */
  inByPart: Partial<Record<CashBookPart, number>>;
  outByPart: Partial<Record<CashBookPart, number>>;
};

/**
 * De inkomsten en uitgaven van een gefilterde lijst, in plaats van een saldo.
 * Een kassa met verlies is een uitgave, zoals in de Excel.
 */
export function filterTotals(lines: readonly CashBookLine[]): CashBookFilterTotals {
  const totals: CashBookFilterTotals = { inCents: 0, outCents: 0, netCents: 0, count: lines.length, inByPart: {}, outByPart: {} };
  for (const line of lines) {
    const part = linePart(line);
    if (line.cents > 0) {
      totals.inCents += line.cents;
      totals.inByPart[part] = (totals.inByPart[part] ?? 0) + line.cents;
    } else if (line.cents < 0) {
      totals.outCents -= line.cents;
      totals.outByPart[part] = (totals.outByPart[part] ?? 0) - line.cents;
    }
  }
  totals.netCents = totals.inCents - totals.outCents;
  return totals;
}

// -----------------------------------------------------------------------------
// Links
// -----------------------------------------------------------------------------

/**
 * De query van een link naar het kasboek of zijn Excel, zonder lege waarden,
 * in een vaste volgorde: "jaar=2026&code=...&post=...".
 */
export function cashBookQuery(params: CashBookSearchParams): string {
  const query = new URLSearchParams();
  for (const key of ["jaar", "code", "post", "van", "tot"] as const) {
    const value = params[key];
    if (value) query.set(key, value);
  }
  const text = query.toString();
  return text ? `?${text}` : "";
}

/** De parameters van de filter (code en post), om mee te geven aan een link naar een ander jaar. */
export function filterParams(filter: CashBookFilter): Pick<CashBookSearchParams, "code" | "post"> {
  return { code: filter.code?.selected.id, post: filter.post ?? undefined };
}

/**
 * De naam van de Excel van een selectie: "Kasboek", de code, de post en de
 * periode. Tekens die een bestandsnaam op Windows of macOS niet verdraagt (een
 * "/" of ":" in de naam van een post), worden een spatie, zoals bij
 * `invoiceFileName`.
 */
export function selectionFileName(input: { code: string | null; post: string | null; from: Date; to: Date }): string {
  const label = [input.code, input.post, `${dayKey(input.from)} tot ${dayKey(input.to)}`]
    .filter(Boolean)
    .join(" ")
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `Kasboek ${label}.xlsx`;
}
