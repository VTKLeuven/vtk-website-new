import 'server-only';

import { prisma } from '@vtk/db';
import { normalizeProductKey } from './match';
import {
  LEFTOVER_ORDER_DAYS,
  leftoverHasCode,
  leftoverOrderLabel,
  leftoverTarget,
  recentLeftoverOrders,
  type LeftoverTarget,
} from './leftover';

/** De lijst met binnengekomen bestellingen, voor /beheer/collectengo. */
export async function collectEnGoOrders() {
  return prisma.collectEnGoOrder.findMany({
    orderBy: [{ receivedAt: 'desc' }],
    take: 60,
    select: {
      id: true,
      reservationNumber: true,
      source: true,
      pickupFrom: true,
      pickupPoint: true,
      receivedAt: true,
      event: { select: { id: true, name: true } },
      reservation: { select: { id: true, eventName: true } },
      _count: { select: { lines: true } },
    },
  });
}

export type CollectEnGoOrderRow = Awaited<ReturnType<typeof collectEnGoOrders>>[number];

/** Eén lijn van een bestelling, met waar ze in het flesserke landt en of ze al een code heeft. */
export type LeftoverLine = {
  id: string;
  category: string | null;
  productName: string;
  note: string | null;
  unit: 'PIECE' | 'WEIGHT';
  quantity: number;
  quantityText: string | null;
  target: LeftoverTarget;
  hasCode: boolean;
};

/**
 * Per lijn de bestemming in het flesserke en of ze al een streepjescode heeft
 * (`lib/collectengo/leftover.ts`).
 *
 * Bij elke opening opnieuw berekend in plaats van bewaard: de catalogus en de
 * gekoppelde codes veranderen, en een bewaarde bestemming zou dan naar iets
 * ouds wijzen.
 */
async function withTargets<
  T extends { productName: string; flesserkeItemId: string | null },
>(lines: T[]): Promise<Array<T & { target: LeftoverTarget; hasCode: boolean }>> {
  if (lines.length === 0) return [];
  const keys = [...new Set(lines.map((line) => normalizeProductKey(line.productName)))];
  const [items, matches, coded] = await Promise.all([
    prisma.uitleenFlesserkeItem.findMany({
      where: { active: true },
      select: { id: true, name: true, brand: true, contentAmount: true, contentUnit: true },
    }),
    prisma.collectEnGoProductMatch.findMany({
      where: { productKey: { in: keys } },
      select: { productKey: true, flesserkeItemId: true },
    }),
    prisma.uitleenFlesserkeBarcode.findMany({ distinct: ['itemId'], select: { itemId: true } }),
  ]);
  const remembered = new Map(matches.map((match) => [match.productKey, match.flesserkeItemId]));
  const withCode = new Set(coded.map((barcode) => barcode.itemId));
  return lines.map((line) => {
    const target = leftoverTarget(line, items, remembered);
    return { ...line, target, hasCode: leftoverHasCode(target, withCode) };
  });
}

/**
 * Eén bestelling zoals de pagina in het beheer en de scanner ze tonen: de
 * gegevens uit de mail, het evenement en de aanvraag, en per lijn waar ze in
 * het flesserke landt.
 */
export async function collectEnGoOrderView(id: string) {
  const order = await prisma.collectEnGoOrder.findUnique({
    where: { id },
    select: {
      id: true,
      reservationNumber: true,
      source: true,
      pickupPoint: true,
      pickupFrom: true,
      pickupUntil: true,
      orderedAt: true,
      receivedAt: true,
      totalCents: true,
      // Bij welk evenement deze boodschappen horen (E5).
      event: { select: { id: true, name: true } },
      // De aanvraag die dit ordernummer meegaf (M10).
      reservation: { select: { id: true, eventName: true, pickupDate: true } },
      lines: {
        orderBy: { sortIndex: 'asc' },
        select: {
          id: true,
          category: true,
          productName: true,
          note: true,
          unit: true,
          quantity: true,
          quantityText: true,
          flesserkeItemId: true,
        },
      },
    },
  });
  if (!order) return null;

  const [lines, siblings] = await Promise.all([
    withTargets(order.lines),
    prisma.collectEnGoOrder.findMany({
      where: { reservationNumber: order.reservationNumber, id: { not: order.id } },
      orderBy: { receivedAt: 'desc' },
      select: { id: true, receivedAt: true },
    }),
  ]);
  return {
    ...order,
    lines: lines.map(
      (line): LeftoverLine => ({
        id: line.id,
        category: line.category,
        productName: line.productName,
        note: line.note,
        unit: line.unit,
        quantity: line.quantity,
        quantityText: line.quantityText,
        target: line.target,
        hasCode: line.hasCode,
      })
    ),
    siblings,
  };
}

export type CollectEnGoOrderView = NonNullable<Awaited<ReturnType<typeof collectEnGoOrderView>>>;

/** Een bestelling in de keuzelijst van de scanner. */
export type LeftoverOrderOption = { id: string; label: string };

/**
 * De bestellingen die de scanner aanbiedt: die van de laatste zestig dagen
 * (`recentLeftoverOrders`), plus `includeId` wanneer de link een oudere noemt.
 * Terzijde geschoven bestellingen (van voor M31) staan er niet bij, zoals ook
 * niet op de materiaallijst.
 */
export async function leftoverOrderOptions(includeId: string | null): Promise<LeftoverOrderOption[]> {
  const now = new Date();
  const since = new Date(now.getTime() - LEFTOVER_ORDER_DAYS * 24 * 60 * 60 * 1000);
  const select = {
    id: true,
    reservationNumber: true,
    pickupFrom: true,
    receivedAt: true,
    event: { select: { name: true } },
    reservation: { select: { eventName: true } },
  } as const;
  const [recent, included] = await Promise.all([
    prisma.collectEnGoOrder.findMany({
      where: {
        status: { not: 'IGNORED' },
        OR: [{ pickupFrom: { gte: since } }, { pickupFrom: null, receivedAt: { gte: since } }],
      },
      select,
    }),
    includeId ? prisma.collectEnGoOrder.findUnique({ where: { id: includeId }, select }) : null,
  ]);
  const options = recentLeftoverOrders(recent, now);
  if (included && !options.some((order) => order.id === included.id)) options.unshift(included);
  return options.map((order) => ({
    id: order.id,
    label: leftoverOrderLabel({
      reservationNumber: order.reservationNumber,
      eventName: order.event?.name ?? null,
      reservationName: order.reservation?.eventName ?? null,
      pickupFrom: order.pickupFrom,
      receivedAt: order.receivedAt,
    }),
  }));
}
