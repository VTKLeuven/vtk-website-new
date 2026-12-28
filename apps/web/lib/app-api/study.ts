import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";

import {
  STUDY_LANDMARKS,
  STUDY_MAX_SECONDS,
  currentLandmarkKey,
  STUDY_POMODOROS,
  builtMinutes,
  isSecretStudyBuilding,
  STUDY_BUILDINGS_BEFORE_2026_12_18,
  stopwatchBuilding,
  studyBuildingMinutes,
  studyLandmarkSeconds,
  type AppStudyLandmark,
  type AppStudyMode,
  type AppStudyReward,
  type AppStudyStopResult,
  type AppStudyTask,
} from "@/lib/app-api/contract";
import { lockedBuildingsOf, StudyBuildingLockedError } from "@/lib/app-api/studyLocks";
import { secretBuildingsOf } from "@/lib/app-api/studySecretBuildings";
import { buildReward, earnableSeconds } from "@/lib/app-api/studyRewards";
import { brusselsYMD, brusselsWallClockMinutes, shiftYMD, ymdKey, type YMD } from "@/lib/brussels";

/**
 * Studietijd meten: de sessie, de dag, de week en de reeks.
 *
 * **Een sessie heeft geen duur totdat ze eindigt.** Ze loopt, ze pauzeert, ze
 * loopt weer. Wat je ziet is dus altijd een berekening op dit moment, en niet een
 * veld dat ergens opgeteld wordt. Pas bij het afsluiten legt `seconds` de uitkomst
 * vast; daarna verandert er niets meer aan.
 *
 * **De teller loopt door buiten de app.** Sinds november 2026: wie begint, legt
 * zijn telefoon weg, en dat is net de bedoeling. Tot dan pauzeerde de app zodra
 * je haar verliet, en stond je na een uur studeren met een vergrendeld scherm op
 * nul. De app meldt zich nog elke minuut zolang ze open is, en dat levensteken
 * beslist nog altijd hoever een sessie mag lopen.
 *
 * **Maar een vergeten teller levert geen nacht op.** Zonder levensteken telt een
 * sessie hoogstens `STUDY_AWAY_SECONDS` door na het laatste. Wie de app
 * tussendoor even opent, schuift die grens op. Zonder die regel levert een
 * telefoon die 's avonds leegloopt de volgende ochtend acht uur studietijd op,
 * en dan is de hele ranglijst een grap.
 *
 * **Na die grens vraagt de app of je je teller vergat** (20 december 2026, intake
 * #44: "ik studeer vaak in de morgen 4u aan een stuk", en zijn stopwatch stopte
 * telkens op drie uur). Een lopende sessie (geen pauze) sluit dan niet meer
 * vanzelf, maar wacht op een antwoord (`awaitsAnswer`); tot dan telt ze tot de
 * grens, voor hem en voor zijn groep. "Nee" telt alles tot nu en de teller loopt
 * door (`countAway`), "Ja" stopt op het moment dat hij kiest. Komt er geen
 * antwoord voor er `STUDY_ASK_SECONDS` bij zou komen, dan sluit ze zoals
 * vroeger op de grens: een nacht levert dat dus nog altijd niet op. Een pauze van
 * meer dan drie uur sluit wel meteen, en laat een onafgewerkt gebouw instorten.
 *
 * **De marge van een minuut is met opzet.** Een pauze (met de knop) korter dan
 * een minuut telt niet mee als pauze; een teller die daarop hapert voelt als een
 * straf voor iets dat niemand bedoeld heeft.
 */

/**
 * Zo lang telt een sessie door zonder dat de app zich meldt: de telefoon ligt
 * weg terwijl je studeert. Daarna telt ze niet verder: een pauze sluit op dit punt
 * na het laatste levensteken, een lopende sessie wacht op de vraag of je je teller
 * vergat (`awaitsAnswer`). Voor een lopend gekozen gebouw (timer of pomodoro) dat langer
 * duurt dan dit, rekt die grens mee tot het gebouw af is plus
 * `STUDY_FINISH_GRACE_SECONDS`; een pauze blijft altijd op deze grens staan.
 */
export const STUDY_AWAY_SECONDS = 3 * 60 * 60;
/**
 * Zo lang na het voorziene einde van een gebouw blijft een lopende sessie nog
 * open zonder levensteken, zodat een gebouw van meer dan drie uur netjes af
 * raakt zonder dat je de app tussendoor moet openen.
 */
export const STUDY_FINISH_GRACE_SECONDS = 30 * 60;
/** Een pauze korter dan dit telt niet. Even iets opzoeken is geen pauze. */
export const STUDY_PAUSE_GRACE_SECONDS = 60;
/** Mee op te halen met open sessies zodat `awayLimit` de duur van het gebouw kent. */
export const STUDY_SESSION_BUILD_INCLUDE = { build: { select: { building: true, mode: true, minutes: true } } } as const;

/**
 * Vanaf wanneer enkel een sessie met de apps op slot meetelt in de ranglijsten,
 * of `null` zolang die regel niet geldt.
 *
 * **Een datum en geen schakelaar.** Wat voor die datum begon, blijft meetellen;
 * anders staat iedereen op de dag van de wissel op nul, midden in zijn blok. Zet
 * hem pas wanneer ook een iPhone kan blokkeren (Apple moet Family Controls
 * goedkeuren), want tot dan kan de helft van de leden niet voldoen.
 */
