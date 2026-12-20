import 'server-only';
import { prisma } from '@vtk/db';
import { requesterLabel } from '@/lib/uitleen';
import { depotToOrderGroups, type DepotOrderLine } from '@/lib/depot';
import {
  depotCategoryKey,
  depotRowsToCategories,
  PROVINCIE_ENTRY_SELECT,
  provincieItemToCatalogEntry,
} from '@/lib/depot-entry';
import type { CatalogEntry, CatalogEntryCategory } from '@/lib/catalog-entry';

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
  return depotRowsToCategories(rows);
}

/**
 * Eén artikel voor zijn detailvenster (`/materiaal/depot/<nummer>`), op het
 * nummer van de provincie. Een verdwenen artikel niet: dat kan je niet meer
 * aanvragen.
 */
export async function depotEntry(rentMagicId: string): Promise<{ entry: CatalogEntry; categoryName: string } | null> {
  const row = await prisma.provincieItem.findFirst({
    where: { rentMagicId, missingSince: null },
    select: PROVINCIE_ENTRY_SELECT,
  });
  if (!row) return null;
  return { entry: provincieItemToCatalogEntry(row), categoryName: depotCategoryKey(row).name };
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
