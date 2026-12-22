import { LogisticsIcon } from '@/components/logistics-icon';
import { catalogCopy } from './catalog-copy';

export type TemplateContentLine = { name: string; quantity: number };

function joined(lines: TemplateContentLine[]): string {
  return lines.map((line) => `${line.quantity}× ${line.name}`).join(', ');
}

/**
 * Wat er in een sjabloon zit (of wat een toegepast sjabloon toevoegde), in de
 * twee groepen van "Jouw aanvraag" (D15): "Uit de loods" en "Uit het depot
 * (provincie)". Zonder depotlijnen één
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
    return <p className={`text-[13.5px] leading-5 text-vtk-body ${className}`}>{joined(loods)}</p>;
  }
  const group = (icon: 'material' | 'building', label: string, lines: TemplateContentLine[], lang?: string) => (
    <div className="flex items-start gap-2">
      <LogisticsIcon name={icon} className="mt-0.5 h-4 w-4 shrink-0 text-vtk-muted" />
      <div className="min-w-0">
        <dt className="font-semibold text-vtk-ink">{label}</dt>
        <dd lang={lang} className="text-vtk-body">
          {joined(lines)}
        </dd>
      </div>
    </div>
  );
  return (
    <dl className={`grid gap-2 text-[13.5px] leading-5 ${className}`}>
      {loods.length > 0 ? group('material', t.cartLoods, loods) : null}
      {/* De namen komen Nederlandstalig uit de catalogus van de provincie. */}
      {group('building', t.cartDepot, depot, locale === 'en' ? 'nl-BE' : undefined)}
    </dl>
  );
}
