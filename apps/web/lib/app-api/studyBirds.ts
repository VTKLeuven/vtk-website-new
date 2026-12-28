import {
  STUDY_BIRD_DAY_START,
  STUDY_BIRD_EARLY_FROM,
  STUDY_BIRD_MIN_SECONDS,
  type AppStudyBird,
  type AppStudyBirds,
} from "@/lib/app-api/contract";
import type { StudySessionRow } from "@/lib/app-api/study";
import { longestRun } from "@/lib/app-api/studyStretch";
import { brusselsMinutesOfDay, brusselsWallClockMinutes, brusselsYMD, shiftYMD, ymdKey, type YMD } from "@/lib/brussels";

/**
 * De haan en de uil van een blokgroep (december 2026): wie vandaag als eerste begon,
 * en wie gisteren als laatste stopte. Ze staan een dag op het dak van die persoon.
 * Daarbij de specht, voor wie vandaag het langst aan één stuk zat, en de zwaluw, voor
 * wie vandaag als eerste zijn eigen dagdoel haalde. Aan één stuk is tussen twee pauzes,
 * zoals "Langste stuk zonder pauze" in de statistieken (`longestRun`): een gebouw van acht
 * uur met drie uur pauze ertussen is geen acht uur aan één stuk (28 december 2026).
 *
 * **Een studiedag loopt van 4:00 tot 4:00.** Wie om 2:00 nog begint, zit nog op de
 * avond ervoor, en het einde van die keer telt daar, ook als dat 4:50 is. Wie om 4:10
 * begint, begint een nieuwe dag, maar wordt pas haan vanaf 6:00: vroeg opstaan is iets
 * anders dan doorgaan.
 *
 * Eén keer zitten is één gebouw: valt het slot weg of gaat het aan, dan knipt de server
 * de sessie in twee rijen met hetzelfde gebouw. Die rijen horen samen, anders zou het
 * tweede stuk van een nacht om 4:30 een nieuwe dag beginnen.
 */

export type BirdSession = {
  userId: string;
  buildId: string | null;
  startedAt: Date;
  /** `null` zolang ze loopt. */
  endedAt: Date | null;
  /** Netto, pauzes eraf. */
  seconds: number;
  /** De rij zelf, met haar pauzes: voor het langste stuk zonder pauze van de specht. */
  row: StudySessionRow;
};

/** Zoveel ruimer dan een studiedag halen we op: iets meer dan de langste sessie. */
const SITTING_SPAN_MS = 9 * 60 * 60 * 1000;

/** Het begin van de studiedag waarin dit instant valt. */
export function studyDayOf(at: Date): YMD {
  const day = brusselsYMD(at);
  return brusselsMinutesOfDay(at) < STUDY_BIRD_DAY_START ? shiftYMD(day, -1) : day;
}

type Sitting = { userId: string; start: Date; end: Date; seconds: number; rows: StudySessionRow[] };

function sittings(sessions: BirdSession[], now: Date, minimum = STUDY_BIRD_MIN_SECONDS): Sitting[] {
  const byKey = new Map<string, Sitting>();
  for (const session of sessions) {
    const key = session.buildId ?? `rij:${session.startedAt.toISOString()}:${session.userId}`;
    const end = session.endedAt ?? now;
    const known = byKey.get(key);
    if (!known) {
      byKey.set(key, { userId: session.userId, start: session.startedAt, end, seconds: session.seconds, rows: [session.row] });
      continue;
    }
    if (session.startedAt < known.start) known.start = session.startedAt;
    if (end > known.end) known.end = end;
    known.seconds += session.seconds;
    known.rows.push(session.row);
  }
  return [...byKey.values()].filter((sitting) => sitting.seconds >= minimum);
}

/** Bij gelijke stand wint wie het eerst in de lijst staat, zodat het niet heen en weer springt. */
function best(candidates: Sitting[], pickTime: (sitting: Sitting) => Date, later: boolean): AppStudyBird | null {
  let winner: Sitting | null = null;
  for (const sitting of candidates) {
    if (!winner) {
      winner = sitting;
      continue;
    }
    const diff = pickTime(sitting).getTime() - pickTime(winner).getTime();
    if (later ? diff > 0 : diff < 0) winner = sitting;
  }
  return winner ? { userId: winner.userId, at: pickTime(winner).toISOString() } : null;
}

/** Het langste stuk zonder pauze vandaag; bij gelijke duur wie het eerst in de lijst staat. */
function longest(todays: Sitting[], now: Date): AppStudyBirds["long"] {
  const byUser = new Map<string, StudySessionRow[][]>();
  for (const { userId, rows } of todays) {
    const ordered = [...rows].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
    byUser.set(userId, [...(byUser.get(userId) ?? []), ordered]);
  }
  let winner: AppStudyBirds["long"] = null;
  for (const [userId, sittings] of byUser) {
    const run = longestRun(sittings, now);
    if (!run || run.seconds < STUDY_BIRD_MIN_SECONDS) continue;
    if (!winner || run.seconds > winner.seconds) winner = { userId, at: new Date(run.end).toISOString(), seconds: run.seconds };
  }
  return winner;
}

