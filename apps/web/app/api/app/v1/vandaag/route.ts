import { needsStudyConfirmation } from "@vtk/auth";
import { prisma } from "@vtk/db";
import { publishedTicketSlug, TICKET_LINK_SELECT } from "@/lib/ticketing/eventPage";
import { pick } from "@vtk/i18n";

import { getCurrentAnnouncement, announcementFits } from "@/lib/announcements";
import { viewerAudienceFilter } from "@/lib/calendar/audience";
import { publicInterestCounts } from "@/lib/calendar/interest";
import { corsPreflight } from "@/lib/cors";
import { getCursusdienstHours } from "@/lib/cursusdienstHours";
import {
  defaultEventImageFor,
  eventCategorySlugs,
  getDefaultEventImages,
} from "@/lib/defaultEventImage";
import { readBarStatus } from "@/lib/elixir/status";
import { getCurrentSession } from "@/lib/session";
import { appAbilities } from "@/lib/app-api/abilities";
import {
  appLocaleFrom,
  type AppCalendarEvent,
  type AppLocale,
  type AppToday,
  type AppTodayTask,
} from "@/lib/app-api/contract";
import { interestedEventIds } from "@/lib/app-api/interest";
import { absoluteMediaUrl, absoluteUrl } from "@/lib/app-api/media";
import { appImageCrop } from "@/lib/app-api/imageCrop";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { serviceStatus } from "@/lib/app-api/serviceStatus";
import { voucherBalance } from "@/lib/app-api/vouchers";
import { organiserName } from "@/lib/calendar/organiser";
import { getViewerPocPolls } from "@/lib/pocPolls/read";
import { eventAsOfNow, eventForMoment, MOMENT_SELECT, nextOccurrenceAt } from "@/lib/calendar/moments";
import { appMoments } from "@/lib/app-api/moments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Het beginscherm van de app: **vandaag**.
 *
 * Bewust niet hetzelfde als `/home`. Die route is de voorpagina van de site in
 * gegevensvorm (aftermovies, career, partners) en blijft staan zolang
 * er toestellen op de vorige versie van de app zitten. Deze route beantwoordt de
 * twee vragen waarmee iemand zijn telefoon bovenhaalt: **wat is er open** en
 * **wat wacht er op mij**.
 *
 * Werkt zonder login; dan blijven de taken en de bonnetjes leeg en houd je de
 * openingsuren en de kalender over. Dat is precies wat een niet-lid eraan heeft.
 */

