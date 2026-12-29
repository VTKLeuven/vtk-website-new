import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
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
import {
  BackLink,
  FactLine,
  Facts,
  Group,
  GroupTitle,
  IconAnchor,
  LogisticsNote,
  Meta,
  Notice,
  Panel,
  Quiet,
  Row,
  Section,
  Stack,
  TextLink,
} from '@/components/kit';
import { LinkedText } from '@/components/linked-text';
import { PhoneLink } from '@/components/phone-link';
import { HeadStatus, isOverdue } from '@/components/request-rows';
import { requestedOf, reservationGrant } from '@/lib/line-grant';
import { memberFlesserkeLines } from '@/lib/flesserke-decision';
import { reconcilePayments } from '@/lib/payments';
import { getLocale } from '@/lib/i18n';
import { getSession } from '@/lib/session';
import { requesterOptions } from '@/app/materiaal/event-values';
import {
  chargesRequester,
  DEFAULT_LAST_MINUTE_DAYS,
  dayPartLabel,
  formatBrusselsDay,
  formatBrusselsTime,
  formatDateOnly,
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
import { OWNER_COPY } from '@/lib/owner';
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
  // Een aanvraag bij het Theokot: zij beslissen, dus zij staan ook in de zinnen.
  const theokot = reservation.owner === 'THEOKOT';
  const team = OWNER_COPY[reservation.owner];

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
  const depotSource = editable && !theokot && !isFlesserke && session.groups.length > 0;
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
        isFlesserke ? Promise.resolve([]) : getCatalog(reservation.owner),
        depotSource ? depotCatalogue() : Promise.resolve([]),
        isFlesserke ? getFlesserkeCatalog() : Promise.resolve([]),
        getLogistiekSettings(),
      ])
    : [[], [], [], { showRentPrices: false, lastMinuteDays: DEFAULT_LAST_MINUTE_DAYS }];
  // Bewerken blijft bij dezelfde eigenaar: een aanvraag bij het Theokot krijgt
  // geen materiaal van Logistiek erbij, en omgekeerd.
  const own = theokot ? 'theokot' : 'loods';
  const sources: CatalogSource[] = [
    { key: own, categories: loodsCatalogToEntries(catalog, own) },
    ...(depotSource ? [{ key: 'depot' as const, categories: depot }] : []),
  ];

  /** Een nota bij een lijn: van het lid zelf, of van Logistiek. */
  const lineNotes = (line: { note?: string | null; adminNote?: string | null }): ReactNode =>
    line.note || line.adminNote ? (
      <>
        {line.note ? (
          <Meta icon="note" label={!isOwner ? (en ? 'Note' : 'Nota') : en ? 'Your note' : 'Jouw nota'}>
            {line.note}
          </Meta>
        ) : null}
        {line.adminNote ? (
          <Meta icon="alert" tone="warn">
            {team.name[locale]}: {line.adminNote}
          </Meta>
        ) : null}
      </>
    ) : null;
  const refusedReason = (adminNote: string | null) => (
    <Meta icon="alert" tone="warn">
      {team.name[locale]}:{' '}
      {adminNote ??
        (en
          ? `No reason given; ask ${team.mail}.`
          : `Geen reden opgegeven; vraag het na bij ${team.mail}.`)}
    </Meta>
  );
  const struck = (text: string) => <span className="line-through">{text}</span>;
  // De naam van een artikel is Nederlands, ook op de Engelse pagina.
  const itemLang = en ? 'nl-BE' : undefined;

  const delivery = reservation.transports[0];
  const pay =
    charged &&
    isOwner &&
    reservation.status === 'APPROVED' &&
    reservation.paymentMode === 'ONLINE' &&
    !paid &&
    reservation.totalPriceCents > 0;
  const collectGoField = !theokot && !editable && acceptsCollectGoNumber(reservation.status);
  const hasCollectGo = Boolean(reservation.collectGoOrderNumber) || collectGoOrders.length > 0 || collectGoField;
  const typeLabel = requesterTypeLabel(reservation.requesterType, locale);
  const overdue = isOverdue(reservation);

  return (
    <PageShell
      kicker={<BackLink href="/reservaties">{en ? 'My requests' : 'Mijn aanvragen'}</BackLink>}
      title={reservation.eventName}
      action={
        <HeadStatus>
          <ReservationStatusBadge status={reservation.status} locale={locale} />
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
        </HeadStatus>
      }
    >
      {/* Zodra je ze open hebt, is het merkteken "Gewijzigd" in de lijst
          overbodig (R5). Enkel voor je eigen aanvraag. */}
      {isOwner ? <MarkSeen target="reservation" id={reservation.id} /> : null}

      <Stack>
        {betaling && paid ? (
          <Notice tone="success" icon="check" role="status" title={en ? 'Your payment succeeded.' : 'Je betaling is gelukt.'}>
            {en ? 'See you at collection!' : 'Tot bij de afhaling!'}
          </Notice>
        ) : null}
        {pay ? (
          <Notice
            icon="euro"
            title={en ? 'Still to pay' : 'Nog te betalen'}
            action={
              <PayButton
                target="reservation"
                id={reservation.id}
                amountLabel={formatEuro(reservation.totalPriceCents)}
                locale={locale}
              />
            }
          >
            {en ? 'Your request is approved; pay before you collect.' : 'Je aanvraag is goedgekeurd; betaal voor je komt afhalen.'}
          </Notice>
        ) : null}
        {overdue ? (
          <Notice
            tone="danger"
            title={en ? 'This is overdue' : 'Dit moest al terug zijn'}
          >
            <span>
              {en ? 'Bring it back, or mail ' : 'Breng het terug, of mail '}
              <TextLink href={`mailto:${team.mail}`}>{team.mail}</TextLink>.
            </span>
          </Notice>
        ) : null}
        {reservation.adminNote ? <LogisticsNote locale={locale} owner={reservation.owner}>{reservation.adminNote}</LogisticsNote> : null}
        {/* Een aanvraag van een collega uit je post: zichtbaar zodat je weet
            wat er al geregeld is, maar niet van jou om aan te passen. */}
        {!isOwner ? (
          <Notice tone="info" size="small" icon="person">
            {en
              ? `Requested by ${reservation.user.name} for your post. You can see it; changing or cancelling stays with the requester.`
              : `Aangevraagd door ${reservation.user.name} voor jouw post. Je kan ze bekijken; aanpassen of annuleren blijft bij de aanvrager.`}
          </Notice>
        ) : reservation.status === 'REQUESTED' ? (
          <Quiet>
            {en
              ? `${theokot ? 'Theokot' : 'The Logistics team'} is reviewing your request. You will see here as soon as it is decided.`
              : `${theokot ? 'Het Theokot' : 'Het team van Logistiek'} bekijkt je aanvraag. Je ziet hier meteen wanneer ze beslist is.`}
          </Quiet>
        ) : null}

        <Section>
          <Facts
            items={[
              {
                icon: 'reservation',
                label: en ? 'Collect' : 'Afhalen',
                value: formatDateOnly(reservation.pickupDate, locale),
                note: dayPartLabel(reservation.pickupPart, locale),
              },
              {
                icon: 'undo',
                label: en ? 'Return' : 'Terugbrengen',
                value: formatDateOnly(reservation.returnDate, locale),
                note: dayPartLabel(reservation.returnPart, locale),
              },
              {
                icon: 'person',
                label: en ? 'On behalf of' : 'Namens',
                value: requesterLabel,
                note: typeLabel === requesterLabel ? undefined : typeLabel,
              },
              reservation.eventLocation
                ? { icon: 'pin', label: en ? 'Location' : 'Locatie', value: reservation.eventLocation }
                : null,
              reservation.eventStart
                ? {
                    icon: 'clock',
                    label: en ? 'Event start' : 'Startuur',
                    value: formatBrusselsTime(reservation.eventStart, locale),
                    note: formatBrusselsDay(reservation.eventStart, locale),
                  }
                : null,
              reservation.expectedAttendance != null
                ? {
                    icon: 'people',
                    label: en ? 'Expected attendance' : 'Verwachte opkomst',
                    value: reservation.expectedAttendance,
                  }
                : null,
              reservation.contactName || reservation.contactPhone
                ? {
                    icon: 'phone',
                    label: 'Contact',
                    value: reservation.contactName ?? <PhoneLink number={reservation.contactPhone!} />,
                    note:
                      reservation.contactName && reservation.contactPhone ? (
                        <PhoneLink number={reservation.contactPhone} />
                      ) : undefined,
                  }
                : null,
              // R8: het lid vraagt zelf geen rit aan bij levering; Logistiek
              // maakt die achteraf aan (design-decisions.md, "Levering nodig"
              // wordt een echte rit). Zolang ze er niet is, zegt het scherm dat.
              reservation.delivery
                ? {
                    icon: 'van',
                    label: en ? 'Delivery' : 'Levering',
                    value: delivery ? (
                      <Link href={`/vervoer/${delivery.id}`} className="underline underline-offset-4">
                        {formatDateTime(delivery.startAt, locale)}
                      </Link>
                    ) : en ? (
                      'Requested; Logistics is planning the trip'
                    ) : (
                      'Gevraagd; Logistiek plant de rit in'
                    ),
                    note: reservation.deliveryNote,
                  }
                : null,
              charged
                ? {
                    icon: 'euro',
                    label: en ? 'Deposit' : 'Waarborg',
                    value: formatEuro(reservation.totalDepositCents),
                    note: reservation.depositReturnedAt ? (en ? 'Returned' : 'Teruggegeven') : undefined,
                  }
                : null,
              charged && reservation.status !== 'REQUESTED' && reservation.paymentMode
                ? {
                    icon: 'check',
                    label: en ? 'Payment' : 'Betaling',
                    value: paid
                      ? en ? 'Paid' : 'Betaald'
                      : reservation.paymentMode === 'ONLINE'
                        ? en ? 'Online, still to pay' : 'Online, nog te betalen'
                        : en ? 'On collection' : 'Bij afhaling',
                  }
                : null,
            ]}
          />
          {reservation.memberNote ? (
            <div className="mt-4 border-t border-vtk-navy/10 pt-4">
              <FactLine
                icon="note"
                label={!isOwner ? (en ? 'Note' : 'Nota') : en ? 'Your note' : 'Jouw nota'}
              >
                <LinkedText text={reservation.memberNote} locale={locale} />
              </FactLine>
            </div>
          ) : null}
        </Section>

        {/* Wat er gevraagd is links, opmerkingen en Collect&Go rechts; op een
            smal scherm onder elkaar. */}
        <div className="grid items-start gap-[22px] lg:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]">
          <div className="grid min-w-0 gap-[22px]">
            {grantedLines.length > 0 ? (
              <Group labelledBy="lijst-loods">
                <GroupTitle
                  id="lijst-loods"
                  // Naast het depot zegt "Materiaal" niet waar het vandaan komt.
                  title={theokot ? (en ? 'From Theokot' : 'Van het Theokot') : isDepot ? (en ? 'From the warehouse' : 'Uit de loods') : en ? 'Equipment' : 'Materiaal'}
                />
                <Panel>
                  {grantedLines.map((line) => (
                    <Row
                      key={line.id}
                      title={<span lang={itemLang}>{`${line.quantity}× ${line.itemName}`}</span>}
                      // Wat Logistiek aan het aantal veranderde (M5): "deels: 8 van 12".
                      tags={<LineGrantBadge line={line} locale={locale} />}
                      meta={lineNotes(line)}
                      side={
                        charged ? (
                          <span className="text-[13px] text-vtk-body">
                            {line.unitDepositCents > 0
                              ? `${formatEuro(line.unitDepositCents * line.quantity)} ${en ? 'deposit' : 'waarborg'}`
                              : en ? 'No deposit' : 'Geen waarborg'}
                          </span>
                        ) : undefined
                      }
                    />
                  ))}
                </Panel>
              </Group>
            ) : null}

            {/* Wat Logistiek niet kon toekennen, blijft zichtbaar (E7): apart van
                wat je wel krijgt, doorstreept, met de reden erbij. Zomaar
                verdwijnen liet je met een lijst waarin iets ontbrak zonder dat
                ergens stond wat, of waarom. */}
            {rejectedLines.length > 0 ? (
              <Group labelledBy="lijst-geweigerd">
                <GroupTitle id="lijst-geweigerd" title={en ? 'Not granted' : 'Niet toegekend'} />
                <Panel>
                  {rejectedLines.map((line) => (
                    <Row
                      key={line.id}
                      dim
                      title={<span lang={itemLang}>{struck(`${line.quantity}× ${line.itemName}`)}</span>}
                      meta={refusedReason(line.adminNote)}
                    />
                  ))}
                </Panel>
              </Group>
            ) : null}

            {/* Flesserke wordt per lijn beslist (M26), maar het lid ziet dat pas
                na het bevestigen: tot dan staat hier wat het vroeg. Daarna wat
                toegekend is, met "deels: 4 van 6", en wat niet toegekend is
                apart, zoals bij materiaal (E7). */}
            {flesserkeView.granted.length > 0 ? (
              <Group labelledBy="lijst-flesserke">
                <GroupTitle id="lijst-flesserke" title="Flesserke" />
                <Panel>
                  {flesserkeView.granted.map((line) => (
                    <Row
                      key={line.id}
                      title={<span lang={itemLang}>{`${line.shown}× ${line.itemName}`}</span>}
                      tags={flesserkeView.decided ? <LineGrantBadge line={line} locale={locale} /> : null}
                      meta={flesserkeView.decided ? lineNotes({ adminNote: line.adminNote }) : null}
                    />
                  ))}
                </Panel>
              </Group>
            ) : null}
            {flesserkeView.refused.length > 0 ? (
              <Group labelledBy="lijst-flesserke-geweigerd">
                {/* Bij een afgewezen aanvraag staat de reden bij de aanvraag; de
                    lijnen blijven leesbaar, zodat je weet waarover het ging. */}
                <GroupTitle
                  id="lijst-flesserke-geweigerd"
                  title={
                    reservation.status === 'REJECTED'
                      ? 'Flesserke'
                      : en ? 'Flesserke not granted' : 'Flesserke niet toegekend'
                  }
                />
                <Panel>
                  {flesserkeView.refused.map((line) => (
                    <Row
                      key={line.id}
                      dim
                      title={<span lang={itemLang}>{struck(`${line.shown}× ${line.itemName}`)}</span>}
                      meta={reservation.status === 'REJECTED' ? null : refusedReason(line.adminNote)}
                    />
                  ))}
                </Panel>
              </Group>
            ) : null}

            {/* Het depot van de provincie (D14), onder een eigen kop: wat Logistiek
                bij de provincie bestelt, ligt niet in onze loods tot het opgehaald
                is. Geen prijzen. */}
            {isDepot ? (
              <Group labelledBy="lijst-depot">
                <GroupTitle id="lijst-depot" title={en ? 'From the depot (province)' : 'Uit het depot (provincie)'} />
                <Quiet>
                  {en
                    ? 'Logistics orders this from the province lending service and fetches it; you collect it at the warehouse on your pickup day.'
                    : 'Logistiek bestelt dit bij de uitleendienst van de provincie en haalt het op; jij haalt het af in de loods op je afhaaldag.'}
                </Quiet>
                <Panel>
                  {reservation.depotLines.map((line) => (
                    <Row
                      key={line.id}
                      dim={line.lineStatus === 'REJECTED'}
                      title={
                        <span lang={itemLang}>
                          {line.lineStatus === 'REJECTED'
                            ? struck(`${line.quantity}× ${line.itemName}`)
                            : `${line.quantity}× ${line.itemName}`}
                        </span>
                      }
                      // "Niet toegekend" staat al in de kolom ernaast.
                      tags={line.lineStatus === 'REJECTED' ? null : <LineGrantBadge line={line} locale={locale} />}
                      meta={lineNotes(line)}
                      side={<DepotLineStatus state={depotLineState(line)} locale={locale} />}
                      actions={
                        <IconAnchor
                          icon="external"
                          size="small"
                          href={line.provincieItem.itemUrl}
                          target="_blank"
                          rel="noreferrer"
                          label={en ? 'View at the province' : 'Bekijk bij de provincie'}
                          srLabel={
                            en
                              ? `View at the province: ${line.itemName} (opens in a new tab)`
                              : `Bekijk bij de provincie: ${line.itemName} (opent in een nieuw tabblad)`
                          }
                        />
                      }
                    />
                  ))}
                </Panel>
              </Group>
            ) : null}
          </div>

          <div className="grid min-w-0 gap-[22px]">
            {hasCollectGo ? (
              <Section>
                <div className="grid gap-4">
                  <CollectGoOrderLines
                    as="h2"
                    orderNumber={reservation.collectGoOrderNumber}
                    orders={collectGoOrders}
                    locale={locale}
                  />
                  {/* M29: wie de aanvraag niet (meer) via het formulier bewerkt, geeft
                      het Collect&Go-nummer hier door, ook na het afhalen. */}
                  {collectGoField ? (
                    <RequestCollectGoNumber
                      as="h2"
                      reservationId={reservation.id}
                      current={reservation.collectGoOrderNumber}
                      linked={collectGoOrders.length > 0}
                      locale={locale}
                    />
                  ) : null}
                </div>
              </Section>
            ) : null}
            <Section>
              <ReservationNotes
                as="h2"
                reservationId={reservation.id}
                notes={notes.map(({ createdAtDate: _createdAt, ...note }) => note)}
                items={noteItemOptions(reservation)}
                team={false}
                owner={reservation.owner}
                locale={locale}
              />
            </Section>
          </div>
        </div>

        {/* Aanpassen en annuleren naast elkaar. Klapt het formulier open, dan
            neemt het de volle breedte (het is dan een blok en geen knop). */}
        {editable || cancellable ? (
          <div className="grid gap-3">
            {/* Zeggen wat bewerken kost, vóór de klik (M2): wie na de
                goedkeuring nog een tafel bijzet, verandert wat het team
                beloofd heeft, en dat moet opnieuw langs de voorraadcheck. */}
            {editable && reservation.status === 'APPROVED' ? (
              <Quiet>
                {en
                  ? `This request is already approved. If you change it, ${team.name.en} has to approve it again.`
                  : `Deze aanvraag is al goedgekeurd. Pas je ze aan, dan moet ${theokot ? 'het Theokot' : 'Logistiek'} ze opnieuw goedkeuren.`}
              </Quiet>
            ) : null}
            <div className="flex flex-wrap items-start gap-3 [&>div]:mb-4 [&>div]:min-w-0 [&>div]:basis-full">
              {editable ? (
                isFlesserke ? (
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
                      returnPart: reservation.returnPart ?? '',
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
                )
              ) : null}
              {cancellable ? (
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
              ) : null}
            </div>
          </div>
        ) : null}
      </Stack>
    </PageShell>
  );
}
