import { describe, expect, it } from 'vitest';
import { availabilityDayBounds, hoursToRanges } from '../lib/availability-day';
import {
  applyPaint,
  dayColumn,
  hourRow,
  hoursOfDay,
  isCell,
  lineCells,
  moveFocus,
  paintKey,
  rectangle,
  restoreDay,
  strokePaint,
  wholePaint,
  type PaintMap,
} from '../lib/availability-paint';

const map = (entries: Array<[number, number, 'JA' | 'LIEVER_NIET' | 'NOOD']>): PaintMap =>
  new Map(entries.map(([day, hour, kind]) => [paintKey(day, hour), kind]));

describe('strokePaint', () => {
  it('zet het penseel op een leeg vakje', () => {
    expect(strokePaint(undefined, 'JA')).toBe('JA');
  });

  it('wist een vakje dat het penseel al droeg', () => {
    expect(strokePaint('JA', 'JA')).toBeNull();
  });

  it('verandert de soort van een vakje met een andere soort', () => {
    expect(strokePaint('NOOD', 'JA')).toBe('JA');
  });

  it('wist altijd met de wisknop', () => {
    expect(strokePaint('JA', null)).toBeNull();
    expect(strokePaint(undefined, null)).toBeNull();
  });
});

describe('rectangle', () => {
  it('Shift-klik over twee dagen geeft dezelfde uren op beide dagen', () => {
    // Maandag 18:00 (vakje 13) tot dinsdag 22:00 (vakje 17): twee avonden van
    // zes tot elf, niet een doorlopend blok van maandagavond tot dinsdagavond.
    const cells = rectangle({ day: 0, hour: 13 }, { day: 1, hour: 17 });
    expect(cells).toHaveLength(10);
    expect(cells.filter((cell) => cell.day === 0).map((cell) => cell.hour)).toEqual([13, 14, 15, 16, 17]);
    expect(cells.filter((cell) => cell.day === 1).map((cell) => cell.hour)).toEqual([13, 14, 15, 16, 17]);
  });

  it('werkt ook van rechtsonder naar linksboven', () => {
    expect(rectangle({ day: 3, hour: 5 }, { day: 2, hour: 4 })).toEqual([
      { day: 2, hour: 4 },
      { day: 2, hour: 5 },
      { day: 3, hour: 4 },
      { day: 3, hour: 5 },
    ]);
  });

  it('is een enkel vakje als beide hoeken hetzelfde zijn', () => {
    expect(rectangle({ day: 4, hour: 9 }, { day: 4, hour: 9 })).toEqual([{ day: 4, hour: 9 }]);
  });
});

describe('lineCells', () => {
  it('vult de vakjes die een snelle veeg oversloeg', () => {
    expect(lineCells({ day: 2, hour: 3 }, { day: 2, hour: 7 }).map((cell) => cell.hour)).toEqual([
      3, 4, 5, 6, 7,
    ]);
  });

  it('loopt schuin zonder gaten', () => {
    const cells = lineCells({ day: 0, hour: 0 }, { day: 3, hour: 3 });
    expect(cells).toEqual([
      { day: 0, hour: 0 },
      { day: 1, hour: 1 },
      { day: 2, hour: 2 },
      { day: 3, hour: 3 },
    ]);
  });

  it('is een vakje bij geen beweging', () => {
    expect(lineCells({ day: 1, hour: 1 }, { day: 1, hour: 1 })).toEqual([{ day: 1, hour: 1 }]);
  });
});

describe('applyPaint', () => {
  it('geeft enkel de dagen terug die echt veranderden', () => {
    const before = map([[0, 13, 'JA']]);
    const { next, changedDays } = applyPaint(
      before,
      rectangle({ day: 0, hour: 13 }, { day: 1, hour: 13 }),
      'JA'
    );
    expect([...changedDays]).toEqual([1]);
    expect(next.get(paintKey(1, 13))).toBe('JA');
    // Het origineel blijft onaangeroerd: de editor houdt het bij om terug te zetten.
    expect(before.has(paintKey(1, 13))).toBe(false);
  });

  it('wist met null', () => {
    const { next, changedDays } = applyPaint(map([[2, 4, 'NOOD']]), [{ day: 2, hour: 4 }], null);
    expect(next.size).toBe(0);
    expect([...changedDays]).toEqual([2]);
  });

  it('verandert niets aan een veeg over vakjes die al zo stonden', () => {
    const { changedDays } = applyPaint(map([[2, 4, 'JA']]), [{ day: 2, hour: 4 }], 'JA');
    expect(changedDays.size).toBe(0);
  });
});

