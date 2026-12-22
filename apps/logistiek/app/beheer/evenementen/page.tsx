import type { ReactNode } from 'react';
import { currentWorkingYear } from '@vtk/auth';
import {
  ArchivePager,
  Block,
  ButtonLink,
  DateTile,
  DetailGrid,
  Empty,
  Facts,
  FoldRow,
  Group,
  GroupTitle,
  LogisticsNote,
  Meta,
  Panel,
  Quiet,
  Stack,
  Status,
  Tag,
  TextLink,
  Tile,
  yearLabel,
  YearNav,
} from '@/components/kit';
import { LogisticsIcon, type IconName } from '@/components/logistics-icon';
import { ReservationStatusBadge, VanStatusBadge } from '@/components/status-badge';
import { requireManage } from '@/lib/session';
import { SortChipLinks, compareText, nextSortDir, type SortDir } from '@/app/beheer/sort';
import { shortDay, tileDay } from '@/lib/kit-dates';
import {
  dayPartLabel,
  formatBrusselsTime,
  formatEventMoment,
  toBrusselsDateValue,
  toBrusselsTimeValue,
} from '@/lib/uitleen';
import {
  EVENT_ARCHIVE_PAGE_SIZE,
  adminEventsArchive,
  adminEventsUpcoming,
  adminEventYears,
  eventLoad,
  type AdminEvent,
} from '@/lib/uitleen-server';
import { EventEditor, EventsHead } from './event-editor';
import { OpenFromHash } from './open-from-hash';
import { holdsStock } from '@/lib/flesserke-decision';
import { beheerRequestHref } from '@/lib/request-href';

/** De hoofdsite, om terug te linken naar het kalenderevenement (E1). */
const MAIN_URL = process.env.VTK_MAIN_URL || 'https://vtk.be';

/**
 * Alles van één evenement naast elkaar: materiaal, flesserke, vervoer en de
 * boodschappen.
 *
 * Het vervangt niets. `/beheer/aanvragen` en `/beheer/vervoer` blijven de plek
 * waar je beslist; dit scherm beantwoordt één vraag die daar niet te stellen was:
 * "is voor dit evenement alles aangevraagd?".
 */
export const metadata = { title: 'Evenementen' };

/** "18:00 tot 23:00", of "20:00 tot di 22 dec"; null wanneer er enkel een dag gekend is. */
function eventHours(event: AdminEvent): string | null {
  if (!event.startAt) return null;
  const start = event.startTimeKnown ? formatBrusselsTime(event.startAt) : null;
  if (!event.endAt) return start;
  const sameDay = toBrusselsDateValue(event.startAt) === toBrusselsDateValue(event.endAt);
  const end = sameDay ? formatBrusselsTime(event.endAt) : shortDay(event.endAt);
  return start ? `${start} tot ${end}` : `tot ${end}`;
}

/** "za 19 dec, namiddag" (een `@db.Date`). */
function dayWithPart(date: Date, part: string | null): string {
  const label = dayPartLabel(part);
  const day = shortDay(date, 'nl', { dateOnly: true });
  return label ? `${day}, ${label.toLowerCase()}` : day;
}

/** "za 20 dec 09:00 tot 12:00", met de tweede dag erbij wanneer die anders is. */
function tripMoment(startAt: Date, endAt: Date): string {
  const sameDay = toBrusselsDateValue(startAt) === toBrusselsDateValue(endAt);
  const end = sameDay ? formatBrusselsTime(endAt) : `${shortDay(endAt)} ${formatBrusselsTime(endAt)}`;
  return `${shortDay(startAt)} ${formatBrusselsTime(startAt)} tot ${end}`;
}

/** Hoeveel er van één soort hangt, in de middelste kolom van de rij. */
function Amount({ icon, count, one, many }: { icon: IconName; count: number; one: string; many: string }) {
  if (count === 0) return null;
  return (
    <Meta icon={icon}>
      {count} {count === 1 ? one : many}
    </Meta>
  );
}

/** Eén aanvraag, rit of bestelling in het opengeklapte deel. */
function Attached({ href, name, status, children }: { href: string; name: string; status?: ReactNode; children: ReactNode }) {
  return (
    <li className="grid gap-1">
      <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <TextLink href={href}>{name}</TextLink>
        {status}
      </span>
      <span className="grid gap-0.5 text-[13px] text-vtk-muted">{children}</span>
    </li>
  );
}

