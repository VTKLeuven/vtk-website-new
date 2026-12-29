import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { toDateInputValue } from '@/lib/uitleen';

/**
 * Flesserke en Collect&Go, tegen een echte database (ronde 2 van de meeting van
 * december 2026): het ordernummer in de aanvraag (M10), de scanner die
 * voorraad toevoegt (M2), en het overschot van een bestelling scannen (M31).
 *
 * Zoals `scenarios.integration.ts`: elke stap langs de echte server actions,
 * met enkel de sessie, de mail en de Next-cache vervangen. Er gaat niets naar
 * Collect&Go of Xtra: de bestelmails worden hier rechtstreeks bewaard, zoals de
 * poller ze uit de mailbox zou halen.
 */

const mail = vi.hoisted(() => ({ sent: [] as Array<{ to: string; subject: string }> }));
vi.mock('@vtk/mail', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vtk/mail')>()),
  sendMail: vi.fn(async (input: { to: string; subject: string }) => {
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
} = await import('@/app/actions/uitleen');
const { adminEditFlesserkeReservationAction } = await import('@/app/actions/beheer/terugdraaien');
const { storeParsedOrder } = await import('@/lib/collectengo/store');
const { collectGoOrdersForReservation } = await import('@/lib/collectgo-link');
const { addScannedStockAction } = await import('@/app/actions/beheer/flesserke-scan');
const { collectEnGoOrderView } = await import('@/lib/collectengo/server');
const { normalizeProductKey } = await import('@/lib/collectengo/match');
const { SAVE_IDLE } = await import('@vtk/ui/save-state');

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
  lid: randomUUID(),
  team: randomUUID(),
  tafel: randomUUID(),
  cola: randomUUID(),
};

const people: Record<'lid' | 'team', Persona> = {
  lid: {
    userId: ids.lid,
    name: 'Feest Lid',
    email: `feest-cg-${tag}@vtk.test`,
    groups: [{ id: ids.feest, type: 'PRAESIDIUM' }],
    permissions: [],
  },
  team: {
    userId: ids.team,
    name: 'Logistiek Teamlid',
    email: `team-cg-${tag}@vtk.test`,
    groups: [],
    permissions: ['logistiek.manage'],
  },
};

function as(who: keyof typeof people) {
  session.current = people[who];
}

function request(eventName: string, extra: Record<string, unknown> = {}) {
  return {
    requesterType: 'INTERN',
    groupId: ids.feest,
    eventName,
    pickupDate: dayFromNow(10),
    returnDate: dayFromNow(11),
    createEvent: true,
    lines: [],
    ...extra,
  };
}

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
      subtotalCents: 4200,
      discountCents: null,
      serviceCostCents: null,
      totalCents: 4200,
      rawText: `reservatienummer ${reservationNumber}`,
      warnings: [],
      lines: [
        {
          sortIndex: 0,
          category: 'Dranken',
          productName: `Coca-Cola 6x1,5L ${tag}`,
          note: null,
          unit: 'PIECE',
          quantity: 4,
          quantityText: null,
          unitPriceCents: 900,
          unitPriceBasis: 'st',
          totalPriceCents: 3600,
          depositCents: null,
          lineDiscountCents: null,
        },
        {
          sortIndex: 1,
          category: 'Vlees',
          productName: `Gehakt ${tag}`,
          note: null,
          unit: 'WEIGHT',
          quantity: 2,
          quantityText: '1,5 Kg',
          unitPriceCents: 400,
          unitPriceBasis: 'Kg',
          totalPriceCents: 600,
          depositCents: null,
          lineDiscountCents: null,
        },
      ],
    },
    { source: 'PASTE', messageId: `<cg-${tag}-${reservationNumber}-${version}@vtk.test>` }
  );
}

async function reservationByEvent(eventName: string) {
  return prisma.uitleenReservation.findFirstOrThrow({ where: { eventName }, orderBy: { createdAt: 'desc' } });
}

