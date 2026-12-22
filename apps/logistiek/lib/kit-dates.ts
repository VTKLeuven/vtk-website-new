import type { LogistiekLocale } from '@/lib/i18n-shared';
import { isoWeekNumber, startOfWeek } from '@/lib/uitleen';

/**
 * Korte woorden rond een datum, voor de datumtegel en de rijen van
 * `components/kit`: "di", "22", "di 22 dec", "21–27 dec".
 *
 * Twee soorten datums, en dat verschil mag je niet weglaten. Een `@db.Date`
 * (afhalen, terugbrengen, de maandag van een week) staat als UTC-middernacht in
 * de databank en lees je in UTC: geef `dateOnly: true` mee. Een echt tijdstip
 * (het begin van een rit of evenement) lees je in Belgische tijd.
 */
export type DateKind = { dateOnly?: boolean };

const DAY_MS = 24 * 60 * 60 * 1000;

function format(date: Date, locale: LogistiekLocale, kind: DateKind, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'nl-BE', {
    timeZone: kind.dateOnly ? 'UTC' : 'Europe/Brussels',
    ...options,
  }).format(date);
}

/** Zonder de punt die `nl-BE` achter een afgekorte dag of maand zet. */
function short(text: string): string {
  return text.replace(/\./g, '');
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Wat er op een datumtegel staat, met de datum voluit voor een schermlezer. */
export type TileDay = { top: string; number: string; long: string };

export function tileDay(
  date: Date,
  locale: LogistiekLocale = 'nl',
  { top = 'weekday', ...kind }: DateKind & { top?: 'weekday' | 'month' } = {}
): TileDay {
  return {
    // Staat de lijst per week gegroepeerd, dan zegt de weekdag het meest; loopt
    // ze over maanden heen, dan de maand.
    top: short(format(date, locale, kind, top === 'month' ? { month: 'short' } : { weekday: 'short' })),
    number: format(date, locale, kind, { day: 'numeric' }),
    long: format(date, locale, kind, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  };
}

/** "di 22 dec"; met het jaar erbij zodra het verder dan vier maanden weg ligt en een ander jaar is. */
export function shortDay(date: Date, locale: LogistiekLocale = 'nl', kind: DateKind = {}, now: Date = new Date()): string {
  const year = format(date, locale, kind, { year: 'numeric' });
  const thisYear = format(now, locale, {}, { year: 'numeric' });
  const day = short(format(date, locale, kind, { weekday: 'short', day: 'numeric', month: 'short' })).replace(',', '');
  return year === thisYear || Math.abs(date.getTime() - now.getTime()) < 120 * DAY_MS ? day : `${day} ${year}`;
}

/** "di 22 dec", of "di 22 dec tot ma 4 jan". */
export function shortPeriod(
  from: Date,
  to: Date,
  locale: LogistiekLocale = 'nl',
  kind: DateKind = {},
  now: Date = new Date()
): string {
  const start = shortDay(from, locale, kind, now);
  const end = shortDay(to, locale, kind, now);
  return start === end ? start : `${start} ${locale === 'en' ? 'to' : 'tot'} ${end}`;
}

/** "December 2026", als kop boven een maand. */
export function monthTitle(date: Date, locale: LogistiekLocale = 'nl', kind: DateKind = {}): string {
  return capitalize(format(date, locale, kind, { month: 'long', year: 'numeric' }));
}

/** "16–22 nov", of "30 nov – 6 dec" over een maandgrens. */
export function weekRange(monday: Date, locale: LogistiekLocale = 'nl'): string {
  const kind = { dateOnly: true };
  const sunday = new Date(monday.getTime() + 6 * DAY_MS);
  const dayMonth = (date: Date) => short(format(date, locale, kind, { day: 'numeric', month: 'short' }));
  return monday.getUTCMonth() === sunday.getUTCMonth()
    ? `${format(monday, locale, kind, { day: 'numeric' })}–${dayMonth(sunday)}`
    : `${dayMonth(monday)} – ${dayMonth(sunday)}`;
}

/** "Deze week", "Volgende week", en daarna het nummer. */
export function weekTitle(monday: Date, locale: LogistiekLocale = 'nl', now: Date = new Date()): string {
  const weeks = Math.round((monday.getTime() - startOfWeek(now).getTime()) / (7 * DAY_MS));
  if (weeks === 0) return locale === 'en' ? 'This week' : 'Deze week';
  if (weeks === 1) return locale === 'en' ? 'Next week' : 'Volgende week';
  return `Week ${isoWeekNumber(monday)}`;
}
