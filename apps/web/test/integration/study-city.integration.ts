import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';

vi.mock('@/lib/app-api/push', () => ({
  sendPushToUsers: vi.fn(async (ids: string[]) => ({ sent: ids.length, removed: 0, failed: 0 })),
}));

const { sendPushToUsers } = await import('@/lib/app-api/push');
const { setStudyTasks, settleBuilds, startStudySession, stopStudySession, updateStudySession } = await import('@/lib/app-api/study');
const { StudyShopError, buyFreeDay, buyStudyItem, newAchievements, studyCity, studyShop, wearStudyAvatar } = await import(
  '@/lib/app-api/studyCity'
);
const { createStudyGroup, joinStudyGroup, studyOverview } = await import('@/lib/app-api/studyGroups');
const { sendStudyNudge } = await import('@/lib/app-api/studyNudges');
const { addFriend, createFriendLink, friendInvite, friendLink } = await import('@/lib/burgieclan/friends');

/**
 * Samen blokken als pixelstad tegen een echte databank: een gebouw dat een wissel
 * van het slot overleeft, muntjes die één keer bijkomen, een saldo dat nooit onder
 * nul gaat, en berichten die begrensd zijn.
 */
describe('samen blokken als pixelstad', () => {
  const tag = randomUUID().slice(0, 8);
  const people: string[] = [];
  let groupId = '';
  const START = new Date('2026-12-03T10:00:00.000Z');
  const after = (minutes: number) => new Date(START.getTime() + minutes * 60_000);
  const request = new Request('https://vtk.test/api/app/v1/studeren');

  beforeAll(async () => {
    for (const name of ['Lotte Peeters', 'Daan Maes', 'Noor Claes']) {
      const user = await prisma.user.create({
        data: { name, email: `${name.split(' ')[0].toLowerCase()}-${tag}@example.test` },
        select: { id: true },
      });
      people.push(user.id);
    }
    groupId = await createStudyGroup(people[0], `Kot ${tag}`);
    const { code } = await prisma.studyGroup.findUniqueOrThrow({ where: { id: groupId } });
    await joinStudyGroup(people[1], code);
  });

  beforeEach(async () => {
    vi.mocked(sendPushToUsers).mockClear();
    await prisma.studySession.deleteMany({ where: { userId: { in: people } } });
    await prisma.studyBuild.deleteMany({ where: { userId: { in: people } } });
    await prisma.studyProfile.deleteMany({ where: { userId: { in: people } } });
  });

  afterAll(async () => {
    await prisma.studyGroup.deleteMany({ where: { id: groupId } });
    await prisma.user.deleteMany({ where: { id: { in: people } } });
  });

  it('bouwt door wanneer het slot wegvalt, en betaalt enkel de tijd met slot', async () => {
    const [lotte] = people;
    await startStudySession(
      lotte,
      { subject: 'Analyse', locked: true, mode: 'timer', building: 'cba', tasks: [{ text: 'Reeks 4', done: false }] },
      START,
    );
    await updateStudySession(lotte, { action: 'heartbeat', locked: true }, after(30));
    await updateStudySession(lotte, { action: 'heartbeat', locked: false, lockLostAt: after(30).toISOString() }, after(31));

    const overview = await studyOverview(request, lotte, after(40));
    expect(overview.session?.build).toMatchObject({ building: 'cba', seconds: 40 * 60, targetSeconds: 45 * 60 });
    const buildId = overview.session!.build!.id;
    await setStudyTasks(lotte, buildId, [{ text: 'Reeks 4', done: true }]);

    const stopped = await stopStudySession(lotte, after(50));
    expect(stopped).toMatchObject({
      seconds: 50 * 60,
      settled: { id: buildId, reward: { time: 6, finished: 1, total: 7 }, tasks: [{ text: 'Reeks 4', done: true }] },
    });
    expect(await prisma.studySession.count({ where: { buildId } })).toBe(2);
    expect((await studyShop(lotte)).coins).toBe(7);
    expect(await newAchievements(lotte, after(50))).toEqual(['first']);
    expect(await newAchievements(lotte, after(51))).toEqual([]);

    const city = await studyCity(lotte, 'dag', 0, after(60));
    expect(city).toMatchObject({ seconds: 50 * 60, hasOlder: false, subjects: [{ name: 'Analyse', seconds: 50 * 60 }] });
    expect(city.builds).toMatchObject([{ building: 'cba', completed: true, subject: 'Analyse', coins: 7 }]);
  });

  it('schrijft muntjes maar één keer bij, ook wanneer twee aanvragen tegelijk afsluiten', async () => {
    const [lotte] = people;
    await startStudySession(lotte, { locked: true, mode: 'timer', building: 'kot' }, START);
    await prisma.studySession.updateMany({
      where: { userId: lotte },
      data: { endedAt: after(25), seconds: 25 * 60, endedReason: 'user' },
    });
    const settled = await Promise.all([1, 2, 3, 4].map(() => settleBuilds(lotte, after(26))));
    expect(settled.flat()).toHaveLength(1);
    expect((await studyShop(lotte)).coins).toBe(5);
  });

  it('laat een werf staan, en bewaart niets van een paar minuten', async () => {
    const [lotte] = people;
    await startStudySession(lotte, { mode: 'timer', building: 'bib' }, START);
    await stopStudySession(lotte, after(40));
    await startStudySession(lotte, { mode: 'timer', building: 'bib' }, after(60));
    expect((await stopStudySession(lotte, after(63)))?.settled).toBeNull();
    const { builds, seconds } = await studyCity(lotte, 'dag', 0, after(70));
    expect(builds).toMatchObject([{ building: 'bib', completed: false, seconds: 2400, coins: 0 }]);
    expect(seconds).toBe(43 * 60);
  });

  it('toont een pomodoro in zijn pauze als pauze, en slaat ze over als je dat vraagt', async () => {
    const [lotte, daan] = people;
    await startStudySession(lotte, { locked: true, mode: 'pomodoro', building: 'cba', pomodoro: 0 }, START);
    const seen = await studyOverview(request, daan, after(27));
    const member = seen.groups.find((group) => group.id === groupId)!.members.find((entry) => entry.userId === lotte);
    expect(member).toMatchObject({ studying: false, paused: true, building: 'cba', liveSeconds: 25 * 60 });

    await updateStudySession(lotte, { action: 'skipBreak' }, after(27));
    // Buiten de pauze doet overslaan niets.
    await updateStudySession(lotte, { action: 'skipBreak' }, after(37));
    const { session } = await studyOverview(request, lotte, after(37));
    expect(session?.build).toMatchObject({ seconds: 35 * 60, pomodoro: { position: 10 * 60 } });
    await stopStudySession(lotte, after(47));
  });

  it('werkt ook voor een oudere app die geen gebouw kiest', async () => {
    const [lotte] = people;
    await startStudySession(lotte, { subject: 'Chemie' }, START);
    expect((await stopStudySession(lotte, after(62)))?.settled?.reward.total).toBe(0);
    const { builds } = await studyCity(lotte, 'dag', 0, after(70));
    expect(['totem', 'molen', 'oudemarkt']).toContain(builds[0].building);
  });

  it('laat je niets kopen wat je niet kan betalen, en niets aandoen wat niet van jou is', async () => {
    const [lotte] = people;
    await prisma.studyProfile.create({ data: { userId: lotte, coins: 100 } });
    await expect(wearStudyAvatar(lotte, 'raket')).rejects.toThrow(new StudyShopError('NOT_OWNED'));
    await expect(buyStudyItem(lotte, 'avatar:raket')).rejects.toThrow(new StudyShopError('NOT_ENOUGH_COINS'));
    await expect(buyStudyItem(lotte, 'avatar:bestaat-niet')).rejects.toThrow(new StudyShopError('UNKNOWN_ITEM'));

    // Twee verschillende tegelijk, en er is maar genoeg voor één.
    const both = await Promise.allSettled([buyStudyItem(lotte, 'avatar:chip'), buyStudyItem(lotte, 'avatar:koe')]);
    expect(both.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const shop = await studyShop(lotte);
    expect(shop.coins).toBe(40);
    const bought = shop.owned.find((item) => item === 'avatar:chip' || item === 'avatar:koe')!;
    await buyStudyItem(lotte, bought);
    expect((await studyShop(lotte)).coins).toBe(40);

    await wearStudyAvatar(lotte, 'uil');
    const overview = await studyOverview(request, people[1], START);
    expect(overview.groups.find((g) => g.id === groupId)!.members.find((m) => m.userId === lotte)?.avatar).toBe('uil');
  });

  it('verkoopt hoogstens één vrije dag per week', async () => {
    const [lotte] = people;
    await prisma.studyProfile.create({ data: { userId: lotte, coins: 100 } });
    await buyFreeDay(lotte, '2026-12-04', START);
    await buyFreeDay(lotte, '2026-12-04', START);
    await expect(buyFreeDay(lotte, '2026-12-05', START)).rejects.toThrow(new StudyShopError('ONE_PER_WEEK'));
    await buyFreeDay(lotte, '2026-12-08', START);
    await expect(buyFreeDay(lotte, '2026-12-15', START)).rejects.toThrow(new StudyShopError('NOT_ENOUGH_COINS'));
    await expect(buyFreeDay(lotte, '2026-11-30', START)).rejects.toThrow(new StudyShopError('DAY_NOT_ALLOWED'));
    expect((await studyShop(lotte)).coins).toBe(20);
    expect((await studyOverview(request, lotte, START)).freeDays).toEqual(['2026-12-04', '2026-12-08']);
  });

  it('begrenst de berichten, en weigert wie niet in de groep zit', async () => {
    const [lotte, daan, noor] = people;
    const send = (from: string, input: Parameters<typeof sendStudyNudge>[2], at: Date) =>
      sendStudyNudge(from, groupId, input, 'nl', at);

    await expect(send(noor, { kind: 'nudge', userId: lotte }, START)).rejects.toThrow('NOT_FOUND');
    await expect(send(lotte, { kind: 'cheer', userId: noor }, START)).rejects.toThrow('NOT_FOUND');
    await expect(send(lotte, { kind: 'pause' }, START)).rejects.toThrow('NOT_STUDYING');
    await expect(send(lotte, { kind: 'nudge', userId: daan }, new Date('2026-12-03T22:30:00Z'))).rejects.toThrow('QUIET_HOURS');

    await send(lotte, { kind: 'nudge', userId: daan }, START);
    expect(sendPushToUsers).toHaveBeenCalledWith([daan], expect.objectContaining({ title: 'Zou jij niet moeten studeren? 🤨' }));
    await expect(send(lotte, { kind: 'nudge', userId: daan }, after(60))).rejects.toThrow('TOO_SOON');

    await startStudySession(lotte, {}, START);
    await expect(send(daan, { kind: 'nudge', userId: lotte }, after(1))).rejects.toThrow('IS_STUDYING');
    await send(daan, { kind: 'cheer', userId: lotte }, after(1));
    await send(lotte, { kind: 'pause' }, after(1));
    expect(sendPushToUsers).toHaveBeenLastCalledWith([daan], expect.objectContaining({ title: 'Lotte vraagt om pauze te nemen' }));
    await expect(send(lotte, { kind: 'pause' }, after(2))).rejects.toThrow('TOO_SOON');
  });

  it('maakt vrienden met een link, tot je een nieuwe maakt of hij vervalt', async () => {
    const [lotte, daan, noor] = people;
    expect(await friendLink(lotte)).toBeNull();
    const first = (await createFriendLink(lotte)).url.split('/').pop()!;
    await expect(friendInvite(lotte, first)).rejects.toThrow('OWN_CODE');
    expect(await friendInvite(daan, first)).toEqual({ name: 'Lotte Peeters', alreadyFriends: false });
    await addFriend(daan, first);
    expect((await friendInvite(daan, first)).alreadyFriends).toBe(true);

    const second = (await createFriendLink(lotte)).url.split('/').pop()!;
    await expect(addFriend(noor, first)).rejects.toThrow('CODE_INVALID');
    await prisma.planningFriendLink.update({ where: { userId: lotte }, data: { expiresAt: new Date(0) } });
    await expect(addFriend(noor, second)).rejects.toThrow('CODE_EXPIRED');
  });
});
