import { describe, expect, it } from 'vitest';
import { carryLineDecisions } from '@/lib/line-grant';

describe('carryLineDecisions (B1)', () => {
  const before = [
    { itemId: 'tap', lineStatus: 'REJECTED' as const, adminNote: 'Op.' },
    { itemId: 'tafel', lineStatus: 'APPROVED' as const, adminNote: 'Staat klaar.' },
  ];

  it('houdt de beslissing en de nota per item, ook als het aantal verandert', () => {
    const after = carryLineDecisions(
      before,
      [
        { itemId: 'tap', quantity: 1 },
        { itemId: 'tafel', quantity: 3 },
      ],
      true
    );
    expect(after).toEqual([
      { itemId: 'tap', quantity: 1, lineStatus: 'REJECTED', adminNote: 'Op.' },
      { itemId: 'tafel', quantity: 3, lineStatus: 'APPROVED', adminNote: 'Staat klaar.' },
    ]);
  });

  it('een nieuw item is toegekend op een goedgekeurde aanvraag, en aangevraagd op een open', () => {
    expect(carryLineDecisions(before, [{ itemId: 'box' }], true)[0]).toMatchObject({ lineStatus: 'APPROVED', adminNote: null });
    expect(carryLineDecisions(before, [{ itemId: 'box' }], false)[0]).toMatchObject({ lineStatus: 'REQUESTED', adminNote: null });
  });
});
