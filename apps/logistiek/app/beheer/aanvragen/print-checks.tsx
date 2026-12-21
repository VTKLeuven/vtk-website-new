import { CHECK_LABELS, columnPercent, SHEET_MM, type SheetChecks } from '@/lib/material-list-layout';

/**
 * De vakjes Klaar, Mee en Terug op een afgedrukte materiaallijst (M16 uit de
 * meeting van december 2026), gedeeld door de klaarzetlijst per aanvraag en de
 * lijst per evenement. Ze staan rechts op de regel (M27): je leest de regel van
 * links naar rechts en vinkt aan de rand af.
 *
 * Op papier, met de pen: het blad hangt aan het rek en gaat mee in de kar.
 * Klaar en Mee bestaan ook digitaal (Logikot, M28: `preparedAt` en `takenAt`)
 * en staan al aangevinkt wanneer de lijn op het scherm afgetikt is, voor de
 * loods, het depot en het flesserke (`sheetLineChecks`). Terug komt niet in de
 * database.
 *
 * Bij flesserke telt het team bij het terugbrengen hoeveel er ongeopend
 * terugkomt, want enkel het verschil is verbruikt. Daarom krijgt Terug daar
 * naast het vakje een lijn om dat aantal op te schrijven (`unopened`).
 *
 * Collect&Go-producten (M10) krijgen enkel Klaar en Mee (`noReturn`): ze zijn
 * geen voorraad van Logistiek en komen niet terug in een rek.
 */

/** Eén vakje, met een vinkje wanneer het al afgevinkt is. */
export function CheckBox({ checked = false }: { checked?: boolean }) {
  return (
    <span className="sheet-box" aria-hidden>
      {checked ? (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 8.5l3 3 6-7" />
        </svg>
      ) : null}
    </span>
  );
}

/** De breedtes van de kolommen, voor in een `<colgroup>`; `contentMm` is de breedte van het blad. */
export function CheckCols({ checks, contentMm }: { checks: SheetChecks; contentMm: number }) {
  const width = (mm: number) => ({ width: columnPercent(mm, contentMm) });
  return (
    <>
      <col style={width(SHEET_MM.check)} />
      <col style={width(SHEET_MM.check)} />
      {checks === 'noReturn' ? null : (
        <col style={width(checks === 'unopened' ? SHEET_MM.checkUnopened : SHEET_MM.check)} />
      )}
    </>
  );
}

/** De drie koppen. */
export function CheckHeads({ checks }: { checks: SheetChecks }) {
  return (
    <>
      <th scope="col" className="sheet-check sheet-check-first">
        {CHECK_LABELS.prepared}
      </th>
      <th scope="col" className="sheet-check">
        {CHECK_LABELS.taken}
      </th>
      {checks === 'noReturn' ? null : checks === 'unopened' ? (
        <th scope="col" className="sheet-check sheet-check-unopened">
          {CHECK_LABELS.returned}
          <span className="sheet-check-sub">{CHECK_LABELS.unopened}</span>
        </th>
      ) : (
        <th scope="col" className="sheet-check">
          {CHECK_LABELS.returned}
        </th>
      )}
    </>
  );
}

/** De vakjes van één regel. `prepared` vinkt Klaar aan, `taken` Mee. */
export function CheckCells({
  checks,
  prepared = false,
  taken = false,
}: {
  checks: SheetChecks;
  prepared?: boolean;
  taken?: boolean;
}) {
  return (
    <>
      <td className="sheet-check sheet-check-first">
        <CheckBox checked={prepared} />
        {prepared ? <span className="sr-only">klaargezet</span> : null}
      </td>
      <td className="sheet-check">
        <CheckBox checked={taken} />
        {taken ? <span className="sr-only">meegegeven</span> : null}
      </td>
      {checks === 'noReturn' ? null : checks === 'unopened' ? (
        <td className="sheet-check sheet-check-unopened">
          <span className="sheet-unopened">
            <CheckBox />
            <span className="sheet-count-line" aria-hidden />
          </span>
        </td>
      ) : (
        <td className="sheet-check">
          <CheckBox />
        </td>
      )}
    </>
  );
}
