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
 * **En je studiegroepen** (21 december 2026): wie met jou in een groep van samen
 * blokken zit, staat ook in je ranglijsten, zoals in die groep. Tot dan zag je in
 * Spelen enkel wie je scande, en dat begreep niemand die al in drie groepen zat.
 * Wie uit de groep stapt, valt ook hier weg.
 *
 * Naar buiten gaat enkel de id van de vriendschap, nooit die van het account. Een
 * collega van het praesidium of een groepsgenoot heeft geen vriendschap in de
 * databank en krijgt een id die uit het paar volgt (`pairFriendId`).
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

  const known = new Set(friends.map((friend) => friend.userId));
  const add = (prefix: string, member: { id: string; name: string }) => {
    if (member.id === userId || known.has(member.id)) return;
    known.add(member.id);
    friends.push({ friendId: pairFriendId(prefix, userId, member.id), userId: member.id, name: member.name });
  };

  const [praesidium, groupMates] = await Promise.all([praesidiumGroupMembers(), studyGroupMates(userId)]);
  if (praesidium.some((member) => member.id === userId)) {
    for (const member of praesidium) add("praesidium", member);
  }
  for (const member of groupMates) add("groep", member);
  return friends;
}

/** Iedereen die met `userId` in een gewone groep van samen blokken zit. */
async function studyGroupMates(userId: string): Promise<{ id: string; name: string }[]> {
  const rows = await prisma.studyGroupMember.findMany({
    where: {
      userId: { not: userId },
      user: { deletedAt: null },
      group: { members: { some: { userId } } },
    },
    select: { user: { select: { id: true, name: true } } },
  });
  return rows.map((row) => row.user);
}

/** Voor twee mensen zonder vriendschap van allebei kanten dezelfde id, zonder hun account-id. */
function pairFriendId(prefix: string, userId: string, otherId: string): string {
  const pair = [userId, otherId].sort().join(":");
  return `${prefix}-${createHash("sha256").update(pair).digest("base64url").slice(0, 22)}`;
}

/** De voornaam, voor in een ranglijst en een pushbericht. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}
