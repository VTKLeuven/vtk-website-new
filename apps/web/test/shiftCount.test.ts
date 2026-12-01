import { describe, expect, it } from 'vitest';

import { countedShifts, sumCountedShifts } from '@/lib/shift/count';

/**
 * Het Intern Reglement: "Voor lange shiften (meer dan 2 uur) geldt dat elk
 * voltooid blok van twee uur meetelt als één shift voor het statuut van vaste
 * medewerker." (`lib/shift/count.ts`)
 */

const START = Date.parse('2026-10-01T18:00:00Z');
const MINUTE = 60_000;
const lasting = (minutes: number) => ({
  startTime: new Date(START),
  endTime: new Date(START + minutes * MINUTE),
});

describe('countedShifts', () => {
  it.each([
    [60, 1],
    [119, 1],
    [120, 1],
    [150, 1],
    [180, 1],
    [239, 1],
    [240, 2],
    [300, 2],
    [359, 2],
    [360, 3],
    [480, 4],
  ])('een shift van %i minuten telt voor %i', (minutes, expected) => {
    expect(countedShifts(lasting(minutes))).toBe(expected);
  });

  it('telt een nachtshift over middernacht op haar echte duur', () => {
    // 22:00 tot 06:00 Brusselse tijd: acht uur, dus vier shiften.
    expect(
      countedShifts({ startTime: new Date('2026-10-02T20:00:00Z'), endTime: new Date('2026-10-03T04:00:00Z') }),
    ).toBe(4);
  });

  it('telt een kapotte rij voor één en gooit niets', () => {
    expect(countedShifts(lasting(0))).toBe(1);
    expect(countedShifts(lasting(-90))).toBe(1);
    expect(countedShifts({ startTime: new Date('kapot'), endTime: new Date(START) })).toBe(1);
    expect(countedShifts({ startTime: new Date(START), endTime: new Date(Number.NaN) })).toBe(1);
  });
});

describe('sumCountedShifts', () => {
  it('telt een lijst op, elke shift met haar eigen blokken', () => {
    // 1u + 2u + 4u + 6u = 1 + 1 + 2 + 3.
    expect(sumCountedShifts([lasting(60), lasting(120), lasting(240), lasting(360)])).toBe(7);
  });

  it('geeft nul voor geen shiften', () => {
    expect(sumCountedShifts([])).toBe(0);
  });
});
