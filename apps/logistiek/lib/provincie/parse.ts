/**
 * De publieke JSON van RentMagic (de webshop van de provinciale uitleendienst
 * Vlaams-Brabant) omzetten naar onze rijen. Puur: geen fetch, geen database.
 *
 * Elke functie neemt `unknown` en leest veld per veld. Hun API is niet van ons
 * en verandert zonder aankondiging; een veld dat ontbreekt of een ander type
 * heeft, wordt `null` of valt weg, nooit een crash halfweg de nacht. Zie
 * docs/provincie-uitleendienst.md voor de vorm van elk antwoord.
 */
import { htmlTableRows, htmlToLine, htmlToText } from './html';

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
  /** `LongDescription` als platte tekst (`html.ts`). */
  description: string | null;
  /** `Images`: absolute URL's bij RentMagic, in hun volgorde, zonder dubbels. */
  imageSources: string[];
  properties: ProvincieProperty[];
  attachments: ProvincieAttachment[];
};

/**
 * Een eigenschap uit `Properties`, zoals ze in `ProvincieItem.properties` staat.
 *
 * `value` blijft getypeerd: een boolean wordt pas bij het tonen "Ja" of "Yes",
 * een getal pas dan "6" of "2,5". `group` is het onderdeel van een set (de
 * eerste kolom van hun tabel), `null` voor een gewoon artikel.
 */
export type ProvincieProperty = {
  group: string | null;
  name: string;
  value: string | number | boolean;
};

/**
 * Een handleiding of fiche uit `ItemAttachments`. `url` wijst naar het bestand
 * bij RentMagic zelf, gecodeerd (`AttachmentUri`); we kopiëren geen pdf's.
 */
export type ProvincieAttachment = {
  id: string;
  /** De bestandsnaam zonder extensie, om te tonen. */
  label: string;
  fileName: string;
  sizeBytes: number | null;
  url: string;
};

/** Meer foto's dan dit per artikel nemen we niet over; een set had er bij het bouwen tien. */
export const MAX_IMAGES_PER_ITEM = 24;
const MAX_PROPERTIES_PER_ITEM = 80;
const MAX_ATTACHMENTS_PER_ITEM = 20;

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

/**
 * Merk en model op één regel; "Kenwood, Kenwood KMC45" wordt "Kenwood KMC45".
 *
 * Een model kwam bij de provincie soms als HTML binnen (`<p><span style=...`).
 * De ronde kuist dat nu bij het ophalen, maar rijen van ervoor dragen het nog.
 */
export function brandAndModel(row: { brand: string | null; subtitle: string | null }): string {
  const brand = row.brand ? htmlToLine(row.brand) : '';
  const subtitle = row.subtitle ? htmlToLine(row.subtitle) : '';
  if (brand && subtitle && folded(subtitle).includes(folded(brand))) return subtitle;
  return [brand, subtitle].filter(Boolean).join(', ');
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

  const imageSources = parseImageSources(raw.Images);

  return {
    rentMagicId,
    slug,
    name,
    // Hun korte omschrijving is soms opgemaakt (`<p><span style=...>`): als
    // één regel tekst, nooit hun HTML (46 van de 322 artikels in december 2026).
    subtitle: htmlToLine(raw.MediumDescription),
    brand: text(raw.Brand),
    categoryId: top?.id ?? null,
    categoryName: top?.name ?? null,
    subcategoryId: sub?.id ?? null,
    subcategoryName: sub?.name ?? null,
    warehouses,
    periodPrices: periodPrices(raw.PeriodPrices),
    maxPerCustomer: maxPerCustomer && maxPerCustomer > 0 ? maxPerCustomer : null,
    maxReservationDays: maxReservationDays && maxReservationDays > 0 ? maxReservationDays : null,
    imageUrl: imageSources[0] ?? null,
    itemUrl: shopItemUrl({ slug, rentMagicId }),
    description: htmlToText(raw.LongDescription),
    imageSources,
    properties: parseProperties(raw.Properties),
    attachments: parseAttachments(raw.ItemAttachments),
  };
}

/**
 * `Images`: paden bij RentMagic, als absolute URL. Wat naar een ander domein
 * wijst, valt weg (we halen enkel bij RentMagic zelf op), net als een dubbel.
 * Een set noemt eerst haar eigen foto en dan die van haar onderdelen, onder
 * het ID van dat onderdeel.
 */
export function parseImageSources(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const sources: string[] = [];
  for (const entry of value) {
    const path = typeof entry === 'string' ? entry.trim() : null;
    const url = path ? absoluteRentMagicUrl(path) : null;
    if (url && !sources.includes(url)) sources.push(url);
    if (sources.length >= MAX_IMAGES_PER_ITEM) break;
  }
  return sources;
}

