import 'server-only';

import { prisma } from '@vtk/db';
import { fetchStock } from './fetch';
import { LiveLimiter, serialized } from './live-limit';
import type { ProvinciePeriodPrice, ProvincieWarehouseStock } from './parse';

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
      itemUrl: true,
      lastSeenAt: true,
      missingSince: true,
      matches: {
        orderBy: { createdAt: 'asc' },
        select: { item: { select: { id: true, name: true, active: true } } },
      },
    },
  });
  return rows.map((row) => ({
    ...row,
    periodPrices: Array.isArray(row.periodPrices) ? (row.periodPrices as ProvinciePeriodPrice[]) : [],
    matches: row.matches.map((match) => match.item),
  }));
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
export async function provincieAlternativesFor(uitleenItemId: string) {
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
          imageUrl: true,
          warehouses: true,
          rentMagicId: true,
          // Geen `periodPrices`: een lid ziet geen prijzen van de provincie
          // (D14). Logistiek bestelt, en wat de client niet krijgt, staat ook
          // niet in de HTML.
        },
      },
    },
  });
  return matches.map(({ provincieItem: row }) => row);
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