const storedNumbers: string[] = [];
/** Codes die met `VTKTEST` beginnen, zodat ze nooit een echt product in de gedeelde database raken. */
const scanCodes = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((letter) => `VTKTEST-${tag.toUpperCase()}-${letter}`);

beforeAll(async () => {
  await prisma.user.createMany({
    data: Object.values(people).map((p) => ({ id: p.userId, name: p.name, email: p.email })),
  });
  await prisma.group.create({
    data: { id: ids.feest, code: `feest-cg-${tag}`, slug: `feest-cg-${tag}`, nameNl: `Feest ${tag}`, nameEn: `Party ${tag}`, type: 'PRAESIDIUM' },
  });
  await prisma.uitleenItem.create({ data: { id: ids.tafel, name: `Schraagtafel ${tag}`, quantity: 20 } });
  await prisma.uitleenFlesserkeItem.create({
    data: {
      id: ids.cola,
      name: `Cola 1,5 L ${tag}`,
      quantity: 12,
      batches: { create: [{ quantity: 12, expiryDate: new Date(Date.now() + 100 * DAY) }] },
    },
  });
});

afterAll(async () => {
  const users = Object.values(people).map((p) => p.userId);
  const reservations = await prisma.uitleenReservation.findMany({ where: { userId: { in: users } }, select: { id: true } });
  const reservationIds = reservations.map((r) => r.id);
  await prisma.collectEnGoOrder.deleteMany({ where: { reservationNumber: { in: storedNumbers } } });
  await prisma.uitleenAuditLog.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenFlesserkeLine.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenReservationLine.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenReservation.deleteMany({ where: { id: { in: reservationIds } } });
  await prisma.uitleenEvent.deleteMany({ where: { createdById: { in: users } } });
  const scanned = await prisma.uitleenFlesserkeBarcode.findMany({ where: { code: { in: scanCodes } }, select: { itemId: true } });
  const scannedItems = [...new Set([ids.cola, ...scanned.map((b) => b.itemId)])];
  await prisma.uitleenFlesserkeBarcode.deleteMany({ where: { itemId: { in: scannedItems } } });
  await prisma.uitleenFlesserkeBatch.deleteMany({ where: { itemId: { in: scannedItems } } });
  await prisma.uitleenFlesserkeItem.deleteMany({ where: { id: { in: scannedItems } } });
  await prisma.uitleenItem.deleteMany({ where: { id: ids.tafel } });
  await prisma.group.deleteMany({ where: { id: ids.feest } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
});

beforeEach(() => {
  mail.sent.length = 0;
  session.current = null;
});

describe('M10: het Collect&Go-ordernummer in de aanvraag', () => {
  it('een ordernummer dat geen nummer is, houdt de aanvraag tegen met een melding', async () => {
    as('lid');
    const eventName = `TEST CG fout ${tag}`;
    const result = await createFlesserkeReservationAction(
      request(eventName, { flesserkeLines: [{ itemId: ids.cola, quantity: 2 }], collectGoOrderNumber: 'dinsdag' })
    );
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('cijfers') });
    expect(await prisma.uitleenReservation.count({ where: { eventName } })).toBe(0);
  });

  it('eerst de aanvraag, dan de mail: de bestelling komt bij de aanvraag en haar evenement', async () => {
    as('lid');
    const number = orderNumber();
    storedNumbers.push(number);
    const eventName = `TEST CG BBQ ${tag}`;
    const spaced = `${number.slice(0, 4)} ${number.slice(4, 8)} ${number.slice(8)}`;
    const result = await createFlesserkeReservationAction(
      request(eventName, { flesserkeLines: [{ itemId: ids.cola, quantity: 2 }], collectGoOrderNumber: spaced })
    );
    expect(result.ok).toBe(true);
    const reservation = await reservationByEvent(eventName);
    expect(reservation.collectGoOrderNumber).toBe(number);
    expect(await collectGoOrdersForReservation(reservation.id)).toEqual([]);

    const stored = await storeMail(number);
    expect(stored.order.reservationId).toBe(reservation.id);
    expect(stored.order.eventId).toBe(reservation.eventId);

    const orders = await collectGoOrdersForReservation(reservation.id);
    expect(orders).toHaveLength(1);
    expect(orders[0].lines.map((line) => line.productName)).toEqual([`Coca-Cola 6x1,5L ${tag}`, `Gehakt ${tag}`]);
    expect(orders[0].lines[1].quantityText).toBe('1,5 Kg');
  });

  it('een tweede mail met hetzelfde nummer (een wijziging) vervangt de lijst, de koppeling blijft', async () => {
    const reservation = await reservationByEvent(`TEST CG BBQ ${tag}`);
    const number = reservation.collectGoOrderNumber!;
    const again = await storeMail(number, 2);
    expect(again.status).toBe('REPLACED');
    expect(again.order.reservationId).toBe(reservation.id);
    expect(await collectGoOrdersForReservation(reservation.id)).toHaveLength(1);
  });

  it('een bewerking door het team laat het ordernummer staan', async () => {
    as('team');
    const reservation = await reservationByEvent(`TEST CG BBQ ${tag}`);
    const result = await adminEditFlesserkeReservationAction(
      reservation.id,
      request(reservation.eventName, { flesserkeLines: [{ itemId: ids.cola, quantity: 3 }], createEvent: false })
    );
    expect(result.ok).toBe(true);
    const after = await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservation.id } });
    expect(after.collectGoOrderNumber).toBe(reservation.collectGoOrderNumber);
    expect(await collectGoOrdersForReservation(reservation.id)).toHaveLength(1);
  });

  it('wist het lid het nummer, dan laat de bestelling los', async () => {
    as('lid');
    const reservation = await reservationByEvent(`TEST CG BBQ ${tag}`);
    const result = await editFlesserkeReservationAction(
      reservation.id,
      request(reservation.eventName, { flesserkeLines: [{ itemId: ids.cola, quantity: 3 }], collectGoOrderNumber: '' })
    );
    expect(result.ok).toBe(true);
    const after = await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservation.id } });
    expect(after.collectGoOrderNumber).toBeNull();
    expect(await collectGoOrdersForReservation(reservation.id)).toEqual([]);
  });

  it('een oudere pagina zonder het veld verandert niets aan het nummer', async () => {
    as('lid');
    const number = orderNumber();
    storedNumbers.push(number);
    const eventName = `TEST CG oud formulier ${tag}`;
    await createFlesserkeReservationAction(
      request(eventName, { flesserkeLines: [{ itemId: ids.cola, quantity: 1 }], collectGoOrderNumber: number })
    );
    const reservation = await reservationByEvent(eventName);
    const result = await editFlesserkeReservationAction(
      reservation.id,
      request(eventName, { flesserkeLines: [{ itemId: ids.cola, quantity: 2 }], createEvent: false })
    );
    expect(result.ok).toBe(true);
    const after = await prisma.uitleenReservation.findUniqueOrThrow({ where: { id: reservation.id } });
    expect(after.collectGoOrderNumber).toBe(number);
  });

  it('eerst de mail, dan de materiaalaanvraag: koppelen bij het indienen, ook met voorloopnullen', async () => {
    const number = orderNumber();
    storedNumbers.push(number);
    const stored = await storeMail(number);
    expect(stored.order.reservationId).toBeNull();

    as('lid');
    const eventName = `TEST CG Cantus ${tag}`;
    const result = await createReservationAction(
      request(eventName, { lines: [{ itemId: ids.tafel, quantity: 2 }], collectGoOrderNumber: `0${number}` })
    );
    expect(result.ok).toBe(true);
    const reservation = await reservationByEvent(eventName);
    const orders = await collectGoOrdersForReservation(reservation.id);
    expect(orders.map((order) => order.id)).toEqual([stored.order.id]);

    // Een tweede aanvraag met hetzelfde nummer neemt de bestelling niet over.
    const other = `TEST CG Cantus bis ${tag}`;
    await createReservationAction(
      request(other, { lines: [{ itemId: ids.tafel, quantity: 1 }], collectGoOrderNumber: number })
    );
    expect(await collectGoOrdersForReservation((await reservationByEvent(other)).id)).toEqual([]);
    expect(await collectGoOrdersForReservation(reservation.id)).toHaveLength(1);

    // Het nummer wijzigen in de materiaalaanvraag laat de oude bestelling los.
    const edited = await editReservationAction(
      reservation.id,
      request(eventName, { lines: [{ itemId: ids.tafel, quantity: 2 }], createEvent: false, collectGoOrderNumber: orderNumber() })
    );
    expect(edited.ok).toBe(true);
    expect(await collectGoOrdersForReservation(reservation.id)).toEqual([]);
  });

  it('een geannuleerde aanvraag trekt een nieuwe mail niet meer naar zich toe', async () => {
    as('lid');
    const number = orderNumber();
    storedNumbers.push(number);
    const eventName = `TEST CG geannuleerd ${tag}`;
    await createFlesserkeReservationAction(
      request(eventName, { flesserkeLines: [{ itemId: ids.cola, quantity: 1 }], collectGoOrderNumber: number })
    );
    const reservation = await reservationByEvent(eventName);
    await cancelReservationAction(reservation.id);
    const stored = await storeMail(number);
    expect(stored.order.reservationId).toBeNull();
  });
});

