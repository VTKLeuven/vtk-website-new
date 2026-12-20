import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  absoluteRentMagicUrl,
  brandAndModel,
  missingPlan,
  parseCategories,
  parseItem,
  parseItemsPage,
  parseStock,
  parseWarehouses,
  shopItemUrl,
  topLevelCategories,
} from '@/lib/provincie/parse';
import { PAGE_SIZE, USER_AGENT, fetchCatalogue, fetchStock, type FetchLike } from '@/lib/provincie/fetch';
import {
  MANUAL_INTERVAL_MS,
  MIN_INTERVAL_MS,
  RETRY_AFTER_FAILURE_MS,
  brusselsHour,
  mayRunNow,
  nextAllowedAt,
  readSyncState,
  shouldRunNightly,
} from '@/lib/provincie/schedule';
import { brusselsToday, checkAvailabilityQuery } from '@/lib/provincie/availability';
import { LiveLimiter, serialized } from '@/lib/provincie/live-limit';

// Kleine, met de hand geschreven antwoorden in de vorm van RentMagic (zie
// docs/provincie-uitleendienst.md). Nooit een echte dump: die is groot en
// verandert elke week.
function fixture(name: string): unknown {
  return JSON.parse(readFileSync(path.join(__dirname, 'fixtures', 'provincie', name), 'utf8'));
}

const categories = parseCategories(fixture('categories.json'));
const byId = new Map(categories.map((category) => [category.id, category]));
const warehouses = parseWarehouses(fixture('warehouse.json'));

describe('parseWarehouses', () => {
  it('geeft de zichtbare balies in de volgorde Leuven, Bekkevoort, Asse', () => {
    expect(warehouses).toEqual(['Leuven', 'Bekkevoort', 'Asse']);
  });

  it('geeft niets voor een antwoord zonder Collection', () => {
    expect(parseWarehouses({})).toEqual([]);
    expect(parseWarehouses(null)).toEqual([]);
  });
});

describe('parseCategories', () => {
  it('slaat een rij zonder ID over en houdt de ouder bij', () => {
    expect(categories).toHaveLength(6);
    expect(byId.get(2010)).toEqual({ id: 2010, name: 'Communicatie', parentId: 20, ranking: 2010 });
  });

  it('geeft de hoofdcategorieën in de volgorde van de shop', () => {
    expect(topLevelCategories(categories).map((category) => category.id)).toEqual([1, 20, 9085]);
  });
});

