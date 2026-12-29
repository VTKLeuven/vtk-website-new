import "server-only";

import { prisma } from "@vtk/db";
import { hasPermission, type SessionPayload } from "@vtk/auth";
import type { Prisma } from "@prisma/client";
import { brusselsYMD, ymdKey } from "@/lib/brussels";
import type {
  AppAdminSection,
  AppLocale,
  AppLogisticsAdmin,
  AppLogisticsEntry,
  AppLogisticsShortcut,
  AppLogisticsTask,
} from "./contract";
import { LOGISTICS_NAV } from "./logisticsNav";
import { logistiekUrl } from "./transport";

/**
 * Het beheer van de uitleendienst in de app (Meer › Beheer Logistiek).
 *
 * Zoals bij het beheer van vtk.be: het overzicht en de lijst van onderdelen zijn
 * native, een onderdeel zelf opent als de pagina van logistiek.vtk.be in een
 * WebView.
 *
 * apps/web kan de code van apps/logistiek niet importeren (twee Next-apps met elk
 * hun `@/`), dus de tellingen en de agenda staan hier opnieuw, zoals bij de
 * transportplanning (`transport.ts`). **Houd ze gelijk** met
 * `lib/uitleen-server/overzicht.ts` en `app/beheer/page.tsx` daar: een ander
 * getal op de telefoon dan op het scherm ernaast is erger dan geen getal.
 */

/** Dezelfde regel als `canManage` in apps/logistiek/lib/session.ts. */
export function canManageLogistics(session: SessionPayload): boolean {
  return hasPermission(session, "logistiek.manage");
}

export async function logisticsAdmin(session: SessionPayload, locale: AppLocale, now = new Date()): Promise<AppLogisticsAdmin> {
  const nl = locale === "nl";
  const site = logistiekUrl();
  const absolute = (path: string) => `${site}${path}`;
  // De dag in Brussel als date-only, zoals `todayDateOnly` in logistiek.
  const today = new Date(`${ymdKey(brusselsYMD(now))}T00:00:00.000Z`);

  const [work, agenda, expiring] = await Promise.all([
    workCounts(now),
    todaysAgenda(today),
    expiringCount(now),
  ]);

  const requests = (kind: "pickup" | "return", list: typeof agenda.pickups): AppLogisticsEntry[] =>
    list.map((reservation) => ({
      key: `${kind}-${reservation.id}`,
      kind,
      title: reservation.eventName,
      who: reservation.group?.nameNl ?? reservation.user.name,
      detail: agendaDetail(reservation),
      url: absolute(requestPath(reservation)),
    }));

  const rides: AppLogisticsEntry[] = agenda.vanBookings.map((booking) => ({
    key: `ride-${booking.id}`,
    kind: "ride",
    title: booking.purpose.split("\n")[0],
    who: booking.group?.nameNl ?? booking.user.name,
    detail: `${booking.vehicle.nameNl} · ${nl ? "chauffeur" : "driver"}: ${booking.driver?.name ?? (nl ? "nog te kiezen" : "not chosen yet")}`,
    url: absolute(`/beheer/vervoer?rit=${booking.id}`),
  }));

  const shortcuts: AppLogisticsShortcut[] = [
    { key: "scan", label: nl ? "Flesserke scannen" : "Scan drinks", url: absolute("/beheer/flesserke/scannen") },
    { key: "logikot", label: "Logikot", url: absolute("/beheer/logikot") },
    { key: "planning", label: nl ? "Transportplanning" : "Transport planning", url: absolute("/beheer/vervoer/week") },
    { key: "calendar", label: nl ? "Kalender" : "Calendar", url: absolute("/beheer/kalender") },
  ];

  return {
    adminUrl: absolute("/beheer"),
    shortcuts,
    tasks: tasks(work, expiring, nl, absolute),
    todayLabel: new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
      timeZone: "UTC",
      weekday: "short",
      day: "numeric",
      month: "long",
    }).format(today),
    today: [...requests("pickup", agenda.pickups), ...requests("return", agenda.returns), ...rides],
    sections: logisticsSections(session, locale, site),
  };
}

/** De zijbalk als lijst voor de app, met absolute adressen. */
export function logisticsSections(session: SessionPayload, locale: AppLocale, site: string): AppAdminSection[] {
  return LOGISTICS_NAV.filter((group) => !group.permission || hasPermission(session, group.permission)).map((group) => ({
    key: group.key,
    label: group.label?.[locale] ?? null,
    icon: null,
    links: group.links.map((link) => ({
      key: link.key,
      label: link[locale],
      url: `${site}${link.href}`,
      external: false,
    })),
  }));
}

