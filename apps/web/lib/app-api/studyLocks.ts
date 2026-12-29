import "server-only";

import { prisma } from "@vtk/db";

import { parseBuildingLocks, type BuildingLocks } from "@/lib/app-api/studyLockRules";

/**
 * Gebouwen die je eerst moet ontgrendelen (december 2026). Het bestuur zet onder
 * Admin › Website › App › Gebouwen een prijs in bakstenen bij een gebouw; zonder prijs
 * is het open, en standaard is alles open. Wie betaalt, krijgt een `StudyItem`
 * `building:<sleutel>` en houdt het, ook als de prijs later verandert of wegvalt.
 *
 * Een timer of pomodoro op een gebouw dat dicht is, kan niet beginnen; een stopwatch
 * slaat het over en groeit naar het grootste gebouw dat open is.
 */
export const STUDY_LOCKS_SETTING = "blokken.slot";

export async function getBuildingLocks(): Promise<BuildingLocks> {
  const row = await prisma.setting.findUnique({ where: { key: STUDY_LOCKS_SETTING } });
  return parseBuildingLocks(row?.value);
}

export async function saveBuildingLocks(locks: BuildingLocks): Promise<void> {
  const value = parseBuildingLocks(locks);
  await prisma.setting.upsert({
    where: { key: STUDY_LOCKS_SETTING },
    create: { key: STUDY_LOCKS_SETTING, value },
    update: { value },
  });
}

/** Per persoon de gebouwen die voor hem nog dicht zijn, met hun prijs. */
export async function lockedBuildingsFor(userIds: string[]): Promise<Map<string, { key: string; price: number }[]>> {
  const locks = await getBuildingLocks();
  const priced = Object.entries(locks);
  const out = new Map<string, { key: string; price: number }[]>();
  if (priced.length === 0 || userIds.length === 0) return out;
  const owned = await prisma.studyItem.findMany({
    where: { userId: { in: userIds }, item: { in: priced.map(([key]) => `building:${key}`) } },
    select: { userId: true, item: true },
  });
  const itemsOf = new Map<string, Set<string>>(userIds.map((userId) => [userId, new Set()]));
  for (const row of owned) itemsOf.get(row.userId)?.add(row.item);
  for (const [userId, mine] of itemsOf) {
    out.set(
      userId,
      priced.filter(([key]) => !mine.has(`building:${key}`)).map(([key, price]) => ({ key, price })),
    );
  }
  return out;
}

export async function lockedBuildingsOf(userId: string): Promise<{ key: string; price: number }[]> {
  return (await lockedBuildingsFor([userId])).get(userId) ?? [];
}

/** Een timer of pomodoro op een gebouw dat nog dicht is. */
export class StudyBuildingLockedError extends Error {
  constructor() {
    super("LOCKED");
    this.name = "StudyBuildingLockedError";
  }
}
