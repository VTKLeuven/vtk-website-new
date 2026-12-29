import 'server-only';

import { prisma } from '@vtk/db';
import { sendMail } from '@vtk/mail';
import {
  reservationDecisionMail,
  reservationRequestSummary,
  teamDigestMail,
  tripCancelledDriverMail,
  tripDecisionMail,
  tripHandoverMail,
  tripRequestSummary,
  type TripMailFacts,
  type UitleenDigestEntry,
  type UitleenMailEvent,
} from '@vtk/mail/logistiek';
import {
  NOTIFY_KINDS,
  formatDateOnly,
  formatDateTime,
  parseNotifyEmails,
  requesterLabel,
  tripEventName,
  tripTitle,
  type NotifyKind,
  type TripHandoverOutcome,
} from './uitleen';
import {
  getLogistiekSettings,
  groupLeads,
  groupMailAddress,
  teamEditsForTransport,
} from './uitleen-server';
import type { LogistiekLocale } from './i18n-shared';
import { logistiekBaseUrl } from './payments';
import { memberFlesserkeLines } from './flesserke-decision';
import { beheerRequestHref } from './request-href';
import {
  MAIL_KINDS,
  digestPlan,
  instantRecipients,
  listRecipients,
  sendDigestPlans,
  type MailKind,
  type NotifyEvent,
  type PendingNotice,
  type TeamRecipient,
} from './uitleen-notify';
import { OWNER_COPY, type Owner } from './owner';
import { teamRecipients, theokotRecipients } from './uitleen-server/meldingen';

/**
 * Mails naar de aanvrager wanneer Logistiek iets aan zijn aanvraag doet.
 *
 * Waarom dit bestaat: het beheer kan sinds fase 3 en 5 beslissingen terugdraaien,
 * uren verschuiven en de inhoud van een aanvraag aanpassen. Zonder mail merkt de
 * aanvrager dat pas wanneer hij toevallig opnieuw inlogt, en dat is meestal bij
 * het afhalen. Te laat dus.
 *
 * Drie regels die hier bewust ingebakken zitten:
 *
 * 1. **Versturen mag de actie nooit doen falen.** Een mailserver die er even niet
 *    is, mag geen goedkeuring terugdraaien. Elke functie hier vangt dus zelf en
 *    logt; de aanroeper krijgt geen fout.
 * 2. **Roep ze aan ná de transactie**, niet erin. Anders vertrekt er een mail
 *    over een wijziging die door een rollback nooit gebeurd is.
 * 3. **Niet elke statusstap mailt.** Goedgekeurd, afgewezen, gewijzigd en
 *    teruggedraaid; niet "afgehaald" of "betaald". Wie voor elke klik een mail
 *    krijgt, leest ze geen van alle nog.
 *
 * De teksten zelf staan in `@vtk/mail/logistiek`, als pure functies: daar roept
 * ook de voorvertoning op /admin/it/flows ze aan. Dit bestand haalt op, zet data
 * om naar tekst en verstuurt.
 */

export type { UitleenMailEvent };

type Recipient = { to: string; cc: string[] | undefined; name: string; locale: LogistiekLocale };

/**
 * Naar welk adres. Dezelfde regel als de hoofdsite (`preferredEmail`): wie een
 * persoonlijk adres als voorkeur zette, leest zijn universiteitsmail niet.
 */
function recipientOf(
  user: { name: string; email: string; personalEmail: string | null; emailPreference: string; locale: string },
  notifyEmail: string | null
): Recipient {
  const to =
    user.emailPreference === 'PERSONAL' && user.personalEmail ? user.personalEmail : user.email;
  // Het veld kan meerdere adressen dragen, gescheiden door een komma.
  const cc = (parseNotifyEmails(notifyEmail ?? '') ?? []).filter(
    // Een cc naar hetzelfde adres levert de aanvrager twee keer dezelfde mail.
    (address) => address.toLowerCase() !== to.toLowerCase()
  );
  return {
    to,
    cc: cc.length > 0 ? cc : undefined,
    name: user.name,
    locale: user.locale === 'EN' ? 'en' : 'nl',
  };
}

/**
 * Versturen, en zeggen of het gelukt is.
 *
 * De meeste aanroepers doen met dat antwoord niets: hun mail is een gevolg van
 * een beslissing die al genomen is, en die opnieuw proberen zou de aanvrager een
 * tweede keer hetzelfde vertellen. De gebundelde teammelding wél: daar is de
 * aanvraag zelf de wachtrij, en ze mag pas afgevinkt worden wanneer het bericht
 * echt vertrokken is (zie `sendTeamDigests`).
 *
 * `sendMail` geeft `false` bij een mislukking en gooit niet; een server zonder
 * SMTP logt het bericht en telt als geslaagd, want daar valt niets te herhalen.
 */
async function deliver(
  recipient: Recipient,
  subject: string,
  text: string,
  owner: Owner = 'LOGISTIEK'
): Promise<boolean> {
  try {
    return await sendMail({
      to: recipient.to,
      cc: recipient.cc,
      subject,
      text,
      from:
        owner === 'THEOKOT'
          ? `Theokot VTK <${OWNER_COPY.THEOKOT.mail}>`
          : process.env.LOGISTIEK_MAIL_FROM || 'Logistiek VTK <logistiek@vtk.be>',
    });
  } catch (err) {
    // sendMail vangt zelf al; dit is de vangnetlaag voor alles ervoor.
    console.error('[uitleen-mail] versturen mislukt:', err);
    return false;
  }
}

export type NotifyOptions = {
  /** Wie de actie uitvoerde. Is dit dezelfde persoon als de aanvrager, dan vertrekt er geen mail. */
  actorId?: string;
};

export function shouldNotifyReservation(
  reservation: { userId: string },
  options?: NotifyOptions
): boolean {
  if (options?.actorId && options.actorId === reservation.userId) return false;
  return true;
}

export function shouldNotifyTransport(
  booking: { plannedByTeam: boolean; userId: string },
  options?: NotifyOptions
): boolean {
  if (booking.plannedByTeam) return false;
  if (options?.actorId && options.actorId === booking.userId) return false;
  return true;
}

/**
 * Mail over een materiaal- of flesserke-aanvraag.
 *
 * `note` is de toelichting die ook in de historiek staat. Faalt het ophalen of
 * versturen, dan blijft het bij een logregel.
 */