// ---------------------------------------------------------------------------
// Dezelfde regels als `adminWorkCounts`, `adminAgenda` en
// `flesserkeExpiringCount` in apps/logistiek/lib/uitleen-server
// ---------------------------------------------------------------------------

/** Een geweigerde flesserke-lijn houdt niets vast en gaat niet mee (M26). */
const HOLDING_FLESSERKE_LINE = { lineStatus: { not: "REJECTED" as const } };

async function workCounts(now: Date) {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const unpaid = { paidOfflineAt: null, payments: { none: { status: "SUCCEEDED" as const } } };
  const [decideMaterial, decideFlesserke, tripRequests, overdue, noDriver, unpaidReservations, unpaidTrips, deposits] =
    await Promise.all([
      // Een gemengde aanvraag telt in beide lijsten; een zonder lijnen bij materiaal.
      prisma.uitleenReservation.count({
        where: { owner: "LOGISTIEK", status: "REQUESTED", OR: [{ lines: { some: {} } }, { flesserkeLines: { none: {} } }] },
      }),
      prisma.uitleenReservation.count({ where: { owner: "LOGISTIEK", status: "REQUESTED", flesserkeLines: { some: {} } } }),
      prisma.uitleenTransportBooking.findMany({
        where: { status: "REQUESTED" },
        select: { id: true, tripGroupId: true },
      }),
      prisma.uitleenReservation.count({ where: { owner: "LOGISTIEK", status: "PICKED_UP", returnDate: { lt: today } } }),
      prisma.uitleenTransportBooking.count({
        where: { status: "APPROVED", driverId: null, endAt: { gte: now }, vehicle: { needsDriver: true } },
      }),
      // Enkel externen betalen en krijgen een waarborg terug.
      prisma.uitleenReservation.count({
        where: {
          owner: "LOGISTIEK",
          requesterType: "EXTERN",
          status: { in: ["APPROVED", "PICKED_UP", "RETURNED"] },
          totalPriceCents: { gt: 0 },
          ...unpaid,
        },
      }),
      prisma.uitleenTransportBooking.count({
        where: { requesterType: "EXTERN", status: { in: ["APPROVED", "COMPLETED"] }, priceCents: { gt: 0 }, ...unpaid },
      }),
      prisma.uitleenReservation.count({
        where: { owner: "LOGISTIEK", requesterType: "EXTERN", status: "RETURNED", totalDepositCents: { gt: 0 }, depositReturnedAt: null },
      }),
    ]);
  // Heen en terug zijn twee ritten maar één aanvraag.
  const decideTrips = new Set(tripRequests.map((trip) => trip.tripGroupId ?? trip.id)).size;
  return { decideMaterial, decideFlesserke, decideTrips, overdue, noDriver, unpaid: unpaidReservations + unpaidTrips, deposits };
}

/** "Vervalt binnenkort": binnen een kalendermaand, of al vervallen (`expiryLimit` in logistiek). */
function expiringCount(now: Date) {
  const limit = new Date(now.getTime());
  const day = limit.getUTCDate();
  limit.setUTCDate(1);
  limit.setUTCMonth(limit.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(limit.getUTCFullYear(), limit.getUTCMonth() + 1, 0)).getUTCDate();
  limit.setUTCDate(Math.min(day, lastDay));
  return prisma.uitleenFlesserkeItem.count({
    where: { active: true, quantity: { gt: 0 }, expiryDate: { not: null, lte: limit } },
  });
}

async function todaysAgenda(today: Date) {
  const include = {
    lines: true,
    flesserkeLines: { where: HOLDING_FLESSERKE_LINE, select: { quantity: true, itemName: true } },
    depotLines: { select: { id: true } },
    user: { select: { name: true } },
    group: { select: { nameNl: true } },
  } satisfies Prisma.UitleenReservationInclude;

  const [pickups, returns, vanBookings] = await Promise.all([
    prisma.uitleenReservation.findMany({
      where: { owner: "LOGISTIEK", status: { in: ["APPROVED", "PICKED_UP"] }, pickupDate: today },
      include,
      orderBy: { createdAt: "asc" },
    }),
    prisma.uitleenReservation.findMany({
      where: { owner: "LOGISTIEK", status: { in: ["APPROVED", "PICKED_UP"] }, returnDate: today },
      include,
      orderBy: { createdAt: "asc" },
    }),
    prisma.uitleenTransportBooking.findMany({
      where: {
        status: "APPROVED",
        startAt: { gte: today, lte: new Date(today.getTime() + 24 * 60 * 60 * 1000) },
      },
      include: {
        user: { select: { name: true } },
        driver: { select: { name: true } },
        vehicle: { select: { nameNl: true } },
        group: { select: { nameNl: true } },
      },
      orderBy: { startAt: "asc" },
    }),
  ]);
  return { pickups, returns, vanBookings };
}