export function studyLockRequiredFrom(raw = process.env.STUDY_LOCK_REQUIRED_FROM): Date | null {
  const value = raw?.trim();
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Of deze sessie meetelt in de ranglijst van een groep. Je eigen cijfers tellen alles. */
export function countsOnBoard(session: Pick<StudySessionRow, "locked" | "startedAt">, requiredFrom: Date | null): boolean {
  return requiredFrom === null || session.locked || session.startedAt < requiredFrom;
}

/**
 * De marge op een pauze. Met de apps op slot is er geen: een pauze haalt het slot
 * eraf, en met de marge kon je telkens 59 seconden je telefoon gebruiken terwijl
 * de teller doorliep.
 */
function pauseGrace(session: StudySessionRow): number {
  return session.locked ? 0 : STUDY_PAUSE_GRACE_SECONDS;
}

/** Een pauze die meetelt, als `[van, tot]` in milliseconden. */
export type StudyPause = [number, number];

/**
 * Wanneer de pauzes van deze rij vielen (december 2026), oudste eerst, met de pauze die
 * nu loopt erbij tot `cutoffFor`. Een pauze begint na de marge en eindigt waar het lid
 * hervatte of stopte: zo is haar som exact wat `activeSeconds` aftrekt.
 *
 * `null` wanneer dat niet te weten is: een rij van voor de pauzes bewaard werden, die
 * er wel had. Zonder pauzes is een lege lijst ook voor een oude rij gewoon waar.
 */
export function pausesOf(session: StudySessionRow, now: Date): StudyPause[] | null {
  const stored = storedPauses(session);
  if (stored === null) return null;
  const open = session.endedAt ? null : pauseUntil(session, cutoffFor(session, now));
  return open ? [...stored, open] : stored;
}

function storedPauses(session: StudySessionRow): StudyPause[] | null {
  const raw = session.pauses;
  if (!Array.isArray(raw)) return session.pausedSeconds === 0 ? [] : null;
  return raw.filter(
    (entry): entry is StudyPause =>
      Array.isArray(entry) && typeof entry[0] === "number" && typeof entry[1] === "number" && entry[1] > entry[0],
  );
}

/** De pauze die nu openstaat, afgesloten op `end`; `null` als ze nog binnen de marge valt. */
function pauseUntil(session: StudySessionRow, end: Date): StudyPause | null {
  if (!session.pausedAt) return null;
  const from = session.pausedAt.getTime() + pauseGrace(session) * 1000;
  return end.getTime() > from ? [from, end.getTime()] : null;
}

/**
 * De lijst om weg te schrijven wanneer de open pauze op `end` sluit, of `undefined` als er
 * niets verandert. Een rij van voor december 2026 blijft zonder lijst: met enkel haar
 * laatste pauze erin zou ze lijken alsof dat de enige was.
 */
function closePause(session: StudySessionRow, end: Date): Prisma.InputJsonValue | undefined {
  const pause = pauseUntil(session, end);
  if (!pause) return undefined;
  if (!Array.isArray(session.pauses) && session.pausedSeconds > 0) return undefined;
  return [...(storedPauses(session) ?? []), pause];
}

/**
 * Netto maximum per sessie; het staat in het contract, want de app meldt het en rekent ermee
 * bij het aanpassen van een keer.
 */
export { STUDY_MAX_SECONDS };

/**
 * Zoveel netto tijd zonder de app kan je nog laten meetellen met "Nee, ik studeerde door"
 * (`awaitsAnswer`). Los van `STUDY_MAX_SECONDS`, zodat een langere sessie geen langere
 * vergeten nacht oplevert.
 */
export const STUDY_ASK_SECONDS = 8 * 60 * 60;

export type StudySessionRow = {
  id: string;
  userId: string;
  subject: string | null;
  subjectHidden: boolean;
  startedAt: Date;
  endedAt: Date | null;
  pausedAt: Date | null;
  pausedSeconds: number;
  /** Ontbreekt in een test; `null` bij een rij van voor december 2026. Zie `pausesOf`. */
  pauses?: Prisma.JsonValue | null;
  lastSeenAt: Date;
  seconds: number | null;
  locked: boolean;
  buildId: string | null;
  focusSeconds: number | null;
  breakSeconds: number | null;
  cycleOffset: number;
  cycleSkip: number;
  /** Een pomodoro waar je zelf pauze neemt; zie `cycles`. Ontbreekt in een test of een smalle `select`. */
  manualBreaks?: boolean;
  landmark: string | null;
  /** Waarom de rij stopte; `skip` als je de pauze van een pomodoro oversloeg. Ontbreekt in een test. */
  endedReason?: string | null;
  /** Het gekozen gebouw, nodig om lopende gebouwen langer dan drie uur niet te vroeg af te breken. */
  build?: { building: string; mode: string; minutes?: number | null } | null;
};

/** Hoelang deze sessie op `at` al liep, zonder de pauzes die het lid zelf nam. */
function activeAt(session: StudySessionRow, at: Date): number {
  const gross = (at.getTime() - session.startedAt.getTime()) / 1000;

  let paused = session.pausedSeconds;
  if (session.pausedAt && !session.endedAt) {
    const open = (at.getTime() - session.pausedAt.getTime()) / 1000;
    paused += Math.max(0, open - pauseGrace(session));
  }
  return Math.max(0, gross - paused);
}

/** Hoeveel netto studietijd deze sessie op `at` al telde. */
function focusedAt(session: StudySessionRow, at: Date): number {
  let seconds = activeAt(session, at);
  const { focusSeconds: focus, breakSeconds: rest, cycleOffset } = session;
  if (focus && rest !== null && cycles(session)) {
    seconds =
      focusedIn(cycleOffset + session.cycleSkip + seconds, focus, rest) - focusedIn(cycleOffset, focus, rest);
  }
  return Math.max(0, Math.min(STUDY_MAX_SECONDS, Math.round(seconds)));
}

/**
 * Hoeveel kloktijd (in seconden) een pomodoro vanaf cycluspositie `pos` nog nodig
 * heeft om `needed` seconden zuivere studietijd op te bouwen.
 */
function wallSecondsForFocus(needed: number, pos: number, focus: number, rest: number): number {
  if (needed <= 0) return 0;
  const cycle = focus + rest;
  let wall = 0;
  let at = ((pos % cycle) + cycle) % cycle;
  if (at >= focus) {
    wall += cycle - at;
    at = 0;
  }
  const inCurrent = focus - at;
  if (needed <= inCurrent) return wall + needed;
  wall += inCurrent + rest;
  const remaining = needed - inCurrent;
  const full = Math.floor((remaining - 1) / focus);
  return wall + full * cycle + (remaining - full * focus);
}

/**
 * Of deze sessie wacht op het antwoord op "Vergeten je timer af te zetten?": ze loopt
 * (geen pauze), de app bleef langer weg dan `awayLimit`, en wie alles laat meetellen,
 * krijgt er minder dan `STUDY_ASK_SECONDS` bij en zit nog onder `STUDY_MAX_SECONDS`. Tot
 * het antwoord telt ze tot de grens (`cutoffFor`) en sluit niemand haar; daarna sluit
 * `closeAbandonedSessions` haar zoals vroeger.
 */
export function awaitsAnswer(session: StudySessionRow, now: Date): boolean {
  if (session.endedAt || session.pausedAt || isLive(session, now)) return false;
  const all = netSeconds({ ...session, lastSeenAt: now }, now);
  return all < STUDY_MAX_SECONDS && all - focusedAt(session, session.lastSeenAt) < STUDY_ASK_SECONDS;
}

/** Of deze sessie nu loopt: open, en nog voor haar uiterste tijd zonder levensteken of pauze. */
export function isLive(session: StudySessionRow, now: Date): boolean {
  if (session.endedAt) return false;
  return now.getTime() <= awayLimit(session).getTime();
}

/**
 * Waar een sessie zonder levensteken (of met een te lange pauze) ophoudt met tellen.
 *
 * - Gepauzeerd: hoogstens `STUDY_AWAY_SECONDS` na het begin van de pauze (en nooit
 *   langer dan `STUDY_AWAY_SECONDS` na het laatste levensteken), zodat een lange pauze
 *   een onafgewerkt gebouw altijd doet instorten.
 * - Lopend aan een gekozen gebouw (timer of pomodoro): minstens `STUDY_AWAY_SECONDS`
 *   na het laatste levensteken, maar genoeg om het gebouw af te werken plus
 *   `STUDY_FINISH_GRACE_SECONDS`.
 * - Stopwatch of zonder gebouw: `STUDY_AWAY_SECONDS` na het laatste levensteken.
 */
function awayLimit(session: StudySessionRow): Date {
  if (session.pausedAt) {
    const anchor = Math.min(session.lastSeenAt.getTime(), session.pausedAt.getTime());
    return new Date(anchor + STUDY_AWAY_SECONDS * 1000);
  }
  let allowance = STUDY_AWAY_SECONDS;
  const build = session.build;
  if (build && build.mode !== "stopwatch") {
    const target = (builtMinutes(build) ?? 0) * 60;
    const needed = Math.max(0, target - focusedAt(session, session.lastSeenAt));
    if (needed > 0) {
      let wall = needed;
      if (session.focusSeconds && session.breakSeconds !== null && cycles(session)) {
        const cycle = session.focusSeconds + session.breakSeconds;
        const pos = (session.cycleOffset + session.cycleSkip + activeAt(session, session.lastSeenAt)) % cycle;
        wall = wallSecondsForFocus(needed, pos, session.focusSeconds, session.breakSeconds);
      }
      allowance = Math.max(allowance, wall + STUDY_FINISH_GRACE_SECONDS);
    }
  }
  return new Date(session.lastSeenAt.getTime() + allowance * 1000);
}

/** Hoelang deze sessie al liep, zonder de pauzes die het lid zelf nam. */
function activeSeconds(session: StudySessionRow, now: Date): number {
  return activeAt(session, cutoffFor(session, now));
}

/**
 * Waar een pomodoro nu in zijn cyclus zit: vanaf `focusSeconds` is het pauze.
 * `null` bij een timer of een stopwatch.
 *
 * **Een pauze van de pomodoro staat nergens opgeslagen.** Ze volgt uit de klok, dus
 * ze begint en eindigt ook wanneer de telefoon weg ligt en niemand iets vraagt.
 */
export function pomodoroPosition(session: StudySessionRow, now: Date): number | null {
  if (!session.focusSeconds || session.breakSeconds === null) return null;
  // Zelf pauze nemen: hoelang de lopende ronde al duurt, zonder modulo.
  if (!cycles(session)) return Math.max(0, session.cycleOffset + activeSeconds(session, now));
  const at = session.cycleOffset + session.cycleSkip + activeSeconds(session, now);
  return at % (session.focusSeconds + session.breakSeconds);
}

/**
 * Of de pomodoro van deze rij zelf pauzeert (de gewone vorm). Met `manualBreaks` (20 december
 * 2026, intake #43: "ik studeer soms iets langer door dan de 50 minuten") neem je de pauze
 * zelf met de pauzeknop, en telt de tijd zoals bij een timer. Er is dan geen cyclus.
 */
function cycles(session: StudySessionRow): boolean {
  return !session.manualBreaks;
}

/** Hoeveel er in de eerste `at` seconden van een pomodoro gewerkt is. */
function focusedIn(at: number, focus: number, rest: number): number {
  const cycle = focus + rest;
  return Math.floor(at / cycle) * focus + Math.min(at % cycle, focus);
}

/**
 * De netto seconden van een sessie op dit moment.
 *
 * Voor een afgesloten sessie is dat gewoon het vastgelegde getal. Voor een
 * lopende sessie rekenen we tot nu; voor een sessie waarvan het levensteken te
 * lang wegbleef tot `STUDY_AWAY_SECONDS` na het laatste (`cutoffFor`).
 */
export function netSeconds(session: StudySessionRow, now: Date): number {
  if (session.seconds !== null) return session.seconds;

  let seconds = activeSeconds(session, now);
  const { focusSeconds: focus, breakSeconds: rest, cycleOffset } = session;
  if (focus && rest !== null && cycles(session)) {
    seconds =
      focusedIn(cycleOffset + session.cycleSkip + seconds, focus, rest) - focusedIn(cycleOffset, focus, rest);
  }
  return Math.max(0, Math.min(STUDY_MAX_SECONDS, Math.round(seconds)));
}

/** Middernacht in Brussel van de dag waarin dit instant valt. */
export function dayStart(now: Date): Date {
  return brusselsWallClockMinutes(brusselsYMD(now), 0);
}

/** Maandag middernacht in Brussel van de week waarin dit instant valt. */
export function weekStart(now: Date): Date {
  const today = brusselsYMD(now);
  // `Date.UTC` met de kalenderdatum geeft de juiste weekdag, ongeacht tijdzone.
  const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
  const backToMonday = weekday === 0 ? 6 : weekday - 1;
  return brusselsWallClockMinutes(shiftYMD(today, -backToMonday), 0);
}

/**
 * Sluit af wat blijven openstaan is, en kapt af wat over de maximumduur ging.
 *
 * Draait bij elke aanvraag van het lid zelf. Dat is bewust geen achtergrondtaak:
 * een sessie die niemand meer opvraagt hoeft ook niet opgeruimd te zijn, en zodra
 * iemand terugkomt, gebeurt het vanzelf en op het juiste moment.
 */
export async function closeAbandonedSessions(userId: string, now: Date): Promise<SettledBuild[]> {
  const open = await prisma.studySession.findMany({
    where: { userId, endedAt: null },
    orderBy: { startedAt: "desc" },
    include: STUDY_SESSION_BUILD_INCLUDE,
  });
  if (open.length === 0) return [];

  let closed = false;
  for (const [index, session] of open.entries()) {
    const stale = !isLive(session, now);
    const seconds = netSeconds(session, now);
    const overCap = seconds >= STUDY_MAX_SECONDS;
    // Er hoort er hoogstens één open te staan. Staat er toch meer dan één (twee
    // toestellen, een aanvraag die halverwege stierf), dan blijft de nieuwste
    // staan en gaan de rest dicht.
    const duplicate = index > 0;

    // Wacht op het antwoord van het lid: niet sluiten (intake #44).
    if (!duplicate && awaitsAnswer(session, now)) continue;
    if (!stale && !overCap && !duplicate) continue;
    closed = true;

    const endedAt = duplicate ? session.lastSeenAt : cutoffFor(session, now);
    await prisma.studySession.update({
      where: { id: session.id },
      data: {
        endedAt,
        seconds,
        endedReason: overCap ? "cap" : "timeout",
        pausedAt: null,
        pauses: closePause(session, endedAt),
      },
    });
  }
  return closed ? settleBuilds(userId, now) : [];
}

// ── Gebouwen afsluiten ──────────────────────────────────────────────────────

/** Korter dan dit bewaren we niet als gebouw; de tijd zelf telt wel gewoon mee. */
export const STUDY_MIN_BUILD_SECONDS = 5 * 60;
/** De klok op het scherm en die van de server mogen zoveel verschillen. */
export const FINISH_MARGIN_SECONDS = 10;
/** Hoe ver terug we kijken om te weten of een dag de reeks verlengt. */
const STREAK_DAYS = 400;

export type SettledBuild = { id: string; reward: AppStudyReward; tasks: AppStudyTask[] };

/**
 * Elk gebouw waar geen sessie meer aan werkt, afsluiten: hoeveel tijd het kreeg, of
 * het af is, en wat het aan muntjes opleverde.
 *
 * Twee aanvragen kunnen dit tegelijk doen (stoppen, en de zaal die ververst). De
 * voorwaarde `endedAt: null` in de update bepaalt wie het doet, en enkel die schrijft
 * de muntjes bij, in dezelfde transactie.
 */
export async function settleBuilds(userId: string, now: Date): Promise<SettledBuild[]> {
  const builds = await prisma.studyBuild.findMany({
    where: { userId, endedAt: null, sessions: { none: { endedAt: null } } },
    include: { sessions: { orderBy: { startedAt: "asc" } } },
  });
  if (builds.length === 0) return [];

  const since = new Date(dayStart(now).getTime() - STREAK_DAYS * 24 * 60 * 60 * 1000);
  const [all, profile, freeDays, locked] = await Promise.all([
    prisma.studySession.findMany({ where: { userId, startedAt: { gte: since } } }),
    prisma.studyProfile.findUnique({ where: { userId }, select: { dailyGoalMinutes: true } }),
    freeDaysOf(userId),
    lockedBuildingsOf(userId).then((list) => list.map((entry) => entry.key)),
  ]);
  const goal = (profile?.dailyGoalMinutes ?? 240) * 60;
  const totals = totalsPerDay(all, now);

  const settled: SettledBuild[] = [];
  for (const build of builds) {
    const seconds = build.sessions.reduce((total, session) => total + netSeconds(session, now), 0);
    const last = build.sessions[build.sessions.length - 1];
    if (seconds < STUDY_MIN_BUILD_SECONDS || !last) {
      await prisma.studyBuild.deleteMany({ where: { id: build.id, endedAt: null } });
      continue;
    }

    const building = build.mode === "stopwatch" ? stopwatchBuilding(seconds, build.id, locked) : build.building;
    // Een timer houdt de duur van toen hij begon; een stopwatch krijgt die van wat hij haalde.
    const minutes = (build.mode === "stopwatch" ? studyBuildingMinutes(building) : builtMinutes(build)) ?? 0;
    const completed = seconds + FINISH_MARGIN_SECONDS >= minutes * 60;

    const day = ymdKey(brusselsYMD(build.startedAt));
    const dayTotal = totals.get(day) ?? 0;
    // Enkel wat dit gebouw op die dag zelf bijdroeg: wat na middernacht viel, telt voor de dag erna.
    const ownToday = totalsPerDay(build.sessions, now).get(day) ?? 0;
    const streak =
      dayTotal >= goal && dayTotal - ownToday < goal ? streakFrom(totals, goal, build.startedAt, freeDays) : 0;
    const earlier = all
      .filter((session) => session.buildId !== build.id && session.startedAt < build.startedAt)
      .filter((session) => ymdKey(brusselsYMD(session.startedAt)) === day)
      .reduce((total, session) => total + earnableSeconds(session), 0);
    const reward = buildReward({
      earnable: build.sessions.reduce((total, session) => total + earnableSeconds(session), 0),
      locked: build.sessions.reduce((total, session) => total + (session.locked ? (session.seconds ?? 0) : 0), 0),
      earlier,
      minutes,
      finished: completed && build.mode !== "stopwatch",
      streak,
    });

    const won = await prisma.$transaction(async (tx) => {
      const { count } = await tx.studyBuild.updateMany({
        where: { id: build.id, endedAt: null },
        data: { endedAt: last.endedAt ?? now, seconds, building, minutes, completed, coins: reward.total },
      });
      if (count === 0) return false;
      if (reward.total > 0) {
        await tx.studyProfile.upsert({
          where: { userId },
          update: { coins: { increment: reward.total } },
          create: { userId, coins: reward.total },
        });
      }
      return true;
    });
    if (won) settled.push({ id: build.id, reward, tasks: parseTasks(build.tasks) });
  }
  return settled;
}

/**
 * De dagen waarop dit lid zijn dagdoel niet hoeft te halen, als `yyyy-mm-dd`: de vrije
 * dagen die het kocht, en sinds december 2026 de dagen van zijn examens (`StudyExam`, de
 * kopie van zijn blokkalender). Een examendag breekt de reeks dus niet, zonder te kopen.
 */
export async function freeDaysOf(userId: string): Promise<Set<string>> {
  const [rows, exams] = await Promise.all([
    prisma.studyFreeDay.findMany({ where: { userId }, select: { date: true } }),
    prisma.studyExam.findMany({ where: { userId }, select: { date: true } }),
  ]);
  return new Set([...rows.map((row) => row.date), ...exams.map((exam) => exam.date)]);
}

/** De taken zoals ze in de databank staan; iets anders dan een lijst taken is leeg. */
export function parseTasks(value: unknown): AppStudyTask[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) =>
    entry && typeof entry.text === "string" ? [{ text: entry.text, done: entry.done === true }] : [],
  );
}

