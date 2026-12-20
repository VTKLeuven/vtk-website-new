import { PrismaClient } from '@prisma/client';

/**
 * Testdata voor de e2e-scenario's van de uitleendienst.
 *
 * De lokale databank heeft meestal geen inventaris: elke run maakt zijn eigen
 * items en flesserkeproducten aan, met het voorvoegsel `E2E` in de naam, en
 * ruimt achteraf enkel op wat deze run aanmaakte. Aanvragen, ritten en
 * evenementen van de testprofielen (`test-user-*`) die tijdens de run ontstonden,
 * gaan ook weg; wat die profielen eerder met de hand aanmaakten, blijft staan.
 */

export const TAG = 'E2E';
export const TEST_USERS = [
  'test-user-logistiek',
  'test-user-it',
  'test-user-post',
  'test-user-mechanix',
  'test-user-beide',
  'test-user-student',
];

/** Wat de specs nodig hebben, op naam, zodat ze het in het scherm terugvinden. */
export const ITEMS = {
  statafel: `${TAG} Statafel`,
  tap: `${TAG} Tapinstallatie`,
  // Bewust maar 2 stuks: hiermee loopt een aanvraag tegen "op".
  frigo: `${TAG} Frigo groot`,
  kabel: `${TAG} Verlengkabel 25m`,
};

export const FLESSERKE = {
  cola: `${TAG} Cola`,
  chips: `${TAG} Chips paprika`,
};

let client: PrismaClient | null = null;
export function db(): PrismaClient {
  client ??= new PrismaClient();
  return client;
}

export async function seedE2E(): Promise<void> {
  const prisma = db();
  await cleanupE2E(new Date(0), { onlyCatalog: true });

  const category = await prisma.uitleenCategory.create({ data: { name: `${TAG} Feestmateriaal` } });
  await prisma.uitleenItem.createMany({
    data: [
      { name: ITEMS.statafel, quantity: 20, categoryId: category.id, locationShelf: '1L', locationRack: 'A1' },
      { name: ITEMS.tap, quantity: 4, categoryId: category.id, locationShelf: '2R', locationRack: 'B2' },
      { name: ITEMS.frigo, quantity: 2, categoryId: category.id, locationShelf: '3L', locationRack: 'C1' },
      { name: ITEMS.kabel, quantity: 10, categoryId: category.id, locationShelf: '1R', locationRack: 'A3' },
    ],
  });

  const fcat = await prisma.uitleenFlesserkeCategory.create({ data: { name: `${TAG} Frisdrank` } });
  const inThreeMonths = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
  const inTwoWeeks = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  for (const [name, batches] of [
    [FLESSERKE.cola, [{ quantity: 24, expiryDate: inThreeMonths }]],
    [FLESSERKE.chips, [{ quantity: 6, expiryDate: inTwoWeeks }, { quantity: 10, expiryDate: inThreeMonths }]],
  ] as const) {
    const total = batches.reduce((sum, batch) => sum + batch.quantity, 0);
    await prisma.uitleenFlesserkeItem.create({
      data: {
        name,
        categoryId: fcat.id,
        contentAmount: '1',
        contentUnit: 'stuk',
        quantity: total,
        expiryDate: batches[0].expiryDate,
        batches: { create: batches.map((batch) => ({ quantity: batch.quantity, expiryDate: batch.expiryDate })) },
      },
    });
  }
}

/**
 * Ruimt op, maar enkel wat deze specs zelf aanmaakten: rijen waarvan de naam met
 * `E2E ` begint. Andere testdata (bv. de seed met `TEST ...`, of wat iemand met
 * de hand aanmaakte als testprofiel) blijft altijd staan, ook als het tijdens de
 * run ontstond. `since` beperkt het verder tot deze run; `onlyCatalog` ruimt
 * enkel de E2E-items op (voor een run die vorige keer niet netjes eindigde).
 */
const OURS = { startsWith: `${TAG} ` } as const;
const NOT_SEED = { startsWith: 'TEST' } as const;

