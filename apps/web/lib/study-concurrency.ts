/**
 * Hoeveel leden tegelijk aan het studeren waren, uit de sessies van Blokken. Puur
 * rekenwerk zonder database, zodat het te testen is (`test/studyConcurrency.test.ts`);
 * `lib/study-stats.ts` laadt de sessies en roept dit aan.
 *
 * **Tegelijk is per lid, niet per sessie.** Een sessie wordt geknipt wanneer het
 * slot op de apps aan of uit gaat, en dan raken twee rijen van hetzelfde lid
 * elkaar. Wie twee toestellen had, telt ook één keer. Daarom voegen we per lid
 * eerst de stukken samen (`mergeIntervals`) en tellen we daarna.
 *
 * **Een pauze met de knop is geen studeren**, dus die gaat eraf. Van een rij van
 * voor december 2026 weten we enkel de som van de pauzes en niet wanneer ze
 * vielen; zo'n rij telt van begin tot einde. Een pauze van een pomodoro staat
 * nergens opgeslagen en telt dus mee: die hoort bij de sessie.
 */

import { brusselsWallClockMinutes, parseYMD, shiftYMD, ymdKey } from "./brussels";

/** Een stuk tijd als `[van, tot]` in milliseconden, `tot` exclusief. */
export type Interval = [number, number];

/** Zoveel minuten per vakje op de as van een dag. */
export const QUARTER_MINUTES = 15;
export const QUARTERS_PER_DAY = (24 * 60) / QUARTER_MINUTES;

/**
 * `[van, tot]` zonder de pauzes erin. Een pauze die buiten het stuk valt, doet
 * niets; overlappende pauzes mogen.
 */
export function subtractPauses(start: number, end: number, pauses: readonly Interval[] | null): Interval[] {
  if (end <= start) return [];
  if (!pauses || pauses.length === 0) return [[start, end]];
  const sorted = [...pauses].sort((a, b) => a[0] - b[0]);
  const parts: Interval[] = [];
  let cursor = start;
  for (const [from, to] of sorted) {
    if (to <= cursor) continue;
    if (from >= end) break;
    if (from > cursor) parts.push([cursor, Math.min(from, end)]);
    cursor = Math.max(cursor, to);
    if (cursor >= end) break;
  }
  if (cursor < end) parts.push([cursor, end]);
  return parts;
}

