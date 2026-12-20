import { DepotMarker } from './catalog-entry-card';
import { catalogCopy } from './catalog-copy';

export type TemplateContentLine = { name: string; quantity: number };

function joined(lines: TemplateContentLine[]): string {
  return lines.map((line) => `${line.quantity}× ${line.name}`).join(', ');
}

/**
 * Wat er in een sjabloon zit (of wat een toegepast sjabloon toevoegde), in de
 * twee groepen van "Jouw aanvraag" (D15): "Uit de loods" en "Uit het depot
 * (provincie)", die laatste met het merkteken "Depot". Zonder depotlijnen één
 * regel zoals vroeger: dan is er niets uit elkaar te houden. Geen prijzen.
 */
export function TemplateContents({
  loods,
  depot,
  locale,
  className = '',
}: {
  loods: TemplateContentLine[];
  depot: TemplateContentLine[];
  locale: 'nl' | 'en';
  className?: string;
}) {
  const t = catalogCopy[locale];
  if (depot.length === 0) {
    return <p className={`text-sm text-vtk-muted ${className}`}>{joined(loods)}</p>;
  }
  const label = 'text-xs font-semibold uppercase tracking-wide text-vtk-muted';
  return (
    <dl className={`grid gap-1 text-sm ${className}`}>
      {loods.length > 0 ? (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <dt className={label}>{t.cartLoods}</dt>
          <dd className="text-vtk-muted">{joined(loods)}</dd>
        </div>
      ) : null}
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <dt className="inline-flex items-center gap-1.5">
          {/* Het woord staat ernaast; het merkteken is hier enkel voor het oog. */}
          <span aria-hidden="true">
            <DepotMarker locale={locale} />
          </span>
          <span className={label}>{t.cartDepot}</span>
        </dt>
        {/* De namen komen Nederlandstalig uit de catalogus van de provincie. */}
        <dd lang={locale === 'en' ? 'nl-BE' : undefined} className="text-vtk-muted">
          {joined(depot)}
        </dd>
      </div>
    </dl>
  );
}