describe('een veeg over middernacht', () => {
  it('wordt op zaterdag een venster tot zondagochtend', () => {
    // Zaterdag 22:00 tot 02:00 zijn de vakjes 17 tot en met 20 van zaterdag.
    const saturday = 5;
    const { next } = applyPaint(new Map(), lineCells({ day: saturday, hour: 17 }, { day: saturday, hour: 20 }), 'JA');
    const hours = hoursOfDay(next, saturday);
    expect(hours.map((cell) => cell.hour)).toEqual([17, 18, 19, 20]);

    const { dayStart } = availabilityDayBounds(new Date('2026-12-19T00:00:00.000Z'));
    const ranges = hoursToRanges(hours, dayStart);
    expect(ranges).toHaveLength(1);
    // Winteruur: 22:00 in Brussel is 21:00 UTC, 02:00 de dag erna is 01:00 UTC.
    expect(ranges[0].startAt.toISOString()).toBe('2026-12-19T21:00:00.000Z');
    expect(ranges[0].endAt.toISOString()).toBe('2026-12-20T01:00:00.000Z');
  });
});

describe('wholePaint', () => {
  it('vult een kolom die nog niet helemaal aanstond', () => {
    const cells = map([[1, 0, 'JA']]);
    expect(wholePaint(cells, dayColumn(1), 'JA')).toBe('JA');
  });

  it('wist een kolom die al helemaal het penseel droeg', () => {
    const { next } = applyPaint(new Map(), dayColumn(1), 'JA');
    expect(wholePaint(next, dayColumn(1), 'JA')).toBeNull();
  });

  it('zet een volle kolom van een andere soort om', () => {
    const { next } = applyPaint(new Map(), dayColumn(1), 'NOOD');
    expect(wholePaint(next, dayColumn(1), 'JA')).toBe('JA');
  });

  it('een uurkop raakt elke dag', () => {
    expect(hourRow(3, 7)).toHaveLength(7);
    expect(hourRow(3, 7).every((cell) => cell.hour === 3)).toBe(true);
  });
});

describe('hoursOfDay en restoreDay', () => {
  it('geeft de uren van één dag, in volgorde', () => {
    const cells = map([
      [0, 5, 'NOOD'],
      [0, 2, 'JA'],
      [1, 2, 'JA'],
    ]);
    expect(hoursOfDay(cells, 0)).toEqual([
      { hour: 2, kind: 'JA' },
      { hour: 5, kind: 'NOOD' },
    ]);
  });

  it('zet één dag terug en laat de andere staan', () => {
    const before = map([[0, 2, 'JA']]);
    const after = map([
      [0, 3, 'JA'],
      [1, 4, 'NOOD'],
    ]);
    const restored = restoreDay(after, before, 0);
    expect(hoursOfDay(restored, 0)).toEqual([{ hour: 2, kind: 'JA' }]);
    expect(hoursOfDay(restored, 1)).toEqual([{ hour: 4, kind: 'NOOD' }]);
  });
});

describe('moveFocus', () => {
  it('loopt met de pijltjes over de vakjes', () => {
    expect(moveFocus({ day: 2, hour: 5 }, 'ArrowDown', 7)).toEqual({ day: 2, hour: 6 });
    expect(moveFocus({ day: 2, hour: 5 }, 'ArrowRight', 7)).toEqual({ day: 3, hour: 5 });
  });

  it('gaat boven het eerste uur naar de dagkop, en links van maandag naar de uurkop', () => {
    expect(moveFocus({ day: 2, hour: 0 }, 'ArrowUp', 7)).toEqual({ day: 2, hour: -1 });
    expect(moveFocus({ day: 0, hour: 4 }, 'ArrowLeft', 7)).toEqual({ day: -1, hour: 4 });
  });

  it('komt nooit in de lege hoek', () => {
    expect(moveFocus({ day: 0, hour: -1 }, 'ArrowLeft', 7)).toEqual({ day: 0, hour: -1 });
    expect(moveFocus({ day: -1, hour: 0 }, 'ArrowUp', 7)).toEqual({ day: -1, hour: 0 });
  });

  it('blijft binnen het raster', () => {
    expect(moveFocus({ day: 6, hour: 23 }, 'ArrowRight', 7)).toEqual({ day: 6, hour: 23 });
    expect(moveFocus({ day: 6, hour: 23 }, 'ArrowDown', 7)).toEqual({ day: 6, hour: 23 });
  });

  it('Home, End, Page Up en Page Down springen naar de randen', () => {
    expect(moveFocus({ day: 4, hour: 9 }, 'Home', 7)).toEqual({ day: 0, hour: 9 });
    expect(moveFocus({ day: 4, hour: 9 }, 'End', 7)).toEqual({ day: 6, hour: 9 });
    expect(moveFocus({ day: 4, hour: 9 }, 'PageUp', 7)).toEqual({ day: 4, hour: 0 });
    expect(moveFocus({ day: 4, hour: 9 }, 'PageDown', 7)).toEqual({ day: 4, hour: 23 });
  });

  it('negeert andere toetsen', () => {
    expect(moveFocus({ day: 0, hour: 0 }, 'a', 7)).toBeNull();
  });

  it('weet wat een vakje is', () => {
    expect(isCell({ day: 0, hour: 0 })).toBe(true);
    expect(isCell({ day: -1, hour: 0 })).toBe(false);
    expect(isCell({ day: 0, hour: -1 })).toBe(false);
  });
});
