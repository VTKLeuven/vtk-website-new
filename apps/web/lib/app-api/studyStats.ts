import "server-only";

import { prisma } from "@vtk/db";

import {
  STUDY_SITTING_BUCKETS,
  type AppLocale,
  type AppStudyCityPeriod,
  type AppStudyGroupBoard,
  type AppStudyMemberStats,
  type AppStudyMode,
  type AppStudySitting,
  type AppStudyStats,
} from "@/lib/app-api/contract";
import {
  closeAbandonedSessions,
  countsOnBoard,
  cutoffFor,
  freeDaysOf,
  isLive,
  netSeconds,
  streakFrom,
  studyLockRequiredFrom,
  totalsPerDay,
  type StudySessionRow,
} from "@/lib/app-api/study";
import { cityRange, longestStreak, secondsPerSubject } from "@/lib/app-api/studyCity";
import { groupForHistory, StudyGroupError } from "@/lib/app-api/studyGroups";
import { brusselsMinutesOfDay, brusselsWallClockMinutes, brusselsYMD, parseYMD, shiftYMD, ymdKey, type YMD } from "@/lib/brussels";

/**
 * Cijfers over studeertijd (december 2026): die van jezelf, de stand van een groep in een
 * vorige dag, week of maand, en de cijfers van een groepsgenoot zoals in YeolPumTa.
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

type BuildInfo = { id: string; mode: string; building: string; completed: boolean; coins: number; endedAt: Date | null };

/**
 * De rijen per keer zitten: een wissel van het slot knipt een sessie in rijen met hetzelfde
 * gebouw, en voor het lid is dat één keer. Oudste eerst.
 */
export function sittingsOf(sessions: StudySessionRow[]): StudySessionRow[][] {
  const groups = new Map<string, StudySessionRow[]>();
  for (const session of [...sessions].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())) {
    const key = session.buildId ?? session.id;
    groups.set(key, [...(groups.get(key) ?? []), session]);
  }
  return [...groups.values()];
}

const sittingSeconds = (rows: StudySessionRow[], now: Date) => rows.reduce((total, row) => total + netSeconds(row, now), 0);
const sittingEnd = (rows: StudySessionRow[], now: Date) => Math.max(...rows.map((row) => cutoffFor(row, now).getTime()));
const isOpen = (rows: StudySessionRow[], now: Date) => rows.some((row) => !row.endedAt && isLive(row, now));

function toSitting(rows: StudySessionRow[], builds: Map<string, BuildInfo>, now: Date): AppStudySitting {
  const first = rows[0];
  const build = first.buildId ? builds.get(first.buildId) : undefined;
  const open = rows.some((row) => !row.endedAt) || (build !== undefined && !build.endedAt);
  return {
    id: first.buildId ?? first.id,
    startedAt: first.startedAt.toISOString(),
    endedAt: open ? null : new Date(sittingEnd(rows, now)).toISOString(),
    seconds: sittingSeconds(rows, now),
    subject: rows.find((row) => row.subject)?.subject ?? null,
    mode: (build?.mode as AppStudyMode | undefined) ?? null,
    building: build?.building ?? null,
    completed: build?.completed ?? false,
    coins: build?.coins ?? 0,
    lockedSeconds: rows.filter((row) => row.locked).reduce((total, row) => total + netSeconds(row, now), 0),
  };
}

/**
 * Wanneer je begon en stopte, per dag waarop je studeerde. Een keer hoort bij de dag
 * waarop ze begon, zoals overal; eindigt ze na middernacht, dan telt het einde verder.
 */
export function rhythmOf(sittings: StudySessionRow[][], now: Date): AppStudyStats["rhythm"] {
  const days = new Map<string, { start: number; end: number }>();
  for (const rows of sittings) {
    if (sittingSeconds(rows, now) <= 0) continue;
    const ymd = brusselsYMD(rows[0].startedAt);
    const midnight = brusselsWallClockMinutes(ymd, 0).getTime();
    const start = Math.round((rows[0].startedAt.getTime() - midnight) / 60_000);
    const end = Math.round((sittingEnd(rows, now) - midnight) / 60_000);
    const key = ymdKey(ymd);
    const day = days.get(key);
    days.set(key, day ? { start: Math.min(day.start, start), end: Math.max(day.end, end) } : { start, end });
  }
  const values = [...days.values()];
  if (values.length === 0) return null;
  const average = (pick: (day: { start: number; end: number }) => number) =>
    Math.round(values.reduce((total, day) => total + pick(day), 0) / values.length);
  return {
    averageStart: average((day) => day.start),
    averageEnd: average((day) => day.end),
    earliestStart: Math.min(...values.map((day) => day.start)),
    latestEnd: Math.max(...values.map((day) => day.end)),
  };
}

