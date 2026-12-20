import { describe, expect, it } from 'vitest';
import {
  availabilityDayBounds,
  availabilityWeekBounds,
  cellsForDay,
  clipOutsideDay,
  clockHourOfCell,
  DAG_START_UUR,
  hoursToRanges,
  mergeRanges,
  rangeToHours,
  repaintDay,
  replaceRange,
  shiftWeeks,
  subtractRange,
} from '../lib/availability-day';

const at = (iso: string) => new Date(iso);

/** Een venster van de soort "beschikbaar"; de gewone soort in deze tests. */
const ja = (from: string, to: string) =>
  ({ startAt: at(from), endAt: at(to), kind: 'JA' }) as const;

describe('mergeRanges', () => {
  it('plakt aansluitende bereiken aan elkaar', () => {
    // Twee vensters die op elkaar aansluiten zijn één blok. Als twee losse
    // banden zien ze eruit als een gaatje dat er niet is.
    const out = mergeRanges([
      ja('2026-09-02T12:00Z', '2026-09-02T14:00Z'),
      ja('2026-09-02T14:00Z', '2026-09-02T18:00Z'),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].endAt.toISOString()).toBe(at('2026-09-02T18:00Z').toISOString());
  });

  it('laat een echt gat staan', () => {
    const out = mergeRanges([
      ja('2026-09-02T09:00Z', '2026-09-02T11:00Z'),
      ja('2026-09-02T13:00Z', '2026-09-02T15:00Z'),
    ]);
    expect(out).toHaveLength(2);
  });

  it('gooit lege en omgekeerde bereiken weg', () => {
    expect(mergeRanges([ja('2026-09-02T12:00Z', '2026-09-02T12:00Z')])).toEqual([]);
    expect(mergeRanges([ja('2026-09-02T14:00Z', '2026-09-02T12:00Z')])).toEqual([]);
  });

  it('plakt twee soorten niet aan elkaar', () => {
    // "Beschikbaar tot 14:00, liever niet tot 18:00" zijn twee antwoorden.
    // Samengevoegd verdwijnt precies het onderscheid waarvoor de soorten
    // bestaan.
    const out = mergeRanges([
      { startAt: at('2026-09-02T12:00Z'), endAt: at('2026-09-02T14:00Z'), kind: 'JA' },
      { startAt: at('2026-09-02T14:00Z'), endAt: at('2026-09-02T18:00Z'), kind: 'LIEVER_NIET' },
    ]);
    expect(out).toHaveLength(2);
    expect(out.map((range) => range.kind)).toEqual(['JA', 'LIEVER_NIET']);
  });
});

describe('subtractRange', () => {
  it('knipt het midden uit en houdt twee uiteinden over', () => {
    // Zo maakt een nieuw venster plaats bij de andere soorten: hetzelfde uur mag
    // niet twee dingen tegelijk zeggen.
    const out = subtractRange(
      ja('2026-09-02T08:00Z', '2026-09-02T18:00Z'),
      at('2026-09-02T12:00Z'),
      at('2026-09-02T14:00Z')
    );
    expect(out).toHaveLength(2);
    expect(out[0].endAt.toISOString()).toBe(at('2026-09-02T12:00Z').toISOString());
    expect(out[1].startAt.toISOString()).toBe(at('2026-09-02T14:00Z').toISOString());
    expect(out[0].kind).toBe('JA');
  });

  it('laat niets over wanneer het venster helemaal weggeknipt wordt', () => {
    expect(
      subtractRange(
        ja('2026-09-02T12:00Z', '2026-09-02T13:00Z'),
        at('2026-09-02T08:00Z'),
        at('2026-09-02T18:00Z')
      )
    ).toEqual([]);
  });
});

