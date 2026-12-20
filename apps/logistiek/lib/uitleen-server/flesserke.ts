import 'server-only';
import { prisma } from '@vtk/db';
import type { Prisma } from '@prisma/client';
import { expiryLimit } from '@/lib/flesserke-expiry';
import { HOLDING_FLESSERKE_LINE } from '@/lib/flesserke-decision';

// ---------------------------------------------------------------------------
// Flesserke (verbruiksstock, enkel interne werking)
// ---------------------------------------------------------------------------

/** Aanvragertypes die flesserke mogen aanvragen: interne werking. */
export const FLESSERKE_REQUESTER_TYPES = ['INTERN', 'WERKGROEP'] as const;

export type FlesserkeCatalogItem = {
  id: string;
  name: string;
  brand: string | null;
  contentAmount: string | null;
  contentUnit: string | null;
  colruytUrl: string | null;
  /** Wat er in de kelder staat (het totaal van de ladingen). */
  quantity: number;
  /** Vastgehouden door aanvragen die nog niet teruggebracht zijn (M3). */
  reserved: number;
  /** Totaal min gereserveerd, nooit onder nul (M7). */
  available: number;
};

export type FlesserkeCatalogCategory = { id: string | null; name: string; items: FlesserkeCatalogItem[] };

/**
 * De flesserke-lijst voor leden, met per item totaal, gereserveerd en
 * beschikbaar (M7). Gereserveerd telt elke open aanvraag mee, ook die van wie de
 * lijst bekijkt; bij een bewerking telt het formulier de eigen aanvraag er zelf
 * weer bij.
 */
export async function getFlesserkeCatalog(): Promise<FlesserkeCatalogCategory[]> {
  const [categories, items, reserved] = await Promise.all([
    prisma.uitleenFlesserkeCategory.findMany({
      where: { active: true },
      orderBy: [{ sortIndex: 'asc' }, { name: 'asc' }],
    }),
    prisma.uitleenFlesserkeItem.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
    flesserkeReserved(prisma),
  ]);
  const toItem = (i: (typeof items)[number]): FlesserkeCatalogItem => {
    const held = reserved.get(i.id) ?? 0;
    return {
      id: i.id,
      name: i.name,
      brand: i.brand,
      contentAmount: i.contentAmount,
      contentUnit: i.contentUnit,
      colruytUrl: i.colruytUrl,
      quantity: i.quantity,
      reserved: held,
      available: Math.max(0, i.quantity - held),
    };
  };
  const grouped: FlesserkeCatalogCategory[] = categories.map((c) => ({
    id: c.id,
    name: c.name,
    items: items.filter((i) => i.categoryId === c.id).map(toItem),
  }));
  const rest = items.filter((i) => !i.categoryId || !categories.some((c) => c.id === i.categoryId));
  if (rest.length > 0) grouped.push({ id: null, name: 'Overig', items: rest.map(toItem) });
  return grouped.filter((c) => c.items.length > 0);
}

/**
 * De statussen waarin een flesserke-aanvraag voorraad vasthoudt (D1, M3).
 *
 * Vanaf het indienen, niet pas vanaf het goedkeuren: flesserke is verbruiksgoed
 * zonder datumvenster, dus twee posten die op dezelfde dag de laatste zeven
 * flessen vragen, botsen meteen, en de tweede hoort dat bij het indienen en
 * niet pas dagen later bij de beslissing. Afgewezen en geannuleerd geven vrij;
 * teruggebracht ook, want dan is het verbruik al van de voorraad afgeboekt.
 */
export const FLESSERKE_RESERVING_STATUSES = ['REQUESTED', 'APPROVED', 'PICKED_UP'] as const;

/**
 * Gereserveerde flesserke-aantallen per item: som van de lijnen van aanvragen
 * in {@link FLESSERKE_RESERVING_STATUSES} (verbruiksgoederen, geen
 * datumoverlap). Bij het terugbrengen wordt de voorraad afgeboekt, dus een
 * gereserveerd item telt tot dan mee. Optioneel één aanvraag uitsluiten: de
 * eigen aanvraag bij een bewerking of een goedkeuring.
 *
 * Per lijn telt wat toegekend is (`quantity`), en een geweigerde lijn telt niet
 * mee (M26), ook niet op een aanvraag die nog open staat: wat het team weigert
 * of verlaagt, komt meteen vrij voor anderen.
 */
