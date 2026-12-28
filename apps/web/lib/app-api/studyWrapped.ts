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
  activeSpans,
  clipSession,
  closeAbandonedSessions,
  landmarkStates,
  netSeconds,
  overlapping,
  type StudySessionRow,
} from "@/lib/app-api/study";
import { studyDayOf } from "@/lib/app-api/studyBirds";
import { readStudyLook, secondsPerSubject, studyBuildInclude, toAppBuild } from "@/lib/app-api/studyCity";
import { inPlace } from "@/lib/app-api/studyPlots";
import { veilBuilding } from "@/lib/app-api/studySecretBuildings";
import { longestFocus, secondsPerHour, sittingsOf } from "@/lib/app-api/studyStats";
import { wrappedBounds, wrappedReady } from "@/lib/app-api/studyWrappedReady";
import { ymdKey } from "@/lib/brussels";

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

/** Op hoeveel studiedagen (4:00 tot 4:00) je studeerde. Wie tot 1:00 doorging, begon geen nieuwe dag. */
export function wrappedDays(sessions: StudySessionRow[], now: Date): number {
  const days = new Set<string>();
  for (const session of sessions) {
    if (netSeconds(session, now) <= 0) continue;
    for (const [from, to] of activeSpans(session, now)) {
      days.add(ymdKey(studyDayOf(new Date(from))));
      // Een stuk is hoogstens een halve dag, dus het raakt er hoogstens twee.
      if (to > from) days.add(ymdKey(studyDayOf(new Date(to - 1))));
    }
  }
  return days.size;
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
    days: wrappedDays(sessions, now),
    longestSeconds: longestFocus(sittingsOf(sessions), now),
    hours,
    ...wrappedRhythm(hours),
    subjects: secondsPerSubject(sessions, now)
      .flatMap(({ name, seconds }) => (name ? [{ name, seconds }] : []))
      .slice(0, MAX_SUBJECTS),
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
