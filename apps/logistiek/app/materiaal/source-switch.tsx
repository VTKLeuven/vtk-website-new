'use client';

import type { MouseEvent } from 'react';
import type { CatalogSourceKey } from '@/lib/catalog-entry';
import { SegButtons } from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { InfoTip } from '@vtk/ui/info-tip';
import { catalogCopy } from './catalog-copy';

const ICONS: Record<CatalogSourceKey, 'material' | 'building' | 'cup'> = {
  loods: 'material',
  depot: 'building',
  theokot: 'cup',
};

/**
 * De keuze boven de zoekbalk: waar het materiaal vandaan komt (D15). Met één
 * bron (een externe) staat er geen keuze.
 *
 * Twee vormen, met hetzelfde uitzicht:
 *
 * - **Met `hrefFor`** (/materiaal): een rij echte links (`?bron=depot`), zodat
 *   de keuze te delen is en een herlaadbeurt overleeft; een gewone klik wisselt
 *   in de pagina zelf, zonder dat het formulier en wat er in "Jouw aanvraag"
 *   staat opnieuw laden. `SegLinks` kent die klik niet; vandaar de klassen van
 *   de kit met de hand.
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

  // Eén zin naast de keuze; wat er bij het depot nog over te weten valt, zit
  // achter de "i".
  const info = lead ? null : t.sourceInfo[active];
  const note = (
    <div className="flex min-w-0 flex-[1_1_16rem] items-center gap-1">
      <p className="max-w-2xl text-[13.5px] leading-5 text-vtk-muted">{(lead ?? t.sourceLead)[active]}</p>
      {info ? (
        <InfoTip label={t.sourceInfoLabel}>
          <p>{info}</p>
        </InfoTip>
      ) : null}
    </div>
  );

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {hrefFor ? (
        // Links zijn navigatie; knoppen die enkel het formulier wisselen, zijn een groep.
        <nav className="kit-seg" aria-label={t.sourcesLabel}>
          {sources.map((source) => (
            <a
              key={source}
              href={hrefFor(source)}
              aria-current={source === active ? 'true' : undefined}
              onClick={(event) => choose(event, source)}
              className="kit-seg-button"
            >
              <LogisticsIcon name={ICONS[source]} className="h-4 w-4 shrink-0" />
              {t.sources[source]}
            </a>
          ))}
        </nav>
      ) : (
        <SegButtons
          label={t.sourcesLabel}
          items={sources.map((source) => ({ key: source, label: t.sources[source], icon: ICONS[source] }))}
          active={active}
          onChange={onChoose}
        />
      )}
      {note}
    </div>
  );
}
