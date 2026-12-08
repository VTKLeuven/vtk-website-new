import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";

import {
  STUDY_BUILDINGS,
  stopwatchBuilding,
  studyBuildingMinutes,
  type AppStudySittingChange,
  type AppStudySittingErrorCode,
} from "@/lib/app-api/contract";
import {
  closeAbandonedSessions,
  FINISH_MARGIN_SECONDS,
  STUDY_MIN_BUILD_SECONDS,
  type StudySessionRow,
} from "@/lib/app-api/study";
import { lockedBuildingsOf } from "@/lib/app-api/studyLocks";
import { buildReward, earnableSeconds } from "@/lib/app-api/studyRewards";
import { brusselsWallClockMinutes, brusselsYMD } from "@/lib/brussels";

/**
 * Een vorige keer zitten aanpassen (december 2026): wie een timer vergat uit te zetten,
 * kort ze in, en wat niet klopt, gooit hij weg. **Langer maken kan niet**: dan was de
 * ranglijst een invulformulier.
 *
 * Een keer is een gebouw met al zijn rijen (een wissel van het slot knipt een sessie), of
 * een losse sessie van voor de pixelstad. Inkorten haalt de tijd van achteraan weg, rij
 * per rij. De muntjes die de weggehaalde tijd opleverde, gaan mee van je saldo, maar nooit
 * onder nul: wat je ermee kocht, blijft van jou. De grote bouwwerken en de ranglijsten
 * rekenen alles opnieuw uit de rijen, dus die volgen vanzelf.
 */

export class StudySittingError extends Error {
  constructor(readonly code: AppStudySittingErrorCode) {
    super(code);
    this.name = "StudySittingError";
  }
}

async function sittingOf(userId: string, id: string) {
  const build = await prisma.studyBuild.findFirst({
    where: { id, userId },
    include: { sessions: { orderBy: { startedAt: "asc" } } },
  });
  const sessions: StudySessionRow[] = build
    ? build.sessions
    : await prisma.studySession.findMany({ where: { id, userId, buildId: null } });
  if (sessions.length === 0) throw new StudySittingError("NOT_FOUND");
  if (sessions.some((session) => !session.endedAt) || (build && !build.endedAt)) throw new StudySittingError("RUNNING");
  return { build, sessions };
}

/** Wat de tijd van een gebouw opleverde, zonder het extraatje voor de reeks: dat hoort bij de dag. */
async function earned(
  userId: string,
  build: { id: string; mode: string; startedAt: Date },
  sessions: StudySessionRow[],
  minutes: number,
  completed: boolean,
): Promise<number> {
  const midnight = brusselsWallClockMinutes(brusselsYMD(build.startedAt), 0);
  const sameDay = await prisma.studySession.findMany({
    where: { userId, startedAt: { gte: midnight, lt: build.startedAt }, NOT: { buildId: build.id } },
  });
  const earlier = sameDay.reduce((total, session) => total + earnableSeconds(session), 0);
  const reward = buildReward({
    earnable: sessions.reduce((total, session) => total + earnableSeconds(session), 0),
    locked: sessions.reduce((total, session) => total + (session.locked ? (session.seconds ?? 0) : 0), 0),
    earlier,
    minutes,
    finished: completed && build.mode !== "stopwatch",
    streak: 0,
  });
  return reward.time + reward.finished;
}

/** Muntjes afhouden, niet onder nul. Geeft het nieuwe saldo. */
async function takeCoins(
  userId: string,
  lost: number,
  write: (tx: Prisma.TransactionClient) => Promise<void>,
): Promise<number> {
  return prisma.$transaction(async (tx) => {
    await write(tx);
    const profile = await tx.studyProfile.findUnique({ where: { userId }, select: { coins: true } });
    if (!profile) return 0;
    if (lost <= 0) return profile.coins;
    const coins = Math.max(0, profile.coins - lost);
    await tx.studyProfile.update({ where: { userId }, data: { coins } });
    return coins;
  });
}

