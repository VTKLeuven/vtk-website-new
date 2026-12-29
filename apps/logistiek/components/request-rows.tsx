import type { ReactNode } from 'react';
import type { UitleenReservationStatus, UitleenTransportBookingStatus } from '@prisma/client';
import { Count, DateTile, Meta, Row, RouteLine, Tag } from '@/components/kit';
import type { IconName } from '@/components/logistics-icon';
import { ReservationStatusBadge, VanStatusBadge } from '@/components/status-badge';
import { memberFlesserkeLines, type GrantedLine } from '@/lib/flesserke-decision';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import type { Owner } from '@/lib/owner';
import { shortDay, shortPeriod, tileDay } from '@/lib/kit-dates';
import { dayPartLabel, toBrusselsDateValue, todayDateOnly, tripHoursLabel, tripTitle } from '@/lib/uitleen';
import { vehicleIconName } from '@/lib/vehicle-icon';

/**
 * Een aanvraag en een rit als rij, zoals een lid ze ziet: op de startpagina, bij
 * "Mijn aanvragen" en bij een evenement. Eén vorm, zodat je ze overal herkent:
 * de dag vooraan, de naam met de periode eronder, wat het is, en de status.
 */

export type RequestKind = 'material' | 'flesserke' | 'transport';

/** Het voertuig, met of zonder code en icoon: niet elke query haalt die op. */
export type RowVehicle = { nameNl: string; nameEn?: string; code?: string; icon?: string | null };

export function vehicleIcon(vehicle: RowVehicle): IconName {
  return vehicleIconName({ code: vehicle.code ?? vehicle.nameNl, icon: vehicle.icon });
}

export function vehicleName(vehicle: RowVehicle, locale: LogistiekLocale): string {
  return locale === 'en' ? (vehicle.nameEn ?? vehicle.nameNl) : vehicle.nameNl;
}

/** "8× Bierbank, 2× Verlengkabel" met de rest geteld. Leeg geeft `null`: geen kolom met niets. */
export function ContentsLine({
  lines,
  locale,
  max = 3,
}: {
  lines: ReadonlyArray<{ quantity: number; itemName: string }>;
  locale: LogistiekLocale;
  max?: number;
}) {
  if (lines.length === 0) return null;
  const rest = lines.length - max;
  return (
    <>
      {lines
        .slice(0, max)
        .map((line) => `${line.quantity}× ${line.itemName}`)
        .join(', ')}
      {rest > 0 ? (
        <>
          {' '}
          <Count>
            <span aria-hidden>+{rest}</span>
            <span className="sr-only">{locale === 'en' ? `and ${rest} more` : `en ${rest} andere`}</span>
          </Count>
        </>
      ) : null}
    </>
  );
}

type NamedLine = { quantity: number; itemName: string };

/**
 * Wat er in een aanvraag zit, voor `ContentsLine`. Bij flesserke wat het lid
 * vroeg zolang de aanvraag open staat, daarna wat toegekend is (M26); is er niets
 * toegekend, dan toch wat het vroeg, want een lege kolom zegt niet waarover de
 * afgewezen aanvraag ging.
 */
export function memberContents(reservation: {
  status: UitleenReservationStatus;
  lines: ReadonlyArray<NamedLine>;
  depotLines: ReadonlyArray<NamedLine>;
  flesserkeLines: ReadonlyArray<NamedLine & GrantedLine>;
}): NamedLine[] {
  const drinks = memberFlesserkeLines(reservation.status, reservation.flesserkeLines);
  return [
    ...reservation.lines,
    // Wat Logistiek bij de provincie bestelt, met dat erbij.
    ...reservation.depotLines.map((line) => ({ ...line, itemName: `${line.itemName} (depot)` })),
    ...(drinks.granted.length > 0 ? drinks.granted : drinks.refused).map((line) => ({
      ...line,
      quantity: line.shown,
    })),
  ];
}

/** "di 22 dec (voormiddag) tot wo 23 dec", of één dag wanneer er niets terugkomt. */
export function pickupPeriod(
  reservation: { pickupDate: Date; returnDate: Date; pickupPart?: string | null; returnPart?: string | null },
  locale: LogistiekLocale,
  { onlyPickup = false }: { onlyPickup?: boolean } = {}
): string {
  const day = (date: Date, part: string | null | undefined) => {
    const label = dayPartLabel(part, locale);
    return `${shortDay(date, locale, { dateOnly: true })}${label ? ` (${label})` : ''}`;
  };
  const pickup = day(reservation.pickupDate, reservation.pickupPart);
  if (onlyPickup) return pickup;
  if (!reservation.pickupPart && !reservation.returnPart) {
    return shortPeriod(reservation.pickupDate, reservation.returnDate, locale, { dateOnly: true });
  }
  return `${pickup} ${locale === 'en' ? 'to' : 'tot'} ${day(reservation.returnDate, reservation.returnPart)}`;
}

/** Afgehaald en voorbij de terugbrengdag: het ligt nog bij het lid. */
export function isOverdue(reservation: { status: string; returnDate: Date }, today = todayDateOnly()): boolean {
  return reservation.status === 'PICKED_UP' && reservation.returnDate < today;
}

export type ReservationRowData = {
  id: string;
  eventName: string;
  status: UitleenReservationStatus;
  pickupDate: Date;
  returnDate: Date;
  pickupPart?: string | null;
  returnPart?: string | null;
  /** Van wie het materiaal is; weggelaten is dat Logistiek. */
  owner?: Owner;
};

