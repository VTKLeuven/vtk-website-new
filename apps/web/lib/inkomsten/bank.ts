/**
 * Bankafschriften van KBC (CSV, één rekening per bestand), als pure functies:
 * lezen, de regels van providers herkennen, ze aan een uitbetaling koppelen,
 * en per rekening afstemmen met wat de site verwacht. Zie docs/inkomsten.md,
 * "Bankafschriften".
 *
 * Een afschrift bevat namen, rekeningnummers en mededelingen van leden. Daarom
 * houdt deze parser enkel de regels van SumUp, Payconiq, Mollie en Europabank
 * over, herkend aan de naam van de tegenpartij en nooit aan de mededeling (die
 * typt een lid zelf), en van die regels enkel de dag, het bedrag en de
 * referentie van de uitbetaling (bij Payconiq ook de dag en de Bulk ID uit de
 * mededeling, die bij de uitbetaling horen). Al de rest verlaat deze functie
 * niet, en het bestand zelf bewaart de site niet.
 */
import { brusselsYMD, parseYMD, shiftYMD, ymdKey } from "@/lib/brussels";
import { BANK_COLUMNS } from "./columns";
import { accountOn } from "./overview";
import {
  columnsOf,
  detectDelimiter,
  indexes,
  parseCsv,
  parseDecimalCents,
  parseLocalDateTime,
  recognises,
  type IncomeSourceCode,
} from "./parse";

export { BANK_COLUMNS };

/** De bronnen die op een afschrift staan: de exports, niet de overschrijvingen met de hand. */
export type BankProvider = Exclude<IncomeSourceCode, "TRANSFER">;

/** Een rekening zoals de site ze vergelijkt: hoofdletters, zonder spaties of punten. */
export function normaliseAccount(raw: string): string {
  return raw.replace(/[\s.]/g, "").toUpperCase();
}

/** De rechtsvorm achter de naam van een bedrijf: "N.V.", "B.V.", "Limited". */
const COMPANY = String.raw`(?:n\.?\s?v\.?|b\.?\s?v\.?|s\.?a\.?|ltd\.?|limited)`;

/**
 * De namen waaronder de providers op een afschrift van KBC staan: telkens de
 * naam van het bedrijf, nooit enkel het woord. Een lid dat Mollie of Sumup
 * heet, is zo geen provider: anders telde zijn overschrijving als een regel
 * van Mollie, en gaf de afstemming per rekening een vals verschil.
 */
const PROVIDER_NAMES: ReadonlyArray<[BankProvider, RegExp]> = [
  ["MOLLIE", new RegExp(String.raw`^(?:stichting\s+mollie\s+payments|mollie\s+(?:payments|${COMPANY}))(?:\s+${COMPANY})?$`)],
  ["SUMUP", new RegExp(String.raw`^sumup(?:\s+payments)?\s+${COMPANY}$`)],
  ["PAYCONIQ", new RegExp(String.raw`^(?:bancontact\s+company|payconiq\s+(?:international|belgium))(?:\s+${COMPANY})?$`)],
  ["EUROPABANK", new RegExp(String.raw`^europabank(?:\s+${COMPANY})?$`)],
];

/**
 * Van welke provider een regel komt, op de naam van de tegenpartij. Enkel
 * kennis over de providers, niets over de kring.
 */
export function bankProviderOf(counterparty: string): BankProvider | null {
  const name = counterparty.replace(/\s+/g, " ").trim().toLowerCase();
  if (!name) return null;
  return PROVIDER_NAMES.find(([, pattern]) => pattern.test(name))?.[0] ?? null;
}

/**
 * De referentie van de uitbetaling in de mededeling van een provider:
 * - SumUp: de hele mededeling ("MDA PID1317737"), zoals het Uitbetalingsnummer
 *   in de export; het nummer na PID komt bij meerdere accounts terug;
 * - Mollie: de referentie van de overschrijving ("REF T17112539.2608.01
 *   MOLLIE"), zoals in het balansrapport;
 * - Payconiq: het stuk na de dag ("20260917-PA...-NONE-..."), de payoutId uit
 *   de export die hem noemt;
 * - Europabank: het nummer na OV.REF., de OV-ref uit de export.
 */
export function bankReferenceOf(provider: BankProvider, message: string): string | null {
  const text = message.replace(/\s+/g, " ").trim();
  if (!text) return null;
  switch (provider) {
    case "SUMUP":
      return text.toUpperCase();
    case "MOLLIE":
      return /\d+\.\d{4}\.\d{2}/.exec(text)?.[0] ?? null;
    case "PAYCONIQ":
      return /^\d{8}-([A-Za-z0-9]+)(?:-|$)/.exec(text)?.[1]?.toUpperCase() ?? null;
    case "EUROPABANK":
      return /OV\.?\s*REF\.?\s*(\d+)/i.exec(text)?.[1]?.replace(/^0+(?=\d)/, "") ?? null;
  }
}

/**
 * Payconiq: wat de mededeling verder over de uitbetaling zegt
 * ("20260917-PA...-NONE-PQ-BULKRECON-..."). De dag vooraan is de dag van
 * Payconiq (`payconiqPayoutDay`), niet die van de overschrijving; de Bulk ID
 * staat er zoals in de mededeling, "NONE" wanneer de betalingen er geen
 * hadden. Null wat de mededeling niet noemt.
 */
