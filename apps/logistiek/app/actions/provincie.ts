'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@vtk/db';
import { externalRequestsBlocked, requireManage, requireSession } from '@/lib/session';
import { getLogistiekSettings } from '@/lib/uitleen-server';
import { runProvincieSync } from '@/lib/provincie/sync';
import { provincieStock } from '@/lib/provincie/server';
import { brusselsToday, checkAvailabilityQuery, type AvailabilityQueryError } from '@/lib/provincie/availability';
import type { ProvincieWarehouseStock } from '@/lib/provincie/parse';
import type { ActionResult } from './uitleen';

function revalidateProvincie(itemIds: string[] = []) {
  revalidatePath('/beheer/provincie');
  for (const id of itemIds) revalidatePath(`/materiaal/${id}`);
}

const DATE_TIME = new Intl.DateTimeFormat('nl-BE', {
  timeZone: 'Europe/Brussels',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** "Nu bijwerken": dezelfde sync als de nacht, met hetzelfde slot en dezelfde rem. */
export async function syncProvincieNowAction(): Promise<ActionResult> {
  await requireManage();
  const outcome = await runProvincieSync('knop');
  revalidateProvincie();
  switch (outcome.status) {
    case 'done': {
      const { items = 0, created = 0, missing = 0, suspicious, images } = outcome.state;
      const parts = [`${items} artikels gelezen`];
      if (created > 0) parts.push(`${created} nieuw`);
      if (missing > 0) parts.push(`${missing} niet meer in de catalogus`);
      // De knop haalt maar een handvol foto's (`IMAGE_LIMITS`); de rest volgt 's nachts.
      const photos = images
        ? ` Foto's: ${images.downloaded} nieuw${images.pending > 0 ? `, ${images.pending} volgen bij de volgende ronde` : ''}.`
        : '';
      return {
        ok: true,
        message: `Catalogus bijgewerkt: ${parts.join(', ')}.${photos}${
          suspicious ? ' Er kwam veel minder terug dan er stond, dus niets is als verdwenen gemarkeerd.' : ''
        }`,
        warning: suspicious || undefined,
      };
    }
    case 'failed':
      return { ok: false, error: `De provincie antwoordde niet zoals verwacht (${outcome.state.error}). Probeer het over een uur opnieuw.` };
    case 'busy':
      return { ok: false, error: 'Er loopt al een sync. Ververs de pagina over een minuut.' };
    case 'too-soon':
      return {
        ok: false,
        error: outcome.nextAt
          ? `De catalogus is recent nog gelezen. Bijwerken kan opnieuw vanaf ${DATE_TIME.format(outcome.nextAt)}.`
          : 'De catalogus is recent nog gelezen.',
      };
    case 'not-now':
      return { ok: false, error: 'Bijwerken kan nu niet.' };
  }
}

/** "Koppel aan ons item". Een koppeling die al bestaat, is geen fout. */
export async function linkProvincieItemAction(provincieItemId: string, uitleenItemId: string): Promise<ActionResult> {
  const session = await requireManage();
  if (!provincieItemId || !uitleenItemId) return { ok: false, error: 'Kies eerst een item van ons.' };
  const [provincieItem, item] = await Promise.all([
    prisma.provincieItem.findUnique({ where: { id: provincieItemId }, select: { id: true } }),
    prisma.uitleenItem.findUnique({ where: { id: uitleenItemId, owner: 'LOGISTIEK' }, select: { id: true, name: true, active: true } }),
  ]);
  if (!provincieItem) return { ok: false, error: 'Dat artikel van de provincie bestaat niet meer.' };
  if (!item || !item.active) return { ok: false, error: 'Dat item staat niet (meer) in onze catalogus.' };

  await prisma.provincieItemMatch.upsert({
    where: { provincieItemId_uitleenItemId: { provincieItemId, uitleenItemId } },
    create: { provincieItemId, uitleenItemId, createdById: session.user.id },
    update: {},
  });
  revalidateProvincie([uitleenItemId]);
  return { ok: true, message: `Gekoppeld aan ${item.name}.` };
}

/** Een koppeling weghalen. Het artikel en ons item blijven allebei staan. */
export async function unlinkProvincieItemAction(provincieItemId: string, uitleenItemId: string): Promise<ActionResult> {
  await requireManage();
  await prisma.provincieItemMatch.deleteMany({ where: { provincieItemId, uitleenItemId } });
  revalidateProvincie([uitleenItemId]);
  return { ok: true, message: 'Koppeling weggehaald.' };
}

export type ProvincieAvailabilityResult =
  | { ok: true; rows: ProvincieWarehouseStock[] }
  | { ok: false; code: AvailabilityQueryError | 'NOT_FOUND' | 'UNREACHABLE' | 'BUSY' };

/**
 * "Beschikbaar van ... tot ...?": live gevraagd aan de provincie, niets bewaard.
 * Voor elk aangemeld lid; de meldingen zet het scherm zelf in de taal van het lid.
 */
export async function provincieAvailabilityAction(
  provincieItemId: string,
  from: string,
  to: string
): Promise<ProvincieAvailabilityResult> {
  const session = await requireSession();
  // Zoals de pagina zelf: een externe ziet het item niet zolang indienen dicht is.
  if (externalRequestsBlocked(session, await getLogistiekSettings())) return { ok: false, code: 'NOT_FOUND' };
  const check = checkAvailabilityQuery({ from, to }, brusselsToday(new Date()));
  if (!check.ok) return { ok: false, code: check.error };
  try {
    const rows = await provincieStock({ provincieItemId, from, to, userId: session.user.id });
    if (!rows) return { ok: false, code: 'NOT_FOUND' };
    if (rows === 'BUSY') return { ok: false, code: 'BUSY' };
    return { ok: true, rows };
  } catch (error) {
    console.error('[provincie] beschikbaarheid:', error instanceof Error ? error.message : error);
    return { ok: false, code: 'UNREACHABLE' };
  }
}
