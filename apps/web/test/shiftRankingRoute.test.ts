import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `/api/shift/ranking`: dezelfde telling als het tabblad Ranglijst. Enkel het
 * huidige werkingsjaar (op 15 juli begint iedereen op nul) en een lange shift
 * per voltooid blok van twee uur, zoals het Intern Reglement het wil.
 */

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  participantFindMany: vi.fn(),
  shiftDeductions: vi.fn(),
}));

vi.mock('@vtk/db', () => ({ prisma: { shiftParticipant: { findMany: mocks.participantFindMany } } }));
vi.mock('@/lib/session', () => ({
  requirePermission: mocks.requirePermission,
  authErrorResponse: () => new Response(null, { status: 403 }),
}));
vi.mock('@/lib/shift/deductions', () => ({ shiftDeductions: mocks.shiftDeductions }));

import { GET } from '@/app/api/shift/ranking/route';
import { academicYearRange, currentAcademicYear } from '@/lib/shift';

const HOUR = 3_600_000;
function participation(userId: string, post: string | null, hours: number) {
  const startTime = new Date('2026-10-01T18:00:00Z');
  return {
    userId,
    user: { name: userId === 'u1' ? 'Jef' : 'An' },
    shift: { post, startTime, endTime: new Date(startTime.getTime() + hours * HOUR) },
  };
}

describe('GET /api/shift/ranking', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requirePermission.mockResolvedValue(undefined);
    mocks.shiftDeductions.mockResolvedValue([]);
  });

  it('vraagt enkel voorbije shiften en afnames van het huidige werkingsjaar op', async () => {
    mocks.participantFindMany.mockResolvedValue([]);
    await GET();

    const { start } = academicYearRange();
    const where = mocks.participantFindMany.mock.calls[0][0].where;
    expect(where.shift.endTime.gte).toEqual(start);
    expect(where.shift.endTime.lt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(mocks.shiftDeductions).toHaveBeenCalledWith({ academicYear: currentAcademicYear() });
  });

  it('telt een lange shift per voltooid blok van twee uur, en een afname als één', async () => {
    mocks.participantFindMany.mockResolvedValue([
      participation('u1', 'BAR', 6),
      participation('u1', 'BAR', 2),
      participation('u2', null, 4),
    ]);
    mocks.shiftDeductions.mockResolvedValue([
      { userId: 'u2', name: 'An', post: null, count: -1, academicYear: currentAcademicYear() },
    ]);

    const body = await (await GET()).json();
    expect(body).toEqual([
      { userId: 'u1', name: 'Jef', post: 'BAR', count: 4 },
      { userId: 'u2', name: 'An', post: 'GEEN', count: 1 },
    ]);
  });
});
