import { InventoryManager } from '@/app/beheer/materiaal/inventory-manager';
import { requireOwnerManage } from '@/lib/session';
import { adminInventory } from '@/lib/uitleen-server';

export const metadata = { title: 'Inventaris Theokot' };

/** Wat het Theokot uitleent; hetzelfde scherm als de inventaris van Logistiek. */
export default async function BeheerTheokotInventarisPage() {
  await requireOwnerManage('THEOKOT');
  const { categories, items } = await adminInventory('THEOKOT');
  return <InventoryManager owner="THEOKOT" categories={categories} items={items} />;
}
