/**
 * Het kasboek van Beheer: wat er met het cash van de kring gebeurt. Beheer
 * geeft zelf in wat buiten de kassa's om gaat: cash naar de bank (storting),
 * van de bank (afhaling), iets met cash betaald (aankoop, altijd met een
 * factuur), of cash dat binnenkwam (ontvangst, altijd met een bewijs). Wat de
 * kassa's opbrachten, komt er vanzelf bij: elke getelde kassa en elke telling
 * van een vaste kassa is een regel, gelezen uit de telling zelf (december 2026).
 * Zie docs/design-decisions.md, "Het kasboek van Beheer" en "Kassa's in het
 * kasboek".
 *
 * Puur, zodat het scherm, de Excel en de tests dezelfde regels lezen. Het
 * formulier importeert dit bestand, dus geen prisma en niets van de server.
 */

import type { AccountingCodeAccepts } from "@/lib/accounting/codes";
import { countsTotalCents, normaliseCounts, type CashRegisterStatus } from "./kassa";
import { entryCashCents, isCheckpoint, resultsPerCheckpoint, sortEntries, type PermanentEntry } from "./permanent";

export type CashBookKind = "DEPOSIT" | "WITHDRAWAL" | "PURCHASE" | "RECEIPT";

export const CASH_BOOK_KINDS: readonly CashBookKind[] = ["WITHDRAWAL", "DEPOSIT", "PURCHASE", "RECEIPT"];

export function isCashBookKind(value: unknown): value is CashBookKind {
  return value === "DEPOSIT" || value === "WITHDRAWAL" || value === "PURCHASE" || value === "RECEIPT";
}

export function cashBookKindLabel(kind: CashBookKind, nl: boolean): string {
  return {
    DEPOSIT: nl ? "Storting" : "Deposit",
    WITHDRAWAL: nl ? "Afhaling" : "Withdrawal",
    PURCHASE: nl ? "Aankoop" : "Purchase",
    RECEIPT: nl ? "Ontvangst" : "Receipt",
  }[kind];
}

/**
 * Een aankoop heeft altijd een factuur en een ontvangst altijd een bewijs; een
 * storting of afhaling niet: daar staat de bank zelf garant voor.
 */
export function needsInvoice(kind: CashBookKind): boolean {
  return kind === "PURCHASE" || kind === "RECEIPT";
}

/**
 * Een aankoop en een ontvangst krijgen altijd een boekhoudcode (CODERING), een
 * afhaling en een storting nooit: dat geld verhuist enkel tussen de bank en de
 * kas. Zo vroeg Beheer het in december 2026 (Dopl WEBSITE-102).
 */
export function needsAccountingCode(kind: CashBookKind): boolean {
  return kind === "PURCHASE" || kind === "RECEIPT";
}

/**
 * Welke codes een regel aanbiedt: een aankoop een kostencode, een ontvangst
 * een opbrengst of een kost (statiegeld gaat vaak terug op de kostencode van de
 * drank). Gekozen in december 2026 (Dopl WEBSITE-106).
 */
export function cashBookCodeAccepts(kind: CashBookKind): AccountingCodeAccepts {
  return kind === "PURCHASE" ? "cost" : "both";
}

/**
 * Wat er bij het opslaan met het stuknummer (STUK) van een eigen regel gebeurt.
 * Enkel een regel met een upload (een factuur of een bewijs) heeft een STUK
 * (Dopl WEBSITE-101): dat nummer schrijft Beheer op het papier, en zo vindt de
 * boekhouder het stuk terug. Een afhaling of storting heeft geen papier en dus
 * geen nummer.
 *
 * - `keep`: de regel heeft al een nummer en blijft in haar boekjaar. Ook als ze
 *   intussen een storting werd: een nummer verdwijnt nooit, want het kan al op
 *   het papier of bij de boekhouders staan. De upload blijft dan ook hangen.
 * - `claim`: het volgende nummer van het boekjaar. Een nieuwe regel met een
 *   upload, een regel die naar een ander boekjaar verhuist, of een storting die
 *   een aankoop wordt en zo haar eerste upload krijgt. Die laatste krijgt haar
 *   nummer op het moment van aanpassen, dus niet in de volgorde van de datum.
 * - `none`: geen upload, geen nummer.
 */
export type PieceNumberStep = "keep" | "claim" | "none";