describe('clipOutsideDay', () => {
  const dayStart = at('2026-09-05T00:00Z');
  const dayEnd = at('2026-09-06T00:00Z');

  it('houdt de stukken van de dagen ernaast over', () => {
    // Dit is de hele reden dat deze functie bestaat: één dag herschrijven mag de
    // dagen ernaast niet stil wegvegen.
    const out = clipOutsideDay(ja('2026-09-04T20:00Z', '2026-09-06T08:00Z'), dayStart, dayEnd);
    expect(out).toHaveLength(2);
    expect(out[0].endAt.toISOString()).toBe(dayStart.toISOString());
    expect(out[1].startAt.toISOString()).toBe(dayEnd.toISOString());
  });

  it('geeft niets terug voor een venster dat helemaal binnen de dag valt', () => {
    expect(clipOutsideDay(ja('2026-09-05T09:00Z', '2026-09-05T17:00Z'), dayStart, dayEnd)).toEqual(
      []
    );
  });

  it('laat een venster buiten de dag helemaal staan', () => {
    const out = clipOutsideDay(ja('2026-09-07T09:00Z', '2026-09-07T17:00Z'), dayStart, dayEnd);
    expect(out).toHaveLength(1);
    expect(out[0].startAt.toISOString()).toBe(at('2026-09-07T09:00Z').toISOString());
  });
});

describe('hoursToRanges', () => {
  const dayStart = at('2026-09-02T00:00Z');

  /** Uurvakjes van dezelfde soort, kort opgeschreven. */
  const cells = (kind: 'JA' | 'LIEVER_NIET' | 'NOOD', ...hours: number[]) =>
    hours.map((hour) => ({ hour, kind }));

  it('maakt van opeenvolgende uren één venster', () => {
    const out = hoursToRanges(cells('JA', 9, 10, 11, 12), dayStart);
    expect(out).toHaveLength(1);
    expect(out[0].startAt.toISOString()).toBe(at('2026-09-02T09:00Z').toISOString());
    expect(out[0].endAt.toISOString()).toBe(at('2026-09-02T13:00Z').toISOString());
  });

  it('houdt losse blokken uit elkaar', () => {
    expect(hoursToRanges(cells('JA', 9, 10, 14, 15), dayStart)).toHaveLength(2);
  });

  it('trekt zich niets aan van de volgorde of van dubbels', () => {
    expect(hoursToRanges(cells('JA', 11, 9, 10, 9), dayStart)).toHaveLength(1);
  });

  it('negeert uren buiten de dag', () => {
    expect(hoursToRanges(cells('JA', -1, 24, 99), dayStart)).toEqual([]);
  });

  it('begint een nieuw venster zodra de soort omslaat', () => {
    const out = hoursToRanges(
      [...cells('JA', 9, 10), ...cells('LIEVER_NIET', 11, 12)],
      dayStart
    );
    expect(out).toHaveLength(2);
    expect(out[0].kind).toBe('JA');
    expect(out[0].endAt.toISOString()).toBe(at('2026-09-02T11:00Z').toISOString());
    expect(out[1].kind).toBe('LIEVER_NIET');
  });
});

describe('cellsForDay', () => {
  const dayStart = at('2026-09-02T00:00Z');
  const dayEnd = at('2026-09-03T00:00Z');

  it('geeft per uur de soort van het venster', () => {
    const out = cellsForDay(
      [
        { startAt: at('2026-09-02T09:00Z'), endAt: at('2026-09-02T11:00Z'), kind: 'JA' },
        { startAt: at('2026-09-02T11:00Z'), endAt: at('2026-09-02T12:00Z'), kind: 'NOOD' },
      ],
      dayStart,
      dayEnd
    );
    expect(out.get(9)).toBe('JA');
    expect(out.get(10)).toBe('JA');
    expect(out.get(11)).toBe('NOOD');
    expect(out.has(12)).toBe(false);
  });

  it('laat het gulste antwoord winnen bij oude, overlappende vensters', () => {
    // Kan enkel bij rijen van voor deze kolom bestond. Wie ooit "ja" zei voor
    // dat uur, is niet minder beschikbaar geworden door een breed "in
    // noodgeval" eroverheen.
    const out = cellsForDay(
      [
        { startAt: at('2026-09-02T08:00Z'), endAt: at('2026-09-02T18:00Z'), kind: 'NOOD' },
        { startAt: at('2026-09-02T09:00Z'), endAt: at('2026-09-02T10:00Z'), kind: 'JA' },
      ],
      dayStart,
      dayEnd
    );
    expect(out.get(9)).toBe('JA');
    expect(out.get(11)).toBe('NOOD');
  });
});

