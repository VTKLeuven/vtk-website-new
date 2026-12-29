import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";

import {
  APP_GAMES,
  appGame,
  betterGameScore,
  type AppBoardRow,
  type AppGameAttempt,
  type AppGameBoard,
  type AppGamePeriod,
  type AppGameKey,
  type AppGameScoreResult,
  type AppGameSummary,
} from "@/lib/app-api/contract";

import { spelDate } from "./daily";
import { SpelError, spelFriends, type SpelFriend } from "./friends";
import { boardPeriod } from "./lineup";
import { getSpelLineup } from "./lineupSetting";
import { attemptSeed } from "./random";

/**
 * De scores van de minispellen: per lid en per spel de beste van elke periode.
 *
 * **De periode volgt de rotatie** (december 2026): een beurt van de spelletjes in
 * Admin › Website › App › Spelletjes, of zonder rotatie een week (`boardPeriod`).
 * In een periode speelt iedereen dezelfde reeks: je n-de poging is voor iedereen
 * dezelfde puzzel (`startAttempt`). In de databank heet de periode nog `week`.
 *
 * De spellen draaien op de telefoon, dus de server kan een score niet narekenen.
 * Wat hij wel doet: enkel spellen die bestaan, enkel scores binnen wat een mens
 * kan halen (`APP_GAMES` in het contract), en enkel je vrienden in de ranglijst.
 * Wie zijn eigen app ombouwt om valse scores te sturen, staat bovenaan in een
 * ranglijst; dat is de prijs niet waard om meer te doen. Het klassement van iedereen
 * staat in `everyone.ts`.
 */

export function requireGame(key: string): AppGameKey {
  const game = appGame(key);
  if (!game) throw new SpelError("UNKNOWN_GAME");
  return game.key;
}

export function requireScore(game: AppGameKey, score: number): number {
  const spec = appGame(game);
  if (!spec || !Number.isInteger(score) || score < spec.min || score > spec.max) {
    throw new SpelError("SCORE_OUT_OF_RANGE");
  }
  return score;
}

/** Beste eerst, en bij een gelijke stand op naam. */
export function rankGame(game: AppGameKey, rows: AppBoardRow[]): AppBoardRow[] {
  return [...rows].sort((a, b) => {
    if (a.score !== b.score) return betterGameScore(game, a.score, b.score) ? -1 : 1;
    return a.name.localeCompare(b.name, "nl");
  });
}

/** De beste van een lijst scores, of `null`. */
export function bestOf(game: AppGameKey, scores: number[]): number | null {
  return scores.reduce<number | null>(
    (best, score) => (best === null || betterGameScore(game, score, best) ? score : best),
    null,
  );
}

/** De periode van de ranglijst nu. */
async function periodNow(now: Date): Promise<AppGamePeriod> {
  return boardPeriod(await getSpelLineup(), spelDate(now));
}

async function weekBoard(userId: string, game: AppGameKey, week: string, friends: SpelFriend[]): Promise<AppBoardRow[]> {
  const byUser = new Map(friends.map((friend) => [friend.userId, friend]));
  const rows = await prisma.spelScore.findMany({
    where: { game, week, userId: { in: [userId, ...byUser.keys()] } },
    select: { userId: true, score: true },
  });
  return rankGame(
    game,
    rows.map((row) => {
      const friend = byUser.get(row.userId);
      return { friendId: friend?.friendId ?? null, name: friend?.name ?? "", me: row.userId === userId, score: row.score };
    }),
  );
}

async function myBests(userId: string, game: AppGameKey, week: string) {
  const rows = await prisma.spelScore.findMany({ where: { userId, game }, select: { week: true, score: true } });
  return {
    best: bestOf(game, rows.map((row) => row.score)),
    weekBest: rows.find((row) => row.week === week)?.score ?? null,
  };
}

/** `GET /spel/scores/:spel`. */
export async function gameBoard(userId: string, key: string, now = new Date()): Promise<AppGameBoard> {
  const game = requireGame(key);
  const [period, friends] = await Promise.all([periodNow(now), spelFriends(userId)]);
  const week = period.from;
  const [mine, board] = await Promise.all([myBests(userId, game, week), weekBoard(userId, game, week, friends)]);
  return { game, ...mine, board, period };
}

