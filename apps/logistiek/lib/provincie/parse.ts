/**
 * De publieke JSON van RentMagic (de webshop van de provinciale uitleendienst
 * Vlaams-Brabant) omzetten naar onze rijen. Puur: geen fetch, geen database.
 *
 * Elke functie neemt `unknown` en leest veld per veld. Hun API is niet van ons
 * en verandert zonder aankondiging; een veld dat ontbreekt of een ander type
 * heeft, wordt `null` of valt weg, nooit een crash halfweg de nacht. Zie
 * docs/provincie-uitleendienst.md voor de vorm van elk antwoord.
 */

/** De API van RentMagic: daar komt de JSON vandaan, en de foto's. */
export const RENTMAGIC_ORIGIN = 'https://provincievlaamsbrabant.rentmagic.net';

/** De webshop zelf: daar staat een artikel voor een mens. */
export const SHOP_ORIGIN = 'https://uitleendienst.vlaamsbrabant.be';

/**
 * De volgorde waarin de balies op het scherm staan: zoals de provincie ze zelf
 * opsomt, Leuven eerst. Een balie die er later bijkomt, komt alfabetisch achteraan.
 */
export const WAREHOUSE_ORDER = ['Leuven', 'Bekkevoort', 'Asse'];

export type ProvincieCategory = {
  id: number;
  name: string;
  parentId: number | null;
  ranking: number;
};

export type ProvinciePeriodPrice = {
  /** De sleutel bij RentMagic ("Week", "Weekend"). */
  period: string;
  /** Wat de shop toont. */
  label: string;
  /** Inclusief btw, afgerond op een cent. */
  cents: number;
};

/** Eén artikel zoals het in `ProvincieItem` komt, zonder de tijdstempels. */
export type ParsedProvincieItem = {
  rentMagicId: string;
  slug: string | null;
  name: string;
  subtitle: string | null;
  brand: string | null;
  categoryId: number | null;
  categoryName: string | null;
  subcategoryId: number | null;
  subcategoryName: string | null;
  warehouses: string[];
  periodPrices: ProvinciePeriodPrice[];
  maxPerCustomer: number | null;
  maxReservationDays: number | null;
  imageUrl: string | null;
  itemUrl: string;
};

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed.length > 0 ? trimmed : null;
}

function int(value: unknown): number | null {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? Math.trunc(number) : null;
}

/** `{ Collection: [...] }`, de verpakking van elk lijstantwoord. */
function collection(json: unknown): unknown[] {
  if (!isObject(json) || !Array.isArray(json.Collection)) return [];
  return json.Collection;
}

/**
 * `GET /api/v2/shop/warehouse`: de uitleenbalies die de shop toont.
 *
 * Enkel wat `IsVisible` niet uitdrukkelijk op `false` zet. Een artikel noemt ook
 * interne magazijnen ("Reserve magazijn") in zijn `WarehouseIDs`; die staan
 * hier niet in, en zo vallen ze verderop weg.
 */
export function parseWarehouses(json: unknown): string[] {
  const ids = collection(json).flatMap((row) => {
    if (!isObject(row) || row.IsVisible === false) return [];
    const id = text(row.WarehouseID);
    return id ? [id] : [];
  });
  return sortWarehouses(ids);
}

function folded(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

/** Merk en model op één regel; "Kenwood, Kenwood KMC45" wordt "Kenwood KMC45". */
export function brandAndModel(row: { brand: string | null; subtitle: string | null }): string {
  if (row.brand && row.subtitle && folded(row.subtitle).includes(folded(row.brand))) return row.subtitle;
  return [row.brand, row.subtitle].filter(Boolean).join(', ');
}

export function sortWarehouses(ids: Iterable<string>): string[] {
  const unique = [...new Set(ids)];
  const rank = (id: string) => {
    const index = WAREHOUSE_ORDER.indexOf(id);
    return index === -1 ? WAREHOUSE_ORDER.length : index;
  };
  return unique.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'nl'));
}

/** `GET /api/v2/shop/categories`: alle categorieën, hoofd- en subcategorieën door elkaar. */
export function parseCategories(json: unknown): ProvincieCategory[] {
  return collection(json).flatMap((row) => {
    if (!isObject(row)) return [];
    const id = int(row.CategoryID);
    const name = text(row.Description);
    if (id === null || !name) return [];
    return [{ id, name, parentId: int(row.ParentCategoryID), ranking: int(row.Ranking) ?? id }];
  });
}

