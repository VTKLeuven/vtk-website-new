import Link from '@vtk/ui/link';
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
import { CONTENT_DOTS, CONTENT_LABELS, contentKind } from './kalender-kinds';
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
          className={`border-l border-vtk-navy/10 first:border-l-0 ${index === todayIndex ? 'bg-vtk-paper-2' : ''}`}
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
        className={`grid gap-0.5 rounded-[10px] border px-2.5 py-1.5 text-xs leading-5 transition hover:border-vtk-navy/60 ${
          open
            ? 'border-dashed border-vtk-navy/50 bg-vtk-surface'
            : done
              ? 'border-vtk-navy/10 bg-vtk-surface-2 text-vtk-muted'
              : 'border-vtk-navy/25 bg-vtk-surface'
        } ${before ? 'md:rounded-l-none md:border-l-0' : ''} ${after ? 'md:rounded-r-none md:border-r-0' : ''}`}
      >
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold text-vtk-ink">
          {content ? (
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${CONTENT_DOTS[content]}`}
              title={CONTENT_LABELS[content]}
            />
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
        {status || short ? (
          <span className="flex flex-wrap gap-1.5">
            {status ? (
              <span
                className={`rounded-[6px] px-1.5 text-[11px] font-semibold ${
                  open ? 'bg-vtk-warn-soft text-vtk-warn' : 'bg-vtk-paper-2 text-vtk-navy'
                }`}
              >
                {status}
              </span>
            ) : null}
            {short ? (
              <span className="inline-flex items-center gap-1 rounded-[6px] bg-vtk-danger-soft px-1.5 text-[11px] font-semibold text-vtk-danger">
                <LogisticsIcon name="alert" className="h-3 w-3" aria-hidden="true" />
                Krapte
              </span>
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

export async function WeekView({ monday }: { monday: Date }) {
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

  const navLink =
    'rounded-full border border-vtk-navy/15 px-3 py-1.5 font-medium text-vtk-ink transition hover:border-vtk-navy/40';
  const navCurrent = 'rounded-full border border-vtk-navy bg-vtk-navy px-3 py-1.5 font-semibold text-vtk-on-emphasis';
  const isThisWeek = monday.getTime() === thisMonday.getTime();
  const shortCount = shortages.filter((item) => !item.fits).length + flesserkeShortages.filter((i) => !i.fits).length;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">Week {isoWeekNumber(monday)}</h2>
          <p className="text-sm text-vtk-muted">{formatDateRange(monday, sunday)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Week kiezen">
            <Link href={weekHref(new Date(monday.getTime() - 7 * DAY_MS))} className={navLink}>
              ← Vorige
            </Link>
            <Link
              href={weekHref(thisMonday)}
              aria-current={isThisWeek ? 'true' : undefined}
              className={isThisWeek ? navCurrent : navLink}
            >
              Deze week
            </Link>
            <Link href={weekHref(new Date(monday.getTime() + 7 * DAY_MS))} className={navLink}>
              Volgende →
            </Link>
          </nav>
          <WeekDownloadButton day={monday} />
          {/* Afdrukken en aantikken per dag en per evenement staat in Logikot (M28). */}
          <Link href={`/beheer/logikot?week=${toDateInputValue(monday)}`} className="text-sm font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4">
            Logikot
          </Link>
        </div>
      </div>

      <section aria-labelledby="week-aanvragen" className="grid gap-3">
        <h3 id="week-aanvragen" className="sr-only">
          Aanvragen per evenement
        </h3>

        {/* De dagkoppen, enkel waar er kolommen zijn. */}
        <div aria-hidden="true" className="sticky top-0 z-10 hidden grid-cols-7 border-b border-vtk-navy/15 bg-vtk-paper md:grid">
          {days.map((day, index) => (
            <div
              key={index}
              className={`px-2 py-1.5 text-xs tabular-nums ${
                index === todayIndex ? 'font-semibold text-vtk-ink' : 'text-vtk-muted'
              }`}
            >
              {dayHead.format(day)}
              {index === todayIndex ? <span className="ml-1 font-normal">vandaag</span> : null}
            </div>
          ))}
        </div>

        {reservations.length === 0 && events.length === 0 ? (
          <p className="text-sm text-vtk-muted">Geen aanvragen en geen evenementen in deze week.</p>
        ) : null}

        {groups.map((group) => {
          const span = group.event ? eventDays(group.event) : null;
          const inWeek = span && span.to >= monday && span.from <= sunday ? columns(monday, span.from, span.to) : null;
          const headingId = `week-groep-${group.key}`;
          return (
            <section key={group.key} aria-labelledby={headingId} className="grid gap-1.5">
              <div className="relative grid grid-cols-7 gap-y-1 border-t border-vtk-navy/15 pt-2">
                <div className="col-span-7 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <h4 id={headingId} className="text-sm font-semibold text-vtk-ink">
                    {group.event ? (
                      <Link
                        href={`/beheer/evenementen#${group.event.id}`}
                        className="underline decoration-vtk-yellow underline-offset-4"
                      >
                        {group.event.name}
                      </Link>
                    ) : (
                      'Zonder evenement'
                    )}
                  </h4>
                  {group.event ? (
                    <span className="text-xs text-vtk-muted">
                      {[
                        span
                          ? span.from.getTime() === span.to.getTime()
                            ? shortDate.format(span.from)
                            : `${shortDate.format(span.from)} tot ${shortDate.format(span.to)}`
                          : 'nog geen datum',
                        group.event.location,
                        group.event.group?.nameNl,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                  ) : null}
                </div>
                {/* Wanneer het evenement zelf loopt: een gele lijn in de kolommen. */}
                {inWeek ? (
                  <div
                    aria-hidden="true"
                    className="col-span-7 hidden h-1 rounded-full bg-vtk-yellow md:block md:[grid-column:var(--bar-start)/var(--bar-end)]"
                    style={{ '--bar-start': inWeek.start, '--bar-end': inWeek.end } as React.CSSProperties}
                  />
                ) : null}
              </div>
              {group.reservations.length === 0 ? (
                <p className="text-xs text-vtk-muted">Geen aanvragen in deze week.</p>
              ) : (
                <div className="relative">
                  <DayGrid todayIndex={todayIndex} />
                  <ul className="relative grid grid-cols-7 gap-1.5 py-1">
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
                </div>
              )}
            </section>
          );
        })}
      </section>

      <section aria-labelledby="week-krapte" className="grid gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 id="week-krapte" className="text-base font-semibold text-vtk-ink">
            Krapte
          </h3>
          <p className="text-sm text-vtk-muted">
            {shortCount > 0
              ? `${shortCount} ${shortCount === 1 ? 'item past' : 'items passen'} niet.`
              : 'Alles past.'}{' '}
            Open aanvragen tellen mee; afgewezen lijnen niet.
          </p>
        </div>

        {shortages.length === 0 && flesserkeShortages.length === 0 ? (
          <p className="text-sm text-vtk-muted">Geen item zit deze week in meer dan één aanvraag.</p>
        ) : (
          <ul className="grid gap-2">
            {shortages.map((item) => (
              <ShortageRow
                key={item.itemId}
                kind="Materiaal"
                name={item.itemName}
                needed={item.needed}
                stock={item.stock}
                fits={item.fits}
                note={
                  // Enkel zinvol als er iets goedgekeurd is: zonder dat stond hier
                  // "0 nodig", wat verbergt dat de open aanvragen elk apart al
                  // te veel kunnen vragen.
                  !item.fits && item.fitsWithoutOpen && item.requests.some((request) => !request.open)
                    ? `Zonder de open aanvragen ${item.neededApproved} nodig: past wel.`
                    : null
                }
                neededLabel="Tegelijk nodig"
                requests={item.requests}
              />
            ))}
            {flesserkeShortages.map((item) => (
              <ShortageRow
                key={`f-${item.itemId}`}
                kind="Flesserke"
                name={item.itemName}
                needed={item.needed}
                stock={item.stock}
                fits={item.fits}
                note="Flesserke heeft geen periode: alle lopende aanvragen tellen."
                neededLabel="Gereserveerd"
                requests={item.requests}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ShortageRow({
  kind,
  name,
  needed,
  stock,
  fits,
  note,
  neededLabel,
  requests,
}: {
  kind: string;
  name: string;
  needed: number;
  stock: number;
  fits: boolean;
  note: string | null;
  neededLabel: string;
  requests: Array<{ reservation: WeekReservation; quantity: number; open: boolean }>;
}) {
  return (
    <li
      className={`grid gap-3 rounded-[14px] border bg-vtk-surface px-4 py-3 text-sm md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] ${
        fits ? 'border-vtk-navy/10' : 'border-vtk-danger-line'
      }`}
    >
      <div className="grid content-start gap-1.5">
        <h4 className="font-semibold text-vtk-ink">
          {name} <span className="font-normal text-vtk-muted">({kind.toLowerCase()})</span>
        </h4>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 tabular-nums">
          <dt className="text-vtk-muted">{neededLabel}</dt>
          <dd className={fits ? 'text-vtk-ink' : 'font-semibold text-vtk-danger'}>{needed}</dd>
          <dt className="text-vtk-muted">Voorraad</dt>
          <dd className="text-vtk-ink">{stock}</dd>
          <dt className="text-vtk-muted">Uitkomst</dt>
          <dd>
            {fits ? (
              <span className="text-vtk-success">Past</span>
            ) : (
              <span className="inline-flex items-center gap-1 font-semibold text-vtk-danger">
                <LogisticsIcon name="alert" className="h-3.5 w-3.5" aria-hidden="true" />
                Past niet: {needed - stock} te weinig
              </span>
            )}
          </dd>
        </dl>
        {note ? <p className="text-xs text-vtk-muted">{note}</p> : null}
      </div>
      <table className="hidden w-full text-left text-sm md:table">
        <caption className="sr-only">Aanvragen met {name}</caption>
        <thead className="text-xs text-vtk-muted">
          <tr>
            <th scope="col" className="pb-1 pr-3 font-medium">
              Aanvraag
            </th>
            <th scope="col" className="pb-1 pr-3 font-medium">
              Periode
            </th>
            <th scope="col" className="pb-1 pr-3 text-right font-medium">
              Aantal
            </th>
            <th scope="col" className="pb-1 font-medium">
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {requests.map(({ reservation, quantity, open }) => (
            <tr key={reservation.id} className="border-t border-vtk-navy/10 align-top">
              <td className="py-1 pr-3">
                <Link
                  href={beheerRequestHref(reservation)}
                  className="font-medium text-vtk-ink underline decoration-vtk-yellow underline-offset-4"
                >
                  {requesterLabel(reservation)}
                </Link>
                <span className="block text-xs text-vtk-muted">{reservation.eventName}</span>
              </td>
              <td className="py-1 pr-3 text-vtk-body">
                {shortDate.format(reservation.pickupDate)} tot {shortDate.format(reservation.returnDate)}
              </td>
              <td className="py-1 pr-3 text-right tabular-nums text-vtk-ink">{quantity}</td>
              <td className="py-1 text-xs">
                {open ? (
                  <span className="font-semibold text-vtk-warn">Nog niet goedgekeurd</span>
                ) : (
                  <span className="text-vtk-muted">
                    {reservation.status === 'PICKED_UP' ? 'Afgehaald' : 'Goedgekeurd'}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* Op een telefoon past de tabel niet; daar krijgt elke waarde haar label. */}
      <ul className="grid gap-2 md:hidden" aria-label={`Aanvragen met ${name}`}>
        {requests.map(({ reservation, quantity, open }) => (
          <li key={reservation.id} className="border-t border-vtk-navy/10 pt-2">
            <Link
              href={beheerRequestHref(reservation)}
              className="font-medium text-vtk-ink underline decoration-vtk-yellow underline-offset-4"
            >
              {requesterLabel(reservation)}
            </Link>
            <dl className="mt-1 grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
              <dt className="text-vtk-muted">Evenement</dt>
              <dd className="text-vtk-body">{reservation.eventName}</dd>
              <dt className="text-vtk-muted">Periode</dt>
              <dd className="text-vtk-body">
                {shortDate.format(reservation.pickupDate)} tot {shortDate.format(reservation.returnDate)}
              </dd>
              <dt className="text-vtk-muted">Aantal</dt>
              <dd className="tabular-nums text-vtk-ink">{quantity}</dd>
              <dt className="text-vtk-muted">Status</dt>
              <dd className={open ? 'font-semibold text-vtk-warn' : 'text-vtk-muted'}>
                {open ? 'Nog niet goedgekeurd' : reservation.status === 'PICKED_UP' ? 'Afgehaald' : 'Goedgekeurd'}
              </dd>
            </dl>
          </li>
        ))}
      </ul>
    </li>
  );
}