export async function flesserkeReserved(
  tx: Prisma.TransactionClient,
  opts: {
    excludeReservationId?: string;
    /**
     * Enkel voor het goedkeuren: een open aanvraag telt maar mee als ze voor
     * dit tijdstip binnenkwam. Wie eerst aanvroeg, gaat voor. Zonder dit kon na
     * een correctie van de voorraad naar beneden geen enkele open aanvraag nog
     * goedgekeurd worden, omdat elk de andere meetelde.
     */
    requestedBefore?: Date;
  } = {}
): Promise<Map<string, number>> {
  const lines = await tx.uitleenFlesserkeLine.findMany({
    where: {
      ...HOLDING_FLESSERKE_LINE,
      reservation: {
        ...(opts.requestedBefore
          ? {
              OR: [
                { status: { in: FLESSERKE_RESERVING_STATUSES.filter((status) => status !== 'REQUESTED') } },
                { status: 'REQUESTED' as const, createdAt: { lt: opts.requestedBefore } },
              ],
            }
          : { status: { in: [...FLESSERKE_RESERVING_STATUSES] } }),
        ...(opts.excludeReservationId ? { id: { not: opts.excludeReservationId } } : {}),
      },
    },
    select: { flesserkeItemId: true, quantity: true },
  });
  const reserved = new Map<string, number>();
  for (const line of lines) {
    reserved.set(line.flesserkeItemId, (reserved.get(line.flesserkeItemId) ?? 0) + line.quantity);
  }
  return reserved;
}

export type FlesserkeShortage = { itemId: string; itemName: string; available: number };

/**
 * De eerste lijn die niet meer past in voorraad min gereserveerd, of null.
 * Twee lijnen van hetzelfde item tellen samen. Puur, zodat de regel zonder
 * database te testen is; {@link checkFlesserkeStock} haalt de getallen op.
 */
export function findFlesserkeShortage(
  lines: ReadonlyArray<{ flesserkeItemId: string; itemName: string; quantity: number }>,
  stock: ReadonlyMap<string, { name: string; quantity: number }>,
  reserved: ReadonlyMap<string, number>
): FlesserkeShortage | null {
  const wanted = new Map<string, { name: string; quantity: number }>();
  for (const line of lines) {
    const entry = wanted.get(line.flesserkeItemId) ?? { name: line.itemName, quantity: 0 };
    entry.quantity += line.quantity;
    wanted.set(line.flesserkeItemId, entry);
  }
  for (const [itemId, entry] of wanted) {
    const item = stock.get(itemId);
    const available = Math.max(0, (item?.quantity ?? 0) - (reserved.get(itemId) ?? 0));
    if (entry.quantity > available) {
      return { itemId, itemName: item?.name ?? entry.name, available };
    }
  }
  return null;
}

/**
 * Past deze flesserke-aanvraag nog in de vrije voorraad? Roep dit aan binnen
 * dezelfde `runSerializable` als de write, zodat twee leden die tegelijk de
 * laatste flessen vragen niet allebei slagen. Bij een bewerking telt de eigen
 * aanvraag niet mee (`excludeReservationId`).
 */
export async function checkFlesserkeStock(
  tx: Prisma.TransactionClient,
  lines: ReadonlyArray<{ flesserkeItemId: string; itemName: string; quantity: number }>,
  opts: { excludeReservationId?: string } = {}
): Promise<FlesserkeShortage | null> {
  if (lines.length === 0) return null;
  // Na elkaar en niet met Promise.all: binnen een interactieve transactie
  // delen beide queries één verbinding.
  const items = await tx.uitleenFlesserkeItem.findMany({
    where: { id: { in: lines.map((line) => line.flesserkeItemId) } },
    select: { id: true, name: true, quantity: true },
  });
  const reserved = await flesserkeReserved(tx, opts);
  const stock = new Map(items.map((item) => [item.id, { name: item.name, quantity: item.quantity }]));
  return findFlesserkeShortage(lines, stock, reserved);
}

