import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { STUDY_LOOK_DEFAULT } from '@/lib/app-api/contract';

vi.mock('@/lib/app-api/push', () => ({
  sendPushToUsers: vi.fn(async (ids: string[]) => ({ sent: ids.length, removed: 0, failed: 0 })),
}));

const { actionMoment, startStudySession, stopStudySession, updateStudySession } = await import('@/lib/app-api/study');
const { StudyShopError, buyStudyItem, openStudyGift, saveStudyLook, studyShop } = await import('@/lib/app-api/studyCity');
const { studyOverview } = await import('@/lib/app-api/studyGroups');
const { deleteStudySitting, editStudySitting, shortenStudySitting } = await import('@/lib/app-api/studySittings');

/** Oudejaarsnacht tegen een echte databank: wat een lid die nacht doet, en wat het overzicht erna zegt. */
describe('het hoedje van oudejaarsnacht', () => {
  const HAT = 'head.vuurwerkhoed';
  const MIDNIGHT = new Date('2026-12-31T23:00:00.000Z');
  /** Minuten na middernacht in Brussel. */
  const at = (minutes: number) => new Date(MIDNIGHT.getTime() + minutes * 60_000);
  const request = new Request('https://vtk.test/api/app/v1/studeren');
  let user = '';

  const gift = async (minutes: number) => (await studyOverview(request, user, at(minutes))).gift ?? null;
  const start = (minutes: number, building = 'cba') => startStudySession(user, { mode: 'stopwatch', building }, at(minutes));
  const beat = (minutes: number) => updateStudySession(user, { action: 'heartbeat' }, at(minutes));
  const sitting = async () => (await prisma.studyBuild.findFirstOrThrow({ where: { userId: user }, orderBy: { startedAt: 'desc' } })).id;

  beforeAll(async () => {
    const row = await prisma.user.create({ data: { name: 'Noor Claes', email: `noor-${randomUUID()}@example.test` }, select: { id: true } });
    user = row.id;
  });
  beforeEach(async () => {
    await prisma.studySession.deleteMany({ where: { userId: user } });
    await prisma.studyBuild.deleteMany({ where: { userId: user } });
    await prisma.studyProfile.deleteMany({ where: { userId: user } });
    await prisma.studyItem.deleteMany({ where: { userId: user } });
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: user } });
  });

  it('ligt klaar bij het eerste levensteken na middernacht, tot je het opent', async () => {
    await start(-60);
    await beat(-0.5);
    expect(await gift(-0.2)).toBeNull();
    expect(await gift(0.2)).toBeNull();
    await beat(0.5);
    expect(await gift(0.5)).toEqual({ item: HAT, year: 2027 });
    // Dagen later, en ook als je tussendoor stopte, ligt het er nog.
    await stopStudySession(user, at(30));
    expect(await gift(5 * 24 * 60)).toEqual({ item: HAT, year: 2027 });
    expect((await studyShop(user, at(60))).granted).toEqual([HAT]);

    await openStudyGift(user, HAT, true, at(6 * 24 * 60));
    expect(await gift(6 * 24 * 60 + 1)).toBeNull();
    const shop = await studyShop(user, at(400 * 24 * 60));
    expect(shop).toMatchObject({ granted: [HAT], avatar: 'figuur', look: { ...STUDY_LOOK_DEFAULT, head: 'vuurwerkhoed' }, coins: shop.coins });
  });

  it('ligt vast zodra je het in de kiezer van je figuur opzet, ook als je het cadeau nooit opende', async () => {
    await start(-20);
    await stopStudySession(user, at(20));
    const look = { ...STUDY_LOOK_DEFAULT, head: 'vuurwerkhoed' as const };
    await saveStudyLook(user, look, at(24 * 60));
    // Wat je al draagt, komt niet nog eens als cadeau, en een jaar later is het nog van jou.
    expect(await gift(24 * 60 + 1)).toBeNull();
    expect((await studyShop(user, at(400 * 24 * 60))).granted).toEqual([HAT]);
    await saveStudyLook(user, look, at(400 * 24 * 60));
  });

  it('is voor niemand anders, en niet te koop', async () => {
    await start(-90);
    await stopStudySession(user, at(-5));
    expect(await gift(1)).toBeNull();
    expect((await studyShop(user, at(1))).granted).toEqual([]);
    await expect(openStudyGift(user, HAT, true, at(1))).rejects.toThrow(new StudyShopError('NOT_OWNED'));
    await expect(saveStudyLook(user, { ...STUDY_LOOK_DEFAULT, head: 'vuurwerkhoed' })).rejects.toThrow(new StudyShopError('NOT_OWNED'));
    await expect(buyStudyItem(user, `look:${HAT}`)).rejects.toThrow(StudyShopError);
  });

  it('houdt je figuur en je avatar zoals ze waren', async () => {
    const look = { ...STUDY_LOOK_DEFAULT, body: 'vrouw' as const };
    await prisma.studyProfile.create({ data: { userId: user, look, avatar: 'panda' } });
    await start(-20);
    await stopStudySession(user, at(20));
    await openStudyGift(user, HAT, true, at(21));
    expect(await studyShop(user, at(22))).toMatchObject({ avatar: 'panda', look: { ...look, head: 'vuurwerkhoed' } });
  });

  it('komt niet van tijd die je er achteraf bij zet', async () => {
    await start(-120);
    await stopStudySession(user, at(-30));
    const id = await sitting();
    await editStudySitting(user, id, { startedAt: at(-120), endedAt: at(60) }, at(120));
    expect(await gift(121)).toBeNull();
    // Ook niet via een keer die te kort was voor een gebouw, en dus als losse rij verder leeft.
    await shortenStudySitting(user, id, 60, at(122));
    const loose = await prisma.studySession.findFirstOrThrow({ where: { userId: user, buildId: null }, select: { id: true } });
    await editStudySitting(user, loose.id, { startedAt: at(-120), endedAt: at(60) }, at(123));
    expect(await gift(124)).toBeNull();
    expect((await studyShop(user, at(125))).granted).toEqual([]);
  });

  it('blijft van jou, en blijft dicht, als je die avond later inkort of weggooit', async () => {
    await start(-60);
    await stopStudySession(user, at(60));
    const id = await sitting();
    await shortenStudySitting(user, id, 30 * 60, at(61));
    expect(await gift(62)).toEqual({ item: HAT, year: 2027 });
    await deleteStudySitting(user, id, at(63));
    expect(await gift(64)).toEqual({ item: HAT, year: 2027 });
    expect((await studyShop(user, at(65))).owned).not.toContain(`gift:${HAT}`);
    await openStudyGift(user, HAT, false, at(66));
    expect(await gift(67)).toBeNull();
    expect(await studyShop(user, at(68))).toMatchObject({ granted: [HAT], look: null, avatar: null });
  });

  it('volgt het moment waarop je zonder netwerk stopte', async () => {
    await start(-60);
    await beat(-40);
    await stopStudySession(user, await actionMoment(user, at(-10).toISOString(), at(15)));
    expect(await gift(16)).toBeNull();

    await prisma.studySession.deleteMany({ where: { userId: user } });
    await start(20);
    await prisma.studySession.updateMany({ where: { userId: user }, data: { startedAt: at(-60), lastSeenAt: at(-40) } });
    await stopStudySession(user, await actionMoment(user, at(10).toISOString(), at(25)));
    expect(await gift(26)).toEqual({ item: HAT, year: 2027 });
  });

  it('mag een pauze voor het vuurwerk hebben, als je erna verder blokt', async () => {
    await start(-60);
    await updateStudySession(user, { action: 'pause' }, at(-10));
    expect(await gift(5)).toBeNull();
    await updateStudySession(user, { action: 'resume' }, at(12));
    await beat(13);
    expect(await gift(13)).toEqual({ item: HAT, year: 2027 });
  });
});
