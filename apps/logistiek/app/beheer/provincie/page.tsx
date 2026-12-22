import { Stack } from '@/components/kit';
import { requireManage } from '@/lib/session';
import { matchableItems, provincieCatalogue, provincieImageStats } from '@/lib/provincie/server';
import { provincieSyncProgress, readProvincieSyncState } from '@/lib/provincie/sync';
import { mayRunNow, nextAllowedAt } from '@/lib/provincie/schedule';
import { sortWarehouses } from '@/lib/provincie/parse';
import { ProvincieCatalogue } from './provincie-catalogue';
import { SyncStatus } from './sync-status';

export const metadata = { title: 'Provincie' };

/**
 * De catalogus van de provinciale uitleendienst Vlaams-Brabant (M24 deel A):
 * wat er elke nacht uit hun publieke shop gelezen wordt, en welk artikel bij
 * welk item van ons hoort. Zie docs/provincie-uitleendienst.md.
 */
export default async function BeheerProvinciePage() {
  await requireManage();
  const [rows, items, state, sync, images] = await Promise.all([
    provincieCatalogue(),
    matchableItems(),
    readProvincieSyncState(),
    provincieSyncProgress(),
    provincieImageStats(),
  ]);
  const now = new Date();
  const warehouses = sortWarehouses(rows.flatMap((row) => row.warehouses));
  const categories = [...new Set(rows.map((row) => row.categoryName).filter((name): name is string => Boolean(name)))].sort(
    (a, b) => a.localeCompare(b, 'nl')
  );

  return (
    <Stack>
      <SyncStatus
        state={state}
        running={sync.running}
        progress={sync.images}
        images={images}
        canRun={mayRunNow(state, now, 'knop')}
        nextAt={nextAllowedAt(state, 'knop')}
        present={rows.filter((row) => row.missingSince === null).length}
        linked={rows.filter((row) => row.matches.length > 0).length}
      />
      <ProvincieCatalogue rows={rows} items={items} warehouses={warehouses} categories={categories} />
    </Stack>
  );
}
