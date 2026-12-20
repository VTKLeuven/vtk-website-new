import type { ReactNode } from 'react';
import type { CatalogEntry } from '@/lib/catalog-entry';
import { ItemGallery } from './[id]/item-gallery';
import { catalogCopy } from './catalog-copy';

/**
 * Het detailvenster van een item, voor elke bron hetzelfde (D15): de foto's,
 * de categorie en merktekens, de beschrijving, de eigenschappen en de
 * bijlagen. Wat enkel bij één bron hoort (de set, vaak samen aangevraagd, de
 * balies van de provincie), zet de pagina er zelf onder of naast.
 *
 * Een artikel van de provincie krijgt hier wat de sync ervan bewaart
 * (`provincieItemToCatalogEntry`): zijn foto's, de beschrijving, de
 * eigenschappen (bij een set per onderdeel) en de handleidingen.
 */

type EntryProperty = CatalogEntry['properties'][number];

/** Opeenvolgende eigenschappen van hetzelfde onderdeel samen; zonder onderdelen één groep zonder titel. */
function propertyGroups(properties: EntryProperty[]): Array<{ title: string | null; rows: EntryProperty[] }> {
  const groups: Array<{ title: string | null; rows: EntryProperty[] }> = [];
  for (const property of properties) {
    const title = property.group ?? null;
    const last = groups.at(-1);
    if (last && last.title === title) last.rows.push(property);
    else groups.push({ title, rows: [property] });
  }
  return groups;
}

function PropertyList({ rows, lang }: { rows: EntryProperty[]; lang: string | undefined }) {
  return (
    <dl lang={lang} className="mt-3 divide-y divide-vtk-navy/10">
      {rows.map((property, index) => (
        <div key={`${property.label}-${index}`} className="grid gap-1 py-2.5 sm:grid-cols-2">
          <dt className="text-sm text-vtk-muted">{property.label}</dt>
          <dd className="text-sm font-medium text-vtk-ink">{property.value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function CatalogEntryBody({
  entry,
  categoryName,
  markers,
  locale,
  children,
}: {
  entry: CatalogEntry;
  categoryName: string | null;
  /** Kleine merktekens naast de categorie (Set, Depot). */
  markers?: ReactNode;
  locale: 'nl' | 'en';
  /** Wat enkel deze bron heeft, onder de gedeelde blokken. */
  children?: ReactNode;
}) {
  const t = catalogCopy[locale];
  // Een naam en een tekst van de provincie zijn Nederlandstalig.
  const theirs = entry.source === 'depot' && locale === 'en' ? 'nl-BE' : undefined;
  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-[18px] border border-vtk-navy/10 bg-vtk-surface">
        <ItemGallery name={entry.name} photos={entry.photos} categoryName={categoryName} />
        <div className="p-6">
          <div className="flex flex-wrap items-center gap-2">
            {categoryName ? (
              <span lang={theirs} className="rounded-full bg-vtk-paper-2 px-2.5 py-0.5 text-xs font-medium text-vtk-navy">
                {categoryName}
              </span>
            ) : null}
            {markers}
          </div>
          {entry.subtitle ? (
            <p lang={theirs} className="mt-3 text-sm font-medium text-vtk-muted">
              {entry.subtitle}
            </p>
          ) : null}
          {entry.description ? (
            <p lang={theirs} className="mt-3 whitespace-pre-line leading-7 text-vtk-body">
              {entry.description}
            </p>
          ) : null}
        </div>
      </section>

      {entry.properties.length > 0 ? (
        <section className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
          <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">{t.properties}</h2>
          {propertyGroups(entry.properties).map((group, index) =>
            group.title ? (
              <div key={`${group.title}-${index}`} className="mt-5 first-of-type:mt-3">
                <h3 lang={theirs} className="text-sm font-semibold text-vtk-ink">
                  {group.title}
                </h3>
                <PropertyList rows={group.rows} lang={theirs} />
              </div>
            ) : (
              <PropertyList key={`zonder-${index}`} rows={group.rows} lang={theirs} />
            )
          )}
        </section>
      ) : null}

      {entry.downloads.length > 0 ? (
        <section className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
          <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">{t.downloads}</h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {entry.downloads.map((download) => (
              <li key={download.href}>
                <a
                  href={download.href}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-[14px] border border-vtk-navy/10 px-4 py-3 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/30"
                >
                  <span lang={theirs}>{download.label}</span>
                  <span aria-hidden>↓</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {children}
    </div>
  );
}