export async function notifyReservation(
  reservationId: string,
  event: UitleenMailEvent,
  note?: string | null,
  options?: NotifyOptions
): Promise<void> {
  try {
    const reservation = await prisma.uitleenReservation.findUnique({
      where: { id: reservationId },
      select: {
        userId: true,
        owner: true,
        eventName: true,
        pickupDate: true,
        returnDate: true,
        adminNote: true,
        notifyEmail: true,
        user: {
          select: {
            name: true,
            email: true,
            personalEmail: true,
            emailPreference: true,
            locale: true,
          },
        },
        lines: {
          select: {
            itemName: true,
            quantity: true,
            requestedQuantity: true,
            note: true,
            adminNote: true,
            lineStatus: true,
          },
        },
        flesserkeLines: {
          orderBy: { itemName: 'asc' },
          select: { itemName: true, quantity: true, requestedQuantity: true, adminNote: true, lineStatus: true },
        },
        status: true,
        depotLines: {
          select: {
            itemName: true,
            quantity: true,
            requestedQuantity: true,
            note: true,
            adminNote: true,
            lineStatus: true,
          },
        },
      },
    });
    if (!reservation) return;
    // Het flesserke zoals het lid het ziet (M26): zolang de aanvraag open staat
    // wat het vroeg, zonder de lijnen die het team al afvinkte of weigerde. Zo
    // verraadt ook een mail "aangepast" niets van een beslissing die nog niet
    // bevestigd is.
    const flesserke = memberFlesserkeLines(reservation.status, reservation.flesserkeLines);
    if (!shouldNotifyReservation(reservation, options)) return;

    const recipient = recipientOf(reservation.user, reservation.notifyEmail);
    // Bij een afwijzing is de nota van het team de reden; die hoort in de mail,
    // anders is "afgewezen" alles wat de aanvrager weet.
    const reason = event === 'REJECTED' ? note ?? reservation.adminNote : note;
    const mail = reservationDecisionMail({
      team: reservation.owner === 'THEOKOT' ? 'theokot' : 'logistiek',
      locale: recipient.locale,
      recipientName: recipient.name,
      event,
      requestName: reservation.eventName,
      pickupDate: formatDateOnly(reservation.pickupDate, recipient.locale),
      returnDate: formatDateOnly(reservation.returnDate, recipient.locale),
      // Depotlijnen (D14) in dezelfde lijst, met de plank erbij: zo blijft het
      // dezelfde mail en ziet het lid toch wat van de provincie komt.
      lines: [
        ...reservation.lines,
        ...reservation.depotLines.map((line) => ({
          ...line,
          itemName: `${line.itemName} (${recipient.locale === 'en' ? 'province depot' : 'depot provincie'})`,
        })),
      ].map((line) => ({
        quantity: line.quantity,
        requestedQuantity: line.requestedQuantity,
        name: line.itemName,
        note: line.note,
        adminNote: line.adminNote,
        refused: line.lineStatus === 'REJECTED',
      })),
      flesserkeLines: [
        ...flesserke.granted.map((line) => ({
          quantity: line.shown,
          requestedQuantity: flesserke.decided ? line.requestedQuantity : null,
          name: line.itemName,
          adminNote: flesserke.decided ? line.adminNote : null,
        })),
        ...flesserke.refused.map((line) => ({
          quantity: line.shown,
          name: line.itemName,
          adminNote: line.adminNote,
          refused: true,
        })),
      ],
      detail: reason,
      // Bij een goedkeuring is `note` de betaalzin; de nota die het team bij het
      // goedkeuren voor het lid schreef, staat op de aanvraag zelf (B3).
      teamNote: event === 'APPROVED' ? reservation.adminNote : null,
      baseUrl: logistiekBaseUrl(),
    });
    await deliver(recipient, mail.subject, mail.text, reservation.owner);
  } catch (err) {
    console.error('[uitleen-mail] reservatiemail mislukt:', err);
  }
}

/**
 * Mail over een rit. Neemt een lijst id's omdat een heen- en terugrit samen
 * beslist worden (V12): dat is één mail met beide ritten, geen twee mails vlak
 * na elkaar over dezelfde aanvraag.
 */
export async function notifyTransport(
  bookingIds: string[],
  event: UitleenMailEvent,
  note?: string | null,
  options?: NotifyOptions
): Promise<void> {
  try {
    if (bookingIds.length === 0) return;
    const bookings = await prisma.uitleenTransportBooking.findMany({
      where: { id: { in: bookingIds } },
      orderBy: { startAt: 'asc' },
      select: {
        id: true,
        userId: true,
        plannedByTeam: true,
        purpose: true,
        startAt: true,
        endAt: true,
        tripLeg: true,
        adminNote: true,
        notifyEmail: true,
        vehicle: { select: { nameNl: true, nameEn: true } },
        user: {
          select: {
            name: true,
            email: true,
            personalEmail: true,
            emailPreference: true,
            locale: true,
          },
        },
      },
    });
    if (bookings.length === 0) return;

    const first = bookings[0];
    if (!shouldNotifyTransport(first, options)) return;

    const recipient = recipientOf(first.user, first.notifyEmail);
    const reason = event === 'REJECTED' ? note ?? first.adminNote : note;

    // Heen en terug (of twee voertuigen) zijn één aanvraag: de regels van alle
    // ritten samen, zonder dubbels.
    const teamChanges =
      event === 'APPROVED'
        ? [...new Set([...(await teamEditsForTransport(bookings)).values()].flat())]
        : [];

    const mail = tripDecisionMail({
      locale: recipient.locale,
      recipientName: recipient.name,
      event,
      purpose: first.purpose,
      legs: bookings.map((booking) => ({
        leg: booking.tripLeg === 'HEEN' || booking.tripLeg === 'TERUG' ? booking.tripLeg : null,
        start: formatDateTime(booking.startAt, recipient.locale),
        end: formatDateTime(booking.endAt, recipient.locale),
        vehicle: recipient.locale === 'en' ? booking.vehicle.nameEn : booking.vehicle.nameNl,
      })),
      teamChanges,
      detail: reason,
      baseUrl: logistiekBaseUrl(),
    });
    await deliver(recipient, mail.subject, mail.text);
  } catch (err) {
    console.error('[uitleen-mail] ritmail mislukt:', err);
  }
}

/**
 * Wat een chauffeur of een post over een rit leest, in de taal van de mail.
 *
 * De dag in het onderwerp staat in die taal; tot november 2026 was hij altijd
 * Nederlands, ook in een Engelse mail.
 */
function tripFacts(
  booking: {
    purpose: string;
    eventName: string | null;
    startAt: Date;
    endAt: Date;
    pickupAddress: string | null;
    destination: string | null;
    cargoNote: string | null;
    vehicle: { nameNl: string };
  },
  locale: LogistiekLocale
): TripMailFacts {
  return {
    title: tripTitle(booking),
    eventName: tripEventName(booking),
    start: formatDateTime(booking.startAt, locale),
    end: formatDateTime(booking.endAt, locale),
    startDate: formatDateOnly(booking.startAt, locale),
    vehicle: booking.vehicle.nameNl,
    pickupAddress: booking.pickupAddress,
    destination: booking.destination,
    cargoNote: booking.cargoNote,
  };
}

