'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@vtk/db';
import { saveError, saveOk, type SaveState } from '@vtk/ui/save-state';
import { requireManage } from '@/lib/session';
import { isWeekDownloadFormat, WEEK_DOWNLOAD_LABELS } from '@/lib/material-list';
import { WEEK_DOWNLOAD_SETTING_KEY } from '@/lib/uitleen-server';

/** "Week downloaden als" (M15, D3): één PDF, een zip, of beide. */
export async function saveWeekDownloadFormatAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireManage();
  const format = String(formData.get('format') ?? '');
  if (!isWeekDownloadFormat(format)) return saveError('FORMAT_INVALID');
  const value = { format };
  await prisma.setting.upsert({
    where: { key: WEEK_DOWNLOAD_SETTING_KEY },
    update: { value },
    create: { key: WEEK_DOWNLOAD_SETTING_KEY, value },
  });
  revalidatePath('/beheer/instellingen');
  // De knop zegt wat hij downloadt, dus ook de schermen waar hij staat.
  revalidatePath('/beheer/kalender');
  revalidatePath('/beheer/aanvragen');
  // De toast zegt wat de knop nu geeft, niet enkel dat er iets bewaard is.
  return saveOk(`Opgeslagen: de week downloadt nu als ${WEEK_DOWNLOAD_LABELS[format].inSentence}.`);
}