describe('parseItem', () => {
  const page = parseItemsPage(fixture('items-20.json'));
  const context = { topCategoryId: 20, categories: byId, warehouses };

  it('leest de velden van een artikel', () => {
    expect(page.total).toBe(4);
    expect(parseItem(page.items[0], context)).toEqual({
      rentMagicId: '201001',
      slug: 'walkietalkie-set-van-4',
      name: 'Walkietalkie - set van 4',
      subtitle: 'Kenwood TK3101 of TK3401',
      brand: 'Kenwood',
      categoryId: 20,
      categoryName: 'Organisatorisch materiaal',
      subcategoryId: 2010,
      subcategoryName: 'Communicatie',
      // "Reserve magazijn" is geen balie waar je iets afhaalt.
      warehouses: ['Leuven', 'Bekkevoort', 'Asse'],
      periodPrices: [
        { period: 'Week', label: 'Week', cents: 140 },
        { period: 'Weekend', label: 'Weekend', cents: 561 },
      ],
      // 0 betekent bij RentMagic "geen maximum".
      maxPerCustomer: null,
      maxReservationDays: null,
      imageUrl: 'https://provincievlaamsbrabant.rentmagic.net/api/v2/shop/items/201001/image/i1',
      itemUrl: 'https://uitleendienst.vlaamsbrabant.be/product/details/walkietalkie-set-van-4',
      description: null,
      imageSources: [
        'https://provincievlaamsbrabant.rentmagic.net/api/v2/shop/items/201001/image/i1',
        'https://provincievlaamsbrabant.rentmagic.net/api/v2/shop/items/201001/image/i2',
      ],
      properties: [],
      attachments: [],
    });
  });

  it('vangt een vreemd artikel op zonder te crashen', () => {
    const item = parseItem(page.items[1], context);
    expect(item).toMatchObject({
      rentMagicId: 'SET Intercom',
      slug: null,
      name: 'Intercomset draadloos',
      subtitle: null,
      brand: null,
      periodPrices: [],
      maxPerCustomer: 2,
      maxReservationDays: 14,
      imageUrl: null,
      itemUrl: 'https://uitleendienst.vlaamsbrabant.be/product/details/SET%20Intercom',
    });
  });

  it('maakt van een opgemaakte korte omschrijving één regel tekst', () => {
    const raw = {
      ...(page.items[0] as Record<string, unknown>),
      MediumDescription: '<p><span style="color:rgb(33,37,41);">Bose S1 PRO / S1 PRO &amp; co</span></p>',
    };
    expect(parseItem(raw, context)?.subtitle).toBe('Bose S1 PRO / S1 PRO & co');
    expect(parseItem({ ...raw, MediumDescription: 'Roland Cube30' }, context)?.subtitle).toBe('Roland Cube30');
    expect(parseItem({ ...raw, MediumDescription: '<p> </p>' }, context)?.subtitle).toBeNull();
  });

  it('geeft null voor wat geen artikel is', () => {
    expect(parseItem(page.items[2], context)).toBeNull();
    expect(parseItem(page.items[3], context)).toBeNull();
  });

  it('neemt geen foto van een ander domein over', () => {
    const other = parseItemsPage(fixture('items-9085.json'));
    const item = parseItem(other.items[1], { ...context, topCategoryId: 9085 });
    expect(item?.imageUrl).toBeNull();
    expect(item?.subcategoryName).toBe('NIEUW');
    expect(item?.warehouses).toEqual(['Bekkevoort', 'Asse']);
    expect(item?.periodPrices).toEqual([{ period: 'Weekend', label: 'Weekend', cents: 1210 }]);
  });
});

describe('urls', () => {
  it('maakt een pad van RentMagic absoluut', () => {
    expect(absoluteRentMagicUrl('/api/v2/shop/items/1/image/i1')).toBe(
      'https://provincievlaamsbrabant.rentmagic.net/api/v2/shop/items/1/image/i1'
    );
    expect(absoluteRentMagicUrl('https://elders.example/x.jpg')).toBeNull();
  });

  it('linkt op slug, en anders op het ID', () => {
    expect(shopItemUrl({ slug: 'a-b', rentMagicId: '1' })).toBe('https://uitleendienst.vlaamsbrabant.be/product/details/a-b');
    expect(shopItemUrl({ slug: null, rentMagicId: '12/3' })).toBe('https://uitleendienst.vlaamsbrabant.be/product/details/12%2F3');
  });
});

describe('brandAndModel', () => {
  it('noemt het merk niet twee keer', () => {
    expect(brandAndModel({ brand: 'Kenwood', subtitle: 'Kenwood KMC45' })).toBe('Kenwood KMC45');
    expect(brandAndModel({ brand: 'Kenwood', subtitle: 'TK3101 of TK3401' })).toBe('Kenwood, TK3101 of TK3401');
    expect(brandAndModel({ brand: null, subtitle: null })).toBe('');
  });
});

describe('parseStock', () => {
  it('geeft per balie of het kan en hoeveel de shop je laat nemen', () => {
    expect(parseStock(fixture('stock.json'), ['Leuven', 'Bekkevoort', 'Asse'])).toEqual([
      { warehouse: 'Leuven', available: true, amount: 3 },
      { warehouse: 'Bekkevoort', available: false, amount: 0 },
      { warehouse: 'Asse', available: true, amount: 12 },
    ]);
  });

  it('laat een balie weg die het artikel niet heeft', () => {
    expect(parseStock(fixture('stock.json'), ['Leuven']).map((row) => row.warehouse)).toEqual(['Leuven']);
    expect(parseStock({ Warehouses: 'kapot' }, ['Leuven'])).toEqual([]);
  });
});

