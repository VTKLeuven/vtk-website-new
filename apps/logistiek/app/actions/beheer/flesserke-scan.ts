'use server';

import { revalidatePath } from 'next/cache';
import { saveError, saveOk, type SaveState } from '@vtk/ui/save-state';
import { requireManage } from '@/lib/session';
import { syncFlesserkeItemTotals } from '@/lib/uitleen-server';
import { normalizeBarcode } from '@/lib/flesserke-barcode';
import { MAX_SCAN_QUANTITY } from '@/lib/flesserke-scan-entry';
import { leftoverBatchNote } from '@/lib/collectengo/leftover';
import { normalizeProductKey } from '@/lib/collectengo/match';
import { CONTENT_UNITS } from '@/lib/uitleen';
import { runSerializable } from '@/lib/tx';
import { revalidateBeheer } from './shared';

/**
 * Voorraad toevoegen met de scanner (M2): één gescande code wordt één lading.
 *
 * Een gekende code hoort bij haar product. Een onbekende code wordt gekoppeld
 * aan het product dat het teamlid kiest, of aan een nieuw product dat hier
 * aangemaakt wordt; de volgende scan herkent ze. De vervaldatum vult het
 * teamlid zelf in, zoals de meeting vroeg; enkel wat niet vervalt (borden,
 * kuisgerief) mag zonder datum, en dat moet je dan aanvinken.
 *
 * Overschot van een Collect&Go-bestelling (M31): met `orderId` zegt de notitie
 * van de lading van welke bestelling het komt. Met `lineId` koppelde het team
 * de code via een product uit die bestelling; dan onthouden we ook naar welk
 * item dat product ging (`CollectEnGoProductMatch`), zodat de volgende
 * bestelling het herkent, en zetten we het op de lijn.
 *
 * Verwachte invoerfouten komen terug als `saveError`, ze worden niet gegooid.
 */
export async function addScannedStockAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireManage();
  const code = normalizeBarcode(String(formData.get('code') ?? ''));
  if (!code) return saveError('CODE_INVALID');

  const quantity = Number(String(formData.get('quantity') ?? '').trim());
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_SCAN_QUANTITY) return saveError('QUANTITY_INVALID');

  const noExpiry = formData.get('noExpiry') === 'on';
  const expiryRaw = String(formData.get('expiryDate') ?? '').trim();
  let expiryDate: Date | null = null;
  if (!noExpiry) {
    if (!expiryRaw) return saveError('DATE_REQUIRED');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryRaw)) return saveError('DATE_INVALID');
    expiryDate = new Date(`${expiryRaw}T00:00:00.000Z`);
    // `Date` rolt 31 februari door naar 3 maart: enkel een datum die heen en
    // terug dezelfde blijft, bestaat.
    if (Number.isNaN(expiryDate.getTime()) || expiryDate.toISOString().slice(0, 10) !== expiryRaw) {
      return saveError('DATE_INVALID');
    }
  }

  const chosenItemId = String(formData.get('itemId') ?? '').trim();
  const newName = String(formData.get('newName') ?? '').trim().slice(0, 200);
  const newBrand = String(formData.get('newBrand') ?? '').trim().slice(0, 120);
  const newContentAmount = String(formData.get('newContentAmount') ?? '').trim().slice(0, 40);
  const unitInput = String(formData.get('newContentUnit') ?? '').trim();
  const newContentUnit = (CONTENT_UNITS as readonly string[]).includes(unitInput) ? unitInput : '';
  const orderId = String(formData.get('orderId') ?? '').trim();
  const lineId = String(formData.get('lineId') ?? '').trim();

  const outcome = await runSerializable(async (tx) => {
    const order = orderId
      ? await tx.collectEnGoOrder.findUnique({
          where: { id: orderId },
          select: {
            id: true,
            reservationNumber: true,
            event: { select: { name: true } },
            reservation: { select: { eventName: true } },
          },
        })
      : null;
    if (orderId && !order) return { error: 'ORDER_NOT_FOUND' as const };
    // Een nieuwe mail met hetzelfde reservatienummer vervangt de lijnen; dan
    // bestaat de lijn die het scherm toonde niet meer.
    const line =
      order && lineId
        ? await tx.collectEnGoOrderLine.findFirst({
            where: { id: lineId, orderId: order.id },
            select: { id: true, productName: true },
          })
        : null;
    if (lineId && !line) return { error: 'LINE_NOT_FOUND' as const };

    const known = await tx.uitleenFlesserkeBarcode.findUnique({
      where: { code },
      select: { itemId: true, item: { select: { active: true } } },
    });

    let itemId: string;
    let linked = false;
    if (known) {
      // Iemand koppelde dezelfde code net aan iets anders: niet stil overschrijven.
      if (chosenItemId && chosenItemId !== known.itemId) return { error: 'CODE_TAKEN' as const };
      if (!known.item.active) return { error: 'ITEM_INACTIVE' as const };
      itemId = known.itemId;
    } else if (chosenItemId) {
      const item = await tx.uitleenFlesserkeItem.findFirst({
        where: { id: chosenItemId, active: true },
        select: { id: true },
      });
      if (!item) return { error: 'NOT_FOUND' as const };
      itemId = item.id;
      await tx.uitleenFlesserkeBarcode.create({ data: { code, itemId } });
      linked = true;
    } else {
      if (!newName) return { error: 'NAME_REQUIRED' as const };
      const created = await tx.uitleenFlesserkeItem.create({
        data: {
          name: newName,
          brand: newBrand || null,
          contentAmount: newContentAmount || null,
          contentUnit: newContentUnit || null,
          quantity: 0,
        },
        select: { id: true },
      });
      itemId = created.id;
      await tx.uitleenFlesserkeBarcode.create({ data: { code, itemId } });
      linked = true;
    }

    if (line && linked) {
      // Onthouden waar dit Colruyt-product naartoe ging, zodat de volgende
      // bestelling het herkent, en de lijn zelf laten weten dat ze een code heeft.
      const productKey = normalizeProductKey(line.productName);
      await tx.collectEnGoProductMatch.upsert({
        where: { productKey },
        create: { productKey, productName: line.productName, flesserkeItemId: itemId },
        update: { productName: line.productName, flesserkeItemId: itemId },
      });
      await tx.collectEnGoOrderLine.update({ where: { id: line.id }, data: { flesserkeItemId: itemId } });
    }

    const note = order
      ? leftoverBatchNote({
          reservationNumber: order.reservationNumber,
          eventName: order.event?.name ?? null,
          reservationName: order.reservation?.eventName ?? null,
        })
      : 'Gescand';
    await tx.uitleenFlesserkeBatch.create({
      data: { itemId, quantity, expiryDate, note },
    });
    await syncFlesserkeItemTotals(tx, itemId);
    const item = await tx.uitleenFlesserkeItem.findUniqueOrThrow({
      where: { id: itemId },
      select: { name: true, brand: true, quantity: true },
    });
    return { error: null, item, orderId: order?.id ?? null };
  });

  if (outcome.error !== null) return saveError(outcome.error);

  revalidateBeheer();
  revalidatePath('/beheer/flesserke/scannen');
  revalidatePath('/flesserke');
  if (outcome.orderId) {
    revalidatePath('/beheer/collectengo');
    revalidatePath(`/beheer/collectengo/${outcome.orderId}`);
  }
  const name = [outcome.item.brand, outcome.item.name].filter(Boolean).join(' ');
  return saveOk(`${quantity} × ${name} toegevoegd; nu ${outcome.item.quantity} in voorraad.`);
}