export async function cleanupE2E(since: Date, options: { onlyCatalog?: boolean } = {}): Promise<void> {
  const prisma = db();
  if (!options.onlyCatalog) {
    await prisma.uitleenReservation.deleteMany({
      where: { userId: { in: TEST_USERS }, createdAt: { gte: since }, eventName: OURS, NOT: { eventName: NOT_SEED } },
    });
    await prisma.uitleenTransportBooking.deleteMany({
      where: {
        userId: { in: TEST_USERS },
        createdAt: { gte: since },
        OR: [{ eventName: OURS }, { purpose: OURS }, { event: { name: OURS } }],
        NOT: [{ eventName: NOT_SEED }, { event: { name: NOT_SEED } }],
      },
    });
    await prisma.uitleenEvent.deleteMany({
      where: { createdById: { in: TEST_USERS }, createdAt: { gte: since }, name: OURS, NOT: { name: NOT_SEED } },
    });
  }

  // Sjablonen van de specs (naam met `E2E `): hun lijnen houden de E2E-items en
  // de artikels van de provincie vast. Ook na een onderbroken run, dus ook bij
  // `onlyCatalog`; de lijnen gaan mee met het sjabloon.
  await prisma.uitleenRequestTemplate.deleteMany({ where: { name: OURS, createdById: { in: TEST_USERS } } });

  // Items waaraan nog lijnen hangen (van een vroegere, onderbroken run) gaan
  // pas weg als die lijnen weg zijn; een cascade staat er niet op.
  const items = await prisma.uitleenItem.findMany({ where: { name: { startsWith: `${TAG} ` } }, select: { id: true } });
  const itemIds = items.map((item) => item.id);
  if (itemIds.length) {
    const stale = await prisma.uitleenReservationLine.findMany({
      where: { itemId: { in: itemIds } },
      select: { reservationId: true },
    });
    const staleIds = [...new Set(stale.map((line) => line.reservationId))];
    if (staleIds.length) {
      await prisma.uitleenReservation.deleteMany({ where: { id: { in: staleIds }, eventName: OURS } });
    }
    // Hangt er nog een aanvraag aan die niet van ons is, dan blijft het item staan.
    await prisma.uitleenItem.deleteMany({ where: { id: { in: itemIds }, lines: { none: {} } } });
  }
  const fitems = await prisma.uitleenFlesserkeItem.findMany({
    where: { name: { startsWith: `${TAG} ` } },
    select: { id: true },
  });
  const fitemIds = fitems.map((item) => item.id);
  if (fitemIds.length) {
    const stale = await prisma.uitleenFlesserkeLine.findMany({
      where: { flesserkeItemId: { in: fitemIds } },
      select: { reservationId: true },
    });
    const staleIds = [...new Set(stale.map((line) => line.reservationId))];
    if (staleIds.length) {
      await prisma.uitleenReservation.deleteMany({ where: { id: { in: staleIds }, eventName: OURS } });
    }
    await prisma.uitleenFlesserkeItem.deleteMany({ where: { id: { in: fitemIds }, lines: { none: {} } } });
  }
  await prisma.uitleenCategory.deleteMany({ where: { name: OURS, items: { none: {} } } });
  await prisma.uitleenFlesserkeCategory.deleteMany({ where: { name: OURS, items: { none: {} } } });
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dateOnly(days: number): Date {
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date(Date.now() + days * DAY_MS));
  return new Date(`${local}T00:00:00.000Z`);
}

/**
 * Een aanvraag zoals een postlid ze indiende, rechtstreeks in de databank. Voor
 * de teamscenario's: die gaan over wat Logistiek ermee doet, niet over het
 * indienen (dat doet `01-lid-aanvragen.spec.ts` door het scherm).
 */
