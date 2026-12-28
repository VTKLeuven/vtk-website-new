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
/** Korter dan dit in een hele blok: dan is er niets te vertellen. */
const MIN_SECONDS = 5 * 60;

export type ExamMoment = { date: string; time: string | null };

/** Het einde van een examen. */
function examEnd({ date, time }: ExamMoment): Date {
  const day = parseYMD(date)!;
  const at = brusselsWallClock(day.year, day.month, day.day, time ?? EXAM_DONE_BY);
  return time ? new Date(at.getTime() + EXAM_HOURS * 60 * 60 * 1000) : at;
}

/**
 * De nieuwste blok die voor dit lid voorbij is en nog terug te vinden. Met examens: na het
 * einde van het laatste, dus wie er nog een bij invult, wacht opnieuw. Zonder: na de
 * examenperiode. Wie nu aan een nieuwe blok bezig is, houdt de vorige tot haar dagen om zijn.
 */
export function wrappedWindow(exams: readonly ExamMoment[], now: Date): AppStudyWrappedReady | null {
  for (const blok of startedBloks(now)) {
    const from = ymdKey(blok.from);
    const last = ymdKey(blok.to);
    const mine = exams.filter((exam) => parseYMD(exam.date) && exam.date >= from && exam.date <= last);
    const ends = mine.map((exam) => ({ exam, end: examEnd(exam) }));
    const final = ends.reduce<(typeof ends)[number] | null>((best, entry) => (!best || entry.end > best.end ? entry : best), null);
    const to = final?.exam.date ?? ymdKey(blok.examsUntil);
    const since = final?.end ?? brusselsWallClockMinutes(shiftYMD(blok.examsUntil, 1), 0);
    if (since > now) continue;
    if (now.getTime() - since.getTime() > STUDY_WRAPPED_DAYS * 24 * 60 * 60 * 1000) return null;
    return { from, to, since: since.toISOString() };
  }
  return null;
}

/** De dagen van een Wrapped als momenten: `[gte, lt)`, zoals in de statistieken. */
export function wrappedBounds({ from, to }: Pick<AppStudyWrappedReady, "from" | "to">): { gte: Date; lt: Date } {
  return {
    gte: brusselsWallClockMinutes(parseYMD(from)!, 0),
    lt: brusselsWallClockMinutes(shiftYMD(parseYMD(to)!, 1), 0),
  };
}

/** `exams`: als je ze al had. `null`: nog niet, niet meer, of er is niet gestudeerd. */
export async function wrappedReady(userId: string, now: Date, exams?: readonly ExamMoment[]): Promise<AppStudyWrappedReady | null> {
  const mine = exams ?? (await prisma.studyExam.findMany({ where: { userId }, select: { date: true, time: true } }));
  const window = wrappedWindow(mine, now);
  if (!window) return null;
  const { gte, lt } = wrappedBounds(window);
  const studied = await prisma.studySession.findFirst({
    where: { userId, startedAt: { gte, lt }, seconds: { gte: MIN_SECONDS } },
    select: { id: true },
  });
  return studied ? window : null;
}