/** Taken afvinken of aanpassen, tijdens de sessie en op het scherm erna. */
export async function setStudyTasks(userId: string, buildId: string, tasks: AppStudyTask[]): Promise<void> {
  await prisma.studyBuild.updateMany({ where: { id: buildId, userId }, data: { tasks } });
}

// ── De grote bouwwerken ─────────────────────────────────────────────────────

/**
 * De grote bouwwerken (december 2026): de universiteitsbibliotheek, imec, Gasthuisberg, het kasteel, het
 * stadhuis en de Oude Markt. Je kiest er één als doel, en elke sessie telt vanaf dan mee, naast
 * het gewone gebouw van die sessie.
 *
 * Er wordt niets opgeteld en bewaard: elke sessie weet voor welk bouwwerk ze telde, en
 * de stand is de som daarvan. Zo kan geen aanvraag die twee keer aankomt er uren bij
 * doen, en houdt een bouwwerk zijn uren wanneer je tussendoor aan een ander werkt.
 *
 * Deze functie geeft de stand van alle vier; met `before` zoals ze op dat moment was.
 */
export async function landmarkStates(userId: string, now: Date, before?: Date): Promise<AppStudyLandmark[]> {
  const totals = await landmarkTotals(userId, now, before);
  return STUDY_LANDMARKS.map(({ key }) => {
    const total = totals.get(key) ?? 0;
    const target = studyLandmarkSeconds(key) ?? 0;
    return { key, seconds: Math.min(total, target), completed: total >= target };
  });
}