/** Hoe ver vooruit iets nog "vandaag" is voor de takenlijst. */
const TASK_HORIZON_MS = 24 * 60 * 60 * 1000;

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const locale = appLocaleFrom(url.searchParams.get("locale"));
    const now = new Date();
    const horizon = new Date(now.getTime() + TASK_HORIZON_MS);

    const [settings, session, cursusEntries, barStatus, announcement, abilities] =
      await Promise.all([
        prisma.setting.findMany({
          where: {
            key: {
              in: [
                "home.openingHours.theokot",
                "home.openingHours.cursusdienst",
                "home.openingHours.elixir",
              ],
            },
          },
        }),
        getCurrentSession(),
        getCursusdienstHours(locale === "en" ? "en" : "nl"),
        readBarStatus(now),
        getCurrentAnnouncement(),
        appAbilities(),
      ]);

    const map = new Map(settings.map((setting) => [setting.key, setting.value as unknown]));

    // Dezelfde doelgroepfilter als op de site en als /kalender: geen
    // eerstejaarsevent op het scherm van wie het daar niet zou zien.
    const audiences = await viewerAudienceFilter();
    // Een reeks die al loopt (een loopweek die maandag begon) hoort er op woensdag
    // nog bij zolang er een moment komt, en staat op de plaats van haar
    // eerstvolgende moment, zoals op de homepage van de site.
    const candidates = await prisma.calendarEvent.findMany({
      where: {
        publishedAt: { not: null },
        OR: [{ start: { gte: now } }, { moments: { some: { end: { gte: now } } } }],
        ...audiences,
      },
      orderBy: { start: "asc" },
      take: 10,
      include: {
        group: { select: { slug: true, nameNl: true, nameEn: true } },
        moments: { orderBy: { start: "asc" }, select: MOMENT_SELECT },
        ticketEvents: { select: TICKET_LINK_SELECT },
        categories: {
          select: {
            category: {
              select: { slug: true, nameNl: true, nameEn: true, colour: true, audience: true },
            },
          },
          orderBy: { category: { order: "asc" } },
        },
      },
    });

    const upcoming = candidates
      .sort((a, b) => nextOccurrenceAt(a, now).getTime() - nextOccurrenceAt(b, now).getTime())
      .slice(0, 5);

    // De standaardbanner van het thema, en anders de sitebrede foto uit
    // /admin/home; zie lib/defaultEventImage.ts.
    const defaultEventImages = await getDefaultEventImages();

    const [interested, publicCounts] = await Promise.all([
      interestedEventIds(session?.user.id ?? null, upcoming.map((event) => event.id)),
      // Enkel de tellers die de drempel halen; zelfde regel als op de site.
      publicInterestCounts(upcoming.map((event) => event.id)),
    ]);

    const upcomingEvents: AppCalendarEvent[] = upcoming.map((row) => {
      // De locatie en de affiche van het eerstvolgende moment.
      const event = eventAsOfNow(row, now);
      return {
      id: event.id,
      title: pick(event.titleNl, event.titleEn, locale) ?? event.titleNl,
      start: event.start.toISOString(),
      end: event.end.toISOString(),
      allDay: event.allDay,
      location: event.location,
      imageUrl:
        absoluteMediaUrl(request, event.imageKey) ??
        absoluteUrl(
          request,
          defaultEventImageFor(defaultEventImages, eventCategorySlugs(event.categories)),
        ),
      imageCrop: appImageCrop(row, event),
      groupName: organiserName(event.organiserName, event.group, locale),
      groupSlug: event.group.slug,
      categories: event.categories.map(({ category }) => ({
        slug: category.slug,
        name: pick(category.nameNl, category.nameEn, locale) ?? category.nameNl,
        colour: category.colour,
        audience: category.audience,
      })),
      interested: interested.has(event.id),
      interestedCount: publicCounts.get(event.id) ?? null,
      ticketSlug: publishedTicketSlug(event.ticketEvents),
      moments: appMoments(row.moments, (moment) => {
        const shown = eventForMoment(row, moment);
        return {
          imageUrl:
            absoluteMediaUrl(request, shown.imageKey) ??
            absoluteUrl(
              request,
              defaultEventImageFor(defaultEventImages, eventCategorySlugs(row.categories)),
            ),
          imageCrop: appImageCrop(row, shown),
        };
      }),
      };
    });

    const measured = barStatus && !barStatus.stale ? barStatus.isOpen : null;
    const services = [
      serviceStatus(
        { key: "theokot", service: "theokot", setting: map.get("home.openingHours.theokot") },
        locale,
        now,
      ),
      serviceStatus(
        {
          key: "cursusdienst",
          service: "cursusdienst",
          setting: map.get("home.openingHours.cursusdienst"),
          // `null` betekent hier "we hadden ze moeten hebben en kregen ze niet";
          // de app toont dan "niet beschikbaar" in plaats van een leeg rooster,
          // dat als "altijd gesloten" zou lezen.
          liveEntries: cursusEntries,
        },
        locale,
        now,
      ),
      serviceStatus(
        {
          key: "elixir",
          service: "elixir",
          setting: map.get("home.openingHours.elixir"),
          measuredOpen: measured,
        },
        locale,
        now,
      ),
    ];

    const payload: AppToday = {
      now: now.toISOString(),
      greetingName: session ? session.user.name.split(" ")[0] : null,
      services,
      barStatus: barStatus
        ? {
            isOpen: barStatus.isOpen,
            decibels: barStatus.currentDecibels,
            lastUpdated: new Date(barStatus.lastUpdated).toISOString(),
            stale: barStatus.stale,
          }
        : null,
      tasks: session
        ? await tasksFor(session.user.id, session.user, now, horizon, locale, {
            // Enkel een app die het scherm Peilingen kent, vraagt erom: een
            // oudere versie zou een kaart krijgen die nergens heen leidt.
            polls: url.searchParams.get("peilingen") === "1",
          })
        : [],
      vouchers: session ? await voucherBalance(session.user.id, now) : null,
      upcomingEvents,
      announcement:
        announcement && announcementFits(announcement.scope, "/")
          ? {
              id: announcement.id,
              title: pick(announcement.titleNl, announcement.titleEn, locale),
              body: pick(announcement.bodyNl, announcement.bodyEn, locale),
              ctaLabel: pick(announcement.ctaLabelNl, announcement.ctaLabelEn, locale) ?? null,
              ctaUrl: absoluteUrl(request, announcement.ctaUrl),
            }
          : null,
      canScanTickets: abilities?.scanTickets ?? false,
      canAcceptVouchers: abilities?.acceptVouchers ?? false,
    };

    return appJson(request, payload);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

