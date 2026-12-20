import { brusselsYMD } from "@/lib/brussels";

import { hashString, seededRandom, shuffled } from "./random";
export { hashString, seededRandom, shuffled };

import { vragenVoor, type Vraag } from "./vragen";
import { WEETJES, type Weetje } from "./weetjes";

/**
 * Wat er vandaag te spelen valt: welk weetje, welke tien vragen, en in welke
 * volgorde de mogelijkheden staan. Het weetje volgt enkel uit de datum en is voor
 * iedereen hetzelfde, en de vragen ook. Er hoeft niets bewaard
 * te worden om dat zo te houden.
 *
 * Geen `server-only` en geen databank: de tests rekenen hier rechtstreeks mee.
 */

export const QUIZ_SIZE = 10;

/** Vandaag in Brussel, `yyyy-mm-dd`. */
export function spelDate(now: Date): string {
  const { year, month, day } = brusselsYMD(now);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** De maandag van de week van `now` in Brussel, `yyyy-mm-dd`. */
export function spelWeek(now: Date): string {
  const { year, month, day } = brusselsYMD(now);
  const date = new Date(Date.UTC(year, month - 1, day));
  const back = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - back);
  return date.toISOString().slice(0, 10);
}

/** Dagen sinds 1 januari 1970 voor een `yyyy-mm-dd`. */
export function dayNumber(date: string): number {
  return Math.floor(Date.parse(`${date}T12:00:00Z`) / 86_400_000);
}

/**
 * Het weetje van een dag. De bank wordt één keer geschud en dan dag na dag
 * afgelopen, zodat er geen terugkomt voor ze allemaal geweest zijn.
 */
export function factFor(date: string, bank: Weetje[] = WEETJES): Weetje {
  const order = shuffled(bank.length, hashString("weetjes"));
  const day = dayNumber(date);
  return bank[order[((day % bank.length) + bank.length) % bank.length]];
}

/** Vanaf deze dag telt de rotatie van de quiz (zie `vragenVoor`). */
export const QUIZ_EPOCH = "2026-12-01";

/**
 * De reeks van de quiz. Tot 12 december 2026 had elke vriendengroep (wie via
 * vrienden met elkaar verbonden is) een eigen reeks; sindsdien speelt iedereen
 * dezelfde tien vragen, zodat een ranglijst overal dezelfde quiz vergelijkt, ook
 * wie er pas vandaag een vriend bij kreeg.
 */
export const QUIZ_SERIES = "iedereen";

/**
 * De tien vragen van een dag. `series` is er enkel voor de tests: de app krijgt
 * altijd `QUIZ_SERIES`, voor iedereen dezelfde.
 */
export function questionsFor(date: string, series: string = QUIZ_SERIES, size = QUIZ_SIZE): Vraag[] {
  return vragenVoor(series, dayNumber(date), dayNumber(QUIZ_EPOCH), size);
}

/**
 * Waar elke mogelijkheid staat. `order[p]` is welke mogelijkheid uit de bank op
 * plaats `p` staat; in de bank is 0 de juiste. Elke dag anders, zodat wie een
 * vraag al eens zag, niet onthoudt dat het "de derde" was.
 */
export function optionOrder(date: string, questionId: string): number[] {
  return shuffled(4, hashString(`${date}:${questionId}`));
}

/** Op welke plaats de juiste mogelijkheid staat. */
export function correctPosition(date: string, questionId: string): number {
  return optionOrder(date, questionId).indexOf(0);
}
