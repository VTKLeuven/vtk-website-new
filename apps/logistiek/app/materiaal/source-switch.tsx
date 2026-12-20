'use client';

import type { MouseEvent } from 'react';
import type { CatalogSourceKey } from '@/lib/catalog-entry';
import { LogisticsIcon } from '@/components/logistics-icon';
import { catalogCopy } from './catalog-copy';

const ICONS: Record<CatalogSourceKey, 'material' | 'building'> = { loods: 'material', depot: 'building' };

/**
 * De keuze boven de zoekbalk: waar het materiaal vandaan komt (D15). Met één
 * bron (een externe) staat er geen keuze.
 *
 * Twee vormen, met hetzelfde uitzicht:
 *
 * - **Met `hrefFor`** (/materiaal): een rij echte links (`?bron=depot`), zodat
 *   de keuze te delen is en een herlaadbeurt overleeft; een gewone klik wisselt
 *   in de pagina zelf, zonder dat het formulier en wat er in "Jouw aanvraag"
 *   staat opnieuw laden.
 * - **Zonder** (de editor van een sjabloon in het beheer): knoppen die enkel
 *   de staat van het formulier wisselen. Die editor staat zelf niet in de URL
 *   (een herlaadbeurt sluit hem), dus een bron in de URL zou na een herlaadbeurt
 *   een keuze tonen voor een editor die er niet meer is.
 */
export function SourceSwitch({
  sources,
  active,
  hrefFor,
  onChoose,
  locale,
  lead,
}: {
  sources: CatalogSourceKey[];
  active: CatalogSourceKey;
  hrefFor?: (source: CatalogSourceKey) => string;
  onChoose: (source: CatalogSourceKey) => void;
  locale: 'nl' | 'en';
  /** De zin onder de keuze; standaard die voor wie aanvraagt. */
  lead?: Record<CatalogSourceKey, string>;
}) {
  const t = catalogCopy[locale];
  if (sources.length < 2) return null;

  function choose(event: MouseEvent<HTMLAnchorElement>, source: CatalogSourceKey) {
    // Een nieuw tabblad of venster mag gewoon de link volgen.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onChoose(source);
  }

  const pill = (current: boolean) =>
    `inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition ${
      current ? 'bg-vtk-navy text-vtk-on-emphasis' : 'text-vtk-ink hover:bg-vtk-navy/5'
    }`;

  const list = (
    <ul className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-full border border-vtk-navy/15 bg-vtk-surface p-1">
      {sources.map((source) => {
        const current = source === active;
        const label = (
          <>
            <LogisticsIcon name={ICONS[source]} className="h-4 w-4 shrink-0" />
            {t.sources[source]}
          </>
        );
        return (
          <li key={source}>
            {hrefFor ? (
              <a
                href={hrefFor(source)}
                aria-current={current ? 'true' : undefined}
                onClick={(event) => choose(event, source)}
                className={pill(current)}
              >
                {label}
              </a>
            ) : (
              <button type="button" aria-pressed={current} onClick={() => onChoose(source)} className={pill(current)}>
                {label}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
  const leadText = <p className="max-w-3xl text-sm leading-6 text-vtk-body">{(lead ?? t.sourceLead)[active]}</p>;

  // Links zijn navigatie; knoppen die enkel het formulier wisselen, zijn een groep.
  return hrefFor ? (
    <nav aria-label={t.sourcesLabel} className="grid gap-2">
      {list}
      {leadText}
    </nav>
  ) : (
    <div role="group" aria-label={t.sourcesLabel} className="grid gap-2">
      {list}
      {leadText}
    </div>
  );
}
