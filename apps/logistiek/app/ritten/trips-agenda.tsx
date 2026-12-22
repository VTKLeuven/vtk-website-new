'use client';

import { useEffect, useState } from 'react';
import {
  ActionButton,
  Block,
  Chevron,
  Count,
  DateTile,
  DetailGrid,
  Empty,
  FactLine,
  Flag,
  Group,
  GroupTitle,
  LogisticsNote,
  MapsButton,
  Meta,
  Notice,
  Panel,
  People,
  Person,
  Quiet,
  RouteLine,
  RouteStops,
  SearchField,
  SegButtons,
  Stack,
  Status,
  Tag,
  Toolbar,
  Who,
} from '@/components/kit';
import { LinkedText } from '@/components/linked-text';
import { LogisticsIcon } from '@/components/logistics-icon';
import { TripHelpers } from '@/components/trip-helpers';
import { TripNotes } from '@/components/trip-notes';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import { GroupDriverPicker } from './group-driver-picker';
import { Avatar } from '@/components/person-avatar';
import type { TripMonth, TripView, TripWeek } from './trip-view';
import './ritten.css';

/**
 * "Mijn ritten" als agenda (zie docs/design-decisions.md, "Mijn ritten als
 * agenda").
 *
 * **Elke rit is één regel die openklapt.** Een kaart per rit met alles open was
 * op een telefoon een halve meter per rit, en met een drukke week vond je de rit
 * van morgen niet meer terug. De regel zegt wanneer, wat, van waar naar waar en
 * wie rijdt; de rest staat één tik verder.
 *
 * **Minder woorden, niet minder informatie.** Het uur, het voertuig, de route en
 * de chauffeur dragen een icoon, een bolletje of een kleur in plaats van een
 * label ervoor; wat in de regel niet past (adressen voluit, nummers, nota's)
 * staat in het opengeklapte deel. Een nummer staat achter een belknop: wie het
 * nodig heeft, wil bellen en niet overtypen.
 */

type Filter = 'all' | 'mine' | 'post';

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function scrollToTrip(id: string) {
  requestAnimationFrame(() => {
    document
      .getElementById(`rit-${id}`)
      ?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  });
}

