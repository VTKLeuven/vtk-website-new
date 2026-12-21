import Link from '@vtk/ui/link';
import { notFound } from 'next/navigation';
import { requireManage } from '@/lib/session';
import {
  formatDateWithPart,
  formatEventMoment,
  itemLocation,
  tripHoursLabel,
} from '@/lib/uitleen';
import { adminEvent } from '@/lib/uitleen-server';
import { lineNotes, sheetLineChecks } from '@/lib/material-list';
import { factRows, printedAtLabel, SHEET_LANDSCAPE_CONTENT_MM, SHEET_MM } from '@/lib/material-list-layout';
import { PrintButton } from '../../../aanvragen/print-button';
import { SheetFacts, SheetFooter, SheetMasthead, SheetTable } from '../../../aanvragen/print-parts';
import { manageTitle } from '@/lib/page-title';
import { prisma } from '@vtk/db';
import { holdsStock } from '@/lib/flesserke-decision';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return manageTitle('Afdruk van een evenement', async () => {
    const event = await prisma.uitleenEvent.findUnique({ where: { id }, select: { name: true } });
    return event ? `Afdruk: ${event.name}` : null;
  });
}

/**
 * Eén blad met alles wat er voor dit evenement moet zijn (E4).
 *
 * De bestaande klaarzetlijst is per aanvraag; die volstaat aan het rek, maar wie
 * de dag zelf vertrekt, heeft drie of vier van die blaadjes en geen overzicht.
 * Dit blad zet het logi-materiaal, het materiaal van elders, de flesserke, de
 * boodschappen en de ritten onder elkaar, met per regel een kolom Notities en
 * rechts de vakjes Klaar, Mee en Terug (M16, `print-checks.tsx`). Dezelfde
 * bouwstenen en dezelfde kolomvolgorde als de klaarzetlijst (M27,
 * `print-parts.tsx`).
 *
 * Liggend A4: de kolommen (aantal, item, plaats, afhalen, nota, vakjes) passen
 * staand niet zonder de nota af te knippen, en die nota is precies waarvoor het
 * blad bestaat.
 */
/** De kolom Notities op het liggende blad: er is plaats, en die nota is waarvoor het blad bestaat. */
const EVENT_NOTES_MM = 80;

