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

/**
 * Een foto die we niet overnemen: geen afbeelding, te groot of niet bij
 * RentMagic. Geen storing bij hen; de ronde gaat verder met de volgende.
 */
export class ProvincieImageRejected extends Error {
  constructor(
    message: string,
    readonly reason: 'origin' | 'type' | 'size'
  ) {
    super(message);
    this.name = 'ProvincieImageRejected';
  }
}

/**
 * Moet een ronde na deze fout stoppen met vragen? Geen verbinding, een
 * time-out, "te veel aanvragen" of een fout bij hen: dan vragen we niets meer
 * tot de volgende ronde. Een 404 op één foto is enkel die foto.
 */
export function stopsTheRun(error: unknown): boolean {
  if (!(error instanceof ProvincieFetchError)) return false;
  return error.status === null || error.status === 429 || error.status >= 500;
}

/** Leest een body tot `maxBytes`, en breekt af zodra het meer wordt. */
async function readLimited(response: Response, maxBytes: number, path: string): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new ProvincieImageRejected(`${path}: groter dan ${maxBytes} bytes`, 'size');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Haalt JSON op, één aanvraag tegelijk, met een pauze vóór elke aanvraag behalve de eerste. */
export function createClient(options: ClientOptions = {}) {
  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const sleep = options.sleep ?? defaultSleep;
  const pauseMs = options.pauseMs ?? PAUSE_MS;
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  let requests = 0;

  /** Eén GET, na de pauze. Gooit `ProvincieFetchError` bij geen verbinding of een foutstatus. */
  async function request(url: URL, accept: string): Promise<Response> {
    if (requests > 0 && pauseMs > 0) await sleep(pauseMs);
    requests += 1;
    let response: Response;
    try {
      response = await doFetch(url.toString(), {
        method: 'GET',
        headers: { accept, 'user-agent': USER_AGENT },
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
      await response.body?.cancel().catch(() => undefined);
      throw new ProvincieFetchError(`${url.pathname}: HTTP ${response.status}`, response.status);
    }
    return response;
  }

  async function getJson(path: string, params: Record<string, string | number> = {}): Promise<unknown> {
    const url = new URL(path, RENTMAGIC_ORIGIN);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    const response = await request(url, 'application/json');
    try {
      return await response.json();
    } catch {
      throw new ProvincieFetchError(`${url.pathname}: geen geldige JSON`, response.status);
    }
  }

  /**
   * Een foto, met dezelfde pauze ervoor als elke andere aanvraag. Enkel bij
   * RentMagic zelf, enkel een `image/*` (geen svg), en nooit meer dan
   * `maxBytes`. Het type in de header is geen bewijs: hun CDN gaf een JPEG met
   * `image/png`. Wat het echt is, beslist sharp daarna (`image-file.ts`).
   */
  async function getImage(source: string, maxBytes: number): Promise<{ bytes: Buffer; contentType: string }> {
    let url: URL;
    try {
      url = new URL(source);
    } catch {
      throw new ProvincieImageRejected(`${source}: geen geldige URL`, 'origin');
    }
    if (url.origin !== RENTMAGIC_ORIGIN) throw new ProvincieImageRejected(`${url.origin}: niet bij RentMagic`, 'origin');
    const response = await request(url, 'image/webp,image/jpeg,image/png,image/*;q=0.8');
    const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/') || contentType.includes('svg')) {
      await response.body?.cancel().catch(() => undefined);
      throw new ProvincieImageRejected(`${url.pathname}: geen afbeelding (${contentType || 'geen type'})`, 'type');
    }
    const declared = Number(response.headers.get('content-length') ?? '');
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new ProvincieImageRejected(`${url.pathname}: ${declared} bytes`, 'size');
    }
    try {
      return { bytes: await readLimited(response, maxBytes, url.pathname), contentType };
    } catch (error) {
      if (error instanceof ProvincieImageRejected) throw error;
      // De verbinding viel weg of de time-out liep af terwijl de foto binnenkwam.
      throw new ProvincieFetchError(`${url.pathname}: afgebroken tijdens het lezen`, null);
    }
  }

  return { getJson, getImage, requestCount: () => requests };
}

export type ProvincieClient = ReturnType<typeof createClient>;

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
 *
 * `client` geeft de sync mee wanneer er daarna foto's volgen: dan wacht ook de
 * eerste foto haar pauze na de laatste pagina van de catalogus.
 */
export async function fetchCatalogue(
  options: ClientOptions = {},
  client: ProvincieClient = createClient(options)
): Promise<CatalogueResult> {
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
