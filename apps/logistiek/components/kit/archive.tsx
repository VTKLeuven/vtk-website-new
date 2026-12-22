import { ButtonLink } from './actions';
import { SegLinks } from './filters';

/**
 * De bediening van een archief per werkingsjaar: welk jaar, en welke bladzijde.
 * Gedeeld door Aanvragen, Ritaanvragen en Evenementen.
 */

/** "26-27". */
export function yearLabel(year: number): string {
  return `${String(year).slice(2)}-${String(year + 1).slice(2)}`;
}

/** De jaren naast de kop van het archief; met één jaar valt er niets te kiezen. */
export function YearNav({
  years,
  active,
  hrefFor,
}: {
  years: readonly number[];
  active: number;
  hrefFor: (year: number) => string;
}) {
  if (years.length < 2) return null;
  return (
    <SegLinks
      size="small"
      label="Werkingsjaar"
      active={String(active)}
      items={years.map((year) => ({ key: String(year), label: yearLabel(year), href: hrefFor(year) }))}
    />
  );
}

/** Nieuwer, waar je bent, ouder. */
export function ArchivePager({
  label,
  page,
  pageCount,
  hrefFor,
}: {
  label: string;
  page: number;
  pageCount: number;
  hrefFor: (page: number) => string;
}) {
  if (pageCount < 2) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-3 text-sm">
      {page > 1 ? (
        <ButtonLink variant="light" size="small" icon="back" href={hrefFor(page - 1)}>
          Nieuwer
        </ButtonLink>
      ) : null}
      <span className="tabular-nums text-vtk-muted">
        Pagina {page} van {pageCount}
      </span>
      {page < pageCount ? (
        <ButtonLink variant="light" size="small" icon="forward" href={hrefFor(page + 1)}>
          Ouder
        </ButtonLink>
      ) : null}
    </nav>
  );
}