/**
 * Wat er op deze gebruiker wacht, op volgorde van dringendheid.
 *
 * De sortering gebeurt hier en niet in de app: de server weet welke van deze
 * dingen een deadline heeft en welke kan wachten, en die volgorde op twee
 * plaatsen hebben is er één te veel.
 */
async function tasksFor(
  userId: string,
  user: { onboarded: boolean; isStudent: boolean; studyConfirmedYear: number | null },
  now: Date,
  horizon: Date,
  locale: AppLocale,
  include: { polls: boolean },
): Promise<AppTodayTask[]> {
  const tasks: AppTodayTask[] = [];
  // De teksten van een taak in de taal van de app; tot eind november 2026 kwamen
  // ze altijd in het Nederlands, ook in de Engelse app.
  const en = locale === "en";
  const L = (nl: string, english: string) => (en ? english : nl);
  const dateLocale = en ? "en-GB" : "nl-BE";

  // De twee poorten uit `proxy.ts` staan bovenaan: zolang die openstaan, werkt de
  // helft van de app niet en zegt ze niet waarom.
  if (!user.onboarded) {
    tasks.push({
      kind: "gate",
      title: L("Werk je profiel af", "Complete your profile"),
      detail: L("Zonder dat blijven bestellen en tickets gesloten.", "Until then, ordering and tickets stay closed."),
      path: "/poort?gate=onboarding",
      actionLabel: L("Nu doen", "Do it now"),
      highlight: true,
      at: null,
    });
  } else if (needsStudyConfirmation(user)) {
    tasks.push({
      kind: "gate",
      title: L("Bevestig je studie", "Confirm your studies"),
      detail: L("Elk academiejaar geef je opnieuw op wat je studeert.", "Every academic year you confirm what you study."),
      path: "/poort?gate=studie-bevestigen",
      actionLabel: L("Nu doen", "Do it now"),
      highlight: true,
      at: null,
    });
  }

  const [theokotOrders, openSessions, tickets, shifts, doors, piano, polls] = await Promise.all([
    prisma.theokotOrder.findMany({
      where: {
        userId,
        status: "RESERVED",
        // Helemaal vrijgegeven na de deadline: niets meer om op te halen.
        lines: { some: {} },
        session: { pickupEnd: { gte: now }, pickupStart: { lte: horizon } },
      },
      select: {
        id: true,
        session: { select: { pickupStart: true, pickupEnd: true } },
        lines: {
          select: { quantity: true, sessionItem: { select: { nameNl: true, nameEn: true } } },
          orderBy: { sessionItem: { order: "asc" } },
        },
      },
    }),
    // Een open bestelronde waarvoor je nog niets besteld hebt. Enkel wanneer de
    // deadline nog niet gepasseerd is; daarna is het geen taak meer maar een
    // gemiste kans, en daar hoort geen kaart bij.
    prisma.theokotSession.findMany({
      where: {
        isOpen: true,
        orderOpenAt: { lte: now },
        orderCloseAt: { gt: now },
        orders: { none: { userId, status: { in: ["RESERVED", "PICKED_UP"] } } },
      },
      orderBy: { date: "asc" },
      take: 1,
      select: { id: true, date: true, orderCloseAt: true },
    }),
    prisma.ticket.findMany({
      where: {
        status: "VALID",
        checkedInAt: null,
        // Wat je kocht en niet overdroeg, en wat je overgedragen kreeg.
        OR: [{ holderUserId: userId }, { holderUserId: null, orderItem: { order: { buyerUserId: userId } } }],
        event: { startsAt: { gte: new Date(now.getTime() - 6 * 60 * 60 * 1000), lte: horizon } },
      },
      select: {
        id: true,
        event: { select: { id: true, titleNl: true, titleEn: true, startsAt: true, location: true } },
      },
    }),
    prisma.shiftParticipant.findMany({
      where: { userId, shift: { endTime: { gte: now }, startTime: { lte: horizon } } },
      select: {
        shift: { select: { id: true, name: true, location: true, startTime: true } },
      },
      orderBy: { shift: { startTime: "asc" } },
    }),
    // De deur waar je vandaag staat. Enkel een expliciete `SCANNER`-toekenning,
    // dus wie via de uitnodigings-QR of het scannerspaneel toegevoegd werd: een
    // praesidiumlid kan door de standaardregel bijna elk event scannen, en die
    // kreeg anders elke avond een kaart voor een deur waar hij niet staat.
    prisma.ticketEventUserGrant.findMany({
      where: {
        userId,
        role: "SCANNER",
        event: {
          endsAt: { gte: now },
          startsAt: { lte: horizon },
          archivedAt: null,
          status: { notIn: ["DRAFT", "CANCELLED", "ARCHIVED"] },
        },
      },
      select: {
        event: { select: { id: true, titleNl: true, titleEn: true, startsAt: true, location: true } },
      },
      orderBy: { event: { startsAt: "asc" } },
    }),
    prisma.pianoReservation.findMany({
      where: { userId, startsAt: { gte: now, lte: horizon } },
      orderBy: { startsAt: "asc" },
      take: 1,
      select: { startsAt: true },
    }),
    // De peilingen van je RiVers waarop je nog niet antwoordde, zoals de gele
    // strook op de site. Een fout hier mag het beginscherm niet meenemen.
    include.polls ? getViewerPocPolls(userId).catch(() => []) : Promise.resolve([]),
  ]);

  const timeFormat = new Intl.DateTimeFormat(dateLocale, {
    timeZone: "Europe/Brussels",
    hour: "2-digit",
    minute: "2-digit",
  });
  const dayFormat = new Intl.DateTimeFormat(dateLocale, {
    timeZone: "Europe/Brussels",
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  // De dag in Brussel als sleutel, om "vandaag" en "morgen" te herkennen.
  const dayKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Brussels",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const weekdayFormat = new Intl.DateTimeFormat(dateLocale, { timeZone: "Europe/Brussels", weekday: "long" });
  const todayKey = dayKey.format(now);
  const tomorrowKey = dayKey.format(new Date(now.getTime() + 24 * 60 * 60 * 1000));

  for (const order of theokotOrders) {
    const { pickupStart, pickupEnd } = order.session;
    const ready = pickupStart <= now;
    const what = order.lines
      .map((line) => {
        const name = (en && line.sessionItem.nameEn) || line.sessionItem.nameNl;
        return line.quantity > 1 ? `${line.quantity}x ${name}` : name;
      })
      .join(", ");
    // "Af te halen tot 16:00" klopt enkel als het afhalen al bezig is. Een broodje
    // voor morgen zegt wanneer, anders lijkt het alsof je vandaag te laat bent.
    const pickupKey = dayKey.format(pickupStart);
    const slot = L(
      `${timeFormat.format(pickupStart)} tot ${timeFormat.format(pickupEnd)}`,
      `${timeFormat.format(pickupStart)} to ${timeFormat.format(pickupEnd)}`,
    );
    // De titel zegt voor wanneer, de regel eronder wat en hoe laat. "Je broodje
    // is besteld" zei niets wat je niet al wist.
    const day =
      pickupKey === todayKey
        ? L("vandaag", "today")
        : pickupKey === tomorrowKey
          ? L("morgen", "tomorrow")
          : weekdayFormat.format(pickupStart);
    tasks.push({
      kind: "theokot-pickup",
      title: ready ? L("Je broodje ligt klaar", "Your sandwich is ready") : L(`Je broodje voor ${day}`, `Your sandwich for ${day}`),
      detail: ready
        ? L(`${what}, af te halen tot ${timeFormat.format(pickupEnd)}`, `${what}, pick up until ${timeFormat.format(pickupEnd)}`)
        : L(`${what}, af te halen van ${slot}`, `${what}, pick up from ${slot}`),
      path: "/broodjes",
      // Geen knop: er is geen code. Aan de balie scant men je studentenkaart.
      actionLabel: null,
      highlight: ready,
      at: order.session.pickupStart.toISOString(),
    });
  }

  for (const shift of shifts) {
    tasks.push({
      kind: "shift",
      title: shift.shift.name,
      detail: `${timeFormat.format(shift.shift.startTime)}, ${shift.shift.location}`,
      path: "/shiften",
      actionLabel: null,
      highlight: shift.shift.startTime <= new Date(now.getTime() + 2 * 60 * 60 * 1000),
      at: shift.shift.startTime.toISOString(),
    });
  }

  for (const door of doors) {
    tasks.push({
      kind: "scan",
      title: L(`Aan de deur: ${door.event.titleNl}`, `At the door: ${door.event.titleEn || door.event.titleNl}`),
      detail: door.event.location
        ? `${timeFormat.format(door.event.startsAt)}, ${door.event.location}`
        : timeFormat.format(door.event.startsAt),
      path: `/scan/${door.event.id}`,
      actionLabel: L("Scannen", "Scan"),
      highlight: door.event.startsAt <= new Date(now.getTime() + 2 * 60 * 60 * 1000),
      at: door.event.startsAt.toISOString(),
    });
  }

  // Eén kaart per evenement, ook wie er meerdere tickets voor heeft (december 2026):
  // ze openen allemaal hetzelfde scherm, en daar veeg je door de tickets van de bestelling.
  const ticketCount = new Map<string, number>();
  for (const ticket of tickets) ticketCount.set(ticket.event.id, (ticketCount.get(ticket.event.id) ?? 0) + 1);
  for (const ticket of tickets) {
    const count = ticketCount.get(ticket.event.id);
    if (count === undefined) continue;
    ticketCount.delete(ticket.event.id);
    const when = ticket.event.location
      ? `${timeFormat.format(ticket.event.startsAt)}, ${ticket.event.location}`
      : timeFormat.format(ticket.event.startsAt);
    tasks.push({
      kind: "ticket",
      title: (en && ticket.event.titleEn) || ticket.event.titleNl,
      detail: count > 1 ? `${when}, ${L(`${count} tickets`, `${count} tickets`)}` : when,
      path: "/tickets?tab=mijne",
      actionLabel: L("Toon ticket", "Show ticket"),
      highlight: false,
      at: ticket.event.startsAt.toISOString(),
    });
  }

  for (const session of openSessions) {
    tasks.push({
      kind: "theokot-order",
      title: L(`Broodjes voor ${dayFormat.format(session.date)}`, `Sandwiches for ${dayFormat.format(session.date)}`),
      detail: L(
        `Bestellen kan tot ${timeFormat.format(session.orderCloseAt)}`,
        `Order until ${timeFormat.format(session.orderCloseAt)}`,
      ),
      path: "/broodjes",
      actionLabel: L("Bestellen", "Order"),
      highlight: false,
      at: session.orderCloseAt.toISOString(),
    });
  }

  for (const reservation of piano) {
    tasks.push({
      kind: "piano",
      title: L("Piano gereserveerd", "Piano booked"),
      detail: timeFormat.format(reservation.startsAt),
      path: "/piano",
      actionLabel: null,
      highlight: false,
      at: reservation.startsAt.toISOString(),
    });
  }

  for (const poll of polls) {
    if (poll.answered) continue;
    const closesAt = new Date(poll.closesAt);
    tasks.push({
      kind: "poll",
      title: poll.pocId
        ? L("Je RiVers vragen je mening", "Your course reps want your opinion")
        : L("VTK Onderwijs vraagt je mening", "VTK Education wants your opinion"),
      detail: L(
        `${poll.titleNl}, open tot ${dayFormat.format(closesAt)}`,
        `${poll.titleEn || poll.titleNl}, open until ${dayFormat.format(closesAt)}`,
      ),
      path: "/peilingen",
      actionLabel: L("Antwoorden", "Answer"),
      // De laatste dag: dan is het dringend genoeg voor de gele rail.
      highlight: closesAt.getTime() - now.getTime() < TASK_HORIZON_MS,
      at: closesAt.toISOString(),
    });
  }

  // Uitgelicht eerst, daarna op tijd. Een taak zonder tijd (een poort) hoort
  // bovenaan te blijven en niet achteraan te belanden.
  return tasks.sort((a, b) => {
    if (a.highlight !== b.highlight) return a.highlight ? -1 : 1;
    if (a.at === null) return -1;
    if (b.at === null) return 1;
    return a.at.localeCompare(b.at);
  });
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
