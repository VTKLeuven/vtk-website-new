import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";

import {
  APP_GAMES,
  appGame,
  betterGameScore,
  type AppBoardRow,
  type AppGameBoard,
  type AppGameKey,
  type AppGameScoreResult,
  type AppGameSummary,
} from "@/lib/app-api/contract";

import { spelWeek } from "./daily";
import { SpelError, spelFriends, type SpelFriend } from "./friends";

/**
 * De scores van de minispellen: per lid en per spel de beste van elke week.
 *
 * De spellen draaien op de telefoon, dus de server kan een score niet narekenen.
 * Wat hij wel doet: enkel spellen die bestaan, enkel scores binnen wat een mens
 * kan halen (`APP_GAMES` in het contract), en enkel je vrienden in de ranglijst.
 * Wie zijn eigen app ombouwt om valse scores te sturen, staat bovenaan in een
 * lijst die enkel zijn vrienden zien; dat is de prijs niet waard om meer te doen.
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
  const week = spelWeek(now);
  const [mine, friends] = await Promise.all([myBests(userId, game, week), spelFriends(userId)]);
  return { game, ...mine, board: await weekBoard(userId, game, week, friends) };
}

/**
 * `POST /spel/scores`: een gespeelde ronde. Enkel wat beter is dan je beste van
 * deze week, wordt bewaard.
 */
export async function submitScore(userId: string, key: string, score: number, now = new Date()): Promise<AppGameScoreResult> {
  const game = requireGame(key);
  requireScore(game, score);
  const week = spelWeek(now);
  const before = await myBests(userId, game, week);

  const weekRecord = before.weekBest === null || betterGameScore(game, score, before.weekBest);
  const record = before.best === null || betterGameScore(game, score, before.best);
  if (weekRecord) await storeWeekBest(userId, game, week, score, now);

  const board = await weekBoard(userId, game, week, await spelFriends(userId));
  return {
    game,
    best: record ? score : before.best,
    weekBest: weekRecord ? score : before.weekBest,
    board,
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

/** Voor het overzicht: per spel je beste en de beste vriend van deze week. */
export async function gameSummaries(userId: string, friends: SpelFriend[], now = new Date()): Promise<AppGameSummary[]> {
  const week = spelWeek(now);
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
