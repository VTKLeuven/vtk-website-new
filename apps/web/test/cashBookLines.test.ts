import { describe, expect, it } from 'vitest';
import writeXlsxFile from 'write-excel-file/node';
import type { CellObject } from 'write-excel-file/node';
import { readZip } from '@/lib/praesidiumShifts/xlsx';
import {
  balanceBefore,
  cashBookMonths,
  cashBookStart,
  cashBookTotals,
  DEFAULT_CASH_BOOK_CONFIG,
  entryLine,
  ledger,
  parseCashBookConfig,
  parseDay,
  parseFirstPiece,
  parseMonthKey,
  permanentBookValueAt,
  permanentLines,
  registerLine,
  type CashBookEntryInput,
  type CashBookLine,
  type CashBookRegisterInput,
  type CashBookStart,
} from '@/lib/kassas/cashBook';
import {
  CASH_BOOK_SHEET_STYLE,
  cashBookDownloads,
  cashBookFileLabel,
  cashBookWorkbook,
} from '@/lib/kassas/cashBookWorkbook';
import type { PermanentEntry, PermanentEntryKind } from '@/lib/kassas/permanent';
import { bookYearOf } from '@/lib/bookYear';

// Verzonnen gegevens: geen echte activiteiten, bedragen of codes van VTK.

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

let sequence = 0;
const nextId = (prefix: string) => `${prefix}${++sequence}`;

function entry(date: string, kind: CashBookEntryInput['kind'], amountCents: number, extra: Partial<CashBookEntryInput> = {}): CashBookLine {
  return entryLine({
    id: nextId('k'),
    kind,
    date: day(date),
    createdAt: new Date(`${date}T10:00:00.000Z`),
    amountCents,
    description: `${kind} ${date}`,
    note: null,
    pieceNumber: sequence,
    accountingCode: null,
    createdBy: { name: 'Penning' },
    invoiceKey: null,
    ...extra,
  });
}

function register(extra: Partial<CashBookRegisterInput> = {}): CashBookRegisterInput {
  return {
    id: nextId('r'),
    date: day('2026-10-08'),
    createdAt: new Date('2026-09-20T09:00:00.000Z'),
    activity: 'Quiz',
    groupId: 'g-cultuur',
    postLabel: 'Cultuur',
    // € 100 wisselgeld: tien briefjes van € 10.
    startCounts: { '1000': 10 },
    // € 100 wisselgeld terug, plus vijf briefjes van € 20.
    endCounts: { '1000': 10, '2000': 5 },
    accountingCode: { code: '700500', name: 'Activiteiten' },
    ...extra,
  };
}

function permanent(date: string, kind: PermanentEntryKind, cashCents: number, extra: Partial<PermanentEntry> = {}): PermanentEntry {
  return {
    id: nextId('v'),
    kind,
    date: day(date),
    createdAt: new Date(`${date}T12:00:00.000Z`),
    cashCents,
    shiftVouchers: 0,
    elixirVouchers: 0,
    guidoVouchers: 0,
    sandwichVouchers: 0,
    shiftVoucherValueCents: 120,
    elixirVoucherValueCents: 120,
    guidoVoucherValueCents: 100,
    sandwichVoucherValueCents: 260,
    closesRegister: false,
    ...extra,
  };
}

const POST = { groupId: 'g-bar', name: 'Bar', code: { code: '700300', name: 'Bar' } };

describe('een kassa voor een activiteit in het kasboek', () => {
  it('zet het cash erin: eindkassa min startkassa, op de dag van de activiteit, met haar code', () => {
    const line = registerLine(register(), true);
    expect(line).toMatchObject({
      source: 'REGISTER',
      date: day('2026-10-08'),
      piece: null,
      code: { code: '700500', name: 'Activiteiten' },
      description: 'Inkomsten Cultuur Quiz',
      cents: 10_000,
    });
    expect(line?.key).toMatch(/^kassa:/);
    expect(registerLine(register(), false)?.description).toBe('Income Cultuur Quiz');
    // Staat de post al in de naam, dan niet nog eens.
    expect(registerLine(register({ activity: 'Cultuur filmavond' }), true)?.description).toBe('Inkomsten Cultuur filmavond');
  });

  it('wacht tot de kassa geteld is: een niet getelde kassa is geen lege kassa', () => {
    expect(registerLine(register({ endCounts: null }), true)).toBeNull();
    expect(registerLine(register({ endCounts: undefined }), true)).toBeNull();
  });

  it('zet een verlies erin als uitgave en een kassa zonder verschil niet', () => {
    expect(registerLine(register({ endCounts: { '1000': 9, '500': 1 } }), true)?.cents).toBe(-500);
    expect(registerLine(register({ endCounts: { '1000': 10 } }), true)).toBeNull();
  });

  it('telt enkel munten en briefjes die bestaan', () => {
    expect(registerLine(register({ endCounts: { '1000': 10, '2000': 5, '300': 4, '5000': 'veel' } }), true)?.cents).toBe(10_000);
  });
});

