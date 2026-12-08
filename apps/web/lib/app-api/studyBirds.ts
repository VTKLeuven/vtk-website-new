import {
  STUDY_BIRD_DAY_START,
  STUDY_BIRD_EARLY_FROM,
  STUDY_BIRD_MIN_SECONDS,
  type AppStudyBird,
  type AppStudyBirds,
} from "@/lib/app-api/contract";
import { brusselsMinutesOfDay, brusselsWallClockMinutes, brusselsYMD, shiftYMD, ymdKey, type YMD } from "@/lib/brussels";

/**
 * De haan en de uil van een blokgroep (december 2026): wie vandaag als eerste begon,
 * en wie gisteren als laatste stopte. Ze staan een dag op het dak van die persoon.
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
};

/** Het begin van de studiedag waarin dit instant valt. */
export function studyDayOf(at: Date): YMD {
  const day = brusselsYMD(at);
  return brusselsMinutesOfDay(at) < STUDY_BIRD_DAY_START ? shiftYMD(day, -1) : day;
}

type Sitting = { userId: string; start: Date; end: Date; seconds: number };

function sittings(sessions: BirdSession[], now: Date): Sitting[] {
  const byKey = new Map<string, Sitting>();
  for (const session of sessions) {
    const key = session.buildId ?? `rij:${session.startedAt.toISOString()}:${session.userId}`;
    const end = session.endedAt ?? now;
    const known = byKey.get(key);
    if (!known) {
      byKey.set(key, { userId: session.userId, start: session.startedAt, end, seconds: session.seconds });
      continue;
    }
    if (session.startedAt < known.start) known.start = session.startedAt;
    if (end > known.end) known.end = end;
    known.seconds += session.seconds;
  }
  return [...byKey.values()].filter((sitting) => sitting.seconds >= STUDY_BIRD_MIN_SECONDS);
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

export function birdsOf(sessions: BirdSession[], now: Date): AppStudyBirds {
  const today = studyDayOf(now);
  const yesterday = ymdKey(shiftYMD(today, -1));
  const all = sittings(sessions, now);
  const earliest = brusselsWallClockMinutes(today, STUDY_BIRD_EARLY_FROM);

  const early = all.filter((sitting) => ymdKey(studyDayOf(sitting.start)) === ymdKey(today) && sitting.start >= earliest);
  const late = all.filter((sitting) => ymdKey(studyDayOf(sitting.start)) === yesterday);
  return {
    early: best(early, (sitting) => sitting.start, false),
    late: best(late, (sitting) => sitting.end, true),
  };
}

/**
 * Vanaf hier moeten de sessies geladen zijn: het begin van gisteren als studiedag, en
 * een keer zitten verder terug, zodat het tweede stuk van een geknipte sessie zijn
 * begin terugvindt.
 */
export function birdsSince(now: Date): Date {
  const yesterday = brusselsWallClockMinutes(shiftYMD(studyDayOf(now), -1), STUDY_BIRD_DAY_START);
  return new Date(yesterday.getTime() - 9 * 60 * 60 * 1000);
}
