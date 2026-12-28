import "server-only";

import { prisma } from "@vtk/db";

import {
  STUDY_GROUP_CITY_ALL,
  STUDY_GROUP_CITY_MAX,
  STUDY_SITTING_BUCKETS,
  stopwatchBuilding,
  type AppLocale,
  type AppStudyBirds,
  type AppStudyCityPeriod,
  type AppStudyGroupBoard,
  type AppStudyGroupBuild,
  type AppStudyGroupCity,
  type AppStudyGroupCityPeriod,
  type AppStudyMemberStats,
  type AppStudyMode,
  type AppStudyPause,
  type AppStudySitting,
  type AppStudyStats,
} from "@/lib/app-api/contract";
import {
  STUDY_SESSION_BUILD_INCLUDE,
  activeSpans,
  breaksOf,
  clipSession,
  closeAbandonedSessions,
  countsOnBoard,
  cutoffFor,
  freeDaysOf,
  isLive,
  netSeconds,
  overlapping,
  pausesOf,
  secondsWithin,
  streakFrom,
  studyLockRequiredFrom,
  totalsPerDay,
  type StudyPause,
  type StudySessionRow,
} from "@/lib/app-api/study";
import { cityRange, longestStreak, secondsPerSubject } from "@/lib/app-api/studyCity";
import { birdDayBounds, birdsOnDay } from "@/lib/app-api/studyBirds";
import { dailyGoals, groupForHistory, StudyGroupError, toBirdSessions } from "@/lib/app-api/studyGroups";
import { lockedBuildingsFor } from "@/lib/app-api/studyLocks";
import { settledSeconds, straddling } from "@/lib/app-api/studyTallies";
import { studyPeriod } from "@/lib/app-api/studyPeriods";
import { placeOf } from "@/lib/app-api/studyPlots";
import { secretBuildingsOf, veilBuilding } from "@/lib/app-api/studySecretBuildings";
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

export { activeSpans };

/**
 * Seconden per uur van de dag, in Brussel. De netto tijd ligt gelijk uitgesmeerd over
 * de tijd dat een rij liep, buiten haar pauzes (voor zover we weten waar die vielen).
 */
export function secondsPerHour(sessions: StudySessionRow[], now: Date): number[] {
  const hours = Array.from({ length: 24 }, () => 0);
  for (const session of sessions) {
    const spans = activeSpans(session, now);
    const length = spans.reduce((total, [from, to]) => total + (to - from), 0);
    if (length <= 0) continue;
    const share = netSeconds(session, now) / length;
    for (const [start, end] of spans) {
      for (let at = start; at < end; ) {
        const next = Math.min(end, (Math.floor(at / HOUR_MS) + 1) * HOUR_MS);
        hours[Math.floor(brusselsMinutesOfDay(new Date(at)) / 60)] += (next - at) * share;
        at = next;
      }
    }
  }
  return hours.map(Math.round);
}

type BuildInfo = { id: string; mode: string; building: string; completed: boolean; coins: number; endedAt: Date | null };

/**
 * De rijen per keer zitten: een wissel van het slot of van vak knipt een sessie in rijen met
 * hetzelfde gebouw, en voor het lid is dat één keer. Oudste eerst.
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

/**
 * De pauzes van een keer, oudste eerst, elk binnen haar rij. `null` als we van een rij
 * niet weten waar haar pauzes vielen.
 */
export function sittingPauses(rows: StudySessionRow[], now: Date): StudyPause[] | null {
  const all: StudyPause[] = [];
  for (const row of rows) {
    const own = pausesOf(row, now);
    if (own === null) return null;
    const start = row.startedAt.getTime();
    const end = cutoffFor(row, now).getTime();
    for (const [from, to] of own) {
      if (Math.min(to, end) > Math.max(from, start)) all.push([Math.max(from, start), Math.min(to, end)]);
    }
  }
  return all.sort((a, b) => a[0] - b[0]);
}

/**
 * De pauzes die een pomodoro in deze keer zelf nam, oudste eerst. `null` als we het van een
 * rij niet weten. Loopt een pauze over een knip heen, dan is ze één pauze.
 */
