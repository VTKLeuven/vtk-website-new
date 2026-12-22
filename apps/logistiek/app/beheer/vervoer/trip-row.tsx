import type { ReactNode } from 'react';
import Link from '@vtk/ui/link';
import { Chevron, DateTile, Meta, RouteLine, Tag, Who, type TagTone } from '@/components/kit';
import { VanStatusBadge } from '@/components/status-badge';
import type { VehicleIcon } from '@/lib/vehicle-icon';
import { tileDay } from '@/lib/kit-dates';
import { requesterLabel, tripEventName, tripTitle } from '@/lib/uitleen';
import type { AdminTripRow } from '@/lib/uitleen-server';
import { dateLabel, hoursLabel, isToday, weekdayLabel } from './trip-format';

/** Wat een rij toont en niet in `AdminTripRow` zit; de pagina haalt het erbij. */
export type TripRowExtras = {
  vehicleIcon: VehicleIcon;
  pickupAddress: string | null;
  destination: string | null;
  /** De kleur van de chauffeur, zoals in de planning. */
  driverColor?: string;
};

/**
 * Het paneel met de rijen van een lijst.
 *
 * Zoals `Panel` uit de kit, maar zonder container query op de lijst zelf: een
 * container kan het houvast worden van `position: fixed`, en dan zit het blad van
 * de gekozen rit op een telefoon in de lijst gevangen in plaats van over het
 * scherm te liggen. Elke rij is hier haar eigen container.
 */
export function TripList({ children }: { children: ReactNode }) {
  return (
    <ul className="kit-panel" style={{ containerType: 'normal' }}>
      {children}
    </ul>
  );
}

/**
 * Eén rit in de lijst: wanneer, waarvoor, voor wie, de route, en wie rijdt.
 *
 * De hele rij is een link naar `?rit=<id>`: daar opent het paneel met de
 * beslissing of het beheer van die ene rit, onder deze rij (`children`). Nog eens
 * klikken sluit het. `data-rit` staat op de link en niet op het hele item, want
 * `ScrollToRit` kijkt of de rij in beeld staat, en met het paneel erbij is dat
 * nooit zo.
 */
export function TripRow({
  trip,
  extras,
  href,
  selected,
  extraLegs = 0,
  side,
  warning,
  children,
}: {
  trip: AdminTripRow;
  extras: TripRowExtras;
  href: string;
  selected: boolean;
  /** Andere helften van dezelfde aanvraag (heen en terug, of een tweede voertuig). */
  extraLegs?: number;
  /** De laatste kolom: wie het vroeg, wie rijdt, of hoe het afliep. */
  side: 'aanvrager' | 'chauffeur' | 'status';
  /** Hoogstens één label naast de titel. */
  warning?: { label: string; tone: TagTone } | null;
  children?: ReactNode;
}) {
  const event = tripEventName(trip);
  const title = tripTitle(trip);
  const vehicle = `${trip.vehicle.nameNl}${
    trip.tripLeg ? ` (${trip.tripLeg === 'HEEN' ? 'heen' : 'terug'})` : extraLegs > 0 ? ` +${extraLegs}` : ''
  }`;
  const started = trip.startAt.getTime() < Date.now();
  const today = isToday(trip.startAt);

  return (
    <li>
      <div className="kit-item" data-open={selected ? 'true' : undefined} style={{ container: 'kit / inline-size' }}>
        <Link
          href={href}
          scroll={false}
          data-rit={trip.id}
          aria-current={selected ? 'true' : undefined}
          aria-label={`${title}, ${dateLabel(trip.startAt)} ${hoursLabel(trip)}, ${vehicle}, ${requesterLabel(trip)}`}
          className="kit-row"
          data-lead=""
          data-mid=""
          data-side=""
          data-end=""
        >
          <span className="kit-lead">
            <DateTile
              day={tileDay(trip.startAt, 'nl', { top: 'month' })}
              today={today}
              late={started && !today && trip.status === 'REQUESTED'}
              past={started && !today && trip.status !== 'REQUESTED'}
            />
          </span>

          <span className="kit-main">
            <span className="kit-title-line">
              <span className="kit-title">{title}</span>
              <Tag srPrefix="voor ">{requesterLabel(trip)}</Tag>
              {warning ? <Tag tone={warning.tone}>{warning.label}</Tag> : null}
            </span>
            <span className="kit-meta">
              <Meta strong icon="clock">
                {weekdayLabel(trip.startAt)} {hoursLabel(trip)}
              </Meta>
              <Meta icon={extras.vehicleIcon}>{vehicle}</Meta>
              {event && event !== title ? (
                <Meta icon="event" label="Evenement">
                  {event}
                </Meta>
              ) : null}
              {trip.reservation ? <Meta icon="box">Levering</Meta> : null}
              {side === 'status' && trip.driver ? (
                <Meta icon="driver" label="Chauffeur">
                  {trip.driver.name}
                </Meta>
              ) : null}
            </span>
          </span>

          <span className="kit-mid">
            <RouteLine pickup={extras.pickupAddress} destination={extras.destination} />
          </span>

          <span className="kit-side">
            {side === 'status' ? <VanStatusBadge status={trip.status} /> : null}
            {side === 'aanvrager' ? <Who name={trip.user.name} label="Aanvrager" /> : null}
            {side === 'chauffeur' ? (
              <Who
                name={trip.driver?.name}
                color={extras.driverColor}
                empty={trip.vehicle.needsDriver ? 'Nog niemand' : 'Geen chauffeur nodig'}
                emptyMark={trip.vehicle.needsDriver ? '?' : '–'}
                label="Chauffeur"
              />
            ) : null}
          </span>

          <Chevron />
        </Link>
      </div>
      {children}
    </li>
  );
}
