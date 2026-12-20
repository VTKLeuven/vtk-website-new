import Link from '@vtk/ui/link';
import { notFound, redirect } from 'next/navigation';
import { prisma } from '@vtk/db';
import {
  markPickedUpAction,
  reopenReservationAction,
  undoPickedUpAction,
  undoReturnedAction,
} from '@/app/actions/beheer';
import type { ActionResult } from '@/app/actions/uitleen';
import { requesterOptions } from '@/app/materiaal/event-values';
import { AuditTimeline } from '@/components/audit-timeline';
import { EventLink } from '@/components/event-link';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { ReservationStatusBadge } from '@/components/status-badge';
import { GrantBadge } from '@/components/grant-badge';
import { LogisticsIcon } from '@/components/logistics-icon';
import { reservationGrant } from '@/lib/line-grant';
import { holdsStock } from '@/lib/flesserke-decision';
import { expiresWithinMonth } from '@/lib/flesserke-expiry';
import { FLESSERKE_REQUESTS_PATH, isFlesserkeOnly, materialRequestHref } from '@/lib/request-href';
import { requireManage } from '@/lib/session';
import {
  DEFAULT_LAST_MINUTE_DAYS,
  eventOptions,
  formatContentAmount,
  formatDateTime,
  formatDateWithPart,
  itemLocation,
  REQUESTER_TYPE_LABELS,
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
import { ReservationNotes } from '@/components/reservation-notes';
import { noteItemOptions } from '@/lib/reservation-notes';
import { reservationNotesFor } from '@/lib/uitleen-server/opmerkingen';
import { CollectGoOrderLines } from '@/components/collectgo-order-lines';
import { collectGoOrdersForReservation } from '@/lib/collectgo-link';
import { DeliveryPanel } from '@/app/beheer/aanvragen/[id]/delivery-panel';
import { ReturnForm } from '@/app/beheer/aanvragen/[id]/return-form';
import { DecisionBoard, type BoardLine } from './decision-board';
import { EditLockProvider } from './edit-lock';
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
 * Eén kolom over de volledige breedte, zonder panelen ernaast: bovenaan wat er
 * gevraagd is en voor wanneer, daaronder de lijnen, die het team een voor een
 * afvinkt, weigert of bijstelt (elke klik meteen bewaard), en één knop
 * Bevestigen die er de beslissing over de aanvraag van maakt. Opmerkingen,
 * levering en historiek staan onder de lijnen.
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

  const requesterLabel =
    reservation.requesterType === 'INTERN'
      ? (reservation.group?.nameNl ?? REQUESTER_TYPE_LABELS.INTERN)
      : (reservation.requesterName ?? REQUESTER_TYPE_LABELS[reservation.requesterType]);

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
  const undoable: Array<{ label: string; success: string; description: string; action: () => Promise<ActionResult> }> =
    [];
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

  // De tweede kolom onder de lijnen: levering, rechtzetten en historiek. Is er
  // niets van, dan krijgen de opmerkingen de volle breedte.
  const hasSide = reservation.delivery || undoable.length > 0 || reservation.auditLogs.length > 0 || notes.length > 0;

  const grant =
    reservation.status === 'APPROVED' || reservation.status === 'PICKED_UP' || reservation.status === 'RETURNED'
      ? reservationGrant(reservation.flesserkeLines)
      : null;

  const outbound = tripWindowFor(reservation.pickupDate, reservation.pickupPart);
  const inbound = tripWindowFor(reservation.returnDate, reservation.returnPart);

  const facts: Array<{ label: string; value: string }> = [
    { label: 'Namens', value: `${requesterLabel} (${REQUESTER_TYPE_LABELS[reservation.requesterType]})` },
    { label: 'Afhalen', value: formatDateWithPart(reservation.pickupDate, reservation.pickupPart) },
    { label: 'Terugbrengen', value: formatDateWithPart(reservation.returnDate, reservation.returnPart) },
    ...(reservation.eventStart ? [{ label: 'Startuur', value: formatDateTime(reservation.eventStart) }] : []),
    ...(reservation.eventLocation ? [{ label: 'Locatie', value: reservation.eventLocation }] : []),
    ...(reservation.expectedAttendance != null
      ? [{ label: 'Opkomst', value: String(reservation.expectedAttendance) }]
      : []),
    ...(reservation.contactName || reservation.contactPhone
      ? [{ label: 'Contact', value: [reservation.contactName, reservation.contactPhone].filter(Boolean).join(', ') }]
      : []),
    ...(reservation.delivery ? [{ label: 'Levering', value: reservation.deliveryNote || 'Ja' }] : []),
    { label: 'Ingediend', value: formatDateTime(reservation.createdAt) },
  ];

  return (
    <EditLockProvider>
      <div className="grid gap-5">
        {/* Terug naar de lijst, en naar het evenement wie via daar kwam (N2). */}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-vtk-muted">
          <Link href={FLESSERKE_REQUESTS_PATH} className="hover:underline">
            ← Flesserke-aanvragen
          </Link>
          {reservation.event ? (
            <Link href={`/beheer/evenementen#${reservation.event.id}`} className="hover:underline">
              ← {reservation.event.name}
            </Link>
          ) : null}
        </p>

        {/* De kop: wat, voor wie en wanneer. De gegevens staan als labels met
            een vaste kolom, zodat het oog van label naar waarde springt zonder
            een rij puntjes te volgen. */}
        <section
          aria-labelledby="aanvraag-titel"
          className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-5 md:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <span
                aria-hidden="true"
                className="mt-0.5 grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-vtk-paper-2 text-vtk-navy"
              >
                <LogisticsIcon name="bottle" className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-vtk-muted">Flesserke-aanvraag</p>
                <h2 id="aanvraag-titel" className="text-xl font-semibold tracking-tight text-vtk-ink md:text-2xl">
                  {reservation.eventName}
                </h2>
                <p className="mt-0.5 text-sm text-vtk-muted">
                  {reservation.user.name}, {reservation.user.email}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ReservationStatusBadge status={reservation.status} />
              <GrantBadge grant={grant} />
              <Link
                href={`${FLESSERKE_REQUESTS_PATH}/${reservation.id}/print`}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-vtk-navy/15 px-3.5 py-1.5 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/40"
              >
                Printblad
              </Link>
              {/* Het blad om aan te tikken, met Klaar en Mee per lijn (Logikot, M28). */}
              {reservation.status === 'APPROVED' || reservation.status === 'PICKED_UP' ? (
                <Link
                  href={`/beheer/logikot/${reservation.id}`}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-vtk-navy/15 px-3.5 py-1.5 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/40"
                >
                  Digitale lijst
                </Link>
              ) : null}
            </div>
          </div>

          <dl className="mt-5 grid gap-x-8 gap-y-2.5 border-t border-vtk-navy/10 pt-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
            {facts.map((fact) => (
              <div key={fact.label} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3">
                <dt className="text-vtk-muted">{fact.label}</dt>
                <dd className="min-w-0 font-medium text-vtk-ink">{fact.value}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-4">
            <EventLink
              target={{ kind: 'reservation', id: reservation.id }}
              events={eventOptions(events)}
              current={reservation.event}
            />
          </div>
        </section>

        <DecisionBoard
          reservationId={reservation.id}
          status={reservation.status}
          lines={lines}
          teamNote={reservation.adminNote}
          memberNote={reservation.memberNote}
          approvedActions={
            reservation.status === 'APPROVED' ? (
              <ConfirmActionButton
                label="Markeer als afgehaald"
                successMessage="Gemarkeerd als afgehaald."
                action={markPickedUpAction.bind(null, reservation.id)}
                confirm={false}
                variant="primary"
              />
            ) : null
          }
          editor={
            editData ? (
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
                  // Wat toegekend is: het team stelt hier zijn eigen aantallen
                  // bij. Wat het lid vroeg en de beslissing per lijn blijven
                  // staan (`carryFlesserkeTeamEdit`).
                  quantities: Object.fromEntries(
                    reservation.flesserkeLines.map((line) => [line.flesserkeItemId, line.quantity])
                  ),
                }}
              />
            ) : null
          }
        />

        {/* Terugbrengen: enkel de lijnen die meegingen. */}
        {reservation.status === 'PICKED_UP' ? (
          <ReturnForm
            reservationId={reservation.id}
            noteItems={noteItems}
            flesserkeLines={reservation.flesserkeLines.filter(holdsStock).map((line) => ({
              id: line.id,
              itemName: line.itemName,
              quantity: line.quantity,
            }))}
          />
        ) : null}

        {/* Wat er naast de lijnen te weten valt, onder de lijnen en niet ernaast:
            zo krijgen de lijnen de volle breedte. Op een breed scherm twee
            kolommen. */}
        <div className={`grid items-start gap-5 ${hasSide ? 'xl:grid-cols-2' : ''}`}>
          {/* `ReservationNotes` draagt zelf de kop "Opmerkingen". */}
          <section className="grid gap-4 rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-5">
            <ReservationNotes
              reservationId={reservation.id}
              notes={notes.map(({ createdAtDate: _createdAt, ...note }) => note)}
              items={noteItems}
              team
            />
            <CollectGoOrderLines
              orderNumber={reservation.collectGoOrderNumber}
              orders={collectGoOrders}
              locale="nl"
              team={{ reservationId: reservation.id, eventId: reservation.eventId, pickupDate: reservation.pickupDate }}
            />
          </section>

          {hasSide ? (
            <div className="grid gap-5">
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

              {/* Eén stap terug: de uitzondering, niet de gewone weg. */}
              {undoable.length > 0 ? (
                <section
                  aria-labelledby="rechtzetten-titel"
                  className="rounded-[18px] border border-dashed border-vtk-navy/25 p-5"
                >
                  <h3 id="rechtzetten-titel" className="text-sm font-semibold text-vtk-ink">
                    Rechtzetten
                  </h3>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {undoable.map((undo) => (
                      <ConfirmActionButton
                        key={undo.label}
                        label={undo.label}
                        successMessage={undo.success}
                        action={undo.action}
                        dialogTitle={`${undo.label}?`}
                        dialogDescription={undo.description}
                      />
                    ))}
                  </div>
                </section>
              ) : null}

              <AuditTimeline
                entries={reservation.auditLogs}
                notes={notes.map((note) => ({
                  id: note.id,
                  createdAt: note.createdAtDate,
                  text: note.text,
                  itemName: note.itemName,
                  authorName: note.authorName,
                  visibility: note.visibility,
                }))}
              />
            </div>
          ) : null}
        </div>
      </div>
    </EditLockProvider>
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
