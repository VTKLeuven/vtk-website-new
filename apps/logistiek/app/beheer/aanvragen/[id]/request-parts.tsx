import type { ReactNode } from 'react';
import type { ActionResult } from '@/app/actions/uitleen';
import { AuditTimeline } from '@/components/audit-timeline';
import { CollectGoOrderLines } from '@/components/collectgo-order-lines';
import { EventLink } from '@/components/event-link';
import { GrantBadge } from '@/components/grant-badge';
import {
  AdminHead,
  BackLink,
  Facts,
  FoldGroup,
  IconLink,
  People,
  Person,
  Section,
} from '@/components/kit';
import { LinkedText } from '@/components/linked-text';
import { ReservationNotes } from '@/components/reservation-notes';
import { ReservationStatusBadge } from '@/components/status-badge';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import type { reservationGrant } from '@/lib/line-grant';
import type { collectGoOrdersForReservation } from '@/lib/collectgo-link';
import type { noteItemOptions } from '@/lib/reservation-notes';
import {
  eventOptions,
  formatDateTime,
  formatDateWithPart,
  REQUESTER_TYPE_LABELS,
} from '@/lib/uitleen';
import type { adminReservation, selectableEvents } from '@/lib/uitleen-server';
import type { reservationNotesFor } from '@/lib/uitleen-server/opmerkingen';
import { EditRequestButton } from './editing-context';

/**
 * Wat een materiaalaanvraag en een flesserke-aanvraag delen: de kop, de
 * gegevens, en alles onder de beslissing. Beide pagina's bouwen hierop, zodat ze
 * als hetzelfde scherm lezen; enkel de lijnen en de beslissing verschillen.
 */
export type AdminReservation = NonNullable<Awaited<ReturnType<typeof adminReservation>>>;
type Notes = Awaited<ReturnType<typeof reservationNotesFor>>;

export function requesterLabelOf(reservation: AdminReservation): string {
  return reservation.requesterType === 'INTERN'
    ? (reservation.group?.nameNl ?? REQUESTER_TYPE_LABELS.INTERN)
    : (reservation.requesterName ?? REQUESTER_TYPE_LABELS[reservation.requesterType]);
}

export function RequestHead({
  reservation,
  grant,
  list,
  printHref,
  editable,
}: {
  reservation: AdminReservation;
  grant: ReturnType<typeof reservationGrant>;
  /** De lijst waar je vandaan kwam (M4). */
  list: { href: string; label: string };
  printHref: string | null;
  editable: boolean;
}) {
  return (
    <AdminHead
      id="aanvraag-titel"
      // N2: wie hier via een evenement belandde, wil terug naar dat evenement en
      // niet naar de volledige lijst. Beide staan er.
      back={
        <span className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <BackLink href={list.href}>{list.label}</BackLink>
          {reservation.event && reservation.owner === 'LOGISTIEK' ? (
            <BackLink href={`/beheer/evenementen#${reservation.event.id}`}>
              {/* Meestal heet de aanvraag zoals het evenement; dan staat de naam al in de titel. */}
              {reservation.event.name === reservation.eventName ? 'Evenement' : reservation.event.name}
            </BackLink>
          ) : null}
        </span>
      }
      title={reservation.eventName}
      note={`Ingediend ${formatDateTime(reservation.createdAt)}`}
      tags={
        <>
          <ReservationStatusBadge status={reservation.status} />
          <GrantBadge grant={grant} />
        </>
      }
      actions={
        <>
          {/* Het blad om aan te tikken, met Klaar en Mee per lijn (Logikot, M28). */}
          {reservation.owner === 'LOGISTIEK' &&
          (reservation.status === 'APPROVED' || reservation.status === 'PICKED_UP') ? (
            <IconLink icon="checklist" href={`/beheer/logikot/${reservation.id}`} label="Digitale lijst" />
          ) : null}
          {printHref ? <IconLink icon="print" href={printHref} label="Printblad" /> : null}
          {editable ? <EditRequestButton /> : null}
        </>
      }
    />
  );
}

