import 'server-only';
import { prisma } from '@vtk/db';
import type { Prisma } from '@prisma/client';
import { reservationKindWhere } from './aanvragen';
import { eventsInRange } from './evenementen';
import { flesserkeReserved } from './flesserke';
import { SHORTAGE_STATUSES, flesserkeWeekShortages, weekShortages } from '@/lib/stock-window';
import { HOLDING_FLESSERKE_LINE } from '@/lib/flesserke-decision';

/**
 * Wat de startpagina van een lid toont (C1): zijn openstaande aanvragen en ritten,
 * en de eerstvolgende ritten die hij (of zijn post) rijdt.
 *
 * Bewust klein: enkel wat open is, met een bovengrens en een telling, en niet de
 * volledige lijsten van /reservaties en /ritten. De startpagina zegt wat er
 * loopt; de volledige lijst is een klik verder.
 */
export async function memberStartOverview(userId: string, groupIds: string[] = []) {
  const now = new Date();
  const mineOrPost = (
    groupIds.length > 0 ? { OR: [{ userId }, { requesterType: 'INTERN' as const, groupId: { in: groupIds } }] } : { userId }
  );
  const reservationWhere: Prisma.UitleenReservationWhereInput = {
    AND: [mineOrPost, { status: { in: ['REQUESTED', 'APPROVED', 'PICKED_UP'] } }],
  };
  const tripWhere: Prisma.UitleenTransportBookingWhereInput = {
    AND: [mineOrPost, { status: { in: ['REQUESTED', 'APPROVED'] } }, { endAt: { gte: now } }],
  };
  const drivingWhere: Prisma.UitleenTransportBookingWhereInput = {
    status: 'APPROVED',
    endAt: { gte: now },
    OR: [
      { driverId: userId },
      ...(groupIds.length > 0 ? [{ assignedGroupId: { in: groupIds } }] : []),
    ],
  };
  const [reservations, reservationCount, trips, tripCount, driving] = await Promise.all([
    prisma.uitleenReservation.findMany({
      where: reservationWhere,
      orderBy: { pickupDate: 'asc' },
      take: 5,
      select: {
        id: true,
        eventName: true,
        status: true,
        pickupDate: true,
        returnDate: true,
        pickupPart: true,
        returnPart: true,
        owner: true,
        // Dezelfde rij als op "Mijn aanvragen": voor wie, en wat erin zit.
        group: { select: { nameNl: true, nameEn: true } },
        lines: { select: { quantity: true, itemName: true } },
        depotLines: { select: { quantity: true, itemName: true } },
        flesserkeLines: { select: { quantity: true, requestedQuantity: true, lineStatus: true, itemName: true } },
      },
    }),
    prisma.uitleenReservation.count({ where: reservationWhere }),
    prisma.uitleenTransportBooking.findMany({
      where: tripWhere,
      orderBy: { startAt: 'asc' },
      take: 5,
      select: {
        id: true,
        purpose: true,
        eventName: true,
        status: true,
        startAt: true,
        endAt: true,
        groupId: true,
        pickupAddress: true,
        destination: true,
        vehicle: { select: { nameNl: true, nameEn: true, code: true, icon: true } },
      },
    }),
    prisma.uitleenTransportBooking.count({ where: tripWhere }),
    prisma.uitleenTransportBooking.findMany({
      where: drivingWhere,
      orderBy: { startAt: 'asc' },
      take: 3,
      select: {
        id: true,
        purpose: true,
        startAt: true,
        endAt: true,
        driverId: true,
        pickupAddress: true,
        destination: true,
        vehicle: { select: { nameNl: true, nameEn: true, code: true, icon: true } },
      },
    }),
  ]);
  return { reservations, reservationCount, trips, tripCount, driving };
}

/**
 * Wat er op het overzicht van het beheer staat: werk, geen geschiedenis (L3).
 *
 * Het overzicht telde "teruggebracht", "uitgevoerd" en "niet doorgegaan" sinds
 * het begin: getallen die enkel groeien en niets vragen. Dit zijn de dingen die
 * iemand nu moet doen. Enkel het werk van Logistiek: het Theokot heeft zijn eigen
 * lijst met aanvragen. Enkel externen betalen en krijgen een waarborg terug
 * (`chargesRequester`), dus enkel zij tellen voor geld.
 */
