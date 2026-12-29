import type { ReactNode } from 'react';
import type { SheetNote } from '@/lib/material-list';
import {
  columnPercent,
  NOTE_BY_LABEL,
  NOTES_LABEL,
  SHEET_CONTENT_MM,
  SHEET_MM,
  SIGNATURE_FIELDS,
  type SheetChecks,
  type SheetFact,
} from '@/lib/material-list-layout';
import { VTK_LOGO_PATH, VTK_LOGO_SIZE } from '@/lib/vtk-logo';
import { CheckCells, CheckCols, CheckHeads } from './print-checks';

/**
 * De bouwstenen van een printblad (M27): kop, gegevensstrook, tabel per sectie,
 * handtekeningvelden en voetregel. De klaarzetlijst per aanvraag
 * (`print-sheet.tsx`) en de materiaallijst per evenement delen ze; de PDF van de
 * week tekent dezelfde vorm na in `lib/material-list-pdf.ts`.
 *
 * Alle opmaak staat in `app/design/print.css` (de klassen `sheet-*`), met de
 * kleuren als `--sheet-*` in `theme.css`: het blad is ook op een donker scherm
 * wit met inkt.
 */

/** Het VTK-logo in inkt; de PNG uit de kop is lichtgrijs voor op navy. */
export function SheetLogo({ className = '' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox={`0 0 ${VTK_LOGO_SIZE.width} ${VTK_LOGO_SIZE.height}`}
      role="img"
      aria-label="VTK"
    >
      <path d={VTK_LOGO_PATH} fill="currentColor" />
    </svg>
  );
}

/** Logo, soort blad en kenmerk; daaronder de titel met de gele lijn. */
export function SheetMasthead({
  brand = 'Logistiek',
  kind,
  title,
  reference,
}: {
  /** Wie het blad gebruikt: Logistiek of het Theokot. */
  brand?: string;
  kind: string;
  title: string;
  reference?: string;
}) {
  return (
    <header className="sheet-masthead">
      <div className="sheet-letterhead">
        <span className="sheet-brand">
          <SheetLogo className="sheet-logo" />
          <span className="sheet-brand-name">{brand}</span>
        </span>
        <span className="sheet-kind">
          <span className="sheet-kind-label">{kind}</span>
          {reference ? <span className="sheet-kind-ref">{reference}</span> : null}
        </span>
      </div>
      <h2 className="sheet-title">{title}</h2>
    </header>
  );
}

/** De gegevens bovenaan, in rijen van vier gelabelde cellen (`sheetFactRows`). */
export function SheetFacts({ rows }: { rows: SheetFact[][] }) {
  if (rows.length === 0) return null;
  return (
    <div className="sheet-facts">
      {rows.map((row, index) => (
        <dl key={index} className="sheet-facts-row">
          {row.map((fact) => (
            <div
              key={fact.label}
              className={fact.note ? 'sheet-fact sheet-fact-note' : 'sheet-fact'}
              style={{ gridColumn: `span ${fact.span}` }}
            >
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      ))}
    </div>
  );
}

/** De nota's van een regel, met klein wie ze schreef; zonder nota een stippellijn voor de pen. */
export function NotesCell({ notes }: { notes: SheetNote[] }) {
  if (notes.length === 0) {
    return (
      <td className="sheet-notes sheet-notes-empty">
        <span className="sheet-guide" aria-hidden />
      </td>
    );
  }
  return (
    <td className="sheet-notes">
      {notes.map((note, index) => (
        <span key={index} className="sheet-note">
          <span className="sheet-note-by">{NOTE_BY_LABEL[note.by]}</span> {note.text}
        </span>
      ))}
    </td>
  );
}

export type SheetColumn = {
  key: string;
  label: string;
  /** In millimeter; zonder breedte krijgt de kolom wat overblijft. */
  width?: number;
  align?: 'right';
};

export type SheetTableRow = {
  id: string;
  cells: Record<string, ReactNode>;
  notes?: SheetNote[];
  prepared?: boolean;
  taken?: boolean;
};

/**
 * Eén sectie: een kleine kop en de tabel. Eerst de kolommen van het item, dan
 * Notities, dan de vakjes tegen de rechterrand. Zonder `checks` (de ritten op
 * het blad van een evenement) staan enkel de kolommen.
 */
export function SheetTable({
  title,
  caption,
  columns,
  rows,
  checks = null,
  notes = checks !== null,
  notesWidth = SHEET_MM.notes,
  contentWidth = SHEET_CONTENT_MM,
}: {
  title: string;
  caption?: ReactNode;
  columns: SheetColumn[];
  rows: SheetTableRow[];
  checks?: SheetChecks | null;
  notes?: boolean;
  /** In millimeter; het liggende blad van een evenement geeft de nota meer plaats. */
  notesWidth?: number;
  /** De breedte van het blad tussen de marges, in millimeter (liggend: `SHEET_LANDSCAPE_CONTENT_MM`). */
  contentWidth?: number;
}) {
  const width = (mm: number) => ({ width: columnPercent(mm, contentWidth) });
  return (
    <section className="sheet-section">
      <div className="sheet-section-head">
        <h3>{title}</h3>
        {caption ? <p>{caption}</p> : null}
      </div>
      <table className="sheet-table">
        <colgroup>
          {columns.map((column) => (
            <col key={column.key} style={column.width ? width(column.width) : undefined} />
          ))}
          {notes ? <col style={width(notesWidth)} /> : null}
          {checks ? <CheckCols checks={checks} contentMm={contentWidth} /> : null}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={column.align === 'right' ? 'sheet-num' : undefined}>
                {column.label}
              </th>
            ))}
            {notes ? (
              <th scope="col" className="sheet-notes">
                {NOTES_LABEL}
              </th>
            ) : null}
            {checks ? <CheckHeads checks={checks} /> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {columns.map((column) => (
                <td key={column.key} className={column.align === 'right' ? 'sheet-num' : undefined}>
                  {row.cells[column.key]}
                </td>
              ))}
              {notes ? <NotesCell notes={row.notes ?? []} /> : null}
              {checks ? <CheckCells checks={checks} prepared={row.prepared} taken={row.taken} /> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Twee velden om in te vullen, samen onderaan het blad. */
export function SheetSignatures() {
  return (
    <div className="sheet-signatures">
      {SIGNATURE_FIELDS.map((field) => (
        <div key={field.label} className="sheet-signature">
          <span className="sheet-signature-label">{field.label}</span>
          <span className="sheet-signature-hint">{field.hint}</span>
        </div>
      ))}
    </div>
  );
}

/** De voetregel: kenmerk links, wanneer afgedrukt rechts. */
export function SheetFooter({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <footer className="sheet-footer">
      <span>{left}</span>
      <span>{right}</span>
    </footer>
  );
}
