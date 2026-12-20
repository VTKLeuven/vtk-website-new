import { notFound } from 'next/navigation';
import Link from '@vtk/ui/link';
import { cancelReservationAction } from '@/app/actions/uitleen';
import { CancelButton } from '@/components/cancel-button';
import { LoginGate } from '@/components/login-gate';
import { MarkSeen } from '@/components/mark-seen';
import { PageShell } from '@/components/page-shell';
import { PayButton } from '@/components/pay-button';
import { ReservationStatusBadge } from '@/components/status-badge';
import { GrantBadge, LineGrantBadge } from '@/components/grant-badge';
import { DepotLineStatus, depotLineState } from '@/components/depot-line-status';
import { LogisticsIcon } from '@/components/logistics-icon';
import { requestedOf, reservationGrant } from '@/lib/line-grant';
import { memberFlesserkeLines } from '@/lib/flesserke-decision';
import { reconcilePayments } from '@/lib/payments';
import { getLocale } from '@/lib/i18n';
import { getSession } from '@/lib/session';
import { requesterOptions } from '@/app/materiaal/event-values';
import {
  chargesRequester,
  DEFAULT_LAST_MINUTE_DAYS,
  formatDateOnly,
  formatDateWithPart,
  formatDateTime,
  formatEuro,
  requesterTypeLabel,
  toDateInputValue,
  toDatetimeLocalValue,
} from '@/lib/uitleen';
import {
  depotCatalogue,
  getCatalog,
  getFlesserkeCatalog,
  getLogistiekSettings,
  hasSucceededPayment,
  reservationForMember,
} from '@/lib/uitleen-server';
import { ReservationEditor } from './edit-form';
import { loodsCatalogToEntries, type CatalogSource } from '@/lib/catalog-entry';
import { catalogCopy } from '@/app/materiaal/catalog-copy';
import { FlesserkeEditor } from '@/app/flesserke/edit-form';
import { localizedTitle } from '@/lib/page-title';
import { CollectGoOrderLines } from '@/components/collectgo-order-lines';
import { collectGoOrdersForReservation } from '@/lib/collectgo-link';
import { RequestCollectGoNumber } from '@/components/collectgo-number-form';
import { acceptsCollectGoNumber } from '@/lib/member-collectgo';
import { ReservationNotes } from '@/components/reservation-notes';
import { noteItemOptions } from '@/lib/reservation-notes';
import { reservationNotesFor } from '@/lib/uitleen-server/opmerkingen';

export const generateMetadata = localizedTitle({ nl: 'Aanvraag', en: 'Request' });

