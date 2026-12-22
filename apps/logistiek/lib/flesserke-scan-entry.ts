// Puur, zonder server-only: de scanner in de browser en de tests gebruiken dit.

import { normalizeBarcode } from './flesserke-barcode';

/**
 * Snel invullen bij het scannen van voorraad (M2, M31): de vervaldatum als
 * cijfers, het aantal dat oploopt met elke scan van dezelfde code, en een
 * scanner die als toetsenbord in een ander veld tikt.
 *
 * Wie na een evenement twintig blikjes scant, staat met een telefoon in de ene
 * hand en een blik in de andere. Een datumkiezer van de browser is daar drie
 * tikken per veld; zes cijfers op het numerieke toetsenbord zijn dat niet.
 */

/** Het hoogste aantal per lading, zoals de server het toelaat. */
export const MAX_SCAN_QUANTITY = 10_000;

// ---------------------------------------------------------------------------
// Vervaldatum

/**
 * De cijfers van een vervaldatum zoals ze in het veld staan: "150327" is
 * 15/03/2027. Het veld bewaart enkel cijfers en zet de schuine strepen er zelf
 * tussen (`formatExpiryDigits`), zodat een telefoon het numerieke toetsenbord
 * kan tonen.
 */
export const MAX_EXPIRY_DIGITS = 8;

export type ExpiryParse =
  /** Nog niets ingevuld. */
  | { status: 'empty' }
  /** Halverwege: nog geen volledige datum, maar ook niet fout. */
  | { status: 'partial' }
  /** Volledig, maar geen bestaande dag (31/02, maand 13). */
  | { status: 'invalid' }
  | { status: 'valid'; iso: string; yearGuessed: boolean };

/** Schrijft de cijfers met schuine strepen, terwijl je typt: "15032" wordt "15/03/2". */
export function formatExpiryDigits(digits: string): string {
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

const SEPARATOR = /[/.\-\s]$/;

/**
 * Wat er na een toetsaanslag in het veld staat, terug naar cijfers.
 *
 * - Cijfers typen of plakken: enkel de cijfers tellen, hoogstens acht.
 * - Een eigen scheidingsteken na één cijfer vult aan met een nul: "1/" wordt
 *   "01", zodat "1/3/27" ook werkt.
 * - Enkel een schuine streep wissen die het veld zelf zette, wist ook een
 *   cijfer; anders zet het veld de streep meteen terug en lijkt backspace stuk.
 */
export function nextExpiryDigits(previous: string, typed: string): string {
  const shown = formatExpiryDigits(previous);
  if (typed.length > shown.length && SEPARATOR.test(typed)) {
    if (previous.length === 1) return `0${previous}`;
    if (previous.length === 3) return `${previous.slice(0, 2)}0${previous[2]}`;
    return previous;
  }
  const digits = typed.replace(/\D/g, '').slice(0, MAX_EXPIRY_DIGITS);
  if (digits === previous && typed.length < shown.length) return previous.slice(0, -1);
  return digits;
}

function isoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  // 31 februari rolt door naar maart: enkel een datum die heen en terug dezelfde blijft, bestaat.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * De datum die de cijfers beschrijven.
 *
 * - zes cijfers: dag, maand, jaar in twee cijfers (150327 = 15/03/2027);
 * - acht cijfers: dag, maand, jaar voluit (15032027);
 * - vier cijfers: dag en maand, het jaar raden we: de eerstvolgende keer dat
 *   die dag komt, vandaag inbegrepen (`today` als `YYYY-MM-DD`). Een
 *   vervaldatum ligt bijna altijd vooruit, en zo is 1503 ook genoeg.
 */
export function parseExpiryDigits(digits: string, today: string): ExpiryParse {
  if (digits.length === 0) return { status: 'empty' };
  if (![4, 6, 8].includes(digits.length)) return { status: 'partial' };
  const day = Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  if (digits.length === 4) {
    // Vier jaar vooruit zoeken: 29 februari bestaat enkel in een schrikkeljaar.
    const thisYear = Number(today.slice(0, 4));
    for (let year = thisYear; year <= thisYear + 4; year += 1) {
      const iso = isoDate(year, month, day);
      if (iso && iso >= today) return { status: 'valid', iso, yearGuessed: true };
    }
    return { status: 'invalid' };
  }
  const yearPart = digits.slice(4);
  const year = yearPart.length === 2 ? 2000 + Number(yearPart) : Number(yearPart);
  const iso = isoDate(year, month, day);
  return iso ? { status: 'valid', iso, yearGuessed: false } : { status: 'invalid' };
}

/** Een `YYYY-MM-DD` terug als de acht cijfers voor het veld ("Zelfde als vorige"). */
export function expiryDigitsFromIso(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}${month}${year}`;
}

/** "15/03/2027" uit `YYYY-MM-DD`. */
export function formatExpiryShort(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

/** "ma 15 maart 2027" uit `YYYY-MM-DD`, om na te lezen wat het veld begreep. */
export function formatExpiryLong(iso: string): string {
  return new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${iso}T00:00:00.000Z`));
}

// ---------------------------------------------------------------------------
// Aantal en opeenvolgende scans

