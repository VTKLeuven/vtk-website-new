import { prisma } from '@vtk/db';
import { requireManage } from '@/lib/session';
import { formatContentAmount } from '@/lib/uitleen';
import { FlesserkeScanner } from './scanner';

export const metadata = { title: 'Flesserke scannen' };

/**
 * /beheer/flesserke/scannen (M2): voorraad toevoegen met een scanner. Een USB-
 * of bluetoothscanner typt de code in het veld; een browser met
 * `BarcodeDetector` (Chrome op Android) kan ook de camera gebruiken.
 */
export default async function FlesserkeScanPage() {
  await requireManage();
  const [items, barcodes] = await Promise.all([
    prisma.uitleenFlesserkeItem.findMany({
      where: { active: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, brand: true, contentAmount: true, contentUnit: true, quantity: true },
    }),
    prisma.uitleenFlesserkeBarcode.findMany({
      where: { item: { active: true } },
      select: { code: true, itemId: true },
    }),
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
    />
  );
}
