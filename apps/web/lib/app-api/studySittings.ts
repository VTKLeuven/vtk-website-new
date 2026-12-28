import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";

import {
  STUDY_BUILDINGS_BEFORE_2026_12_18,
  stopwatchBuilding,
  builtMinutes,
  studyBuildingMinutes,
  studyBuildingsFor,
  type AppStudySittingChange,
  type AppStudySittingErrorCode,
} from "@/lib/app-api/contract";
import {
  awaitsAnswer,
  closeAbandonedSessions,
  cycleOffsetAfterBreak,
  cycleOffsetAt,
  FINISH_MARGIN_SECONDS,
  netSeconds,
  pauseGrace,
  pausesOf,
  STUDY_MAX_SECONDS,
  STUDY_MIN_BUILD_SECONDS,
  STUDY_SESSION_BUILD_INCLUDE,
  type StudySessionRow,
} from "@/lib/app-api/study";
import { lockedBuildingsOf } from "@/lib/app-api/studyLocks";
import { secretBuildingsOf } from "@/lib/app-api/studySecretBuildings";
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
 *
 * **Sinds 13 december 2026 kies je het begin en het einde** (`editStudySitting`), ook
 * vroeger of later dan het was: wie vergat te starten of de teller te vroeg stopte, zet
 * het zo recht. Het blijft op vertrouwen, zoals een slot met al je apps toegelaten. Maar
 * **tijd erbij levert nooit bakstenen op**: ze komt als een rij zonder slot (en enkel tijd
 * met slot verdient), een werf raakt er niet mee af, en het saldo gaat nooit omhoog.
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
    const before = await earned(userId, build, sessions, builtMinutes(build) ?? 0, build.completed);
    if (target < STUDY_MIN_BUILD_SECONDS) {
      // Te kort om als gebouw te bewaren, zoals bij het afsluiten; de tijd zelf blijft.
      lost = build.coins;
      buildWrite = (tx) => tx.studyBuild.delete({ where: { id: build.id } });
    } else {
      const locked = build.mode === "stopwatch" ? (await lockedBuildingsOf(userId)).map((entry) => entry.key) : [];
      // Een stopwatch krijgt het gebouw dat de kortere tijd waard is, tenzij het gekozen gebouw nog past.
      const fits = (builtMinutes(build) ?? Infinity) * 60 <= target && !locked.includes(build.building);
      const building = build.mode === "stopwatch" && !fits ? stopwatchBuilding(target, build.id, locked) : build.building;
      // Hetzelfde gebouw houdt zijn duur van toen, ook als `STUDY_BUILDINGS` sindsdien veranderde.
      const minutes = (building === build.building ? builtMinutes(build) : studyBuildingMinutes(building)) ?? 0;
      const completed = target + FINISH_MARGIN_SECONDS >= minutes * 60;
      const after = await earned(userId, build, kept, minutes, completed);
      lost = Math.min(build.coins, Math.max(0, before - after));
      // Een gebouw uit de overuren gaat terug op in dit gebouw: de tijd is nu een andere.
      buildWrite = async (tx) => {
        await tx.studyBuild.deleteMany({ where: { overtimeOfId: build.id } });
        await tx.studyBuild.update({
          where: { id: build.id },
          data: { seconds: target, building, minutes, completed, coins: build.coins - lost, endedAt: kept.at(-1)?.endedAt ?? build.endedAt },
        });
      };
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
 * Hoeveel minuten `building` duurt voor wie `seconds` zat, of `null` als die tijd niet volstaat.
 * `secret` zijn de verborgen gebouwen die deze persoon mag bouwen; een ander bestaat hier niet.
 * Enkel wat vandaag te bouwen valt, niet een gebouw dat ooit verdween (`FORMER_BUILDINGS`).
 *
 * Een app van voor 18 december 2026 biedt na een stopwatch of bij de overuren aan wat met de
 * oude duur volstond (`STUDY_BUILDINGS_BEFORE_2026_12_18`), en die keuze weigeren gaf een fout
 * aan wie de update nog niet had. Daarom telt de oude duur van zo'n gebouw ook. Er hangen geen
 * bakstenen aan: een stopwatch en de overuren krijgen er geen voor het gebouw zelf.
 */
export function reachedMinutes(building: string, seconds: number, secret: readonly string[]): number | null {
  const now = studyBuildingsFor(secret).find((entry) => entry.key === building)?.minutes;
  if (now === undefined) return null;
  for (const minutes of [now, STUDY_BUILDINGS_BEFORE_2026_12_18[building]]) {
    if (minutes !== undefined && minutes * 60 <= seconds + FINISH_MARGIN_SECONDS) return minutes;
  }
  return null;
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
  const minutes = reachedMinutes(building, build.seconds ?? 0, await secretBuildingsOf(userId));
  const locked = (await lockedBuildingsOf(userId)).map((entry) => entry.key);
  if (minutes === null || locked.includes(building)) throw new StudySittingError("NOT_REACHED");
  await prisma.studyBuild.update({ where: { id: build.id }, data: { building, minutes, completed: true } });
  const profile = await prisma.studyProfile.findUnique({ where: { userId }, select: { coins: true } });
  return { seconds: build.seconds ?? 0, coinsLost: 0, coins: profile?.coins ?? 0, building };
}

/**
 * Een vorige keer achteraf een vak geven (16 december 2026): een lid vergat het te kiezen en
 * kon het daarna nergens meer zetten. Had een deel van die keer nog geen vak, dan krijgt enkel
 * dat deel dit vak; had alles al een vak, dan wordt het overal dit (een verbetering).
 * Bakstenen en tijd blijven gelijk.
 */
export async function setSittingSubject(userId: string, id: string, subject: string): Promise<AppStudySittingChange> {
  const { build, sessions } = await sittingOf(userId, id);
  const value = subject.trim() || null;
  const empty = sessions.filter((session) => !session.subject?.trim()).map((session) => session.id);
  const ids = empty.length > 0 ? empty : sessions.map((session) => session.id);
  if (ids.length > 0) await prisma.studySession.updateMany({ where: { id: { in: ids }, userId }, data: { subject: value } });
  const profile = await prisma.studyProfile.findUnique({ where: { userId }, select: { coins: true } });
  const seconds = build?.seconds ?? sessions.reduce((total, session) => total + (session.seconds ?? 0), 0);
  return { seconds, coinsLost: 0, coins: profile?.coins ?? 0 };
}

/**
 * Na een timer of pomodoro van je overuren een tweede gebouw maken (december 2026): de tijd
 * die je langer zat dan het gebouw duurde, wordt elk gebouw dat niet langer duurt. Het
 * eerste gebouw houdt zijn eigen duur, het tweede krijgt de rest en geen bakstenen (die
 * kwamen al voor de tijd). Nog eens kiezen vervangt het tweede, `null` geeft de tijd terug.
 */
export async function chooseOvertimeBuilding(userId: string, id: string, building: string | null): Promise<AppStudySittingChange> {
  const build = await prisma.studyBuild.findFirst({ where: { id, userId, overtimeOfId: null }, include: { overtime: true } });
  if (!build) throw new StudySittingError("NOT_FOUND");
  if (!build.endedAt) throw new StudySittingError("RUNNING");
  const own = builtMinutes(build);
  if (build.mode === "stopwatch" || !build.completed || own == null) throw new StudySittingError("NO_OVERTIME");
  const target = own * 60;
  const total = (build.seconds ?? 0) + (build.overtime?.seconds ?? 0);
  const spare = total - target;
  const balance = async () => (await prisma.studyProfile.findUnique({ where: { userId }, select: { coins: true } }))?.coins ?? 0;

  if (building === null) {
    if (build.overtime) {
      await prisma.$transaction([
        prisma.studyBuild.delete({ where: { id: build.overtime.id } }),
        prisma.studyBuild.update({ where: { id: build.id }, data: { seconds: total } }),
      ]);
    }
    return { seconds: total, coinsLost: 0, coins: await balance() };
  }

  const minutes = reachedMinutes(building, spare, await secretBuildingsOf(userId));
  const locked = (await lockedBuildingsOf(userId)).map((entry) => entry.key);
  if (minutes === null || locked.includes(building)) throw new StudySittingError("NOT_REACHED");
  const endedAt = build.endedAt;
  // Het begint waar het eerste ophield, ongeveer: de pauzes ertussen weten we hier niet.
  const startedAt = new Date(Math.min(build.startedAt.getTime() + target * 1000, endedAt.getTime()));
  await prisma.$transaction([
    prisma.studyBuild.update({ where: { id: build.id }, data: { seconds: target } }),
    build.overtime
      ? prisma.studyBuild.update({ where: { id: build.overtime.id }, data: { building, minutes, seconds: spare } })
      : prisma.studyBuild.create({
          data: {
            userId,
            building,
            minutes,
            mode: build.mode,
            startedAt,
            endedAt,
            seconds: spare,
            completed: true,
            coins: 0,
            overtimeOfId: build.id,
          },
        }),
  ]);
  return { seconds: target, coinsLost: 0, coins: await balance(), building };
}

/** Zoveel mag het einde na nu liggen: de klok van het toestel loopt nooit precies gelijk. */
const EDIT_CLOCK_MARGIN_MS = 60_000;

/**
 * Wat er van een rij overblijft binnen `[from, to]`: de pauzes daarbinnen tellen niet. Weten
 * we niet waar haar pauzes vielen (een rij van voor december 2026), dan valt er naar
 * verhouding pauze af.
 */
function clipRow(row: StudySessionRow, from: Date, to: Date): StudySessionRow {
  const start = row.startedAt.getTime();
  const end = (row.endedAt as Date).getTime();
  if (from.getTime() <= start && to.getTime() >= end) return row;
  const inside = pausesOf(row, to)
    ?.map(([a, b]): [number, number] => [Math.max(a, from.getTime()), Math.min(b, to.getTime())])
    .filter(([a, b]) => b > a);
  const paused = Math.round(
    inside
      ? inside.reduce((total, [a, b]) => total + (b - a) / 1000, 0)
      : end > start
        ? (row.pausedSeconds * (to.getTime() - from.getTime())) / (end - start)
        : 0,
  );
  // Begint de rij later, dan zit een pomodoro op dat moment al verder in zijn cyclus.
  const cycleOffset = from.getTime() > start ? cycleOffsetAt(row, from) : row.cycleOffset;
  // Zoals een open rij die nu op `to` stopt: dan rekent `netSeconds` ook een pomodoro juist.
  const seconds = netSeconds(
    { ...row, cycleOffset, startedAt: from, endedAt: null, seconds: null, pausedAt: null, pausedSeconds: paused, lastSeenAt: to },
    to,
  );
  return { ...row, cycleOffset, startedAt: from, endedAt: to, seconds, pausedSeconds: paused, pauses: inside ?? row.pauses ?? null };
}

/**
 * Een vorige keer een ander begin en einde geven. Korter haalt tijd weg en de bakstenen die
 * ze opleverde; langer zet er tijd bij zonder slot en zonder bakstenen. Een keer mag niet
 * over een andere lopen, niet in de toekomst eindigen en niet langer dan `STUDY_MAX_SECONDS`
 * tellen.
 */
export async function editStudySitting(
  userId: string,
  id: string,
  range: { startedAt: Date; endedAt: Date },
  now: Date = new Date(),
): Promise<AppStudySittingChange> {
  await closeAbandonedSessions(userId, now);
  const { build, sessions } = await sittingOf(userId, id);
  const start = range.startedAt;
  const end = range.endedAt;
  if (!(start < end) || end.getTime() > now.getTime() + EDIT_CLOCK_MARGIN_MS) throw new StudySittingError("BAD_RANGE");

  const other = await prisma.studySession.findFirst({
    where: {
      userId,
      id: { notIn: sessions.map((session) => session.id) },
      startedAt: { lt: end },
      OR: [{ endedAt: null }, { endedAt: { gt: start } }],
    },
    select: { id: true },
  });
  if (other) throw new StudySittingError("OVERLAP");

  const first = sessions[0];
  const last = sessions.at(-1) as StudySessionRow;
  const oldStart = first.startedAt;
  const oldEnd = new Date(Math.max(...sessions.map((session) => (session.endedAt as Date).getTime())));

  // De rijen die blijven, ingekort tot het nieuwe begin en einde.
  const kept: StudySessionRow[] = [];
  const removed: string[] = [];
  for (const session of sessions) {
    const from = new Date(Math.max(session.startedAt.getTime(), start.getTime()));
    const to = new Date(Math.min((session.endedAt as Date).getTime(), end.getTime()));
    if (to <= from) removed.push(session.id);
    else kept.push(clipRow(session, from, to));
  }

  // De tijd erbij, voor en achter.
  type Extra = { startedAt: Date; endedAt: Date; seconds: number; landmark: string | null };
  const span = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 1000);
  let extras: Extra[] = [];
  if (start < oldStart) {
    const to = end < oldStart ? end : oldStart;
    extras.push({ startedAt: start, endedAt: to, seconds: span(start, to), landmark: first.landmark });
  }
  if (end > oldEnd) {
    const from = start > oldEnd ? start : oldEnd;
    extras.push({ startedAt: from, endedAt: end, seconds: span(from, end), landmark: last.landmark });
  }
  // Een losse sessie van voor de pixelstad rekt zelf uit: haar id is dat van de keer, en
  // zonder gebouw zijn er geen bakstenen. Bij een gebouw komt de tijd erbij als eigen rij.
  if (!build) {
    const row = kept[0] ?? { ...first, seconds: 0, pausedSeconds: 0, pauses: [] };
    const added = extras.reduce((total, extra) => total + extra.seconds, 0);
    kept.splice(0, kept.length, { ...row, startedAt: start, endedAt: end, seconds: (row.seconds ?? 0) + added });
    removed.length = 0;
    extras = [];
  }

  const current = sessions.reduce((total, session) => total + (session.seconds ?? 0), 0);
  const target =
    kept.reduce((total, session) => total + (session.seconds ?? 0), 0) + extras.reduce((total, extra) => total + extra.seconds, 0);
  if (target > STUDY_MAX_SECONDS && target > current) throw new StudySittingError("TOO_LONG");

  let lost = 0;
  let buildWrite: ((tx: Prisma.TransactionClient) => Promise<unknown>) | null = null;
  if (build) {
    const before = await earned(userId, build, sessions, builtMinutes(build) ?? 0, build.completed);
    if (target < STUDY_MIN_BUILD_SECONDS) {
      lost = build.coins;
      buildWrite = (tx) => tx.studyBuild.delete({ where: { id: build.id } });
    } else {
      const locked = build.mode === "stopwatch" ? (await lockedBuildingsOf(userId)).map((entry) => entry.key) : [];
      const fits = (builtMinutes(build) ?? Infinity) * 60 <= target && !locked.includes(build.building);
      const building = build.mode === "stopwatch" && !fits ? stopwatchBuilding(target, build.id, locked) : build.building;
      // Hetzelfde gebouw houdt zijn duur van toen, ook als `STUDY_BUILDINGS` sindsdien veranderde.
      const minutes = (building === build.building ? builtMinutes(build) : studyBuildingMinutes(building)) ?? 0;
      // Af blijft af zolang de tijd volstaat; wat niet af was, raakt het met tijd erbij niet.
      const completed = build.completed && target + FINISH_MARGIN_SECONDS >= minutes * 60;
      const after = await earned(userId, { ...build, startedAt: start }, kept, minutes, completed);
      lost = Math.min(build.coins, Math.max(0, before - after));
      // Een gebouw uit de overuren gaat terug op in dit gebouw: de tijd is nu een andere.
      buildWrite = async (tx) => {
        await tx.studyBuild.deleteMany({ where: { overtimeOfId: build.id } });
        await tx.studyBuild.update({
          where: { id: build.id },
          data: { seconds: target, building, minutes, completed, coins: build.coins - lost, startedAt: start, endedAt: end },
        });
      };
    }
  }

  const coins = await takeCoins(userId, lost, async (tx) => {
    for (const session of kept) {
      const old = sessions.find((row) => row.id === session.id);
      const same =
        old &&
        old.startedAt.getTime() === session.startedAt.getTime() &&
        old.endedAt?.getTime() === session.endedAt?.getTime() &&
        old.seconds === session.seconds;
      if (same) continue;
      await tx.studySession.update({
        where: { id: session.id },
        data: {
          startedAt: session.startedAt,
          endedAt: session.endedAt,
          seconds: session.seconds,
          cycleOffset: session.cycleOffset,
          pausedSeconds: session.pausedSeconds,
          ...(Array.isArray(session.pauses) ? { pauses: session.pauses as Prisma.InputJsonValue } : {}),
        },
      });
    }
    if (removed.length > 0) await tx.studySession.deleteMany({ where: { id: { in: removed }, userId } });
    for (const extra of extras) {
      await tx.studySession.create({
        data: {
          userId,
          subject: first.subject,
          subjectHidden: first.subjectHidden,
          startedAt: extra.startedAt,
          endedAt: extra.endedAt,
          lastSeenAt: extra.endedAt,
          seconds: extra.seconds,
          endedReason: "edit",
          pauses: [],
          locked: false,
          buildId: build?.id ?? null,
          landmark: extra.landmark,
        },
      });
    }
    if (buildWrite) await buildWrite(tx);
  });
  return { seconds: target, coinsLost: lost, coins };
}

