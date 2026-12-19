'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@vtk/db';
import { saveError, saveOk, type SaveState } from '@vtk/ui/save-state';
import { parseTripsWanted } from '@/lib/driver-load';
import { requireSession } from '@/lib/session';
import { parseDateOnly, startOfWeek } from '@/lib/uitleen';
import { isVanDriver } from '@/lib/uitleen-server';

/**
 * Hoeveel ritten je wil rijden (M17, M20), vanuit /ritten/beschikbaarheid.
 *
 * Twee getallen in één formulier: je gewone aantal per week
 * (`UitleenDriver.tripsPerWeekWanted`) en, voor de week die open staat, een
 * ander aantal (`UitleenDriverAvailabilityNote.tripsWanted`). Een leeg veld is
 * "niet ingevuld" (gewoonte) of "zoals gewoonlijk" (week), nooit nul.
 *
 * Enkel voor karchauffeurs, zoals de rest van die pagina: een autochauffeur
 * geeft niets door en wordt rechtstreeks gecontacteerd.
 *
 * Een voorkeur, geen limiet: dit verandert enkel de volgorde in "Wie kan er
 * rijden?" en het getal achter de naam in de planning.
 *
 * Foutcodes (mapt de client op een melding): `NOT_VAN_DRIVER`, `INVALID_WEEK`,
 * `INVALID_NUMBER`.
 */
export async function saveTripsWantedAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requireSession();
  if (!(await isVanDriver(session.user.id))) return saveError('NOT_VAN_DRIVER');

  const day = parseDateOnly(String(formData.get('week') ?? ''));
  if (!day) return saveError('INVALID_WEEK');
  const weekStart = startOfWeek(day);

  const perWeek = parseTripsWanted(formData.get('perWeek'));
  // "Zoals gewoonlijk" is een keuze en geen leeg getal: zo kan je een week op
  // nul zetten ("deze week liever geen") zonder dat dat met "niets" botst.
  const thisWeek = formData.get('thisWeekMode') === 'custom' ? parseTripsWanted(formData.get('thisWeek')) : null;
  if (perWeek === undefined || thisWeek === undefined) return saveError('INVALID_NUMBER');
  if (formData.get('thisWeekMode') === 'custom' && thisWeek === null) return saveError('INVALID_NUMBER');

  const userId = session.user.id;
  await prisma.$transaction(async (tx) => {
    await tx.uitleenDriver.update({ where: { userId }, data: { tripsPerWeekWanted: perWeek } });
    if (thisWeek === null) {
      // De rij blijft enkel staan voor een nota; zonder nota is ze weg (een lege
      // nota is geen nota, zie `setAvailabilityNoteAction`).
      await tx.uitleenDriverAvailabilityNote.deleteMany({ where: { userId, weekStart, text: '' } });
      await tx.uitleenDriverAvailabilityNote.updateMany({ where: { userId, weekStart }, data: { tripsWanted: null } });
    } else {
      await tx.uitleenDriverAvailabilityNote.upsert({
        where: { userId_weekStart: { userId, weekStart } },
        create: { userId, weekStart, text: '', tripsWanted: thisWeek },
        update: { tripsWanted: thisWeek },
      });
    }
  });

  revalidatePath('/ritten/beschikbaarheid');
  revalidatePath('/beheer/vervoer/week');
  revalidatePath('/beheer/statistieken');
  return saveOk();
}