/** Alles wat voor elk bouwwerk telde, ook wat er boven zijn doel uit komt. */
async function landmarkTotals(userId: string, now: Date, before?: Date): Promise<Map<string, number>> {
  const where = { userId, landmark: { not: null }, ...(before ? { startedAt: { lt: before } } : {}) };
  const [ended, open] = await Promise.all([
    prisma.studySession.groupBy({ by: ["landmark"], where: { ...where, seconds: { not: null } }, _sum: { seconds: true } }),
    prisma.studySession.findMany({ where: { ...where, seconds: null }, include: STUDY_SESSION_BUILD_INCLUDE }),
  ]);
  const totals = new Map<string, number>();
  const add = (landmark: string | null, seconds: number) => {
    const key = currentLandmarkKey(landmark);
    if (key) totals.set(key, (totals.get(key) ?? 0) + seconds);
  };
  for (const row of ended) add(row.landmark, row._sum.seconds ?? 0);
  for (const session of open) add(session.landmark, netSeconds(session, now));
  return totals;
}

/**
 * Kiezen waar je naartoe studeert. Een bouwwerk dat af is, kan niet opnieuw. Loopt er
 * een sessie, dan telt die in haar geheel voor je nieuwe keuze, tenzij het vorige
 * bouwwerk er net mee af raakte. In haar geheel is ook wat er al afgesloten is van
 * hetzelfde gebouw: een ander vak of het slot knipt een sessie in stukken, en wie even
 * op een ander bouwwerk tikte om te kijken, liet er zo een paar minuten achter, met een
 * werf die nooit meer wegging (28 december 2026, intake #73).
 *
 * Raakte het vorige bouwwerk net af met deze sessie, dan telt enkel wat erboven kwam voor je
 * nieuwe keuze, en alles vanaf nu (`surplusTo`, intake #75).
 */
export async function chooseLandmark(userId: string, landmark: string | null, now: Date = new Date()): Promise<void> {
  await closeAbandonedSessions(userId, now);
  const done = (await landmarkStates(userId, now)).filter((state) => state.completed).map((state) => state.key as string);
  if (landmark !== null && done.includes(landmark)) return;
  const running = await prisma.studySession.findFirst({ where: { userId, endedAt: null }, select: { buildId: true } });
  await prisma.$transaction([
    prisma.studyProfile.upsert({ where: { userId }, update: { landmark }, create: { userId, landmark } }),
    prisma.studySession.updateMany({
      where: {
        userId,
        AND: [
          { OR: [{ endedAt: null }, ...(running?.buildId ? [{ buildId: running.buildId }] : [])] },
          { OR: [{ landmark: null }, { landmark: { notIn: done } }] },
        ],
      },
      data: { landmark },
    }),
    ...(landmark === null ? [] : await surplusTo(userId, landmark, done, now)),
  ]);
}

/**
 * Je grote bouwwerk raakte af terwijl je teller loopt, en je kiest het volgende (28 december
 * 2026, intake #75). Tot dan bleef de hele sessie bij wat al af was, en telde de rest ervan
 * nergens voor. Nu gaat wat boven het doel uitkwam mee naar `landmark`: hele rijen van achteraan,
 * en de rij waarin het af raakte geknipt op dat moment. Leeg als er niets te verhuizen valt.
 */
async function surplusTo(userId: string, landmark: string, done: string[], now: Date): Promise<Prisma.PrismaPromise<unknown>[]> {
  const open = await openSessionOf(userId);
  const finished = currentLandmarkKey(open?.landmark);
  // Wacht de sessie nog op "Vergeten je timer af te zetten?", dan weten we niet hoeveel er telt.
  if (!open || !finished || !done.includes(finished) || awaitsAnswer(open, now)) return [];
  const rows: StudySessionRow[] = open.buildId
    ? await prisma.studySession.findMany({
        where: { userId, buildId: open.buildId },
        orderBy: { startedAt: "desc" },
        include: STUDY_SESSION_BUILD_INCLUDE,
      })
    : [open];
  // Een seconde marge, zodat afronden het vorige bouwwerk nooit weer onaf maakt.
  const total = (await landmarkTotals(userId, now)).get(finished) ?? 0;
  let surplus = Math.max(0, total - (studyLandmarkSeconds(finished) ?? 0) - 1);

  const writes: Prisma.PrismaPromise<unknown>[] = [];
  for (const row of rows) {
    if (currentLandmarkKey(row.landmark) !== finished) continue;
    // De open rij gaat altijd mee, al is het maar vanaf nu.
    if (row.endedAt && surplus <= 0) break;
    const net = netSeconds(row, now);
    if (net <= surplus) {
      writes.push(prisma.studySession.update({ where: { id: row.id }, data: { landmark } }));
      surplus -= net;
      continue;
    }
    // Waar er vanaf daar nog precies `surplus` gewerkt is, van achteraan geteld.
    let left = surplus * 1000;
    let at = row.endedAt ? row.endedAt.getTime() : Math.min(now.getTime(), row.pausedAt?.getTime() ?? Infinity);
    for (const [from, to] of activeSpans(row, now).reverse()) {
      if (left <= 0) break;
      at = Math.max(from, to - left);
      left -= to - from;
    }
    const cut = new Date(Math.round(at));
    if (cut <= row.startedAt) break;
    const before = clipRow({ ...row, endedAt: row.endedAt ?? now, pausedAt: null }, row.startedAt, cut);
    writes.push(
      prisma.studySession.update({
        where: { id: row.id },
        data: {
          endedAt: cut,
          pausedAt: null,
          seconds: before.seconds ?? net,
          pausedSeconds: before.pausedSeconds,
          pauses: (pausesOf(before, now) ?? []) as Prisma.InputJsonValue,
          endedReason: "landmark",
        },
      }),
      prisma.studySession.create({ data: { ...rowFrom(row, cut, now), landmark } }),
    );
    break;
  }
  return writes;
}

/** Waar een nieuwe sessie voor telt: je keuze, zolang die niet af is. */
export async function activeLandmark(userId: string, now: Date): Promise<string | null> {
  const profile = await prisma.studyProfile.findUnique({ where: { userId }, select: { landmark: true } });
  if (!profile?.landmark) return null;
  const key = currentLandmarkKey(profile.landmark);
  const state = (await landmarkStates(userId, now)).find((entry) => entry.key === key);
  return state && !state.completed ? state.key : null;
}

/**
 * Waar een afgesloten gebouw voor telde, en hoeveel het eraan toevoegde. Raakte er een bouwwerk
 * mee af en koos je tijdens de sessie al een volgende, dan is het wat af raakte: dat vier je.
 */
export async function landmarkGain(userId: string, buildId: string, now: Date): Promise<AppStudyStopResult["landmark"]> {
  const sessions = await prisma.studySession.findMany({
    where: { userId, buildId, landmark: { not: null } },
    orderBy: { startedAt: "asc" },
  });
  const keys = sessions.map((session) => currentLandmarkKey(session.landmark));
  const states = (await landmarkStates(userId, now)).filter((entry) => keys.includes(entry.key));
  const state = states.find((entry) => entry.completed) ?? states.find((entry) => entry.key === keys.at(-1));
  if (!state) return null;
  const key = state.key;
  const added = sessions
    .filter((session) => currentLandmarkKey(session.landmark) === key)
    .reduce((total, session) => total + netSeconds(session, now), 0);
  return { ...state, added: Math.min(added, state.seconds) };
}

export type DayTotal = { key: string; seconds: number };

/** De tijd van een rij zonder de pauzes die het lid zelf nam; de pauzes van een pomodoro zitten er nog in. */
export function runSpans(session: StudySessionRow, now: Date): StudyPause[] {
  const start = session.startedAt.getTime();
  const end = cutoffFor(session, now).getTime();
  const spans: StudyPause[] = [];
  let at = start;
  for (const [from, to] of pausesOf(session, now) ?? []) {
    const pauseFrom = Math.max(at, from);
    if (pauseFrom > at) spans.push([at, Math.min(pauseFrom, end)]);
    at = Math.max(at, Math.min(to, end));
  }
  if (end > at) spans.push([at, end]);
  return spans.filter(([from, to]) => to > from);
}