/** Het aantal uit het veld, of null als het geen geheel getal van 1 tot het maximum is. */
export function parseScanQuantity(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= 1 && value <= MAX_SCAN_QUANTITY ? value : null;
}

/** Eén erbij of eraf, binnen 1 en het maximum; een onleesbaar veld telt als 1. */
export function stepScanQuantity(text: string, delta: number): number {
  const current = parseScanQuantity(text) ?? (delta > 0 ? 0 : 1);
  return Math.min(Math.max(current + delta, 1), MAX_SCAN_QUANTITY);
}

/** Wat er op dit moment open staat: de code en of er al iets in ingevuld is. */
export type OpenScan = { code: string; quantity: number; touched: boolean };

export type ScanStep =
  /** Niets open: de code openen. */
  | { kind: 'open' }
  /** Dezelfde code nog eens: één blik meer. */
  | { kind: 'increment'; quantity: number }
  /** Een andere code terwijl er nog niets ingevuld was: die vervangt de vorige. */
  | { kind: 'replace' }
  /** Een andere code terwijl er al iets ingevuld was: eerst toevoegen of annuleren. */
  | { kind: 'blocked' };

/**
 * Wat een scan doet terwijl er al een product open staat.
 *
 * Dezelfde code telt op, zodat je elk blik gewoon kan scannen in plaats van ze
 * te tellen. Een andere code mag een kaart vervangen waar nog niets in staat (je
 * scande eerst het verkeerde), maar niet een kaart waar al een aantal of een
 * datum in staat: die zou je dan stil kwijt zijn.
 */
export function scanStep(open: OpenScan | null, code: string): ScanStep {
  if (!open) return { kind: 'open' };
  if (open.code === code) return { kind: 'increment', quantity: Math.min(open.quantity + 1, MAX_SCAN_QUANTITY) };
  return open.touched ? { kind: 'blocked' } : { kind: 'replace' };
}

// ---------------------------------------------------------------------------
// Een scanner die in een ander veld tikt

/**
 * Een USB- of bluetoothscanner is een toetsenbord: hij tikt de cijfers en een
 * Enter in het veld dat de focus heeft. Staat die in het datumveld, dan wordt
 * de code een datum. Wat een scanner tikt, herken je aan het tempo:
 * - een scanner tikt een paar tekens per milliseconde, maar een drukke pagina
 *   (een trage telefoon, een re-render per toets) kan er af en toe een halve
 *   tiende van een seconde tussen laten. Eén trage tussenpauze breekt de reeks
 *   dus niet, pas een pauze langer dan `maxGapMs`;
 * - gemiddeld blijft een scanner ruim onder `maxAverageGapMs`. Een mens haalt
 *   dat niet over zes tekens: snel typen is 80 tot 150 ms per toets.
 */
export const SCAN_BURST = { maxGapMs: 80, maxAverageGapMs: 35, minLength: 6 } as const;

export type KeyBurst = { chars: string; startedAt: number; lastAt: number };

/** Een afdrukbaar teken erbij. Na een pauze begint een nieuwe reeks. */
export function burstAdd(burst: KeyBurst | null, char: string, at: number): KeyBurst {
  if (!burst || at - burst.lastAt > SCAN_BURST.maxGapMs) return { chars: char, startedAt: at, lastAt: at };
  return { chars: burst.chars + char, startedAt: burst.startedAt, lastAt: at };
}

/** Is de reeks die met deze Enter eindigt een scan? Dan de code, anders null. */
export function burstScan(burst: KeyBurst | null, enterAt: number): string | null {
  if (!burst || burst.chars.length < SCAN_BURST.minLength) return null;
  if (enterAt - burst.lastAt > SCAN_BURST.maxGapMs) return null;
  const averageGap = (burst.lastAt - burst.startedAt) / (burst.chars.length - 1);
  if (averageGap > SCAN_BURST.maxAverageGapMs) return null;
  return normalizeBarcode(burst.chars);
}

// ---------------------------------------------------------------------------
// De camera, die blijft lopen

/**
 * Hoe lang een code uit beeld moet zijn voor ze opnieuw telt. De camera leest
 * hetzelfde blik vier keer per seconde; zonder deze pauze werd één blik er
 * tien. Een blik dat even niet gelezen wordt (bewogen, een schittering) mag
 * niet als tweede tellen, dus liever iets te lang dan te kort.
 */
export const CAMERA_GONE_MS = 1200;

/** Per code: wanneer de camera ze het laatst zag. */
export type CameraMemory = Record<string, number>;

/**
 * Een beeld waarin de camera `code` las. Telt mee als die code minstens
 * `CAMERA_GONE_MS` niet in beeld was; zo is het volgende blik van hetzelfde
 * product een nieuwe scan, en hetzelfde blik dat je stil houdt niet.
 */
export function cameraSaw(memory: CameraMemory, code: string, now: number): { memory: CameraMemory; accept: boolean } {
  const last = memory[code];
  const accept = last === undefined || now - last >= CAMERA_GONE_MS;
  const next: CameraMemory = { [code]: now };
  // Enkel recente codes onthouden; wat al lang weg is, telt toch opnieuw.
  for (const [other, at] of Object.entries(memory)) {
    if (other !== code && now - at < CAMERA_GONE_MS) next[other] = at;
  }
  return { memory: next, accept };
}