describe('een vaste kassa in het kasboek', () => {
  const entries = [
    // Beheer geeft € 100 wisselgeld mee: geen regel, het geld blijft van VTK.
    permanent('2026-09-01', 'HANDED_OUT', 10_000),
    permanent('2026-09-30', 'COUNT', 25_000),
    // De post brengt € 200 binnen bij Beheer: ook geen regel.
    permanent('2026-10-15', 'RETURNED', 20_000),
    permanent('2026-10-31', 'COUNT', 12_000),
    // Een telling zonder winst of verlies.
    permanent('2026-11-30', 'COUNT', 12_000),
    permanent('2026-12-15', 'RETURNED', 15_000, { closesRegister: true }),
  ];

  it('zet bij elke telling de winst sinds de vorige erin, ook als het geld bij de post blijft', () => {
    const lines = permanentLines(entries, POST, true);
    expect(lines.map((line) => [line.date.toISOString().slice(0, 10), line.cents])).toEqual([
      ['2026-09-30', 15_000],
      ['2026-10-31', 7_000],
      ['2026-12-15', 3_000],
    ]);
    expect(lines.every((line) => line.source === 'PERMANENT' && line.groupId === 'g-bar')).toBe(true);
    expect(lines.every((line) => line.code?.code === '700300' && line.piece === null)).toBe(true);
  });

  it('zegt sinds wanneer en wanneer de volledige kassa terugkwam', () => {
    const [first, second, last] = permanentLines(entries, POST, true);
    expect(first.description).toBe('Inkomsten Bar');
    expect(second.description).toBe('Inkomsten Bar sinds 30/09');
    expect(last.description).toBe('Inkomsten Bar sinds 30/11, volledige kassa terug');
  });

  it('volgt de volgorde van de tellingen, niet die van de lijst', () => {
    const shuffled = [...entries].reverse();
    expect(permanentLines(shuffled, POST, true).map((line) => line.cents)).toEqual([15_000, 7_000, 3_000]);
  });

  it('heeft geen regels zonder telling', () => {
    expect(permanentLines([permanent('2026-09-01', 'HANDED_OUT', 10_000)], POST, true)).toEqual([]);
  });
});

describe('een vaste kassa op de startdag', () => {
  const entries = [
    permanent('2026-09-30', 'COUNT', 25_000),
    permanent('2026-10-05', 'HANDED_OUT', 10_000),
    permanent('2026-10-10', 'RETURNED', 3_000),
    permanent('2026-10-15', 'COUNT', 40_000),
  ];

  it('telt vanaf de laatste telling voor de dag, met wat er sindsdien meeging en terugkwam', () => {
    expect(permanentBookValueAt(entries, day('2026-09-30'))).toBe(0);
    expect(permanentBookValueAt(entries, day('2026-10-01'))).toBe(25_000);
    expect(permanentBookValueAt(entries, day('2026-10-12'))).toBe(32_000);
    // Een telling op de startdag zelf telt niet mee: die komt als regel in het kasboek.
    expect(permanentBookValueAt(entries, day('2026-10-15'))).toBe(32_000);
    expect(permanentBookValueAt(entries, day('2026-10-16'))).toBe(40_000);
  });

  it('staat op nul na de teruggave van de volledige kassa', () => {
    const closed = [...entries, permanent('2026-11-02', 'RETURNED', 40_000, { closesRegister: true })];
    expect(permanentBookValueAt(closed, day('2026-11-03'))).toBe(0);
  });

  it('komt met de eerste telling na de start uit op het echte cash, zonder winst twee keer te tellen', () => {
    // Op 12/10 zit er in de kluis € 930: € 1.000, min de € 100 meegegeven, plus de € 30 terug.
    const safe = 93_000;
    const start: CashBookStart = { date: day('2026-10-12'), openingCents: safe + permanentBookValueAt(entries, day('2026-10-12')) };
    const lines = permanentLines(entries, POST, true);
    const balanced = ledger(lines, start);
    // De winst sinds 30/09: 400 + 30 terug - 100 meegegeven - 250 = € 80.
    expect(balanced.map((line) => line.cents)).toEqual([8_000]);
    // Na de telling van 15/10: de kluis plus de € 400 in de kassa.
    expect(balanced.at(-1)?.balanceCents).toBe(safe + 40_000);
  });
});

