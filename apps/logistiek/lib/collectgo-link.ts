import 'server-only';

import { prisma } from '@vtk/db';
import type { Prisma } from '@prisma/client';
import { latestCollectGoOrders, normalizeCollectGoOrderNumber, orderNumberKey } from './collectgo-order';

/**
 * Een aanvraag en een Collect&Go-bestelmail samenbrengen op het ordernummer (M10).
 *
 * Twee momenten, wat het laatst komt: de aanvrager geeft het nummer mee bij het
 * indienen (en de mail komt later binnen), of de mail is er al. Vergelijken op
 * de waarde, zonder spaties en voorloopnullen; er is geen vreemde sleutel om op
 * te steunen, net zoals bij de kastickets op vtk.be.
 *
 * Hier gebeurt niets bij Collect&Go of Xtra: dit leest enkel wat de poller al
 * uit de mailbox haalde (`CollectEnGoOrder`).
 *
 * Een verkeerde koppeling (tikfout, het nummer van een andere post) maakt het
 * team ongedaan met `unlinkCollectGoOrderAction` (D12). Dat haalt ook het nummer
 * uit de aanvraag, zodat geen van beide functies hieronder ze opnieuw koppelt;
 * er is dus geen aparte "niet meer koppelen"-markering nodig.
 */

type Db = Prisma.TransactionClient | typeof prisma;

/** Een aanvraag die geannuleerd of afgewezen is, trekt geen bestelling meer naar zich toe. */
const CLOSED_STATUSES = ['CANCELLED', 'REJECTED'] as const;

/**
 * Heeft deze waarde dezelfde sleutel? De queries hieronder zoeken ruim met
 * `endsWith` (dat vangt de varianten met voorloopnullen); de exacte controle
 * gebeurt hier.
 */
function keyMatches(value: string | null, key: string): boolean {
  if (!value) return false;
  const normalized = normalizeCollectGoOrderNumber(value);
  return normalized !== null && orderNumberKey(normalized) === key;
}

/**
 * Na het opslaan van een aanvraag: haal de bestellingen met dit nummer naar
 * deze aanvraag, en laat los wat er niet meer bij hoort (het nummer werd
 * gewijzigd of gewist). Een bestelling die al aan een andere aanvraag hangt,
 * blijft daar: wie eerst kwam, houdt ze.
 *
 * Staat de bestelling nog bij geen evenement en hangt de aanvraag aan een, dan
 * krijgt de bestelling dat evenement mee, zodat ze ook op de materiaallijst van
 * het evenement staat (E5). Een evenement dat het team al koos, blijft staan.
 */
export async function linkOrdersToReservation(
  db: Db,
  reservationId: string,
  orderNumber: string | null
): Promise<number> {
  const key = orderNumber ? orderNumberKey(orderNumber) : null;

  const linked = await db.collectEnGoOrder.findMany({
    where: { reservationId },
    select: { id: true, reservationNumber: true },
  });
  const stale = linked.filter((order) => !key || !keyMatches(order.reservationNumber, key));
  if (stale.length > 0) {
    await db.collectEnGoOrder.updateMany({
      where: { id: { in: stale.map((order) => order.id) } },
      data: { reservationId: null },
    });
  }
  if (!key) return 0;

  // Een bestelling bij een geannuleerde of afgewezen aanvraag is weer vrij: een
  // post die opnieuw aanvraagt met hetzelfde nummer, krijgt ze mee.
  const candidates = await db.collectEnGoOrder.findMany({
    where: {
      reservationNumber: { endsWith: key },
      OR: [{ reservationId: null }, { reservation: { status: { in: [...CLOSED_STATUSES] } } }],
    },
    select: { id: true, reservationNumber: true, eventId: true },
  });
  const matches = candidates.filter((order) => keyMatches(order.reservationNumber, key));
  if (matches.length === 0) return 0;

  const reservation = await db.uitleenReservation.findUnique({
    where: { id: reservationId },
    select: { eventId: true },
  });
  for (const order of matches) {
    await db.collectEnGoOrder.update({
      where: { id: order.id },
      data: {
        reservationId,
        ...(order.eventId === null && reservation?.eventId ? { eventId: reservation.eventId } : {}),
      },
    });
  }
  return matches.length;
}

/**
 * Na het bewaren van een bestelmail: hangt er een aanvraag aan dit nummer, dan
 * komt de bestelling bij die aanvraag. Bij meerdere aanvragen met hetzelfde
 * nummer de nieuwste die nog loopt.
 */
export async function linkOrderToReservation(
  db: Db,
  order: { id: string; reservationNumber: string; reservationId: string | null; eventId: string | null }
): Promise<string | null> {
  if (order.reservationId) {
    const current = await db.uitleenReservation.findUnique({
      where: { id: order.reservationId },
      select: { status: true },
    });
    const closed = current && (CLOSED_STATUSES as readonly string[]).includes(current.status);
    if (!closed) return order.reservationId;
  }
  // Hing ze aan een gesloten aanvraag en loopt er geen nieuwe, dan blijft ze daar.
  const unchanged = order.reservationId;
  const normalized = normalizeCollectGoOrderNumber(order.reservationNumber);
  if (!normalized) return unchanged;
  const key = orderNumberKey(normalized);

  const candidates = await db.uitleenReservation.findMany({
    where: {
      collectGoOrderNumber: { endsWith: key },
      status: { notIn: [...CLOSED_STATUSES] },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, collectGoOrderNumber: true, eventId: true },
  });
  const reservation = candidates.find((candidate) => keyMatches(candidate.collectGoOrderNumber, key));
  if (!reservation) return unchanged;

  await db.collectEnGoOrder.update({
    where: { id: order.id },
    data: {
      reservationId: reservation.id,
      ...(order.eventId === null && reservation.eventId ? { eventId: reservation.eventId } : {}),
    },
  });
  return reservation.id;
}

export type ReservationCollectGoOrder = {
  id: string;
  reservationNumber: string;
  status: 'NEW' | 'IMPORTED' | 'IGNORED';
  pickupFrom: Date | null;
  /** Het evenement waar de bestelling bij hangt; het beheer zet een ander evenement in het oog (D12). */
  event: { id: string; name: string } | null;
  lines: Array<{
    id: string;
    category: string | null;
    productName: string;
    quantity: number;
    quantityText: string | null;
    unit: 'PIECE' | 'WEIGHT';
  }>;
};

/**
 * De bestellingen bij een aanvraag, met hun producten, voor de detailpagina en
 * het overzicht van het lid. Bij een tweede mail voor hetzelfde nummer (een
 * wijziging) telt enkel de nieuwste: de vorige lijst klopt niet meer. De
 * materiaallijst haalt dezelfde bestellingen op via `materialListSelect` en
 * ontdubbelt met dezelfde `latestCollectGoOrders`.
 */
export async function collectGoOrdersForReservation(reservationId: string): Promise<ReservationCollectGoOrder[]> {
  const orders = await prisma.collectEnGoOrder.findMany({
    where: { reservationId, status: { not: 'IGNORED' } },
    orderBy: { receivedAt: 'desc' },
    select: {
      id: true,
      reservationNumber: true,
      status: true,
      pickupFrom: true,
      event: { select: { id: true, name: true } },
      lines: {
        orderBy: { sortIndex: 'asc' },
        select: { id: true, category: true, productName: true, quantity: true, quantityText: true, unit: true },
      },
    },
  });
  return latestCollectGoOrders(orders);
}
