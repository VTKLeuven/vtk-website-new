import type { ReactNode } from 'react';
import Link from '@vtk/ui/link';
import {
  AdminHead,
  ButtonLink,
  Empty,
  FoldGroup,
  FoldRow,
  Group,
  GroupTitle,
  Meta,
  Notice,
  Panel,
  PeriodNav,
  Stack,
  Status,
  Tag,
  TextLink,
  Tile,
  Toolbar,
  ToolbarGroup,
} from '@/components/kit';
import {
  dayPartLabel,
  formatDateRange,
  isoWeekNumber,
  requesterLabel,
  startOfWeek,
  toDateInputValue,
  todayDateOnly,
} from '@/lib/uitleen';
import { weekOverview, type WeekReservation } from '@/lib/uitleen-server';
import { WeekDownloadButton } from '@/components/week-download-button';
import { LogisticsIcon } from '@/components/logistics-icon';
import { CONTENT_ICONS, CONTENT_LABELS, contentKind } from './kalender-kinds';
import { beheerRequestHref } from '@/lib/request-href';

/**
 * De weekweergave van `/beheer/kalender` (M19, M22): elke aanvraag als balk van
 * afhalen tot terugbrengen over zeven dagkolommen, gegroepeerd per evenement,
 * en daaronder de krapte per item. Zie `docs/design-decisions.md`, "Eén
 * weekoverzicht van aanvragen en krapte".
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const dayHead = new Intl.DateTimeFormat('nl-BE', { timeZone: 'UTC', weekday: 'short', day: 'numeric' });
const shortDate = new Intl.DateTimeFormat('nl-BE', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

const STATUS_LABELS: Record<string, string | null> = {
  REQUESTED: 'Nog niet goedgekeurd',
  APPROVED: null,
  PICKED_UP: 'Afgehaald',
  RETURNED: 'Teruggebracht',
};

function weekHref(monday: Date) {
  return `/beheer/kalender?weergave=week&week=${toDateInputValue(monday)}`;
}

function dayIndex(monday: Date, day: Date) {
  return Math.round((day.getTime() - monday.getTime()) / DAY_MS);
}

/** De dagen waarop iets loopt, geknipt op de week: kolommen 1 tot en met 7. */
function columns(monday: Date, from: Date, to: Date) {
  const start = Math.max(0, dayIndex(monday, from));
  const end = Math.min(6, dayIndex(monday, to));
  return { start: start + 1, end: end + 2 };
}

/** "ma 21 dec" en, waar er een is, het dagdeel erachter. */
function dateWithPart(day: Date, part: string | null) {
  const label = dayPartLabel(part);
  return label ? `${shortDate.format(day)}, ${label.toLowerCase()}` : shortDate.format(day);
}

/** De lege dagkolommen achter de balken, zodat je ziet welke dag een balk raakt. */
function DayGrid({ todayIndex }: { todayIndex: number }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden grid-cols-7 md:grid">
      {Array.from({ length: 7 }, (_, index) => (
        <div
          key={index}
          className={`border-l border-vtk-navy/10 first:border-l-0 ${index === todayIndex ? 'bg-vtk-warn-soft' : ''}`}
        />
      ))}
    </div>
  );
}

