import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/session';
import { prisma } from '@vtk/db';
import { academicYearRange, currentAcademicYear } from '@/lib/shift';
import { countedShifts } from '@/lib/shift/count';
import { authErrorResponse } from '@/lib/session';
import { earnedShiftReward } from '@/lib/shift/rewards';
import { deductedShifts, netShiftCount, shiftDeductions } from '@/lib/shift/deductions';
import { praesidiumYears } from '@/lib/shift/voucherEligibility';

/**
 * Get het aantal shifts per post van de user die de request maakt in het huidige
 * werkingsjaar, en het aantal onbetaalde shifts van dat jaar.
 *
 * Response: `{ perPost: { <post>: <aantal> }, deducted, total, unpaidCurrentYear }`.
 * Shiften zonder post worden onder de sleutel `GEEN` geteld. `deducted` is het
 * aantal afgenomen shiften (`lib/shift/deductions.ts`); `total` is wat er na die
 * afname overblijft, nooit onder nul. `perPost` telt enkel de echte shiften.
 *
 * Zoals het Intern Reglement het wil: geen overdracht naar een volgend
 * werkingsjaar (op 15 juli begint iedereen op nul), en een lange shift telt per
 * voltooid blok van twee uur (`lib/shift/count.ts`). `unpaidCurrentYear` telt
 * shiften met een openstaande beloning en volgt die blokregel dus niet.
 */
export async function GET() {
  let session;
  try {
    session = await requireSession();
  } catch (err) {
    return authErrorResponse(err);
  }

  const userId = session.user.id;
  const { start, end } = academicYearRange();
  const [participations, praesidium, deductions] = await Promise.all([
    prisma.shiftParticipant.findMany({
      where: {
        userId,
        shift: { endTime: { gte: start, lt: new Date(Math.min(end.getTime(), Date.now())) } },
      },
      select: {
        rewardPaid: true,
        shift: { select: { post: true, startTime: true, endTime: true, reward: true } },
      },
    }),
    praesidiumYears([userId]),
    shiftDeductions({ userIds: [userId], academicYear: currentAcademicYear() }),
  ]);

  const perPost: Record<string, number> = {};
  let total = 0;
  let unpaidCurrentYear = 0;

  for (const { rewardPaid, shift } of participations) {
    const key = shift.post ?? 'GEEN';
    const counts = countedShifts(shift);
    perPost[key] = (perPost[key] ?? 0) + counts;
    total += counts;

    // Een shift uit een praesidiumjaar telt mee, maar levert niets op.
    const earned = earnedShiftReward({ userId, reward: shift.reward, startTime: shift.startTime }, praesidium);
    if (rewardPaid < earned && shift.endTime >= start && shift.endTime < end) {
      unpaidCurrentYear += 1;
    }
  }

  const deducted = deductedShifts(deductions);
  return NextResponse.json({
    perPost,
    deducted,
    total: netShiftCount(total, deducted),
    unpaidCurrentYear,
  });
}