type SharedRow = {
  locale: LogistiekLocale;
  /** De post of werkgroep waarvoor het is. */
  group?: string | null;
  /** Extra `Tag`s naast de titel. */
  tags?: ReactNode;
  /** Extra `Meta`s achter de periode en de soort. */
  meta?: ReactNode;
  below?: ReactNode;
  past?: boolean;
  /** Een lijst die over maanden loopt, toont de maand; in een week zegt de weekdag meer. */
  tile?: 'weekday' | 'month';
};

export function ReservationRow({
  reservation,
  kinds,
  locale,
  group,
  tags,
  meta,
  middle,
  side,
  below,
  past = false,
  tile = 'weekday',
  named = true,
}: SharedRow & {
  reservation: ReservationRowData;
  kinds: ReadonlyArray<Exclude<RequestKind, 'transport'>>;
  /** Uit op de pagina van het evenement zelf: dan is de soort de titel, niet twintig keer dezelfde naam. */
  named?: boolean;
  /** Wat er gevraagd is. `null` houdt de kolom leeg open naast rijen die ze wel hebben. */
  middle?: ReactNode;
  /** Vervangt de status; standaard het merkteken van de aanvraag. */
  side?: ReactNode;
}) {
  const en = locale === 'en';
  const today = todayDateOnly();
  const late = isOverdue(reservation, today);
  const drinksOnly = kinds.length === 1 && kinds[0] === 'flesserke';
  const theokot = reservation.owner === 'THEOKOT';
  const kind = theokot
    ? en ? 'Equipment from Theokot' : 'Materiaal van het Theokot'
    : drinksOnly
    ? 'Flesserke'
    : kinds.includes('flesserke')
      ? en ? 'Equipment and Flesserke' : 'Materiaal en flesserke'
      : en ? 'Equipment' : 'Materiaal';
  return (
    <Row
      href={`/reservaties/${reservation.id}`}
      lead={
        <DateTile
          day={tileDay(reservation.pickupDate, locale, { dateOnly: true, top: tile })}
          today={!past && reservation.pickupDate.getTime() === today.getTime()}
          late={late}
          past={past}
        />
      }
      title={named ? reservation.eventName : kind}
      tags={
        <>
          {group ? <Tag srPrefix={en ? 'for ' : 'voor '}>{group}</Tag> : null}
          {tags}
        </>
      }
      meta={
        <>
          <Meta icon="reservation" strong label={en ? 'Period' : 'Periode'}>
            {pickupPeriod(reservation, locale, { onlyPickup: drinksOnly })}
          </Meta>
          {late ? (
            <Meta icon="alert" tone="danger">
              {en ? 'Overdue' : 'Te laat terug'}
            </Meta>
          ) : null}
          {named ? <Meta icon={theokot ? 'cup' : drinksOnly ? 'bottle' : 'material'}>{kind}</Meta> : null}
          {meta}
        </>
      }
      middle={middle}
      side={side ?? <ReservationStatusBadge status={reservation.status} locale={locale} />}
      below={below}
      dim={past}
    />
  );
}

export type TripRowData = {
  id: string;
  purpose: string;
  startAt: Date;
  endAt: Date;
  vehicle: RowVehicle;
  pickupAddress?: string | null;
  destination?: string | null;
};

export function TripRow({
  trip,
  href,
  status,
  locale,
  group,
  tags,
  meta,
  route = true,
  side,
  below,
  past = false,
  tile = 'weekday',
}: SharedRow & {
  trip: TripRowData;
  href?: string;
  status?: UitleenTransportBookingStatus;
  /** De kolom met van waar naar waar; uit op een lijst zonder middenkolom. */
  route?: boolean;
  /** Vervangt de status, bv. de chauffeur. */
  side?: ReactNode;
}) {
  const en = locale === 'en';
  const hours = tripHoursLabel(trip.startAt, trip.endAt, locale);
  const stops =
    trip.pickupAddress || trip.destination ? (
      <RouteLine pickup={trip.pickupAddress ?? null} destination={trip.destination ?? null} en={en} />
    ) : null;
  return (
    <Row
      href={href ?? `/vervoer/${trip.id}`}
      lead={
        <DateTile
          day={tileDay(trip.startAt, locale, { top: tile })}
          today={!past && toBrusselsDateValue(trip.startAt) === toBrusselsDateValue(new Date())}
          past={past}
        />
      }
      title={tripTitle(trip)}
      tags={
        <>
          {group ? <Tag srPrefix={en ? 'for ' : 'voor '}>{group}</Tag> : null}
          {tags}
        </>
      }
      meta={
        <>
          <Meta icon="clock" strong label={en ? 'Time' : 'Uur'}>
            {/* Met de maand op de tegel staat de weekdag nergens anders. */}
            {tile === 'month' ? `${shortDay(trip.startAt, locale)}, ${hours}` : hours}
          </Meta>
          <Meta icon={vehicleIcon(trip.vehicle)} label={en ? 'Vehicle' : 'Voertuig'}>
            {vehicleName(trip.vehicle, locale)}
          </Meta>
          {meta}
        </>
      }
      middle={route ? stops : undefined}
      side={side ?? (status ? <VanStatusBadge status={status} locale={locale} /> : null)}
      below={below}
      dim={past}
    />
  );
}

/**
 * De status op de donkere paginakop. Een eigen vlak eronder: de tinten van een
 * status zijn voor een licht paneel gemaakt en verdwijnen op het navy.
 */
export function HeadStatus({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2.5 rounded-full bg-vtk-surface py-2 pl-2.5 pr-4">
      {children}
    </span>
  );
}
