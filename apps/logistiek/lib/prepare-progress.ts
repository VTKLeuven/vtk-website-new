/**
 * Hoeveel van een aanvraag klaargezet is (M8), los van de database (getest in
 * `test/prepare-progress.test.ts`).
 *
 * Afgeleid uit `preparedAt` per lijn, nooit opgeslagen: een vinkje op de
 * aanvraag zelf zou uit de pas lopen zodra iemand één lijn terug afvinkt. Een
 * niet toegekende lijn gaat niet mee en telt dus niet: "5 van 7" gaat over wat
 * er in de loods klaar moet staan, niet over wat er gevraagd werd.
 */

export type PrepareLineState = { lineStatus: 'REQUESTED' | 'APPROVED' | 'REJECTED'; preparedAt: Date | null };

export type PrepareProgress = { done: number; total: number; complete: boolean };

export function prepareProgress(lines: PrepareLineState[]): PrepareProgress {
  const going = lines.filter((line) => line.lineStatus !== 'REJECTED');
  const done = going.filter((line) => line.preparedAt !== null).length;
  return { done, total: going.length, complete: going.length > 0 && done === going.length };
}

/** Klaarzetten hoort bij een goedgekeurde aanvraag met materiaal die nog moet vertrekken. */
export function preparable(reservation: { status: string; lines: PrepareLineState[] }): boolean {
  return reservation.status === 'APPROVED' && prepareProgress(reservation.lines).total > 0;
}

/** Hoeveel dagen vooruit de filter "Nog klaar te zetten" kijkt. */
export const PREPARE_WINDOW_DAYS = 7;

/**
 * Hoort deze aanvraag in "Nog klaar te zetten": goedgekeurd, nog niet alles
 * klaar, en af te halen ten laatste over `PREPARE_WINDOW_DAYS` dagen. Wat al
 * voorbij is maar nog niet afgehaald, staat er ook in: dat is net het dringendst.
 */
export function needsPreparing(
  reservation: { status: string; pickupDate: Date; lines: PrepareLineState[] },
  today: Date,
  windowDays = PREPARE_WINDOW_DAYS
): boolean {
  if (!preparable(reservation)) return false;
  if (prepareProgress(reservation.lines).complete) return false;
  const last = today.getTime() + windowDays * 24 * 60 * 60 * 1000;
  return reservation.pickupDate.getTime() <= last;
}
