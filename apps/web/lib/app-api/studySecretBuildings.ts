import "server-only";

import { prisma } from "@vtk/db";

import { STUDY_SECRET_BUILDINGS, STUDY_SECRET_STAND_IN, isSecretStudyBuilding } from "@/lib/app-api/contract";
import { StudyEasterEggError } from "@/lib/app-api/studyEasterEggs";
import { currentWorkingYear } from "@/lib/workingYear";

/**
 * De verborgen gebouwen van Blokken (23 december 2026), een easter egg: het Triflexkot. Het
 * huidige praesidium ziet en bouwt ze, en wie het bestuur aanduidt onder Admin › Website ›
 * App › Easter eggs (`StudySecretBuilding`). Voor ieder ander bestaan ze niet: hij kan er geen
 * beginnen, en op het eiland van een ander staat er een gewoon gebouw (`veilBuilding`).
 */

/** Welke verborgen gebouwen deze persoon mag zien en bouwen. */
export async function secretBuildingsOf(userId: string): Promise<string[]> {
  const [posts, granted] = await Promise.all([
    prisma.groupMembership.count({ where: { userId, year: currentWorkingYear(), group: { type: "PRAESIDIUM" } } }),
    prisma.studySecretBuilding.findMany({ where: { userId }, select: { key: true } }),
  ]);
  const mine = new Set(granted.map((row) => row.key));
  return STUDY_SECRET_BUILDINGS.map((entry) => entry.key as string).filter((key) => posts > 0 || mine.has(key));
}

/** Het gebouw zoals deze kijker het ziet: een verborgen gebouw dat hij niet kent, wordt een gewoon. */
export function veilBuilding<T extends string | null>(building: T, visible: readonly string[]): T | string {
  return isSecretStudyBuilding(building) && !visible.includes(building as string) ? STUDY_SECRET_STAND_IN : building;
}

export type StudySecretBuildingRow = { user: { id: string; name: string }; key: string; createdAt: Date };

/** Wie er buiten het praesidium een kreeg, voor de admin. */
export async function listStudySecretBuildings(): Promise<StudySecretBuildingRow[]> {
  return prisma.studySecretBuilding.findMany({
    orderBy: { createdAt: "asc" },
    select: { key: true, createdAt: true, user: { select: { id: true, name: true } } },
  });
}

export async function grantStudySecretBuilding(userId: string, key: string): Promise<void> {
  if (!isSecretStudyBuilding(key)) throw new StudyEasterEggError("INVALID_BUILDING");
  const user = userId ? await prisma.user.count({ where: { id: userId } }) : 0;
  if (!user) throw new StudyEasterEggError("INVALID_USER");
  await prisma.studySecretBuilding.upsert({ where: { userId_key: { userId, key } }, update: {}, create: { userId, key } });
}

export async function revokeStudySecretBuilding(userId: string, key: string): Promise<void> {
  await prisma.studySecretBuilding.deleteMany({ where: { userId, key } });
}
