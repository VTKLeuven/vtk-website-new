import "server-only";

import { prisma } from "@vtk/db";

import { cutoffFor, isLive, netSeconds, pausesOf } from "./app-api/study";
import { brusselsDay, seriesKeys, share } from "./app-usage-series";
import {
  chainSessions,
  concurrencyPerDay,
  mergeIntervals,
  subtractPauses,
  weekdayHourGrid,
  type Interval,
} from "./study-concurrency";
import { BLOKKEN_STATS_SINCE, statsFrom } from "./statsSince";

/**
 * De statistieken van Blokken (studeren in de app) voor Admin › Website › App ›
 * Blokken: hoeveel er gestudeerd wordt, hoeveel leden tegelijk, wanneer, hoe
 * (timer, stopwatch, pomodoro, met of zonder slot), en wat er rond het studeren
 * gebeurt (groepen, berichten, muntjes, prestaties).
 *
 * **Enkel totalen, nooit wie.** Studietijd is persoonlijk, en de app heeft bewust
 * geen VTK-brede ranglijst (zie docs/design-decisions.md, "Samen blokken"). Dit
 * scherm toont daarom geen namen en geen lijst per lid, ook niet van de beste. Een
 * vak verschijnt pas wanneer minstens `SUBJECT_MIN_MEMBERS` leden het zelf zo
 * noemden, en nooit wanneer het verborgen was.
 *
 * De dagen zijn dagen in Brussel. Uren per dag volgen de regel van de app (een
 * sessie hoort bij de dag waarop ze begon); "tegelijk" kijkt naar wanneer er echt
 * gestudeerd werd (`lib/study-concurrency.ts`).
 *
 * Elke periode begint ten vroegste op 13 december 2026, toen de app publiek werd
 * (`lib/statsSince.ts`). Enkel wat "ooit" of "nu" zegt (leden die ooit studeerden,
 * groepen, saldo, prestaties in totaal) telt ook de testers van ervoor.
 */

/** Zo weinig leden moeten een vak noemen voor het in de lijst staat. */
export const SUBJECT_MIN_MEMBERS = 3;
/** Zoveel dagen gaan er hoogstens per kwartier naar de browser, voor de grafiek per dag. */
export const MAX_DETAIL_DAYS = 92;
/** Boven zoveel dagen tekenen de grafieken per week, zoals op de statistieken van de app. */
const WEEKLY_ABOVE_DAYS = 45;
/** Het standaard dagdoel, zoals in de app. */
const DEFAULT_GOAL_MINUTES = 240;

const num = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));

export type StudyRange = { from: Date | null; to: Date };
export type StudyStats = NonNullable<Awaited<ReturnType<typeof loadStudyStats>>>;

/** De lengte van een sessie in vakjes, voor de verdeling. */
export const LENGTH_BUCKETS = [
  { key: "lt15", max: 15 * 60 },
  { key: "15-30", max: 30 * 60 },
  { key: "30-60", max: 60 * 60 },
  { key: "1-2", max: 2 * 3600 },
  { key: "2-4", max: 4 * 3600 },
  { key: "4plus", max: Infinity },
] as const;

/** Op hoeveel verschillende dagen een lid studeerde in de periode. */
export const DAY_BUCKETS = [
  { key: "1", min: 1, max: 1 },
  { key: "2-3", min: 2, max: 3 },
  { key: "4-7", min: 4, max: 7 },
  { key: "8-14", min: 8, max: 14 },
  { key: "15plus", min: 15, max: Infinity },
] as const;

