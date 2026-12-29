import type { UitleenRequesterType } from '@prisma/client';
import { currentWorkingYear } from '@vtk/auth';
import {
  AdminHead,
  ArchivePager,
  ButtonLink,
  DateTile,
  Empty,
  FoldGroup,
  IconLink,
  Meta,
  Panel,
  Progress,
  Row,
  SegLinks,
  Stack,
  Tag,
  Toolbar,
  yearLabel,
  YearNav,
} from '@/components/kit';
import { ReservationStatusBadge } from '@/components/status-badge';
import { GrantBadge } from '@/components/grant-badge';
import { ContentsLine, isOverdue, pickupPeriod } from '@/components/request-rows';
import { WeekDownloadButton } from '@/components/week-download-button';
import { SortChipLinks, nextSortDir, type SortDir } from '@/app/beheer/sort';
import { decisionProgress, holdsStock } from '@/lib/flesserke-decision';
import {
  beheerRequestHref,
  FLESSERKE_REQUESTS_PATH,
  isFlesserkeOnly,
  MATERIAL_REQUESTS_PATH,
  THEOKOT_REQUESTS_PATH,
} from '@/lib/request-href';
import { reservationGrant } from '@/lib/line-grant';
import { depotShortNotice } from '@/lib/depot';
import { tileDay } from '@/lib/kit-dates';
import { needsPreparing, prepareProgress, PREPARE_WINDOW_DAYS } from '@/lib/prepare-progress';
import { requireOwnerManage } from '@/lib/session';
import { chargesRequester, formatEuro, isLastMinute, requesterLabel, todayDateOnly } from '@/lib/uitleen';
import {
  adminReservationsArchive,
  adminReservationsOpen,
  adminReservationYears,
  RESERVATION_ARCHIVE_PAGE_SIZE,
  conflictingReservationIds,
  depotToOrder,
  getLogistiekSettings,
  ownerOfKind,
  type AdminReservation,
  type ReservationKind,
} from '@/lib/uitleen-server';
import { RowSelectCheckbox } from './bulk-request-actions';
import { DepotToOrder } from './depot-to-order';
import {
  RequesterFilter,
  RequestGroup,
  RequestSearch,
  RequestSearchEmpty,
  RequestSearchField,
  type RequestItem,
} from './request-search';

const TABS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'Alle aanvragers' },
  { value: 'INTERN', label: 'Interne posten' },
  { value: 'WERKGROEP', label: 'Werkgroepen' },
  { value: 'EXTERN', label: 'Externen' },
];

/**
 * Waarop het team de wachtrij kan sorteren. De volgorde die er het meest toe
 * doet is de afhaaldatum: wat eerst uit de loods moet, hoort bovenaan. Op
 * aanvraagdatum (de oude vaste volgorde) staat wat gisteren binnenkwam bovenaan,
 * ook als het pas over twee maanden afgehaald wordt.
 */
const SORTS = {
  pickup: { label: 'Afhaaldatum', defaultDir: 'asc' as const },
  created: { label: 'Aanvraagdatum', defaultDir: 'desc' as const },
  requester: { label: 'Post', defaultDir: 'asc' as const },
};
type SortKey = keyof typeof SORTS;

function isSortKey(value: string | undefined): value is SortKey {
  return value !== undefined && value in SORTS;
}

function sortReservations(
  list: AdminReservation[],
  key: SortKey,
  dir: SortDir
): AdminReservation[] {
  const factor = dir === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    switch (key) {
      case 'created':
        return factor * (a.createdAt.getTime() - b.createdAt.getTime());
      case 'requester':
        return factor * requesterLabel(a).localeCompare(requesterLabel(b), 'nl-BE');
      case 'pickup':
      default:
        // Gelijke dag: de vroegst aangevraagde eerst, zodat de volgorde stabiel
        // is en niet per herlaadbeurt wisselt.
        return (
          factor * (a.pickupDate.getTime() - b.pickupDate.getTime()) ||
          a.createdAt.getTime() - b.createdAt.getTime()
        );
    }
  });
}

const byNextPickup = (list: AdminReservation[]) => sortReservations(list, 'pickup', 'asc');

const byLastTouched = (list: AdminReservation[]) =>
  [...list].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

/** Wat er in de lijst staat; `prepare` is de bestaande filter `?klaar=nog` (M8). */
const VIEWS = ['all', 'beslissen', 'goedgekeurd', 'buiten', 'afronden', 'prepare'] as const;
type View = (typeof VIEWS)[number];