/** Wat er meegaat of terugkomt, zonder geweigerde lijnen. */
function agendaDetail(reservation: {
  lines: Array<{ quantity: number; itemName: string; lineStatus: string }>;
  flesserkeLines: Array<{ quantity: number; itemName: string }>;
}): string {
  return [...reservation.lines.filter((line) => line.lineStatus !== "REJECTED"), ...reservation.flesserkeLines]
    .map((line) => `${line.quantity}× ${line.itemName}`)
    .join(", ");
}

/** De detailpagina in het beheer: enkel flesserke heeft een eigen (`lib/request-href.ts` daar). */
function requestPath(reservation: {
  id: string;
  lines: unknown[];
  flesserkeLines: unknown[];
  depotLines: unknown[];
}): string {
  const flesserkeOnly =
    reservation.flesserkeLines.length > 0 && reservation.lines.length === 0 && reservation.depotLines.length === 0;
  return `${flesserkeOnly ? "/beheer/flesserke/aanvragen" : "/beheer/aanvragen"}/${reservation.id}`;
}

/** De takenlijst van het overzicht; de flesserke-regel enkel wanneer er iets vervalt. */
function tasks(
  work: Awaited<ReturnType<typeof workCounts>>,
  expiring: number,
  nl: boolean,
  absolute: (path: string) => string,
): AppLogisticsTask[] {
  const task = (
    key: string,
    count: number,
    path: string,
    urgent: boolean,
    label: [string, string],
    hint: [string, string],
  ): AppLogisticsTask => ({
    key,
    count,
    url: absolute(path),
    urgent,
    label: label[nl ? 0 : 1],
    hint: hint[nl ? 0 : 1],
  });

  return [
    task("decideMaterial", work.decideMaterial, "/beheer/aanvragen", true,
      ["Materiaalaanvragen te beslissen", "Material requests to decide"],
      ["Materiaal dat op een ja of nee wacht.", "Material waiting for a yes or no."]),
    task("decideFlesserke", work.decideFlesserke, "/beheer/flesserke/aanvragen", true,
      ["Flesserke-aanvragen te beslissen", "Flesserke requests to decide"],
      ["Drank en verbruiksgoederen die op een ja of nee wachten.", "Drinks and consumables waiting for a yes or no."]),
    task("decideTrips", work.decideTrips, "/beheer/vervoer", true,
      ["Ritaanvragen te beslissen", "Ride requests to decide"],
      ["Heen en terug tellen als één aanvraag.", "There and back count as one request."]),
    task("overdue", work.overdue, "/beheer/aanvragen", true,
      ["Te laat terug", "Overdue returns"],
      ["Afgehaald materiaal waarvan de terugbrengdag voorbij is.", "Picked-up material past its return date."]),
    task("noDriver", work.noDriver, "/beheer/vervoer", true,
      ["Ritten zonder chauffeur", "Rides without a driver"],
      ["Goedgekeurd, nog niet gereden, en Logistiek rijdt het voertuig.", "Approved, not yet driven, and Logistics drives the vehicle."]),
    task("unpaid", work.unpaid, "/beheer/aanvragen", false,
      ["Nog niet betaald", "Not yet paid"],
      ["Goedgekeurde aanvragen en ritten van externen zonder betaling.", "Approved external requests and rides without payment."]),
    task("deposits", work.deposits, "/beheer/aanvragen", false,
      ["Waarborg terug te geven", "Deposits to return"],
      ["Teruggebracht door een externe, waarborg nog niet terug.", "Returned by an external, deposit not yet given back."]),
    ...(expiring > 0
      ? [
          task("expiring", expiring, "/beheer/flesserke?vervalt=maand", false,
            ["Flesserke dat binnen een maand vervalt", "Flesserke expiring within a month"],
            ["Of zijn al vervallen. Opent de lijst met enkel die producten.", "Or already expired. Opens the list with just those products."]),
        ]
      : []),
  ];
}
