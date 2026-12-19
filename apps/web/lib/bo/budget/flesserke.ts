import { parseCollectGoUrl } from '@/lib/collectgo/product';
import type { CostRow } from './types';

/*
 * Wat het flesserke van Logistiek al heeft, naast een budgetregel (M9 van de
 * meeting van Logistiek, december 2026).
 *
 * Een post die bij Collect&Go bestelt wat al in het flesserke staat, betaalt
 * twee keer. Het budget wist niet wat er in het flesserke zit; de uitleendienst
 * (`apps/logistiek`) houdt die voorraad bij in dezelfde database. Dit legt een
 * regel naast die voorraad en zegt hoeveel er nog vrij is.
 *
 * Enkel lezen, en enkel een hint: de voorraad op de dag van het budget is niet
 * die op de dag van het evenement. Puur, zodat de editor en de controles
 * hetzelfde zeggen; het ophalen staat in `flesserkeStock.ts`.
 */

export type FlesserkeStockItem = {
  id: string;
  name: string;
  /** Voorraad min wat open aanvragen al reserveren, zoals de uitleendienst rekent. */
  available: number;
  /** Product-id's van collectandgo.be (uit de Colruyt-link van het item). */
  productIds: string[];
  /** Genormaliseerde productnamen waaronder het item gekend is (`normalizeProductKey`). */
  keys: string[];
};

export type FlesserkeStock = { items: FlesserkeStockItem[] };

/**
 * Diakritische tekens en leestekens weg, alles klein: om te vergelijken.
 *
 * Een kopie van `normalizeProductKey` in `apps/logistiek/lib/collectengo/match.ts`,
 * want `CollectEnGoProductMatch.productKey` is daarmee gemaakt. Wijzig ze samen;
 * `test/boBudgetFlesserke.test.ts` legt de vorm vast.
 */
export function normalizeProductKey(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim()
    .replace(/ {2,}/g, ' ');
}

/** Het product-id achter een link naar collectandgo.be, of null. */
export function collectGoProductId(url: string | null | undefined): string | null {
  if (!url) return null;
  const ref = parseCollectGoUrl(url);
  return ref && 'productId' in ref ? ref.productId : null;
}

/**
 * Het flesserke-item bij een budgetregel, of null.
 *
 * Eerst op het product van collectandgo.be (de link van de regel tegen de
 * Colruyt-link van het item): dat is hetzelfde product in dezelfde
 * verpakking. Daarna op de naam: de naam die collectandgo.be bij de laatste
 * prijscontrole gaf, of de naam van de regel, tegen de namen waaronder
 * Logistiek het item kent (ook die uit de bestelmails). Enkel regels die bij
 * Collect&Go of uit het flesserke komen: een zaal of een offerte heeft niets in
 * het flesserke.
 */
export function flesserkeFor(row: CostRow, stock: FlesserkeStock | null | undefined): FlesserkeStockItem | null {
  if (!stock || stock.items.length === 0) return null;
  const type = row.source?.type;
  if (type !== 'collectgo' && type !== 'flesserke') return null;

  const productId = collectGoProductId(row.source?.url);
  if (productId) {
    const byProduct = stock.items.find((item) => item.productIds.includes(productId));
    if (byProduct) return byProduct;
  }
  const names = [row.lastCheck?.name, row.name]
    .map((name) => (name ? normalizeProductKey(name) : ''))
    .filter(Boolean);
  for (const key of names) {
    const byName = stock.items.find((item) => item.keys.includes(key));
    if (byName) return byName;
  }
  return null;
}

/**
 * Hoeveel de knop in "Uit Flesserke" zet: wat de regel nodig heeft, of wat er
 * vrij is als dat minder is.
 */
export function flesserkeFill(units: number, available: number): number {
  return Math.max(0, Math.min(units, available));
}
