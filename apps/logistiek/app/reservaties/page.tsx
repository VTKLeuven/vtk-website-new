import Link from '@vtk/ui/link';
import type { ReactNode } from 'react';
import { ButtonLink, Empty, LogisticsNote, Meta, MetaLine, Notice, Stack, Tag, TextLink } from '@/components/kit';
import { GrantBadge } from '@/components/grant-badge';
import { LoginGate } from '@/components/login-gate';
import { PageShell } from '@/components/page-shell';
import { ContentsLine, memberContents, ReservationRow, TripRow, type RequestKind } from '@/components/request-rows';
import { reservationGrant } from '@/lib/line-grant';
import { monthTitle, shortDay, weekRange, weekTitle } from '@/lib/kit-dates';
import { getSession, requestsAsExternal } from '@/lib/session';
import {
  chargesRequester,
  formatBrusselsTime,
  formatEuro,
  formatPriceCents,
  startOfWeek,
  toBrusselsDateValue,
  todayDateOnly,
} from '@/lib/uitleen';
import {
  myReservations,
  myVanBookings,
  teamEditsForTransport,
  unseenChanges,
} from '@/lib/uitleen-server';
import { copy, getLocale } from '@/lib/i18n';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import { parseSubmitted, type Owner, type Submitted } from '@/lib/owner';
import { localizedTitle } from '@/lib/page-title';
import { RequestList, type RequestGroup, type RequestItem } from './request-list';

export const generateMetadata = localizedTitle({ nl: copy.nl.navReservations, en: copy.en.navReservations });

/**
 * "Afgelopen" voor een materiaal- of flesserke-aanvraag (R2).
 *
 * Niet de datum beslist dit maar de status, met de datum als vangnet:
 *
 * - **Afgehaald materiaal is nooit afgelopen.** Het ligt nog bij het lid en moet
 *   terug; dat de terugbrengdag intussen gepasseerd is, maakt het net
 *   dringender. Precies die aanvraag in een dichtgeklapte lade stoppen zou het
 *   enige scherm waar een lid ziet wat het nog moet terugbrengen, leegmaken.
 * - **Beslist en afgehandeld is wel afgelopen**: afgewezen, geannuleerd of
 *   teruggebracht, ook wanneer de datum nog in de toekomst ligt (wie vroeger
 *   terugbrengt, is klaar).
 * - **De datum is enkel het vangnet** voor wat nooit een eindpunt kreeg: een
 *   aanvraag die nog wacht op een beslissing of goedgekeurd werd maar nooit
 *   afgehaald, voor een activiteit die intussen voorbij is.
 */
function isPastReservation(
  reservation: { status: string; returnDate: Date },
  today: Date
): boolean {
  if (reservation.status === 'PICKED_UP') return false;
  if (
    reservation.status === 'REJECTED' ||
    reservation.status === 'CANCELLED' ||
    reservation.status === 'RETURNED'
  ) {
    return true;
  }
  return reservation.returnDate < today;
}

/**
 * Zoals `isPastReservation`, maar voor een rit: `endAt` in plaats van
 * `returnDate`. Een rit heeft geen "ligt nog bij het lid"-toestand, dus hier is
 * afgerond wel meteen afgelopen.
 */
function isPastBooking(booking: { status: string; endAt: Date }, today: Date): boolean {
  return (
    booking.status === 'REJECTED' ||
    booking.status === 'CANCELLED' ||
    booking.status === 'COMPLETED' ||
    booking.endAt < today
  );
}

/**
 * Wat onder een rij staat: de boodschap van Logistiek, wat Logistiek aanpaste,
 * je eigen nota en de levering (F6.11, F6.12, R8). Wie de lijst opent, wil dat
 * zien zonder elke aanvraag te openen. Ingekort tot twee regels; de rij erboven
 * is een link naar het geheel.
 */