function scanForm(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe('M2: voorraad toevoegen met de scanner', () => {
  const inAMonth = dayFromNow(30);

  it('een onbekende code koppelen aan een bestaand product maakt een lading en onthoudt de code', async () => {
    as('team');
    const before = await prisma.uitleenFlesserkeItem.findUniqueOrThrow({ where: { id: ids.cola } });
    const result = await addScannedStockAction(
      SAVE_IDLE,
      scanForm({ code: ` ${scanCodes[0].toLowerCase()} `, itemId: ids.cola, quantity: '6', expiryDate: inAMonth })
    );
    expect(result).toMatchObject({ status: 'success', detail: expect.stringContaining('6 × Cola') });
    const after = await prisma.uitleenFlesserkeItem.findUniqueOrThrow({ where: { id: ids.cola } });
    expect(after.quantity).toBe(before.quantity + 6);
    expect(await prisma.uitleenFlesserkeBarcode.findUnique({ where: { code: scanCodes[0] } })).toMatchObject({ itemId: ids.cola });
    const batch = await prisma.uitleenFlesserkeBatch.findFirstOrThrow({ where: { itemId: ids.cola, note: 'Gescand' } });
    expect(toDateInputValue(batch.expiryDate!)).toBe(inAMonth);
  });

  it('de volgende scan van die code herkent het product, ook zonder keuze', async () => {
    as('team');
    const before = await prisma.uitleenFlesserkeItem.findUniqueOrThrow({ where: { id: ids.cola } });
    const result = await addScannedStockAction(SAVE_IDLE, scanForm({ code: scanCodes[0], quantity: '2', expiryDate: inAMonth }));
    expect(result.status).toBe('success');
    const after = await prisma.uitleenFlesserkeItem.findUniqueOrThrow({ where: { id: ids.cola } });
    expect(after.quantity).toBe(before.quantity + 2);
  });

  it('zonder vervaldatum en zonder "Vervalt niet" weigert het, met een melding en zonder lading', async () => {
    as('team');
    const before = await prisma.uitleenFlesserkeBatch.count({ where: { itemId: ids.cola } });
    expect(await addScannedStockAction(SAVE_IDLE, scanForm({ code: scanCodes[0], quantity: '1' }))).toMatchObject({
      status: 'error',
      code: 'DATE_REQUIRED',
    });
    expect(await addScannedStockAction(SAVE_IDLE, scanForm({ code: scanCodes[0], quantity: '0', expiryDate: inAMonth }))).toMatchObject({
      status: 'error',
      code: 'QUANTITY_INVALID',
    });
    expect(await addScannedStockAction(SAVE_IDLE, scanForm({ code: 'a;b', quantity: '1', noExpiry: 'on' }))).toMatchObject({
      status: 'error',
      code: 'CODE_INVALID',
    });
    expect(await prisma.uitleenFlesserkeBatch.count({ where: { itemId: ids.cola } })).toBe(before);
  });

  it('een gekende code aan een ander product koppelen gaat niet stil door', async () => {
    as('team');
    const other = await prisma.uitleenFlesserkeItem.create({ data: { name: `Fanta ${tag}`, quantity: 0 } });
    try {
      const result = await addScannedStockAction(
        SAVE_IDLE,
        scanForm({ code: scanCodes[0], itemId: other.id, quantity: '1', expiryDate: inAMonth })
      );
      expect(result).toMatchObject({ status: 'error', code: 'CODE_TAKEN' });
    } finally {
      await prisma.uitleenFlesserkeItem.delete({ where: { id: other.id } });
    }
  });

  it('een nieuw product aanmaken vanuit de scanner, zonder vervaldatum voor kuisgerief', async () => {
    as('team');
    expect(await addScannedStockAction(SAVE_IDLE, scanForm({ code: scanCodes[1], quantity: '3', noExpiry: 'on' }))).toMatchObject({
      status: 'error',
      code: 'NAME_REQUIRED',
    });
    const result = await addScannedStockAction(
      SAVE_IDLE,
      scanForm({ code: scanCodes[1], newName: `Dweil ${tag}`, newBrand: 'Vileda', quantity: '3', noExpiry: 'on' })
    );
    expect(result.status).toBe('success');
    const code = await prisma.uitleenFlesserkeBarcode.findUniqueOrThrow({ where: { code: scanCodes[1] }, include: { item: { include: { batches: true } } } });
    expect(code.item).toMatchObject({ name: `Dweil ${tag}`, brand: 'Vileda', quantity: 3, expiryDate: null });
    expect(code.item.batches).toHaveLength(1);
  });

  it('enkel Logistiek mag scannen', async () => {
    as('lid');
    await expect(
      addScannedStockAction(SAVE_IDLE, scanForm({ code: scanCodes[2], itemId: ids.cola, quantity: '1', noExpiry: 'on' }))
    ).rejects.toThrow('FORBIDDEN');
    expect(await prisma.uitleenFlesserkeBarcode.findUnique({ where: { code: scanCodes[2] } })).toBeNull();
  });
});

describe('M31: het overschot van een Collect&Go-bestelling scannen', () => {
  const inTwoMonths = dayFromNow(60);
  const cola = `Coca-Cola 6x1,5L ${tag}`;
  const nuts = `BONI Nootjes ${tag} 200g`;
  const number = orderNumber();
  storedNumbers.push(number);
  let orderId = '';
  let eventName = '';

  /** De bestelling van een evenement, zoals de poller ze bewaart. */
  async function storeLeftoverMail(version: number) {
    return storeParsedOrder(
      {
        reservationNumber: number,
        customerName: 'VTK Leuven',
        pickupPoint: 'Colruyt Heverlee',
        pickupFrom: new Date(Date.now() - 2 * DAY),
        pickupUntil: null,
        orderedAt: new Date(Date.now() - 4 * DAY),
        subtotalCents: 3000,
        discountCents: null,
        serviceCostCents: null,
        totalCents: 3000,
        rawText: `reservatienummer ${number}`,
        warnings: [],
        lines: [cola, nuts].map((productName, sortIndex) => ({
          sortIndex,
          category: 'Dranken',
          productName,
          note: 'Acti - livecantus',
          unit: 'PIECE' as const,
          quantity: 6,
          quantityText: null,
          unitPriceCents: 250,
          unitPriceBasis: 'st',
          totalPriceCents: 1500,
          depositCents: null,
          lineDiscountCents: null,
        })),
      },
      { source: 'PASTE', messageId: `<cg-overschot-${tag}-${version}@vtk.test>` }
    );
  }

  async function lineId(productName: string) {
    const line = await prisma.collectEnGoOrderLine.findFirstOrThrow({ where: { orderId, productName } });
    return line.id;
  }

  beforeAll(async () => {
    eventName = `TEST Livecantus ${tag}`;
    const event = await prisma.uitleenEvent.create({ data: { name: eventName, createdById: ids.team } });
    const stored = await storeLeftoverMail(1);
    orderId = stored.order.id;
    await prisma.collectEnGoOrder.update({ where: { id: orderId }, data: { eventId: event.id } });
  });

  it('een onbekende code via een product van de bestelling koppelen onthoudt het product en zegt waar de lading vandaan komt', async () => {
    as('team');
    const before = await prisma.uitleenFlesserkeItem.findUniqueOrThrow({ where: { id: ids.cola } });
    const colaLine = await lineId(cola);
    const result = await addScannedStockAction(
      SAVE_IDLE,
      scanForm({ code: scanCodes[3], orderId, lineId: colaLine, itemId: ids.cola, quantity: '3', expiryDate: inTwoMonths })
    );
    expect(result).toMatchObject({ status: 'success', detail: expect.stringContaining('3 × Cola') });

    expect(await prisma.uitleenFlesserkeBarcode.findUnique({ where: { code: scanCodes[3] } })).toMatchObject({ itemId: ids.cola });
    expect(
      await prisma.collectEnGoProductMatch.findUnique({ where: { productKey: normalizeProductKey(cola) } })
    ).toMatchObject({ flesserkeItemId: ids.cola, productName: cola });
    expect(await prisma.collectEnGoOrderLine.findUniqueOrThrow({ where: { id: colaLine } })).toMatchObject({
      flesserkeItemId: ids.cola,
    });
    const batch = await prisma.uitleenFlesserkeBatch.findFirstOrThrow({
      where: { itemId: ids.cola, note: `Overschot ${eventName}, C&G ${number}` },
    });
    expect(batch.quantity).toBe(3);
    expect(toDateInputValue(batch.expiryDate!)).toBe(inTwoMonths);
    expect((await prisma.uitleenFlesserkeItem.findUniqueOrThrow({ where: { id: ids.cola } })).quantity).toBe(
      before.quantity + 3
    );
    // De bestelling zelf zet niets in de voorraad en blijft zoals ze was.
    expect(await prisma.collectEnGoOrder.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({
      status: 'NEW',
      importedAt: null,
    });
  });

  it('de pagina van de bestelling ziet welke producten al een code hebben', async () => {
    const view = await collectEnGoOrderView(orderId);
    const byName = new Map(view!.lines.map((line) => [line.productName, line]));
    expect(byName.get(cola)).toMatchObject({ hasCode: true, target: { kind: 'existing', itemId: ids.cola } });
    expect(byName.get(nuts)).toMatchObject({
      hasCode: false,
      target: { kind: 'new', brand: 'BONI', name: `Nootjes ${tag}`, contentAmount: '200', contentUnit: 'g' },
    });
  });

  it('een nieuw product uit een lijn krijgt de inhoud mee en wordt onthouden', async () => {
    as('team');
    const nutsLine = await lineId(nuts);
    const result = await addScannedStockAction(
      SAVE_IDLE,
      scanForm({
        code: scanCodes[4],
        orderId,
        lineId: nutsLine,
        newName: `Nootjes ${tag}`,
        newBrand: 'BONI',
        newContentAmount: '200',
        newContentUnit: 'g',
        quantity: '2',
        noExpiry: 'on',
      })
    );
    expect(result.status).toBe('success');
    const code = await prisma.uitleenFlesserkeBarcode.findUniqueOrThrow({ where: { code: scanCodes[4] }, include: { item: true } });
    expect(code.item).toMatchObject({ name: `Nootjes ${tag}`, brand: 'BONI', contentAmount: '200', contentUnit: 'g', quantity: 2 });
    expect(
      await prisma.collectEnGoProductMatch.findUnique({ where: { productKey: normalizeProductKey(nuts) } })
    ).toMatchObject({ flesserkeItemId: code.itemId });
    expect(await prisma.collectEnGoOrderLine.findUniqueOrThrow({ where: { id: nutsLine } })).toMatchObject({
      flesserkeItemId: code.itemId,
    });
  });

  it('een gekende code met de bestelling erbij krijgt dezelfde notitie, zonder iets te koppelen', async () => {
    as('team');
    const result = await addScannedStockAction(
      SAVE_IDLE,
      scanForm({ code: scanCodes[3], orderId, quantity: '1', expiryDate: inTwoMonths })
    );
    expect(result.status).toBe('success');
    expect(
      await prisma.uitleenFlesserkeBatch.count({ where: { itemId: ids.cola, note: `Overschot ${eventName}, C&G ${number}` } })
    ).toBe(2);
  });

  it('een nieuwe mail met hetzelfde nummer vervangt de lijnen; de keuzes blijven, een oude lijn wordt geweigerd', async () => {
    as('team');
    const staleLine = await lineId(cola);
    const again = await storeLeftoverMail(2);
    expect(again.status).toBe('REPLACED');
    expect(again.order.id).toBe(orderId);

    const view = await collectEnGoOrderView(orderId);
    const colaView = view!.lines.find((line) => line.productName === cola)!;
    expect(colaView.id).not.toBe(staleLine);
    expect(colaView).toMatchObject({ hasCode: true, target: { kind: 'existing', itemId: ids.cola, confidence: 'REMEMBERED' } });

    const batches = await prisma.uitleenFlesserkeBatch.count({ where: { itemId: ids.cola } });
    const result = await addScannedStockAction(
      SAVE_IDLE,
      scanForm({ code: scanCodes[5], orderId, lineId: staleLine, itemId: ids.cola, quantity: '1', noExpiry: 'on' })
    );
    expect(result).toMatchObject({ status: 'error', code: 'LINE_NOT_FOUND' });
    expect(await prisma.uitleenFlesserkeBarcode.findUnique({ where: { code: scanCodes[5] } })).toBeNull();
    expect(await prisma.uitleenFlesserkeBatch.count({ where: { itemId: ids.cola } })).toBe(batches);
  });

  it('een lijn van een andere bestelling of een verdwenen bestelling gaat niet door', async () => {
    as('team');
    const other = orderNumber();
    storedNumbers.push(other);
    const otherOrder = await storeMail(other);
    const foreignLine = await prisma.collectEnGoOrderLine.findFirstOrThrow({ where: { orderId: otherOrder.order.id } });
    expect(
      await addScannedStockAction(
        SAVE_IDLE,
        scanForm({ code: scanCodes[6], orderId, lineId: foreignLine.id, itemId: ids.cola, quantity: '1', noExpiry: 'on' })
      )
    ).toMatchObject({ status: 'error', code: 'LINE_NOT_FOUND' });

    await prisma.collectEnGoOrder.delete({ where: { id: otherOrder.order.id } });
    expect(
      await addScannedStockAction(
        SAVE_IDLE,
        scanForm({ code: scanCodes[6], orderId: otherOrder.order.id, itemId: ids.cola, quantity: '1', noExpiry: 'on' })
      )
    ).toMatchObject({ status: 'error', code: 'ORDER_NOT_FOUND' });
    expect(await prisma.uitleenFlesserkeBarcode.findUnique({ where: { code: scanCodes[6] } })).toBeNull();
  });
});
