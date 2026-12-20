import { describe, expect, it } from 'vitest';
import {
  DEPOT_LEAD_DAYS,
  depotDaysAhead,
  depotQuantityProblem,
  depotShortNotice,
  depotToOrderGroups,
  depotToOrderText,
  isDepotToOrder,
  planDepotMemberEdit,
  type DepotOrderLine,
  type ExistingDepotLine,
} from '../lib/depot';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('depot: drie weken op voorhand (D14)', () => {
  it('telt hele dagen op de Brusselse kalender', () => {
    expect(depotDaysAhead(day('2027-01-21'), new Date('2026-12-31T10:00:00Z'))).toBe(21);
  });

  it('een aanvraag om 23:30 Brusselse tijd telt nog voor die dag', () => {
    // 30 januari 23:30 in Brussel is 22:30 UTC: nog de 30ste.
    expect(depotDaysAhead(day('2027-02-20'), new Date('2027-01-30T22:30:00Z'))).toBe(21);
    // Een half uur later (00:30 in Brussel) is het de 31ste.
    expect(depotDaysAhead(day('2027-02-20'), new Date('2027-01-30T23:30:00Z'))).toBe(20);
  });

  it('volgt de zomertijd: 23:30 in juli is 21:30 UTC', () => {
    expect(depotDaysAhead(day('2027-07-31'), new Date('2027-07-10T21:30:00Z'))).toBe(21);
    expect(depotDaysAhead(day('2027-07-31'), new Date('2027-07-10T22:30:00Z'))).toBe(20);
  });

  it('kort dag onder 21 dagen, niet op precies 21', () => {
    const requested = new Date('2027-03-01T09:00:00Z');
    expect(DEPOT_LEAD_DAYS).toBe(21);
    expect(depotShortNotice(day('2027-03-22'), requested)).toBe(false);
    expect(depotShortNotice(day('2027-03-21'), requested)).toBe(true);
    expect(depotShortNotice(day('2027-03-02'), requested)).toBe(true);
  });
});

describe('depot: aantallen', () => {
  it('minstens één, een geheel getal', () => {
    expect(depotQuantityProblem(0, null)).toBe('MIN');
    expect(depotQuantityProblem(-2, 5)).toBe('MIN');
    expect(depotQuantityProblem(1.5, null)).toBe('MIN');
    expect(depotQuantityProblem(1, null)).toBeNull();
  });

  it('niet meer dan de provincie per klant uitleent', () => {
    expect(depotQuantityProblem(4, 4)).toBeNull();
    expect(depotQuantityProblem(5, 4)).toBe('MAX');
  });

  it('geen of nul als maximum is geen grens', () => {
    expect(depotQuantityProblem(500, null)).toBeNull();
    expect(depotQuantityProblem(500, 0)).toBeNull();
  });
});

function line(
  overrides: Partial<Omit<DepotOrderLine, 'reservation'>> & { reservation?: Partial<DepotOrderLine['reservation']> }
): DepotOrderLine {
  const { reservation, ...rest } = overrides;
  return {
    id: 'l',
    reservationId: 'r',
    itemName: 'Tent',
    rentMagicId: '100',
    quantity: 1,
    warehouse: 'Leuven',
    lineStatus: 'APPROVED',
    orderedAt: null,
    ...rest,
    reservation: {
      status: 'APPROVED',
      eventName: 'Galabal',
      requester: 'Cultuur',
      pickupDate: day('2027-03-10'),
      returnDate: day('2027-03-12'),
      ...reservation,
    },
  };
}

