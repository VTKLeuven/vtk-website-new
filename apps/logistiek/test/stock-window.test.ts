import { describe, expect, it } from 'vitest';
import {
  flesserkeWeekShortages,
  holdingLines,
  periodsOverlap,
  takenInWindow,
  weekShortages,
  type ShortageReservation,
} from '@/lib/stock-window';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

/** Maandag 21 tot zondag 27 december 2026. */
const WEEK = { from: day('2026-12-21'), to: day('2026-12-27') };

function reservation(
  id: string,
  status: string,
  pickup: string,
  ret: string,
  lines: Array<{ itemId: string; quantity: number; lineStatus?: string }>
): ShortageReservation {
  return {
    id,
    status,
    pickupDate: day(pickup),
    returnDate: day(ret),
    lines: lines.map((line) => ({ itemName: line.itemId === 'tafel' ? 'Tafel' : 'Tap', ...line })),
  };
}

const STOCK = new Map([
  ['tafel', 10],
  ['tap', 2],
]);

describe('periodsOverlap', () => {
  it('telt de terugbrengdag van de ene en de afhaaldag van de andere als dezelfde dag', () => {
    expect(
      periodsOverlap(
        { from: day('2026-12-21'), to: day('2026-12-23') },
        { from: day('2026-12-23'), to: day('2026-12-24') }
      )
    ).toBe(true);
  });

  it('laat een dag ertussen vrij', () => {
    expect(
      periodsOverlap(
        { from: day('2026-12-21'), to: day('2026-12-22') },
        { from: day('2026-12-23'), to: day('2026-12-24') }
      )
    ).toBe(false);
  });
});

describe('takenInWindow', () => {
  it('telt enkel wat het venster raakt, en sluit de aanvraag zelf uit', () => {
    const list = [
      reservation('a', 'APPROVED', '2026-12-21', '2026-12-22', [{ itemId: 'tafel', quantity: 6 }]),
      reservation('b', 'APPROVED', '2026-12-26', '2026-12-27', [{ itemId: 'tafel', quantity: 3 }]),
      reservation('self', 'APPROVED', '2026-12-22', '2026-12-23', [{ itemId: 'tafel', quantity: 2 }]),
    ];
    const taken = takenInWindow({ from: day('2026-12-22'), to: day('2026-12-23') }, list, { excludeId: 'self' });
    expect(taken.get('tafel')?.quantity).toBe(6);
    expect(taken.get('tafel')?.takenBy.map((entry) => entry.reservation.id)).toEqual(['a']);
  });
});

describe('holdingLines', () => {
  it('laat een afgewezen lijn vallen', () => {
    expect(
      holdingLines([
        { itemId: 'tafel', quantity: 4, lineStatus: 'APPROVED' },
        { itemId: 'tap', quantity: 1, lineStatus: 'REJECTED' },
      ]).map((line) => line.itemId)
    ).toEqual(['tafel']);
  });
});

