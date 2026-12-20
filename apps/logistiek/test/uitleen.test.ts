import { describe, expect, it } from 'vitest';
import {
  availabilityDefaultWeek,
  billedHours,
  EXTERN_REQUESTER,
  OTHER_REQUESTER,
  LOGISTIEK_LABEL,
  MAX_TEAM_CHANGES,
  requesterChoiceOf,
  requesterFromChoice,
  requesterLabel,
  teamChangeLines,
  dayPartLabel,
  describeReservationChanges,
  eventRequestLines,
  handoverNote,
  mergeHandover,
  formatDateOnly,
  formatDateWithPart,
  formatDateRange,
  formatDateTime,
  formatEuro,
  formatEventMoment,
  formatPriceCents,
  formatTripWindow,
  isEmailish,
  isLastMinute,
  isNightTrip,
  isOnQuarterHour,
  isoWeekNumber,
  parseDateOnly,
  parseNotifyEmails,
  startOfWeek,
  pricingModeLabel,
  momentsOverlap,
  requesterTypeLabel,
  reservationStatusLabel,
  toDateInputValue,
  toDatetimeLocalValue,
  todayDateOnly,
  transportPriceCents,
  tripHoursLabel,
  tripWindowFor,
  vanStatusLabel,
  vehiclesToDraw,
  transportEventChanges,
  tripEventName,
  tripTitle,
} from '@/lib/uitleen';

describe('formatEuro', () => {
  it('formats whole and fractional euros', () => {
    expect(formatEuro(0)).toBe('€ 0,00');
    expect(formatEuro(50)).toBe('€ 0,50');
    expect(formatEuro(250)).toBe('€ 2,50');
    expect(formatEuro(199)).toBe('€ 1,99');
    expect(formatEuro(100000)).toBe('€ 1000,00');
  });

  it('pads the cents to two digits', () => {
    expect(formatEuro(305)).toBe('€ 3,05');
    expect(formatEuro(340)).toBe('€ 3,40');
  });

  it('keeps the sign for negative amounts', () => {
    expect(formatEuro(-250)).toBe('-€ 2,50');
  });
});

describe('formatPriceCents', () => {
  it('formats a known amount', () => {
    expect(formatPriceCents(840)).toBe('€ 8,40');
  });

  it('shows a locale-aware placeholder when the price is not yet known', () => {
    expect(formatPriceCents(null)).toBe('Nog te bepalen');
    expect(formatPriceCents(undefined)).toBe('Nog te bepalen');
    expect(formatPriceCents(null, 'en')).toBe('To be determined');
    expect(formatPriceCents(null, 'nl')).toBe('Nog te bepalen');
  });

  it('formats zero as an amount, not as the placeholder', () => {
    expect(formatPriceCents(0)).toBe('€ 0,00');
  });
});

describe('parseDateOnly', () => {
  it('parses a valid YYYY-MM-DD to UTC midnight', () => {
    const d = parseDateOnly('2026-07-20');
    expect(d).not.toBeNull();
    expect(d!.toISOString()).toBe('2026-07-20T00:00:00.000Z');
  });

  it('rejects malformed input', () => {
    expect(parseDateOnly('')).toBeNull();
    expect(parseDateOnly('20-07-2026')).toBeNull();
    expect(parseDateOnly('2026/07/20')).toBeNull();
    expect(parseDateOnly('2026-7-2')).toBeNull();
  });

  it('rejects an impossible calendar date', () => {
    expect(parseDateOnly('2026-02-30')).toBeNull();
    expect(parseDateOnly('2026-13-01')).toBeNull();
  });
});

describe('toDateInputValue / round trip', () => {
  it('round-trips a date-only value', () => {
    const value = '2026-07-20';
    const parsed = parseDateOnly(value)!;
    expect(toDateInputValue(parsed)).toBe(value);
  });
});

describe('toDatetimeLocalValue', () => {
  it('renders Brussels wall-clock time (summer, +2)', () => {
    // 2026-07-20 12:00 UTC is 14:00 in Brussels (CEST).
    const utc = new Date('2026-07-20T12:00:00.000Z');
    expect(toDatetimeLocalValue(utc)).toBe('2026-07-20T14:00');
  });

  it('renders Brussels wall-clock time (winter, +1)', () => {
    // 2026-01-20 12:00 UTC is 13:00 in Brussels (CET).
    const utc = new Date('2026-01-20T12:00:00.000Z');
    expect(toDatetimeLocalValue(utc)).toBe('2026-01-20T13:00');
  });
});

describe('tripWindowFor', () => {
  // De dagkolommen zijn @db.Date en komen als middernacht UTC terug. Omrekenen
  // naar Brusselse tijd zou in de winter een dag terugvallen; deze test bewaakt
  // dat we de dag in UTC lezen en er enkel een lokaal uur aan plakken.
  it('keeps the calendar day in winter', () => {
    const day = new Date('2026-01-20T00:00:00.000Z');
    expect(tripWindowFor(day, 'NAMIDDAG')).toEqual({
      startAt: '2026-01-20T13:00',
      endAt: '2026-01-20T15:00',
    });
  });

  it('keeps the calendar day in summer', () => {
    const day = new Date('2026-07-20T00:00:00.000Z');
    expect(tripWindowFor(day, 'AVOND')).toEqual({
      startAt: '2026-07-20T18:00',
      endAt: '2026-07-20T20:00',
    });
  });

  it('falls back to the morning without a day part', () => {
    const day = new Date('2026-07-20T00:00:00.000Z');
    expect(tripWindowFor(day, null)).toEqual({
      startAt: '2026-07-20T09:00',
      endAt: '2026-07-20T11:00',
    });
  });
});