export function pieceNumberStep(input: {
  hasUpload: boolean;
  bookYear: number;
  before: { bookYear: number; pieceNumber: number | null } | null;
}): PieceNumberStep {
  const { hasUpload, bookYear, before } = input;
  if (before && before.pieceNumber !== null && before.bookYear === bookYear) return "keep";
  return hasUpload ? "claim" : "none";
}

/**
 * De naam waaronder een factuur of bewijs gedownload wordt: het STUK vooraan,
 * met nullen tot drie cijfers zodat een map in de volgorde van het STUK staat,
 * dan de dag en de omschrijving, en de extensie van het opgeladen bestand.
 * "Stuk 012 - 2026-11-03 - Leeggoed Colruyt.pdf", zo gekozen in december 2026
 * (Dopl WEBSITE-101). Zonder STUK enkel de dag en de omschrijving.
 */
export function invoiceFileName(input: {
  pieceNumber: number | null;
  /** De kalenderdag (`@db.Date`): middernacht UTC. */
  date: Date;
  description: string;
  /** De naam van het opgeladen bestand, voor de extensie als het type niets zegt. */
  invoiceName: string | null;
  invoiceMime: string | null;
}): string {
  const day = input.date.toISOString().slice(0, 10);
  const description = input.description
    // Tekens die een bestandsnaam op Windows of macOS niet verdraagt.
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, 80)
    .trim();
  const parts = [
    input.pieceNumber === null ? null : `Stuk ${String(input.pieceNumber).padStart(3, "0")}`,
    day,
    description || null,
  ].filter(Boolean);
  return `${parts.join(" - ")}${fileExtension(input.invoiceName, input.invoiceMime)}`;
}

const MIME_EXTENSIONS: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/heic": ".heic",
  "image/heif": ".heif",
  "image/gif": ".gif",
};

/**
 * Eerst het type van wat bewaard is: de upload hercodeert elke foto naar JPEG
 * (`lib/rekeningen/receiptUpload.ts`) maar houdt de oorspronkelijke naam, dus
 * "IMG_0412.HEIC" is in de opslag een JPEG. De naam enkel als het type niets zegt.
 */
function fileExtension(name: string | null, mime: string | null): string {
  const fromMime = MIME_EXTENSIONS[(mime ?? "").toLowerCase()];
  if (fromMime) return fromMime;
  const match = /\.([a-z0-9]{1,5})$/i.exec(name ?? "");
  return match ? `.${match[1].toLowerCase()}` : "";
}

/**
 * Wat de regel met het cash doet: een afhaling en een ontvangst komen erbij,
 * een storting en een aankoop gaan eraf. Het bedrag zelf staat altijd positief
 * in de database.
 */
export function cashEffectCents(entry: { kind: CashBookKind; amountCents: number }): number {
  return entry.kind === "WITHDRAWAL" || entry.kind === "RECEIPT" ? entry.amountCents : -entry.amountCents;
}

export type CashBookTotals = Record<CashBookKind, number> & {
  /** Wat de kassa's opbrachten (cash), de vaste kassa's inbegrepen. Kan negatief zijn. */
  REGISTERS: number;
  /** Alles samen: hoeveel cash er netto bijkwam. */
  netCents: number;
};

/** De totalen per soort, uit de regels van het kasboek. */
export function cashBookTotals(lines: ReadonlyArray<CashBookTotalsInput>): CashBookTotals {
  const totals: CashBookTotals = { DEPOSIT: 0, WITHDRAWAL: 0, PURCHASE: 0, RECEIPT: 0, REGISTERS: 0, netCents: 0 };
  for (const line of lines) {
    if ("amountCents" in line) {
      totals[line.kind] += line.amountCents;
      totals.netCents += cashEffectCents(line);
    } else if (line.source === "ENTRY") {
      totals[line.kind] += Math.abs(line.cents);
      totals.netCents += line.cents;
    } else {
      totals.REGISTERS += line.cents;
      totals.netCents += line.cents;
    }
  }
  return totals;
}

type CashBookTotalsInput = { kind: CashBookKind; amountCents: number } | CashBookLine;

// -----------------------------------------------------------------------------
// De regels van het kasboek
// -----------------------------------------------------------------------------

export type CashBookCode = { code: string; name: string };