/**
 * Zet `quantity` en `expiryDate` van een flesserke-item gelijk aan zijn
 * ladingen: de som en de eerstvolgende datum. De batches zijn de waarheid, maar
 * de beschikbaarheidsberekening, de zoekfilter en de sortering lezen die twee
 * velden op de itemrij; ze zelf bijhouden scheelt een join in elke query.
 *
 * Roep dit aan binnen dezelfde transactie als elke wijziging aan de batches.
 */
export async function syncFlesserkeItemTotals(
  tx: Prisma.TransactionClient,
  itemId: string
): Promise<void> {
  const batches = await tx.uitleenFlesserkeBatch.findMany({
    where: { itemId },
    select: { quantity: true, expiryDate: true },
  });
  const quantity = batches.reduce((total, batch) => total + batch.quantity, 0);
  // Enkel ladingen die er nog liggen tellen mee voor "vervalt binnenkort": een
  // leeggedronken bak van vorige maand mag het item niet rood houden. Een lading
  // zonder datum telt evenmin mee: die heeft geen houdbaarheid, en null als
  // kleinste waarde nemen zou elk item rood maken.
  const dates = batches
    .filter((batch) => batch.quantity > 0)
    .map((batch) => batch.expiryDate)
    .filter((date): date is Date => date !== null);
  const expiryDate = dates.length > 0 ? new Date(Math.min(...dates.map((d) => d.getTime()))) : null;
  await tx.uitleenFlesserkeItem.update({ where: { id: itemId }, data: { quantity, expiryDate } });
}

/**
 * Boekt `amount` stuks af van de ladingen van een item, oudste vervaldatum
 * eerst; ladingen zonder datum gaan als laatste. Geeft terug hoeveel er niet
 * meer af te boeken viel (0 in het normale geval).
 *
 * FIFO omdat dat is wat er in de kelder gebeurt: je neemt de bak die het eerst
 * vervalt. De rest van de app rekent met het totaal, dus die verdeling is enkel
 * hier zichtbaar.
 */