export async function adminWorkCounts(now = new Date()) {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const unpaid = { paidOfflineAt: null, payments: { none: { status: 'SUCCEEDED' as const } } };
  const [decideMaterial, decideFlesserke, tripRequests, overdue, noDriver, unpaidReservations, unpaidTrips, deposits] =
    await Promise.all([
      // Twee lijsten in het beheer (M4), dus ook twee tellers; een gemengde
      // aanvraag telt in beide, net als ze in beide lijsten staat.
      prisma.uitleenReservation.count({ where: { status: 'REQUESTED', ...reservationKindWhere('material') } }),
      prisma.uitleenReservation.count({ where: { status: 'REQUESTED', ...reservationKindWhere('flesserke') } }),
      prisma.uitleenTransportBooking.findMany({
        where: { status: 'REQUESTED' },
        select: { id: true, tripGroupId: true },
      }),
      prisma.uitleenReservation.count({ where: { owner: 'LOGISTIEK', status: 'PICKED_UP', returnDate: { lt: today } } }),
      prisma.uitleenTransportBooking.count({
        where: { status: 'APPROVED', driverId: null, endAt: { gte: now }, vehicle: { needsDriver: true } },
      }),
      prisma.uitleenReservation.count({
        where: {
          owner: 'LOGISTIEK',
          requesterType: 'EXTERN',
          status: { in: ['APPROVED', 'PICKED_UP', 'RETURNED'] },
          totalPriceCents: { gt: 0 },
          ...unpaid,
        },
      }),
      prisma.uitleenTransportBooking.count({
        where: { requesterType: 'EXTERN', status: { in: ['APPROVED', 'COMPLETED'] }, priceCents: { gt: 0 }, ...unpaid },
      }),
      prisma.uitleenReservation.count({
        where: { owner: 'LOGISTIEK', requesterType: 'EXTERN', status: 'RETURNED', totalDepositCents: { gt: 0 }, depositReturnedAt: null },
      }),
    ]);
  // Heen en terug zijn twee ritten maar één aanvraag.
  const decideTrips = new Set(tripRequests.map((trip) => trip.tripGroupId ?? trip.id)).size;
  return { decideMaterial, decideFlesserke, decideTrips, overdue, noDriver, unpaid: unpaidReservations + unpaidTrips, deposits };
}

/**
 * Afhalingen, terugbrengmomenten en ritten in een periode, voor de daglijst.
 *
 * De post (`group`), het evenement en het voertuig horen er expliciet bij: een
 * kalenderregel met enkel de naam van de aanvrager zegt het team te weinig om
 * zonder doorklikken te weten waarover het gaat.
 */
export async function adminAgenda(from: Date, to: Date) {
  const agendaReservationInclude = {
    lines: true,
    // Voor de kalender moet zichtbaar zijn of het om materiaal, flesserke of
    // allebei gaat (F3); dat blijkt enkel uit welke lijnen er zijn.
    // Wat meegaat (M26); een aanvraag met enkel geweigerde lijnen staat hier
    // niet als afhaling, want ze is dan afgewezen.
    flesserkeLines: { where: HOLDING_FLESSERKE_LINE, select: { id: true, quantity: true, itemName: true } },
    user: { select: { name: true } },
    group: { select: { nameNl: true } },
  } satisfies Prisma.UitleenReservationInclude;

  const [pickups, returns, vanBookings] = await Promise.all([
    prisma.uitleenReservation.findMany({
      where: { owner: 'LOGISTIEK', status: { in: ['APPROVED', 'PICKED_UP'] }, pickupDate: { gte: from, lte: to } },
      include: agendaReservationInclude,
      orderBy: { pickupDate: 'asc' },
    }),
    prisma.uitleenReservation.findMany({
      where: { owner: 'LOGISTIEK', status: { in: ['APPROVED', 'PICKED_UP'] }, returnDate: { gte: from, lte: to } },
      include: agendaReservationInclude,
      orderBy: { returnDate: 'asc' },
    }),
    prisma.uitleenTransportBooking.findMany({
      where: { status: 'APPROVED', startAt: { gte: from, lte: new Date(to.getTime() + 24 * 60 * 60 * 1000) } },
      include: {
        user: { select: { name: true } },
        // Het id en het icoon: het rondje van de chauffeur draagt overal dezelfde
        // kleur als in de planning, en het voertuig hetzelfde icoon.
        driver: { select: { id: true, name: true } },
        vehicle: { select: { nameNl: true, code: true, icon: true } },
        group: { select: { nameNl: true } },
      },
      orderBy: { startAt: 'asc' },
    }),
  ]);
  return { pickups, returns, vanBookings };
}

/**
 * Het weekoverzicht van `/beheer/kalender` (M19, M22): elke aanvraag die de week
 * raakt, de evenementen van die week, en de krapte per item.
 *
 * `monday` en `sunday` zijn date-only (UTC-middernacht), zoals `startOfWeek` ze
 * geeft. Afgewezen en geannuleerde aanvragen staan er niet in; teruggebrachte
 * wel, zodat een voorbije week niet leeg oogt, maar die tellen niet meer mee in
 * de krapte.
 */
