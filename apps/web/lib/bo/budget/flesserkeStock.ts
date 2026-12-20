import 'server-only';

import { prisma } from '@vtk/db';
import { collectGoProductId, normalizeProductKey, type FlesserkeStock } from './flesserke';

/**
 * Aanvragen in deze statussen houden flesserke vast, zoals
 * `FLESSERKE_RESERVING_STATUSES` in `apps/logistiek/lib/uitleen-server/flesserke.ts`
 * (D1: reserveren vanaf het indienen). Wijzig ze samen.
 */
const RESERVING_STATUSES = ['REQUESTED', 'APPROVED', 'PICKED_UP'] as const;

/**
 * De voorraad van het flesserke voor de budgeteditor (M9). Enkel lezen, uit de
 * tabellen van de uitleendienst in dezelfde database; niets gaat naar
 * Collect&Go.
 *
 * Enkel voor wie in de admin een budget opent: een deellink naar buiten krijgt
 * dit niet mee.
 */
export async function loadFlesserkeStock(): Promise<FlesserkeStock> {
  const [items, reserved, remembered] = await Promise.all([
    prisma.uitleenFlesserkeItem.findMany({
      where: { active: true },
      select: { id: true, name: true, brand: true, contentAmount: true, contentUnit: true, colruytUrl: true, quantity: true },
    }),
    prisma.uitleenFlesserkeLine.groupBy({
      by: ['flesserkeItemId'],
      // Een geweigerde lijn houdt niets vast (M26), zoals `HOLDING_FLESSERKE_LINE`
      // in `apps/logistiek/lib/flesserke-decision.ts`.
      where: { lineStatus: { not: "REJECTED" }, reservation: { status: { in: [...RESERVING_STATUSES] } } },
      _sum: { quantity: true },
    }),
    prisma.collectEnGoProductMatch.findMany({ select: { productKey: true, flesserkeItemId: true } }),
  ]);

  const reservedBy = new Map(reserved.map((row) => [row.flesserkeItemId, row._sum.quantity ?? 0]));
  const keysBy = new Map<string, Set<string>>();
  for (const match of remembered) {
    const set = keysBy.get(match.flesserkeItemId) ?? new Set<string>();
    set.add(match.productKey);
    keysBy.set(match.flesserkeItemId, set);
  }

  return {
    items: items.map((item) => {
      const keys = keysBy.get(item.id) ?? new Set<string>();
      const content = [item.contentAmount, item.contentUnit].filter(Boolean).join('');
      for (const name of [
        [item.brand, item.name, content].filter(Boolean).join(' '),
        [item.brand, item.name].filter(Boolean).join(' '),
        item.name,
      ]) {
        const key = normalizeProductKey(name);
        if (key) keys.add(key);
      }
      const productId = collectGoProductId(item.colruytUrl);
      return {
        id: item.id,
        name: [item.brand, item.name].filter(Boolean).join(' '),
        available: Math.max(0, item.quantity - (reservedBy.get(item.id) ?? 0)),
        productIds: productId ? [productId] : [],
        keys: [...keys],
      };
    }),
  };
}