/**
 * "Jullie post mag deze autorit zelf invullen."
 *
 * Vertrekt zodra Logistiek een rit aan een post of werkgroep doorgeeft. Zonder
 * deze mail is de toewijzing een vinkje in een beheerscherm dat niemand aan de
 * andere kant ziet: de post weet niet dat er een rit op hen wacht, en de rit
 * vertrekt zonder chauffeur.
 *
 * **Standaard vertrekt er niets** (F4.8b). Wie er verwittigd wordt, is een
 * instelling in /beheer/instellingen: niemand, de verantwoordelijken van die
 * post, het postadres, of een vast adres. Tot september 2026 gingen er altijd
 * mails naar de verantwoordelijken, en sinds de doorgegeven ritten op /ritten
 * staan, was dat een tweede bericht over iets wat daar al stond; op een
 * planningsdag met tien ritten leest niemand die nog.
 *
 * Naar de verantwoordelijken (`LEAD`) en niet naar de hele post wanneer die
 * keuze gemaakt is: het is een taak die iemand moet verdelen, en veertien mensen
 * mailen om er één te laten antwoorden, is precies hoe een mailbox onleesbaar
 * wordt.
 *
 * Dezelfde regels als de rest van dit bestand: aanroepen ná de transactie, en
 * falen mag de toewijzing niet ongedaan maken.
 *
 * Geeft terug wat er **echt** gebeurd is, en niet enkel een aantal: de oproeper
 * schrijft er de melding mee, en "0 verstuurd" kan drie dingen betekenen die elk
 * iets anders van het team vragen. Een post zonder verantwoordelijke of zonder
 * postadres moet je zelf verwittigen; een mail die niet vertrok, betekent meestal
 * dat de mailserver niet meewilde; en bij `NIEMAND` is er niets misgegaan.
 */
export async function notifyGroupAssignedForTrip(
  bookingId: string
): Promise<TripHandoverOutcome> {
  try {
    const settings = await getLogistiekSettings();
    const handover = settings.tripHandover;
    if (handover.mode === 'NIEMAND') return { mode: 'NIEMAND' };

    const booking = await prisma.uitleenTransportBooking.findUnique({
      where: { id: bookingId },
      select: {
        purpose: true,
        eventName: true,
        startAt: true,
        endAt: true,
        pickupAddress: true,
        destination: true,
        cargoNote: true,
        adminNote: true,
        vehicle: { select: { nameNl: true } },
        assignedGroup: { select: { id: true, nameNl: true } },
      },
    });
    // Geen rit meer, of geen post erop: allebei onmogelijk vanaf de twee plekken
    // die dit aanroepen (die hebben de post er net op gezet). Gebeurt het toch,
    // dan is "er vertrok bewust niets" het verkeerde antwoord.
    if (!booking?.assignedGroup) return { mode: 'MISLUKT' };

    const group = booking.assignedGroup;

    /** De mail zelf, in de taal van wie ze krijgt. */
    const mailFor = (name: string, locale: LogistiekLocale) =>
      tripHandoverMail({
        locale,
        recipientName: name,
        groupName: group.nameNl,
        trip: tripFacts(booking, locale),
        adminNote: booking.adminNote,
        baseUrl: logistiekBaseUrl(),
      });

    if (handover.mode === 'LEADS') {
      const leads = await groupLeads(group.id);
      if (leads.length === 0) return { mode: 'LEADS', leads: 0, sent: 0 };
      let sent = 0;
      for (const lead of leads) {
        const recipient = recipientOf(lead, null);
        const mail = mailFor(recipient.name, recipient.locale);
        if (await deliver(recipient, mail.subject, mail.text)) sent += 1;
      }
      return { mode: 'LEADS', leads: leads.length, sent };
    }

    // Eén mailbox: de postmailinglijst of een vast adres. Geen aanhef met een
    // naam, want er zit niet één persoon achter; de mail is verder dezelfde. In
    // het Nederlands, want een mailbox heeft geen taalvoorkeur.
    const address =
      handover.mode === 'POSTADRES' ? await groupMailAddress(group.id) : handover.email.trim();
    if (!address) {
      // Bij POSTADRES is dit een post zonder eigen adres, en dat moet het team
      // weten. Bij ADRES kan het niet: het instellingenscherm weigert een lege
      // waarde, dus dan is de instelling van buitenaf stukgemaakt.
      return handover.mode === 'POSTADRES'
        ? { mode: 'POSTADRES', address: null, sent: 0 }
        : { mode: 'MISLUKT' };
    }
    const mail = mailFor('', 'nl');
    const sent = (await deliver({ to: address, cc: undefined, name: '', locale: 'nl' }, mail.subject, mail.text))
      ? 1
      : 0;
    return handover.mode === 'POSTADRES'
      ? { mode: 'POSTADRES', address, sent }
      : { mode: 'ADRES', address, sent };
  } catch (err) {
    console.error('[uitleen-mail] mail over de doorgegeven rit mislukt:', err);
    return { mode: 'MISLUKT' };
  }
}

/**
 * Melding naar het team dat er nieuwe aanvragen binnengekomen zijn (M1, R4).
 *
 * De andere mails in dit bestand gaan naar de **aanvrager** en enkel bij een
 * beslissing. Deze gaat de andere kant op, en is de reden dat het team niet meer
 * elke dag zelf hoeft te gaan kijken of er iets binnengekomen is.
 *
 * **Gebundeld en niet per aanvraag.** Ze vertrok eerst meteen bij het indienen,
 * en wie vijf ritten na elkaar aanvroeg, stuurde vijf mails naar dezelfde
 * mailbox; vijf mails lezen als vijf aanvragen, en dat is precies de ruis waar
 * deze melding tegen bedoeld was. Nu gaat er hoogstens één mail per uur per
 * soort, met alles erin. De wachtrij is de kolom `teamNotifiedAt` op de aanvraag
 * zelf: `null` = nog te melden.
 *
 * De regels van hierboven gelden onverkort, plus één die er specifiek bij hoort:
 *
 * 1. **Aanroepen ná de write**, nooit erin. Dat is nu vanzelfsprekend: de bundel
 *    vertrekt later, vanuit de onderhoudsroute.
 * 2. **Falen mag de aanvraag niet doen falen**, en mag ze ook niet doen
 *    verdwijnen: een mislukte verzending stempelt **niet**, zodat de melding bij
 *    de volgende tick opnieuw geprobeerd wordt in plaats van stil weg te zijn.
 * 3. **Enkel bij het indienen, en wanneer de aanvrager annuleert.** Elke
 *    wijziging melden zou dezelfde mailbox vullen tot niemand ze nog leest. Een
 *    annulatie wel: misschien ligt het materiaal al klaar of rekent een chauffeur
 *    op de rit. De annulatie zet `teamNotifiedAt` terug op `null` (zie
 *    `cancelReservationAction`), en de bundel herkent ze aan de status en aan
 *    de historiekregel die het annuleren schrijft. Een aanvraag die het team nog
 *    nooit te zien kreeg, wordt bij het annuleren meteen gestempeld: daar valt
 *    niets te melden.
 *
 * Naar welk adres staat per soort op /beheer/instellingen. Is dat leeg, dan
 * vertrekt er niets (dat scherm zegt dat), maar wordt er wél gestempeld: anders
 * groeit een wachtrij aan die nooit ergens heen gaat.
 */