export function payconiqMessageParts(message: string): { day: string | null; bulkId: string | null } {
  const text = message.replace(/\s+/g, " ").trim();
  const head = /^(\d{4})(\d{2})(\d{2})-[A-Za-z0-9]+(?:-|$)/.exec(text);
  const ymd = head ? `${head[1]}-${head[2]}-${head[3]}` : null;
  const bulk = /^\d{8}-[A-Za-z0-9]+-(.+?)-PQ-BULKRECON(?:-|$)/i.exec(text)?.[1]?.trim().toUpperCase();
  return { day: ymd && parseYMD(ymd) ? ymd : null, bulkId: bulk || null };
}

/**
 * De sleutel waarop een uitbetaling van de site en een bankregel elkaar vinden:
 * de bron en de referentie, met hoofdletters en spaties gelijkgetrokken. Een
 * payoutId van Payconiq staat in de export soms in kleine letters.
 */
export function payoutKey(source: BankProvider, reference: string): string {
  let text = reference.replace(/\s+/g, " ").trim().toUpperCase();
  if (source === "EUROPABANK") text = text.replace(/^0+(?=\d)/, "");
  return `${source}|${text}`;
}

export type ParsedBankLine = {
  /** "2026-09-17" */
  bookedOn: string;
  amountCents: number;
  provider: BankProvider;
  reference: string | null;
  /** Payconiq: de dag van Payconiq uit de mededeling ("2026-09-17"); anders null. */
  payoutDay: string | null;
  /** Payconiq: de Bulk ID uit de mededeling, "NONE" zonder; anders null. */
  bulkId: string | null;
  /** Dezelfde regel in twee afschriften krijgt dezelfde sleutel. */
  externalKey: string;
};

export type BankParseResult =
  | {
      ok: true;
      /** De eigen rekening uit het bestand, genormaliseerd. */
      account: string;
      /** De dagen die het afschrift dekt ("2026-08-01"), uit de bestandsnaam of de regels. */
      coveredFrom: string;
      coveredTo: string;
      /** Regels in het bestand, ook die van leden. */
      lineCount: number;
      lines: ParsedBankLine[];
    }
  | { ok: false; error: "EMPTY" | "BAD_ROW" | "MIXED_ACCOUNTS"; detail?: string };

/** Of een tekst een afschrift van KBC is, aan de kolomkoppen. */
export function recognisesBankStatement(text: string): boolean {
  const rows = parseCsv(text.slice(0, 4000), detectDelimiter(text));
  return rows.length > 0 && recognises(columnsOf(rows[0]), BANK_COLUMNS);
}

/**
 * De dagen in een bestandsnaam zoals KBC die geeft:
 * `BE00000000000000_01-08-2026_tot_30-09-2026.csv`.
 */
export function coveredFromFileName(fileName: string): { from: string; to: string } | null {
  const match = /(\d{2})-(\d{2})-(\d{4})_tot_(\d{2})-(\d{2})-(\d{4})/i.exec(fileName);
  if (!match) return null;
  const from = parseYMD(`${match[3]}-${match[2]}-${match[1]}`);
  const to = parseYMD(`${match[6]}-${match[5]}-${match[4]}`);
  if (!from || !to || ymdKey(from) > ymdKey(to)) return null;
  return { from: ymdKey(from), to: ymdKey(to) };
}

/**
 * Een korte, vaste hash (FNV-1a, twee keer 32 bits) in gewone JavaScript. Ze
 * hoeft enkel dezelfde regel in twee afschriften dezelfde sleutel te geven; de
 * dag en het bedrag staan er leesbaar voor.
 */