/**
 * De pauzes die een pomodoro zelf nam, oudste eerst (26 december 2026, intake #68: in de
 * statistieken was een pomodoro van vier uur één groot blok). Ze staan nergens opgeslagen en
 * volgen uit de klok: na elk werkblok een pauze, geteld in de tijd dat de rij liep, dus een
 * pauze die je zelf nam schuift de cyclus mee op.
 *
 * `null` als we het niet weten: een rij waarin je een pauze oversloeg voor dat een eigen rij
 * werd (`cycleSkip`), of een oude rij waarvan je eigen pauzes niet bekend zijn. Een pauze die
 * je binnen de minuut oversloeg, telt niet als pauze.
 */
export function breaksOf(session: StudySessionRow, now: Date): StudyPause[] | null {
  const { focusSeconds: focus, breakSeconds: rest } = session;
  if (!focus || !rest || !cycles(session)) return [];
  if (session.cycleSkip > 0 || pausesOf(session, now) === null) return null;
  const cycle = (focus + rest) * 1000;
  const found: StudyPause[] = [];
  let position = (session.cycleOffset * 1000) % cycle;
  for (const [from, to] of runSpans(session, now)) {
    for (let at = from; at < to; ) {
      const resting = position >= focus * 1000;
      const next = Math.min(to, at + (resting ? cycle : focus * 1000) - position);
      if (resting) found.push([at, next]);
      position = (position + next - at) % cycle;
      at = next;
    }
  }
  const last = found.at(-1);
  const skippedFast =
    last &&
    session.endedReason === "skip" &&
    last[1] >= cutoffFor(session, now).getTime() &&
    last[1] - last[0] < STUDY_PAUSE_GRACE_SECONDS * 1000;
  return skippedFast ? found.slice(0, -1) : found;
}

/**
 * Wanneer een rij echt liep, als `[van, tot]` in milliseconden: van haar begin tot haar
 * einde, zonder haar pauzes en zonder die van de pomodoro (`breaksOf`). Weten we niet waar
 * die vielen (een rij van voor december 2026), dan zitten ze er nog in.
 */
export function activeSpans(session: StudySessionRow, now: Date): StudyPause[] {
  const breaks = breaksOf(session, now) ?? [];
  if (breaks.length === 0) return runSpans(session, now);
  return runSpans(session, now).flatMap(([start, end]) => {
    const spans: StudyPause[] = [];
    let at = start;
    for (const [from, to] of breaks) {
      if (to <= at || from >= end) continue;
      if (from > at) spans.push([at, from]);
      at = Math.max(at, to);
    }
    if (end > at) spans.push([at, end]);
    return spans;
  });
}

/**
 * Waar een pomodoro in zijn cyclus zat op `at`, als `cycleOffset` voor een rij die pas daar
 * begint. Enkel nodig als het begin van een rij verschuift; anders blijft de offset wat hij was.
 */
export function cycleOffsetAt(session: StudySessionRow, at: Date): number {
  if (!session.focusSeconds || !session.breakSeconds || !cycles(session) || session.cycleSkip > 0) return session.cycleOffset;
  return Math.round(session.cycleOffset + ranUntil(session, at)) % (session.focusSeconds + session.breakSeconds);
}

/** Hoeveel seconden deze rij tot `at` liep, zonder de pauzes die het lid zelf nam. */
function ranUntil(session: StudySessionRow, at: Date): number {
  return runSpans(session, at).reduce((total, [from, to]) => total + Math.max(0, Math.min(to, at.getTime()) - from), 0) / 1000;
}

/**
 * Wat er van een rij overblijft binnen `[from, to]`: de pauzes daarbinnen tellen niet. Weten
 * we niet waar haar pauzes vielen (een rij van voor december 2026), dan valt er naar
 * verhouding pauze af.
 */