export function TripsAgenda({
  weeks,
  months,
  locale,
  postLabel,
  emptyText,
  initialOpen,
}: {
  weeks: TripWeek[];
  months: TripMonth[];
  locale: LogistiekLocale;
  /** De naam van je post op het filter, of "Mijn post" bij meerdere. */
  postLabel: string;
  emptyText: string;
  /** `?rit=<id>`: een link uit een mail opent meteen die rit. */
  initialOpen: string | null;
}) {
  const en = locale === 'en';
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(initialOpen);
  const pastHasInitial = initialOpen ? months.some((month) => month.trips.some((trip) => trip.id === initialOpen)) : false;
  const [pastOpen, setPastOpen] = useState(pastHasInitial);

  useEffect(() => {
    if (initialOpen) scrollToTrip(initialOpen);
  }, [initialOpen]);

  const upcoming = weeks.flatMap((week) => week.trips);
  const pastCount = months.reduce((sum, month) => sum + month.trips.length, 0);
  const counts = {
    all: upcoming.length,
    mine: upcoming.filter((trip) => trip.mine).length,
    post: upcoming.filter((trip) => trip.post).length,
  };
  const needle = query.trim().toLowerCase();
  const matches = (trip: TripView) =>
    (filter === 'mine' ? trip.mine : filter === 'post' ? trip.post : true) &&
    (!needle || trip.searchText.includes(needle));
  const shownWeeks = weeks
    .map((week) => ({ ...week, trips: week.trips.filter(matches) }))
    .filter((week) => week.trips.length > 0);
  // Gereden ritten zijn altijd de jouwe; het filter "van mijn post" laat ze dus
  // weg, de zoekopdracht niet.
  const shownMonths = months
    .map((month) => ({ ...month, trips: filter === 'post' ? [] : month.trips.filter(matches) }))
    .filter((month) => month.trips.length > 0);
  const shownPast = shownMonths.reduce((sum, month) => sum + month.trips.length, 0);

  // Een rit die aan je post doorgegeven is en nog niemand heeft: dat is de enige
  // taak op dit scherm, dus ze staat bovenaan en niet in de lijst verstopt.
  const waiting = upcoming.filter((trip) => trip.picker && trip.driver.kind === 'none');

  function toggle(id: string) {
    setOpen((current) => (current === id ? null : id));
  }

  function openWaiting() {
    const first = waiting[0];
    if (!first) return;
    if (filter === 'mine') setFilter('all');
    setQuery('');
    setOpen(first.id);
    scrollToTrip(first.id);
  }

  const showFilters = counts.post > 0 && counts.mine !== counts.all;
  const showSearch = upcoming.length + pastCount >= 5;

  return (
    <Stack>
      {waiting.length > 0 ? (
        <Notice
          icon="driver"
          title={
            waiting.length === 1
              ? en
                ? `${waiting[0].picker?.groupName} needs a driver`
                : `${waiting[0].picker?.groupName} zoekt een chauffeur`
              : en
                ? `${waiting.length} trips need a driver`
                : `${waiting.length} ritten zoeken een chauffeur`
          }
          action={
            <ActionButton onClick={openWaiting}>{en ? 'Choose a driver' : 'Chauffeur kiezen'}</ActionButton>
          }
        >
          <span>
            {waiting[0].purpose}, {waiting[0].dayShort} {waiting[0].dayNumber}, {waiting[0].hours}
          </span>
        </Notice>
      ) : null}

      {showFilters || showSearch ? (
        <Toolbar>
          {showFilters ? (
            <SegButtons
              label={en ? 'Which trips' : 'Welke ritten'}
              active={filter}
              onChange={setFilter}
              items={[
                { key: 'all', label: en ? 'All' : 'Alles', count: counts.all },
                { key: 'mine', label: en ? 'I drive' : 'Ik rij', count: counts.mine },
                { key: 'post', label: postLabel, count: counts.post },
              ]}
            />
          ) : null}
          {showSearch ? (
            <SearchField
              label={en ? 'Search your trips' : 'Zoek in je ritten'}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={en ? 'Search a trip, address or name' : 'Zoek een rit, adres of naam'}
            />
          ) : null}
        </Toolbar>
      ) : null}

      {upcoming.length === 0 ? (
        <Empty>{emptyText}</Empty>
      ) : shownWeeks.length === 0 ? (
        <Empty
          action={
            <ActionButton
              variant="light"
              onClick={() => {
                setQuery('');
                setFilter('all');
              }}
            >
              {en ? 'Show all' : 'Alles tonen'}
            </ActionButton>
          }
        >
          {needle
            ? en
              ? `No upcoming trips for "${query.trim()}".`
              : `Geen komende ritten voor "${query.trim()}".`
            : en
              ? 'No upcoming trips in this selection.'
              : 'Geen komende ritten in deze selectie.'}
        </Empty>
      ) : (
        shownWeeks.map((week) => (
          <Group key={week.key} labelledBy={`week-${week.key}`}>
            <GroupTitle id={`week-${week.key}`} title={week.label} note={week.range} />
            <Panel>
              {week.trips.map((trip) => (
                <TripItem
                  key={trip.id}
                  trip={trip}
                  en={en}
                  locale={locale}
                  open={open === trip.id}
                  onToggle={() => toggle(trip.id)}
                />
              ))}
            </Panel>
          </Group>
        ))
      )}

      {/* Gereden ritten staan dicht: ze zijn er om iets terug te vinden, niet om
          door te lezen. Een zoekopdracht opent ze, want dan zoek je net dat. */}
      {pastCount > 0 && shownPast > 0 ? (
        <section className="kit-fold">
          <button
            type="button"
            className="kit-fold-toggle"
            aria-expanded={pastOpen || Boolean(needle)}
            onClick={() => setPastOpen((value) => !value)}
          >
            {en ? 'Past trips' : 'Gereden ritten'}
            <Count>{shownPast}</Count>
            <Chevron />
          </button>
          {pastOpen || needle
            ? shownMonths.map((month) => (
                <div key={month.key} className="kit-group">
                  <h3 className="kit-month-title">{month.label}</h3>
                  <Panel>
                    {month.trips.map((trip) => (
                      <TripItem
                        key={trip.id}
                        trip={trip}
                        en={en}
                        locale={locale}
                        open={open === trip.id}
                        onToggle={() => toggle(trip.id)}
                        past
                      />
                    ))}
                  </Panel>
                </div>
              ))
            : null}
        </section>
      ) : null}
    </Stack>
  );
}

