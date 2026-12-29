import { redirect } from 'next/navigation';
import Link from '@vtk/ui/link';
import {
  AdminHead,
  Empty,
  Group,
  GroupTitle,
  Meta,
  Panel,
  RouteLine,
  Row,
  Stack,
  Tag,
  TextLink,
  Tile,
  Who,
} from '@/components/kit';
import { driverColorVar } from '@/lib/driver-colors';
import { shortDay } from '@/lib/kit-dates';
import { dayPartLabel, todayDateOnly, tripHoursLabel } from '@/lib/uitleen';
import { vehicleIconName } from '@/lib/vehicle-icon';
import { canManage, canManageOwner, requireManage, requireSession } from '@/lib/session';
import { copy, getLocale } from '@/lib/i18n';
import { adminAgenda, adminWorkCounts, driverColorOverrides, flesserkeExpiringCount } from '@/lib/uitleen-server';
import { beheerRequestHref, THEOKOT_REQUESTS_PATH } from '@/lib/request-href';

// Absoluut: de pagina deelt haar segment met de layout van het beheer, en een
// sjabloon geldt enkel voor de pagina's eronder.
export async function generateMetadata() {
  return { title: { absolute: `Overzicht · ${copy[await getLocale()].manageTitle}` } };
}

/**
 * Het overzicht van het beheer: wat er te doen is, en wat er vandaag gebeurt.
 *
 * Voordien een blok "Werkvoorraad / Acties en lopend werk / De actuele stand van
 * materiaal en transport", twee kaarten met elk vier tellers, en "Operationeel
 * vandaag" (C2, L3 uit de audit van november 2026). De helft van die tellers
 * telde alles sinds het begin ("teruggebracht", "uitgevoerd") en vroeg dus niets;
 * de rijen van vandaag waren geen links. Nu staat er per rij één taak met haar
 * aantal, en elke regel van vandaag opent zijn aanvraag of rit.
 */
