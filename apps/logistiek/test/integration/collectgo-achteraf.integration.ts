import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { SAVE_IDLE } from '@vtk/ui/save-state';
import { toDateInputValue } from '@/lib/uitleen';

/**
 * Het Collect&Go-nummer achteraf doorgeven (M29), tegen een echte database:
 * op een afgehaalde aanvraag, door de aanvrager, een collega van de post en een
 * lid van de groep van het evenement; geweigerd voor een afgewezen aanvraag en
 * voor wie de aanvraag niet ziet.
 *
 * Zoals `collectgo-ontkoppelen.integration.ts`: langs de echte server actions,
 * met enkel de sessie, de mail en de Next-cache vervangen. De bestelmails worden
 * rechtstreeks bewaard, zoals de poller ze uit de mailbox zou halen.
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
// De poort voor externen open, zodat de test over de toegang gaat en niet over
// een instelling in de gedeelde database.
vi.mock('@/lib/uitleen-server', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/uitleen-server')>();
  return {
    ...original,
    getLogistiekSettings: vi.fn(async () => ({ ...(await original.getLogistiekSettings()), externalRequestsOpen: true })),
  };
});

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
  };
});

const { createReservationAction } = await import('@/app/actions/uitleen');
const { setCollectGoNumberAction } = await import('@/app/actions/collectgo-number');
const { storeParsedOrder } = await import('@/lib/collectengo/store');
const { collectGoOrdersForReservation } = await import('@/lib/collectgo-link');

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
  cultuur: randomUUID(),
  film: randomUUID(),
  lid: randomUUID(),
  collega: randomUUID(),
  ander: randomUUID(),
  filmlid: randomUUID(),
  extern: randomUUID(),
  tafel: randomUUID(),
};

const people = {
  lid: { userId: ids.lid, name: 'Feest Lid', groups: [{ id: ids.feest, type: 'PRAESIDIUM' }] },
  collega: { userId: ids.collega, name: 'Feest Collega', groups: [{ id: ids.feest, type: 'PRAESIDIUM' }] },
  ander: { userId: ids.ander, name: 'Cultuur Lid', groups: [{ id: ids.cultuur, type: 'PRAESIDIUM' }] },
  filmlid: { userId: ids.filmlid, name: 'Film Lid', groups: [{ id: ids.film, type: 'WERKGROEP' }] },
  extern: { userId: ids.extern, name: 'Extern Iemand', groups: [] },
} satisfies Record<string, Omit<Persona, 'email' | 'permissions'>>;

function as(who: keyof typeof people) {
  const person = people[who];
  session.current = { ...person, email: `${who}-cg-achteraf-${tag}@vtk.test`, permissions: [] } as Persona;
}

const storedNumbers: string[] = [];

/** Een bestelmail zoals de poller ze bewaart. */
async function storeMail(reservationNumber: string) {
  storedNumbers.push(reservationNumber);
  const stored = await storeParsedOrder(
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
    { source: 'PASTE', messageId: `<achteraf-${tag}-${reservationNumber}@vtk.test>` }
  );
  return stored.order;
}

function pass(reservationId: string, value: string) {
  const form = new FormData();
  form.set('collectGoOrderNumber', value);
  return setCollectGoNumberAction(reservationId, SAVE_IDLE, form);
}

const eventName = `TEST CG achteraf ${tag}`;
let reservationId = '';

