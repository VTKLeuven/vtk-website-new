import "server-only";

import { prisma } from "@vtk/db";
import { z } from "zod";
import { cityRange, secondsPerSubject } from "@/lib/app-api/studyCity";
import { sittingPauses, sittingsOf } from "@/lib/app-api/studyStretch";
import {
  clipSession,
  cutoffFor,
  freeDaysOf,
  isLive,
  netSeconds,
  overlapping,
  streakFrom,
  totalsPerDay,
  STUDY_SESSION_BUILD_INCLUDE,
} from "@/lib/app-api/study";
import {
  brusselsWallClockMinutes,
  brusselsYMD,
  isoWeekKey,
  parseYMD,
  shiftYMD,
  ymdKey,
  type YMD,
} from "@/lib/brussels";
import { McpInputError } from "@/lib/mcp/data";
import { hasMcpScope, type McpPrincipal } from "@/lib/mcp/policy";

/**
 * Het studierapport van het MCP-lid zelf (Blokken): de tijd per dag, per week,
 * per vak en per studiebeurt binnen een periode, met de doelstanden, de reeks
 * en de details van elke keer (pauzes, hoe ze eindigde, of het slot aanstond,
 * welk gebouw en welke modus).
 *
 * Read-only en altijd persoonlijk. De tool wordt alleen geregistreerd voor een
 * OAuth-principal (een actief lid met `mcp.use` en het `mcp:read`-scope) en leest
 * dan alleen `principal.userId`. Een statisch serviceaccount heeft geen persoon
 * achter wie het leest, en studietijd is persoonsgegeven: die ziet deze tool
 * nooit, ook niet met `MCP_PERMISSIONS="*"`. Er is ook geen `member`-filter:
 * een agent leest het rapport van iemand anders niet.
 *
 * De cijfers gebruiken dezelfde helperen als de app (`clipSession`,
 * `totalsPerDay`, `sittingsOf`, `cityRange`, `streakFrom`), dus een keer van
 * 23:00 tot 02:00 telt voor de app als twee uur op de dag erna, en dat telt
 * hier ook zo. Ook `year` is het werkingsjaar van de app (1 september t/m
 * 31 augustus), niet het kalenderjaar.
 */

/** Een aangepaste periode mag hoogstens een jaar lang; langer is `forever`. */
const MAX_CUSTOM_DAYS = 366;

/** Het dagdoel uit `StudyProfile`; hetzelfde default als de app zelf. */
const DEFAULT_DAILY_GOAL_MINUTES = 240;

const dayString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Gebruik een echte datum als yyyy-mm-dd (Brusselse tijd).");

const inputSchema = z
  .object({
    period: z.enum(["day", "week", "month", "year", "custom", "forever"]),
    from: dayString.optional().describe("Alleen bij period custom: de eerste dag, inclusief."),
    to: dayString.optional().describe("Alleen bij period custom: de laatste dag, inclusief."),
    limit: z.number().int().min(1).max(200).default(100),
    offset: z.number().int().min(0).max(100_000).default(0),
  })
  .strict();

export type McpStudyReportInput = z.input<typeof inputSchema>;

export type McpStudyReport = {
  resource: "study_report";
  period: McpStudyReportInput["period"];
  /** Brusselse kalenderdata van de periode; null bij `forever` zonder sessies. */
  from: string | null;
  to: string | null;
  /** Netto studietijd binnen de periode, zonder pauzes. */
  totalSeconds: number;
  /** Pauzetijd binnen de periode, zoals bewaard (een nog lopende pauze telt niet mee). */
  pausedSeconds: number;
  goal: { dailyMinutes: number; weeklyMinutes: number | null };
  /** De huidige reeks dagen op rij met het dagdoel, over ALLES (vrije dagen en examens tellen mee). */
  streakDays: number;
  days: { date: string; seconds: number; goalMet: boolean }[];
  /** De periode uitgesplitst per ISO-week (ma t/m zo); `goalMet` is null zonder weekdoel. */
  weeks: { week: string; seconds: number; goalMet: boolean | null }[];
  subjects: { subject: string | null; seconds: number }[];
  sessions: {
    startedAt: string;
    /** null zolang de keer loopt. */
    endedAt: string | null;
    seconds: number;
    pausedSeconds: number;
    /** De pauzes van de keer als `[van, tot]`; null bij een keer van vóór december 2026 waar we niet weten waar ze vielen. */
    pauses: { from: string; to: string }[] | null;
    /** `user`, `timeout`, `cap` of `lock`; null zolang de keer loopt. */
    endedReason: string | null;
    /** Of het slot van de andere apps de hele keer aanstond (zo telt de keer mee in de ranglijst van een groep). */
    locked: boolean;
    /** Het gebouw waaraan de keer werkt; null bij een rij zonder gebouw. */
    building: { building: string; mode: string; minutes: number | null } | null;
    subject: string | null;
    live: boolean;
  }[];
  limit: number;
  offset: number;
  hasMore: boolean;
};

