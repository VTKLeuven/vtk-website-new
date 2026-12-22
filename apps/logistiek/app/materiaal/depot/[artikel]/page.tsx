import { notFound } from 'next/navigation';
import { BackLink, ButtonLink, Facts, Section } from '@/components/kit';
import { LoginGate } from '@/components/login-gate';
import { PageShell } from '@/components/page-shell';
import { ExternClosed } from '@/components/extern-closed';
import { getSession, requestsAsExternal } from '@/lib/session';
import { copy, getLocale } from '@/lib/i18n';
import { depotEntry } from '@/lib/uitleen-server';
import { catalogSourceHref, depotEntryHref } from '@/lib/catalog-entry';
import { localizedTitle } from '@/lib/page-title';
import { CatalogEntryBody } from '../../catalog-entry-detail';
import { RequestColumns } from '../../form-parts';
import { ProvinceLink } from '../../province-link';
import { DepotMarker } from '../../catalog-entry-card';
import { catalogCopy } from '../../catalog-copy';

export const generateMetadata = localizedTitle({ nl: copy.nl.navMaterial, en: copy.en.navMaterial });

/**
 * Het detailvenster van een artikel uit het depot van de provincie (D15):
 * hetzelfde als dat van een item uit de loods, met wat enkel hier hoort ernaast:
 * de balies, het maximum per aanvraag en de link naar hun site. Geen prijs
 * (D14) en geen voorraad: die kennen we niet, en per artikel live vragen doen
 * we niet. Het adres draagt het nummer van de provincie, zoals `?artikel=`.
 */
export default async function DepotItemPage({ params }: { params: Promise<{ artikel: string }> }) {
  const { artikel: raw } = await params;
  let artikel = raw;
  try {
    artikel = decodeURIComponent(raw);
  } catch {
    // Een kapotte %-reeks: dan is het geen nummer dat we kennen.
    notFound();
  }
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  if (!session) {
    return <LoginGate variant="item" returnTo={depotEntryHref(artikel)} />;
  }
  const t = catalogCopy[locale];
  const en = locale === 'en';

  // Het depot is enkel voor posten, werkgroepen en jaarwerkingen (D14).
  if (requestsAsExternal(session)) {
    return (
      <PageShell title={en ? 'Equipment' : 'Materiaal'}>
        <ExternClosed locale={locale} reason="depotOnly" />
      </PageShell>
    );
  }

  const found = await depotEntry(artikel, locale);
  if (!found) notFound();
  const { entry, categoryName } = found;
  const depot = entry.depot!;
  const theirs = en ? 'nl-BE' : undefined;

  return (
    <PageShell
      kicker={<BackLink href={catalogSourceHref('depot')}>{t.backToDepot}</BackLink>}
      title={<span lang={theirs}>{entry.name}</span>}
    >
      <RequestColumns>
        <CatalogEntryBody
          entry={entry}
          categoryName={categoryName}
          locale={locale}
          markers={<DepotMarker locale={locale} />}
        />

        <aside className="self-start">
          <Section>
            <div className="grid gap-4">
              <div className="grid">
                <ButtonLink href={catalogSourceHref('depot', depot.rentMagicId)} icon="plus">
                  {t.requestCta}
                </ButtonLink>
              </div>
              <p className="kit-quiet">{t.requestHint}</p>
              <Facts
                layout="stack"
                items={[
                  { icon: 'box', label: t.maximum, value: entry.max !== null ? t.perTime(entry.max) : t.noMaximum },
                  {
                    icon: 'building',
                    label: t.counters,
                    value:
                      depot.warehouses.length > 0 ? (
                        <ul lang={theirs}>
                          {depot.warehouses.map((warehouse) => (
                            <li key={warehouse}>{warehouse}</li>
                          ))}
                        </ul>
                      ) : (
                        t.noCounter
                      ),
                  },
                  { icon: 'hash', label: t.number, value: depot.rentMagicId },
                ]}
              />
              <ProvinceLink href={depot.itemUrl} note={t.opensElsewhere}>
                {t.viewOnSite}
              </ProvinceLink>
              <p className="kit-quiet border-t border-vtk-navy/10 pt-4">{t.detailIntro}</p>
            </div>
          </Section>
        </aside>
      </RequestColumns>
    </PageShell>
  );
}
