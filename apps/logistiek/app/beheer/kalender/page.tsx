import type { ReactNode } from 'react';
import { ContentsLine } from '@/components/request-rows';
import { prisma } from '@vtk/db';
import {
  AdminHead,
  ButtonLink,
  Empty,
  Group,
  GroupTitle,
  IconLink,
  Meta,
  Panel,
  Progress,
  RouteLine,
  Row,
  SegLinks,
  Stack,
  Tag,
  Tile,
  Who,
} from '@/components/kit';
import { driverColorVar } from '@/lib/driver-colors';
import { requireManage } from '@/lib/session';
import { vehicleIconName } from '@/lib/vehicle-icon';
import {
  dayPartLabel,
  formatDateRange,
  parseDateOnly,
  requesterLabel,
  startOfWeek,
  toDateInputValue,
  todayDateOnly,
  tripEventName,
  tripTitle,
} from '@/lib/uitleen';
import { activeVehicles, adminAgenda, driverColorOverrides } from '@/lib/uitleen-server';
import { WeekDownloadButton } from '@/components/week-download-button';
import { KalenderFilters } from './kalender-filters';
import { WeekView } from './week-view';
import type { IconName } from '@/components/logistics-icon';
import { prepareProgress } from '@/lib/prepare-progress';
import {
  CALENDAR_KINDS,
  CONTENT_ICONS,
  CONTENT_LABELS,
  KIND_LABELS,
  contentKind,
  type CalendarKind,
} from './kalender-kinds';
import { beheerRequestHref } from '@/lib/request-href';

export const metadata = { title: 'Kalender' };

const DEFAULT_DAYS = 30;
const PRESET_DAYS = [7, 30, 90];

/** Grens tegen een verkeerd getypt jaartal in de datumvelden. */
const MAX_DAYS = 400;

const DAY_MS = 24 * 60 * 60 * 1000;

const timeFormatter = new Intl.DateTimeFormat('nl-BE', {
  timeZone: 'Europe/Brussels',
  hour: '2-digit',
  minute: '2-digit',
});

const dayTitle = new Intl.DateTimeFormat('nl-BE', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });

const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Brussels',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function parseKinds(value: string | undefined): CalendarKind[] {
  if (value === undefined) return [...CALENDAR_KINDS];
  const parts = value
    .split(',')
    .filter((part): part is CalendarKind => (CALENDAR_KINDS as readonly string[]).includes(part));
  return parts;
}

/** Het gekozen bereik, met vandaag + 30 dagen als standaard. */
function parseRange(van: string | undefined, tot: string | undefined) {
  const today = todayDateOnly();
  const from = (van && parseDateOnly(van)) || today;
  const fallbackTo = new Date(from.getTime() + DEFAULT_DAYS * DAY_MS);
  let to = (tot && parseDateOnly(tot)) || fallbackTo;
  if (to < from) to = from;
  if (to.getTime() - from.getTime() > MAX_DAYS * DAY_MS) {
    to = new Date(from.getTime() + MAX_DAYS * DAY_MS);
  }
  return { from, to };
}

/**
 * Lijst of week (M19, M22). De lijst blijft de standaard: daarmee stapt een
 * shift de loods in. De week is om overlap te zien voor je goedkeurt.
 */
function ViewSwitch({ view, week }: { view: 'lijst' | 'week'; week?: Date }) {
  return (
    <SegLinks
      label="Weergave"
      active={view}
      items={[
        { key: 'lijst', label: 'Lijst per dag', icon: 'checklist', href: '/beheer/kalender' },
        {
          key: 'week',
          label: 'Week met krapte',
          icon: 'planning',
          href: `/beheer/kalender?weergave=week${week ? `&week=${toDateInputValue(week)}` : ''}`,
        },
      ]}
    />
  );
}

/** Eén regel op een dag: een afhaling, een teruggave of een rit. */
type Entry = {
  key: string;
  kind: CalendarKind;
  href: string;
  icon: IconName;
  /** De evenementnaam, of waarvoor de rit dient. */
  title: string;
  /** De post of werkgroep, of de naam van een externe. */
  requester: string;
  /** Het uur van een rit, of het dagdeel; null wanneer er geen afgesproken is. */
  time: string | null;
  meta: ReactNode;
  middle: ReactNode;
  side: ReactNode;
};

type Granted = { quantity: number; itemName: string };

