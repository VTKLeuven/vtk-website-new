/**
 * Brussel-tijd (correct in zomer- én winteruur).
 *
 * Alles wat we plannen (Theokot-vensters, pianoslots) staat in wandkloktijd: "19u"
 * blijft 19u op de klok, ook wanneer de offset t.o.v. UTC in maart en oktober
 * verspringt. Deze helpers zetten die wandklok om naar instants en terug, via
 * `Intl` zodat de DST-regels niet hier hoeven te staan.
 *
 * Bevat GEEN server-only imports, zodat client- en servercomponenten hetzelfde
 * bestand kunnen gebruiken.
 */

const BRUSSELS_TZ = 'Europe/Brussels';

// Eén instantie per formaat: `new Intl.DateTimeFormat(...)` kost per aanroep
// tientallen microseconden, wat bij tienduizenden transacties tot seconden
// oploopt.
const OFFSET_DTF = new Intl.DateTimeFormat('en-US', {
  timeZone: BRUSSELS_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const YMD_DTF = new Intl.DateTimeFormat('en-CA', {
  timeZone: BRUSSELS_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const HM_DTF = new Intl.DateTimeFormat('en-GB', {
  timeZone: BRUSSELS_TZ,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export type YMD = { year: number; month: number; day: number };

const HOUR_MS = 3_600_000;
/**
 * De offset per uur UTC. Een klokwissel valt sinds 1970 altijd op een heel uur UTC, dus
 * binnen zo'n uur is de offset overal dezelfde. Samen blokken rekent per aanvraag duizenden
 * momenten om, en `Intl` was daar een groot deel van de rekentijd.
 */
const offsetByHour = new Map<number, number>();
const MAX_OFFSETS = 20_000;

/**
 * Offset (minuten toe te voegen aan UTC om Brussel-lokaaltijd te krijgen) op het
 * gegeven instant. Afgeleid via Intl zodat DST automatisch klopt.
 */
function brusselsOffsetMinutes(instant: Date): number {
  const time = instant.getTime();
  // Voor 1970, of geen geldige datum: zonder geheugen, zoals Intl het zegt.
  if (!(time >= 0)) return intlOffsetMinutes(instant);
  const hour = Math.floor(time / HOUR_MS);
  const known = offsetByHour.get(hour);
  if (known !== undefined) return known;
  const offset = intlOffsetMinutes(new Date(hour * HOUR_MS));
  if (offsetByHour.size >= MAX_OFFSETS) offsetByHour.clear();
  offsetByHour.set(hour, offset);
  return offset;
}

function intlOffsetMinutes(instant: Date): number {
  const parts = OFFSET_DTF.formatToParts(instant);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
    else if (p.type === 'hour') hour = Number(p.value);
    else if (p.type === 'minute') minute = Number(p.value);
    else if (p.type === 'second') second = Number(p.value);
  }
  if (hour === 24) hour = 0; // sommige runtimes geven 24 voor middernacht
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return Math.round((asUtc - instant.getTime()) / 60000);
}

/** De Brussel-kalenderdatum (jaar/maand/dag) van een instant. */
export function brusselsYMD(date: Date): YMD {
  const time = date.getTime();
  if (time >= 0) {
    const local = new Date(time + brusselsOffsetMinutes(date) * 60_000);
    return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate() };
  }
  const s = YMD_DTF.format(date);
  return {
    year: Number(s.slice(0, 4)),
    month: Number(s.slice(5, 7)),
    day: Number(s.slice(8, 10)),
  };
}

/** Minuten sinds middernacht op de Brusselse klok, 0 t/m 1439. */
export function brusselsMinutesOfDay(date: Date): number {
  const time = date.getTime();
  if (time >= 0) {
    const local = new Date(time + brusselsOffsetMinutes(date) * 60_000);
    return local.getUTCHours() * 60 + local.getUTCMinutes();
  }
  const s = HM_DTF.format(date);
  const hour = Number(s.slice(0, 2));
  const minute = Number(s.slice(3, 5));
  return (hour === 24 ? 0 : hour) * 60 + minute;
}

/**
 * Instant voor een wandklokmoment (kalenderdag + minuten sinds middernacht) in
 * Europe/Brussels.
 */
export function brusselsWallClockMinutes(ymd: YMD, minutes: number): Date {
  // Behandel de wandklok alsof ze UTC is en trek de offset af. De offset op die
  // gok is in de nacht van een klokwissel tussen 01:00 en 02:00 de verkeerde
  // (de wissel valt om 01:00 UTC), dus nog eens met de offset op het eerste
  // antwoord. Een uur dat niet bestaat (02:30 in maart) schuift een uur op; een
  // uur dat twee keer bestaat (02:30 in oktober) is het tweede.
  const guess = Date.UTC(ymd.year, ymd.month - 1, ymd.day) + minutes * 60000;
  const first = guess - brusselsOffsetMinutes(new Date(guess)) * 60000;
  return new Date(guess - brusselsOffsetMinutes(new Date(first)) * 60000);
}

/** Instant voor een wandkloktijd (jaar/maand/dag + "HH:mm") in Europe/Brussels. */
export function brusselsWallClock(year: number, month: number, day: number, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  return brusselsWallClockMinutes({ year, month, day }, h * 60 + m);
}

/** Instant voor "HH:mm" Brussel-tijd op de Brussel-kalenderdag van `day`. */
export function brusselsTimeOnDay(day: Date, hhmm: string): Date {
  const { year, month, day: d } = brusselsYMD(day);
  return brusselsWallClock(year, month, d, hhmm);
}

/** `n` dagen bij een kalenderdatum optellen/aftrekken (blijft correct rond DST). */
export function shiftYMD(ymd: YMD, deltaDays: number): YMD {
  // Middag-UTC gebruiken zodat het optellen van dagen nooit over een DST-grens
  // naar een verkeerde kalenderdag springt.
  const base = Date.UTC(ymd.year, ymd.month - 1, ymd.day, 12) + deltaDays * 86400000;
  const dt = new Date(base);
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
}

/** `yyyy-mm-dd` van een kalenderdatum; de sorteerbare sleutel voor dagen. */
export function ymdKey(ymd: YMD): string {
  return `${ymd.year}-${String(ymd.month).padStart(2, '0')}-${String(ymd.day).padStart(2, '0')}`;
}

/** `yyyy-mm-dd` terug naar een kalenderdatum, of null als het geen datum is. */
export function parseYMD(value: string): YMD | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const ymd = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  // Rondtrip: 2026-02-31 rolt door naar maart en is dus geen echte datum.
  return ymdKey(shiftYMD(ymd, 0)) === ymdKey(ymd) ? ymd : null;
}

/** ISO-weekdag van een kalenderdatum: 1 = maandag ... 7 = zondag. */
export function isoWeekday(ymd: YMD): number {
  const dow = new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day, 12)).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/**
 * ISO-weeksleutel ("2026-W31") van een kalenderdatum. Weken lopen van maandag
 * tot zondag; de sleutel is wat een "één reservatie per week"-limiet telt.
 */
export function isoWeekKey(ymd: YMD): string {
  // Donderdag van dezelfde week bepaalt het ISO-jaar én het weeknummer.
  const thursday = shiftYMD(ymd, 4 - isoWeekday(ymd));
  const jan1 = Date.UTC(thursday.year, 0, 1, 12);
  const target = Date.UTC(thursday.year, thursday.month - 1, thursday.day, 12);
  const week = Math.floor((target - jan1) / (7 * 86400000)) + 1;
  return `${thursday.year}-W${String(week).padStart(2, '0')}`;
}
