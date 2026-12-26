import "server-only";

import { prisma } from "@vtk/db";

import type { AppAlmadleBoard, AppBoardRow } from "@/lib/app-api/contract";
import { spelDate } from "@/lib/spel/daily";
import { SpelError, spelFriends, type SpelFriend } from "@/lib/spel/friends";

/**
 * Almadle in de app (21 december 2026): wie van jou en je vrienden het gerecht van
 * vandaag het snelst raadde. Het spel zelf is van almadle.be (repo `Almadle`); de app
 * meldt hier enkel wanneer je het spel van die dag opende en hoe het afliep.
 *
 * De klok loopt vanaf de eerste keer openen, op de server gezet, en stopt bij het
 * einde. Wie de app tijdens het spel bijwerkte, of wiens start niet aankwam, heeft
 * geen tijd en staat achteraan met enkel zijn beurten.
 */

/** Zoveel beurten geeft almadle.be (`maxAttempts`); meer kan niet. */
export const ALMADLE_MAX_GUESSES = 10;
/** Na zoveel uur na het openen telt een einde niet meer. */
const ALMADLE_OPEN_MS = 24 * 60 * 60 * 1000;

type Row = { userId: string; startedAt: Date | null; finishedAt: Date | null; guesses: number | null; won: boolean | null };

/** Hoelang iemand over het gerecht deed; `null` als de start niet aankwam. */
export function almadleSeconds(row: Pick<Row, "startedAt" | "finishedAt">): number | null {
  if (!row.startedAt || !row.finishedAt) return null;
  return Math.max(0, Math.round((row.finishedAt.getTime() - row.startedAt.getTime()) / 1000));
}

/** Snelst eerst, dan minder beurten, dan op naam. Zonder tijd achteraan. */
export function rankAlmadle(rows: AppBoardRow[]): AppBoardRow[] {
  return [...rows].sort(
    (a, b) =>
      (a.seconds ?? Number.MAX_SAFE_INTEGER) - (b.seconds ?? Number.MAX_SAFE_INTEGER) ||
      a.score - b.score ||
      a.name.localeCompare(b.name, "nl"),
  );
}

/** Enkel vandaag, of gisteren voor wie rond middernacht speelt. */
function checkDate(date: string, now: Date): void {
  const yesterday = spelDate(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  if (date !== spelDate(now) && date !== yesterday) throw new SpelError("ALMADLE_CLOSED");
}

async function boardFor(userId: string, date: string, friends: SpelFriend[]): Promise<AppBoardRow[]> {
  const names = new Map(friends.map((friend) => [friend.userId, friend]));
  const rows = await prisma.spelAlmadle.findMany({
    where: { date, won: true, userId: { in: [userId, ...names.keys()] } },
    select: { userId: true, startedAt: true, finishedAt: true, guesses: true },
  });
  return rankAlmadle(
    rows.map((row) => {
      const friend = names.get(row.userId);
      return {
        friendId: friend?.friendId ?? null,
        name: friend?.name ?? "",
        me: row.userId === userId,
        score: row.guesses ?? 0,
        seconds: almadleSeconds(row),
      };
    }),
  );
}

async function payload(userId: string, date: string): Promise<AppAlmadleBoard> {
  const [mine, friends] = await Promise.all([
    prisma.spelAlmadle.findUnique({
      where: { userId_date: { userId, date } },
      select: { userId: true, startedAt: true, finishedAt: true, guesses: true, won: true },
    }),
    spelFriends(userId),
  ]);
  return {
    date,
    mine: mine
      ? { guesses: mine.guesses, won: mine.won, seconds: almadleSeconds(mine), finished: Boolean(mine.finishedAt) }
      : null,
    board: await boardFor(userId, date, friends),
  };
}

/** De ranglijst van een dag. */
export async function getAlmadle(userId: string, date: string | null, now = new Date()): Promise<AppAlmadleBoard> {
  const day = date ?? spelDate(now);
  checkDate(day, now);
  return payload(userId, day);
}

/** Het spel van die dag geopend: de klok loopt vanaf de eerste keer. */
export async function startAlmadle(userId: string, date: string, now = new Date()): Promise<AppAlmadleBoard> {
  checkDate(date, now);
  await prisma.spelAlmadle.upsert({
    where: { userId_date: { userId, date } },
    create: { userId, date, startedAt: now },
    update: {},
  });
  return payload(userId, date);
}

/** Het einde: geraden of de beurten op. Enkel het eerste einde telt. */
export async function finishAlmadle(
  userId: string,
  input: { date: string; guesses: number; won: boolean },
  now = new Date(),
): Promise<AppAlmadleBoard> {
  checkDate(input.date, now);
  if (!Number.isInteger(input.guesses) || input.guesses < 1 || input.guesses > ALMADLE_MAX_GUESSES) {
    throw new SpelError("ALMADLE_CLOSED");
  }
  const existing = await prisma.spelAlmadle.findUnique({
    where: { userId_date: { userId, date: input.date } },
    select: { startedAt: true, finishedAt: true },
  });
  if (!existing) {
    // De start kwam niet aan: je uitslag telt, zonder tijd.
    await prisma.spelAlmadle.create({
      data: { userId, date: input.date, finishedAt: now, guesses: input.guesses, won: input.won },
    });
  } else if (!existing.finishedAt) {
    const late = existing.startedAt && now.getTime() - existing.startedAt.getTime() > ALMADLE_OPEN_MS;
    await prisma.spelAlmadle.updateMany({
      where: { userId, date: input.date, finishedAt: null },
      data: { finishedAt: now, guesses: input.guesses, won: input.won, ...(late ? { startedAt: null } : {}) },
    });
  }
  return payload(userId, input.date);
}