export function clipRow(row: StudySessionRow, from: Date, to: Date): StudySessionRow {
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
 * Het stuk van een rij vanaf `at`, als nieuwe rij aan hetzelfde gebouw; loopt de rij nog, dan
 * loopt deze verder. Ze houdt de ronde van een pomodoro. Het stuk ervoor is `clipRow`.
 */
export function rowFrom(row: StudySessionRow, at: Date, now: Date): Prisma.StudySessionUncheckedCreateInput {
  const after = clipRow({ ...row, endedAt: row.endedAt ?? now, pausedAt: null }, at, row.endedAt ?? now);
  return {
    userId: row.userId,
    subject: row.subject,
    subjectHidden: row.subjectHidden,
    startedAt: at,
    endedAt: row.endedAt,
    // Begint de pauze van nu waar we knippen, dan is haar marge al op.
    pausedAt: row.pausedAt && row.pausedAt <= at ? new Date(at.getTime() - pauseGrace(row) * 1000) : row.pausedAt,
    pausedSeconds: after.pausedSeconds,
    pauses: (pausesOf(after, now) ?? []) as Prisma.InputJsonValue,
    lastSeenAt: row.lastSeenAt > at ? row.lastSeenAt : at,
    seconds: row.endedAt ? after.seconds : null,
    endedReason: row.endedReason,
    locked: row.locked,
    buildId: row.buildId,
    landmark: row.landmark,
    focusSeconds: row.focusSeconds,
    breakSeconds: row.breakSeconds,
    manualBreaks: row.manualBreaks ?? false,
    cycleOffset: cycles(row) ? cycleOffsetAt(row, at) : Math.round(row.cycleOffset + ranUntil(row, at)),
  };
}

/**
 * De `cycleOffset` van een rij die begint op `at`, waar een vergeten pauze eindigde. Een
 * pomodoro die zelf pauzeert, houdt zijn ritme: de rondes erna vielen toen ze vielen. Wie zelf
 * pauze neemt, begint na elke pauze een nieuwe ronde, dus ook na deze; hervatte die later nog
 * eens, dan blijft dat het begin van de ronde (negatief, zie `updateStudySession`).
 */
export function cycleOffsetAfterBreak(session: StudySessionRow, at: Date): number {
  if (cycles(session)) return cycleOffsetAt(session, at);
  return Math.min(0, Math.round(session.cycleOffset + ranUntil(session, at)));
}

/**
 * Hoeveel van de netto tijd van een rij binnen `[from, to)` valt (15 december 2026). De
 * netto tijd ligt gelijk uitgesmeerd over de tijd dat de rij liep, buiten haar pauzes,
 * zoals `secondsPerHour`. Een rij die helemaal binnen valt, telt precies.
 */
export function secondsWithin(session: StudySessionRow, from: Date, to: Date, now: Date): number {
  const start = session.startedAt.getTime();
  const end = cutoffFor(session, now).getTime();
  if (start >= from.getTime() && end <= to.getTime()) return start < to.getTime() ? netSeconds(session, now) : 0;
  if (end <= from.getTime() || start >= to.getTime()) return 0;
  const spans = activeSpans(session, now);
  const length = spans.reduce((total, [a, b]) => total + (b - a), 0);
  if (length <= 0) return start >= from.getTime() && start < to.getTime() ? netSeconds(session, now) : 0;
  const inside = spans.reduce(
    (total, [a, b]) => total + Math.max(0, Math.min(b, to.getTime()) - Math.max(a, from.getTime())),
    0,
  );
  return Math.round((netSeconds(session, now) * inside) / length);
}

/** De netto seconden van een rij per Brusselse kalenderdag; samen precies `netSeconds`. */
export function secondsPerDay(session: StudySessionRow, now: Date): Map<string, number> {
  const net = netSeconds(session, now);
  const startDay = brusselsYMD(session.startedAt);
  const days = new Map<string, number>();
  const spans = activeSpans(session, now);
  const length = spans.reduce((total, [a, b]) => total + (b - a), 0);
  const nextMidnight = brusselsWallClockMinutes(shiftYMD(startDay, 1), 0).getTime();
  if (net <= 0 || length <= 0 || cutoffFor(session, now).getTime() <= nextMidnight) {
    if (net > 0) days.set(ymdKey(startDay), net);
    return days;
  }
  const ms = new Map<string, number>();
  for (const [a, b] of spans) {
    for (let at = a; at < b; ) {
      const day = brusselsYMD(new Date(at));
      const next = Math.min(b, brusselsWallClockMinutes(shiftYMD(day, 1), 0).getTime());
      const key = ymdKey(day);
      ms.set(key, (ms.get(key) ?? 0) + (next - at));
      at = next;
    }
  }
  // Afronden per dag, en wat daarbij verloren gaat op de laatste dag zetten.
  let given = 0;
  const keys = [...ms.keys()];
  keys.forEach((key, index) => {
    const seconds = index === keys.length - 1 ? net - given : Math.round((net * (ms.get(key) ?? 0)) / length);
    given += seconds;
    if (seconds > 0) days.set(key, seconds);
  });
  return days;
}

/**
 * Het stuk van een rij binnen `[from, to)` (15 december 2026), als rij met haar netto tijd
 * daarbinnen vastgelegd in `seconds`; `null` als er niets binnen valt. Loopt de rij nog en
 * valt enkel haar begin ervoor, dan blijft ze open: wie nu bezig is, blijft bezig.
 */
export function clipSession(session: StudySessionRow, from: Date, to: Date, now: Date): StudySessionRow | null {
  const start = session.startedAt.getTime();
  const end = cutoffFor(session, now).getTime();
  if (start >= from.getTime() && end <= to.getTime()) return start < to.getTime() ? session : null;
  if (end <= from.getTime() || start >= to.getTime()) return null;
  const seconds = secondsWithin(session, from, to, now);
  const clipFrom = Math.max(start, from.getTime());
  const clipTo = Math.min(end, to.getTime());
  const stillOpen = !session.endedAt && end <= to.getTime();
  const known = stillOpen ? storedPauses(session) : pausesOf(session, now);
  const inside = known
    ?.map(([a, b]): StudyPause => [Math.max(a, clipFrom), Math.min(b, clipTo)])
    .filter(([a, b]) => b > a);
  const paused = inside
    ? Math.round(inside.reduce((total, [a, b]) => total + (b - a), 0) / 1000)
    : end > start
      ? Math.round((session.pausedSeconds * (clipTo - clipFrom)) / (end - start))
      : 0;
  return {
    ...session,
    startedAt: new Date(clipFrom),
    endedAt: stillOpen ? null : new Date(clipTo),
    pausedAt: stillOpen ? session.pausedAt : null,
    lastSeenAt: stillOpen ? session.lastSeenAt : new Date(clipTo),
    seconds,
    cycleOffset: clipFrom > start ? cycleOffsetAt(session, new Date(clipFrom)) : session.cycleOffset,
    pausedSeconds: paused,
    pauses: inside ?? null,
  };
}

/**
 * De rijen die in `[from, to)` liepen, ook wie ervoor begon: voor een `where` van Prisma
 * samen met `userId`. Een sessie van voor middernacht die erna doorliep, hoort er ook bij.
 */
export function overlapping(from: Date, to: Date): Prisma.StudySessionWhereInput {
  return {
    AND: [{ startedAt: { lt: to } }, { OR: [{ startedAt: { gte: from } }, { endedAt: null }, { endedAt: { gt: from } }] }],
  };
}

/**
 * Totalen per Brusselse kalenderdag, over de sessies die je meegeeft.
 *
 * **Een sessie telt op de dag waarin ze liep** (15 december 2026). Tot dan hoorde ze bij de
 * dag waarop ze begon, zodat een avond niet als twee halve dagen telde. Maar zo stond wie
 * om 23:50 begon en tot drie uur doorging de hele nacht op nul in de ranglijst van
 * vandaag, tot hij pauzeerde en een nieuwe rij begon, en vroeg iedereen zich af waar zijn
 * tijd bleef. Tijd na middernacht telt nu voor de nieuwe dag.
 */
export function totalsPerDay(sessions: StudySessionRow[], now: Date): Map<string, number> {
  const totals = new Map<string, number>();
  for (const session of sessions) {
    for (const [key, seconds] of secondsPerDay(session, now)) totals.set(key, (totals.get(key) ?? 0) + seconds);
  }
  return totals;
}

/**
 * Dagen op rij waarop het dagdoel gehaald werd.
 *
 * Vandaag telt enkel mee wanneer het doel al gehaald is; is dat nog niet zo, dan
 * loopt de reeks vanaf gisteren door. Anders zou je reeks elke ochtend op nul
 * springen en 's avonds terug op tien, en dat is geen reeks maar een sirene.
 *
 * Een vrije dag (`StudyFreeDay`) breekt de reeks niet, en telt er ook niet in mee
 * tenzij je je doel toch haalde.
 */
export function streakFrom(
  totals: Map<string, number>,
  goalSeconds: number,
  now: Date,
  freeDays: ReadonlySet<string> = new Set(),
): number {
  if (goalSeconds <= 0) return 0;

  let day: YMD = brusselsYMD(now);
  if ((totals.get(ymdKey(day)) ?? 0) < goalSeconds) day = shiftYMD(day, -1);

  let streak = 0;
  // Een jaar is ruim genoeg; niemand studeert 365 dagen op rij, en zo eindigt de
  // lus ook wanneer er iets geks in de gegevens staat.
  for (let guard = 0; guard < 366; guard += 1) {
    const met = (totals.get(ymdKey(day)) ?? 0) >= goalSeconds;
    if (!met && !freeDays.has(ymdKey(day))) break;
    if (met) streak += 1;
    day = shiftYMD(day, -1);
  }
  return streak;
}

/**
 * Tot waar deze sessie meetelt: haar eindtijd, nu, of de grens na het laatste
 * levensteken.
 *
 * Eén plek, want `netSeconds` en het afsluiten moeten exact hetzelfde moment
 * gebruiken. Liepen ze uiteen, dan zou de stand op het scherm een andere zijn dan
 * die in de databank belandt, en dat is precies het soort verschil dat niemand
 * ooit terugvindt.
 */
export function cutoffFor(session: StudySessionRow, now: Date): Date {
  return session.endedAt ?? (isLive(session, now) ? now : awayLimit(session));
}

/**
 * Wanneer deze sessie vanzelf dichtgaat als de app niets meer laat horen: de
 * grens na het laatste levensteken, of het maximum als dat eerder valt. De app
 * haalt op dat moment ook het slot van de andere apps.
 */
export function closesAt(session: StudySessionRow, now: Date): Date {
  const cap = now.getTime() + (STUDY_MAX_SECONDS - netSeconds(session, now)) * 1000;
  const limit = awayLimit(session).getTime();
  return new Date(session.pausedAt ? limit : Math.min(limit, cap));
}

/**
 * Waar een sessie geknipt wordt wanneer het slot wegviel. De app zegt wanneer dat
 * was, maar nooit vroeger dan het laatste levensteken (toen stond het er nog) en
 * nooit in de toekomst.
 */
export function lockChangePoint(session: StudySessionRow, reported: Date | null, now: Date): Date {
  if (!reported || Number.isNaN(reported.getTime())) return now;
  return new Date(Math.min(now.getTime(), Math.max(session.lastSeenAt.getTime(), reported.getTime())));
}

/**
 * Het slot ging aan of viel weg, je wisselde van vak, of je sloeg de pauze van een
 * pomodoro over (`skip`, 26 december 2026: dan begint de nieuwe rij met een vers werkblok, en
 * weten we van elke pauze hoelang ze duurde). Deze sessie stopt hier en loopt verder in een nieuwe rij aan hetzelfde gebouw. Zo is een rij altijd helemaal
 * met of helemaal zonder slot en over één vak, en blijft het rekenwerk hierboven voor
 * allebei hetzelfde. `chainSessions` maakt er voor de cijfers weer één keer studeren van.
 */
async function splitSession(
  session: StudySessionRow,
  at: Date,
  reason: "lock" | "subject" | "skip",
  change: { locked?: boolean; subject?: string | null; subjectHidden?: boolean },
): Promise<StudySessionRow> {
  const position = reason === "skip" ? 0 : pomodoroPosition(session, at);
  const locked = change.locked ?? session.locked;
  // Loopt er een pauze, dan krijgt de nieuwe rij enkel wat er van de marge nog over was.
  // Met een pauze die opnieuw begon, telde er bij elke knip een minuut bij (intake #68).
  const grace = pauseGrace({ ...session, locked });
  const left = session.pausedAt
    ? Math.min(grace, Math.max(0, pauseGrace(session) - (at.getTime() - session.pausedAt.getTime()) / 1000))
    : 0;
  const [, next] = await prisma.$transaction([
    prisma.studySession.update({
      where: { id: session.id },
      data: {
        endedAt: at,
        seconds: netSeconds(session, at),
        endedReason: reason,
        pausedAt: null,
        pauses: closePause(session, at),
      },
    }),
    prisma.studySession.create({
      data: {
        userId: session.userId,
        subject: change.subject === undefined ? session.subject : change.subject,
        subjectHidden: change.subjectHidden ?? session.subjectHidden,
        startedAt: at,
        lastSeenAt: at,
        pausedAt: session.pausedAt ? new Date(at.getTime() - (grace - left) * 1000) : null,
        pauses: [],
        locked,
        buildId: session.buildId,
        landmark: session.landmark,
        focusSeconds: session.focusSeconds,
        breakSeconds: session.breakSeconds,
        manualBreaks: session.manualBreaks ?? false,
        cycleOffset: position === null ? 0 : Math.round(position),
      },
    }),
  ]);
  return { ...next, build: session.build };
}

/** Pas je je vak aan na zoveel seconden, dan telt de tijd ervoor nog bij het vorige. */
export const STUDY_SUBJECT_SPLIT_SECONDS = 60;

/**
 * Wanneer een actie echt gebeurde die de app zonder netwerk deed en later doorstuurt
 * (december 2026): pauzeren, hervatten of stoppen in een bib zonder bereik. De app zegt
 * wanneer, maar nooit vroeger dan het laatste levensteken (toen liep het nog zoals de
 * server het kende) en nooit in de toekomst, zoals `lockChangePoint`.
 *
 * Dat maakt de app niet soepeler dan de server: zonder bericht telt de sessie gewoon
 * door, dus een moment binnen die grenzen levert nooit meer tijd op dan niets doen.
 */
export async function actionMoment(userId: string, at: string | null | undefined, now: Date): Promise<Date> {
  const reported = at ? new Date(at) : null;
  if (!reported || Number.isNaN(reported.getTime())) return now;
  const open = await openSessionOf(userId);
  if (!open) return now;
  return new Date(Math.min(now.getTime(), Math.max(open.lastSeenAt.getTime(), reported.getTime())));
}

/**
 * Of een later doorgestuurde actie nog over de open sessie gaat. De app geeft het gebouw
 * mee; begon je intussen op een ander toestel aan een ander, dan stopt of pauzeert een
 * oude stap dat niet. Zonder gebouw (een gewone aanvraag) altijd.
 */
export async function actionApplies(userId: string, build: string | null | undefined): Promise<boolean> {
  if (!build) return true;
  const open = await openSessionOf(userId);
  return open?.buildId === build;
}

/** De open sessie van dit lid, of `null`. */
export async function openSessionOf(userId: string): Promise<StudySessionRow | null> {
  return prisma.studySession.findFirst({
    where: { userId, endedAt: null },
    orderBy: { startedAt: "desc" },
    include: STUDY_SESSION_BUILD_INCLUDE,
  });
}

/** Wat er nu gebouwd wordt: het gebouw van de open sessie met al haar rijen. */
export async function activeBuild(session: StudySessionRow, now: Date) {
  if (!session.buildId) return null;
  const build = await prisma.studyBuild.findUnique({
    where: { id: session.buildId },
    include: { sessions: true },
  });
  if (!build) return null;

  const seconds = build.sessions.reduce((total, row) => total + netSeconds({ ...row, build }, now), 0);
  const mode = build.mode as AppStudyMode;
  const position = pomodoroPosition(session, now);
  const locked = mode === "stopwatch" ? (await lockedBuildingsOf(session.userId)).map((entry) => entry.key) : [];
  return {
    id: build.id,
    mode,
    building: mode === "stopwatch" ? stopwatchBuilding(seconds, build.id, locked) : build.building,
    startedAt: build.startedAt.toISOString(),
    seconds,
    targetSeconds: mode === "stopwatch" ? null : (builtMinutes(build) ?? 0) * 60,
    tasks: parseTasks(build.tasks),
    pomodoro:
      position === null
        ? null
        : {
            focusSeconds: session.focusSeconds ?? 0,
            restSeconds: session.breakSeconds ?? 0,
            position: Math.round(position),
            manual: session.manualBreaks ?? false,
          },
  };
}

type AllowedAppsInput = { locked?: boolean; allowedApps?: string[]; allowedAppCount?: number };

/**
 * Welke apps open bleven toen het slot aanging, zodat groepsgenoten het zien (december
 * 2026). Enkel wanneer het slot echt aanging; een oudere app stuurt niets, en dan blijft
 * staan wat er stond.
 */
async function rememberAllowedApps(userId: string, input: AllowedAppsInput): Promise<void> {
  if (!input.locked || input.allowedAppCount === undefined) return;
  const names = [...new Set(input.allowedApps ?? [])].slice(0, 40);
  const data = { allowedApps: names, allowedAppCount: Math.max(input.allowedAppCount, names.length) };
  await prisma.studyProfile.upsert({ where: { userId }, update: data, create: { userId, ...data } });
}

/**
 * Hoelang een nieuw gebouw duurt: wat de app erbij toonde.
 *
 * Een app van voor 18 december 2026 kent enkel de oude duur (`STUDY_BUILDINGS_BEFORE_2026_12_18`)
 * en zegt niet welke ze toont: zo'n toestel heeft een oudere store-build, of haalde de update
 * nog niet op. Met de duur van nu liep haar timer een derde langer dan wat er stond (intake #38).
 * Een nieuwere app stuurt `minutes` mee; dat geldt enkel als het een duur is die het gebouw had.
 * Burgieclan stuurt geen app-kop en kent de nieuwe duur al.
 */
export function studyStartMinutes(building: string, shown: number | undefined, fromApp: boolean): number | null {
  const current = studyBuildingMinutes(building);
  const before = STUDY_BUILDINGS_BEFORE_2026_12_18[building];
  if (shown !== undefined) return before !== undefined && shown === before ? before : current;
  return fromApp ? (before ?? current) : current;
}

/**
 * Gaan zitten.
 *
 * Loopt er al een sessie, dan gebeurt er niets en krijg je die terug. Twee keer
 * op de knop drukken hoort geen tweede sessie te maken, en al helemaal niet je
 * eerste kwijt te spelen.
 */
export async function startStudySession(
  userId: string,
  input: {
    subject?: string;
    subjectHidden?: boolean;
    locked?: boolean;
    mode?: AppStudyMode;
    building?: string;
    pomodoro?: number;
    /** Bij een pomodoro: de pauze zelf nemen (intake #43). */
    manualBreaks?: boolean;
    tasks?: AppStudyTask[];
    /** De duur die de app bij het gebouw toonde (sinds 18 december 2026). */
    minutes?: number;
    /** De aanvraag kwam van de app (`isAppRequest`), niet van Burgieclan. */
    fromApp?: boolean;
  } & AllowedAppsInput,
  now: Date = new Date(),
): Promise<{ session: StudySessionRow; started: boolean }> {
  await closeAbandonedSessions(userId, now);
  await rememberAllowedApps(userId, input);

  const existing = await openSessionOf(userId);
  if (existing) return { session: existing, started: false };

  const subject = input.subject?.trim();
  if (subject) await rememberSubject(userId, subject);
  // Zonder gekozen gebouw is het een stopwatch: zo werkt een oudere app, en Burgieclan.
  const mode: AppStudyMode = input.building ? (input.mode ?? "stopwatch") : "stopwatch";
  // Een gebouw dat het bestuur vergrendelde, bouw je pas na het ontgrendelen.
  if (mode !== "stopwatch" && (await lockedBuildingsOf(userId)).some((entry) => entry.key === input.building)) {
    throw new StudyBuildingLockedError();
  }
  // Een verborgen gebouw is dicht voor wie het niet mag zien.
  if (mode !== "stopwatch" && isSecretStudyBuilding(input.building) && !(await secretBuildingsOf(userId)).includes(input.building as string)) {
    throw new StudyBuildingLockedError();
  }
  const pomodoro = mode === "pomodoro" ? STUDY_POMODOROS[input.pomodoro ?? 0] : undefined;
  const build = await prisma.studyBuild.create({
    data: {
      userId,
      building: mode === "stopwatch" ? stopwatchBuilding(0, "") : (input.building as string),
      mode,
      // Bewaard, zodat een latere wijziging van `STUDY_BUILDINGS` dit gebouw niet raakt.
      minutes: mode === "stopwatch" ? null : studyStartMinutes(input.building as string, input.minutes, input.fromApp ?? false),
      startedAt: now,
      tasks: input.tasks ?? [],
      sessions: {
        create: {
          userId,
          subject: subject ? subject : null,
          subjectHidden: input.subjectHidden ?? false,
          startedAt: now,
          lastSeenAt: now,
          pauses: [],
          locked: input.locked ?? false,
          landmark: await activeLandmark(userId, now),
          focusSeconds: pomodoro ? pomodoro.focus * 60 : null,
          breakSeconds: pomodoro ? pomodoro.rest * 60 : null,
          manualBreaks: pomodoro ? (input.manualBreaks ?? false) : false,
        },
      },
    },
    include: { sessions: true },
  });

  return { session: build.sessions[0], started: true };
}

/**
 * Pauzeren, hervatten, of enkel laten weten dat het scherm nog openstaat.
 *
 * Het hervatten is de enige plek waar de marge van een minuut toegepast wordt, en
 * ze staat hier in exact dezelfde vorm als in `netSeconds`. Zou de ene rekenen met
 * marge en de andere zonder, dan verspringt je teller op het moment dat je
 * terugkomt.
 */
export async function updateStudySession(
  userId: string,
  input: {
    /**
     * `skipBreak`: de pauze van een pomodoro overslaan en meteen weer beginnen.
     * `countAway`: "Nee, ik studeerde door" op een sessie die `awaitsAnswer`; de tijd sinds
     * het laatste levensteken telt tot nu (of `at`), en de teller loopt verder.
     */
    action: "pause" | "resume" | "heartbeat" | "skipBreak" | "countAway";
    subject?: string;
    subjectHidden?: boolean;
    /** Enkel van het toestel dat het slot beheert; een ander toestel zwijgt erover. */
    locked?: boolean;
    lockLostAt?: string;
  } & AllowedAppsInput,
  now: Date = new Date(),
): Promise<void> {
  await closeAbandonedSessions(userId, now);
  await rememberAllowedApps(userId, input);

  let session = await openSessionOf(userId);
  if (!session) return;

  // Na drie uur zonder de app beslist enkel het antwoord op de vraag (intake #44). Een
  // levensteken of een pauze telt de tijd ertussen niet stilzwijgend mee.
  const seenBefore = session.lastSeenAt;
  if (awaitsAnswer(session, now)) {
    if (input.action !== "countAway") return;
    session = { ...session, lastSeenAt: now };
    await prisma.studySession.update({ where: { id: session.id }, data: { lastSeenAt: now } });
  }

  if (input.locked !== undefined && input.locked !== session.locked) {
    const reported = !input.locked && input.lockLostAt ? new Date(input.lockLostAt) : null;
    // Het slot viel weg op het moment dat de app meldt, ook als dat in de tijd zonder de app lag.
    const point = lockChangePoint({ ...session, lastSeenAt: seenBefore }, reported, now);
    session = await splitSession(session, point, "lock", { locked: input.locked });
  }

  const subject = input.subject?.trim();
  const text: { subject?: string | null; subjectHidden?: boolean } = {
    ...(input.subject === undefined ? {} : { subject: subject ? subject : null }),
    ...(input.subjectHidden === undefined ? {} : { subjectHidden: input.subjectHidden }),
  };

  // Van vak wisselen zonder te stoppen (december 2026): wat je tot nu deed, blijft bij
  // het vorige vak, en het gebouw bouwt gewoon verder. Wie het in de eerste minuut nog
  // aanpast, verbetert enkel zijn keuze; daar hoort geen rij van een paar seconden bij.
  if (text.subject !== undefined && (text.subject ?? "") !== (session.subject?.trim() ?? "")) {
    if (text.subject) await rememberSubject(userId, text.subject);
    if (netSeconds(session, now) >= STUDY_SUBJECT_SPLIT_SECONDS) {
      session = await splitSession(session, now, "subject", text);
    }
  }

  if (input.action === "pause") {
    await prisma.studySession.update({
      where: { id: session.id },
      data: { ...text, lastSeenAt: now, pausedAt: session.pausedAt ?? now },
    });
    return;
  }

  if (input.action === "resume") {
    if (!session.pausedAt) {
      await prisma.studySession.update({
        where: { id: session.id },
        data: { ...text, lastSeenAt: now },
      });
      return;
    }
    const paused = (now.getTime() - session.pausedAt.getTime()) / 1000;
    const pausedSeconds = session.pausedSeconds + Math.max(0, Math.round(paused - pauseGrace(session)));
    // Wie zelf pauze neemt, begint na het hervatten een nieuwe ronde: de positie is dan 0.
    const round =
      session.focusSeconds && !cycles(session)
        ? { cycleOffset: -Math.round(Math.max(0, (now.getTime() - session.startedAt.getTime()) / 1000 - pausedSeconds)) }
        : {};
    await prisma.studySession.update({
      where: { id: session.id },
      data: {
        ...text,
        lastSeenAt: now,
        pausedAt: null,
        pausedSeconds,
        pauses: closePause(session, now),
        ...round,
      },
    });
    return;
  }

  // Wie zelf pauze neemt, heeft geen pauze om over te slaan.
  const position = input.action === "skipBreak" && cycles(session) ? pomodoroPosition(session, now) : null;
  const focus = session.focusSeconds ?? 0;
  // Overslaan knipt de rij: de pauze stopt hier en de volgende rij begint met een werkblok.
  if (position !== null && position >= focus) session = await splitSession(session, now, "skip", {});
  await prisma.studySession.update({ where: { id: session.id }, data: { ...text, lastSeenAt: now } });
}

/**
 * Opstaan.
 *
 * `lastSeenAt` wordt hier met opzet **niet** bijgewerkt voor het rekenen. Wie zijn
 * app vijf uur geleden wegklikte en nu op stoppen drukt, krijgt er drie
 * (`STUDY_AWAY_SECONDS`) en niet vijf. Wie zegt dat hij doorstudeerde, stuurt eerst
 * `countAway` met het moment van zijn keuze (intake #44), en stopt dan daar.
 */
export async function stopStudySession(
  userId: string,
  now: Date = new Date(),
): Promise<{ seconds: number; subject: string | null; settled: SettledBuild | null } | null> {
  const closed = await closeAbandonedSessions(userId, now);

  const session = await openSessionOf(userId);
  // De server was je voor (de app bleef te lang weg); wat je bouwde, krijg je nog te zien.
  if (!session) return closed[0] ? { seconds: 0, subject: null, settled: closed[0] } : null;

  const seconds = netSeconds(session, now);
  const endedAt = cutoffFor(session, now);
  // Stoppen zonder antwoord op de vraag (een oudere app): op de grens, zoals vroeger.
  const away = awaitsAnswer(session, now);
  await prisma.studySession.update({
    where: { id: session.id },
    data: {
      endedAt,
      seconds,
      endedReason: seconds >= STUDY_MAX_SECONDS ? "cap" : away ? "timeout" : "user",
      pausedAt: null,
      pauses: closePause(session, endedAt),
    },
  });

  const settled = await settleBuilds(userId, now);
  const total = session.buildId
    ? (await prisma.studyBuild.findUnique({ where: { id: session.buildId }, select: { seconds: true } }))?.seconds
    : null;
  return {
    seconds: total ?? seconds,
    subject: session.subject,
    settled: settled.find((build) => build.id === session.buildId) ?? null,
  };
}

/** Zoveel vakken mag de lijst onder "Waaraan werk je?" hebben. */
export const STUDY_MAX_SUBJECTS = 20;

/**
 * Een lijst vakken opgekuist: ingekort, zonder lege en zonder dubbele (los van
 * hoofdletters, de eerste wint), en niet langer dan het maximum.
 */
export function cleanSubjects(subjects: readonly string[]): string[] {
  const kept: string[] = [];
  for (const raw of subjects) {
    const subject = raw.trim().replace(/\s+/g, " ").slice(0, 60);
    if (!subject) continue;
    if (kept.some((other) => other.toLowerCase() === subject.toLowerCase())) continue;
    kept.push(subject);
    if (kept.length >= STUDY_MAX_SUBJECTS) break;
  }
  return kept;
}

/**
 * De vakken onder "Waaraan werk je?" bewaren, zoals het lid ze in de app beheert.
 * Vanaf dan is dat de lijst, en niet langer wat er in de laatste sessies stond.
 */
export async function setStudySubjects(userId: string, subjects: readonly string[], now = new Date()): Promise<void> {
  const clean = cleanSubjects(subjects);
  await prisma.studyProfile.upsert({
    where: { userId },
    update: { subjects: clean, subjectsSetAt: now },
    create: { userId, subjects: clean, subjectsSetAt: now },
  });
}

/**
 * Een nieuw ingetikt vak komt vooraan in een lijst die het lid zelf beheert; wie
 * nooit iets beheerde, krijgt het toch al te zien via zijn laatste sessies.
 */
async function rememberSubject(userId: string, subject: string): Promise<void> {
  const profile = await prisma.studyProfile.findUnique({ where: { userId } });
  if (!profile?.subjectsSetAt) return;
  if (profile.subjects.some((other) => other.toLowerCase() === subject.toLowerCase())) return;
  await prisma.studyProfile.update({
    where: { userId },
    data: { subjects: cleanSubjects([subject, ...profile.subjects]) },
  });
}

/** Het dagdoel en het weekdoel van dit lid, in minuten; wat ontbreekt, blijft staan. */
export async function setStudyGoals(
  userId: string,
  goals: { dailyGoalMinutes?: number; weeklyGoalMinutes?: number | null },
): Promise<void> {
  await prisma.studyProfile.upsert({ where: { userId }, update: goals, create: { userId, ...goals } });
}
