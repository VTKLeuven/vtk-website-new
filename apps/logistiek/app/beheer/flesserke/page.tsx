import { requireManage } from '@/lib/session';
import { adminFlesserke } from '@/lib/uitleen-server';
import { FlesserkeManager } from './flesserke-manager';

export const metadata = { title: 'Flesserke' };

export default async function BeheerFlesserkePage({
  searchParams,
}: {
  searchParams: Promise<{ vervalt?: string | string[] }>;
}) {
  await requireManage();
  const [{ categories, items }, params] = await Promise.all([adminFlesserke(), searchParams]);
  return (
    <FlesserkeManager categories={categories} items={items} initialExpiring={params.vervalt === 'maand'} />
  );
}
