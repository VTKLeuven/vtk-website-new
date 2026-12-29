import {
  materialListSelect,
  materialListSheet,
  type MaterialListReservation,
} from '@/lib/material-list';
import {
  printedAtLabel,
  SHEET_KIND,
  SHEET_MM,
  sheetFactRows,
  sheetReference,
  sheetSections,
} from '@/lib/material-list-layout';
import { OWNER_COPY } from '@/lib/owner';
import {
  SheetFacts,
  SheetFooter,
  SheetMasthead,
  SheetSignatures,
  SheetTable,
} from './print-parts';

/**
 * Eén A4 per aanvraag, om aan het rek te hangen.
 *
 * Puur CSS: `@media print` in `app/design/print.css` verbergt de header, de
 * voetnoot en de beheernavigatie, zet een pagina-einde voor elk volgend blad, en
 * geeft de pagina geen marge, zodat de browser er geen adres en titel op drukt
 * (M27); de binnenmarge zit in het blad zelf. De PDF van de hele week (M15,
 * `lib/material-list-pdf.ts`) tekent hetzelfde blad opnieuw; beide lezen de
 * inhoud uit `materialListSheet` en de vorm uit `lib/material-list-layout.ts`,
 * zodat ze niet uiteenlopen.
 *
 * Per regel: aantal, naam en plaats, een kolom Notities, en rechts drie vakjes
 * Klaar, Mee en Terug (M16, `print-checks.tsx`). Klaar staat al aangevinkt als
 * de lijn op het scherm klaargezet is; de rest vult de pen in. Welke van de twee
 * de waarheid is wanneer ze verschillen, staat in `docs/design-decisions.md`
 * (het scherm).
 */
export type PrintSheetReservation = MaterialListReservation;

/** Wat beide printroutes per aanvraag nodig hebben. */
export const printSheetSelect = materialListSelect;

export function PrintSheet({
  reservation,
  printedAt = new Date(),
}: {
  reservation: PrintSheetReservation;
  printedAt?: Date;
}) {
  const sheet = materialListSheet(reservation);
  const reference = sheetReference(sheet);
  return (
    <article className="print-sheet" aria-label={`${SHEET_KIND}: ${sheet.title}`}>
      <SheetMasthead
        brand={OWNER_COPY[reservation.owner ?? 'LOGISTIEK'].name.nl}
        kind={SHEET_KIND}
        title={sheet.title}
        reference={reference}
      />
      <SheetFacts rows={sheetFactRows(sheet)} />

      {/* Wat niet toegekend is, hoort niet op het blad aan het rek: het gaat
          niet mee (M3). `materialListRows` laat het weg. Collect&Go (M10)
          staat per bestelling onder een eigen kop, los van het flesserke,
          want het telt niet als voorraad. */}
      {sheetSections(sheet).map((section) => (
        <SheetTable
          key={section.key}
          title={section.title}
          caption={section.caption}
          checks={section.checks}
          columns={[
            { key: 'quantity', label: 'Aantal', width: SHEET_MM.quantity, align: 'right' },
            { key: 'name', label: section.itemLabel },
            ...(section.detailLabel ? [{ key: 'detail', label: section.detailLabel, width: SHEET_MM.detail }] : []),
          ]}
          rows={section.rows.map((row) => ({
            id: row.id,
            prepared: row.prepared,
            taken: row.taken,
            notes: row.notes,
            cells: {
              quantity: row.quantity,
              name: row.name,
              detail: row.detail ?? '',
            },
          }))}
        />
      ))}

      <div className="sheet-end">
        <SheetSignatures />
        <SheetFooter left={reference} right={printedAtLabel(printedAt)} />
      </div>
    </article>
  );
}