function TripItem({
  trip,
  en,
  locale,
  open,
  onToggle,
  past = false,
}: {
  trip: TripView;
  en: boolean;
  locale: LogistiekLocale;
  open: boolean;
  onToggle: () => void;
  past?: boolean;
}) {
  const noteCount = trip.notes.length + (trip.memberNote ? 1 : 0);
  const detailId = `rit-detail-${trip.id}`;

  return (
    <li id={`rit-${trip.id}`} className="kit-item" data-open={open ? 'true' : undefined}>
      <button
        type="button"
        className="kit-row"
        data-lead=""
        data-mid=""
        data-side=""
        data-end=""
        aria-expanded={open}
        aria-controls={detailId}
        onClick={onToggle}
      >
        <span className="kit-lead">
          <DateTile
            day={{ top: trip.dayShort, number: trip.dayNumber, long: trip.dayLong }}
            today={trip.today}
            past={past}
          />
        </span>

        <span className="kit-main">
          <span className="kit-title-line">
            <span className="kit-title">{trip.purpose}</span>
            {trip.requester ? <Tag srPrefix={en ? 'for ' : 'voor '}>{trip.requester}</Tag> : null}
          </span>
          <span className="kit-meta">
            <Meta icon="clock" strong>
              {trip.hours}
              {trip.hoursUntil ? <small> {trip.hoursUntil}</small> : null}
            </Meta>
            <Meta icon={trip.vehicleIcon}>{trip.vehicleName}</Meta>
          </span>
        </span>

        <span className="kit-mid">
          <RouteLine pickup={trip.pickup} destination={trip.destination} en={en} />
        </span>

        <span className="kit-side">
          {past ? (
            trip.completed ? (
              <Status tone="done">{en ? 'Completed' : 'Afgerond'}</Status>
            ) : null
          ) : (
            <DriverBadge driver={trip.driver} en={en} />
          )}
          <span className="kit-flags">
            {trip.adminNote ? (
              <Flag icon="alert" tone="yellow" label={en ? 'Note from Logistics' : 'Nota van Logistiek'} />
            ) : null}
            {trip.helpers.length > 0 ? (
              <Flag icon="people" label={en ? 'passengers' : 'bijrijders'}>
                {trip.helpers.length}
              </Flag>
            ) : null}
            {noteCount > 0 ? (
              <Flag icon="note" label={en ? 'notes' : "nota's"}>
                {noteCount}
              </Flag>
            ) : null}
          </span>
        </span>

        <Chevron />
      </button>

      {open ? (
        <div id={detailId} className="kit-detail">
          {trip.picker ? (
            <GroupDriverPicker
              bookingId={trip.id}
              driverId={trip.picker.driverId}
              members={trip.picker.members}
              groupName={trip.picker.groupName}
              locale={locale}
            />
          ) : null}

          <DetailGrid>
            <Block title="Route">
              <RouteStops pickup={trip.pickup} destination={trip.destination} en={en} />
              <MapsButton pickup={trip.pickup} destination={trip.destination} />
              {trip.cargoNote || trip.eventName ? (
                <div className="grid gap-2">
                  {trip.cargoNote ? (
                    <FactLine icon="material" label={en ? 'Cargo' : 'Lading'}>
                      <LinkedText text={trip.cargoNote} locale={locale} />
                    </FactLine>
                  ) : null}
                  {trip.eventName ? (
                    <FactLine icon="event" label={en ? 'Event' : 'Evenement'}>
                      {trip.eventName}
                    </FactLine>
                  ) : null}
                </div>
              ) : null}
            </Block>

            <Block title={en ? 'People' : 'Mensen'}>
              <People>
                <Person
                  name={trip.contact.name}
                  role={trip.contact.role}
                  phone={trip.contact.phone}
                  email={trip.contact.email}
                  en={en}
                />
                {trip.driver.kind === 'other' ? (
                  <Person
                    name={trip.driver.name}
                    role={en ? 'Driver' : 'Chauffeur'}
                    phone={trip.driver.phone}
                    color={trip.driver.color}
                    en={en}
                  />
                ) : null}
              </People>
              <TripHelpers
                bookingId={trip.id}
                helpers={trip.helpers}
                legacyNote={trip.helpersLegacy}
                canEdit={trip.canEditHelpers}
                locale={locale}
                variant="people"
                postMembers={trip.postMembers}
                pickMembers={trip.pickMembers}
              />
            </Block>

            <Block title={en ? 'Notes' : "Nota's"}>
              {/* De boodschap van Logistiek is geen voetnoot: daar staat de code
                  van de poort in, of bij wie de sleutel ligt. Ze krijgt daarom
                  het gele vlak, terwijl een nota van de aanvrager een gewone
                  ballon blijft. */}
              {trip.adminNote ? (
                <LogisticsNote locale={locale}>
                  <LinkedText text={trip.adminNote} locale={locale} />
                </LogisticsNote>
              ) : null}
              {trip.memberNote ? (
                <div className="kit-bubble">
                  <Avatar name={trip.contact.name} size="small" />
                  <div className="kit-bubble-text">
                    <span className="kit-bubble-meta">
                      {trip.contact.name}, {en ? 'requester' : 'aanvrager'}
                    </span>
                    <LinkedText text={trip.memberNote} locale={locale} />
                  </div>
                </div>
              ) : null}
              {!trip.adminNote && !trip.memberNote && trip.notes.length === 0 ? (
                <Quiet>{en ? 'No notes yet.' : "Nog geen nota's."}</Quiet>
              ) : null}
              <TripNotes bookingId={trip.id} notes={trip.notes} canWrite locale={locale} variant="thread" />
            </Block>
          </DetailGrid>

          {/* Op een telefoon is een opengeklapte rit langer dan het scherm; dan
              moet je niet terug naar boven om hem dicht te klappen. */}
          <button type="button" className="kit-collapse" onClick={onToggle} aria-controls={detailId}>
            {en ? 'Collapse' : 'Inklappen'}
            <LogisticsIcon name="chevron" className="h-4 w-4 rotate-180" />
          </button>
        </div>
      ) : null}
    </li>
  );
}

function DriverBadge({ driver, en }: { driver: TripView['driver']; en: boolean }) {
  const label = en ? 'Driver' : 'Chauffeur';
  if (driver.kind === 'me') return <Who me en={en} name={en ? 'You drive' : 'Jij rijdt'} label={label} />;
  if (driver.kind === 'other') return <Who name={driver.name} color={driver.color} label={label} />;
  return driver.kind === 'none' ? (
    <Who empty={en ? 'Nobody yet' : 'Nog niemand'} label={label} />
  ) : (
    <Who empty={en ? 'No driver needed' : 'Geen chauffeur nodig'} emptyMark="–" label={label} />
  );
}