/**
 * Alleen een OAuth-lid leest dit, en dan alleen zijn eigen tijd. Een statisch
 * serviceaccount kent de tool niet; zie de opmerking bovenaan.
 */
export function canReadStudyReport(principal: McpPrincipal): boolean {
  return (
    principal.authKind === "oauth" &&
    principal.userId !== null &&
    hasMcpScope(principal, "mcp:read")
  );
}

function dayCount(from: YMD, to: YMD): number {
  // Middag-UTC, zoals `shiftYMD`, zodat tellen nooit over een DST-grens springt.
  return Math.round(
    (Date.UTC(to.year, to.month - 1, to.day, 12) - Date.UTC(from.year, from.month - 1, from.day, 12)) /
      86_400_000,
  ) + 1;
}

function customRange(from: string | undefined, to: string | undefined): { from: YMD; to: YMD } {
  if (!from || !to) {
    throw new McpInputError(
      "INVALID_PERIOD",
      "Bij period custom horen zowel from als to, elk een echte datum als yyyy-mm-dd (Brusselse tijd).",
    );
  }
  const start = parseYMD(from);
  const end = parseYMD(to);
  if (!start || !end) {
    throw new McpInputError("INVALID_PERIOD", "from en to moeten echte datums zijn in de vorm yyyy-mm-dd.");
  }
  if (ymdKey(start) > ymdKey(end)) {
    throw new McpInputError("END_BEFORE_START", "from mag niet na to liggen.");
  }
  if (dayCount(start, end) > MAX_CUSTOM_DAYS) {
    throw new McpInputError(
      "PERIOD_TOO_LONG",
      `Een aangepaste periode mag hoogstens ${MAX_CUSTOM_DAYS} dagen lang; voor langer gebruik je period forever.`,
    );
  }
  return { from: start, to: end };
}

function emptyReport(input: z.output<typeof inputSchema>): McpStudyReport {
  return {
    resource: "study_report",
    period: input.period,
    from: null,
    to: null,
    totalSeconds: 0,
    pausedSeconds: 0,
    goal: { dailyMinutes: DEFAULT_DAILY_GOAL_MINUTES, weeklyMinutes: null },
    streakDays: 0,
    days: [],
    weeks: [],
    subjects: [],
    sessions: [],
    limit: input.limit,
    offset: input.offset,
    hasMore: false,
  };
}

