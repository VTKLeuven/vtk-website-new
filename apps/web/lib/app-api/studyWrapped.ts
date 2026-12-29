import "server-only";

import { prisma } from "@vtk/db";

import {
  STUDY_WRAPPED_BUILDS,
  STUDY_WRAPPED_RHYTHM_SHARE,
  type AppStudyWrapped,
  type AppStudyWrappedReady,
  type AppStudyWrappedRhythm,
} from "@/lib/app-api/contract";
import {
  STUDY_SESSION_BUILD_INCLUDE,
  clipSession,
  closeAbandonedSessions,
  landmarkStates,
  netSeconds,
  overlapping,
  totalsPerDay,
  type StudySessionRow,
} from "@/lib/app-api/study";
import { readStudyLook, secondsPerSubject, studyBuildInclude, toAppBuild } from "@/lib/app-api/studyCity";
import { inPlace } from "@/lib/app-api/studyPlots";
import { veilBuilding } from "@/lib/app-api/studySecretBuildings";
import { secondsPerHour } from "@/lib/app-api/studyStats";
import { longestFocus, sittingsOf } from "@/lib/app-api/studyStretch";
import { wrappedBounds, wrappedReady } from "@/lib/app-api/studyWrappedReady";

/**
 * Blok Wrapped (28 december 2026): je blok als verhaal, na je laatste examen. Elk cijfer komt
 * uit dezelfde functies als je statistieken en je eiland, zodat er nergens een ander getal
 * staat. Wanneer ze er is, zegt `studyWrappedReady.ts`.
 */

const MAX_SUBJECTS = 3;
const sumHours = (hours: readonly number[], from: number, until: number) =>
  hours.slice(from, until).reduce((total, seconds) => total + seconds, 0);

/** Nachtuil, vroege vogel of geen van beide, uit de uren waarop je echt studeerde. */
export function wrappedRhythm(hours: readonly number[]): { rhythm: AppStudyWrappedRhythm; lateSeconds: number; earlySeconds: number } {
  const total = sumHours(hours, 0, 24);
  const lateSeconds = sumHours(hours, 22, 24) + sumHours(hours, 0, 4);
  const earlySeconds = sumHours(hours, 4, 9);
  const enough = (seconds: number) => total > 0 && seconds >= total * STUDY_WRAPPED_RHYTHM_SHARE;
  const rhythm = enough(lateSeconds) && lateSeconds >= earlySeconds ? "uil" : enough(earlySeconds) ? "haan" : "dag";
  return { rhythm, lateSeconds, earlySeconds };
}

/**
 * De vakken waar je het langst aan zat. Leeg als je meeste tijd naar geen vak ging: dan is "je
 * meeste tijd ging naar" niet waar.
 */
export function wrappedSubjects(sessions: StudySessionRow[], now: Date): AppStudyWrapped["subjects"] {
  const all = secondsPerSubject(sessions, now);
  const nameless = all.find(({ name }) => name === null)?.seconds ?? 0;
  const named = all.flatMap(({ name, seconds }) => (name ? [{ name, seconds }] : []));
  return named.length > 0 && named[0].seconds > nameless ? named.slice(0, MAX_SUBJECTS) : [];
}

export async function studyWrapped(userId: string, now: Date = new Date()): Promise<AppStudyWrapped | null> {
  await closeAbandonedSessions(userId, now);
  const ready = await wrappedReady(userId, now);
  return ready && wrappedOver(userId, ready, now);
}

async function wrappedOver(userId: string, ready: AppStudyWrappedReady, now: Date): Promise<AppStudyWrapped> {
  const { gte, lt } = wrappedBounds(ready);
  const standing = { userId, endedAt: { not: null }, clearedAt: null, startedAt: { gte, lt } };
  const [rows, builds, built, before, after, profile] = await Promise.all([
    prisma.studySession.findMany({
      where: { userId, ...overlapping(gte, lt) },
      orderBy: { startedAt: "asc" },
      include: STUDY_SESSION_BUILD_INCLUDE,
    }),
    prisma.studyBuild.findMany({
      where: standing,
      orderBy: { startedAt: "desc" },
      take: STUDY_WRAPPED_BUILDS,
      include: studyBuildInclude,
    }),
    prisma.studyBuild.count({ where: { ...standing, completed: true } }),
    landmarkStates(userId, now, gte),
    landmarkStates(userId, now, lt),
    prisma.studyProfile.findUnique({ where: { userId }, select: { theme: true, look: true } }),
  ]);
  const sessions = rows.flatMap((row) => clipSession(row, gte, lt, now) ?? []);
  const hours = secondsPerHour(sessions, now);

  return {
    ...ready,
    seconds: sessions.reduce((total, session) => total + netSeconds(session, now), 0),
    days: [...totalsPerDay(sessions, now).values()].filter((seconds) => seconds > 0).length,
    longestSeconds: longestFocus(sittingsOf(sessions), now),
    hours,
    ...wrappedRhythm(hours),
    subjects: wrappedSubjects(sessions, now),
    built,
    // Bedoeld om te delen, dus een verborgen gebouw staat er als een gewoon op.
    builds: inPlace(builds.reverse())
      .map(toAppBuild)
      .map((build) => ({ ...build, building: veilBuilding(build.building, []) })),
    landmarks: after.filter(
      ({ key, seconds }) => seconds > (before.find((landmark) => landmark.key === key)?.seconds ?? 0),
    ),
    theme: profile?.theme ?? "gewoon",
    look: readStudyLook(profile?.look),
  };
}