export default async function BeheerKalenderPage({
  searchParams,
}: {
  searchParams: Promise<{
    soort?: string;
    voertuig?: string;
    van?: string;
    tot?: string;
    weergave?: string;
    week?: string;
  }>;
}) {
  await requireManage();
  const { soort, voertuig, van, tot, weergave, week } = await searchParams;

  if (weergave === 'week') {
    // Elke dag in de URL wordt de maandag van haar week.
    const parsed = week ? parseDateOnly(week) : null;
    const monday = startOfWeek(parsed ?? todayDateOnly());
    return <WeekView monday={monday} viewSwitch={<ViewSwitch view="week" />} />;
  }

  const kinds = parseKinds(soort);
  const vehicleFilter = voertuig ? voertuig.split(',').filter(Boolean) : [];
  const { from, to } = parseRange(van, tot);

  const [agenda, vehicles, driverColors] = await Promise.all([
    adminAgenda(from, to),
    activeVehicles(),
    driverColorOverrides(),
  ]);

  // Wat uit het depot van de provincie komt, zit niet in `adminAgenda`; zonder dit
  // zou een aanvraag met enkel depotmateriaal hier een lege regel zijn.
  const depotLines = await prisma.uitleenDepotLine.findMany({
    where: {
      reservationId: { in: [...agenda.pickups, ...agenda.returns].map((reservation) => reservation.id) },
      lineStatus: { not: 'REJECTED' },
    },
    select: { reservationId: true, quantity: true, itemName: true },
  });
  const depotOf = (id: string) => depotLines.filter((line) => line.reservationId === id);

  const byDay = new Map<string, Entry[]>();

  function push(day: Date, entry: Entry) {
    if (!kinds.includes(entry.kind)) return;
    const key = day.toISOString().slice(0, 10);
    const list = byDay.get(key) ?? [];
    list.push(entry);
    byDay.set(key, list);
  }

  // Wat niet toegekend is (M3), gaat die dag ook niet mee; het hoort dus niet in
  // de daglijst waarmee een shift de loods in stapt.
  const grantedOf = <Line extends Granted & { lineStatus: string }>(reservation: { lines: Line[] }) =>
    reservation.lines.filter((line) => line.lineStatus !== 'REJECTED');

  function requestEntry(reservation: (typeof agenda.pickups)[number], kind: 'afhaling' | 'terugbrengen'): Entry {
    const granted = grantedOf(reservation);
    const depot = depotOf(reservation.id);
    const content = contentKind({ ...reservation, lines: granted });
    // Enkel zolang de aanvraag nog moet vertrekken: daarna is klaarzetten
    // geschiedenis, net als op de detailpagina.
    const prepared =
      kind === 'afhaling' && reservation.status === 'APPROVED' && granted.length > 0
        ? prepareProgress(reservation.lines)
        : null;
    return {
      key: `${kind}-${reservation.id}`,
      kind,
      href: beheerRequestHref(reservation),
      icon: kind === 'afhaling' ? 'box' : 'undo',
      title: reservation.eventName,
      requester: requesterLabel(reservation),
      time: dayPartLabel(kind === 'afhaling' ? reservation.pickupPart : reservation.returnPart),
      meta: (
        <>
          <Meta icon="person" label="Aanvrager">
            {reservation.user.name}
          </Meta>
          {/* Materiaal, flesserke of allebei (F3), en het depot ernaast. */}
          {content
            ? CONTENT_ICONS[content].map((icon) => (
                <Meta key={icon} icon={icon}>
                  {CONTENT_LABELS[icon === 'bottle' ? 'flesserke' : 'materiaal']}
                </Meta>
              ))
            : null}
          {depot.length > 0 ? <Meta icon="building">Depot</Meta> : null}
        </>
      ),
      middle: <ContentsLine locale="nl" lines={[...granted, ...depot, ...reservation.flesserkeLines]} />,
      side: prepared ? <Progress value={prepared.done} total={prepared.total} label="klaargezet" /> : null,
    };
  }

  for (const reservation of agenda.pickups) push(reservation.pickupDate, requestEntry(reservation, 'afhaling'));
  for (const reservation of agenda.returns) push(reservation.returnDate, requestEntry(reservation, 'terugbrengen'));
  for (const booking of agenda.vanBookings) {
    if (vehicleFilter.length > 0 && !vehicleFilter.includes(booking.vehicleId)) continue;
    const day = new Date(`${dayKeyFormatter.format(booking.startAt)}T00:00:00.000Z`);
    const event = tripEventName(booking);
    const title = tripTitle(booking);
    push(day, {
      key: `rit-${booking.id}`,
      kind: 'vervoer',
      // Naar de rit zelf en niet naar de kale lijst (S3): die lijst kan twintig
      // ritten lang zijn, en dan begint het zoeken pas na de klik.
      href: `/beheer/vervoer?rit=${booking.id}#rit-${booking.id}`,
      icon: vehicleIconName(booking.vehicle),
      title,
      requester: requesterLabel(booking),
      time: `${timeFormatter.format(booking.startAt)}-${timeFormatter.format(booking.endAt)}`,
      meta: (
        <>
          <Meta>{booking.vehicle.nameNl}</Meta>
          {/* De titel zegt waarvoor de rit dient; bij welk evenement, is op een
              drukke dag het onderscheid. */}
          {event && event !== title ? (
            <Meta icon="event" label="Evenement">
              {event}
            </Meta>
          ) : null}
          <Meta icon="person" label="Aanvrager">
            {booking.user.name}
          </Meta>
        </>
      ),
      middle: <RouteLine pickup={booking.pickupAddress} destination={booking.destination} />,
      side: (
        <Who
          name={booking.driver?.name}
          color={booking.driver ? driverColorVar(booking.driver.id, driverColors) : undefined}
          empty="Nog geen chauffeur"
          label="Chauffeur"
        />
      ),
    });
  }

  const days = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));
  const todayKey = toDateInputValue(todayDateOnly());

  const spanDays = Math.round((to.getTime() - from.getTime()) / DAY_MS);
  const presetDays = from.getTime() === todayDateOnly().getTime() && PRESET_DAYS.includes(spanDays) ? spanDays : null;

  // Wat er niet getoond wordt, zodat de lege lijst niet als "niets gepland" leest.
  const hiddenKinds = CALENDAR_KINDS.filter((kind) => !kinds.includes(kind));
  const hiddenNote = [
    hiddenKinds.length > 0 ? hiddenKinds.map((k) => KIND_LABELS[k].toLowerCase()).join(' en ') : null,
    vehicleFilter.length > 0 && kinds.includes('vervoer')
      ? `enkel ${vehicles
          .filter((v) => vehicleFilter.includes(v.id))
          .map((v) => v.nameNl)
          .join(', ')}`
      : null,
  ].filter(Boolean);

  return (
    <Stack>
      <AdminHead title="Kalender" note={formatDateRange(from, to)} actions={<ViewSwitch view="lijst" week={from} />} />

      <KalenderFilters
        vehicles={vehicles.map((v) => ({ id: v.id, name: v.nameNl, icon: vehicleIconName(v) }))}
        kinds={kinds}
        vehicleIds={vehicleFilter}
        from={toDateInputValue(from)}
        to={toDateInputValue(to)}
        presetDays={presetDays}
      />

      <div className="flex flex-wrap items-center gap-2">
        {/* M15: de week waarin het gekozen bereik begint. */}
        <WeekDownloadButton day={from} />
        {/* Afdrukken en aantikken per dag en per evenement staat in Logikot (M28). */}
        <ButtonLink
          variant="light"
          icon="checklist"
          href={`/beheer/logikot?week=${toDateInputValue(startOfWeek(from))}`}
        >
          Logikot
        </ButtonLink>
        <ButtonLink variant="light" icon="planning" href="/beheer/vervoer/week">
          Weekoverzicht transport
        </ButtonLink>
      </div>

      {days.length === 0 ? (
        <Empty>
          Niets gepland in deze periode
          {hiddenNote.length > 0 ? ` (${hiddenNote.join('; ')} staan uit)` : ''}.
        </Empty>
      ) : (
        <>
          {days.map(([key, entries]) => {
            const title = dayTitle.format(new Date(`${key}T00:00:00.000Z`));
            return (
              <Group key={key} labelledBy={`dag-${key}`}>
                <GroupTitle
                  id={`dag-${key}`}
                  as="h3"
                  title={
                    <>
                      {key === todayKey ? (
                        <span className="self-center">
                          <Tag tone="yellow">Vandaag</Tag>
                        </span>
                      ) : null}
                      <span className="first-letter:uppercase">{title}</span>
                    </>
                  }
                  count={entries.length}
                  // De hele shift op één stapel papier; enkel waar die dag ook echt
                  // iets af te halen valt.
                  action={
                    entries.some((entry) => entry.kind === 'afhaling') ? (
                      <IconLink
                        icon="print"
                        href={`/beheer/aanvragen/print?datum=${key}`}
                        label="Print alle afhalingen van deze dag"
                        srLabel={`Print alle afhalingen van ${title}`}
                      />
                    ) : null
                  }
                />
                <Panel>
                  {entries.map((entry) => (
                    <Row
                      key={entry.key}
                      href={entry.href}
                      lead={<Tile icon={entry.icon} tone={entry.kind === 'afhaling' ? 'yellow' : undefined} />}
                      title={entry.title}
                      tags={<Tag srPrefix="voor ">{entry.requester}</Tag>}
                      meta={
                        <>
                          {/* Bij een rit zeggen het voertuig en de route het al. */}
                          {entry.kind === 'vervoer' ? (
                            <span className="sr-only">{KIND_LABELS.vervoer}</span>
                          ) : (
                            <Meta strong>{KIND_LABELS[entry.kind]}</Meta>
                          )}
                          {entry.time ? (
                            <Meta strong icon="clock">
                              {entry.time}
                            </Meta>
                          ) : null}
                          {entry.meta}
                        </>
                      }
                      middle={entry.middle}
                      side={entry.side}
                    />
                  ))}
                </Panel>
              </Group>
            );
          })}
        </>
      )}
    </Stack>
  );
}