describe('weekShortages', () => {
  it('telt twee overlappende aanvragen samen en zegt dat het niet past', () => {
    const list = [
      reservation('a', 'APPROVED', '2026-12-21', '2026-12-23', [{ itemId: 'tafel', quantity: 6 }]),
      reservation('b', 'APPROVED', '2026-12-22', '2026-12-24', [{ itemId: 'tafel', quantity: 6 }]),
    ];
    const [tafel] = weekShortages(WEEK, list, STOCK);
    expect(tafel).toMatchObject({ itemId: 'tafel', stock: 10, needed: 12, fits: false, fitsWithoutOpen: false });
    expect(tafel.requests.map((entry) => entry.reservation.id)).toEqual(['a', 'b']);
  });

  it('volgt de regel van het goedkeuren bij een aansluitende aanvraag: dezelfde dag botst', () => {
    const list = [
      reservation('a', 'APPROVED', '2026-12-21', '2026-12-23', [{ itemId: 'tafel', quantity: 6 }]),
      reservation('b', 'APPROVED', '2026-12-23', '2026-12-25', [{ itemId: 'tafel', quantity: 6 }]),
    ];
    expect(weekShortages(WEEK, list, STOCK)[0]).toMatchObject({ needed: 12, fits: false });
  });

  it('telt twee aanvragen met een dag ertussen niet samen', () => {
    const list = [
      reservation('a', 'APPROVED', '2026-12-21', '2026-12-22', [{ itemId: 'tafel', quantity: 6 }]),
      reservation('b', 'APPROVED', '2026-12-24', '2026-12-25', [{ itemId: 'tafel', quantity: 6 }]),
    ];
    expect(weekShortages(WEEK, list, STOCK)[0]).toMatchObject({ needed: 6, fits: true });
  });

  it('telt een afgewezen lijn en een afgewezen aanvraag niet', () => {
    const list = [
      reservation('a', 'APPROVED', '2026-12-21', '2026-12-23', [
        { itemId: 'tafel', quantity: 4, lineStatus: 'APPROVED' },
        { itemId: 'tap', quantity: 2, lineStatus: 'REJECTED' },
      ]),
      reservation('b', 'APPROVED', '2026-12-22', '2026-12-24', [{ itemId: 'tap', quantity: 2, lineStatus: 'APPROVED' }]),
      reservation('c', 'REJECTED', '2026-12-22', '2026-12-24', [{ itemId: 'tap', quantity: 2 }]),
    ];
    // De tap zit nog maar in één aanvraag die meetelt, en die past.
    expect(weekShortages(WEEK, list, STOCK).find((item) => item.itemId === 'tap')).toBeUndefined();
  });

  it('telt een open aanvraag mee, en zegt of het zonder haar zou passen', () => {
    const list = [
      reservation('a', 'APPROVED', '2026-12-21', '2026-12-23', [{ itemId: 'tafel', quantity: 6 }]),
      reservation('b', 'REQUESTED', '2026-12-22', '2026-12-24', [{ itemId: 'tafel', quantity: 6 }]),
    ];
    const [tafel] = weekShortages(WEEK, list, STOCK);
    expect(tafel).toMatchObject({ needed: 12, neededApproved: 6, fits: false, fitsWithoutOpen: true });
    expect(tafel.requests.find((entry) => entry.reservation.id === 'b')?.open).toBe(true);
  });

  it('rekent met wat buiten de week ligt wanneer een aanvraag over de rand loopt', () => {
    const inWeek = [
      reservation('a', 'APPROVED', '2026-12-25', '2026-12-29', [{ itemId: 'tafel', quantity: 6 }]),
      reservation('b', 'APPROVED', '2026-12-21', '2026-12-22', [{ itemId: 'tafel', quantity: 1 }]),
    ];
    const later = reservation('c', 'APPROVED', '2026-12-28', '2026-12-30', [{ itemId: 'tafel', quantity: 6 }]);
    const [tafel] = weekShortages(WEEK, inWeek, STOCK, [...inWeek, later]);
    expect(tafel).toMatchObject({ needed: 12, fits: false });
    // De lijst noemt enkel de aanvragen van deze week.
    expect(tafel.requests.map((entry) => entry.reservation.id)).toEqual(['b', 'a']);
  });

  it('toont een item uit één aanvraag enkel wanneer het alleen al niet past', () => {
    const list = [
      reservation('a', 'APPROVED', '2026-12-21', '2026-12-23', [{ itemId: 'tafel', quantity: 4 }]),
      reservation('b', 'REQUESTED', '2026-12-22', '2026-12-24', [{ itemId: 'tap', quantity: 3 }]),
    ];
    expect(weekShortages(WEEK, list, STOCK).map((item) => item.itemId)).toEqual(['tap']);
  });
});

describe('flesserkeWeekShortages', () => {
  it('vergelijkt alles wat gereserveerd is met de voorraad, zonder datums', () => {
    const list = [
      { id: 'a', status: 'APPROVED', flesserkeLines: [{ flesserkeItemId: 'cola', itemName: 'Cola', quantity: 10 }] },
      { id: 'b', status: 'REQUESTED', flesserkeLines: [{ flesserkeItemId: 'cola', itemName: 'Cola', quantity: 8 }] },
      { id: 'c', status: 'CANCELLED', flesserkeLines: [{ flesserkeItemId: 'cola', itemName: 'Cola', quantity: 50 }] },
    ];
    const [cola] = flesserkeWeekShortages(list, new Map([['cola', 15]]), new Map([['cola', 18]]));
    expect(cola).toMatchObject({ needed: 18, stock: 15, fits: false });
    expect(cola.requests.map((entry) => [entry.reservation.id, entry.open])).toEqual([
      ['a', false],
      ['b', true],
    ]);
  });
});