describe('missingPlan', () => {
  it('markeert wat niet terugkwam', () => {
    expect(missingPlan({ presentIds: ['a', 'b', 'c'], seenIds: new Set(['a', 'b', 'd']) })).toEqual({
      markMissing: ['c'],
      suspicious: false,
    });
  });

  it('markeert niets wanneer meer dan de helft wegvalt', () => {
    expect(missingPlan({ presentIds: ['a', 'b', 'c'], seenIds: new Set(['a']) })).toEqual({
      markMissing: [],
      suspicious: true,
    });
    expect(missingPlan({ presentIds: ['a'], seenIds: new Set() }).suspicious).toBe(true);
  });

  it('is bij de eerste sync niet verdacht', () => {
    expect(missingPlan({ presentIds: [], seenIds: new Set(['a']) })).toEqual({ markMissing: [], suspicious: false });
  });

  it('laat de artikels staan van een categorie die leeg terugkomt, en heet dan verdacht', () => {
    const categoryOf = new Map<string, number | null>([
      ['a', 1],
      ['b', 1],
      ['c', 2],
      ['d', 2],
      ['e', 3],
      ['f', 3],
    ]);
    // Categorie 2 kwam leeg terug; in categorie 3 viel er echt eentje weg.
    expect(
      missingPlan({
        presentIds: ['a', 'b', 'c', 'd', 'e', 'f'],
        seenIds: new Set(['a', 'b', 'e']),
        categoryOf,
        seenCategories: new Set([1, 3]),
      })
    ).toEqual({ markMissing: ['f'], suspicious: true });
  });
});

describe('LiveLimiter', () => {
  const config = { windowMs: 1000, perUser: 2, total: 3 };

  it('laat per lid en voor de hele server maar zoveel vragen door binnen het venster', () => {
    const limiter = new LiveLimiter(config);
    expect(limiter.take('lid-a', 0)).toBe(true);
    expect(limiter.take('lid-a', 10)).toBe(true);
    expect(limiter.take('lid-a', 20)).toBe(false);
    expect(limiter.take('lid-b', 30)).toBe(true);
    expect(limiter.take('lid-c', 40)).toBe(false);
  });

  it('geeft weer ruimte zodra het venster voorbij is', () => {
    const limiter = new LiveLimiter(config);
    limiter.take('lid-a', 0);
    limiter.take('lid-a', 10);
    expect(limiter.take('lid-a', 500)).toBe(false);
    expect(limiter.take('lid-a', 1001)).toBe(true);
  });
});