describe('regels op de grens van een maand en een jaar', () => {
  const start: CashBookStart = { date: day('2026-08-01'), openingCents: 0 };
  const lines = [
    entry('2026-07-31', 'WITHDRAWAL', 100),
    entry('2026-08-01', 'WITHDRAWAL', 200),
    entry('2026-10-31', 'WITHDRAWAL', 400),
    entry('2026-11-01', 'WITHDRAWAL', 800),
    entry('2027-07-14', 'WITHDRAWAL', 1_600),
    entry('2027-07-15', 'WITHDRAWAL', 3_200),
    entry('2027-07-31', 'WITHDRAWAL', 6_400),
    entry('2027-08-01', 'WITHDRAWAL', 12_800),
  ];
  const year = cashBookMonths(lines, start, { year: 2026, month: 8 }, { year: 2027, month: 7 });
  const centsIn = (month: number, yearOf: number) =>
    year.find((candidate) => candidate.month === month && candidate.year === yearOf)?.lines.map((line) => line.cents);

  it('telt vanaf de startdag, niet de dag ervoor', () => {
    expect(ledger(lines, start).map((line) => line.cents)[0]).toBe(200);
  });

  it('zet de laatste en de eerste dag van een maand elk in hun eigen maand', () => {
    expect(centsIn(10, 2026)).toEqual([400]);
    expect(centsIn(11, 2026)).toEqual([800]);
  });

  it('loopt een heel jaar van 1 augustus tot 31 juli, ook over 15 juli heen', () => {
    expect(year.map((month) => month.month)).toEqual([8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7]);
    expect(centsIn(8, 2026)).toEqual([200]);
    expect(centsIn(7, 2027)).toEqual([1_600, 3_200, 6_400]);
    expect(year.flatMap((month) => month.lines).some((line) => line.cents === 12_800)).toBe(false);
    expect(year.at(-1)?.closingCents).toBe(200 + 400 + 800 + 1_600 + 3_200 + 6_400);
    expect(cashBookWorkbook(year).map((sheet) => sheet.sheet)).toEqual([
      'Augustus', 'September', 'Oktober', 'November', 'December', 'Januari', 'Februari', 'Maart', 'April', 'Mei', 'Juni', 'Juli',
    ]);
  });

  it('legt de grens van het jaar (scherm en STUK) op 1 augustus, zoals het rekenblad', () => {
    // Heel juli hoort bij het boekjaar van de augustus ervoor, ook na 15 juli.
    expect(bookYearOf(day('2027-07-14'))).toBe(2026);
    expect(bookYearOf(day('2027-07-15'))).toBe(2026);
    expect(bookYearOf(day('2027-07-31'))).toBe(2026);
    expect(bookYearOf(day('2027-08-01'))).toBe(2027);
  });
});

describe('het saldo van het kasboek', () => {
  const start: CashBookStart = { date: day('2026-09-01'), openingCents: 100_000 };
  const before = entry('2026-08-20', 'PURCHASE', 4_000);
  const withdrawal = entry('2026-09-05', 'WITHDRAWAL', 50_000);
  const quiz = registerLine(register({ date: day('2026-09-05'), createdAt: new Date('2026-09-01T08:00:00.000Z') }), true)!;
  const deposit = entry('2026-10-02', 'DEPOSIT', 20_000);
  const lines = [deposit, before, withdrawal, quiz];

  it('telt vanaf de startdag, op datum en op dezelfde dag in de volgorde van ingeven', () => {
    const balanced = ledger(lines, start);
    expect(balanced.map((line) => line.key)).toEqual([quiz.key, withdrawal.key, deposit.key]);
    expect(balanced.map((line) => line.balanceCents)).toEqual([110_000, 160_000, 140_000]);
  });

  it('telt zonder startdag alles, vanaf nul', () => {
    const balanced = ledger(lines, { date: null, openingCents: 0 });
    expect(balanced).toHaveLength(4);
    expect(balanced.at(-1)?.balanceCents).toBe(36_000);
  });

  it('geeft het saldo bij het begin van een dag', () => {
    expect(balanceBefore(lines, start, day('2026-09-01'))).toBe(100_000);
    expect(balanceBefore(lines, start, day('2026-09-05'))).toBe(100_000);
    expect(balanceBefore(lines, start, day('2026-10-01'))).toBe(160_000);
  });

  it('maakt de totalen met de kassa\'s apart', () => {
    expect(cashBookTotals(ledger(lines, start))).toEqual({
      DEPOSIT: 20_000,
      WITHDRAWAL: 50_000,
      PURCHASE: 0,
      RECEIPT: 0,
      REGISTERS: 10_000,
      netCents: 40_000,
    });
  });
});

