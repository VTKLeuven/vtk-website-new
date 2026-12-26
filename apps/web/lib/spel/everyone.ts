import "server-only";

import { prisma } from "@vtk/db";

import {
  SPEL_EVERYONE_ROWS,
  appGame,
  type AppBoardRow,
  type AppEveryoneBoard,
  type AppEveryoneSetting,
  type AppGameKey,
} from "@/lib/app-api/contract";

import { almadleSeconds } from "./almadle";
import { spelDate } from "./daily";
import { spelFriends } from "./friends";
import { boardPeriod } from "./lineup";
import { getSpelLineup } from "./lineupSetting";
import { quizSeconds } from "./quiz";
import { requireGame } from "./scores";

/**
 * Het algemene klassement van Spelen (26 december 2026, intake #58 en #69): de beste dertig
 * van alle leden, naast de ranglijst van je vrienden en blokgroepen.
 *
 * **Standaard sta je erin, en je kan het uitzetten** (`SpelProfile.hiddenFromEveryone`). Omdat
 * hier ook staat wie je niet kent, krijgt de app van een ander enkel de voornaam en de eerste
 * letter van de achternaam. Een vriend staat er met de naam uit je eigen ranglijst.
 *
 * De spellen draaien op de telefoon en een score is dus niet na te rekenen (zie `scores.ts`);
 * enkel de grenzen uit het contract houden onzin tegen.
 */

type Entry = { userId: string; score: number; seconds: number | null; at: number };

/** "Martijn Van Elsacker" wordt "Martijn V.". */
export function publicName(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/);
  const initial = rest[0]?.[0];
  return initial ? `${first} ${initial.toUpperCase()}.` : first;
}

/** Beste eerst: de score (`low`: minder is beter), dan de snelste, dan wie er het eerst was. */
export function rankEveryone(entries: Entry[], order: "high" | "low"): Entry[] {
  const time = (entry: Entry) => entry.seconds ?? Number.MAX_SAFE_INTEGER;
  return [...entries].sort(
    (a, b) => (order === "low" ? a.score - b.score : b.score - a.score) || time(a) - time(b) || a.at - b.at,
  );
}

async function hiddenFor(userId: string): Promise<boolean> {
  const row = await prisma.spelProfile.findUnique({ where: { userId }, select: { hiddenFromEveryone: true } });
  return row?.hiddenFromEveryone ?? false;
}

/** Enkel wie nog lid van de site is en zich niet verborg. */
const VISIBLE = { deletedAt: null, NOT: { spelProfile: { is: { hiddenFromEveryone: true } } } } as const;

async function entriesFor(board: AppEveryoneBoard["board"], now: Date): Promise<Entry[]> {
  if (board === "quiz") {
    const rows = await prisma.spelQuizAttempt.findMany({
      where: { date: spelDate(now), finishedAt: { not: null }, user: VISIBLE },
      select: { userId: true, correct: true, startedAt: true, finishedAt: true },
    });
    const entries = rows.map((row) => ({
      userId: row.userId,
      score: row.correct,
      seconds: quizSeconds(row),
      at: row.finishedAt?.getTime() ?? 0,
    }));
    return rankEveryone(entries, "high");
  }
  if (board === "almadle") {
    const rows = await prisma.spelAlmadle.findMany({
      where: { date: spelDate(now), won: true, user: VISIBLE },
      select: { userId: true, startedAt: true, finishedAt: true, guesses: true },
    });
    // Zoals bij je vrienden: de snelste eerst, en pas dan de beurten.
    return rows
      .map((row) => ({ userId: row.userId, score: row.guesses ?? 0, seconds: almadleSeconds(row), at: row.finishedAt?.getTime() ?? 0 }))
      .sort(
        (a, b) =>
          (a.seconds ?? Number.MAX_SAFE_INTEGER) - (b.seconds ?? Number.MAX_SAFE_INTEGER) || a.score - b.score || a.at - b.at,
      );
  }
  const { from } = boardPeriod(await getSpelLineup(), spelDate(now));
  const rows = await prisma.spelScore.findMany({
    where: { game: board, week: from, user: VISIBLE },
    select: { userId: true, score: true, achievedAt: true },
  });
  return rankEveryone(
    rows.map((row) => ({ userId: row.userId, score: row.score, seconds: null, at: row.achievedAt.getTime() })),
    appGame(board)?.order === "low" ? "low" : "high",
  );
}

/** `GET /spel/iedereen?bord=`. */
export async function everyoneBoard(userId: string, key: string, now = new Date()): Promise<AppEveryoneBoard> {
  const board: AppGameKey | "quiz" | "almadle" = key === "quiz" || key === "almadle" ? key : requireGame(key);
  const [entries, friends, hidden] = await Promise.all([entriesFor(board, now), spelFriends(userId), hiddenFor(userId)]);
  const known = new Map(friends.map((friend) => [friend.userId, friend]));
  const shown = entries.slice(0, SPEL_EVERYONE_ROWS);
  const position = entries.findIndex((entry) => entry.userId === userId);
  const users = await prisma.user.findMany({
    where: { id: { in: shown.map((entry) => entry.userId) } },
    select: { id: true, name: true },
  });
  const names = new Map(users.map((user) => [user.id, user.name]));
  const toRow = (entry: Entry): AppBoardRow => {
    const me = entry.userId === userId;
    const friend = known.get(entry.userId);
    return {
      friendId: friend?.friendId ?? null,
      // Je eigen naam zet de app er zelf bij, zoals in de andere ranglijst.
      name: me ? "" : (friend?.name ?? publicName(names.get(entry.userId) ?? "")),
      me,
      score: entry.score,
      ...(entry.seconds === null ? {} : { seconds: entry.seconds }),
    };
  };
  return {
    board,
    rows: shown.map(toRow),
    players: entries.length,
    mine: position >= SPEL_EVERYONE_ROWS ? { rank: position + 1, row: toRow(entries[position]) } : null,
    hidden,
  };
}

/** `PUT /spel/iedereen`: jezelf uit elk algemeen klassement halen, of er weer in. */
export async function setEveryoneHidden(userId: string, hidden: boolean): Promise<AppEveryoneSetting> {
  await prisma.spelProfile.upsert({
    where: { userId },
    create: { userId, hiddenFromEveryone: hidden },
    update: { hiddenFromEveryone: hidden },
  });
  return { hidden };
}