describe('serialized', () => {
  it('voert de vragen na elkaar uit, met een pauze ertussen, ook als er een faalt', async () => {
    const sleeps: number[] = [];
    const run = serialized(1500, async (ms) => {
      sleeps.push(ms);
    });
    let running = 0;
    let maxRunning = 0;
    const task = (fail: boolean) => async () => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await Promise.resolve();
      running -= 1;
      if (fail) throw new Error('mis');
      return 'ok';
    };
    const results = await Promise.allSettled([run(task(false)), run(task(true)), run(task(false))]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect(maxRunning).toBe(1);
    expect(sleeps).toHaveLength(2);
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** Een nagebootste RentMagic: geeft de fixtures terug en onthoudt elke aanvraag. */
function fakeRentMagic(overrides: Record<string, unknown> = {}) {
  const calls: Array<{ url: URL; init: RequestInit }> = [];
  const fetchMock: FetchLike = vi.fn(async (url: string, init: RequestInit) => {
    const parsed = new URL(url);
    calls.push({ url: parsed, init });
    const key = `${parsed.pathname}?${parsed.searchParams.get('category') ?? ''}`;
    if (key in overrides) {
      const value = overrides[key];
      return value instanceof Response ? value : jsonResponse(value);
    }
    if (parsed.pathname === '/api/v2/shop/warehouse') return jsonResponse(fixture('warehouse.json'));
    if (parsed.pathname === '/api/v2/shop/categories') return jsonResponse(fixture('categories.json'));
    if (parsed.pathname === '/api/v3/shop/items') {
      const category = parsed.searchParams.get('category');
      if (category === '20') return jsonResponse(fixture('items-20.json'));
      if (category === '9085') return jsonResponse(fixture('items-9085.json'));
      return jsonResponse({ Collection: [], Index: 1, Size: PAGE_SIZE, Total: 0 });
    }
    return jsonResponse({}, 404);
  });
  return { fetchMock, calls };
}

describe('fetchCatalogue', () => {
  it('leest balies, categorieën en per hoofdcategorie de artikels, na elkaar en met een pauze', async () => {
    const { fetchMock, calls } = fakeRentMagic();
    const sleep = vi.fn(async () => {});
    const result = await fetchCatalogue({ fetch: fetchMock, sleep, pauseMs: 1500 });

    expect(calls.map((call) => `${call.url.pathname}?${call.url.searchParams}`)).toEqual([
      '/api/v2/shop/warehouse?',
      '/api/v2/shop/categories?',
      `/api/v3/shop/items?category=1&size=${PAGE_SIZE}&index=1`,
      `/api/v3/shop/items?category=20&size=${PAGE_SIZE}&index=1`,
      `/api/v3/shop/items?category=9085&size=${PAGE_SIZE}&index=1`,
    ]);
    // Een pauze voor elke aanvraag behalve de eerste.
    expect(sleep).toHaveBeenCalledTimes(4);
    expect(sleep).toHaveBeenCalledWith(1500);

    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers['user-agent']).toBe(USER_AGENT);
    expect(USER_AGENT).not.toMatch(/@/);
    expect(calls[0].init.credentials).toBe('omit');

    expect(result.categories).toBe(3);
    expect(result.requests).toBe(5);
    // De intercomset stond ook bij "Laatste nieuwe artikelen", maar houdt de
    // eerste hoofdcategorie in de volgorde van de shop.
    expect(result.items.map((item) => [item.rentMagicId, item.categoryId])).toEqual([
      ['201001', 20],
      ['SET Intercom', 20],
      ['150099', 9085],
    ]);
  });

  it('bladert verder zolang het totaal niet gehaald is', async () => {
    const full = Array.from({ length: PAGE_SIZE }, (_, index) => ({ ID: `p1-${index}`, Description: `Artikel ${index}` }));
    let page = 0;
    const { fetchMock, calls } = fakeRentMagic();
    const paging: FetchLike = async (url, init) => {
      const parsed = new URL(url);
      if (parsed.pathname === '/api/v3/shop/items' && parsed.searchParams.get('category') === '20') {
        calls.push({ url: parsed, init });
        page += 1;
        return jsonResponse(
          page === 1
            ? { Collection: full, Total: PAGE_SIZE + 1 }
            : { Collection: [{ ID: 'p2-0', Description: 'Laatste' }], Total: PAGE_SIZE + 1 }
        );
      }
      return fetchMock(url, init);
    };
    const result = await fetchCatalogue({ fetch: paging, sleep: async () => {} });
    const indexes = calls
      .filter((call) => call.url.searchParams.get('category') === '20')
      .map((call) => call.url.searchParams.get('index'));
    expect(indexes).toEqual(['1', '2']);
    expect(result.items.filter((item) => item.categoryId === 20)).toHaveLength(PAGE_SIZE + 1);
  });

  it('gooit wanneer een categorie korter terugkomt dan haar totaal', async () => {
    const { fetchMock } = fakeRentMagic({
      '/api/v3/shop/items?20': { Collection: [{ ID: 'x1', Description: 'Eén' }], Total: 40 },
    });
    await expect(fetchCatalogue({ fetch: fetchMock, sleep: async () => {} })).rejects.toThrow('1 van 40');
  });

  it('gooit bij een fout in plaats van een halve catalogus te geven', async () => {
    const { fetchMock } = fakeRentMagic({ '/api/v3/shop/items?20': new Response('nee', { status: 503 }) });
    await expect(fetchCatalogue({ fetch: fetchMock, sleep: async () => {} })).rejects.toThrow('HTTP 503');
  });

  it('gooit wanneer er geen balies terugkomen', async () => {
    const { fetchMock } = fakeRentMagic({ '/api/v2/shop/warehouse?': { Collection: [] } });
    await expect(fetchCatalogue({ fetch: fetchMock, sleep: async () => {} })).rejects.toThrow('Geen uitleenbalies');
  });

  it('meldt een time-out als geen antwoord', async () => {
    const timeout: FetchLike = async () => {
      throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    };
    await expect(fetchCatalogue({ fetch: timeout, sleep: async () => {} })).rejects.toThrow('geen antwoord binnen de tijd');
  });
});

describe('fetchStock', () => {
  it('vraagt de periode op zonder balie en filtert op wat het artikel heeft', async () => {
    const calls: URL[] = [];
    const fetchMock: FetchLike = async (url) => {
      calls.push(new URL(url));
      return jsonResponse(fixture('stock.json'));
    };
    const rows = await fetchStock(
      { rentMagicId: '201001', from: '2027-02-12', to: '2027-02-15', warehouses: ['Leuven', 'Asse'] },
      { fetch: fetchMock }
    );
    expect(calls[0].pathname).toBe('/api/v2/shop/items/201001/stock');
    expect(Object.fromEntries(calls[0].searchParams)).toEqual({
      DateTimeExpectedStart: '2027-02-12',
      DateTimeExpectedEnd: '2027-02-15',
    });
    expect(rows.map((row) => row.warehouse)).toEqual(['Leuven', 'Asse']);
  });
});

describe('schedule', () => {
  const at = (iso: string) => new Date(iso);

  it('mag meteen wanneer er nog nooit gesynct is', () => {
    expect(nextAllowedAt({})).toBeNull();
    expect(mayRunNow({}, at('2026-12-20T12:00:00Z'))).toBe(true);
    expect(nextAllowedAt({}, 'knop')).toBeNull();
    expect(mayRunNow({}, at('2026-12-20T12:00:00Z'), 'knop')).toBe(true);
  });

  it('wacht met de nachtronde 20 uur na een geslaagde sync', () => {
    const state = { lastSuccessAt: '2026-12-20T02:00:00Z', lastAttemptAt: '2026-12-20T02:00:00Z', ok: true };
    expect(nextAllowedAt(state)?.getTime()).toBe(Date.parse('2026-12-20T02:00:00Z') + MIN_INTERVAL_MS);
    expect(mayRunNow(state, at('2026-12-20T21:59:00Z'))).toBe(false);
    expect(mayRunNow(state, at('2026-12-20T22:00:00Z'))).toBe(true);
  });

  it('wacht een uur na een mislukte poging, ook als de vorige geslaagde lang geleden is', () => {
    const state = { lastSuccessAt: '2026-12-01T02:00:00Z', lastAttemptAt: '2026-12-20T02:00:00Z', ok: false };
    expect(nextAllowedAt(state)?.getTime()).toBe(Date.parse('2026-12-20T02:00:00Z') + RETRY_AFTER_FAILURE_MS);
  });

  it('laat de knop een uur na de laatste ronde opnieuw toe, geslaagd of niet (D10)', () => {
    expect(MANUAL_INTERVAL_MS).toBe(60 * 60 * 1000);
    const success = { lastSuccessAt: '2026-12-20T02:00:00Z', lastAttemptAt: '2026-12-20T02:00:00Z', ok: true };
    expect(nextAllowedAt(success, 'knop')?.toISOString()).toBe('2026-12-20T03:00:00.000Z');
    expect(mayRunNow(success, at('2026-12-20T02:59:00Z'), 'knop')).toBe(false);
    expect(mayRunNow(success, at('2026-12-20T03:00:00Z'), 'knop')).toBe(true);
    // De nachtronde houdt haar 20 uur.
    expect(mayRunNow(success, at('2026-12-20T03:00:00Z'))).toBe(false);

    const failed = { lastSuccessAt: '2026-12-01T02:00:00Z', lastAttemptAt: '2026-12-20T10:15:00Z', ok: false };
    expect(nextAllowedAt(failed, 'knop')?.toISOString()).toBe('2026-12-20T11:15:00.000Z');
    expect(mayRunNow(failed, at('2026-12-20T11:00:00Z'), 'knop')).toBe(false);
    expect(mayRunNow(failed, at('2026-12-20T11:15:00Z'), 'knop')).toBe(true);
  });

  it('telt voor de knop ook een geslaagde ronde zonder lastAttemptAt', () => {
    expect(nextAllowedAt({ lastSuccessAt: '2026-12-20T09:00:00Z', ok: true }, 'knop')?.toISOString()).toBe(
      '2026-12-20T10:00:00.000Z'
    );
  });

  it('loopt de nachtronde enkel tussen 2 en 6 uur Brusselse tijd', () => {
    // 01:30 UTC in december is 02:30 in Brussel.
    expect(brusselsHour(at('2026-12-20T01:30:00Z'))).toBe(2);
    expect(shouldRunNightly({}, at('2026-12-20T01:30:00Z'))).toBe(true);
    expect(shouldRunNightly({}, at('2026-12-20T00:30:00Z'))).toBe(false);
    expect(shouldRunNightly({}, at('2026-12-20T05:00:00Z'))).toBe(false);
    // In de zomer is het verschil twee uur.
    expect(brusselsHour(at('2027-07-01T00:30:00Z'))).toBe(2);
  });

  it('leest een kapotte Setting als leeg', () => {
    expect(readSyncState(null)).toEqual({});
    expect(readSyncState(['x'])).toEqual({});
    expect(readSyncState({ ok: 'ja', trigger: 'iets', items: 12 })).toMatchObject({ ok: undefined, trigger: undefined, items: 12 });
  });
});

describe('checkAvailabilityQuery', () => {
  const today = '2026-12-20';

  it('aanvaardt een periode vanaf vandaag', () => {
    expect(checkAvailabilityQuery({ from: '2026-12-20', to: '2026-12-22' }, today)).toEqual({ ok: true });
  });

  it('weigert wat niet kan', () => {
    expect(checkAvailabilityQuery({ from: '2026-02-31', to: '2026-03-01' }, today)).toEqual({ ok: false, error: 'DATE_INVALID' });
    expect(checkAvailabilityQuery({ from: '20-12-2026', to: '2026-12-22' }, today)).toEqual({ ok: false, error: 'DATE_INVALID' });
    expect(checkAvailabilityQuery({ from: '2026-12-19', to: '2026-12-22' }, today)).toEqual({ ok: false, error: 'DATE_PAST' });
    expect(checkAvailabilityQuery({ from: '2026-12-22', to: '2026-12-21' }, today)).toEqual({ ok: false, error: 'END_BEFORE_START' });
    expect(checkAvailabilityQuery({ from: '2027-01-01', to: '2027-04-30' }, today)).toEqual({ ok: false, error: 'RANGE_TOO_LONG' });
    expect(checkAvailabilityQuery({ from: '2028-01-01', to: '2028-01-02' }, today)).toEqual({ ok: false, error: 'TOO_FAR' });
  });

  it('rekent vandaag op de Brusselse klok', () => {
    expect(brusselsToday(new Date('2026-12-20T23:30:00Z'))).toBe('2026-12-21');
  });
});