/**
 * `POST /spel/scores/:spel/start`: de volgende poging. De teller gaat meteen op,
 * ook als je ze niet afmaakt: zo krijgt wie opnieuw begint de volgende puzzel en
 * niet nog eens dezelfde.
 */
export async function startAttempt(userId: string, key: string, now = new Date()): Promise<AppGameAttempt> {
  const game = requireGame(key);
  const period = await periodNow(now);
  const row = await prisma.spelAttempt.upsert({
    where: { userId_game_period: { userId, game, period: period.from } },
    create: { userId, game, period: period.from, count: 1 },
    update: { count: { increment: 1 } },
    select: { count: true },
  });
  return { game, attempt: row.count, seed: attemptSeed(game, period.from, row.count), period };
}

/**
 * `POST /spel/scores`: een gespeelde ronde. Enkel wat beter is dan je beste van
 * deze periode, wordt bewaard.
 */
export async function submitScore(userId: string, key: string, score: number, now = new Date()): Promise<AppGameScoreResult> {
  const game = requireGame(key);
  requireScore(game, score);
  const [period, friends] = await Promise.all([periodNow(now), spelFriends(userId)]);
  const week = period.from;
  const before = await myBests(userId, game, week);

  const weekRecord = before.weekBest === null || betterGameScore(game, score, before.weekBest);
  const record = before.best === null || betterGameScore(game, score, before.best);
  if (weekRecord) await storeWeekBest(userId, game, week, score, now);

  const board = await weekBoard(userId, game, week, friends);
  return {
    game,
    best: record ? score : before.best,
    weekBest: weekRecord ? score : before.weekBest,
    board,
    period,
    record,
    weekRecord,
  };
}

async function storeWeekBest(userId: string, game: AppGameKey, week: string, score: number, now: Date): Promise<void> {
  const where = { userId_game_week: { userId, game, week } };
  const existing = await prisma.spelScore.findUnique({ where, select: { score: true } });
  if (existing) {
    if (!betterGameScore(game, score, existing.score)) return;
    // Enkel overschrijven wat nog altijd slechter is: twee rondes die tegelijk
    // binnenkomen, laten de beste staan.
    await prisma.spelScore.updateMany({
      where: { userId, game, week, score: appGame(game)?.order === "low" ? { gt: score } : { lt: score } },
      data: { score, achievedAt: now },
    });
    return;
  }
  try {
    await prisma.spelScore.create({ data: { userId, game, week, score, achievedAt: now } });
  } catch (error) {
    // Een andere ronde was net eerst: dan beslist de vergelijking hierboven alsnog.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      await storeWeekBest(userId, game, week, score, now);
      return;
    }
    throw error;
  }
}

/** Voor het overzicht: per spel je beste en de beste vriend van deze periode. */
export async function gameSummaries(userId: string, friends: SpelFriend[], now = new Date()): Promise<AppGameSummary[]> {
  const week = (await periodNow(now)).from;
  const byUser = new Map(friends.map((friend) => [friend.userId, friend]));
  const [mine, theirs] = await Promise.all([
    prisma.spelScore.findMany({ where: { userId }, select: { game: true, week: true, score: true } }),
    byUser.size > 0
      ? prisma.spelScore.findMany({
          where: { week, userId: { in: [...byUser.keys()] } },
          select: { game: true, userId: true, score: true },
        })
      : Promise.resolve([]),
  ]);

  return APP_GAMES.map(({ key }) => {
    const own = mine.filter((row) => row.game === key);
    const board = rankGame(
      key,
      theirs
        .filter((row) => row.game === key)
        .map((row) => {
          const friend = byUser.get(row.userId) as SpelFriend;
          return { friendId: friend.friendId, name: friend.name, me: false, score: row.score };
        }),
    );
    return {
      game: key,
      best: bestOf(key, own.map((row) => row.score)),
      weekBest: own.find((row) => row.week === week)?.score ?? null,
      leader: board[0] ?? null,
    };
  });
}