/** Hoogstens één bundel per uur per soort. */
const DIGEST_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Binnen hoeveel uur een aanvraag te dringend is om te wachten.
 *
 * Een rit die vanavond vertrekt, een uur laten liggen is geen verbetering maar
 * precies het probleem dat de teammelding kwam oplossen. Bewust 24 uur en niet
 * de "last minute"-instelling (standaard zeven dagen): met zeven dagen zou bijna
 * elke aanvraag de bundel omzeilen en verandert er niets.
 */
const URGENT_HOURS = 24;

/**
 * Hoeveel teammails de aanvragen van één lid per uur mogen uitlokken (S5 uit de
 * audit van november 2026).
 *
 * Een dringende aanvraag omzeilt de bundel; zonder grens kon één account met tien
 * ritten voor vanavond tien mails sturen. Na drie mails in een uur wacht de
 * volgende op de bundel, die hoogstens een uur later vertrekt. Drie omdat een
 * post die vanavond materiaal, flesserke en een rit nodig heeft, dat alle drie
 * meteen gemeld wil zien.
 */
const URGENT_PER_REQUESTER_PER_HOUR = 3;

/**
 * Hoeveel mails er het laatste uur over de aanvragen van dit lid vertrokken.
 *
 * Geteld als verschillende tijdstempels in `teamNotifiedAt`: een dringende mail
 * stempelt één aanvraag (of één heen-en-terug), een bundel stempelt al haar
 * aanvragen met hetzelfde tijdstip en is dus ook één mail.
 */
async function recentTeamMailsFor(userId: string, now: Date): Promise<number> {
  const since = new Date(now.getTime() - 60 * 60 * 1000);
  const [reservations, trips] = await Promise.all([
    prisma.uitleenReservation.findMany({
      where: { userId, teamNotifiedAt: { gte: since } },
      select: { teamNotifiedAt: true },
      distinct: ['teamNotifiedAt'],
    }),
    prisma.uitleenTransportBooking.findMany({
      where: { userId, teamNotifiedAt: { gte: since } },
      select: { teamNotifiedAt: true },
      distinct: ['teamNotifiedAt'],
    }),
  ]);
  return new Set([...reservations, ...trips].map((row) => row.teamNotifiedAt!.getTime())).size;
}

async function requesterOf(kind: MailKind, id: string): Promise<string | null> {
  const row =
    kind === 'transport'
      ? await prisma.uitleenTransportBooking.findUnique({ where: { id }, select: { userId: true } })
      : await prisma.uitleenReservation.findUnique({ where: { id }, select: { userId: true } });
  return row?.userId ?? null;
}

/** Waar staat wanneer er voor het laatst een bundel vertrok, per soort. */
const DIGEST_SETTINGS_KEY = 'logistiek.teamDigest';

type DigestState = Partial<Record<MailKind, string>>;

async function readDigestState(): Promise<DigestState> {
  const row = await prisma.setting.findUnique({ where: { key: DIGEST_SETTINGS_KEY } });
  const value = (row?.value ?? null) as Record<string, unknown> | null;
  if (!value) return {};
  return Object.fromEntries(
    MAIL_KINDS.flatMap((kind) =>
      typeof value[kind] === 'string' ? [[kind, value[kind] as string]] : []
    )
  );
}

async function writeDigestState(state: DigestState): Promise<void> {
  await prisma.setting.upsert({
    where: { key: DIGEST_SETTINGS_KEY },
    create: { key: DIGEST_SETTINGS_KEY, value: state },
    update: { value: state },
  });
}

/** Een aanvraag in de wachtrij van de teammelding. */
type PendingEntry = {
  id: string;
  startsAt: Date;
  /** Geannuleerd door de aanvrager, en niet nieuw binnengekomen. */
  cancelled: boolean;
};

/**
 * Een annulatie door de aanvrager, te herkennen aan de historiekregel die
 * `cancelReservationAction` en `cancelVanBookingAction` schrijven. Zonder die
 * voorwaarde kwam elke oude geannuleerde aanvraag met een lege `teamNotifiedAt`
 * (van voor er annulaties gemeld werden) in de eerstvolgende bundel terecht.
 */
const CANCELLED_BY_REQUESTER = {
  status: 'CANCELLED',
  auditLogs: { some: { kind: 'STATUS_CHANGED', toStatus: 'CANCELLED' } },
} as const;

/** De aanvragen van deze soort die nog gemeld moeten worden, oudste eerst. */
async function pendingFor(kind: MailKind): Promise<PendingEntry[]> {
  if (kind === 'transport') {
    const rows = await prisma.uitleenTransportBooking.findMany({
      where: {
        teamNotifiedAt: null,
        OR: [{ plannedByTeam: false, status: 'REQUESTED' }, CANCELLED_BY_REQUESTER],
      },
      orderBy: { createdAt: 'asc' },
      // Een bovengrens tegen een bundel van honderd aanvragen na een storing:
      // de rest volgt bij de volgende tick.
      take: 25,
      select: { id: true, startAt: true, tripGroupId: true, status: true },
    });
    // Heen en terug zijn twee boekingen maar één aanvraag, en de samenvatting
    // toont ze allebei; ze apart opnemen zou ze dubbel in de mail zetten.
    const seen = new Set<string>();
    return rows.flatMap((row) => {
      if (row.tripGroupId) {
        if (seen.has(row.tripGroupId)) return [];
        seen.add(row.tripGroupId);
      }
      return [{ id: row.id, startsAt: row.startAt, cancelled: row.status === 'CANCELLED' }];
    });
  }

  const rows = await prisma.uitleenReservation.findMany({
    where: {
      teamNotifiedAt: null,
      OR: [{ status: 'REQUESTED' }, CANCELLED_BY_REQUESTER],
      // Materiaal en flesserke zijn twee soorten melding op dezelfde tabel; welke
      // het is, volgt uit de lijnen die eraan hangen. Een aanvraag met allebei
      // hoort in allebei de bundels, want er kijken twee mensen naar.
      // Een depotaanvraag (D14) hoort bij materiaal.
      // Wat bij het Theokot ligt, is een eigen soort.
      owner: kind === 'theokot' ? 'THEOKOT' : 'LOGISTIEK',
      ...(kind === 'flesserke'
        ? { flesserkeLines: { some: {} } }
        : { AND: [{ OR: [{ lines: { some: {} } }, { depotLines: { some: {} } }] }] }),
    },
    orderBy: { createdAt: 'asc' },
    take: 25,
    select: { id: true, pickupDate: true, status: true },
  });
  return rows.map((row) => ({ id: row.id, startsAt: row.pickupDate, cancelled: row.status === 'CANCELLED' }));
}