export async function consumeFlesserkeStock(
  tx: Prisma.TransactionClient,
  itemId: string,
  amount: number
): Promise<number> {
  if (amount <= 0) return 0;
  const batches = await tx.uitleenFlesserkeBatch.findMany({
    where: { itemId, quantity: { gt: 0 } },
    orderBy: [{ expiryDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    select: { id: true, quantity: true },
  });
  let left = amount;
  for (const batch of batches) {
    if (left <= 0) break;
    const take = Math.min(batch.quantity, left);
    await tx.uitleenFlesserkeBatch.update({
      where: { id: batch.id },
      data: { quantity: batch.quantity - take },
    });
    left -= take;
  }
  await syncFlesserkeItemTotals(tx, itemId);
  return left;
}

/**
 * Zet `amount` stuks terug op de voorraad, op de oudste lading.
 *
 * Dat is het spiegelbeeld van {@link consumeFlesserkeStock} en dus exact juist
 * zolang er tussen afboeken en terugdraaien niets anders gebeurde. Welke lading
 * precies verbruikt werd, houden we niet bij: dat zou een koppeltabel per lijn
 * vragen voor een correctie die zelden gebeurt, en het totaal klopt hoe dan ook.
 */
export async function restoreFlesserkeStock(
  tx: Prisma.TransactionClient,
  itemId: string,
  amount: number
): Promise<void> {
  if (amount <= 0) return;
  const oldest = await tx.uitleenFlesserkeBatch.findFirst({
    where: { itemId },
    orderBy: [{ expiryDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    select: { id: true },
  });
  if (oldest) {
    await tx.uitleenFlesserkeBatch.update({
      where: { id: oldest.id },
      data: { quantity: { increment: amount } },
    });
  } else {
    // Alle ladingen zijn intussen verwijderd: maak er weer een, anders zou de
    // voorraad stil verdwijnen bij het terugdraaien.
    await tx.uitleenFlesserkeBatch.create({ data: { itemId, quantity: amount } });
  }
  await syncFlesserkeItemTotals(tx, itemId);
}

/**
 * Hoeveel producten in de lijst binnen een maand vervallen (of al vervallen
 * zijn), voor de regel op het beheeroverzicht (M11). `expiryDate` op het item is
 * de vroegste datum van een lading die er nog ligt; zie `syncFlesserkeItemTotals`.
 */
export async function flesserkeExpiringCount(now: Date = new Date()): Promise<number> {
  return prisma.uitleenFlesserkeItem.count({
    where: { active: true, quantity: { gt: 0 }, expiryDate: { not: null, lte: expiryLimit(now) } },
  });
}

/** Beschikbaarheid per flesserke-item (voorraad min gereserveerd). */
export async function flesserkeAvailability(): Promise<Array<{ itemId: string; available: number }>> {
  const [items, reserved] = await Promise.all([
    prisma.uitleenFlesserkeItem.findMany({ where: { active: true }, select: { id: true, quantity: true } }),
    flesserkeReserved(prisma),
  ]);
  return items.map((i) => ({ itemId: i.id, available: Math.max(0, i.quantity - (reserved.get(i.id) ?? 0)) }));
}

export async function adminFlesserke() {
  const [categories, items] = await Promise.all([
    prisma.uitleenFlesserkeCategory.findMany({ orderBy: [{ sortIndex: 'asc' }, { name: 'asc' }] }),
    prisma.uitleenFlesserkeItem.findMany({
      orderBy: [{ name: 'asc' }],
      include: {
        batches: {
          orderBy: [{ expiryDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
        },
      },
    }),
  ]);
  // Welke aanvragen het gereserveerde aantal vormen (M7). Sinds flesserke vanaf
  // het indienen reserveert (M3), houdt een vergeten aanvraag voorraad vast; het
  // team moet ze dan kunnen vinden.
  const lines = await prisma.uitleenFlesserkeLine.findMany({
    where: { ...HOLDING_FLESSERKE_LINE, reservation: { status: { in: [...FLESSERKE_RESERVING_STATUSES] } } },
    select: {
      flesserkeItemId: true,
      quantity: true,
      reservation: {
        select: {
          id: true,
          eventName: true,
          status: true,
          pickupDate: true,
          requesterName: true,
          group: { select: { nameNl: true } },
          user: { select: { name: true } },
        },
      },
    },
    orderBy: { reservation: { pickupDate: 'asc' } },
  });
  const holdersByItem = new Map<string, FlesserkeHolder[]>();
  for (const line of lines) {
    const list = holdersByItem.get(line.flesserkeItemId) ?? [];
    const existing = list.find((holder) => holder.reservationId === line.reservation.id);
    if (existing) existing.quantity += line.quantity;
    else
      list.push({
        reservationId: line.reservation.id,
        eventName: line.reservation.eventName,
        status: line.reservation.status as FlesserkeHolder['status'],
        pickupDate: line.reservation.pickupDate,
        requester:
          line.reservation.group?.nameNl ?? line.reservation.requesterName ?? line.reservation.user.name,
        quantity: line.quantity,
      });
    holdersByItem.set(line.flesserkeItemId, list);
  }
  return {
    categories,
    items: items.map((i) => {
      const holders = holdersByItem.get(i.id) ?? [];
      return {
        ...i,
        reserved: holders.reduce((total, holder) => total + holder.quantity, 0),
        holders,
      };
    }),
  };
}

/** Eén aanvraag die flesserke vasthoudt, voor de uitleg bij "gereserveerd". */
export type FlesserkeHolder = {
  reservationId: string;
  eventName: string;
  status: (typeof FLESSERKE_RESERVING_STATUSES)[number];
  pickupDate: Date;
  requester: string;
  quantity: number;
};

export type AdminFlesserkeItem = Awaited<ReturnType<typeof adminFlesserke>>['items'][number];
