import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { STUDY_DRAWING_EMPTY } from '@/lib/app-api/contract';

vi.mock('@/lib/app-api/push', () => ({
  sendPushToUsers: vi.fn(async (ids: string[]) => ({ sent: ids.length, removed: 0, failed: 0 })),
}));

const { sendPushToUsers } = await import('@/lib/app-api/push');
const { FRIENDS_GROUP_ID, createStudyGroup, joinStudyGroup, leaveStudyGroup } = await import('@/lib/app-api/studyGroups');
const { clearStudyRuin, studyGroupRuins, takeRuinCart } = await import('@/lib/app-api/studyRuins');
const { StudyShopError } = await import('@/lib/app-api/studyShopError');
const { leaveStudyNote, removeStudyNote, studyKeepsakes, studyMemberIsland } = await import('@/lib/app-api/studyNotes');
const { studyCity } = await import('@/lib/app-api/studyCity');
const { StudyWallError, drawOnStudyWall, studyWall } = await import('@/lib/app-api/studyWall');

/** Wat je samen doet op Blokken: puin ruimen, een muur, en wat je ooit kreeg. */
describe('samen op Blokken', () => {
  const tag = randomUUID().slice(0, 8);
  const NOW = new Date('2027-01-06T12:00:00.000Z');
  const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);
  const request = new Request('https://vtk.test/api/app/v1/studeren');
  const people: string[] = [];
  let groupId = '';

  const studied = (userId: string, hours: number, start = ago(20)) =>
    prisma.studySession.create({
      data: {
        userId,
        startedAt: start,
        endedAt: new Date(start.getTime() + hours * 3_600_000),
        lastSeenAt: new Date(start.getTime() + hours * 3_600_000),
        seconds: hours * 3600,
      },
    });
  const ruin = (userId: string, endedAt = ago(10)) =>
    prisma.studyBuild.create({
      data: { userId, building: 'hal', mode: 'timer', startedAt: new Date(endedAt.getTime() - 3_600_000), endedAt, seconds: 3600, completed: false },
    });
  const purse = (userId: string, coins: number) =>
    prisma.studyProfile.upsert({ where: { userId }, update: { coins }, create: { userId, coins } });
  const coinsOf = async (userId: string) => (await prisma.studyProfile.findUniqueOrThrow({ where: { userId } })).coins;
  const lastPush = () => {
    const content = vi.mocked(sendPushToUsers).mock.lastCall?.[1];
    return typeof content === 'function' ? content('nl') : content;
  };

  beforeAll(async () => {
    for (let index = 0; index < 7; index += 1) {
      const user = await prisma.user.create({
        data: { name: `Lid${index} Test`, email: `samen-${index}-${tag}@example.test` },
        select: { id: true },
      });
      people.push(user.id);
    }
  });

  beforeEach(async () => {
    vi.mocked(sendPushToUsers).mockClear();
    const own = { where: { userId: { in: people } } };
    await prisma.studySession.deleteMany(own);
    await prisma.studyBuild.deleteMany(own);
    await prisma.studyProfile.deleteMany(own);
    await prisma.studyNote.deleteMany({ where: { toId: { in: people } } });
    if (groupId) await prisma.studyGroup.deleteMany({ where: { id: groupId } });
    groupId = await createStudyGroup(people[0], `Samen ${tag}`);
    await prisma.studyGroup.update({ where: { id: groupId }, data: { createdAt: ago(24 * 30) } });
  });

  const join = async (...members: string[]) => {
    const { code } = await prisma.studyGroup.findUniqueOrThrow({ where: { id: groupId } });
    for (const member of members) await joinStudyGroup(member, code);
    await prisma.studyGroupMember.updateMany({ where: { groupId }, data: { joinedAt: ago(24 * 30) } });
  };

  afterAll(async () => {
    await prisma.studyWallPixel.deleteMany({ where: { groupId } });
    await prisma.studyWallMember.deleteMany({ where: { groupId } });
    await prisma.studyWall.deleteMany({ where: { groupId } });
    await prisma.studyGroup.deleteMany({ where: { id: groupId } });
    await prisma.user.deleteMany({ where: { id: { in: people } } });
  });

  it('laat wie niemand heeft zijn puin meteen zelf ruimen, voor tien', async () => {
    const [me, idle] = people;
    // Een groepsgenoot die al een week niets deed, helpt niet mee.
    await join(idle);
    await studied(idle, 1, ago(24 * 8));
    await purse(me, 30);
    const { id } = await ruin(me);
    const [build] = (await studyCity(me, 'week', 0, NOW, request)).builds;
    expect(build.ruin).toMatchObject({ carts: 0, helpers: [], canHelp: false, self: { price: 10 } });
    expect(await clearStudyRuin(me, id, NOW)).toEqual({ coins: 20 });
  });

  it('laat vier actieve groepsgenoten het met twee doen, elk een kar van een baksteen', async () => {
    const [me, anna, bram, cas, dina] = people;
    await join(anna, bram, cas, dina);
    for (const member of [anna, bram, cas, dina]) {
      await studied(member, 1);
      await purse(member, 5);
    }
    await purse(me, 500);
    const { id } = await ruin(me);

    const own = (await studyCity(me, 'week', 0, NOW, request)).builds[0].ruin!;
    expect(own).toMatchObject({ carts: 2, canHelp: false, self: { price: 100 } });
    await expect(clearStudyRuin(me, id, NOW, 100)).rejects.toThrow(new StudyShopError('NEEDS_HELP'));

    expect((await studyGroupRuins(anna, groupId, 'nl', NOW)).ruins).toMatchObject([{ id, userId: me, left: 2 }]);
    expect((await studyMemberIsland(request, anna, groupId, me, 'nl', NOW)).builds[0].ruin).toMatchObject({ carts: 2, canHelp: true, self: null });

    const first = await takeRuinCart(request, anna, groupId, me, id, 'nl', NOW);
    expect(first).toMatchObject({ coins: 4, cleared: false, ruin: { carts: 2, canHelp: false, helpers: [{ userId: anna }] } });
    expect(lastPush()).toEqual({ title: 'Lid1 helpt je puin ruimen', body: 'Nog 1 kar te gaan.', path: `/studies/leuven?gebouw=${id}` });
    // Nog eens tikken neemt geen tweede kar en kost niets.
    expect(await takeRuinCart(request, anna, groupId, me, id, 'nl', NOW)).toMatchObject({ coins: 4, cleared: false });
    expect(vi.mocked(sendPushToUsers)).toHaveBeenCalledTimes(1);
    expect((await studyGroupRuins(anna, groupId, 'nl', NOW)).ruins).toEqual([]);
    expect((await studyGroupRuins(bram, groupId, 'nl', NOW)).ruins).toMatchObject([{ left: 1 }]);

    // Twee mensen tegelijk op de laatste kar: een van de twee komt te laat en betaalt niet.
    const both = await Promise.allSettled([bram, cas].map((member) => takeRuinCart(request, member, groupId, me, id, 'nl', NOW)));
    expect(both.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await coinsOf(bram)) + (await coinsOf(cas))).toBe(9);
    expect(lastPush()?.title).toBe('Je ruïne is geruimd');
    expect((await studyCity(me, 'week', 0, NOW, request)).builds).toEqual([]);
    expect(await coinsOf(me)).toBe(500);
  });

  it('laat je na een week zelf ruimen voor honderd, en nooit voor een andere prijs dan getoond', async () => {
    const [me, anna, bram, stranger] = [people[0], people[1], people[2], people[6]];
    await join(anna, bram);
    await studied(anna, 1);
    await purse(me, 120);
    await purse(anna, 0);
    await purse(stranger, 9);
    const { id } = await ruin(me, ago(24 * 7 + 1));
    await expect(clearStudyRuin(me, id, NOW)).rejects.toThrow(new StudyShopError('PRICE_CHANGED'));
    await expect(takeRuinCart(request, anna, groupId, me, id, 'nl', NOW)).rejects.toThrow(new StudyShopError('NOT_ENOUGH_COINS'));
    await expect(takeRuinCart(request, me, groupId, me, id, 'nl', NOW)).rejects.toThrow(new StudyShopError('NOT_ALLOWED'));
    await expect(takeRuinCart(request, stranger, groupId, me, id, 'nl', NOW)).rejects.toThrow('NOT_FOUND');
    expect(await prisma.studyRuinCart.count({ where: { buildId: id } })).toBe(0);
    expect(await clearStudyRuin(me, id, NOW, 100)).toEqual({ coins: 20 });
    expect(await clearStudyRuin(me, id, NOW, 100)).toEqual({ coins: 20 });
  });

  it('geeft een pixel per tien minuten, en laat twee tekenaars elkaars werk staan', async () => {
    const [me, anna, stranger] = [people[0], people[1], people[6]];
    await join(anna);
    // Een deel van de week voor de muur er kwam: die telt mee vanaf maandag 21 december.
    await studied(me, 0.4);
    await studied(me, 0.5, new Date('2026-12-21T09:00:00.000Z'));
    await studied(anna, 0.5);
    // Van nog vroeger: telt niet.
    await studied(me, 5, new Date('2026-12-20T10:00:00.000Z'));

    const wall = await studyWall(me, groupId, 'nl', NOW);
    expect(wall).toMatchObject({ width: 64, height: 32, left: 5, nextIn: 360, last: null });
    expect(wall.pixels).toBe('.'.repeat(64 * 32));

    await Promise.all([
      drawOnStudyWall(me, groupId, [{ x: -32, y: -16, color: 12 }, { x: 0, y: 0, color: 10 }], 'nl', NOW),
      drawOnStudyWall(anna, groupId, [{ x: 31, y: 15, color: 21 }], 'nl', NOW),
    ]);
    const drawn = await studyWall(me, groupId, 'nl', NOW);
    expect([drawn.pixels[0], drawn.pixels[16 * 64 + 32], drawn.pixels.at(-1)]).toEqual(['c', 'a', 'l']);
    expect(drawn.left).toBe(3);
    // Dezelfde kleur nog eens kost niets; over een ander tekenen wel.
    const over = await drawOnStudyWall(me, groupId, [{ x: 0, y: 0, color: 10 }, { x: 31, y: 15, color: 1 }], 'nl', NOW);
    expect([over.left, over.pixels.at(-1)]).toEqual([2, '1']);

    const three = [1, 2, 3].map((x) => ({ x, y: 1, color: 3 }));
    await expect(drawOnStudyWall(me, groupId, three, 'nl', NOW)).rejects.toThrow(new StudyWallError('NOT_ENOUGH_PIXELS'));
    await expect(drawOnStudyWall(me, groupId, [{ x: 32, y: 0, color: 1 }], 'nl', NOW)).rejects.toThrow(new StudyWallError('OUTSIDE'));
    await expect(studyWall(stranger, groupId, 'nl', NOW)).rejects.toThrow('NOT_FOUND');
    await expect(studyWall(me, FRIENDS_GROUP_ID, 'nl', NOW)).rejects.toThrow(new StudyWallError('NOT_FOUND'));

    // De muur groeit rond wat er staat, krimpt niet, en verdwijnt met de groep.
    await prisma.studyWall.update({ where: { groupId }, data: { scale: 4 } });
    const grown = await studyWall(anna, groupId, 'nl', NOW);
    expect([grown.width, grown.height, grown.pixels[32 * 128 + 64]]).toEqual([128, 64, 'a']);
    expect(grown.last).toMatchObject({ name: 'Lid0' });
    await leaveStudyGroup(anna, groupId);
    await leaveStudyGroup(me, groupId);
    expect(await prisma.studyWallPixel.count({ where: { groupId } })).toBe(0);
  });

  it('bewaart elke bloem, tekening en elk briefje, ook als het van het eiland verdween', async () => {
    const [me, anna, bram] = people;
    await join(anna, bram);
    const drawing = `1${STUDY_DRAWING_EMPTY.slice(1)}`;
    await leaveStudyNote(anna, groupId, me, { kind: 'bloem', flower: 3 }, 'nl', ago(24 * 60));
    await leaveStudyNote(anna, groupId, me, { kind: 'tekening', drawing }, 'nl', ago(24 * 20));
    await leaveStudyNote(bram, groupId, me, { kind: 'briefje', text: 'Zet door' }, 'nl', ago(1));
    await leaveStudyNote(bram, groupId, me, { kind: 'tekening' }, 'nl', ago(30));
    const { notes } = await studyKeepsakes(request, me);
    expect(notes).toMatchObject([
      { kind: 'briefje', text: 'Zet door', from: { userId: bram, name: 'Lid2' } },
      { kind: 'tekening', drawing },
      { kind: 'bloem', flower: 3, from: { userId: anna } },
    ]);
    expect((await studyKeepsakes(request, anna)).notes).toEqual([]);
    await removeStudyNote(me, notes[1].id, NOW);
    expect((await studyKeepsakes(request, me)).notes).toHaveLength(2);
  });
});