describe('het kasboek per maand', () => {
  const start: CashBookStart = { date: day('2026-09-01'), openingCents: 100_000 };
  const lines = [
    entry('2026-08-20', 'PURCHASE', 4_000),
    entry('2026-09-05', 'WITHDRAWAL', 50_000, { accountingCode: { code: '550000', name: 'Kas' } }),
    registerLine(register({ date: day('2026-09-20'), accountingCode: { code: '700120 12002', name: 'Subcode' } }), true)!,
    entry('2026-10-02', 'DEPOSIT', 20_000),
  ];

  it('neemt het saldo mee van maand tot maand en slaat maanden voor de start over', () => {
    const months = cashBookMonths(lines, start, { year: 2026, month: 8 }, { year: 2026, month: 11 });
    expect(months.map((month) => [month.month, month.openingCents, month.incomeCents, month.expenseCents, month.closingCents])).toEqual([
      [9, 100_000, 60_000, 0, 160_000],
      [10, 160_000, 0, 20_000, 140_000],
      [11, 140_000, 0, 0, 140_000],
    ]);
    expect(months[0].lines.map((line) => line.balanceCents)).toEqual([150_000, 160_000]);
    expect(months[2].lines).toEqual([]);
  });

  it('houdt de maand van de start, maar enkel vanaf de startdag', () => {
    const months = cashBookMonths(lines, { date: day('2026-09-10'), openingCents: 0 }, { year: 2026, month: 9 }, { year: 2026, month: 9 });
    expect(months).toHaveLength(1);
    expect(months[0].lines).toHaveLength(1);
    expect(months[0].closingCents).toBe(10_000);
  });

  it('heeft niets voor een periode die helemaal voor de start ligt', () => {
    expect(cashBookMonths(lines, start, { year: 2026, month: 7 }, { year: 2026, month: 8 })).toEqual([]);
  });
});

describe('de instellingen van het kasboek', () => {
  it('leest een maand en een dag enkel als ze bestaan', () => {
    expect(parseMonthKey('2026-10')).toEqual({ year: 2026, month: 10 });
    expect(parseMonthKey('2026-13')).toBeNull();
    expect(parseMonthKey('26-10')).toBeNull();
    expect(parseMonthKey(null)).toBeNull();
    expect(parseDay('2026-02-28')).toEqual(day('2026-02-28'));
    expect(parseDay('2026-02-30')).toBeNull();
    expect(parseDay(20260228)).toBeNull();
  });

  it('kent enkel jaren van 2000 tot 2200, zoals een maand in de export', () => {
    expect(parseDay('2000-01-01')).toEqual(day('2000-01-01'));
    expect(parseDay('2200-12-31')).toEqual(day('2200-12-31'));
    expect(parseDay('1999-12-31')).toBeNull();
    expect(parseDay('2201-01-01')).toBeNull();
    expect(parseDay('0000-01-01')).toBeNull();
  });

  it('leest een eerste stuknummer: leeg is niets, de rest een geheel getal van 1 tot 99999', () => {
    expect(parseFirstPiece('')).toBeNull();
    expect(parseFirstPiece('  ')).toBeNull();
    expect(parseFirstPiece(null)).toBeNull();
    expect(parseFirstPiece('38')).toBe(38);
    expect(parseFirstPiece(' 1 ')).toBe(1);
    expect(parseFirstPiece('99999')).toBe(99_999);
    for (const bad of ['0', '-3', '3.5', '3,5', '1e3', 'abc', '100000']) expect(parseFirstPiece(bad)).toBeUndefined();
  });

  it('valt terug op niets ingesteld bij een kapotte waarde', () => {
    expect(parseCashBookConfig(null)).toEqual(DEFAULT_CASH_BOOK_CONFIG);
    expect(
      parseCashBookConfig({ startDate: '2026-02-30', openingCents: -5, permanentCodes: { 'g-bar': 'c1', 'g-cudi': 7 } }),
    ).toEqual({ startDate: null, openingCents: 0, permanentCodes: { 'g-bar': 'c1' } });
    expect(parseCashBookConfig({ startDate: '2026-09-01', openingCents: 12.5 }).openingCents).toBe(0);
    // Een eerste stuknummer is een eenmalige opdracht aan de teller, geen instelling.
    expect(parseCashBookConfig({ startDate: '2026-09-01', firstPiece: 38 })).not.toHaveProperty('firstPiece');
  });

  it('geeft de start als dag en saldo', () => {
    expect(cashBookStart({ startDate: '2026-09-01', openingCents: 123_456, permanentCodes: {} })).toEqual({
      date: day('2026-09-01'),
      openingCents: 123_456,
    });
    expect(cashBookStart(DEFAULT_CASH_BOOK_CONFIG)).toEqual({ date: null, openingCents: 0 });
  });
});