/** Hoeveel keer je zo lang zat, per vak van `STUDY_SITTING_BUCKETS`. */
export function lengthsOf(seconds: number[]): number[] {
  const counts = Array.from({ length: STUDY_SITTING_BUCKETS.length + 1 }, () => 0);
  for (const value of seconds) {
    if (value <= 0) continue;
    const index = STUDY_SITTING_BUCKETS.findIndex((minutes) => value < minutes * 60);
    counts[index === -1 ? STUDY_SITTING_BUCKETS.length : index] += 1;
  }
  return counts;
}

/** De maandag van een dag, als `yyyy-mm-dd`. */
function mondayOf(key: string): string {
  const ymd = parseYMD(key) as YMD;
  const weekday = (new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day)).getUTCDay() + 6) % 7;
  return ymdKey(shiftYMD(ymd, -weekday));
}

function best<T extends { seconds: number }>(entries: T[]): T | null {
  return entries.reduce<T | null>((top, entry) => (entry.seconds > (top?.seconds ?? 0) ? entry : top), null);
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

  const sittings = sittingsOf(sessions);
  const allSittings = sittingsOf(everything).map((rows) => sittingSeconds(rows, now));
  const buildIds = [...new Set(sessions.flatMap((session) => (session.buildId ? [session.buildId] : [])))];
  const builds = new Map(
    (
      await prisma.studyBuild.findMany({
        where: { userId, id: { in: buildIds } },
        select: { id: true, mode: true, building: true, completed: true, coins: true, endedAt: true },
      })
    ).map((build) => [build.id, build]),
  );
  const sum = (rows: StudySessionRow[]) => rows.reduce((total, session) => total + netSeconds(session, now), 0);
  const list = sittings.map((rows) => toSitting(rows, builds, now));

  const modes = new Map<AppStudyMode, number>();
  for (const sitting of list) modes.set(sitting.mode ?? "stopwatch", (modes.get(sitting.mode ?? "stopwatch") ?? 0) + sitting.seconds);
  const ended = [...builds.values()].filter((build) => build.endedAt);
  const weeks = new Map<string, number>();
  for (const [day, seconds] of allTotals) weeks.set(mondayOf(day), (weeks.get(mondayOf(day)) ?? 0) + seconds);

  return {
    period,
    back,
    from: ymdKey(range.from),
    to: ymdKey(range.to),
    hasOlder: older !== null,
    seconds: sum(sessions),
    previousSeconds: sum(previous),
    lockedSeconds: sum(sessions.filter((session) => session.locked)),
    sessions: list.filter((sitting) => sitting.seconds > 0).length,
    longestSeconds: Math.max(0, ...list.map((sitting) => sitting.seconds)),
    days,
    hours: secondsPerHour(sessions, now),
    subjects: secondsPerSubject(sessions, now),
    allTime: {
      seconds: sum(everything),
      days: [...allTotals.values()].filter((seconds) => seconds > 0).length,
      streak: streakFrom(allTotals, goal, now, freeDays),
      longestStreak: longestStreak(allTotals, goal, freeDays),
      sessions: allSittings.filter((seconds) => seconds > 0).length,
      longestSeconds: Math.max(0, ...allSittings),
      bestDay: best([...allTotals].map(([date, seconds]) => ({ date, seconds }))),
      bestWeek: best([...weeks].map(([from, seconds]) => ({ from, seconds }))),
    },
    pausedSeconds: sessions.reduce((total, session) => total + session.pausedSeconds, 0),
    rhythm: rhythmOf(sittings, now),
    modes: [...modes].map(([mode, seconds]) => ({ mode, seconds })).sort((a, b) => b.seconds - a.seconds),
    lengths: lengthsOf(list.map((sitting) => sitting.seconds)),
    builds: {
      completed: ended.filter((build) => build.completed).length,
      unfinished: ended.filter((build) => !build.completed).length,
      coins: ended.reduce((total, build) => total + build.coins, 0),
    },
    sittings: period === "jaar" ? undefined : list,
  };
}