describe('depot: te bestellen bij de provincie', () => {
  it('enkel toegekend, niet besteld, op een goedgekeurde aanvraag', () => {
    expect(isDepotToOrder(line({}))).toBe(true);
    expect(isDepotToOrder(line({ lineStatus: 'REQUESTED' }))).toBe(false);
    expect(isDepotToOrder(line({ lineStatus: 'REJECTED' }))).toBe(false);
    expect(isDepotToOrder(line({ orderedAt: new Date() }))).toBe(false);
    expect(isDepotToOrder(line({ reservation: { status: 'REQUESTED' } }))).toBe(false);
    expect(isDepotToOrder(line({ reservation: { status: 'PICKED_UP' } }))).toBe(false);
  });

  it('per balie in de volgorde van de provincie, zonder balie achteraan', () => {
    const groups = depotToOrderGroups([
      line({ id: 'a', warehouse: null }),
      line({ id: 'b', warehouse: 'Asse' }),
      line({ id: 'c', warehouse: 'Leuven' }),
      line({ id: 'd', warehouse: 'Bekkevoort' }),
      line({ id: 'e', warehouse: 'Leuven', orderedAt: new Date() }),
    ]);
    expect(groups.map((g) => g.warehouse)).toEqual(['Leuven', 'Bekkevoort', 'Asse', null]);
    expect(groups[0].lines.map((l) => l.id)).toEqual(['c']);
  });

  it('binnen een balie de vroegste afhaling eerst, dan op naam', () => {
    const groups = depotToOrderGroups([
      line({ id: 'late', itemName: 'Aanhangwagen', reservation: { pickupDate: day('2027-04-01') } }),
      line({ id: 'zz', itemName: 'Zeil' }),
      line({ id: 'aa', itemName: 'Afsluithek' }),
    ]);
    expect(groups[0].lines.map((l) => l.id)).toEqual(['aa', 'zz', 'late']);
  });

  it('als platte tekst, per balie een kop', () => {
    const text = depotToOrderText(
      depotToOrderGroups([
        line({ quantity: 2, itemName: 'Partytent 3x3', rentMagicId: '4711' }),
        line({ id: 'x', warehouse: null, itemName: 'Podium' }),
      ])
    );
    expect(text).toBe(
      [
        'Balie Leuven',
        '- 2x Partytent 3x3 (nr. 4711), 10/3/2027 tot 12/3/2027, Cultuur: Galabal',
        '',
        'Nog geen balie gekozen',
        '- 1x Podium (nr. 100), 10/3/2027 tot 12/3/2027, Cultuur: Galabal',
      ].join('\n')
    );
  });
});

describe('depot: een bewerking door het lid (D15)', () => {
  const line = (over: Partial<ExistingDepotLine> & Pick<ExistingDepotLine, 'id' | 'provincieItemId'>): ExistingDepotLine => ({
    itemName: over.provincieItemId,
    quantity: 2,
    requestedQuantity: null,
    lineStatus: 'REQUESTED',
    adminNote: null,
    warehouse: null,
    orderedAt: null,
    ...over,
  });
  const want = (provincieItemId: string, quantity: number) => ({
    provincieItemId,
    itemName: provincieItemId,
    rentMagicId: provincieItemId,
    quantity,
    requestedQuantity: quantity,
    note: null,
  });

  it('een ongewijzigd aantal houdt de beslissing, de nota en de balie van het team', () => {
    const plan = planDepotMemberEdit(
      [
        line({
          id: 'l1',
          provincieItemId: 'tent',
          quantity: 1,
          requestedQuantity: 2,
          lineStatus: 'APPROVED',
          adminNote: 'nog maar 1',
          warehouse: 'Leuven',
        }),
      ],
      [want('tent', 2)],
      new Set()
    );
    expect(plan).toMatchObject({ ok: true, keepIds: [], removeIds: ['l1'] });
    if (!plan.ok) return;
    expect(plan.creates).toEqual([
      expect.objectContaining({
        provincieItemId: 'tent',
        quantity: 1,
        requestedQuantity: 2,
        lineStatus: 'APPROVED',
        adminNote: 'nog maar 1',
        warehouse: 'Leuven',
      }),
    ]);
    expect(plan.creates[0]).not.toHaveProperty('itemId');
  });

  it('een ander aantal is weer aangevraagd, de balie blijft', () => {
    const plan = planDepotMemberEdit(
      [line({ id: 'l1', provincieItemId: 'tent', lineStatus: 'APPROVED', adminNote: 'ok', warehouse: 'Leuven' })],
      [want('tent', 3)],
      new Set()
    );
    if (!plan.ok) throw new Error('verwacht ok');
    expect(plan.creates[0]).toMatchObject({ quantity: 3, lineStatus: 'REQUESTED', adminNote: null, warehouse: 'Leuven' });
  });

  it('wat besteld is, blijft staan, ook als het lid het weghaalde', () => {
    const plan = planDepotMemberEdit(
      [
        line({ id: 'besteld', provincieItemId: 'tent', orderedAt: new Date('2026-12-01T10:00:00Z') }),
        line({ id: 'open', provincieItemId: 'podium' }),
      ],
      [],
      new Set()
    );
    expect(plan).toEqual({ ok: true, keepIds: ['besteld'], removeIds: ['open'], creates: [] });
  });

  it('weigert een wijziging aan een artikel dat intussen besteld werd', () => {
    const plan = planDepotMemberEdit(
      [line({ id: 'l1', provincieItemId: 'tent', itemName: 'Tent 3x3', orderedAt: new Date() })],
      [want('tent', 1)],
      new Set()
    );
    expect(plan).toEqual({ ok: false, itemName: 'Tent 3x3' });
  });

  it('een artikel dat bij het begin al besteld was, telt als besteld', () => {
    const plan = planDepotMemberEdit([line({ id: 'l1', provincieItemId: 'tent' })], [], new Set(['tent']));
    expect(plan).toEqual({ ok: true, keepIds: ['l1'], removeIds: [], creates: [] });
  });
});