/** Zet `teamNotifiedAt`; welke tabel hangt af van de soort. */
async function markNotified(kind: MailKind, ids: string[], at: Date): Promise<void> {
  if (ids.length === 0) return;
  if (kind === 'transport') {
    // Ook de andere helft van een heen-en-terugaanvraag: die staat in dezelfde
    // mail en hoort dus niet als "nog te melden" te blijven staan.
    const groups = await prisma.uitleenTransportBooking.findMany({
      where: { id: { in: ids } },
      select: { tripGroupId: true },
    });
    const tripGroupIds = groups
      .map((row) => row.tripGroupId)
      .filter((value): value is string => value !== null);
    await prisma.uitleenTransportBooking.updateMany({
      where: { OR: [{ id: { in: ids } }, { tripGroupId: { in: tripGroupIds } }] },
      data: { teamNotifiedAt: at },
    });
    return;
  }
  await prisma.uitleenReservation.updateMany({
    where: { id: { in: ids } },
    data: { teamNotifiedAt: at },
  });
}

async function summaryFor(kind: MailKind, entry: PendingEntry): Promise<UitleenDigestEntry | null> {
  return kind === 'transport'
    ? transportSummary(entry.id, entry.cancelled)
    : reservationSummary(entry.id, entry.cancelled);
}

/** De samenvattingen van deze wachtrij, nieuw en geannuleerd apart. */
async function digestBodies(kind: MailKind, entries: PendingEntry[]) {
  const bodies = await Promise.all(
    entries.map(async (entry) => ({ entry, body: await summaryFor(kind, entry) }))
  );
  const present = bodies.filter(
    (row): row is { entry: PendingEntry; body: UitleenDigestEntry } => row.body !== null
  );
  return {
    requests: present.filter((row) => !row.entry.cancelled).map((row) => row.body),
    cancellations: present.filter((row) => row.entry.cancelled).map((row) => row.body),
  };
}

async function deliverDigest(
  kind: MailKind,
  to: string[],
  bodies: { requests: UitleenDigestEntry[]; cancellations: UitleenDigestEntry[] }
): Promise<boolean> {
  const mail = teamDigestMail({ kind, baseUrl: logistiekBaseUrl(), ...bodies });
  // Naar één adres met de rest in kopie: drie losse mails naar dezelfde mailbox
  // lezen als drie aanvragen.
  return deliver({ to: to[0], cc: to.slice(1), name: '', locale: 'nl' }, mail.subject, mail.text, kind === 'theokot' ? 'THEOKOT' : 'LOGISTIEK');
}

/** Het teamadres (of de adressen) voor een soort. */
async function teamAddresses(
  kind: MailKind,
  settings: Awaited<ReturnType<typeof getLogistiekSettings>>,
  members: TeamRecipient[]
): Promise<string[]> {
  if (kind === 'theokot') return theokotRecipients();
  // Wie voor deze soort zelf koos op "Mijn meldingen", valt uit de lijst (M21):
  // zijn eigen keuze beslist, en zo krijgt hij niets twee keer.
  return listRecipients(kind, settings.notifyEmails[kind] ?? [], members);
}

/**
 * De gebundelde teammelding versturen, als er iets klaarstaat en het uur om is.
 *
 * Wordt periodiek aangeroepen door de logistiek-worker (`/api/uitleen/maintenance`).
 * Geeft per soort terug hoeveel aanvragen er meegingen, zodat de route iets te
 * loggen heeft.
 */
export async function sendTeamDigests(
  now = new Date()
): Promise<Partial<Record<MailKind, number>>> {
  const sent: Partial<Record<MailKind, number>> = {};
  try {
    const [settings, state, members] = await Promise.all([
      getLogistiekSettings(),
      readDigestState(),
      teamRecipients(),
    ]);
    const next: DigestState = { ...state };
    let changed = false;

    for (const kind of MAIL_KINDS) {
      const pending = await pendingFor(kind);
      if (pending.length === 0) continue;

      const last = state[kind] ? Date.parse(state[kind]!) : 0;
      const due = !Number.isFinite(last) || now.getTime() - last >= DIGEST_INTERVAL_MS;
      if (!due) continue;

      const to = await teamAddresses(kind, settings, members);
      if (to.length === 0) {
        // Geen adres ingesteld is een geldige keuze, maar de wachtrij mag er niet
        // eeuwig door blijven groeien.
        await markNotified(kind, pending.map((entry) => entry.id), now);
        continue;
      }

      const bodies = await digestBodies(kind, pending);
      const count = bodies.requests.length + bodies.cancellations.length;
      if (count === 0) continue;

      // Enkel afvinken wanneer het bericht écht vertrokken is. Mislukt het, dan
      // blijft de wachtrij staan en probeert de volgende tick het opnieuw; stil
      // stempelen zou de melding laten verdwijnen, en dat is erger dan een uur
      // later.
      if (!(await deliverDigest(kind, to, bodies))) continue;
      await markNotified(kind, pending.map((entry) => entry.id), now);
      next[kind] = now.toISOString();
      changed = true;
      sent[kind] = count;
    }

    if (changed) await writeDigestState(next);
  } catch (err) {
    console.error('[uitleen-mail] teambundel mislukt:', err);
  }
  // De persoonlijke meldingen hebben hun eigen wachtrij en vangen zelf.
  await sendPersonalDigests(now);
  return sent;
}

/**
 * Een aanvraag die niet kan wachten, meteen melden.
 *
 * Aan te roepen ná het indienen. Begint het pas over meer dan {@link URGENT_HOURS}
 * uur, dan gebeurt er niets en pikt de bundel het op; is het dringend, dan
 * vertrekt de mail nu en wordt de rij gestempeld zodat ze niet nog eens in de
 * bundel komt. Vertrokken er het laatste uur al
 * {@link URGENT_PER_REQUESTER_PER_HOUR} mails over de aanvragen van hetzelfde
 * lid, dan wacht ook deze op de bundel.
 *
 * Faalt de verzending, dan blijft de rij staan en probeert de bundel het straks
 * opnieuw. Falen mag de aanvraag nooit doen falen: het lid dat "er ging iets mis"
 * te zien krijgt, dient opnieuw in en dan staan er twee.
 */