/**
 * Wanneer elk zijn dagdoel haalde, en wie het eerst. Binnen de keer waarin het doel
 * viel, telt de tijd vanaf het begin: een pauze daarin schuift het moment niet op, maar
 * het valt nooit na het einde van die keer.
 */
function firstToGoal(todays: Sitting[], goals: ReadonlyMap<string, number>): AppStudyBird | null {
  let winner: { userId: string; at: Date } | null = null;
  const byUser = new Map<string, Sitting[]>();
  for (const sitting of todays) byUser.set(sitting.userId, [...(byUser.get(sitting.userId) ?? []), sitting]);
  for (const [userId, list] of byUser) {
    const goal = goals.get(userId) ?? 0;
    if (goal <= 0) continue;
    let total = 0;
    for (const sitting of [...list].sort((a, b) => a.start.getTime() - b.start.getTime())) {
      if (total + sitting.seconds >= goal) {
        const at = new Date(Math.min(sitting.end.getTime(), sitting.start.getTime() + (goal - total) * 1000));
        if (!winner || at < winner.at) winner = { userId, at };
        break;
      }
      total += sitting.seconds;
    }
  }
  return winner ? { userId: winner.userId, at: winner.at.toISOString() } : null;
}

/** De vogels van studiedag `day`, met de uil van `lateDay` (`null`: nog geen uil). */
function birdsFor(
  sessions: BirdSession[],
  day: YMD,
  lateDay: YMD | null,
  now: Date,
  goals?: ReadonlyMap<string, number>,
): AppStudyBirds {
  const all = sittings(sessions, now);
  const earliest = brusselsWallClockMinutes(day, STUDY_BIRD_EARLY_FROM);
  const on = (wanted: YMD) => (sitting: Sitting) => ymdKey(studyDayOf(sitting.start)) === ymdKey(wanted);

  // Voor het dagdoel telt elke minuut, ook een korte keer. Voor de specht kunnen korte keren
  // die op elkaar aansluiten samen een lang stuk zijn.
  const todays = sittings(sessions, now, 1).filter(on(day));
  const early = all.filter((sitting) => on(day)(sitting) && sitting.start >= earliest);
  return {
    early: best(early, (sitting) => sitting.start, false),
    late: lateDay ? best(all.filter(on(lateDay)), (sitting) => sitting.end, true) : null,
    long: longest(todays, now),
    ...(goals ? { goal: firstToGoal(todays, goals) } : {}),
  };
}

/**
 * De vogels van nu: die van vandaag, met de uil van gisteren, want die van vandaag is pas
 * morgen bekend. `goals`: het dagdoel van elk lid in seconden, voor de zwaluw. Zonder valt die weg.
 */
export function birdsOf(sessions: BirdSession[], now: Date, goals?: ReadonlyMap<string, number>): AppStudyBirds {
  const today = studyDayOf(now);
  return birdsFor(sessions, today, shiftYMD(today, -1), now, goals);
}

/**
 * De vogels van een vorige dag, voor wie in de ranglijst terugbladert (22 december 2026; tot
 * dan stonden daar die van vandaag). Hier is de uil van die dag zelf, en hij is er pas
 * wanneer die studiedag voorbij is: tussen middernacht en 4:00 loopt gisteren nog.
 */
export function birdsOnDay(
  sessions: BirdSession[],
  day: YMD,
  now: Date,
  goals?: ReadonlyMap<string, number>,
): AppStudyBirds {
  const over = ymdKey(studyDayOf(now)) > ymdKey(day);
  return birdsFor(sessions, day, over ? day : null, now, goals);
}

/**
 * Welke sessies `birdsOnDay` nodig heeft: die studiedag, met aan elke kant een keer zitten
 * extra, zodat de stukken van een geknipte sessie bij elkaar blijven.
 */
export function birdDayBounds(day: YMD): { gte: Date; lt: Date } {
  const from = brusselsWallClockMinutes(day, STUDY_BIRD_DAY_START);
  const to = brusselsWallClockMinutes(shiftYMD(day, 1), STUDY_BIRD_DAY_START);
  return { gte: new Date(from.getTime() - SITTING_SPAN_MS), lt: new Date(to.getTime() + SITTING_SPAN_MS) };
}

/**
 * Vanaf hier moeten de sessies geladen zijn: het begin van gisteren als studiedag, en
 * een keer zitten verder terug, zodat het tweede stuk van een geknipte sessie zijn
 * begin terugvindt.
 */
export function birdsSince(now: Date): Date {
  const yesterday = brusselsWallClockMinutes(shiftYMD(studyDayOf(now), -1), STUDY_BIRD_DAY_START);
  return new Date(yesterday.getTime() - SITTING_SPAN_MS);
}
