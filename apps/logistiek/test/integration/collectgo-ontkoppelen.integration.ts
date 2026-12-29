import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { toDateInputValue } from '@/lib/uitleen';

/**
 * Een Collect&Go-bestelling die vanzelf aan de verkeerde aanvraag koppelde,
 * ontkoppelen (D12), tegen een echte database.
 *
 * Zoals `scenarios-flesserke-cg.integration.ts`: langs de echte server actions,
 * met enkel de sessie, de mail en de Next-cache vervangen. Er gaat niets naar
 * Collect&Go of Xtra: de bestelmails worden hier rechtstreeks bewaard, zoals de
 * poller ze uit de mailbox zou halen.
 */

vi.mock('@vtk/mail', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vtk/mail')>()),
  sendMail: vi.fn(async () => true),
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

const { createReservationAction, editReservationAction } = await import('@/app/actions/uitleen');
const { unlinkCollectGoOrderAction } = await import('@/app/actions/collectengo');
const { storeParsedOrder } = await import('@/lib/collectengo/store');
const { collectGoOrdersForReservation, linkOrderToReservation } = await import('@/lib/collectgo-link');

const DAY = 24 * 60 * 60 * 1000;
const tag = randomUUID().slice(0, 8);

function dayFromNow(days: number): string {
  return toDateInputValue(new Date(Date.now() + days * DAY));
}

/** Een ordernummer van elf cijfers dat geen echte bestelling in de gedeelde database raakt. */
function orderNumber(): string {
  return `9${String(Math.floor(Math.random() * 1e10)).padStart(10, '0')}`;
}

const ids = {
  feest: randomUUID(),
  cantus: randomUUID(),
  lid: randomUUID(),
  ander: randomUUID(),
  team: randomUUID(),
  tafel: randomUUID(),
};

const people: Record<'lid' | 'ander' | 'team', Persona> = {
  lid: {
    userId: ids.lid,
    name: 'Feest Lid',
    email: `feest-ontk-${tag}@vtk.test`,
    groups: [{ id: ids.feest, type: 'PRAESIDIUM' }],
    permissions: [],
  },
  ander: {
    userId: ids.ander,
    name: 'Cantus Lid',
    email: `cantus-ontk-${tag}@vtk.test`,
    groups: [{ id: ids.cantus, type: 'PRAESIDIUM' }],
    permissions: [],
  },
  team: {
    userId: ids.team,
    name: 'Logistiek Teamlid',
    email: `team-ontk-${tag}@vtk.test`,
    groups: [],
    permissions: ['logistiek.manage'],
  },
};

function as(who: keyof typeof people) {
  session.current = people[who];
}

function request(groupId: string, eventName: string, extra: Record<string, unknown> = {}) {
  return {
    requesterType: 'INTERN',
    groupId,
    eventName,
    pickupDate: dayFromNow(10),
    returnDate: dayFromNow(11),
    createEvent: true,
    lines: [{ itemId: ids.tafel, quantity: 1 }],
    ...extra,
  };
}

const storedNumbers: string[] = [];

/** Een bestelmail zoals de poller ze bewaart. */
function storeMail(reservationNumber: string, version = 1) {
  return storeParsedOrder(
    {
      reservationNumber,
      customerName: 'VTK Leuven',
      pickupPoint: 'Colruyt Heverlee',
      pickupFrom: new Date(Date.now() + 9 * DAY),
      pickupUntil: null,
      orderedAt: new Date(),
      subtotalCents: 900,
      discountCents: null,
      serviceCostCents: null,
      totalCents: 900,
      rawText: `reservatienummer ${reservationNumber}`,
      warnings: [],
      lines: [
        {
          sortIndex: 0,
          category: 'Dranken',
          productName: `Cantusbier ${tag}`,
          note: null,
          unit: 'PIECE',
          quantity: 1,
          quantityText: null,
          unitPriceCents: 900,
          unitPriceBasis: 'st',
          totalPriceCents: 900,
          depositCents: null,
          lineDiscountCents: null,
        },
      ],
    },
    { source: 'PASTE', messageId: `<ontk-${tag}-${reservationNumber}-${version}@vtk.test>` }
  );
}

async function reservationByEvent(eventName: string) {
  return prisma.uitleenReservation.findFirstOrThrow({ where: { eventName }, orderBy: { createdAt: 'desc' } });
}

beforeAll(async () => {
  await prisma.user.createMany({
    data: Object.values(people).map((p) => ({ id: p.userId, name: p.name, email: p.email })),
  });
  await prisma.group.createMany({
    data: [
      { id: ids.feest, code: `feest-ontk-${tag}`, slug: `feest-ontk-${tag}`, nameNl: `Feest ${tag}`, nameEn: `Party ${tag}`, type: 'PRAESIDIUM' },
      { id: ids.cantus, code: `cantus-ontk-${tag}`, slug: `cantus-ontk-${tag}`, nameNl: `Cantus ${tag}`, nameEn: `Cantus ${tag}`, type: 'PRAESIDIUM' },
    ],
  });
  await prisma.uitleenItem.create({ data: { id: ids.tafel, name: `Schraagtafel ${tag}`, quantity: 20 } });
});

afterAll(async () => {
  const users = Object.values(people).map((p) => p.userId);
  const reservations = await prisma.uitleenReservation.findMany({ where: { userId: { in: users } }, select: { id: true } });
  const reservationIds = reservations.map((r) => r.id);
  await prisma.collectEnGoOrder.deleteMany({ where: { reservationNumber: { in: storedNumbers } } });
  await prisma.uitleenAuditLog.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenReservationLine.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenReservation.deleteMany({ where: { id: { in: reservationIds } } });
  await prisma.uitleenEvent.deleteMany({ where: { createdById: { in: users } } });
  await prisma.uitleenItem.deleteMany({ where: { id: ids.tafel } });
  await prisma.group.deleteMany({ where: { id: { in: [ids.feest, ids.cantus] } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
});

beforeEach(() => {
  session.current = null;
});

describe('D12: een Collect&Go-bestelling ontkoppelen', () => {
  const number = orderNumber();
  storedNumbers.push(number);
  const eventName = `TEST CG ontkoppelen ${tag}`;

  it('een lid tikt het nummer van een andere post in, en de bestelling koppelt vanzelf', async () => {
    const stored = await storeMail(number);
    expect(stored.order.reservationId).toBeNull();

    as('lid');
    const result = await createReservationAction(request(ids.feest, eventName, { collectGoOrderNumber: number }));
    expect(result.ok).toBe(true);
    const reservation = await reservationByEvent(eventName);
    const orders = await collectGoOrdersForReservation(reservation.id);
    expect(orders.map((order) => order.id)).toEqual([stored.order.id]);
    // De koppeling gaf de bestelling het evenement van de aanvraag mee.
    expect(orders[0].event?.id).toBe(reservation.eventId);
  });

  it('een lid kan niet ontkoppelen', async () => {
    const reservation = await reservationByEvent(eventName);
    const [order] = await collectGoOrdersForReservation(reservation.id);
    as('lid');
    await expect(unlinkCollectGoOrderAction(reservation.id, order.id)).rejects.toThrow('FORBIDDEN');
    expect(await collectGoOrdersForReservation(reservation.id)).toHaveLength(1);
  });

  it('het team ontkoppelt: de koppeling, het meegegeven evenement en het nummer gaan weg, met een regel in de historiek', async () => {
    const reservation = await reservationByEvent(eventName);
    const [order] = await collectGoOrdersForReservation(reservation.id);
    as('team');
    const result = await unlinkCollectGoOrderAction(reservation.id, order.id);
    expect(result).toMatchObject({ ok: true });

    expect(await collectGoOrdersForReservation(reservation.id)).toEqual([]);
    const after = await prisma.collectEnGoOrder.findUniqueOrThrow({ where: { id: order.id } });
    expect(after).toMatchObject({ reservationId: null, eventId: null, status: 'NEW' });
    expect(await prisma.collectEnGoOrderLine.count({ where: { orderId: order.id } })).toBe(1);
    const updated = await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservation.id } });
    expect(updated.collectGoOrderNumber).toBeNull();
    const audit = await prisma.uitleenAuditLog.findFirstOrThrow({
      where: { reservationId: reservation.id, kind: 'EDITED' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit.note).toContain(number);
    expect(audit.actorId).toBe(ids.team);

    // Een tweede keer is er niets meer om los te maken.
    expect(await unlinkCollectGoOrderAction(reservation.id, order.id)).toMatchObject({ ok: false });
  });

  it('opnieuw opslaan of een nieuwe mail koppelt dezelfde bestelling niet terug', async () => {
    const reservation = await reservationByEvent(eventName);
    as('lid');
    // Het formulier zoals het lid het nu ziet: het nummer is leeg.
    expect((await editReservationAction(reservation.id, request(ids.feest, eventName, { createEvent: false, collectGoOrderNumber: '' }))).ok).toBe(true);
    // Een oudere pagina zonder het veld.
    expect((await editReservationAction(reservation.id, request(ids.feest, eventName, { createEvent: false }))).ok).toBe(true);
    expect(await collectGoOrdersForReservation(reservation.id)).toEqual([]);

    const order = await prisma.collectEnGoOrder.findFirstOrThrow({ where: { reservationNumber: number } });
    expect(await linkOrderToReservation(prisma, order)).toBeNull();
    const again = await storeMail(number, 2);
    expect(again.order.reservationId).toBeNull();
    expect(await collectGoOrdersForReservation(reservation.id)).toEqual([]);
  });

  it('de post van wie het nummer wel is, krijgt de bestelling bij haar aanvraag', async () => {
    as('ander');
    const theirs = `TEST CG de juiste post ${tag}`;
    expect((await createReservationAction(request(ids.cantus, theirs, { collectGoOrderNumber: number }))).ok).toBe(true);
    const reservation = await reservationByEvent(theirs);
    const orders = await collectGoOrdersForReservation(reservation.id);
    expect(orders).toHaveLength(1);
    expect(orders[0].event?.id).toBe(reservation.eventId);
  });

  it('een evenement dat het team zelf koos, blijft bij het ontkoppelen', async () => {
    as('lid');
    const other = orderNumber();
    storedNumbers.push(other);
    const name = `TEST CG eigen evenement ${tag}`;
    expect((await createReservationAction(request(ids.feest, name, { collectGoOrderNumber: other }))).ok).toBe(true);
    const reservation = await reservationByEvent(name);
    const stored = await storeMail(other);
    expect(stored.order.reservationId).toBe(reservation.id);

    const chosen = await prisma.uitleenEvent.create({ data: { name: `Kelder ${tag}`, createdById: ids.team } });
    await prisma.collectEnGoOrder.update({ where: { id: stored.order.id }, data: { eventId: chosen.id } });
    const [shown] = await collectGoOrdersForReservation(reservation.id);
    expect(shown.event).toEqual({ id: chosen.id, name: `Kelder ${tag}` });

    as('team');
    expect((await unlinkCollectGoOrderAction(reservation.id, stored.order.id)).ok).toBe(true);
    const after = await prisma.collectEnGoOrder.findUniqueOrThrow({ where: { id: stored.order.id } });
    expect(after).toMatchObject({ reservationId: null, eventId: chosen.id });
  });
});