/**
 * De categorieën zonder ouder, in de volgorde van de shop.
 *
 * Een hoofdcategorie opvragen geeft ook de artikels van haar subcategorieën:
 * categorie 20 gaf 63 artikels, allemaal uit 2010, 2020, 2030 of 2040. Per
 * hoofdcategorie vragen is dus volledig, en een stuk minder aanvragen dan per
 * subcategorie.
 */
export function topLevelCategories(categories: ProvincieCategory[]): ProvincieCategory[] {
  return categories
    .filter((category) => category.parentId === null)
    .sort((a, b) => a.ranking - b.ranking || a.id - b.id);
}

/** `GET /api/v3/shop/items?category=...`: één pagina. `total` is het totaal over alle pagina's. */
export function parseItemsPage(json: unknown): { items: unknown[]; total: number | null } {
  return { items: collection(json), total: isObject(json) ? int(json.Total) : null };
}

/** Een pad van RentMagic (`/api/v2/shop/items/201001/image/i63388`) als absolute URL. */
export function absoluteRentMagicUrl(path: string): string | null {
  try {
    const url = new URL(path, RENTMAGIC_ORIGIN);
    // Een volledige URL naar een ander domein nemen we niet over: we linken
    // enkel naar de foto's van RentMagic zelf, en de CSP laat ook niets anders toe.
    return url.origin === RENTMAGIC_ORIGIN ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Het artikel in de webshop. De shop zoekt op slug en valt terug op het ID. */
export function shopItemUrl(input: { slug: string | null; rentMagicId: string }): string {
  return `${SHOP_ORIGIN}/product/details/${encodeURIComponent(input.slug ?? input.rentMagicId)}`;
}

function periodPrices(value: unknown): ProvinciePeriodPrice[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (!isObject(row)) return [];
    const period = text(row.Period);
    // Inclusief btw, zoals de shop het toont aan wie aangemeld is. `Nett` is na
    // een eventuele korting voor de klant, en zonder aanmelden gelijk aan `Gross`.
    const raw = row.PriceNettIncVAT ?? row.PriceGrossIncVAT;
    if (!period || typeof raw !== 'number' || !Number.isFinite(raw)) return [];
    return [{ period, label: text(row.PeriodDescription) ?? period, cents: Math.round(raw * 100) }];
  });
}

/**
 * Een artikel uit een itemlijst.
 *
 * `topCategoryId` is de hoofdcategorie waarbij het artikel opgevraagd werd;
 * de subcategorie is die uit `CategoryIDs` waarvan dat de ouder is. Een artikel
 * staat soms in twee hoofdcategorieën (ook in "Laatste nieuwe artikelen"); de
 * sync houdt dan de eerste in de volgorde van de shop.
 *
 * Geeft `null` voor wat geen artikel is: geen ID of geen naam.
 */
export function parseItem(
  raw: unknown,
  context: {
    topCategoryId: number | null;
    categories: ReadonlyMap<number, ProvincieCategory>;
    warehouses: readonly string[];
  }
): ParsedProvincieItem | null {
  if (!isObject(raw)) return null;
  const rentMagicId = text(raw.ID);
  const name = text(raw.Description);
  if (!rentMagicId || !name) return null;
  const slug = text(raw.Slug);

  const top = context.topCategoryId !== null ? context.categories.get(context.topCategoryId) ?? null : null;
  const categoryIds = Array.isArray(raw.CategoryIDs) ? raw.CategoryIDs.map(int) : [];
  const sub =
    top === null
      ? null
      : categoryIds
          .map((id) => (id === null ? undefined : context.categories.get(id)))
          .find((category) => category?.parentId === top.id) ?? null;

  const visible = new Set(context.warehouses);
  const warehouses = sortWarehouses(
    (Array.isArray(raw.WarehouseIDs) ? raw.WarehouseIDs : []).flatMap((id) => {
      const value = text(id);
      return value && visible.has(value) ? [value] : [];
    })
  );

  // RentMagic zegt 0 voor "geen maximum".
  const maxPerCustomer = int(raw.MaxPerCustomer);
  const maxReservationDays = int(raw.MaxReservationDays);

  const images = Array.isArray(raw.Images) ? raw.Images : [];
  const firstImage = images.map(text).find((value): value is string => value !== null) ?? null;

  return {
    rentMagicId,
    slug,
    name,
    subtitle: text(raw.MediumDescription),
    brand: text(raw.Brand),
    categoryId: top?.id ?? null,
    categoryName: top?.name ?? null,
    subcategoryId: sub?.id ?? null,
    subcategoryName: sub?.name ?? null,
    warehouses,
    periodPrices: periodPrices(raw.PeriodPrices),
    maxPerCustomer: maxPerCustomer && maxPerCustomer > 0 ? maxPerCustomer : null,
    maxReservationDays: maxReservationDays && maxReservationDays > 0 ? maxReservationDays : null,
    imageUrl: firstImage ? absoluteRentMagicUrl(firstImage) : null,
    itemUrl: shopItemUrl({ slug, rentMagicId }),
  };
}

