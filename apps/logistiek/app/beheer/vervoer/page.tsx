import { Suspense, type ReactNode } from 'react';
import { currentWorkingYear } from '@vtk/auth';
import { prisma } from '@vtk/db';
import { SortChipLinks, nextSortDir, type SortDir } from '@/app/beheer/sort';
import {
  AdminHead,
  ArchivePager,
  ButtonLink,
  Count,
  Empty,
  Group,
  GroupTitle,
  IconLink,
  Notice,
  yearLabel,
  YearNav,
} from '@/components/kit';
import { ScrollToRit } from '@/components/scroll-to-rit';
import { driverColorVar } from '@/lib/driver-colors';
import { manageTitle } from '@/lib/page-title';
import { requireManage } from '@/lib/session';
import { TRIP_SORTS, compareTrips, isTripSort, type TripSort } from '@/lib/transport-sort';
import { tripTitle } from '@/lib/uitleen';
import {
  TRIP_ARCHIVE_PAGE_SIZE,
  adminTransportArchive,
  adminTransportOpen,
  adminTransportYears,
  driverColorOverrides,
  driverOptions,
  teamEditsForTransport,
  type AdminTripRow,
} from '@/lib/uitleen-server';
import { vehicleIconName } from '@/lib/vehicle-icon';
import { TripPanel } from './trip-panel';
import { TripList, TripRow, type TripRowExtras } from './trip-row';

/** Met een rit open draagt het tabblad de naam van die rit, anders "Ritaanvragen". */
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ rit?: string | string[] }> }) {
  const { rit } = await searchParams;
  if (typeof rit !== 'string' || !rit) return { title: 'Ritaanvragen' };
  return manageTitle('Ritaanvragen', async () => {
    const trip = await prisma.uitleenTransportBooking.findUnique({ where: { id: rit }, select: { purpose: true } });
    return trip ? tripTitle(trip) : null;
  });
}

/**
 * Ritaanvragen: open werk bovenaan, het archief per werkingsjaar eronder.
 *
 * De lijst toont enkel rijen; het paneel van één rit (beslissen, chauffeur,
 * historiek) opent met `?rit=<id>` en wordt enkel voor die rit gerenderd. Zie
 * `trip-row.tsx` en `trip-panel.tsx` voor het waarom (P1, M1, L2 uit de audit
 * van november 2026), en docs/design-decisions.md.
 */
type SearchParams = {
  rit?: string;
  sorteer?: string;
  richting?: string;
  jaar?: string;
  pagina?: string;
};

