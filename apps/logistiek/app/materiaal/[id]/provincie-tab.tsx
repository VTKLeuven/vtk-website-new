import { LogisticsIcon } from '@/components/logistics-icon';
import Link from '@vtk/ui/link';
import { brandAndModel } from '@/lib/provincie/parse';
import { catalogSourceHref, depotEntryHref } from '@/lib/catalog-entry';
import { mediaUrl } from '@/lib/photo-url';
import type { ProvincieAlternative } from '@/lib/provincie/server';
import { ProvincieAvailability } from './provincie-availability';
import { provincieCopy } from './provincie-copy';

/** `?tab=provincie` op /materiaal/<id>: het tweede tabblad (D11). */
export const PROVINCIE_TAB = 'provincie';

/**
 * De eerste foto: onze kopie in de bucket (de sync haalt ze op), en zolang die
 * er niet is de foto bij de provincie, zonder referrer, zodat hun server niet
 * ziet vanop welke pagina ze komt. De naam staat er meteen naast, dus de foto
 * zelf is versiering.
 */
function Photo({ item }: { item: ProvincieAlternative }) {
  const key = item.content.photoKeys[0];
  const src = key ? mediaUrl(key) : (item.content.fallbackImageUrl ?? item.imageUrl);
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={176}
      height={176}
      loading="lazy"
      decoding="async"
      referrerPolicy={key ? undefined : 'no-referrer'}
      className="h-44 w-full shrink-0 rounded-[14px] border border-vtk-navy/10 bg-vtk-paper-2 object-contain sm:w-44"
    />
  );
}

/**
 * Het tabblad "Bij de provincie" op de pagina van een item: per artikel dat het
 * team in /beheer/provincie koppelde de balies, een link naar hun pagina, de
 * live vraag naar wat er vrij is, en een knop om het via het depot aan te vragen
 * (D14): Logistiek bestelt het dan bij de provincie. Geen prijzen: het lid
 * betaalt de provincie niet zelf (D14).
 */
export function ProvincieTab({
  alternatives,
  locale,
  today,
  canRequest,
}: {
  alternatives: ProvincieAlternative[];
  locale: 'nl' | 'en';
  today: string;
  /** Een externe vraagt het depot niet via VTK aan (D14): dan geen knop. */
  canRequest: boolean;
}) {
  const t = provincieCopy[locale];
  // Naam, model en de namen van de periodes komen Nederlandstalig uit hun catalogus.
  const theirLang = locale === 'en' ? 'nl-BE' : undefined;
  return (
    <div className="grid gap-6">
      <p className="max-w-2xl text-sm leading-6 text-vtk-body">{t.intro}</p>
      {alternatives.map((item) => {
        const headingId = `provincie-${item.id}`;
        const model = brandAndModel(item);
        return (
          <section
            key={item.id}
            aria-labelledby={headingId}
            className="grid overflow-hidden rounded-[18px] border border-vtk-navy/10 bg-vtk-surface lg:grid-cols-[minmax(0,1fr)_340px]"
          >
            <div className="p-6">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                <Photo item={item} />
                <div className="min-w-0">
                  <h2 id={headingId} lang={theirLang} className="text-lg font-semibold tracking-tight text-vtk-ink">
                    {item.name}
                  </h2>
                  {model ? (
                    <p lang={theirLang} className="mt-1 text-sm text-vtk-muted">
                      {model}
                    </p>
                  ) : null}
                  <dl className="mt-4 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-2 text-sm">
                    <dt className="text-vtk-muted">{t.warehouses}</dt>
                    <dd className="text-vtk-ink">
                      {item.warehouses.length > 0 ? item.warehouses.join(', ') : t.noWarehouse}
                    </dd>
                  </dl>
                  <div className="mt-4 flex flex-col items-start gap-2">
                    {canRequest ? (
                      <Link
                        href={depotEntryHref(item.rentMagicId)}
                        className="inline-flex min-h-6 items-start text-sm font-medium text-vtk-ink underline underline-offset-2 hover:no-underline"
                      >
                        {t.moreAbout}
                      </Link>
                    ) : null}
                    <a
                      href={item.itemUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-6 items-start gap-1 text-sm font-medium text-vtk-ink underline underline-offset-2 hover:no-underline"
                    >
                      <span>{t.viewOnSite}</span>
                      <LogisticsIcon name="external" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="sr-only"> {t.opensElsewhere}</span>
                    </a>
                  </div>
                  {canRequest ? (
                    <div className="mt-4">
                      <Link
                        href={catalogSourceHref('depot', item.rentMagicId)}
                        className="inline-flex min-h-10 items-center rounded-full bg-vtk-navy px-4 py-2 text-sm font-semibold text-vtk-on-emphasis transition hover:opacity-90"
                      >
                        {t.requestViaDepot}
                      </Link>
                      <p className="mt-2 max-w-md text-xs leading-5 text-vtk-muted">{t.requestViaDepotHint}</p>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="border-t border-vtk-navy/10 p-6 lg:border-t-0 lg:border-l">
              <ProvincieAvailability
                provincieItemId={item.id}
                headingId={`${headingId}-beschikbaar`}
                locale={locale}
                today={today}
              />
            </div>
          </section>
        );
      })}
    </div>
  );
}
