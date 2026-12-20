/**
 * De dunne kant naar RentMagic: aanvragen doen, rustig en na elkaar.
 *
 * Enkel publieke GET's zonder aanmelden (D8). Geen cookie, geen account, geen
 * mandje: deel B (een bestelling invullen) zit hier bewust niet in. De
 * `User-Agent` zegt wie we zijn zonder naam of adres van een persoon.
 *
 * `fetch` en `sleep` zijn in te pluggen, zodat de tests nooit de echte API
 * raken.
 */
import {
  RENTMAGIC_ORIGIN,
  parseCategories,
  parseItem,
  parseItemsPage,
  parseStock,
  parseWarehouses,
  topLevelCategories,
  type ParsedProvincieItem,
  type ProvincieWarehouseStock,
} from './parse';

export const USER_AGENT = 'VTK-uitleendienst-catalogus/1.0';
/** Pauze tussen twee aanvragen van de sync. */
export const PAUSE_MS = 1500;
/** Per aanvraag; een hangende API mag de nachtronde niet eeuwig vasthouden. */
export const TIMEOUT_MS = 20_000;
/** Artikels per pagina. De grootste hoofdcategorie had er bij het bouwen een honderdtal. */
export const PAGE_SIZE = 100;
/** Vangnet tegen een `Total` die nooit gehaald wordt. */
const MAX_PAGES_PER_CATEGORY = 20;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type ClientOptions = {
  fetch?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  pauseMs?: number;
  timeoutMs?: number;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class ProvincieFetchError extends Error {
  constructor(
    message: string,
    readonly status: number | null
  ) {
    super(message);
    this.name = 'ProvincieFetchError';
  }
}

/** Haalt JSON op, één aanvraag tegelijk, met een pauze vóór elke aanvraag behalve de eerste. */
export function createClient(options: ClientOptions = {}) {
  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const sleep = options.sleep ?? defaultSleep;
  const pauseMs = options.pauseMs ?? PAUSE_MS;
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  let requests = 0;

  async function getJson(path: string, params: Record<string, string | number> = {}): Promise<unknown> {
    if (requests > 0 && pauseMs > 0) await sleep(pauseMs);
    requests += 1;
    const url = new URL(path, RENTMAGIC_ORIGIN);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));

    let response: Response;
    try {
      response = await doFetch(url.toString(), {
        method: 'GET',
        headers: { accept: 'application/json', 'user-agent': USER_AGENT },
        // Geen cookies of andere referenties: we zijn een anonieme bezoeker.
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error && error.name === 'TimeoutError' ? 'geen antwoord binnen de tijd' : 'geen verbinding';
      throw new ProvincieFetchError(`${url.pathname}: ${reason}`, null);
    }
    if (!response.ok) {
      throw new ProvincieFetchError(`${url.pathname}: HTTP ${response.status}`, response.status);
    }
    try {
      return await response.json();
    } catch {
      throw new ProvincieFetchError(`${url.pathname}: geen geldige JSON`, response.status);
    }
  }

  return { getJson, requestCount: () => requests };
}

export type CatalogueResult = {
  items: ParsedProvincieItem[];
  /** Hoeveel hoofdcategorieën doorlopen werden. */
  categories: number;
  warehouses: string[];
  requests: number;
};

/**
 * De hele catalogus: eerst de balies en de categorieën, dan per hoofdcategorie
 * de artikels, pagina per pagina.
 *
 * Gooit bij de eerste aanvraag die faalt. Een halve catalogus geven we niet
 * terug: de sync zou dan de rest als verdwenen markeren.
 */
export async function fetchCatalogue(options: ClientOptions = {}): Promise<CatalogueResult> {
  const client = createClient(options);
  const warehouses = parseWarehouses(await client.getJson('/api/v2/shop/warehouse'));
  if (warehouses.length === 0) throw new ProvincieFetchError('Geen uitleenbalies in het antwoord', null);

  const categories = parseCategories(await client.getJson('/api/v2/shop/categories'));
  const tops = topLevelCategories(categories);
  if (tops.length === 0) throw new ProvincieFetchError('Geen categorieën in het antwoord', null);
  const byId = new Map(categories.map((category) => [category.id, category]));

  const seen = new Map<string, ParsedProvincieItem>();
  for (const top of tops) {
    let fetched = 0;
    let expected: number | null = null;
    for (let page = 1; page <= MAX_PAGES_PER_CATEGORY; page += 1) {
      // `index` telt pagina's vanaf 1 (niet de rij); `size` is de paginagrootte.
      const { items, total } = parseItemsPage(
        await client.getJson('/api/v3/shop/items', { category: top.id, size: PAGE_SIZE, index: page })
      );
      fetched += items.length;
      expected = total;
      for (const raw of items) {
        const item = parseItem(raw, { topCategoryId: top.id, categories: byId, warehouses });
        // De eerste hoofdcategorie wint: "Laatste nieuwe artikelen" komt
        // achteraan in de volgorde van de shop en neemt dus niets over.
        if (item && !seen.has(item.rentMagicId)) seen.set(item.rentMagicId, item);
      }
      if (items.length < PAGE_SIZE || total === null || fetched >= total) break;
    }
    // Een kortere pagina dan gevraagd, of het plafond van pagina's: dan stopt de
    // lus terwijl er nog artikels zijn. Dat is een halve categorie, en die geven
    // we niet door.
    if (expected !== null && fetched < expected) {
      throw new ProvincieFetchError(`Categorie ${top.id}: ${fetched} van ${expected} artikels gelezen`, null);
    }
  }

  return {
    items: [...seen.values()],
    categories: tops.length,
    warehouses,
    requests: client.requestCount(),
  };
}

/**
 * Wat een artikel in een periode heeft, per balie. Eén aanvraag, live, niets
 * bewaard. `from` en `to` zijn `YYYY-MM-DD`.
 */
export async function fetchStock(
  input: { rentMagicId: string; from: string; to: string; warehouses: readonly string[] },
  options: ClientOptions = {}
): Promise<ProvincieWarehouseStock[]> {
  const client = createClient(options);
  const json = await client.getJson(`/api/v2/shop/items/${encodeURIComponent(input.rentMagicId)}/stock`, {
    DateTimeExpectedStart: input.from,
    DateTimeExpectedEnd: input.to,
  });
  return parseStock(json, input.warehouses);
}
