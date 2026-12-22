import type { ReactNode } from 'react';
import { notFound, redirect } from 'next/navigation';
import { prisma } from '@vtk/db';
import {
  markPickedUpAction,
  reopenReservationAction,
  undoPickedUpAction,
  undoReturnedAction,
} from '@/app/actions/beheer';
import { requesterOptions } from '@/app/materiaal/event-values';
import { Stack } from '@/components/kit';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { reservationGrant } from '@/lib/line-grant';
import { holdsStock } from '@/lib/flesserke-decision';
import { expiresWithinMonth } from '@/lib/flesserke-expiry';
import { FLESSERKE_REQUESTS_PATH, isFlesserkeOnly, materialRequestHref } from '@/lib/request-href';
import { requireManage } from '@/lib/session';
import {
  DEFAULT_LAST_MINUTE_DAYS,
  formatContentAmount,
  itemLocation,
  toDateInputValue,
  toDatetimeLocalValue,
  tripWindowFor,
} from '@/lib/uitleen';
import {
  activeGroups,
  adminReservation,
  adminVehicles,
  flesserkeReserved,
  getFlesserkeCatalog,
  getLogistiekSettings,
  selectableEvents,
} from '@/lib/uitleen-server';
import { manageTitle } from '@/lib/page-title';
import { noteItemOptions } from '@/lib/reservation-notes';
import { reservationNotesFor } from '@/lib/uitleen-server/opmerkingen';
import { collectGoOrdersForReservation } from '@/lib/collectgo-link';
import { DeliveryPanel } from '@/app/beheer/aanvragen/[id]/delivery-panel';
import { EditingProvider } from '@/app/beheer/aanvragen/[id]/editing-context';
import {
  RequestExtras,
  RequestFacts,
  RequestHead,
  StepCard,
  type UndoStep,
} from '@/app/beheer/aanvragen/[id]/request-parts';
import { ReturnForm } from '@/app/beheer/aanvragen/[id]/return-form';
import { DecisionBoard, type BoardLine } from './decision-board';
import { TeamEdit } from './team-edit';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return manageTitle(
    'Flesserke-aanvraag',
    async () => (await prisma.uitleenReservation.findUnique({ where: { id }, select: { eventName: true } }))?.eventName
  );
}

/**
 * Eén flesserke-aanvraag in het beheer (M26), los van de pagina van een
 * materiaalaanvraag.
 *
 * Dezelfde opbouw als de pagina van een materiaalaanvraag (`request-parts.tsx`):
 * wat er gevraagd is en voor wanneer, de lijnen, die het team een voor een
 * afvinkt, weigert of bijstelt (elke klik meteen bewaard), en één knop
 * Bevestigen die er de beslissing over de aanvraag van maakt.
 *
 * Een oude gemengde aanvraag (materiaal én flesserke) hoort hier niet: die
 * wordt in haar geheel beslist op de pagina van de materiaalaanvraag.
 */
export default async function BeheerFlesserkeAanvraagPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireManage();
  const { id } = await params;
  const reservation = await adminReservation(id);
  if (!reservation) notFound();
  if (!isFlesserkeOnly(reservation)) redirect(`${materialRequestHref(reservation.id)}?lijst=flesserke`);

  const open = reservation.status === 'REQUESTED';
  const editable = open || reservation.status === 'APPROVED';
  const itemIds = [...new Set(reservation.flesserkeLines.map((line) => line.flesserkeItemId))];

  const [notes, events, items, reserved, collectGoOrders, vehicles, editData] = await Promise.all([
    // Opmerkingen (M18): het team leest ze allemaal.
    reservationNotesFor(reservation.id, { viewer: 'team', userId: session.user.id }),
    selectableEvents(),
    // Wat het team nodig heeft om te beslissen zonder de voorraad te openen:
    // merk, inhoud, plaats in de kast en de eerstvolgende vervaldatum.
    prisma.uitleenFlesserkeItem.findMany({
      where: { id: { in: itemIds } },
      select: {
        id: true,
        brand: true,
        contentAmount: true,
        contentUnit: true,
        colruytUrl: true,
        locationShelf: true,
        locationRack: true,
        category: { select: { name: true } },
        batches: {
          where: { quantity: { gt: 0 }, expiryDate: { not: null } },
          orderBy: { expiryDate: 'asc' },
          take: 1,
          select: { expiryDate: true },
        },
      },
    }),
    // Wat de andere aanvragen vasthouden; enkel nodig zolang er beslist wordt.
    // Hetzelfde getal als de controle bij een hoger aantal
    // (`setFlesserkeLineQuantityAction`).
    open ? flesserkeReserved(prisma, { excludeReservationId: reservation.id }) : Promise.resolve(null),
    reservation.collectGoOrderNumber ? collectGoOrdersForReservation(reservation.id) : Promise.resolve([]),
    reservation.delivery
      ? adminVehicles().then((list) =>
          list.filter((vehicle) => vehicle.active).map((vehicle) => ({ id: vehicle.id, name: vehicle.nameNl }))
        )
      : Promise.resolve([]),
    editable ? Promise.all([getFlesserkeCatalog(), activeGroups(), getLogistiekSettings()]) : Promise.resolve(null),
  ]);
  const noteItems = noteItemOptions(reservation);
  const itemById = new Map(items.map((item) => [item.id, item]));

  const lines: BoardLine[] = reservation.flesserkeLines.map((line) => {
    const item = itemById.get(line.flesserkeItemId);
    const firstExpiry = item?.batches[0]?.expiryDate ?? null;
    return {
      id: line.id,
      itemName: line.itemName,
      detail: [item?.brand, formatContentAmount(item?.contentAmount, item?.contentUnit)].filter(Boolean).join(', '),
      categoryName: item?.category?.name ?? null,
      colruytUrl: item?.colruytUrl ?? null,
      location: item ? itemLocation(item) : null,
      quantity: line.quantity,
      requestedQuantity: line.requestedQuantity,
      lineStatus: line.lineStatus,
      adminNote: line.adminNote,
      returnedQuantity: line.returnedQuantity,
      available: reserved ? line.item.quantity - (reserved.get(line.flesserkeItemId) ?? 0) : null,
      expiry: expiryHint(firstExpiry, reservation.pickupDate),
    };
  });

  /** Een stap terug, net als op de pagina van een materiaalaanvraag. */
  const undoable: UndoStep[] = [];
  if (reservation.status === 'APPROVED' || reservation.status === 'REJECTED') {
    undoable.push({
      label: reservation.status === 'APPROVED' ? 'Goedkeuring terugdraaien' : 'Afwijzing terugdraaien',
      success: 'De aanvraag staat terug op "aangevraagd".',
      description:
        reservation.status === 'APPROVED'
          ? 'De aanvraag gaat terug naar "aangevraagd" en je kan de lijnen opnieuw beslissen. Wat je per lijn afvinkte, weigerde of aanpaste, blijft staan; de geweigerde lijnen blijven vrij voor anderen. De historiek blijft bestaan.'
          : 'De aanvraag gaat terug naar "aangevraagd" en komt weer in de wachtrij. Elke lijn staat weer open en houdt haar flessen opnieuw vast; past dat niet meer in de voorraad, dan blijft ze afgewezen. De reden die je meegaf, blijft als nota bewaard.',
      action: reopenReservationAction.bind(null, reservation.id),
    });
  }
  if (reservation.status === 'PICKED_UP') {
    undoable.push({
      label: 'Afhaling terugdraaien',
      success: 'De afhaling is teruggedraaid.',
      description:
        'De aanvraag gaat terug naar "goedgekeurd", alsof het flesserke nog niet opgehaald is. De voorraad verandert niet: wat toegekend is, staat sowieso apart.',
      action: undoPickedUpAction.bind(null, reservation.id),
    });
  }
  if (reservation.status === 'RETURNED') {
    undoable.push({
      label: 'Terugbrengen terugdraaien',
      success: 'Het terugbrengen is teruggedraaid.',
      description:
        'De aanvraag gaat terug naar "afgehaald". Wat je bij het terugbrengen als verbruikt noteerde, komt weer bij de voorraad; tel dus na of de voorraad nog klopt. De geweigerde lijnen blijven buiten beschouwing.',
      action: undoReturnedAction.bind(null, reservation.id),
    });
  }

  const grant =
    reservation.status === 'APPROVED' || reservation.status === 'PICKED_UP' || reservation.status === 'RETURNED'
      ? reservationGrant(reservation.flesserkeLines)
      : null;

  const outbound = tripWindowFor(reservation.pickupDate, reservation.pickupPart);
  const inbound = tripWindowFor(reservation.returnDate, reservation.returnPart);

  /** Wat er na de beslissing moet gebeuren; ze staat op dezelfde plaats als die beslissing. */
  let nextStep: ReactNode = null;
  if (reservation.status === 'APPROVED') {
    nextStep = (
      <StepCard title="Afhaling">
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
    // Terugbrengen: enkel de lijnen die meegingen.
    nextStep = (
      <ReturnForm
        reservationId={reservation.id}
        noteItems={noteItems}
        flesserkeLines={reservation.flesserkeLines.filter(holdsStock).map((line) => ({
          id: line.id,
          itemName: line.itemName,
          quantity: line.quantity,
        }))}
      />
    );
  }

  return (
    <EditingProvider>
      <Stack>
        <RequestHead
          reservation={reservation}
          grant={grant}
          list={{ href: FLESSERKE_REQUESTS_PATH, label: 'Flesserke-aanvragen' }}
          printHref={`${FLESSERKE_REQUESTS_PATH}/${reservation.id}/print`}
          editable={editable}
        />

        {editData ? (
          <TeamEdit
            reservationId={reservation.id}
            catalog={editData[0]}
            groups={requesterOptions(editData[1], 'nl')}
            lastMinuteDays={editData[2]?.lastMinuteDays ?? DEFAULT_LAST_MINUTE_DAYS}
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
              note: reservation.memberNote ?? '',
              // Wat toegekend is: het team stelt hier zijn eigen aantallen bij.
              // Wat het lid vroeg en de beslissing per lijn blijven staan
              // (`carryFlesserkeTeamEdit`).
              quantities: Object.fromEntries(
                reservation.flesserkeLines.map((line) => [line.flesserkeItemId, line.quantity])
              ),
            }}
          />
        ) : null}

        <RequestFacts reservation={reservation} events={events} showTeamNote={!open} />

        <DecisionBoard reservationId={reservation.id} status={reservation.status} lines={lines} />

        {nextStep}

        {reservation.delivery ? (
          <DeliveryPanel
            reservationId={reservation.id}
            deliveryNote={reservation.deliveryNote}
            trips={reservation.transports}
            vehicles={vehicles}
            initial={{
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
            }}
          />
        ) : null}

        <RequestExtras
          reservation={reservation}
          notes={notes}
          noteItems={noteItems}
          collectGoOrders={collectGoOrders}
          undoable={undoable}
        />
      </Stack>
    </EditingProvider>
  );
}

/**
 * Een hint bij een lijn wanneer de eerste lading van dat product vervalt: voor
 * de afhaaldag (dan krijgt het lid iets dat al over datum is), of binnen de
 * maand (dezelfde grens als de voorraad, `expiresWithinMonth`).
 */
function expiryHint(date: Date | null, pickupDate: Date): BoardLine['expiry'] {
  if (!date) return null;
  const day = SHORT_DATE.format(date);
  if (date.getTime() < pickupDate.getTime()) return { tone: 'danger', label: `Vervalt ${day}, voor de afhaling` };
  if (expiresWithinMonth(date)) return { tone: 'warn', label: `Vervalt ${day}` };
  return null;
}

/** "3 jan. 2027": kort genoeg voor een hint onder de productnaam. */
const SHORT_DATE = new Intl.DateTimeFormat('nl-BE', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