function RowNotes({
  memberNote,
  adminNote,
  changes = [],
  trip,
  owner,
  locale,
}: {
  memberNote: string | null;
  adminNote: string | null;
  changes?: string[];
  /** De rit die de gevraagde levering doet. */
  trip?: { id: string; startAt: Date };
  /** Wie de nota schreef; standaard Logistiek. */
  owner?: Owner;
  locale: LogistiekLocale;
}): ReactNode {
  const en = locale === 'en';
  if (!memberNote && !adminNote && changes.length === 0 && !trip) return undefined;
  return (
    <div className="grid gap-2">
      {trip ? (
        <MetaLine>
          <Meta icon="van">
            {en ? 'Delivery on' : 'Levering op'} {shortDay(trip.startAt, locale)}, {formatBrusselsTime(trip.startAt, locale)}
          </Meta>
          <Link href={`/vervoer/${trip.id}`} className="font-semibold text-vtk-ink underline underline-offset-4">
            {en ? 'View trip' : 'Bekijk de rit'}
          </Link>
        </MetaLine>
      ) : null}
      {memberNote ? (
        <MetaLine>
          <Meta icon="note" label={en ? 'Note' : 'Nota'}>
            <span className="line-clamp-2">{memberNote}</span>
          </Meta>
        </MetaLine>
      ) : null}
      {adminNote || changes.length > 0 ? (
        <LogisticsNote locale={locale} owner={owner}>
          {changes.length > 0 ? (
            <span className="block">
              {en ? 'Changed in your request: ' : 'Aangepast in je aanvraag: '}
              {changes.join('; ')}
            </span>
          ) : null}
          {adminNote ? <span className="line-clamp-2">{adminNote}</span> : null}
        </LogisticsNote>
      ) : null}
    </div>
  );
}

/** Wie de aanvraag bekijkt, na het indienen; `beide` wanneer het er twee werden. */
const SUBMITTED_TEXT: Record<Submitted, Record<LogistiekLocale, string>> = {
  '1': {
    nl: 'Het team van Logistiek bekijkt ze; je vindt de status hieronder.',
    en: 'The Logistics team reviews it; you can follow the status below.',
  },
  theokot: {
    nl: 'Het Theokot bekijkt ze; je vindt de status hieronder.',
    en: 'Theokot reviews it; you can follow the status below.',
  },
  beide: {
    nl: 'Logistiek en het Theokot beslissen elk over hun deel; je vindt de status van allebei hieronder.',
    en: 'Logistics and Theokot each decide on their part; you can follow the status of both below.',
  },
};

/** Volledig toegekend is geen nieuws in een lijst: goedgekeurd zegt dat al. */
function listGrant(status: string, lines: Parameters<typeof reservationGrant>[0]) {
  if (status !== 'APPROVED' && status !== 'PICKED_UP' && status !== 'RETURNED') return null;
  const grant = reservationGrant(lines);
  return grant === 'full' ? null : grant;
}