describe('todayDateOnly', () => {
  it('returns UTC midnight of the Brussels calendar day', () => {
    // Just before midnight UTC on the 19th is already the 20th in Brussels.
    const now = new Date('2026-07-19T23:30:00.000Z');
    expect(todayDateOnly(now).toISOString()).toBe('2026-07-20T00:00:00.000Z');
  });
});

describe('momentsOverlap', () => {
  const d = (s: string) => new Date(s);

  it('detects overlapping ranges', () => {
    expect(
      momentsOverlap(d('2026-07-01'), d('2026-07-10'), d('2026-07-05'), d('2026-07-15'))
    ).toBe(true);
  });

  it('laat een rit aansluiten op het einde van de vorige', () => {
    // Waar het om begonnen was: een rit die om 12:00 eindigt, laat de kar om
    // 12:00 vrij. Dit stond op `<=` en dan weigerde het beheer precies de rit
    // die je erachter wil plakken.
    expect(
      momentsOverlap(
        d('2026-07-10T10:00:00Z'),
        d('2026-07-10T12:00:00Z'),
        d('2026-07-10T12:00:00Z'),
        d('2026-07-10T14:00:00Z')
      )
    ).toBe(false);
  });

  it('herkent één minuut echte overlap wel', () => {
    expect(
      momentsOverlap(
        d('2026-07-10T10:00:00Z'),
        d('2026-07-10T12:00:00Z'),
        d('2026-07-10T11:59:00Z'),
        d('2026-07-10T14:00:00Z')
      )
    ).toBe(true);
  });

  it('returns false for disjoint ranges', () => {
    expect(
      momentsOverlap(d('2026-07-01'), d('2026-07-05'), d('2026-07-06'), d('2026-07-10'))
    ).toBe(false);
  });

  it('detects a fully-contained range', () => {
    expect(
      momentsOverlap(d('2026-07-01'), d('2026-07-31'), d('2026-07-10'), d('2026-07-12'))
    ).toBe(true);
  });
});

describe('startOfWeek', () => {
  it('gives the Monday of that week', () => {
    // 2026-09-16 is een woensdag.
    expect(startOfWeek(new Date('2026-09-16T12:00:00Z')).toISOString()).toBe(
      '2026-09-14T00:00:00.000Z'
    );
  });

  it('keeps a Monday on itself', () => {
    expect(startOfWeek(new Date('2026-09-14T08:00:00Z')).toISOString()).toBe(
      '2026-09-14T00:00:00.000Z'
    );
  });

  it('counts Sunday as the end of its week, not the start of the next', () => {
    expect(startOfWeek(new Date('2026-09-20T21:00:00Z')).toISOString()).toBe(
      '2026-09-14T00:00:00.000Z'
    );
  });

  it('uses the Brussels day, so late Sunday evening stays in that week', () => {
    // 23:30 UTC op zondag is maandag 01:30 in Brussel (zomertijd).
    expect(startOfWeek(new Date('2026-09-20T23:30:00Z')).toISOString()).toBe(
      '2026-09-21T00:00:00.000Z'
    );
  });
});

describe('availabilityDefaultWeek', () => {
  it('opens this week up to and including Thursday', () => {
    // 2026-09-17 is een donderdag.
    expect(availabilityDefaultWeek(new Date('2026-09-17T20:00:00Z')).toISOString()).toBe(
      '2026-09-14T00:00:00.000Z'
    );
  });

  it('opens next week from Friday onwards', () => {
    for (const moment of ['2026-09-18T08:00:00Z', '2026-09-19T12:00:00Z', '2026-09-20T20:00:00Z']) {
      expect(availabilityDefaultWeek(new Date(moment)).toISOString()).toBe(
        '2026-09-21T00:00:00.000Z'
      );
    }
  });

  it('switches on the Brussels day, not the UTC day', () => {
    // 22:30 UTC op donderdag is vrijdag 00:30 in Brussel (zomertijd).
    expect(availabilityDefaultWeek(new Date('2026-09-17T22:30:00Z')).toISOString()).toBe(
      '2026-09-21T00:00:00.000Z'
    );
  });

  it('goes back to this week on Monday', () => {
    expect(availabilityDefaultWeek(new Date('2026-09-21T08:00:00Z')).toISOString()).toBe(
      '2026-09-21T00:00:00.000Z'
    );
  });
});

describe('isoWeekNumber', () => {
  it('numbers an ordinary week', () => {
    expect(isoWeekNumber(new Date('2026-09-14T00:00:00Z'))).toBe(38);
  });

  it('puts 4 January in week 1', () => {
    expect(isoWeekNumber(new Date('2026-01-04T00:00:00Z'))).toBe(1);
  });

  it('gives the last days of a year the week of the following year when ISO says so', () => {
    // 31 december 2025 is een woensdag en hoort bij week 1 van 2026.
    expect(isoWeekNumber(new Date('2025-12-31T00:00:00Z'))).toBe(1);
    // 1 januari 2027 is een vrijdag en hoort nog bij week 53 van 2026.
    expect(isoWeekNumber(new Date('2027-01-01T00:00:00Z'))).toBe(53);
  });
});

