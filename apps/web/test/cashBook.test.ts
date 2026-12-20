import { describe, expect, it } from 'vitest';
import {
  bookedIsAutomatic,
  CASH_BOOK_KINDS,
  cashBookTotals,
  cashEffectCents,
  invoiceFileName,
  isCashBookKind,
  needsAccountingCode,
  needsInvoice,
  pieceNumberStep,
  shownCashRegisterStatus,
} from '@/lib/kassas/cashBook';
import { CASH_REGISTER_STATUSES, type CashRegisterStatus } from '@/lib/kassas/kassa';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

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

describe('de boekhoudcode in het kasboek (WEBSITE-102)', () => {
  it('vraagt een code bij een aankoop en een ontvangst, en niet bij een afhaling of storting', () => {
    expect(needsAccountingCode('PURCHASE')).toBe(true);
    expect(needsAccountingCode('RECEIPT')).toBe(true);
    expect(needsAccountingCode('DEPOSIT')).toBe(false);
    expect(needsAccountingCode('WITHDRAWAL')).toBe(false);
  });
});

describe('het stuknummer enkel met een upload (WEBSITE-101)', () => {
  const step = (hasUpload: boolean, bookYear: number, before: { bookYear: number; pieceNumber: number | null } | null) =>
    pieceNumberStep({ hasUpload, bookYear, before });

  it('geeft een nieuwe regel met een factuur of bewijs het volgende nummer, en een zonder geen', () => {
    expect(step(true, 2026, null)).toBe('claim');
    expect(step(false, 2026, null)).toBe('none');
  });

  it('houdt het nummer bij een aanpassing in hetzelfde boekjaar', () => {
    expect(step(true, 2026, { bookYear: 2026, pieceNumber: 12 })).toBe('keep');
  });

  it('laat een aankoop die een storting wordt haar nummer houden: een nummer verdwijnt nooit', () => {
    expect(step(false, 2026, { bookYear: 2026, pieceNumber: 12 })).toBe('keep');
  });

  it('geeft een storting die haar eerste upload krijgt op dat moment het volgende nummer', () => {
    expect(step(true, 2026, { bookYear: 2026, pieceNumber: null })).toBe('claim');
  });

  it('geeft een regel met een upload die van boekjaar verandert een nieuw nummer, en een zonder geen', () => {
    expect(step(true, 2027, { bookYear: 2026, pieceNumber: 12 })).toBe('claim');
    expect(step(false, 2027, { bookYear: 2026, pieceNumber: null })).toBe('none');
  });

  it('laat een storting zonder upload zonder nummer', () => {
    expect(step(false, 2026, { bookYear: 2026, pieceNumber: null })).toBe('none');
  });
});

describe('de naam van een gedownloade factuur of bewijs', () => {
  const name = (extra: Partial<Parameters<typeof invoiceFileName>[0]> = {}) =>
    invoiceFileName({
      pieceNumber: 12,
      date: day('2026-11-03'),
      description: 'Leeggoed winkel',
      invoiceName: 'scan.pdf',
      invoiceMime: 'application/pdf',
      ...extra,
    });

  it('zet het STUK met nullen vooraan, dan de dag en de omschrijving', () => {
    expect(name()).toBe('Stuk 012 - 2026-11-03 - Leeggoed winkel.pdf');
    expect(name({ pieceNumber: 7 })).toBe('Stuk 007 - 2026-11-03 - Leeggoed winkel.pdf');
    expect(name({ pieceNumber: 1234 })).toBe('Stuk 1234 - 2026-11-03 - Leeggoed winkel.pdf');
  });

  it('neemt de extensie van wat bewaard is: een foto is na de upload een JPEG', () => {
    expect(name({ invoiceName: 'IMG_0412.HEIC', invoiceMime: 'image/jpeg' })).toBe('Stuk 012 - 2026-11-03 - Leeggoed winkel.jpg');
    expect(name({ invoiceName: 'bon.PNG', invoiceMime: 'application/octet-stream' })).toBe('Stuk 012 - 2026-11-03 - Leeggoed winkel.png');
    expect(name({ invoiceName: null, invoiceMime: null })).toBe('Stuk 012 - 2026-11-03 - Leeggoed winkel');
  });

  it('haalt tekens weg die geen bestandsnaam mogen zijn', () => {
    expect(name({ description: 'Bekers/rietjes: "feest" ' })).toBe('Stuk 012 - 2026-11-03 - Bekers rietjes feest.pdf');
    expect(name({ description: 'Tot later...' })).toBe('Stuk 012 - 2026-11-03 - Tot later.pdf');
    expect(name({ description: '  ' })).toBe('Stuk 012 - 2026-11-03.pdf');
    expect(name({ description: 'x'.repeat(200) })).toBe(`Stuk 012 - 2026-11-03 - ${'x'.repeat(80)}.pdf`);
  });

  it('laat het STUK weg bij een regel zonder nummer', () => {
    expect(name({ pieceNumber: null })).toBe('2026-11-03 - Leeggoed winkel.pdf');
  });
});

describe('de status Kasboek van een kassa (WEBSITE-102)', () => {
  const start = day('2026-12-01');
  const shown = (
    status: CashRegisterStatus,
    extra: Partial<{ date: Date; counted: boolean; hasCode: boolean }> = {},
    startDate: Date | null = start,
  ) => shownCashRegisterStatus({ status, date: day('2026-12-05'), counted: true, hasCode: true, ...extra }, startDate);

  it('toont Kasboek voor een doorgegeven kassa die geteld is en een code heeft', () => {
    expect(shown('PASSED_ON')).toBe('BOOKED');
  });

  it('blijft op doorgegeven zonder code of zonder telling', () => {
    expect(shown('PASSED_ON', { hasCode: false })).toBe('PASSED_ON');
    expect(shown('PASSED_ON', { counted: false })).toBe('PASSED_ON');
  });

  it('wordt pas Kasboek na doorgegeven, hoe volledig de kassa ook is', () => {
    for (const status of CASH_REGISTER_STATUSES.filter((value) => value !== 'PASSED_ON' && value !== 'BOOKED')) {
      expect(shown(status)).toBe(status);
    }
  });

  it('zet een kassa die met de hand op Kasboek stond zonder code terug op doorgegeven', () => {
    expect(shown('BOOKED', { hasCode: false })).toBe('PASSED_ON');
    expect(shown('BOOKED')).toBe('BOOKED');
  });

  it('laat een kassa van voor de startdag zoals Beheer ze met de hand zette', () => {
    expect(shown('PASSED_ON', { date: day('2026-11-30') })).toBe('PASSED_ON');
    expect(shown('BOOKED', { date: day('2026-11-30'), hasCode: false })).toBe('BOOKED');
    // De startdag zelf hoort er al bij.
    expect(shown('PASSED_ON', { date: start })).toBe('BOOKED');
  });

  it('volgt zonder startdag elke kassa', () => {
    expect(shown('PASSED_ON', { date: day('2020-01-01') }, null)).toBe('BOOKED');
    expect(bookedIsAutomatic({ date: day('2020-01-01') }, null)).toBe(true);
    expect(bookedIsAutomatic({ date: day('2026-11-30') }, start)).toBe(false);
    expect(bookedIsAutomatic({ date: start }, start)).toBe(true);
  });
});