describe('welke Excels de pagina aanbiedt', () => {
  const ranges = (year: number, start: string | null, today: string) => {
    const downloads = cashBookDownloads(year, start ? day(start) : null, day(today));
    return {
      periods: downloads.periods.map((period) => `${period.label}: ${period.from}..${period.to}`),
      wholeYear: downloads.wholeYear && `${downloads.wholeYear.from}..${downloads.wholeYear.to}`,
    };
  };

  it('biedt de begonnen periodes vanaf de startdag aan, en heel het jaar van augustus tot juli', () => {
    expect(ranges(2026, '2026-09-01', '2026-12-09')).toEqual({
      periods: ['Q3 2026: 2026-08..2026-09', 'Q4 2026: 2026-10..2026-12'],
      wholeYear: '2026-08..2027-07',
    });
    expect(ranges(2026, null, '2027-04-01').periods).toHaveLength(4);
    // Juli is een eigen periode, op het einde van het jaar.
    expect(ranges(2026, null, '2027-07-01').periods).toEqual([
      'Q3 2026: 2026-08..2026-09',
      'Q4 2026: 2026-10..2026-12',
      'Q1 2027: 2027-01..2027-03',
      'Q2 2027: 2027-04..2027-06',
      'Juli 2027: 2027-07..2027-07',
    ]);
    expect(cashBookDownloads(2026, null, day('2027-07-01'), false).periods.at(-1)?.label).toBe('July 2027');
  });

  it('geeft een startdag in juli de periode Juli en heel het jaar', () => {
    for (const start of ['2027-07-01', '2027-07-14', '2027-07-15', '2027-07-31']) {
      expect(ranges(2026, start, '2027-07-31')).toEqual({
        periods: ['Juli 2027: 2027-07..2027-07'],
        wholeYear: '2026-08..2027-07',
      });
    }
  });

  it('biedt niets aan voor een jaar dat helemaal voor de startdag ligt of nog niet begon', () => {
    expect(ranges(2026, '2027-08-01', '2027-08-02')).toEqual({ periods: [], wholeYear: null });
    expect(ranges(2027, '2026-09-01', '2026-12-09')).toEqual({ periods: [], wholeYear: null });
    // Heel juli hoort nog bij het vorige jaar: het nieuwe begint op 1 augustus.
    expect(ranges(2027, '2026-09-01', '2027-07-31').wholeYear).toBeNull();
    expect(ranges(2027, '2026-09-01', '2027-08-01')).toEqual({
      periods: ['Q3 2027: 2027-08..2027-09'],
      wholeYear: '2027-08..2028-07',
    });
  });
});

