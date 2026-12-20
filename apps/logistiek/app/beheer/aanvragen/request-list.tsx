import Link from '@vtk/ui/link';
import type { UitleenRequesterType } from '@prisma/client';
import { currentWorkingYear } from '@vtk/auth';
import { ReservationStatusBadge } from '@/components/status-badge';
import { GrantBadge } from '@/components/grant-badge';
import { decisionProgress, holdsStock } from '@/lib/flesserke-decision';
import { flesserkeRequestHref, isFlesserkeOnly } from '@/lib/request-href';
import { reservationGrant } from '@/lib/line-grant';
import { depotShortNotice } from '@/lib/depot';
import { DepotToOrder } from './depot-to-order';
import { needsPreparing, prepareProgress, PREPARE_WINDOW_DAYS } from '@/lib/prepare-progress';
import { LogisticsIcon } from '@/components/logistics-icon';
import { requireManage } from '@/lib/session';
import { WeekDownloadButton } from '@/components/week-download-button';
import { SortChipLinks, nextSortDir, type SortDir } from '@/app/beheer/sort';
import {
  chargesRequester,
  formatDateOnly,
  formatDateWithPart,
  formatEuro,
  isLastMinute,
  requesterLabel,
  todayDateOnly,
} from '@/lib/uitleen';
import {
  adminReservationsArchive,
  adminReservationsOpen,
  adminReservationYears,
  RESERVATION_ARCHIVE_PAGE_SIZE,
  conflictingReservationIds,
  depotToOrder,
  getLogistiekSettings,
  type AdminReservation,
  type ReservationKind,
} from '@/lib/uitleen-server';
import {
  BulkActionBar,
  BulkSelectionProvider,
  RowSelectCheckbox,
  SelectAllCheckbox,
} from './bulk-request-actions';

const TABS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'Alle' },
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

/** Compacte opsomming: drie items, de rest geteld. Zie de lijst zelf voor waarom. */
function itemSummary(lines: Array<{ quantity: number; itemName: string }>): string {
  const shown = lines.slice(0, 3).map((line) => `${line.quantity}× ${line.itemName}`);
  const rest = lines.length - shown.length;
  return rest > 0 ? `${shown.join(', ')} en ${rest} andere` : shown.join(', ');
}

/**
 * Enkel bij een gemengde aanvraag: in de lijst van materiaal zegt "Materiaal"
 * niets meer sinds de twee soorten elk een eigen lijst hebben (M4). Een
 * aanvraag met beide staat in beide lijsten, en dan is dat wel nieuws.
 */
function requestKindLabel(reservation: Pick<AdminReservation, 'lines' | 'flesserkeLines'>): string | null {
  return reservation.lines.length > 0 && reservation.flesserkeLines.length > 0 ? 'Materiaal + Flesserke' : null;
}

export type RequestListParams = {
  type?: string;
  sort?: string;
  dir?: string;
  jaar?: string;
  pagina?: string;
  /** `nog`: enkel wat nog klaargezet moet worden (M8). */
  klaar?: string;
};

const BASE_PATH: Record<ReservationKind, string> = {
  material: '/beheer/aanvragen',
  flesserke: '/beheer/flesserke/aanvragen',
};

/**
 * De lijst van aanvragen in het beheer, voor materiaal of voor flesserke (M4).
 *
 * Eén component voor beide routes: de twee lijsten verschillen enkel in welke
 * aanvragen erin staan, wat de kolom Inhoud toont en welke bulkactie kan.
 * Daarvoor een kopie bijhouden, zou na de eerste wijziging uit elkaar lopen.
 */
