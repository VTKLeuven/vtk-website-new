import { notFound } from 'next/navigation';
import Link from '@vtk/ui/link';
import { LoginGate } from '@/components/login-gate';
import { PageShell } from '@/components/page-shell';
import { ExternClosed } from '@/components/extern-closed';
import { LogisticsIcon } from '@/components/logistics-icon';
import { getSession, requestsAsExternal } from '@/lib/session';
import { copy, getLocale } from '@/lib/i18n';
import { depotEntry } from '@/lib/uitleen-server';
import { catalogSourceHref, depotEntryHref } from '@/lib/catalog-entry';
import { localizedTitle } from '@/lib/page-title';
import { CatalogEntryBody } from '../../catalog-entry-detail';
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
      kicker={
        <Link href={catalogSourceHref('depot')} className="hover:underline">
          ← {t.backToDepot}
        </Link>
      }
      title={<span lang={theirs}>{entry.name}</span>}
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <CatalogEntryBody
          entry={entry}
          categoryName={categoryName}
          locale={locale}
          markers={<DepotMarker locale={locale} />}
        />

        <aside className="h-fit rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
          <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-vtk-muted">{t.maximum}</dt>
            <dd className="font-medium text-vtk-ink">{entry.max !== null ? t.perTime(entry.max) : t.noMaximum}</dd>
            <dt className="text-vtk-muted">{t.counters}</dt>
            <dd className="font-medium text-vtk-ink">
              {depot.warehouses.length > 0 ? (
                <ul lang={theirs}>
                  {depot.warehouses.map((warehouse) => (
                    <li key={warehouse}>{warehouse}</li>
                  ))}
                </ul>
              ) : (
                t.noCounter
              )}
            </dd>
            <dt className="text-vtk-muted">{t.number}</dt>
            <dd className="font-medium tabular-nums text-vtk-ink">{depot.rentMagicId}</dd>
          </dl>
          <a
            href={depot.itemUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-flex min-h-6 items-start gap-1 text-sm font-medium text-vtk-ink underline underline-offset-2 hover:no-underline"
          >
            <span>{t.viewOnSite}</span>
            <LogisticsIcon name="external" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="sr-only"> {t.opensElsewhere}</span>
          </a>

          <p className="mt-4 text-sm leading-6 text-vtk-muted">{t.detailIntro}</p>
          <Link
            href={catalogSourceHref('depot', depot.rentMagicId)}
            className="mt-5 inline-flex w-full items-center justify-center rounded-full bg-vtk-ink px-5 py-2.5 text-sm font-semibold text-vtk-on-emphasis transition hover:bg-vtk-navy"
          >
            {t.requestCta}
          </Link>
          <p className="mt-2 text-xs leading-5 text-vtk-muted">{t.requestHint}</p>
        </aside>
      </div>
    </PageShell>
  );
}