export async function notifyTeamIfUrgent(kind: MailKind, id: string): Promise<void> {
  try {
    const pending = await pendingFor(kind);
    const entry = pending.find((row) => row.id === id);
    if (!entry) return;
    if (entry.startsAt.getTime() - Date.now() > URGENT_HOURS * 60 * 60 * 1000) return;

    // Te veel mails over dit lid het laatste uur: de bundel neemt het mee.
    const userId = await requesterOf(kind, id);
    if (userId && (await recentTeamMailsFor(userId, new Date())) >= URGENT_PER_REQUESTER_PER_HOUR) return;

    const [settings, members] = await Promise.all([getLogistiekSettings(), teamRecipients()]);
    const to = await teamAddresses(kind, settings, members);
    const bodies = await digestBodies(kind, [entry]);
    if (bodies.requests.length + bodies.cancellations.length === 0) return;

    // Geen adres ingesteld is een geldige keuze; dan is er niets te versturen en
    // wordt de rij toch afgevinkt, zodat ze niet in de bundel blijft hangen.
    if (to.length > 0 && !(await deliverDigest(kind, to, bodies))) return;
    await markNotified(kind, [id], new Date());
  } catch (err) {
    console.error('[uitleen-mail] dringende teammelding mislukt:', err);
  }
}

/** De samenvatting van een materiaal- of flesserke-aanvraag voor de teammelding. */
async function reservationSummary(id: string, cancelled: boolean): Promise<UitleenDigestEntry | null> {
  const reservation = await prisma.uitleenReservation.findUnique({
    where: { id },
    select: {
      owner: true,
      eventName: true,
      pickupDate: true,
      returnDate: true,
      memberNote: true,
      delivery: true,
      requesterType: true,
      requesterName: true,
      user: { select: { name: true } },
      group: { select: { nameNl: true } },
      lines: { select: { itemName: true, quantity: true } },
      flesserkeLines: { select: { itemName: true, quantity: true } },
      depotLines: { select: { itemName: true, quantity: true } },
      ...(cancelled ? cancelledFromSelect : {}),
    },
  });
  if (!reservation) return null;

  return reservationRequestSummary({
    id,
    requestName: reservation.eventName,
    requester: requesterLabel(reservation),
    userName: reservation.user.name,
    pickupDate: formatDateOnly(reservation.pickupDate),
    returnDate: formatDateOnly(reservation.returnDate),
    lines: [
      ...reservation.lines,
      ...reservation.flesserkeLines,
      // Met de plank erbij: het team moet zien dat dit bij de provincie besteld wordt.
      ...reservation.depotLines.map((line) => ({ ...line, itemName: `${line.itemName} (depot provincie)` })),
    ].map((line) => ({
      quantity: line.quantity,
      name: line.itemName,
    })),
    delivery: reservation.delivery,
    memberNote: reservation.memberNote,
    baseUrl: logistiekBaseUrl(),
    // Een aanvraag met enkel flesserke heeft een eigen pagina in het beheer (M26).
    path: beheerRequestHref({ id, ...reservation }),
    cancelled: cancelled ? { wasApproved: wasApproved(reservation) } : undefined,
  });
}

/** Idem voor een rit; bij een heen-en-terugaanvraag staan beide ritten erin. */
async function transportSummary(id: string, cancelled: boolean): Promise<UitleenDigestEntry | null> {
  const booking = await prisma.uitleenTransportBooking.findUnique({
    where: { id },
    select: {
      purpose: true,
      cargoNote: true,
      eventName: true,
      startAt: true,
      endAt: true,
      tripGroupId: true,
      pickupAddress: true,
      destination: true,
      memberNote: true,
      requesterType: true,
      requesterName: true,
      user: { select: { name: true } },
      group: { select: { nameNl: true } },
      vehicle: { select: { nameNl: true } },
      driver: { select: { name: true } },
      assignedGroup: { select: { nameNl: true } },
      helpers: { orderBy: { createdAt: 'asc' }, select: { name: true, phone: true } },
      ...(cancelled ? cancelledFromSelect : {}),
    },
  });
  if (!booking) return null;

  // Heen en terug zijn twee boekingen maar één aanvraag; het team beslist er in
  // één keer over, dus staan ze in één mail.
  const legs = booking.tripGroupId
    ? await prisma.uitleenTransportBooking.findMany({
        where: { tripGroupId: booking.tripGroupId },
        orderBy: { startAt: 'asc' },
        select: { startAt: true, endAt: true, vehicle: { select: { nameNl: true } } },
      })
    : [{ startAt: booking.startAt, endAt: booking.endAt, vehicle: booking.vehicle }];

  return tripRequestSummary({
    id,
    title: tripTitle(booking),
    purpose: booking.purpose,
    eventName: tripEventName(booking),
    requester: requesterLabel(booking),
    userName: booking.user.name,
    legs: legs.map((leg) => ({
      start: formatDateTime(leg.startAt),
      end: formatDateTime(leg.endAt),
      vehicle: leg.vehicle.nameNl,
    })),
    cargoNote: booking.cargoNote,
    helpers: booking.helpers,
    pickupAddress: booking.pickupAddress,
    destination: booking.destination,
    memberNote: booking.memberNote,
    baseUrl: logistiekBaseUrl(),
    cancelled: cancelled
      ? {
          wasApproved: wasApproved(booking),
          driverName: booking.driver?.name ?? null,
          assignedGroupName: booking.assignedGroup?.nameNl ?? null,
        }
      : undefined,
  });
}

/** De laatste annulatie in de historiek: van welke status kwam ze? */
const cancelledFromSelect = {
  auditLogs: {
    where: { kind: 'STATUS_CHANGED' as const, toStatus: 'CANCELLED' },
    orderBy: { createdAt: 'desc' as const },
    take: 1,
    select: { fromStatus: true },
  },
};

function wasApproved(row: { auditLogs?: Array<{ fromStatus: string | null }> }): boolean {
  return row.auditLogs?.[0]?.fromStatus === 'APPROVED';
}

// ---------------------------------------------------------------------------
// Meldingen per teamlid (M21)
// ---------------------------------------------------------------------------

