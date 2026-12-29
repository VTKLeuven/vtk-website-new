import type { ReactNode } from 'react';
import { CategoryIcon } from '@/components/category-thumb';
import { TheokotThumb } from '@/components/theokot-drawing';
import { ButtonAnchor, Section, Tag, Tile } from '@/components/kit';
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
    <dl lang={lang} className="divide-y divide-vtk-navy/10">
      {rows.map((property, index) => (
        <div key={`${property.label}-${index}`} className="grid gap-x-4 gap-y-0.5 py-2.5 @md:grid-cols-2">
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
  const drawn = entry.source === 'theokot' && entry.photos.length === 0;
  return (
    <div className="grid min-w-0 content-start gap-[22px]">
      <section className="kit-card overflow-hidden p-0!">
        <ItemGallery name={entry.name} photos={entry.photos} cutout={entry.source === 'depot'} locale={locale} />
        {/* Het Theokot heeft per item een eigen tekening, en die zegt wel iets
            over het item: ze staat dus op de plaats van de foto. */}
        {drawn ? (
          <div className="aspect-[16/7] w-full">
            <TheokotThumb name={entry.name} categoryName={categoryName} />
          </div>
        ) : null}
        <div className="grid gap-3 p-5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Zonder foto de tekening van de categorie, klein: een leeg vlak van
                een half scherm hoog zegt niets over het item. */}
            {entry.photos.length === 0 && !drawn ? (
              <Tile>
                <CategoryIcon categoryName={categoryName} />
              </Tile>
            ) : null}
            {categoryName ? (
              <Tag>
                <span lang={theirs}>{categoryName}</span>
              </Tag>
            ) : null}
            {markers}
          </div>
          {entry.subtitle ? (
            <p lang={theirs} className="font-semibold text-vtk-ink">
              {entry.subtitle}
            </p>
          ) : null}
          {entry.description ? (
            <p lang={theirs} className="max-w-[72ch] text-[15px] leading-7 whitespace-pre-line text-vtk-body">
              {entry.description}
            </p>
          ) : (
            <p className="kit-quiet">{t.noDescription}</p>
          )}
        </div>
      </section>

      {entry.properties.length > 0 ? (
        <Section title={t.properties}>
          <div className="@container grid gap-5">
            {propertyGroups(entry.properties).map((group, index) =>
              group.title ? (
                <div key={`${group.title}-${index}`}>
                  <h3 lang={theirs} className="text-sm font-semibold text-vtk-ink">
                    {group.title}
                  </h3>
                  <PropertyList rows={group.rows} lang={theirs} />
                </div>
              ) : (
                <PropertyList key={`zonder-${index}`} rows={group.rows} lang={theirs} />
              )
            )}
          </div>
        </Section>
      ) : null}

      {entry.downloads.length > 0 ? (
        <Section title={t.downloads}>
          <div className="flex flex-wrap gap-2">
            {entry.downloads.map((download) => (
              <ButtonAnchor
                key={download.href}
                href={download.href}
                target="_blank"
                rel="noreferrer"
                variant="light"
                size="small"
                icon="download"
              >
                <span lang={theirs} className="whitespace-normal py-1.5 text-left">
                  {download.label}
                </span>
              </ButtonAnchor>
            ))}
          </div>
        </Section>
      ) : null}

      {children}
    </div>
  );
}
