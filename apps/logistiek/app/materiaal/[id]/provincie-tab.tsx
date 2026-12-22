import { ButtonLink, DetailGrid, Facts, TextLink } from '@/components/kit';
import { brandAndModel } from '@/lib/provincie/parse';
import { catalogSourceHref, depotEntryHref } from '@/lib/catalog-entry';
import { mediaUrl } from '@/lib/photo-url';
import type { ProvincieAlternative } from '@/lib/provincie/server';
import { CUTOUT_GROUND, CUTOUT_PHOTO } from '../cutout-photo';
import { ProvinceLink } from '../province-link';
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
    <div className={`h-44 w-full shrink-0 overflow-hidden rounded-[14px] @md:w-44 ${CUTOUT_GROUND}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        width={176}
        height={176}
        loading="lazy"
        decoding="async"
        referrerPolicy={key ? undefined : 'no-referrer'}
        className={`h-full ${CUTOUT_PHOTO} p-3`}
      />
    </div>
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
    <div className="grid gap-[22px]">
      <p className="max-w-2xl text-sm leading-6 text-vtk-body">{t.intro}</p>
      {alternatives.map((item) => {
        const headingId = `provincie-${item.id}`;
        const model = brandAndModel(item);
        return (
          <section key={item.id} aria-labelledby={headingId} className="kit-card">
            <DetailGrid>
              <div className="kit-block">
                <div className="flex flex-col gap-5 @md:flex-row @md:items-start">
                  <Photo item={item} />
                  <div className="grid min-w-0 gap-3">
                    <div>
                      <h2 id={headingId} lang={theirLang} className="kit-card-title">
                        {item.name}
                      </h2>
                      {model ? (
                        <p lang={theirLang} className="kit-card-note">
                          {model}
                        </p>
                      ) : null}
                    </div>
                    <Facts
                      layout="stack"
                      items={[
                        {
                          icon: 'building',
                          label: t.warehouses,
                          value: item.warehouses.length > 0 ? item.warehouses.join(', ') : t.noWarehouse,
                        },
                      ]}
                    />
                    <div className="grid justify-items-start gap-2">
                      {canRequest ? <TextLink href={depotEntryHref(item.rentMagicId)}>{t.moreAbout}</TextLink> : null}
                      <ProvinceLink href={item.itemUrl} note={t.opensElsewhere}>
                        {t.viewOnSite}
                      </ProvinceLink>
                    </div>
                    {canRequest ? (
                      <div className="grid justify-items-start gap-2 pt-1">
                        <ButtonLink href={catalogSourceHref('depot', item.rentMagicId)}>{t.requestViaDepot}</ButtonLink>
                        <p className="kit-field-hint">{t.requestViaDepotHint}</p>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="kit-block">
                <ProvincieAvailability
                  provincieItemId={item.id}
                  headingId={`${headingId}-beschikbaar`}
                  locale={locale}
                  today={today}
                />
              </div>
            </DetailGrid>
          </section>
        );
      })}
    </div>
  );
}
