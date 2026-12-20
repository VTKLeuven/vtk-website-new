/**
 * Een artikel uit het depot van de provincie (`ProvincieItem`) als item van de
 * catalogus op /materiaal (D15). Apart van `lib/catalog-entry.ts`, dat ook in
 * de browser draait: dit leest de kolommen van de sync en hoeft daar niet mee.
 *
 * Puur, zonder database: `depotCatalogue()` in `lib/uitleen-server/depot.ts`
 * leest de rijen. Getest in `test/catalog-entry.test.ts`.
 */

import type { Prisma } from '@prisma/client';
import { brandAndModel } from './provincie/parse';
import { buildProvincieContent, type ProvincieItemContent } from './provincie/content';
import { bucketPhoto, depotEntryHref, type CatalogEntry, type CatalogEntryCategory, type CatalogPhoto } from './catalog-entry';

/**
 * De kolommen van `ProvincieItem` die een lid te zien krijgt. Bewust geen
 * `periodPrices` (D14): wat niet geselecteerd wordt, staat ook niet in de HTML.
 */
export const PROVINCIE_ENTRY_SELECT = {
  id: true,
  rentMagicId: true,
  name: true,
  subtitle: true,
  brand: true,
  categoryId: true,
  categoryName: true,
  warehouses: true,
  maxPerCustomer: true,
  imageUrl: true,
  itemUrl: true,
  description: true,
  imageSources: true,
} satisfies Prisma.ProvincieItemSelect;

export type ProvincieEntryRow = Prisma.ProvincieItemGetPayload<{ select: typeof PROVINCIE_ENTRY_SELECT }>;

/**
 * Voor het detailvenster ook de eigenschappen en de bijlagen. De lijst laadt
 * ze niet: die toont ze niet, en het zijn er per artikel tientallen.
 */
export const PROVINCIE_DETAIL_SELECT = {
  ...PROVINCIE_ENTRY_SELECT,
  properties: true,
  attachments: true,
} satisfies Prisma.ProvincieItemSelect;

export type ProvincieDetailRow = Prisma.ProvincieItemGetPayload<{ select: typeof PROVINCIE_DETAIL_SELECT }>;

/** Wat de mapping van de inhoud gebruikt; `buildProvincieContent` maakt het. */
export type DepotEntryContent = Pick<
  ProvincieItemContent,
  'photoKeys' | 'fallbackImageUrl' | 'description' | 'propertyGroups' | 'downloads'
>;

/** Hoeveel tekens van de beschrijving een kaart meekrijgt; ze toont er twee regels van. */
export const LIST_DESCRIPTION_CHARS = 200;

/**
 * De beschrijving als één regel voor een kaart: lijstjes en regeleinden worden
 * spaties, en na `LIST_DESCRIPTION_CHARS` tekens stopt ze op een woordgrens. Zo
 * draagt /materiaal niet de volledige tekst van elk artikel mee.
 */
export function descriptionExcerpt(text: string | null, max = LIST_DESCRIPTION_CHARS): string | null {
  if (!text) return null;
  const flat = text
    .split('\n')
    .map((line) => line.replace(/^\s*- /, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ');
  if (!flat) return null;
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, '')}…`;
}

/** De foto's: de kopieën in onze bucket, anders de ene foto bij de provincie (zonder referrer). */
function depotPhotos(content: Pick<DepotEntryContent, 'photoKeys' | 'fallbackImageUrl'>): CatalogPhoto[] {
  if (content.photoKeys.length > 0) return content.photoKeys.map(bucketPhoto);
  return content.fallbackImageUrl
    ? [{ src: content.fallbackImageUrl, thumbSrc: content.fallbackImageUrl, external: true }]
    : [];
}

/**
 * Een artikel van de provincie als item van de catalogus: de enige plek waar
 * een `ProvincieItem` die vorm krijgt.
 *
 * `content` is wat de sync van het artikel bewaart (`buildProvincieContent`):
 * de foto's in onze bucket, de beschrijving, de eigenschappen per onderdeel en
 * de handleidingen. Zonder `content` (of zolang de sync de foto's nog niet
 * heeft) is de foto de ene foto bij RentMagic, zonder referrer.
 */
export function provincieItemToCatalogEntry(row: ProvincieEntryRow, content?: DepotEntryContent): CatalogEntry {
  const subtitle = brandAndModel(row);
  return {
    source: 'depot',
    id: row.id,
    name: row.name,
    subtitle: subtitle || null,
    description: content?.description ?? null,
    photos: depotPhotos(content ?? { photoKeys: [], fallbackImageUrl: row.imageUrl }),
    properties: (content?.propertyGroups ?? []).flatMap((group) =>
      group.properties.map((property) => ({ label: property.label, value: property.value, group: group.title }))
    ),
    // Hun eigen bestand, in een nieuw tabblad en zonder referrer (het detailvenster).
    downloads: (content?.downloads ?? []).map((download) => ({ label: download.label, href: download.url })),
    href: depotEntryHref(row.rentMagicId),
    // `NULL` is bij de provincie "geen maximum" (zij zeggen 0).
    max: row.maxPerCustomer !== null && row.maxPerCustomer > 0 ? row.maxPerCustomer : null,
    loods: null,
    depot: { rentMagicId: row.rentMagicId, warehouses: row.warehouses, itemUrl: row.itemUrl },
  };
}

/**
 * Een artikel voor de lijst: zijn foto's en het begin van de beschrijving,
 * zonder eigenschappen of bijlagen. `stored`: per bron de key in onze bucket
 * (`storedImageKeys` in `lib/provincie/server.ts`).
 */
export function depotListEntry(row: ProvincieEntryRow, stored: ReadonlyMap<string, string>): CatalogEntry {
  const content = buildProvincieContent(
    { ...row, description: descriptionExcerpt(row.description), properties: [], attachments: [] },
    stored,
    'nl'
  );
  return provincieItemToCatalogEntry(row, content);
}

/** De categorie van een artikel van de provincie; een artikel zonder categorie valt onder "Overig". */
export function depotCategoryKey(row: Pick<ProvincieEntryRow, 'categoryId' | 'categoryName'>): { id: string; name: string } {
  if (row.categoryName) return { id: `depot-${row.categoryId ?? row.categoryName}`, name: row.categoryName };
  return { id: 'depot-overig', name: 'Overig' };
}

/** Het depot per categorie, in de volgorde van de rijen (de query sorteert al op categorie en naam). */
export function depotRowsToCategories(
  rows: ProvincieEntryRow[],
  stored: ReadonlyMap<string, string> = new Map()
): CatalogEntryCategory[] {
  const categories = new Map<string, CatalogEntryCategory>();
  for (const row of rows) {
    const key = depotCategoryKey(row);
    const category = categories.get(key.id) ?? { id: key.id, name: key.name, items: [] };
    category.items.push(depotListEntry(row, stored));
    categories.set(key.id, category);
  }
  return [...categories.values()];
}