export async function loadStudyStats(range: StudyRange, now = new Date()) {
  const first = await prisma.studySession.aggregate({
    _min: { startedAt: true },
    where: { startedAt: { gte: BLOKKEN_STATS_SINCE } },
  });
  const measuringSince = first._min.startedAt;
  if (!measuringSince) return null;

  const from = statsFrom(range.from, measuringSince);
  const to = range.to;
  const fromDay = brusselsDay(from);
  const toDay = brusselsDay(to);
  const dayKeys = seriesKeys(fromDay, toDay, "day");
  const unit: "day" | "week" = dayKeys.length > WEEKLY_ABOVE_DAYS ? "week" : "day";
  const keys = seriesKeys(fromDay, toDay, unit);
  const keyOf = (day: string) => (unit === "week" ? seriesKeys(day, day, "week")[0]! : day);

  const [sessions, builds, profiles, firstSessions, groups, social, economy, items, achievements, appMembers] =
    await Promise.all([
      // Alles wat in de periode liep, ook wat ervoor begon: voor "tegelijk".
      prisma.studySession.findMany({
        where: { startedAt: { lt: to }, OR: [{ endedAt: null }, { endedAt: { gte: from } }] },
        select: {
          id: true,
          userId: true,
          subject: true,
          subjectHidden: true,
          startedAt: true,
          endedAt: true,
          pausedAt: true,
          pausedSeconds: true,
          pauses: true,
          lastSeenAt: true,
          seconds: true,
          locked: true,
          buildId: true,
          focusSeconds: true,
          breakSeconds: true,
          cycleOffset: true,
          cycleSkip: true,
          manualBreaks: true,
          landmark: true,
          endedReason: true,
          build: { select: { building: true, mode: true } },
        },
      }),
      prisma.studyBuild.findMany({
        where: { startedAt: { gte: from, lt: to } },
        select: { building: true, mode: true, seconds: true, completed: true, endedAt: true, clearedAt: true, coins: true },
      }),
      prisma.studyProfile.findMany({
        select: { userId: true, dailyGoalMinutes: true, weeklyGoalMinutes: true, landmark: true, avatar: true, theme: true, coins: true, allowedAppCount: true },
      }),
      // De eerste sessie ooit per lid: nieuwe studenten en het totaal door de tijd.
      prisma.$queryRaw<Array<{ day: string; members: number }>>`
        SELECT to_char(first AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD') AS day, count(*)::int AS members
        FROM (SELECT min("startedAt") AS first FROM "StudySession" GROUP BY "userId") f
        GROUP BY 1
      `,
      prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT
          (SELECT count(*) FROM "StudyGroup")::int AS groups,
          (SELECT count(*) FROM "StudyGroup" g WHERE (SELECT count(*) FROM "StudyGroupMember" m WHERE m."groupId" = g.id) >= 2)::int AS "realGroups",
          (SELECT count(*) FROM "StudyGroup" WHERE "weeklyGoalMinutes" IS NOT NULL)::int AS "withGoal",
          (SELECT count(*) FROM "StudyGroupMember")::int AS memberships,
          (SELECT count(DISTINCT "userId") FROM "StudyGroupMember")::int AS "inGroup",
          (SELECT max(n) FROM (SELECT count(*) AS n FROM "StudyGroupMember" GROUP BY "groupId") s)::int AS "largest",
          (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY n) FROM (SELECT count(*) AS n FROM "StudyGroupMember" GROUP BY "groupId") s)::float8 AS "medianSize",
          (SELECT count(*) FROM "StudyGroup" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS "newGroups",
          (SELECT count(*) FROM "StudyGroupMember" WHERE "joinedAt" >= ${from} AND "joinedAt" < ${to})::int AS "joins"
      `,
      prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT
          (SELECT count(*) FROM "StudyNudge" WHERE kind = 'cheer' AND "createdAt" >= ${from} AND "createdAt" < ${to})::int AS cheers,
          (SELECT count(*) FROM "StudyNudge" WHERE kind = 'nudge' AND "createdAt" >= ${from} AND "createdAt" < ${to})::int AS nudges,
          (SELECT count(*) FROM "StudyNudge" WHERE kind = 'pause' AND "createdAt" >= ${from} AND "createdAt" < ${to})::int AS pauses,
          (SELECT count(DISTINCT "fromId") FROM "StudyNudge" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS "nudgeSenders",
          (SELECT count(*) FROM "StudyPauseReply" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS "pauseReplies",
          (SELECT count(*) FROM "StudyNudge" n WHERE n.kind = 'pause' AND n."createdAt" >= ${from} AND n."createdAt" < ${to}
            AND EXISTS (SELECT 1 FROM "StudyPauseReply" r WHERE r."nudgeId" = n.id))::int AS "pausesAnswered",
          (SELECT count(*) FROM "StudyNote" WHERE kind = 'bloem' AND "createdAt" >= ${from} AND "createdAt" < ${to})::int AS flowers,
          (SELECT count(*) FROM "StudyNote" WHERE kind = 'tekening' AND "createdAt" >= ${from} AND "createdAt" < ${to})::int AS drawings,
          (SELECT count(*) FROM "StudyNote" WHERE kind = 'briefje' AND "createdAt" >= ${from} AND "createdAt" < ${to})::int AS letters,
          (SELECT count(DISTINCT "fromId") FROM "StudyNote" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS "noteSenders",
          (SELECT count(*) FROM "StudyVisitorFind" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS "visitorFinds",
          (SELECT count(DISTINCT "userId") FROM "StudyVisitorFind" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS "visitorFinders"
      `,
      prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT
          (SELECT coalesce(sum(coins), 0) FROM "StudyBuild" WHERE "endedAt" >= ${from} AND "endedAt" < ${to})::int AS "earnedBuilds",
          (SELECT coalesce(sum(coins), 0) FROM "StudyVisitorFind" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS "earnedVisitors",
          (SELECT coalesce(sum(price), 0) FROM "StudyItem" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS "spentItems",
          (SELECT count(*) FROM "StudyItem" WHERE price > 0 AND "createdAt" >= ${from} AND "createdAt" < ${to})::int AS "boughtItems",
          (SELECT count(DISTINCT "userId") FROM "StudyItem" WHERE price > 0 AND "createdAt" >= ${from} AND "createdAt" < ${to})::int AS "buyers",
          (SELECT coalesce(sum(price), 0) FROM "StudyFreeDay" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS "spentFreeDays",
          (SELECT count(*) FROM "StudyFreeDay" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS "freeDays"
      `,
      prisma.$queryRaw<Array<{ item: string; count: number; coins: number }>>`
        SELECT item, count(*)::int AS count, coalesce(sum(price), 0)::int AS coins
        FROM "StudyItem"
        WHERE price > 0 AND "createdAt" >= ${from} AND "createdAt" < ${to}
        GROUP BY 1 ORDER BY count DESC, item LIMIT 12
      `,
      prisma.$queryRaw<Array<{ key: string; inPeriod: number; total: number }>>`
        SELECT key,
               count(*) FILTER (WHERE "achievedAt" >= ${from} AND "achievedAt" < ${to})::int AS "inPeriod",
               count(*)::int AS total
        FROM "StudyAchievement"
        GROUP BY 1 ORDER BY total DESC, key
      `,
      // Leden die de app gebruikten in de periode: de noemer voor "welk deel studeert".
      prisma.$queryRaw<Array<{ members: number }>>`
        SELECT count(DISTINCT "userId")::int AS members FROM "AppSession"
        WHERE "startedAt" >= ${from} AND "startedAt" < ${to} AND "userId" IS NOT NULL
      `,
    ]);

  // ---- Tegelijk: per lid de stukken waarin er echt gestudeerd werd
  const intervalsByUser = new Map<string, Interval[]>();
  for (const session of sessions) {
    const end = Math.min(cutoffFor(session, now).getTime(), now.getTime());
    const parts = subtractPauses(session.startedAt.getTime(), end, pausesOf(session, now));
    const list = intervalsByUser.get(session.userId) ?? [];
    list.push(...parts);
    intervalsByUser.set(session.userId, list);
  }
  const perUser = [...intervalsByUser.values()].map(mergeIntervals);
  const concurrency = concurrencyPerDay(perUser, fromDay, toDay);
  // Nu: per lid, niet per rij, en wie op pauze staat apart.
  const live = sessions.filter((session) => isLive(session, now));
  const liveNow = new Set(live.filter((session) => session.pausedAt === null).map((session) => session.userId)).size;
  const pausedNow = new Set(live.filter((session) => session.pausedAt !== null).map((session) => session.userId)).size;
  const peakDay = concurrency.reduce<(typeof concurrency)[number] | null>((best, day) => (!best || day.peak > best.peak ? day : best), null);
  const today = concurrency.find((day) => day.day === toDay) ?? null;

  // ---- Sessies die in de periode begonnen: de uren, zoals het lid ze in de app ziet
  const started = sessions.filter((session) => session.startedAt >= from && session.startedAt < to);
  const goalOf = new Map(profiles.map((profile) => [profile.userId, profile.dailyGoalMinutes]));
  const perUserDay = new Map<string, number>();
  const hoursByKey = new Map<string, number>();
  const membersByKey = new Map<string, Set<string>>();
  const daysByUser = new Map<string, Set<string>>();
  const lengths = LENGTH_BUCKETS.map(() => 0);
  const reasons = new Map<string, number>();
  let totalSeconds = 0;
  let lockedSeconds = 0;
  const sessionSeconds: number[] = [];
  const subjects = new Map<string, { label: Map<string, number>; members: Set<string>; seconds: number }>();
  let subjectSeconds = 0;
  let hiddenSessions = 0;

  for (const session of started) {
    const seconds = netSeconds(session, now);
    const day = brusselsDay(session.startedAt);
    const key = keyOf(day);
    totalSeconds += seconds;
    if (session.locked) lockedSeconds += seconds;
    hoursByKey.set(key, (hoursByKey.get(key) ?? 0) + seconds / 3600);
    (membersByKey.get(key) ?? membersByKey.set(key, new Set()).get(key)!).add(session.userId);
    (daysByUser.get(session.userId) ?? daysByUser.set(session.userId, new Set()).get(session.userId)!).add(day);
    perUserDay.set(`${session.userId}|${day}`, (perUserDay.get(`${session.userId}|${day}`) ?? 0) + seconds);

    if (session.subjectHidden) hiddenSessions += 1;
    const subject = session.subject?.trim();
    if (subject && !session.subjectHidden) {
      subjectSeconds += seconds;
      const normal = subject.toLocaleLowerCase("nl-BE").replace(/\s+/g, " ");
      const entry = subjects.get(normal) ?? { label: new Map(), members: new Set(), seconds: 0 };
      entry.label.set(subject, (entry.label.get(subject) ?? 0) + 1);
      entry.members.add(session.userId);
      entry.seconds += seconds;
      subjects.set(normal, entry);
    }
  }

  // Lengte en einde per studeerbeurt, niet per rij: zie `chainSessions`.
  const chains = chainSessions(started);
  for (const chain of chains) {
    const seconds = chain.reduce((sum, session) => sum + netSeconds(session, now), 0);
    sessionSeconds.push(seconds);
    lengths[LENGTH_BUCKETS.findIndex((bucket) => seconds < bucket.max)]! += 1;
    const last = chain[chain.length - 1]!;
    const reason = last.endedAt ? (last.endedReason ?? "unknown") : "open";
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  sessionSeconds.sort((a, b) => a - b);
  const median = sessionSeconds.length > 0 ? sessionSeconds[Math.floor(sessionSeconds.length / 2)]! : null;
  const studiers = daysByUser.size;

  // Het dagdoel: hoeveel van de dagen waarop iemand studeerde, haalde die zijn doel.
  let goalDays = 0;
  let goalMet = 0;
  for (const [id, seconds] of perUserDay) {
    const userId = id.slice(0, id.indexOf("|"));
    goalDays += 1;
    if (seconds >= (goalOf.get(userId) ?? DEFAULT_GOAL_MINUTES) * 60) goalMet += 1;
  }
  const goalBuckets = { lower: 0, standard: 0, higher: 0 };
  for (const userId of daysByUser.keys()) {
    const goal = goalOf.get(userId) ?? DEFAULT_GOAL_MINUTES;
    if (goal < DEFAULT_GOAL_MINUTES) goalBuckets.lower += 1;
    else if (goal > DEFAULT_GOAL_MINUTES) goalBuckets.higher += 1;
    else goalBuckets.standard += 1;
  }

  const dayCounts = DAY_BUCKETS.map(() => 0);
  let dayTotal = 0;
  for (const days of daysByUser.values()) {
    dayTotal += days.size;
    dayCounts[DAY_BUCKETS.findIndex((bucket) => days.size >= bucket.min && days.size <= bucket.max)]! += 1;
  }

  // ---- Reeksen per dag of week
  const peakByKey = new Map<string, number>();
  for (const day of concurrency) {
    const key = keyOf(day.day);
    peakByKey.set(key, Math.max(peakByKey.get(key) ?? 0, day.peak));
  }
  const newByKey = new Map<string, number>();
  let before = 0;
  for (const row of firstSessions) {
    if (row.day < fromDay) before += num(row.members);
    else if (row.day <= toDay) newByKey.set(keyOf(row.day), (newByKey.get(keyOf(row.day)) ?? 0) + num(row.members));
  }
  let running = before;
  const newStudiers = keys.map((key) => newByKey.get(key) ?? 0);
  const cumulativeStudiers = newStudiers.map((value) => (running += value));

  // ---- Gebouwen en manier van studeren
  const modes = new Map<string, { builds: number; completed: number; seconds: number }>();
  const buildings = new Map<string, { builds: number; completed: number; seconds: number }>();
  let ruins = 0;
  let cleared = 0;
  let openBuilds = 0;
  for (const build of builds) {
    const finished = build.endedAt !== null;
    const mode = modes.get(build.mode) ?? { builds: 0, completed: 0, seconds: 0 };
    mode.builds += 1;
    mode.completed += build.completed ? 1 : 0;
    mode.seconds += build.seconds ?? 0;
    modes.set(build.mode, mode);
    const building = buildings.get(build.building) ?? { builds: 0, completed: 0, seconds: 0 };
    building.builds += 1;
    building.completed += build.completed ? 1 : 0;
    building.seconds += build.seconds ?? 0;
    buildings.set(build.building, building);
    if (finished && !build.completed) ruins += 1;
    if (!finished) openBuilds += 1;
    if (build.clearedAt) cleared += 1;
  }

  const count = <T>(values: T[]) => {
    const map = new Map<T, number>();
    for (const value of values) map.set(value, (map.get(value) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  };

  const g = groups[0] ?? {};
  const so = social[0] ?? {};
  const ec = economy[0] ?? {};
  const membersUsingApp = num(appMembers[0]?.members);
  const inGroupNow = new Set<string>();
  if (studiers > 0) {
    const rows = await prisma.studyGroupMember.findMany({
      where: { userId: { in: [...daysByUser.keys()] } },
      select: { userId: true },
      distinct: ["userId"],
    });
    for (const row of rows) inGroupNow.add(row.userId);
  }

  const detailDays = concurrency.slice(-MAX_DETAIL_DAYS);

  return {
    measuringSince,
    from,
    to,
    unit,
    keys,
    now: {
      studying: liveNow,
      paused: pausedNow,
    },
    concurrency: {
      peak: peakDay && peakDay.peak > 0 ? { day: peakDay.day, value: peakDay.peak, at: peakDay.peakAt } : null,
      todayPeak: today ? { value: today.peak, at: today.peakAt } : null,
      /** Gemiddelde piek per dag, over de dagen in de periode. */
      avgDailyPeak: concurrency.length > 0 ? concurrency.reduce((sum, day) => sum + day.peak, 0) / concurrency.length : null,
      /** De dagen met hun kwartieren, hoogstens `MAX_DETAIL_DAYS`, oudste eerst. */
      days: detailDays.map((day) => ({ day: day.day, quarters: day.quarters, peak: day.peak, peakAt: day.peakAt })),
      detailTrimmed: concurrency.length > detailDays.length,
      grid: weekdayHourGrid(concurrency),
    },
    totals: {
      sessions: chains.length,
      studiers,
      seconds: totalSeconds,
      perStudier: share(totalSeconds, studiers),
      medianSessionSeconds: median,
      avgSessionSeconds: share(totalSeconds, chains.length),
      lockedShare: share(lockedSeconds, totalSeconds),
      avgDays: share(dayTotal, studiers),
      membersUsingApp,
      studyShareOfApp: share(studiers, membersUsingApp),
      everStudied: firstSessions.reduce((sum, row) => sum + num(row.members), 0),
      newStudiers: newStudiers.reduce((sum, value) => sum + value, 0),
      inGroup: inGroupNow.size,
    },
    series: {
      hours: keys.map((key) => Math.round((hoursByKey.get(key) ?? 0) * 10) / 10),
      studiers: keys.map((key) => membersByKey.get(key)?.size ?? 0),
      peak: keys.map((key) => peakByKey.get(key) ?? 0),
      newStudiers,
      cumulativeStudiers,
    },
    lengths: LENGTH_BUCKETS.map((bucket, index) => ({ key: bucket.key, sessions: lengths[index]! })),
    days: DAY_BUCKETS.map((bucket, index) => ({ key: bucket.key, members: dayCounts[index]! })),
    reasons: [...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([reason, sessions]) => ({ reason, sessions })),
    goal: {
      days: goalDays,
      met: goalMet,
      ...goalBuckets,
      withWeeklyGoal: profiles.filter((profile) => profile.weeklyGoalMinutes !== null && daysByUser.has(profile.userId)).length,
    },
    modes: [...modes.entries()].sort((a, b) => b[1].builds - a[1].builds).map(([mode, value]) => ({ mode, ...value })),
    buildings: [...buildings.entries()]
      .sort((a, b) => b[1].builds - a[1].builds)
      .map(([building, value]) => ({ building, ...value })),
    ruins: { ruins, cleared, open: openBuilds, builds: builds.length },
    subjects: [...subjects.values()]
      .filter((entry) => entry.members.size >= SUBJECT_MIN_MEMBERS)
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 15)
      .map((entry) => ({
        subject: [...entry.label.entries()].sort((a, b) => b[1] - a[1])[0]![0],
        members: entry.members.size,
        seconds: entry.seconds,
      })),
    subjectInfo: { withSubject: share(subjectSeconds, totalSeconds), hiddenSessions },
    groups: {
      groups: num(g.groups),
      realGroups: num(g.realGroups),
      withGoal: num(g.withGoal),
      memberships: num(g.memberships),
      inGroup: num(g.inGroup),
      largest: num(g.largest),
      medianSize: g.medianSize === null || g.medianSize === undefined ? null : Number(g.medianSize),
      newGroups: num(g.newGroups),
      joins: num(g.joins),
    },
    social: {
      cheers: num(so.cheers),
      nudges: num(so.nudges),
      pauses: num(so.pauses),
      nudgeSenders: num(so.nudgeSenders),
      pauseReplies: num(so.pauseReplies),
      pausesAnswered: num(so.pausesAnswered),
      flowers: num(so.flowers),
      drawings: num(so.drawings),
      letters: num(so.letters),
      noteSenders: num(so.noteSenders),
      visitorFinds: num(so.visitorFinds),
      visitorFinders: num(so.visitorFinders),
    },
    economy: {
      earnedBuilds: num(ec.earnedBuilds),
      earnedVisitors: num(ec.earnedVisitors),
      spentItems: num(ec.spentItems),
      spentFreeDays: num(ec.spentFreeDays),
      boughtItems: num(ec.boughtItems),
      buyers: num(ec.buyers),
      freeDays: num(ec.freeDays),
      balance: profiles.reduce((sum, profile) => sum + profile.coins, 0),
      items,
    },
    profiles: {
      total: profiles.length,
      landmarks: count(profiles.map((profile) => profile.landmark).filter((value): value is string => Boolean(value))),
      avatars: count(profiles.map((profile) => avatarKind(profile.avatar))),
      themes: count(profiles.map((profile) => profile.theme).filter((value): value is string => Boolean(value))),
      lockSetUp: profiles.filter((profile) => profile.allowedAppCount !== null).length,
    },
    achievements,
  };
}

/** Wat iemand in een groep toont: de profielfoto, de figuur, een tekening, of een gekochte avatar. */
function avatarKind(avatar: string | null): string {
  if (!avatar) return "photo";
  if (avatar === "figuur" || avatar === "tekening") return avatar;
  return "bought";
}