beforeAll(async () => {
  await prisma.user.createMany({
    data: Object.entries(people).map(([who, p]) => ({
      id: p.userId,
      name: p.name,
      email: `${who}-cg-achteraf-${tag}@vtk.test`,
    })),
  });
  await prisma.group.createMany({
    data: [
      { id: ids.feest, code: `feest-cga-${tag}`, slug: `feest-cga-${tag}`, nameNl: `Feest ${tag}`, nameEn: `Party ${tag}`, type: 'PRAESIDIUM' },
      { id: ids.cultuur, code: `cultuur-cga-${tag}`, slug: `cultuur-cga-${tag}`, nameNl: `Cultuur ${tag}`, nameEn: `Culture ${tag}`, type: 'PRAESIDIUM' },
      { id: ids.film, code: `film-cga-${tag}`, slug: `film-cga-${tag}`, nameNl: `Film ${tag}`, nameEn: `Film ${tag}`, type: 'WERKGROEP' },
    ],
  });
  await prisma.uitleenItem.create({ data: { id: ids.tafel, name: `Schraagtafel ${tag}`, quantity: 20 } });

  // Een aanvraag zonder nummer, onder een nieuw evenement, en al afgehaald.
  as('lid');
  const created = await createReservationAction({
    requesterType: 'INTERN',
    groupId: ids.feest,
    eventName,
    pickupDate: dayFromNow(10),
    returnDate: dayFromNow(11),
    createEvent: true,
    lines: [{ itemId: ids.tafel, quantity: 2 }],
  });
  expect(created.ok).toBe(true);
  const reservation = await prisma.uitleenReservation.findFirstOrThrow({ where: { eventName } });
  reservationId = reservation.id;
  expect(reservation.eventId).not.toBeNull();
  await prisma.uitleenReservation.update({
    where: { id: reservationId },
    data: { status: 'PICKED_UP', pickedUpAt: new Date() },
  });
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
  await prisma.group.deleteMany({ where: { id: { in: [ids.feest, ids.cultuur, ids.film] } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
});

beforeEach(() => {
  session.current = null;
});

describe('M29: het Collect&Go-nummer achteraf doorgeven', () => {
  const first = orderNumber();
  const second = orderNumber();

  it('de aanvrager geeft na het afhalen een nummer door, en de bestelmail die al binnen was koppelt meteen', async () => {
    const order = await storeMail(first);
    expect(order.reservationId).toBeNull();
    const before = await prisma.uitleenReservation.findUniqueOrThrow({
      where: { id: reservationId },
      include: { lines: true },
    });

    as('lid');
    const result = await pass(reservationId, ` ${first.slice(0, 3)} ${first.slice(3)} `);
    expect(result).toMatchObject({ status: 'success' });
    expect(result.status === 'success' && result.detail).toContain('De bestelmail is al binnen');

    const after = await prisma.uitleenReservation.findUniqueOrThrow({
      where: { id: reservationId },
      include: { lines: true },
    });
    expect(after.collectGoOrderNumber).toBe(first);
    // Niets anders aan de aanvraag: status, lijnen en wat het team toekende.
    expect(after.status).toBe('PICKED_UP');
    expect(after.lines.map((line) => [line.itemId, line.quantity, line.lineStatus])).toEqual(
      before.lines.map((line) => [line.itemId, line.quantity, line.lineStatus])
    );

    const orders = await collectGoOrdersForReservation(reservationId);
    expect(orders.map((o) => o.id)).toEqual([order.id]);
    // De koppeling gaf de bestelling het evenement van de aanvraag mee.
    expect(orders[0].event?.id).toBe(after.eventId);

    const audit = await prisma.uitleenAuditLog.findFirstOrThrow({
      where: { reservationId, kind: 'EDITED' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit.note).toBe(`Collect&Go-ordernummer ${first} doorgegeven`);
    expect(audit.actorId).toBe(ids.lid);
  });

  it('een collega van de post wijzigt het nummer, en de koppeling verhuist mee', async () => {
    const firstOrder = await prisma.collectEnGoOrder.findFirstOrThrow({ where: { reservationNumber: first } });
    const secondOrder = await storeMail(second);

    as('collega');
    const result = await pass(reservationId, second);
    expect(result).toMatchObject({ status: 'success' });
    expect(result.status === 'success' && result.detail).toContain('Collect&Go-nummer gewijzigd');

    expect((await collectGoOrdersForReservation(reservationId)).map((o) => o.id)).toEqual([secondOrder.id]);
    expect(await prisma.collectEnGoOrder.findUniqueOrThrow({ where: { id: firstOrder.id } })).toMatchObject({
      reservationId: null,
    });
    const audit = await prisma.uitleenAuditLog.findFirstOrThrow({
      where: { reservationId, kind: 'EDITED' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit.note).toBe(`Collect&Go-ordernummer gewijzigd van ${first} naar ${second}`);
    expect(audit.actorId).toBe(ids.collega);
  });

  it('hetzelfde nummer opnieuw verandert niets en schrijft geen historiek', async () => {
    const count = await prisma.uitleenAuditLog.count({ where: { reservationId } });
    as('lid');
    const result = await pass(reservationId, `0${second}`);
    expect(result).toMatchObject({ status: 'success' });
    expect(await prisma.uitleenAuditLog.count({ where: { reservationId } })).toBe(count);
  });

  it('weigert een andere post en een externe, en laat het nummer staan', async () => {
    as('ander');
    expect(await pass(reservationId, first)).toMatchObject({ status: 'error', code: 'NO_ACCESS' });
    as('extern');
    expect(await pass(reservationId, first)).toMatchObject({ status: 'error', code: 'NO_ACCESS' });
    // Ook een aanvraag die niet bestaat, geeft hetzelfde antwoord.
    expect(await pass(`bestaat-niet-${tag}`, first)).toMatchObject({ status: 'error', code: 'NO_ACCESS' });
    const after = await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservationId } });
    expect(after.collectGoOrderNumber).toBe(second);
  });

  it('weigert iets dat geen ordernummer is', async () => {
    as('lid');
    expect(await pass(reservationId, 'abc')).toMatchObject({ status: 'error', code: 'INVALID_NUMBER' });
    const missing = await setCollectGoNumberAction(reservationId, SAVE_IDLE, new FormData());
    expect(missing).toMatchObject({ status: 'error', code: 'INVALID_NUMBER' });
  });

  it('een lid van de groep van het evenement mag het, ook een werkgroep', async () => {
    const reservation = await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservationId } });
    as('filmlid');
    expect(await pass(reservationId, first)).toMatchObject({ status: 'error', code: 'NO_ACCESS' });
    await prisma.uitleenEvent.update({ where: { id: reservation.eventId! }, data: { groupId: ids.film } });
    expect(await pass(reservationId, first)).toMatchObject({ status: 'success' });
    const firstOrder = await prisma.collectEnGoOrder.findFirstOrThrow({ where: { reservationNumber: first } });
    expect((await collectGoOrdersForReservation(reservationId)).map((o) => o.id)).toEqual([firstOrder.id]);
  });

  it('wissen haalt het nummer en de koppeling weg; de bestelmail zelf blijft', async () => {
    as('lid');
    const result = await pass(reservationId, '');
    expect(result).toMatchObject({ status: 'success' });
    expect(result.status === 'success' && result.detail).toContain('gewist');
    const after = await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservationId } });
    expect(after.collectGoOrderNumber).toBeNull();
    expect(await collectGoOrdersForReservation(reservationId)).toEqual([]);
    expect(await prisma.collectEnGoOrder.count({ where: { reservationNumber: first } })).toBe(1);
  });

  it('weigert een afgewezen aanvraag', async () => {
    await prisma.uitleenReservation.update({ where: { id: reservationId }, data: { status: 'REJECTED' } });
    as('lid');
    expect(await pass(reservationId, first)).toMatchObject({ status: 'error', code: 'CLOSED' });
    const after = await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservationId } });
    expect(after.collectGoOrderNumber).toBeNull();
    expect(await collectGoOrdersForReservation(reservationId)).toEqual([]);
  });
});