function EventRow({ event, past = false }: { event: AdminEvent; past?: boolean }) {
  const load = eventLoad(event);
  const material = event.reservations.filter((reservation) => reservation.lines.length > 0);
  const flesserke = event.reservations.filter(
    (reservation) => reservation.flesserkeLines.length > 0
  );
  // Wat er ontbreekt is de reden dat dit scherm bestaat: een evenement met
  // materiaal maar zonder vervoer is bijna altijd een vergetelheid.
  const missing = [
    material.length === 0 ? 'materiaal' : null,
    event.transport.length === 0 ? 'transport' : null,
  ].filter(Boolean);
  const hours = eventHours(event);
  const today = event.startAt !== null && toBrusselsDateValue(event.startAt) === toBrusselsDateValue(new Date());
  // "Komend" loopt door tot de dag na het evenement; de tegel zegt dat het al voorbij is.
  const end = event.endAt ?? event.startAt;
  const over = !today && end !== null && end < new Date();

  return (
    // Het id als anker: vanuit een aanvraag kan je zo terug naar het evenement
    // waar je vandaan kwam (N2), in plaats van bovenaan een lange lijst te
    // landen. `OpenFromHash` klapt die rij dan ook open.
    <FoldRow
      id={event.id}
      lead={
        event.startAt ? (
          <DateTile day={tileDay(event.startAt, 'nl', { top: 'month' })} today={today} past={past || over} />
        ) : (
          <Tile icon="event" tone="quiet" />
        )
      }
      title={event.name}
      tags={event.group ? <Tag srPrefix="van ">{event.group.nameNl}</Tag> : null}
      meta={
        <>
          {event.startAt ? (
            hours ? (
              <Meta strong icon="clock">
                {hours}
              </Meta>
            ) : null
          ) : (
            <Meta icon="clock">Nog geen datum</Meta>
          )}
          {event.location ? (
            <Meta icon="pin" label="Locatie">
              {event.location}
            </Meta>
          ) : null}
        </>
      }
      middle={
        <span className="kit-meta">
          <Amount icon="material" count={material.length} one="materiaalaanvraag" many="materiaalaanvragen" />
          <Amount icon="bottle" count={flesserke.length} one="flesserke-aanvraag" many="flesserke-aanvragen" />
          <Amount icon="van" count={event.transport.length} one="rit" many="ritten" />
          <Amount icon="basket" count={event.groceryOrders.length} one="bestelling" many="bestellingen" />
        </span>
      }
      side={
        missing.length > 0 ? (
          <Status tone="wait" icon="alert">
            Nog geen {missing.join(' en ')}
          </Status>
        ) : (
          <Status tone="ok">Materiaal en transport</Status>
        )
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* Eén blad met alles wat er die dag moet zijn (E4). */}
        <ButtonLink variant="light" size="small" icon="print" href={`/beheer/evenementen/${event.id}/print`}>
          Materiaallijst
        </ButtonLink>
        <EventEditor
          event={{
            id: event.id,
            name: event.name,
            location: event.location ?? '',
            startDate: event.startAt ? toBrusselsDateValue(event.startAt) : '',
            startTime: event.startAt && event.startTimeKnown ? toBrusselsTimeValue(event.startAt) : '',
            endDate: event.endAt ? toBrusselsDateValue(event.endAt) : '',
            endTime: event.endAt ? toBrusselsTimeValue(event.endAt) : '',
            note: event.note ?? '',
          }}
          attached={event.reservations.length + event.transport.length}
        />
      </div>

      <Facts
        items={[
          { icon: 'clock', label: 'Wanneer', value: formatEventMoment(event) ?? 'Nog niet ingevuld' },
          { icon: 'pin', label: 'Locatie', value: event.location || 'Nog niet ingevuld' },
          { icon: 'person', label: 'Aangemaakt door', value: event.createdBy?.name ?? 'Onbekend' },
          // E1: dit evenement komt van de kalender op vtk.be. Naam, locatie en uren
          // volgen dáár mee, dus wie ze hier aanpast, ziet ze bij de volgende
          // bewerking daar weer overschreven worden.
          event.calendarEventId
            ? {
                icon: 'link',
                label: 'Komt van',
                value: (
                  <a
                    href={`${MAIN_URL}/admin/kalender/${event.calendarEventId}`}
                    className="inline-flex items-center gap-1 underline decoration-vtk-yellow decoration-2 underline-offset-4"
                    title="Dit evenement komt van de kalender op vtk.be; naam, locatie en uren volgen daar mee."
                  >
                    vtk.be
                    <LogisticsIcon name="external" className="h-3 w-3" />
                  </a>
                ),
                note: 'Naam, locatie en uren volgen daar mee.',
              }
            : null,
        ]}
      />

      {event.note ? <LogisticsNote>{event.note}</LogisticsNote> : null}

      <DetailGrid>
        <Block title="Materiaal" as="h4">
          {material.length === 0 ? (
            <Quiet>Niets aangevraagd.</Quiet>
          ) : (
            <ul className="grid gap-3">
              {material.map((reservation) => (
                <Attached
                  key={reservation.id}
                  href={`/beheer/aanvragen/${reservation.id}`}
                  name={reservation.user.name}
                  status={<ReservationStatusBadge status={reservation.status} />}
                >
                  <span>
                    {dayWithPart(reservation.pickupDate, reservation.pickupPart)} tot{' '}
                    {dayWithPart(reservation.returnDate, reservation.returnPart)}
                  </span>
                  <span className="text-vtk-body">
                    {reservation.lines.map((line) => `${line.quantity}× ${line.itemName}`).join(', ')}
                  </span>
                </Attached>
              ))}
            </ul>
          )}
          {/* De ladingsinschatting. Het volume is per item optioneel, dus we zeggen
              er expliciet bij hoeveel stuks we niet kennen; een half volume als
              "het totaal" tonen zou een te kleine kar laten kiezen. */}
          {load.items > 0 ? (
            <p className="kit-field-hint">
              Lading: {load.items} {load.items === 1 ? 'stuk' : 'stuks'}
              {load.liters > 0 ? `, ${load.liters} liter gekend` : ''}
              {load.unknownItems > 0
                ? `; van ${load.unknownItems} ${
                    load.unknownItems === 1 ? 'stuk' : 'stuks'
                  } is het volume niet ingevuld`
                : ''}
            </p>
          ) : null}
        </Block>

        <Block title="Flesserke" as="h4">
          {flesserke.length === 0 ? (
            <Quiet>Niets aangevraagd.</Quiet>
          ) : (
            <ul className="grid gap-3">
              {flesserke.map((reservation) => (
                <Attached
                  key={reservation.id}
                  href={beheerRequestHref(reservation)}
                  name={reservation.user.name}
                  status={<ReservationStatusBadge status={reservation.status} />}
                >
                  <span>{shortDay(reservation.pickupDate, 'nl', { dateOnly: true })}</span>
                  <span className="text-vtk-body">
                    {/* Wat meegaat (M26): een geweigerde lijn niet. */}
                    {reservation.flesserkeLines
                      .filter(holdsStock)
                      .map((line) => `${line.quantity}× ${line.itemName}`)
                      .join(', ')}
                  </span>
                </Attached>
              ))}
            </ul>
          )}
        </Block>

        <Block title="Transport" as="h4">
          {event.transport.length === 0 ? (
            <Quiet>Niets aangevraagd.</Quiet>
          ) : (
            <ul className="grid gap-3">
              {event.transport.map((booking) => (
                <Attached
                  key={booking.id}
                  href={`/beheer/vervoer?rit=${booking.id}`}
                  name={`${booking.vehicle.nameNl}${
                    booking.tripLeg ? (booking.tripLeg === 'HEEN' ? ', heenrit' : ', terugrit') : ''
                  }`}
                  status={<VanStatusBadge status={booking.status} />}
                >
                  <span>{tripMoment(booking.startAt, booking.endAt)}</span>
                  <span className="text-vtk-body">
                    {booking.driver ? `Chauffeur: ${booking.driver.name}` : 'Nog geen chauffeur'}
                  </span>
                </Attached>
              ))}
            </ul>
          )}
        </Block>

        {/* De boodschappen (E5). Enkel wanneer er een bestelling aan hangt, en
            niet met een "Niets gekoppeld"-regel zoals de drie hierboven: die
            drie zijn wat je voor een evenement aanvraagt, terwijl Collect&Go
            uit een mail komt en bij de meeste evenementen niet hoort. Een vaste
            vierde kolom die bijna altijd leeg is, zegt niets. */}
        {event.groceryOrders.length > 0 ? (
          <Block title="Collect&Go" as="h4">
            <ul className="grid gap-3">
              {event.groceryOrders.map((order) => (
                // Geen status meer (M31): een bestelling wordt nooit
                // geïmporteerd, dus "klaar om te importeren" zei niets.
                <Attached
                  key={order.id}
                  href={`/beheer/collectengo/${order.id}`}
                  name={`Bestelling ${order.reservationNumber}`}
                >
                  <span>
                    {order.lines.length} {order.lines.length === 1 ? 'product' : 'producten'}
                  </span>
                  {/* Wanneer en waar af te halen: dat is het enige wat je op dit
                      scherm over de bestelling moet weten. Zeventig productnamen
                      uitschrijven zoals bij materiaal zou de rij onleesbaar
                      maken; daarvoor is de Materiaallijst er. */}
                  <span className="text-vtk-body">
                    {order.pickupFrom
                      ? `Afhalen ${shortDay(order.pickupFrom)} om ${formatBrusselsTime(order.pickupFrom)}`
                      : 'Afhaalmoment onbekend'}
                    {order.pickupPoint ? `, ${order.pickupPoint}` : ''}
                  </span>
                </Attached>
              ))}
            </ul>
          </Block>
        ) : null}
      </DetailGrid>
    </FoldRow>
  );
}