describe('rangeToHours', () => {
  const dayStart = at('2026-09-02T00:00Z');
  const dayEnd = at('2026-09-03T00:00Z');

  it('kleurt elk uur dat het venster raakt', () => {
    // 09:15 tot 12:00 raakt de uren 9, 10 en 11. Uur 12 niet: het venster is
    // dan al gedaan, en een half gekleurd vakje bestaat niet.
    expect(
      rangeToHours(
        { startAt: at('2026-09-02T09:15Z'), endAt: at('2026-09-02T12:00Z') },
        dayStart,
        dayEnd
      )
    ).toEqual([9, 10, 11]);
  });

  it('knipt op de dagranden', () => {
    const hours = rangeToHours(
      { startAt: at('2026-09-01T20:00Z'), endAt: at('2026-09-02T03:00Z') },
      dayStart,
      dayEnd
    );
    expect(hours).toEqual([0, 1, 2]);
  });

  it('geeft niets voor een venster dat deze dag niet raakt', () => {
    expect(
      rangeToHours(
        { startAt: at('2026-09-05T09:00Z'), endAt: at('2026-09-05T17:00Z') },
        dayStart,
        dayEnd
      )
    ).toEqual([]);
  });
});

describe('availabilityDayBounds', () => {
  /** Een dag zoals de app ze doorgeeft: UTC-middernacht van een Belgische datum. */
  const day = (iso: string) => new Date(`${iso}T00:00Z`);

  it('begint om 05:00 Belgische tijd en niet om middernacht', () => {
    // Dit is de hele reden van F4.2: wie tot twee uur 's nachts rijdt, duidt dat
    // aan onder de avond ervoor en niet bovenaan de dag erna.
    const { dayStart, dayEnd } = availabilityDayBounds(day('2026-09-05'));
    // Zomertijd: 05:00 in Brussel is 03:00 UTC.
    expect(dayStart.toISOString()).toBe('2026-09-05T03:00:00.000Z');
    expect(dayEnd.toISOString()).toBe('2026-09-06T03:00:00.000Z');
  });

  it('volgt de winteruurwissel mee', () => {
    // In de winter is 05:00 in Brussel 04:00 UTC. Rekenden we met een vaste
    // offset, dan knipte de dag er een uur naast en veegde het herschrijven van
    // één dag een uur van de buurdag weg.
    const { dayStart } = availabilityDayBounds(day('2026-12-05'));
    expect(dayStart.toISOString()).toBe('2026-12-05T04:00:00.000Z');
  });

  it('duurt vierentwintig uur op een gewone dag', () => {
    const { dayStart, dayEnd } = availabilityDayBounds(day('2026-09-05'));
    expect(dayEnd.getTime() - dayStart.getTime()).toBe(24 * 60 * 60 * 1000);
  });
});

describe('clockHourOfCell', () => {
  it('legt vakje 0 op 05:00 en vakje 23 op 04:00', () => {
    expect(clockHourOfCell(0)).toBe(DAG_START_UUR);
    expect(clockHourOfCell(23)).toBe(4);
  });

  it('legt zaterdagnacht 02:00 op vakje 21 van zaterdag', () => {
    // Het geval uit de feedback. Vroeger was dat vakje 2 van zóndag.
    expect(clockHourOfCell(21)).toBe(2);
  });
});

