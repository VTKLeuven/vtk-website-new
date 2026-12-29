import type { ReactNode } from 'react';
import { InfoTip } from '@vtk/ui/info-tip';
import { notFound, redirect } from 'next/navigation';
import { prisma } from '@vtk/db';
import {
  markDepositReturnedAction,
  markPaidOfflineAction,
  markPickedUpAction,
  reopenReservationAction,
  undoDepositReturnedAction,
  undoPaidOfflineAction,
  undoPickedUpAction,
  undoReturnedAction,
} from '@/app/actions/beheer';
import { requesterOptions } from '@/app/materiaal/event-values';
import { Group, GroupTitle, Meta, Panel, Row, Stack, Tag, Tile } from '@/components/kit';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { LineGrantBadge } from '@/components/grant-badge';
import { reservationGrant } from '@/lib/line-grant';
import { thumbUrl } from '@/lib/photo-url';
import { BLOCKING_PAYMENT_STATUSES } from '@/app/actions/beheer/shared';
import type { Owner } from '@/lib/owner';
import { requireOwnerManage } from '@/lib/session';
import {
  chargesRequester,
  formatDateOnly,
  formatDateTime,
  formatEuro,
  itemLocation,
  toDateInputValue,
  toDatetimeLocalValue,
  tripWindowFor,
} from '@/lib/uitleen';
import {
  activeGroups,
  adminReservation,
  adminVehicles,
  reservationConflicts,
  selectableEvents,
  getCatalog,
  getLogistiekSettings,
  hasSucceededPayment,
  reservedQuantities,
} from '@/lib/uitleen-server';
import { AdminReservationEditor } from './admin-edit-form';
import { DecisionForms } from './decision-forms';
import { EditingProvider } from './editing-context';
import { ConflictPanel, type ConflictParty } from './conflict-panel';
import { LineDecisions } from './line-decisions';
import { DepotLines } from './depot-lines';
import { brandAndModel } from '@/lib/provincie/parse';
import { depotDaysAhead, depotShortNotice, DEPOT_LEAD_DAYS } from '@/lib/depot';
import { PrepareList } from './prepare-list';
import { DeliveryPanel } from './delivery-panel';
import { SaveTemplateForm } from './save-template-form';
import { ReturnForm } from './return-form';
import {
  RequestExtras,
  RequestFacts,
  RequestHead,
  requesterLabelOf,
  StepCard,
  type UndoStep,
} from './request-parts';
import { noteItemOptions } from '@/lib/reservation-notes';
import { reservationNotesFor } from '@/lib/uitleen-server/opmerkingen';
import { collectGoOrdersForReservation } from '@/lib/collectgo-link';
import {
  beheerRequestHref,
  FLESSERKE_REQUESTS_PATH,
  flesserkeRequestHref,
  isFlesserkeOnly,
  MATERIAL_REQUESTS_PATH,
  THEOKOT_REQUESTS_PATH,
} from '@/lib/request-href';

/**
 * De detailpagina van een materiaalaanvraag, van Logistiek of van het Theokot
 * (`owner`). Dezelfde lijnen, dezelfde beslissing en dezelfde stappen; het
 * Theokot heeft geen depot, geen flesserke, geen levering, geen Logikot en geen
 * sjablonen, en die blokken staan er dan ook niet.
 */
