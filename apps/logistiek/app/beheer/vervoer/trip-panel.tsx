import type { ReactNode } from 'react';
import Link from '@vtk/ui/link';
import { AuditTimeline } from '@/components/audit-timeline';
import { EventLink } from '@/components/event-link';
import {
  Block,
  DetailGrid,
  Facts,
  LogisticsNote,
  MapsButton,
  Notice,
  People,
  Person,
  Quiet,
  RouteStops,
  Who,
} from '@/components/kit';
import { LinkedText } from '@/components/linked-text';
import { LogisticsIcon } from '@/components/logistics-icon';
import { Avatar } from '@/components/person-avatar';
import { PhoneLink } from '@/components/phone-link';
import { VanStatusBadge } from '@/components/status-badge';
import { TripHelpers } from '@/components/trip-helpers';
import { TripShift } from '@/components/trip-shift';
import { driverColorVar, type DriverColorOverrides } from '@/lib/driver-colors';
import type { TripShiftView } from '@/lib/uitleen-server/bijrijdshift';
import { withoutRequester, type TripPostMembers } from '@/lib/trip-post-members';
import {
  canDeleteTransport,
  chargesRequester,
  eventOptions,
  formatPriceCents,
  requesterLabel,
  toDatetimeLocalValue,
  transportDeleteDescription,
  tripTitle,
} from '@/lib/uitleen';
import {
  activeGroups,
  adminTransportDetail,
  adminVehicles,
  approvedSameDay,
  driverColorOverrides,
  driverOptions,
  hasSucceededPayment,
  postMembersWithPhones,
  selectableEvents,
  teamEditsForTransport,
  transportAuditLogsByBooking,
  tripShifts,
} from '@/lib/uitleen-server';
import { vehicleIconName, type VehicleIcon } from '@/lib/vehicle-icon';
import { PanelEscape } from './panel-escape';
import { TransportControls } from './transport-controls';
import { TransportDecisionForms } from './transport-decision-forms';
import { TransportDeleteButton } from './transport-delete';
import { TransportUndoButtons } from './transport-undo';
import { dateLabel, hoursLabel } from './trip-format';

const SHIFT_URL = `${process.env.VTK_MAIN_URL || 'https://vtk.be'}/shift`;

/**
 * Het paneel van één rit: de feiten, de beslissing of het beheer, de historiek
 * (P1, M1 uit de audit van november 2026).
 *
 * Er staat er hoogstens één open, gekozen met `?rit=<id>`, en enkel dat ene
 * paneel haalt de chauffeurs, voertuigen, posten en evenementen op. Voordien
 * rendeerde de lijst dit paneel voor élke rit, twee keer (kaarten en tabel),
 * met al die keuzelijsten erin: 344 kB HTML voor elf ritten.
 *
 * Op een telefoon is het een blad dat onderaan over de lijst ligt, met een waas
 * erachter die sluit bij een tik; op een breed scherm staat het onder de rij
 * waarop je klikte.
 */
