import "server-only";

import { prisma } from "@vtk/db";

import { STUDY_WRAPPED_DAYS, type AppStudyWrappedReady } from "@/lib/app-api/contract";
import { startedBloks } from "@/lib/app-api/studyPeriods";
import { brusselsWallClock, brusselsWallClockMinutes, parseYMD, shiftYMD, ymdKey } from "@/lib/brussels";

/**
 * Wanneer je Blok Wrapped er is (28 december 2026). De cijfers zelf staan in
 * `studyWrapped.ts`; dit is apart en licht, want Home en het overzicht vragen het elke keer.
 *
 * Er vertrekt bewust geen melding: na je laatste examen wacht ze op Home en op Mijn Leuven.
 */

/** Hoelang een examen duurt: `StudyExam` weet enkel wanneer het begint. */
const EXAM_HOURS = 3;
/** Een examen zonder uur is tegen dan gedaan. */
const EXAM_DONE_BY = "18:00";
/** Minder dan dit in een hele blok: dan is er niets te vertellen. */
const MIN_SECONDS = 60 * 60;

export type ExamMoment = { date: string; time: string | null };

/** Het einde van een examen. */
function examEnd({ date, time }: ExamMoment): Date {
  const day = parseYMD(date)!;
  const at = brusselsWallClock(day.year, day.month, day.day, time ?? EXAM_DONE_BY);
  return time ? new Date(at.getTime() + EXAM_HOURS * 60 * 60 * 1000) : at;
}

/**
 * De nieuwste blok die voor dit lid voorbij is en nog terug te vinden: na het einde van je
 * laatste examen. Wie er geen of maar een invulde, vulde er wellicht niet alle in: dan wacht ze tot
 * het einde van de examenperiode. Wie nu aan een nieuwe blok bezig is, houdt de vorige tot haar
 * dagen om zijn.
 */
export function wrappedWindow(exams: readonly ExamMoment[], now: Date): AppStudyWrappedReady | null {
  for (const blok of startedBloks(now)) {
    const from = ymdKey(blok.from);
    const last = ymdKey(blok.to);
    const ends = exams
      .filter((exam) => parseYMD(exam.date) && exam.date >= from && exam.date <= last)
      .map((exam) => ({ date: exam.date, end: examEnd(exam) }));
    if (ends.length < 2) ends.push({ date: ymdKey(blok.examsUntil), end: brusselsWallClockMinutes(shiftYMD(blok.examsUntil, 1), 0) });
    const final = ends.reduce((best, entry) => (entry.end > best.end ? entry : best));
    if (final.end > now) continue;
    return isOver(final.end, now) ? null : { from, to: final.date, since: final.end.toISOString() };
  }
  return null;
}

const isOver = (since: Date, now: Date) => now.getTime() - since.getTime() > STUDY_WRAPPED_DAYS * 24 * 60 * 60 * 1000;

/** Wat er in `StudyProfile.wrapped` staat, zolang het nog te bekijken is. */
function keptWindow(value: unknown, now: Date): AppStudyWrappedReady | null {
  const { from, to, since } = (value ?? {}) as Partial<AppStudyWrappedReady>;
  if (!from || !to || !since) return null;
  const at = new Date(since);
  return at > now || isOver(at, now) ? null : { from, to, since };
}

/** De dagen van een Wrapped als momenten: `[gte, lt)`, zoals in de statistieken. */
export function wrappedBounds({ from, to }: Pick<AppStudyWrappedReady, "from" | "to">): { gte: Date; lt: Date } {
  return {
    gte: brusselsWallClockMinutes(parseYMD(from)!, 0),
    lt: brusselsWallClockMinutes(shiftYMD(parseYMD(to)!, 1), 0),
  };
}

/**
 * `exams`: als je ze al had. `null`: nog niet, niet meer, of er is amper gestudeerd.
 *
 * Een Wrapped die er eenmaal is, blijft zoals ze is: vul je daarna nog een examen in, verschuif je er
 * een of schrap je er een, dan zou ze anders verdwijnen en later met andere cijfers terugkomen.
 */
export async function wrappedReady(userId: string, now: Date, exams?: readonly ExamMoment[]): Promise<AppStudyWrappedReady | null> {
  const [mine, profile] = await Promise.all([
    exams ?? prisma.studyExam.findMany({ where: { userId }, select: { date: true, time: true } }),
    prisma.studyProfile.findUnique({ where: { userId }, select: { wrapped: true } }),
  ]);
  const kept = keptWindow(profile?.wrapped, now);
  const next = wrappedWindow(mine, now);
  const isNew = next !== null && (!kept || next.from > kept.from);
  const window = isNew ? next : kept;
  if (!window) return null;
  const { gte, lt } = wrappedBounds(window);
  const studied = await prisma.studySession.aggregate({ where: { userId, startedAt: { gte, lt } }, _sum: { seconds: true } });
  if ((studied._sum.seconds ?? 0) < MIN_SECONDS) return null;
  if (isNew) await prisma.studyProfile.upsert({ where: { userId }, update: { wrapped: window }, create: { userId, wrapped: window } });
  return window;
}
