import "server-only";

import type { AppLocale, AppSpel } from "@/lib/app-api/contract";
import { appError } from "@/lib/app-api/respond";

import { factFor, spelDate } from "./daily";
import { listDuels } from "./duels";
import { SpelError, spelFriends } from "./friends";
import { lineupFor } from "./lineup";
import { getSpelLineup } from "./lineupSetting";
import { quizSummary } from "./quiz";
import { gameSummaries } from "./scores";
import { topicName } from "./topics";

/**
 * `GET /spel`: de sectie op Home en het scherm Spelen in één antwoord. Het weetje
 * en welke spelletjes er vandaag staan, zijn voor iedereen; de quiz, je scores en
 * je uitdagingen enkel met een login.
 */
export async function spelOverview(userId: string | null, locale: AppLocale, now = new Date()): Promise<AppSpel> {
  const date = spelDate(now);
  const weetje = factFor(date);
  const fact = { date, text: weetje[locale], topic: topicName(weetje.topic, locale) };
  const lineup = lineupFor(await getSpelLineup(), date);
  if (!userId) return { date, fact, quiz: null, games: [], lineup, duels: [], friendCount: 0 };

  const friends = await spelFriends(userId);
  const [quiz, games, duels] = await Promise.all([
    quizSummary(userId, friends, now),
    gameSummaries(userId, friends, now),
    listDuels(userId, friends, now),
  ]);
  return { date, fact, quiz, games, lineup, duels, friendCount: friends.length };
}

/** Een verwachte fout van Spelen als antwoord, of `null` voor al de rest. */
export function spelErrorResponse(request: Request, error: unknown): Response | null {
  if (!(error instanceof SpelError)) return null;
  const status = error.code === "DUEL_NOT_FOUND" ? 404 : error.code === "TOO_MANY_DUELS" ? 429 : 400;
  return appError(request, error.code, status);
}
