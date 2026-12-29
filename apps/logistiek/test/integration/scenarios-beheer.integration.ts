import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { toDateInputValue } from '@/lib/uitleen';

/**
 * Het beheer van aanvragen, tegen een echte database (ronde 2 van de meeting
 * van december 2026: B4, M4, M18 en M8).
 *
 * Dezelfde opzet als `scenarios.integration.ts` (personas, de echte server
 * actions, enkel sessie, mail en Next-cache vervangen), in een eigen bestand
 * zodat parallelle taken elkaars scenario's niet raken. Alles draagt een eigen
 * `tag` en wordt in `afterAll` opgeruimd, groepen inbegrepen.
 */

type SentMail = { to: string; cc?: string | string[]; subject: string; text: string };
const mail = vi.hoisted(() => ({ sent: [] as SentMail[] }));

vi.mock('@vtk/mail', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vtk/mail')>()),
  sendMail: vi.fn(async (input: SentMail) => {
    mail.sent.push(input);
    return true;
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

type Persona = {
  userId: string;
  name: string;
  email: string;
  groups: Array<{ id: string; type: 'PRAESIDIUM' | 'WERKGROEP' | 'JAARWERKING' }>;
  permissions: string[];
};
const session = vi.hoisted(() => ({ current: null as Persona | null }));

vi.mock('@/lib/session', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/session')>();
  const payload = () => {
    const p = session.current;
    if (!p) throw new Error('geen persona gekozen');
    return {
      user: { id: p.userId, isSuperAdmin: false, name: p.name, email: p.email },
      groups: p.groups,
      permissions: p.permissions,
      roleIds: [],
    };
  };
  return {
    ...original,
    getSession: vi.fn(async () => (session.current ? payload() : null)),
    requireSession: vi.fn(async () => payload()),
    requireManage: vi.fn(async () => {
      const p = payload();
      if (!p.permissions.includes('logistiek.manage')) throw new Error('FORBIDDEN');
      return p;
    }),
    requireOwnerManage: vi.fn(async (owner: 'LOGISTIEK' | 'THEOKOT') => {
      const p = payload();
      if (!original.canManageOwner(p as never, owner)) throw new Error('FORBIDDEN');
      return p;
    }),
  };
});

const { createReservationAction, createFlesserkeReservationAction } = await import('@/app/actions/uitleen');
const {
  approveReservationAction,
  markPickedUpAction,
  markReturnedAction,
  saveLineDecisionAction,
  setAllPreparedAction,
  setLinePreparedAction,
} = await import('@/app/actions/beheer/aanvragen');
const { adminEditReservationAction } = await import('@/app/actions/beheer/terugdraaien');
const { addReservationNoteAction, editReservationNoteAction, removeReservationNoteAction } = await import(
  '@/app/actions/opmerkingen'
);
const { adminReservationsOpen, adminWorkCounts, unseenChanges } = await import('@/lib/uitleen-server');
const { needsPreparing, prepareProgress } = await import('@/lib/prepare-progress');
const { reservationNotesFor } = await import('@/lib/uitleen-server/opmerkingen');

const DAY = 24 * 60 * 60 * 1000;
const tag = randomUUID().slice(0, 8);

function dayFromNow(days: number): string {
  return toDateInputValue(new Date(Date.now() + days * DAY));
}

function momentFromNow(days: number, hour: number): string {
  return `${dayFromNow(days)}T${String(hour).padStart(2, '0')}:00`;
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const ids = {
  lid: randomUUID(), // praesidiumlid van de post Feest
  collega: randomUUID(), // ook in de post Feest
  vreemde: randomUUID(), // een andere post
  team: randomUUID(),
  tweedeTeam: randomUUID(),
  feest: randomUUID(),
  sport: randomUUID(),
  tafel: randomUUID(),
  boxen: randomUUID(),
  cola: randomUUID(),
};

const people: Record<'lid' | 'collega' | 'vreemde' | 'team' | 'tweedeTeam', Persona> = {
  lid: {
    userId: ids.lid,
    name: 'Feest Lid',
    email: `feest-${tag}@vtk.test`,
    groups: [{ id: ids.feest, type: 'PRAESIDIUM' }],
    permissions: [],
  },
  collega: {
    userId: ids.collega,
    name: 'Feest Collega',
    email: `feest2-${tag}@vtk.test`,
    groups: [{ id: ids.feest, type: 'PRAESIDIUM' }],
    permissions: [],
  },
  vreemde: {
    userId: ids.vreemde,
    name: 'Sport Lid',
    email: `sport-${tag}@vtk.test`,
    groups: [{ id: ids.sport, type: 'PRAESIDIUM' }],
    permissions: [],
  },
  team: {
    userId: ids.team,
    name: 'Logistiek Teamlid',
    email: `team-${tag}@vtk.test`,
    groups: [],
    permissions: ['logistiek.manage'],
  },
  tweedeTeam: {
    userId: ids.tweedeTeam,
    name: 'Tweede Teamlid',
    email: `team2-${tag}@vtk.test`,
    groups: [],
    permissions: ['logistiek.manage'],
  },
};

function as(who: keyof typeof people) {
  session.current = people[who];
}

function request(eventName: string, days: { pickup: number; ret: number; start?: number }) {
  return {
    requesterType: 'INTERN',
    groupId: ids.feest,
    eventName,
    eventLocation: 'Waaiberg',
    eventStart: momentFromNow(days.start ?? days.pickup, 20),
    pickupDate: dayFromNow(days.pickup),
    returnDate: dayFromNow(days.ret),
    lines: [] as Array<{ itemId: string; quantity: number }>,
  };
}

async function reservationByEvent(eventName: string) {
  return prisma.uitleenReservation.findFirstOrThrow({
    where: { eventName },
    orderBy: { createdAt: 'desc' },
    include: { lines: { orderBy: { itemName: 'asc' } }, flesserkeLines: true },
  });
}

beforeAll(async () => {
  await prisma.user.createMany({
    data: Object.values(people).map((p) => ({ id: p.userId, name: p.name, email: p.email })),
  });
  await prisma.group.createMany({
    data: [
      { id: ids.feest, code: `feest-${tag}`, slug: `feest-${tag}`, nameNl: `Feest ${tag}`, nameEn: `Party ${tag}`, type: 'PRAESIDIUM' },
      { id: ids.sport, code: `sport-${tag}`, slug: `sport-${tag}`, nameNl: `Sport ${tag}`, nameEn: `Sports ${tag}`, type: 'PRAESIDIUM' },
    ],
  });
  await prisma.uitleenItem.createMany({
    data: [
      { id: ids.tafel, name: `Schraagtafel ${tag}`, quantity: 20 },
      { id: ids.boxen, name: `Geluidsbox ${tag}`, quantity: 4 },
    ],
  });
  await prisma.uitleenFlesserkeItem.create({ data: { id: ids.cola, name: `Cola ${tag}`, quantity: 30 } });
});

afterAll(async () => {
  const users = Object.values(people).map((p) => p.userId);
  const reservations = await prisma.uitleenReservation.findMany({ where: { userId: { in: users } }, select: { id: true } });
  const reservationIds = reservations.map((r) => r.id);
  await prisma.uitleenAuditLog.deleteMany({ where: { reservationId: { in: reservationIds } } });
  // Opmerkingen, lijnen en flesserkelijnen gaan mee met de aanvraag (Cascade).
  await prisma.uitleenReservation.deleteMany({ where: { id: { in: reservationIds } } });
  await prisma.uitleenEvent.deleteMany({ where: { createdById: { in: users } } });
  await prisma.uitleenFlesserkeItem.deleteMany({ where: { id: ids.cola } });
  await prisma.uitleenItem.deleteMany({ where: { id: { in: [ids.tafel, ids.boxen] } } });
  await prisma.group.deleteMany({ where: { id: { in: [ids.feest, ids.sport] } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
});

beforeEach(() => {
  mail.sent.length = 0;
  session.current = null;
});

describe('B4: een afhaaldatum na de start van het evenement', () => {
  const eventName = `TEST Fuif ${tag}`;

  it('wordt bij het indienen tegengehouden, met beide datums in de melding', async () => {
    as('lid');
    const result = await createReservationAction({
      ...request(eventName, { pickup: 12, ret: 13, start: 10 }),
      lines: [{ itemId: ids.tafel, quantity: 2 }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/De afhaaldatum \(.+\) ligt na de start van het evenement \(.+\)/);
    expect(await prisma.uitleenReservation.count({ where: { eventName } })).toBe(0);
  });

  it('afhalen op de dag zelf en terugbrengen voor het einde mag', async () => {
    as('lid');
    const result = await createReservationAction({
      ...request(eventName, { pickup: 10, ret: 10, start: 10 }),
      lines: [{ itemId: ids.tafel, quantity: 2 }],
      createEvent: true,
    });
    expect(result.ok).toBe(true);
  });

  it('het team mag de afhaling bewust na de start zetten', async () => {
    const reservation = await reservationByEvent(eventName);
    as('team');
    const result = await adminEditReservationAction(reservation.id, {
      ...request(eventName, { pickup: 11, ret: 12, start: 10 }),
      lines: [{ itemId: ids.tafel, quantity: 2 }],
    });
    expect(result.ok).toBe(true);
    expect(toDateInputValue((await reservationByEvent(eventName)).pickupDate)).toBe(dayFromNow(11));
  });

  it('ook bij een flesserke-aanvraag aan een bestaand evenement zonder startuur in het formulier', async () => {
    const event = await prisma.uitleenEvent.findFirstOrThrow({ where: { name: eventName } });
    as('lid');
    const result = await createFlesserkeReservationAction({
      ...request(eventName, { pickup: 12, ret: 13 }),
      eventStart: '',
      eventId: event.id,
      flesserkeLines: [{ itemId: ids.cola, quantity: 2 }],
    });
    expect(result.ok).toBe(false);
  });
});

describe('M4: materiaal en flesserke apart in het beheer', () => {
  const material = `TEST Enkel materiaal ${tag}`;
  const drinks = `TEST Enkel flesserke ${tag}`;
  const mixed = `TEST Gemengd ${tag}`;

  it('de drie soorten aanvragen staan in de juiste lijst, een gemengde in beide', async () => {
    as('lid');
    expect(
      (await createReservationAction({ ...request(material, { pickup: 20, ret: 21 }), lines: [{ itemId: ids.boxen, quantity: 1 }] })).ok
    ).toBe(true);
    expect(
      (
        await createFlesserkeReservationAction({
          ...request(drinks, { pickup: 20, ret: 21 }),
          flesserkeLines: [{ itemId: ids.cola, quantity: 3 }],
        })
      ).ok
    ).toBe(true);
    // Een gemengde aanvraag ontstaat wanneer het team flesserke aan een
    // materiaalaanvraag toevoegt; hier rechtstreeks, zoals de testdata doet.
    as('lid');
    expect(
      (await createReservationAction({ ...request(mixed, { pickup: 20, ret: 21 }), lines: [{ itemId: ids.boxen, quantity: 1 }] })).ok
    ).toBe(true);
    const mixedRow = await reservationByEvent(mixed);
    await prisma.uitleenFlesserkeLine.create({
      data: { reservationId: mixedRow.id, flesserkeItemId: ids.cola, itemName: `Cola ${tag}`, quantity: 1 },
    });

    const names = (rows: Array<{ eventName: string }>) => rows.map((row) => row.eventName).filter((n) => n.endsWith(tag));
    const materialList = names(await adminReservationsOpen(undefined, 'material'));
    const drinksList = names(await adminReservationsOpen(undefined, 'flesserke'));
    expect(materialList).toEqual(expect.arrayContaining([material, mixed]));
    expect(materialList).not.toContain(drinks);
    expect(drinksList).toEqual(expect.arrayContaining([drinks, mixed]));
    expect(drinksList).not.toContain(material);
  });

  it('het overzicht telt materiaal en flesserke apart, een gemengde in beide', async () => {
    const before = await adminWorkCounts();
    as('lid');
    expect(
      (
        await createFlesserkeReservationAction({
          ...request(`TEST Nog flesserke ${tag}`, { pickup: 22, ret: 23 }),
          flesserkeLines: [{ itemId: ids.cola, quantity: 1 }],
        })
      ).ok
    ).toBe(true);
    const after = await adminWorkCounts();
    expect(after.decideFlesserke - before.decideFlesserke).toBe(1);
    expect(after.decideMaterial - before.decideMaterial).toBe(0);
  });
});

describe('M18: opmerkingen bij een aanvraag', () => {
  const eventName = `TEST Opmerkingen ${tag}`;
  let reservationId = '';

  it('het team noteert schade bij het terugbrengen, aan een item, enkel voor het team', async () => {
    as('lid');
    expect(
      (
        await createReservationAction({
          ...request(eventName, { pickup: 0, ret: 1, start: 0 }),
          lines: [
            { itemId: ids.boxen, quantity: 2 },
            { itemId: ids.tafel, quantity: 4 },
          ],
        })
      ).ok
    ).toBe(true);
    reservationId = (await reservationByEvent(eventName)).id;

    as('team');
    expect(
      (await approveReservationAction({ status: 'idle' }, form({ reservationId, paymentMode: 'OFFLINE' }))).status
    ).toBe('success');
    expect((await markPickedUpAction(reservationId)).ok).toBe(true);

    const noted = await addReservationNoteAction(reservationId, {
      text: 'Box 2 kwam terug met een gescheurde speaker',
      visibility: 'TEAM',
      itemId: ids.boxen,
    });
    expect(noted).toMatchObject({ ok: true });
    expect((await markReturnedAction(reservationId)).ok).toBe(true);

    const notes = await reservationNotesFor(reservationId, { viewer: 'team', userId: ids.team });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ itemName: `Geluidsbox ${tag}`, visibility: 'TEAM', mine: true });
    // Geen mail bij een opmerking (dat is voor M21).
    expect(mail.sent.filter((m) => m.text.includes('gescheurde'))).toHaveLength(0);
  });

  it('de aanvrager ziet een teamopmerking niet, wel een die ook voor hem is', async () => {
    as('team');
    expect(
      (await addReservationNoteAction(reservationId, { text: 'Bedankt, alles netjes terug', visibility: 'AANVRAGER' })).ok
    ).toBe(true);
    const forRequester = await reservationNotesFor(reservationId, { viewer: 'requester', userId: ids.lid });
    expect(forRequester.map((note) => note.text)).toEqual(['Bedankt, alles netjes terug']);
  });

  it('de aanvrager en een collega van de post schrijven mee, altijd ook voor zichzelf leesbaar', async () => {
    as('lid');
    const own = await addReservationNoteAction(reservationId, { text: 'Een kabel ontbrak al bij het afhalen', visibility: 'TEAM' });
    expect(own.ok).toBe(true);
    as('collega');
    expect((await addReservationNoteAction(reservationId, { text: 'Klopt, ik was erbij' })).ok).toBe(true);
    const rows = await prisma.uitleenReservationNote.findMany({
      where: { reservationId, authorId: { in: [ids.lid, ids.collega] } },
    });
    expect(rows.map((row) => row.visibility)).toEqual(['AANVRAGER', 'AANVRAGER']);
  });

  it('wie de aanvraag niet ziet, kan er niets bij schrijven', async () => {
    as('vreemde');
    expect(await addReservationNoteAction(reservationId, { text: 'Hallo' })).toEqual({
      ok: false,
      error: 'Aanvraag niet gevonden.',
    });
  });

  it('een lege opmerking of een item dat niet op de aanvraag staat, wordt een melding', async () => {
    as('team');
    expect(await addReservationNoteAction(reservationId, { text: '  ', visibility: 'TEAM' })).toMatchObject({ ok: false });
    expect(
      await addReservationNoteAction(reservationId, { text: 'x', visibility: 'TEAM', itemId: randomUUID() })
    ).toMatchObject({ ok: false, error: 'Dat item staat niet (meer) op deze aanvraag.' });
  });

  it('enkel de auteur past aan; het team mag wel een opmerking van een ander weghalen', async () => {
    const teamNote = await prisma.uitleenReservationNote.findFirstOrThrow({
      where: { reservationId, authorId: ids.team, visibility: 'TEAM' },
    });
    as('tweedeTeam');
    expect(await editReservationNoteAction(teamNote.id, { text: 'anders', visibility: 'TEAM' })).toMatchObject({
      ok: false,
    });
    as('team');
    expect(
      (await editReservationNoteAction(teamNote.id, { text: 'Box 2: speaker gescheurd, naar herstelling', visibility: 'TEAM', itemId: ids.boxen })).ok
    ).toBe(true);

    const memberNote = await prisma.uitleenReservationNote.findFirstOrThrow({ where: { reservationId, authorId: ids.lid } });
    as('collega');
    expect((await removeReservationNoteAction(memberNote.id)).ok).toBe(false);
    as('tweedeTeam');
    expect((await removeReservationNoteAction(memberNote.id)).ok).toBe(true);
    expect(await prisma.uitleenReservationNote.count({ where: { id: memberNote.id } })).toBe(0);
  });

  it('een opmerking blijft staan wanneer het account van de auteur verdwijnt', async () => {
    const collegaNote = await prisma.uitleenReservationNote.findFirstOrThrow({ where: { reservationId, authorId: ids.collega } });
    await prisma.user.delete({ where: { id: ids.collega } });
    const after = await prisma.uitleenReservationNote.findUniqueOrThrow({ where: { id: collegaNote.id } });
    expect(after.authorId).toBeNull();
    const views = await reservationNotesFor(reservationId, { viewer: 'team', userId: ids.team });
    expect(views.find((view) => view.id === collegaNote.id)).toMatchObject({ authorName: null, mine: false, removable: true });
  });
});

describe('M8: overzicht klaargezet per aanvraag', () => {
  const eventName = `TEST Klaarzetten ${tag}`;
  let reservationId = '';

  it('een goedgekeurde aanvraag van overmorgen staat bij "nog klaar te zetten", met 0/2', async () => {
    as('lid');
    expect(
      (
        await createReservationAction({
          ...request(eventName, { pickup: 2, ret: 3 }),
          lines: [
            { itemId: ids.tafel, quantity: 3 },
            { itemId: ids.boxen, quantity: 1 },
          ],
        })
      ).ok
    ).toBe(true);
    reservationId = (await reservationByEvent(eventName)).id;
    as('team');
    expect(
      (await approveReservationAction({ status: 'idle' }, form({ reservationId, paymentMode: 'OFFLINE' }))).status
    ).toBe('success');

    const row = (await adminReservationsOpen(undefined, 'material')).find((r) => r.id === reservationId)!;
    expect(prepareProgress(row.lines)).toEqual({ done: 0, total: 2, complete: false });
    expect(needsPreparing(row, new Date(new Date().toISOString().slice(0, 10)))).toBe(true);
  });

  it('een lijn afvinken telt mee, een niet toegekende lijn telt niet', async () => {
    as('team');
    const lines = (await reservationByEvent(eventName)).lines;
    const boxen = lines.find((line) => line.itemId === ids.boxen)!;
    const tafel = lines.find((line) => line.itemId === ids.tafel)!;
    expect((await setLinePreparedAction(tafel.id, true)).ok).toBe(true);
    expect((await saveLineDecisionAction(boxen.id, { lineStatus: 'REJECTED', adminNote: 'kapot' })).ok).toBe(true);
    const after = await reservationByEvent(eventName);
    expect(prepareProgress(after.lines)).toEqual({ done: 1, total: 1, complete: true });
    // Geen regel in de historiek per lijn.
    expect(await prisma.uitleenAuditLog.count({ where: { reservationId, kind: 'NOTE' } })).toBe(0);
  });

  it('"Alles klaargezet" vinkt de rest aan, laat de niet toegekende lijn leeg en schrijft één regel', async () => {
    as('team');
    const lines = (await reservationByEvent(eventName)).lines;
    const boxen = lines.find((line) => line.itemId === ids.boxen)!;
    // De lijn weer toekennen, zodat er nog iets klaar te zetten valt.
    expect((await saveLineDecisionAction(boxen.id, { lineStatus: 'APPROVED', adminNote: '' })).ok).toBe(true);
    const tafelBefore = (await reservationByEvent(eventName)).lines.find((line) => line.itemId === ids.tafel)!;

    const result = await setAllPreparedAction(reservationId);
    expect(result).toMatchObject({ ok: true, message: 'Alles klaargezet (1 lijn).' });
    const after = await reservationByEvent(eventName);
    expect(prepareProgress(after.lines).complete).toBe(true);
    // Wat al klaarstond, houdt zijn tijdstip.
    expect(after.lines.find((line) => line.itemId === ids.tafel)!.preparedAt).toEqual(tafelBefore.preparedAt);
    expect(await prisma.uitleenAuditLog.findMany({ where: { reservationId, kind: 'NOTE' }, select: { note: true } })).toEqual([
      { note: 'Alles klaargezet (1 lijn aangevinkt)' },
    ]);

    expect(await setAllPreparedAction(reservationId)).toMatchObject({ ok: true, message: 'Alles stond al klaar.' });
    expect(await prisma.uitleenAuditLog.count({ where: { reservationId, kind: 'NOTE' } })).toBe(1);
  });

  it('de aanvrager krijgt voor het klaarzetten geen merkteken "gewijzigd"', async () => {
    const seen = new Date();
    await new Promise((resolve) => setTimeout(resolve, 5));
    as('team');
    const lines = (await reservationByEvent(eventName)).lines;
    expect((await setLinePreparedAction(lines[0].id, false)).ok).toBe(true);
    expect((await setAllPreparedAction(reservationId)).ok).toBe(true);
    const changed = await unseenChanges(ids.lid, { reservationIds: [reservationId], transportBookingIds: [] }, new Map([[reservationId, seen]]));
    expect(changed.has(reservationId)).toBe(false);
  });

  it('een levering die het team inplant, geeft wel een merkteken "gewijzigd"', async () => {
    const seen = new Date();
    await new Promise((resolve) => setTimeout(resolve, 5));
    // Zoals `app/actions/beheer/vervoer.ts` het schrijft bij "Levering nodig".
    await prisma.uitleenAuditLog.create({
      data: { reservationId, kind: 'NOTE', note: 'Levering: rit aangemaakt bij transport.', actorId: ids.team },
    });
    const changed = await unseenChanges(ids.lid, { reservationIds: [reservationId], transportBookingIds: [] }, new Map([[reservationId, seen]]));
    expect(changed.has(reservationId)).toBe(true);
  });

  it('klaarzetten kan niet bij een aanvraag die nog beslist moet worden', async () => {
    as('lid');
    const other = `TEST Nog beslissen ${tag}`;
    expect(
      (await createReservationAction({ ...request(other, { pickup: 4, ret: 5 }), lines: [{ itemId: ids.tafel, quantity: 1 }] })).ok
    ).toBe(true);
    as('team');
    const id = (await reservationByEvent(other)).id;
    expect(await setAllPreparedAction(id)).toEqual({
      ok: false,
      error: 'Klaarzetten kan enkel bij een goedgekeurde aanvraag.',
    });
  });
});
