import {
  STUDY_COIN_DAY_MINUTES,
  STUDY_COIN_MINUTES,
  STUDY_COIN_NIGHT,
  type AppStudyReward,
} from "@/lib/app-api/contract";
import { brusselsWallClockMinutes, brusselsYMD, shiftYMD } from "@/lib/brussels";

/**
 * Wat een gebouw aan muntjes oplevert. Puur rekenwerk, zonder databank.
 *
 * Muntjes krijg je enkel voor tijd met je andere apps op slot: dat is het hele punt
 * van het slot, en anders verdien je ze met een teller die je aan laat staan. En er
 * staat een rem op: niets boven acht uur per dag en niets midden in de nacht, want
 * een app die blokken beloont, mag slapen niet bestraffen.
 */

/** Een dagdoel halen op een reeks van twee dagen of meer: zoveel, en nooit meer dan vijf. */
const STREAK_MAX = 5;

/** Hoeveel seconden van dit stuk tussen 1 en 6 uur 's nachts in Brussel vallen. */
export function nightSeconds(from: Date, to: Date): number {
  let total = 0;
  let day = brusselsYMD(from);
  // Een sessie is hoogstens een etmaal lang; drie dagen is ruim.
  for (let guard = 0; guard < 3; guard += 1) {
    const start = brusselsWallClockMinutes(day, STUDY_COIN_NIGHT.fromHour * 60).getTime();
    const end = brusselsWallClockMinutes(day, STUDY_COIN_NIGHT.toHour * 60).getTime();
    total += Math.max(0, Math.min(end, to.getTime()) - Math.max(start, from.getTime()));
    day = shiftYMD(day, 1);
  }
  return Math.round(total / 1000);
}

/**
 * De tijd van een afgesloten sessie die muntjes kan opleveren. Nam je 's nachts
 * pauze, dan rekenen we die pauze in je voordeel bij de nacht.
 */
export function earnableSeconds(session: {
  startedAt: Date;
  endedAt: Date | null;
  seconds: number | null;
  locked: boolean;
}): number {
  if (!session.locked || !session.endedAt || session.seconds === null) return 0;
  const gross = (session.endedAt.getTime() - session.startedAt.getTime()) / 1000;
  return Math.max(0, Math.min(session.seconds, Math.round(gross) - nightSeconds(session.startedAt, session.endedAt)));
}

export function buildReward(input: {
  /** Wat er van dit gebouw muntjes kan opleveren (`earnableSeconds`). */
  earnable: number;
  /** Alle tijd van dit gebouw met slot, ook 's nachts. */
  locked: number;
  /** Wat er diezelfde dag al meetelde. */
  earlier: number;
  /** De bouwtijd van het gebouw. */
  minutes: number;
  finished: boolean;
  /** De reeks, wanneer dit gebouw het dagdoel haalde; anders 0. */
  streak: number;
}): AppStudyReward {
  const room = Math.max(0, STUDY_COIN_DAY_MINUTES * 60 - input.earlier);
  const counted = Math.min(input.earnable, room);
  const time = Math.floor(counted / (STUDY_COIN_MINUTES * 60));
  // Een extraatje zonder tijd met slot zou ze toch weer gratis maken, en een vast
  // extraatje per gebouw zou tien keer een park lonender maken dan één bibliotheek.
  const finished = time > 0 && input.finished ? Math.floor(input.minutes / 30) : 0;
  const streak = time > 0 && input.streak >= 2 ? Math.min(STREAK_MAX, input.streak) : 0;
  return { time, finished, streak, total: time + finished + streak, capped: counted < input.locked };
}
