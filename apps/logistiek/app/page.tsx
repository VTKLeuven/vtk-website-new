import Link from '@vtk/ui/link';
import { ExternClosed } from '@/components/extern-closed';
import { Empty, Group, GroupTitle, Panel, Stack, Status, TextLink, Tile, Who } from '@/components/kit';
import { LoginGate } from '@/components/login-gate';
import { PageShell } from '@/components/page-shell';
import { ContentsLine, memberContents, ReservationRow, TripRow } from '@/components/request-rows';
import { externalRequestsBlocked, getSession, requestsAsExternal } from '@/lib/session';
import { copy, getLocale } from '@/lib/i18n';
import { getPublicCopy } from '@/lib/public-copy';
import { catalogSourceHref } from '@/lib/catalog-entry';
import { driverStatus, getLogistiekSettings, memberStartOverview, showsMyTrips } from '@/lib/uitleen-server';

/** Zoveel rijen tonen we van wat loopt; de rest staat op "Mijn aanvragen". */
const OPEN_ROWS = 5;

/**
 * De startpagina van een lid: bovenaan één lage rij om iets nieuws aan te
 * vragen, dan wat er loopt, dan de ritten die het rijdt. Zie
 * docs/design-decisions.md, "De startpagina van de uitleendienst is persoonlijk".
 */
export default async function LogistiekHome() {
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  if (!session) return <LoginGate />;

  const t = copy[locale];
  const en = locale === 'en';
  const groupIds = session.groups.map((group) => group.id);
  const groupNames = new Map(session.groups.map((group) => [group.id, en ? group.nameEn : group.nameNl]));
  const [content, driver, settings, overview] = await Promise.all([
    getPublicCopy(locale),
    driverStatus(session.user.id, groupIds),
    getLogistiekSettings(),
    memberStartOverview(session.user.id, groupIds),
  ]);
  // S1: het zegt het hier al, zodat niemand eerst een formulier invult om pas
  // bij de indienknop te ontdekken dat het nog dicht staat.
  const blocked = externalRequestsBlocked(session, settings);

  // Materiaal en ritten in één lijst, op hun eerste dag: zo staat bovenaan wat
  // het eerst komt, wat het ook is. De query haalt van elk de eerste vijf op,
  // dus de eerste vijf samen kloppen altijd.
  const open = [
    ...overview.reservations.map((reservation) => ({
      at: reservation.pickupDate.getTime(),
      row: (
        <ReservationRow
          key={reservation.id}
          reservation={reservation}
          kinds={
            reservation.flesserkeLines.length > 0
              ? reservation.lines.length + reservation.depotLines.length > 0
                ? ['material', 'flesserke']
                : ['flesserke']
              : ['material']
          }
          locale={locale}
          tile="month"
          group={reservation.group ? (en ? reservation.group.nameEn : reservation.group.nameNl) : null}
          middle={<ContentsLine locale={locale} lines={memberContents(reservation)} />}
        />
      ),
    })),
    ...overview.trips.map((trip) => ({
      at: trip.startAt.getTime(),
      row: (
        <TripRow
          key={trip.id}
          trip={trip}
          status={trip.status}
          locale={locale}
          tile="month"
          group={trip.groupId ? groupNames.get(trip.groupId) : null}
        />
      ),
    })),
  ].sort((a, b) => a.at - b.at);
  const openTotal = overview.reservationCount + overview.tripCount;

  const actions = [
    { href: '/materiaal', icon: 'material' as const, title: t.homeMaterial, lead: content.homeMaterialLead },
    { href: '/vervoer', icon: 'van' as const, title: t.homeVan, lead: content.homeVanLead },
    // Flesserke enkel voor wie bij een post of werkgroep hoort: het is er enkel
    // voor de interne werking, en een knop die een externe naar een geweigerd
    // formulier stuurt, helpt niemand.
    ...(requestsAsExternal(session)
      ? []
      : [
          {
            href: '/flesserke',
            icon: 'bottle' as const,
            title: t.navFlesserke,
            lead: en ? 'Drinks and supplies for an activity of your post.' : 'Drank en verbruik voor een activiteit van je post.',
          },
          // Het depot van de provincie (D14) is een bron in /materiaal (D15).
          // De link blijft: de keuze boven de zoekbalk is klein, en wie niet
          // weet dat het depot bestaat, zoekt er niet naar.
          { href: catalogSourceHref('depot'), icon: 'building' as const, title: t.navDepot, lead: t.homeDepotLead },
        ]),
  ];

  return (
    <PageShell title={t.loginTitle}>
      <Stack>
        {blocked ? <ExternClosed locale={locale} /> : null}

        <nav aria-label={en ? 'Request something' : 'Iets aanvragen'}>
          {/* Onder 360px past "Transport" niet naast zijn icoon in een halve kolom. */}
          <ul className="grid gap-2.5 min-[360px]:grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(230px,1fr))]">
            {actions.map((action) => (
              <li key={action.href}>
                <Link
                  href={action.href}
                  className="flex h-full items-center gap-3 rounded-[14px] border border-vtk-navy/15 bg-vtk-surface p-2.5 transition-colors hover:border-vtk-navy sm:p-3"
                >
                  <Tile icon={action.icon} />
                  <span className="min-w-0">
                    <span className="block text-[14.5px] font-semibold leading-snug text-vtk-ink">{action.title}</span>
                    {/* Op een telefoon enkel de naam: vier zinnen onder elkaar duwen wat loopt uit beeld. */}
                    <span className="mt-0.5 hidden text-[12.5px] leading-snug text-vtk-muted sm:block">
                      {action.lead}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <Group labelledBy="home-open">
          <GroupTitle
            id="home-open"
            title={t.navReservations}
            action={
              <TextLink href="/reservaties">
                {en ? 'All requests' : 'Alle aanvragen'}
                {openTotal > 0 ? ` (${openTotal} open)` : ''}
              </TextLink>
            }
          />
          {open.length === 0 ? (
            <Empty>
              {en
                ? 'Nothing open right now. What you request appears here with its status.'
                : 'Je hebt niets openstaan. Wat je aanvraagt, staat hier met zijn status.'}
            </Empty>
          ) : (
            <Panel>{open.slice(0, OPEN_ROWS).map((item) => item.row)}</Panel>
          )}
        </Group>

        {showsMyTrips(driver) ? (
          <Group labelledBy="home-trips">
            <GroupTitle
              id="home-trips"
              title={t.navTrips}
              action={<TextLink href="/ritten">{en ? 'All my trips' : 'Al mijn ritten'}</TextLink>}
            />
            {overview.driving.length === 0 ? (
              <Empty>
                {en ? 'No trips assigned to you or your post.' : 'Geen ritten op jouw naam of die van je post.'}
              </Empty>
            ) : (
              <Panel>
                {overview.driving.map((trip) => (
                  <TripRow
                    key={trip.id}
                    trip={trip}
                    href={`/ritten#rit-${trip.id}`}
                    locale={locale}
                    tile="month"
                    side={
                      trip.driverId === session.user.id ? (
                        <Who me en={en} name={en ? 'You drive' : 'Jij rijdt'} />
                      ) : trip.driverId ? (
                        <Status tone="ok">{en ? 'Driver chosen' : 'Chauffeur gekozen'}</Status>
                      ) : (
                        <Who empty={en ? 'Your post picks a driver' : 'Je post kiest de chauffeur'} />
                      )
                    }
                  />
                ))}
              </Panel>
            )}
          </Group>
        ) : null}
      </Stack>
    </PageShell>
  );
}