export async function TripPanel({
  id,
  closeHref,
  attached,
}: {
  id: string;
  closeHref: string;
  /** Onder zijn rij in de lijst: die zegt op een breed scherm de titel en de uren al. */
  attached: boolean;
}) {
  const group = await adminTransportDetail(id);
  const selected = group?.find((leg) => leg.id === id);
  if (!group || !selected) {
    return (
      <PanelShell title="Rit niet gevonden" closeHref={closeHref} attached={attached}>
        <Quiet>Deze rit bestaat niet (meer). Misschien werd ze net verwijderd.</Quiet>
      </PanelShell>
    );
  }

  // Een heen-en-terugaanvraag wordt in één keer beslist, dus staan beide helften
  // in het paneel. Eens beslist is elke helft een eigen rit met een eigen
  // chauffeur, en dan toont het paneel enkel de gekozen helft.
  const legs = selected.status === 'REQUESTED' ? group.filter((leg) => leg.status === 'REQUESTED') : [selected];
  const [first] = legs;
  const ids = legs.map((leg) => leg.id);
  const [
    drivers,
    vehicles,
    groups,
    events,
    auditLogs,
    teamEdits,
    sameDay,
    postMembers,
    shifts,
    driverColors,
  ] = await Promise.all([
    driverOptions(),
    adminVehicles(),
    activeGroups(),
    selectableEvents(),
    transportAuditLogsByBooking(ids),
    teamEditsForTransport(legs.map((leg) => ({ id: leg.id, userId: leg.userId }))),
    first.status === 'REQUESTED' ? approvedSameDay(first.vehicleId, first.startAt, ids) : Promise.resolve([]),
    // Beide helften rijden voor dezelfde post; welke helft geen bijrijder heeft,
    // beslist `TripHelpers` zelf.
    postMembersWithPhones([first.groupId]),
    tripShifts(ids),
    driverColorOverrides(),
  ]);
  const postContacts: TripPostMembers | null =
    first.groupId && first.group
      ? withoutRequester(first.group.nameNl, postMembers.get(first.groupId), first.userId)
      : null;
  const eventChoices = eventOptions(events);
  const vehicle = vehicles.find((entry) => entry.id === first.vehicleId);
  const vehicleIconFor = (vehicleId: string): VehicleIcon => {
    const found = vehicles.find((entry) => entry.id === vehicleId);
    return found ? vehicleIconName(found) : 'van';
  };
  // Heen en terug gaan samen weg, dus telt de hele groep (R1).
  const deletable = group.every(canDeleteTransport);
  const changes = [...new Set(legs.flatMap((leg) => teamEdits.get(leg.id) ?? []))];

  const audit = legs.flatMap((leg) => auditLogs.get(leg.id) ?? []);

  return (
    <PanelShell
      title={tripTitle(first)}
      subtitle={`Voor ${requesterLabel(first)}, door ${first.user.name}`}
      status={<VanStatusBadge status={first.status} />}
      closeHref={closeHref}
      attached={attached}
    >
      {legs.map((leg, index) => (
        <LegFacts
          key={leg.id}
          leg={leg}
          vehicleIcon={vehicleIconFor(leg.vehicleId)}
          showLegLabel={legs.length > 1}
          first={index === 0}
          driverPhone={leg.driverId ? (drivers.find((driver) => driver.id === leg.driverId)?.phone ?? null) : null}
          driverColors={driverColors}
          eventChoices={eventChoices}
          postMembers={postContacts}
          shifts={shifts.get(leg.id) ?? []}
        />
      ))}

      {changes.length > 0 ? (
        <Notice size="small" tone="info" icon="edit" title="Logistiek paste de aanvraag aan">
          <ul className="grid gap-0.5">
            {changes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Notice>
      ) : null}

      {first.status === 'REQUESTED' ? (
        <TransportDecisionForms
          bookingId={first.id}
          legs={legs.map((leg) => ({
            id: leg.id,
            startAt: toDatetimeLocalValue(leg.startAt),
            endAt: toDatetimeLocalValue(leg.endAt),
            // Waarom deze rit apart staat: heen/terug of een tweede voertuig.
            label:
              legs.length > 1
                ? [
                    leg.tripLeg === 'TERUG' ? 'Terugrit' : leg.tripLeg === 'HEEN' ? 'Heenrit' : null,
                    new Set(legs.map((other) => other.vehicleId)).size > 1 ? leg.vehicle.nameNl : null,
                  ]
                    .filter(Boolean)
                    .join(', ') || 'Rit'
                : null,
          }))}
          drivers={drivers}
          pricingIsPerKm={first.pricingMode === 'PER_KM'}
          requesterType={first.requesterType}
          needsDriver={first.vehicle.needsDriver}
          needsVanDriver={vehicle?.needsVanDriver ?? false}
          sameDayBookings={sameDay.map((other) => `${hoursLabel(other)}: ${tripTitle(other)}`)}
        />
      ) : null}

      {first.status === 'APPROVED'
        ? legs.map((leg) => (
            <TransportControls
              key={leg.id}
              bookingId={leg.id}
              vehicleId={leg.vehicleId}
              driverId={leg.driverId}
              driver={leg.driver}
              pricingMode={leg.pricingMode}
              paid={hasSucceededPayment(leg.payments) || leg.paidOfflineAt !== null}
              requesterType={leg.requesterType}
              drivers={drivers}
              vehicles={vehicles
                .filter((entry) => entry.active)
                .map((entry) => ({
                  id: entry.id,
                  name: entry.nameNl,
                  needsVanDriver: entry.needsVanDriver,
                  needsDriver: entry.needsDriver,
                }))}
              groups={groups.map((group) => ({ id: group.id, name: group.nameNl }))}
              assignedGroupId={leg.assignedGroupId}
            />
          ))
        : null}

      <AuditTimeline entries={audit} />

      {/* Rechtzetten en verwijderen helemaal onderaan en los van de beslissing
          (V3): afwijzen is routine, verwijderen de ene onomkeerbare actie. */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-vtk-navy/10 pt-4 empty:hidden">
        <TransportUndoButtons
          bookingId={first.id}
          status={first.status}
          paidOffline={first.paidOfflineAt !== null}
          paidOnline={hasSucceededPayment(first.payments)}
        />
        {deletable ? (
          <TransportDeleteButton
            bookingId={first.id}
            title={tripTitle(first)}
            count={group.length}
            description={transportDeleteDescription(group)}
          />
        ) : null}
      </div>
    </PanelShell>
  );
}

type DetailLeg = NonNullable<Awaited<ReturnType<typeof adminTransportDetail>>>[number];

/** De feiten van één helft: de rit, de route en de nota's, en wie erbij hoort. */
function LegFacts({
  leg,
  vehicleIcon,
  showLegLabel,
  first,
  driverPhone,
  driverColors,
  eventChoices,
  postMembers,
  shifts,
}: {
  leg: DetailLeg;
  vehicleIcon: VehicleIcon;
  showLegLabel: boolean;
  first: boolean;
  driverPhone: string | null;
  driverColors: DriverColorOverrides;
  eventChoices: ReturnType<typeof eventOptions>;
  postMembers: TripPostMembers | null;
  shifts: TripShiftView[];
}) {
  // R4: enkel externen betalen; prijs en betaalstatus staan nergens bij een
  // interne aanvraag.
  const charged = chargesRequester(leg.requesterType);
  const paid = hasSucceededPayment(leg.payments) || leg.paidOfflineAt !== null;
  const legName = leg.tripLeg === 'TERUG' ? 'Terugrit' : leg.tripLeg === 'HEEN' ? 'Heenrit' : leg.vehicle.nameNl;
  // De titel is enkel de eerste regel van "waarvoor".
  const fullPurpose = leg.purpose.trim() === tripTitle(leg) ? null : leg.purpose;

  return (
    <div className={first ? undefined : 'border-t border-vtk-navy/10 pt-4'}>
      <DetailGrid>
        <Block title={showLegLabel ? legName : 'Rit'} as="h4">
          {fullPurpose ? <p className="whitespace-pre-line text-sm text-vtk-body">{fullPurpose}</p> : null}
          <Facts
            layout="stack"
            items={[
              { icon: 'clock', label: 'Wanneer', value: `${dateLabel(leg.startAt)}, ${hoursLabel(leg)}` },
              {
                icon: vehicleIcon,
                label: 'Voertuig',
                value: leg.vehicle.nameNl,
                note: leg.vehicle.needsDriver ? null : 'Geen chauffeur nodig',
              },
              charged && {
                icon: 'euro',
                label: 'Prijs',
                value: formatPriceCents(leg.priceCents),
                note: leg.paymentMode ? (paid ? 'Betaald' : 'Nog niet betaald') : null,
              },
              leg.reservation && {
                icon: 'box',
                label: 'Levering voor',
                value: (
                  <Link
                    href={`/beheer/aanvragen/${leg.reservation.id}`}
                    className="underline decoration-vtk-yellow decoration-2 underline-offset-4"
                  >
                    {leg.reservation.eventName}
                  </Link>
                ),
              },
              leg.cargoNote ? { icon: 'material', label: 'Lading', value: <LinkedText text={leg.cargoNote} /> } : null,
              leg.kilometers !== null && { icon: 'forward', label: 'Gereden', value: `${leg.kilometers} km` },
              {
                icon: 'event',
                label: 'Hoort bij evenement',
                value: (
                  <EventLink
                    target={{ kind: 'transport', id: leg.id }}
                    events={eventChoices}
                    current={leg.event}
                    looseName={leg.event ? null : leg.eventName}
                    showLabel={false}
                  />
                ),
              },
            ]}
          />
        </Block>

        <Block title="Route" as="h4">
          <RouteStops pickup={leg.pickupAddress} destination={leg.destination} />
          <MapsButton pickup={leg.pickupAddress} destination={leg.destination} />
          {leg.adminNote ? (
            <LogisticsNote>
              <LinkedText text={leg.adminNote} />
            </LogisticsNote>
          ) : null}
          {leg.memberNote ? (
            <ul className="kit-thread">
              <li className="kit-bubble">
                <Avatar name={leg.user.name} size="small" />
                <div className="kit-bubble-text">
                  <span className="kit-bubble-meta">Nota van {leg.user.name}</span>
                  <LinkedText text={leg.memberNote} />
                </div>
              </li>
            </ul>
          ) : null}
        </Block>

        <Block title="Mensen" as="h4">
          <People>
            <Person name={leg.user.name} role="Aanvrager" phone={leg.contactPhone} email={leg.user.email} />
            {leg.driver ? (
              <Person
                name={leg.driver.name}
                role="Chauffeur"
                phone={driverPhone}
                color={driverColorVar(leg.driver.id, driverColors)}
              />
            ) : leg.vehicle.needsDriver ? (
              <li>
                <Who empty="Nog geen chauffeur" />
              </li>
            ) : null}
          </People>
          <TripHelpers
            variant="people"
            bookingId={leg.id}
            helpers={leg.helpers}
            legacyNote={leg.helpersNote}
            canEdit={leg.status === 'REQUESTED' || leg.status === 'APPROVED'}
            postMembers={postMembers}
          />
          {leg.helpersPhone ? (
            <p className="text-sm text-vtk-body">
              Bijrijder bellen: <PhoneLink number={leg.helpersPhone} />
            </p>
          ) : null}
          {/* Het team mag op elke rit een bijrijdshift zetten. */}
          <div className="empty:hidden">
            <TripShift
              bookingId={leg.id}
              trip={{ status: leg.status, startAt: leg.startAt.toISOString(), endAt: leg.endAt.toISOString() }}
              shifts={shifts}
              canCreate
              groupName={leg.group?.nameNl ?? null}
              shiftUrl={SHIFT_URL}
            />
          </div>
        </Block>
      </DetailGrid>
    </div>
  );
}

function PanelShell({
  title,
  subtitle,
  status,
  closeHref,
  attached,
  children,
}: {
  title: string;
  subtitle?: string;
  status?: ReactNode;
  closeHref: string;
  attached: boolean;
  children: ReactNode;
}) {
  return (
    <>
      {/* Op een telefoon dekt het blad de lijst half toe; een tik ernaast sluit. */}
      <Link
        href={closeHref}
        scroll={false}
        aria-hidden
        tabIndex={-1}
        className="fixed inset-0 z-40 bg-vtk-scrim/50 md:hidden"
      />
      <section
        aria-label={`Rit: ${title}`}
        style={{ container: 'kit / inline-size' }}
        className={`max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-50 max-md:max-h-[85dvh] max-md:overflow-y-auto max-md:rounded-t-[22px] max-md:bg-vtk-surface max-md:pb-6 max-md:shadow-2xl ${
          attached ? 'md:border-t md:border-vtk-navy/10 md:pb-6' : 'md:rounded-[18px] md:border md:border-vtk-navy/10 md:bg-vtk-surface md:pb-6'
        }`}
      >
        <PanelEscape closeHref={closeHref} />
        <header
          className={`flex items-start justify-between gap-3 px-[18px] pb-3 pt-4 max-md:flex-wrap max-md:gap-y-2 max-md:sticky max-md:top-0 max-md:z-10 max-md:border-b max-md:border-vtk-navy/10 max-md:bg-vtk-surface max-md:px-4 ${
            attached ? 'md:items-center' : ''
          }`}
        >
          <div className="min-w-0 max-md:flex-1">
            <h3 className={`kit-title ${attached ? 'md:sr-only' : ''}`}>{title}</h3>
            {subtitle ? <p className="kit-quiet">{subtitle}</p> : null}
          </div>
          {/* Op een telefoon staat de status onder de titel, anders houdt een lange titel
              maar de helft van de breedte over. */}
          {status ? <div className="shrink-0 max-md:order-last max-md:basis-full md:ml-auto">{status}</div> : null}
          <Link href={closeHref} scroll={false} title="Sluiten (Esc)" className="kit-round">
            <LogisticsIcon name="close" className="h-4 w-4" strokeWidth={2} />
            <span className="sr-only">Sluiten</span>
          </Link>
        </header>
        <div className="grid gap-5 px-[18px] max-md:px-4 max-md:pt-3">{children}</div>
      </section>
    </>
  );
}
