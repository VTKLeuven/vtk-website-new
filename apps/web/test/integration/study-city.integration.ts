import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { STUDY_LOOK_DEFAULT } from '@/lib/app-api/contract';

vi.mock('@/lib/app-api/push', () => ({
  sendPushToUsers: vi.fn(async (ids: string[]) => ({ sent: ids.length, removed: 0, failed: 0 })),
}));

const { sendPushToUsers } = await import('@/lib/app-api/push');
const { actionMoment, chooseLandmark, landmarkGain, landmarkStates, setStudyTasks, settleBuilds, startStudySession, stopStudySession, updateStudySession } = await import('@/lib/app-api/study');
const { StudyShopError, buyFreeDay, buyStudyItem, newAchievements, saveStudyLook, studyCity, studyShop, wearStudyAvatar } =
  await import('@/lib/app-api/studyCity');
const { clearStudyRuin } = await import('@/lib/app-api/studyRuins');
const { FRIENDS_GROUP_ID, PRAESIDIUM_GROUP_PREFIX, createStudyGroup, inPraesidiumGroup, joinStudyGroup, leaveStudyGroup, memberGroupsOf, rejoinFriendsGroup, studyOverview, updateStudyGroup, visitorsOf } = await import('@/lib/app-api/studyGroups');
const { findVisitor, visitorsOn } = await import('@/lib/app-api/studyVisitors');
const { studyGroupBoard, studyMemberStats, studyStats } = await import('@/lib/app-api/studyStats');
const { addForgottenBreak, deleteStudySitting, editStudySitting, setSittingSubject, shortenStudySitting } = await import('@/lib/app-api/studySittings');
const { demolishStudyBuild, swapStudyBuilds } = await import('@/lib/app-api/studyPlots');
const { notificationPreferences, setNotificationPreference } = await import('@/lib/app-api/notificationPrefs');
const { currentWorkingYear } = await import('@/lib/workingYear');
const { StudyPauseError, replyToPause, sendStudyNudge, studyPause } = await import('@/lib/app-api/studyNudges');
const { examsSoon } = await import('@/lib/app-api/studyExams');
const { leaveStudyNote, studyMemberIsland, studyNotesFor } = await import('@/lib/app-api/studyNotes');
const { grantStudySecretBuilding, listStudySecretBuildings, revokeStudySecretBuilding } = await import('@/lib/app-api/studySecretBuildings');
const { listStudyKringSashes, removeStudyKringSash, setStudyKringSashes } = await import('@/lib/app-api/studyEasterEggs');
const { addFriend, createFriendLink, friendInvite, friendLink } = await import('@/lib/burgieclan/friends');
const { askGroupMember } = await import('@/lib/app-api/studyFriends');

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
    await prisma.studyVisitorFind.deleteMany({ where: { userId: { in: people } } });
    await prisma.studyItem.deleteMany({ where: { userId: { in: people } } });
  });

  afterAll(async () => {
    await prisma.studyGroup.deleteMany({ where: { id: groupId } });
    await prisma.user.deleteMany({ where: { id: { in: people } } });
  });

  it('telt de rest van je sessie voor je volgende bouwwerk zodra het vorige af is (intake #75)', async () => {
    const [lotte] = people;
    const seconds = async (at: Date) =>
      Object.fromEntries((await landmarkStates(lotte, at)).filter((state) => state.seconds > 0).map((state) => [state.key, state]));
    // De bib vraagt 50 uur, en er ontbreekt nog een half uur.
    await prisma.studySession.create({
      data: { userId: lotte, landmark: 'bib', startedAt: after(-9000), endedAt: after(-6000), lastSeenAt: after(-6000), seconds: (50 * 60 - 30) * 60 },
    });
    await chooseLandmark(lotte, 'bib', after(-1));
    await startStudySession(lotte, { mode: 'pomodoro', pomodoro: 0, manualBreaks: true, building: 'cba', subject: 'Analyse' }, START);
    await updateStudySession(lotte, { action: 'heartbeat', subject: 'Mechanica' }, after(40));
    expect((await studyOverview(request, lotte, after(45))).landmark).toBeNull();

    // Op minuut 30 was de bib af; wat erna kwam, gaat mee, ook over de wissel van vak heen.
    await chooseLandmark(lotte, 'imec', after(45));
    const chosen = await studyOverview(request, lotte, after(45));
    expect(chosen).toMatchObject({ landmark: 'imec', session: { subject: 'Mechanica', build: { seconds: 45 * 60, pomodoro: { position: 45 * 60 } } } });
    let states = await seconds(after(45));
    expect(states.bib.completed).toBe(true);
    expect(Math.abs(states.imec.seconds - 15 * 60)).toBeLessThanOrEqual(2);
    states = await seconds(after(60));
    expect(Math.abs(states.imec.seconds - 30 * 60)).toBeLessThanOrEqual(2);

    // Van gedacht veranderen verhuist enkel wat niet van de bib is.
    await chooseLandmark(lotte, 'kasteel', after(60));
    states = await seconds(after(60));
    expect(Object.keys(states).sort()).toEqual(['bib', 'kasteel']);

    const stopped = await stopStudySession(lotte, after(70));
    expect(Math.abs(stopped!.seconds - 70 * 60)).toBeLessThanOrEqual(2);
    // Bij het stoppen vier je wat af raakte.
    expect(await landmarkGain(lotte, stopped!.settled!.id, after(70))).toMatchObject({ key: 'bib', completed: true });
    expect((await studyStats(lotte, 'dag', 0, after(75))).sittings).toHaveLength(1);
  });

  it('knipt een gepauzeerde sessie voor het volgende bouwwerk zonder dat er tijd bijkomt', async () => {
    const [lotte] = people;
    await prisma.studySession.create({
      data: { userId: lotte, landmark: 'bib', startedAt: after(-9000), endedAt: after(-6000), lastSeenAt: after(-6000), seconds: (50 * 60 - 30) * 60 },
    });
    await chooseLandmark(lotte, 'bib', after(-1));
    await startStudySession(lotte, { mode: 'timer', building: 'cba' }, START);
    await updateStudySession(lotte, { action: 'pause' }, after(50));
    const before = (await studyOverview(request, lotte, after(60))).session;
    await chooseLandmark(lotte, 'imec', after(60));
    const session = (await studyOverview(request, lotte, after(60))).session;
    expect(session).toMatchObject({ paused: true });
    expect(Math.abs(session!.build!.seconds - before!.build!.seconds)).toBeLessThanOrEqual(1);
    const states = await landmarkStates(lotte, after(60));
    expect(states.find((state) => state.key === 'bib')?.completed).toBe(true);
    expect(Math.abs((states.find((state) => state.key === 'imec')?.seconds ?? 0) - 21 * 60)).toBeLessThanOrEqual(2);
  });

  it('geeft een hele lijst mensen in één keer het lint van een kring, en vervangt een ander lint', async () => {
    const [lotte, daan, noor] = people;
    const mine = async () =>
      Object.fromEntries((await listStudyKringSashes()).filter((row) => people.includes(row.user.id)).map((row) => [row.user.id, row.key]));
    await setStudyKringSashes([lotte], 'extras.lint_lbk');
    await setStudyKringSashes([lotte, daan, noor, daan], 'extras.lint_apolloon');
    expect(await mine()).toEqual({ [lotte]: 'extras.lint_apolloon', [daan]: 'extras.lint_apolloon', [noor]: 'extras.lint_apolloon' });
    // Eén onbekende in de lijst: dan verandert er niets.
    await expect(setStudyKringSashes([lotte, 'bestaat-niet'], 'extras.lint_lbk')).rejects.toMatchObject({ code: 'INVALID_USER' });
    await expect(setStudyKringSashes([], 'extras.lint_lbk')).rejects.toMatchObject({ code: 'NOTHING_SELECTED' });
    await expect(setStudyKringSashes([lotte], 'extras.koffie')).rejects.toMatchObject({ code: 'INVALID_SASH' });
    await removeStudyKringSash(daan);
    expect(Object.keys(await mine()).sort()).toEqual([lotte, noor].sort());
    for (const id of people) await removeStudyKringSash(id);
  });

  it('zet een vergeten pauze in een pomodoro die nog loopt, zonder de rondes te verschuiven (intake #74)', async () => {
    const [lotte] = people;
    await startStudySession(lotte, { mode: 'pomodoro', pomodoro: 0, building: 'cba' }, START);
    await prisma.studySession.updateMany({ where: { userId: lotte }, data: { focusSeconds: 50 * 60, breakSeconds: 10 * 60 } });
    await updateStudySession(lotte, { action: 'heartbeat' }, after(95));
    // Pauze van minuut 45 tot 80, terwijl de pomodoro er zelf maar een nam van 50 tot 60.
    await addForgottenBreak(lotte, { from: after(45), to: after(80) }, after(95));

    const rows = await prisma.studySession.findMany({ where: { userId: lotte }, orderBy: { startedAt: 'asc' } });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ seconds: 45 * 60, endedReason: 'break', endedAt: after(80), pausedSeconds: 35 * 60 });
    // De tweede ronde begon op minuut 60 en blijft dat doen: haar pauze valt nog altijd op 110.
    expect(rows[1]).toMatchObject({ endedAt: null, startedAt: after(80), cycleOffset: 20 * 60 });

    // Nog eens hetzelfde sturen verandert niets.
    await addForgottenBreak(lotte, { from: after(45), to: after(80) }, after(95));
    expect(await prisma.studySession.count({ where: { userId: lotte } })).toBe(2);

    const [sitting] = (await studyStats(lotte, 'dag', 0, after(95))).sittings ?? [];
    expect(sitting).toMatchObject({ endedAt: null, seconds: 60 * 60, breaks: [] });
    expect(sitting.pauses).toEqual([{ from: after(45).toISOString(), to: after(80).toISOString() }]);

    await updateStudySession(lotte, { action: 'heartbeat' }, after(115));
    const stopped = await stopStudySession(lotte, after(125));
    // 45 minuten, dan van 80 tot 110, en na de pauze van 110 tot 120 nog vijf.
    expect(stopped?.seconds).toBe((45 + 30 + 5) * 60);
  });

  it('begint na een vergeten pauze een nieuwe ronde voor wie zelf pauze neemt, ook over een wissel van vak heen', async () => {
    const [lotte] = people;
    await startStudySession(lotte, { mode: 'pomodoro', pomodoro: 0, manualBreaks: true, building: 'cba', subject: 'Analyse' }, START);
    await updateStudySession(lotte, { action: 'heartbeat', subject: 'Mechanica' }, after(40));
    await addForgottenBreak(lotte, { from: after(30), to: after(50) }, after(60));
    const overview = await studyOverview(request, lotte, after(60));
    expect(overview.session?.build).toMatchObject({ seconds: 40 * 60, pomodoro: { position: 10 * 60, manual: true } });
    const rows = await prisma.studySession.findMany({ where: { userId: lotte }, orderBy: { startedAt: 'asc' } });
    expect(rows.map((row) => [row.subject, row.seconds])).toEqual([['Analyse', 30 * 60], ['Mechanica', 0], ['Mechanica', null]]);

    // Een pauze voor de wissel van vak: de ronde telt nog altijd vanaf het einde van die pauze.
    await prisma.studySession.deleteMany({ where: { userId: lotte } });
    await prisma.studyBuild.deleteMany({ where: { userId: lotte } });
    await startStudySession(lotte, { mode: 'pomodoro', pomodoro: 0, manualBreaks: true, building: 'cba', subject: 'Analyse' }, START);
    await updateStudySession(lotte, { action: 'heartbeat', subject: 'Mechanica' }, after(40));
    await addForgottenBreak(lotte, { from: after(10), to: after(20) }, after(50));
    expect((await studyOverview(request, lotte, after(50))).session?.build).toMatchObject({ seconds: 40 * 60, pomodoro: { position: 30 * 60 } });
  });

  it('laat een vergeten pauze aansluiten op de pauze van nu, en haalt er nooit tijd bij', async () => {
    const [lotte] = people;
    await startStudySession(lotte, { mode: 'timer', building: 'cba' }, START);
    await updateStudySession(lotte, { action: 'pause' }, after(20));
    await updateStudySession(lotte, { action: 'resume' }, after(26));
    await updateStudySession(lotte, { action: 'pause' }, after(60));
    // Je was al om 50 weg, en koos als einde nu.
    await addForgottenBreak(lotte, { from: after(50), to: after(70) }, after(70));
    const paused = await studyOverview(request, lotte, after(75));
    // 20 minuten, de marge van een minuut, en van 26 tot 50.
    expect(paused.session).toMatchObject({ paused: true, build: { seconds: 45 * 60 } });
    await updateStudySession(lotte, { action: 'resume' }, after(80));
    const stopped = await stopStudySession(lotte, after(90));
    expect(stopped?.seconds).toBe(55 * 60);
  });

  it('weigert een vergeten pauze die niet kan', async () => {
    const [lotte] = people;
    await expect(addForgottenBreak(lotte, { from: START, to: after(5) }, after(10))).rejects.toThrow('NOT_FOUND');
    await startStudySession(lotte, { mode: 'timer', building: 'cba' }, START);
    await expect(addForgottenBreak(lotte, { from: after(5), to: after(5) }, after(30))).rejects.toThrow('BAD_RANGE');
    await expect(addForgottenBreak(lotte, { from: after(20), to: after(40) }, after(30))).rejects.toThrow('BAD_RANGE');
    await expect(addForgottenBreak(lotte, { from: after(-20), to: after(-5) }, after(30))).rejects.toThrow('BAD_RANGE');
    await expect(addForgottenBreak(lotte, { from: after(5), to: after(10) }, after(5 * 60))).rejects.toThrow('AWAY');
  });

  it('knipt een pomodoro waarvan je een pauze overslaat, en toont elke pauze apart (intake #68)', async () => {
    const [lotte] = people;
    await startStudySession(lotte, { mode: 'pomodoro', pomodoro: 0, building: 'cba' }, START);
    const { focusSeconds, breakSeconds } = await prisma.studySession.findFirstOrThrow({ where: { userId: lotte } });
    const focus = focusSeconds! / 60;
    const rest = breakSeconds! / 60;
    // De eerste pauze helemaal, de tweede na twee minuten overgeslagen.
    const skippedAt = focus * 2 + rest + 2;
    await updateStudySession(lotte, { action: 'heartbeat' }, after(focus + 1));
    await updateStudySession(lotte, { action: 'skipBreak' }, after(skippedAt));
    await updateStudySession(lotte, { action: 'heartbeat' }, after(skippedAt + 5));
    const stopped = await stopStudySession(lotte, after(skippedAt + 10));
    expect(stopped?.seconds).toBe((focus * 2 + 10) * 60);
    expect((await prisma.studySession.findMany({ where: { userId: lotte } })).every((row) => row.cycleSkip === 0)).toBe(true);
    const [sitting] = (await studyStats(lotte, 'dag', 0, after(skippedAt + 20))).sittings ?? [];
    expect(sitting.breaks).toEqual([
      { from: after(focus).toISOString(), to: after(focus + rest).toISOString() },
      { from: after(focus * 2 + rest).toISOString(), to: after(skippedAt).toISOString() },
    ]);
  });

  it('telt geen minuut bij wanneer het slot wegvalt tijdens een pauze op een ander toestel (intake #68)', async () => {
    const [lotte] = people;
    await startStudySession(lotte, { mode: 'timer', building: 'cba' }, START);
    await updateStudySession(lotte, { action: 'pause' }, after(20));
    // Twee keer geknipt terwijl de pauze loopt: aan en weer uit.
    await updateStudySession(lotte, { action: 'heartbeat', locked: true }, after(30));
    await updateStudySession(lotte, { action: 'heartbeat', locked: false, lockLostAt: after(35).toISOString() }, after(35));
    await updateStudySession(lotte, { action: 'resume' }, after(40));
    // Twintig minuten, de ene minuut marge van de pauze, en tien na het hervatten.
    expect((await stopStudySession(lotte, after(50)))?.seconds).toBe(31 * 60);
  });

  it('verplaatst een gebouw en breekt er een af zonder je tijd of bakstenen te raken (intake #40 en #65)', async () => {
    const [lotte, daan] = people;
    const ids: string[] = [];
    for (const [index, building] of ['cba', 'cba', 'cba'].entries()) {
      const from = index * 70;
      await startStudySession(lotte, { mode: 'timer', building, locked: true }, after(from));
      await updateStudySession(lotte, { action: 'heartbeat', locked: true }, after(from + 60));
      ids.push((await stopStudySession(lotte, after(from + 61)))!.settled!.id);
    }
    const now = after(240);
    const before = await studyCity(lotte, 'dag', 0, now);
    expect(before.builds.map((build) => build.id)).toEqual(ids);

    await swapStudyBuilds(lotte, ids[0], ids[2]);
    expect((await studyCity(lotte, 'dag', 0, now)).builds.map((build) => build.id)).toEqual([ids[2], ids[1], ids[0]]);
    // Nog eens zet alles terug, en van een ander blijf je af.
    await swapStudyBuilds(lotte, ids[0], ids[2]);
    expect((await studyCity(lotte, 'dag', 0, now)).builds.map((build) => build.id)).toEqual(ids);
    await expect(swapStudyBuilds(daan, ids[0], ids[1])).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(demolishStudyBuild(daan, ids[2], now)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await demolishStudyBuild(lotte, ids[2], now);
    await demolishStudyBuild(lotte, ids[2], now);

    const city = await studyCity(lotte, 'dag', 0, now);
    expect(city.builds.map((build) => [build.id, build.building, build.completed])).toEqual([
      [ids[0], 'cba', true],
      [ids[1], 'cba', true],
    ]);
    expect(city.seconds).toBe(before.seconds);
    expect((await studyShop(lotte)).coins).toBe(before.builds.reduce((total, build) => total + build.coins, 0));
  });

  it('bouwt door wanneer het slot wegvalt, en betaalt enkel de tijd met slot', async () => {
    const [lotte] = people;
    await startStudySession(
      lotte,
      { subject: 'Analyse', locked: true, mode: 'timer', building: 'waaiberg', tasks: [{ text: 'Reeks 4', done: false }] },
      START,
    );
    await updateStudySession(lotte, { action: 'heartbeat', locked: true }, after(30));
    await updateStudySession(lotte, { action: 'heartbeat', locked: false, lockLostAt: after(30).toISOString() }, after(31));

    const overview = await studyOverview(request, lotte, after(40));
    expect(overview.session?.build).toMatchObject({ building: 'waaiberg', seconds: 40 * 60, targetSeconds: 45 * 60 });
    const buildId = overview.session!.build!.id;
    await setStudyTasks(lotte, buildId, [{ text: 'Reeks 4', done: true }]);

    const stopped = await stopStudySession(lotte, after(50));
    expect(stopped).toMatchObject({
      seconds: 50 * 60,
      settled: { id: buildId, reward: { time: 6, finished: 1, total: 7 }, tasks: [{ text: 'Reeks 4', done: true }] },
    });
    expect(await prisma.studySession.count({ where: { buildId } })).toBe(2);
    expect((await studyShop(lotte)).coins).toBe(7);
    expect(await newAchievements(lotte, after(50))).toEqual({ achievements: ['first'], tiers: [], earned: [] });
    expect(await newAchievements(lotte, after(51))).toEqual({ achievements: [], tiers: [], earned: [] });

    const city = await studyCity(lotte, 'dag', 0, after(60));
    expect(city).toMatchObject({ seconds: 50 * 60, hasOlder: false, subjects: [{ name: 'Analyse', seconds: 50 * 60 }] });
    expect(city.builds).toMatchObject([{ building: 'waaiberg', completed: true, subject: 'Analyse', coins: 7 }]);
  });

  it('laat enkel wie aangeduid is het verborgen gebouw bouwen, en een ander ziet een gewoon', async () => {
    const [lotte, daan] = people;
    const timer = { subject: 'Analyse', locked: false, mode: 'timer' as const, building: 'triflexkot' };
    await expect(startStudySession(lotte, timer, START)).rejects.toThrow();
    expect((await studyOverview(request, lotte, START)).secretBuildings).toBeUndefined();
    await grantStudySecretBuilding(lotte, 'triflexkot');
    await grantStudySecretBuilding(lotte, 'triflexkot'); // twee keer aanduiden blijft één rij
    expect((await listStudySecretBuildings()).filter((row) => row.user.id === lotte)).toHaveLength(1);
    await expect(grantStudySecretBuilding(lotte, 'cba')).rejects.toMatchObject({ code: 'INVALID_BUILDING' });

    await startStudySession(lotte, timer, START);
    const mine = await studyOverview(request, lotte, after(10));
    expect(mine.secretBuildings).toEqual(['triflexkot']);
    expect(mine.session?.build).toMatchObject({ building: 'triflexkot', targetSeconds: 67 * 60 });
    const seenBy = async (viewer: string) =>
      (await studyOverview(request, viewer, after(10))).groups.find((group) => group.id === groupId)?.members.find((member) => member.userId === lotte)?.building;
    expect(await seenBy(lotte)).toBe('triflexkot');
    expect(await seenBy(daan)).toBe('heverlee');

    for (let minute = 10; minute <= 70; minute += 10) await updateStudySession(lotte, { action: 'heartbeat', locked: false }, after(minute));
    await stopStudySession(lotte, after(68));
    const island = async (viewer: string) => (await studyMemberIsland(request, viewer, groupId, lotte, 'nl', after(80))).builds.map((build) => [build.building, build.completed]);
    expect(await island(daan)).toEqual([['heverlee', true]]);
    await grantStudySecretBuilding(daan, 'triflexkot');
    expect(await island(daan)).toEqual([['triflexkot', true]]);

    await revokeStudySecretBuilding(lotte, 'triflexkot');
    await revokeStudySecretBuilding(daan, 'triflexkot');
    await expect(startStudySession(lotte, timer, after(90))).rejects.toThrow();
  });

  it('laat je van vak wisselen zonder dat het gebouw stopt', async () => {
    const [, daan] = people;
    await startStudySession(daan, { subject: 'Analyse', mode: 'timer', building: 'waaiberg' }, START);
    // In de eerste minuut is het nog een verbetering van je keuze, geen wissel.
    await updateStudySession(daan, { action: 'heartbeat', subject: 'Algebra' }, new Date(START.getTime() + 30_000));
    await updateStudySession(daan, { action: 'heartbeat', subject: 'Mechanica' }, after(30));
    const overview = await studyOverview(request, daan, after(40));
    expect(overview.session).toMatchObject({ subject: 'Mechanica' });
    expect(overview.session?.build).toMatchObject({ building: 'waaiberg', seconds: 40 * 60 });
    const buildId = overview.session!.build!.id;

    await stopStudySession(daan, after(50));
    const rows = await prisma.studySession.findMany({ where: { buildId }, orderBy: { startedAt: 'asc' } });
    expect(rows.map((row) => [row.subject, row.endedReason])).toEqual([
      ['Algebra', 'subject'],
      ['Mechanica', 'user'],
    ]);
    const city = await studyCity(daan, 'dag', 0, after(60));
    expect(city.subjects).toEqual([
      { name: 'Algebra', seconds: 30 * 60 },
      { name: 'Mechanica', seconds: 20 * 60 },
    ]);
    expect(city.builds).toMatchObject([{ building: 'waaiberg', completed: true }]);
  });

  it('geeft een keer achteraf een vak, zonder een gekozen vak te overschrijven', async () => {
    const [lotte, daan] = people;
    await startStudySession(lotte, { mode: 'stopwatch' }, START);
    const forgot = (await stopStudySession(lotte, after(40)))!.settled!.id;
    await setSittingSubject(lotte, forgot, ' Fysica ');
    expect((await prisma.studySession.findMany({ where: { buildId: forgot } })).map((row) => row.subject)).toEqual(['Fysica']);
    await expect(setSittingSubject(daan, forgot, 'Algebra')).rejects.toThrow('NOT_FOUND');

    // Gewisseld van vak: enkel wat nog geen vak had, krijgt het.
    await startStudySession(lotte, { mode: 'timer', building: 'cba' }, after(60));
    await updateStudySession(lotte, { action: 'heartbeat', subject: 'Mechanica' }, after(80));
    const mixed = (await stopStudySession(lotte, after(100)))!.settled!.id;
    await setSittingSubject(lotte, mixed, 'Analyse');
    const rows = await prisma.studySession.findMany({ where: { buildId: mixed }, orderBy: { startedAt: 'asc' } });
    expect(rows.map((row) => row.subject)).toEqual(['Analyse', 'Mechanica']);
    // Had alles al een vak, dan is het een verbetering voor de hele keer.
    await setSittingSubject(lotte, mixed, 'Algebra');
    expect((await prisma.studySession.findMany({ where: { buildId: mixed } })).map((row) => row.subject)).toEqual(['Algebra', 'Algebra']);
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

  it('telt een pauze en een stop zonder netwerk vanaf wanneer ze echt gebeurden', async () => {
    const [lotte] = people;
    await startStudySession(lotte, { mode: 'timer', building: 'hal' }, START);
    await updateStudySession(lotte, { action: 'heartbeat' }, after(10));
    // Zonder netwerk gepauzeerd op 20 en hervat op 30, gestopt op 50; pas op 90 weer bereik.
    const at = async (minutes: number) => actionMoment(lotte, after(minutes).toISOString(), after(90));
    await updateStudySession(lotte, { action: 'pause' }, await at(20));
    await updateStudySession(lotte, { action: 'resume' }, await at(30));
    const stopped = await stopStudySession(lotte, await at(50));
    // 50 minuten min een pauze van 10, waarvan de eerste minuut marge is.
    expect(stopped?.seconds).toBe(41 * 60);
    // Een moment voor het laatste levensteken telt niet.
    await startStudySession(lotte, { mode: 'timer', building: 'hal' }, after(100));
    await updateStudySession(lotte, { action: 'heartbeat' }, after(120));
    expect(await actionMoment(lotte, after(105).toISOString(), after(130))).toEqual(after(120));
  });

  it('laat een werf staan, en bewaart niets van een paar minuten', async () => {
    const [lotte] = people;
    await startStudySession(lotte, { mode: 'timer', building: 'hal' }, START);
    await stopStudySession(lotte, after(40));
    await startStudySession(lotte, { mode: 'timer', building: 'hal' }, after(60));
    expect((await stopStudySession(lotte, after(63)))?.settled).toBeNull();
    const { builds, seconds } = await studyCity(lotte, 'dag', 0, after(70));
    expect(builds).toMatchObject([{ building: 'hal', completed: false, seconds: 2400, coins: 0 }]);
    expect(seconds).toBe(43 * 60);
  });

  it('telt elke sessie na je keuze mee voor je grote bouwwerk', async () => {
    const [lotte] = people;
    const bib = async (at: Date) => (await landmarkStates(lotte, at)).find((state) => state.key === 'bib');
    // Tijd van voor de keuze telt niet mee.
    await startStudySession(lotte, { mode: 'timer', building: 'kot' }, START);
    await stopStudySession(lotte, after(30));
    await chooseLandmark(lotte, 'bib', after(31));
    expect(await bib(after(31))).toEqual({ key: 'bib', seconds: 0, completed: false });

    // Een wissel van het slot knipt de sessie, en de tijd blijft voor hetzelfde bouwwerk.
    await startStudySession(lotte, { locked: true, mode: 'timer', building: 'cba' }, after(40));
    await updateStudySession(lotte, { action: 'heartbeat', locked: false }, after(60));
    const running = await studyOverview(request, lotte, after(70));
    expect(running).toMatchObject({ landmark: 'bib' });
    expect(running.landmarks?.find((state) => state.key === 'bib')?.seconds).toBe(30 * 60);
    const stopped = await stopStudySession(lotte, after(100));
    expect(await landmarkGain(lotte, stopped!.settled!.id, after(100))).toMatchObject({ key: 'bib', seconds: 3600, added: 3600 });

    // Naar een ander bouwwerk en terug: de uren blijven staan.
    await chooseLandmark(lotte, 'stadhuis', after(101));
    expect((await studyOverview(request, lotte, after(102))).landmark).toBe('stadhuis');
    await chooseLandmark(lotte, 'bib', after(103));
    expect((await bib(after(103)))?.seconds).toBe(3600);

    // 49 uur later is ze af. Daarna telt een sessie nergens meer voor, en kan je ze niet opnieuw kiezen.
    await prisma.studySession.createMany({
      data: Array.from({ length: 7 }, (_, index) => ({
        userId: lotte,
        landmark: 'bib',
        startedAt: after(200 + index),
        endedAt: after(700 + index),
        lastSeenAt: after(700 + index),
        seconds: 7 * 3600,
      })),
    });
    expect(await bib(after(800))).toEqual({ key: 'bib', seconds: 50 * 3600, completed: true });
    expect((await studyOverview(request, lotte, after(800))).landmark).toBeNull();
    await startStudySession(lotte, {}, after(810));
    expect((await prisma.studySession.findFirst({ where: { userId: lotte, endedAt: null } }))?.landmark).toBeNull();
    // Kiezen terwijl je bezig bent: de lopende sessie telt mee.
    await chooseLandmark(lotte, 'imec', after(820));
    await chooseLandmark(lotte, 'bib', after(821));
    await stopStudySession(lotte, after(830));
    const city = await studyCity(lotte, 'dag', 0, after(831));
    expect(city.landmarks).toEqual([
      { key: 'bib', seconds: 50 * 3600, completed: true },
      { key: 'imec', seconds: 20 * 60, completed: false },
    ]);
    // In Brussel is het al na middernacht: gisteren stond enkel de bib er, eergisteren niets.
    expect((await studyCity(lotte, 'dag', 1, after(831))).landmarks).toMatchObject([{ key: 'bib' }]);
    expect((await studyCity(lotte, 'dag', 2, after(831))).landmarks).toEqual([]);
  });

  it('laat geen werf staan van een bouwwerk waar je enkel naar keek', async () => {
    const [lotte] = people;
    await chooseLandmark(lotte, 'bib', START);
    await startStudySession(lotte, { locked: true, mode: 'timer', building: 'cba' }, after(1));
    await chooseLandmark(lotte, 'imec', after(20));
    // Het slot gaat open: de sessie wordt geknipt terwijl imec gekozen is.
    await updateStudySession(lotte, { action: 'heartbeat', locked: false }, after(25));
    await chooseLandmark(lotte, 'bib', after(30));
    await stopStudySession(lotte, after(61));
    expect((await landmarkStates(lotte, after(62))).filter((state) => state.seconds > 0)).toEqual([
      { key: 'bib', seconds: 3600, completed: false },
    ]);

    // Een kwartier voor imec van vroeger: enkel een werf zolang imec je keuze is.
    await prisma.studySession.create({
      data: { userId: lotte, landmark: 'imec', startedAt: after(70), endedAt: after(85), lastSeenAt: after(85), seconds: 900 },
    });
    expect((await studyCity(lotte, 'dag', 0, after(90))).landmarks).toMatchObject([{ key: 'bib' }]);
    await chooseLandmark(lotte, 'imec', after(91));
    expect((await studyCity(lotte, 'dag', 0, after(92))).landmarks).toMatchObject([{ key: 'bib' }, { key: 'imec' }]);
    await chooseLandmark(lotte, null, after(93));
    expect((await studyCity(lotte, 'dag', 0, after(94))).landmarks).toMatchObject([{ key: 'bib' }]);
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
    expect((await stopStudySession(lotte, after(82)))?.settled?.reward.total).toBe(0);
    const { builds } = await studyCity(lotte, 'dag', 0, after(70));
    expect(['begijnhof', 'totem']).toContain(builds[0].building);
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

    // Elke stijl koop je apart, en pas met de gewone erbij. Zonder gaat er niets af.
    await prisma.studyProfile.update({ where: { userId: lotte }, data: { coins: 600 } });
    await expect(buyStudyItem(lotte, 'avatar:panda.bamboe')).rejects.toThrow(new StudyShopError('NOT_OWNED'));
    expect((await studyShop(lotte)).coins).toBe(600);
    await buyStudyItem(lotte, 'avatar:panda');
    await expect(wearStudyAvatar(lotte, 'panda.bamboe')).rejects.toThrow(new StudyShopError('NOT_OWNED'));
    await buyStudyItem(lotte, 'avatar:panda.bamboe');
    await buyStudyItem(lotte, 'avatar:panda.bamboe');
    expect((await studyShop(lotte)).coins).toBe(250);
    await wearStudyAvatar(lotte, 'panda.bamboe');
    expect((await studyShop(lotte)).avatar).toBe('panda.bamboe');
    await expect(wearStudyAvatar(lotte, 'panda.gluurt')).rejects.toThrow(new StudyShopError('NOT_OWNED'));
    await expect(wearStudyAvatar(lotte, 'panda.draak')).rejects.toThrow(new StudyShopError('NOT_OWNED'));
    await expect(buyStudyItem(lotte, 'avatar:panda.draak')).rejects.toThrow(new StudyShopError('UNKNOWN_ITEM'));
    // Samen in een lijst mag ook, maar enkel als het saldo voor allebei volstaat.
    await expect(buyStudyItem(lotte, ['avatar:eend', 'avatar:eend.piraat'])).rejects.toThrow(new StudyShopError('NOT_ENOUGH_COINS'));
    await prisma.studyProfile.update({ where: { userId: lotte }, data: { coins: 320 } });
    await buyStudyItem(lotte, ['avatar:eend.piraat', 'avatar:eend']);
    expect((await studyShop(lotte)).coins).toBe(0);
    // Bij een verdiende avatar koop je de stijlen pas als je hem verdiend hebt.
    await prisma.studyProfile.update({ where: { userId: lotte }, data: { coins: 200 } });
    await expect(buyStudyItem(lotte, 'avatar:bibliothecaris.kar')).rejects.toThrow(new StudyShopError('NOT_OWNED'));
    await prisma.studyItem.create({ data: { userId: lotte, item: 'avatar:bibliothecaris', price: 0 } });
    await buyStudyItem(lotte, 'avatar:bibliothecaris.kar');
    await wearStudyAvatar(lotte, 'bibliothecaris.kar');
    expect(await studyShop(lotte)).toMatchObject({ coins: 0, avatar: 'bibliothecaris.kar' });

    await wearStudyAvatar(lotte, 'uil');
    const overview = await studyOverview(request, people[1], START);
    expect(overview.groups.find((g) => g.id === groupId)!.members.find((m) => m.userId === lotte)?.avatar).toBe('uil');
  });

  it('koopt een lijst helemaal of niet, en zet de gratis stukken van je figuur niet in owned', async () => {
    const [lotte] = people;
    await prisma.studyProfile.create({ data: { userId: lotte, coins: 160 } });

    // 40 en 150 is meer dan 160: er komt niets bij en er gaat niets af.
    await expect(buyStudyItem(lotte, ['look:extras.koffie', 'look:extras.robotje'])).rejects.toThrow(
      new StudyShopError('NOT_ENOUGH_COINS')
    );
    await expect(buyStudyItem(lotte, ['look:extras.koffie', 'look:top.bestaat'])).rejects.toThrow(
      new StudyShopError('UNKNOWN_ITEM')
    );
    // Het lint is niet te koop.
    await expect(buyStudyItem(lotte, 'look:extras.lint')).rejects.toThrow(new StudyShopError('UNKNOWN_ITEM'));
    expect(await prisma.studyItem.count({ where: { userId: lotte } })).toBe(0);
    expect((await studyShop(lotte)).coins).toBe(160);

    // Wat gratis is, kost niets en staat niet in owned; twee keer hetzelfde is één keer.
    await buyStudyItem(lotte, ['look:extras.koffie', 'look:top.tshirt_wit', 'look:extras.koffie']);
    const shop = await studyShop(lotte);
    expect(shop.coins).toBe(120);
    expect(shop.owned.filter((item) => item.startsWith('look:'))).toEqual(['look:extras.koffie']);
    expect(shop.owned).toEqual(expect.arrayContaining(['avatar:uil', 'theme:gewoon']));
    expect(shop.praesidium).toBe(false);

    // Wat je al hebt, slaat een lijst over: enkel de bril wordt betaald.
    await buyStudyItem(lotte, ['look:extras.koffie', 'look:glasses.veiligheid']);
    expect((await studyShop(lotte)).coins).toBe(80);

    // Dezelfde lijst twee keer tegelijk: één keer gekocht en één keer betaald, en geen fout.
    const twice = await Promise.allSettled([
      buyStudyItem(lotte, ['look:shoes.geel', 'look:shoes.rood']),
      buyStudyItem(lotte, ['look:shoes.rood', 'look:shoes.geel']),
    ]);
    expect(twice.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect((await studyShop(lotte)).coins).toBe(0);
    expect(await prisma.studyItem.count({ where: { userId: lotte } })).toBe(4);
  });

  it('bewaart je figuur enkel met wat van jou is, en doet hem pas aan wanneer er een is', async () => {
    const [lotte, daan] = people;
    const lotteIn = async (viewer: string) =>
      (await studyOverview(request, viewer, START)).groups
        .find((g) => g.id === groupId)!
        .members.find((m) => m.userId === lotte)!;

    await expect(wearStudyAvatar(lotte, 'figuur')).rejects.toThrow(new StudyShopError('NO_LOOK'));
    await prisma.studyProfile.create({ data: { userId: lotte, coins: 100 } });
    await expect(wearStudyAvatar(lotte, 'figuur')).rejects.toThrow(new StudyShopError('NO_LOOK'));
    expect((await studyShop(lotte)).look).toBeNull();
    expect((await studyOverview(request, lotte, START)).look).toBeNull();
    expect(await lotteIn(daan)).not.toHaveProperty('look');

    // Het haar en de bril zijn gratis, het T-shirt en de koffie niet.
    const look = {
      ...STUDY_LOOK_DEFAULT,
      body: 'vrouw' as const,
      hair: 'pony',
      top: 'tshirt_vtk',
      extras: ['koffie'],
      glasses: 'rond',
    };
    await expect(saveStudyLook(lotte, look)).rejects.toThrow(new StudyShopError('NOT_OWNED'));
    await expect(saveStudyLook(lotte, { ...look, top: 'jeans' })).rejects.toThrow(new StudyShopError('BAD_LOOK'));
    await buyStudyItem(lotte, 'look:top.tshirt_vtk');
    // Eén van de twee is niet genoeg.
    await expect(saveStudyLook(lotte, look)).rejects.toThrow(new StudyShopError('NOT_OWNED'));
    await buyStudyItem(lotte, ['look:extras.koffie']);
    await saveStudyLook(lotte, look);
    expect((await studyShop(lotte)).look).toEqual(look);
    // Het lint is enkel voor wie op een post staat of stond.
    await expect(saveStudyLook(lotte, { ...look, extras: ['koffie', 'lint'] })).rejects.toThrow(
      new StudyShopError('NOT_OWNED')
    );

    // Ook zonder hem te dragen staat ze op de groepsfoto: de anderen zien haar figuur.
    expect((await studyOverview(request, lotte, START)).look).toEqual(look);
    expect(await lotteIn(daan)).toMatchObject({ avatar: null, look });

    await wearStudyAvatar(lotte, 'figuur');
    expect((await studyShop(lotte)).avatar).toBe('figuur');
    expect(await lotteIn(daan)).toMatchObject({ avatar: 'figuur', look });

    // Een stuk dat er niet meer is, of een schaal die korter werd: dat wordt het gewone.
    await prisma.studyProfile.update({
      where: { userId: lotte },
      data: { look: { ...look, top: 'bestaat', height: 12 } },
    });
    const repaired = { ...look, top: STUDY_LOOK_DEFAULT.top, height: STUDY_LOOK_DEFAULT.height };
    expect((await studyShop(lotte)).look).toEqual(repaired);
    expect((await lotteIn(daan)).look).toEqual(repaired);

    await wearStudyAvatar(lotte, null);
    expect(await lotteIn(daan)).toMatchObject({ avatar: null, look: repaired });
  });

  it('ruimt een ruïne voor tien bakstenen, één keer, en enkel een werf die niet af is', async () => {
    const [lotte, daan] = people;
    await startStudySession(lotte, { mode: 'timer', building: 'hal' }, START);
    await stopStudySession(lotte, after(40));
    await startStudySession(lotte, { mode: 'timer', building: 'kot' }, after(45));
    await stopStudySession(lotte, after(80));
    const [ruin, done] = (await studyCity(lotte, 'dag', 0, after(90))).builds;
    expect([ruin.completed, done.completed]).toEqual([false, true]);
    const purse = (coins: number) =>
      prisma.studyProfile.upsert({ where: { userId: lotte }, update: { coins }, create: { userId: lotte, coins } });

    await purse(9);
    await expect(clearStudyRuin(lotte, ruin.id, after(91))).rejects.toThrow(new StudyShopError('NOT_ENOUGH_COINS'));
    expect((await studyCity(lotte, 'dag', 0, after(91))).builds).toHaveLength(2);

    await purse(25);
    await expect(clearStudyRuin(lotte, done.id, after(92))).rejects.toThrow(new StudyShopError('NOT_A_RUIN'));
    await expect(clearStudyRuin(daan, ruin.id, after(92))).rejects.toThrow(new StudyShopError('NOT_A_RUIN'));
    expect(await clearStudyRuin(lotte, ruin.id, after(93))).toEqual({ coins: 15 });
    expect(await clearStudyRuin(lotte, ruin.id, after(94))).toEqual({ coins: 15 });

    const city = await studyCity(lotte, 'dag', 0, after(95));
    expect(city.builds.map((build) => build.id)).toEqual([done.id]);
    // De tijd van de ruïne blijft meetellen.
    expect(city.seconds).toBe(75 * 60);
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

  /** Het laatste bericht, in een taal: een bericht kan per taal verschillen. */
  const lastPush = (locale: 'nl' | 'en' = 'nl') => {
    const content = vi.mocked(sendPushToUsers).mock.lastCall?.[1];
    return typeof content === 'function' ? content(locale) : content;
  };

  it('begrenst de berichten, en weigert wie niet in de groep zit', async () => {
    const [lotte, daan, noor] = people;
    const send = (from: string, input: Parameters<typeof sendStudyNudge>[2], at: Date) =>
      sendStudyNudge(from, groupId, input, 'nl', at);

    await expect(send(noor, { kind: 'nudge', userId: lotte }, START)).rejects.toThrow('NOT_FOUND');
    await expect(send(lotte, { kind: 'cheer', userId: noor }, START)).rejects.toThrow('NOT_FOUND');
    // Pauze vragen kan ook wie zelf niet bezig is (16 december 2026).
    await send(daan, { kind: 'pause' }, after(-60));
    expect(vi.mocked(sendPushToUsers).mock.lastCall?.[0]).toEqual([lotte]);
    await expect(send(lotte, { kind: 'nudge', userId: daan }, new Date('2026-12-03T22:30:00Z'))).rejects.toThrow('QUIET_HOURS');

    await send(lotte, { kind: 'nudge', userId: daan }, START);
    expect(vi.mocked(sendPushToUsers).mock.lastCall?.[0]).toEqual([daan]);
    // `por=1` laat de app de kat tonen.
    expect(lastPush()).toMatchObject({ title: 'Zou jij niet moeten studeren? 🤨', path: '/studies?tab=blokken&por=1' });
    await expect(send(lotte, { kind: 'nudge', userId: daan }, after(60))).rejects.toThrow('TOO_SOON');

    await startStudySession(lotte, {}, START);
    await expect(send(daan, { kind: 'nudge', userId: lotte }, after(1))).rejects.toThrow('IS_STUDYING');
    await send(daan, { kind: 'cheer', userId: lotte }, after(1));
    const { pauseId } = await send(lotte, { kind: 'pause' }, after(1));
    expect(vi.mocked(sendPushToUsers).mock.lastCall?.[0]).toEqual([daan]);
    expect(lastPush()).toMatchObject({ title: 'Lotte vraagt om pauze te nemen', path: `/studies/pauze/${pauseId}` });
    expect(lastPush('en')).toMatchObject({ title: 'Lotte asks for a break' });
    await expect(send(lotte, { kind: 'pause' }, after(2))).rejects.toThrow('TOO_SOON');
  });

  it('laat weten wie er naar de pauze komt, en zegt het aan wie ze vroeg', async () => {
    const [lotte, daan, noor] = people;
    await startStudySession(lotte, {}, START);
    const { pauseId } = await sendStudyNudge(lotte, groupId, { kind: 'pause' }, 'nl', after(31));
    expect(pauseId).toBeTruthy();
    const id = pauseId!;

    await expect(replyToPause(lotte, id, true, 'nl', after(32))).rejects.toThrow(new StudyPauseError('OWN_PAUSE'));
    await expect(replyToPause(noor, id, true, 'nl', after(32))).rejects.toThrow(new StudyPauseError('NOT_FOUND'));
    await expect(studyPause(noor, id, 'nl')).rejects.toThrow(new StudyPauseError('NOT_FOUND'));

    vi.mocked(sendPushToUsers).mockClear();
    const pause = await replyToPause(daan, id, true, 'nl', after(32));
    expect(pause).toMatchObject({ fromId: lotte, fromName: 'Lotte', fromFullName: 'Lotte Peeters', groupName: `Kot ${tag}`, coming: [{ userId: daan, name: 'Daan', fullName: 'Daan Maes' }] });
    expect(vi.mocked(sendPushToUsers).mock.lastCall?.[0]).toEqual([lotte]);
    expect(lastPush()).toMatchObject({ title: 'Daan komt eraan', path: `/studies/pauze/${id}` });

    // Een tweede tik zegt het niet nog eens.
    await replyToPause(daan, id, true, 'nl', after(33));
    expect(sendPushToUsers).toHaveBeenCalledTimes(1);

    const group = (await studyOverview(request, lotte, after(34))).groups.find((item) => item.id === groupId);
    expect(group?.breakRequest).toMatchObject({ id, coming: [{ userId: daan }] });
    expect((await studyOverview(request, lotte, after(62))).groups.find((item) => item.id === groupId)?.breakRequest).toBeNull();

    expect((await replyToPause(daan, id, false, 'nl', after(35))).coming).toEqual([]);
    await expect(replyToPause(daan, id, true, 'nl', after(61))).rejects.toThrow(new StudyPauseError('PAUSE_OVER'));
    expect((await studyPause(daan, id, 'nl')).coming).toEqual([]);
  });

  it('betaalt een easter egg een keer per dag, en de eerste keer het meest', async () => {
    const [lotte] = people;
    const now = new Date('2026-12-03T12:00:00Z');
    const [key, other] = visitorsOn(lotte, '2026-12-03');
    expect(other).not.toBe(key);
    const twice = await Promise.all([findVisitor(lotte, key, now), findVisitor(lotte, key, now)]);
    expect(twice.map((find) => find.coins).sort()).toEqual([0, 5]);
    expect((await studyShop(lotte)).coins).toBe(5);

    const city = await studyCity(lotte, 'week', 0, now);
    expect(city.visitors).toEqual([{ key, found: true }, { key: other, found: false }]);
    expect((await studyCity(lotte, 'week', 1, now)).visitors).toBeUndefined();

    // Zes dagen later loopt dezelfde weer langs; daartussen niet.
    await expect(findVisitor(lotte, key, new Date('2026-12-04T12:00:00Z'))).rejects.toThrow('NOT_HERE');
    expect(await findVisitor(lotte, key, new Date('2026-12-09T12:00:00Z'))).toMatchObject({ coins: 1, first: false, balance: 6 });
  });

  it('toont je cijfers, en de groep per week en maand tot ze begon', async () => {
    const [lotte, daan, noor] = people;
    const rows = [
      [lotte, '2026-12-03T10:00:00Z', 2, 'Analyse'],
      [lotte, '2026-12-03T19:30:00Z', 1, 'Chemie'],
      [lotte, '2026-11-25T10:00:00Z', 5, 'Analyse'],
      [daan, '2026-11-24T10:00:00Z', 4, null],
    ] as const;
    for (const [userId, at, hours, subject] of rows) {
      const startedAt = new Date(at);
      const endedAt = new Date(startedAt.getTime() + hours * 3600_000);
      await prisma.studySession.create({ data: { userId, subject, startedAt, endedAt, lastSeenAt: endedAt, seconds: hours * 3600 } });
    }
    const now = new Date('2026-12-04T12:00:00Z');
    const stats = await studyStats(lotte, 'week', 0, now);
    expect(stats).toMatchObject({ seconds: 3 * 3600, previousSeconds: 5 * 3600, sessions: 2, longestSeconds: 2 * 3600, hasOlder: true });
    expect(stats.days).toHaveLength(7);
    expect(stats.days[3]).toEqual({ date: '2026-12-03', seconds: 3 * 3600, goalMet: false });
    // 11 tot 13 uur en 20:30 tot 21:30 in Brussel.
    expect([stats.hours[11], stats.hours[12], stats.hours[20], stats.hours[21]]).toEqual([3600, 3600, 1800, 1800]);
    expect(stats.allTime).toMatchObject({ seconds: 8 * 3600, days: 2 });

    await prisma.studyGroup.update({ where: { id: groupId }, data: { createdAt: new Date('2026-11-25T08:00:00Z') } });
    const board = (period: 'dag' | 'week' | 'maand', back: number) => studyGroupBoard(lotte, groupId, period, back, 'nl', now);
    expect(await board('week', 1)).toMatchObject({ from: '2026-11-23', seconds: 9 * 3600, hasOlder: false, posts: [] });
    expect((await board('week', 0)).hasOlder).toBe(true);
    expect((await board('maand', 1)).members).toContainEqual({ userId: daan, seconds: 4 * 3600 });
    expect((await board('maand', 2)).seconds).toBe(0);
    // Terugbladeren per dag toont de vogels van die dag, niet die van vandaag (22 december 2026).
    expect(await board('dag', 9)).toMatchObject({
      from: '2026-11-25',
      birds: {
        early: { userId: lotte, at: '2026-11-25T10:00:00.000Z' },
        late: { userId: lotte, at: '2026-11-25T15:00:00.000Z' },
        long: { userId: lotte, seconds: 5 * 3600 },
        goal: { userId: lotte, at: '2026-11-25T14:00:00.000Z' },
      },
    });
    expect((await board('dag', 2)).birds).toEqual({ early: null, late: null, long: null, goal: null });
    expect((await board('dag', 0)).birds).toBeUndefined();
    expect((await board('week', 1)).birds).toBeUndefined();
    await expect(studyGroupBoard(noor, groupId, 'week', 1, 'nl', now)).rejects.toThrow('NOT_FOUND');
  });

  it('kort een vergeten timer in en gooit een keer weg, met de muntjes erbij', async () => {
    const [lotte] = people;
    await startStudySession(lotte, { locked: true, mode: 'timer', building: 'kot' }, START);
    await updateStudySession(lotte, { action: 'heartbeat' }, after(170));
    const stopped = await stopStudySession(lotte, after(180));
    const buildId = stopped!.settled!.id;
    const before = (await studyShop(lotte)).coins;
    expect(before).toBeGreaterThan(30);

    await expect(shortenStudySitting(lotte, buildId, 181 * 60, after(200))).rejects.toThrow('TOO_LONG');
    const shorter = await shortenStudySitting(lotte, buildId, 30 * 60, after(200));
    expect(shorter.seconds).toBe(30 * 60);
    expect(shorter.coins).toBe(before - shorter.coinsLost);
    expect(shorter.coinsLost).toBeGreaterThan(0);
    const session = await prisma.studySession.findFirstOrThrow({ where: { buildId } });
    expect(session.seconds).toBe(30 * 60);
    expect(session.endedAt).toEqual(after(30));
    const stats = await studyStats(lotte, 'dag', 0, after(200));
    expect(stats.seconds).toBe(30 * 60);
    expect(stats.sittings).toMatchObject([{ id: buildId, seconds: 30 * 60, mode: 'timer' }]);

    const gone = await deleteStudySitting(lotte, buildId, after(210));
    expect(gone.coins).toBe(0);
    expect(await prisma.studySession.count({ where: { userId: lotte } })).toBe(0);
    await expect(deleteStudySitting(lotte, buildId, after(211))).rejects.toThrow('NOT_FOUND');
  });

  it('bewaart wanneer een pauze viel, en past begin en einde aan zonder bakstenen voor tijd erbij', async () => {
    const [lotte] = people;
    await startStudySession(lotte, { locked: true, mode: 'timer', building: 'kot' }, START);
    await updateStudySession(lotte, { action: 'pause' }, after(30));
    await updateStudySession(lotte, { action: 'resume' }, after(50));
    await updateStudySession(lotte, { action: 'heartbeat' }, after(170));
    const stopped = await stopStudySession(lotte, after(180));
    const buildId = stopped!.settled!.id;
    const row = await prisma.studySession.findFirstOrThrow({ where: { buildId } });
    // De marge van een minuut met slot is nul: de pauze loopt van 30 tot 50.
    expect(row.pauses).toEqual([[after(30).getTime(), after(50).getTime()]]);
    const stats = await studyStats(lotte, 'dag', 0, after(200));
    expect(stats.longestSeconds).toBe(130 * 60);
    expect(stats.sittings?.[0]).toMatchObject({ pausedSeconds: 20 * 60, pauses: [{ from: after(30).toISOString(), to: after(50).toISOString() }] });

    const before = (await studyShop(lotte)).coins;
    await expect(editStudySitting(lotte, buildId, { startedAt: after(10), endedAt: after(5) }, after(200))).rejects.toThrow('BAD_RANGE');
    await expect(editStudySitting(lotte, buildId, { startedAt: START, endedAt: after(300) }, after(200))).rejects.toThrow('BAD_RANGE');

    // Een half uur vroeger begonnen: tijd erbij, geen bakstenen erbij.
    const longer = await editStudySitting(lotte, buildId, { startedAt: after(-30), endedAt: after(180) }, after(200));
    expect(longer).toMatchObject({ seconds: 190 * 60, coinsLost: 0, coins: before });
    const extra = await prisma.studySession.findFirstOrThrow({ where: { buildId, endedReason: 'edit' } });
    expect(extra).toMatchObject({ locked: false, startedAt: after(-30), endedAt: START, seconds: 30 * 60 });

    // Korter dan het was: de pauze valt mee weg en de bakstenen van die tijd ook.
    const shorter = await editStudySitting(lotte, buildId, { startedAt: START, endedAt: after(40) }, after(200));
    expect(shorter.seconds).toBe(30 * 60);
    expect(shorter.coinsLost).toBeGreaterThan(0);
    expect(await prisma.studySession.count({ where: { buildId } })).toBe(1);
    expect((await prisma.studySession.findFirstOrThrow({ where: { buildId } })).pauses).toEqual([[after(30).getTime(), after(40).getTime()]]);

    await startStudySession(lotte, { locked: true, mode: 'timer', building: 'kot' }, after(60));
    await stopStudySession(lotte, after(70));
    await expect(editStudySitting(lotte, buildId, { startedAt: START, endedAt: after(65) }, after(200))).rejects.toThrow('OVERLAP');
  });

  it('toont de cijfers van een groepsgenoot, zonder verborgen vak, met de toegelaten apps', async () => {
    const [lotte, daan, noor] = people;
    await startStudySession(daan, { subject: 'Geheim', subjectHidden: true, locked: true, allowedApps: ['Spotify'], allowedAppCount: 1 }, START);
    await stopStudySession(daan, after(45));
    const stats = await studyMemberStats(lotte, groupId, daan, 'dag', 0, 'nl', after(60));
    expect(stats).toMatchObject({
      seconds: 45 * 60,
      sessions: 1,
      longestSeconds: 45 * 60,
      firstStart: START.toISOString(),
      lastEnd: after(45).toISOString(),
      subjects: [{ name: null, seconds: 45 * 60 }],
      allowedApps: { names: ['Spotify'], count: 1 },
    });
    await expect(studyMemberStats(lotte, groupId, noor, 'dag', 0, 'nl', after(60))).rejects.toThrow('NOT_FOUND');
  });

  it('stuurt uit de praesidiumgroep niets als je het uitzet; een bezoek wel', async () => {
    const [lotte, daan, noor] = people;
    const year = currentWorkingYear();
    const post = await prisma.group.create({
      data: { code: `POST_${tag}`, slug: `post-${tag}`, nameNl: 'Post', nameEn: 'Post', type: 'PRAESIDIUM' },
      select: { id: true },
    });
    try {
      await prisma.groupMembership.createMany({ data: [lotte, noor].map((userId) => ({ userId, groupId: post.id, year })) });
      expect(await inPraesidiumGroup(lotte)).toBe(true);
      expect(await inPraesidiumGroup(daan)).toBe(false);
      const send = () => sendStudyNudge(lotte, `${PRAESIDIUM_GROUP_PREFIX}${year}`, { kind: 'nudge', userId: noor }, 'nl', START);

      // Standaard aan; wie het uitzet, krijgt niets.
      expect((await notificationPreferences(noor)).find((entry) => entry.topic === 'study.praesidium')?.enabled).toBe(true);
      await setNotificationPreference(noor, 'study.praesidium', false);
      expect(await send()).toEqual({ sent: 0 });
      expect(sendPushToUsers).not.toHaveBeenCalled();

      // Een bezoek wel: dat volgt enkel `study.visit`, ook uit de praesidiumgroep.
      await leaveStudyNote(lotte, `${PRAESIDIUM_GROUP_PREFIX}${year}`, noor, { kind: 'bloem', flower: 3 }, 'nl', START);
      expect(sendPushToUsers).toHaveBeenCalledWith([noor], expect.any(Function));
      const message = vi.mocked(sendPushToUsers).mock.calls[0][1] as (locale: 'nl' | 'en') => { title: string };
      expect(message('en').title).toBe('Lotte came by');
      expect(message('nl').title).toBe('Lotte was op bezoek');
      vi.mocked(sendPushToUsers).mockClear();

      // Het telde ook niet mee voor de grens van één per dag.
      await setNotificationPreference(noor, 'study.praesidium', true);
      expect(await send()).toEqual({ sent: 1 });
      await expect(send()).rejects.toThrow('TOO_SOON');
    } finally {
      await prisma.groupMembership.deleteMany({ where: { groupId: post.id } });
      await prisma.group.delete({ where: { id: post.id } });
    }
  });

  it('zet enkel initialen bij wie meer dan één naamgenoot op bezoek kan krijgen (intake #77)', async () => {
    const [lotte, daan, noor] = people;
    const now = new Date('2026-12-29T11:00:00.000Z');
    const year = currentWorkingYear();
    const extra: string[] = [];
    const person = async (name: string) => {
      const { id } = await prisma.user.create({ data: { name, email: `${randomUUID()}@example.test` }, select: { id: true } });
      extra.push(id);
      return id;
    };
    const befriend = (one: string, other: string) => {
      const [userAId, userBId] = [one, other].sort();
      return prisma.planningFriendship.create({ data: { userAId, userBId } });
    };
    const pushTitle = (userId: string) => {
      const call = vi.mocked(sendPushToUsers).mock.calls.find(([ids]) => ids.includes(userId));
      const content = call?.[1];
      return (typeof content === 'function' ? content('nl') : content)?.title;
    };
    const post = await prisma.group.create({
      data: { code: `NAAM_${tag}`, slug: `naam-${tag}`, nameNl: 'Naam', nameEn: 'Naam', type: 'PRAESIDIUM' },
      select: { id: true },
    });
    let ownGroup = '';
    try {
      const daanVH = await person('Daan Van Huele');
      const vreemde = await person('Daan Claes');
      await prisma.planningFriendship.deleteMany({ where: { OR: [{ userAId: { in: people } }, { userBId: { in: people } }] } });
      ownGroup = await createStudyGroup(daan, `Namen ${tag}`);
      const { code } = await prisma.studyGroup.findUniqueOrThrow({ where: { id: ownGroup } });
      await joinStudyGroup(lotte, code);
      await joinStudyGroup(noor, code);
      // Lotte kent een tweede Daan als vriend, Noor niet.
      await befriend(lotte, daanVH);

      const { pauseId } = await sendStudyNudge(daan, ownGroup, { kind: 'pause' }, 'nl', now);
      expect(pushTitle(lotte)).toBe('Daan M vraagt om pauze te nemen');
      expect(pushTitle(noor)).toBe('Daan vraagt om pauze te nemen');
      expect(await studyPause(lotte, pauseId!, 'nl')).toMatchObject({ fromName: 'Daan M', fromFullName: 'Daan Maes' });
      expect(await studyPause(noor, pauseId!, 'nl')).toMatchObject({ fromName: 'Daan', fromFullName: 'Daan Maes' });
      const asked = async (viewer: string) =>
        (await studyOverview(request, viewer, now)).groups.find((group) => group.id === ownGroup)?.breakRequest?.fromName;
      expect([await asked(lotte), await asked(noor)]).toEqual(['Daan M', 'Daan']);

      // Heeft Daan vandaag examen, dan heet hij op Home net zo.
      const planned = { userId: daan, externalId: tag, subject: 'name:Mechanica', subjectLabel: 'Mechanica', date: '2026-12-29', time: '14:00' };
      const { id: examId } = await prisma.studyExam.create({ data: planned, select: { id: true } });
      const onHome = async (viewer: string) => (await examsSoon(request, viewer, 'nl', now)).others.map((entry) => [entry.shortName, entry.person.name]);
      expect(await onHome(lotte)).toEqual([['Daan M', 'Daan Maes']]);
      expect(await onHome(noor)).toEqual([['Daan', 'Daan Maes']]);
      await prisma.studyExam.delete({ where: { id: examId } });

      // Het eiland van Daan heet zoals hij; je eigen naam telt niet mee als naamgenoot.
      expect(await studyMemberIsland(request, lotte, ownGroup, daan, 'nl', now)).toMatchObject({ name: 'Daan M', fullName: 'Daan Maes' });
      expect(await studyMemberIsland(request, daanVH, FRIENDS_GROUP_ID, lotte, 'nl', now)).toMatchObject({ name: 'Lotte', fullName: 'Lotte Peeters' });

      // Wat iemand achterliet die je niet kent: enkel de voornaam, zonder de rest.
      await leaveStudyNote(daanVH, FRIENDS_GROUP_ID, lotte, { kind: 'bloem' }, 'nl', now);
      const seenBy = async (viewer: string) => (await studyMemberIsland(request, viewer, ownGroup, lotte, 'nl', now)).notes[0]?.from;
      expect(await seenBy(noor)).toMatchObject({ name: 'Daan VH', fullName: null });
      expect((await studyNotesFor(request, lotte, now))[0].from).toMatchObject({ name: 'Daan VH', fullName: 'Daan Van Huele' });

      // Een naamgenoot uit de praesidiumgroep telt ook; wie uit de vriendengroep stapte, niet meer.
      await prisma.groupMembership.createMany({ data: [noor, vreemde].map((userId) => ({ userId, groupId: post.id, year })) });
      expect(await studyPause(noor, pauseId!, 'nl')).toMatchObject({ fromName: 'Daan M' });
      await leaveStudyGroup(daanVH, FRIENDS_GROUP_ID);
      expect(await studyPause(lotte, pauseId!, 'nl')).toMatchObject({ fromName: 'Daan' });

      // `visitorsOf` is precies wie in een van je groepen zit.
      const everyone = [...people, ...extra];
      const visitors = await visitorsOf(everyone);
      for (const viewer of everyone) {
        const members = new Set((await memberGroupsOf(viewer, 'nl')).flatMap((group) => group.members));
        members.delete(viewer);
        expect([...visitors.get(viewer)!].sort()).toEqual([...members].sort());
      }
    } finally {
      await prisma.planningFriendship.deleteMany({ where: { OR: [{ userAId: { in: [...people, ...extra] } }, { userBId: { in: [...people, ...extra] } }] } });
      if (ownGroup) await prisma.studyGroup.delete({ where: { id: ownGroup } });
      await prisma.groupMembership.deleteMany({ where: { groupId: post.id } });
      await prisma.group.delete({ where: { id: post.id } });
      await prisma.user.deleteMany({ where: { id: { in: extra } } });
    }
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

  it('vraagt een groepsgenoot als vriend, en zegt in de ranglijst hoe je tot hem staat', async () => {
    const [lotte, daan, noor] = people;
    const pair = { OR: [{ userAId: { in: people } }, { userBId: { in: people } }] };
    await prisma.planningFriendship.deleteMany({ where: pair });
    const standing = async (userId: string, otherId: string) =>
      (await studyOverview(request, userId, START)).groups
        .find((entry) => entry.id === groupId)
        ?.members.find((member) => member.userId === otherId)?.friendship;
    try {
      // Wie de site nog nooit opende, kan geen verzoek krijgen.
      expect(await standing(lotte, daan)).toBeUndefined();
      await prisma.user.updateMany({ where: { id: { in: people } }, data: { onboardedAt: START } });
      expect(await standing(lotte, daan)).toBe('none');
      expect(await standing(lotte, lotte)).toBeUndefined();

      await expect(askGroupMember(lotte, groupId, noor, 'nl')).rejects.toThrow('NOT_FOUND');
      await expect(askGroupMember(noor, groupId, daan, 'nl')).rejects.toThrow('NOT_FOUND');

      expect((await askGroupMember(lotte, groupId, daan, 'nl')).added).toBeUndefined();
      expect([await standing(lotte, daan), await standing(daan, lotte)]).toEqual(['sent', 'received']);
      expect((await askGroupMember(daan, groupId, lotte, 'nl')).added?.name).toBe('Lotte Peeters');
      expect([await standing(lotte, daan), await standing(daan, lotte)]).toEqual(['friend', 'friend']);
    } finally {
      await prisma.planningFriendRequest.deleteMany({ where: { fromId: { in: people } } });
      await prisma.planningFriendship.deleteMany({ where: pair });
      await prisma.user.updateMany({ where: { id: { in: people } }, data: { onboardedAt: null } });
    }
  });

  it('zet je vrienden vanzelf in een groep, voor iedereen een andere, tot je eruit stapt', async () => {
    const [lotte, daan, noor] = people;
    await prisma.planningFriendship.deleteMany({ where: { OR: [{ userAId: { in: people } }, { userBId: { in: people } }] } });
    const befriend = (one: string, other: string, createdAt: Date) => {
      const [userAId, userBId] = [one, other].sort();
      return prisma.planningFriendship.create({ data: { userAId, userBId, createdAt } });
    };
    const now = new Date('2026-12-28T11:00:00.000Z');
    const groupOf = async (userId: string) => {
      const overview = await studyOverview(new Request(`${request.url}?locale=nl`, { headers: { 'x-vtk-client': 'app/1.7.3 (ios)' } }), userId, now);
      const group = overview.groups.find((entry) => entry.kind === 'allFriends');
      return { state: overview.friendsGroup, members: group?.members.map((member) => member.userId).sort() ?? null, group };
    };

    // Zonder vrienden is er geen groep.
    expect(await groupOf(lotte)).toMatchObject({ state: null, members: null });

    // Lotte kent allebei, Daan en Noor kennen elkaar niet.
    await befriend(lotte, daan, new Date('2026-12-10T12:00:00.000Z'));
    await befriend(lotte, noor, new Date('2026-12-20T12:00:00.000Z'));
    const mine = await groupOf(lotte);
    expect(mine).toMatchObject({ state: 'member', members: [lotte, daan, noor].sort() });
    expect(mine.group).toMatchObject({ id: FRIENDS_GROUP_ID, name: 'Vrienden', code: '', isOwner: false, weeklyGoalMinutes: null });
    expect((await groupOf(daan)).members).toEqual([lotte, daan].sort());
    expect((await memberGroupsOf(noor, 'en')).map((entry) => [entry.kind, entry.name])).toEqual([['allFriends', 'Friends']]);

    // Een oudere app (zonder taal) of burgieclan (zonder kop) zou er "Vraag pauze" bij tonen: die krijgt ze niet.
    const kindsFor = async (query: string, headers: Record<string, string> = {}) =>
      (await studyOverview(new Request(`${request.url}${query}`, { headers }), lotte, now)).groups.map((entry) => entry.kind);
    expect(await kindsFor('', { 'x-vtk-client': 'app/1.7.3 (ios)' })).not.toContain('allFriends');
    expect(await kindsFor('?locale=nl')).not.toContain('allFriends');
    expect(await kindsFor('?locale=nl&vrienden=1')).toContain('allFriends');

    // De cijfers van een vriend wel, die van een vriend van een vriend niet.
    expect((await studyMemberStats(lotte, FRIENDS_GROUP_ID, noor, 'dag', 0, 'nl', now)).userId).toBe(noor);
    await expect(studyMemberStats(daan, FRIENDS_GROUP_ID, noor, 'dag', 0, 'nl', now)).rejects.toThrow('NOT_FOUND');
    expect((await studyMemberIsland(request, noor, FRIENDS_GROUP_ID, lotte, 'nl', now)).userId).toBe(lotte);

    // Terug tot de groep begon, zoals elke groep: je eerste vriendschap (10 december voor Lotte, 20 voor Noor).
    const olderThan = async (userId: string, back: number) => (await studyGroupBoard(userId, FRIENDS_GROUP_ID, 'dag', back, 'nl', now)).hasOlder;
    expect(await olderThan(lotte, 17)).toBe(true);
    expect(await olderThan(lotte, 18)).toBe(false);
    expect(await olderThan(noor, 7)).toBe(true);
    expect(await olderThan(noor, 8)).toBe(false);

    // Pauze vragen, hernoemen en iemand eruit zetten kan niet; porren wel.
    await expect(sendStudyNudge(lotte, FRIENDS_GROUP_ID, { kind: 'pause' }, 'nl', now)).rejects.toThrow('NOT_FOUND');
    expect(await sendStudyNudge(lotte, FRIENDS_GROUP_ID, { kind: 'nudge', userId: noor }, 'nl', now)).toEqual({ sent: 1 });
    await expect(sendStudyNudge(daan, FRIENDS_GROUP_ID, { kind: 'nudge', userId: noor }, 'nl', now)).rejects.toThrow('NOT_FOUND');
    await expect(updateStudyGroup(lotte, FRIENDS_GROUP_ID, { name: 'Bende' })).rejects.toThrow('NOT_OWNER');
    await expect(leaveStudyGroup(lotte, FRIENDS_GROUP_ID, daan)).rejects.toThrow('NOT_OWNER');

    // Eruit stappen geldt in beide richtingen, en jullie blijven vrienden.
    await leaveStudyGroup(daan, FRIENDS_GROUP_ID);
    expect(await groupOf(daan)).toMatchObject({ state: 'left', members: null });
    expect((await groupOf(lotte)).members).toEqual([lotte, noor].sort());
    await expect(studyMemberStats(lotte, FRIENDS_GROUP_ID, daan, 'dag', 0, 'nl', now)).rejects.toThrow('NOT_FOUND');
    await leaveStudyGroup(noor, FRIENDS_GROUP_ID);
    expect(await groupOf(lotte)).toMatchObject({ state: null, members: null });
    await rejoinFriendsGroup(daan);
    expect((await groupOf(daan)).members).toEqual([lotte, daan].sort());
  });
});