/**
 * Wat een teamlid zelf koos op "Mijn meldingen": per soort en per gebeurtenis
 * meteen, per uur of nooit. De regels voor wie wat krijgt, staan in
 * `uitleen-notify.ts`; hier staat de wachtrij (`UitleenTeamNotice`) en het
 * versturen.
 *
 * Dezelfde drie regels als de bundel hierboven: aanroepen na de write, falen
 * doet de aanvraag nooit falen, en een mislukte verzending stempelt niet. En
 * dezelfde rem: zijn er over de aanvragen van één lid het laatste uur al drie
 * mails meteen vertrokken, dan gaat de volgende mee in de bundel (ook naar wie
 * "meteen" koos).
 */

/** Waar de laatste persoonlijke bundel per soort vertrok; los van die van de lijst. */
const NOTICE_DIGEST_KEY = 'logistiek.teamNoticeDigest';

/**
 * Hoe oud een gebeurtenis minstens is voor de bundel ze oppakt. Ze wordt
 * aangemaakt en meteen verstuurd in twee stappen; zonder deze marge kon een
 * tick er net tussen vallen en dezelfde melding een tweede keer sturen.
 */
const NOTICE_SETTLE_MS = 2 * 60 * 1000;

/** Afgehandelde gebeurtenissen blijven zo lang staan, dan gaan ze weg. */
const NOTICE_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

type RequestFacts = { requesterId: string; startsAt: Date; requestKey: string };

async function requestFacts(kind: NotifyKind, id: string): Promise<RequestFacts | null> {
  if (kind === 'transport') {
    const booking = await prisma.uitleenTransportBooking.findUnique({
      where: { id },
      select: { userId: true, startAt: true, tripGroupId: true },
    });
    if (!booking) return null;
    // Bij heen en terug telt de vroegste rit: die bepaalt of het dringend is.
    const first = booking.tripGroupId
      ? await prisma.uitleenTransportBooking.findFirst({
          where: { tripGroupId: booking.tripGroupId },
          orderBy: { startAt: 'asc' },
          select: { startAt: true },
        })
      : null;
    return {
      requesterId: booking.userId,
      startsAt: first?.startAt ?? booking.startAt,
      requestKey: booking.tripGroupId ?? id,
    };
  }
  const reservation = await prisma.uitleenReservation.findUnique({
    where: { id },
    select: { userId: true, pickupDate: true },
  });
  return reservation
    ? { requesterId: reservation.userId, startsAt: reservation.pickupDate, requestKey: id }
    : null;
}

/** De mail voor een handvol gebeurtenissen, of `null` als er niets meer te melden valt. */
async function noticeMail(
  kind: NotifyKind,
  ids: Record<NotifyEvent, string[]>,
  requestOf: Map<string, string>
) {
  const summaries = async (event: NotifyEvent) =>
    (
      await Promise.all(
        ids[event].map((id) => {
          const requestId = requestOf.get(id)!;
          return kind === 'transport'
            ? transportSummary(requestId, event === 'CANCELLED')
            : reservationSummary(requestId, event === 'CANCELLED');
        })
      )
    ).filter((entry): entry is UitleenDigestEntry => entry !== null);
  const [requests, changes, cancellations] = await Promise.all([
    summaries('NEW'),
    summaries('CHANGED'),
    summaries('CANCELLED'),
  ]);
  if (requests.length + changes.length + cancellations.length === 0) return null;
  return teamDigestMail({ kind, baseUrl: logistiekBaseUrl(), requests, changes, cancellations });
}

/**
 * Een gebeurtenis op een aanvraag in de wachtrij zetten, en meteen versturen
 * naar wie "meteen" koos (en naar wie "per uur" koos, als het binnen 24 uur
 * begint).
 *
 * Aan te roepen na het indienen, na een aanpassing door de aanvrager en na een
 * annulatie door de aanvrager. Bij heen en terug één keer, met een van de twee
 * ritten. Ook als nog niemand iets koos: wie morgen "per uur" aanzet, krijgt
 * dan niet alsnog alles van vandaag, maar de rij is wel wat de bundel nodig
 * heeft als het vandaag al aan staat.
 */
export async function noticeTeam(kind: NotifyKind, event: NotifyEvent, requestId: string): Promise<void> {
  try {
    const facts = await requestFacts(kind, requestId);
    if (!facts) return;
    const now = new Date();
    // Mails en geen gebeurtenissen, zoals de rem van de lijst: indienen,
    // aanpassen en annuleren van één aanvraag mogen samen gemeld worden.
    const recent = await prisma.uitleenTeamNotice.count({
      where: {
        requesterId: facts.requesterId,
        instantMailed: true,
        instantAt: { gte: new Date(now.getTime() - 60 * 60 * 1000) },
      },
    });
    const notice = await prisma.uitleenTeamNotice.create({
      data: { kind, event, requestId, ...facts },
      select: { id: true },
    });
    // De rem: deze gaat mee in de bundel, voor iedereen.
    if (recent >= URGENT_PER_REQUESTER_PER_HOUR) return;

    const urgent = facts.startsAt.getTime() - now.getTime() <= URGENT_HOURS * 60 * 60 * 1000;
    const members = await teamRecipients();
    const firstNotice =
      event === 'NEW'
        ? null
        : await prisma.uitleenTeamNotice.findFirst({
            where: { kind, requestKey: facts.requestKey, event: 'NEW' },
            orderBy: { createdAt: 'desc' },
            select: { instantAt: true, digestAt: true },
          });
    const to = instantRecipients({
      kind,
      event,
      urgent,
      requesterId: facts.requesterId,
      members,
      newNotice: firstNotice
        ? { instantDone: firstNotice.instantAt !== null, digestDone: firstNotice.digestAt !== null }
        : null,
    });

    let mailed = false;
    if (to.length > 0) {
      const mail = await noticeMail(
        kind,
        { NEW: [], CHANGED: [], CANCELLED: [], [event]: [notice.id] },
        new Map([[notice.id, requestId]])
      );
      // Mislukt het, dan blijft de rij open en neemt de bundel het mee.
      if (mail) {
        if (!(await deliverTo(to, mail))) return;
        mailed = true;
      }
    }
    await prisma.uitleenTeamNotice.update({
      where: { id: notice.id },
      // Dringend: wie "per uur" koos, kreeg het nu ook; de bundel slaat het over.
      data: { instantAt: now, instantMailed: mailed, ...(urgent ? { digestAt: now } : {}) },
    });
  } catch (err) {
    console.error('[uitleen-mail] persoonlijke melding mislukt:', err);
  }
}

async function deliverTo(to: string[], mail: { subject: string; text: string }): Promise<boolean> {
  return deliver({ to: to[0], cc: to.length > 1 ? to.slice(1) : undefined, name: '', locale: 'nl' }, mail.subject, mail.text);
}

