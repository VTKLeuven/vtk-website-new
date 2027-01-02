import "server-only";

import { createHash } from "node:crypto";

import { prisma } from "@vtk/db";

import {
  STUDY_ALL_LEUVEN_MAX,
  builtMinutes,
  stopwatchBuilding,
  type AppStudyAllLeuven,
  type AppStudyAllLeuvenBuild,
} from "@/lib/app-api/contract";
import { dottedInitials } from "@/lib/app-api/memberNames";
import { STUDY_SESSION_BUILD_INCLUDE, isLive, netSeconds, type StudySessionRow } from "@/lib/app-api/study";
import { allLeuvenActive, parseAllLeuven, type AllLeuvenConfig } from "@/lib/app-api/studyAllLeuvenRules";
import { lockedBuildingsFor } from "@/lib/app-api/studyLocks";
import { secretBuildingsOf, veilBuilding } from "@/lib/app-api/studySecretBuildings";
import { brusselsWallClockMinutes, brusselsYMD, shiftYMD, ymdKey } from "@/lib/brussels";
import { staleCache } from "@/lib/staleCache";

/**
 * Heel Leuven (2 januari 2027): wat iedereen vandaag bouwde, op één eiland. Het eerste in Blokken dat
 * verder kijkt dan je groepen en je vrienden, dus wat de app krijgt, is bewust weinig: initialen, het
 * gebouw en hoever het staat. Geen naam, geen account, niet het echte id van het gebouw (een
 * groepsgenoot kent dat van zijn groep), en niet hoelang iemand studeerde.
 */
export const ALL_LEUVEN_SETTING = "blokken.heelLeuven";

export async function getAllLeuvenConfig(): Promise<AllLeuvenConfig> {
  const row = await prisma.setting.findUnique({ where: { key: ALL_LEUVEN_SETTING } });
  return parseAllLeuven(row?.value);
}

export async function saveAllLeuvenConfig(config: AllLeuvenConfig): Promise<void> {
  const value = { ...config };
  await prisma.setting.upsert({
    where: { key: ALL_LEUVEN_SETTING },
    create: { key: ALL_LEUVEN_SETTING, value },
    update: { value },
  });
}

/** Zoals op het eiland, maar nog met van wie het is; dit verlaat de server nooit. */
type Entry = { userId: string; build: Omit<AppStudyAllLeuvenBuild, "mine"> };
type Snapshot = { total: number; live: number; entries: Entry[] };

const buildId = (day: string, id: string) => createHash("sha256").update(`${day}:${id}`).digest("hex").slice(0, 12);

/** Hoever een gebouw staat dat niet af is, in stappen van 0,05: genoeg voor de tekening, te grof om er een studietijd uit af te lezen. */
function roughProgress(seconds: number, minutes: number | null): number {
  if (!minutes) return 0;
  return Math.min(0.95, Math.max(0, Math.floor((seconds / (minutes * 60)) * 20) / 20));
}

export async function loadAllLeuven(day: string, now: Date): Promise<Snapshot> {
  const today = brusselsYMD(now);
  const gte = brusselsWallClockMinutes(today, 0);
  const lt = brusselsWallClockMinutes(shiftYMD(today, 1), 0);
  const rows = await prisma.studyBuild.findMany({
    where: {
      clearedAt: null,
      // Wat vandaag begon, wat vandaag af raakte (gisteravond begonnen), en wat nog loopt.
      OR: [{ startedAt: { gte, lt } }, { endedAt: { gte, lt } }, { endedAt: null }],
    },
    orderBy: [{ startedAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      userId: true,
      building: true,
      mode: true,
      minutes: true,
      endedAt: true,
      seconds: true,
      completed: true,
      user: { select: { name: true } },
    },
  });

  const open = rows.filter((row) => row.endedAt === null);
  const [sessions, lockedOf] = await Promise.all([
    open.length
      ? prisma.studySession.findMany({ where: { buildId: { in: open.map((row) => row.id) } }, include: STUDY_SESSION_BUILD_INCLUDE })
      : [],
    lockedBuildingsFor([...new Set(open.filter((row) => row.mode === "stopwatch").map((row) => row.userId))]),
  ]);
  const sessionsOf = new Map<string, StudySessionRow[]>();
  for (const session of sessions) {
    if (session.buildId) sessionsOf.set(session.buildId, [...(sessionsOf.get(session.buildId) ?? []), session]);
  }

  const entries = rows.flatMap((row): Entry[] => {
    const base = { id: buildId(day, row.id), initials: dottedInitials(row.user.name) };
    if (row.endedAt !== null) {
      const progress = row.completed ? 1 : roughProgress(row.seconds ?? 0, builtMinutes(row));
      return [{ userId: row.userId, build: { ...base, building: row.building, progress, live: false } }];
    }
    // Een werf zonder levensteken sluit pas wanneer dat lid terugkomt; tot dan staat ze er niet, zoals bij een groep.
    const mine = sessionsOf.get(row.id) ?? [];
    if (!mine.some((session) => isLive(session, now))) return [];
    const seconds = mine.reduce((total, session) => total + netSeconds(session, now), 0);
    const locked = (lockedOf.get(row.userId) ?? []).map((entry) => entry.key);
    const building = row.mode === "stopwatch" ? stopwatchBuilding(seconds, row.id, locked) : row.building;
    const minutes = builtMinutes({ building, minutes: row.mode === "stopwatch" ? null : row.minutes });
    return [{ userId: row.userId, build: { ...base, building, progress: roughProgress(seconds, minutes), live: true } }];
  });

  const live = entries.filter((entry) => entry.build.live).length;
  // De oudste die niet meer lopen, vallen weg; wie nu bouwt, staat er altijd.
  let drop = Math.max(0, entries.length - STUDY_ALL_LEUVEN_MAX);
  const shown = entries.filter((entry) => entry.build.live || drop-- <= 0);
  return { total: entries.length, live, entries: shown };
}

/** Voor iedereen dezelfde stand, dus één keer rekenen. De dag zit in de sleutel: na middernacht is het eiland meteen leeg. */
const snapshots = staleCache((day: string) => day, (day: string) => loadAllLeuven(day, new Date()), {
  freshMs: 20_000,
  staleMs: 60_000,
  maxEntries: 2,
});

async function snapshotNow(now: Date): Promise<{ day: string; snapshot: Snapshot } | null> {
  const day = ymdKey(brusselsYMD(now));
  if (!allLeuvenActive(await getAllLeuvenConfig(), day)) return null;
  return { day, snapshot: (await snapshots.get(day)).value };
}

/** Voor de tegel op Blokken. Een fout hier mag het overzicht nooit omver trekken. */
export async function allLeuvenCount(now: Date): Promise<{ total: number; live: number } | null> {
  try {
    const current = await snapshotNow(now);
    return current && { total: current.snapshot.total, live: current.snapshot.live };
  } catch (error) {
    console.error("[heel-leuven] tellen lukte niet", error);
    return null;
  }
}

/** Het eiland zoals dit lid het ziet, of `null` als het uit staat. */
export async function studyAllLeuven(userId: string, now: Date = new Date()): Promise<AppStudyAllLeuven | null> {
  const current = await snapshotNow(now);
  if (!current) return null;
  const { day, snapshot } = current;
  const secret = await secretBuildingsOf(userId);
  return {
    day,
    total: snapshot.total,
    live: snapshot.live,
    builds: snapshot.entries.map(({ userId: owner, build }) =>
      owner === userId ? { ...build, mine: true } : { ...build, building: veilBuilding(build.building, secret) },
    ),
  };
}
