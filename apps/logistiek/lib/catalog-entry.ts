/**
 * Eén vorm voor alles wat je op /materiaal kan aanvragen, ongeacht waar het
 * vandaan komt (D15): materiaal uit onze loods, artikels uit het depot van de
 * provincie, en het materiaal van het Theokot. De kaart, de lijstrij, het detailvenster en "Jouw aanvraag" lezen
 * enkel deze vorm, zodat een artikel van de provincie eruitziet en werkt zoals
 * een item van VTK, en een volgende bron enkel een eigen omzetting nodig heeft.
 *
 * Puur en zonder `server-only`: het aanvraagformulier in de browser leest
 * deze vorm. Een artikel van de provincie krijgt ze in `lib/depot-entry.ts`,
 * dat enkel de server laadt. Getest in `test/catalog-entry.test.ts`.
 */

import { mediaUrl, thumbUrl } from './photo-url';

/**
 * De bronnen, in de volgorde van de keuze boven de zoekbalk. Een nieuwe bron
 * (een ander depot) komt hier bij, met een eigen omzetting naar `CatalogEntry`.
 */
export const CATALOG_SOURCES = ['loods', 'depot', 'theokot'] as const;
export type CatalogSourceKey = (typeof CATALOG_SOURCES)[number];

/** De standaardbron: ons eigen materiaal. */
export const DEFAULT_SOURCE: CatalogSourceKey = 'loods';

/** `?bron=depot` uit de URL; alles wat geen bron is, wordt de loods. */
export function parseCatalogSource(value: unknown): CatalogSourceKey {
  return typeof value === 'string' && (CATALOG_SOURCES as readonly string[]).includes(value)
    ? (value as CatalogSourceKey)
    : DEFAULT_SOURCE;
}

/** De catalogus op die bron: de loods zonder parameter, zodat `/materiaal` de gewone link blijft. */
export function catalogSourceHref(source: CatalogSourceKey, artikel?: string | null): string {
  const params = new URLSearchParams();
  if (source !== DEFAULT_SOURCE) params.set('bron', source);
  if (artikel) params.set('artikel', artikel);
  const query = params.toString();
  return query ? `/materiaal?${query}` : '/materiaal';
}

/**
 * Een foto, al als adres. `external`: de foto staat op een andere site (de
 * provincie) en laadt zonder referrer; een foto in onze bucket niet.
 */
export type CatalogPhoto = { src: string; thumbSrc: string; external: boolean };

export type CatalogEntry = {
  source: CatalogSourceKey;
  /** De id in de eigen tabel: `UitleenItem.id` of `ProvincieItem.id`. */
  id: string;
  name: string;
  /** Een tweede regel onder de naam (bij de provincie: merk en model). */
  subtitle: string | null;
  description: string | null;
  photos: CatalogPhoto[];
  /**
   * Het detailvenster; de catalogus laadt ze niet mee (leeg in de lijst).
   * `group`: het onderdeel waar de eigenschap bij hoort (een set van de
   * provincie geeft ze per onderdeel); opeenvolgende met dezelfde groep horen
   * samen.
   */
  properties: Array<{ label: string; value: string; group?: string | null }>;
  downloads: Array<{ label: string; href: string }>;
  /** Het detailvenster van dit item. */
  href: string;
  /** Hoeveel je er hoogstens in één aanvraag zet; `null` = geen grens. */
  max: number | null;
  /** Wat materiaal van VTK heeft (de loods en het Theokot); `null` bij de provincie. */
  loods: {
    /** Onze voorraad. */
    quantity: number;
    depositCents: number;
    priceCents: number;
    isSet: boolean;
    setContents: Array<{ label: string; quantity: number }>;
    alternativeIds: string[];
  } | null;
  /**
   * Wat enkel een artikel van de provincie heeft. Geen prijzen (D14) en geen
   * voorraad: die kennen we niet, en per artikel live vragen doen we niet.
   */
  depot: {
    rentMagicId: string;
    warehouses: string[];
    itemUrl: string;
  } | null;
};

export type CatalogEntryCategory = { id: string; name: string; items: CatalogEntry[] };

/** Eén bron met haar categorieën, zoals het aanvraagformulier ze krijgt. */
export type CatalogSource = { key: CatalogSourceKey; categories: CatalogEntryCategory[] };

// ---------------------------------------------------------------------------
// De loods
// ---------------------------------------------------------------------------

/** Een item van de loods zoals `getCatalog` het geeft (`CatalogItem`), plus wat de detailpagina erbij laadt. */
export type LoodsItemRow = {
  id: string;
  name: string;
  description: string | null;
  quantity: number;
  depositCents: number;
  priceCents: number;
  photoKey: string | null;
  photoKeys: string[];
  isSet: boolean;
  setContents: Array<{ label: string; quantity: number }>;
  alternativeIds: string[];
  properties?: Array<{ label: string; value: string }>;
  downloads?: Array<{ label: string; key: string }>;
};

/** Een foto in onze bucket: de thumbnail voor het rooster als die er is. */
export function bucketPhoto(key: string): CatalogPhoto {
  return { src: mediaUrl(key), thumbSrc: thumbUrl(key), external: false };
}

/** Een item van VTK zelf; `source` zegt of het van Logistiek of van het Theokot is. */
export function loodsItemToCatalogEntry(item: LoodsItemRow, source: 'loods' | 'theokot' = 'loods'): CatalogEntry {
  // De hoofdfoto eerst, dan de rest zonder ze twee keer te tonen.
  const keys = [...(item.photoKey ? [item.photoKey] : []), ...item.photoKeys.filter((key) => key !== item.photoKey)];
  return {
    source,
    id: item.id,
    name: item.name,
    subtitle: null,
    description: item.description,
    photos: keys.map(bucketPhoto),
    properties: (item.properties ?? []).map(({ label, value }) => ({ label, value })),
    downloads: (item.downloads ?? []).map((download) => ({ label: download.label, href: mediaUrl(download.key) })),
    href: `/materiaal/${item.id}`,
    max: item.quantity,
    loods: {
      quantity: item.quantity,
      depositCents: item.depositCents,
      priceCents: item.priceCents,
      isSet: item.isSet,
      setContents: item.setContents,
      alternativeIds: item.alternativeIds,
    },
    depot: null,
  };
}

/** De loods of het Theokot per categorie (`getCatalog`) als bron voor het formulier. */
export function loodsCatalogToEntries(
  catalog: Array<{ id: string | null; name: string; items: LoodsItemRow[] }>,
  source: 'loods' | 'theokot' = 'loods'
): CatalogEntryCategory[] {
  return catalog.map((category) => ({
    id: category.id ?? 'overig',
    name: category.name,
    items: category.items.map((item) => loodsItemToCatalogEntry(item, source)),
  }));
}

// ---------------------------------------------------------------------------
// Het depot van de provincie
// ---------------------------------------------------------------------------

/** Het detailvenster van een artikel uit het depot. Het nummer van de provincie, want dat is wat `?artikel=` ook kent. */
export function depotEntryHref(rentMagicId: string): string {
  return `/materiaal/depot/${encodeURIComponent(rentMagicId)}`;
}

// ---------------------------------------------------------------------------
// Grenzen
// ---------------------------------------------------------------------------

/** Zonder grens: een bovengrens tegen tikfouten in het aantalveld. */
export const NO_MAX = 999;

/** De bovengrens voor het aantalveld en de plusknop. */
export function entryMax(entry: Pick<CatalogEntry, 'max'>): number {
  return entry.max ?? NO_MAX;
}