/** "Ja", "nee", "True": een tekst die eigenlijk een boolean is (de tabel van een set). */
function booleanText(value: string): boolean | null {
  const folded = value.trim().toLowerCase();
  if (folded === 'ja' || folded === 'true' || folded === 'yes') return true;
  if (folded === 'nee' || folded === 'false' || folded === 'no') return false;
  return null;
}

function propertyValue(row: Json): string | number | boolean | null {
  const value = row.Value;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const line = htmlToLine(value);
    if (!line) return null;
    return booleanText(line) ?? line;
  }
  // Geen `Value`: dan de eerste naam uit `Values`, als tekst.
  const first = Array.isArray(row.Values) && isObject(row.Values[0]) ? row.Values[0].Name : null;
  const line = htmlToLine(first);
  return line ? (booleanText(line) ?? line) : null;
}

/**
 * Een set zet haar eigenschappen niet per eigenschap maar als één HTML-tabel
 * zonder naam: een rij per onderdeel, een kolom per eigenschap. Elke cel wordt
 * een eigenschap van dat onderdeel (`group`).
 */
function tableProperties(html: string): ProvincieProperty[] {
  const [header, ...rows] = htmlTableRows(html);
  if (!header || header.length < 2) return [];
  return rows.flatMap((cells) => {
    const group = cells[0] || null;
    return header.slice(1).flatMap((name, index): ProvincieProperty[] => {
      const cell = cells[index + 1] ?? '';
      if (!name || !cell) return [];
      return [{ group, name, value: booleanText(cell) ?? cell }];
    });
  });
}

/** `Properties`, in de volgorde van `Ranking` (zonder ranking achteraan). */
export function parseProperties(value: unknown): ProvincieProperty[] {
  if (!Array.isArray(value)) return [];
  const ranked = value.flatMap((row, index) => {
    if (!isObject(row)) return [];
    const name = htmlToLine(row.PropertyDefinition, 120);
    let properties: ProvincieProperty[];
    if (!name) {
      // Zonder naam enkel de tabel van een set; al de rest heeft geen label.
      properties = typeof row.Value === 'string' && /<table\b/i.test(row.Value) ? tableProperties(row.Value) : [];
    } else {
      const parsed = propertyValue(row);
      properties = parsed === null ? [] : [{ group: null, name, value: parsed }];
    }
    const ranking = int(row.Ranking);
    return properties.length > 0 ? [{ ranking, index, properties }] : [];
  });
  ranked.sort((a, b) => (a.ranking ?? Infinity) - (b.ranking ?? Infinity) || a.index - b.index);
  return ranked.flatMap((entry) => entry.properties).slice(0, MAX_PROPERTIES_PER_ITEM);
}

/**
 * Een link naar een bestand bij RentMagic, en enkel daar: http(s), op hun eigen
 * domein. `AttachmentUri` is al gecodeerd ("Handleiding%20fabrikant.pdf");
 * `AttachmentUrl` heeft spaties en is de terugval.
 */
export function attachmentUrl(row: { AttachmentUri?: unknown; AttachmentUrl?: unknown }): string | null {
  for (const candidate of [row.AttachmentUri, row.AttachmentUrl]) {
    if (typeof candidate !== 'string' || candidate.trim() === '') continue;
    try {
      const url = new URL(candidate.trim(), RENTMAGIC_ORIGIN);
      if ((url.protocol === 'https:' || url.protocol === 'http:') && url.origin === RENTMAGIC_ORIGIN) {
        return url.toString();
      }
    } catch {
      // Geen geldige URL: probeer de volgende.
    }
  }
  return null;
}

/** `ItemAttachments`, in de volgorde van `Ranking`, zonder dubbele link. */
export function parseAttachments(value: unknown): ProvincieAttachment[] {
  if (!Array.isArray(value)) return [];
  const ranked = value.flatMap((row, index) => {
    if (!isObject(row)) return [];
    const url = attachmentUrl(row);
    const fileName = htmlToLine(row.FileName, 200) ?? htmlToLine(row.FullFileName, 200);
    if (!url || !fileName) return [];
    const size = int(row.FileSize);
    const attachment: ProvincieAttachment = {
      id: text(row.ItemAttachmentID) ?? url,
      label: fileName.replace(/\.(pdf|docx?|xlsx?|pptx?|odt|txt|jpe?g|png|zip)$/i, '').trim() || fileName,
      fileName,
      sizeBytes: size !== null && size > 0 ? size : null,
      url,
    };
    return [{ ranking: int(row.Ranking), index, attachment }];
  });
  ranked.sort((a, b) => (a.ranking ?? Infinity) - (b.ranking ?? Infinity) || a.index - b.index);
  const seen = new Set<string>();
  return ranked
    .map((entry) => entry.attachment)
    .filter((attachment) => !seen.has(attachment.url) && Boolean(seen.add(attachment.url)))
    .slice(0, MAX_ATTACHMENTS_PER_ITEM);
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