export function sittingBreaks(rows: StudySessionRow[], now: Date): StudyPause[] | null {
  const all = rows.map((row) => breaksOf(row, now));
  if (all.some((own) => own === null)) return null;
  const merged: StudyPause[] = [];
  for (const [from, to] of all.flatMap((own) => own ?? []).sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && from <= last[1] + 1000) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

/** Of je in deze rij een pauze van de pomodoro oversloeg. */
const skippedBreak = (row: StudySessionRow) => row.cycleSkip > 0 || row.endedReason === "skip";

const pauseList = (pauses: StudyPause[] | null): AppStudyPause[] | null =>
  pauses?.map(([from, to]) => ({ from: new Date(from).toISOString(), to: new Date(to).toISOString() })) ?? null;

/** Wat je in deze keer zelf pauzeerde, met de pauze die nu loopt. */
function sittingPaused(rows: StudySessionRow[], now: Date): number {
  const known = sittingPauses(rows, now);
  if (known) return Math.round(known.reduce((total, [from, to]) => total + (to - from), 0) / 1000);
  return rows.reduce((total, row) => total + row.pausedSeconds, 0);
}

/** De stukken van een keer zonder pauze, aaneengesloten over haar rijen heen. */
function sittingSpans(rows: StudySessionRow[], now: Date): StudyPause[] {
  const merged: StudyPause[] = [];
  for (const [from, to] of rows.flatMap((row) => activeSpans(row, now)).sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && from <= last[1] + 1000) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

/**
 * Het langste stuk zonder pauze in een keer (december 2026). Nooit meer dan haar netto
 * tijd, en bij een pomodoro zonder overgeslagen pauze nooit meer dan een werkblok. Van
 * een keer waarvan we niet weten waar de pauzes vielen, telt de hele keer.
 */
export function longestStretch(rows: StudySessionRow[], now: Date): number {
  const net = sittingSeconds(rows, now);
  if (sittingPauses(rows, now) === null) return net;
  const longest = Math.max(0, ...sittingSpans(rows, now).map(([from, to]) => Math.round((to - from) / 1000)));
  const focus = rows[0].focusSeconds;
  const cap = focus && rows.every((row) => !skippedBreak(row) && !row.manualBreaks) ? focus : Infinity;
  return Math.min(net, longest, cap);
}

/**
 * Zo lang mag er tussen twee keren liggen zonder dat het als pauze telt (13 december 2026):
 * je gebouw is af, je drukt op stop en kiest een nieuw. Daarvoor begon het langste stuk
 * zonder pauze bij elk nieuw gebouw opnieuw.
 */
export const STUDY_SWITCH_GRACE_MS = 4 * 60 * 1000;

/** Een pomodoro die zijn pauzes nam: die heeft er zelf, en sluit dus nooit aan. */
const takesBreaks = (rows: StudySessionRow[]) =>
  Boolean(rows[0].focusSeconds) && rows.every((row) => !skippedBreak(row) && !row.manualBreaks);

/**
 * Het langste stuk zonder pauze over al deze keren (december 2026). Begin je binnen
 * `STUDY_SWITCH_GRACE_MS` na het einde van een keer aan de volgende, dan loopt het stuk door;
 * de minuten ertussen tellen zelf niet mee. Een pomodoro met pauzes en een keer waarvan we
 * niet weten waar de pauzes vielen, sluiten niet aan: die tellen zoals `longestStretch`.
 */
export function longestFocus(sittings: StudySessionRow[][], now: Date): number {
  let best = 0;
  let run = 0;
  let runEnd = -Infinity;
  const ordered = [...sittings].sort((a, b) => a[0].startedAt.getTime() - b[0].startedAt.getTime());
  for (const rows of ordered) {
    best = Math.max(best, longestStretch(rows, now));
    const spans = sittingSpans(rows, now);
    if (spans.length === 0) continue;
    if (takesBreaks(rows) || sittingPauses(rows, now) === null) {
      run = 0;
      runEnd = -Infinity;
      continue;
    }
    const length = ([from, to]: StudyPause) => (to - from) / 1000;
    const first = length(spans[0]);
    const joins = spans[0][0] - runEnd <= STUDY_SWITCH_GRACE_MS;
    if (spans.length === 1) {
      run = joins ? run + first : first;
    } else {
      if (joins) best = Math.max(best, Math.round(run + first));
      run = length(spans[spans.length - 1]);
    }
    best = Math.max(best, Math.round(run));
    runEnd = spans[spans.length - 1][1];
  }
  return best;
}

/** Wanneer je in deze keer echt stopte: een pauze op het einde telt niet mee. */
function lastActive(rows: StudySessionRow[], now: Date): number {
  return sittingSpans(rows, now).at(-1)?.[1] ?? sittingEnd(rows, now);
}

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
    pausedSeconds: sittingPaused(rows, now),
    pauses: pauseList(sittingPauses(rows, now)),
    breaks: pauseList(sittingBreaks(rows, now)),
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
    const end = Math.round((lastActive(rows, now) - midnight) / 60_000);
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

/** Elke rij geknipt tot `[gte, lt)`; wat er niet in valt, valt weg. */
function clipAll(rows: StudySessionRow[], gte: Date, lt: Date, now: Date): StudySessionRow[] {
  return rows.flatMap((row) => clipSession(row, gte, lt, now) ?? []);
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

  const before = bounds(cityRange(period, back + 1, now));
  const [whole, previousRows, older, everything, profile, freeDays] = await Promise.all([
    prisma.studySession.findMany({ where: { userId, ...overlapping(gte, lt) }, orderBy: { startedAt: "asc" }, include: STUDY_SESSION_BUILD_INCLUDE }),
    prisma.studySession.findMany({ where: { userId, ...overlapping(before.gte, before.lt) } }),
    prisma.studySession.findFirst({ where: { userId, startedAt: { lt: gte } }, select: { id: true } }),
    prisma.studySession.findMany({ where: { userId }, include: STUDY_SESSION_BUILD_INCLUDE }),
    prisma.studyProfile.findUnique({ where: { userId }, select: { dailyGoalMinutes: true } }),
    freeDaysOf(userId),
  ]);

  // Elk cijfer telt enkel wat binnen de periode liep (15 december 2026): een keer van 23:00 tot
  // 2:00 telt twee uur voor de dag erna. De lijst om aan te passen toont wel elke keer heel.
  const sessions = clipAll(whole, gte, lt, now);
  const previous = clipAll(previousRows, before.gte, before.lt, now);
  const goal = (profile?.dailyGoalMinutes ?? 240) * 60;
  const totals = totalsPerDay(sessions, now);
  const allTotals = totalsPerDay(everything, now);
  const days: AppStudyStats["days"] = [];
  for (let day = range.from; ymdKey(day) <= ymdKey(range.to); day = shiftYMD(day, 1)) {
    const seconds = totals.get(ymdKey(day)) ?? 0;
    days.push({ date: ymdKey(day), seconds, goalMet: seconds >= goal });
  }

  const sittings = sittingsOf(sessions);
  const everySitting = sittingsOf(everything);
  const allSittings = everySitting.map((rows) => ({ seconds: sittingSeconds(rows, now) }));
  const buildIds = [...new Set(whole.flatMap((session) => (session.buildId ? [session.buildId] : [])))];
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
  // Om aan te passen: elke keer heel, ook wie voor het begin van de periode begon.
  const editable = sittingsOf(whole).map((rows) => toSitting(rows, builds, now));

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
    longestSeconds: longestFocus(sittings, now),
    days,
    hours: secondsPerHour(sessions, now),
    subjects: secondsPerSubject(sessions, now),
    allTime: {
      seconds: sum(everything),
      days: [...allTotals.values()].filter((seconds) => seconds > 0).length,
      streak: streakFrom(allTotals, goal, now, freeDays),
      longestStreak: longestStreak(allTotals, goal, freeDays),
      sessions: allSittings.filter((sitting) => sitting.seconds > 0).length,
      longestSeconds: longestFocus(everySitting, now),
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
    sittings: period === "jaar" ? undefined : editable,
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
  const active = lt > group.since;
  // Wat nog loopt of over een grens heen liep; al de rest telt de databank op (`studyTallies.ts`).
  const sessions = active
    ? await prisma.studySession.findMany({
        where: {
          userId: { in: group.members },
          OR: [{ endedAt: null, startedAt: { lt } }, { seconds: null, ...overlapping(gte, lt) }, straddling(gte), straddling(lt)],
        },
        include: STUDY_SESSION_BUILD_INCLUDE,
      })
    : [];
  const settled = active
    ? await settledSeconds(group.members, { from: gte, to: lt, endBy: lt }, lockFrom, sessions.map((session) => session.id))
    : new Map<string, number>();

  const seconds = new Map(group.members.map((member) => [member, settled.get(member) ?? 0]));
  for (const session of sessions) {
    if (!countsOnBoard(session, lockFrom)) continue;
    seconds.set(session.userId, (seconds.get(session.userId) ?? 0) + secondsWithin(session, gte, lt, now));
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
    // De vogels van vandaag staan al in het overzicht (`AppStudyGroup.birds`).
    ...(period === "dag" && back > 0 && group.members.length > 1 && lt > group.since
      ? { birds: await groupBirdsOn(group.members, range.from, lockFrom, now) }
      : {}),
  };
}

/** De vogels van een groep op een vorige dag. Een studiedag loopt tot 4:00, dus dit haalt ruimer op dan de ranglijst. */
async function groupBirdsOn(members: string[], day: YMD, lockFrom: Date | null, now: Date): Promise<AppStudyBirds> {
  const [sessions, profiles] = await Promise.all([
    prisma.studySession.findMany({
      where: { userId: { in: members }, startedAt: birdDayBounds(day) },
      // Een vaste volgorde: bij een gelijke stand wint wie eerst in de lijst staat.
      orderBy: { startedAt: "desc" },
      include: STUDY_SESSION_BUILD_INCLUDE,
    }),
    prisma.studyProfile.findMany({
      where: { userId: { in: members } },
      select: { userId: true, dailyGoalMinutes: true },
    }),
  ]);
  return birdsOnDay(toBirdSessions(sessions, lockFrom, now), day, now, dailyGoals(members, profiles));
}

/**
 * Wat een groep in een dag, week, maand of de lopende periode bouwde (december 2026): elk
 * gebouw dat af raakte, elke ruïne die niet geruimd is, en in de lopende periode de werven
 * van wie nu bezig is. Tot dan toonde het eiland van een groep enkel die werven, en
 * verdween een gebouw van het eiland op het moment dat het af raakte. Dezelfde grenzen als
 * de ranglijst: niets van voor de groep bestond.
 */
export async function studyGroupCity(
  userId: string,
  groupId: string,
  period: AppStudyGroupCityPeriod,
  requestedBack: number,
  locale: AppLocale,
  now: Date = new Date(),
  /** Elk gebouw, voor de archipel van een nieuwere app; anders een eiland vol. */
  all = false,
): Promise<AppStudyGroupCity> {
  const group = await groupForHistory(userId, groupId, locale);
  const back = period === "periode" ? 0 : requestedBack;
  const range =
    period === "periode"
      ? { from: parseYMD(studyPeriod(now).period.from) ?? brusselsYMD(now), to: brusselsYMD(now) }
      : cityRange(period, back, now);
  const { gte, lt } = bounds(range);
  const empty: AppStudyGroupCity = {
    period,
    back,
    from: ymdKey(range.from),
    to: ymdKey(range.to),
    hasOlder: period !== "periode" && gte > group.since,
    total: 0,
    builds: [],
  };
  if (lt <= group.since || group.members.length === 0) return empty;

  const [rows, lockedOf, secret] = await Promise.all([
    prisma.studyBuild.findMany({
      where: {
        userId: { in: group.members },
        clearedAt: null,
        // Een werf die gisteren begon en nog loopt, staat ook vandaag op het eiland.
        OR: [{ startedAt: { gte, lt } }, ...(back === 0 ? [{ endedAt: null }] : [])],
      },
      orderBy: { startedAt: "desc" },
      take: STUDY_GROUP_CITY_ALL,
      select: { id: true, userId: true, building: true, mode: true, startedAt: true, placeAt: true, endedAt: true, seconds: true, completed: true },
    }),
    lockedBuildingsFor(group.members),
    secretBuildingsOf(userId),
  ]);
  // Een verborgen gebouw van een ander ziet enkel wie het kent.
  const shown = (ownerId: string, building: string) => (ownerId === userId ? building : veilBuilding(building, secret));
  const openIds = rows.filter((row) => row.endedAt === null).map((row) => row.id);
  const openSessions = openIds.length
    ? await prisma.studySession.findMany({ where: { buildId: { in: openIds } }, include: STUDY_SESSION_BUILD_INCLUDE })
    : [];

  // Met het begin erbij om de nieuwste te houden, en `place` voor de volgorde op het eiland (wie
  // een gebouw verplaatste, wisselt het ook hier); enkel `build` gaat naar de app.
  const builds: { at: number; place: number; build: AppStudyGroupBuild }[] = [];
  for (const row of rows) {
    const at = row.startedAt.getTime();
    const place = placeOf(row);
    if (row.endedAt !== null) {
      builds.push({
        at,
        place,
        build: { id: row.id, userId: row.userId, building: shown(row.userId, row.building), seconds: row.seconds ?? 0, completed: row.completed, live: false },
      });
      continue;
    }
    // Een werf zonder levensteken sluit pas wanneer dat lid terugkomt; tot dan weet niemand
    // of ze af raakt, dus staat ze er niet.
    const sessions = openSessions.filter((session) => session.buildId === row.id);
    if (!sessions.some((session) => isLive(session, now))) continue;
    const seconds = sessions.reduce((total, session) => total + netSeconds(session, now), 0);
    const locked = (lockedOf.get(row.userId) ?? []).map((entry) => entry.key);
    const building = row.mode === "stopwatch" ? stopwatchBuilding(seconds, row.id, locked) : row.building;
    builds.push({ at, place, build: { id: row.id, userId: row.userId, building: shown(row.userId, building), seconds, completed: false, live: true } });
  }

  // De nieuwste houden, en een werf van nu altijd.
  const live = builds.filter((entry) => entry.build.live);
  const done = builds
    .filter((entry) => !entry.build.live)
    .sort((a, b) => b.at - a.at)
    .slice(0, Math.max(0, (all ? STUDY_GROUP_CITY_ALL : STUDY_GROUP_CITY_MAX) - live.length));
  return {
    ...empty,
    total: builds.length,
    builds: [...live, ...done].sort((a, b) => a.place - b.place).map((entry) => entry.build),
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
      ? prisma.studySession.findMany({
          where: { userId: memberId, ...overlapping(gte, lt) },
          orderBy: { startedAt: "asc" },
          include: STUDY_SESSION_BUILD_INCLUDE,
        })
      : Promise.resolve([]),
    prisma.studyProfile.findUnique({ where: { userId: memberId }, select: { allowedApps: true, allowedAppCount: true } }),
  ]);
  // Enkel wat binnen de periode liep, zoals in de ranglijst: wie tot drie uur 's nachts
  // doorging, heeft die uren op de nieuwe dag (15 december 2026).
  const sessions = clipAll(rows.filter((session) => countsOnBoard(session, lockFrom)), gte, lt, now).map((session) =>
    session.subjectHidden ? { ...session, subject: null } : session,
  );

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
    longestSeconds: longestFocus(sittings, now),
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
      pauses: pauseList(sittingPauses(rows, now)),
      breaks: pauseList(sittingBreaks(rows, now)),
    })),
    allowedApps:
      profile?.allowedAppCount === null || profile?.allowedAppCount === undefined
        ? null
        : { names: profile.allowedApps, count: Math.max(profile.allowedAppCount, profile.allowedApps.length) },
  };
}
