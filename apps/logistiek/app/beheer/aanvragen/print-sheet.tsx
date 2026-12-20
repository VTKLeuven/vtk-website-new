import {
  materialListSelect,
  materialListSheet,
  type MaterialListReservation,
} from '@/lib/material-list';
import { CheckCells, CheckHeads } from './print-checks';

/**
 * Eén A4 per aanvraag, om aan het rek te hangen.
 *
 * Puur CSS: `@media print` in globals.css verbergt de header, de voetnoot en de
 * beheernavigatie, en zet een pagina-einde na elk blad. De PDF van de hele week
 * (M15, `lib/material-list-pdf.ts`) tekent hetzelfde blad opnieuw; beide lezen
 * kop, gegevens en regels uit `materialListSheet`, zodat ze niet uiteenlopen.
 *
 * Per regel drie vakjes, Klaar, Mee en Terug (M16, `print-checks.tsx`). Klaar
 * staat al aangevinkt als de lijn op het scherm klaargezet is; de rest vult de
 * pen in. Welke van de twee de waarheid is wanneer ze verschillen, staat in
 * `docs/design-decisions.md` (het scherm).
 */
export type PrintSheetReservation = MaterialListReservation;

/** Wat beide printroutes per aanvraag nodig hebben. */
export const printSheetSelect = materialListSelect;

export function PrintSheet({ reservation }: { reservation: PrintSheetReservation }) {
  const sheet = materialListSheet(reservation);
  return (
    <article className="print-sheet mx-auto w-full max-w-[820px] rounded-[18px] border border-vtk-navy/15 bg-vtk-surface p-8 text-vtk-ink print:max-w-none print:rounded-none print:border-0 print:p-0">
      <header className="flex flex-wrap items-baseline justify-between gap-3 border-b border-vtk-navy/20 pb-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-vtk-muted">
            VTK Logistiek · klaarzetlijst
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{sheet.title}</h1>
        </div>
        <p className="text-right text-sm">
          <span className="block font-semibold">{sheet.pickup}</span>
          <span className="block text-vtk-muted">{sheet.returns}</span>
        </p>
      </header>

      <dl className="mt-4 grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
        {sheet.facts.map((fact) => (
          <div key={fact.label} className="flex gap-2">
            <dt className="text-vtk-muted">{fact.label}</dt>
            <dd className="font-medium">{fact.value}</dd>
          </div>
        ))}
      </dl>

      {/* Wat niet toegekend is, hoort niet op het blad aan het rek: het gaat
          niet mee (M3). `materialListRows` laat het weg. */}
      {sheet.material.length > 0 ? (
        <table className="mt-5 w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-vtk-navy/20 text-left">
              <CheckHeads th="py-1.5" />
              <th className="w-14 py-1.5 text-right font-semibold">Aantal</th>
              <th className="py-1.5 pl-4 font-semibold">Materiaal</th>
              <th className="w-28 py-1.5 font-semibold">Plaats</th>
            </tr>
          </thead>
          <tbody>
            {sheet.material.map((line) => (
              <tr key={line.id} className="border-b border-vtk-navy/10 align-top">
                <CheckCells td="py-2" prepared={line.prepared} />
                <td className="py-2 text-right tabular-nums">{line.quantity}×</td>
                <td className="py-2 pl-4">
                  {line.name}
                  {line.notes.map((note) => (
                    <span key={note} className="block text-xs italic text-vtk-body">
                      {note}
                    </span>
                  ))}
                </td>
                <td className="py-2 tabular-nums">{line.location ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      {sheet.flesserke.length > 0 ? (
        <table className="mt-4 w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-vtk-navy/20 text-left">
              <CheckHeads th="py-1.5" unopened />
              <th className="w-14 py-1.5 text-right font-semibold">Aantal</th>
              <th className="py-1.5 pl-4 font-semibold">Flesserke</th>
            </tr>
          </thead>
          <tbody>
            {sheet.flesserke.map((line) => (
              <tr key={line.id} className="border-b border-vtk-navy/10">
                <CheckCells td="py-2" unopened />
                <td className="py-2 text-right tabular-nums">{line.quantity}×</td>
                <td className="py-2 pl-4">{line.name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      {/* Collect&Go (M10): wat de post zelf bestelde, onder een eigen kop en
          los van het flesserke, want het telt niet als voorraad. Zonder
          gekoppelde bestelling staat hier niets, ook geen lege kop. */}
      {sheet.collectGo.map((order) => (
        <table key={order.id} className="mt-4 w-full border-collapse text-sm">
          <caption className="pb-1 text-left text-xs text-vtk-muted">
            <span className="font-semibold text-vtk-ink">Collect&amp;Go:</span> {order.label}
          </caption>
          <thead>
            <tr className="border-b border-vtk-navy/20 text-left">
              <CheckHeads th="py-1.5" noReturn />
              <th className="w-14 py-1.5 text-right font-semibold">Aantal</th>
              <th className="py-1.5 pl-4 font-semibold">Product</th>
              <th className="w-28 py-1.5 font-semibold">Categorie</th>
            </tr>
          </thead>
          <tbody>
            {order.rows.map((line) => (
              <tr key={line.id} className="border-b border-vtk-navy/10 align-top">
                <CheckCells td="py-2" noReturn />
                <td className="py-2 text-right tabular-nums whitespace-nowrap">{line.quantity}</td>
                <td className="py-2 pl-4">{line.name}</td>
                <td className="py-2 text-xs text-vtk-body">{line.category ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}

      {sheet.notes.map((note, index) => (
        <p key={note.label} className={`${index === 0 ? 'mt-4' : 'mt-1'} text-sm`}>
          <span className="font-semibold">{note.label}: </span>
          {note.text}
        </p>
      ))}

      <div className="mt-8 grid grid-cols-2 gap-8 text-sm">
        <div>
          <p className="text-vtk-muted">Klaargezet door</p>
          <div className="mt-6 border-b border-vtk-navy/40" />
        </div>
        <div>
          <p className="text-vtk-muted">Afgehaald door (naam + handtekening)</p>
          <div className="mt-6 border-b border-vtk-navy/40" />
        </div>
      </div>
    </article>
  );
}