function hash(parts: string[]): string {
  const text = parts.join("␟");
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

/**
 * Een afschrift lezen. Enkel de regels van providers komen eruit; elke andere
 * regel telt enkel mee in `lineCount` en in de dagen die het afschrift dekt.
 */
export function parseBankStatement(text: string, fileName = ""): BankParseResult {
  const rows = parseCsv(text, detectDelimiter(text));
  if (rows.length < 2) return { ok: false, error: "EMPTY" };
  const c = indexes(columnsOf(rows[0]), BANK_COLUMNS);
  const accounts = new Set<string>();
  const lines: ParsedBankLine[] = [];
  const seen = new Map<string, number>();
  let first: string | null = null;
  let last: string | null = null;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const get = (index: number | undefined) => (index === undefined ? "" : (row[index] ?? ""));
    const account = normaliseAccount(get(c.account));
    const date = parseLocalDateTime(get(c.date));
    const amount = parseDecimalCents(get(c.amount));
    if (!account || !date || amount === null) return { ok: false, error: "BAD_ROW", detail: `regel ${i + 1}` };
    accounts.add(account);
    const day = ymdKey(date);
    if (!first || day < first) first = day;
    if (!last || day > last) last = day;

    const provider = bankProviderOf(get(c.counterparty));
    if (!provider) continue;
    const message = get(c.message);
    const base = `${day}:${amount}:${hash([account, get(c.statement).trim(), message.replace(/\s+/g, " ").trim()])}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    const payconiq = provider === "PAYCONIQ" ? payconiqMessageParts(message) : null;
    lines.push({
      bookedOn: day,
      amountCents: amount,
      provider,
      reference: bankReferenceOf(provider, message),
      payoutDay: payconiq?.day ?? null,
      bulkId: payconiq?.bulkId ?? null,
      externalKey: `${base}:${count}`,
    });
  }
  if (accounts.size > 1) return { ok: false, error: "MIXED_ACCOUNTS" };
  const [account] = accounts;
  const named = coveredFromFileName(fileName);
  return {
    ok: true,
    account,
    coveredFrom: named?.from ?? first!,
    coveredTo: named?.to ?? last!,
    lineCount: rows.length - 1,
    lines,
  };
}

// -----------------------------------------------------------------------------
// Koppelen
// -----------------------------------------------------------------------------

/** Waarom een regel van een provider geen uitbetaling op de site vond. */
export type UnmatchedReason =
  /** De mededeling heeft geen referentie die de site herkent. */
  | "NO_REFERENCE"
  /**
   * Payconiq: de site heeft verkopen zonder payoutId op die dag van Payconiq,
   * maar geen berekende uitbetaling op deze rekening komt exact op het bedrag.
   * Dan klopt meestal de rekening of het sluitingsuur van een kanaal niet.
   */
  | "PAYCONIQ_WITHOUT_PAYOUT_ID"
  /** Payconiq: meer dan één berekende uitbetaling komt exact op het bedrag, of één uitbetaling op meer dan één regel. */
  | "PAYCONIQ_AMBIGUOUS"
  /** Geen uitbetaling met die referentie: de export van die periode staat er (nog) niet. */
  | "NOT_FOUND";

/** Een uitbetaling die een bankregel (mee) betaalt, met haar deel van het bedrag. */
export type PayoutShare = { payoutKey: string; reference: string; amountCents: number };

export type BankMatch =
  | {
      payoutKey: string;
      reference: string;
      /**
       * Enkel wanneer de regel meer dan één uitbetaling betaalt (kanalen die
       * SumUp samen uitbetaalt): elke uitbetaling met haar deel, de eerste is
       * `payoutKey`. Zonder betaalt de regel enkel `payoutKey`, helemaal.
       */
      shares?: readonly PayoutShare[];
    }
  | { payoutKey: null; reason: UnmatchedReason };

/** Wat een regel betaalt: geen, één uitbetaling voor het hele bedrag, of elk haar deel. */
export function paidPayouts(match: BankMatch, amountCents: number): PayoutShare[] {
  if (match.payoutKey === null) return [];
  return match.shares ? [...match.shares] : [{ payoutKey: match.payoutKey, reference: match.reference, amountCents }];
}

/**
 * Een regel van een provider aan een uitbetaling van de site koppelen, op de
 * referentie: twee gelijke bedragen op een dag zijn geen uitzondering. Wat zo
 * niets vindt, krijgt in `matchBankLines` nog een tweede ronde op bedrag en dag
 * (SumUp zonder nummer, Payconiq zonder payoutId). `known` zijn de
 * uitbetalingen van de site, op `payoutKey`, met hun referentie zoals ze op de
 * site staat.
 */
export function matchBankLine(line: Pick<ParsedBankLine, "provider" | "reference">, known: ReadonlyMap<string, string>): BankMatch {
  if (!line.reference) return { payoutKey: null, reason: "NO_REFERENCE" };
  const key = payoutKey(line.provider, line.reference);
  const reference = known.get(key);
  if (reference !== undefined) return { payoutKey: key, reference };
  return { payoutKey: null, reason: "NOT_FOUND" };
}

/**
 * Een SumUp-uitbetaling zonder uitbetalingsnummer (de tussenlijst van 1
 * december 2026): het account en de dag, en wat er volgens de site naar de bank
 * ging, de som van haar regels (betalingen, terugbetalingen en kosten).
 */
export type SumUpDayPayout = {
  payoutKey: string;
  reference: string;
  /** De dag van de uitbetaling volgens de export, "2026-11-03". */
  paidOn: string;
  amountCents: number;
  /** De rekening van het kanaal op die dag, genormaliseerd; null = niet ingesteld. */
  account: string | null;
  /**
   * De groep van het kanaal (`payoutGroups`): kanalen die SumUp samen
   * uitbetaalt, delen er een. Uitbetalingen van één groep en dag zijn één
   * overschrijving. Zonder groep staat de uitbetaling alleen.
   */
  group?: string | null;
};

/**
 * De kanalen die SumUp samen uitbetaalt, als groepen: elk kanaal krijgt de
 * kleinste id van de kanalen waarmee het (via `payoutWithId`, in welke
 * richting ook) verbonden is. Een kanaal zonder koppeling is zijn eigen groep.
 * Ketens en lussen mogen: Instellingen laat ze niet toe, maar zo hangt de
 * uitkomst er niet van af.
 */
export function payoutGroups(channels: ReadonlyArray<{ id: string; payoutWithId: string | null }>): Map<string, string> {
  const parent = new Map<string, string>(channels.map((channel) => [channel.id, channel.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  for (const channel of channels) {
    if (!channel.payoutWithId || !parent.has(channel.payoutWithId)) continue;
    const [a, b] = [find(channel.id), find(channel.payoutWithId)];
    if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
  }
  return new Map(channels.map((channel) => [channel.id, find(channel.id)]));
}

/**
 * Voor Instellingen, per kanaal in een groep van `payoutGroups`: de andere
 * kanalen van die groep (`peers`), en welke daarvan vandaag niet dezelfde
 * rekening hebben (`otherAccount`; een kanaal zonder rekening telt mee, en een
 * kanaal dat zelf nog geen rekening heeft, krijgt een lege lijst: dat meldt
 * Instellingen al als "Nog geen rekening"). Eén
 * overschrijving komt op één rekening. Met twee verschillende rekeningen vindt
 * het afschrift de som nooit; zonder rekening koppelt ze wel, maar telt het
 * deel van dat kanaal in de aansluiting op geen enkele rekening mee, terwijl de
 * overschrijving het wel bevat. Een kanaal zonder groep staat er niet in.
 */
export function payoutGroupPeers(
  channels: ReadonlyArray<{ id: string; payoutWithId: string | null; account: string | null }>,
): Map<string, { peers: string[]; otherAccount: string[] }> {
  const groupOf = payoutGroups(channels);
  const accountOf = new Map(channels.map((channel) => [channel.id, channel.account ? normaliseAccount(channel.account) : null]));
  const result = new Map<string, { peers: string[]; otherAccount: string[] }>();
  for (const channel of channels) {
    const peers = channels.filter((other) => other.id !== channel.id && groupOf.get(other.id) === groupOf.get(channel.id));
    if (peers.length === 0) continue;
    const own = accountOf.get(channel.id);
    result.set(channel.id, {
      peers: peers.map((other) => other.id),
      otherAccount: own ? peers.filter((other) => accountOf.get(other.id) !== own).map((other) => other.id) : [],
    });
  }
  return result;
}

/**
 * Wat de tweede ronde van `matchBankLines` op de bank verwacht: per groep en
 * dag één overschrijving, met de uitbetalingen erin. Zonder groep is elke
 * uitbetaling er een.
 */
type SumUpDayTransfer = { paidOn: string; amountCents: number; accounts: Array<string | null>; payouts: SumUpDayPayout[] };

function sumUpDayTransfers(payouts: readonly SumUpDayPayout[]): Map<string, SumUpDayTransfer> {
  const transfers = new Map<string, SumUpDayTransfer>();
  for (const payout of [...payouts].sort((a, b) => a.reference.localeCompare(b.reference))) {
    const key = payout.group ? `${payout.group}|${payout.paidOn}` : payout.payoutKey;
    const transfer = transfers.get(key);
    if (transfer) {
      transfer.amountCents += payout.amountCents;
      transfer.payouts.push(payout);
      transfer.accounts.push(payout.account);
    } else {
      transfers.set(key, { paidOn: payout.paidOn, amountCents: payout.amountCents, accounts: [payout.account], payouts: [payout] });
    }
  }
  return transfers;
}

/**
 * Het sluitingsuur van Payconiq wanneer een kanaal er in Instellingen geen
 * heeft, in minuten na 00:00 UTC. Kennis over Payconiq, niet over de kring:
 * Payconiq sluit de dag standaard om middernacht af (in de documentatie "CET",
 * maar op de afschriften van augustus en september 2026 viel elke sticker exact
 * op 00:00 UTC, 02:00 in de Belgische zomer). Een webshop kan een ander uur
 * hebben; dat vult Beheer per kanaal in (`IncomeChannel.payoutCutoffMinutes`).
 */
export const PAYCONIQ_DEFAULT_CUTOFF_MINUTES = 0;

/** Een sluitingsuur als "10:00" (UTC). */
export function formatCutoff(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** "10:00" als minuten na middernacht, of null als het geen uur is. */
export function parseCutoff(raw: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

/**
 * Wat een kanaal bewaart voor het sluitingsuur dat Beheer intikt: null voor
 * leeg en voor de standaard van Payconiq zelf ("00:00"), zodat de standaard
 * nergens als eigen uur staat; "BAD" voor iets dat geen uur is.
 */
export function cutoffSetting(raw: string): number | null | "BAD" {
  if (!raw.trim()) return null;
  const minutes = parseCutoff(raw);
  if (minutes === null) return "BAD";
  return minutes === PAYCONIQ_DEFAULT_CUTOFF_MINUTES ? null : minutes;
}

/**
 * De dag van Payconiq waarin een betaling valt: de dag in UTC van het moment
 * min het sluitingsuur. De dag "2026-09-17" loopt van het sluitingsuur op 17
 * september tot het sluitingsuur op 18 september, en staat zo vooraan in de
 * mededeling ("20260917-PA..."). `payconiqDaySql` in bankServer.ts rekent
 * hetzelfde in SQL.
 */
export function payconiqPayoutDay(occurredAt: Date, cutoffMinutes: number): string {
  return new Date(occurredAt.getTime() - cutoffMinutes * 60_000).toISOString().slice(0, 10);
}

/**
 * De bankdag waarop de uitbetaling van een dag van Payconiq verwacht wordt: de
 * eerste bankdag vanaf de Brusselse dag waarop die dag sluit. Voor 00:00 en
 * 10:00 UTC is dat de bankdag na de dag zelf (zo stond elke regel van augustus
 * en september 2026 op het afschrift); sluit een kanaal laat genoeg om in
 * Brussel al de dag erna te zijn, dan een dag later.
 */
export function payconiqBankDay(day: string, cutoffMinutes: number): string {
  const ymd = parseYMD(day)!;
  const closes = new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day + 1) + cutoffMinutes * 60_000);
  const closingDay = ymdKey(brusselsYMD(closes));
  return isBankingDay(closingDay) ? closingDay : nextBankingDay(closingDay);
}

/**
 * Een Payconiq-uitbetaling zonder payoutId, zoals de site ze uitrekent: alles
 * op één rekening met hetzelfde sluitingsuur, op één dag van Payconiq. Zo
 * bundelt Payconiq ze (en apart per Bulk ID, als een betaling er een heeft).
 */
export type PayconiqDayPayout = {
  payoutKey: string;
  reference: string;
  /** De dag van Payconiq, "2026-09-17", zoals vooraan in de mededeling. */
  day: string;
  /** De verwachte bankdag (`payconiqBankDay`): enkel voor een regel zonder dag in de mededeling. */
  bankDay: string;
  /** De som van alle regels: Payconiq houdt geen kosten in. */
  amountCents: number;
  /**
   * De rekening van de kanalen op die dag, genormaliseerd. Null = het kanaal
   * heeft geen rekening: zo'n uitbetaling koppelt nooit, maar zegt wel dat de
   * site die dag verkopen zonder payoutId heeft.
   */
  account: string | null;
  bulkId: string | null;
};

/** De sleutel van zo'n uitbetaling; ze staat op geen enkele transactie. */
export function payconiqDayPayoutKey(input: { account: string; day: string; cutoffMinutes: number; bulkId: string | null }): {
  payoutKey: string;
  reference: string;
} {
  const reference = `${input.account} ${input.day} ${formatCutoff(input.cutoffMinutes)} UTC${input.bulkId ? ` ${input.bulkId}` : ""}`;
  return { payoutKey: payoutKey("PAYCONIQ", reference), reference };
}

/** Een som Payconiq-transacties per kanaal, Bulk ID, dag van Payconiq en payoutId (null = zonder). */
export type PayconiqDayGroup = {
  channelId: string;
  bulkId: string | null;
  day: string;
  payoutReference: string | null;
  amountCents: number;
};

export type PayconiqChannelInfo = {
  id: string;
  cutoffMinutes: number;
  accounts: ReadonlyArray<{ from: string; bankAccount: string }>;
};

/**
 * De Payconiq-uitbetalingen zonder payoutId: per rekening (op de dag van
 * Payconiq), sluitingsuur, dag van Payconiq en Bulk ID, de som van alle
 * transacties. Eén functie voor het koppelen en de afstemming, zodat beide
 * dezelfde uitbetaling zien.
 *
 * Heeft een transactie van zo'n dag wel een payoutId (een export met payoutId
 * die midden in de dag begint, of een dag die over twee exports loopt), dan
 * rekent de site die dag niet uit: de bankregel vindt haar dan al op de
 * referentie, en de transacties zonder payoutId horen bij die uitbetaling
 * (`payoutOf`). Een deelsom zou anders als eigen uitbetaling blijven staan.
 *
 * Een kanaal zonder rekening bundelt de site niet met andere: het krijgt een
 * eigen uitbetaling zonder rekening, die niets koppelt.
 */
export function payconiqDays(
  groups: readonly PayconiqDayGroup[],
  channels: readonly PayconiqChannelInfo[],
): {
  payouts: PayconiqDayPayout[];
  /** De uitbetaling van een groep zonder payoutId (`payoutKey`), of null als het kanaal geen rekening heeft of de dag meer dan één payoutId noemt. */
  payoutOf: (group: Pick<PayconiqDayGroup, "channelId" | "bulkId" | "day">) => string | null;
} {
  const byId = new Map(channels.map((channel) => [channel.id, channel]));
  const bucketOf = (group: Pick<PayconiqDayGroup, "channelId" | "bulkId" | "day">) => {
    const channel = byId.get(group.channelId);
    if (!channel) return null;
    const found = accountOn(channel.accounts, group.day);
    const account = found ? normaliseAccount(found) : null;
    const { payoutKey: key, reference } = account
      ? payconiqDayPayoutKey({ account, day: group.day, cutoffMinutes: channel.cutoffMinutes, bulkId: group.bulkId })
      : payconiqDayPayoutKey({ account: `(${channel.id})`, day: group.day, cutoffMinutes: channel.cutoffMinutes, bulkId: group.bulkId });
    return { key, reference, account, channel };
  };
  const buckets = new Map<string, PayconiqDayPayout>();
  const references = new Map<string, Set<string>>();
  for (const group of groups) {
    const bucket = bucketOf(group);
    if (!bucket) continue;
    if (group.payoutReference) {
      const set = references.get(bucket.key) ?? new Set<string>();
      set.add(payoutKey("PAYCONIQ", group.payoutReference));
      references.set(bucket.key, set);
      continue;
    }
    const known = buckets.get(bucket.key);
    if (known) known.amountCents += group.amountCents;
    else {
      buckets.set(bucket.key, {
        payoutKey: bucket.key,
        reference: bucket.reference,
        day: group.day,
        bankDay: payconiqBankDay(group.day, bucket.channel.cutoffMinutes),
        amountCents: group.amountCents,
        account: bucket.account,
        bulkId: group.bulkId,
      });
    }
  }
  return {
    payouts: [...buckets.values()].filter((payout) => !references.has(payout.payoutKey)),
    payoutOf: (group) => {
      const bucket = bucketOf(group);
      if (!bucket?.account) return null;
      const known = references.get(bucket.key);
      if (!known) return bucket.key;
      return known.size === 1 ? [...known][0] : null;
    },
  };
}

type MatchableLine = Pick<ParsedBankLine, "provider" | "reference" | "bookedOn" | "amountCents"> &
  Partial<Pick<ParsedBankLine, "payoutDay" | "bulkId">> & { account: string };

/**
 * Elke regel aan een uitbetaling koppelen, in twee rondes.
 *
 * 1. Op de referentie (`matchBankLine`), zoals voor elke provider.
 * 2. Een regel van SumUp of Payconiq die zo niets vond, op bedrag en dag, tegen
 *    de uitbetalingen die de site zelf uitrekent en die nog geen regel hebben:
 *    - SumUp zonder nummer (de tussenlijst): de regel staat op de dag van de
 *      uitbetaling of de bankdag erna, en heeft het kanaal een rekening, dan
 *      moet het die van het afschrift zijn. Kanalen die SumUp samen
 *      uitbetaalt (dezelfde `group`), tellen per dag samen als één
 *      uitbetaling; zo'n regel betaalt ze allemaal (`shares`);
 *    - Payconiq zonder payoutId: de regel staat op de rekening van de
 *      uitbetaling, en de dag in haar mededeling is haar dag van Payconiq (zie
 *      `matchPayconiqDays`).
 *    Het bedrag moet exact gelijk zijn, en enkel wanneer de regel precies één
 *    uitbetaling vindt én die uitbetaling precies die ene regel: twee gelijke
 *    bedragen laten beide ongekoppeld.
 *
 * Dat zijn de enige uitzonderingen op "op de referentie": SumUp betaalt een
 * account hoogstens één keer per dag uit en zegt die dag in de export, en
 * Payconiq bundelt per rekening en sluitingsuur, betaalt elke dag apart uit en
 * zet die dag in de mededeling. Zie docs/design-decisions.md, "Online inkomsten".
 */
export function matchBankLines(
  lines: readonly MatchableLine[],
  known: ReadonlyMap<string, string>,
  sumUpDayPayouts: readonly SumUpDayPayout[] = [],
  payconiqDayPayouts: readonly PayconiqDayPayout[] = [],
): BankMatch[] {
  const matches = lines.map((line) => matchBankLine(line, known));
  matchPayconiqDays(lines, matches, payconiqDayPayouts);
  if (sumUpDayPayouts.length === 0) return matches;

  const taken = new Set(matches.flatMap((match) => (match.payoutKey ? [match.payoutKey] : [])));
  const open = [...sumUpDayTransfers(sumUpDayPayouts.filter((payout) => !taken.has(payout.payoutKey)))];
  const candidates = new Map<number, Array<[string, SumUpDayTransfer]>>();
  const linesPerTransfer = new Map<string, number>();
  lines.forEach((line, index) => {
    if (line.provider !== "SUMUP" || matches[index].payoutKey !== null) return;
    const found = open.filter(
      ([, transfer]) =>
        transfer.amountCents === line.amountCents &&
        transfer.accounts.every((account) => account === null || account === line.account) &&
        (line.bookedOn === transfer.paidOn || line.bookedOn === nextBankingDay(transfer.paidOn)),
    );
    candidates.set(index, found);
    for (const [key] of found) linesPerTransfer.set(key, (linesPerTransfer.get(key) ?? 0) + 1);
  });
  for (const [index, found] of candidates) {
    if (found.length !== 1 || linesPerTransfer.get(found[0][0]) !== 1) continue;
    const [first, ...others] = found[0][1].payouts;
    matches[index] = others.length
      ? {
          payoutKey: first.payoutKey,
          reference: first.reference,
          shares: [first, ...others].map(({ payoutKey, reference, amountCents }) => ({ payoutKey, reference, amountCents })),
        }
      : { payoutKey: first.payoutKey, reference: first.reference };
  }
  return matches;
}

/**
 * De tweede ronde voor Payconiq (zie `matchBankLines`). Een regel die op haar
 * referentie niets vond, tegen de berekende uitbetalingen op dezelfde rekening
 * met exact hetzelfde bedrag:
 *
 * - op de dag in haar mededeling ("20260917-PA..."): dat is de dag van
 *   Payconiq, ook als de overschrijving later komt, en drie gelijke bedragen
 *   van vrijdag, zaterdag en zondag op één maandag blijven zo uit elkaar;
 * - een regel die van vóór die dag op de site staat (`payoutDay` leeg), op de
 *   verwachte bankdag (`payconiqBankDay`); laad het afschrift opnieuw op en ze
 *   krijgt de dag uit haar mededeling.
 *
 * Vindt een regel er meer dan één, dan beslist de Bulk ID in haar mededeling,
 * als die er staat; anders blijft ze ongekoppeld. Een regel zonder referentie
 * die de site herkent, is geen uitbetaling van Payconiq zoals die er altijd
 * uitzien en blijft buiten deze ronde.
 *
 * Wat ongekoppeld blijft, krijgt zijn eigen reden: `PAYCONIQ_AMBIGUOUS` als er
 * meer dan één paste, `PAYCONIQ_WITHOUT_PAYOUT_ID` als de site die dag nog
 * verkopen zonder payoutId heeft (op welke rekening ook), en anders blijft het
 * `NOT_FOUND`: dan ontbreekt de export van die dagen. Vult `matches` aan.
 */
function matchPayconiqDays(lines: readonly MatchableLine[], matches: BankMatch[], payouts: readonly PayconiqDayPayout[]): void {
  const takenBefore = new Set(matches.flatMap((match) => (match.payoutKey ? [match.payoutKey] : [])));
  const byDay = new Map<string, PayconiqDayPayout[]>();
  const byBankDay = new Map<string, PayconiqDayPayout[]>();
  const push = (map: Map<string, PayconiqDayPayout[]>, key: string, payout: PayconiqDayPayout) => {
    const list = map.get(key);
    if (list) list.push(payout);
    else map.set(key, [payout]);
  };
  for (const payout of payouts) {
    if (payout.account === null || takenBefore.has(payout.payoutKey)) continue;
    push(byDay, `${payout.account}|${payout.day}|${payout.amountCents}`, payout);
    push(byBankDay, `${payout.account}|${payout.bankDay}|${payout.amountCents}`, payout);
  }
  const candidates = new Map<number, PayconiqDayPayout[]>();
  const linesPerPayout = new Map<string, number>();
  lines.forEach((line, index) => {
    const match = matches[index];
    if (line.provider !== "PAYCONIQ" || match.payoutKey !== null || match.reason === "NO_REFERENCE") return;
    let found = line.payoutDay
      ? (byDay.get(`${line.account}|${line.payoutDay}|${line.amountCents}`) ?? [])
      : (byBankDay.get(`${line.account}|${line.bookedOn}|${line.amountCents}`) ?? []);
    if (found.length > 1 && line.bulkId) {
      const bulkId = line.bulkId.toUpperCase() === "NONE" ? null : line.bulkId.toUpperCase();
      const narrowed = found.filter((payout) => (payout.bulkId?.toUpperCase() ?? null) === bulkId);
      if (narrowed.length > 0) found = narrowed;
    }
    candidates.set(index, found);
    for (const payout of found) linesPerPayout.set(payout.payoutKey, (linesPerPayout.get(payout.payoutKey) ?? 0) + 1);
  });
  for (const [index, found] of candidates) {
    if (found.length !== 1 || linesPerPayout.get(found[0].payoutKey) !== 1) continue;
    matches[index] = { payoutKey: found[0].payoutKey, reference: found[0].reference };
  }

  const taken = new Set(matches.flatMap((match) => (match.payoutKey ? [match.payoutKey] : [])));
  const openDays = new Set<string>();
  const openBankDays = new Set<string>();
  for (const payout of payouts) {
    if (taken.has(payout.payoutKey)) continue;
    openDays.add(payout.day);
    openBankDays.add(payout.bankDay);
  }
  for (const [index, found] of candidates) {
    if (matches[index].payoutKey !== null) continue;
    const line = lines[index];
    if (found.length > 0) matches[index] = { payoutKey: null, reason: "PAYCONIQ_AMBIGUOUS" };
    else if (line.payoutDay ? openDays.has(line.payoutDay) : openBankDays.has(line.bookedOn)) {
      matches[index] = { payoutKey: null, reason: "PAYCONIQ_WITHOUT_PAYOUT_ID" };
    }
  }
}

// -----------------------------------------------------------------------------
// De volgende bankdag
// -----------------------------------------------------------------------------

/** Paaszondag van een jaar (Gregoriaans, het algoritme van Meeus). */
function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Of de banken die dag overschrijven: geen weekend en geen sluitingsdag van
 * TARGET2 (1 januari, Goede Vrijdag, Paasmaandag, 1 mei, 25 en 26 december).
 */
export function isBankingDay(day: string): boolean {
  const ymd = parseYMD(day);
  if (!ymd) return false;
  const weekday = new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day)).getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  const md = day.slice(5);
  if (md === "01-01" || md === "05-01" || md === "12-25" || md === "12-26") return false;
  const sunday = parseYMD(easter(ymd.year))!;
  return day !== ymdKey(shiftYMD(sunday, -2)) && day !== ymdKey(shiftYMD(sunday, 1));
}

/**
 * De bankdag na een verkoop: zo betalen SumUp, Payconiq en Europabank uit
 * (gezien op de afschriften van het derde kwartaal van 2026: een verkoop op
 * vrijdag, zaterdag of zondag staat er maandag). Een schatting: de dag van een
 * gekoppelde bankregel of van de uitbetaling zelf gaat altijd voor.
 */
export function nextBankingDay(day: string): string {
  let ymd = shiftYMD(parseYMD(day)!, 1);
  while (!isBankingDay(ymdKey(ymd))) ymd = shiftYMD(ymd, 1);
  return ymdKey(ymd);
}

// -----------------------------------------------------------------------------
// Per rekening afstemmen
// -----------------------------------------------------------------------------

/** Een transactie van SumUp, Payconiq of Europabank, voor de afstemming. */
export type ReconRow = {
  source: Exclude<BankProvider, "MOLLIE">;
  /**
   * De rekening van het kanaal, genormaliseerd; null = niet ingesteld. Op de
   * dag van de verkoop, en bij Payconiq op haar dag van Payconiq: Payconiq
   * betaalt een dag in één keer uit, naar één rekening.
   */
  account: string | null;
  /** De Brusselse kalenderdag van de verkoop: daarop telt ze in een periode. */
  saleDay: string;
  /** Elke regel, ook wat niet meetelt en de kosten: het geld kwam toch op de bank, of ging eraf. */
  amountCents: number;
  /** De sleutel van haar uitbetaling (`payoutKey`), of null. */
  payout: string | null;
  /**
   * Payconiq: de verwachte bankdag van haar dag van Payconiq
   * (`payconiqBankDay`). De schatting is dan die dag, en niet de bankdag na de
   * verkoopdag: een sticker om 01:00 of het ticketsysteem om 9:00 hoort bij de
   * dag ervoor.
   */
  bankDay?: string;
  /** Aantal onderliggende transacties wanneer de rijen al per dag/uitbetaling gegroepeerd zijn. */
  count?: number;
};

/** Een overschrijving van Mollie: die vergelijkt de afstemming, niet de betalingen erachter. */
export type ReconTransfer = { account: string | null; paidOn: string; amountCents: number; payout: string };

/**
 * Een bankregel, zonder dubbels, met haar koppeling. `alsoPays`: de andere
 * uitbetalingen die dezelfde regel betaalt (kanalen die SumUp samen uitbetaalt).
 */
export type ReconLine = { account: string; bookedOn: string; amountCents: number; payout: string | null; alsoPays?: readonly string[] };

export type ReconPart = { cents: number; count: number; estimated: number };

export type AccountRecon = {
  account: string;
  /** Een afschrift dekt elke dag van de periode: pas dan is er een oordeel. */
  covered: boolean;
  /** Verkocht in de periode (SumUp, Payconiq, Europabank), alles samen. */
  sold: ReconPart;
  /** Verkocht in de periode, op de bank na de periode. */
  laterOut: ReconPart;
  /** Op de bank in de periode, verkocht ervoor. */
  earlierIn: ReconPart;
  /** De overschrijvingen van Mollie op de bank in de periode. */
  mollie: ReconPart;
  expected: number;
  /** Wat de regels van providers op het afschrift samen zijn. */
  bank: number;
  bankCount: number;
  difference: number;
  /** Overschrijvingen met de hand: geen regel van een provider, dus enkel ter info. */
  byHand: number;
};

/**
 * Per rekening: wat de site verwacht op de bank in de periode, naast wat de
 * regels van providers op het afschrift zijn.
 *
 *   verwacht = verkocht in de periode
 *            - verkocht in de periode, op de bank erna
 *            + verkocht ervoor, op de bank in de periode
 *            + de overschrijvingen van Mollie in de periode
 *
 * Een verkoop telt in de periode van haar kalenderdag (Beheer, november 2026),
 * maar haar geld komt een bankdag later: wat op de laatste dag(en) verkocht
 * werd, staat op het afschrift van de volgende periode, en de eerste dagen van
 * deze brengen het geld van de vorige. Dat zijn geen verschillen; pas wat
 * overblijft, is er een. Per regel en niet per uitbetaling: één uitbetaling kan
 * verkopen van twee periodes dragen.
 *
 * De dag waarop een regel op de bank komt: die van de bankregel van haar
 * uitbetaling, anders de dag van de uitbetaling zelf (SumUp, Europabank), en
 * anders een schatting (`estimated`): bij Payconiq de verwachte bankdag van
 * haar dag van Payconiq (`ReconRow.bankDay`), en anders de bankdag na de
 * verkoopdag.
 */
export function reconcileAccounts(input: {
  /** "2026-07-01" en "2026-09-30" */
  from: string;
  to: string;
  rows: readonly ReconRow[];
  transfers: readonly ReconTransfer[];
  /** De dag van een uitbetaling volgens de provider, op `payoutKey`. */
  payoutDays: ReadonlyMap<string, string>;
  lines: readonly ReconLine[];
  /** Per rekening de dagen die een afschrift dekt. */
  coverage: ReadonlyMap<string, ReadonlyArray<{ from: string; to: string }>>;
  /** Overschrijvingen met de hand in de periode, per rekening. */
  byHand: ReadonlyMap<string, number>;
}): AccountRecon[] {
  const lineDay = new Map<string, string>();
  for (const line of input.lines) {
    if (!line.payout) continue;
    for (const payout of [line.payout, ...(line.alsoPays ?? [])]) {
      const known = lineDay.get(payout);
      if (!known || line.bookedOn < known) lineDay.set(payout, line.bookedOn);
    }
  }
  const inPeriod = (day: string) => input.from <= day && day <= input.to;
  const empty = (): ReconPart => ({ cents: 0, count: 0, estimated: 0 });
  const result = new Map<string, AccountRecon>();
  const accountOf = (account: string) => {
    let recon = result.get(account);
    if (!recon) {
      recon = {
        account,
        covered: isCovered(input.coverage.get(account) ?? [], input.from, input.to),
        sold: empty(),
        laterOut: empty(),
        earlierIn: empty(),
        mollie: empty(),
        expected: 0,
        bank: 0,
        bankCount: 0,
        difference: 0,
        byHand: input.byHand.get(account) ?? 0,
      };
      result.set(account, recon);
    }
    return recon;
  };
  const add = (part: ReconPart, cents: number, estimated: boolean, count = 1) => {
    part.cents += cents;
    part.count += count;
    if (estimated) part.estimated += count;
  };
  const nextBankDayCache = new Map<string, string>();
  const cachedNextBankingDay = (day: string) => {
    let next = nextBankDayCache.get(day);
    if (next === undefined) {
      next = nextBankingDay(day);
      nextBankDayCache.set(day, next);
    }
    return next;
  };

  for (const row of input.rows) {
    if (!row.account) continue;
    const real = row.payout ? (lineDay.get(row.payout) ?? input.payoutDays.get(row.payout)) : undefined;
    const bankDay = real ?? row.bankDay ?? cachedNextBankingDay(row.saleDay);
    const estimated = real === undefined;
    const sold = inPeriod(row.saleDay);
    const banked = inPeriod(bankDay);
    if (!sold && !(banked && row.saleDay < input.from)) continue;
    const recon = accountOf(row.account);
    const count = row.count ?? 1;
    if (sold) add(recon.sold, row.amountCents, false, count);
    if (sold && bankDay > input.to) add(recon.laterOut, row.amountCents, estimated, count);
    if (!sold && banked && row.saleDay < input.from) add(recon.earlierIn, row.amountCents, estimated, count);
  }
  for (const transfer of input.transfers) {
    if (!transfer.account) continue;
    const bankDay = lineDay.get(transfer.payout) ?? transfer.paidOn;
    if (!inPeriod(bankDay)) continue;
    add(accountOf(transfer.account).mollie, transfer.amountCents, false);
  }
  for (const line of input.lines) {
    if (!inPeriod(line.bookedOn)) continue;
    const recon = accountOf(line.account);
    recon.bank += line.amountCents;
    recon.bankCount += 1;
  }
  for (const [account] of input.byHand) accountOf(account);
  for (const recon of result.values()) {
    recon.expected = recon.sold.cents - recon.laterOut.cents + recon.earlierIn.cents + recon.mollie.cents;
    recon.difference = recon.bank - recon.expected;
  }
  return [...result.values()].sort((a, b) => a.account.localeCompare(b.account));
}

/** Of de afschriften samen elke dag van `from` tot en met `to` dekken. */
export function isCovered(ranges: ReadonlyArray<{ from: string; to: string }>, from: string, to: string): boolean {
  let reached = from;
  for (const range of [...ranges].sort((a, b) => a.from.localeCompare(b.from))) {
    if (range.from > reached) break;
    if (range.to >= reached) reached = ymdKey(shiftYMD(parseYMD(range.to)!, 1));
    if (reached > to) return true;
  }
  return reached > to;
}