export default async function EvenementPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireManage();
  const { id } = await params;
  const event = await adminEvent(id);
  if (!event) notFound();

  // Een afgewezen of geannuleerde aanvraag gaat niet mee, net zoals in de
  // ladingsinschatting (`eventLoad`).
  const reservations = event.reservations.filter(
    (reservation) => reservation.status !== 'REJECTED' && reservation.status !== 'CANCELLED'
  );

  // Niet toegekend materiaal (M3) gaat die dag niet mee en hoort dus niet op het
  // blad; op het scherm bij de aanvraag staat het wel, met de reden erbij.
  // Klaar en Mee staan al aangevinkt zoals in Logikot (`sheetLineChecks`).
  const materialLines = reservations
    .flatMap((reservation) =>
      reservation.lines
        .filter((line) => line.lineStatus !== 'REJECTED')
        .map((line) => ({
          ...line,
          ...sheetLineChecks(line, reservation.status),
          requester: reservation.user.name,
          pickup: formatDateWithPart(reservation.pickupDate, reservation.pickupPart),
        }))
    )
    .sort((a, b) => a.itemName.localeCompare(b.itemName, 'nl'));

  const depotLines = reservations
    .flatMap((reservation) =>
      reservation.depotLines
        .filter((line) => line.lineStatus !== 'REJECTED')
        .map((line) => ({
          ...line,
          ...sheetLineChecks(line, reservation.status),
          requester: reservation.user.name,
          pickup: formatDateWithPart(reservation.pickupDate, reservation.pickupPart),
        }))
    )
    .sort((a, b) => a.itemName.localeCompare(b.itemName, 'nl'));

  const drinkLines = reservations
    .flatMap((reservation) =>
      // Wat meegaat (M26): een geweigerde lijn hoort niet op het blad.
      reservation.flesserkeLines
        .filter(holdsStock)
        .map((line) => ({ ...line, ...sheetLineChecks(line, reservation.status), requester: reservation.user.name }))
    )
    .sort((a, b) => a.itemName.localeCompare(b.itemName, 'nl'));

  const groceries = event.groceryOrders.flatMap((order) =>
    order.lines.map((line) => ({ ...line, reservationNumber: order.reservationNumber }))
  );

  const facts = factRows(
    [
      { label: 'Wanneer', value: formatEventMoment(event) ?? 'niet ingevuld' },
      { label: 'Locatie', value: event.location || 'niet ingevuld' },
      ...(event.expectedAttendance !== null
        ? [{ label: 'Verwacht', value: `${event.expectedAttendance} personen` }]
        : []),
    ],
    event.note ? [{ label: 'Nota van Logistiek', text: event.note }] : []
  );
  const quantityColumn = { key: 'quantity', label: 'Aantal', width: SHEET_MM.quantity, align: 'right' as const };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/beheer/evenementen" className="text-sm text-vtk-muted hover:underline">
          ← Terug naar de evenementen
        </Link>
        <PrintButton />
      </div>

      <article className="print-sheet print-landscape" aria-label={`Materiaallijst: ${event.name}`}>
        <SheetMasthead kind="Materiaallijst evenement" title={event.name} />
        <SheetFacts rows={facts} />

        {materialLines.length === 0 ? (
          <section className="sheet-section">
            <div className="sheet-section-head">
              <h3>Materiaal van Logistiek</h3>
            </div>
            <p className="sheet-empty">Niets aangevraagd.</p>
          </section>
        ) : (
          <SheetTable
            title="Materiaal van Logistiek"
            checks="all"
            notesWidth={EVENT_NOTES_MM}
            contentWidth={SHEET_LANDSCAPE_CONTENT_MM}
            columns={[
              quantityColumn,
              { key: 'name', label: 'Materiaal' },
              { key: 'location', label: 'Plaats', width: SHEET_MM.detail },
              { key: 'pickup', label: 'Afhalen', width: 52 },
            ]}
            rows={materialLines.map((line) => ({
              id: line.id,
              prepared: line.prepared,
              taken: line.taken,
              notes: lineNotes(line.note, line.adminNote),
              cells: {
                quantity: `${line.quantity}×`,
                name: (
                  <>
                    {line.itemName}
                    <span className="sheet-sub">{line.requester}</span>
                  </>
                ),
                location: itemLocation(line.item) ?? '',
                pickup: line.pickup,
              },
            }))}
          />
        )}

        {depotLines.length > 0 ? (
          <SheetTable
            title="Depot van de provincie"
            checks="all"
            notesWidth={EVENT_NOTES_MM}
            contentWidth={SHEET_LANDSCAPE_CONTENT_MM}
            columns={[
              quantityColumn,
              { key: 'name', label: 'Artikel' },
              { key: 'location', label: 'Plaats', width: SHEET_MM.detail },
              { key: 'pickup', label: 'Afhalen', width: 52 },
            ]}
            rows={depotLines.map((line) => ({
              id: line.id,
              prepared: line.prepared,
              taken: line.taken,
              notes: lineNotes(line.note, line.adminNote),
              cells: {
                quantity: `${line.quantity}×`,
                name: (
                  <>
                    {line.itemName}
                    <span className="sheet-sub">{line.requester}</span>
                  </>
                ),
                location: line.warehouse ? `Balie ${line.warehouse}` : '',
                pickup: line.pickup,
              },
            }))}
          />
        ) : null}

        {event.extraItems.length > 0 ? (
          <SheetTable
            title="Materiaal van elders"
            checks="all"
            notesWidth={EVENT_NOTES_MM}
            contentWidth={SHEET_LANDSCAPE_CONTENT_MM}
            columns={[
              quantityColumn,
              { key: 'name', label: 'Materiaal' },
              { key: 'source', label: 'Van wie', width: 52 },
            ]}
            rows={event.extraItems.map((item) => ({
              id: item.id,
              notes: lineNotes(null, item.note),
              cells: { quantity: `${item.quantity}×`, name: item.itemName, source: item.source },
            }))}
          />
        ) : null}

        {drinkLines.length > 0 ? (
          <SheetTable
            title="Flesserke"
            caption="Terug: schrijf erbij hoeveel er ongeopend terugkomt"
            checks="unopened"
            notesWidth={EVENT_NOTES_MM}
            contentWidth={SHEET_LANDSCAPE_CONTENT_MM}
            columns={[
              quantityColumn,
              { key: 'name', label: 'Product' },
              { key: 'requester', label: 'Aangevraagd door', width: 52 },
            ]}
            rows={drinkLines.map((line) => ({
              id: line.id,
              prepared: line.prepared,
              taken: line.taken,
              notes: lineNotes(null, line.adminNote),
              cells: { quantity: `${line.quantity}×`, name: line.itemName, requester: line.requester },
            }))}
          />
        ) : null}

        {groceries.length > 0 ? (
          <SheetTable
            title="Collect&Go"
            caption={event.groceryOrders.map((order) => `Bestelling ${order.reservationNumber}`).join(', ')}
            checks="noReturn"
            notesWidth={EVENT_NOTES_MM}
            contentWidth={SHEET_LANDSCAPE_CONTENT_MM}
            columns={[{ ...quantityColumn, width: 20 }, { key: 'name', label: 'Product' }]}
            rows={groceries.map((line, index) => ({
              id: `${line.productName}-${index}`,
              cells: {
                quantity: line.quantityText || `${line.quantity}${line.unit ? ` ${line.unit}` : ''}`,
                name: line.productName,
              },
            }))}
          />
        ) : null}

        {event.transport.length > 0 ? (
          <SheetTable
            title="Ritten"
            contentWidth={SHEET_LANDSCAPE_CONTENT_MM}
            columns={[
              { key: 'when', label: 'Wanneer', width: 46 },
              { key: 'vehicle', label: 'Voertuig', width: 40 },
              { key: 'driver', label: 'Chauffeur', width: 46 },
              { key: 'purpose', label: 'Waarvoor' },
            ]}
            rows={event.transport.map((booking) => ({
              id: booking.id,
              cells: {
                when: tripHoursLabel(booking.startAt, booking.endAt),
                vehicle: booking.vehicle.nameNl,
                driver: booking.driver?.name ?? 'nog geen',
                purpose: booking.purpose,
              },
            }))}
          />
        ) : null}

        <div className="sheet-end">
          <SheetFooter left={event.name} right={printedAtLabel(new Date())} />
        </div>
      </article>
    </div>
  );
}