/**
 * Sorteersleutels voor het evenementenoverzicht (E2).
 *
 * `defaultDir` is de richting waarin je begint zodra je erop klikt; een tweede
 * klik draait om (`nextSortDir`). Datum staat op oplopend omdat de lijst al in
 * "komend" en "voorbij" gesplitst is en je bij komend het eerstvolgende wil zien.
 */
const EVENT_SORTS = {
  datum: { label: 'Datum', defaultDir: 'asc' as const },
  naam: { label: 'Naam', defaultDir: 'asc' as const },
  post: { label: 'Post of werkgroep', defaultDir: 'asc' as const },
};

type EventSort = keyof typeof EVENT_SORTS;

function isEventSort(value: string | undefined): value is EventSort {
  return value !== undefined && value in EVENT_SORTS;
}

function sortEvents(events: AdminEvent[], sort: EventSort, dir: SortDir): AdminEvent[] {
  const factor = dir === 'asc' ? 1 : -1;
  // De naam is de tiebreak en draait **niet** mee: binnen dezelfde post hoort de
  // lijst alfabetisch te blijven, ook wanneer je de posten van z naar a zet.
  // Dezelfde regel als in `sortDrivers`.
  const byName = (a: AdminEvent, b: AdminEvent) => compareText(a.name, b.name, 'asc');
  if (sort === 'naam') return [...events].sort((a, b) => compareText(a.name, b.name, dir));
  if (sort === 'post') {
    // Zonder post achteraan: die vraag ("van wie is dit?") is precies waarom je
    // hierop sorteert, en een leeg vak bovenaan helpt daar niet bij. Ook bij
    // aflopend blijft het achteraan, want het is geen naam maar een gat.
    return [...events].sort((a, b) => {
      const noGroupA = a.group === null;
      const noGroupB = b.group === null;
      if (noGroupA !== noGroupB) return noGroupA ? 1 : -1;
      const diff = compareText(a.group?.nameNl ?? '', b.group?.nameNl ?? '', dir);
      return diff !== 0 ? diff : byName(a, b);
    });
  }
  // Datum: de lijst komt al chronologisch binnen, dus aflopend is ze omkeren.
  // Een evenement zonder datum houdt zijn plek in die volgorde.
  return dir === 'asc' ? events : [...events].reverse();
}