export async function weekOverview(monday: Date, sunday: Date) {
  const select = {
    id: true,
    status: true,
    eventId: true,
    eventName: true,
    pickupDate: true,
    returnDate: true,
    pickupPart: true,
    returnPart: true,
    requesterType: true,
    requesterName: true,
    createdAt: true,
    group: { select: { nameNl: true } },
    user: { select: { name: true } },
    lines: { select: { itemId: true, itemName: true, quantity: true, lineStatus: true } },
    // Een geweigerde lijn (M26) vraagt niets van de voorraad, ook niet op een
    // aanvraag die nog open staat.
    flesserkeLines: {
      where: HOLDING_FLESSERKE_LINE,
      select: { flesserkeItemId: true, itemName: true, quantity: true },
    },
  } satisfies Prisma.UitleenReservationSelect;

  const reservations = await prisma.uitleenReservation.findMany({
    where: {
      owner: 'LOGISTIEK',
      status: { in: ['REQUESTED', 'APPROVED', 'PICKED_UP', 'RETURNED'] },
      pickupDate: { lte: sunday },
      returnDate: { gte: monday },
    },
    select,
    orderBy: [{ pickupDate: 'asc' }, { createdAt: 'asc' }],
  });

  // Een aanvraag die over de rand van de week loopt, kan botsen met iets dat
  // buiten de week valt: de krapte rekent dus over de volledige periode van de
  // aanvragen van deze week, niet enkel over maandag tot zondag.
  const counting = reservations.filter((reservation) =>
    (SHORTAGE_STATUSES as readonly string[]).includes(reservation.status)
  );
  const spanFrom = counting.reduce((min, r) => (r.pickupDate < min ? r.pickupDate : min), monday);
  const spanTo = counting.reduce((max, r) => (r.returnDate > max ? r.returnDate : max), sunday);
  const materialIds = [...new Set(counting.flatMap((r) => r.lines.map((line) => line.itemId)))];
  const flesserkeIds = [...new Set(counting.flatMap((r) => r.flesserkeLines.map((line) => line.flesserkeItemId)))];

  const [pool, items, flesserkeItems, reservedFlesserke, eventsThisWeek] = await Promise.all([
    materialIds.length > 0 && (spanFrom < monday || spanTo > sunday)
      ? prisma.uitleenReservation.findMany({
          where: {
            status: { in: [...SHORTAGE_STATUSES] },
            pickupDate: { lte: spanTo },
            returnDate: { gte: spanFrom },
            lines: { some: { itemId: { in: materialIds } } },
          },
          select,
        })
      : Promise.resolve(counting),
    prisma.uitleenItem.findMany({ where: { id: { in: materialIds } }, select: { id: true, quantity: true } }),
    prisma.uitleenFlesserkeItem.findMany({
      where: { id: { in: flesserkeIds } },
      select: { id: true, quantity: true },
    }),
    flesserkeIds.length > 0 ? flesserkeReserved(prisma) : Promise.resolve(new Map<string, number>()),
    // `eventsInRange` neemt momenten met een open einde; zondag telt helemaal mee.
    eventsInRange(monday, new Date(sunday.getTime() + 24 * 60 * 60 * 1000)),
  ]);

  // Evenementen waar deze week een aanvraag onder hangt, ook als hun eigen
  // datum erbuiten valt (of nog niet ingevuld is): de groep heeft een kop nodig.
  const knownEventIds = new Set(eventsThisWeek.map((event) => event.id));
  const missingEventIds = [
    ...new Set(reservations.map((r) => r.eventId).filter((id): id is string => !!id && !knownEventIds.has(id))),
  ];
  const extraEvents =
    missingEventIds.length > 0
      ? await prisma.uitleenEvent.findMany({
          where: { id: { in: missingEventIds } },
          select: {
            id: true,
            name: true,
            location: true,
            startAt: true,
            startTimeKnown: true,
            endAt: true,
            group: { select: { nameNl: true } },
          },
        })
      : [];

  const shortages = weekShortages(
    { from: monday, to: sunday },
    counting,
    new Map(items.map((item) => [item.id, item.quantity])),
    pool
  );
  const flesserkeShortages = flesserkeWeekShortages(
    counting,
    new Map(flesserkeItems.map((item) => [item.id, item.quantity])),
    reservedFlesserke
  );

  return {
    reservations,
    events: [
      ...eventsThisWeek.map((event) => ({
        id: event.id,
        name: event.name,
        location: event.location,
        startAt: event.startAt,
        startTimeKnown: event.startTimeKnown,
        endAt: event.endAt,
        group: event.group,
      })),
      ...extraEvents,
    ],
    shortages,
    flesserkeShortages,
  };
}

export type WeekOverview = Awaited<ReturnType<typeof weekOverview>>;
export type WeekReservation = WeekOverview['reservations'][number];
