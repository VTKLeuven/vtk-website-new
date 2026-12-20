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
import { depotEntryHref, type CatalogEntry, type CatalogEntryCategory } from './catalog-entry';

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
} satisfies Prisma.ProvincieItemSelect;

export type ProvincieEntryRow = Prisma.ProvincieItemGetPayload<{ select: typeof PROVINCIE_ENTRY_SELECT }>;

/**
 * Een artikel van de provincie als item van de catalogus: de enige plek waar
 * een `ProvincieItem` die vorm krijgt.
 *
 * De foto is voorlopig de ene foto die de sync bewaart, als link naar
 * RentMagic (zonder referrer). Beschrijving, eigenschappen en bijlagen blijven
 * leeg tot de sync ze meeneemt; vul ze dan hier in, de kaart en het
 * detailvenster tonen ze vanzelf.
 */
export function provincieItemToCatalogEntry(row: ProvincieEntryRow): CatalogEntry {
  const subtitle = brandAndModel(row);
  return {
    source: 'depot',
    id: row.id,
    name: row.name,
    subtitle: subtitle || null,
    description: null,
    photos: row.imageUrl ? [{ src: row.imageUrl, thumbSrc: row.imageUrl, external: true }] : [],
    properties: [],
    downloads: [],
    href: depotEntryHref(row.rentMagicId),
    // `NULL` is bij de provincie "geen maximum" (zij zeggen 0).
    max: row.maxPerCustomer !== null && row.maxPerCustomer > 0 ? row.maxPerCustomer : null,
    loods: null,
    depot: { rentMagicId: row.rentMagicId, warehouses: row.warehouses, itemUrl: row.itemUrl },
  };
}

/** De categorie van een artikel van de provincie; een artikel zonder categorie valt onder "Overig". */
export function depotCategoryKey(row: Pick<ProvincieEntryRow, 'categoryId' | 'categoryName'>): { id: string; name: string } {
  if (row.categoryName) return { id: `depot-${row.categoryId ?? row.categoryName}`, name: row.categoryName };
  return { id: 'depot-overig', name: 'Overig' };
}

/** Het depot per categorie, in de volgorde van de rijen (de query sorteert al op categorie en naam). */
export function depotRowsToCategories(rows: ProvincieEntryRow[]): CatalogEntryCategory[] {
  const categories = new Map<string, CatalogEntryCategory>();
  for (const row of rows) {
    const key = depotCategoryKey(row);
    const category = categories.get(key.id) ?? { id: key.id, name: key.name, items: [] };
    category.items.push(provincieItemToCatalogEntry(row));
    categories.set(key.id, category);
  }
  return [...categories.values()];
}

