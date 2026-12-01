import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/session';
import { prisma } from '@vtk/db';
import { authErrorResponse } from '@/lib/session';
import { countedShifts } from '@/lib/shift/count';
import { shiftDeductions } from '@/lib/shift/deductions';
import { academicYearRange, currentAcademicYear } from '@/lib/shift';

/**
 * Return het aantal (voltooide) shiften pp per post => client side in browser code gebruiken om totalen te someren
 *
 * "Voltooid" = de shift is voorbij (endTime in het verleden). Response is een
 * platte lijst van `{ userId, name, post, count }`; shiften zonder post krijgen
 * post `GEEN`. Afgenomen shiften (`lib/shift/deductions.ts`) gaan eraf bij hun
 * post, dus een `count` kan negatief zijn.
 *
 * Enkel het huidige werkingsjaar, net als het tabblad Ranglijst op
 * /admin/shiften: volgens het Intern Reglement begint iedereen op 15 juli
 * opnieuw op nul. Een lange shift telt per voltooid blok van twee uur
 * (`lib/shift/count.ts`).
 */
export async function GET() {
  try {
    await requirePermission('shift.ranking');
  } catch (err) {
    return authErrorResponse(err);
  }

  const now = new Date();
  const { start, end } = academicYearRange(now);
  const [participations, deductions] = await Promise.all([
    prisma.shiftParticipant.findMany({
      where: { shift: { endTime: { gte: start, lt: new Date(Math.min(end.getTime(), now.getTime())) } } },
      select: {
        userId: true,
        user: { select: { name: true } },
        shift: { select: { post: true, startTime: true, endTime: true } },
      },
    }),
    shiftDeductions({ academicYear: currentAcademicYear(now) }),
  ]);

  const ranking = new Map<string, { userId: string; name: string; post: string; count: number }>();

  for (const { userId, user, shift } of participations) {
    const post = shift.post ?? 'GEEN';
    const key = `${userId}::${post}`;
    const counts = countedShifts(shift);
    const entry = ranking.get(key);
    if (entry) {
      entry.count += counts;
    } else {
      ranking.set(key, { userId, name: user.name, post, count: counts });
    }
  }

  for (const { userId, name, post: deductionPost, count } of deductions) {
    const post = deductionPost ?? 'GEEN';
    const key = `${userId}::${post}`;
    const entry = ranking.get(key);
    if (entry) {
      entry.count += count;
    } else {
      ranking.set(key, { userId, name, post, count });
    }
  }

  return NextResponse.json([...ranking.values()]);
}