/** Is de aanvraag achter een gebeurtenis intussen beslist of verdwenen? */
async function staleNotices(
  kind: NotifyKind,
  notices: Array<{ id: string; event: NotifyEvent; requestId: string }>
): Promise<Set<string>> {
  const requestIds = [...new Set(notices.map((notice) => notice.requestId))];
  const rows =
    kind === 'transport'
      ? await prisma.uitleenTransportBooking.findMany({
          where: { id: { in: requestIds } },
          select: { id: true, status: true },
        })
      : await prisma.uitleenReservation.findMany({
          where: { id: { in: requestIds } },
          select: { id: true, status: true },
        });
  const status = new Map<string, string>(rows.map((row) => [row.id, row.status]));
  return new Set(
    notices
      .filter((notice) => {
        const current = status.get(notice.requestId);
        if (!current) return true;
        if (notice.event === 'NEW') return current !== 'REQUESTED';
        if (notice.event === 'CHANGED') return current !== 'REQUESTED' && current !== 'APPROVED';
        return false;
      })
      .map((notice) => notice.id)
  );
}

async function readNoticeState(): Promise<DigestState> {
  const row = await prisma.setting.findUnique({ where: { key: NOTICE_DIGEST_KEY } });
  const value = (row?.value ?? null) as Record<string, unknown> | null;
  if (!value) return {};
  return Object.fromEntries(
    NOTIFY_KINDS.flatMap((kind) => (typeof value[kind] === 'string' ? [[kind, value[kind] as string]] : []))
  );
}

/**
 * De persoonlijke bundel: per soort hoogstens één keer per uur, per teamlid wat
 * hij per uur wou (en wat hij meteen wou maar door de rem niet meteen kreeg).
 * Teamleden die precies hetzelfde krijgen, krijgen één mail samen.
 */
async function sendPersonalDigests(now: Date): Promise<void> {
  try {
    const state = await readNoticeState();
    const next: DigestState = { ...state };
    let changed = false;
    let members: TeamRecipient[] | null = null;

    for (const kind of NOTIFY_KINDS) {
      const rows = await prisma.uitleenTeamNotice.findMany({
        where: {
          kind,
          createdAt: { lt: new Date(now.getTime() - NOTICE_SETTLE_MS) },
          OR: [{ digestAt: null }, { instantAt: null }],
        },
        orderBy: { createdAt: 'asc' },
        take: 100,
      });
      if (rows.length === 0) continue;
      const last = state[kind] ? Date.parse(state[kind]!) : 0;
      if (Number.isFinite(last) && now.getTime() - last < DIGEST_INTERVAL_MS) continue;

      members ??= await teamRecipients();
      const stale = await staleNotices(kind, rows);
      const pending: PendingNotice[] = rows.map((row) => ({
        id: row.id,
        event: row.event,
        requestKey: row.requestKey,
        requesterId: row.requesterId,
        createdAt: row.createdAt,
        instantDone: row.instantAt !== null,
        digestDone: row.digestAt !== null,
        stale: stale.has(row.id),
      }));
      const requestOf = new Map(rows.map((row) => [row.id, row.requestId]));

      // Een rij die enkel in mislukte mails zat, blijft open voor de volgende
      // tick. Zat ze ook in een mail die wel vertrok, dan is ze verstuurd: wie
      // ze kreeg, krijgt ze niet nog eens, en wie ze miste, staat in het log
      // (`sendDigestPlans`; per ontvanger bijhouden vraagt een tabel).
      const { retry, sentAny, failedTo } = await sendDigestPlans(
        digestPlan(kind, pending, members),
        async (plan) => {
          const mail = await noticeMail(kind, plan, requestOf);
          if (!mail) return null;
          return deliverTo(plan.to, mail);
        }
      );
      if (failedTo.length > 0) {
        console.error(`[uitleen-mail] bundel ${kind} niet aangekomen bij: ${failedTo.join(', ')}`);
      }

      const done = rows.map((row) => row.id).filter((id) => !retry.has(id));
      await prisma.uitleenTeamNotice.updateMany({
        where: { id: { in: done }, digestAt: null },
        data: { digestAt: now },
      });
      await prisma.uitleenTeamNotice.updateMany({
        where: { id: { in: done }, instantAt: null },
        data: { instantAt: now },
      });
      if (sentAny) {
        next[kind] = now.toISOString();
        changed = true;
      }
    }

    if (changed) {
      await prisma.setting.upsert({
        where: { key: NOTICE_DIGEST_KEY },
        create: { key: NOTICE_DIGEST_KEY, value: next },
        update: { value: next },
      });
    }
    await prisma.uitleenTeamNotice.deleteMany({
      where: {
        createdAt: { lt: new Date(now.getTime() - NOTICE_KEEP_MS) },
        digestAt: { not: null },
        instantAt: { not: null },
      },
    });
  } catch (err) {
    console.error('[uitleen-mail] persoonlijke bundel mislukt:', err);
  }
}

// ---------------------------------------------------------------------------
// Annuleren door de aanvrager
// ---------------------------------------------------------------------------

/**
 * Verwittigt de chauffeurs van ritten die de aanvrager net annuleerde.
 *
 * Meteen en niet in de bundel: een chauffeur leest de teammelding niet, en hij
 * is degene die anders voor niets aan het logikot staat. Niet naar wie zelf
 * annuleerde (een chauffeur die zijn eigen aanvraag schrapt, weet het al).
 *
 * Aan te roepen ná de transactie; falen mag de annulatie niet ongedaan maken.
 */
export async function notifyDriversOfCancellation(bookingIds: string[], actorId: string): Promise<void> {
  try {
    if (bookingIds.length === 0) return;
    const bookings = await prisma.uitleenTransportBooking.findMany({
      where: { id: { in: bookingIds }, driverId: { not: null } },
      orderBy: { startAt: 'asc' },
      select: {
        driverId: true,
        purpose: true,
        eventName: true,
        startAt: true,
        endAt: true,
        pickupAddress: true,
        destination: true,
        cargoNote: true,
        vehicle: { select: { nameNl: true } },
        driver: {
          select: { name: true, email: true, personalEmail: true, emailPreference: true, locale: true },
        },
      },
    });
    for (const booking of bookings) {
      if (!booking.driver || booking.driverId === actorId) continue;
      const recipient = recipientOf(booking.driver, null);
      const mail = tripCancelledDriverMail({
        locale: recipient.locale,
        recipientName: recipient.name,
        trip: tripFacts(booking, recipient.locale),
        baseUrl: logistiekBaseUrl(),
      });
      await deliver(recipient, mail.subject, mail.text);
    }
  } catch (err) {
    console.error('[uitleen-mail] chauffeur verwittigen van een annulatie mislukt:', err);
  }
}
