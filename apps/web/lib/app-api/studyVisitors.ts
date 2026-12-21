import "server-only";

import { prisma } from "@vtk/db";

import {
  STUDY_VISITOR_COINS,
  STUDY_VISITORS,
  STUDY_VISITORS_PER_DAY,
  type AppStudyCity,
  type AppStudyCollection,
  type AppStudyVisitorErrorCode,
  type AppStudyVisitorFind,
  type AppStudyVisitorKey,
} from "@/lib/app-api/contract";
import { brusselsYMD, ymdKey } from "@/lib/brussels";

/**
 * De easter eggs van het eiland (december 2026): een paar bekende gezichten per dag.
 * Welke, volgt uit het lid en de datum, dus er valt niets bij te verdienen door het
 * scherm opnieuw te openen. Na zeven dagen liep iedereen een keer langs.
 */

export class StudyVisitorError extends Error {
  constructor(readonly code: AppStudyVisitorErrorCode) {
    super(code);
    this.name = "StudyVisitorError";
  }
}

export function visitorsOn(userId: string, date: string): AppStudyVisitorKey[] {
  const day = Math.round(Date.parse(`${date}T12:00:00Z`) / 864e5);
  // Ieder begint ergens anders in de rij, zodat niet heel de groep dezelfde ziet.
  const shift = [...userId].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return Array.from(
    { length: STUDY_VISITORS_PER_DAY },
    (_, index) => STUDY_VISITORS[(shift + day * STUDY_VISITORS_PER_DAY + index) % STUDY_VISITORS.length],
  );
}

export async function visitorsToday(userId: string, now: Date): Promise<AppStudyCity["visitors"]> {
  const date = ymdKey(brusselsYMD(now));
  const found = await prisma.studyVisitorFind.findMany({ where: { userId, date }, select: { key: true } });
  return visitorsOn(userId, date).map((key) => ({ key, found: found.some((row) => row.key === key) }));
}

export async function foundVisitors(userId: string): Promise<AppStudyCollection["visitors"]> {
  const rows = await prisma.studyVisitorFind.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  return STUDY_VISITORS.map((key) => {
    const mine = rows.filter((row) => row.key === key);
    return { key, count: mine.length, firstAt: mine[0]?.createdAt.toISOString() ?? null };
  });
}

/** Iemand aantikken. Twee keer tikken betaalt één keer. */
export async function findVisitor(userId: string, key: AppStudyVisitorKey, now: Date = new Date()): Promise<AppStudyVisitorFind> {
  const date = ymdKey(brusselsYMD(now));
  if (!visitorsOn(userId, date).includes(key)) throw new StudyVisitorError("NOT_HERE");
  return prisma.$transaction(async (tx) => {
    const first = (await tx.studyVisitorFind.count({ where: { userId, key, date: { not: date } } })) === 0;
    const coins = first ? STUDY_VISITOR_COINS.first : STUDY_VISITOR_COINS.again;
    // De unieke sleutel beslist wie er betaalt, ook bij twee tikken tegelijk.
    const { count } = await tx.studyVisitorFind.createMany({ data: [{ userId, key, date, coins }], skipDuplicates: true });
    const earned = count === 1 ? coins : 0;
    const profile = await tx.studyProfile.upsert({
      where: { userId },
      update: { coins: { increment: earned } },
      create: { userId, coins: earned },
      select: { coins: true },
    });
    return { key, coins: earned, first: first && count === 1, balance: profile.coins };
  });
}