export default async function ReservatiesPage({
  searchParams,
}: {
  searchParams: Promise<{ aangevraagd?: string; evenement?: string }>;
}) {
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  const t = copy[locale];
  if (!session) {
    return <LoginGate variant="reservations" returnTo="/reservaties" />;
  }

  const en = locale === 'en';
  const { aangevraagd, evenement } = await searchParams;
  const submitted = parseSubmitted(aangevraagd);
  // Enkel echte posten delen: een werkgroepaanvraag bewaart geen groupId en
  // blijft dus persoonlijk (zie deriveMemberRequester).
  const postIds = session.groups.filter((group) => group.type === 'PRAESIDIUM').map((g) => g.id);
  const [reservations, vanBookings] = await Promise.all([
    myReservations(session.user.id, postIds),
    myVanBookings(session.user.id, postIds),
  ]);

  // Wat Logistiek wijzigde sinds jij het laatst bekeek (R5). Enkel voor je eigen
  // aanvragen: een collega uit je post ziet zijn eigen merktekens.
  const changed = await unseenChanges(
    session.user.id,
    {
      reservationIds: reservations
        .filter((reservation) => reservation.user.id === session.user.id)
        .map((reservation) => reservation.id),
      transportBookingIds: vanBookings
        .filter((booking) => booking.user.id === session.user.id)
        .map((booking) => booking.id),
    },
    new Map([
      ...reservations.map(
        (reservation) => [reservation.id, reservation.requesterSeenAt] as const
      ),
      ...vanBookings.map((booking) => [booking.id, booking.requesterSeenAt] as const),
    ])
  );

  // Wat Logistiek aan je ritten veranderde (F6.11), enkel voor je eigen
  // aanvragen: een rit van een collega is zijn aanvraag.
  const teamEdits = await teamEditsForTransport(
    vanBookings
      .filter((booking) => booking.user.id === session.user.id)
      .map((booking) => ({ id: booking.id, userId: booking.user.id }))
  );

  // R2: lopend versus afgelopen. "Vandaag" telt nog als lopend.
  // `todayDateOnly` geeft de Belgische wall-clock datum als UTC-middernacht,
  // dezelfde vorm als `pickupDate`/`returnDate` in de databank; dat maakt de
  // vergelijking onafhankelijk van de timezone van de server. Voor `endAt` (een
  // echte timestamp, geen date-only) blijft vergelijken met diezelfde middernacht
  // correct: een rit die vanochtend eindigde telt nog als lopend.
  const today = todayDateOnly();
  const groupNames = new Map(session.groups.map((group) => [group.id, en ? group.nameEn : group.nameNl]));

  /** Een aanvraag van een collega draagt diens naam; bij je eigen aanvragen zegt niets dat het van jou is. */
  const requestedBy = (user: { id: string; name: string }) =>
    user.id === session.user.id ? null : (
      <Meta icon="person" label={en ? 'Requested by' : 'Aangevraagd door'}>
        {user.name}
      </Meta>
    );
  const changedTag = (id: string) =>
    changed.has(id) ? (
      <Tag tone="yellow" title={en ? 'Changed since you last looked' : 'Gewijzigd sinds je het laatst bekeek'}>
        {en ? 'Changed' : 'Gewijzigd'}
      </Tag>
    ) : null;

  type Entry = RequestItem & { day: Date; out: boolean; past: boolean };

  const reservationEntry = (reservation: (typeof reservations)[number]): Entry => {
    const past = isPastReservation(reservation, today);
    // Het depot van de provincie (D14) is materiaal dat je op /materiaal
    // aanvraagt (D15), in dezelfde aanvraag als de loods.
    const hasMaterial = reservation.lines.length > 0 || reservation.depotLines.length > 0;
    const hasDrinks = reservation.flesserkeLines.length > 0;
    const kinds: Array<Exclude<RequestKind, 'transport'>> =
      hasDrinks && hasMaterial ? ['material', 'flesserke'] : hasDrinks ? ['flesserke'] : ['material'];
    const trip = reservation.delivery ? reservation.transports[0] : undefined;
    return {
      key: reservation.id,
      kinds,
      day: reservation.pickupDate,
      out: reservation.status === 'PICKED_UP',
      past,
      node: (
        <ReservationRow
          reservation={reservation}
          kinds={kinds}
          locale={locale}
          past={past}
          group={reservation.group ? (en ? reservation.group.nameEn : reservation.group.nameNl) : null}
          tags={changedTag(reservation.id)}
          meta={
            <>
              {requestedBy(reservation.user)}
              {chargesRequester(reservation.requesterType) && reservation.totalDepositCents > 0 ? (
                <Meta>
                  {formatEuro(reservation.totalDepositCents)} {en ? 'deposit' : 'waarborg'}
                </Meta>
              ) : null}
              {reservation.delivery && !trip ? (
                <Meta icon="van" title={en ? 'Logistics is planning the trip.' : 'Logistiek plant de rit in.'}>
                  {en ? 'Delivery requested' : 'Levering gevraagd'}
                </Meta>
              ) : null}
            </>
          }
          middle={
            <>
              <ContentsLine locale={locale} lines={memberContents(reservation)} />{' '}
              {/* Deels of niet toegekend (M5), zodra er beslist is. */}
              <GrantBadge
                grant={listGrant(
                  reservation.status,
                  hasMaterial ? [...reservation.lines, ...reservation.depotLines] : reservation.flesserkeLines
                )}
                locale={locale}
              />
            </>
          }
          below={RowNotes({ memberNote: reservation.memberNote, adminNote: reservation.adminNote, trip, owner: reservation.owner, locale })}
        />
      ),
    };
  };

  const tripEntry = (booking: (typeof vanBookings)[number]): Entry => {
    const past = isPastBooking(booking, today);
    const eventName = booking.event?.name;
    return {
      key: booking.id,
      kinds: ['transport'],
      day: new Date(`${toBrusselsDateValue(booking.startAt)}T00:00:00.000Z`),
      out: false,
      past,
      node: (
        <TripRow
          trip={booking}
          status={booking.status}
          locale={locale}
          past={past}
          group={booking.groupId ? groupNames.get(booking.groupId) : null}
          tags={changedTag(booking.id)}
          meta={
            <>
              {eventName && eventName !== booking.purpose ? (
                <Meta icon="event" label={en ? 'Event' : 'Evenement'}>
                  {eventName}
                </Meta>
              ) : null}
              {requestedBy(booking.user)}
              {chargesRequester(booking.requesterType) ? (
                <Meta label={en ? 'Price' : 'Prijs'}>{formatPriceCents(booking.priceCents, locale)}</Meta>
              ) : null}
            </>
          }
          below={RowNotes({
            memberNote: booking.memberNote,
            adminNote: booking.adminNote,
            changes: teamEdits.get(booking.id),
            locale,
          })}
        />
      ),
    };
  };

  const entries = [...reservations.map(reservationEntry), ...vanBookings.map(tripEntry)];
  const current = entries.filter((entry) => !entry.past).sort((a, b) => a.day.getTime() - b.day.getTime());
  const past = entries.filter((entry) => entry.past).sort((a, b) => b.day.getTime() - a.day.getTime());

  // Eerst wat al weg is en terug moet, dan per week wat er komt. Wat vorige week
  // begon en nog loopt, hoort bij deze week.
  const thisWeek = startOfWeek(today);
  const groups: RequestGroup[] = [];
  const add = (key: string, title: string, note: string | undefined, entry: Entry) => {
    const group = groups.find((candidate) => candidate.key === key);
    if (group) group.items.push(entry);
    else groups.push({ key, title, note, items: [entry] });
  };
  for (const entry of current.filter((candidate) => candidate.out)) {
    add('out', en ? 'On loan now' : 'Nu uitgeleend', undefined, entry);
  }
  for (const entry of current.filter((candidate) => !candidate.out)) {
    const monday = startOfWeek(entry.day < thisWeek ? thisWeek : entry.day);
    add(monday.toISOString(), weekTitle(monday, locale), weekRange(monday, locale), entry);
  }
  const months: RequestGroup[] = [];
  for (const entry of past) {
    const title = monthTitle(entry.day, locale, { dateOnly: true });
    const month = months.find((candidate) => candidate.key === title);
    if (month) month.items.push(entry);
    else months.push({ key: title, title, items: [entry] });
  }

  return (
    <PageShell
      title={
        <>
          {t.pageReservationsTitle} {t.pageReservationsAccent}
        </>
      }
      intro={
        postIds.length > 0
          ? en
            ? 'Also shows what the rest of your post requested, so the same thing is not booked twice.'
            : 'Toont ook wat de rest van je post aanvroeg, zodat hetzelfde niet twee keer geboekt wordt.'
          : undefined
      }
    >
      <Stack>
        {submitted ? (
          <Notice
            tone="success"
            icon="check"
            role="status"
            title={
              submitted === 'beide'
                ? en
                  ? 'Your two requests have been submitted.'
                  : 'Je twee aanvragen zijn ingediend.'
                : en
                  ? 'Your request has been submitted.'
                  : 'Je aanvraag is ingediend.'
            }
            action={
              evenement ? (
                <TextLink href="/evenementen">{en ? 'The new event' : 'Naar het nieuwe evenement'}</TextLink>
              ) : undefined
            }
          >
            {SUBMITTED_TEXT[submitted][locale]}
          </Notice>
        ) : null}

        {entries.length === 0 ? (
          <Empty
            action={
              <span className="flex flex-wrap gap-2">
                <ButtonLink href="/materiaal" size="small" icon="material">
                  {t.homeMaterial}
                </ButtonLink>
                <ButtonLink href="/vervoer" size="small" variant="light" icon="van">
                  {en ? 'Request a trip' : 'Rit aanvragen'}
                </ButtonLink>
                {requestsAsExternal(session) ? null : (
                  <ButtonLink href="/flesserke" size="small" variant="light" icon="bottle">
                    {t.navFlesserke}
                  </ButtonLink>
                )}
              </span>
            }
          >
            {en ? 'No requests yet.' : 'Nog geen aanvragen.'}
          </Empty>
        ) : (
          <RequestList groups={groups} past={months} en={en} />
        )}
      </Stack>
    </PageShell>
  );
}