/** Wat de balie in een periode heeft, live opgevraagd en nooit bewaard. */
export type ProvincieWarehouseStock = {
  warehouse: string;
  /** `HasStock`: kan je het daar in die periode lenen? */
  available: boolean;
  /**
   * `Stock`: hoeveel de shop je in die periode laat nemen. Dat is het
   * beschikbare aantal, maar afgetopt op het maximum per klant; het is dus geen
   * voorraad van de balie, en zo tonen we het ook niet.
   */
  amount: number | null;
};

/** `GET /api/v2/shop/items/<id>/stock?DateTimeExpectedStart=...&DateTimeExpectedEnd=...`. */
export function parseStock(json: unknown, warehouses: readonly string[]): ProvincieWarehouseStock[] {
  if (!isObject(json) || !Array.isArray(json.Warehouses)) return [];
  const visible = new Set(warehouses);
  const rows = json.Warehouses.flatMap((row): ProvincieWarehouseStock[] => {
    if (!isObject(row)) return [];
    const warehouse = text(row.WarehouseID);
    if (!warehouse || (visible.size > 0 && !visible.has(warehouse))) return [];
    const amount = typeof row.Stock === 'number' && Number.isFinite(row.Stock) ? Math.max(0, Math.floor(row.Stock)) : null;
    const available = row.HasStock === true && (amount === null || amount > 0);
    return [{ warehouse, available, amount }];
  });
  const order = sortWarehouses(rows.map((row) => row.warehouse));
  return order.map((warehouse) => rows.find((row) => row.warehouse === warehouse)!);
}

/**
 * Welke rijen een volledige sync als verdwenen mag markeren.
 *
 * Een sync die veel minder vindt dan er staat, is eerder een storing bij hen
 * (een lege categorie, een pagina die niet laadde) dan een uitverkoop. Dan
 * markeren we niets en zegt het scherm waarom: een vals "verdwenen" op honderd
 * artikels is erger dan een dag te laat zien dat er één weg is.
 */
export function missingPlan(input: {
  /** Wat nu als aanwezig in de database staat. */
  presentIds: readonly string[];
  /** Wat de sync zonet vond. */
  seenIds: ReadonlySet<string>;
  /**
   * De hoofdcategorie van wat aanwezig is, en de hoofdcategorieën die zonet
   * minstens één artikel gaven. Een categorie die gisteren artikels had en nu
   * leeg terugkomt, is eerder een antwoord dat misliep dan een lege kast: haar
   * artikels blijven staan, en de sync heet verdacht.
   */
  categoryOf?: ReadonlyMap<string, number | null>;
  seenCategories?: ReadonlySet<number>;
}): { markMissing: string[]; suspicious: boolean } {
  const gone = input.presentIds.filter((id) => !input.seenIds.has(id));
  const suspicious =
    input.presentIds.length > 0 && (input.seenIds.size === 0 || gone.length > input.presentIds.length / 2);
  if (suspicious) return { markMissing: [], suspicious };
  const { categoryOf, seenCategories } = input;
  if (!categoryOf || !seenCategories) return { markMissing: gone, suspicious: false };
  const emptied = (id: string) => {
    const category = categoryOf.get(id);
    return category != null && !seenCategories.has(category);
  };
  const markMissing = gone.filter((id) => !emptied(id));
  return { markMissing, suspicious: markMissing.length < gone.length };
}
