import 'server-only';

import { prisma } from '@vtk/db';
import type { UitleenDayPart, UitleenReservationStatus } from '@prisma/client';
import { latestCollectGoOrders } from './collectgo-order';
import { COLLECTGO_NUMBER_CLOSED_STATUSES } from './member-collectgo';

/** Wat er van een gekoppelde bestelmail op "Mijn evenementen" staat: genoeg om te weten dat ze binnen is. */
export type CollectGoOrderSummary = {
  id: string;
  reservationNumber: string;
  pickupFrom: Date | null;
  productCount: number;
};

/** Een aanvraag onder een evenement die een Collect&Go-nummer kan krijgen (M29). */
export type EventCollectGoRequest = {
  id: string;
  status: UitleenReservationStatus;
  userName: string;
  pickupDate: Date;
  pickupPart: UitleenDayPart | null;
  hasMaterial: boolean;
  hasFlesserke: boolean;
  collectGoOrderNumber: string | null;
  orders: CollectGoOrderSummary[];
};

/**
 * De aanvragen van een evenement die nog een Collect&Go-nummer kunnen krijgen,
 * met hun nummer en of de bestelmail al gekoppeld is.
 *
 * Kijkt niet na wie dit mag zien: de pagina haalt het evenement eerst op met
 * `memberEvent`, en die beslist dat. Een eigen query naast `eventInclude`, omdat
 * het beheer die include voor elk evenement in zijn lijst ophaalt en dit daar
 * niet nodig heeft.
 */
export async function collectGoNumbersForEvent(eventId: string): Promise<EventCollectGoRequest[]> {
  const reservations = await prisma.uitleenReservation.findMany({
    where: { eventId, owner: 'LOGISTIEK', status: { notIn: [...COLLECTGO_NUMBER_CLOSED_STATUSES] } },
    orderBy: [{ pickupDate: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      status: true,
      pickupDate: true,
      pickupPart: true,
      collectGoOrderNumber: true,
      user: { select: { name: true } },
      _count: { select: { lines: true, depotLines: true, flesserkeLines: true } },
      collectEnGoOrders: {
        where: { status: { not: 'IGNORED' } },
        orderBy: { receivedAt: 'desc' },
        select: { id: true, reservationNumber: true, pickupFrom: true, _count: { select: { lines: true } } },
      },
    },
  });
  return reservations.map((reservation) => ({
    id: reservation.id,
    status: reservation.status,
    userName: reservation.user.name,
    pickupDate: reservation.pickupDate,
    pickupPart: reservation.pickupPart,
    hasMaterial: reservation._count.lines + reservation._count.depotLines > 0,
    hasFlesserke: reservation._count.flesserkeLines > 0,
    collectGoOrderNumber: reservation.collectGoOrderNumber,
    // Bij een tweede mail voor hetzelfde nummer telt enkel de nieuwste, zoals op de aanvraag.
    orders: latestCollectGoOrders(reservation.collectEnGoOrders).map((order) => ({
      id: order.id,
      reservationNumber: order.reservationNumber,
      pickupFrom: order.pickupFrom,
      productCount: order._count.lines,
    })),
  }));
}