describe('een dag herschrijven met de verschoven dagrand', () => {
  const { dayStart, dayEnd } = availabilityDayBounds(new Date('2026-09-05T00:00Z'));

  it('houdt de nacht van zaterdag binnen zaterdag', () => {
    // Zaterdag 22:00 tot zondag 02:00 ligt volledig binnen de zaterdagdag, dus
    // er blijft niets van over buiten die dag en het herschrijven van zaterdag
    // vervangt het in zijn geheel. Met een dagrand op middernacht waren dit twee
    // stukken op twee dagen.
    const out = clipOutsideDay(ja('2026-09-05T20:00Z', '2026-09-06T00:00Z'), dayStart, dayEnd);
    expect(out).toEqual([]);
  });

  it('knipt nog altijd wat echt op de dag erna ligt', () => {
    // Tot zondagochtend 08:00 is voorbij de dagrand van 05:00; dat stuk hoort
    // bij zondag en mag niet verdwijnen wanneer je zaterdag herschrijft.
    const out = clipOutsideDay(ja('2026-09-05T20:00Z', '2026-09-06T06:00Z'), dayStart, dayEnd);
    expect(out).toHaveLength(1);
    expect(out[0].startAt.toISOString()).toBe(dayEnd.toISOString());
  });

  it('zet vakje 21 op zaterdag om naar zondagnacht 02:00', () => {
    const out = hoursToRanges([{ hour: 21, kind: 'JA' }], dayStart);
    expect(out).toHaveLength(1);
    expect(out[0].startAt.toISOString()).toBe('2026-09-06T00:00:00.000Z');
    expect(out[0].endAt.toISOString()).toBe('2026-09-06T01:00:00.000Z');
  });

  it('maakt van 22:00 tot 02:00 één venster in plaats van twee', () => {
    // Dit is wat één veeg over de vakjes 17 tot en met 20 oplevert. Zonder de
    // verschoven dagrand waren dit twee vensters op twee dagen, en wie het
    // tweede vergat, stond in de planning als niet-beschikbaar op precies het
    // uur waarop er gereden wordt.
    const out = hoursToRanges(
      [17, 18, 19, 20].map((hour) => ({ hour, kind: 'JA' as const })),
      dayStart
    );
    expect(out).toHaveLength(1);
    expect(out[0].startAt.toISOString()).toBe('2026-09-05T20:00:00.000Z');
    expect(out[0].endAt.toISOString()).toBe('2026-09-06T00:00:00.000Z');
  });

  it('kleurt dat venster ook weer op zaterdag en niet op zondag', () => {
    const cells = cellsForDay(
      [{ startAt: at('2026-09-05T20:00Z'), endAt: at('2026-09-06T00:00Z'), kind: 'JA' }],
      dayStart,
      dayEnd
    );
    expect([...cells.keys()].sort((a, b) => a - b)).toEqual([17, 18, 19, 20]);
    const sunday = availabilityDayBounds(new Date('2026-09-06T00:00Z'));
    expect(cellsForDay(
      [{ startAt: at('2026-09-05T20:00Z'), endAt: at('2026-09-06T00:00Z'), kind: 'JA' }],
      sunday.dayStart,
      sunday.dayEnd
    ).size).toBe(0);
  });
});

describe('mergeRanges met nota', () => {
  it('houdt de nota wanneer twee vensters samensmelten', () => {
    const out = mergeRanges([
      { ...ja('2026-09-02T09:00Z', '2026-09-02T12:00Z'), note: 'enkel met de auto' },
      ja('2026-09-02T12:00Z', '2026-09-02T14:00Z'),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].note).toBe('enkel met de auto');
  });
});

describe('repaintDay: een dag opnieuw intekenen houdt de nota', () => {
  // Vrijdag 4 en zaterdag 5 december 2026, in de winter (UTC+1). Een intekendag
  // loopt van 05:00 tot 05:00, dus zaterdag begint om 04:00Z.
  const saturday = availabilityDayBounds(new Date('2026-12-05T00:00Z'));
  const friday = availabilityDayBounds(new Date('2026-12-04T00:00Z'));
  const note = 'enkel met de auto';
  // Vrijdag 18:00 tot zaterdag 08:00 Belgische tijd.
  const window = { ...ja('2026-12-04T17:00Z', '2026-12-05T07:00Z'), note };

  it('het stuk op vrijdag en het stuk op zaterdag houden allebei de nota', () => {
    // Zaterdag opnieuw: 05:00-06:00 weg, 06:00-08:00 blijft, 15:00-16:00 erbij.
    const out = repaintDay(
      [window],
      [1, 2, 10].map((hour) => ({ hour, kind: 'JA' as const })),
      saturday.dayStart,
      saturday.dayEnd
    );
    expect(out.map((range) => [range.startAt.toISOString(), range.endAt.toISOString(), range.note ?? null])).toEqual([
      ['2026-12-04T17:00:00.000Z', '2026-12-05T04:00:00.000Z', note],
      ['2026-12-05T05:00:00.000Z', '2026-12-05T07:00:00.000Z', note],
      // Een nieuw uur dat geen oud venster raakt, krijgt geen nota.
      ['2026-12-05T14:00:00.000Z', '2026-12-05T15:00:00.000Z', null],
    ]);
  });

  it('dezelfde uren opnieuw opslaan geeft hetzelfde venster met dezelfde nota', () => {
    // Vrijdag 18:00 tot zaterdag 02:00 ligt volledig op de vrijdagdag; het
    // raster stuurt de vakjes 13 tot en met 20 terug en daar hoort de nota bij.
    const night = { ...ja('2026-12-04T17:00Z', '2026-12-05T01:00Z'), note };
    const out = repaintDay(
      [night],
      [13, 14, 15, 16, 17, 18, 19, 20].map((hour) => ({ hour, kind: 'JA' as const })),
      friday.dayStart,
      friday.dayEnd
    );
    expect(out).toEqual([night]);
  });

  it('een uur van soort veranderen houdt de nota ook', () => {
    const night = { ...ja('2026-12-04T17:00Z', '2026-12-04T19:00Z'), note };
    const out = repaintDay(
      [night],
      [
        { hour: 13, kind: 'JA' as const },
        { hour: 14, kind: 'LIEVER_NIET' as const },
      ],
      friday.dayStart,
      friday.dayEnd
    );
    expect(out.map((range) => [range.kind, range.note])).toEqual([
      ['JA', note],
      ['LIEVER_NIET', note],
    ]);
  });
});