describe('formatDateRange', () => {
  it('mentions the month once when both dates share it', () => {
    expect(
      formatDateRange(new Date('2026-08-01T00:00:00Z'), new Date('2026-08-30T00:00:00Z'))
    ).toBe('1 tot 30 augustus 2026');
  });

  it('names both months within one year', () => {
    expect(
      formatDateRange(new Date('2026-08-01T00:00:00Z'), new Date('2026-09-03T00:00:00Z'))
    ).toBe('1 augustus tot 3 september 2026');
  });

  it('spells out both years when they differ', () => {
    expect(
      formatDateRange(new Date('2026-12-28T00:00:00Z'), new Date('2027-01-03T00:00:00Z'))
    ).toBe('28 december 2026 tot 3 januari 2027');
  });
});

describe('isOnQuarterHour', () => {
  it('accepts the four quarters of an hour', () => {
    expect(isOnQuarterHour(new Date('2026-09-12T14:00:00Z'))).toBe(true);
    expect(isOnQuarterHour(new Date('2026-09-12T14:15:00Z'))).toBe(true);
    expect(isOnQuarterHour(new Date('2026-09-12T14:30:00Z'))).toBe(true);
    expect(isOnQuarterHour(new Date('2026-09-12T14:45:00Z'))).toBe(true);
  });

  it('rejects anything in between', () => {
    expect(isOnQuarterHour(new Date('2026-09-12T14:07:00Z'))).toBe(false);
    expect(isOnQuarterHour(new Date('2026-09-12T14:20:00Z'))).toBe(false);
  });

  it('rejects stray seconds and milliseconds on a whole quarter', () => {
    expect(isOnQuarterHour(new Date('2026-09-12T14:15:30Z'))).toBe(false);
    expect(isOnQuarterHour(new Date('2026-09-12T14:15:00.500Z'))).toBe(false);
  });
});

describe('billedHours', () => {
  it('rounds a partial hour up to a whole hour', () => {
    const start = new Date('2026-07-20T10:00:00Z');
    expect(billedHours(start, new Date('2026-07-20T11:30:00Z'))).toBe(2);
  });

  it('counts an exact hour as one', () => {
    const start = new Date('2026-07-20T10:00:00Z');
    expect(billedHours(start, new Date('2026-07-20T11:00:00Z'))).toBe(1);
  });

  it('never bills fewer than one hour', () => {
    const start = new Date('2026-07-20T10:00:00Z');
    expect(billedHours(start, new Date('2026-07-20T10:05:00Z'))).toBe(1);
    expect(billedHours(start, start)).toBe(1);
  });
});

describe('transportPriceCents', () => {
  const start = new Date('2026-07-20T10:00:00Z');
  const end = new Date('2026-07-20T13:00:00Z'); // 3 hours

  it('is zero for a FREE vehicle', () => {
    expect(transportPriceCents({ pricingMode: 'FREE', rateCents: 999, startAt: start, endAt: end })).toBe(0);
  });

  it('multiplies the rate by billed hours for PER_HOUR', () => {
    expect(transportPriceCents({ pricingMode: 'PER_HOUR', rateCents: 750, startAt: start, endAt: end })).toBe(2250);
  });

  it('is a flat amount for FLAT regardless of duration', () => {
    expect(transportPriceCents({ pricingMode: 'FLAT', rateCents: 1500, startAt: start, endAt: end })).toBe(1500);
  });

  it('is not knowable up front for PER_KM (null)', () => {
    expect(transportPriceCents({ pricingMode: 'PER_KM', rateCents: 35, startAt: start, endAt: end })).toBeNull();
  });
});

describe('isLastMinute', () => {
  const requestedAt = new Date('2026-07-20T10:00:00Z');

  it('flags a pickup within the default 7 days', () => {
    expect(isLastMinute(new Date('2026-07-25T10:00:00Z'), requestedAt)).toBe(true);
  });

  it('does not flag a pickup beyond the default 7 days', () => {
    expect(isLastMinute(new Date('2026-07-28T10:00:00Z'), requestedAt)).toBe(false);
  });

  it('follows the configured term', () => {
    const pickup = new Date('2026-07-28T10:00:00Z'); // acht dagen later
    expect(isLastMinute(pickup, requestedAt, 14)).toBe(true);
    expect(isLastMinute(pickup, requestedAt, 3)).toBe(false);
  });
});