export async function studyReport(
  principal: McpPrincipal,
  raw: McpStudyReportInput,
  now: Date = new Date(),
): Promise<McpStudyReport> {
  if (!canReadStudyReport(principal)) {
    throw new McpInputError(
      "FORBIDDEN",
      "Het studierapport leest alleen de studietijd van het OAuth-lid zelf; een serviceaccount kent deze tool niet.",
    );
  }
  const userId = principal.userId as string;
  const input = inputSchema.parse(raw);

  let range: { from: YMD; to: YMD } | null = null;
  switch (input.period) {
    case "day":
      range = cityRange("dag", 0, now);
      break;
    case "week":
      range = cityRange("week", 0, now);
      break;
    case "month":
      range = cityRange("maand", 0, now);
      break;
    case "year":
      // Het werkingsjaar van de app: 1 september t/m 31 augustus.
      range = cityRange("jaar", 0, now);
      break;
    case "custom":
      range = customRange(input.from, input.to);
      break;
    case "forever": {
      const first = await prisma.studySession.findFirst({
        where: { userId },
        orderBy: { startedAt: "asc" },
        select: { startedAt: true },
      });
      range = first ? { from: brusselsYMD(first.startedAt), to: brusselsYMD(now) } : null;
      break;
    }
  }
  // `forever` zonder één sessie: er is nog niets te rapporteren.
  if (!range) return emptyReport(input);

  const gte = brusselsWallClockMinutes(range.from, 0);
  const lt = brusselsWallClockMinutes(shiftYMD(range.to, 1), 0);
  const [profile, freeDays, everything, rows] = await Promise.all([
    prisma.studyProfile.findUnique({
      where: { userId },
      select: { dailyGoalMinutes: true, weeklyGoalMinutes: true },
    }),
    freeDaysOf(userId),
    // De reeks is een alles-of-nooit-cijfer over de hele tijd, zoals in de app;
    // daarom rekenen we die over alles, niet alleen over de periode.
    prisma.studySession.findMany({ where: { userId }, include: STUDY_SESSION_BUILD_INCLUDE }),
    prisma.studySession.findMany({
      where: { userId, ...overlapping(gte, lt) },
      orderBy: { startedAt: "asc" },
      include: STUDY_SESSION_BUILD_INCLUDE,
    }),
  ]);

  const goal = {
    dailyMinutes: profile?.dailyGoalMinutes ?? DEFAULT_DAILY_GOAL_MINUTES,
    weeklyMinutes: profile?.weeklyGoalMinutes ?? null,
  };
  const goalSeconds = goal.dailyMinutes * 60;
  const streakDays = streakFrom(totalsPerDay(everything, now), goalSeconds, now, freeDays);

  // Enkel wat binnen de periode liep telt (15 december 2026): een keer van
  // 23:00 tot 02:00 telt twee uur voor de dag erna.
  const sessions = rows.flatMap((row) => clipSession(row, gte, lt, now) ?? []);
  // `StudySessionRow` draagt `endedReason` niet mee en `clipSession` laat hem
  // vallen, dus bewaren we hem per rij id voordat we knippen.
  const endedReasons = new Map(rows.map((row) => [row.id, row.endedReason]));

  const totals = totalsPerDay(sessions, now);
  const days: McpStudyReport["days"] = [];
  for (let day = range.from; ymdKey(day) <= ymdKey(range.to); day = shiftYMD(day, 1)) {
    const seconds = totals.get(ymdKey(day)) ?? 0;
    days.push({ date: ymdKey(day), seconds, goalMet: seconds >= goalSeconds });
  }

  const weekTotals = new Map<string, number>();
  for (const day of days) {
    const key = isoWeekKey(parseYMD(day.date) as YMD);
    weekTotals.set(key, (weekTotals.get(key) ?? 0) + day.seconds);
  }
  const weeks: McpStudyReport["weeks"] = [...weekTotals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, seconds]) => ({
      week,
      seconds,
      goalMet: goal.weeklyMinutes === null ? null : seconds >= goal.weeklyMinutes * 60,
    }));

  // Een wissel van het slot of van vak knipt één keer in rijen met hetzelfde
  // gebouw; voor het lid zelf is dat één studiebeurt, zoals in de app.
  const groups = sittingsOf(sessions);
  const buildIds = [
    ...new Set(groups.flatMap((group) => group.map((row) => row.buildId).filter((id): id is string => id !== null))),
  ];
  const builds = new Map(
    buildIds.length
      ? (
          await prisma.studyBuild.findMany({
            where: { userId, id: { in: buildIds } },
            select: { id: true, building: true, mode: true, minutes: true },
          })
        ).map((build) => [build.id, build])
      : [],
  );
  const sittings = groups
    .map((group) => {
      const live = group.some((row) => !row.endedAt && isLive(row, now));
      const last = group[group.length - 1];
      const build = last.buildId ? (builds.get(last.buildId) ?? null) : null;
      const pauses = sittingPauses(group, now);
      return {
        startedAt: group[0].startedAt.toISOString(),
        endedAt: live
          ? null
          : new Date(Math.max(...group.map((row) => cutoffFor(row, now).getTime()))).toISOString(),
        seconds: group.reduce((total, row) => total + netSeconds(row, now), 0),
        pausedSeconds: group.reduce((total, row) => total + row.pausedSeconds, 0),
        pauses:
          pauses?.map(([from, to]) => ({
            from: new Date(from).toISOString(),
            to: new Date(to).toISOString(),
          })) ?? null,
        endedReason: live ? null : (endedReasons.get(last.id) ?? null),
        // Zoals in de ranglijst van de app: de keer telt mee als het slot de
        // hele keer aanstond.
        locked: group.every((row) => row.locked),
        building: build ? { building: build.building, mode: build.mode, minutes: build.minutes } : null,
        // Het eigen rapport: een vak dat voor groepsgenoten verborgen is, blijft
        // voor de eigenaar zichtbaar.
        subject: group.find((row) => row.subject)?.subject ?? null,
        live,
      };
    })
    .filter((sitting) => sitting.seconds > 0);

  const offset = input.offset;
  return {
    ...emptyReport(input),
    from: ymdKey(range.from),
    to: ymdKey(range.to),
    totalSeconds: sessions.reduce((total, row) => total + netSeconds(row, now), 0),
    pausedSeconds: sessions.reduce((total, row) => total + row.pausedSeconds, 0),
    goal,
    streakDays,
    days,
    weeks,
    subjects: secondsPerSubject(sessions, now).map(({ name, seconds }) => ({ subject: name, seconds })),
    sessions: sittings.slice(offset, offset + input.limit),
    offset,
    hasMore: sittings.length > offset + input.limit,
  };
}