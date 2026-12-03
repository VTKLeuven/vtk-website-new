import "server-only";

import { prisma } from "@vtk/db";

import type { AppSpelErrorCode } from "@/lib/app-api/contract";

/**
 * De vrienden van Spelen zijn die van de planning: wie elkaars QR-code scande
 * (`PlanningFriendship`, `lib/burgieclan/friends.ts`). Een tweede vriendenlijst
 * zou twee keer scannen vragen voor hetzelfde.
 *
 * Naar buiten gaat enkel de id van de vriendschap, nooit die van het account.
 */
export type SpelFriend = { friendId: string; userId: string; name: string };

export class SpelError extends Error {
  constructor(readonly code: AppSpelErrorCode) {
    super(code);
  }
}

export async function spelFriends(userId: string): Promise<SpelFriend[]> {
  const rows = await prisma.planningFriendship.findMany({
    where: { OR: [{ userAId: userId }, { userBId: userId }] },
    select: {
      id: true,
      userAId: true,
      userA: { select: { id: true, name: true } },
      userB: { select: { id: true, name: true } },
    },
  });
  return rows.map((row) => {
    const other = row.userAId === userId ? row.userB : row.userA;
    return { friendId: row.id, userId: other.id, name: other.name };
  });
}

/** Zo groot mag een vriendengroep worden voor we stoppen met zoeken. */
const MAX_GROUP = 2_000;

/**
 * De vriendengroep van een lid voor de quiz: iedereen die via vrienden met hem
 * verbonden is. Wie elkaars score ziet, moet dezelfde vragen krijgen, en met
 * vriendschappen per paar (A met B, B met C) is dat enkel waar voor de hele
 * keten. De sleutel is de kleinste account-id in de groep: die blijft dezelfde
 * zolang de groep dezelfde is, en gaat nooit naar buiten.
 */
export async function quizGroupKey(userId: string): Promise<string> {
  const seen = new Set([userId]);
  let frontier = [userId];
  while (frontier.length > 0 && seen.size < MAX_GROUP) {
    const rows = await prisma.planningFriendship.findMany({
      where: { OR: [{ userAId: { in: frontier } }, { userBId: { in: frontier } }] },
      select: { userAId: true, userBId: true },
    });
    const next: string[] = [];
    for (const row of rows) {
      for (const id of [row.userAId, row.userBId]) {
        if (!seen.has(id)) {
          seen.add(id);
          next.push(id);
        }
      }
    }
    frontier = next;
  }
  return [...seen].sort()[0];
}

/** De voornaam, voor in een ranglijst en een pushbericht. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}
