'use server';

import { revalidatePath } from 'next/cache';
import { saveError, saveOk, type SaveState } from '@vtk/ui/save-state';
import { requireManage } from '@/lib/session';
import { syncFlesserkeItemTotals } from '@/lib/uitleen-server';
import { normalizeBarcode } from '@/lib/flesserke-barcode';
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
 * Verwachte invoerfouten komen terug als `saveError`, ze worden niet gegooid.
 */
export async function addScannedStockAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireManage();
  const code = normalizeBarcode(String(formData.get('code') ?? ''));
  if (!code) return saveError('CODE_INVALID');

  const quantity = Number(String(formData.get('quantity') ?? '').trim());
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10_000) return saveError('QUANTITY_INVALID');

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

  const outcome = await runSerializable(async (tx) => {
    const known = await tx.uitleenFlesserkeBarcode.findUnique({
      where: { code },
      select: { itemId: true, item: { select: { active: true } } },
    });

    let itemId: string;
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
    } else {
      if (!newName) return { error: 'NAME_REQUIRED' as const };
      const created = await tx.uitleenFlesserkeItem.create({
        data: { name: newName, brand: newBrand || null, quantity: 0 },
        select: { id: true },
      });
      itemId = created.id;
      await tx.uitleenFlesserkeBarcode.create({ data: { code, itemId } });
    }

    await tx.uitleenFlesserkeBatch.create({
      data: { itemId, quantity, expiryDate, note: 'Gescand' },
    });
    await syncFlesserkeItemTotals(tx, itemId);
    const item = await tx.uitleenFlesserkeItem.findUniqueOrThrow({
      where: { id: itemId },
      select: { name: true, brand: true, quantity: true },
    });
    return { error: null, item };
  });

  if (outcome.error !== null) return saveError(outcome.error);

  revalidateBeheer();
  revalidatePath('/beheer/flesserke/scannen');
  revalidatePath('/flesserke');
  const name = [outcome.item.brand, outcome.item.name].filter(Boolean).join(' ');
  return saveOk(`${quantity} × ${name} toegevoegd; nu ${outcome.item.quantity} in voorraad.`);
}
