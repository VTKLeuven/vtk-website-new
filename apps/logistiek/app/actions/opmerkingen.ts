'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@vtk/db';
import { canManageOwner, requireSession } from '@/lib/session';
import { getLocale } from '@/lib/i18n';
import { localizeActionResult } from '@/lib/action-translations';
import { inputProblem } from '@/lib/action-input';
import {
  canEditNote,
  canRemoveNote,
  noteItemOptions,
  parseNoteInput,
  type NoteInput,
} from '@/lib/reservation-notes';
import type { ActionResult } from '@/app/actions/uitleen';
import { flesserkeRequestHref, theokotRequestHref } from '@/lib/request-href';

/**
 * Opmerkingen bij een aanvraag (M18): het team op de detailpagina en in het
 * terugbrengformulier, de aanvrager op "Mijn aanvragen". De regels over wie wat
 * leest en mag, staan in `lib/reservation-notes.ts`; deze acties hercontroleren
 * ze, want een knop verbergen is geen poort.
 *
 * Geen mail bij een nieuwe opmerking; dat kan later via de meldingen (M21).
 */

type SessionLike = Awaited<ReturnType<typeof requireSession>>;

/** De aanvraag, en of deze persoon ze mag zien als team of als aanvrager. */
async function noteReservation(session: SessionLike, reservationId: string) {
  const reservation = await prisma.uitleenReservation.findUnique({
    where: { id: reservationId },
    select: {
      id: true,
      owner: true,
      userId: true,
      requesterType: true,
      groupId: true,
      lines: { select: { itemId: true, itemName: true } },
      flesserkeLines: { select: { flesserkeItemId: true, itemName: true } },
    },
  });
  if (!reservation) return null;
  const isTeam = canManageOwner(session, reservation.owner);
  // Dezelfde kring als `reservationForMember`: de aanvrager, en bij een interne
  // aanvraag de leden van die post.
  const postIds = session.groups.filter((group) => group.type === 'PRAESIDIUM').map((group) => group.id);
  const isRequester =
    reservation.userId === session.user.id ||
    (reservation.requesterType === 'INTERN' && reservation.groupId !== null && postIds.includes(reservation.groupId));
  if (!isTeam && !isRequester) return null;
  return { reservation, isTeam };
}

function revalidateNotes(reservationId: string) {
  revalidatePath(`/beheer/aanvragen/${reservationId}`);
  // Een aanvraag met enkel flesserke heeft een eigen pagina (M26).
  revalidatePath(flesserkeRequestHref(reservationId));
  revalidatePath(theokotRequestHref(reservationId));
  revalidatePath(`/reservaties/${reservationId}`);
}

async function addReservationNoteActionImpl(reservationId: string, input: NoteInput): Promise<ActionResult> {
  const session = await requireSession();
  const found = await noteReservation(session, reservationId);
  if (!found) return { ok: false, error: 'Aanvraag niet gevonden.' };

  const parsed = parseNoteInput(input, { asTeam: found.isTeam, items: noteItemOptions(found.reservation) });
  if (!parsed.ok) return parsed;

  await prisma.uitleenReservationNote.create({
    data: {
      reservationId,
      authorId: session.user.id,
      text: parsed.text,
      visibility: parsed.visibility,
      itemId: parsed.itemId,
      itemName: parsed.itemName,
    },
  });
  revalidateNotes(reservationId);
  return { ok: true, message: 'Opmerking opgeslagen.' };
}

async function editReservationNoteActionImpl(noteId: string, input: NoteInput): Promise<ActionResult> {
  const session = await requireSession();
  const note = await prisma.uitleenReservationNote.findUnique({
    where: { id: noteId },
    select: { id: true, authorId: true, reservationId: true },
  });
  if (!note || !canEditNote(note, session.user.id)) return { ok: false, error: 'Dit is jouw opmerking niet.' };
  const found = await noteReservation(session, note.reservationId);
  if (!found) return { ok: false, error: 'Aanvraag niet gevonden.' };

  const parsed = parseNoteInput(input, { asTeam: found.isTeam, items: noteItemOptions(found.reservation) });
  if (!parsed.ok) return parsed;

  // De auteur ook in de `where`: tussen het lezen en het schrijven kan niemand
  // anders deze opmerking overnemen.
  const changed = await prisma.uitleenReservationNote.updateMany({
    where: { id: noteId, authorId: session.user.id },
    data: { text: parsed.text, visibility: parsed.visibility, itemId: parsed.itemId, itemName: parsed.itemName },
  });
  if (changed.count === 0) return { ok: false, error: 'Dit is jouw opmerking niet.' };

  revalidateNotes(note.reservationId);
  return { ok: true, message: 'Opmerking aangepast.' };
}

async function removeReservationNoteActionImpl(noteId: string): Promise<ActionResult> {
  const session = await requireSession();
  const note = await prisma.uitleenReservationNote.findUnique({
    where: { id: noteId },
    select: { id: true, authorId: true, reservationId: true },
  });
  if (!note) return { ok: false, error: 'Deze opmerking bestaat niet meer.' };
  const found = await noteReservation(session, note.reservationId);
  if (!found || !canRemoveNote(note, session.user.id, found.isTeam)) {
    return { ok: false, error: 'Dit is jouw opmerking niet.' };
  }

  await prisma.uitleenReservationNote.delete({ where: { id: noteId } });
  revalidateNotes(note.reservationId);
  return { ok: true, message: 'Opmerking weggehaald.' };
}

/** Invoer toetsen en het antwoord in de taal van wie kijkt, zoals de ledenacties. */
async function guarded<T>(args: unknown[], run: () => Promise<T>): Promise<T> {
  const locale = await getLocale();
  if (inputProblem(args)) {
    return localizeActionResult(
      { ok: false, error: 'Deze aanvraag kon niet gelezen worden. Herlaad de pagina en probeer opnieuw.' } as T,
      locale
    );
  }
  return localizeActionResult(await run(), locale);
}

export async function addReservationNoteAction(
  ...args: Parameters<typeof addReservationNoteActionImpl>
): ReturnType<typeof addReservationNoteActionImpl> {
  return guarded(args, () => addReservationNoteActionImpl(...args));
}

export async function editReservationNoteAction(
  ...args: Parameters<typeof editReservationNoteActionImpl>
): ReturnType<typeof editReservationNoteActionImpl> {
  return guarded(args, () => editReservationNoteActionImpl(...args));
}

export async function removeReservationNoteAction(
  ...args: Parameters<typeof removeReservationNoteActionImpl>
): ReturnType<typeof removeReservationNoteActionImpl> {
  return guarded(args, () => removeReservationNoteActionImpl(...args));
}