export default async function BeheerVervoerPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireManage();
  const params = await searchParams;
  const { rit, sorteer, richting } = params;

  const chosenSort = isTripSort(sorteer) ? sorteer : null;
  const sort: TripSort = chosenSort ?? 'datum';
  const dir: SortDir = richting === 'asc' || richting === 'desc' ? richting : TRIP_SORTS[sort].defaultDir;
  const byChoice = (a: AdminTripRow, b: AdminTripRow) => compareTrips(a, b, sort, dir);

  const thisYear = currentWorkingYear();
  const parsedYear = Number(params.jaar);
  const archiveYear = Number.isInteger(parsedYear) && parsedYear > 2000 ? parsedYear : thisYear;
  const parsedPage = Number(params.pagina);
  const archivePage = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const [open, archive, years, drivers, driverColors] = await Promise.all([
    adminTransportOpen(),
    adminTransportArchive(archiveYear, archivePage),
    adminTransportYears(),
    driverOptions(),
    driverColorOverrides(),
  ]);
  const shown = [...open, ...archive.rows];
  const [teamEdits, places] = await Promise.all([
    teamEditsForTransport(shown.map((trip) => ({ id: trip.id, userId: trip.userId }))),
    prisma.uitleenTransportBooking.findMany({
      where: { id: { in: shown.map((trip) => trip.id) } },
      select: {
        id: true,
        pickupAddress: true,
        destination: true,
        vehicle: { select: { code: true, icon: true } },
      },
    }),
  ]);
  const placeOf = new Map(places.map((place) => [place.id, place]));

  function extrasFor(trip: AdminTripRow): TripRowExtras {
    const place = placeOf.get(trip.id);
    return {
      vehicleIcon: place ? vehicleIconName(place.vehicle) : 'van',
      pickupAddress: place?.pickupAddress ?? null,
      destination: place?.destination ?? null,
      driverColor: trip.driverId ? driverColorVar(trip.driverId, driverColors) : undefined,
    };
  }

  // Heen en terug zijn twee boekingen maar één aanvraag: het team beslist er in
  // één keer over, dus staan ze als één rij. De sortering bepaalt waar de groep
  // staat; de rij toont de eerste helft.
  const requested = open.filter((trip) => trip.status === 'REQUESTED').sort(byChoice);
  const requestedGroups: AdminTripRow[][] = [];
  const seen = new Set<string>();
  for (const trip of requested) {
    if (!trip.tripGroupId) {
      requestedGroups.push([trip]);
      continue;
    }
    if (seen.has(trip.tripGroupId)) continue;
    seen.add(trip.tripGroupId);
    requestedGroups.push(
      requested
        .filter((other) => other.tripGroupId === trip.tripGroupId)
        .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
    );
  }
  const approved = open.filter((trip) => trip.status === 'APPROVED').sort(byChoice);
  const unpaid = open.filter((trip) => trip.status === 'COMPLETED').sort(byChoice);

  /** Een adres op deze pagina met dezelfde sortering en archiefkeuze. */
  function hrefWith(changes: Partial<Record<keyof SearchParams, string | null>>): string {
    const next = new URLSearchParams();
    const merged: Record<string, string | undefined | null> = { ...params, ...changes };
    for (const [key, value] of Object.entries(merged)) {
      if (value) next.set(key, value);
    }
    const query = next.toString();
    return query ? `/beheer/vervoer?${query}` : '/beheer/vervoer';
  }
  const closeHref = hrefWith({ rit: null });
  const sortOptions = (Object.keys(TRIP_SORTS) as TripSort[]).map((key) => ({
    key,
    label: TRIP_SORTS[key].label,
    href: sortHref(key),
  }));

  function sortHref(key: TripSort): string {
    return hrefWith({
      sorteer: key,
      richting: nextSortDir(key, chosenSort, dir, TRIP_SORTS[key].defaultDir),
    });
  }

  /**
   * Hoogstens één label per rij. Een rit die na de goedkeuring gewijzigd werd
   * (T5), wint: de uren waarover beslist was, zijn niet meer de uren die er nu
   * staan. Een ontbrekende chauffeur zegt de laatste kolom al.
   */
  function warningFor(trip: AdminTripRow, group: AdminTripRow[] = [trip]) {
    if (trip.status === 'REQUESTED' && trip.decidedAt) {
      return { label: 'Gewijzigd, opnieuw beslissen', tone: 'warn' as const };
    }
    if (group.some((leg) => (teamEdits.get(leg.id) ?? []).length > 0)) {
      return { label: 'Gewijzigd t.o.v. aanvraag', tone: 'yellow' as const };
    }
    return null;
  }

  function panelFor(id: string, attached: boolean): ReactNode {
    return (
      <Suspense key={id} fallback={<div className="h-40 bg-vtk-paper-2 motion-safe:animate-pulse max-md:hidden" />}>
        <TripPanel id={id} closeHref={closeHref} attached={attached} />
      </Suspense>
    );
  }

  function row(
    trip: AdminTripRow,
    side: 'aanvrager' | 'chauffeur' | 'status',
    group: AdminTripRow[] = [trip]
  ): ReactNode {
    const selected = rit !== undefined && group.some((leg) => leg.id === rit);
    return (
      <TripRow
        key={trip.id}
        trip={trip}
        extras={extrasFor(trip)}
        href={selected ? closeHref : hrefWith({ rit: trip.id })}
        selected={selected}
        extraLegs={trip.tripLeg ? 0 : group.length - 1}
        side={side}
        warning={warningFor(trip, group)}
      >
        {selected ? panelFor(rit, true) : null}
      </TripRow>
    );
  }

  const firstShown = (archive.page - 1) * TRIP_ARCHIVE_PAGE_SIZE + 1;
  const lastShown = firstShown + archive.rows.length - 1;
  const inList = rit ? shown.some((trip) => trip.id === rit) : false;

  return (
    // Geen `Stack`: die is een container, en dan hangt het blad van de gekozen rit
    // op een telefoon aan de pagina vast in plaats van aan het scherm (`TripList`).
    <div className="grid gap-[22px]">
      {/* Vanuit de kalender kom je met ?rit=<id> binnen; dit brengt de rit in beeld (S3). */}
      <ScrollToRit id={rit} />

      <AdminHead
        title="Ritaanvragen"
        note={
          requestedGroups.length === 0
            ? 'Alles is beslist.'
            : `${requestedGroups.length} te beslissen, ${approved.length} goedgekeurd.`
        }
        actions={
          <>
            <ButtonLink
              variant="light"
              icon="planning"
              href="/beheer/vervoer/week"
              title="De week per voertuig, met beheeracties"
            >
              Transportplanning
            </ButtonLink>
            <ButtonLink
              variant="light"
              icon="clock"
              href="/ritten/beschikbaarheid"
              title="Doorgeven wanneer je zelf kan rijden"
            >
              Mijn beschikbaarheid
            </ButtonLink>
            <ButtonLink
              variant="light"
              icon="driver"
              href="/beheer/chauffeurs"
              title="Wie er kan rijden, met nummer en kleur"
            >
              Chauffeurs
              <Count>{drivers.length}</Count>
            </ButtonLink>
            <IconLink
              icon="show"
              href="/vervoer/planning"
              label="Ledenweergave: de planning zoals leden ze zien, met enkel de goedgekeurde ritten"
            />
          </>
        }
      />

      {drivers.length === 0 ? (
        <Notice
          title="Nog niemand in de chauffeurslijst"
          action={
            <ButtonLink size="small" href="/beheer/chauffeurs">
              Chauffeurs toevoegen
            </ButtonLink>
          }
        >
          Zonder chauffeurs kan je een rit wel goedkeuren, maar aan niemand geven.
        </Notice>
      ) : null}

      {/* Een rit die in geen van de lijsten hieronder staat (een ander jaar of
          een andere pagina van het archief): dan opent het paneel hier. */}
      {rit && !inList ? <div>{panelFor(rit, false)}</div> : null}

      <Group labelledBy="te-beslissen">
        <GroupTitle
          id="te-beslissen"
          title="Te beslissen"
          count={requestedGroups.length}
          countTone={requestedGroups.length > 0 ? 'yellow' : undefined}
          // Sorteren geldt voor het open werk; het archief staat altijd nieuwste eerst.
          action={<SortChipLinks activeKey={chosenSort} dir={dir} options={sortOptions} />}
        />
        {requestedGroups.length === 0 ? (
          <Empty>Geen open ritaanvragen.</Empty>
        ) : (
          <TripList>{requestedGroups.map((group) => row(group[0], 'aanvrager', group))}</TripList>
        )}
      </Group>

      <Group labelledBy="goedgekeurd">
        <GroupTitle id="goedgekeurd" title="Goedgekeurd" count={approved.length} />
        {approved.length === 0 ? (
          <Empty>Geen goedgekeurde ritten.</Empty>
        ) : (
          <TripList>{approved.map((trip) => row(trip, 'chauffeur'))}</TripList>
        )}
      </Group>

      {unpaid.length > 0 ? (
        <Group labelledBy="niet-betaald">
          <GroupTitle id="niet-betaald" title="Gereden, nog niet betaald" count={unpaid.length} countTone="yellow" />
          <TripList>{unpaid.map((trip) => row(trip, 'chauffeur'))}</TripList>
        </Group>
      ) : null}

      <Group labelledBy="archief">
        <GroupTitle
          id="archief"
          title="Archief"
          note={
            archive.total > 0
              ? `${yearLabel(archiveYear)}, nieuwste eerst, ${firstShown}${
                  lastShown > firstShown ? ` tot ${lastShown}` : ''
                } van ${archive.total}`
              : yearLabel(archiveYear)
          }
          action={
            <YearNav
              years={years}
              active={archiveYear}
              hrefFor={(year) => hrefWith({ jaar: year === thisYear ? null : String(year), pagina: null, rit: null })}
            />
          }
        />
        {archive.total === 0 ? (
          <Empty>Nog niets afgerond, afgewezen of geannuleerd in dit werkingsjaar.</Empty>
        ) : (
          <>
            <TripList>{archive.rows.map((trip) => row(trip, 'status'))}</TripList>
            <ArchivePager
              label="Pagina's van het archief"
              page={archive.page}
              pageCount={archive.pageCount}
              hrefFor={(page) => hrefWith({ pagina: String(page), rit: null })}
            />
          </>
        )}
      </Group>
    </div>
  );
}