describe('locale-aware labels', () => {
  it('translates reservation statuses', () => {
    expect(reservationStatusLabel('REQUESTED', 'nl')).toBe('Aangevraagd');
    expect(reservationStatusLabel('REQUESTED', 'en')).toBe('Requested');
    expect(reservationStatusLabel('PICKED_UP', 'en')).toBe('Collected');
    expect(reservationStatusLabel('RETURNED', 'nl')).toBe('Teruggebracht');
  });

  it('translates transport statuses', () => {
    expect(vanStatusLabel('COMPLETED', 'nl')).toBe('Uitgevoerd');
    expect(vanStatusLabel('COMPLETED', 'en')).toBe('Completed');
  });

  it('translates pricing modes', () => {
    expect(pricingModeLabel('PER_KM', 'nl')).toBe('Per kilometer');
    expect(pricingModeLabel('PER_KM', 'en')).toBe('Per kilometre');
    expect(pricingModeLabel('FREE', 'en')).toBe('Free');
  });

  it('translates requester types', () => {
    expect(requesterTypeLabel('INTERN', 'nl')).toBe('Interne post');
    expect(requesterTypeLabel('INTERN', 'en')).toBe('Internal post');
    expect(requesterTypeLabel('EXTERN', 'en')).toBe('External');
  });

  it('covers every status/mode/type key in both locales (no missing translations)', () => {
    const resStatuses = ['REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'PICKED_UP', 'RETURNED'] as const;
    const vanStatuses = ['REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'COMPLETED'] as const;
    const modes = ['FREE', 'PER_HOUR', 'PER_KM', 'FLAT'] as const;
    const types = ['INTERN', 'WERKGROEP', 'EXTERN'] as const;
    for (const locale of ['nl', 'en'] as const) {
      for (const s of resStatuses) expect(reservationStatusLabel(s, locale)).toBeTruthy();
      for (const s of vanStatuses) expect(vanStatusLabel(s, locale)).toBeTruthy();
      for (const m of modes) expect(pricingModeLabel(m, locale)).toBeTruthy();
      for (const t of types) expect(requesterTypeLabel(t, locale)).toBeTruthy();
    }
  });
});

describe('date formatting locale', () => {
  const date = parseDateOnly('2026-07-20')!; // a Monday

  it('uses Dutch month/day names by default and in nl', () => {
    expect(formatDateOnly(date)).toContain('juli');
    expect(formatDateOnly(date, 'nl')).toContain('juli');
  });

  it('uses English month names in en', () => {
    const en = formatDateOnly(date, 'en');
    expect(en).toContain('July');
    expect(en).not.toContain('juli');
  });

  it('localizes date-time as well', () => {
    const dt = new Date('2026-07-20T12:00:00Z');
    expect(formatDateTime(dt, 'nl')).toContain('juli');
    expect(formatDateTime(dt, 'en')).toContain('July');
  });
});

describe('formatEventMoment', () => {
  it('toont de Belgische dag, niet de UTC-dag', () => {
    // 15 oktober 2026 om 00:00 in Brussel is 14 oktober 22:00 UTC. Een evenement
    // zonder uur mag daar geen dag te vroeg uitkomen.
    const startAt = new Date('2026-10-14T22:00:00.000Z');
    const text = formatEventMoment({ startAt, startTimeKnown: false });
    expect(text).toContain('15');
    expect(text).toContain('oktober');
    expect(text).not.toContain('00:00');
  });

  it('zet het uur erbij zodra het ingevuld is', () => {
    const startAt = new Date('2026-10-15T18:00:00.000Z'); // 20:00 Brussel
    expect(formatEventMoment({ startAt, startTimeKnown: true })).toContain('20:00');
  });

  it('zonder startmoment is er niets te tonen', () => {
    expect(formatEventMoment({ startAt: null, startTimeKnown: false })).toBeNull();
  });
});

describe('formatTripWindow', () => {
  it('schrijft de dag één keer wanneer de rit binnen één dag valt', () => {
    const start = new Date('2026-09-22T15:00:00.000Z'); // 17:00 Brussel
    const end = new Date('2026-09-22T20:00:00.000Z'); // 22:00 Brussel
    const text = formatTripWindow(start, end);
    expect(text).toContain('17:00');
    expect(text).toContain('22:00');
    // "22 september" hoort er precies één keer in te staan; twee keer was de
    // twee regels op een telefoon waar F4.14 over ging.
    expect(text.match(/september/g)).toHaveLength(1);
  });

  it('schrijft de einddag voluit wanneer de rit over middernacht gaat', () => {
    const start = new Date('2026-09-22T20:12:00.000Z'); // 22:12 Brussel
    const end = new Date('2026-09-22T22:12:00.000Z'); // 00:12 op 23 september
    const text = formatTripWindow(start, end);
    expect(text).toContain('22:12');
    expect(text).toContain('00:12');
    expect(text).toMatch(/23/);
  });

  it('kijkt naar de Belgische dag en niet naar de UTC-dag', () => {
    // 22:30 tot 23:30 Brussel op 22 september staat in UTC op twee kanten van
    // middernacht; dat is geen rit over middernacht.
    const start = new Date('2026-09-22T20:30:00.000Z');
    const end = new Date('2026-09-22T21:30:00.000Z');
    expect(formatTripWindow(start, end).match(/september/g)).toHaveLength(1);
  });

  it('gebruikt "to" in het Engels', () => {
    const start = new Date('2026-09-22T15:00:00.000Z');
    const end = new Date('2026-09-22T20:00:00.000Z');
    expect(formatTripWindow(start, end, 'en')).toContain(' to ');
  });
});

describe('tripHoursLabel', () => {
  it('toont enkel de uren binnen dezelfde dag', () => {
    const start = new Date('2026-09-12T08:00:00.000Z'); // 10:00 Brussel
    const end = new Date('2026-09-12T12:00:00.000Z'); // 14:00 Brussel
    expect(tripHoursLabel(start, end)).toBe('10:00-14:00');
  });

  it('zet de einddag erbij wanneer de rit over middernacht gaat', () => {
    const start = new Date('2026-07-27T20:12:00.000Z'); // 22:12 Brussel
    const end = new Date('2026-07-27T22:12:00.000Z'); // 00:12 de volgende dag
    expect(tripHoursLabel(start, end)).toContain('22:12-00:12');
    expect(tripHoursLabel(start, end)).toMatch(/28/);
  });
});

describe('isNightTrip', () => {
  it('een rit over middernacht is er sowieso een', () => {
    expect(
      isNightTrip(new Date('2026-07-27T20:12:00.000Z'), new Date('2026-07-27T22:12:00.000Z'))
    ).toBe(true);
  });

  it('eindigen na 22:00 Belgische tijd telt mee', () => {
    // 20:00 tot 22:30 Brussel.
    expect(
      isNightTrip(new Date('2026-07-27T18:00:00.000Z'), new Date('2026-07-27T20:30:00.000Z'))
    ).toBe(true);
  });

  it('een rit overdag niet', () => {
    expect(
      isNightTrip(new Date('2026-07-27T08:00:00.000Z'), new Date('2026-07-27T12:00:00.000Z'))
    ).toBe(false);
  });
});

describe('parseNotifyEmails', () => {
  it('splitst op komma en puntkomma en trimt', () => {
    expect(parseNotifyEmails('a@vtk.be, b@vtk.be')).toEqual(['a@vtk.be', 'b@vtk.be']);
    expect(parseNotifyEmails(' a@vtk.be ;b@vtk.be ')).toEqual(['a@vtk.be', 'b@vtk.be']);
  });

  it('een leeg veld is geen fout maar een lege lijst', () => {
    expect(parseNotifyEmails('')).toEqual([]);
    expect(parseNotifyEmails('  ,  ')).toEqual([]);
  });

  it('weigert de hele lijst zodra er één adres niet klopt', () => {
    // Half verzenden en de rest stil laten vallen is erger dan een foutmelding:
    // de aanvrager denkt dan dat iedereen meeleest.
    expect(parseNotifyEmails('a@vtk.be, kapot')).toBeNull();
  });

  it('houdt hetzelfde adres maar één keer over', () => {
    expect(parseNotifyEmails('a@vtk.be, A@VTK.BE')).toEqual(['a@vtk.be']);
  });
});

describe('isEmailish', () => {
  it('accepteert gewone adressen', () => {
    expect(isEmailish('logistiek.existenz@vtk.be')).toBe(true);
    expect(isEmailish('  jan@example.com  ')).toBe(true);
  });

  it('weigert wat duidelijk geen adres is', () => {
    expect(isEmailish('logistiek')).toBe(false);
    expect(isEmailish('logistiek@vtk')).toBe(false);
    expect(isEmailish('jan @vtk.be')).toBe(false);
    expect(isEmailish('')).toBe(false);
  });
});

describe('describeReservationChanges', () => {
  const snapshot = (
    pickup: string,
    ret: string,
    lines: Array<[string, number]>
  ) => ({
    pickupDate: parseDateOnly(pickup)!,
    returnDate: parseDateOnly(ret)!,
    lines: lines.map(([itemName, quantity]) => ({ itemName, quantity })),
  });

  it('geeft niets terug wanneer er niets veranderde', () => {
    const before = snapshot('2026-09-12', '2026-09-14', [['Tafel', 5]]);
    const after = snapshot('2026-09-12', '2026-09-14', [['Tafel', 5]]);
    expect(describeReservationChanges(before, after)).toEqual([]);
  });

  it('benoemt een gewijzigd aantal, een toevoeging en een verwijdering', () => {
    const before = snapshot('2026-09-12', '2026-09-14', [['Tafel', 5], ['Frigo', 1]]);
    const after = snapshot('2026-09-12', '2026-09-14', [['Tafel', 3], ['Stoel', 10]]);
    expect(describeReservationChanges(before, after)).toEqual([
      'Tafel: 5 → 3',
      'Stoel: toegevoegd (10)',
      'Frigo: verwijderd',
    ]);
  });

  it('benoemt verschoven datums', () => {
    const before = snapshot('2026-09-12', '2026-09-14', [['Tafel', 5]]);
    const after = snapshot('2026-09-13', '2026-09-14', [['Tafel', 5]]);
    const changes = describeReservationChanges(before, after);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toContain('Afhalen');
    expect(changes[0]).toContain('→');
  });

  it('telt dezelfde naam op twee lijnen samen', () => {
    const before = snapshot('2026-09-12', '2026-09-14', [['Tafel', 2], ['Tafel', 3]]);
    const after = snapshot('2026-09-12', '2026-09-14', [['Tafel', 5]]);
    expect(describeReservationChanges(before, after)).toEqual([]);
  });
});

describe('dagdelen', () => {
  const day = parseDateOnly('2026-09-12')!;

  it('vertaalt de dagdelen', () => {
    expect(dayPartLabel('NAMIDDAG')).toBe('namiddag');
    expect(dayPartLabel('NAMIDDAG', 'en')).toBe('afternoon');
    expect(dayPartLabel(null)).toBeNull();
    expect(dayPartLabel('MIDDERNACHT')).toBeNull();
  });

  it('hangt het dagdeel achter de datum, en laat het weg als het er niet is', () => {
    expect(formatDateWithPart(day, 'VOORMIDDAG')).toContain('(voormiddag)');
    expect(formatDateWithPart(day, null)).toBe(formatDateOnly(day));
  });

  it('telt een gewijzigd dagdeel als een wijziging, ook op dezelfde dag', () => {
    const lines = [{ itemName: 'Tafel', quantity: 2 }];
    const changes = describeReservationChanges(
      { pickupDate: day, returnDate: day, pickupPart: 'VOORMIDDAG', lines },
      { pickupDate: day, returnDate: day, pickupPart: 'AVOND', lines }
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]).toContain('voormiddag');
    expect(changes[0]).toContain('avond');
  });
});

/**
 * De melding na het doorgeven van een rit aan een post (F4.8b).
 *
 * Ze bestaat om één reden: zeggen of er iemand verwittigd is, en zo niet, of
 * dat de bedoeling was. Sinds er vier keuzes zijn, is "0 verstuurd" niet meer
 * hetzelfde als "er ging iets mis", en dat verschil hoort in de tekst te staan.
 */
describe('handoverNote', () => {
  it('waarschuwt niet wanneer er bewust niemand gemaild wordt', () => {
    const note = handoverNote('Sport', { mode: 'NIEMAND' });
    expect(note.warning).toBe(false);
    // En het zegt waar de post de rit dan wél ziet.
    expect(note.message).toContain('Ritten van mijn post');
  });

  it('waarschuwt bij een post zonder verantwoordelijke', () => {
    const note = handoverNote('Sport', { mode: 'LEADS', leads: 0, sent: 0 });
    expect(note.warning).toBe(true);
    expect(note.message).toContain('geen verantwoordelijke');
  });

  it('houdt een mislukte verzending uit elkaar van een lege post', () => {
    const note = handoverNote('Sport', { mode: 'LEADS', leads: 2, sent: 0 });
    expect(note.warning).toBe(true);
    expect(note.message).toContain('vertrok niet');
    expect(note.message).not.toContain('geen verantwoordelijke');
  });

  it('meldt gewoon dat het gelukt is', () => {
    expect(handoverNote('Sport', { mode: 'LEADS', leads: 2, sent: 2 })).toEqual({
      warning: false,
      message:
        'Doorgegeven aan Sport; de verantwoordelijken kregen een mail om een chauffeur aan te duiden.',
    });
  });

  it('noemt het adres waar de mail naartoe ging', () => {
    const note = handoverNote('Sport', { mode: 'POSTADRES', address: 'sport@vtk.be', sent: 1 });
    expect(note.warning).toBe(false);
    expect(note.message).toContain('sport@vtk.be');
  });

  it('waarschuwt bij een post zonder eigen adres in de mailinglijsten', () => {
    const note = handoverNote('Sport', { mode: 'POSTADRES', address: null, sent: 0 });
    expect(note.warning).toBe(true);
    expect(note.message).toContain('geen eigen adres');
  });

  it('zegt het wanneer we het niet weten', () => {
    const note = handoverNote('Sport', { mode: 'MISLUKT' });
    expect(note.warning).toBe(true);
    expect(note.message).toContain('weten niet');
  });
});

/**
 * Heen en terug in één keer inplannen geeft twee ritten en dus twee uitkomsten,
 * maar één melding. Het slechtste geval wint, want dat is het geval waar het
 * team iets mee moet.
 */
describe('mergeHandover', () => {
  it('telt de verstuurde mails op', () => {
    expect(
      mergeHandover([
        { mode: 'LEADS', leads: 2, sent: 2 },
        { mode: 'LEADS', leads: 2, sent: 2 },
      ])
    ).toEqual({ mode: 'LEADS', leads: 2, sent: 4 });
  });

  it('laat één mislukking de melding bepalen', () => {
    expect(
      mergeHandover([{ mode: 'LEADS', leads: 2, sent: 2 }, { mode: 'MISLUKT' }])
    ).toEqual({ mode: 'MISLUKT' });
  });

  it('houdt een ontbrekend postadres vast', () => {
    expect(
      mergeHandover([
        { mode: 'POSTADRES', address: 'sport@vtk.be', sent: 1 },
        { mode: 'POSTADRES', address: null, sent: 0 },
      ])
    ).toEqual({ mode: 'POSTADRES', address: null, sent: 1 });
  });

  it('zonder ritten is er niets doorgegeven', () => {
    expect(mergeHandover([])).toEqual({ mode: 'NIEMAND' });
  });
});

/**
 * De keuzelijst "voor wie rijdt deze rit" (F4.4).
 *
 * Deze twee moeten elkaars omgekeerde zijn: het bewerkformulier vult zich met
 * `requesterChoiceOf` en slaat op met `requesterFromChoice`, dus zodra ze uiteen
 * lopen, verhuist een rit die niemand aanraakte.
 */
describe('requesterChoiceOf en requesterFromChoice', () => {
  it('kent een interne post aan haar id', () => {
    expect(requesterChoiceOf({ requesterType: 'INTERN', groupId: 'cln1feest' })).toBe('cln1feest');
    expect(requesterFromChoice('cln1feest', '')).toEqual({
      type: 'INTERN',
      groupId: 'cln1feest',
      name: null,
    });
  });

  it('leest een rit van Logistiek zelf als de lege keuze', () => {
    expect(requesterChoiceOf({ requesterType: 'INTERN', groupId: null })).toBe('');
    expect(requesterFromChoice('', '')).toEqual({ type: 'INTERN', groupId: null, name: null });
  });

  it('zet een werkgroep op de sentinel en houdt de naam apart', () => {
    expect(requesterChoiceOf({ requesterType: 'WERKGROEP', groupId: null })).toBe(OTHER_REQUESTER);
    expect(requesterFromChoice(OTHER_REQUESTER, '  Alumni ')).toEqual({
      type: 'WERKGROEP',
      groupId: null,
      name: 'Alumni',
    });
  });

  it('houdt een externe rit extern', () => {
    expect(requesterChoiceOf({ requesterType: 'EXTERN', groupId: null })).toBe(EXTERN_REQUESTER);
    expect(requesterFromChoice(EXTERN_REQUESTER, 'De faculteit')).toEqual({
      type: 'EXTERN',
      groupId: null,
      name: 'De faculteit',
    });
  });

  it('laat een post nooit een naam meedragen', () => {
    // Anders leest een rit die van werkgroep naar post verhuist als allebei:
    // `requesterLabel` kijkt enkel naar het type, maar de naam blijft in de
    // databank staan en duikt op zodra iemand ze terugzet.
    expect(requesterFromChoice('cln1feest', 'Alumni').name).toBeNull();
  });

  it('is rond: elke rit komt op zichzelf uit', () => {
    const rides = [
      { requesterType: 'INTERN' as const, groupId: 'cln1feest', requesterName: null },
      { requesterType: 'INTERN' as const, groupId: null, requesterName: null },
      { requesterType: 'WERKGROEP' as const, groupId: null, requesterName: 'Alumni' },
      { requesterType: 'EXTERN' as const, groupId: null, requesterName: 'De faculteit' },
    ];
    for (const ride of rides) {
      const choice = requesterChoiceOf(ride);
      const other = ride.requesterType === 'INTERN' ? '' : (ride.requesterName ?? '');
      expect(requesterFromChoice(choice, other)).toEqual({
        type: ride.requesterType,
        groupId: ride.groupId,
        name: ride.requesterName,
      });
    }
  });
});

describe('vehiclesToDraw', () => {
  const kar = { id: 'kar', active: true };
  const dockx = { id: 'dockx', active: false };
  const oud = { id: 'oud', active: false };

  it('houdt de actieve voertuigen, in hun eigen volgorde', () => {
    expect(vehiclesToDraw([kar, dockx], [])).toEqual([kar]);
  });

  it('haalt een gedeactiveerd voertuig terug wanneer er deze week op gereden is', () => {
    // F4.22: het gehuurde busje is terug naar Dockx, maar de rit van het gala
    // staat er nog en hoort zijn naam, icoon en arcering te houden.
    expect(vehiclesToDraw([kar, dockx], [{ vehicleId: 'dockx' }])).toEqual([kar, dockx]);
  });

  it('laat de andere gedeactiveerde voertuigen weg', () => {
    expect(vehiclesToDraw([kar, dockx, oud], [{ vehicleId: 'dockx' }])).toEqual([kar, dockx]);
  });

  it('kan tegen een rit op een voertuig dat niet meer bestaat', () => {
    expect(vehiclesToDraw([kar], [{ vehicleId: 'weg' }])).toEqual([kar]);
  });
});

describe('tripTitle', () => {
  it('is waarvoor de rit dient, ook wanneer er een evenement aan hangt', () => {
    expect(tripTitle({ purpose: 'Tafels naar Alma 3' })).toBe('Tafels naar Alma 3');
  });

  it('neemt enkel de eerste regel die iets zegt', () => {
    expect(tripTitle({ purpose: '\n  Tafels ophalen \nen daarna de tap terug' })).toBe('Tafels ophalen');
  });
});

describe('tripEventName', () => {
  it('geeft de naam, of null wanneer er niets staat', () => {
    expect(tripEventName({ eventName: ' Galabal ' })).toBe('Galabal');
    expect(tripEventName({ eventName: '  ' })).toBeNull();
    expect(tripEventName({ eventName: null })).toBeNull();
  });
});

describe('transportEventChanges', () => {
  const galabal = { id: 'ev-gala', name: 'Galabal' };

  it('koppelt beide helften en zet de naam mee', () => {
    const changes = transportEventChanges(
      [
        { id: 'heen', eventId: null, eventName: null },
        { id: 'terug', eventId: null, eventName: null },
      ],
      galabal
    );
    expect(changes.map((change) => change.id)).toEqual(['heen', 'terug']);
    expect(changes[0].note).toBe('Evenement: geen → Galabal');
  });

  it('wist bij loskoppelen ook de naam (daar liep het mis)', () => {
    const [change] = transportEventChanges(
      [{ id: 'rit', eventId: 'ev-gala', eventName: 'Galabal' }],
      null
    );
    expect(change).toEqual({ id: 'rit', note: 'Evenement: Galabal → geen', hadLink: true });
  });

  it('wist een naam zonder koppeling, en zegt van wie die kwam', () => {
    const [change] = transportEventChanges(
      [{ id: 'rit', eventId: null, eventName: 'Cantus' }],
      null
    );
    expect(change.note).toBe('Evenement: Cantus (door de aanvrager ingevuld) → geen');
    expect(change.hadLink).toBe(false);
  });

  it('laat een helft die al klopt weg', () => {
    expect(
      transportEventChanges(
        [
          { id: 'heen', eventId: 'ev-gala', eventName: 'Galabal' },
          { id: 'terug', eventId: null, eventName: null },
        ],
        galabal
      ).map((change) => change.id)
    ).toEqual(['terug']);
    expect(transportEventChanges([{ id: 'rit', eventId: null, eventName: null }], null)).toEqual([]);
  });

  it('zet een verouderde naam gelijk met het evenement', () => {
    // Het evenement werd hernoemd na het koppelen: opnieuw kiezen is een wijziging.
    expect(
      transportEventChanges([{ id: 'rit', eventId: 'ev-gala', eventName: 'Gala' }], galabal)
    ).toHaveLength(1);
  });
});

describe('requesterLabel', () => {
  it('noemt een rit van Logistiek zelf Logistiek en niet "Interne post" (F6.20)', () => {
    expect(
      requesterLabel({ requesterType: 'INTERN', requesterName: null, group: null })
    ).toBe(LOGISTIEK_LABEL);
  });

  it('houdt de naam van de post wanneer er een is', () => {
    expect(
      requesterLabel({ requesterType: 'INTERN', requesterName: null, group: { nameNl: 'Sport' } })
    ).toBe('Sport');
  });

  it('gebruikt de bewaarde naam bij een werkgroep of een externe', () => {
    expect(
      requesterLabel({ requesterType: 'WERKGROEP', requesterName: 'Alumni', group: null })
    ).toBe('Alumni');
    expect(requesterLabel({ requesterType: 'EXTERN', requesterName: null, group: null })).toBe('Extern');
  });
});

describe('teamChangeLines', () => {
  const edit = (note: string, actorId = 'team') => ({ kind: 'EDITED', note, actorId });

  it('splitst een gebundelde wijziging in losse regels (F6.11)', () => {
    expect(
      teamChangeLines([edit('Uren: 18:00 tot 20:00 werd 19:00 tot 21:00; Voertuig: Auto → Kar')], 'lid')
    ).toEqual(['Uren: 18:00 tot 20:00 werd 19:00 tot 21:00', 'Voertuig: Auto → Kar']);
  });

  it('negeert wat de aanvrager zelf wijzigde', () => {
    expect(teamChangeLines([edit('Waarvoor: a → b', 'lid')], 'lid')).toEqual([]);
  });

  it('negeert alles wat geen wijziging is', () => {
    expect(
      teamChangeLines(
        [
          { kind: 'STATUS_CHANGED', note: 'goedgekeurd', actorId: 'team' },
          { kind: 'NOTE', note: 'bewust ingepland over een andere rit', actorId: 'team' },
          { kind: 'EDITED', note: null, actorId: 'team' },
        ],
        'lid'
      )
    ).toEqual([]);
  });

  it('telt dezelfde regel niet twee keer', () => {
    expect(teamChangeLines([edit('Voertuig: Auto → Kar'), edit('Voertuig: Auto → Kar')], 'lid')).toEqual([
      'Voertuig: Auto → Kar',
    ]);
  });

  it('houdt de laatste wijzigingen wanneer er veel zijn', () => {
    const logs = Array.from({ length: MAX_TEAM_CHANGES + 3 }, (_, index) => edit(`Waarvoor: ${index}`));
    const lines = teamChangeLines(logs, 'lid');
    expect(lines).toHaveLength(MAX_TEAM_CHANGES);
    expect(lines.at(-1)).toBe(`Waarvoor: ${MAX_TEAM_CHANGES + 2}`);
  });
});

describe('eventRequestLines', () => {
  const trip = (leg: 'HEEN' | 'TERUG' | null, status: 'REQUESTED' | 'APPROVED' = 'APPROVED') => ({
    status,
    startAt: new Date('2026-11-14T17:00:00.000Z'),
    endAt: new Date('2026-11-14T19:00:00.000Z'),
    tripLeg: leg,
    vehicle: { nameNl: 'Auto' },
  });

  it('zet elke rit op een eigen regel met voertuig en stand (F6.13)', () => {
    const lines = eventRequestLines({ reservations: [], transport: [trip('HEEN'), trip('TERUG', 'REQUESTED')] }, 'nl');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Rit (heen)');
    expect(lines[0]).toContain('Auto');
    expect(lines[0]).toContain('Goedgekeurd');
    expect(lines[1]).toContain('Rit (terug)');
  });

  it('telt de stuks van materiaal en flesserke apart', () => {
    const lines = eventRequestLines(
      {
        reservations: [
          { status: 'REQUESTED', lines: [{ quantity: 10 }, { quantity: 4 }], flesserkeLines: [] },
          { status: 'APPROVED', lines: [], flesserkeLines: [{ quantity: 6, requestedQuantity: null, lineStatus: 'APPROVED' }] },
        ],
        transport: [],
      },
      'nl'
    );
    expect(lines[0]).toMatch(/^Materiaal: 14 stuks/);
    expect(lines[1]).toMatch(/^Flesserke: 6 stuks/);
  });

  it('flesserke: open telt wat gevraagd is, beslist wat toegekend is (M26)', () => {
    const flesserkeLines = [
      { quantity: 4, requestedQuantity: 6, lineStatus: 'APPROVED' as const },
      { quantity: 3, requestedQuantity: null, lineStatus: 'REJECTED' as const },
    ];
    const open = eventRequestLines(
      { reservations: [{ status: 'REQUESTED', lines: [], flesserkeLines }], transport: [] },
      'nl'
    );
    // Het lid ziet niets van wat het team al afvinkte: 6 + 3 gevraagd.
    expect(open[0]).toMatch(/^Flesserke: 9 stuks/);
    const decided = eventRequestLines(
      { reservations: [{ status: 'APPROVED', lines: [], flesserkeLines }], transport: [] },
      'nl'
    );
    expect(decided[0]).toMatch(/^Flesserke: 4 stuks/);
  });

  it('geeft niets terug zonder aanvragen', () => {
    expect(eventRequestLines({ reservations: [], transport: [] }, 'nl')).toEqual([]);
  });
});
