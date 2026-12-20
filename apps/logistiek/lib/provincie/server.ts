import 'server-only';

import { prisma } from '@vtk/db';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import { buildProvincieContent, type ProvincieContentRow, type ProvincieItemContent } from './content';
import { fetchStock } from './fetch';
import { referencedSources } from './images';
import { LiveLimiter, serialized } from './live-limit';
import type { ProvinciePeriodPrice, ProvincieWarehouseStock } from './parse';

export type { ProvincieItemContent } from './content';

/** De kolommen waar de inhoud uit komt; voor een `select`. */
const contentSelect = {
  description: true,
  imageSources: true,
  properties: true,
  attachments: true,
  imageUrl: true,
} as const;

/** Per bron de key van de kopie in de bucket, voor de bronnen die deze artikels noemen. */
async function storedImageKeys(rows: ReadonlyArray<{ imageSources: string[] }>): Promise<Map<string, string>> {
  const sources = [...new Set(rows.flatMap((row) => row.imageSources))];
  if (sources.length === 0) return new Map();
  const images = await prisma.provincieImage.findMany({
    where: { source: { in: sources } },
    select: { source: true, key: true },
  });
  return new Map(images.map((image) => [image.source, image.key]));
}

/**
 * De inhoud van artikels van de provincie zoals een item van ons ze toont:
 * foto's (keys in onze bucket), beschrijving, eigenschappen en downloads. Per
 * `ProvincieItem.id`; een onbekend ID staat niet in de map.
 *
 * Voor het depot in /materiaal (D15) en het tabblad "Bij de provincie" (D11).
 * Twee queries, hoeveel artikels ook. Geen prijzen: die horen niet bij de
 * inhoud (D14).
 */
export async function provincieContentFor(
  provincieItemIds: readonly string[],
  locale: LogistiekLocale = 'nl'
): Promise<Map<string, ProvincieItemContent>> {
  const ids = [...new Set(provincieItemIds)];
  if (ids.length === 0) return new Map();
  const rows = await prisma.provincieItem.findMany({
    where: { id: { in: ids } },
    select: { id: true, ...contentSelect },
  });
  const stored = await storedImageKeys(rows);
  return new Map(rows.map((row) => [row.id, buildProvincieContent(row, stored, locale)]));
}

/**
 * Enkel de foto's, voor een lijst van kaarten: de eerste kopie per artikel
 * (`coverKey`), of de foto bij RentMagic zolang er nog geen kopie is. Lichter
 * dan `provincieContentFor` voor de hele catalogus, waar een kaart geen
 * beschrijving of eigenschappen toont.
 */
export async function provincieCoversFor(
  provincieItemIds: readonly string[]
): Promise<Map<string, { coverKey: string | null; photoKeys: string[]; fallbackImageUrl: string | null }>> {
  const ids = [...new Set(provincieItemIds)];
  if (ids.length === 0) return new Map();
  const rows = await prisma.provincieItem.findMany({
    where: { id: { in: ids } },
    select: { id: true, imageSources: true, imageUrl: true },
  });
  const stored = await storedImageKeys(rows);
  return new Map(
    rows.map((row) => {
      const photoKeys = row.imageSources.flatMap((source) => stored.get(source) ?? []);
      return [
        row.id,
        { coverKey: photoKeys[0] ?? null, photoKeys, fallbackImageUrl: photoKeys.length === 0 ? row.imageUrl : null },
      ];
    })
  );
}

/** Voor /beheer/provincie: hoeveel foto's de catalogus noemt, en hoeveel er al in de bucket staan. */
export async function provincieImageStats() {
  const [items, storedCount] = await Promise.all([
    prisma.provincieItem.findMany({ where: { missingSince: null }, select: { imageSources: true } }),
    prisma.provincieImage.count({ where: { unreferencedSince: null } }),
  ]);
  const referenced = referencedSources(items.map((item) => item.imageSources));
  const stored = referenced.length === 0 ? 0 : await prisma.provincieImage.count({ where: { source: { in: referenced } } });
  return {
    /** Verschillende foto's die de aanwezige artikels noemen. */
    referenced: referenced.length,
    /** Daarvan met een kopie in onze bucket. */
    stored,
    /** Nog op te halen bij de volgende ronde. */
    pending: referenced.length - stored,
    /** Kopieën die niets meer noemt; ze gaan na een week weg. */
    unreferenced: (await prisma.provincieImage.count()) - storedCount,
    /** Artikels die nog geen enkele kopie hebben (en dus de foto bij RentMagic tonen). */
    itemsWithoutCopy: items.length === 0 ? 0 : await countItemsWithoutCopy(items),
  };
}

async function countItemsWithoutCopy(items: ReadonlyArray<{ imageSources: string[] }>): Promise<number> {
  const stored = await storedImageKeys(items);
  return items.filter((item) => item.imageSources.length > 0 && !item.imageSources.some((source) => stored.has(source)))
    .length;
}

