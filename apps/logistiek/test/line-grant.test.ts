import { describe, expect, it } from 'vitest';
import {
  carryMemberEdit,
  carryLineDecisions,
  lineGrant,
  lineGrantText,
  requestedOf,
  reservationGrant,
  type GrantLine,
} from '@/lib/line-grant';

describe('carryLineDecisions (B1)', () => {
  const before = [
    { itemId: 'tap', quantity: 1, requestedQuantity: null, lineStatus: 'REJECTED' as const, adminNote: 'Op.' },
    { itemId: 'tafel', quantity: 8, requestedQuantity: 12, lineStatus: 'APPROVED' as const, adminNote: 'Staat klaar.' },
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
      { itemId: 'tap', quantity: 1, lineStatus: 'REJECTED', adminNote: 'Op.', requestedQuantity: 1 },
      // Wat het lid vroeg (12), blijft staan, ook al zette het team er nu 3.
      { itemId: 'tafel', quantity: 3, lineStatus: 'APPROVED', adminNote: 'Staat klaar.', requestedQuantity: 12 },
    ]);
  });

  it('een nieuw item is toegekend op een goedgekeurde aanvraag, en aangevraagd op een open', () => {
    expect(carryLineDecisions(before, [{ itemId: 'box', quantity: 2 }], true)[0]).toMatchObject({
      lineStatus: 'APPROVED',
      adminNote: null,
      requestedQuantity: 2,
    });
    expect(carryLineDecisions(before, [{ itemId: 'box', quantity: 2 }], false)[0]).toMatchObject({
      lineStatus: 'REQUESTED',
      adminNote: null,
    });
  });
});

describe('volledig, deels of niet toegekend (M5)', () => {
  const line = (lineStatus: GrantLine['lineStatus'], quantity: number, requestedQuantity: number | null): GrantLine => ({
    lineStatus,
    quantity,
    requestedQuantity,
  });

  it('een lijn van voor M5 (NULL) telt als gevraagd = toegekend', () => {
    expect(requestedOf({ quantity: 5, requestedQuantity: null })).toBe(5);
    expect(lineGrant(line('APPROVED', 5, null))).toBe('full');
    expect(lineGrantText(line('APPROVED', 5, null))).toBeNull();
  });

  it('per lijn: open, volledig, deels, niet', () => {
    expect(lineGrant(line('REQUESTED', 8, 12))).toBe('open');
    expect(lineGrant(line('APPROVED', 12, 12))).toBe('full');
    expect(lineGrant(line('APPROVED', 14, 12))).toBe('full');
    expect(lineGrant(line('APPROVED', 8, 12))).toBe('partial');
    expect(lineGrant(line('REJECTED', 12, 12))).toBe('none');
  });

  it('de tekst zegt altijd het woord en de aantallen, nooit enkel een kleur', () => {
    expect(lineGrantText(line('APPROVED', 8, 12))).toBe('deels: 8 van 12');
    expect(lineGrantText(line('APPROVED', 8, 12), 'en')).toBe('partly: 8 of 12');
    expect(lineGrantText(line('REQUESTED', 8, 12))).toBe('8 van 12 gevraagd');
    expect(lineGrantText(line('REQUESTED', 12, 12))).toBeNull();
    expect(lineGrantText(line('APPROVED', 14, 12))).toBe('toegekend: 14, 12 gevraagd');
    expect(lineGrantText(line('REJECTED', 3, 3))).toBe('niet toegekend');
  });

  it('de aanvraag als geheel', () => {
    expect(reservationGrant([])).toBeNull();
    expect(reservationGrant([line('APPROVED', 2, 2), line('REQUESTED', 1, 1)])).toBeNull();
    expect(reservationGrant([line('APPROVED', 2, 2), line('APPROVED', 3, null)])).toBe('full');
    expect(reservationGrant([line('APPROVED', 2, 2), line('APPROVED', 1, 3)])).toBe('partial');
    expect(reservationGrant([line('APPROVED', 2, 2), line('REJECTED', 1, 1)])).toBe('partial');
    expect(reservationGrant([line('REJECTED', 2, 2), line('REJECTED', 1, 1)])).toBe('none');
  });
});

describe('carryMemberEdit', () => {
  const before = [
    { itemId: 'tafel', quantity: 8, requestedQuantity: 12, lineStatus: 'REQUESTED' as const, adminNote: null },
    { itemId: 'tap', quantity: 1, requestedQuantity: 1, lineStatus: 'REJECTED' as const, adminNote: 'Op.' },
    { itemId: 'boxen', quantity: 2, requestedQuantity: null, lineStatus: 'APPROVED' as const, adminNote: null },
  ];

  it('een ongewijzigde lijn houdt wat het team toekende, ook een afwijzing met haar reden', () => {
    const after = carryMemberEdit(before, [
      { itemId: 'tafel', quantity: 12 },
      { itemId: 'tap', quantity: 1 },
      { itemId: 'boxen', quantity: 2 },
    ]);
    expect(after).toEqual([
      { itemId: 'tafel', quantity: 8, requestedQuantity: 12, lineStatus: 'REQUESTED', adminNote: null },
      { itemId: 'tap', quantity: 1, requestedQuantity: 1, lineStatus: 'REJECTED', adminNote: 'Op.' },
      { itemId: 'boxen', quantity: 2, requestedQuantity: 2, lineStatus: 'APPROVED', adminNote: null },
    ]);
  });

  it('een ander aantal of een nieuw item is een nieuwe vraag', () => {
    const after = carryMemberEdit(before, [
      { itemId: 'tafel', quantity: 10 },
      { itemId: 'stoel', quantity: 4 },
    ]);
    expect(after).toEqual([
      { itemId: 'tafel', quantity: 10, requestedQuantity: 10, lineStatus: 'REQUESTED', adminNote: null },
      { itemId: 'stoel', quantity: 4, requestedQuantity: 4, lineStatus: 'REQUESTED', adminNote: null },
    ]);
  });
});