type LineBase = {
  /** Uniek over de drie bronnen heen ("entry:<id>", "kassa:<id>", "vast:<id>"). */
  key: string;
  /** De id van de regel, de kassa of de regel van de vaste kassa. */
  id: string;
  /** De kalenderdag (`@db.Date`): middernacht UTC. */
  date: Date;
  /** Op dezelfde dag: de volgorde van ingeven. */
  createdAt: Date;
  /** STUK: enkel een eigen regel met een factuur of bewijs heeft er een (`pieceNumberStep`). */
  piece: number | null;
  /** CODERING. */
  code: CashBookCode | null;
  description: string;
  /** Wat de regel met het cash doet: positief erbij (inkomsten), negatief eraf (uitgaven). */
  cents: number;
};

export type CashBookLine =
  | (LineBase & {
      source: "ENTRY";
      kind: CashBookKind;
      note: string | null;
      createdByName: string | null;
      hasInvoice: boolean;
    })
  /**
   * Een kassa voor een activiteit: eindkassa min startkassa. Met de post die
   * ze aanvroeg, voor de filter op een post (`lib/kassas/cashBookFilter.ts`):
   * `groupId` is `null` bij Jaarwerking en bij een post die verwijderd werd.
   */
  | (LineBase & { source: "REGISTER"; groupId: string | null; postLabel: string })
  /** Een telling van een vaste kassa: de winst sinds de vorige. */
  | (LineBase & { source: "PERMANENT"; groupId: string });

export type CashBookLineSource = CashBookLine["source"];

/** Een eigen regel van Beheer, zoals ze uit de database komt. */
export type CashBookEntryInput = {
  id: string;
  kind: CashBookKind;
  date: Date;
  createdAt: Date;
  amountCents: number;
  description: string;
  note: string | null;
  /** `null` voor een regel zonder upload: die heeft geen STUK. */
  pieceNumber: number | null;
  accountingCode: CashBookCode | null;
  createdBy: { name: string } | null;
  invoiceKey: string | null;
};

export function entryLine(entry: CashBookEntryInput): CashBookLine {
  return {
    source: "ENTRY",
    key: `entry:${entry.id}`,
    id: entry.id,
    date: entry.date,
    createdAt: entry.createdAt,
    piece: entry.pieceNumber,
    code: entry.accountingCode,
    description: entry.description,
    cents: cashEffectCents(entry),
    kind: entry.kind,
    note: entry.note,
    createdByName: entry.createdBy?.name ?? null,
    hasInvoice: Boolean(entry.invoiceKey),
  };
}

/** Een kassa voor een activiteit, zoals ze uit de database komt. */
export type CashBookRegisterInput = {
  id: string;
  date: Date;
  createdAt: Date;
  activity: string;
  groupId: string | null;
  postLabel: string;
  /** JSON uit de database; `null` bij `endCounts` = nog niet geteld. */
  startCounts: unknown;
  endCounts: unknown;
  accountingCode: CashBookCode | null;
};

/**
 * Wat een kassa voor een activiteit in het kasboek zet: enkel het cash, de
 * eindkassa min de startkassa. Bancontact, Payconiq, de ticketverkoop en de
 * bonnen zijn geen cash en staan er niet in. Op de dag van de activiteit, zoals
 * Beheer het in haar rekenblad zette, en met dezelfde omschrijving: "Inkomsten",
 * de post en de activiteit ("Inkomsten Cultuur Quiz"). Staat de post al in de
 * naam van de activiteit, dan niet nog eens.
 *
 * `null` voor een kassa die nog niet geteld is (een niet getelde kassa is geen
 * lege kassa) en voor een kassa waar evenveel cash uit kwam als erin ging: daar
 * is niets te boeken. Een verlies is een uitgave.
 */
function registerTitle(register: Pick<CashBookRegisterInput, "activity" | "postLabel">): string {
  const activity = register.activity.trim();
  const post = register.postLabel.trim();
  if (!post || activity.toLocaleLowerCase("nl-BE").includes(post.toLocaleLowerCase("nl-BE"))) return activity;
  return `${post} ${activity}`;
}

export function registerLine(register: CashBookRegisterInput, nl: boolean): CashBookLine | null {
  if (register.endCounts === null || register.endCounts === undefined) return null;
  const cents =
    countsTotalCents(normaliseCounts(register.endCounts)) - countsTotalCents(normaliseCounts(register.startCounts));
  if (cents === 0) return null;
  return {
    source: "REGISTER",
    key: `kassa:${register.id}`,
    id: register.id,
    groupId: register.groupId,
    postLabel: register.postLabel,
    date: register.date,
    createdAt: register.createdAt,
    piece: null,
    code: register.accountingCode,
    description: `${nl ? "Inkomsten" : "Income"} ${registerTitle(register)}`,
    cents,
  };
}

