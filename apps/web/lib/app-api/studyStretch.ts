import {
  activeSpans,
  cutoffFor,
  netSeconds,
  pausesOf,
  type StudyPause,
  type StudySessionRow,
} from "@/lib/app-api/study";

/**
 * Hoelang iemand echt aan één stuk studeerde: het langste stuk tussen twee pauzes. De
 * statistieken (`studyStats.ts`) en de specht van een blokgroep (`studyBirds.ts`) rekenen
 * er allebei mee, zodat ze nooit iets anders zeggen (28 december 2026; tot dan kreeg de
 * specht de hele netto tijd van een gebouw, met de pauzes ertussen).
 */

/**
 * De rijen per keer zitten: een wissel van het slot of van vak knipt een sessie in rijen met
 * hetzelfde gebouw, en voor het lid is dat één keer. Oudste eerst.
 */
export function sittingsOf(sessions: StudySessionRow[]): StudySessionRow[][] {
  const groups = new Map<string, StudySessionRow[]>();
  for (const session of [...sessions].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
    const key = session.buildId ?? session.id;
    groups.set(key, [...(groups.get(key) ?? []), session]);
  }
  return [...groups.values()];
}

export const sittingSeconds = (rows: StudySessionRow[], now: Date) => rows.reduce((total, row) => total + netSeconds(row, now), 0);
/**
 * De pauzes van een keer, oudste eerst, elk binnen haar rij. `null` als we van een rij
 * niet weten waar haar pauzes vielen.
 */
export function sittingPauses(rows: StudySessionRow[], now: Date): StudyPause[] | null {
  const all: StudyPause[] = [];
  for (const row of rows) {
    const own = pausesOf(row, now);
    if (own === null) return null;
    const start = row.startedAt.getTime();
    const end = cutoffFor(row, now).getTime();
    for (const [from, to] of own) {
      if (Math.min(to, end) > Math.max(from, start)) all.push([Math.max(from, start), Math.min(to, end)]);
    }
  }
  return all.sort((a, b) => a[0] - b[0]);
}

/** Of je in deze rij een pauze van de pomodoro oversloeg. */
const skippedBreak = (row: StudySessionRow) => row.cycleSkip > 0 || row.endedReason === "skip";

/** De stukken van een keer zonder pauze, aaneengesloten over haar rijen heen. */
export function sittingSpans(rows: StudySessionRow[], now: Date): StudyPause[] {
  const merged: StudyPause[] = [];
  for (const [from, to] of rows.flatMap((row) => activeSpans(row, now)).sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && from <= last[1] + 1000) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

/** Een stuk zonder pauze: hoelang het duurde, en wanneer het eindigde (milliseconden). */
export type StudyRun = { seconds: number; end: number };

function stretchOf(rows: StudySessionRow[], now: Date): StudyRun {
  const net = sittingSeconds(rows, now);
  const spans = sittingSpans(rows, now);
  if (sittingPauses(rows, now) === null) {
    return { seconds: net, end: spans.at(-1)?.[1] ?? Math.max(...rows.map((row) => cutoffFor(row, now).getTime())) };
  }
  let longest: StudyRun = { seconds: 0, end: 0 };
  for (const [from, to] of spans) {
    const seconds = Math.round((to - from) / 1000);
    if (seconds > longest.seconds) longest = { seconds, end: to };
  }
  const focus = rows[0].focusSeconds;
  const cap = focus && takesBreaks(rows) ? focus : Infinity;
  return { seconds: Math.min(net, longest.seconds, cap), end: longest.end };
}

/**
 * Het langste stuk zonder pauze in een keer (december 2026). Nooit meer dan haar netto
 * tijd, en bij een pomodoro zonder overgeslagen pauze nooit meer dan een werkblok. Van
 * een keer waarvan we niet weten waar de pauzes vielen, telt de hele keer.
 */
export function longestStretch(rows: StudySessionRow[], now: Date): number {
  return stretchOf(rows, now).seconds;
}

/**
 * Zo lang mag er tussen twee keren liggen zonder dat het als pauze telt (13 december 2026):
 * je gebouw is af, je drukt op stop en kiest een nieuw. Daarvoor begon het langste stuk
 * zonder pauze bij elk nieuw gebouw opnieuw.
 */
export const STUDY_SWITCH_GRACE_MS = 4 * 60 * 1000;

/** Een pomodoro die zijn pauzes nam: die heeft er zelf, en sluit dus nooit aan. */
const takesBreaks = (rows: StudySessionRow[]) =>
  Boolean(rows[0].focusSeconds) && rows.every((row) => !skippedBreak(row) && !row.manualBreaks);

/**
 * Het langste stuk zonder pauze over al deze keren (december 2026), met wanneer het eindigde;
 * `null` zonder tijd. Begin je binnen `STUDY_SWITCH_GRACE_MS` na het einde van een keer aan de
 * volgende, dan loopt het stuk door; de minuten ertussen tellen zelf niet mee. Een pomodoro met
 * pauzes en een keer waarvan we niet weten waar de pauzes vielen, sluiten niet aan: die tellen
 * zoals `longestStretch`.
 */
export function longestRun(sittings: StudySessionRow[][], now: Date): StudyRun | null {
  let best: StudyRun = { seconds: 0, end: 0 };
  const offer = (seconds: number, end: number) => {
    if (Math.round(seconds) > best.seconds) best = { seconds: Math.round(seconds), end };
  };
  let run = 0;
  let runEnd = -Infinity;
  const ordered = [...sittings].sort((a, b) => a[0].startedAt.getTime() - b[0].startedAt.getTime());
  for (const rows of ordered) {
    const own = stretchOf(rows, now);
    offer(own.seconds, own.end);
    const spans = sittingSpans(rows, now);
    if (spans.length === 0) continue;
    if (takesBreaks(rows) || sittingPauses(rows, now) === null) {
      run = 0;
      runEnd = -Infinity;
      continue;
    }
    const length = ([from, to]: StudyPause) => (to - from) / 1000;
    const last = spans[spans.length - 1];
    const first = length(spans[0]);
    const joins = spans[0][0] - runEnd <= STUDY_SWITCH_GRACE_MS;
    if (spans.length === 1) {
      run = joins ? run + first : first;
    } else {
      if (joins) offer(run + first, spans[0][1]);
      run = length(last);
    }
    offer(run, last[1]);
    runEnd = last[1];
  }
  return best.seconds > 0 ? best : null;
}

/** Hoeveel seconden het langste stuk van `longestRun` duurde. */
export function longestFocus(sittings: StudySessionRow[][], now: Date): number {
  return longestRun(sittings, now)?.seconds ?? 0;
}