export default async function BeheerEvenementenPage({
  searchParams,
}: {
  searchParams: Promise<{ sorteer?: string; richting?: string; jaar?: string; pagina?: string }>;
}) {
  await requireManage();
  const { sorteer, richting, jaar, pagina } = await searchParams;
  // Zonder parameter blijft het datum-oplopend, zoals het altijd was: bestaande
  // links en bladwijzers komen op dezelfde lijst uit.
  const chosenSort = isEventSort(sorteer) ? sorteer : null;
  const sort: EventSort = chosenSort ?? 'datum';
  const dir: SortDir =
    richting === 'asc' || richting === 'desc' ? richting : EVENT_SORTS[sort].defaultDir;
  // Komend zonder bovengrens; wat geweest is per werkingsjaar met pagina's (L2).
  // Voordien de laatste 200 op startdatum, en dan vielen de oudste stil weg.
  const thisYear = currentWorkingYear();
  const archiveYear = Number.isInteger(Number(jaar)) && Number(jaar) > 2000 ? Number(jaar) : thisYear;
  const archivePage = Number.isInteger(Number(pagina)) && Number(pagina) > 0 ? Number(pagina) : 1;
  const [comingEvents, archive, years] = await Promise.all([
    adminEventsUpcoming(),
    adminEventsArchive(archiveYear, archivePage),
    adminEventYears(),
  ]);
  const events = [...comingEvents, ...archive.rows];

  function archiveHref(year: number, page: number): string {
    const params = new URLSearchParams();
    if (chosenSort) params.set('sorteer', chosenSort);
    if (richting) params.set('richting', richting);
    if (year !== thisYear) params.set('jaar', String(year));
    if (page > 1) params.set('pagina', String(page));
    const query = params.toString();
    return query ? `/beheer/evenementen?${query}#geweest` : '/beheer/evenementen#geweest';
  }

  /** Waar een sorteerknop heen gaat; een tweede klik op dezelfde draait om. */
  function sortHref(key: EventSort): string {
    const params = new URLSearchParams({
      sorteer: key,
      richting: nextSortDir(key, chosenSort, dir, EVENT_SORTS[key].defaultDir),
    });
    return `/beheer/evenementen?${params.toString()}`;
  }

  const upcoming = sortEvents(
    events.filter(
      (event) => !event.startAt || event.startAt.getTime() >= Date.now() - 24 * 60 * 60 * 1000
    ),
    sort,
    dir
  );
  const past = sortEvents(
    events.filter(
      (event) => event.startAt !== null && event.startAt.getTime() < Date.now() - 24 * 60 * 60 * 1000
    ),
    sort,
    dir
  );

  const firstShown = (archive.page - 1) * EVENT_ARCHIVE_PAGE_SIZE + 1;
  const lastShown = firstShown + archive.rows.length - 1;

  return (
    <Stack>
      <OpenFromHash />
      <EventsHead note={`${upcoming.length} komend of zonder datum, ${events.length} in deze lijst.`} />

      <Group labelledBy="komend">
        <GroupTitle
          id="komend"
          title="Komend en zonder datum"
          count={upcoming.length}
          action={
            <SortChipLinks
              activeKey={chosenSort}
              dir={dir}
              options={(Object.keys(EVENT_SORTS) as EventSort[]).map((key) => ({
                key,
                label: EVENT_SORTS[key].label,
                href: sortHref(key),
              }))}
            />
          }
        />
        {upcoming.length > 0 ? (
          <Panel>
            {upcoming.map((event) => (
              <EventRow key={event.id} event={event} />
            ))}
          </Panel>
        ) : (
          <Empty>
            {events.length === 0
              ? 'Nog geen evenementen. Maak er een aan, of laat een lid er een aanmaken bij zijn aanvraag.'
              : 'Geen evenement dat nog moet komen.'}
          </Empty>
        )}
      </Group>

      <div id="geweest" className="scroll-mt-24">
        <Group labelledBy="geweest-titel">
          <GroupTitle
            id="geweest-titel"
            title={`Geweest in ${yearLabel(archiveYear)}`}
            count={archive.total}
            note={
              archive.pageCount > 1
                ? `${firstShown}${lastShown > firstShown ? ` tot ${lastShown}` : ''} van ${archive.total}`
                : undefined
            }
            action={<YearNav years={years} active={archiveYear} hrefFor={(year) => archiveHref(year, 1)} />}
          />
          {past.length === 0 ? (
            <Empty>Nog niets geweest in dit werkingsjaar.</Empty>
          ) : (
            <Panel>
              {past.map((event) => (
                <EventRow key={event.id} event={event} past />
              ))}
            </Panel>
          )}
          <ArchivePager
            label="Pagina's van wat geweest is"
            page={archive.page}
            pageCount={archive.pageCount}
            hrefFor={(page) => archiveHref(archiveYear, page)}
          />
        </Group>
      </div>
    </Stack>
  );
}
