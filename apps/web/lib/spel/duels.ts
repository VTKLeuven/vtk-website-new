import "server-only";

import { prisma } from "@vtk/db";

import { betterGameScore, type AppDuel, type AppGameKey } from "@/lib/app-api/contract";
import { usersWantingTopic } from "@/lib/app-api/notificationPrefs";
import { sendPushToUsers } from "@/lib/app-api/push";

import { firstName, SpelError, spelFriends, type SpelFriend } from "./friends";
import { requireGame, requireScore } from "./scores";

/**
 * Uitdagingen: je speelt een minispel, en een vriend speelt daarna precies
 * hetzelfde (`seed`: dezelfde opgaven, dezelfde volgorde). Wie beter doet, wint.
 *
 * Bewust niet live tegen elkaar: dat vraagt dat jullie allebei tegelijk de app
 * openhebben, en een server die de stand doorgeeft. Om de beurt werkt ook als de
 * ander in de les zit, en het spel blijft op de telefoon.
 */

/** Zolang kan de ander spelen. */
export const DUEL_DAYS = 7;
/** Zoveel uitdagingen mag je tegelijk open hebben staan. */
export const MAX_OPEN_DUELS = 20;

type DuelRow = {
  id: string;
  game: string;
  seed: number;
  challengerId: string;
  opponentId: string;
  challengerScore: number;
  opponentScore: number | null;
  createdAt: Date;
  playedAt: Date | null;
  expiresAt: Date;
  challenger: { name: string };
  opponent: { name: string };
};

const duelSelect = {
  id: true,
  game: true,
  seed: true,
  challengerId: true,
  opponentId: true,
  challengerScore: true,
  opponentScore: true,
  createdAt: true,
  playedAt: true,
  expiresAt: true,
  challenger: { select: { name: true } },
  opponent: { select: { name: true } },
} as const;

/** Vanuit `userId` bekeken: gewonnen, verloren of gelijk. */
export function duelOutcome(
  game: AppGameKey,
  mine: number | null,
  theirs: number | null,
): "won" | "lost" | "draw" | null {
  if (mine === null || theirs === null) return null;
  if (mine === theirs) return "draw";
  return betterGameScore(game, mine, theirs) ? "won" : "lost";
}

export function toAppDuel(row: DuelRow, userId: string, friends: SpelFriend[], now: Date): AppDuel | null {
  const game = (() => {
    try {
      return requireGame(row.game);
    } catch {
      return null;
    }
  })();
  if (!game) return null;
  const challenger = row.challengerId === userId;
  const otherId = challenger ? row.opponentId : row.challengerId;
  const otherName = challenger ? row.opponent.name : row.challenger.name;
  const myScore = challenger ? row.challengerScore : row.opponentScore;
  const theirScore = challenger ? row.opponentScore : row.challengerScore;
  const played = row.opponentScore !== null;
  return {
    id: row.id,
    game,
    seed: row.seed,
    role: challenger ? "challenger" : "opponent",
    // Wie intussen geen vriend meer is, staat er nog bij naam; zijn id kent de app dan niet.
    friendId: friends.find((friend) => friend.userId === otherId)?.friendId ?? "",
    friendName: otherName,
    myScore,
    theirScore,
    status: played ? "done" : row.expiresAt <= now ? "expired" : "open",
    outcome: duelOutcome(game, myScore, theirScore),
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

/**
 * Wat in het overzicht staat: wat nog open is, en wat de laatste week gespeeld
 * of verlopen is. Open eerst, dan het nieuwste.
 */
export async function listDuels(userId: string, friends: SpelFriend[], now = new Date()): Promise<AppDuel[]> {
  const since = new Date(now.getTime() - DUEL_DAYS * 86_400_000);
  const rows = await prisma.spelDuel.findMany({
    where: {
      OR: [{ challengerId: userId }, { opponentId: userId }],
      AND: [{ OR: [{ createdAt: { gte: since } }, { playedAt: { gte: since } }] }],
    },
    select: duelSelect,
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return rows
    .map((row) => toAppDuel(row, userId, friends, now))
    .filter((duel): duel is AppDuel => duel !== null)
    .sort((a, b) => Number(b.status === "open") - Number(a.status === "open"));
}

/** `POST /spel/duels`: je speelde, en daagt een vriend uit om hetzelfde te doen. */
export async function createDuel(
  userId: string,
  input: { game: string; friendId: string; seed: number; score: number },
  now = new Date(),
): Promise<AppDuel> {
  const game = requireGame(input.game);
  const score = requireScore(game, input.score);
  const friends = await spelFriends(userId);
  const friend = friends.find((candidate) => candidate.friendId === input.friendId);
  if (!friend) throw new SpelError("NOT_A_FRIEND");

  const open = await prisma.spelDuel.count({
    where: { challengerId: userId, opponentScore: null, expiresAt: { gt: now } },
  });
  if (open >= MAX_OPEN_DUELS) throw new SpelError("TOO_MANY_DUELS");

  const row = await prisma.spelDuel.create({
    data: {
      game,
      seed: input.seed,
      challengerId: userId,
      opponentId: friend.userId,
      challengerScore: score,
      createdAt: now,
      expiresAt: new Date(now.getTime() + DUEL_DAYS * 86_400_000),
    },
    select: duelSelect,
  });

  const wanting = await usersWantingTopic([friend.userId], "spel.duel");
  if (wanting.length > 0) {
    await sendPushToUsers(wanting, {
      title: `${firstName(row.challenger.name)} daagt je uit`,
      body: "Speel hetzelfde spel en doe beter. Je hebt een week.",
      // Meteen de uitdaging zelf, in plaats van de lijst met alle spelletjes.
      path: `/spel/${game}?duel=${encodeURIComponent(row.id)}`,
    });
  }
  return toAppDuel(row, userId, friends, now) as AppDuel;
}

/** `POST /spel/duels/:id`: de tegenstander speelde. Kan maar één keer. */
export async function playDuel(userId: string, duelId: string, score: number, now = new Date()): Promise<AppDuel> {
  const found = await prisma.spelDuel.findFirst({ where: { id: duelId, opponentId: userId }, select: duelSelect });
  if (!found) throw new SpelError("DUEL_NOT_FOUND");
  if (found.opponentScore !== null) throw new SpelError("DUEL_PLAYED");
  if (found.expiresAt <= now) throw new SpelError("DUEL_EXPIRED");
  const game = requireGame(found.game);
  requireScore(game, score);

  const { count } = await prisma.spelDuel.updateMany({
    where: { id: duelId, opponentId: userId, opponentScore: null },
    data: { opponentScore: score, playedAt: now },
  });
  if (count === 0) throw new SpelError("DUEL_PLAYED");

  const row = { ...found, opponentScore: score, playedAt: now };
  const friends = await spelFriends(userId);
  const duel = toAppDuel(row, userId, friends, now) as AppDuel;

  const wanting = await usersWantingTopic([found.challengerId], "spel.duel");
  if (wanting.length > 0) {
    const result = duelOutcome(game, found.challengerScore, score);
    const name = firstName(found.opponent.name);
    await sendPushToUsers(wanting, {
      title:
        result === "won"
          ? `Je won van ${name}`
          : result === "lost"
            ? `${name} won je uitdaging`
            : `Gelijkspel met ${name}`,
      body: "Bekijk de uitslag in Spelen.",
      path: "/spelen",
    });
  }
  return duel;
}