export async function RequestList({ kind, params }: { kind: ReservationKind; params: RequestListParams }) {
  await requireManage();
  const { type, sort, dir, jaar, pagina, klaar } = params;
  // Klaarzetten bestaat enkel voor materiaal: flesserke telt men bij het afhalen.
  const toPrepareOnly = kind === 'material' && klaar === 'nog';
  const basePath = BASE_PATH[kind];
  // Een aanvraag met enkel flesserke heeft een eigen pagina onder Flesserke
  // (M26). Een oude gemengde aanvraag staat in beide lijsten en opent op de
  // pagina van de materiaalaanvraag; `?lijst=flesserke` zegt haar naar welke
  // lijst "terug" moet.
  const detailHref = (reservation: AdminReservation) =>
    kind === 'flesserke' && isFlesserkeOnly(reservation)
      ? flesserkeRequestHref(reservation.id)
      : `/beheer/aanvragen/${reservation.id}${kind === 'flesserke' ? '?lijst=flesserke' : ''}`;
  // Flesserke is enkel voor interne werking: een tab "Externen" bleef daar altijd leeg.
  const tabs = kind === 'flesserke' ? TABS.filter((tab) => tab.value !== 'EXTERN') : TABS;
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
    adminReservationYears(),
    getLogistiekSettings(),
    conflictingReservationIds(),
    // Het depot van de provincie (D14) hoort bij materiaal.
    kind === 'material' ? depotToOrder() : Promise.resolve([]),
  ]);

  const open = reservations.filter((r) => r.status === 'REQUESTED');
  const active = reservations.filter((r) => r.status === 'APPROVED' || r.status === 'PICKED_UP');
  // Teruggebracht maar nog niet rond: een externe die nog moet betalen of een
  // waarborg die nog terug moet. Die hoort niet in het archief te verdwijnen.
  const unsettled = reservations.filter((r) => r.status === 'RETURNED');
  const done = archive.rows;

  // "Lopend" krijgt de bulk-selectie (N4); "Afgelopen" (de afgesloten
  // aanvragen: afgewezen, geannuleerd, teruggebracht) staat standaard
  // ingeklapt (R2). Beide berekend vóór de render, zodat zowel de sectiekop
  // als de rijen dezelfde volgorde gebruiken.
  // Nog klaar te zetten (M8): goedgekeurd, niet alles klaar, af te halen
  // binnen de week (of al voorbij en nog niet afgehaald).
  const toPrepare = kind === 'material' ? active.filter((r) => needsPreparing(r, todayDateOnly())) : [];
  const shownActive = toPrepareOnly ? toPrepare : active;
  const sortedActive = chosenSort
    ? sortReservations(shownActive, activeSort, activeDir)
    : byNextPickup(shownActive);
  const sortedDone = chosenSort ? sortReservations(done, activeSort, activeDir) : byLastTouched(done);

  function sortLink(key: SortKey): string {
    // Klikken op de actieve sortering draait de richting om; een andere sleutel
    // begint bij haar eigen standaard (een aanvraagdatum leest van nieuw naar
    // oud, een post van a naar z).
    const params = new URLSearchParams();
    if (activeTab !== 'all') params.set('type', activeTab);
    if (toPrepareOnly) params.set('klaar', 'nog');
    params.set('sort', key);
    params.set('dir', nextSortDir(key, chosenSort, activeDir, SORTS[key].defaultDir));
    return `${basePath}?${params.toString()}`;
  }

  /** Een jaar en pagina van het archief, met de andere keuzes erbij. */
  function archiveLink(year: number, page: number): string {
    const params = new URLSearchParams();
    if (activeTab !== 'all') params.set('type', activeTab);
    if (chosenSort) params.set('sort', chosenSort);
    if (chosenDir) params.set('dir', chosenDir);
    if (year !== thisYear) params.set('jaar', String(year));
    if (page > 1) params.set('pagina', String(page));
    // Ook voor het lopende jaar op pagina 1 iets in de URL, zodat het archief open blijft.
    if (!params.has('jaar') && !params.has('pagina')) params.set('jaar', String(year));
    return `${basePath}?${params.toString()}`;
  }

  function tabLink(value: string): string {
    const params = new URLSearchParams();
    if (value !== 'all') params.set('type', value);
    if (toPrepareOnly) params.set('klaar', 'nog');
    if (chosenSort) params.set('sort', chosenSort);
    if (chosenDir) params.set('dir', chosenDir);
    const query = params.toString();
    return query ? `${basePath}?${query}` : basePath;
  }

  /** De filter "Nog klaar te zetten" aan of uit, met de andere keuzes erbij. */
  function prepareLink(): string {
    const params = new URLSearchParams();
    if (activeTab !== 'all') params.set('type', activeTab);
    if (!toPrepareOnly) params.set('klaar', 'nog');
    if (chosenSort) params.set('sort', chosenSort);
    if (chosenDir) params.set('dir', chosenDir);
    const query = params.toString();
    return query ? `${basePath}?${query}` : basePath;
  }

  function ReservationRow({
    reservation,
    selectable = false,
  }: {
    reservation: AdminReservation;
    /** Toont een checkbox voor de bulk-acties (N4); enkel in "Lopend". */
    selectable?: boolean;
  }) {
    const lastMinute =
      reservation.status === 'REQUESTED' &&
      isLastMinute(reservation.pickupDate, reservation.createdAt, settings.lastMinuteDays);
    const mixedLabel = requestKindLabel(reservation);
    // Het depot van de provincie (D14): een eigen merkteken, en "kort dag" bij
    // minder dan drie weken tussen aanvragen en afhalen, los van de gewone
    // last-minute-termijn. Logistiek moet het nog bij de provincie bestellen.
    const isDepot = reservation.depotLines.length > 0;
    const depotShort = isDepot && reservation.status === 'REQUESTED' && depotShortNotice(reservation.pickupDate, reservation.createdAt);
    const depotToOrder = reservation.depotLines.filter(
      (line) => reservation.status === 'APPROVED' && line.lineStatus === 'APPROVED' && line.orderedAt === null
    ).length;
    const progress = prepareProgress(reservation.lines);
    const prepared =
      kind === 'material' && reservation.status === 'APPROVED' && progress.total > 0 ? progress : null;
    // Enkel externen betalen (R4/chargesRequester): een post of werkgroep
    // factureert niet aan zichzelf, dus waarborg en bedrag verdwijnen hier
    // volledig in plaats van "€ 0,00" te tonen.
    const showDeposit = chargesRequester(reservation.requesterType) && reservation.totalDepositCents > 0;
    const row = (
      <Link
        href={detailHref(reservation)}
        className={
          selectable
            ? 'logistics-admin-request-row logistics-admin-request-row--selectable min-w-0 flex-1'
            : 'logistics-admin-request-row'
        }
      >
        <div className="logistics-reservation-cell logistics-reservation-subject">
          <span>Aanvraag</span>
          <strong>{reservation.eventName}</strong>
          {/* `eventName` op de aanvraag is de momentopname die uit het gekozen
              evenement voorgevuld werd, dus meestal staat hier exact dezelfde
              naam als in de titel. Die regel op elke rij herhalen is ruis, en
              ruis leert de lezer ze over te slaan op de ene rij waar ze wél
              iets zegt. Vandaar enkel bij een hernoemd evenement (M8); dát het
              onder een evenement hangt, zegt de pill hieronder. */}
          {reservation.event && reservation.event.name !== reservation.eventName ? (
            <p className="mt-0.5">Evenement: {reservation.event.name}</p>
          ) : null}
          <p className="mt-1 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-vtk-paper-2 px-2 py-0.5 text-[11px] font-semibold text-vtk-navy">
              {requesterLabel(reservation)}
            </span>
            {/* Hangt deze aanvraag onder een evenement? Dat was in deze lijst
                nergens te zien, terwijl het bepaalt of er nog materiaal,
                flesserke of transport bij hoort (M8). */}
            {reservation.event ? (
              <span className="rounded-full bg-vtk-paper-2 px-2 py-0.5 text-[11px] font-semibold text-vtk-navy">
                Evenement
              </span>
            ) : null}
            {mixedLabel ? (
              <span className="rounded-full bg-vtk-paper-2 px-2 py-0.5 text-[11px] font-semibold text-vtk-navy">
                {mixedLabel}
              </span>
            ) : null}
            {/* Al eens goedgekeurd en daarna aangepast door de aanvrager (M2):
                die staat weer in de wachtrij, maar met een andere inhoud dan
                waarover het team beslist had. */}
            {reservation.status === 'REQUESTED' && reservation.decidedAt ? (
              <span className="rounded-full bg-vtk-warn-fill px-2 py-0.5 text-[11px] font-semibold text-vtk-warn">
                Gewijzigd, opnieuw beslissen
              </span>
            ) : null}
            {isDepot ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-vtk-navy/20 bg-vtk-surface px-2 py-0.5 text-[11px] font-semibold text-vtk-navy">
                <LogisticsIcon name="building" className="h-3 w-3" />
                Depot provincie
              </span>
            ) : null}
            {/* De gewone termijn gaat over de loods; voor het depot zegt
                "kort dag" het. Een gemengde aanvraag (D15) kan beide hebben. */}
            {lastMinute && reservation.lines.length > 0 ? (
              <span className="rounded-full bg-vtk-danger-soft px-2 py-0.5 text-[11px] font-semibold text-vtk-danger">
                Last minute
              </span>
            ) : null}
            {depotShort ? (
              <span className="rounded-full bg-vtk-danger-soft px-2 py-0.5 text-[11px] font-semibold text-vtk-danger">
                Kort dag: minder dan 3 weken
              </span>
            ) : null}
            {depotToOrder > 0 ? (
              <span className="rounded-full bg-vtk-yellow px-2 py-0.5 text-[11px] font-semibold text-vtk-on-yellow">
                {depotToOrder} te bestellen
              </span>
            ) : null}
            {/* Deze aanvraag past niet naast wat al goedgekeurd is. Altijd
                opnieuw berekend: annuleert de andere partij, dan is het weg. */}
            {conflicting.has(reservation.id) ? (
              <span className="rounded-full bg-vtk-warn-fill px-2 py-0.5 text-[11px] font-semibold text-vtk-warn">
                Conflict
              </span>
            ) : null}
            {/* Een gevraagde levering stond nergens in deze lijst, dus ze werd
                pas opgemerkt door wie de aanvraag toevallig opende. Geel
                zolang er nog geen rit van gemaakt is. */}
            {reservation.delivery ? (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  reservation._count.transports > 0
                    ? 'bg-vtk-paper-2 text-vtk-navy'
                    : 'bg-vtk-yellow text-vtk-ink'
                }`}
              >
                {reservation._count.transports > 0 ? 'Levering gepland' : 'Levering'}
              </span>
            ) : null}
          </p>
        </div>
        <div className="logistics-reservation-cell">
          <span>Aanvrager</span>
          <p>{reservation.user.name}</p>
        </div>
        <div className="logistics-reservation-cell">
          <span>Inhoud</span>
          <p>
            {itemSummary(
              kind === 'flesserke'
                ? // Wat meegaat (M26): een geweigerde lijn niet.
                  reservation.flesserkeLines.filter(holdsStock)
                : [
                    ...reservation.lines,
                    // Uit de loods en uit het depot in één aanvraag (D15).
                    ...reservation.depotLines.map((line) => ({ ...line, itemName: `${line.itemName} (depot)` })),
                  ]
            )}
          </p>
        </div>
        <div className="logistics-reservation-cell">
          <span>Periode</span>
          <p>
            {formatDateWithPart(reservation.pickupDate, reservation.pickupPart)} tot{' '}
            {formatDateWithPart(reservation.returnDate, reservation.returnPart)}
            {/* Interne aanvragen (post/werkgroep) betalen niet: geen waarborg
                tonen, niet "€ 0,00" (R4). */}
            {showDeposit ? `, ${formatEuro(reservation.totalDepositCents)} waarborg` : ''}
          </p>
        </div>
        <div className="logistics-reservation-status">
          <span>Status</span>
          <span className="flex flex-wrap items-center gap-1.5">
            <ReservationStatusBadge status={reservation.status} />
            {/* Volledig, deels of niet toegekend (M5), zodra er beslist is.
                Bij materiaal over de materiaal- en depotlijnen, bij flesserke
                over de flesserke-lijnen (M26). */}
            {reservation.status === 'APPROVED' ||
            reservation.status === 'PICKED_UP' ||
            reservation.status === 'RETURNED' ? (
              <GrantBadge
                grant={reservationGrant(
                  kind === 'material' ? [...reservation.lines, ...reservation.depotLines] : reservation.flesserkeLines
                )}
              />
            ) : null}
            {/* Hoever het beslissen per lijn staat (M26), zolang de aanvraag
                open is: wie ze daarna opent, ziet meteen of een collega al
                begonnen is. */}
            {kind === 'flesserke' && reservation.status === 'REQUESTED' ? (
              <FlesserkeProgressText lines={reservation.flesserkeLines} />
            ) : null}
          </span>
          {/* Klaargezet (M8): enkel zolang er iets klaar te zetten valt. Het
              vinkje en het woord dragen het, niet de kleur. */}
          {prepared ? (
            <span
              className={`mt-1.5 flex items-center gap-1 text-xs tabular-nums ${
                prepared.complete ? 'font-semibold text-vtk-ink' : 'text-vtk-muted'
              }`}
            >
              {prepared.complete ? (
                <LogisticsIcon name="check" className="h-3.5 w-3.5 text-vtk-success" />
              ) : null}
              Klaargezet {prepared.done}/{prepared.total}
            </span>
          ) : null}
        </div>
      </Link>
    );

    if (!selectable) return <li>{row}</li>;
    return (
      <li className="flex items-center gap-3">
        <RowSelectCheckbox id={reservation.id} label={`Selecteer aanvraag: ${reservation.eventName}`} />
        {row}
      </li>
    );
  }

  function Section({
    title,
    list,
    fallback,
  }: {
    title: string;
    list: AdminReservation[];
    /** Volgorde zolang het team zelf niets koos. */
    fallback: (list: AdminReservation[]) => AdminReservation[];
  }) {
    const sorted = chosenSort ? sortReservations(list, activeSort, activeDir) : fallback(list);
    return (
      <section>
        <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">
          {title} ({sorted.length})
        </h2>
        {sorted.length === 0 ? (
          <p className="mt-3 text-sm text-vtk-muted">Niets hier.</p>
        ) : (
          <ul className="mt-4 grid gap-2">
            {sorted.map((reservation) => (
              <ReservationRow key={reservation.id} reservation={reservation} />
            ))}
          </ul>
        )}
      </section>
    );
  }

  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <nav className="flex flex-wrap gap-2" aria-label="Filter op aanvrager">
          {tabs.map((tab) => (
            <Link
              key={tab.value}
              href={tabLink(tab.value)}
              aria-current={activeTab === tab.value ? 'page' : undefined}
              className={
                activeTab === tab.value
                  ? 'rounded-full bg-vtk-navy px-4 py-1.5 text-sm font-semibold text-vtk-on-emphasis'
                  : 'rounded-full border border-vtk-navy/15 px-4 py-1.5 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/40'
              }
            >
              {tab.label}
            </Link>
          ))}
        </nav>

        {kind === 'material' ? (
          <nav aria-label="Klaarzetten" className="flex flex-wrap gap-2">
            <Link
              href={prepareLink()}
              aria-current={toPrepareOnly ? 'true' : undefined}
              title={`Goedgekeurd, nog niet alles klaargezet, af te halen binnen ${PREPARE_WINDOW_DAYS} dagen`}
              className={
                toPrepareOnly
                  ? 'inline-flex items-center gap-1.5 rounded-full bg-vtk-navy px-4 py-1.5 text-sm font-semibold text-vtk-on-emphasis'
                  : 'inline-flex items-center gap-1.5 rounded-full border border-vtk-navy/15 px-4 py-1.5 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/40'
              }
            >
              <LogisticsIcon name="check" className="h-4 w-4" />
              Nog klaar te zetten ({toPrepare.length})
            </Link>
          </nav>
        ) : null}

        <SortChipLinks
          activeKey={chosenSort}
          dir={activeDir}
          options={(Object.keys(SORTS) as SortKey[]).map((key) => ({
            key,
            label: SORTS[key].label,
            href: sortLink(key),
          }))}
        />
      </div>

      {/* Wat nog moet gebeuren staat chronologisch vooruit: de eerstvolgende
          afhaling bovenaan. Afgelopen is historiek en gaat achterwaarts, op het
          moment waarop er nog iets aan veranderde (teruggebracht, afgewezen). */}
      {/* Met de filter "Nog klaar te zetten" (M8) staat enkel dat werk in
          beeld: de rest is voor een ander moment dan een shift in de loods. */}
      {/* Wat Logistiek nog bij de provincie moet bestellen (D14), per balie,
          los van de filter op aanvrager: het is één bestelling op hun site. */}
      {toPrepareOnly || toOrder.length === 0 ? null : <DepotToOrder groups={toOrder} />}

      {toPrepareOnly ? null : <Section title="Te beslissen" list={open} fallback={byNextPickup} />}

      {/* Bulk-acties (N4) horen enkel bij "Lopend": dat zijn de aanvragen die
          nog een overgang (afgehaald/teruggebracht) kunnen maken. De selectie
          leeft in een eigen provider, zodat ze niet per ongeluk rijen buiten
          deze sectie raakt. */}
      <BulkSelectionProvider
        flesserkeIds={sortedActive
          .filter((reservation) => reservation.flesserkeLines.length > 0)
          .map((reservation) => reservation.id)}
      >
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">
              {toPrepareOnly ? `Nog klaar te zetten (${sortedActive.length})` : `Lopend (${sortedActive.length})`}
            </h2>
            <SelectAllCheckbox ids={sortedActive.map((r) => r.id)} />
          </div>
          {/* M15: alle klaarzetlijsten van deze week in één download. */}
          {kind === 'material' ? (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <WeekDownloadButton day={todayDateOnly()} />
              {/* Afdrukken en aantikken per dag en per evenement staat in Logikot (M28). */}
              <Link href="/beheer/logikot" className="text-sm font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4">
                Logikot
              </Link>
            </div>
          ) : null}
          <div className="mt-3 empty:mt-0">
            <BulkActionBar allowReturn={kind === 'material'} />
          </div>
          {sortedActive.length === 0 ? (
            <p className="mt-3 text-sm text-vtk-muted">
              {toPrepareOnly
                ? `Alles wat de komende ${PREPARE_WINDOW_DAYS} dagen afgehaald wordt, staat klaar.`
                : 'Niets hier.'}
            </p>
          ) : (
            <ul className="mt-4 grid gap-2">
              {sortedActive.map((reservation) => (
                <ReservationRow key={reservation.id} reservation={reservation} selectable />
              ))}
            </ul>
          )}
        </section>
      </BulkSelectionProvider>

      {/* Afgelopen (R2): de aanvragen die niets meer nodig hebben (afgewezen,
          geannuleerd, teruggebracht) staan standaard ingeklapt zodat de
          actieve lijsten hierboven het overzicht blijven. */}
      {unsettled.length > 0 && !toPrepareOnly ? (
        <Section title="Teruggebracht, nog af te ronden" list={unsettled} fallback={byLastTouched} />
      ) : null}

      {/* Het archief: afgewezen, geannuleerd en teruggebracht, per werkingsjaar
          van de afhaaldatum en met pagina's (L2). Dicht tot je erin bladert. */}
      {toPrepareOnly ? null : (
      <details className="group" open={Boolean(jaar || pagina)}>
        <summary className="flex cursor-pointer list-none items-center gap-2 text-lg font-semibold tracking-tight text-vtk-ink [&::-webkit-details-marker]:hidden">
          <span
            aria-hidden="true"
            className="inline-block text-vtk-muted transition-transform group-open:rotate-90"
          >
            ▸
          </span>
          Afgelopen in {String(archiveYear).slice(2)}-{String(archiveYear + 1).slice(2)} ({archive.total})
        </summary>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-vtk-muted">
            {archive.total > 0
              ? `${(archive.page - 1) * RESERVATION_ARCHIVE_PAGE_SIZE + 1}${
                  archive.rows.length > 1
                    ? ` tot ${(archive.page - 1) * RESERVATION_ARCHIVE_PAGE_SIZE + archive.rows.length}`
                    : ''
                } van ${archive.total}, laatst gewijzigd eerst.`
              : 'Niets afgelopen in dit werkingsjaar.'}
          </p>
          {years.length > 1 ? (
            <nav aria-label="Werkingsjaar" className="flex flex-wrap gap-1.5">
              {years.map((year) => (
                <Link
                  key={year}
                  href={archiveLink(year, 1)}
                  aria-current={year === archiveYear ? 'true' : undefined}
                  className={`rounded-full border px-3 py-1 text-sm font-medium transition ${
                    year === archiveYear
                      ? 'border-vtk-navy bg-vtk-navy text-vtk-on-emphasis'
                      : 'border-vtk-navy/15 text-vtk-ink hover:border-vtk-navy/40'
                  }`}
                >
                  {`${String(year).slice(2)}-${String(year + 1).slice(2)}`}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
        {sortedDone.length > 0 ? (
          <ul className="mt-4 grid gap-2">
            {sortedDone.map((reservation) => (
              <ReservationRow key={reservation.id} reservation={reservation} />
            ))}
          </ul>
        ) : null}
        {archive.pageCount > 1 ? (
          <nav aria-label="Pagina's van het archief" className="mt-3 flex items-center gap-2 text-sm">
            {archive.page > 1 ? (
              <Link
                href={archiveLink(archiveYear, archive.page - 1)}
                className="rounded-full border border-vtk-navy/15 px-3 py-1.5 font-medium text-vtk-ink transition hover:border-vtk-navy/40"
              >
                ← Nieuwer
              </Link>
            ) : null}
            <span className="tabular-nums text-vtk-muted">
              Pagina {archive.page} van {archive.pageCount}
            </span>
            {archive.page < archive.pageCount ? (
              <Link
                href={archiveLink(archiveYear, archive.page + 1)}
                className="rounded-full border border-vtk-navy/15 px-3 py-1.5 font-medium text-vtk-ink transition hover:border-vtk-navy/40"
              >
                Ouder →
              </Link>
            ) : null}
          </nav>
        ) : null}
      </details>
      )}
    </div>
  );
}

/** "2 van 5 beslist" bij een open flesserke-aanvraag waaraan al gewerkt is (M26). */
function FlesserkeProgressText({ lines }: { lines: AdminReservation['flesserkeLines'] }) {
  const progress = decisionProgress(lines);
  if (progress.decided === 0) return null;
  return (
    <span className="text-xs tabular-nums text-vtk-muted">
      {progress.decided} van {progress.total} beslist
    </span>
  );
}
