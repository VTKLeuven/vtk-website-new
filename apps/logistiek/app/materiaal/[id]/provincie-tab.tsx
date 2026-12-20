import { LogisticsIcon } from '@/components/logistics-icon';
import { formatEuro } from '@/lib/uitleen';
import { brandAndModel } from '@/lib/provincie/parse';
import type { ProvincieAlternative } from '@/lib/provincie/server';
import { ProvincieAvailability } from './provincie-availability';
import { provincieCopy } from './provincie-copy';

/** `?tab=provincie` op /materiaal/<id>: het tweede tabblad (D11). */
export const PROVINCIE_TAB = 'provincie';

function Photo({ src }: { src: string | null }) {
  if (!src) return null;
  return (
    // De foto blijft bij de provincie: een link, geen kopie in onze bucket, en
    // geen referrer, zodat hun server niet ziet vanop welke pagina ze komt. De
    // naam staat er meteen naast, dus de foto zelf is versiering.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={176}
      height={176}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className="h-44 w-full shrink-0 rounded-[14px] border border-vtk-navy/10 bg-vtk-paper-2 object-contain sm:w-44"
    />
  );
}

/**
 * Het tabblad "Bij de provincie" op de pagina van een item: per artikel dat het
 * team in /beheer/provincie koppelde de balies, de prijs per periode, een link
 * naar hun pagina en de live vraag naar wat er vrij is. Hoe een lid daar leent,
 * staat er bewust niet: dat is nog niet beslist.
 */
export function ProvincieTab({
  alternatives,
  locale,
  today,
}: {
  alternatives: ProvincieAlternative[];
  locale: 'nl' | 'en';
  today: string;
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
                <Photo src={item.imageUrl} />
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
                    {item.periodPrices.length > 0 ? (
                      <>
                        <dt className="text-vtk-muted">{t.price}</dt>
                        <dd>
                          <ul className="space-y-0.5">
                            {item.periodPrices.map((price) => (
                              <li key={price.period} className="tabular-nums text-vtk-ink">
                                <span lang={theirLang} className="text-vtk-muted">
                                  {price.label}
                                </span>{' '}
                                {formatEuro(price.cents)}
                              </li>
                            ))}
                          </ul>
                          <p className="mt-1 text-xs text-vtk-muted">{t.priceNote}</p>
                        </dd>
                      </>
                    ) : null}
                  </dl>
                  <a
                    href={item.itemUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-4 inline-flex min-h-6 items-start gap-1 text-sm font-medium text-vtk-ink underline underline-offset-2 hover:no-underline"
                  >
                    <span>{t.viewOnSite}</span>
                    <LogisticsIcon name="external" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="sr-only"> {t.opensElsewhere}</span>
                  </a>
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
