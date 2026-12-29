import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { toDateInputValue } from '@/lib/uitleen';

/**
 * Een week uit het leven van de uitleendienst, tegen een echte database.
 *
 * Postleden en een werkgroep vragen materiaal, flesserke en ritten aan voor een
 * handvol evenementen; Logistiek past aan, keurt goed, wijst af (op, dubbel,
 * fout), verzet en lost overlap op; leden annuleren. Elke stap loopt langs de
 * echte server actions, met enkel de sessie, de mail en de Next-cache
 * vervangen. Wat de How to logi van 2025-2026 per mail regelde, moet hier
 * zonder mail kunnen.
 *
 * Elke `describe` is één evenement met een eigen verhaal; de stappen erbinnen
 * lopen na elkaar en bouwen op elkaar voort (`describe.sequential`).
 *
 * Een gekende fout staat als `it.fails` met de taakcode uit
 * `docs/logistiek-meeting-december-2026.md`: is ze opgelost, dan faalt de test
 * en zet je hem om naar een gewone `it`.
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

const {
  createReservationAction,
  editReservationAction,
  createFlesserkeReservationAction,
  editFlesserkeReservationAction,
  cancelReservationAction,
  createVanBookingAction,
  cancelVanBookingAction,
} = await import('@/app/actions/uitleen');
const {
  approveReservationAction,
  rejectReservationAction,
  saveLineDecisionAction,
  saveLineQuantityAction,
  setLinePreparedAction,
  markPickedUpAction,
  markReturnedAction,
} = await import('@/app/actions/beheer/aanvragen');
const { lineGrant, reservationGrant } = await import('@/lib/line-grant');
const {
  adminEditFlesserkeReservationAction,
  adminEditReservationAction,
  previewShiftAction,
  reopenReservationAction,
  shiftReservationDatesAction,
} = await import('@/app/actions/beheer/terugdraaien');
const { adminFlesserke, getFlesserkeCatalog } = await import('@/lib/uitleen-server');
const { approveTransportAction, rejectTransportAction } = await import('@/app/actions/beheer/vervoer');

const DAY = 24 * 60 * 60 * 1000;
const tag = randomUUID().slice(0, 8);

/** Een datum `days` dagen vanaf vandaag, als `YYYY-MM-DD`. */
function dayFromNow(days: number): string {
  return toDateInputValue(new Date(Date.now() + days * DAY));
}

