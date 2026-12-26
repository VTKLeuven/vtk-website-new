import "server-only";

import { prisma } from "@vtk/db";

import type { AppStudyBuildChanged } from "@/lib/app-api/contract";
import { lockedBuildingsOf } from "@/lib/app-api/studyLocks";
import { secretBuildingsOf } from "@/lib/app-api/studySecretBuildings";
import { reachedMinutes, StudySittingError } from "@/lib/app-api/studySittings";

/**
 * Een gebouw op je eiland verplaatsen, vervangen of afbreken (26 december 2026, intake #40 en
 * #65: "ik heb per ongeluk twee keer de CBA gebouwd"). Alle drie veranderen ze enkel het
 * eiland: de tijd, de bakstenen en de cijfers blijven wat ze waren.
 */

type Placed = { startedAt: Date; placeAt?: Date | null };

/** Waar een gebouw in de rij van zijn eiland staat: het moment dat het begon, of dat van na een wissel. */
export const placeOf = (build: Placed): number => (build.placeAt ?? build.startedAt).getTime();

/** De volgorde op het eiland. Stabiel: bij hetzelfde moment blijft de volgorde van de lijst. */
export function inPlace<T extends Placed>(builds: readonly T[]): T[] {
  return [...builds].sort((a, b) => placeOf(a) - placeOf(b));
}

/** Wat er op het eiland staat: afgesloten en niet geruimd. */
const STANDING = { endedAt: { not: null }, clearedAt: null } as const;

/** Twee gebouwen van plaats wisselen. Een ruïne mag ook; een werf waar je nu aan bouwt niet. */
export async function swapStudyBuilds(userId: string, id: string, other: string): Promise<AppStudyBuildChanged> {
  if (id === other) return { id };
  await prisma.$transaction(async (tx) => {
    const rows = await tx.studyBuild.findMany({
      where: { id: { in: [id, other] }, userId, ...STANDING },
      select: { id: true, startedAt: true, placeAt: true },
    });
    const a = rows.find((row) => row.id === id);
    const b = rows.find((row) => row.id === other);
    if (!a || !b) throw new StudySittingError("NOT_FOUND");
    // Een gebouw uit de overuren kan op hetzelfde moment beginnen als een ander: dan zou
    // ruilen niets doen.
    const same = placeOf(a) === placeOf(b) ? 1 : 0;
    await tx.studyBuild.update({ where: { id: a.id }, data: { placeAt: new Date(placeOf(b) + same) } });
    await tx.studyBuild.update({ where: { id: b.id }, data: { placeAt: new Date(placeOf(a)) } });
  });
  return { id };
}

/**
 * Een gebouw dat af is, een ander laten worden: alles wat niet langer duurt dan de tijd die je
 * eraan zat, zoals na een stopwatch. Er komen geen bakstenen bij en er gaan er geen af.
 */
export async function replaceStudyBuild(userId: string, id: string, building: string): Promise<AppStudyBuildChanged> {
  const build = await prisma.studyBuild.findFirst({ where: { id, userId, ...STANDING, completed: true } });
  if (!build) throw new StudySittingError("NOT_FOUND");
  if (build.building === building) return { id };
  const [secret, locked] = await Promise.all([secretBuildingsOf(userId), lockedBuildingsOf(userId)]);
  const minutes = reachedMinutes(building, build.seconds ?? 0, secret);
  if (minutes === null || locked.some((entry) => entry.key === building)) throw new StudySittingError("NOT_REACHED");
  await prisma.studyBuild.update({ where: { id }, data: { building, minutes } });
  return { id };
}

/** Een gebouw dat af is, afbreken. Twee keer tikken is geen fout. */
export async function demolishStudyBuild(userId: string, id: string, now: Date = new Date()): Promise<AppStudyBuildChanged> {
  const { count } = await prisma.studyBuild.updateMany({
    where: { id, userId, ...STANDING, completed: true },
    data: { clearedAt: now },
  });
  if (count === 0) {
    const gone = await prisma.studyBuild.count({ where: { id, userId, completed: true, clearedAt: { not: null } } });
    if (gone === 0) throw new StudySittingError("NOT_FOUND");
  }
  return { id };
}
