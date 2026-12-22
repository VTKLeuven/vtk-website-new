import { notFound } from 'next/navigation';
import { prisma } from '@vtk/db';
import {
  AdminHead,
  BackLink,
  DateTile,
  Empty,
  Group,
  GroupTitle,
  Meta,
  Panel,
  RouteLine,
  Row,
  Stack,
  Tag,
  Who,
} from '@/components/kit';
import { Avatar } from '@/components/person-avatar';
import { driverColorVar } from '@/lib/driver-colors';
import { tileDay } from '@/lib/kit-dates';
import { manageTitle } from '@/lib/page-title';
import { requireManage } from '@/lib/session';
import {
  isNightTrip,
  requesterLabel,
  toBrusselsDateValue,
  tripEventName,
  tripHoursLabel,
  tripTitle,
} from '@/lib/uitleen';
import { driverColorOverrides, tripsForDriver, type DriverTrip } from '@/lib/uitleen-server';
import { vehicleIconName } from '@/lib/vehicle-icon';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return manageTitle(
    'Chauffeur',
    async () => (await prisma.user.findUnique({ where: { id }, select: { name: true } }))?.name
  );
}

/**
 * Alle ritten van één chauffeur (T9).
 *
 * De chauffeurslijst zei "2 ritten gereden" en daar hield het op. De vraag
 * erachter is een verdeelvraag: krijgt niet altijd dezelfde persoon de late
 * ritten? Daarom staat er per rit bij of ze 's nachts eindigde, en hoeveel dat
 * er in totaal zijn.
 */
export default async function BeheerChauffeurRittenPage({ params }: { params: Promise<{ id: string }> }) {
  await requireManage();
  const { id } = await params;

  const [driver, trips, driverColors] = await Promise.all([
    prisma.user.findUnique({ where: { id }, select: { name: true, email: true } }),
    tripsForDriver(id),
    driverColorOverrides(),
  ]);
  if (!driver) notFound();

  const nightTrips = trips.filter((trip) => isNightTrip(trip.startAt, trip.endAt));

  const now = new Date();
  const coming = trips.filter((trip) => trip.endAt >= now);
  // Nieuwste eerst: wat net gereden is, zoek je vaker dan de eerste rit van het jaar.
  const driven = trips.filter((trip) => trip.endAt < now).reverse();

  return (
    <Stack>
      <AdminHead
        back={<BackLink href="/beheer/chauffeurs">Chauffeurs</BackLink>}
        title={
          <>
            <Avatar name={driver.name} color={driverColorVar(id, driverColors)} />
            {driver.name}
          </>
        }
        note={
          trips.length === 0
            ? 'Nog geen ritten toegewezen.'
            : `${trips.length} rit${trips.length === 1 ? '' : 'ten'}, waarvan ${nightTrips.length} nachtrit${
                nightTrips.length === 1 ? '' : 'ten'
              } (eindigt na 22:00).`
        }
      />

      {trips.length === 0 ? <Empty>Zodra je deze persoon op een rit zet, staat die hier.</Empty> : null}

      <>
        {coming.length > 0 ? (
          <Group labelledBy="ritten-komend">
            <GroupTitle id="ritten-komend" as="h3" title="Komende ritten" count={coming.length} />
            <Panel>
              {coming.map((trip) => (
                <TripItem key={trip.id} trip={trip} />
              ))}
            </Panel>
          </Group>
        ) : null}

        {driven.length > 0 ? (
          <Group labelledBy="ritten-gereden">
            <GroupTitle id="ritten-gereden" as="h3" title="Gereden" count={driven.length} />
            <Panel>
              {driven.map((trip) => (
                <TripItem key={trip.id} trip={trip} past />
              ))}
            </Panel>
          </Group>
        ) : null}
      </>
    </Stack>
  );
}

function TripItem({ trip, past = false }: { trip: DriverTrip; past?: boolean }) {
  const title = tripTitle(trip);
  const event = tripEventName(trip);
  return (
    <Row
      href={`/vervoer/${trip.id}`}
      lead={
        <DateTile
          day={tileDay(trip.startAt, 'nl', { top: 'month' })}
          today={toBrusselsDateValue(trip.startAt) === toBrusselsDateValue(new Date())}
          past={past}
        />
      }
      title={title}
      tags={
        <>
          <Tag srPrefix="voor ">{requesterLabel(trip)}</Tag>
          {isNightTrip(trip.startAt, trip.endAt) ? <Tag icon="moon">Nacht</Tag> : null}
        </>
      }
      meta={
        <>
          <Meta strong icon="clock">
            {tripHoursLabel(trip.startAt, trip.endAt)}
          </Meta>
          <Meta icon={vehicleIconName(trip.vehicle)}>{trip.vehicle.nameNl}</Meta>
          {event && event !== title ? (
            <Meta icon="event" label="Evenement">
              {event}
            </Meta>
          ) : null}
        </>
      }
      middle={<RouteLine pickup={trip.pickupAddress} destination={trip.destination} />}
      side={<Who name={trip.user.name} label="Aanvrager" />}
    />
  );
}