export async function RequestDetail({ id, lijst, owner }: { id: string; lijst?: string; owner: Owner }) {
  const session = await requireOwnerManage(owner);
  const theokot = owner === 'THEOKOT';

  const reservation = await adminReservation(id);
  if (!reservation || reservation.owner !== owner) notFound();
  // Een aanvraag met enkel flesserke heeft een eigen pagina onder Flesserke
  // (M26). Oude links (mails, meldingen, bladwijzers) komen hier nog uit.
  if (isFlesserkeOnly(reservation)) redirect(flesserkeRequestHref(reservation.id));

  // Opmerkingen (M18): het team leest ze allemaal.
  const notes = await reservationNotesFor(reservation.id, { viewer: 'team', userId: session.user.id });
  const noteItems = noteItemOptions(reservation);

  const reserved =
    reservation.status === 'REQUESTED'
      ? await reservedQuantities(prisma, reservation.pickupDate, reservation.returnDate, {
          excludeReservationId: reservation.id,
        })
      : null;

  // Een conflict is enkel nieuws zolang de aanvraag nog beslist moet worden: bij
  // een goedgekeurde aanvraag is de voorraad al voor haar gereserveerd.
  const conflicts =
    reservation.status === 'REQUESTED' ? await reservationConflicts(reservation.id) : [];

  // Een evenement koppelen is werk van Logistiek: het beheer van evenementen is
  // van hen. Het Theokot ziet wel bij welk evenement de aanvraag hoort.
  const events = theokot ? null : await selectableEvents();

  // M10: de bestelling bij Collect&Go die de aanvrager meegaf. Enkel opzoeken
  // wanneer er een nummer is: zonder nummer wordt er niets gekoppeld.
  const collectGoOrders = reservation.collectGoOrderNumber
    ? await collectGoOrdersForReservation(reservation.id)
    : [];

  // Enkel bij een gevraagde levering: de voertuigen zijn er alleen om het
  // ritformulier te vullen, en die query is voor elke andere aanvraag verspild.
  const vehicles = reservation.delivery
    ? (await adminVehicles())
        .filter((vehicle) => vehicle.active)
        .map((vehicle) => ({ id: vehicle.id, name: vehicle.nameNl }))
    : [];

  // De rit voorgevuld met wat de aanvraag al weet: heen op de afhaaldag, terug
  // op de terugbrengdag, in het dagdeel dat het lid koos.
  const outbound = tripWindowFor(reservation.pickupDate, reservation.pickupPart);
  const inbound = tripWindowFor(reservation.returnDate, reservation.returnPart);
  const deliveryInitial = {
    startAt: outbound.startAt,
    endAt: outbound.endAt,
    returnStartAt: inbound.startAt,
    returnEndAt: inbound.endAt,
    purpose: `Levering voor ${reservation.eventName}`,
    eventName: reservation.eventName,
    destination: reservation.eventLocation ?? '',
    contactPhone: reservation.contactPhone ?? '',
    notifyEmail: reservation.notifyEmail ?? '',
    note: reservation.deliveryNote ?? '',
  };

  // Depotlijnen (D14) staan in dezelfde aanvraag als de loods (D15). Het team
  // stuurt ze per lijn bij in hun eigen blok (balie, besteld); het formulier
  // "Aanvraag bewerken" toont ze, maar laat ze staan.
  const isDepot = reservation.depotLines.length > 0;
  // Terug naar de lijst waar je vandaan kwam (M4). Een gemengde aanvraag staat
  // in beide; de lijst van flesserke geeft `?lijst=flesserke` mee.
  const backToFlesserke = lijst === 'flesserke' && reservation.flesserkeLines.length > 0;
  const editable = reservation.status === 'REQUESTED' || reservation.status === 'APPROVED';
  const [editData, lineItems, depotItems] = await Promise.all([
    editable ? Promise.all([getCatalog(owner), activeGroups(), getLogistiekSettings()]) : Promise.resolve(null),
    // Enkel voor het beeld bij een lijn: de foto, of het icoon van de categorie.
    prisma.uitleenItem.findMany({
      where: { id: { in: reservation.lines.map((line) => line.itemId) } },
      select: { id: true, photoKey: true, category: { select: { name: true } } },
    }),
    prisma.provincieItem.findMany({
      where: { id: { in: reservation.depotLines.map((line) => line.provincieItemId) } },
      select: { id: true, categoryName: true, subcategoryName: true },
    }),
  ]);
  const showRentPrices = editData?.[2].showRentPrices ?? false;
  const itemById = new Map(lineItems.map((item) => [item.id, item]));
  const depotItemById = new Map(depotItems.map((item) => [item.id, item]));
  const picture = (itemId: string) => {
    const item = itemById.get(itemId);
    return { photo: item?.photoKey ? thumbUrl(item.photoKey) : null, categoryName: item?.category?.name ?? null };
  };

  // Klaarzetten gebeurt tussen goedkeuring en afhaling. Bij een aanvraag die nog
  // beslist moet worden is er niets om klaar te zetten, en na het terugbrengen is
  // het vinkje geschiedenis.
  const preparable =
    reservation.lines.length > 0 &&
    (reservation.status === 'APPROVED' || reservation.status === 'PICKED_UP');

  // Wat wel en niet toegekend is (M3). Een niet toegekende lijn hoort niet in de
  // klaarzetlijst thuis: ze gaat niet mee.
  const grantedLines = reservation.lines.filter((line) => line.lineStatus !== 'REJECTED');
  const rejectedLines = reservation.lines.filter((line) => line.lineStatus === 'REJECTED');

  // Het aantal per lijn bijsturen (M5) kan zolang de aanvraag open of
  // goedgekeurd is en er nog niets betaald is: het aantal bepaalt de prijs.
  const quantityEditable =
    editable &&
    reservation.paidOfflineAt === null &&
    !reservation.payments.some((payment) => BLOCKING_PAYMENT_STATUSES.includes(payment.status));
  // Volledig, deels of niet toegekend; pas zodra er beslist is.
  const grant =
    reservation.status === 'APPROVED' || reservation.status === 'PICKED_UP' || reservation.status === 'RETURNED'
      ? reservationGrant([...reservation.lines, ...reservation.depotLines])
      : null;

  const paidOnline = hasSucceededPayment(reservation.payments);
  const paid = paidOnline || reservation.paidOfflineAt !== null;
  const charged = chargesRequester(reservation.requesterType);
  const owesMoney = charged && reservation.totalPriceCents > 0;

  const requesterLabel = requesterLabelOf(reservation);

  /**
   * Wat er op dit moment terug kan. Eén stap per keer, in de volgorde van de
   * flow. Een geslaagde online betaling staat er niet bij: die draai je terug
   * bij de betaalprovider, niet hier (zie de acties zelf).
   */
  const undoable: UndoStep[] = [];

  if (reservation.status === 'APPROVED' || reservation.status === 'REJECTED') {
    undoable.push({
      label: reservation.status === 'APPROVED' ? 'Goedkeuring terugdraaien' : 'Afwijzing terugdraaien',
      success: 'De aanvraag staat terug op "aangevraagd".',
      description:
        reservation.status === 'APPROVED'
          ? 'De aanvraag gaat terug naar "aangevraagd". Het materiaal komt weer vrij voor anderen in die periode, en de gekozen betaalwijze vervalt. De aanvraag zelf en haar historiek blijven bestaan.'
          : 'De aanvraag gaat terug naar "aangevraagd" en komt weer in de wachtrij te staan. De reden die je meegaf, blijft als nota bewaard.',
      action: reopenReservationAction.bind(null, reservation.id),
    });
  }
  if (reservation.status === 'PICKED_UP') {
    undoable.push({
      label: 'Afhaling terugdraaien',
      success: 'De afhaling is teruggedraaid.',
      description:
        'De aanvraag gaat terug naar "goedgekeurd", alsof het materiaal nog niet opgehaald is. De voorraad verandert niet: goedgekeurd materiaal staat sowieso apart.',
      action: undoPickedUpAction.bind(null, reservation.id),
    });
  }
  if (reservation.status === 'RETURNED') {
    undoable.push({
      label: 'Terugbrengen terugdraaien',
      success: 'Het terugbrengen is teruggedraaid.',
      description: theokot
        ? 'De aanvraag gaat terug naar "afgehaald": het materiaal staat dan weer als uitgeleend. Is de periode intussen aan iemand anders toegewezen, dan gaat dit niet door.'
        : 'De aanvraag gaat terug naar "afgehaald": het materiaal staat dan weer als uitgeleend. Let op de flesserke: de flessen en blikken die je bij het terugbrengen als verbruikt noteerde, worden weer bij de voorraad opgeteld. Tel dus na of de voorraad nog klopt. Is de periode intussen aan iemand anders toegewezen, dan gaat dit niet door.',
      action: undoReturnedAction.bind(null, reservation.id),
    });
  }
  if (reservation.paidOfflineAt && !paidOnline) {
    undoable.push({
      label: 'Betaling terugdraaien',
      success: 'De aanvraag staat weer als niet betaald.',
      description:
        'De aanvraag staat weer als niet betaald. Dit wist enkel de markering aan de balie; er wordt niets terugbetaald.',
      action: undoPaidOfflineAction.bind(null, reservation.id),
    });
  }
  if (reservation.depositReturnedAt) {
    undoable.push({
      label: 'Waarborg teruggeven terugdraaien',
      success: 'De waarborg staat weer open.',
      description:
        'De waarborg staat weer als niet teruggegeven. Dit wist enkel de markering; er verandert niets aan het geld zelf.',
      action: undoDepositReturnedAction.bind(null, reservation.id),
    });
  }

  /**
   * De partijen in het conflict: deze aanvraag plus elke goedgekeurde aanvraag
   * die hetzelfde item in dezelfde periode vasthoudt. Eén rij per aanvraag, ook
   * wanneer ze op twee items botst; twee keer dezelfde aanvraag met twee
   * schuifformulieren zou twee verschillende antwoorden suggereren.
   */
  const conflictParties: ConflictParty[] = [
    {
      id: reservation.id,
      label: reservation.eventName,
      requester: requesterLabel,
      pickupDate: toDateInputValue(reservation.pickupDate),
      returnDate: toDateInputValue(reservation.returnDate),
      requestedAtLabel: formatDateOnly(reservation.createdAt),
      self: true,
    },
  ];
  for (const conflict of conflicts) {
    for (const clash of conflict.clashes) {
      if (conflictParties.some((party) => party.id === clash.id)) continue;
      conflictParties.push({
        id: clash.id,
        label: clash.eventName,
        requester: clash.requester,
        pickupDate: toDateInputValue(clash.pickupDate),
        returnDate: toDateInputValue(clash.returnDate),
        requestedAtLabel: formatDateOnly(clash.createdAt),
        holding: `houdt ${clash.quantity}× ${conflict.itemName}`,
      });
    }
  }

  /** Wie een betwist artikel vasthoudt, naast de lijn waar het over gaat. */
  const holders = new Map(
    conflicts.map((conflict) => [
      conflict.itemId,
      conflict.clashes.map((clash) => ({ id: clash.id, label: clash.eventName, quantity: clash.quantity })),
    ])
  );

  /** Wat er nu met de aanvraag moet gebeuren: één kaart, met één volle knop. */
  let nextStep: ReactNode = null;
  if (reservation.status === 'REQUESTED') {
    nextStep = (
      <DecisionForms reservationId={reservation.id} totalCents={reservation.totalPriceCents} charged={charged} />
    );
  } else if (reservation.status === 'APPROVED') {
    nextStep = (
      <StepCard
        title="Afhaling"
        note={
          owesMoney && !paid
            ? `Nog niet betaald${reservation.paymentMode === 'OFFLINE' ? '; reken af bij afhaling.' : ' (online).'}`
            : undefined
        }
      >
        {owesMoney && !paid ? (
          <ConfirmActionButton
            label="Markeer als betaald"
            successMessage="Gemarkeerd als betaald."
            action={markPaidOfflineAction.bind(null, reservation.id)}
            dialogTitle="Betaling registreren?"
            dialogDescription={`Je bevestigt dat ${formatEuro(reservation.totalPriceCents)} betaald is (cash of Payconiq). Dit is niet omkeerbaar in dit scherm.`}
          />
        ) : null}
        <ConfirmActionButton
          label="Markeer als afgehaald"
          successMessage="Gemarkeerd als afgehaald."
          action={markPickedUpAction.bind(null, reservation.id)}
          confirm={false}
          variant="primary"
        />
      </StepCard>
    );
  } else if (reservation.status === 'PICKED_UP') {
    nextStep = (
      <ReturnForm
        reservationId={reservation.id}
        owner={owner}
        noteItems={noteItems}
        flesserkeLines={reservation.flesserkeLines.map((l) => ({
          id: l.id,
          itemName: l.itemName,
          quantity: l.quantity,
        }))}
      />
    );
  } else if (
    charged &&
    reservation.status === 'RETURNED' &&
    reservation.totalDepositCents > 0 &&
    !reservation.depositReturnedAt
  ) {
    nextStep = (
      <StepCard title="Waarborg" note={`${formatEuro(reservation.totalDepositCents)} moet nog terug naar de aanvrager.`}>
        <ConfirmActionButton
          label="Waarborg teruggegeven"
          successMessage="Waarborg gemarkeerd als teruggegeven."
          action={markDepositReturnedAction.bind(null, reservation.id)}
          dialogTitle="Waarborg teruggeven?"
          dialogDescription={`Je bevestigt dat de waarborg van ${formatEuro(reservation.totalDepositCents)} terug bij het lid is.`}
          variant="primary"
        />
      </StepCard>
    );
  }

  return (
    // Het aantal is per lijn of in "Aanvraag bewerken" te wijzigen, nooit op
    // beide plaatsen tegelijk (U7, `editing-context.tsx`).
    <EditingProvider>
      <Stack>
        <RequestHead
          reservation={reservation}
          grant={grant}
          list={
            theokot
              ? { href: THEOKOT_REQUESTS_PATH, label: 'Aanvragen Theokot' }
              : backToFlesserke
                ? { href: FLESSERKE_REQUESTS_PATH, label: 'Flesserke-aanvragen' }
                : { href: MATERIAL_REQUESTS_PATH, label: 'Materiaalaanvragen' }
          }
          printHref={
            reservation.lines.length > 0 || reservation.flesserkeLines.length > 0 || isDepot
              ? `${beheerRequestHref(reservation)}/print`
              : null
          }
          editable={editable}
        />

        {editData ? (
          <AdminReservationEditor
            reservationId={reservation.id}
            owner={owner}
            catalog={editData[0]}
            depotLines={reservation.depotLines.map((line) => ({
              itemId: line.provincieItemId,
              name: line.itemName,
              quantity: line.quantity,
            }))}
            groups={requesterOptions(editData[1], 'nl')}
            showRentPrices={showRentPrices}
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
              },
              pickupDate: toDateInputValue(reservation.pickupDate),
              returnDate: toDateInputValue(reservation.returnDate),
              pickupPart: reservation.pickupPart ?? '',
              returnPart: reservation.returnPart ?? '',
              note: reservation.memberNote ?? '',
              quantities: Object.fromEntries(reservation.lines.map((l) => [l.itemId, l.quantity])),
              lineNotes: Object.fromEntries(
                reservation.lines.flatMap((l) => (l.note ? [[l.itemId, l.note] as const] : []))
              ),
              flesserkeQuantities: Object.fromEntries(
                reservation.flesserkeLines.map((l) => [l.flesserkeItemId, l.quantity])
              ),
            }}
          />
        ) : null}

        {/* Een post of werkgroep betaalt niet (R4): geen bedragen en geen
            betaalstatus, ook niet in het beheer. Anders staat hier een openstaand
            bedrag dat niemand ooit gaat innen. */}
        <RequestFacts
          reservation={reservation}
          events={events}
          money={
            charged
              ? [
                  showRentPrices
                    ? { icon: 'euro', label: 'Huurprijs', value: formatEuro(reservation.totalPriceCents) }
                    : null,
                  {
                    icon: 'euro',
                    label: 'Waarborg',
                    value: formatEuro(reservation.totalDepositCents),
                    note: reservation.depositReturnedAt ? 'Teruggegeven' : undefined,
                  },
                  reservation.paymentMode
                    ? {
                        icon: 'check',
                        label: 'Betaling',
                        value: paid
                          ? paidOnline
                            ? 'Online betaald'
                            : 'Betaald bij afhaling'
                          : reservation.paymentMode === 'ONLINE'
                            ? 'Online, nog niet betaald'
                            : 'Bij afhaling, nog niet betaald',
                      }
                    : null,
                ]
              : undefined
          }
        />

        {/* Zodra er klaargezet kan worden, is de klaarzetlijst hieronder dezelfde
            lijst met vinkjes erbij; ze twee keer tonen leest als twee lijsten.
            Per lijn beslissen en een nota achterlaten (M1, M3). */}
        {reservation.lines.length > 0 && !preparable ? (
          <Group labelledBy="lijnen">
            <GroupTitle id="lijnen" title={isDepot ? 'Uit de loods' : 'Materiaal'} count={reservation.lines.length} />
            <LineDecisions
              owner={owner}
              label={isDepot ? 'Uit de loods' : 'Materiaal'}
              settled={reservation.status === 'RETURNED' || reservation.status === 'CANCELLED'}
              quantityEditable={quantityEditable}
              lines={reservation.lines.map((line) => ({
                id: line.id,
                itemName: line.itemName,
                quantity: line.quantity,
                requestedQuantity: line.requestedQuantity,
                note: line.note,
                adminNote: line.adminNote,
                lineStatus: line.lineStatus,
                inCatalogue: line.item.active,
                available: reserved ? line.item.quantity - (reserved.get(line.itemId) ?? 0) : null,
                holders: holders.get(line.itemId),
                ...picture(line.itemId),
              }))}
            />
          </Group>
        ) : null}

        {conflicts.length > 0 ? (
          <ConflictPanel
            lines={conflicts.map((conflict) => ({
              itemName: conflict.itemName,
              requested: conflict.requested,
              available: conflict.available,
            }))}
            parties={conflictParties}
          />
        ) : null}

        {/* Klaarzetten hoort bij een aanvraag die goedgekeurd is en nog moet
            vertrekken; daarna is de lijst geschiedenis en staat ze hierboven. */}
        {preparable ? (
          <PrepareList
            reservationId={reservation.id}
            lines={grantedLines.map((line) => ({
              id: line.id,
              itemName: line.itemName,
              quantity: line.quantity,
              requestedQuantity: line.requestedQuantity,
              lineStatus: line.lineStatus,
              note: line.note,
              location: itemLocation(line.item),
              preparedLabel: line.preparedAt
                ? `Klaargezet op ${formatDateTime(line.preparedAt)}${
                    line.preparedBy ? ` door ${line.preparedBy.name}` : ''
                  }`
                : null,
            }))}
          />
        ) : null}

        {/* Niet toegekend materiaal blijft staan (E7): apart van wat wél meegaat,
            doorstreept, met de reden erbij en een weg terug. Het uit de lijst
            laten verdwijnen liet de aanvrager achter met een aanvraag waarin iets
            ontbrak zonder dat ergens stond wat, of waarom. */}
        {preparable && rejectedLines.length > 0 ? (
          <Group labelledBy="niet-toegekend">
            <GroupTitle id="niet-toegekend" title="Niet toegekend" count={rejectedLines.length} />
            <LineDecisions
              owner={owner}
              label="Niet toegekend"
              lines={rejectedLines.map((line) => ({
                id: line.id,
                itemName: line.itemName,
                quantity: line.quantity,
                requestedQuantity: line.requestedQuantity,
                note: line.note,
                adminNote: line.adminNote,
                lineStatus: line.lineStatus,
                inCatalogue: line.item.active,
                available: null,
                ...picture(line.itemId),
              }))}
            />
          </Group>
        ) : null}

        {/* Het depot van de provincie (D14), onder een eigen kop. Neemt geen
            voorraad van VTK in; Logistiek bestelt het na het goedkeuren zelf op de
            site van de provincie en zet daarna "Besteld". */}
        {isDepot ? (
          <Group labelledBy="lijnen-depot">
            <GroupTitle
              id="lijnen-depot"
              title={
                <>
                  Uit het depot (provincie)
                  {depotShortNotice(reservation.pickupDate, reservation.createdAt) ? (
                    <Tag tone="danger">
                      Kort dag: {depotDaysAhead(reservation.pickupDate, reservation.createdAt)} dagen op voorhand
                    </Tag>
                  ) : null}
                </>
              }
              info={
                <InfoTip label="Hoe je bij de provincie bestelt">
                  <p>
                    Kies per artikel de balie, keur de aanvraag goed, bestel op de site van de provincie met het account
                    van VTK en vink daarna &quot;Besteld&quot; aan. De post haalt het af in de loods op de afhaaldag.
                  </p>
                  <p>Kort dag: minder dan {DEPOT_LEAD_DAYS / 7} weken op voorhand aangevraagd.</p>
                </InfoTip>
              }
            />
            <DepotLines
              editable={editable}
              approved={reservation.status === 'APPROVED'}
              lines={reservation.depotLines.map((line) => {
                const item = depotItemById.get(line.provincieItemId);
                return {
                  id: line.id,
                  itemName: line.itemName,
                  rentMagicId: line.rentMagicId,
                  model: brandAndModel(line.provincieItem),
                  itemUrl: line.provincieItem.itemUrl,
                  quantity: line.quantity,
                  requestedQuantity: line.requestedQuantity,
                  maxPerCustomer: line.provincieItem.maxPerCustomer,
                  note: line.note,
                  adminNote: line.adminNote,
                  lineStatus: line.lineStatus,
                  warehouse: line.warehouse,
                  warehouses: line.provincieItem.warehouses,
                  orderedAt: line.orderedAt,
                  orderedLabel: line.orderedAt
                    ? `Besteld op ${formatDateTime(line.orderedAt)}${line.orderedBy ? ` door ${line.orderedBy.name}` : ''}`
                    : null,
                  missing: line.provincieItem.missingSince !== null,
                  categoryName: item?.subcategoryName ?? item?.categoryName ?? null,
                };
              })}
            />
          </Group>
        ) : null}

        {/* Flesserke in een oude, gemengde aanvraag. */}
        {reservation.flesserkeLines.length > 0 ? (
          <Group labelledBy="lijnen-flesserke">
            <GroupTitle id="lijnen-flesserke" title="Flesserke" count={reservation.flesserkeLines.length} />
            <Panel>
              {reservation.flesserkeLines.map((line) => (
                <Row
                  key={line.id}
                  lead={<Tile icon="bottle" />}
                  title={`${line.quantity}× ${line.itemName}`}
                  tags={<LineGrantBadge line={line} />}
                  side={
                    line.returnedQuantity != null ? (
                      <Meta>{line.quantity - line.returnedQuantity} verbruikt</Meta>
                    ) : undefined
                  }
                />
              ))}
            </Panel>
          </Group>
        ) : null}

        {nextStep}

        {reservation.delivery ? (
          <DeliveryPanel
            reservationId={reservation.id}
            deliveryNote={reservation.deliveryNote}
            trips={reservation.transports}
            vehicles={vehicles}
            initial={deliveryInitial}
          />
        ) : null}

        <RequestExtras
          reservation={reservation}
          notes={notes}
          noteItems={noteItems}
          collectGoOrders={collectGoOrders}
          undoable={undoable}
        >
          {/* Deze lijst vaker nodig? Dan is ze een sjabloon. Enkel bij materiaal,
              uit de loods of het depot (D15): flesserke is verbruik en verandert
              per keer. */}
          {!theokot && (reservation.lines.length > 0 || isDepot) ? <SaveTemplateForm reservationId={reservation.id} /> : null}
        </RequestExtras>
      </Stack>
    </EditingProvider>
  );
}