/** Een post met een vaste kassa, met de code die Beheer haar gaf in de instellingen. */
export type CashBookPermanentPost = { groupId: string; name: string; code: CashBookCode | null };

/** "02/11" uit een `@db.Date`. */
function dayMonth(date: Date): string {
  return `${String(date.getUTCDate()).padStart(2, "0")}/${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Wat een vaste kassa in het kasboek zet: bij elke telling (en bij de teruggave
 * van de volledige kassa) de winst sinds de vorige, in cash. Dat is dezelfde
 * winst als per telling op de pagina van de vaste kassa (`resultsPerCheckpoint`):
 * de telling, plus wat de post afgaf, min wat Beheer meegaf, min de vorige
 * telling. Ook wanneer het geld nog bij de post ligt (bv. in de fakkluis): zo
 * vroeg Beheer het.
 *
 * Meegeven en teruggeven zijn zelf geen regel: dat geld blijft van VTK, het
 * verhuist enkel. Een telling zonder winst of verlies zet niets in het kasboek.
 */
export function permanentLines(
  entries: PermanentEntry[],
  post: CashBookPermanentPost,
  nl: boolean,
): CashBookLine[] {
  const sorted = sortEntries(entries);
  const results = resultsPerCheckpoint(sorted);
  return sorted.flatMap((entry): CashBookLine[] => {
    const result = results.get(entry.id);
    if (!result || result.resultCents === 0) return [];
    const since = result.opening ? ` ${nl ? "sinds" : "since"} ${dayMonth(result.opening.date)}` : "";
    const closing =
      entry.kind === "RETURNED" ? (nl ? ", volledige kassa terug" : ", full register returned") : "";
    return [
      {
        source: "PERMANENT",
        key: `vast:${entry.id}`,
        id: entry.id,
        groupId: post.groupId,
        date: entry.date,
        createdAt: entry.createdAt,
        piece: null,
        code: post.code,
        description: `${nl ? "Inkomsten" : "Income"} ${post.name}${since}${closing}`,
        cents: result.resultCents,
      },
    ];
  });
}

/**
 * Wat een vaste kassa bij het begin van `day` volgens haar tellingen bevat: wat
 * er bij de laatste telling voor die dag in zat, plus wat Beheer sindsdien
 * meegaf en min wat de post sindsdien afgaf. Niet wat er die ochtend echt in
 * zit: de eerste telling vanaf `day` zet de winst sinds die laatste telling
 * zelf in het kasboek, en wie het beginsaldo met de echte inhoud vult, telt de
 * winst van die dagen twee keer. Voor het beginsaldo in de instellingen.
 */
export function permanentBookValueAt(entries: PermanentEntry[], day: Date): number {
  const before = sortEntries(entries).filter((entry) => entry.date.getTime() < day.getTime());
  let value = 0;
  for (const entry of before) {
    if (isCheckpoint(entry)) value = entry.kind === "COUNT" ? entryCashCents(entry) : 0;
    else if (entry.kind === "HANDED_OUT") value += entryCashCents(entry);
    else if (entry.kind === "RETURNED") value -= entryCashCents(entry);
  }
  return value;
}

// -----------------------------------------------------------------------------
// Het saldo
// -----------------------------------------------------------------------------

/**
 * Waar het kasboek op de site begint: een dag en het saldo op die dag (bij het
 * begin ervan), uit het rekenblad dat Beheer tot dan bijhield. Wat ervoor ligt,
 * eigen regels en kassa's, telt niet mee. Zonder startdag telt alles en begint
 * het saldo bij nul.
 */
export type CashBookStart = { date: Date | null; openingCents: number };

export type BalancedLine = CashBookLine & {
  /** Het saldo na deze regel ("Totaal Kas"). */
  balanceCents: number;
};

/** Op datum, op dezelfde dag in de volgorde van ingeven. */
export function sortLines<T extends CashBookLine>(lines: readonly T[]): T[] {
  return [...lines].sort(
    (a, b) =>
      a.date.getTime() - b.date.getTime() ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.key.localeCompare(b.key),
  );
}

/** Telt deze regel mee? Enkel vanaf de startdag. */
export function countsFrom(line: Pick<CashBookLine, "date">, start: CashBookStart): boolean {
  return !start.date || line.date.getTime() >= start.date.getTime();
}

/** De regels vanaf de start, gesorteerd, met het saldo na elke regel. */
export function ledger(lines: readonly CashBookLine[], start: CashBookStart): BalancedLine[] {
  let balance = start.openingCents;
  return sortLines(lines.filter((line) => countsFrom(line, start))).map((line) => {
    balance += line.cents;
    return { ...line, balanceCents: balance };
  });
}

/** Het saldo bij het begin van een dag: het beginsaldo plus alles van de start tot de dag ervoor. */
export function balanceBefore(lines: readonly CashBookLine[], start: CashBookStart, day: Date): number {
  return lines
    .filter((line) => countsFrom(line, start) && line.date.getTime() < day.getTime())
    .reduce((sum, line) => sum + line.cents, start.openingCents);
}

// -----------------------------------------------------------------------------
// De status "Kasboek" van een kassa
// -----------------------------------------------------------------------------

/**
 * Zet de site de status "Kasboek" van deze kassa zelf? Voor elke kassa vanaf de
 * startdag van het kasboek (of elke kassa, zonder startdag). Een kassa van
 * daarvoor staat in het rekenblad dat Beheer tot dan bijhield, niet in het
 * kasboek van de site; daar blijft "Kasboek" iets wat Beheer met de hand kiest.
 */
export function bookedIsAutomatic(register: { date: Date }, startDate: Date | null): boolean {
  return !startDate || register.date.getTime() >= startDate.getTime();
}

/**
 * De status die een kassa toont (Dopl WEBSITE-102). Beheer zet een kassa met
 * de hand op "Doorgegeven"; staat ze daarna correct in het kasboek, dan toont
 * ze vanzelf "Kasboek", in het groen van het rekenblad. Correct betekent: ze is
 * geteld, ze heeft een boekhoudcode, en ze ligt niet voor de startdag. Haal je
 * de code weg, dan staat ze terug op "Doorgegeven". Niets hiervan wordt bewaard:
 * de status volgt de kassa, zodat ze nooit iets zegt wat niet meer klopt.
 *
 * Een kassa waar evenveel cash uit kwam als erin ging, zet geen regel in het
 * kasboek (`registerLine`), maar er valt ook niets te boeken: geteld en met een
 * code is ze af, en ze toont "Kasboek". Een kassa die met de hand al op
 * "Kasboek" stond, wordt vanaf de startdag behandeld als "Doorgegeven": ook zij
 * toont "Kasboek" pas met een code.
 */
export function shownCashRegisterStatus(
  register: { status: CashRegisterStatus; date: Date; counted: boolean; hasCode: boolean },
  startDate: Date | null,
): CashRegisterStatus {
  if (register.status !== "PASSED_ON" && register.status !== "BOOKED") return register.status;
  if (!bookedIsAutomatic(register, startDate)) return register.status;
  return register.counted && register.hasCode ? "BOOKED" : "PASSED_ON";
}

// -----------------------------------------------------------------------------
// Per maand, voor de Excel
// -----------------------------------------------------------------------------

/** Een kalendermaand; `month` is 1 tot 12. */
export type MonthKey = { year: number; month: number };

/** "2026-10" naar een maand, of null. */
export function parseMonthKey(raw: string | null | undefined): MonthKey | null {
  const match = /^(\d{4})-(\d{2})$/.exec(raw ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return month >= 1 && month <= 12 && year >= 2000 && year <= 2200 ? { year, month } : null;
}

/** "2026-10". */
export function monthKeyText(month: MonthKey): string {
  return `${month.year}-${String(month.month).padStart(2, "0")}`;
}

function monthIndex(month: MonthKey): number {
  return month.year * 12 + month.month - 1;
}

function monthOf(index: number): MonthKey {
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** De eerste dag van een maand, middernacht UTC zoals een `@db.Date`. */
export function monthStart(month: MonthKey): Date {
  return new Date(Date.UTC(month.year, month.month - 1, 1));
}

/** Hoeveel maanden één Excel hoogstens telt: een jaar, en een beetje speling. */
export const MAX_EXPORT_MONTHS = 13;

export type CashBookMonth = MonthKey & {
  /** "Voorgaand saldo". */
  openingCents: number;
  lines: BalancedLine[];
  incomeCents: number;
  /** Positief: wat eraf ging. */
  expenseCents: number;
  /** "Saldo". */
  closingCents: number;
};

/**
 * Het kasboek per maand, van `from` tot en met `to`, zoals het rekenblad van
 * Beheer: per maand de regels, het saldo na elke regel en het saldo van de
 * maand ervoor. Een maand die helemaal voor de startdag valt, staat er niet in:
 * daar zegt het kasboek van de site niets over.
 */
export function cashBookMonths(
  lines: readonly CashBookLine[],
  start: CashBookStart,
  from: MonthKey,
  to: MonthKey,
): CashBookMonth[] {
  const all = ledger(lines, start);
  const startMonth = start.date ? monthIndex({ year: start.date.getUTCFullYear(), month: start.date.getUTCMonth() + 1 }) : null;
  const first = Math.max(monthIndex(from), startMonth ?? monthIndex(from));
  const months: CashBookMonth[] = [];
  for (let index = first; index <= monthIndex(to); index++) {
    const month = monthOf(index);
    const begin = monthStart(month).getTime();
    const end = monthStart(monthOf(index + 1)).getTime();
    const openingCents = balanceBefore(lines, start, new Date(begin));
    const inMonth = all.filter((line) => line.date.getTime() >= begin && line.date.getTime() < end);
    const incomeCents = inMonth.reduce((sum, line) => sum + Math.max(line.cents, 0), 0);
    const expenseCents = inMonth.reduce((sum, line) => sum + Math.max(-line.cents, 0), 0);
    months.push({
      ...month,
      openingCents,
      lines: inMonth,
      incomeCents,
      expenseCents,
      closingCents: openingCents + incomeCents - expenseCents,
    });
  }
  return months;
}

// -----------------------------------------------------------------------------
// Instellingen (Setting `cashBook.config`)
// -----------------------------------------------------------------------------

export type CashBookConfig = {
  /** "YYYY-MM-DD": de dag waarop het kasboek van de site begint. `null` = nog niet ingesteld. */
  startDate: string | null;
  /** Het saldo bij het begin van die dag, in centen. */
  openingCents: number;
  /** Per post met een vaste kassa (`Group.id`) de boekhoudcode (`AccountingCode.id`) van haar inkomsten. */
  permanentCodes: Record<string, string>;
};

export const DEFAULT_CASH_BOOK_CONFIG: CashBookConfig = { startDate: null, openingCents: 0, permanentCodes: {} };

/**
 * Het eerste stuknummer staat niet in de instellingen: het is een eenmalige
 * opdracht aan de teller van het boekjaar van de startdag
 * (`raisePieceCounter`). Een stuknummer boven dit getal is een tikfout.
 */
export const MAX_FIRST_PIECE = 99_999;

/** Een eerste stuknummer uit het formulier: `null` als het leeg is, `undefined` als het geen geldig nummer is. */
export function parseFirstPiece(raw: string | null | undefined): number | null | undefined {
  const value = (raw ?? "").trim();
  if (!value) return null;
  if (!/^\d{1,6}$/.test(value)) return undefined;
  const piece = Number(value);
  return piece >= 1 && piece <= MAX_FIRST_PIECE ? piece : undefined;
}

/** Een beginsaldo boven dit bedrag is een tikfout, geen kas. */
export const MAX_OPENING_CENTS = 100_000_000;

/** "YYYY-MM-DD" naar middernacht UTC, of null bij een onbestaande dag of een jaar buiten 2000-2200 (zoals `parseMonthKey`). */
export function parseDay(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 2000 || year > 2200) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date
    : null;
}

export function parseCashBookConfig(raw: unknown): CashBookConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_CASH_BOOK_CONFIG;
  const value = raw as Record<string, unknown>;
  const startDate = parseDay(value.startDate) ? (value.startDate as string) : null;
  const opening = value.openingCents;
  const openingCents =
    typeof opening === "number" && Number.isInteger(opening) && opening >= 0 && opening <= MAX_OPENING_CENTS
      ? opening
      : 0;
  const permanentCodes: Record<string, string> = {};
  if (value.permanentCodes && typeof value.permanentCodes === "object") {
    for (const [groupId, codeId] of Object.entries(value.permanentCodes as Record<string, unknown>)) {
      if (groupId.length <= 60 && typeof codeId === "string" && codeId && codeId.length <= 60) {
        permanentCodes[groupId] = codeId;
      }
    }
  }
  return { startDate, openingCents, permanentCodes };
}

export function cashBookStart(config: CashBookConfig): CashBookStart {
  return { date: parseDay(config.startDate), openingCents: config.openingCents };
}
