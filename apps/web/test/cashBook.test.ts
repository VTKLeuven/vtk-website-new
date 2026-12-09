import { describe, expect, it } from 'vitest';
import { CASH_BOOK_KINDS, cashBookTotals, cashEffectCents, isCashBookKind, needsInvoice } from '@/lib/kassas/cashBook';

describe('kasboek van Beheer', () => {
  it('telt een afhaling bij het cash en haalt een storting en een aankoop eraf', () => {
    expect(cashEffectCents({ kind: 'WITHDRAWAL', amountCents: 50_000 })).toBe(50_000);
    expect(cashEffectCents({ kind: 'DEPOSIT', amountCents: 20_000 })).toBe(-20_000);
    expect(cashEffectCents({ kind: 'PURCHASE', amountCents: 1_250 })).toBe(-1_250);
  });

  it('telt een ontvangst bij het cash', () => {
    expect(cashEffectCents({ kind: 'RECEIPT', amountCents: 3_480 })).toBe(3_480);
  });

  it('maakt de totalen per soort en het netto', () => {
    expect(
      cashBookTotals([
        { kind: 'WITHDRAWAL', amountCents: 50_000 },
        { kind: 'DEPOSIT', amountCents: 20_000 },
        { kind: 'PURCHASE', amountCents: 1_250 },
        { kind: 'PURCHASE', amountCents: 750 },
        { kind: 'RECEIPT', amountCents: 1_500 },
      ]),
    ).toEqual({ WITHDRAWAL: 50_000, DEPOSIT: 20_000, PURCHASE: 2_000, RECEIPT: 1_500, REGISTERS: 0, netCents: 29_500 });
  });

  it('vraagt een factuur bij een aankoop en een bewijs bij een ontvangst', () => {
    expect(needsInvoice('PURCHASE')).toBe(true);
    expect(needsInvoice('RECEIPT')).toBe(true);
    expect(needsInvoice('DEPOSIT')).toBe(false);
    expect(needsInvoice('WITHDRAWAL')).toBe(false);
  });

  it('kent enkel de vier soorten', () => {
    for (const kind of CASH_BOOK_KINDS) expect(isCashBookKind(kind)).toBe(true);
    expect(CASH_BOOK_KINDS).toHaveLength(4);
    expect(isCashBookKind('RECEIPT')).toBe(true);
    expect(isCashBookKind('COUNT')).toBe(false);
  });
});
