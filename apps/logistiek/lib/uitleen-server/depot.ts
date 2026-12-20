import 'server-only';
import { prisma } from '@vtk/db';
import { requesterLabel } from '@/lib/uitleen';
import { depotToOrderGroups, type DepotOrderLine } from '@/lib/depot';
import {
  depotCategoryKey,
  depotRowsToCategories,
  PROVINCIE_DETAIL_SELECT,
  PROVINCIE_ENTRY_SELECT,
  provincieItemToCatalogEntry,
} from '@/lib/depot-entry';
import type { CatalogEntry, CatalogEntryCategory } from '@/lib/catalog-entry';
import type { TemplateDepotArticle } from '@/lib/request-template';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import { buildProvincieContent } from '@/lib/provincie/content';
import { storedImageKeys } from '@/lib/provincie/server';

/**
 * De catalogus van de provincie voor een lid, als bron "Depot" op /materiaal
 * (D14, D15): alles wat nog in hun catalogus staat, per categorie en in de vorm
 * van de catalogus (`provincieItemToCatalogEntry`). Bewust zonder prijzen: het
 * lid betaalt de provincie niet zelf, en een prijs die hier staat, leest als
 * een belofte van VTK.
 */
export async function depotCatalogue(): Promise<CatalogEntryCategory[]> {
  const rows = await prisma.provincieItem.findMany({
    where: { missingSince: null },
    orderBy: [{ categoryName: 'asc' }, { name: 'asc' }],
    select: PROVINCIE_ENTRY_SELECT,
  });
  // De foto's die de sync al in onze bucket zette; de rest toont de foto bij RentMagic.
  return depotRowsToCategories(rows, await storedImageKeys(rows));
}

/**
 * Eén artikel voor zijn detailvenster (`/materiaal/depot/<nummer>`), op het
 * nummer van de provincie, met alles wat de sync ervan bewaart: de foto's, de
 * beschrijving, de eigenschappen (in de taal van de lezer: Ja/Nee, getallen)
 * en de handleidingen. Een verdwenen artikel niet: dat kan je niet meer
 * aanvragen.
 */
export async function depotEntry(
  rentMagicId: string,
  locale: LogistiekLocale = 'nl'
): Promise<{ entry: CatalogEntry; categoryName: string } | null> {
  const row = await prisma.provincieItem.findFirst({
    where: { rentMagicId, missingSince: null },
    select: PROVINCIE_DETAIL_SELECT,
  });
  if (!row) return null;
  const content = buildProvincieContent(row, await storedImageKeys([row]), locale);
  return { entry: provincieItemToCatalogEntry(row, content), categoryName: depotCategoryKey(row).name };
}

/**
 * De artikels die een sjabloon noemt, om de lijnen na te kijken voor ze erin
 * gaan (`checkTemplateDepotLines`): naam, maximum per aanvraag en of ze
 * verdwenen zijn. Een id die geen artikel is, staat er niet in. Geen prijzen.
 */
export async function templateDepotArticles(
  ids: string[],
  client: Pick<typeof prisma, 'provincieItem'> = prisma
): Promise<Map<string, TemplateDepotArticle>> {
  if (ids.length === 0) return new Map();
  const rows = await client.provincieItem.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, maxPerCustomer: true, missingSince: true },
  });
  return new Map(
    rows.map((row) => [
      row.id,
      { id: row.id, name: row.name, maxPerCustomer: row.maxPerCustomer, missing: row.missingSince !== null },
    ])
  );
}

/**
 * Wat Logistiek nog moet bestellen bij de provincie, per balie: toegekend op
 * een goedgekeurde aanvraag en nog niet besteld.
 */
export async function depotToOrder() {
  const rows = await prisma.uitleenDepotLine.findMany({
    where: { lineStatus: 'APPROVED', orderedAt: null, reservation: { status: 'APPROVED' } },
    select: {
      id: true,
      reservationId: true,
      itemName: true,
      rentMagicId: true,
      quantity: true,
      warehouse: true,
      lineStatus: true,
      orderedAt: true,
      provincieItem: { select: { itemUrl: true } },
      reservation: {
        select: {
          status: true,
          eventName: true,
          pickupDate: true,
          returnDate: true,
          requesterType: true,
          requesterName: true,
          group: { select: { nameNl: true } },
        },
      },
    },
  });
  const lines: Array<DepotOrderLine & { itemUrl: string }> = rows.map((row) => ({
    id: row.id,
    reservationId: row.reservationId,
    itemName: row.itemName,
    rentMagicId: row.rentMagicId,
    quantity: row.quantity,
    warehouse: row.warehouse,
    lineStatus: row.lineStatus,
    orderedAt: row.orderedAt,
    itemUrl: row.provincieItem.itemUrl,
    reservation: {
      status: row.reservation.status,
      eventName: row.reservation.eventName,
      requester: requesterLabel(row.reservation),
      pickupDate: row.reservation.pickupDate,
      returnDate: row.reservation.returnDate,
    },
  }));
  return depotToOrderGroups(lines);
}
