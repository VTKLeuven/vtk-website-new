import 'server-only';
import { prisma } from '@vtk/db';
import { formatDateTime } from '@/lib/uitleen';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import { toNoteView, type NoteViewer, type ReservationNoteView } from '@/lib/reservation-notes';

/**
 * De opmerkingen bij een aanvraag (M18) die deze kijker mag lezen, oudste eerst,
 * klaar voor het scherm. Filteren gebeurt hier, op de server: wat de browser
 * krijgt, staat in de HTML, ook wat een knop niet toont.
 */
export async function reservationNotesFor(
  reservationId: string,
  { viewer, userId, locale = 'nl' }: { viewer: NoteViewer; userId: string; locale?: LogistiekLocale }
): Promise<Array<ReservationNoteView & { createdAtDate: Date }>> {
  const notes = await prisma.uitleenReservationNote.findMany({
    where: { reservationId, ...(viewer === 'requester' ? { visibility: 'AANVRAGER' as const } : {}) },
    orderBy: { createdAt: 'asc' },
    include: { author: { select: { name: true } } },
  });
  return notes.map((note) => ({
    ...toNoteView(note, {
      userId,
      isTeam: viewer === 'team',
      createdLabel: formatDateTime(note.createdAt, locale),
    }),
    createdAtDate: note.createdAt,
  }));
}
