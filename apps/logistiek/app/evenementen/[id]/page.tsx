import { notFound } from 'next/navigation';
import { LoginGate } from '@/components/login-gate';
import {
  BackLink,
  ButtonLink,
  Empty,
  Group,
  GroupTitle,
  LogisticsNote,
  Meta,
  Panel,
  Stack,
  Tag,
} from '@/components/kit';
import { PageShell } from '@/components/page-shell';
import { ContentsLine, ReservationRow, TripRow, type RequestKind } from '@/components/request-rows';
import { memberFlesserkeLines } from '@/lib/flesserke-decision';
import { getSession } from '@/lib/session';
import { formatEventMoment, toBrusselsDateValue, toBrusselsTimeValue } from '@/lib/uitleen';
import { memberEvent } from '@/lib/uitleen-server';
import { getLocale } from '@/lib/i18n';
import { EventExtraItems } from './extra-items';
import { MemberEventForm } from './event-form';
import { EventCollectGoNumbers } from './collectgo-numbers';
import { collectGoNumbersForEvent } from '@/lib/member-collectgo-server';
import { localizedTitle } from '@/lib/page-title';

export const generateMetadata = localizedTitle({ nl: 'Evenement', en: 'Event' });

/**
 * Eén evenement, voor de aanvrager (E1).
 *
 * Alles wat eronder hangt op één scherm, plus de gegevens die de aanvrager zelf
 * het best weet. Wat er per aanvraag gebeurt (goedkeuren, afhalen, betalen)
 * blijft op de detailpagina van die aanvraag; dit scherm is de koepel, geen
 * tweede beheerscherm.
 */
