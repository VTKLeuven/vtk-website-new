import "server-only";

import { prisma } from "@vtk/db";

import type { AppLocale, AppStudyCityPeriod, AppStudyGroupBoard, AppStudyStats } from "@/lib/app-api/contract";
import {
  closeAbandonedSessions,
  countsOnBoard,
  cutoffFor,
  freeDaysOf,
  netSeconds,
  streakFrom,
  studyLockRequiredFrom,
  totalsPerDay,
  type StudySessionRow,
} from "@/lib/app-api/study";
import { cityRange, longestStreak, secondsPerSubject } from "@/lib/app-api/studyCity";
import { groupForHistory } from "@/lib/app-api/studyGroups";
import { brusselsMinutesOfDay, brusselsWallClockMinutes, shiftYMD, ymdKey, type YMD } from "@/lib/brussels";

/**
 * Cijfers over studeertijd (december 2026): die van jezelf, enkel voor jou, en de stand
 * van een groep in een vorige week of maand.
 */

const HOUR_MS = 60 * 60 * 1000;

const bounds = (range: { from: YMD; to: YMD }) => ({
  gte: brusselsWallClockMinutes(range.from, 0),
  lt: brusselsWallClockMinutes(shiftYMD(range.to, 1), 0),
});

/**
 * Seconden per uur van de dag, in Brussel. De netto tijd ligt gelijk uitgesmeerd tussen
 * het begin en het einde van de sessie: waar een pauze juist viel, bewaren we niet.
 */
export function secondsPerHour(sessions: StudySessionRow[], now: Date): number[] {
  const hours = Array.from({ length: 24 }, () => 0);
  for (const session of sessions) {
    const start = session.startedAt.getTime();
    const end = cutoffFor(session, now).getTime();
    if (end <= start) continue;
    const share = netSeconds(session, now) / (end - start);
    for (let at = start; at < end; ) {
      const next = Math.min(end, (Math.floor(at / HOUR_MS) + 1) * HOUR_MS);
      hours[Math.floor(brusselsMinutesOfDay(new Date(at)) / 60)] += (next - at) * share;
      at = next;
    }
  }
  return hours.map(Math.round);
}

export async function studyStats(
  userId: string,
  period: AppStudyCityPeriod,
  back: number,
  now: Date = new Date(),
): Promise<AppStudyStats> {
  await closeAbandonedSessions(userId, now);
  const range = cityRange(period, back, now);
  const { gte, lt } = bounds(range);

  const [sessions, previous, older, everything, profile, freeDays] = await Promise.all([
    prisma.studySession.findMany({ where: { userId, startedAt: { gte, lt } }, orderBy: { startedAt: "asc" } }),
    prisma.studySession.findMany({ where: { userId, startedAt: bounds(cityRange(period, back + 1, now)) } }),
    prisma.studySession.findFirst({ where: { userId, startedAt: { lt: gte } }, select: { id: true } }),
    prisma.studySession.findMany({ where: { userId } }),
    prisma.studyProfile.findUnique({ where: { userId }, select: { dailyGoalMinutes: true } }),
    freeDaysOf(userId),
  ]);

  const goal = (profile?.dailyGoalMinutes ?? 240) * 60;
  const totals = totalsPerDay(sessions, now);
  const allTotals = totalsPerDay(everything, now);
  const days: AppStudyStats["days"] = [];
  for (let day = range.from; ymdKey(day) <= ymdKey(range.to); day = shiftYMD(day, 1)) {
    const seconds = totals.get(ymdKey(day)) ?? 0;
    days.push({ date: ymdKey(day), seconds, goalMet: seconds >= goal });
  }

  // Een wissel van het slot knipt een sessie in rijen met hetzelfde gebouw; voor het lid is dat één keer zitten.
  const sittings = new Map<string, number>();
  for (const session of sessions) {
    const key = session.buildId ?? session.id;
    sittings.set(key, (sittings.get(key) ?? 0) + netSeconds(session, now));
  }
  const sum = (rows: StudySessionRow[]) => rows.reduce((total, session) => total + netSeconds(session, now), 0);

  return {
    period,
    back,
    from: ymdKey(range.from),
    to: ymdKey(range.to),
    hasOlder: older !== null,
    seconds: sum(sessions),
    previousSeconds: sum(previous),
    lockedSeconds: sum(sessions.filter((session) => session.locked)),
    sessions: sittings.size,
    longestSeconds: Math.max(0, ...sittings.values()),
    days,
    hours: secondsPerHour(sessions, now),
    subjects: secondsPerSubject(sessions, now),
    allTime: {
      seconds: sum(everything),
      days: [...allTotals.values()].filter((seconds) => seconds > 0).length,
      streak: streakFrom(allTotals, goal, now, freeDays),
      longestStreak: longestStreak(allTotals, goal, freeDays),
    },
  };
}

/**
 * De stand van een groep over een week of een maand. Niet verder terug dan de groep
 * bestaat: wie in een groep stapt, koos er niet voor om zijn tijd van voordien te tonen.
 * De praesidiumgroep begint met het werkingsjaar.
 */
export async function studyGroupBoard(
  userId: string,
  groupId: string,
  period: "week" | "maand",
  back: number,
  locale: AppLocale,
  now: Date = new Date(),
): Promise<AppStudyGroupBoard> {
  const group = await groupForHistory(userId, groupId, locale);
  const range = cityRange(period, back, now);
  const { gte, lt } = bounds(range);
  const lockFrom = studyLockRequiredFrom();
  const sessions =
    lt > group.since
      ? await prisma.studySession.findMany({ where: { userId: { in: group.members }, startedAt: { gte, lt } } })
      : [];

  const seconds = new Map(group.members.map((member) => [member, 0]));
  for (const session of sessions) {
    if (!countsOnBoard(session, lockFrom)) continue;
    seconds.set(session.userId, (seconds.get(session.userId) ?? 0) + netSeconds(session, now));
  }

  const posts = new Map<string, number[]>();
  for (const [member, theirs] of group.postsOf) {
    for (const post of theirs) posts.set(post.slug, [...(posts.get(post.slug) ?? []), seconds.get(member) ?? 0]);
  }
  return {
    period,
    back,
    from: ymdKey(range.from),
    to: ymdKey(range.to),
    hasOlder: gte > group.since,
    seconds: [...seconds.values()].reduce((total, value) => total + value, 0),
    members: [...seconds].map(([member, value]) => ({ userId: member, seconds: value })),
    posts: [...posts].map(([slug, values]) => ({
      slug,
      averageSeconds: Math.round(values.reduce((total, value) => total + value, 0) / values.length),
    })),
  };
}