function RequestBar({
  reservation,
  monday,
  sunday,
  showEventName,
  short,
}: {
  reservation: WeekReservation;
  monday: Date;
  sunday: Date;
  showEventName: boolean;
  /** Zit deze aanvraag in een item dat niet past? */
  short: boolean;
}) {
  const { start, end } = columns(monday, reservation.pickupDate, reservation.returnDate);
  const before = reservation.pickupDate < monday;
  const after = reservation.returnDate > sunday;
  const status = STATUS_LABELS[reservation.status] ?? null;
  const open = reservation.status === 'REQUESTED';
  const done = reservation.status === 'RETURNED';
  const content = contentKind({
    lines: reservation.lines.filter((line) => line.lineStatus !== 'REJECTED'),
    flesserkeLines: reservation.flesserkeLines,
  });
  const period = `${dateWithPart(reservation.pickupDate, reservation.pickupPart)} tot ${dateWithPart(
    reservation.returnDate,
    reservation.returnPart
  )}`;

  return (
    <li
      className="relative col-span-7 md:[grid-column:var(--bar-start)/var(--bar-end)]"
      style={{ '--bar-start': start, '--bar-end': end } as React.CSSProperties}
    >
      <Link
        href={beheerRequestHref(reservation)}
        className={`mx-1 grid gap-0.5 rounded-[10px] border px-3 py-2 text-[13px] leading-5 transition hover:border-vtk-navy/60 ${
          short
            ? 'border-vtk-danger-line bg-vtk-danger-soft'
            : open
              ? 'border-dashed border-vtk-navy/50 bg-vtk-surface'
              : done
                ? 'border-vtk-navy/10 bg-vtk-surface-2 text-vtk-muted'
                : 'border-transparent bg-vtk-paper-2'
        } ${before ? 'md:ml-0 md:rounded-l-none md:border-l-0' : ''} ${after ? 'md:mr-0 md:rounded-r-none md:border-r-0' : ''}`}
      >
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-semibold text-vtk-ink">
          {content ? (
            <span className="inline-flex items-center gap-0.5 text-vtk-muted" title={CONTENT_LABELS[content]}>
              {CONTENT_ICONS[content].map((icon) => (
                <LogisticsIcon key={icon} name={icon} className="h-3.5 w-3.5" />
              ))}
            </span>
          ) : null}
          <span>{requesterLabel(reservation)}</span>
          {content ? <span className="sr-only">, {CONTENT_LABELS[content]}</span> : null}
        </span>
        {showEventName ? <span className="text-vtk-body">{reservation.eventName}</span> : null}
        {/* Op een telefoon is er geen raster: daar staan de datums uitgeschreven. */}
        <span className="text-vtk-muted md:sr-only">{period}</span>
        {before || after ? (
          <span className="hidden text-vtk-muted md:block">
            {before ? `sinds ${shortDate.format(reservation.pickupDate)}` : null}
            {before && after ? ', ' : null}
            {after ? `tot ${shortDate.format(reservation.returnDate)}` : null}
          </span>
        ) : null}
        {/* Enkel krapte is een label; de rest blijft tekst, zodat ze eruit springt. */}
        {status || short ? (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {short ? (
              <Tag tone="danger" icon="alert">
                Krapte
              </Tag>
            ) : null}
            {status ? (
              <span className={`text-xs font-semibold ${open ? 'text-vtk-warn' : 'text-vtk-muted'}`}>{status}</span>
            ) : null}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

type GroupEvent = Awaited<ReturnType<typeof weekOverview>>['events'][number];

/** Wanneer het evenement loopt, als Belgische datums. */
function eventDays(event: GroupEvent) {
  if (!event.startAt) return null;
  const from = todayDateOnly(event.startAt);
  const to = event.endAt ? todayDateOnly(event.endAt) : from;
  return { from, to: to < from ? from : to };
}

export async function WeekView({ monday, viewSwitch }: { monday: Date; viewSwitch: ReactNode }) {
  const sunday = new Date(monday.getTime() + 6 * DAY_MS);
  const days = Array.from({ length: 7 }, (_, index) => new Date(monday.getTime() + index * DAY_MS));
  const today = todayDateOnly();
  const todayIndex = dayIndex(monday, today);
  const thisMonday = startOfWeek();

  const { reservations, events, shortages, flesserkeShortages } = await weekOverview(monday, sunday);

  const shortIds = new Set(
    [...shortages, ...flesserkeShortages]
      .filter((item) => !item.fits)
      .flatMap((item) => item.requests.map((entry) => entry.reservation.id))
  );

  // Eerst de evenementen op hun startdag, dan wat geen datum heeft, en de
  // aanvragen zonder evenement als laatste groep.
  const sortedEvents = events
    .slice()
    .sort(
      (a, b) =>
        (a.startAt?.getTime() ?? Number.MAX_SAFE_INTEGER) - (b.startAt?.getTime() ?? Number.MAX_SAFE_INTEGER) ||
        a.name.localeCompare(b.name, 'nl')
    );
  const eventIds = new Set(sortedEvents.map((event) => event.id));
  const groups = [
    ...sortedEvents.map((event) => ({
      key: event.id,
      event,
      reservations: reservations.filter((reservation) => reservation.eventId === event.id),
    })),
    {
      key: 'zonder',
      event: null,
      reservations: reservations.filter((reservation) => !reservation.eventId || !eventIds.has(reservation.eventId)),
    },
  ].filter((group) => group.event || group.reservations.length > 0);

  const isThisWeek = monday.getTime() === thisMonday.getTime();

  const materialNote = (item: (typeof shortages)[number]) =>
    // Enkel zinvol als er iets goedgekeurd is: zonder dat stond hier "0 nodig",
    // wat verbergt dat de open aanvragen elk apart al te veel kunnen vragen.
    !item.fits && item.fitsWithoutOpen && item.requests.some((request) => !request.open)
      ? `Zonder de open aanvragen ${item.neededApproved} nodig: past wel.`
      : null;
  const rows: ShortageView[] = [
    ...shortages.map((item) => ({
      key: item.itemId,
      kind: 'materiaal' as const,
      name: item.itemName,
      needed: item.needed,
      stock: item.stock,
      fits: item.fits,
      note: materialNote(item),
      neededLabel: 'tegelijk nodig',
      requests: item.requests,
    })),
    ...flesserkeShortages.map((item) => ({
      key: `f-${item.itemId}`,
      kind: 'flesserke' as const,
      name: item.itemName,
      needed: item.needed,
      stock: item.stock,
      fits: item.fits,
      note: 'Flesserke heeft geen periode: alle lopende aanvragen tellen.',
      neededLabel: 'gereserveerd',
      requests: item.requests,
    })),
  ];
  const tooFew = rows.filter((row) => !row.fits);
  const fitting = rows.filter((row) => row.fits);

  return (
    <Stack>
      <AdminHead
        title="Kalender"
        note={`Week ${isoWeekNumber(monday)}, ${formatDateRange(monday, sunday)}`}
        actions={viewSwitch}
      />

      <Toolbar>
        <PeriodNav
          label="Week kiezen"
          previous={{ href: weekHref(new Date(monday.getTime() - 7 * DAY_MS)), label: 'Vorige week' }}
          current={{ href: weekHref(thisMonday), label: 'Deze week', active: isThisWeek }}
          next={{ href: weekHref(new Date(monday.getTime() + 7 * DAY_MS)), label: 'Volgende week' }}
        />
        <ToolbarGroup>
          <WeekDownloadButton day={monday} />
          {/* Afdrukken en aantikken per dag en per evenement staat in Logikot (M28). */}
          <ButtonLink variant="light" icon="checklist" href={`/beheer/logikot?week=${toDateInputValue(monday)}`}>
            Logikot
          </ButtonLink>
        </ToolbarGroup>
      </Toolbar>

      {/* Wat niet past, is de reden om deze weergave te openen: dat staat dus
          boven de balken, en wat wel past, dicht eronder. */}
      <Group labelledBy="week-krapte">
        <GroupTitle
          id="week-krapte"
          as="h3"
          title="Krapte"
          note={
            tooFew.length > 0
              ? `${tooFew.length} ${tooFew.length === 1 ? 'item past' : 'items passen'} niet. Open aanvragen tellen mee, afgewezen lijnen niet.`
              : 'Open aanvragen tellen mee, afgewezen lijnen niet.'
          }
        />
        {tooFew.length > 0 ? (
          <Panel label="Items die niet passen">
            {tooFew.map((row) => (
              <ShortageRow key={row.key} row={row} />
            ))}
          </Panel>
        ) : (
          <Notice size="small" tone="success" icon="check" title="Alles past.">
            {rows.length === 0 ? ' Geen item zit deze week in meer dan één aanvraag.' : null}
          </Notice>
        )}
        {fitting.length > 0 ? (
          <FoldGroup title="Past wel" count={fitting.length} note="er is genoeg voor elke aanvraag">
            <Panel label="Items die passen">
              {fitting.map((row) => (
                <ShortageRow key={row.key} row={row} />
              ))}
            </Panel>
          </FoldGroup>
        ) : null}
      </Group>

      <Group labelledBy="week-aanvragen">
        <GroupTitle id="week-aanvragen" as="h3" title="Aanvragen per evenement" count={reservations.length} />

        {groups.length === 0 ? <Empty>Geen aanvragen en geen evenementen in deze week.</Empty> : null}

        {groups.length > 0 ? (
          <div className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface max-md:overflow-hidden">
            {/* De dagkoppen, enkel waar er kolommen zijn. */}
            <div
              aria-hidden="true"
              className="sticky top-[var(--vtk-header-height)] z-10 hidden grid-cols-7 rounded-t-[18px] border-b border-vtk-navy/10 bg-vtk-surface md:grid"
            >
              {days.map((day, index) => (
                <div
                  key={index}
                  className={`border-l border-vtk-navy/10 px-3 py-2.5 text-[13px] tabular-nums first:border-l-0 ${
                    index === todayIndex ? 'font-bold text-vtk-ink' : 'font-medium text-vtk-muted'
                  }`}
                >
                  <span className={index === todayIndex ? 'rounded-full bg-vtk-yellow px-2 py-0.5 text-vtk-on-yellow' : ''}>
                    {dayHead.format(day)}
                  </span>
                </div>
              ))}
            </div>

            {groups.map((group) => {
              const span = group.event ? eventDays(group.event) : null;
              const inWeek =
                span && span.to >= monday && span.from <= sunday ? columns(monday, span.from, span.to) : null;
              const headingId = `week-groep-${group.key}`;
              return (
                <section
                  key={group.key}
                  aria-labelledby={headingId}
                  className="relative border-t border-vtk-navy/10 nth-2:border-t-0 last:overflow-hidden last:rounded-b-[18px]"
                >
                  <DayGrid todayIndex={todayIndex} />
                  <div className="relative grid gap-1.5 pb-2.5 pt-3">
                    {/* Dekkend, zodat de dagkolommen pas onder de naam beginnen en er niet doorheen lopen. */}
                    <div className="-mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-1 bg-vtk-surface px-3 pb-1 pt-3">
                      <h4 id={headingId} className="kit-title">
                        {group.event ? (
                          <Link
                            href={`/beheer/evenementen#${group.event.id}`}
                            className="underline decoration-vtk-yellow decoration-2 underline-offset-4"
                          >
                            {group.event.name}
                          </Link>
                        ) : (
                          'Zonder evenement'
                        )}
                      </h4>
                      {group.event ? (
                        <span className="kit-meta">
                          {group.event.group ? <Tag srPrefix="van ">{group.event.group.nameNl}</Tag> : null}
                          <Meta icon="clock">
                            {span
                              ? span.from.getTime() === span.to.getTime()
                                ? shortDate.format(span.from)
                                : `${shortDate.format(span.from)} tot ${shortDate.format(span.to)}`
                              : 'nog geen datum'}
                          </Meta>
                          {group.event.location ? <Meta icon="pin">{group.event.location}</Meta> : null}
                          {group.reservations.length === 0 ? <Meta>Geen aanvragen in deze week</Meta> : null}
                        </span>
                      ) : null}
                    </div>
                    {/* Wanneer het evenement zelf loopt: een gele lijn in de kolommen. */}
                    {inWeek ? (
                      <div aria-hidden="true" className="hidden grid-cols-7 md:grid">
                        <div
                          className="mx-1 h-1.5 rounded-full bg-vtk-yellow [grid-column:var(--bar-start)/var(--bar-end)]"
                          style={{ '--bar-start': inWeek.start, '--bar-end': inWeek.end } as React.CSSProperties}
                        />
                      </div>
                    ) : null}
                    {group.reservations.length > 0 ? (
                      <ul className="grid grid-cols-7 gap-y-1.5 max-md:px-2">
                        {group.reservations.map((reservation) => (
                          <RequestBar
                            key={reservation.id}
                            reservation={reservation}
                            monday={monday}
                            sunday={sunday}
                            showEventName={!group.event}
                            short={shortIds.has(reservation.id)}
                          />
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </section>
              );
            })}
          </div>
        ) : null}
      </Group>
    </Stack>
  );
}

type ShortageView = {
  key: string;
  kind: 'materiaal' | 'flesserke';
  name: string;
  needed: number;
  stock: number;
  fits: boolean;
  note: string | null;
  neededLabel: string;
  requests: Array<{ reservation: WeekReservation; quantity: number; open: boolean }>;
};

/**
 * Eén item dat in meer dan één aanvraag zit. Past het niet, dan staan de
 * aanvragen meteen open: dat is wat je nodig hebt om te kiezen.
 */
function ShortageRow({ row }: { row: ShortageView }) {
  return (
    <FoldRow
      open={!row.fits}
      lead={<Tile icon={row.fits ? CONTENT_ICONS[row.kind][0] : 'alert'} tone={row.fits ? undefined : 'danger'} />}
      title={row.name}
      tags={<Tag>{row.kind}</Tag>}
      meta={
        <>
          <Meta strong tone={row.fits ? undefined : 'danger'}>
            {row.needed} {row.neededLabel}
          </Meta>
          <Meta icon="box">{row.stock} in voorraad</Meta>
          <Meta icon="request">
            {row.requests.length} {row.requests.length === 1 ? 'aanvraag' : 'aanvragen'}
          </Meta>
        </>
      }
      side={
        row.fits ? (
          <Status tone="ok">Past</Status>
        ) : (
          <Status tone="no">Past niet: {row.needed - row.stock} te weinig</Status>
        )
      }
    >
      {row.note ? <p className="kit-quiet">{row.note}</p> : null}
      <table className="kit-table hidden md:table">
        <caption className="sr-only">Aanvragen met {row.name}</caption>
        <thead>
          <tr>
            <th scope="col">Aanvraag</th>
            <th scope="col">Evenement</th>
            <th scope="col">Periode</th>
            <th scope="col" data-num>
              Aantal
            </th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {row.requests.map((request) => (
            <tr key={request.reservation.id}>
              <td>
                <TextLink href={beheerRequestHref(request.reservation)}>{requesterLabel(request.reservation)}</TextLink>
              </td>
              <td>{request.reservation.eventName}</td>
              <td className="tabular-nums">{periodOf(request.reservation)}</td>
              <td data-num>
                <strong>{request.quantity}</strong>
              </td>
              <td>
                <RequestStatus open={request.open} status={request.reservation.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* Op een telefoon past de tabel niet; daar krijgt elke waarde haar label. */}
      <ul className="grid gap-3 md:hidden" aria-label={`Aanvragen met ${row.name}`}>
        {row.requests.map((request) => (
          <li key={request.reservation.id} className="border-t border-vtk-navy/10 pt-3">
            <TextLink href={beheerRequestHref(request.reservation)}>{requesterLabel(request.reservation)}</TextLink>
            <dl className="mt-1.5 grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
              <dt className="text-vtk-muted">Evenement</dt>
              <dd className="text-vtk-body">{request.reservation.eventName}</dd>
              <dt className="text-vtk-muted">Periode</dt>
              <dd className="text-vtk-body">{periodOf(request.reservation)}</dd>
              <dt className="text-vtk-muted">Aantal</dt>
              <dd className="font-semibold tabular-nums text-vtk-ink">{request.quantity}</dd>
              <dt className="text-vtk-muted">Status</dt>
              <dd>
                <RequestStatus open={request.open} status={request.reservation.status} />
              </dd>
            </dl>
          </li>
        ))}
      </ul>
    </FoldRow>
  );
}

function periodOf(reservation: WeekReservation): string {
  return `${shortDate.format(reservation.pickupDate)} tot ${shortDate.format(reservation.returnDate)}`;
}

function RequestStatus({ open, status }: { open: boolean; status: string }) {
  if (open) return <Status tone="wait">Nog niet goedgekeurd</Status>;
  if (status === 'PICKED_UP') return <Status tone="busy">Afgehaald</Status>;
  return <Status tone="ok">Goedgekeurd</Status>;
}