export function RequestFacts({
  reservation,
  events,
  money,
  showTeamNote = true,
}: {
  reservation: AdminReservation;
  /** De evenementen om aan te koppelen; `null` voor wie niets kan koppelen (het Theokot). */
  events: Awaited<ReturnType<typeof selectableEvents>> | null;
  /** Huurprijs, waarborg en betaling; enkel bij wie betaalt (R4). */
  money?: Parameters<typeof Facts>[0]['items'];
  showTeamNote?: boolean;
}) {
  const requester = requesterLabelOf(reservation);
  const type = REQUESTER_TYPE_LABELS[reservation.requesterType];
  const notes = [
    reservation.memberNote ? { label: 'Nota van het lid', text: reservation.memberNote } : null,
    showTeamNote && reservation.adminNote ? { label: 'Nota van het team', text: reservation.adminNote } : null,
  ].filter((note) => note !== null);

  return (
    <Section>
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(250px,300px)]">
        <Facts
          items={[
            {
              icon: 'reservation',
              label: 'Afhalen',
              value: formatDateWithPart(reservation.pickupDate, reservation.pickupPart),
            },
            {
              icon: 'undo',
              label: 'Terugbrengen',
              value: formatDateWithPart(reservation.returnDate, reservation.returnPart),
            },
            { icon: 'person', label: 'Namens', value: requester, note: type === requester ? undefined : type },
            !events && reservation.event && reservation.event.name !== reservation.eventName
              ? { icon: 'event', label: 'Evenement', value: reservation.event.name }
              : null,
            reservation.eventLocation ? { icon: 'pin', label: 'Locatie', value: reservation.eventLocation } : null,
            reservation.eventStart
              ? { icon: 'clock', label: 'Startuur', value: formatDateTime(reservation.eventStart) }
              : null,
            reservation.expectedAttendance != null
              ? { icon: 'people', label: 'Verwachte opkomst', value: reservation.expectedAttendance }
              : null,
            reservation.delivery
              ? {
                  icon: 'van',
                  label: 'Levering',
                  value: (
                    <a href="#levering" className="underline underline-offset-4">
                      {reservation.transports.length > 0 ? 'Rit aangemaakt' : 'Gevraagd, nog geen rit'}
                    </a>
                  ),
                }
              : null,
            ...(money ?? []),
          ]}
        />
        <div className="grid content-start gap-5 border-t border-vtk-navy/10 pt-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
          <People>
            <Person name={reservation.user.name} role="Aanvrager" email={reservation.user.email} />
            {reservation.contactName || reservation.contactPhone ? (
              <Person
                name={reservation.contactName ?? reservation.contactPhone ?? ''}
                role={
                  reservation.contactName && reservation.contactPhone
                    ? `Contact, ${reservation.contactPhone}`
                    : 'Contact'
                }
                phone={reservation.contactPhone}
              />
            ) : null}
          </People>
          {events ? (
            <EventLink
              target={{ kind: 'reservation', id: reservation.id }}
              events={eventOptions(events)}
              current={reservation.event}
            />
          ) : null}
        </div>
      </div>
      {notes.length > 0 ? (
        <div className="mt-5 grid gap-3 border-t border-vtk-navy/10 pt-4 text-sm leading-6">
          {notes.map((note) => (
            <p key={note.label} className="max-w-[80ch] whitespace-pre-line text-vtk-ink">
              <span className="font-semibold">{note.label}:</span> <LinkedText text={note.text} />
            </p>
          ))}
        </div>
      ) : null}
    </Section>
  );
}

/** Wat er nu moet gebeuren: één regel, met de volle knop rechts. */
export function StepCard({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="kit-card">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <h2 className="kit-card-title">{title}</h2>
          {note ? <p className="kit-card-note">{note}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">{children}</div>
      </div>
    </section>
  );
}

/** Eén stap terug in de flow; zie de pagina's voor wat er wanneer terug kan. */
export type UndoStep = {
  label: string;
  success: string;
  description: string;
  action: () => Promise<ActionResult>;
};

/** Onder de beslissing: opmerkingen, Collect&Go, en dichtgeklapt wat je zelden nodig hebt. */
export function RequestExtras({
  reservation,
  notes,
  noteItems,
  collectGoOrders,
  undoable,
  children,
}: {
  reservation: AdminReservation;
  notes: Notes;
  noteItems: ReturnType<typeof noteItemOptions>;
  collectGoOrders: Awaited<ReturnType<typeof collectGoOrdersForReservation>>;
  undoable: UndoStep[];
  /** Wat enkel bij materiaal hoort: bewaren als sjabloon. */
  children?: ReactNode;
}) {
  const hasCollectGo = Boolean(reservation.collectGoOrderNumber) || collectGoOrders.length > 0;
  return (
    <>
      <div className={`grid items-start gap-[22px] ${hasCollectGo ? 'lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)]' : ''}`}>
        <Section>
          <ReservationNotes
            as="h2"
            reservationId={reservation.id}
            notes={notes.map(({ createdAtDate: _createdAt, ...note }) => note)}
            items={noteItems}
            owner={reservation.owner}
            team
          />
        </Section>
        {/* Wat de post zelf bij Collect&Go bestelde, is geen voorraad van
            Logistiek (M10). Zonder ordernummer staat hier niets. */}
        {hasCollectGo ? (
          <Section>
            <CollectGoOrderLines
              as="h2"
              orderNumber={reservation.collectGoOrderNumber}
              orders={collectGoOrders}
              locale="nl"
              team={{ reservationId: reservation.id, eventId: reservation.eventId, pickupDate: reservation.pickupDate }}
            />
          </Section>
        ) : null}
      </div>

      {children}

      <div className="grid gap-3">
        {/* Eén stap terug: de uitzondering, niet de gewone weg door de flow. */}
        {undoable.length > 0 ? (
          <FoldGroup title="Rechtzetten" count={undoable.length}>
            <div className="flex flex-wrap gap-2.5">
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
          </FoldGroup>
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
    </>
  );
}