/** De hele catalogus voor /beheer/provincie: een paar honderd rijen, gefilterd in de browser. */
export async function provincieCatalogue() {
  const rows = await prisma.provincieItem.findMany({
    orderBy: [{ categoryName: 'asc' }, { name: 'asc' }],
    select: {
      id: true,
      rentMagicId: true,
      name: true,
      subtitle: true,
      brand: true,
      categoryId: true,
      categoryName: true,
      subcategoryName: true,
      warehouses: true,
      periodPrices: true,
      maxPerCustomer: true,
      imageUrl: true,
      imageSources: true,
      itemUrl: true,
      lastSeenAt: true,
      missingSince: true,
      matches: {
        orderBy: { createdAt: 'asc' },
        select: { item: { select: { id: true, name: true, active: true } } },
      },
    },
  });
  const stored = await storedImageKeys(rows);
  return rows.map(({ imageSources, ...row }) => {
    const photoKeys = imageSources.flatMap((source) => stored.get(source) ?? []);
    return {
      ...row,
      periodPrices: Array.isArray(row.periodPrices) ? (row.periodPrices as ProvinciePeriodPrice[]) : [],
      matches: row.matches.map((match) => match.item),
      /** De eerste kopie in onze bucket, of `null` zolang er geen is (dan `imageUrl`). */
      coverKey: photoKeys[0] ?? null,
      /** Foto's die de shop noemt, en daarvan gekopieerd. */
      photoCount: imageSources.length,
      photosStored: photoKeys.length,
    };
  });
}

export type ProvincieCatalogueRow = Awaited<ReturnType<typeof provincieCatalogue>>[number];

/** Onze items om aan te koppelen: de actieve, per categorie. */
export async function matchableItems() {
  const items = await prisma.uitleenItem.findMany({
    where: { active: true },
    orderBy: [{ category: { sortIndex: 'asc' } }, { name: 'asc' }],
    select: { id: true, name: true, category: { select: { name: true } } },
  });
  return items.map((item) => ({ id: item.id, name: item.name, categoryName: item.category?.name ?? null }));
}

/**
 * Voor een lid op de pagina van een item, in het tabblad "Bij de provincie"
 * (D11, zonder prijzen sinds D14): welke artikels van de provincie hetzelfde zijn. Enkel wat nog in hun
 * catalogus staat; een verdwenen artikel zou naar een lege pagina linken, en
 * zonder zo'n artikel is er geen tabblad.
 */
export async function provincieAlternativesFor(uitleenItemId: string, locale: LogistiekLocale = 'nl') {
  const matches = await prisma.provincieItemMatch.findMany({
    where: { uitleenItemId, provincieItem: { missingSince: null } },
    orderBy: { createdAt: 'asc' },
    select: {
      provincieItem: {
        select: {
          id: true,
          name: true,
          subtitle: true,
          brand: true,
          itemUrl: true,
          warehouses: true,
          rentMagicId: true,
          // Geen `periodPrices`: een lid ziet geen prijzen van de provincie
          // (D14). Logistiek bestelt, en wat de client niet krijgt, staat ook
          // niet in de HTML.
          ...contentSelect,
        },
      },
    },
  });
  const rows = matches.map(({ provincieItem: row }) => row);
  const stored = await storedImageKeys(rows);
  return rows.map(({ description, imageSources, properties, attachments, ...row }) => {
    const source: ProvincieContentRow = { description, imageSources, properties, attachments, imageUrl: row.imageUrl };
    return { ...row, content: buildProvincieContent(source, stored, locale) };
  });
}

export type ProvincieAlternative = Awaited<ReturnType<typeof provincieAlternativesFor>>[number];

/**
 * Wat de provincie in een periode heeft, per balie. Live gevraagd en nergens
 * bewaard; een kort geheugen in het proces vangt een dubbelklik of een tweede
 * lid met dezelfde vraag op, zodat niet elke klik een aanvraag bij hen wordt.
 */
const STOCK_CACHE_MS = 10 * 60 * 1000;
const STOCK_CACHE_MAX = 200;
const stockCache = new Map<string, { at: number; rows: ProvincieWarehouseStock[] }>();

const liveLimiter = new LiveLimiter();
const oneAtATime = serialized(1500, (ms) => new Promise((resolve) => setTimeout(resolve, ms)));

/**
 * `null`: geen gekoppeld artikel (meer). `'BUSY'`: de rem staat erop, zie
 * `live-limit.ts`. Enkel een artikel dat aan een van onze items hangt, kan
 * gevraagd worden: dat is het enige waar het scherm de vraag toont.
 */
export async function provincieStock(input: {
  provincieItemId: string;
  from: string;
  to: string;
  userId: string;
}): Promise<ProvincieWarehouseStock[] | null | 'BUSY'> {
  const item = await prisma.provincieItem.findFirst({
    where: { id: input.provincieItemId, missingSince: null, matches: { some: {} } },
    select: { rentMagicId: true, warehouses: true },
  });
  if (!item) return null;

  const key = `${item.rentMagicId}|${input.from}|${input.to}`;
  const cached = stockCache.get(key);
  if (cached && Date.now() - cached.at < STOCK_CACHE_MS) return cached.rows;

  if (!liveLimiter.take(input.userId, Date.now())) return 'BUSY';
  const rows = await oneAtATime(() =>
    fetchStock({
      rentMagicId: item.rentMagicId,
      from: input.from,
      to: input.to,
      warehouses: item.warehouses,
    })
  );
  if (stockCache.size >= STOCK_CACHE_MAX) {
    const oldest = stockCache.keys().next().value;
    if (oldest !== undefined) stockCache.delete(oldest);
  }
  stockCache.set(key, { at: Date.now(), rows });
  return rows;
}
