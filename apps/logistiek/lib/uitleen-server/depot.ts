import 'server-only';
import { prisma } from '@vtk/db';
import { requesterLabel } from '@/lib/uitleen';
import { depotToOrderGroups, type DepotOrderLine } from '@/lib/depot';

/**
 * De catalogus van de provincie voor een lid op /depot (D14): alles wat nog in
 * hun catalogus staat, en bewust zonder prijzen. Het lid betaalt de provincie
 * niet zelf, en een prijs die hier staat, leest als een belofte van VTK.
 */
export async function depotCatalogue() {
  return prisma.provincieItem.findMany({
    where: { missingSince: null },
    orderBy: [{ categoryName: 'asc' }, { name: 'asc' }],
    select: {
      id: true,
      rentMagicId: true,
      name: true,
      subtitle: true,
      brand: true,
      categoryName: true,
      subcategoryName: true,
      warehouses: true,
      maxPerCustomer: true,
      imageUrl: true,
      itemUrl: true,
    },
  });
}

export type DepotCatalogueItem = Awaited<ReturnType<typeof depotCatalogue>>[number];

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
