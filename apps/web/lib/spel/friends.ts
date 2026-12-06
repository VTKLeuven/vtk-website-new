import "server-only";

import { createHash } from "node:crypto";

import { prisma } from "@vtk/db";

import type { AppSpelErrorCode } from "@/lib/app-api/contract";
import { praesidiumGroupMembers } from "@/lib/app-api/studyGroups";

/**
 * De vrienden van Spelen zijn die van de planning: wie elkaars QR-code scande
 * (`PlanningFriendship`, `lib/burgieclan/friends.ts`). Een tweede vriendenlijst
 * zou twee keer scannen vragen voor hetzelfde.
 *
 * **Daarbij komt het praesidium** (december 2026): wie in de praesidiumgroep van
 * samen blokken zit, ziet de scores van de anderen daarin, zoals in die groep,
 * zonder te scannen. Wie uit die groep stapt, valt ook hier weg. Enkel Spelen
 * telt hen als vrienden: de planning, de lessen en de vriendenlijst in de app
 * blijven bij wie je echt scande.
 *
 * Naar buiten gaat enkel de id van de vriendschap, nooit die van het account. Een
 * collega van het praesidium heeft geen vriendschap in de databank en krijgt een
 * id die uit het paar volgt (`praesidiumFriendId`).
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
  const friends: SpelFriend[] = rows.map((row) => {
    const other = row.userAId === userId ? row.userB : row.userA;
    return { friendId: row.id, userId: other.id, name: other.name };
  });

  const praesidium = await praesidiumGroupMembers();
  if (!praesidium.some((member) => member.id === userId)) return friends;
  const known = new Set(friends.map((friend) => friend.userId));
  for (const member of praesidium) {
    if (member.id === userId || known.has(member.id)) continue;
    friends.push({ friendId: praesidiumFriendId(userId, member.id), userId: member.id, name: member.name });
  }
  return friends;
}

/** Voor twee collega's van het praesidium van allebei kanten dezelfde id, zonder hun account-id. */
function praesidiumFriendId(userId: string, otherId: string): string {
  const pair = [userId, otherId].sort().join(":");
  return `praesidium-${createHash("sha256").update(pair).digest("base64url").slice(0, 22)}`;
}

/** Zo groot mag een vriendengroep worden voor we stoppen met zoeken. */
const MAX_GROUP = 2_000;

/**
 * De vriendengroep van een lid voor de quiz: iedereen die via vrienden met hem
 * verbonden is. Wie elkaars score ziet, moet dezelfde vragen krijgen, en met
 * vriendschappen per paar (A met B, B met C) is dat enkel waar voor de hele
 * keten. Het praesidium is daarin één geheel: raakt de keten één lid, dan zit
 * het hele praesidium erin. De sleutel is de kleinste account-id in de groep: die
 * blijft dezelfde zolang de groep dezelfde is, en gaat nooit naar buiten.
 */
export async function quizGroupKey(userId: string): Promise<string> {
  const praesidium = new Set((await praesidiumGroupMembers()).map((member) => member.id));
  let praesidiumIn = false;
  const seen = new Set([userId]);
  let frontier = [userId];
  while (frontier.length > 0 && seen.size < MAX_GROUP) {
    const next: string[] = [];
    const add = (id: string) => {
      if (seen.has(id)) return;
      seen.add(id);
      next.push(id);
    };
    if (!praesidiumIn && frontier.some((id) => praesidium.has(id))) {
      praesidiumIn = true;
      praesidium.forEach(add);
    }
    const rows = await prisma.planningFriendship.findMany({
      where: { OR: [{ userAId: { in: frontier } }, { userBId: { in: frontier } }] },
      select: { userAId: true, userBId: true },
    });
    for (const row of rows) {
      add(row.userAId);
      add(row.userBId);
    }
    frontier = next;
  }
  return [...seen].sort()[0];
}

/** De voornaam, voor in een ranglijst en een pushbericht. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}
