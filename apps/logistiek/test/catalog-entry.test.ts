import { describe, expect, it } from 'vitest';
import {
  catalogSourceHref,
  depotEntryHref,
  entryMax,
  loodsCatalogToEntries,
  NO_MAX,
  parseCatalogSource,
} from '../lib/catalog-entry';
import { depotRowsToCategories, provincieItemToCatalogEntry, type ProvincieEntryRow } from '../lib/depot-entry';
import { brandAndModel } from '../lib/provincie/parse';

/** De vorm van de catalogus op /materiaal: de loods en het depot als één soort item (D15). */

const row = (over: Partial<ProvincieEntryRow> = {}): ProvincieEntryRow => ({
  id: 'p1',
  rentMagicId: 'TENT 3X3',
  name: 'Partytent 3x3',
  subtitle: 'Pro',
  brand: 'Vango',
  categoryId: 1,
  categoryName: 'Tenten',
  warehouses: ['Leuven', 'Vilvoorde'],
  maxPerCustomer: 2,
  imageUrl: 'https://provincievlaamsbrabant.rentmagic.net/foto.jpg',
  itemUrl: 'https://uitleendienst.vlaamsbrabant.be/artikel/tent',
  ...over,
});

describe('bron in de URL', () => {
  it('kent enkel de bronnen uit de lijst; de rest is de loods', () => {
    expect(parseCatalogSource('depot')).toBe('depot');
    expect(parseCatalogSource('loods')).toBe('loods');
    expect(parseCatalogSource('kelder')).toBe('loods');
    expect(parseCatalogSource(['depot'])).toBe('loods');
    expect(parseCatalogSource(undefined)).toBe('loods');
  });

  it('de loods is /materiaal zonder parameter, het artikel gaat mee', () => {
    expect(catalogSourceHref('loods')).toBe('/materiaal');
    expect(catalogSourceHref('depot')).toBe('/materiaal?bron=depot');
    expect(catalogSourceHref('depot', 'TENT 3X3')).toBe('/materiaal?bron=depot&artikel=TENT+3X3');
  });

  it('het detailvenster van een artikel draagt het nummer van de provincie', () => {
    expect(depotEntryHref('TENT 3X3/A')).toBe('/materiaal/depot/TENT%203X3%2FA');
  });
});

describe('een artikel van de provincie als item (provincieItemToCatalogEntry)', () => {
  it('merk en model als tweede regel, de foto zonder referrer, geen prijs of voorraad', () => {
    const entry = provincieItemToCatalogEntry(row());
    expect(entry).toMatchObject({
      source: 'depot',
      id: 'p1',
      name: 'Partytent 3x3',
      subtitle: brandAndModel(row()),
      description: null,
      properties: [],
      downloads: [],
      href: '/materiaal/depot/TENT%203X3',
      max: 2,
      loods: null,
      depot: { rentMagicId: 'TENT 3X3', warehouses: ['Leuven', 'Vilvoorde'] },
    });
    expect(entry.photos).toEqual([
      { src: row().imageUrl, thumbSrc: row().imageUrl, external: true },
    ]);
  });

  it('geen of nul als maximum is geen grens', () => {
    expect(provincieItemToCatalogEntry(row({ maxPerCustomer: null })).max).toBeNull();
    expect(provincieItemToCatalogEntry(row({ maxPerCustomer: 0 })).max).toBeNull();
    expect(entryMax({ max: null })).toBe(NO_MAX);
  });

  it('zonder foto geen foto', () => {
    expect(provincieItemToCatalogEntry(row({ imageUrl: null })).photos).toEqual([]);
  });

  it('per categorie, zonder categorie onder Overig', () => {
    const categories = depotRowsToCategories([
      row({ id: 'a', categoryName: 'Tenten' }),
      row({ id: 'b', categoryName: 'Tenten' }),
      row({ id: 'c', categoryId: null, categoryName: null }),
    ]);
    expect(categories.map((category) => [category.name, category.items.map((item) => item.id)])).toEqual([
      ['Tenten', ['a', 'b']],
      ['Overig', ['c']],
    ]);
  });
});

describe('een item van de loods', () => {
  it('de hoofdfoto eerst, de voorraad als maximum', () => {
    const [category] = loodsCatalogToEntries([
      {
        id: null,
        name: 'Overig',
        items: [
          {
            id: 'i1',
            name: 'Tafel',
            description: null,
            quantity: 5,
            depositCents: 1000,
            priceCents: 0,
            photoKey: 'items/a.jpg',
            photoKeys: ['items/b.jpg', 'items/a.jpg'],
            isSet: false,
            setContents: [],
            alternativeIds: [],
          },
        ],
      },
    ]);
    expect(category.id).toBe('overig');
    const [entry] = category.items;
    expect(entry.photos.map((photo) => photo.external)).toEqual([false, false]);
    expect(entry.photos[0].src).toContain('items/a.jpg');
    expect(entry.photos[1].src).toContain('items/b.jpg');
    expect(entry).toMatchObject({ source: 'loods', max: 5, depot: null, href: '/materiaal/i1' });
  });
});