describe('availabilityWeekBounds', () => {
  it('loopt van maandag 05:00 tot maandag 05:00, ook over het winteruur heen', () => {
    // Week 43 van 2026: op zondag 25 oktober gaat de klok een uur terug. De
    // grens blijft 05:00 op de klok, dus in UTC schuift ze een uur op.
    const { weekStart, weekEnd } = availabilityWeekBounds(new Date('2026-10-19T00:00:00Z'));
    expect(weekStart.toISOString()).toBe('2026-10-19T03:00:00.000Z');
    expect(weekEnd.toISOString()).toBe('2026-10-26T04:00:00.000Z');
  });
});

describe('shiftWeeks', () => {
  it('houdt het uur op de klok over een zomeruurwissel heen', () => {
    // Dinsdag 20 oktober 18:00 (zomertijd) wordt dinsdag 27 oktober 18:00
    // (wintertijd), en niet 17:00: zeven keer 24 uur verder is een uur te vroeg.
    expect(shiftWeeks(new Date('2026-10-20T16:00:00Z'), 1).toISOString()).toBe(
      '2026-10-27T17:00:00.000Z'
    );
  });

  it('is gewoon zeven dagen verder wanneer er geen wissel tussen ligt', () => {
    expect(shiftWeeks(new Date('2026-09-08T16:00:00Z'), 1).toISOString()).toBe(
      '2026-09-15T16:00:00.000Z'
    );
  });
});

describe('replaceRange', () => {
  it('zet een samengevoegd venster terug zoals het stond', () => {
    // Een venster van 10 tot 12 werd tot 14 gerekt en smolt samen met dat van
    // 14 tot 16. Ongedaan maken zet 10 tot 14 terug zoals het was; het stuk van
    // 14 tot 16 ligt buiten dat bereik en blijft staan.
    const out = replaceRange(
      [ja('2026-09-02T10:00Z', '2026-09-02T16:00Z')],
      [ja('2026-09-02T10:00Z', '2026-09-02T12:00Z')],
      at('2026-09-02T10:00Z'),
      at('2026-09-02T14:00Z')
    );
    expect(out.map((range) => [range.startAt.toISOString(), range.endAt.toISOString()])).toEqual([
      ['2026-09-02T10:00:00.000Z', '2026-09-02T12:00:00.000Z'],
      ['2026-09-02T14:00:00.000Z', '2026-09-02T16:00:00.000Z'],
    ]);
  });

  it('brengt een andere soort terug die plaats had gemaakt', () => {
    const out = replaceRange(
      [ja('2026-09-02T10:00Z', '2026-09-02T14:00Z')],
      [
        ja('2026-09-02T10:00Z', '2026-09-02T12:00Z'),
        {
          startAt: at('2026-09-02T12:00Z'),
          endAt: at('2026-09-02T14:00Z'),
          kind: 'NOOD',
          note: 'na de les',
        },
      ],
      at('2026-09-02T10:00Z'),
      at('2026-09-02T14:00Z')
    );
    expect(out).toHaveLength(2);
    expect(out[1]).toMatchObject({ kind: 'NOOD', note: 'na de les' });
  });

  it('knipt wat het neerlegt op het bereik', () => {
    // Een venster van vorige week dat over de weekgrens liep, mag bij het
    // overnemen niet in de week erna uitkomen.
    const out = replaceRange(
      [],
      [ja('2026-09-06T20:00Z', '2026-09-07T08:00Z')],
      at('2026-08-31T03:00Z'),
      at('2026-09-07T03:00Z')
    );
    expect(out).toHaveLength(1);
    expect(out[0].endAt.toISOString()).toBe('2026-09-07T03:00:00.000Z');
  });
});
