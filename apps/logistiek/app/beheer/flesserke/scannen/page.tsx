import { prisma } from '@vtk/db';
import { requireManage } from '@/lib/session';
import { formatContentAmount } from '@/lib/uitleen';
import { collectEnGoOrderView, leftoverOrderOptions } from '@/lib/collectengo/server';
import { FlesserkeScanner } from './scanner';

export const metadata = { title: 'Flesserke scannen' };

/**
 * /beheer/flesserke/scannen (M2): voorraad toevoegen met een scanner. Een USB-
 * of bluetoothscanner typt de code in het veld; een browser met
 * `BarcodeDetector` (Chrome op Android) kan ook de camera gebruiken.
 *
 * `?bestelling=<id>` (M31): het overschot van een Collect&Go-bestelling. Een
 * onbekende code koppel je dan aan een van haar producten.
 */
export default async function FlesserkeScanPage({
  searchParams,
}: {
  searchParams: Promise<{ bestelling?: string | string[] }>;
}) {
  await requireManage();
  const params = await searchParams;
  const orderId = typeof params.bestelling === 'string' && params.bestelling.trim() ? params.bestelling.trim() : null;
  const [items, barcodes, orders, order] = await Promise.all([
    prisma.uitleenFlesserkeItem.findMany({
      where: { active: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, brand: true, contentAmount: true, contentUnit: true, quantity: true },
    }),
    prisma.uitleenFlesserkeBarcode.findMany({
      where: { item: { active: true } },
      select: { code: true, itemId: true },
    }),
    leftoverOrderOptions(orderId),
    orderId ? collectEnGoOrderView(orderId) : null,
  ]);

  return (
    <FlesserkeScanner
      items={items.map((item) => ({
        id: item.id,
        name: item.name,
        brand: item.brand,
        content: formatContentAmount(item.contentAmount, item.contentUnit) || null,
        quantity: item.quantity,
      }))}
      barcodes={Object.fromEntries(barcodes.map((barcode) => [barcode.code, barcode.itemId]))}
      orders={orders}
      order={order ? { id: order.id, reservationNumber: order.reservationNumber, lines: order.lines } : null}
    />
  );
}