export default async function ReservatieDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ betaling?: string }>;
}) {
  const { id } = await params;
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  if (!session) {
    return <LoginGate variant="reservation" returnTo={`/reservaties/${id}`} />;
  }
  const en = locale === 'en';

  const { betaling } = await searchParams;
  // Ook de aanvragen van je eigen post, zodat je ziet wat er al geregeld is.
  // Alleen lezen: aanpassen en annuleren blijft aan de aanvrager zelf.
  const postIds = session.groups.filter((group) => group.type === 'PRAESIDIUM').map((g) => g.id);
  let reservation = await reservationForMember(id, session.user.id, postIds);
  if (!reservation) notFound();
  const isOwner = reservation.user.id === session.user.id;

  // Terug van de checkout: haal de status meteen bij de provider op, want in
  // dev bereikt de webhook localhost niet en ook live kan hij nog onderweg zijn.
  if (betaling && reservation.payments.some((payment) => payment.status === 'PENDING')) {
    if ((await reconcilePayments(reservation.payments)) > 0) {
      reservation = (await reservationForMember(id, session.user.id, postIds))!;
    }
  }

  // Opmerkingen (M18): enkel wat het team ook voor de aanvrager bedoelde, en wat
  // de aanvrager en zijn post zelf schreven.
  const notes = await reservationNotesFor(reservation.id, { viewer: 'requester', userId: session.user.id, locale });

  const paid = hasSucceededPayment(reservation.payments) || reservation.paidOfflineAt !== null;
  // R4: enkel EXTERN betaalt (zie chargesRequester in lib/uitleen.ts); een post of
  // werkgroep ziet dus geen prijs, waarborg, betaalstatus of betaalknop. Dit staat
  // los van `showRentPrices`, dat over de catalogusprijzen gaat.
  const charged = chargesRequester(reservation.requesterType);
  // Wat Logistiek wel en niet toekende (M3/E7). Beide blijven zichtbaar, in twee
  // aparte lijsten.
  const grantedLines = reservation.lines.filter((line) => line.lineStatus !== 'REJECTED');
  const rejectedLines = reservation.lines.filter((line) => line.lineStatus === 'REJECTED');
  const cancellable =
    isOwner && (reservation.status === 'REQUESTED' || reservation.status === 'APPROVED') && !paid;
  // Bewerken mag ook na de goedkeuring (M2); de goedkeuring valt dan wel weg.
  // Niet meer zodra het materiaal betaald of afgehaald is: dan is de afspraak
  // rond en staat het al buiten.
  const isFlesserke =
    reservation.flesserkeLines.length > 0 && reservation.lines.length === 0 && reservation.depotLines.length === 0;
  const flesserkeView = memberFlesserkeLines(reservation.status, reservation.flesserkeLines);
  // Depotlijnen (D14) bewerk je in hetzelfde formulier als de loods (D15),
  // behalve wat Logistiek al bij de provincie bestelde: dat ligt vast.
  const isDepot = reservation.depotLines.length > 0;
  const editable =
    isOwner && !paid && (reservation.status === 'REQUESTED' || reservation.status === 'APPROVED');
  // Het depot is er niet voor externen. Wie depotlijnen heeft en intussen bij
  // geen post meer hoort (de reset van 15 juli), ziet ze in het formulier als
  // vast; de actie laat ze dan ook staan.
  const depotSource = editable && !isFlesserke && session.groups.length > 0;
  const orderedDepotLines = reservation.depotLines.filter((line) => line.orderedAt !== null || !depotSource);
  const openDepotLines = reservation.depotLines.filter((line) => !orderedDepotLines.includes(line));

  const requesterLabel =
    reservation.requesterType === 'INTERN'
      ? reservation.group
        ? locale === 'en'
          ? reservation.group.nameEn
          : reservation.group.nameNl
        : requesterTypeLabel('INTERN', locale)
      : (reservation.requesterName ?? requesterTypeLabel(reservation.requesterType, locale));

  // M10: enkel opzoeken wanneer er een nummer is of iets gekoppeld kan zijn.
  const collectGoOrders = reservation.collectGoOrderNumber
    ? await collectGoOrdersForReservation(reservation.id)
    : [];

  const [catalog, depot, flesserkeCatalog, settings] = editable
    ? await Promise.all([
        isFlesserke ? Promise.resolve([]) : getCatalog(),
        depotSource ? depotCatalogue() : Promise.resolve([]),
        isFlesserke ? getFlesserkeCatalog() : Promise.resolve([]),
        getLogistiekSettings(),
      ])
    : [[], [], [], { showRentPrices: false, lastMinuteDays: DEFAULT_LAST_MINUTE_DAYS }];
  const sources: CatalogSource[] = [
    { key: 'loods', categories: loodsCatalogToEntries(catalog) },
    ...(depotSource ? [{ key: 'depot' as const, categories: depot }] : []),
  ];

  return (
    <PageShell
      kicker={
        <Link href="/reservaties" className="hover:underline">
          ← {en ? 'My requests' : 'Mijn aanvragen'}
        </Link>
      }
      title={reservation.eventName}
    >
      {/* Zodra je ze open hebt, is het merkteken "Gewijzigd" in de lijst
          overbodig (R5). Enkel voor je eigen aanvraag. */}
      {isOwner ? <MarkSeen target="reservation" id={reservation.id} /> : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">{en ? 'Request' : 'Aanvraag'}</h2>
            <span className="flex flex-wrap items-center gap-1.5">
              {reservation.status === 'APPROVED' ||
              reservation.status === 'PICKED_UP' ||
              reservation.status === 'RETURNED' ? (
                <GrantBadge
                  grant={reservationGrant(
                    isFlesserke ? reservation.flesserkeLines : [...reservation.lines, ...reservation.depotLines]
                  )}
                  locale={locale}
                />
              ) : null}
              <ReservationStatusBadge status={reservation.status} locale={locale} />
            </span>
          </div>

          <dl className="mt-4 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
            <div className="flex justify-between gap-4 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)]">
              <dt className="text-vtk-muted">{en ? 'On behalf of' : 'Namens'}</dt>
              <dd className="text-right font-medium text-vtk-ink sm:text-left">{requesterLabel}</dd>
            </div>
            <div className="flex justify-between gap-4 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)]">
              <dt className="text-vtk-muted">{en ? 'Type' : 'Type'}</dt>
              <dd className="text-right font-medium text-vtk-ink sm:text-left">
                {requesterTypeLabel(reservation.requesterType, locale)}
              </dd>
            </div>
            {reservation.eventLocation ? (
              <div className="flex justify-between gap-4 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="text-vtk-muted">{en ? 'Location' : 'Locatie'}</dt>
                <dd className="text-right font-medium text-vtk-ink sm:text-left">{reservation.eventLocation}</dd>
              </div>
            ) : null}
            {reservation.eventStart ? (
              <div className="flex justify-between gap-4 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="text-vtk-muted">{en ? 'Event start' : 'Startuur'}</dt>
                <dd className="text-right font-medium text-vtk-ink sm:text-left">
                  {formatDateTime(reservation.eventStart, locale)}
                </dd>
              </div>
            ) : null}
            {reservation.expectedAttendance != null ? (
              <div className="flex justify-between gap-4 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="text-vtk-muted">{en ? 'Expected attendance' : 'Verwachte opkomst'}</dt>
                <dd className="text-right font-medium text-vtk-ink sm:text-left">{reservation.expectedAttendance}</dd>
              </div>
            ) : null}
            {reservation.contactName || reservation.contactPhone ? (
              <div className="flex justify-between gap-4 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="text-vtk-muted">{en ? 'Contact' : 'Contact'}</dt>
                <dd className="text-right font-medium text-vtk-ink sm:text-left">
                  {[reservation.contactName, reservation.contactPhone].filter(Boolean).join(' · ')}
                </dd>
              </div>
            ) : null}
            {reservation.delivery ? (
              <div className="flex justify-between gap-4 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="text-vtk-muted">{en ? 'Delivery' : 'Levering'}</dt>
                <dd className="text-right font-medium text-vtk-ink sm:text-left">
                  {reservation.deliveryNote || (en ? 'Yes' : 'Ja')}
                </dd>
              </div>
            ) : null}
          </dl>

          {/* R8: het lid vraagt zelf geen rit aan bij levering; Logistiek maakt
              die achteraf aan via "Rit aanmaken" (design-decisions.md § "Levering
              nodig" wordt een echte rit). Dit spiegelt de logi-badge "Levering" /
              "Levering gepland", zonder link naar /vervoer: er is niets voor het
              lid te doen zolang de rit er nog niet is. */}
          {reservation.delivery ? (
            <p className="mt-4 rounded-lg bg-vtk-paper px-4 py-3 text-sm text-vtk-body">
              {reservation.transports.length > 0 ? (
                <>
                  <span className="font-medium text-vtk-ink">
                    {en ? 'Delivery planned:' : 'Levering gepland:'}
                  </span>{' '}
                  {formatDateTime(reservation.transports[0].startAt, locale)}{' '}
                  <Link
                    href={`/vervoer/${reservation.transports[0].id}`}
                    className="font-medium text-vtk-navy underline underline-offset-4"
                  >
                    {en ? 'View trip' : 'Bekijk de rit'}
                  </Link>
                </>
              ) : en ? (
                'Delivery requested; Logistics is planning the trip.'
              ) : (
                'Levering gevraagd; Logistiek plant de rit in.'
              )}
            </p>
          ) : null}

          {grantedLines.length > 0 ? (
            <>
              <h3 className="mt-6 text-sm font-semibold text-vtk-ink">
                {/* Naast het depot zegt "Materiaal" niet waar het vandaan komt. */}
                {isDepot ? (en ? 'From the warehouse' : 'Uit de loods') : en ? 'Equipment' : 'Materiaal'}
              </h3>
              <ul className="mt-2 divide-y divide-vtk-navy/10">
                {grantedLines.map((line) => (
                  <li key={line.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-4">
                      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-vtk-ink">
                        <span>
                          {line.quantity}× {line.itemName}
                        </span>
                        {/* Wat Logistiek aan het aantal veranderde (M5): "deels: 8 van 12". */}
                        <LineGrantBadge line={line} locale={locale} />
                      </span>
                      {charged ? (
                        <span className="text-sm text-vtk-muted">
                          {line.unitDepositCents > 0
                            ? `${formatEuro(line.unitDepositCents * line.quantity)} ${en ? 'deposit' : 'waarborg'}`
                            : en ? 'No deposit' : 'Geen waarborg'}
                        </span>
                      ) : null}
                    </div>
                    {line.note ? (
                      <p className="mt-0.5 text-xs italic text-vtk-body">
                        <span className="font-semibold not-italic">{en ? 'You:' : 'Jij:'}</span>{' '}
                        {line.note}
                      </p>
                    ) : null}
                    {line.adminNote ? (
                      <p className="mt-0.5 text-xs italic text-vtk-body">
                        <span className="font-semibold not-italic">Logistiek:</span> {line.adminNote}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {/* Wat Logistiek niet kon toekennen, blijft zichtbaar (E7): apart van
              wat je wel krijgt, doorstreept, met de reden erbij. Zomaar
              verdwijnen liet je met een lijst waarin iets ontbrak zonder dat
              ergens stond wat, of waarom. */}
          {rejectedLines.length > 0 ? (
            <>
              <h3 className="mt-6 text-sm font-semibold text-vtk-ink">
                {en ? 'Not granted' : 'Niet toegekend'}
              </h3>
              <ul className="mt-2 divide-y divide-vtk-navy/10">
                {rejectedLines.map((line) => (
                  <li key={line.id} className="py-2.5">
                    <span className="text-vtk-muted line-through">
                      {line.quantity}× {line.itemName}
                    </span>
                    <p className="mt-0.5 text-xs italic text-vtk-body">
                      <span className="font-semibold not-italic">Logistiek:</span>{' '}
                      {line.adminNote ??
                        (en
                          ? 'No reason given; ask logistiek@vtk.be.'
                          : 'Geen reden opgegeven; vraag het na bij logistiek@vtk.be.')}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {/* Flesserke wordt per lijn beslist (M26), maar het lid ziet dat pas
              na het bevestigen: tot dan staat hier wat het vroeg. Daarna wat
              toegekend is, met "deels: 4 van 6", en wat niet toegekend is apart,
              zoals bij materiaal (E7). */}
          {flesserkeView.granted.length > 0 ? (
            <>
              <h3 className="mt-6 text-sm font-semibold text-vtk-ink">Flesserke</h3>
              <ul className="mt-2 divide-y divide-vtk-navy/10">
                {flesserkeView.granted.map((line) => (
                  <li key={line.id} className="py-2.5">
                    <span className="flex flex-wrap items-center gap-2 text-vtk-ink">
                      <span>
                        {line.shown}× {line.itemName}
                      </span>
                      {flesserkeView.decided ? <LineGrantBadge line={line} locale={locale} /> : null}
                    </span>
                    {flesserkeView.decided && line.adminNote ? (
                      <p className="mt-0.5 text-xs italic text-vtk-body">
                        <span className="font-semibold not-italic">Logistiek:</span> {line.adminNote}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {flesserkeView.refused.length > 0 && reservation.status !== 'REJECTED' ? (
            <>
              <h3 className="mt-6 text-sm font-semibold text-vtk-ink">
                {en ? 'Drinks not granted' : 'Flesserke niet toegekend'}
              </h3>
              <ul className="mt-2 divide-y divide-vtk-navy/10">
                {flesserkeView.refused.map((line) => (
                  <li key={line.id} className="py-2.5">
                    <span className="text-vtk-muted line-through">
                      {line.shown}× {line.itemName}
                    </span>
                    <p className="mt-0.5 text-xs italic text-vtk-body">
                      <span className="font-semibold not-italic">Logistiek:</span>{' '}
                      {line.adminNote ??
                        (en
                          ? 'No reason given; ask logistiek@vtk.be.'
                          : 'Geen reden opgegeven; vraag het na bij logistiek@vtk.be.')}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {/* Een afgewezen aanvraag: de reden staat bij de aanvraag; de lijnen
              blijven leesbaar, doorstreept, zodat je weet waarover het ging. */}
          {flesserkeView.refused.length > 0 && reservation.status === 'REJECTED' ? (
            <>
              <h3 className="mt-6 text-sm font-semibold text-vtk-ink">Flesserke</h3>
              <ul className="mt-2 divide-y divide-vtk-navy/10">
                {flesserkeView.refused.map((line) => (
                  <li key={line.id} className="py-2.5 text-vtk-muted line-through">
                    {line.shown}× {line.itemName}
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {/* Het depot van de provincie (D14), onder een eigen kop: wat Logistiek
              bij de provincie bestelt, ligt niet in onze loods tot het opgehaald
              is. Geen prijzen. */}
          {isDepot ? (
            <>
              <h3 className="mt-6 text-sm font-semibold text-vtk-ink">
                {en ? 'From the depot (province)' : 'Uit het depot (provincie)'}
              </h3>
              <p className="mt-1 text-xs leading-5 text-vtk-muted">
                {en
                  ? 'Logistics orders this from the province lending service and fetches it; you collect it at the warehouse on your pickup day.'
                  : 'Logistiek bestelt dit bij de uitleendienst van de provincie en haalt het op; jij haalt het af in de loods op je afhaaldag.'}
              </p>
              <ul className="mt-2 divide-y divide-vtk-navy/10">
                {reservation.depotLines.map((line) => (
                  <li key={line.id} className="py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-vtk-ink">
                        <span
                          lang={en ? 'nl-BE' : undefined}
                          className={line.lineStatus === 'REJECTED' ? 'text-vtk-muted line-through' : undefined}
                        >
                          {line.quantity}× {line.itemName}
                        </span>
                        <LineGrantBadge line={line} locale={locale} />
                      </span>
                      <DepotLineStatus state={depotLineState(line)} locale={locale} />
                    </div>
                    <a
                      href={line.provincieItem.itemUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex min-h-6 items-center gap-1 text-xs font-medium text-vtk-ink underline underline-offset-2 hover:no-underline"
                    >
                      {en ? 'View at the province' : 'Bekijk bij de provincie'}
                      <LogisticsIcon name="external" className="h-3 w-3 shrink-0" />
                      <span className="sr-only">
                        {en ? ' (opens the province website in a new tab)' : ' (opent de site van de provincie in een nieuw tabblad)'}
                      </span>
                    </a>
                    {line.note ? (
                      <p className="mt-0.5 text-xs italic text-vtk-body">
                        <span className="font-semibold not-italic">{en ? 'You:' : 'Jij:'}</span> {line.note}
                      </p>
                    ) : null}
                    {line.adminNote ? (
                      <p className="mt-0.5 text-xs italic text-vtk-body">
                        <span className="font-semibold not-italic">Logistiek:</span> {line.adminNote}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          <CollectGoOrderLines
            orderNumber={reservation.collectGoOrderNumber}
            orders={collectGoOrders}
            locale={locale}
          />
          {/* M29: wie de aanvraag niet (meer) via het formulier bewerkt, geeft het
              Collect&Go-nummer hier door, ook na het afhalen. */}
          {!editable && acceptsCollectGoNumber(reservation.status) ? (
            <RequestCollectGoNumber
              reservationId={reservation.id}
              current={reservation.collectGoOrderNumber}
              linked={collectGoOrders.length > 0}
              locale={locale}
            />
          ) : null}

          {reservation.memberNote ? (
            <p className="mt-4 rounded-lg bg-vtk-paper px-4 py-3 text-sm text-vtk-body">
              <span className="font-medium text-vtk-ink">{en ? 'Your note:' : 'Jouw nota:'}</span> {reservation.memberNote}
            </p>
          ) : null}
          {reservation.adminNote ? (
            <p className="mt-3 rounded-lg bg-vtk-paper px-4 py-3 text-sm text-vtk-body">
              <span className="font-medium text-vtk-ink">{en ? 'Note from Logistics:' : 'Nota van Logistiek:'}</span>{' '}
              {reservation.adminNote}
            </p>
          ) : null}

          <div className="mt-6 border-t border-vtk-navy/10 pt-4">
            <ReservationNotes
              reservationId={reservation.id}
              notes={notes.map(({ createdAtDate: _createdAt, ...note }) => note)}
              items={noteItemOptions(reservation)}
              team={false}
              locale={locale}
            />
          </div>

          {editable ? (
            <div className="mt-5 border-t border-vtk-navy/10 pt-4">
              {/* Zeggen wat bewerken kost, vóór de klik (M2): wie na de
                  goedkeuring nog een tafel bijzet, verandert wat het team
                  beloofd heeft, en dat moet opnieuw langs de voorraadcheck. */}
              {reservation.status === 'APPROVED' ? (
                <p className="mb-3 rounded-lg border border-vtk-warn-line bg-vtk-warn-soft px-3 py-2 text-sm text-vtk-warn">
                  {en
                    ? 'This request is already approved. If you change it, Logistics has to approve it again.'
                    : 'Deze aanvraag is al goedgekeurd. Pas je ze aan, dan moet Logistiek ze opnieuw goedkeuren.'}
                </p>
              ) : null}
              {isFlesserke ? (
                <FlesserkeEditor
                  reservationId={reservation.id}
                  catalog={flesserkeCatalog}
                  groups={requesterOptions(session.groups, locale)}
                  lastMinuteDays={settings.lastMinuteDays}
                  locale={locale}
                  initial={{
                    event: {
                      requesterType: reservation.requesterType,
                      groupId: reservation.groupId ?? '',
                      requesterName: reservation.requesterName ?? '',
                      eventName: reservation.eventName,
                      eventLocation: reservation.eventLocation ?? '',
                      eventStart: reservation.eventStart ? toDatetimeLocalValue(reservation.eventStart) : '',
                      expectedAttendance: reservation.expectedAttendance?.toString() ?? '',
                      contactName: reservation.contactName ?? '',
                      contactPhone: reservation.contactPhone ?? '',
                      notifyEmail: reservation.notifyEmail ?? '',
                      delivery: reservation.delivery,
                      deliveryNote: reservation.deliveryNote ?? '',
                      collectGoOrderNumber: reservation.collectGoOrderNumber ?? '',
                    },
                    pickupDate: toDateInputValue(reservation.pickupDate),
                    returnDate: toDateInputValue(reservation.returnDate),
                    pickupPart: reservation.pickupPart ?? '',
                    note: reservation.memberNote ?? '',
                    // Wat het lid vroeg, niet wat het team intussen al aanpaste
                    // (M26): dat is nog niet bevestigd.
                    quantities: Object.fromEntries(
                      reservation.flesserkeLines.map((l) => [l.flesserkeItemId, requestedOf(l)])
                    ),
                  }}
                />
              ) : (
                <ReservationEditor
                  reservationId={reservation.id}
                  sources={sources}
                  lockedDepotLines={orderedDepotLines.map((line) => ({
                    itemId: line.provincieItemId,
                    name: line.itemName,
                    quantity: line.quantity,
                  }))}
                  lockedDepotNote={depotSource ? catalogCopy[locale].lockedOrdered : catalogCopy[locale].lockedExtern}
                  groups={requesterOptions(session.groups, locale)}
                  lastMinuteDays={settings.lastMinuteDays}
                  locale={locale}
                  initial={{
                    event: {
                      requesterType: reservation.requesterType,
                      groupId: reservation.groupId ?? '',
                      requesterName: reservation.requesterName ?? '',
                      eventName: reservation.eventName,
                      eventLocation: reservation.eventLocation ?? '',
                      eventStart: reservation.eventStart ? toDatetimeLocalValue(reservation.eventStart) : '',
                      expectedAttendance: reservation.expectedAttendance?.toString() ?? '',
                      contactName: reservation.contactName ?? '',
                      contactPhone: reservation.contactPhone ?? '',
                      notifyEmail: reservation.notifyEmail ?? '',
                      delivery: reservation.delivery,
                      deliveryNote: reservation.deliveryNote ?? '',
                      collectGoOrderNumber: reservation.collectGoOrderNumber ?? '',
                    },
                    pickupDate: toDateInputValue(reservation.pickupDate),
                    returnDate: toDateInputValue(reservation.returnDate),
                    pickupPart: reservation.pickupPart ?? '',
                    note: reservation.memberNote ?? '',
                    // Wat het lid vroeg, niet wat het team toekende (M5): zo blijft een
                    // ongewijzigde lijn bij het bewaren zoals het team ze liet.
                    quantities: Object.fromEntries(reservation.lines.map((l) => [l.itemId, requestedOf(l)])),
                    lineNotes: Object.fromEntries(
                      reservation.lines.flatMap((l) => (l.note ? [[l.itemId, l.note] as const] : []))
                    ),
                    // Het depot volgt dezelfde regel; wat al besteld is, staat
                    // vast in `lockedDepotLines` en niet hier.
                    depotQuantities: Object.fromEntries(
                      openDepotLines.map((l) => [l.provincieItemId, requestedOf(l)])
                    ),
                    depotLineNotes: Object.fromEntries(
                      openDepotLines.flatMap((l) => (l.note ? [[l.provincieItemId, l.note] as const] : []))
                    ),
                    depotNames: Object.fromEntries(openDepotLines.map((l) => [l.provincieItemId, l.itemName])),
                  }}
                />
              )}
            </div>
          ) : null}
        </section>

        <aside className="h-fit rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-vtk-muted">{en ? 'Collect' : 'Afhalen'}</dt>
              <dd className="text-right font-medium text-vtk-ink">
                {formatDateWithPart(reservation.pickupDate, reservation.pickupPart, locale)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-vtk-muted">{en ? 'Return' : 'Terugbrengen'}</dt>
              <dd className="text-right font-medium text-vtk-ink">
                {formatDateWithPart(reservation.returnDate, reservation.returnPart, locale)}
              </dd>
            </div>
            {charged ? (
              <div className="flex justify-between gap-4">
                <dt className="text-vtk-muted">{en ? 'Deposit' : 'Waarborg'}</dt>
                <dd className="font-medium text-vtk-ink">{formatEuro(reservation.totalDepositCents)}</dd>
              </div>
            ) : null}
            {charged && reservation.status !== 'REQUESTED' && reservation.paymentMode ? (
              <div className="flex justify-between gap-4">
                <dt className="text-vtk-muted">{en ? 'Payment' : 'Betaling'}</dt>
                <dd className="text-right font-medium text-vtk-ink">
                  {paid
                    ? en ? 'Paid' : 'Betaald'
                    : reservation.paymentMode === 'ONLINE'
                      ? en ? 'Online, still to pay' : 'Online, nog te betalen'
                      : en ? 'On collection' : 'Bij afhaling'}
                </dd>
              </div>
            ) : null}
            {charged && reservation.depositReturnedAt ? (
              <div className="flex justify-between gap-4">
                <dt className="text-vtk-muted">{en ? 'Deposit returned' : 'Waarborg terug'}</dt>
                <dd className="font-medium text-vtk-ink">{en ? 'Yes' : 'Ja'}</dd>
              </div>
            ) : null}
          </dl>

          {reservation.status === 'REQUESTED' && isOwner ? (
            <p className="mt-4 text-sm leading-6 text-vtk-muted">
              {en
                ? 'The Logistics team is reviewing your request. You will see here as soon as it is decided.'
                : 'Het team van Logistiek bekijkt je aanvraag. Je ziet hier meteen wanneer ze beslist is.'}
            </p>
          ) : null}

          {/* Een aanvraag van een collega uit je post: zichtbaar zodat je weet
              wat er al geregeld is, maar niet van jou om aan te passen. */}
          {!isOwner ? (
            <p className="mt-4 rounded-lg border border-vtk-navy/10 bg-vtk-paper px-3 py-2 text-sm leading-6 text-vtk-body">
              {en
                ? `Requested by ${reservation.user.name} for your post. You can see it; changing or cancelling stays with the requester.`
                : `Aangevraagd door ${reservation.user.name} voor jouw post. Je kan ze bekijken; aanpassen of annuleren blijft bij de aanvrager.`}
            </p>
          ) : null}

          {betaling && paid ? (
            <p className="mt-4 rounded-lg border border-vtk-yellow-dark/40 bg-vtk-yellow/20 px-3 py-2 text-sm font-medium text-vtk-ink">
              {en ? 'Your payment succeeded. See you at collection!' : 'Je betaling is gelukt. Tot bij de afhaling!'}
            </p>
          ) : null}

          {charged &&
          isOwner &&
          reservation.status === 'APPROVED' &&
          reservation.paymentMode === 'ONLINE' &&
          !paid &&
          reservation.totalPriceCents > 0 ? (
            <div className="mt-5 border-t border-vtk-navy/10 pt-4">
              <PayButton
                target="reservation"
                id={reservation.id}
                amountLabel={formatEuro(reservation.totalPriceCents)}
                locale={locale}
              />
            </div>
          ) : null}

          {cancellable ? (
            <div className="mt-5 border-t border-vtk-navy/10 pt-4">
              <CancelButton
                label={en ? 'Cancel request' : 'Aanvraag annuleren'}
                dialogTitle={en ? 'Cancel request?' : 'Aanvraag annuleren?'}
                dialogDescription={
                  en
                    ? 'Your request lapses and the equipment becomes available to others again. This cannot be undone; you can always submit a new request.'
                    : 'Je aanvraag vervalt en het materiaal komt weer vrij voor anderen. Dit kan je niet ongedaan maken; een nieuwe aanvraag indienen kan altijd.'
                }
                action={cancelReservationAction.bind(null, reservation.id)}
                locale={locale}
              />
            </div>
          ) : null}
        </aside>
      </div>
    </PageShell>
  );
}