/** Overlappende of rakende stukken tot één. */
export function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = intervals.filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  const merged: Interval[] = [];
  for (const [from, to] of sorted) {
    const last = merged[merged.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

type Event = { at: number; delta: 1 | -1 };

/** Begin en einde van elk stuk als gebeurtenis, eindes vóór begins op hetzelfde moment. */
function eventsOf(perUser: readonly Interval[][]): Event[] {
  const events: Event[] = [];
  for (const intervals of perUser) {
    for (const [from, to] of intervals) {
      events.push({ at: from, delta: 1 }, { at: to, delta: -1 });
    }
  }
  // Een einde en een begin op hetzelfde moment: eerst het einde, anders telt een
  // overgang een lid dat er niet bij kwam.
  return events.sort((a, b) => a.at - b.at || a.delta - b.delta);
}

export type ConcurrencyDay = {
  /** `yyyy-mm-dd` in Brussel. */
  day: string;
  /** Per kwartier het grootste aantal leden dat in dat kwartier tegelijk studeerde. */
  quarters: number[];
  /** Het grootste aantal van de dag, en wanneer dat voor het eerst bereikt werd. */
  peak: number;
  peakAt: number | null;
  /** Hoeveel seconden er die dag gestudeerd werd, opgeteld over alle leden. */
  seconds: number;
  /** Hoeveel verschillende leden er die dag studeerden. */
  members: number;
};

/**
 * Per dag van `fromDay` tot en met `toDay` (Brusselse dagen): per kwartier het
 * hoogste aantal tegelijk, de piek, de studietijd en hoeveel leden.
 *
 * Hier hoort de tijd bij de dag waarop ze **viel**, anders dan in de app, waar een
 * sessie bij de dag hoort waarop ze begon. Een sessie van 23u tot 2u staat hier om
 * 1u 's nachts op de volgende dag, want dat is wanneer er gestudeerd werd.
 */
export function concurrencyPerDay(perUser: readonly Interval[][], fromDay: string, toDay: string): ConcurrencyDay[] {
  const start = parseYMD(fromDay);
  const end = parseYMD(toDay);
  if (!start || !end || fromDay > toDay) return [];

  const events = eventsOf(perUser);
  const days: ConcurrencyDay[] = [];
  let pointer = 0;
  let active = 0;

  // Alles wat voor het begin van de eerste dag gebeurde, bepaalt enkel de stand.
  const firstStart = brusselsWallClockMinutes(start, 0).getTime();
  while (pointer < events.length && events[pointer]!.at <= firstStart) {
    active += events[pointer]!.delta;
    pointer += 1;
  }

  for (let ymd = start; ymdKey(ymd) <= toDay; ymd = shiftYMD(ymd, 1)) {
    const day = ymdKey(ymd);
    const dayStart = brusselsWallClockMinutes(ymd, 0).getTime();
    const dayEnd = brusselsWallClockMinutes(shiftYMD(ymd, 1), 0).getTime();
    const quarters: number[] = [];
    let peak = active;
    let peakAt: number | null = active > 0 ? dayStart : null;

    // Verwerkt de gebeurtenissen tot `limit` en geeft het hoogste aantal onderweg.
    // Gebeurtenissen op hetzelfde moment gaan samen: een einde en een begin
    // tegelijk is geen piek.
    const consume = (limit: number, inclusive: boolean): number => {
      let max = active;
      while (pointer < events.length && (inclusive ? events[pointer]!.at <= limit : events[pointer]!.at < limit)) {
        const event = events[pointer]!;
        active += event.delta;
        pointer += 1;
        if (pointer < events.length && events[pointer]!.at === event.at) continue;
        if (active > max) max = active;
        if (active > peak) {
          peak = active;
          peakAt = event.at;
        }
      }
      return max;
    };

    for (let q = 0; q < QUARTERS_PER_DAY; q += 1) {
      const qStart = q === 0 ? dayStart : brusselsWallClockMinutes(ymd, q * QUARTER_MINUTES).getTime();
      const qEnd = q + 1 === QUARTERS_PER_DAY ? dayEnd : brusselsWallClockMinutes(ymd, (q + 1) * QUARTER_MINUTES).getTime();
      // Wat precies op de grens stopt, hoort niet meer bij dit kwartier.
      consume(qStart, true);
      quarters.push(Math.max(active, consume(qEnd, false)));
    }

    let seconds = 0;
    let members = 0;
    for (const intervals of perUser) {
      let mine = 0;
      for (const [from, to] of intervals) {
        const overlap = Math.min(to, dayEnd) - Math.max(from, dayStart);
        if (overlap > 0) mine += overlap;
      }
      if (mine > 0) {
        members += 1;
        seconds += mine / 1000;
      }
    }

    days.push({ day, quarters, peak, peakAt: peak > 0 ? peakAt : null, seconds: Math.round(seconds), members });
  }
  return days;
}

/**
 * Gemiddeld per weekdag (1 = maandag) en per uur: het hoogste aantal tegelijk in
 * dat uur, gemiddeld over de dagen met die weekdag. `null` voor een weekdag die
 * niet in de periode viel.
 */
export function weekdayHourGrid(days: readonly ConcurrencyDay[]): (number | null)[][] {
  const sums = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  const counts = Array.from({ length: 7 }, () => 0);
  const perHour = QUARTERS_PER_DAY / 24;
  for (const day of days) {
    const weekday = (new Date(`${day.day}T12:00:00Z`).getUTCDay() + 6) % 7;
    counts[weekday]! += 1;
    for (let hour = 0; hour < 24; hour += 1) {
      const slice = day.quarters.slice(hour * perHour, (hour + 1) * perHour);
      sums[weekday]![hour]! += Math.max(0, ...slice);
    }
  }
  return sums.map((row, weekday) => row.map((sum) => (counts[weekday]! > 0 ? sum / counts[weekday]! : null)));
}

/** De sleutel van het kwartier `index` op de as: `"14:15"`. */
export function quarterLabel(index: number): string {
  const minutes = index * QUARTER_MINUTES;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Waarom de server een sessie knipt die gewoon doorloopt (`splitSession`). */
const CUT_REASONS: ReadonlySet<string> = new Set(["lock", "subject", "skip", "break", "landmark"]);

type ChainRow = { userId: string; startedAt: Date; endedReason: string | null; buildId: string | null };

/**
 * De rijen van `StudySession` als studeerbeurten. Gaat het slot op de apps aan of uit,
 * wissel je van vak, sla je een pauze van een pomodoro over of zet je er een vergeten pauze
 * in, of kies je een volgend groot bouwwerk nadat het vorige af raakte, dan knipt de server de
 * sessie (`endedReason` = `lock`, `subject`, `skip`, `break` of `landmark`) en
 * loopt ze verder in een nieuwe rij met hetzelfde gebouw. Voor het lid is
 * dat één keer studeren, en zo telt het hier ook: anders lijkt wie zijn slot of zijn vak
 * wisselt twee korte sessies te hebben.
 */
export function chainSessions<T extends ChainRow>(rows: readonly T[]): T[][] {
  const sorted = [...rows].sort((a, b) => a.userId.localeCompare(b.userId) || a.startedAt.getTime() - b.startedAt.getTime());
  const chains: T[][] = [];
  for (const row of sorted) {
    const chain = chains[chains.length - 1];
    const last = chain?.[chain.length - 1];
    if (chain && last && last.userId === row.userId && CUT_REASONS.has(last.endedReason ?? "") && last.buildId === row.buildId) chain.push(row);
    else chains.push([row]);
  }
  return chains;
}