export default async function BeheerDashboardPage() {
  // Dit overzicht is dat van Logistiek; wie enkel het Theokot beheert, begint bij
  // zijn eigen aanvragen.
  const viewer = await requireSession();
  if (!canManage(viewer) && canManageOwner(viewer, 'THEOKOT')) redirect(THEOKOT_REQUESTS_PATH);
  await requireManage();

  const today = todayDateOnly();
  const [work, agenda, expiring, driverColors] = await Promise.all([
    adminWorkCounts(),
    adminAgenda(today, today),
    flesserkeExpiringCount(),
    driverColorOverrides(),
  ]);

  const tasks: Array<{ label: string; short: string; hint: string; count: number; href: string; urgent?: boolean }> = [
    {
      label: 'Materiaalaanvragen te beslissen',
      short: 'Materiaal',
      hint: 'Materiaal dat op een ja of nee wacht.',
      count: work.decideMaterial,
      href: '/beheer/aanvragen',
      urgent: true,
    },
    {
      label: 'Flesserke-aanvragen te beslissen',
      short: 'Flesserke',
      hint: 'Drank en verbruiksgoederen die op een ja of nee wachten.',
      count: work.decideFlesserke,
      href: '/beheer/flesserke/aanvragen',
      urgent: true,
    },
    {
      label: 'Ritaanvragen te beslissen',
      short: 'Ritten',
      hint: 'Heen en terug tellen als één aanvraag.',
      count: work.decideTrips,
      href: '/beheer/vervoer',
      urgent: true,
    },
    {
      label: 'Te laat terug',
      short: 'Te laat terug',
      hint: 'Afgehaald materiaal waarvan de terugbrengdag voorbij is.',
      count: work.overdue,
      href: '/beheer/aanvragen',
      urgent: true,
    },
    {
      label: 'Ritten zonder chauffeur',
      short: 'Chauffeurs',
      hint: 'Goedgekeurd, nog niet gereden, en Logistiek rijdt het voertuig.',
      count: work.noDriver,
      href: '/beheer/vervoer',
      urgent: true,
    },
    {
      label: 'Nog niet betaald',
      short: 'Betalingen',
      hint: 'Goedgekeurde aanvragen en ritten van externen zonder betaling.',
      count: work.unpaid,
      href: '/beheer/aanvragen',
    },
    {
      label: 'Waarborg terug te geven',
      short: 'Waarborgen',
      hint: 'Teruggebracht door een externe, waarborg nog niet terug.',
      count: work.deposits,
      href: '/beheer/aanvragen',
    },
    // Enkel wanneer er iets vervalt (M11): een vaste regel met een nul zou elke
    // week zeggen dat er niets te doen is.
    ...(expiring > 0
      ? [
          {
            label: 'Flesserke dat binnen een maand vervalt',
            short: 'Vervaldatums',
            hint: 'Of zijn al vervallen. Opent de flesserke-lijst met enkel die producten.',
            count: expiring,
            href: '/beheer/flesserke?vervalt=maand',
          },
        ]
      : []),
  ];

  const nothingToday =
    agenda.pickups.length === 0 && agenda.returns.length === 0 && agenda.vanBookings.length === 0;
  // Een taak met nul is geen taak: die staat samen op één regel onderaan, zodat
  // je ze nog kan openen maar niet moet lezen.
  const open = tasks.filter((task) => task.count > 0);
  const done = tasks.filter((task) => task.count === 0);

  return (
    <Stack>
      <AdminHead title="Overzicht" />

      <Group labelledBy="tasks-title">
        <GroupTitle id="tasks-title" title="Te doen" />
        {open.length === 0 ? (
          <Empty>Alles is bij. Een nieuwe aanvraag verschijnt hier vanzelf.</Empty>
        ) : (
          <Panel>
            {open.map((task) => (
              <Row
                key={task.label}
                href={task.href}
                lead={<Tile tone={task.urgent ? 'yellow' : undefined}>{task.count}</Tile>}
                title={task.label}
                meta={task.hint}
              />
            ))}
          </Panel>
        )}
        {done.length > 0 ? (
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-vtk-muted">
            <span>Niets te doen bij</span>
            {done.map((task) => (
              <Link key={task.label} href={task.href} className="font-medium underline underline-offset-4 hover:text-vtk-ink">
                {task.short}
              </Link>
            ))}
          </p>
        ) : null}
      </Group>

      <Group labelledBy="today-title">
        <GroupTitle
          id="today-title"
          title="Vandaag"
          note={shortDay(today, 'nl', { dateOnly: true })}
          action={<TextLink href="/beheer/kalender">Volledige kalender</TextLink>}
        />
        {nothingToday ? (
          <Empty>Niets gepland vandaag.</Empty>
        ) : (
          <Panel>
            {agenda.pickups.map((reservation) => (
              <Row
                key={`p-${reservation.id}`}
                href={beheerRequestHref(reservation)}
                lead={<Tile icon="box" tone="yellow" />}
                title={reservation.eventName}
                tags={reservation.group ? <Tag srPrefix="voor ">{reservation.group.nameNl}</Tag> : null}
                meta={
                  <>
                    <Meta strong>Afhalen</Meta>
                    {reservation.pickupPart ? <Meta icon="clock">{dayPartLabel(reservation.pickupPart)}</Meta> : null}
                  </>
                }
                middle={todayDetail(reservation)}
                side={<Who name={reservation.user.name} label="Aanvrager" />}
              />
            ))}
            {agenda.vanBookings.map((booking) => (
              <Row
                key={`v-${booking.id}`}
                href={`/beheer/vervoer?rit=${booking.id}`}
                lead={<Tile icon={vehicleIconName(booking.vehicle)} />}
                title={booking.purpose.split('\n')[0]}
                tags={<Tag srPrefix="voor ">{booking.group?.nameNl ?? booking.user.name}</Tag>}
                meta={
                  <>
                    <Meta strong icon="clock">
                      {tripHoursLabel(booking.startAt, booking.endAt)}
                    </Meta>
                    <Meta>{booking.vehicle.nameNl}</Meta>
                  </>
                }
                middle={<RouteLine pickup={booking.pickupAddress} destination={booking.destination} />}
                side={
                  <Who
                    name={booking.driver?.name}
                    color={booking.driver ? driverColorVar(booking.driver.id, driverColors) : undefined}
                    empty="Nog niemand"
                    label="Chauffeur"
                  />
                }
              />
            ))}
            {agenda.returns.map((reservation) => (
              <Row
                key={`r-${reservation.id}`}
                href={beheerRequestHref(reservation)}
                lead={<Tile icon="undo" />}
                title={reservation.eventName}
                tags={reservation.group ? <Tag srPrefix="voor ">{reservation.group.nameNl}</Tag> : null}
                meta={
                  <>
                    <Meta strong>Terugbrengen</Meta>
                    {reservation.returnPart ? <Meta icon="clock">{dayPartLabel(reservation.returnPart)}</Meta> : null}
                  </>
                }
                middle={todayDetail(reservation)}
                side={<Who name={reservation.user.name} label="Aanvrager" />}
              />
            ))}
          </Panel>
        )}
      </Group>
    </Stack>
  );
}

/**
 * Wat er meegaat of terugkomt. Een flesserke-aanvraag heeft geen
 * materiaallijnen, en stond hier daardoor zonder inhoud (M26); de agenda haalt
 * enkel de flesserke-lijnen op die meegaan.
 */
function todayDetail(reservation: {
  lines: Array<{ quantity: number; itemName: string; lineStatus: string }>;
  flesserkeLines: Array<{ quantity: number; itemName: string }>;
}): string {
  return [...reservation.lines.filter((line) => line.lineStatus !== 'REJECTED'), ...reservation.flesserkeLines]
    .map((line) => `${line.quantity}× ${line.itemName}`)
    .join(', ');
}
