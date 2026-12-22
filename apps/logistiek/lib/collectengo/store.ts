import 'server-only';

import { prisma } from '@vtk/db';
import type { CollectEnGoOrder } from '@prisma/client';
import type { ParsedCollectEnGoOrder } from './parse';
import { linkOrderToReservation } from '../collectgo-link';

/** Waar de mail vandaan kwam: de mailbox via IMAP of Gmail, of geplakt in het beheer. */
export type StoreSource = 'IMAP' | 'GMAIL' | 'PASTE';

export type StoreResult = {
  /** `DUPLICATE`: deze mail zat er al in (zelfde Message-ID). */
  status: 'CREATED' | 'REPLACED' | 'DUPLICATE';
  order: CollectEnGoOrder;
};

/**
 * Een geparste bestelling bewaren.
 *
 * Drie gevallen, alle drie uit de praktijk:
 * - dezelfde mail komt een tweede keer binnen (IMAP-ronde na een herstart, of
 *   de overlap tussen twee Gmail-rondes):
 *   herkend aan `messageId`, we laten ze liggen;
 * - Collect&Go stuurt een **wijziging** met hetzelfde reservatienummer: dan
 *   vervangt de nieuwe de oude (status `NEW`), want de oude lijst klopt niet
 *   meer. Sinds M31 schrijft niets nog een andere status, dus dat is elke
 *   bestelling. De lijnen worden opnieuw aangemaakt; wat het team bij een
 *   product koos, staat in `CollectEnGoProductMatch` en blijft;
 * - een bestelling van voor M31 die toen geïmporteerd of terzijde geschoven
 *   werd: die historiek blijft staan en de nieuwe mail komt als een eigen rij
 *   binnen, met een melding op de pagina van de bestelling.
 */
export async function storeParsedOrder(
  parsed: ParsedCollectEnGoOrder,
  input: { source: StoreSource; messageId?: string | null; receivedAt?: Date }
): Promise<StoreResult> {
  const messageId = input.messageId?.trim() || null;
  if (messageId) {
    const existing = await prisma.collectEnGoOrder.findUnique({ where: { messageId } });
    if (existing) return { status: 'DUPLICATE', order: existing };
  }

  const scalars = {
    reservationNumber: parsed.reservationNumber,
    customerName: parsed.customerName,
    pickupPoint: parsed.pickupPoint,
    pickupFrom: parsed.pickupFrom,
    pickupUntil: parsed.pickupUntil,
    orderedAt: parsed.orderedAt,
    subtotalCents: parsed.subtotalCents,
    discountCents: parsed.discountCents,
    serviceCostCents: parsed.serviceCostCents,
    totalCents: parsed.totalCents,
    rawText: parsed.rawText,
    source: input.source,
    messageId,
    receivedAt: input.receivedAt ?? new Date(),
  };
  const lineCreates = parsed.lines.map((line) => ({
    sortIndex: line.sortIndex,
    category: line.category,
    productName: line.productName,
    note: line.note,
    unit: line.unit,
    quantity: line.quantity,
    quantityText: line.quantityText,
    unitPriceCents: line.unitPriceCents,
    unitPriceBasis: line.unitPriceBasis,
    totalPriceCents: line.totalPriceCents,
    depositCents: line.depositCents,
    lineDiscountCents: line.lineDiscountCents,
  }));

  const open = await prisma.collectEnGoOrder.findFirst({
    where: { reservationNumber: parsed.reservationNumber, status: 'NEW' },
    orderBy: { receivedAt: 'desc' },
  });

  if (open) {
    const order = await prisma.$transaction(async (tx) => {
      await tx.collectEnGoOrderLine.deleteMany({ where: { orderId: open.id } });
      return tx.collectEnGoOrder.update({
        where: { id: open.id },
        data: { ...scalars, lines: { create: lineCreates } },
      });
    });
    return { status: 'REPLACED', order: await withReservation(order) };
  }

  const order = await prisma.collectEnGoOrder.create({
    data: { ...scalars, lines: { create: lineCreates } },
  });
  return { status: 'CREATED', order: await withReservation(order) };
}

/**
 * Gaf een aanvrager dit ordernummer mee in een aanvraag (M10), dan hangt de
 * bestelling meteen aan die aanvraag. Enkel lezen en koppelen in de eigen
 * database; er gaat niets naar Collect&Go.
 */
async function withReservation(order: CollectEnGoOrder): Promise<CollectEnGoOrder> {
  const reservationId = await linkOrderToReservation(prisma, order);
  if (!reservationId || reservationId === order.reservationId) return order;
  return prisma.collectEnGoOrder.findUniqueOrThrow({ where: { id: order.id } });
}
