import { describe, expect, it } from 'vitest';
import {
  catalogSourceHref,
  depotEntryHref,
  entryMax,
  loodsCatalogToEntries,
  NO_MAX,
  parseCatalogSource,
} from '../lib/catalog-entry';
import {
  depotListEntry,
  depotRowsToCategories,
  descriptionExcerpt,
  LIST_DESCRIPTION_CHARS,
  provincieItemToCatalogEntry,
  type ProvincieEntryRow,
} from '../lib/depot-entry';
import { buildProvincieContent } from '../lib/provincie/content';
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
  description: null,
  imageSources: [],
  ...over,
});

const SRC_A = 'https://provincievlaamsbrabant.rentmagic.net/api/v2/shop/items/011001/image/i1';
const SRC_B = 'https://provincievlaamsbrabant.rentmagic.net/api/v2/shop/items/011020/image/i2';

describe('bron in de URL', () => {
  it('kent enkel de bronnen uit de lijst; de rest is de loods', () => {
    expect(parseCatalogSource('depot')).toBe('depot');
    expect(parseCatalogSource('loods')).toBe('loods');
    expect(parseCatalogSource('theokot')).toBe('theokot');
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

  it('een model dat als HTML binnenkwam, staat er als gewone tekst', () => {
    const entry = provincieItemToCatalogEntry(
      row({ brand: 'Bose', subtitle: '<p><span style="color:rgb(33,37,41);">Bose S1&nbsp;PRO &amp; S1 PRO +</span></p>' })
    );
    expect(entry.subtitle).toBe('Bose S1 PRO & S1 PRO +');
    expect(brandAndModel({ brand: null, subtitle: '<p></p>' })).toBe('');
  });

  it('geen of nul als maximum is geen grens', () => {
    expect(provincieItemToCatalogEntry(row({ maxPerCustomer: null })).max).toBeNull();
    expect(provincieItemToCatalogEntry(row({ maxPerCustomer: 0 })).max).toBeNull();
    expect(entryMax({ max: null })).toBe(NO_MAX);
  });

  it('zonder foto geen foto', () => {
    expect(provincieItemToCatalogEntry(row({ imageUrl: null })).photos).toEqual([]);
  });

  it("de kopieën in onze bucket in de volgorde van de shop, zonder referrer-regel; de foto bij RentMagic pas als er geen kopie is", () => {
    const withCopies = row({ imageSources: [SRC_A, SRC_B] });
    const stored = new Map([
      [SRC_B, 'provincie/items/011020/i2.jpg'],
      [SRC_A, 'provincie/items/011001/i1.jpg'],
    ]);
    const entry = provincieItemToCatalogEntry(withCopies, buildProvincieContent({ ...withCopies, properties: [], attachments: [] }, stored, 'nl'));
    expect(entry.photos.map((photo) => [photo.src, photo.external])).toEqual([
      ['/api/media/provincie/items/011001/i1.jpg', false],
      ['/api/media/provincie/items/011020/i2.jpg', false],
    ]);

    const noCopyYet = provincieItemToCatalogEntry(
      withCopies,
      buildProvincieContent({ ...withCopies, properties: [], attachments: [] }, new Map(), 'nl')
    );
    expect(noCopyYet.photos).toEqual([{ src: row().imageUrl, thumbSrc: row().imageUrl, external: true }]);
  });

  it('het detailvenster: beschrijving, eigenschappen per onderdeel in de taal van de lezer, handleidingen als hun eigen bestand', () => {
    const detail = {
      ...row({ description: 'Grote tent.\n- 4 palen\n- 1 zeil' }),
      properties: [
        { group: null, name: 'Breedte (m)', value: 3 },
        { group: 'Zeil', name: 'Waterdicht', value: true },
        { group: 'Zeil', name: 'Gewicht (kg)', value: 6.5 },
      ],
      attachments: [
        { id: '143', label: 'Handleiding', fileName: 'Handleiding.pdf', sizeBytes: 1000, url: 'https://provincievlaamsbrabant.rentmagic.net/Uploads/Item/Handleiding.pdf' },
      ],
    };
    const entry = provincieItemToCatalogEntry(detail, buildProvincieContent(detail, new Map(), 'en'));
    expect(entry.description).toBe('Grote tent.\n- 4 palen\n- 1 zeil');
    expect(entry.properties).toEqual([
      { label: 'Breedte (m)', value: '3', group: null },
      { label: 'Waterdicht', value: 'Yes', group: 'Zeil' },
      { label: 'Gewicht (kg)', value: '6.5', group: 'Zeil' },
    ]);
    expect(entry.downloads).toEqual([
      { label: 'Handleiding', href: 'https://provincievlaamsbrabant.rentmagic.net/Uploads/Item/Handleiding.pdf' },
    ]);
  });

  it('de lijst krijgt het begin van de beschrijving op één regel, en geen eigenschappen of bijlagen', () => {
    const entry = depotListEntry(row({ description: 'Kleine luidspreker.\nTe gebruiken bij:\n- projectoren\n- laptops' }), new Map());
    expect(entry.description).toBe('Kleine luidspreker. Te gebruiken bij: projectoren laptops');
    expect(entry.properties).toEqual([]);
    expect(entry.downloads).toEqual([]);
  });

  it('een lange beschrijving stopt op een woordgrens', () => {
    const long = Array.from({ length: 80 }, (_, i) => `woord${i}`).join(' ');
    const excerpt = descriptionExcerpt(long)!;
    expect(excerpt.length).toBeLessThanOrEqual(LIST_DESCRIPTION_CHARS + 1);
    expect(excerpt.endsWith('…')).toBe(true);
    expect(long.startsWith(excerpt.slice(0, -1))).toBe(true);
    expect(long.charAt(excerpt.length - 1)).toBe(' ');
    expect(descriptionExcerpt(null)).toBeNull();
    expect(descriptionExcerpt('\n- \n')).toBeNull();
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
