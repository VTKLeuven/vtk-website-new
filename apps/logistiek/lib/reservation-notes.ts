/**
 * Opmerkingen bij een aanvraag (M18), los van de database (getest in
 * `test/reservation-notes.test.ts`).
 *
 * Wie wat leest en wie wat mag aanpassen, staat hier één keer, zodat de acties
 * en de schermen er niet elk hun eigen versie van hebben.
 *
 * - **Het team** (`logistiek.manage`) leest alles en kiest per opmerking of de
 *   aanvrager ze ook ziet.
 * - **De aanvrager** (en bij een post de leden van die post: wie de aanvraag bij
 *   "Mijn aanvragen" ziet) leest enkel wat voor hem zichtbaar is, en wat hij
 *   zelf schrijft, is altijd ook voor hem zichtbaar.
 * - **Aanpassen doet enkel de auteur.** Verwijderen mag de auteur, en het team
 *   mag ook een opmerking van een ander teamlid of van de aanvrager weghalen
 *   (iemand die vertrokken is, een opmerking die niet klopte).
 */

export const RESERVATION_NOTE_VISIBILITIES = ['TEAM', 'AANVRAGER'] as const;
export type ReservationNoteVisibility = (typeof RESERVATION_NOTE_VISIBILITIES)[number];

export const MAX_RESERVATION_NOTE = 1000;

export function isReservationNoteVisibility(value: unknown): value is ReservationNoteVisibility {
  return typeof value === 'string' && (RESERVATION_NOTE_VISIBILITIES as readonly string[]).includes(value);
}

/** Wie er kijkt: het team ziet alles, de aanvrager enkel wat voor hem is. */
export type NoteViewer = 'team' | 'requester';

export function noteVisibleTo(visibility: ReservationNoteVisibility, viewer: NoteViewer): boolean {
  return viewer === 'team' || visibility === 'AANVRAGER';
}

export function canEditNote(note: { authorId: string | null }, userId: string): boolean {
  return note.authorId !== null && note.authorId === userId;
}

export function canRemoveNote(note: { authorId: string | null }, userId: string, isTeam: boolean): boolean {
  return isTeam || canEditNote(note, userId);
}

/** Een item waarover een opmerking kan gaan: een lijn van de aanvraag. */
export type NoteItemOption = { itemId: string; itemName: string };

export type NoteInput = { text?: unknown; visibility?: unknown; itemId?: unknown };

/**
 * De invoer van het formulier, gecontroleerd. Een verwachte invoerfout (leeg,
 * geen keuze, een item dat niet op de aanvraag staat) komt terug als tekst; de
 * actie geeft die als rode melding door en gooit niet.
 *
 * Wie niet in het team zit, kiest geen zichtbaarheid: zijn opmerking is altijd
 * ook voor hem leesbaar, wat het formulier ook meestuurt.
 */
export function parseNoteInput(
  input: NoteInput,
  { asTeam, items }: { asTeam: boolean; items: NoteItemOption[] }
):
  | { ok: true; text: string; visibility: ReservationNoteVisibility; itemId: string | null; itemName: string | null }
  | { ok: false; error: string } {
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text) return { ok: false, error: 'Schrijf iets in de opmerking.' };

  let visibility: ReservationNoteVisibility = 'AANVRAGER';
  if (asTeam) {
    if (!isReservationNoteVisibility(input.visibility)) {
      return { ok: false, error: 'Kies wie deze opmerking mag lezen.' };
    }
    visibility = input.visibility;
  }

  const chosen = typeof input.itemId === 'string' ? input.itemId.trim() : '';
  let item: NoteItemOption | null = null;
  if (chosen) {
    item = items.find((option) => option.itemId === chosen) ?? null;
    if (!item) return { ok: false, error: 'Dat item staat niet (meer) op deze aanvraag.' };
  }

  return {
    ok: true,
    text: text.slice(0, MAX_RESERVATION_NOTE),
    visibility,
    itemId: item?.itemId ?? null,
    itemName: item?.itemName ?? null,
  };
}

/** De items van een aanvraag als keuze, materiaal en flesserke, elk één keer. */
export function noteItemOptions(reservation: {
  lines: Array<{ itemId: string; itemName: string }>;
  flesserkeLines: Array<{ flesserkeItemId: string; itemName: string }>;
}): NoteItemOption[] {
  const seen = new Set<string>();
  const options: NoteItemOption[] = [];
  for (const line of reservation.lines) {
    if (seen.has(line.itemId)) continue;
    seen.add(line.itemId);
    options.push({ itemId: line.itemId, itemName: line.itemName });
  }
  for (const line of reservation.flesserkeLines) {
    if (seen.has(line.flesserkeItemId)) continue;
    seen.add(line.flesserkeItemId);
    options.push({ itemId: line.flesserkeItemId, itemName: line.itemName });
  }
  return options;
}

/** Wat een scherm van een opmerking nodig heeft; geen `authorId` naar de browser. */
export type ReservationNoteView = {
  id: string;
  text: string;
  visibility: ReservationNoteVisibility;
  itemName: string | null;
  authorName: string | null;
  createdAt: string;
  edited: boolean;
  mine: boolean;
  removable: boolean;
};

export function toNoteView(
  note: {
    id: string;
    text: string;
    visibility: ReservationNoteVisibility;
    itemName: string | null;
    authorId: string | null;
    author: { name: string } | null;
    createdAt: Date;
    updatedAt: Date;
  },
  { userId, isTeam, createdLabel }: { userId: string; isTeam: boolean; createdLabel: string }
): ReservationNoteView {
  return {
    id: note.id,
    text: note.text,
    visibility: note.visibility,
    itemName: note.itemName,
    authorName: note.author?.name ?? null,
    createdAt: createdLabel,
    // Een seconde speling: `createdAt` en `updatedAt` worden apart gezet.
    edited: note.updatedAt.getTime() - note.createdAt.getTime() > 1000,
    mine: canEditNote(note, userId),
    removable: canRemoveNote(note, userId, isTeam),
  };
}