/**
 * De stand van een groep over een dag, een week of een maand. Niet verder terug dan de groep
 * bestaat: wie in een groep stapt, koos er niet voor om zijn tijd van voordien te tonen.
 * De praesidiumgroep begint met het werkingsjaar.
 */
export async function studyGroupBoard(
  userId: string,
  groupId: string,
  period: AppStudyGroupBoard["period"],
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

/**
 * De cijfers van een groepsgenoot (december 2026), zoals je ze in YeolPumTa van een vriend
 * ziet: wanneer hij begon en stopte, de langste keer, elke keer apart, en welke apps hij
 * openliet. Dezelfde grenzen als de ranglijst: enkel wat daar telt, niet van voor de groep
 * bestond, en een verborgen vak blijft verborgen.
 */
export async function studyMemberStats(
  userId: string,
  groupId: string,
  memberId: string,
  period: AppStudyMemberStats["period"],
  back: number,
  locale: AppLocale,
  now: Date = new Date(),
): Promise<AppStudyMemberStats> {
  const group = await groupForHistory(userId, groupId, locale);
  if (!group.members.includes(memberId)) throw new StudyGroupError("NOT_FOUND");
  const range = cityRange(period, back, now);
  const { gte, lt } = bounds(range);
  const lockFrom = studyLockRequiredFrom();
  const [rows, profile] = await Promise.all([
    lt > group.since
      ? prisma.studySession.findMany({ where: { userId: memberId, startedAt: { gte, lt } }, orderBy: { startedAt: "asc" } })
      : Promise.resolve([]),
    prisma.studyProfile.findUnique({ where: { userId: memberId }, select: { allowedApps: true, allowedAppCount: true } }),
  ]);
  const sessions = rows
    .filter((session) => countsOnBoard(session, lockFrom))
    .map((session) => (session.subjectHidden ? { ...session, subject: null } : session));

  const totals = totalsPerDay(sessions, now);
  const days: AppStudyMemberStats["days"] = [];
  for (let day = range.from; ymdKey(day) <= ymdKey(range.to); day = shiftYMD(day, 1)) {
    days.push({ date: ymdKey(day), seconds: totals.get(ymdKey(day)) ?? 0 });
  }
  const sittings = sittingsOf(sessions).filter((rows) => sittingSeconds(rows, now) > 0);
  const studying = sessions.some((session) => !session.endedAt && !session.pausedAt && isLive(session, now));
  const open = sittings.some((rows) => isOpen(rows, now));
  const seconds = sessions.reduce((total, session) => total + netSeconds(session, now), 0);

  return {
    userId: memberId,
    period,
    back,
    from: ymdKey(range.from),
    to: ymdKey(range.to),
    hasOlder: gte > group.since,
    seconds,
    sessions: sittings.length,
    longestSeconds: Math.max(0, ...sittings.map((rows) => sittingSeconds(rows, now))),
    lockedSeconds: sessions.filter((session) => session.locked).reduce((total, session) => total + netSeconds(session, now), 0),
    firstStart: sittings[0]?.[0].startedAt.toISOString() ?? null,
    lastEnd: sittings.length === 0 || open ? null : new Date(Math.max(...sittings.map((rows) => sittingEnd(rows, now)))).toISOString(),
    studying,
    days,
    hours: secondsPerHour(sessions, now),
    subjects: secondsPerSubject(sessions, now),
    sittings: sittings.map((rows) => ({
      startedAt: rows[0].startedAt.toISOString(),
      endedAt: isOpen(rows, now) ? null : new Date(sittingEnd(rows, now)).toISOString(),
      seconds: sittingSeconds(rows, now),
      subject: rows.find((row) => row.subject)?.subject ?? null,
      locked: rows.every((row) => row.locked),
    })),
    allowedApps:
      profile?.allowedAppCount === null || profile?.allowedAppCount === undefined
        ? null
        : { names: profile.allowedApps, count: Math.max(profile.allowedAppCount, profile.allowedApps.length) },
  };
}