export async function shortenStudySitting(
  userId: string,
  id: string,
  target: number,
  now: Date = new Date(),
): Promise<AppStudySittingChange> {
  await closeAbandonedSessions(userId, now);
  const { build, sessions } = await sittingOf(userId, id);
  const current = sessions.reduce((total, session) => total + (session.seconds ?? 0), 0);
  if (target > current) throw new StudySittingError("TOO_LONG");

  // Van achteraan weghalen: de laatste rij eerst, en haar einde schuift mee naar voren.
  let cut = current - target;
  const kept: StudySessionRow[] = [];
  const removed: string[] = [];
  for (const session of [...sessions].reverse()) {
    const own = session.seconds ?? 0;
    const take = Math.min(own, cut);
    cut -= take;
    if (take === 0) {
      kept.unshift(session);
      continue;
    }
    if (own - take <= 0) {
      removed.push(session.id);
      continue;
    }
    const endedAt = session.endedAt as Date;
    const end = Math.max(session.startedAt.getTime() + (own - take) * 1000, endedAt.getTime() - take * 1000);
    kept.unshift({ ...session, seconds: own - take, endedAt: new Date(Math.min(end, endedAt.getTime())) });
  }

  let lost = 0;
  let buildWrite: ((tx: Prisma.TransactionClient) => Promise<unknown>) | null = null;
  if (build) {
    const before = await earned(userId, build, sessions, studyBuildingMinutes(build.building) ?? 0, build.completed);
    if (target < STUDY_MIN_BUILD_SECONDS) {
      // Te kort om als gebouw te bewaren, zoals bij het afsluiten; de tijd zelf blijft.
      lost = build.coins;
      buildWrite = (tx) => tx.studyBuild.delete({ where: { id: build.id } });
    } else {
      const locked = build.mode === "stopwatch" ? (await lockedBuildingsOf(userId)).map((entry) => entry.key) : [];
      // Een stopwatch krijgt het gebouw dat de kortere tijd waard is, tenzij het gekozen gebouw nog past.
      const fits = (studyBuildingMinutes(build.building) ?? Infinity) * 60 <= target && !locked.includes(build.building);
      const building = build.mode === "stopwatch" && !fits ? stopwatchBuilding(target, build.id, locked) : build.building;
      const minutes = studyBuildingMinutes(building) ?? 0;
      const completed = target + FINISH_MARGIN_SECONDS >= minutes * 60;
      const after = await earned(userId, build, kept, minutes, completed);
      lost = Math.min(build.coins, Math.max(0, before - after));
      buildWrite = (tx) =>
        tx.studyBuild.update({
          where: { id: build.id },
          data: { seconds: target, building, completed, coins: build.coins - lost, endedAt: kept.at(-1)?.endedAt ?? build.endedAt },
        });
    }
  }

  const coins = await takeCoins(userId, lost, async (tx) => {
    for (const session of kept.filter((row) => sessions.find((old) => old.id === row.id)?.seconds !== row.seconds)) {
      await tx.studySession.update({
        where: { id: session.id },
        data: { seconds: session.seconds, endedAt: session.endedAt },
      });
    }
    if (removed.length > 0) await tx.studySession.deleteMany({ where: { id: { in: removed }, userId } });
    if (buildWrite) await buildWrite(tx);
  });
  return { seconds: target, coinsLost: lost, coins };
}

export async function deleteStudySitting(userId: string, id: string, now: Date = new Date()): Promise<AppStudySittingChange> {
  await closeAbandonedSessions(userId, now);
  const { build, sessions } = await sittingOf(userId, id);
  const lost = build?.coins ?? 0;
  const coins = await takeCoins(userId, lost, async (tx) => {
    await tx.studySession.deleteMany({ where: { id: { in: sessions.map((session) => session.id) }, userId } });
    if (build) await tx.studyBuild.delete({ where: { id: build.id } });
  });
  return { seconds: 0, coinsLost: lost, coins };
}

/**
 * Na een stopwatch zelf kiezen welk gebouw je tijd werd, uit alles wat niet langer duurt
 * dan je zat. De muntjes veranderen niet: een stopwatch krijgt er geen voor het uitzitten.
 */
export async function chooseStopwatchBuilding(userId: string, id: string, building: string): Promise<AppStudySittingChange> {
  const build = await prisma.studyBuild.findFirst({ where: { id, userId } });
  if (!build) throw new StudySittingError("NOT_FOUND");
  if (!build.endedAt) throw new StudySittingError("RUNNING");
  if (build.mode !== "stopwatch") throw new StudySittingError("NOT_STOPWATCH");
  // Enkel wat vandaag te bouwen valt, niet een gebouw dat ooit verdween (`FORMER_BUILDINGS`).
  const minutes = STUDY_BUILDINGS.find((entry) => entry.key === building)?.minutes;
  const locked = (await lockedBuildingsOf(userId)).map((entry) => entry.key);
  if (minutes === undefined || minutes * 60 > (build.seconds ?? 0) + FINISH_MARGIN_SECONDS || locked.includes(building)) {
    throw new StudySittingError("NOT_REACHED");
  }
  await prisma.studyBuild.update({ where: { id: build.id }, data: { building, completed: true } });
  const profile = await prisma.studyProfile.findUnique({ where: { userId }, select: { coins: true } });
  return { seconds: build.seconds ?? 0, coinsLost: 0, coins: profile?.coins ?? 0, building };
}
