import "server-only";

import { prisma } from "@vtk/db";

import { STUDY_BREAK_OPEN_MINUTES, type AppStudyBreakRequest } from "@/lib/app-api/contract";

/**
 * Een vraag om pauze zoals de app ze toont: wie vroeg, tot wanneer je kan antwoorden en
 * wie eraan komt (december 2026). Enkel het lezen; vragen en antwoorden staan in
 * `studyNudges.ts`. Apart gehouden zodat `studyGroups.ts` de lopende vraag per groep kan
 * meesturen zonder een kring van imports.
 */

export const STUDY_BREAK_OPEN_MS = STUDY_BREAK_OPEN_MINUTES * 60 * 1000;

type PauseRow = {
  id: string;
  fromId: string;
  groupId: string;
  createdAt: Date;
  replies: { userId: string; createdAt: Date }[];
};

const PAUSE_SELECT = {
  id: true,
  fromId: true,
  groupId: true,
  createdAt: true,
  replies: { select: { userId: true, createdAt: true }, orderBy: { createdAt: "asc" as const } },
};

/** Een naam zoals in een melding: de voornaam. Wie zijn account wiste, is "Iemand". */
function firstNames(people: { id: string; name: string }[]): Map<string, string> {
  return new Map(people.map((person) => [person.id, person.name.trim().split(/\s+/)[0] || person.name]));
}

async function toStates(rows: PauseRow[], groupNameOf: (groupId: string) => string): Promise<AppStudyBreakRequest[]> {
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.flatMap((row) => [row.fromId, ...row.replies.map((reply) => reply.userId)]))];
  const names = firstNames(await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }));
  const nameOf = (id: string) => names.get(id) ?? "Iemand";
  return rows.map((row) => ({
    id: row.id,
    groupId: row.groupId,
    groupName: groupNameOf(row.groupId),
    fromId: row.fromId,
    fromName: nameOf(row.fromId),
    at: row.createdAt.toISOString(),
    openUntil: new Date(row.createdAt.getTime() + STUDY_BREAK_OPEN_MS).toISOString(),
    coming: row.replies.map((reply) => ({ userId: reply.userId, name: nameOf(reply.userId), at: reply.createdAt.toISOString() })),
  }));
}

/** Eén vraag, of `null` als ze niet bestaat. Wie ze mag zien, beslist de beller. */
export async function pauseById(id: string, groupName: (groupId: string) => string): Promise<AppStudyBreakRequest | null> {
  const row = await prisma.studyNudge.findFirst({ where: { id, kind: "pause" }, select: PAUSE_SELECT });
  if (!row) return null;
  return (await toStates([row], groupName))[0] ?? null;
}

/** De groep van een vraag, om na te gaan of wie ze opent erin zit. */
export async function pauseGroupId(id: string): Promise<{ groupId: string; fromId: string; createdAt: Date } | null> {
  return prisma.studyNudge.findFirst({ where: { id, kind: "pause" }, select: { groupId: true, fromId: true, createdAt: true } });
}

/** Per groep de laatste vraag waarop nog te antwoorden valt. */
export async function openPausesOf(
  groups: { id: string; name: string }[],
  now: Date,
): Promise<Map<string, AppStudyBreakRequest>> {
  if (groups.length === 0) return new Map();
  const rows = await prisma.studyNudge.findMany({
    where: {
      kind: "pause",
      groupId: { in: groups.map((group) => group.id) },
      createdAt: { gt: new Date(now.getTime() - STUDY_BREAK_OPEN_MS) },
    },
    orderBy: { createdAt: "desc" },
    select: PAUSE_SELECT,
  });
  const latest = new Map<string, PauseRow>();
  for (const row of rows) if (!latest.has(row.groupId)) latest.set(row.groupId, row);
  const nameOf = new Map(groups.map((group) => [group.id, group.name]));
  const states = await toStates([...latest.values()], (groupId) => nameOf.get(groupId) ?? "");
  return new Map(states.map((state) => [state.groupId, state]));
}
