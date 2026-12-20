/**
 * De vakjes Klaar, Mee en Terug op een afgedrukte materiaallijst (M16 uit de
 * meeting van december 2026), gedeeld door de klaarzetlijst per aanvraag en de
 * lijst per evenement.
 *
 * Op papier, met de pen: het blad hangt aan het rek en gaat mee in de kar.
 * Enkel Klaar bestaat ook digitaal (`preparedAt`) en staat al aangevinkt wanneer
 * de lijn op het scherm klaargezet is; Mee en Terug komen niet in de database.
 *
 * Bij flesserke telt het team bij het terugbrengen hoeveel er ongeopend
 * terugkomt, want enkel het verschil is verbruikt. Daarom krijgt Terug daar
 * naast het vakje een lijn om dat aantal op te schrijven.
 *
 * Collect&Go-producten (M10) krijgen enkel Klaar en Mee (`noReturn`): ze zijn
 * geen voorraad van Logistiek en komen niet terug in een rek.
 */

const BOX = 'inline-flex h-4 w-4 items-center justify-center border border-vtk-navy/60 align-middle';

/** Eén vakje, met een vinkje wanneer het al afgevinkt is. */
export function CheckBox({ checked = false }: { checked?: boolean }) {
  return (
    <span className={BOX} aria-hidden>
      {checked ? (
        <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 8.5l3 3 7-7" />
        </svg>
      ) : null}
    </span>
  );
}

/** De drie koppen. `th` is de klasse van de andere koppen in dezelfde tabel. */
export function CheckHeads({
  th = '',
  unopened = false,
  noReturn = false,
}: {
  th?: string;
  unopened?: boolean;
  noReturn?: boolean;
}) {
  const narrow = `${th} w-11 px-0.5 text-center text-xs font-semibold`;
  return (
    <>
      <th scope="col" className={narrow}>Klaar</th>
      <th scope="col" className={narrow}>Mee</th>
      {noReturn ? null : unopened ? (
        <th scope="col" className={`${th} w-28 px-0.5 text-left text-xs font-semibold`}>
          Terug <span className="font-normal text-vtk-muted">(ongeopend)</span>
        </th>
      ) : (
        <th scope="col" className={narrow}>Terug</th>
      )}
    </>
  );
}

/**
 * De drie vakjes van één regel. `prepared` vinkt Klaar aan; `unopened` zet bij
 * Terug een lijn om het aantal ongeopend te noteren (flesserke).
 */
export function CheckCells({
  td = '',
  prepared = false,
  unopened = false,
  noReturn = false,
}: {
  td?: string;
  prepared?: boolean;
  unopened?: boolean;
  noReturn?: boolean;
}) {
  const cell = `${td} px-0.5 text-center`;
  return (
    <>
      <td className={cell}>
        <CheckBox checked={prepared} />
        {prepared ? <span className="sr-only">klaargezet</span> : null}
      </td>
      <td className={cell}>
        <CheckBox />
      </td>
      {noReturn ? null : unopened ? (
        <td className={`${td} px-0.5`}>
          <span className="flex items-end gap-1.5">
            <CheckBox />
            <span className="inline-block h-4 w-10 border-b border-vtk-navy/60" aria-hidden />
          </span>
        </td>
      ) : (
        <td className={cell}>
          <CheckBox />
        </td>
      )}
    </>
  );
}