export default async function EvenementDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  if (!session) return <LoginGate variant="reservations" returnTo={`/evenementen/${id}`} />;
  const en = locale === 'en';
  const event = await memberEvent(
    id,
    session.user.id,
    session.groups.map((group) => group.id)
  );
  if (!event) notFound();
  // M29: het Collect&Go-nummer per aanvraag, ook na het afhalen. Na
  // `memberEvent`: die beslist of dit lid het evenement mag zien.
  const collectGoRequests = await collectGoNumbersForEvent(event.id);

  const moment = formatEventMoment(event, locale);

  // Materiaal, drank en ritten in één lijst op hun eerste dag, zoals op "Mijn
  // aanvragen". Een aanvraag met allebei staat er één keer.
  const requests = [
    ...event.reservations.map((reservation) => {
      const hasMaterial = reservation.lines.length > 0 || reservation.depotLines.length > 0;
      const hasDrinks = reservation.flesserkeLines.length > 0;
      const kinds: Array<Exclude<RequestKind, 'transport'>> =
        hasDrinks && hasMaterial ? ['material', 'flesserke'] : hasDrinks ? ['flesserke'] : ['material'];
      const drinks = memberFlesserkeLines(reservation.status, reservation.flesserkeLines);
      return {
        kinds: kinds as RequestKind[],
        at: reservation.pickupDate.getTime(),
        row: (
          <ReservationRow
            key={reservation.id}
            reservation={reservation}
            kinds={kinds}
            named={false}
            locale={locale}
            tile="month"
            past={['RETURNED', 'REJECTED', 'CANCELLED'].includes(reservation.status)}
            meta={
              <Meta icon="person" label={en ? 'Requested by' : 'Aangevraagd door'}>
                {reservation.user.name}
              </Meta>
            }
            middle={
              <ContentsLine
                locale={locale}
                lines={[
                  ...reservation.lines,
                  ...reservation.depotLines.map((line) => ({ ...line, itemName: `${line.itemName} (depot)` })),
                  ...(drinks.granted.length > 0 ? drinks.granted : drinks.refused).map((line) => ({
                    ...line,
                    quantity: line.shown,
                  })),
                ]}
              />
            }
          />
        ),
      };
    }),
    ...event.transport.map((booking) => ({
      kinds: ['transport'] as RequestKind[],
      at: booking.startAt.getTime(),
      row: (
        <TripRow
          key={booking.id}
          trip={booking}
          status={booking.status}
          locale={locale}
          tile="month"
          past={['COMPLETED', 'REJECTED', 'CANCELLED'].includes(booking.status)}
          tags={
            booking.tripLeg ? (
              <Tag>
                {booking.tripLeg === 'HEEN' ? (en ? 'outbound' : 'heen') : en ? 'return' : 'terug'}
              </Tag>
            ) : null
          }
          meta={
            <Meta icon="driver" label={en ? 'Driver' : 'Chauffeur'}>
              {booking.driver?.name ?? (en ? 'no driver yet' : 'nog geen chauffeur')}
            </Meta>
          }
        />
      ),
    })),
  ].sort((a, b) => a.at - b.at);

  // Enkel wat er nog niet is: wie al materiaal vroeg, past die aanvraag aan.
  const missing = (
    [
      { kind: 'material', href: '/materiaal', icon: 'material', label: en ? 'Request equipment' : 'Materiaal aanvragen' },
      { kind: 'flesserke', href: '/flesserke', icon: 'bottle', label: en ? 'Request drinks' : 'Flesserke aanvragen' },
      { kind: 'transport', href: '/vervoer', icon: 'van', label: en ? 'Request a trip' : 'Een rit aanvragen' },
    ] as const
  ).filter((option) => !requests.some((request) => request.kinds.includes(option.kind)));
  const missingLinks =
    missing.length > 0 ? (
      <div className="flex flex-wrap gap-2">
        {missing.map((option) => (
          <ButtonLink key={option.kind} href={option.href} size="small" variant="light" icon={option.icon}>
            {option.label}
          </ButtonLink>
        ))}
      </div>
    ) : null;

  return (
    <PageShell
      kicker={<BackLink href="/evenementen">{en ? 'My events' : 'Mijn evenementen'}</BackLink>}
      title={event.name}
      intro={[moment, event.location].filter(Boolean).join(', ') || undefined}
    >
      <Stack>
        {/* Van Logistiek, dus niet in het formulier: de aanvrager kan ze niet wijzigen. */}
        {event.note ? <LogisticsNote locale={locale}>{event.note}</LogisticsNote> : null}

        <Group labelledBy="aangevraagd">
          <GroupTitle id="aangevraagd" title={en ? 'What is requested' : 'Wat er aangevraagd is'} />
          {requests.length > 0 ? (
            <Panel>{requests.map((request) => request.row)}</Panel>
          ) : (
            <Empty>{en ? 'Nothing requested yet.' : 'Nog niets aangevraagd.'}</Empty>
          )}
          {missingLinks}
        </Group>

        <div className="grid items-start gap-[22px] lg:grid-cols-2">
          <div className="grid min-w-0 gap-[22px]">
            <EventExtraItems
              eventId={event.id}
              en={en}
              items={event.extraItems.map((item) => ({
                id: item.id,
                source: item.source,
                itemName: item.itemName,
                quantity: item.quantity,
                note: item.note,
              }))}
            />
            <EventCollectGoNumbers requests={collectGoRequests} locale={locale} />
          </div>
          <MemberEventForm
            en={en}
            event={{
              id: event.id,
              location: event.location ?? '',
              startDate: event.startAt ? toBrusselsDateValue(event.startAt) : '',
              startTime: event.startAt && event.startTimeKnown ? toBrusselsTimeValue(event.startAt) : '',
              endDate: event.endAt ? toBrusselsDateValue(event.endAt) : '',
              endTime: event.endAt ? toBrusselsTimeValue(event.endAt) : '',
              expectedAttendance: event.expectedAttendance === null ? '' : String(event.expectedAttendance),
            }}
          />
        </div>
      </Stack>
    </PageShell>
  );
}
