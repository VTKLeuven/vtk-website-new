import { LogisticsIcon } from '@/components/logistics-icon';

/**
 * "Wat zit erin?" voor een set, uitklapbaar. De inhoud is beschrijvend en telt
 * niet apart mee voor de voorraad (zie docs/uitleendienst.md); ze staat hier
 * zodat je niet naar de detailpagina moet om te weten of de cantusset de
 * tapkraan bevat. Dicht in rust, want de meeste kaarten in de rij zijn geen set.
 */
export function SetContents({
  contents,
  locale,
}: {
  contents: Array<{ label: string; quantity: number }>;
  locale: 'nl' | 'en';
}) {
  if (contents.length === 0) return null;
  const en = locale === 'en';

  return (
    <details className="group/set min-w-0 text-[13px]">
      <summary className="inline-flex min-h-7 cursor-pointer list-none items-center gap-1 font-semibold text-vtk-ink [&::-webkit-details-marker]:hidden">
        {en ? `What is in it? (${contents.length})` : `Wat zit erin? (${contents.length})`}
        <LogisticsIcon name="chevron" className="h-4 w-4 text-vtk-muted transition-transform group-open/set:rotate-180" />
      </summary>
      <ul className="mt-1 mb-1 grid gap-1 text-vtk-body">
        {contents.map((content) => (
          <li key={content.label} className="flex items-baseline gap-2">
            <span className="w-8 shrink-0 text-right font-semibold tabular-nums text-vtk-ink">{content.quantity}×</span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{content.label}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