/**
 * Een vergeten pauze in de keer die nu loopt (28 december 2026, intake #74): een lid liet
 * tijdens de pauze van zijn pomodoro de teller lopen, en kon dat pas na het stoppen aanpassen,
 * en dan enkel aan het begin of het einde.
 *
 * De tijd tussen `from` en `to` wordt pauze, en al de rest blijft precies wat het was: dit kan
 * enkel tijd weghalen. Daarom knipt het de rij op `to` in plaats van de pauze er gewoon bij te
 * zetten; anders schoof bij een pomodoro elke ronde erna mee op. Bakstenen spelen nog niet: die
 * rekent `settleBuilds` pas bij het stoppen uit de rijen.
 */
export async function addForgottenBreak(userId: string, range: { from: Date; to: Date }, now: Date = new Date()): Promise<void> {
  await closeAbandonedSessions(userId, now);
  const open = await prisma.studySession.findFirst({
    where: { userId, endedAt: null },
    orderBy: { startedAt: "desc" },
    include: STUDY_SESSION_BUILD_INCLUDE,
  });
  if (!open) throw new StudySittingError("NOT_FOUND");
  if (awaitsAnswer(open, now)) throw new StudySittingError("AWAY");
  if (range.to.getTime() > now.getTime() + EDIT_CLOCK_MARGIN_MS) throw new StudySittingError("BAD_RANGE");

  const rows: StudySessionRow[] = open.buildId
    ? await prisma.studySession.findMany({
        where: { userId, buildId: open.buildId },
        orderBy: { startedAt: "asc" },
        include: STUDY_SESSION_BUILD_INCLUDE,
      })
    : [open];
  // Sta je nu op pauze, dan houdt de vergeten pauze op waar deze begon.
  const from = Math.max(range.from.getTime(), rows[0].startedAt.getTime());
  const to = Math.min(range.to.getTime(), now.getTime(), open.pausedAt?.getTime() ?? Infinity);
  if (from >= to) throw new StudySittingError("BAD_RANGE");

  const writes: Prisma.PrismaPromise<unknown>[] = [];
  for (const row of rows) {
    const start = row.startedAt.getTime();
    const end = row.endedAt?.getTime() ?? Infinity;
    if (start >= to) {
      // Een ronde die je zelf eindigt en die voor de knip begon, begint nu na de pauze.
      const round = Math.round((start - to) / 1000);
      if (!row.endedAt && row.manualBreaks && row.cycleOffset > round) {
        writes.push(prisma.studySession.update({ where: { id: row.id }, data: { cycleOffset: round } }));
      }
      continue;
    }
    if (end <= from) continue;

    const breakFrom = Math.max(from, start);
    const breakTo = Math.min(to, end);
    const closed: StudySessionRow = { ...row, endedAt: row.endedAt ?? now, pausedAt: null };
    // Wat ervoor kwam, met de pauze erachter. Zo sluiten de rijen nog altijd op elkaar aan.
    const before = breakFrom > start ? clipRow(closed, row.startedAt, new Date(breakFrom)) : null;
    const earlier = before ? (pausesOf(before, now) ?? []) : [];
    const length = Math.round((breakTo - breakFrom) / 1000);
    writes.push(
      prisma.studySession.update({
        where: { id: row.id },
        data: {
          endedAt: new Date(breakTo),
          pausedAt: null,
          seconds: before?.seconds ?? 0,
          pausedSeconds: (before?.pausedSeconds ?? 0) + length,
          pauses: [...earlier, [breakFrom, breakTo]],
          ...(end > to ? { endedReason: "break" } : {}),
        },
      }),
    );
    if (end <= to) continue;

    const after = clipRow(closed, new Date(to), closed.endedAt as Date);
    // Begint de pauze van nu meteen na de vergeten pauze, dan is haar marge al op.
    const pausedAt =
      row.pausedAt && row.pausedAt.getTime() <= to ? new Date(to - pauseGrace(row) * 1000) : row.pausedAt;
    writes.push(
      prisma.studySession.create({
        data: {
          userId,
          subject: row.subject,
          subjectHidden: row.subjectHidden,
          startedAt: new Date(to),
          endedAt: row.endedAt,
          pausedAt,
          pausedSeconds: after.pausedSeconds,
          pauses: (pausesOf(after, now) ?? []) as Prisma.InputJsonValue,
          lastSeenAt: row.endedAt ? row.lastSeenAt : now,
          seconds: row.endedAt ? after.seconds : null,
          endedReason: row.endedReason,
          locked: row.locked,
          buildId: row.buildId,
          landmark: row.landmark,
          focusSeconds: row.focusSeconds,
          breakSeconds: row.breakSeconds,
          manualBreaks: row.manualBreaks ?? false,
          cycleOffset: cycleOffsetAfterBreak(row, new Date(to)),
        },
      }),
    );
  }
  await prisma.$transaction(writes);
}
