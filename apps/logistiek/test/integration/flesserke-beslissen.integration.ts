import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { toDateInputValue } from '@/lib/uitleen';

/**
 * Een flesserke-aanvraag per lijn beslissen (M26), tegen een echte database.
 *
 * Elke stap langs de echte server actions, met enkel de sessie, de mail en de
 * Next-cache vervangen (zoals `scenarios-flesserke-cg.integration.ts`): de
 * lijnen een voor een, elk meteen bewaard; Bevestigen met de toegekende
 * aantallen; een afwijzing met reden; de voorraad die een geweigerde lijn
 * vrijgeeft; een aanvraag van voor M26 die blijft optellen zoals voordien; en
 * de oude link naar /beheer/aanvragen/<id> die doorstuurt.
 */

const mail = vi.hoisted(() => ({ sent: [] as Array<{ to: string; subject: string; text?: string }> }));
vi.mock('@vtk/mail', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vtk/mail')>()),
  sendMail: vi.fn(async (input: { to: string; subject: string; text?: string }) => {
    mail.sent.push(input);
    return true;
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
// `redirect` en `notFound` gooien in Next een eigen fout; hier een herkenbare.
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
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

const { createFlesserkeReservationAction, editFlesserkeReservationAction } = await import('@/app/actions/uitleen');
const {
  setFlesserkeLineStatusAction,
  setFlesserkeLineQuantityAction,
  setFlesserkeLineNoteAction,
  confirmFlesserkeRequestAction,
  rejectFlesserkeRequestAction,
} = await import('@/app/actions/beheer/flesserke-aanvragen');
const { markPickedUpAction, markReturnedAction } = await import('@/app/actions/beheer/aanvragen');
const { reopenReservationAction } = await import('@/app/actions/beheer/terugdraaien');
const { flesserkeReserved } = await import('@/lib/uitleen-server/flesserke');
const { memberFlesserkeLines } = await import('@/lib/flesserke-decision');

const DAY = 24 * 60 * 60 * 1000;
const tag = randomUUID().slice(0, 8);

function dayFromNow(days: number): string {
  return toDateInputValue(new Date(Date.now() + days * DAY));
}

const ids = {
  feest: randomUUID(),
  lid: randomUUID(),
  team: randomUUID(),
  jupiler: randomUUID(),
  chips: randomUUID(),
  cola: randomUUID(),
};

const people: Record<'lid' | 'team', Persona> = {
  lid: {
    userId: ids.lid,
    name: 'Cantus Lid',
    email: `cantus-m26-${tag}@vtk.test`,
    groups: [{ id: ids.feest, type: 'PRAESIDIUM' }],
    permissions: [],
  },
  team: {
    userId: ids.team,
    name: 'Logistiek Teamlid',
    email: `team-m26-${tag}@vtk.test`,
    groups: [],
    permissions: ['logistiek.manage'],
  },
};

function as(who: keyof typeof people) {
  session.current = people[who];
}

function request(eventName: string, flesserkeLines: Array<{ itemId: string; quantity: number }>) {
  return {
    requesterType: 'INTERN',
    groupId: ids.feest,
    eventName,
    pickupDate: dayFromNow(10),
    returnDate: dayFromNow(11),
    createEvent: false,
    lines: [],
    flesserkeLines,
  };
}

async function linesOf(reservationId: string) {
  const lines = await prisma.uitleenFlesserkeLine.findMany({
    where: { reservationId },
    select: {
      id: true,
      flesserkeItemId: true,
      itemName: true,
      quantity: true,
      requestedQuantity: true,
      lineStatus: true,
      adminNote: true,
      returnedQuantity: true,
    },
  });
  const by = (itemId: string) => lines.find((line) => line.flesserkeItemId === itemId)!;
  return { all: lines, jupiler: by(ids.jupiler), chips: by(ids.chips), cola: by(ids.cola) };
}

async function submit(eventName: string, quantities: { jupiler: number; chips: number; cola: number }) {
  as('lid');
  const result = await createFlesserkeReservationAction(
    request(eventName, [
      { itemId: ids.jupiler, quantity: quantities.jupiler },
      { itemId: ids.chips, quantity: quantities.chips },
      { itemId: ids.cola, quantity: quantities.cola },
    ])
  );
  expect(result).toMatchObject({ ok: true });
  return prisma.uitleenReservation.findFirstOrThrow({ where: { eventName }, orderBy: { createdAt: 'desc' } });
}

async function stock(itemId: string) {
  return (await prisma.uitleenFlesserkeItem.findUniqueOrThrow({ where: { id: itemId } })).quantity;
}

/** Wat elke andere aanvraag in de gedeelde database vasthoudt, telt niet mee in deze test. */
async function heldBy(reservationId: string, itemId: string) {
  const all = await flesserkeReserved(prisma);
  const without = await flesserkeReserved(prisma, { excludeReservationId: reservationId });
  return (all.get(itemId) ?? 0) - (without.get(itemId) ?? 0);
}

beforeAll(async () => {
  await prisma.user.createMany({
    data: Object.values(people).map((p) => ({ id: p.userId, name: p.name, email: p.email })),
  });
  await prisma.group.create({
    data: {
      id: ids.feest,
      code: `cantus-m26-${tag}`,
      slug: `cantus-m26-${tag}`,
      nameNl: `Cantus ${tag}`,
      nameEn: `Cantus ${tag}`,
      type: 'PRAESIDIUM',
    },
  });
  const item = (id: string, name: string, quantity: number) =>
    prisma.uitleenFlesserkeItem.create({
      data: {
        id,
        name: `${name} ${tag}`,
        quantity,
        batches: { create: [{ quantity, expiryDate: new Date(Date.now() + 200 * DAY) }] },
      },
    });
  await item(ids.jupiler, 'TEST Jupiler', 30);
  await item(ids.chips, 'TEST Chips', 12);
  await item(ids.cola, 'TEST Cola', 8);
});

afterAll(async () => {
  const users = Object.values(people).map((p) => p.userId);
  const reservations = await prisma.uitleenReservation.findMany({
    where: { userId: { in: users } },
    select: { id: true },
  });
  const reservationIds = reservations.map((r) => r.id);
  await prisma.uitleenAuditLog.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenFlesserkeLine.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenReservation.deleteMany({ where: { id: { in: reservationIds } } });
  await prisma.uitleenFlesserkeBatch.deleteMany({ where: { itemId: { in: [ids.jupiler, ids.chips, ids.cola] } } });
  await prisma.uitleenFlesserkeItem.deleteMany({ where: { id: { in: [ids.jupiler, ids.chips, ids.cola] } } });
  await prisma.group.deleteMany({ where: { id: ids.feest } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
});

beforeEach(() => {
  mail.sent.length = 0;
  session.current = null;
});

describe('flesserke per lijn beslissen (M26)', () => {
  it('bewaart elke lijn apart, zonder mail en zonder historiekregel voor het lid', async () => {
    const reservation = await submit(`TEST M26 cantus ${tag}`, { jupiler: 6, chips: 10, cola: 2 });
    const submitted = await linesOf(reservation.id);
    expect(submitted.jupiler).toMatchObject({ quantity: 6, requestedQuantity: 6, lineStatus: 'REQUESTED' });
    const auditsBefore = await prisma.uitleenAuditLog.count({ where: { reservationId: reservation.id } });
    mail.sent.length = 0;

    as('team');
    expect(await setFlesserkeLineStatusAction(submitted.jupiler.id, 'APPROVED')).toMatchObject({ ok: true });
    // Elke klik staat meteen in de database: wie nu herlaadt, ziet ze.
    expect((await linesOf(reservation.id)).jupiler.lineStatus).toBe('APPROVED');

    expect(await setFlesserkeLineQuantityAction(submitted.jupiler.id, 4)).toMatchObject({
      ok: true,
      line: { quantity: 4, requestedQuantity: 6, lineStatus: 'APPROVED' },
    });
    expect(await setFlesserkeLineStatusAction(submitted.chips.id, 'REJECTED')).toMatchObject({ ok: true });
    expect(await setFlesserkeLineNoteAction(submitted.chips.id, 'vervalt voor de cantus')).toMatchObject({ ok: true });

    const decided = await linesOf(reservation.id);
    expect(decided.jupiler).toMatchObject({ quantity: 4, requestedQuantity: 6, lineStatus: 'APPROVED' });
    expect(decided.chips).toMatchObject({ lineStatus: 'REJECTED', adminNote: 'vervalt voor de cantus' });
    expect(decided.cola).toMatchObject({ quantity: 2, lineStatus: 'REQUESTED' });

    // De geweigerde chips en de twee verlaagde Jupiler zijn meteen vrij.
    expect(await heldBy(reservation.id, ids.chips)).toBe(0);
    expect(await heldBy(reservation.id, ids.jupiler)).toBe(4);

    // Het lid merkt niets tot Bevestigen.
    expect(mail.sent).toEqual([]);
    expect(await prisma.uitleenAuditLog.count({ where: { reservationId: reservation.id } })).toBe(auditsBefore);
    const fresh = await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservation.id } });
    expect(fresh.status).toBe('REQUESTED');
    const view = memberFlesserkeLines(fresh.status, decided.all);
    expect(view.refused).toEqual([]);
    expect(view.granted.find((line) => line.flesserkeItemId === ids.jupiler)?.shown).toBe(6);
  });

  it('weigert een hoger aantal dan er vrij is, en laat de lijn staan', async () => {
    const reservation = await prisma.uitleenReservation.findFirstOrThrow({
      where: { eventName: `TEST M26 cantus ${tag}` },
    });
    const { cola } = await linesOf(reservation.id);
    as('team');
    const result = await setFlesserkeLineQuantityAction(cola.id, 99);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('Verlaag het aantal') });
    expect((await linesOf(reservation.id)).cola.quantity).toBe(2);
  });

  it('Bevestigen keurt goed met de toegekende aantallen; een open lijn gaat mee zoals ze staat', async () => {
    const reservation = await prisma.uitleenReservation.findFirstOrThrow({
      where: { eventName: `TEST M26 cantus ${tag}` },
    });
    as('team');
    const result = await confirmFlesserkeRequestAction(reservation.id, { note: 'Afhalen in de kelder.' });
    expect(result).toMatchObject({ ok: true, message: expect.stringContaining('2 van de 3') });

    const after = await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservation.id } });
    expect(after).toMatchObject({ status: 'APPROVED', adminNote: 'Afhalen in de kelder.', paymentMode: 'OFFLINE' });
    const lines = await linesOf(reservation.id);
    expect(lines.jupiler).toMatchObject({ quantity: 4, lineStatus: 'APPROVED' });
    expect(lines.cola).toMatchObject({ quantity: 2, lineStatus: 'APPROVED' });
    expect(lines.chips.lineStatus).toBe('REJECTED');

    // Eén historiekregel, met wat anders ging dan gevraagd.
    const audit = await prisma.uitleenAuditLog.findFirstOrThrow({
      where: { reservationId: reservation.id, kind: 'STATUS_CHANGED', toStatus: 'APPROVED' },
    });
    expect(audit.note).toContain('niet toegekend (TEST Chips');
    expect(audit.note).toContain('4 van 6');

    // De mail aan het lid: wat het krijgt en wat niet.
    const toMember = mail.sent.find((sent) => sent.to === people.lid.email);
    expect(toMember?.subject).toContain('goedgekeurd');
    expect(toMember?.text).toContain('4 x TEST Jupiler');
    expect(toMember?.text).toContain('Niet toegekend:\n- 10 x TEST Chips');

    // Na het bevestigen ligt de lijn vast.
    expect(await setFlesserkeLineStatusAction(lines.chips.id, 'APPROVED')).toMatchObject({ ok: false });
  });

  it('teruggebracht: enkel wat meeging, telt als verbruik', async () => {
    const reservation = await prisma.uitleenReservation.findFirstOrThrow({
      where: { eventName: `TEST M26 cantus ${tag}` },
    });
    const lines = await linesOf(reservation.id);
    const before = { jupiler: await stock(ids.jupiler), chips: await stock(ids.chips), cola: await stock(ids.cola) };
    as('team');
    expect(await markPickedUpAction(reservation.id)).toMatchObject({ ok: true });
    expect(
      await markReturnedAction(reservation.id, { [lines.jupiler.id]: 1, [lines.cola.id]: 0, [lines.chips.id]: 5 })
    ).toMatchObject({ ok: true });
    expect(await stock(ids.jupiler)).toBe(before.jupiler - 3);
    expect(await stock(ids.cola)).toBe(before.cola - 2);
    // Geweigerd: niets afgeboekt, ook al stond er een getal bij.
    expect(await stock(ids.chips)).toBe(before.chips);
    expect((await linesOf(reservation.id)).chips.returnedQuantity).toBeNull();
  });

  it('elke lijn geweigerd: Bevestigen wijst af, en vraagt dan een reden', async () => {
    const reservation = await submit(`TEST M26 alles weg ${tag}`, { jupiler: 1, chips: 1, cola: 1 });
    const lines = await linesOf(reservation.id);
    as('team');
    for (const line of lines.all) {
      expect(await setFlesserkeLineStatusAction(line.id, 'REJECTED')).toMatchObject({ ok: true });
    }
    expect(await confirmFlesserkeRequestAction(reservation.id, { note: '  ' })).toMatchObject({
      ok: false,
      error: expect.stringContaining('reden'),
    });
    expect((await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservation.id } })).status).toBe(
      'REQUESTED'
    );
    mail.sent.length = 0;
    expect(await confirmFlesserkeRequestAction(reservation.id, { note: 'Alles al vergeven' })).toMatchObject({
      ok: true,
    });
    const after = await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservation.id } });
    expect(after).toMatchObject({ status: 'REJECTED', adminNote: 'Alles al vergeven' });
    expect(mail.sent.find((sent) => sent.to === people.lid.email)?.subject).toContain('afgewezen');

    // Terugdraaien zet elke lijn weer open, en dan houdt ze weer vast.
    expect(await reopenReservationAction(reservation.id)).toMatchObject({ ok: true });
    const reopened = await linesOf(reservation.id);
    expect(reopened.all.every((line) => line.lineStatus === 'REQUESTED')).toBe(true);
    expect(await heldBy(reservation.id, ids.cola)).toBe(1);
  });

  it('de hele aanvraag afwijzen vraagt een reden en weigert elke lijn', async () => {
    const reservation = await submit(`TEST M26 dubbel ${tag}`, { jupiler: 2, chips: 1, cola: 1 });
    const lines = await linesOf(reservation.id);
    as('team');
    await setFlesserkeLineStatusAction(lines.jupiler.id, 'APPROVED');
    expect(await rejectFlesserkeRequestAction(reservation.id, '')).toMatchObject({ ok: false });
    expect(await rejectFlesserkeRequestAction(reservation.id, 'Dubbel ingediend')).toMatchObject({ ok: true });
    const after = await linesOf(reservation.id);
    expect(after.all.every((line) => line.lineStatus === 'REJECTED')).toBe(true);
    expect(await heldBy(reservation.id, ids.jupiler)).toBe(0);
  });

  it('het lid past aan: een ongewijzigd aantal houdt de beslissing, een ander aantal is een nieuwe vraag', async () => {
    const reservation = await submit(`TEST M26 aanpassen ${tag}`, { jupiler: 6, chips: 2, cola: 1 });
    const lines = await linesOf(reservation.id);
    as('team');
    await setFlesserkeLineQuantityAction(lines.jupiler.id, 5);
    await setFlesserkeLineStatusAction(lines.chips.id, 'REJECTED');
    await setFlesserkeLineNoteAction(lines.chips.id, 'op');

    as('lid');
    const edited = await editFlesserkeReservationAction(
      reservation.id,
      request(reservation.eventName, [
        { itemId: ids.jupiler, quantity: 6 },
        { itemId: ids.chips, quantity: 2 },
        { itemId: ids.cola, quantity: 3 },
      ])
    );
    expect(edited).toMatchObject({ ok: true });
    const after = await linesOf(reservation.id);
    expect(after.jupiler).toMatchObject({ quantity: 5, requestedQuantity: 6, lineStatus: 'REQUESTED' });
    expect(after.chips).toMatchObject({ lineStatus: 'REJECTED', adminNote: 'op' });
    expect(after.cola).toMatchObject({ quantity: 3, requestedQuantity: 3, lineStatus: 'REQUESTED' });
  });

  it('een aanvraag van voor M26 telt en verbruikt zoals voordien', async () => {
    // Zoals de migratie ze achterliet: goedgekeurd, elke lijn APPROVED en geen
    // gevraagd aantal.
    const old = await prisma.uitleenReservation.create({
      data: {
        userId: ids.lid,
        requesterType: 'INTERN',
        groupId: ids.feest,
        totalPriceCents: 0,
        totalDepositCents: 0,
        eventName: `TEST M26 oud ${tag}`,
        pickupDate: new Date(`${dayFromNow(5)}T00:00:00.000Z`),
        returnDate: new Date(`${dayFromNow(6)}T00:00:00.000Z`),
        status: 'APPROVED',
        paymentMode: 'OFFLINE',
        flesserkeLines: {
          create: [{ flesserkeItemId: ids.cola, itemName: `TEST Cola ${tag}`, quantity: 2, lineStatus: 'APPROVED' }],
        },
      },
    });
    expect(await heldBy(old.id, ids.cola)).toBe(2);
    const before = await stock(ids.cola);
    const [line] = (await linesOf(old.id)).all;
    as('team');
    expect(await markPickedUpAction(old.id)).toMatchObject({ ok: true });
    expect(await markReturnedAction(old.id, { [line.id]: 0 })).toMatchObject({ ok: true });
    expect(await stock(ids.cola)).toBe(before - 2);

    // Nog open van voor M26: Bevestigen keurt goed zoals gevraagd.
    const openOld = await prisma.uitleenReservation.create({
      data: {
        userId: ids.lid,
        requesterType: 'INTERN',
        groupId: ids.feest,
        totalPriceCents: 0,
        totalDepositCents: 0,
        eventName: `TEST M26 oud open ${tag}`,
        pickupDate: new Date(`${dayFromNow(5)}T00:00:00.000Z`),
        returnDate: new Date(`${dayFromNow(6)}T00:00:00.000Z`),
        status: 'REQUESTED',
        flesserkeLines: { create: [{ flesserkeItemId: ids.jupiler, itemName: `TEST Jupiler ${tag}`, quantity: 3 }] },
      },
    });
    expect(await confirmFlesserkeRequestAction(openOld.id, { note: '' })).toMatchObject({ ok: true });
    expect((await linesOf(openOld.id)).jupiler).toMatchObject({
      quantity: 3,
      requestedQuantity: null,
      lineStatus: 'APPROVED',
    });
  });

  it('de oude link /beheer/aanvragen/<id> stuurt een flesserke-aanvraag door naar haar eigen pagina', async () => {
    const reservation = await prisma.uitleenReservation.findFirstOrThrow({
      where: { eventName: `TEST M26 dubbel ${tag}` },
    });
    as('team');
    const { default: MaterialPage } = await import('@/app/beheer/aanvragen/[id]/page');
    await expect(
      MaterialPage({ params: Promise.resolve({ id: reservation.id }), searchParams: Promise.resolve({}) })
    ).rejects.toThrow(`REDIRECT:/beheer/flesserke/aanvragen/${reservation.id}`);
  });
});