describe('de Excel voor de boekhouders', () => {
  const start: CashBookStart = { date: day('2026-09-01'), openingCents: 100_000 };
  const lines = [
    entry('2026-09-05', 'WITHDRAWAL', 50_000, { accountingCode: { code: '550000', name: 'Kas' } }),
    registerLine(register({ date: day('2026-09-20'), accountingCode: { code: '700120 12002', name: 'Subcode' } }), true)!,
    entry('2026-10-02', 'DEPOSIT', 20_000),
  ];
  const months = cashBookMonths(lines, start, { year: 2026, month: 9 }, { year: 2026, month: 11 });
  const sheets = cashBookWorkbook(months);
  const cell = (sheet: number, row: number, column: number) => sheets[sheet].data[row - 1]?.[column] as CellObject | null;

  it('maakt een tabblad per maand', () => {
    expect(sheets.map((sheet) => sheet.sheet)).toEqual(['September', 'Oktober', 'November']);
    expect(cell(0, 1, 5)?.value).toBe('SEPTEMBER');
    expect(cell(0, 1, 6)?.value).toBe(2026);
    expect(sheets[0].data[2].map((head) => (head as CellObject | null)?.value ?? null)).toEqual([
      'DATUM', 'STUK', 'CODERING', 'OMSCHRIJVING', null, null, null, null, 'Inkomsten', 'Uitgaven', 'Totaal Kas',
    ]);
  });

  it('zet elke regel met datum, stuk, code, omschrijving en het bedrag in Inkomsten of Uitgaven', () => {
    expect(cell(0, 4, 0)?.value).toEqual(day('2026-09-05'));
    expect(cell(0, 4, 0)?.format).toBe(CASH_BOOK_SHEET_STYLE.date);
    expect(cell(0, 4, 1)?.value).toBe(lines[0].piece);
    // Een hoofdrekening is een getal, een subcode blijft tekst.
    expect(cell(0, 4, 2)).toMatchObject({ value: 550000, type: Number });
    expect(cell(0, 5, 2)).toMatchObject({ value: '700120 12002', type: String });
    // Een kassa heeft geen STUK: enkel de randen van de kolom.
    expect(cell(0, 5, 1)?.value).toBeUndefined();
    expect(cell(0, 4, 3)).toMatchObject({ value: lines[0].description, columnSpan: 5 });
    expect(cell(0, 4, 8)?.value).toBe(500);
    expect(cell(0, 4, 9)?.value).toBeUndefined();
    expect(cell(1, 4, 8)?.value).toBeUndefined();
    expect(cell(1, 4, 9)?.value).toBe(200);
  });

  it('rekent Totaal Kas met formules, vanaf het voorgaand saldo', () => {
    // September: twee regels en tien lege (4 tot 15), dan Totaal (16), Voorgaand
    // saldo (17), Subtotaal (18), Af te trekken uitgaven (19) en Saldo (20).
    expect(cell(0, 4, 10)?.value).toBe('I17+I4-J4');
    expect(cell(0, 5, 10)?.value).toBe('K4+I5-J5');
    expect(cell(0, 16, 6)?.value).toBe('Totaal');
    expect(cell(0, 16, 8)?.value).toBe('SUM(I4:I15)');
    expect(cell(0, 16, 9)?.value).toBe('SUM(J4:J15)');
    expect(cell(0, 17, 6)?.value).toBe('Voorgaand saldo');
    expect(cell(0, 17, 8)).toMatchObject({ value: 1000, type: Number });
    expect(cell(0, 18, 8)?.value).toBe('SUM(I16:I17)');
    expect(cell(0, 19, 8)?.value).toBe('-J16');
    expect(cell(0, 20, 6)?.value).toBe('Saldo');
    expect(cell(0, 20, 8)?.value).toBe('SUM(I18:I19)');
  });

  it('laat lege regels om in Excel bij te schrijven, met Totaal Kas al ingevuld', () => {
    expect(cell(0, 6, 0)?.value).toBeUndefined();
    expect(cell(0, 6, 3)).toMatchObject({ columnSpan: 5 });
    expect(cell(0, 6, 10)?.value).toBe('K5+I6-J6');
    expect(cell(0, 15, 10)?.value).toBe('K14+I15-J15');
  });

  it('zet naast het saldo de controle uit het rekenblad', () => {
    expect(cell(0, 20, 9)).toMatchObject({ value: 'ROUND(I20,2)=ROUND(K15,2)', type: 'Formula' });
    expect(cell(0, 20, 9)?.format).toBeUndefined();
  });

  it('laat het voorgaand saldo verwijzen naar het saldo van het tabblad ervoor', () => {
    // Oktober: één regel, dus Totaal op 15, Voorgaand saldo op 16 en Saldo op 19.
    expect(cell(1, 16, 8)?.value).toBe("'September'!I20");
    expect(cell(2, 15, 8)?.value).toBe("'Oktober'!I19");
    // November heeft geen regels: enkel de lege, en de totalen tellen die op.
    expect(cell(2, 4, 10)?.value).toBe('I15+I4-J4');
    expect(cell(2, 14, 6)?.value).toBe('Totaal');
    expect(cell(2, 14, 8)?.value).toBe('SUM(I4:I13)');
    expect(cell(2, 18, 9)?.value).toBe('ROUND(I18,2)=ROUND(K13,2)');
  });

  it('zet het jaar bij een maand die twee keer voorkomt', () => {
    const year = cashBookMonths(lines, start, { year: 2026, month: 9 }, { year: 2027, month: 9 });
    const names = cashBookWorkbook(year).map((sheet) => sheet.sheet);
    expect(names[0]).toBe('September 2026');
    expect(names[1]).toBe('Oktober');
    expect(names.at(-1)).toBe('September 2027');
    expect(cashBookWorkbook(year)[1].data[15]?.[8]).toMatchObject({ value: "'September 2026'!I20" });
  });

  it('wordt een xlsx met een tabblad per maand en de formules erin', async () => {
    const buffer = await writeXlsxFile(sheets, {
      fontFamily: CASH_BOOK_SHEET_STYLE.fontFamily,
      fontSize: CASH_BOOK_SHEET_STYLE.fontSize,
    }).toBuffer();
    const zip = readZip(Buffer.from(buffer));
    const workbook = zip.get('xl/workbook.xml')?.().toString('utf8') ?? '';
    expect(workbook).toContain('name="September"');
    expect(workbook).toContain('name="November"');
    const october = zip.get('xl/worksheets/sheet2.xml')?.().toString('utf8') ?? '';
    expect(october).toMatch(/<f>(&apos;|')September(&apos;|')!I20<\/f>/);
    expect(october).toContain('<f>I16+I4-J4</f>');
    expect(october).toContain('<f>ROUND(I19,2)=ROUND(K14,2)</f>');
  });

  it('tekent de randen en opmaak van het rekenblad van Beheer', () => {
    const color = CASH_BOOK_SHEET_STYLE.border;
    const styleOf = (sideStyle: string | undefined, sideColor: string | undefined) =>
      sideColor === color ? (sideStyle ?? null) : null;
    const sides = (target: CellObject | null) => ({
      left: styleOf(target?.leftBorderStyle, target?.leftBorderColor),
      right: styleOf(target?.rightBorderStyle, target?.rightBorderColor),
      top: styleOf(target?.topBorderStyle, target?.topBorderColor),
      bottom: styleOf(target?.bottomBorderStyle, target?.bottomBorderColor),
    });
    const box = { left: 'thin', right: 'thin', top: 'thin', bottom: 'thin' };
    const totalBox = { left: 'thin', right: 'thin', top: 'thin', bottom: 'double' };
    const none = { left: null, right: null, top: null, bottom: null };
    // Periode en kopuitlijning: jaar, STUK en CODERING gecentreerd.
    expect(CASH_BOOK_SHEET_STYLE.fontFamily).toBe('Arial');
    expect(cell(0, 1, 6)?.align).toBe('center');
    expect(cell(0, 3, 1)?.align).toBe('center');
    expect(cell(0, 3, 2)?.align).toBe('center');
    // De kop: elk vak omkaderd; de samengevoegde omschrijving enkel boven en onder zodat E..H geen tussenlijnen krijgen.
    for (const column of [0, 1, 2, 8, 9, 10]) expect(sides(cell(0, 3, column))).toEqual(box);
    expect(sides(cell(0, 3, 3))).toEqual({ left: null, right: null, top: 'thin', bottom: 'thin' });
    // Een regel: een lijn links en rechts van elke kolom, ook een lege cel; de omschrijving niet.
    for (const column of [0, 1, 2, 8, 9, 10]) {
      expect(sides(cell(0, 4, column))).toEqual({ left: 'thin', right: 'thin', top: null, bottom: null });
      expect(sides(cell(0, 10, column))).toEqual({ left: 'thin', right: 'thin', top: null, bottom: null });
    }
    expect(sides(cell(0, 4, 3))).toEqual(none);
    // De laatste (lege) regel sluit de tabel af, over de hele breedte.
    for (const column of [0, 1, 2, 8, 9, 10]) expect(sides(cell(0, 15, column))).toEqual({ left: 'thin', right: 'thin', top: null, bottom: 'thin' });
    expect(sides(cell(0, 15, 3))).toEqual({ left: null, right: null, top: null, bottom: 'thin' });
    // Onderaan: dubbele onderlijn onder het totaal van I en J, en één kader tot aan Saldo.
    expect(sides(cell(0, 16, 8))).toEqual(totalBox);
    expect(sides(cell(0, 16, 9))).toEqual(totalBox);
    expect(sides(cell(0, 17, 8))).toEqual({ left: 'thin', right: 'thin', top: null, bottom: null });
    expect(sides(cell(0, 20, 8))).toEqual({ left: 'thin', right: 'thin', top: null, bottom: 'thin' });
    // De labels houden enkel hun grijze vulling, en de controle naast het saldo krijgt groen/rood via voorwaardelijke opmaak.
    expect(sides(cell(0, 16, 6))).toEqual(none);
    expect(cell(0, 16, 6)?.backgroundColor).toBe(CASH_BOOK_SHEET_STYLE.headFill);
    expect(sides(cell(0, 20, 9))).toEqual(none);
    expect(sheets[0].conditionalFormatting).toEqual([
      {
        cellRange: { from: { row: 20, column: 10 }, to: { row: 20, column: 10 } },
        condition: { formula: 'J20=TRUE' },
        style: { backgroundColor: CASH_BOOK_SHEET_STYLE.checkOkFill, textColor: CASH_BOOK_SHEET_STYLE.checkOkFill },
      },
      {
        cellRange: { from: { row: 20, column: 10 }, to: { row: 20, column: 10 } },
        condition: { formula: 'J20=FALSE' },
        style: { backgroundColor: CASH_BOOK_SHEET_STYLE.checkErrorFill, textColor: CASH_BOOK_SHEET_STYLE.checkErrorFill },
      },
    ]);
  });

  it('schrijft de randen, het lettertype en de controlekleur mee in de xlsx', async () => {
    const buffer = await writeXlsxFile(sheets, {
      fontFamily: CASH_BOOK_SHEET_STYLE.fontFamily,
      fontSize: CASH_BOOK_SHEET_STYLE.fontSize,
    }).toBuffer();
    const zip = readZip(Buffer.from(buffer));
    const styles = zip.get('xl/styles.xml')?.().toString('utf8') ?? '';
    const september = zip.get('xl/worksheets/sheet1.xml')?.().toString('utf8') ?? '';
    expect(styles).toContain('<name val="Arial"/>');
    expect(styles).toMatch(/<left style="thin"><color rgb="FF000000"\/><\/left><right style="thin"><color rgb="FF000000"\/><\/right>/);
    expect(styles).toMatch(/<top style="thin"><color rgb="FF000000"\/><\/top><bottom style="double"><color rgb="FF000000"\/><\/bottom>/);
    expect(styles).toContain('rgb="FFB7E1CD"');
    expect(styles).toContain('rgb="FFE06666"');
    expect(september).toContain('<conditionalFormatting sqref="J20:J20">');
    expect(september).toContain('<formula>J20=TRUE</formula>');
    expect(september).toContain('<formula>J20=FALSE</formula>');
  });

  it('noemt het bestand naar het jaar, de periode of de maanden', () => {
    // Een heel jaar loopt zoals het rekenblad van augustus tot juli.
    expect(cashBookFileLabel({ year: 2026, month: 8 }, { year: 2027, month: 7 })).toBe('26-27');
    expect(cashBookFileLabel({ year: 2026, month: 8 }, { year: 2026, month: 9 })).toBe('Q3 2026');
    expect(cashBookFileLabel({ year: 2026, month: 10 }, { year: 2026, month: 12 })).toBe('Q4 2026');
    expect(cashBookFileLabel({ year: 2027, month: 7 }, { year: 2027, month: 7 })).toBe('Juli 2027');
    // Een kalenderkwartaal met juli erin is geen periode van het boekjaar.
    expect(cashBookFileLabel({ year: 2026, month: 7 }, { year: 2026, month: 9 })).toBe('2026-07 tot 2026-09');
    expect(cashBookFileLabel({ year: 2027, month: 1 }, { year: 2027, month: 3 })).toBe('Q1 2027');
    expect(cashBookFileLabel({ year: 2026, month: 10 }, { year: 2026, month: 10 })).toBe('2026-10');
    expect(cashBookFileLabel({ year: 2026, month: 11 }, { year: 2027, month: 1 })).toBe('2026-11 tot 2027-01');
    expect(cashBookFileLabel({ year: 2026, month: 7 }, { year: 2027, month: 6 })).toBe('2026-07 tot 2027-06');
  });
});