export type RequestListParams = {
  type?: string;
  sort?: string;
  dir?: string;
  jaar?: string;
  pagina?: string;
  /** `nog`: enkel wat nog klaargezet moet worden (M8). */
  klaar?: string;
  /** Enkel deze groep: `beslissen`, `goedgekeurd`, `buiten` of `afronden`. */
  toon?: string;
};

const TITLES: Record<ReservationKind, string> = {
  material: 'Materiaalaanvragen',
  flesserke: 'Flesserke-aanvragen',
  theokot: 'Aanvragen Theokot',
};

const BASE_PATH: Record<ReservationKind, string> = {
  material: MATERIAL_REQUESTS_PATH,
  flesserke: FLESSERKE_REQUESTS_PATH,
  theokot: THEOKOT_REQUESTS_PATH,
};

/**
 * De lijst van aanvragen in het beheer: materiaal, flesserke (M4) of het
 * materiaal van het Theokot.
 *
 * Eén component voor de drie routes: de lijsten verschillen enkel in welke
 * aanvragen erin staan, wat de inhoud van een rij toont en welke bulkactie kan.
 * Daarvoor een kopie bijhouden, zou na de eerste wijziging uit elkaar lopen.
 */
export async function RequestList({ kind, params }: { kind: ReservationKind; params: RequestListParams }) {
  const owner = ownerOfKind(kind);
  await requireOwnerManage(owner);
  // Alles met lijnen uit een inventaris (de loods of het Theokot): klaarzetten,
  // en in bulk terug. Flesserke is verbruik en telt per lijn af.
  const lends = kind !== 'flesserke';
  const { type, sort, dir, jaar, pagina, klaar, toon } = params;
  // Klaarzetten bestaat niet voor flesserke: dat telt men bij het afhalen.
  const toPrepareOnly = lends && klaar === 'nog';
  const view: View = toPrepareOnly
    ? 'prepare'
    : (VIEWS.find((value) => value === toon && value !== 'prepare') ?? 'all');
  const basePath = BASE_PATH[kind];
  // Een aanvraag met enkel flesserke heeft een eigen pagina onder Flesserke
  // (M26). Een oude gemengde aanvraag staat in beide lijsten en opent op de
  // pagina van de materiaalaanvraag; `?lijst=flesserke` zegt haar naar welke
  // lijst "terug" moet.
  const ownPage = (reservation: AdminReservation) =>
    kind === 'material' ? `${MATERIAL_REQUESTS_PATH}/${reservation.id}` : beheerRequestHref(reservation);
  const detailHref = (reservation: AdminReservation) =>
    `${ownPage(reservation)}${kind === 'flesserke' && !isFlesserkeOnly(reservation) ? '?lijst=flesserke' : ''}`;
  // Flesserke en het Theokot zijn enkel voor interne werking: een tab
  // "Externen" bleef daar altijd leeg.
  const tabs = kind === 'material' ? TABS : TABS.filter((tab) => tab.value !== 'EXTERN');
  const activeTab = tabs.some((t) => t.value === type) ? type! : 'all';

  // Zonder expliciete keuze krijgt elke sectie haar eigen logische volgorde:
  // wat nog moet gebeuren chronologisch vooruit, wat gebeurd is achterwaarts.
  const chosenSort = isSortKey(sort) ? sort : null;
  const chosenDir: SortDir | null = dir === 'asc' || dir === 'desc' ? dir : null;
  const activeSort: SortKey = chosenSort ?? 'pickup';
  const activeDir: SortDir = chosenDir ?? SORTS[activeSort].defaultDir;

  // Open werk zonder bovengrens, de rest per werkingsjaar met pagina's (L2).
  const requesterType = activeTab === 'all' ? undefined : (activeTab as UitleenRequesterType);
  const thisYear = currentWorkingYear();
  const archiveYear = Number.isInteger(Number(jaar)) && Number(jaar) > 2000 ? Number(jaar) : thisYear;
  const archivePage = Number.isInteger(Number(pagina)) && Number(pagina) > 0 ? Number(pagina) : 1;
  const [reservations, archive, years, settings, conflicting, toOrder] = await Promise.all([
    adminReservationsOpen(requesterType, kind),
    adminReservationsArchive(archiveYear, archivePage, requesterType, kind),
    adminReservationYears(owner),
    getLogistiekSettings(),
    conflictingReservationIds(owner),
    // Het depot van de provincie (D14) hoort bij materiaal.
    kind === 'material' ? depotToOrder() : Promise.resolve([]),
  ]);

  const today = todayDateOnly();
  const open = reservations.filter((r) => r.status === 'REQUESTED');
  const approved = reservations.filter((r) => r.status === 'APPROVED');
  const pickedUp = reservations.filter((r) => r.status === 'PICKED_UP');
  // Teruggebracht maar nog niet rond: een externe die nog moet betalen of een
  // waarborg die nog terug moet. Die hoort niet in het archief te verdwijnen.
  const unsettled = reservations.filter((r) => r.status === 'RETURNED');
  // Nog klaar te zetten (M8): goedgekeurd, niet alles klaar, af te halen
  // binnen de week (of al voorbij en nog niet afgehaald).
  const toPrepare = lends ? approved.filter((r) => needsPreparing(r, today)) : [];

  /** De volgorde van een groep: wat het team koos, of anders wat bij die groep hoort. */
  const inOrder = (list: AdminReservation[], fallback: (list: AdminReservation[]) => AdminReservation[]) =>
    chosenSort ? sortReservations(list, activeSort, activeDir) : fallback(list);

  /** Een adres op deze lijst met de andere keuzes erbij; `null` laat er een vallen. */
  function hrefWith(changes: Partial<Record<keyof RequestListParams, string | null>>): string {
    const current: Partial<Record<keyof RequestListParams, string | null>> = {
      type: activeTab === 'all' ? null : activeTab,
      klaar: view === 'prepare' ? 'nog' : null,
      toon: view === 'all' || view === 'prepare' ? null : view,
      sort: chosenSort,
      dir: chosenDir,
      ...changes,
    };
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(current)) {
      if (value) next.set(key, value);
    }
    const query = next.toString();
    return query ? `${basePath}?${query}` : basePath;
  }

  // Klikken op de actieve sortering draait de richting om; een andere sleutel
  // begint bij haar eigen standaard (een aanvraagdatum leest van nieuw naar
  // oud, een post van a naar z).
  const sortLink = (key: SortKey) =>
    hrefWith({ sort: key, dir: nextSortDir(key, chosenSort, activeDir, SORTS[key].defaultDir) });

  // Ook voor het lopende jaar op pagina 1 iets in de URL, zodat het archief open blijft.
  const archiveLink = (year: number, page: number) =>
    hrefWith({
      jaar: year !== thisYear || page <= 1 ? String(year) : null,
      pagina: page > 1 ? String(page) : null,
    });

  const viewLink = (target: View) =>
    hrefWith({
      klaar: target === 'prepare' ? 'nog' : null,
      toon: target === 'all' || target === 'prepare' ? null : target,
    });

  function row(
    reservation: AdminReservation,
    { selectable = false, print = false, past = false }: { selectable?: boolean; print?: boolean; past?: boolean } = {}
  ) {
    const lastMinute =
      reservation.status === 'REQUESTED' &&
      isLastMinute(reservation.pickupDate, reservation.createdAt, settings.lastMinuteDays);
    const mixed = reservation.lines.length > 0 && reservation.flesserkeLines.length > 0;
    // Het depot van de provincie (D14): een eigen merkteken, en "kort dag" bij
    // minder dan drie weken tussen aanvragen en afhalen, los van de gewone
    // last-minute-termijn. Logistiek moet het nog bij de provincie bestellen.
    const isDepot = reservation.depotLines.length > 0;
    const depotShort =
      isDepot && reservation.status === 'REQUESTED' && depotShortNotice(reservation.pickupDate, reservation.createdAt);
    const toOrderCount = reservation.depotLines.filter(
      (line) => reservation.status === 'APPROVED' && line.lineStatus === 'APPROVED' && line.orderedAt === null
    ).length;
    const prepared = prepareProgress(reservation.lines);
    const beslist = decisionProgress(reservation.flesserkeLines);
    const overdue = isOverdue(reservation, today);
    const grant =
      reservation.status === 'APPROVED' || reservation.status === 'PICKED_UP' || reservation.status === 'RETURNED'
        ? reservationGrant(
            lends ? [...reservation.lines, ...reservation.depotLines] : reservation.flesserkeLines
          )
        : null;
    // Nog te beslissen of nog niet afgehaald, terwijl de afhaaldag voorbij is.
    const missedPickup =
      (reservation.status === 'REQUESTED' || reservation.status === 'APPROVED') && reservation.pickupDate < today;

    return (
      <Row
        key={reservation.id}
        href={detailHref(reservation)}
        dim={past}
        select={
          selectable ? (
            <RowSelectCheckbox id={reservation.id} label={`Selecteer aanvraag: ${reservation.eventName}`} />
          ) : undefined
        }
        lead={
          <DateTile
            // De groepen lopen over maanden heen; de weekdag staat in de periode.
            day={tileDay(reservation.pickupDate, 'nl', { dateOnly: true, top: 'month' })}
            today={!past && reservation.pickupDate.getTime() === today.getTime()}
            late={overdue || missedPickup}
            past={past}
          />
        }
        title={reservation.eventName}
        tags={
          <>
            <Tag srPrefix="voor ">{requesterLabel(reservation)}</Tag>
            {/* De termijn is een instelling van Logistiek en gaat over de loods; voor het depot zegt
                "kort dag" het. Een gemengde aanvraag (D15) kan beide hebben. */}
            {lastMinute && reservation.lines.length > 0 && kind !== 'theokot' ? <Tag tone="warn">Last minute</Tag> : null}
            {/* Past niet naast wat al goedgekeurd is. Altijd opnieuw berekend:
                annuleert de andere partij, dan is het weg. */}
            {conflicting.has(reservation.id) ? (
              <Tag tone="danger" icon="alert">
                Conflict
              </Tag>
            ) : null}
          </>
        }
        meta={
          <>
            <Meta icon="reservation" strong label="Periode">
              {pickupPeriod(reservation, 'nl')}
            </Meta>
            {overdue ? (
              <Meta icon="alert" tone="danger">
                Te laat terug
              </Meta>
            ) : null}
            {missedPickup ? (
              <Meta icon="alert" tone="danger">
                Afhaaldag voorbij
              </Meta>
            ) : null}
            {/* Al eens goedgekeurd en daarna aangepast door de aanvrager (M2):
                die staat weer in de wachtrij, maar met een andere inhoud dan
                waarover het team beslist had. */}
            {reservation.status === 'REQUESTED' && reservation.decidedAt ? (
              <Meta icon="undo" tone="warn">
                Gewijzigd, opnieuw beslissen
              </Meta>
            ) : null}
            <Meta icon="person" label="Aanvrager">
              {reservation.user.name}
            </Meta>
            {/* Het evenement (M8) enkel wanneer het anders heet: bijna elke
                aanvraag hangt eraan en draagt dezelfde naam. */}
            {reservation.event && reservation.event.name !== reservation.eventName ? (
              <Meta icon="event" label="Evenement">
                {reservation.event.name}
              </Meta>
            ) : null}
            {/* Enkel bij een oude gemengde aanvraag: die staat in beide lijsten (M4). */}
            {mixed ? <Meta icon="bottle">Materiaal + Flesserke</Meta> : null}
            {isDepot ? <Meta icon="building">Depot provincie</Meta> : null}
            {depotShort ? (
              <Meta icon="clock" tone="warn">
                Kort dag: minder dan 3 weken
              </Meta>
            ) : null}
            {toOrderCount > 0 ? (
              <Meta icon="basket" tone="warn">
                {toOrderCount} te bestellen
              </Meta>
            ) : null}
            {/* Een gevraagde levering valt op zolang er nog geen rit van gemaakt is. */}
            {reservation.delivery ? (
              reservation._count.transports > 0 ? (
                <Meta icon="van">Levering gepland</Meta>
              ) : (
                <Meta icon="van" tone="warn">
                  Levering te plannen
                </Meta>
              )
            ) : null}
            {/* Enkel externen betalen (R4): bij een post of werkgroep staat er
                niets, ook geen "€ 0,00". */}
            {chargesRequester(reservation.requesterType) && reservation.totalDepositCents > 0 ? (
              <Meta icon="euro">{formatEuro(reservation.totalDepositCents)} waarborg</Meta>
            ) : null}
          </>
        }
        middle={
          <ContentsLine
            locale="nl"
            lines={
              kind === 'flesserke'
                ? // Wat meegaat (M26): een geweigerde lijn niet.
                  reservation.flesserkeLines.filter(holdsStock)
                : [
                    ...reservation.lines,
                    // Uit de loods en uit het depot in één aanvraag (D15).
                    ...reservation.depotLines.map((line) => ({ ...line, itemName: `${line.itemName} (depot)` })),
                  ]
            }
          />
        }
        side={
          <span className="grid justify-items-start gap-1.5">
            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <ReservationStatusBadge status={reservation.status} />
              {/* Deels of niet toegekend (M5). Bij materiaal over de materiaal-
                  en depotlijnen, bij flesserke over de flesserke-lijnen (M26).
                  "Volledig" is de gewone gang en staat enkel op het detail. */}
              {grant && grant !== 'full' ? <GrantBadge grant={grant} /> : null}
            </span>
            {/* Klaargezet (M8): enkel zolang er iets klaar te zetten valt. */}
            {lends && reservation.status === 'APPROVED' && prepared.total > 0 ? (
              <Progress value={prepared.done} total={prepared.total} label="klaargezet" />
            ) : null}
            {/* Hoever het beslissen per lijn staat (M26): wie ze daarna opent,
                ziet meteen of een collega al begonnen is. */}
            {kind === 'flesserke' && reservation.status === 'REQUESTED' && beslist.decided > 0 ? (
              <Progress value={beslist.decided} total={beslist.total} label="beslist" />
            ) : null}
          </span>
        }
        actions={
          print ? (
            // Op een telefoon krijgt de rij die plaats; het printblad staat ook op het detail.
            <span className="max-sm:hidden">
              <IconLink
                icon="print"
                label="Printblad"
                srLabel={`Printblad: ${reservation.eventName}`}
                href={`${ownPage(reservation)}/print`}
              />
            </span>
          ) : undefined
        }
      />
    );
  }

  /** Een rij met de tekst waarop ze gevonden wordt. */
  function item(reservation: AdminReservation, options?: Parameters<typeof row>[1]): RequestItem {
    return {
      id: reservation.id,
      text: [
        reservation.eventName,
        reservation.event?.name,
        requesterLabel(reservation),
        reservation.user.name,
        ...[...reservation.lines, ...reservation.flesserkeLines, ...reservation.depotLines].map((line) => line.itemName),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase(),
      row: row(reservation, options),
    };
  }

  const shows = (target: View) => view === 'all' || view === target;
  const flesserkeIds = (list: AdminReservation[]) => list.filter((r) => r.flesserkeLines.length > 0).map((r) => r.id);

  // Wat nog moet gebeuren staat chronologisch vooruit: de eerstvolgende
  // afhaling bovenaan. Wat afgelopen is, gaat achterwaarts, op het moment
  // waarop er nog iets aan veranderde.
  const openItems = inOrder(open, byNextPickup).map((r) => item(r));
  // Klaarzetten kijkt enkel naar dat werk: de rest is voor een ander moment dan
  // een shift in de loods.
  const approvedShown = view === 'prepare' ? toPrepare : approved;
  const approvedItems = inOrder(approvedShown, byNextPickup).map((r) => item(r, { selectable: true, print: true }));
  // Flesserke kan niet in bulk terug (M4): daar tel je per lijn wat er
  // ongeopend terugkwam, dus daar staan ook geen vakjes.
  const bulkReturn = lends;
  const pickedUpItems = inOrder(pickedUp, byNextPickup).map((r) => item(r, { selectable: bulkReturn, print: true }));
  const unsettledItems = inOrder(unsettled, byLastTouched).map((r) => item(r));
  const archiveRows = inOrder(archive.rows, byLastTouched);
  const firstShown = (archive.page - 1) * RESERVATION_ARCHIVE_PAGE_SIZE + 1;
  const lastShown = firstShown + archive.rows.length - 1;

  const searchable = [
    ...(shows('beslissen') ? openItems : []),
    ...(shows('goedgekeurd') || view === 'prepare' ? approvedItems : []),
    ...(shows('buiten') ? pickedUpItems : []),
    ...(shows('afronden') ? unsettledItems : []),
  ];

  return (
    <RequestSearch>
      <Stack>
        <AdminHead
          title={TITLES[kind]}
          actions={
            kind === 'material' ? (
              <>
                {/* M15: alle klaarzetlijsten van deze week in één download. */}
                <WeekDownloadButton day={today} />
                {/* Afdrukken en aantikken per dag en per evenement staat in Logikot (M28). */}
                <ButtonLink variant="light" icon="checklist" href="/beheer/logikot">
                  Logikot
                </ButtonLink>
              </>
            ) : undefined
          }
        />

        <Toolbar>
          <SegLinks<View>
            label="Welke aanvragen"
            active={view}
            items={[
              { key: 'all', label: 'Alles', href: viewLink('all') },
              { key: 'beslissen', label: 'Te beslissen', count: open.length, href: viewLink('beslissen') },
              { key: 'goedgekeurd', label: 'Goedgekeurd', count: approved.length, href: viewLink('goedgekeurd') },
              ...(lends
                ? [
                    {
                      key: 'prepare' as const,
                      label: 'Klaar te zetten',
                      count: toPrepare.length,
                      href: viewLink('prepare'),
                    },
                  ]
                : []),
              { key: 'buiten', label: 'Buiten', count: pickedUp.length, href: viewLink('buiten') },
              ...(unsettled.length > 0 || view === 'afronden'
                ? [{ key: 'afronden' as const, label: 'Af te ronden', count: unsettled.length, href: viewLink('afronden') }]
                : []),
            ]}
          />
          <RequestSearchField />
        </Toolbar>

        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <SortChipLinks
            activeKey={chosenSort}
            dir={activeDir}
            options={(Object.keys(SORTS) as SortKey[]).map((key) => ({
              key,
              label: SORTS[key].label,
              href: sortLink(key),
            }))}
          />
          <RequesterFilter
            active={activeTab}
            options={tabs.map((tab) => ({
              ...tab,
              href: hrefWith({ type: tab.value === 'all' ? null : tab.value }),
            }))}
          />
        </div>

        {/* Wat Logistiek nog bij de provincie moet bestellen (D14), los van de
            filter op aanvrager: het is één bestelling op hun site. */}
        {view === 'all' && toOrder.length > 0 ? <DepotToOrder groups={toOrder} /> : null}

        <RequestSearchEmpty items={searchable} archive={view === 'all'} />

        {shows('beslissen') ? (
          <RequestGroup id="te-beslissen" title="Te beslissen" urgent items={openItems} empty="Alles is beslist." />
        ) : null}

        {shows('goedgekeurd') || view === 'prepare' ? (
          <RequestGroup
            id="goedgekeurd"
            title={view === 'prepare' ? 'Nog klaar te zetten' : 'Goedgekeurd'}
            note={view === 'prepare' ? `af te halen binnen ${PREPARE_WINDOW_DAYS} dagen` : undefined}
            items={approvedItems}
            empty={
              view === 'prepare'
                ? `Alles wat de komende ${PREPARE_WINDOW_DAYS} dagen afgehaald wordt, staat klaar.`
                : 'Geen goedgekeurde aanvragen die nog afgehaald moeten worden.'
            }
            bulk={{ action: 'pickedUp', flesserkeIds: flesserkeIds(approvedShown) }}
          />
        ) : null}

        {shows('buiten') ? (
          <RequestGroup
            id="buiten"
            title="Buiten"
            note="afgehaald, nog niet terug"
            items={pickedUpItems}
            empty="Er is niets buiten."
            bulk={bulkReturn ? { action: 'returned', flesserkeIds: flesserkeIds(pickedUp) } : undefined}
          />
        ) : null}

        {shows('afronden') && (unsettled.length > 0 || view === 'afronden') ? (
          <RequestGroup
            id="af-te-ronden"
            title="Teruggebracht, nog af te ronden"
            items={unsettledItems}
            empty="Alles wat terug is, is ook afgerond."
          />
        ) : null}

        {/* Het archief: afgewezen, geannuleerd en teruggebracht, per werkingsjaar
            van de afhaaldatum en met pagina's (L2). Dicht tot je erin bladert (R2). */}
        {view === 'all' ? (
          <FoldGroup
            title={`Afgelopen in ${yearLabel(archiveYear)}`}
            count={archive.total}
            note={
              archive.total > archive.rows.length
                ? `${firstShown} tot ${lastShown}, laatst gewijzigd eerst`
                : archive.total > 1
                  ? 'laatst gewijzigd eerst'
                  : undefined
            }
            open={Boolean(jaar || pagina)}
          >
            <YearNav years={years} active={archiveYear} hrefFor={(year) => archiveLink(year, 1)} />
            {archiveRows.length === 0 ? (
              <Empty>Niets afgelopen in dit werkingsjaar.</Empty>
            ) : (
              <Panel>{archiveRows.map((r) => row(r, { past: true }))}</Panel>
            )}
            <ArchivePager
              label="Pagina's van het archief"
              page={archive.page}
              pageCount={archive.pageCount}
              hrefFor={(page) => archiveLink(archiveYear, page)}
            />
          </FoldGroup>
        ) : null}
      </Stack>
    </RequestSearch>
  );
}