export async function createMemberRequest(input: {
  eventName: string;
  user?: string;
  groupCode?: string;
  pickupInDays: number;
  returnInDays: number;
  lines?: Array<{ item: string; quantity: number }>;
  flesserke?: Array<{ item: string; quantity: number }>;
  /** Al goedgekeurd (en dus voorraad in beslag), zoals een aanvraag van vorige week. */
  status?: 'REQUESTED' | 'APPROVED';
}): Promise<string> {
  const prisma = db();
  const group = await prisma.group.findFirst({ where: { code: input.groupCode ?? 'SPORT' }, select: { id: true } });
  const items = await prisma.uitleenItem.findMany({ where: { name: { in: (input.lines ?? []).map((l) => l.item) } } });
  const fitems = await prisma.uitleenFlesserkeItem.findMany({
    where: { name: { in: (input.flesserke ?? []).map((l) => l.item) } },
  });
  const reservation = await prisma.uitleenReservation.create({
    data: {
      userId: input.user ?? 'test-user-post',
      requesterType: 'INTERN',
      groupId: group?.id ?? null,
      eventName: input.eventName,
      pickupDate: dateOnly(input.pickupInDays),
      returnDate: dateOnly(input.returnInDays),
      totalPriceCents: 0,
      totalDepositCents: 0,
      status: input.status ?? 'REQUESTED',
      lines: {
        create: (input.lines ?? []).map((line) => {
          const item = items.find((entry) => entry.name === line.item);
          if (!item) throw new Error(`Onbekend E2E-item: ${line.item}`);
          return {
            itemId: item.id,
            itemName: item.name,
            quantity: line.quantity,
            unitPriceCents: 0,
            unitDepositCents: 0,
            lineStatus: input.status === 'APPROVED' ? ('APPROVED' as const) : ('REQUESTED' as const),
          };
        }),
      },
      flesserkeLines: {
        create: (input.flesserke ?? []).map((line) => {
          const item = fitems.find((entry) => entry.name === line.item);
          if (!item) throw new Error(`Onbekend E2E-flesserke: ${line.item}`);
          // Zoals de app ze bewaart (M26): wat gevraagd is, en goedgekeurd
          // wanneer de aanvraag dat al is.
          return {
            flesserkeItemId: item.id,
            itemName: item.name,
            quantity: line.quantity,
            requestedQuantity: line.quantity,
            lineStatus: input.status === 'APPROVED' ? ('APPROVED' as const) : ('REQUESTED' as const),
          };
        }),
      },
    },
  });
  return reservation.id;
}

/**
 * Een ritaanvraag zoals een postlid ze indiende. `purpose` begint altijd met
 * `E2E `, zodat de opruiming ze herkent. Uren in Brusselse tijd.
 */
export async function createTripRequest(input: {
  purpose: string;
  inDays: number;
  from: string;
  to: string;
  vehicleCode?: 'kar' | 'auto' | 'bakfiets';
  user?: string;
  status?: 'REQUESTED' | 'APPROVED';
}): Promise<string> {
  if (!input.purpose.startsWith(`${TAG} `)) throw new Error('Een E2E-rit begint met "E2E ".');
  const prisma = db();
  const vehicle = await prisma.uitleenVehicle.findFirstOrThrow({ where: { code: input.vehicleCode ?? 'kar' } });
  const group = await prisma.group.findFirst({ where: { code: 'SPORT' }, select: { id: true } });
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(
    new Date(Date.now() + input.inDays * DAY_MS)
  );
  // Brussel is in de winter UTC+1; deze specs plannen nooit over een zomeruurwissel.
  const at = (time: string) => new Date(`${day}T${time}:00+01:00`);
  const booking = await prisma.uitleenTransportBooking.create({
    data: {
      userId: input.user ?? 'test-user-post',
      groupId: group?.id ?? null,
      vehicleId: vehicle.id,
      startAt: at(input.from),
      endAt: at(input.to),
      purpose: input.purpose,
      eventName: input.purpose,
      pricingMode: vehicle.pricingMode,
      rateCents: vehicle.rateCents,
      status: input.status ?? 'REQUESTED',
    },
  });
  return booking.id;
}
