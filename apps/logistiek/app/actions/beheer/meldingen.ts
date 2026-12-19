'use server';

import { revalidatePath } from 'next/cache';
import { requireManage } from '@/lib/session';
import { saveError, saveOk, type SaveState } from '@vtk/ui/save-state';
import { parseChoices } from '@/lib/uitleen-notify';
import { savePreferences, teamPreferences } from '@/lib/uitleen-server/meldingen';

/**
 * De meldingen van een teamlid bewaren (M21): van jezelf op "Mijn meldingen",
 * of van een ander teamlid in het raster eronder. Enkel voor wie in dat raster
 * staat: iemand buiten het team een keuze geven, heeft geen zin (bij het
 * versturen telt het recht toch opnieuw).
 */
export async function saveNotifyPreferencesAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requireManage();
  const userId = String(formData.get('userId') ?? '') || session.user.id;
  const choices = parseChoices((name) => {
    const value = formData.get(name);
    return typeof value === 'string' ? value : null;
  });
  if (!choices) return saveError('CHOICE_INVALID');

  const team = await teamPreferences(session.user.id);
  if (!team.some((member) => member.userId === userId)) return saveError('NOT_IN_TEAM');

  await savePreferences(userId, choices);
  revalidatePath('/beheer/instellingen/meldingen');
  revalidatePath('/beheer/instellingen');
  return saveOk();
}
