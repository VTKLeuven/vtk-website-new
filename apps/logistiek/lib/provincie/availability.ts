/**
 * De vraag "Beschikbaar van ... tot ...?" bij een artikel van de provincie:
 * nakijken wat iemand intikte, voor er een aanvraag naar RentMagic vertrekt.
 * Puur; de aanvraag zelf zit in `fetch.ts`, het korte geheugen in `server.ts`.
 */

/** Zo ver vooruit laat de shop van de provincie je reserveren (`MaxReservationDays`: 90 bij het bouwen). */
export const MAX_RANGE_DAYS = 90;
/** Verder dan een jaar vooruit heeft de vraag geen zin, en het scherm vraagt het dan ook niet. */
export const MAX_AHEAD_DAYS = 366;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function dayNumber(value: string): number | null {
  if (!ISO_DATE.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time)) return null;
  // Een datum als 2027-02-31 rolt in `Date` door naar maart; die weigeren we.
  if (new Date(time).toISOString().slice(0, 10) !== value) return null;
  return Math.round(time / 86_400_000);
}

export type AvailabilityQueryError = 'DATE_INVALID' | 'DATE_PAST' | 'END_BEFORE_START' | 'RANGE_TOO_LONG' | 'TOO_FAR';

/** `today` is de datum van vandaag op de Brusselse klok, `YYYY-MM-DD`. */
export function checkAvailabilityQuery(
  input: { from: string; to: string },
  today: string
): { ok: true } | { ok: false; error: AvailabilityQueryError } {
  const from = dayNumber(input.from);
  const to = dayNumber(input.to);
  const now = dayNumber(today);
  if (from === null || to === null || now === null) return { ok: false, error: 'DATE_INVALID' };
  if (from < now) return { ok: false, error: 'DATE_PAST' };
  if (to < from) return { ok: false, error: 'END_BEFORE_START' };
  if (to - from + 1 > MAX_RANGE_DAYS) return { ok: false, error: 'RANGE_TOO_LONG' };
  if (from - now > MAX_AHEAD_DAYS) return { ok: false, error: 'TOO_FAR' };
  return { ok: true };
}

/** Vandaag op de Brusselse klok, `YYYY-MM-DD`. */
export function brusselsToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(now);
}