/** Een Belgisch wandklokmoment voor `datetime-local`, op een kwartier. */
function momentFromNow(days: number, hour: number, minute = 0): string {
  return `${dayFromNow(days)}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const ids = {
  // Mensen
  galabal: randomUUID(), // praesidiumlid van de post Feest
  cantus: randomUUID(), // praesidiumlid van de post Cultuur
  werkgroep: randomUUID(), // lid van een werkgroep
  extern: randomUUID(), // geen enkele groep
  team: randomUUID(), // Logistiek, met logistiek.manage
  chauffeur: randomUUID(),
  // Groepen
  feest: randomUUID(),
  cultuur: randomUUID(),
  wg: randomUUID(),
  // Inventaris
  tafel: randomUUID(), // 20 stuks
  tap: randomUUID(), // 2 stuks: schaars
  boxen: randomUUID(), // 4 stuks
  // Flesserke
  cola: randomUUID(),
  colaVroeg: randomUUID(),
  colaLaat: randomUUID(),
  // Vervoer
  kar: randomUUID(),
};

const people: Record<'galabal' | 'cantus' | 'werkgroep' | 'extern' | 'team', Persona> = {
  galabal: {
    userId: ids.galabal,
    name: 'Galabal Lid',
    email: `galabal-${tag}@vtk.test`,
    groups: [{ id: ids.feest, type: 'PRAESIDIUM' }],
    permissions: [],
  },
  cantus: {
    userId: ids.cantus,
    name: 'Cantus Lid',
    email: `cantus-${tag}@vtk.test`,
    groups: [{ id: ids.cultuur, type: 'PRAESIDIUM' }],
    permissions: [],
  },
  werkgroep: {
    userId: ids.werkgroep,
    name: 'Werkgroep Lid',
    email: `wg-${tag}@vtk.test`,
    groups: [{ id: ids.wg, type: 'WERKGROEP' }],
    permissions: [],
  },
  extern: { userId: ids.extern, name: 'Extern Persoon', email: `extern-${tag}@vtk.test`, groups: [], permissions: [] },
  team: {
    userId: ids.team,
    name: 'Logistiek Teamlid',
    email: `team-${tag}@vtk.test`,
    groups: [],
    permissions: ['logistiek.manage'],
  },
};

function as(who: keyof typeof people) {
  session.current = people[who];
}

async function reservationByEvent(eventName: string) {
  return prisma.uitleenReservation.findFirstOrThrow({
    where: { eventName },
    orderBy: { createdAt: 'desc' },
    include: { lines: { orderBy: { itemName: 'asc' } }, flesserkeLines: true },
  });
}

async function auditNotes(reservationId: string) {
  const rows = await prisma.uitleenAuditLog.findMany({
    where: { reservationId },
    orderBy: { createdAt: 'asc' },
    select: { kind: true, fromStatus: true, toStatus: true, note: true },
  });
  return rows;
}

function materialRequest(
  eventName: string,
  groupId: string | null,
  lines: Array<{ itemId: string; quantity: number }>,
  days: { pickup: number; ret: number } = { pickup: 14, ret: 15 }
) {
  return {
    requesterType: groupId ? 'INTERN' : 'WERKGROEP',
    groupId,
    eventName,
    eventLocation: 'Waaiberg',
    eventStart: momentFromNow(days.pickup, 20),
    expectedAttendance: '300',
    contactName: 'Nonkel Roger',
    contactPhone: '0470 00 00 00',
    pickupDate: dayFromNow(days.pickup),
    returnDate: dayFromNow(days.ret),
    pickupPart: 'voormiddag',
    returnPart: 'voormiddag',
    createEvent: true,
    lines,
  };
}

beforeAll(async () => {
  await prisma.user.createMany({
    data: Object.values(people).map((p) => ({ id: p.userId, name: p.name, email: p.email })).concat([
      { id: ids.chauffeur, name: 'Chauffeur Test', email: `chauffeur-${tag}@vtk.test` },
    ]),
  });
  await prisma.group.createMany({
    data: [
      { id: ids.feest, code: `feest-${tag}`, slug: `feest-${tag}`, nameNl: `Feest ${tag}`, nameEn: `Party ${tag}`, type: 'PRAESIDIUM' },
      { id: ids.cultuur, code: `cultuur-${tag}`, slug: `cultuur-${tag}`, nameNl: `Cultuur ${tag}`, nameEn: `Culture ${tag}`, type: 'PRAESIDIUM' },
      { id: ids.wg, code: `wg-${tag}`, slug: `wg-${tag}`, nameNl: `Werkgroep BBQ ${tag}`, nameEn: `Working group BBQ ${tag}`, type: 'WERKGROEP' },
    ],
  });
  await prisma.uitleenItem.createMany({
    data: [
      { id: ids.tafel, name: `Schraagtafel ${tag}`, quantity: 20 },
      { id: ids.tap, name: `Tapinstallatie ${tag}`, quantity: 2 },
      { id: ids.boxen, name: `Geluidsbox ${tag}`, quantity: 4 },
    ],
  });
  await prisma.uitleenFlesserkeItem.create({
    data: {
      id: ids.cola,
      name: `Cola 1,5 L ${tag}`,
      quantity: 15,
      batches: {
        create: [
          { id: ids.colaVroeg, quantity: 5, expiryDate: new Date(Date.now() + 20 * DAY) },
          { id: ids.colaLaat, quantity: 10, expiryDate: new Date(Date.now() + 200 * DAY) },
        ],
      },
    },
  });
  await prisma.uitleenVehicle.create({
    data: { id: ids.kar, code: `kar-${tag}`, nameNl: `Testkar ${tag}`, nameEn: `Test van ${tag}` },
  });
  await prisma.uitleenDriver.create({ data: { userId: ids.chauffeur } });
});

afterAll(async () => {
  const users = [...Object.values(people).map((p) => p.userId), ids.chauffeur];
  const reservations = await prisma.uitleenReservation.findMany({ where: { userId: { in: users } }, select: { id: true } });
  const reservationIds = reservations.map((r) => r.id);
  const bookings = await prisma.uitleenTransportBooking.findMany({
    where: { OR: [{ userId: { in: users } }, { vehicleId: ids.kar }] },
    select: { id: true },
  });
  const bookingIds = bookings.map((b) => b.id);

  await prisma.uitleenAuditLog.deleteMany({
    where: { OR: [{ reservationId: { in: reservationIds } }, { transportBookingId: { in: bookingIds } }] },
  });
  await prisma.uitleenTransportHelper.deleteMany({ where: { transportBookingId: { in: bookingIds } } });
  await prisma.uitleenTransportNote.deleteMany({ where: { bookingId: { in: bookingIds } } });
  await prisma.uitleenTransportBooking.deleteMany({ where: { id: { in: bookingIds } } });
  await prisma.uitleenFlesserkeLine.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenReservationLine.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenReservation.deleteMany({ where: { id: { in: reservationIds } } });
  await prisma.uitleenEvent.deleteMany({ where: { createdById: { in: users } } });
  await prisma.uitleenFlesserkeBatch.deleteMany({ where: { itemId: ids.cola } });
  await prisma.uitleenFlesserkeItem.deleteMany({ where: { id: ids.cola } });
  await prisma.uitleenItem.deleteMany({ where: { id: { in: [ids.tafel, ids.tap, ids.boxen] } } });
  await prisma.uitleenDriver.deleteMany({ where: { userId: ids.chauffeur } });
  await prisma.uitleenVehicle.deleteMany({ where: { id: ids.kar } });
  await prisma.group.deleteMany({ where: { id: { in: [ids.feest, ids.cultuur, ids.wg] } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
});

beforeEach(() => {
  mail.sent.length = 0;
  session.current = null;
});

describe('TEST Galabal: aanvragen, bijsturen, goedkeuren, verzetten, afhalen, terugbrengen', () => {
  const eventName = `TEST Galabal ${tag}`;

  it('een fout in de datums houdt de aanvraag tegen, met een melding die zegt wat er mis is', async () => {
    as('galabal');
    const result = await createReservationAction(
      materialRequest(eventName, ids.feest, [{ itemId: ids.tafel, quantity: 10 }], { pickup: 15, ret: 13 })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/terug|voor/i);
    expect(await prisma.uitleenReservation.count({ where: { eventName } })).toBe(0);
    expect(await prisma.uitleenEvent.count({ where: { name: eventName } })).toBe(0);
  });

  it('een afhaaldatum in het verleden wordt geweigerd', async () => {
    as('galabal');
    const result = await createReservationAction(
      materialRequest(eventName, ids.feest, [{ itemId: ids.tafel, quantity: 10 }], { pickup: -2, ret: 1 })
    );
    expect(result.ok).toBe(false);
  });

  it('een aanvraag zonder materiaal wordt geweigerd', async () => {
    as('galabal');
    const result = await createReservationAction(materialRequest(eventName, ids.feest, []));
    expect(result.ok).toBe(false);
  });

  it('het postlid dient in en maakt meteen het evenement aan', async () => {
    as('galabal');
    const result = await createReservationAction(
      materialRequest(eventName, ids.feest, [
        { itemId: ids.tafel, quantity: 10 },
        { itemId: ids.boxen, quantity: 2 },
      ])
    );
    expect(result).toMatchObject({ ok: true, eventCreated: true });

    const reservation = await reservationByEvent(eventName);
    expect(reservation.status).toBe('REQUESTED');
    expect(reservation.requesterType).toBe('INTERN');
    expect(reservation.groupId).toBe(ids.feest);
    expect(reservation.lines.map((l) => [l.itemId, l.quantity, l.lineStatus])).toEqual(
      expect.arrayContaining([
        [ids.tafel, 10, 'REQUESTED'],
        [ids.boxen, 2, 'REQUESTED'],
      ])
    );
    expect(await prisma.uitleenEvent.count({ where: { name: eventName } })).toBe(1);
  });

  it('een lid kan niets in het beheer doen', async () => {
    as('galabal');
    const reservation = await reservationByEvent(eventName);
    await expect(
      approveReservationAction({ status: 'idle' }, form({ reservationId: reservation.id, paymentMode: 'OFFLINE' }))
    ).rejects.toThrow();
  });

  it('Logistiek verlaagt het aantal tafels, en de aanvrager krijgt een mail met het verschil', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const result = await adminEditReservationAction(
      reservation.id,
      materialRequest(eventName, ids.feest, [
        { itemId: ids.tafel, quantity: 8 },
        { itemId: ids.boxen, quantity: 2 },
      ])
    );
    expect(result.ok).toBe(true);

    const after = await reservationByEvent(eventName);
    // M5: wat het lid vroeg, blijft staan naast wat het team toekent.
    expect(after.lines.find((l) => l.itemId === ids.tafel)).toMatchObject({ quantity: 8, requestedQuantity: 10 });
    const audit = await auditNotes(after.id);
    expect(audit.some((row) => row.kind === 'EDITED')).toBe(true);
    expect(mail.sent.some((m) => m.to === people.galabal.email)).toBe(true);
  });

  it('goedkeuren zonder betaalwijze kan niet', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const state = await approveReservationAction({ status: 'idle' }, form({ reservationId: reservation.id }));
    expect(state).toMatchObject({ status: 'error', code: 'MODE_REQUIRED' });
  });

  it('Logistiek keurt goed: elke lijn is toegekend en de aanvrager krijgt een mail', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const state = await approveReservationAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, paymentMode: 'OFFLINE', adminNote: 'Staat zaterdag in het rek.' })
    );
    expect(state.status).toBe('success');

    const after = await reservationByEvent(eventName);
    expect(after.status).toBe('APPROVED');
    expect(after.adminNote).toBe('Staat zaterdag in het rek.');
    expect(after.lines.every((l) => l.lineStatus === 'APPROVED')).toBe(true);
    expect(mail.sent.some((m) => m.to === people.galabal.email)).toBe(true);
  });

  // B3: het veld heet "Nota voor het lid (optioneel)" met als voorbeeld "afhalen
  // kan tussen 18u en 19u"; de goedkeuringsmail zet die nota onder de betaalzin.
  it('B3: de nota voor het lid bij het goedkeuren staat in de mail', async () => {
    as('team');
    const name = `TEST Galabal nota ${tag}`;
    as('galabal');
    await createReservationAction(materialRequest(name, ids.feest, [{ itemId: ids.tafel, quantity: 1 }], { pickup: 60, ret: 61 }));
    as('team');
    const reservation = await reservationByEvent(name);
    await approveReservationAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, paymentMode: 'OFFLINE', adminNote: 'Afhalen kan tussen 18u en 19u.' })
    );
    expect(mail.sent.find((m) => m.to === people.galabal.email)?.text).toContain('Afhalen kan tussen 18u en 19u.');
  });

  it('Logistiek verzet de aanvraag een dag, en dat staat in de historiek', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const preview = await previewShiftAction(reservation.id, dayFromNow(15), dayFromNow(16));
    expect(preview).toMatchObject({ ok: true, fits: true });

    const state = await shiftReservationDatesAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, pickupDate: dayFromNow(15), returnDate: dayFromNow(16) })
    );
    expect(state.status).toBe('success');

    const after = await reservationByEvent(eventName);
    expect(toDateInputValue(after.pickupDate)).toBe(dayFromNow(15));
    expect(toDateInputValue(after.returnDate)).toBe(dayFromNow(16));
    expect(after.status).toBe('APPROVED');
  });

  it('verzetten naar een terugbrengdatum voor de afhaaldatum wordt geweigerd', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const state = await shiftReservationDatesAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, pickupDate: dayFromNow(16), returnDate: dayFromNow(15) })
    );
    expect(state).toMatchObject({ status: 'error', code: 'DATE_ORDER' });
  });

  it('Logistiek zet de lijnen klaar, het lid haalt af en brengt terug', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    for (const line of reservation.lines) {
      expect((await setLinePreparedAction(line.id, true)).ok).toBe(true);
    }
    const prepared = await reservationByEvent(eventName);
    expect(prepared.lines.every((l) => l.preparedAt !== null)).toBe(true);

    expect((await markReturnedAction(reservation.id)).ok).toBe(false); // eerst afhalen
    expect((await markPickedUpAction(reservation.id)).ok).toBe(true);
    expect((await markPickedUpAction(reservation.id)).ok).toBe(false); // geen twee keer
    expect((await markReturnedAction(reservation.id)).ok).toBe(true);

    const done = await reservationByEvent(eventName);
    expect(done.status).toBe('RETURNED');
    const statuses = (await auditNotes(done.id)).filter((r) => r.kind === 'STATUS_CHANGED').map((r) => r.toStatus);
    expect(statuses).toEqual(['APPROVED', 'PICKED_UP', 'RETURNED']);
  });

  it('een teruggebrachte aanvraag kan het lid niet meer annuleren', async () => {
    as('galabal');
    const reservation = await reservationByEvent(eventName);
    const result = await cancelReservationAction(reservation.id);
    expect(result.ok).toBe(false);
  });
});

describe('TEST Cantus en TEST BBQ: de tapinstallaties zijn op', () => {
  const cantus = `TEST Cantus ${tag}`;
  const bbq = `TEST BBQ werkgroep ${tag}`;

  it('de werkgroep vraagt beide tapinstallaties en krijgt ze', async () => {
    as('werkgroep');
    const result = await createReservationAction(
      materialRequest(bbq, null, [{ itemId: ids.tap, quantity: 2 }], { pickup: 20, ret: 22 })
    );
    expect(result.ok).toBe(true);
    const reservation = await reservationByEvent(bbq);
    expect(reservation.requesterType).toBe('WERKGROEP');

    as('team');
    const state = await approveReservationAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, paymentMode: 'OFFLINE' })
    );
    expect(state.status).toBe('success');
  });

  it('de cantus vraagt een tap en tafels in dezelfde periode: goedkeuren botst op de voorraad', async () => {
    as('cantus');
    const result = await createReservationAction(
      materialRequest(
        cantus,
        ids.cultuur,
        [
          { itemId: ids.tap, quantity: 1 },
          { itemId: ids.tafel, quantity: 6 },
        ],
        { pickup: 21, ret: 21 }
      )
    );
    expect(result.ok).toBe(true);

    as('team');
    const reservation = await reservationByEvent(cantus);
    const state = await approveReservationAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, paymentMode: 'OFFLINE' })
    );
    expect(state).toMatchObject({ status: 'error', code: 'NO_STOCK' });
    expect((await reservationByEvent(cantus)).status).toBe('REQUESTED');
  });

  it('Logistiek kent de tap niet toe ("op") en keurt de rest goed', async () => {
    as('team');
    const reservation = await reservationByEvent(cantus);
    const tapLine = reservation.lines.find((l) => l.itemId === ids.tap)!;
    const decision = await saveLineDecisionAction(tapLine.id, {
      lineStatus: 'REJECTED',
      adminNote: 'Op: beide taps zijn die dag bij de BBQ.',
    });
    expect(decision.ok).toBe(true);

    const state = await approveReservationAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, paymentMode: 'OFFLINE' })
    );
    expect(state.status).toBe('success');

    const after = await reservationByEvent(cantus);
    expect(after.status).toBe('APPROVED');
    expect(after.lines.find((l) => l.itemId === ids.tap)).toMatchObject({
      lineStatus: 'REJECTED',
      adminNote: 'Op: beide taps zijn die dag bij de BBQ.',
    });
    expect(after.lines.find((l) => l.itemId === ids.tafel)?.lineStatus).toBe('APPROVED');
    const approval = (await auditNotes(after.id)).find((r) => r.toStatus === 'APPROVED');
    expect(approval?.note).toContain('1 van de 2 items niet toegekend');
  });

  it('de tap opnieuw toekennen kan niet zolang ze op is, en de melding zegt hoeveel er vrij zijn', async () => {
    as('team');
    const reservation = await reservationByEvent(cantus);
    const tapLine = reservation.lines.find((l) => l.itemId === ids.tap)!;
    const result = await saveLineDecisionAction(tapLine.id, { lineStatus: 'APPROVED', adminNote: '' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/nog 0 vrij/);
  });

  it('een aanvraag waarvan alles op is, kan niet goedgekeurd worden', async () => {
    as('cantus');
    const name = `TEST Cantus nacantus ${tag}`;
    expect((await createReservationAction(materialRequest(name, ids.cultuur, [{ itemId: ids.tap, quantity: 1 }], { pickup: 21, ret: 21 }))).ok).toBe(true);
    as('team');
    const reservation = await reservationByEvent(name);
    await saveLineDecisionAction(reservation.lines[0].id, { lineStatus: 'REJECTED', adminNote: 'Op.' });
    const state = await approveReservationAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, paymentMode: 'OFFLINE' })
    );
    expect(state).toMatchObject({ status: 'error', code: 'ALL_REJECTED' });
  });

  // B2: de voorraadcontrole van een teambewerking telt enkel de toegekende
  // lijnen, zoals het goedkeuren. Met de tap op 0 kan het team de tafels nog
  // aanpassen.
  it('B2: een teambewerking van een goedgekeurde aanvraag met een afgewezen lijn lukt', async () => {
    as('team');
    const reservation = await reservationByEvent(cantus);
    const edit = await adminEditReservationAction(
      reservation.id,
      materialRequest(
        cantus,
        ids.cultuur,
        [
          { itemId: ids.tap, quantity: 1 },
          { itemId: ids.tafel, quantity: 5 },
        ],
        { pickup: 21, ret: 21 }
      )
    );
    expect(edit.ok).toBe(true);
    const after = await reservationByEvent(cantus);
    expect(after.status).toBe('APPROVED');
    expect(after.lines.find((l) => l.itemId === ids.tap)).toMatchObject({
      lineStatus: 'REJECTED',
      adminNote: 'Op: beide taps zijn die dag bij de BBQ.',
    });
    expect(after.lines.find((l) => l.itemId === ids.tafel)).toMatchObject({ quantity: 5, lineStatus: 'APPROVED' });
  });

  // B1: een teambewerking maakt de lijnen opnieuw aan, maar neemt de
  // beslissing en de nota van het team per item over. Hier op een aanvraag die
  // nog open staat; B2 hierboven doet hetzelfde op een goedgekeurde.
  it('B1: een teambewerking houdt een afgewezen lijn afgewezen, met de reden', async () => {
    as('cantus');
    const name = `TEST Cantus B1 ${tag}`;
    await createReservationAction(
      materialRequest(name, ids.cultuur, [{ itemId: ids.tap, quantity: 1 }, { itemId: ids.tafel, quantity: 2 }], { pickup: 70, ret: 70 })
    );
    as('team');
    const reservation = await reservationByEvent(name);
    const tapLine = reservation.lines.find((l) => l.itemId === ids.tap)!;
    await saveLineDecisionAction(tapLine.id, { lineStatus: 'REJECTED', adminNote: 'Op.' });
    const edit = await adminEditReservationAction(
      reservation.id,
      materialRequest(name, ids.cultuur, [{ itemId: ids.tap, quantity: 1 }, { itemId: ids.tafel, quantity: 3 }], { pickup: 70, ret: 70 })
    );
    expect(edit.ok).toBe(true);
    const after = await reservationByEvent(name);
    expect(after.lines.find((l) => l.itemId === ids.tap)).toMatchObject({ lineStatus: 'REJECTED', adminNote: 'Op.' });
  });
});

// B6: het conflictpaneel en de markering in de lijst rekenen zoals het
// goedkeuren: een lijn die het team afwees, houdt geen voorraad vast, niet bij
// een andere aanvraag en niet bij de aanvraag zelf.
describe('TEST Fuif: een afgewezen lijn is geen conflict (B6)', () => {
  const fuif = `TEST Fuif ${tag}`;
  const nafuif = `TEST Nafuif ${tag}`;

  it('de werkgroep krijgt tafels maar geen tap', async () => {
    as('werkgroep');
    expect(
      (
        await createReservationAction(
          materialRequest(
            fuif,
            null,
            [
              { itemId: ids.tap, quantity: 1 },
              { itemId: ids.tafel, quantity: 2 },
            ],
            { pickup: 50, ret: 50 }
          )
        )
      ).ok
    ).toBe(true);
    as('team');
    const reservation = await reservationByEvent(fuif);
    const tapLine = reservation.lines.find((l) => l.itemId === ids.tap)!;
    expect((await saveLineDecisionAction(tapLine.id, { lineStatus: 'REJECTED', adminNote: 'Niet nodig.' })).ok).toBe(true);
    expect(
      (await approveReservationAction({ status: 'idle' }, form({ reservationId: reservation.id, paymentMode: 'OFFLINE' }))).status
    ).toBe('success');
  });

  it('een tweede aanvraag voor beide taps die dag toont geen conflict, en goedkeuren lukt', async () => {
    as('cantus');
    expect(
      (await createReservationAction(materialRequest(nafuif, ids.cultuur, [{ itemId: ids.tap, quantity: 2 }], { pickup: 50, ret: 50 }))).ok
    ).toBe(true);
    as('team');
    const reservation = await reservationByEvent(nafuif);
    const { reservationConflicts, conflictingReservationIds } = await import('@/lib/uitleen-server/aanvragen');
    expect(await reservationConflicts(reservation.id)).toEqual([]);
    expect((await conflictingReservationIds()).has(reservation.id)).toBe(false);
    expect(
      (await approveReservationAction({ status: 'idle' }, form({ reservationId: reservation.id, paymentMode: 'OFFLINE' }))).status
    ).toBe('success');
  });

  it('een eigen lijn die het team al afwees, is geen conflict meer', async () => {
    as('galabal');
    const name = `TEST Fuif te laat ${tag}`;
    expect((await createReservationAction(materialRequest(name, ids.feest, [{ itemId: ids.tap, quantity: 1 }], { pickup: 50, ret: 50 }))).ok).toBe(true);
    as('team');
    const reservation = await reservationByEvent(name);
    const { reservationConflicts, conflictingReservationIds } = await import('@/lib/uitleen-server/aanvragen');
    expect(await reservationConflicts(reservation.id)).toHaveLength(1);
    expect((await conflictingReservationIds()).has(reservation.id)).toBe(true);
    await saveLineDecisionAction(reservation.lines[0].id, { lineStatus: 'REJECTED', adminNote: 'Op.' });
    expect(await reservationConflicts(reservation.id)).toEqual([]);
    expect((await conflictingReservationIds()).has(reservation.id)).toBe(false);
  });
});

// Een Collect&Go-bestelling hangt aan de aanvraag met haar ordernummer (M10).
// Wordt die aanvraag geannuleerd, dan krijgt de volgende aanvraag met hetzelfde
// nummer de bestelling mee, in plaats van "de mail is nog niet binnen".
describe('TEST Spaghettiavond: een Collect&Go-bestelling volgt de nieuwe aanvraag', () => {
  const first = `TEST Spaghettiavond ${tag}`;
  const second = `TEST Spaghettiavond opnieuw ${tag}`;
  const orderNumber = `9${String(Date.now()).slice(-8)}`;
  let orderId = '';

  afterAll(async () => {
    if (orderId) await prisma.collectEnGoOrder.deleteMany({ where: { id: orderId } });
  });

  it('de bestelmail is binnen, de post vraagt aan met het nummer en krijgt de bestelling', async () => {
    orderId = (
      await prisma.collectEnGoOrder.create({
        data: { reservationNumber: orderNumber, source: 'test', rawText: 'test' },
      })
    ).id;
    as('galabal');
    const result = await createReservationAction({
      ...materialRequest(first, ids.feest, [{ itemId: ids.tafel, quantity: 1 }], { pickup: 60, ret: 60 }),
      collectGoOrderNumber: orderNumber,
    });
    expect(result.ok).toBe(true);
    const reservation = await reservationByEvent(first);
    expect((await prisma.collectEnGoOrder.findUniqueOrThrow({ where: { id: orderId } })).reservationId).toBe(
      reservation.id
    );
  });

  it('de post annuleert en vraagt opnieuw aan met hetzelfde nummer: de bestelling gaat mee', async () => {
    as('galabal');
    expect((await cancelReservationAction((await reservationByEvent(first)).id)).ok).toBe(true);
    expect(
      (
        await createReservationAction({
          ...materialRequest(second, ids.feest, [{ itemId: ids.tafel, quantity: 1 }], { pickup: 61, ret: 61 }),
          collectGoOrderNumber: orderNumber,
        })
      ).ok
    ).toBe(true);
    const reservation = await reservationByEvent(second);
    expect((await prisma.collectEnGoOrder.findUniqueOrThrow({ where: { id: orderId } })).reservationId).toBe(
      reservation.id
    );
  });
});

describe('TEST Fakbar: hoeveelheden snel bijsturen (M5)', () => {
  const eventName = `TEST Fakbar ${tag}`;
  const period = { pickup: 80, ret: 81 };

  it('bij het indienen is gevraagd gelijk aan het aantal', async () => {
    as('galabal');
    const result = await createReservationAction(
      materialRequest(
        eventName,
        ids.feest,
        [
          { itemId: ids.tafel, quantity: 12 },
          { itemId: ids.boxen, quantity: 2 },
        ],
        period
      )
    );
    expect(result.ok).toBe(true);
    const reservation = await reservationByEvent(eventName);
    expect(reservation.lines.map((l) => [l.quantity, l.requestedQuantity])).toEqual([
      [2, 2],
      [12, 12],
    ]);
  });

  it('een lid kan het aantal niet bijsturen in het beheer', async () => {
    as('galabal');
    const reservation = await reservationByEvent(eventName);
    await expect(saveLineQuantityAction(reservation.lines[0].id, 1)).rejects.toThrow();
  });

  it('Logistiek verlaagt de tafels van 12 naar 8: in de historiek, zonder mail zolang er niet beslist is', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const tafel = reservation.lines.find((l) => l.itemId === ids.tafel)!;
    const result = await saveLineQuantityAction(tafel.id, 8);
    expect(result).toMatchObject({ ok: true, message: 'Aantal opgeslagen.' });

    const after = await reservationByEvent(eventName);
    expect(after.lines.find((l) => l.itemId === ids.tafel)).toMatchObject({ quantity: 8, requestedQuantity: 12 });
    const audit = await auditNotes(after.id);
    expect(audit.at(-1)).toMatchObject({ kind: 'EDITED' });
    expect(audit.at(-1)?.note).toContain('12 → 8');
    expect(mail.sent).toHaveLength(0);
  });

  it('0 of een kommagetal kan niet: daarvoor is "Niet toekennen"', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const tafel = reservation.lines.find((l) => l.itemId === ids.tafel)!;
    for (const bad of [0, -1, 2.5]) {
      const result = await saveLineQuantityAction(tafel.id, bad);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/Niet toekennen/);
    }
  });

  it('het lid past enkel de opmerking aan: de 8 van de 12 tafels blijven staan', async () => {
    as('galabal');
    const reservation = await reservationByEvent(eventName);
    // Het formulier toont wat het lid vroeg (12), niet wat het team toekende.
    const edit = await editReservationAction(reservation.id, {
      ...materialRequest(
        eventName,
        ids.feest,
        [
          { itemId: ids.tafel, quantity: 12 },
          { itemId: ids.boxen, quantity: 2 },
        ],
        period
      ),
      note: 'We komen met twee.',
    });
    expect(edit.ok).toBe(true);
    const after = await reservationByEvent(eventName);
    expect(after.lines.find((l) => l.itemId === ids.tafel)).toMatchObject({ quantity: 8, requestedQuantity: 12 });
    expect(after.lines.find((l) => l.itemId === ids.boxen)).toMatchObject({ quantity: 2, requestedQuantity: 2 });
  });

  it('goedkeuren: de aanvraag is deels toegekend, en de mail zegt hoeveel er gevraagd was', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const state = await approveReservationAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, paymentMode: 'OFFLINE' })
    );
    expect(state.status).toBe('success');

    const after = await reservationByEvent(eventName);
    expect(reservationGrant(after.lines)).toBe('partial');
    expect(lineGrant(after.lines.find((l) => l.itemId === ids.tafel)!)).toBe('partial');
    expect(lineGrant(after.lines.find((l) => l.itemId === ids.boxen)!)).toBe('full');
    expect(mail.sent.find((m) => m.to === people.galabal.email)?.text).toMatch(/8 x Schraagtafel [^\n]*\(12 gevraagd/);
  });

  it('meer toekennen dan er vrij is, kan niet op een goedgekeurde aanvraag, en de melding zegt hoeveel er vrij zijn', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const boxen = reservation.lines.find((l) => l.itemId === ids.boxen)!;
    const result = await saveLineQuantityAction(boxen.id, 5);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/nog 4 vrij/);
    expect((await reservationByEvent(eventName)).lines.find((l) => l.itemId === ids.boxen)?.quantity).toBe(2);
  });

  it('wel meer dan gevraagd binnen de voorraad: het lid krijgt een mail, de lijn blijft volledig', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const boxen = reservation.lines.find((l) => l.itemId === ids.boxen)!;
    expect((await saveLineQuantityAction(boxen.id, 3)).ok).toBe(true);

    const after = await reservationByEvent(eventName);
    expect(after.lines.find((l) => l.itemId === ids.boxen)).toMatchObject({ quantity: 3, requestedQuantity: 2 });
    expect(lineGrant(after.lines.find((l) => l.itemId === ids.boxen)!)).toBe('full');
    expect(after.status).toBe('APPROVED');
    const sent = mail.sent.find((m) => m.to === people.galabal.email);
    expect(sent?.subject).toContain('aangepast');
    expect(sent?.text).toContain('2 → 3');
  });

  it('een teambewerking van de hele aanvraag houdt wat het lid vroeg', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const edit = await adminEditReservationAction(
      reservation.id,
      materialRequest(
        eventName,
        ids.feest,
        [
          { itemId: ids.tafel, quantity: 9 },
          { itemId: ids.boxen, quantity: 3 },
        ],
        period
      )
    );
    expect(edit.ok).toBe(true);
    const after = await reservationByEvent(eventName);
    expect(after.lines.find((l) => l.itemId === ids.tafel)).toMatchObject({
      quantity: 9,
      requestedQuantity: 12,
      lineStatus: 'APPROVED',
    });
    expect(reservationGrant(after.lines)).toBe('partial');
  });

  it('na het afhalen ligt het aantal vast', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    expect((await markPickedUpAction(reservation.id)).ok).toBe(true);
    const result = await saveLineQuantityAction(reservation.lines[0].id, 1);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/afgehaald/);
  });
});

describe('TEST Quiz: een dubbele aanvraag', () => {
  const eventName = `TEST Quiz ${tag}`;

  it('het postlid dient twee keer hetzelfde in', async () => {
    as('galabal');
    for (let i = 0; i < 2; i += 1) {
      const result = await createReservationAction(
        materialRequest(eventName, ids.feest, [{ itemId: ids.boxen, quantity: 2 }], { pickup: 30, ret: 31 })
      );
      expect(result.ok).toBe(true);
    }
    expect(await prisma.uitleenReservation.count({ where: { eventName } })).toBe(2);
  });

  it('afwijzen zonder reden kan niet', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const state = await rejectReservationAction({ status: 'idle' }, form({ reservationId: reservation.id }));
    expect(state).toMatchObject({ status: 'error', code: 'NOTE_REQUIRED' });
  });

  it('Logistiek wijst de tweede af als dubbel, en de reden staat in de mail', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const state = await rejectReservationAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, adminNote: 'Dubbele aanvraag: de eerste blijft staan.' })
    );
    expect(state.status).toBe('success');
    expect((await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservation.id } })).status).toBe('REJECTED');
    expect(mail.sent.find((m) => m.to === people.galabal.email)?.text).toContain('Dubbele aanvraag');
    expect(
      await prisma.uitleenReservation.count({ where: { eventName, status: 'REQUESTED' } })
    ).toBe(1);
  });
});

describe('TEST Career Fair en TEST Sportdag: overlap opgelost door te verzetten', () => {
  const career = `TEST Career Fair ${tag}`;
  const sport = `TEST Sportdag ${tag}`;

  it('Career Fair krijgt drie boxen', async () => {
    as('galabal');
    expect((await createReservationAction(materialRequest(career, ids.feest, [{ itemId: ids.boxen, quantity: 3 }], { pickup: 40, ret: 42 }))).ok).toBe(true);
    as('team');
    const reservation = await reservationByEvent(career);
    expect(
      (await approveReservationAction({ status: 'idle' }, form({ reservationId: reservation.id, paymentMode: 'OFFLINE' }))).status
    ).toBe('success');
  });

  it('Sportdag vraagt drie boxen in een overlappende periode: indienen mag, het voorbeeld toont het conflict', async () => {
    as('cantus');
    expect((await createReservationAction(materialRequest(sport, ids.cultuur, [{ itemId: ids.boxen, quantity: 3 }], { pickup: 41, ret: 41 }))).ok).toBe(true);
    as('team');
    const reservation = await reservationByEvent(sport);
    const preview = await previewShiftAction(reservation.id, dayFromNow(41), dayFromNow(41));
    expect(preview).toMatchObject({ ok: true, fits: false });
    if (preview.ok) expect(preview.detail).toContain('3 gevraagd');
  });

  it('een dag later past het wel: Logistiek verzet en keurt goed', async () => {
    as('team');
    const reservation = await reservationByEvent(sport);
    expect(await previewShiftAction(reservation.id, dayFromNow(43), dayFromNow(43))).toMatchObject({ fits: true });
    const shifted = await shiftReservationDatesAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, pickupDate: dayFromNow(43), returnDate: dayFromNow(43) })
    );
    expect(shifted.status).toBe('success');
    const approved = await approveReservationAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, paymentMode: 'OFFLINE' })
    );
    expect(approved.status).toBe('success');
  });

  it('een goedgekeurde aanvraag mag niet terug in de overlap geschoven worden', async () => {
    as('team');
    const reservation = await reservationByEvent(sport);
    const state = await shiftReservationDatesAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, pickupDate: dayFromNow(41), returnDate: dayFromNow(41) })
    );
    expect(state.status).toBe('error');
    expect((await reservationByEvent(sport)).pickupDate.getTime()).toBe(
      new Date(`${dayFromNow(43)}T00:00:00Z`).getTime()
    );
  });
});

describe('TEST Theokot afterparty: het lid past aan en annuleert', () => {
  const eventName = `TEST Theokot afterparty ${tag}`;

  it('een lid dat een goedgekeurde aanvraag aanpast, zet ze terug ter beslissing', async () => {
    as('cantus');
    expect((await createReservationAction(materialRequest(eventName, ids.cultuur, [{ itemId: ids.tafel, quantity: 4 }], { pickup: 50, ret: 51 }))).ok).toBe(true);
    as('team');
    const reservation = await reservationByEvent(eventName);
    await approveReservationAction({ status: 'idle' }, form({ reservationId: reservation.id, paymentMode: 'OFFLINE' }));

    as('cantus');
    const edit = await editReservationAction(
      reservation.id,
      materialRequest(eventName, ids.cultuur, [{ itemId: ids.tafel, quantity: 6 }], { pickup: 50, ret: 51 })
    );
    expect(edit.ok).toBe(true);
    const after = await reservationByEvent(eventName);
    expect(after.status).toBe('REQUESTED');
    expect(after.lines[0].quantity).toBe(6);
  });

  it('een ander lid kan deze aanvraag niet annuleren', async () => {
    as('galabal');
    const reservation = await reservationByEvent(eventName);
    expect((await cancelReservationAction(reservation.id)).ok).toBe(false);
  });

  it('het lid annuleert, en het team hoort het in de volgende melding', async () => {
    as('cantus');
    const reservation = await reservationByEvent(eventName);
    expect((await cancelReservationAction(reservation.id)).ok).toBe(true);
    const after = await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservation.id } });
    expect(after.status).toBe('CANCELLED');
    const audit = await auditNotes(reservation.id);
    expect(audit.at(-1)).toMatchObject({ toStatus: 'CANCELLED', note: 'Geannuleerd door de aanvrager' });
  });
});

describe('TEST Galabal flesserke: reserveren bij het aanvragen, verbruiken, de oudste lading eerst', () => {
  const eventName = `TEST Galabal flesserke ${tag}`;

  it('een externe kan geen flesserke aanvragen', async () => {
    as('extern');
    const result = await createFlesserkeReservationAction({
      ...materialRequest(eventName, null, []),
      requesterType: 'EXTERN',
      flesserkeLines: [{ itemId: ids.cola, quantity: 1 }],
    });
    expect(result.ok).toBe(false);
  });

  it('meer vragen dan er in het flesserke staat, wordt bij het indienen geweigerd', async () => {
    as('galabal');
    const result = await createFlesserkeReservationAction({
      ...materialRequest(eventName, ids.feest, []),
      flesserkeLines: [{ itemId: ids.cola, quantity: 16 }],
    });
    expect(result.ok).toBe(false);
  });

  it('het postlid vraagt 8 cola, Logistiek keurt goed', async () => {
    as('galabal');
    const result = await createFlesserkeReservationAction({
      ...materialRequest(eventName, ids.feest, []),
      flesserkeLines: [{ itemId: ids.cola, quantity: 8 }],
    });
    expect(result.ok).toBe(true);
    as('team');
    const reservation = await reservationByEvent(eventName);
    expect(
      (await approveReservationAction({ status: 'idle' }, form({ reservationId: reservation.id, paymentMode: 'OFFLINE' }))).status
    ).toBe('success');
  });

  it('M3: een tweede post die 10 vraagt, wordt al bij het indienen geweigerd, met wat er nog vrij is', async () => {
    as('cantus');
    const other = `TEST Cantus flesserke ${tag}`;
    const result = await createFlesserkeReservationAction({
      ...materialRequest(other, ids.cultuur, []),
      flesserkeLines: [{ itemId: ids.cola, quantity: 10 }],
    });
    expect(result).toMatchObject({ ok: false, code: 'NO_STOCK' });
    if (!result.ok) expect(result.error).toContain('nog maar 7 vrij');
    expect(await prisma.uitleenReservation.count({ where: { eventName: other } })).toBe(0);
  });

  it('M3: een aanvraag die nog beslist moet worden, houdt haar flessen al vast', async () => {
    as('werkgroep');
    const bbq = `TEST BBQ flesserke ${tag}`;
    expect(
      (await createFlesserkeReservationAction({
        ...materialRequest(bbq, null, []),
        requesterName: 'Werkgroep BBQ',
        flesserkeLines: [{ itemId: ids.cola, quantity: 4 }],
      })).ok
    ).toBe(true);
    expect((await reservationByEvent(bbq)).status).toBe('REQUESTED');

    as('cantus');
    const result = await createFlesserkeReservationAction({
      ...materialRequest(`TEST Cantus flesserke ${tag}`, ids.cultuur, []),
      flesserkeLines: [{ itemId: ids.cola, quantity: 4 }],
    });
    expect(result).toMatchObject({ ok: false, code: 'NO_STOCK' });
    if (!result.ok) expect(result.error).toContain('nog maar 3 vrij');
  });

  it('M3: bij het bewerken telt de eigen aanvraag niet mee', async () => {
    as('werkgroep');
    const bbq = `TEST BBQ flesserke ${tag}`;
    const reservation = await reservationByEvent(bbq);
    const input = {
      ...materialRequest(bbq, null, []),
      requesterName: 'Werkgroep BBQ',
    };
    // 15 min de 8 van het galabal: 7 vrij voor deze aanvraag, ook al houdt ze er zelf al 4 vast.
    expect(
      (await editFlesserkeReservationAction(reservation.id, {
        ...input,
        flesserkeLines: [{ itemId: ids.cola, quantity: 7 }],
      })).ok
    ).toBe(true);
    const tooMany = await editFlesserkeReservationAction(reservation.id, {
      ...input,
      flesserkeLines: [{ itemId: ids.cola, quantity: 8 }],
    });
    expect(tooMany).toMatchObject({ ok: false, code: 'NO_STOCK' });
    const after = await reservationByEvent(bbq);
    expect(after.flesserkeLines[0]?.quantity).toBe(7);
  });

  it('M3: ook het team kan een open aanvraag niet boven de vrije voorraad zetten', async () => {
    as('team');
    const bbq = `TEST BBQ flesserke ${tag}`;
    const reservation = await reservationByEvent(bbq);
    const result = await adminEditFlesserkeReservationAction(reservation.id, {
      ...materialRequest(bbq, null, []),
      requesterName: 'Werkgroep BBQ',
      flesserkeLines: [{ itemId: ids.cola, quantity: 9 }],
    });
    expect(result.ok).toBe(false);
  });

  it('M7: de lijst voor leden toont totaal, gereserveerd en beschikbaar', async () => {
    const catalog = await getFlesserkeCatalog();
    const cola = catalog.flatMap((category) => category.items).find((item) => item.id === ids.cola);
    expect(cola).toMatchObject({ quantity: 15, reserved: 15, available: 0 });
  });

  it('M7: het beheer toont welke aanvragen de cola vasthouden', async () => {
    const { items } = await adminFlesserke();
    const cola = items.find((item) => item.id === ids.cola);
    expect(cola?.reserved).toBe(15);
    expect(cola?.holders.map((holder) => [holder.eventName, holder.status, holder.quantity]).sort()).toEqual(
      [
        [`TEST BBQ flesserke ${tag}`, 'REQUESTED', 7],
        [`TEST Galabal flesserke ${tag}`, 'APPROVED', 8],
      ].sort()
    );
  });

  it('M3: annuleren geeft de flessen meteen vrij voor een andere post', async () => {
    as('werkgroep');
    const bbq = await reservationByEvent(`TEST BBQ flesserke ${tag}`);
    expect((await cancelReservationAction(bbq.id)).ok).toBe(true);

    as('cantus');
    const other = `TEST Cantus flesserke ${tag}`;
    expect(
      (await createFlesserkeReservationAction({
        ...materialRequest(other, ids.cultuur, []),
        flesserkeLines: [{ itemId: ids.cola, quantity: 7 }],
      })).ok
    ).toBe(true);
    // Goedkeuren lukt ook: de eigen aanvraag telt daar niet mee.
    as('team');
    const reservation = await reservationByEvent(other);
    expect(
      (await approveReservationAction({ status: 'idle' }, form({ reservationId: reservation.id, paymentMode: 'OFFLINE' }))).status
    ).toBe('success');
  });

  it('3 komen ongeopend terug: 5 verbruikt, en die komen uit de lading die het eerst vervalt', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    expect((await markPickedUpAction(reservation.id)).ok).toBe(true);
    const line = reservation.flesserkeLines[0];
    expect((await markReturnedAction(reservation.id, { [line.id]: 3 })).ok).toBe(true);

    const batches = await prisma.uitleenFlesserkeBatch.findMany({ where: { itemId: ids.cola } });
    expect(batches.find((b) => b.id === ids.colaVroeg)?.quantity ?? 0).toBe(0);
    expect(batches.find((b) => b.id === ids.colaLaat)?.quantity).toBe(10);
    const item = await prisma.uitleenFlesserkeItem.findUniqueOrThrow({ where: { id: ids.cola } });
    expect(item.quantity).toBe(10);
    expect((await prisma.uitleenFlesserkeLine.findUniqueOrThrow({ where: { id: line.id } })).returnedQuantity).toBe(3);
  });

  // Nu: 10 in de kast, 7 vast bij de cantus, dus 3 vrij.
  it('een afwijzing terugdraaien kan niet als haar flessen intussen aan een ander gingen', async () => {
    const first = `TEST BBQ flesserke bis ${tag}`;
    const second = `TEST BBQ flesserke ter ${tag}`;
    as('werkgroep');
    expect(
      (await createFlesserkeReservationAction({
        ...materialRequest(first, null, []),
        requesterName: 'Werkgroep BBQ',
        flesserkeLines: [{ itemId: ids.cola, quantity: 3 }],
      })).ok
    ).toBe(true);
    as('team');
    const rejected = await reservationByEvent(first);
    expect(
      (await rejectReservationAction({ status: 'idle' }, form({ reservationId: rejected.id, adminNote: 'Verkeerde datum.' })))
        .status
    ).toBe('success');

    as('werkgroep');
    expect(
      (await createFlesserkeReservationAction({
        ...materialRequest(second, null, []),
        requesterName: 'Werkgroep BBQ',
        flesserkeLines: [{ itemId: ids.cola, quantity: 3 }],
      })).ok
    ).toBe(true);

    as('team');
    const refused = await reopenReservationAction(rejected.id);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error).toContain('De afwijzing blijft staan');
    expect((await reservationByEvent(first)).status).toBe('REJECTED');

    // Gaat de tweede weg, dan kan de eerste wel terug.
    as('werkgroep');
    expect((await cancelReservationAction((await reservationByEvent(second)).id)).ok).toBe(true);
    as('team');
    expect((await reopenReservationAction(rejected.id)).ok).toBe(true);
    expect((await reservationByEvent(first)).status).toBe('REQUESTED');
  });
});

// Na een correctie van de voorraad naar beneden passen twee open aanvragen niet
// meer samen. Wie eerst aanvroeg, gaat voor; zonder die regel telde elk de
// andere mee en kon geen van beide nog goedgekeurd worden.
describe('TEST Fanta: wie eerst aanvroeg, gaat voor bij het goedkeuren', () => {
  const fanta = randomUUID();
  const batch = randomUUID();
  const first = `TEST Fanta eerst ${tag}`;
  const later = `TEST Fanta later ${tag}`;

  beforeAll(async () => {
    await prisma.uitleenFlesserkeItem.create({
      data: {
        id: fanta,
        name: `Fanta ${tag}`,
        quantity: 10,
        batches: { create: [{ id: batch, quantity: 10, expiryDate: new Date(Date.now() + 100 * DAY) }] },
      },
    });
  });

  afterAll(async () => {
    await prisma.uitleenFlesserkeLine.deleteMany({ where: { flesserkeItemId: fanta } });
    await prisma.uitleenFlesserkeBatch.deleteMany({ where: { itemId: fanta } });
    await prisma.uitleenFlesserkeItem.deleteMany({ where: { id: fanta } });
  });

  it('twee posten vragen 6 en 4, daarna blijken er maar 8 te zijn', async () => {
    as('galabal');
    expect(
      (await createFlesserkeReservationAction({
        ...materialRequest(first, ids.feest, []),
        flesserkeLines: [{ itemId: fanta, quantity: 6 }],
      })).ok
    ).toBe(true);
    as('cantus');
    expect(
      (await createFlesserkeReservationAction({
        ...materialRequest(later, ids.cultuur, []),
        flesserkeLines: [{ itemId: fanta, quantity: 4 }],
      })).ok
    ).toBe(true);
    await prisma.uitleenFlesserkeBatch.update({ where: { id: batch }, data: { quantity: 8 } });
    await prisma.uitleenFlesserkeItem.update({ where: { id: fanta }, data: { quantity: 8 } });
  });

  it('de eerste kan goedgekeurd worden, de latere krijgt een melding over het flesserke', async () => {
    as('team');
    const a = await reservationByEvent(first);
    expect(
      (await approveReservationAction({ status: 'idle' }, form({ reservationId: a.id, paymentMode: 'OFFLINE' }))).status
    ).toBe('success');
    const b = await reservationByEvent(later);
    const state = await approveReservationAction({ status: 'idle' }, form({ reservationId: b.id, paymentMode: 'OFFLINE' }));
    expect(state).toMatchObject({ status: 'error', code: 'FLESSERKE_NO_STOCK' });
  });
});

describe('TEST Galabal vervoer: ritten, overlap en afwijzen', () => {
  const eventName = `TEST Galabal vervoer ${tag}`;

  function trip(purpose: string, startHour: number, endHour: number, extra: Record<string, unknown> = {}) {
    return {
      startAt: momentFromNow(25, startHour),
      endAt: momentFromNow(25, endHour),
      purpose,
      cargoNote: '20 bierbakken en 4 tafels',
      pickupAddress: 'Loods',
      destination: 'Waaiberg',
      note: '',
      vehicleIds: [ids.kar],
      eventName,
      helpers: [{ name: 'Bijrijder Een', phone: '0470 11 11 11' }],
      groupId: ids.feest,
      ...extra,
    };
  }

  it('een rit die eindigt voor ze begint, of niet op een kwartier valt, wordt geweigerd', async () => {
    as('galabal');
    expect((await createVanBookingAction(trip(`Opbouw ${tag}`, 14, 12))).ok).toBe(false);
    expect(
      (await createVanBookingAction({ ...trip(`Opbouw ${tag}`, 14, 16), startAt: momentFromNow(25, 14, 7) })).ok
    ).toBe(false);
  });

  it('het postlid vraagt de opbouwrit met een bijrijder', async () => {
    as('galabal');
    const result = await createVanBookingAction(trip(`Opbouw galabal ${tag}`, 14, 16));
    expect(result.ok).toBe(true);
    const booking = await prisma.uitleenTransportBooking.findFirstOrThrow({
      where: { userId: ids.galabal, purpose: `Opbouw galabal ${tag}` },
      include: { helpers: true },
    });
    expect(booking.status).toBe('REQUESTED');
    expect(booking.helpers.map((h) => h.name)).toEqual(['Bijrijder Een']);
  });

  it('Logistiek keurt goed met een chauffeur', async () => {
    as('team');
    const booking = await prisma.uitleenTransportBooking.findFirstOrThrow({ where: { purpose: `Opbouw galabal ${tag}`, userId: ids.galabal } });
    const state = await approveTransportAction(
      { status: 'idle' },
      form({ bookingId: booking.id, paymentMode: 'OFFLINE', driverId: ids.chauffeur })
    );
    expect(state.status).toBe('success');
    const after = await prisma.uitleenTransportBooking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(after.status).toBe('APPROVED');
    expect(after.driverId).toBe(ids.chauffeur);
  });

  it('een andere post wil de kar op hetzelfde uur: zonder vinkje weigert het goedkeuren en zegt het waarmee', async () => {
    as('cantus');
    expect(
      (await createVanBookingAction({ ...trip(`Cantus tafels halen ${tag}`, 15, 17), groupId: ids.cultuur, eventName: `TEST Cantus vervoer ${tag}` })).ok
    ).toBe(true);
    as('team');
    const booking = await prisma.uitleenTransportBooking.findFirstOrThrow({ where: { purpose: `Cantus tafels halen ${tag}` } });
    const refused = await approveTransportAction(
      { status: 'idle' },
      form({ bookingId: booking.id, paymentMode: 'OFFLINE' })
    );
    expect(refused).toMatchObject({ status: 'error', code: 'OVERLAP' });
    if (refused.status === 'error') expect(refused.detail ?? '').not.toBe('');

    const forced = await approveTransportAction(
      { status: 'idle' },
      form({ bookingId: booking.id, paymentMode: 'OFFLINE', allowOverlap: 'on' })
    );
    expect(forced.status).toBe('success');
    const audit = await prisma.uitleenAuditLog.findMany({ where: { transportBookingId: booking.id } });
    expect(audit.some((row) => /bewust ingepland over/.test(row.note ?? ''))).toBe(true);
  });

  it('een heen-en-terugrit wordt in haar geheel afgewezen, met een reden', async () => {
    as('galabal');
    expect(
      (await createVanBookingAction({
        ...trip(`Afbraak galabal ${tag}`, 9, 10),
        startAt: momentFromNow(26, 9),
        endAt: momentFromNow(26, 10),
        returnStartAt: momentFromNow(26, 16),
        returnEndAt: momentFromNow(26, 17),
      })).ok
    ).toBe(true);
    const legs = await prisma.uitleenTransportBooking.findMany({ where: { purpose: `Afbraak galabal ${tag}` } });
    expect(legs).toHaveLength(2);

    as('team');
    expect(
      await rejectTransportAction({ status: 'idle' }, form({ bookingId: legs[0].id }))
    ).toMatchObject({ status: 'error', code: 'NOTE_REQUIRED' });
    const state = await rejectTransportAction(
      { status: 'idle' },
      form({ bookingId: legs[0].id, adminNote: 'Fout: de afbraak is pas zondag, vraag opnieuw aan.' })
    );
    expect(state.status).toBe('success');
    const after = await prisma.uitleenTransportBooking.findMany({ where: { purpose: `Afbraak galabal ${tag}` } });
    expect(after.every((leg) => leg.status === 'REJECTED')).toBe(true);
  });

  it('het lid annuleert een goedgekeurde rit', async () => {
    as('galabal');
    const booking = await prisma.uitleenTransportBooking.findFirstOrThrow({ where: { purpose: `Opbouw galabal ${tag}` } });
    expect((await cancelVanBookingAction(booking.id)).ok).toBe(true);
    expect((await prisma.uitleenTransportBooking.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe('CANCELLED');
  });
});

describe('TEST Extern trouwfeest: externen', () => {
  it('zolang externe aanvragen dicht staan, verwijst de melding naar de mail van Logistiek', async () => {
    const before = await prisma.setting.findUnique({ where: { key: 'logistiek.settings' } });
    const current = (before?.value ?? {}) as Record<string, unknown>;
    await prisma.setting.upsert({
      where: { key: 'logistiek.settings' },
      create: { key: 'logistiek.settings', value: { ...current, externalRequestsOpen: false } },
      update: { value: { ...current, externalRequestsOpen: false } },
    });
    try {
      as('extern');
      const result = await createReservationAction({
        ...materialRequest(`TEST Extern trouwfeest ${tag}`, null, [{ itemId: ids.tafel, quantity: 2 }]),
        requesterType: 'EXTERN',
        createEvent: false,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('logistiek@vtk.be');
    } finally {
      if (before) await prisma.setting.update({ where: { key: 'logistiek.settings' }, data: { value: before.value as never } });
      else await prisma.setting.delete({ where: { key: 'logistiek.settings' } });
    }
  });
});
