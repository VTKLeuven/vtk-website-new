import { describe, expect, it } from 'vitest';
import {
  finishedWeekKeys,
  isFull,
  loadFor,
  loadLabel,
  parseTripsWanted,
  wantedForWeek,
  wantedVsDriven,
  weekKeyOf,
  weekKeysBetween,
} from '@/lib/driver-load';

describe('driver-load (M17, M20)', () => {
  it('neemt de maandag van de Belgische week als sleutel', () => {
    // Zondag 20 december 2026, 23:30 in Brussel = 22:30 UTC: nog de week van 14 december.
    expect(weekKeyOf(new Date('2026-12-20T22:30:00Z'))).toBe('2026-12-14');
    // Maandag 21 december 00:30 in Brussel = zondag 23:30 UTC: al de nieuwe week.
    expect(weekKeyOf(new Date('2026-12-20T23:30:00Z'))).toBe('2026-12-21');
  });

  it('laat de weekwaarde winnen van de gewoonte, en kent "niet ingevuld"', () => {
    expect(wantedForWeek(3, null)).toBe(3);
    expect(wantedForWeek(3, 1)).toBe(1);
    expect(wantedForWeek(null, 0)).toBe(0);
    expect(wantedForWeek(null, null)).toBeNull();
  });

  it('is vol vanaf het gewenste aantal, en nooit zonder opgegeven aantal', () => {
    expect(isFull({ done: 3, wanted: 3 })).toBe(true);
    expect(isFull({ done: 2, wanted: 3 })).toBe(false);
    expect(isFull({ done: 9, wanted: null })).toBe(false);
    expect(isFull({ done: 0, wanted: 0 })).toBe(true);
    expect(isFull(undefined)).toBe(false);
  });

  it('zegt "2 van 3 deze week", en niets voor wie niets opgaf en niet rijdt', () => {
    expect(loadLabel({ done: 2, wanted: 3 })).toBe('2 van 3 deze week');
    expect(loadLabel({ done: 2, wanted: null })).toBe('2 deze week');
    expect(loadLabel({ done: 0, wanted: null })).toBe('');
    expect(loadLabel(undefined)).toBe('');
  });

  it('zoekt de belasting op in de week van de rit', () => {
    const loads = { '2026-12-14': { arne: { done: 1, wanted: 2 } } };
    expect(loadFor(loads, '2026-12-17T10:00:00Z', 'arne')).toEqual({ done: 1, wanted: 2 });
    expect(loadFor(loads, '2026-12-22T10:00:00Z', 'arne')).toBeUndefined();
  });

  it('leest een aantal uit een formulierveld', () => {
    expect(parseTripsWanted('')).toBeNull();
    expect(parseTripsWanted(' 3 ')).toBe(3);
    expect(parseTripsWanted('0')).toBe(0);
    expect(parseTripsWanted('-1')).toBeUndefined();
    expect(parseTripsWanted('2.5')).toBeUndefined();
    expect(parseTripsWanted('99')).toBeUndefined();
  });

  it('somt de weken op die een periode raakt', () => {
    expect(weekKeysBetween(new Date('2026-12-02T10:00:00Z'), new Date('2026-12-16T10:00:00Z'))).toEqual([
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
    ]);
  });

  it('telt voor de statistieken de lopende week niet mee', () => {
    // Woensdag 16 december: de week van 14 december loopt nog.
    const now = new Date('2026-12-16T10:00:00Z');
    const from = new Date('2026-11-30T00:00:00Z');
    expect(finishedWeekKeys(from, new Date('2027-01-31T00:00:00Z'), now)).toEqual(['2026-11-30', '2026-12-07']);
    expect(finishedWeekKeys(from, new Date('2026-12-17T00:00:00Z'), now)).toEqual(['2026-11-30', '2026-12-07']);
    // Een periode die al voorbij is, houdt al haar weken.
    expect(finishedWeekKeys(from, new Date('2026-12-14T00:00:00Z'), now)).toEqual(['2026-11-30', '2026-12-07']);
    expect(finishedWeekKeys(from, new Date('2026-12-10T00:00:00Z'), now)).toEqual(['2026-11-30', '2026-12-07']);
  });

  it('rekent de lopende week op de Belgische klok', () => {
    // Zondag 23:30 UTC is in België al maandag 14 december, 00:30: die week
    // loopt dan, en de week van 7 december is voorbij.
    const sundayNight = new Date('2026-12-13T23:30:00Z');
    expect(finishedWeekKeys(new Date('2026-11-30T00:00:00Z'), new Date('2027-01-31T00:00:00Z'), sundayNight)).toEqual([
      '2026-11-30',
      '2026-12-07',
    ]);
    // Een uur eerder is het in België nog zondag 23:30: de week van 7 december
    // loopt nog.
    const sundayEvening = new Date('2026-12-13T22:30:00Z');
    expect(finishedWeekKeys(new Date('2026-11-30T00:00:00Z'), new Date('2027-01-31T00:00:00Z'), sundayEvening)).toEqual([
      '2026-11-30',
    ]);
  });

  it('zet gewild naast gereden, enkel over de weken met een gekend aantal', () => {
    const weeks = ['2026-11-30', '2026-12-07', '2026-12-14'];
    const driven = new Map([
      ['2026-11-30', 2],
      ['2026-12-07', 4],
    ]);
    expect(wantedVsDriven(weeks, 3, new Map([['2026-12-14', 0]]), driven)).toEqual({
      weeks: 3,
      wanted: 2,
      driven: 2,
    });
    // Zonder gewoonte telt enkel de week met een eigen aantal.
    expect(wantedVsDriven(weeks, null, new Map([['2026-12-07', 2]]), driven)).toEqual({
      weeks: 1,
      wanted: 2,
      driven: 4,
    });
    expect(wantedVsDriven(weeks, null, new Map(), driven)).toBeNull();
  });
});
