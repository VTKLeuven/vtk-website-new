import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';

vi.mock('@/lib/app-api/push', () => ({
  sendPushToUsers: vi.fn(async (ids: string[]) => ({ sent: ids.length, removed: 0, failed: 0 })),
}));

const { actionMoment, startStudySession, stopStudySession, updateStudySession } = await import('@/lib/app-api/study');
const { openStudyGift, studyShop } = await import('@/lib/app-api/studyCity');
const { studyOverview } = await import('@/lib/app-api/studyGroups');
const { addForgottenBreak, chooseOvertimeBuilding } = await import('@/lib/app-api/studySittings');

/** Wat er die nacht nog kan gebeuren: op de seconde, met een teller die afloopt, zonder netwerk, met twee toestellen en een jaar later. */
describe('de randen van oudejaarsnacht', () => {
  const HAT = 'head.vuurwerkhoed';
  const GIFT = { item: HAT, year: 2027 };
  const MIDNIGHT = Date.parse('2026-12-31T23:00:00.000Z');
  /** Minuten na middernacht in Brussel. */
  const at = (minutes: number) => new Date(MIDNIGHT + minutes * 60_000);
  const SECOND = 1 / 60;
  const YEAR = 365 * 24 * 60;
  const request = new Request('https://vtk.test/api/app/v1/studeren');
  let user = '';
  let other = '';

  const gift = async (minutes: number, of = user) => (await studyOverview(request, of, at(minutes))).gift ?? null;
  const granted = async (minutes: number, of = user) => (await studyShop(of, at(minutes))).granted;
  const start = (minutes: number, input: Parameters<typeof startStudySession>[1] = { mode: 'stopwatch', building: 'cba' }) =>
    startStudySession(user, input, at(minutes));
  /** Zoals de route het doet: met het moment dat de app meegeeft, en het moment waarop het binnenkomt. */
  const act = async (action: 'heartbeat' | 'countAway', minutes: number, arrives = minutes) =>
    updateStudySession(user, { action }, await actionMoment(user, at(minutes).toISOString(), at(arrives)));
  const stop = async (minutes: number, arrives = minutes) =>
    stopStudySession(user, await actionMoment(user, at(minutes).toISOString(), at(arrives)));

  beforeAll(async () => {
    const make = () => prisma.user.create({ data: { name: 'Noor Claes', email: `noor-${randomUUID()}@example.test` }, select: { id: true } });
    user = (await make()).id;
    other = (await make()).id;
  });
  beforeEach(async () => {
    await prisma.studySession.deleteMany({ where: { userId: user } });
    await prisma.studyBuild.deleteMany({ where: { userId: user } });
    await prisma.studyProfile.deleteMany({ where: { userId: user } });
    await prisma.studyItem.deleteMany({ where: { userId: user } });
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [user, other] } } });
  });

  it('telt op de seconde: wie net ervoor stopt niet, wie net erna begint niet, wie er middenin zit wel', async () => {
    await start(-30);
    await stop(-SECOND);
    expect(await gift(1)).toBeNull();
    // Meer dan de wissel tussen twee gebouwen later opnieuw begonnen: dat is een nieuwe keer.
    await start(10);
    await act('heartbeat', 20);
    expect(await gift(20)).toBeNull();

    await prisma.studySession.deleteMany({ where: { userId: user } });
    await start(SECOND);
    await act('heartbeat', 5);
    expect(await gift(5)).toBeNull();

    // Ook wie te kort zat voor een gebouw.
    await prisma.studySession.deleteMany({ where: { userId: user } });
    await start(-1);
    await stop(1);
    expect(await gift(2)).toEqual(GIFT);
  });

  it('komt ook van een timer die net ervoor af was en doorliep, en van de pauze van een pomodoro', async () => {
    await start(-61, { mode: 'timer', building: 'cba' });
    await act('heartbeat', 1);
    expect(await gift(1)).toEqual(GIFT);

    await prisma.studySession.deleteMany({ where: { userId: user } });
    await prisma.studyBuild.deleteMany({ where: { userId: user } });
    // 25 minuten werken, en middernacht valt twee minuten in de pauze.
    await start(-27, { mode: 'pomodoro', building: 'cba', pomodoro: 0 });
    await act('heartbeat', 1);
    expect(await gift(1)).toEqual(GIFT);
  });

  it('zonder netwerk om middernacht, en pas om 9 uur weer online', async () => {
    await start(-60);
    await act('heartbeat', -50);
    // Hij studeerde door en stopte om 1 uur; dat komt pas om 9 uur binnen.
    await stop(60, 9 * 60);
    expect(await gift(9 * 60 + 1)).toEqual(GIFT);
  });

  it('een vergeten teller: wie zegt dat hij ervoor stopte niet, wie doorstudeerde wel', async () => {
    await start(-120);
    await act('heartbeat', -100);
    expect(await gift(100)).toBeNull();
    await act('countAway', -20, 100);
    await stop(-20, 100);
    expect(await gift(101)).toBeNull();

    await prisma.studySession.deleteMany({ where: { userId: user } });
    await prisma.studyBuild.deleteMany({ where: { userId: user } });
    await start(-120);
    await act('heartbeat', -100);
    expect((await studyOverview(request, user, at(100))).session?.awaySince).toBeTruthy();
    expect(await gift(100)).toBeNull();
    await act('countAway', 100);
    expect(await gift(101)).toEqual(GIFT);
  });

  it('is van wie het verdiende, en opent op twee toestellen maar één keer', async () => {
    await start(-10);
    await act('heartbeat', 1);
    expect(await gift(1, other)).toBeNull();
    await expect(openStudyGift(other, HAT, true, at(2))).rejects.toThrow('NOT_OWNED');
    await expect(openStudyGift(user, 'head.kraanhelm', true, at(2))).rejects.toThrow('NOT_OWNED');

    await Promise.all([openStudyGift(user, HAT, false, at(2)), openStudyGift(user, HAT, true, at(2))]);
    expect(await gift(3)).toBeNull();
    expect(await prisma.studyItem.count({ where: { userId: user, item: `look:${HAT}` } })).toBe(1);
    expect(await studyShop(user, at(3))).toMatchObject({ granted: [HAT], look: { head: 'vuurwerkhoed' } });
  });

  it('blijft na de aanpassingen die je die avond nog kan doen', async () => {
    await start(-90, { mode: 'timer', building: 'cba' });
    await act('heartbeat', 1);
    // Een vergeten pauze over middernacht, voor de app het cadeau ooit toonde.
    await addForgottenBreak(user, { from: at(-5), to: at(1) }, at(2));
    expect(await gift(3)).toEqual(GIFT);
    await act('heartbeat', 30);
    await stop(60);
    const build = await prisma.studyBuild.findFirstOrThrow({ where: { userId: user } });
    await chooseOvertimeBuilding(user, build.id, 'bos');
    await chooseOvertimeBuilding(user, build.id, null);
    expect(await gift(61)).toEqual(GIFT);
  });

  it('is er het jaar erna nog, en komt dan niet opnieuw als cadeau', async () => {
    await start(-10);
    await stop(10);
    await openStudyGift(user, HAT, true, at(11));
    await start(YEAR - 30);
    await act('heartbeat', YEAR + 1);
    expect(await gift(YEAR + 1)).toBeNull();
    expect(await granted(YEAR + 1)).toEqual([HAT]);
  });

  it('is er het jaar erna voor wie het deze keer miste', async () => {
    await start(YEAR - 30);
    await act('heartbeat', YEAR + 1);
    expect(await gift(YEAR + 1)).toEqual({ item: HAT, year: 2028 });
  });
});
