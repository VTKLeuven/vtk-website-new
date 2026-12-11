import { describe, expect, it } from 'vitest';
import writeXlsxFile from 'write-excel-file/node';
import type { CellObject } from 'write-excel-file/node';
import { readZip } from '@/lib/praesidiumShifts/xlsx';
import {
  entryLine,
  ledger,
  permanentLines,
  registerLine,
  type CashBookEntryInput,
  type CashBookLine,
  type CashBookRegisterInput,
} from '@/lib/kassas/cashBook';
import {
  cashBookPeriod,
  cashBookQuery,
  codeFilter,
  codesOfLines,
  dayKey,
  effectivePeriod,
  exactBookYear,
  filterCashBookLines,
  filterParams,
  filterTotals,
  hiddenEntriesByCode,
  isFiltered,
  matchesCode,
  matchesPost,
  postFilter,
  resolveCashBookFilter,
  selectionFileName,
  type CashBookFilter,
} from '@/lib/kassas/cashBookFilter';
import { CASH_BOOK_SHEET_STYLE, cashBookSelectionWorkbook } from '@/lib/kassas/cashBookWorkbook';
import { YEARLY_EVENT_CHOICE, YEARLY_EVENT_LABEL } from '@/lib/kassas/kassa';
import type { AccountingCodeRow } from '@/lib/accounting/codes';
import type { PermanentEntry } from '@/lib/kassas/permanent';

// Verzonnen gegevens: geen echte activiteiten, bedragen, posten of codes van VTK.

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const today = day('2026-12-10');

const CODES: AccountingCodeRow[] = [
  { id: 'c-main', code: '700900', name: 'Hoofdrekening', parentId: null, sortOrder: 0 },
  { id: 'c-sub1', code: '700900 19001', name: 'Eerste subcode', parentId: 'c-main', sortOrder: 0 },
  { id: 'c-sub2', code: '700900 19002', name: 'Tweede subcode', parentId: 'c-main', sortOrder: 1 },
  { id: 'c-other', code: '700910', name: 'Andere rekening', parentId: null, sortOrder: 1 },
  { id: 'c-cost', code: '610000', name: 'Kosten', parentId: null, sortOrder: 2 },
];
const codeOf = (id: string) => {
  const code = CODES.find((row) => row.id === id)!;
  return { code: code.code, name: code.name };
};

let sequence = 0;

function entry(date: string, kind: CashBookEntryInput['kind'], amountCents: number, codeId: string | null = null): CashBookLine {
  sequence += 1;
  return entryLine({
    id: `k${sequence}`,
    kind,
    date: day(date),
    createdAt: new Date(`${date}T10:00:00.000Z`),
    amountCents,
    description: `${kind} ${date}`,
    note: null,
    pieceNumber: kind === 'PURCHASE' || kind === 'RECEIPT' ? sequence : null,
    accountingCode: codeId ? codeOf(codeId) : null,
    createdBy: { name: 'Penning' },
    invoiceKey: null,
  });
}

function register(date: string, extra: Partial<CashBookRegisterInput> = {}): CashBookLine {
  sequence += 1;
  return registerLine(
    {
      id: `r${sequence}`,
      date: day(date),
      createdAt: new Date(`${date}T09:00:00.000Z`),
      activity: 'Avond',
      groupId: 'g-post',
      postLabel: 'Post',
      // € 100 wisselgeld erin, € 200 eruit: € 100 winst.
      startCounts: { '1000': 10 },
      endCounts: { '1000': 20 },
      accountingCode: codeOf('c-sub1'),
      ...extra,
    },
    true,
  )!;
}

function permanentLine(date: string, groupId: string, resultCents: number): CashBookLine {
  const base = {
    shiftVouchers: 0,
    elixirVouchers: 0,
    guidoVouchers: 0,
    sandwichVouchers: 0,
    shiftVoucherValueCents: 120,
    elixirVoucherValueCents: 120,
  };
  // Een telling met niets erin, dan een telling met `resultCents`: de winst sinds de eerste.
  const entries = [
    { ...base, id: `v${++sequence}`, kind: 'COUNT', date: day('2026-08-01'), createdAt: new Date('2026-08-01T12:00:00.000Z'), cashCents: 0 },
    { ...base, id: `v${++sequence}`, kind: 'COUNT', date: day(date), createdAt: new Date(`${date}T12:00:00.000Z`), cashCents: resultCents },
  ] as unknown as PermanentEntry[];
  return permanentLines(entries, { groupId, name: 'Vaste post', code: codeOf('c-other') }, true)[0];
}

const none: CashBookFilter = { code: null, post: null };

describe('de periode van het kasboek', () => {
  it('is zonder datums het boekjaar uit ?jaar=, of het lopende', () => {
    expect(cashBookPeriod({}, today)).toEqual({ from: day('2026-08-01'), to: day('2027-07-31'), bookYear: 2026 });
    expect(cashBookPeriod({ jaar: '2025' }, today)).toEqual({ from: day('2025-08-01'), to: day('2026-07-31'), bookYear: 2025 });
  });

  it('mag over boekjaren heen lopen', () => {
    expect(cashBookPeriod({ van: '2025-10-01', tot: '2026-12-31' }, today)).toEqual({
      from: day('2025-10-01'),
      to: day('2026-12-31'),
      bookYear: null,
    });
  });

  it('vult een ontbrekende of ongeldige dag aan met het boekjaar uit ?jaar=', () => {
    expect(cashBookPeriod({ jaar: '2025', van: '2025-09-15' }, today)).toMatchObject({
      from: day('2025-09-15'),
      to: day('2026-07-31'),
      bookYear: null,
    });
    expect(cashBookPeriod({ van: '2026-02-31', tot: 'morgen' }, today)).toMatchObject({ bookYear: 2026 });
  });

  it('wisselt een omgekeerde periode om', () => {
    expect(cashBookPeriod({ van: '2026-12-31', tot: '2026-09-01' }, today)).toMatchObject({
      from: day('2026-09-01'),
      to: day('2026-12-31'),
    });
  });

  it('herkent een boekjaar dat met de datums gekozen is', () => {
    expect(cashBookPeriod({ van: '2025-08-01', tot: '2026-07-31' }, today).bookYear).toBe(2025);
    expect(exactBookYear(day('2025-08-01'), day('2026-07-30'))).toBeNull();
    expect(exactBookYear(day('2025-07-31'), day('2026-07-31'))).toBeNull();
  });

  it('schrijft een dag zoals de URL en een datumveld', () => {
    expect(dayKey(day('2026-09-01'))).toBe('2026-09-01');
  });
});

describe('de filter op een boekhoudcode', () => {
  it('neemt bij een hoofdrekening haar subcodes mee', () => {
    const filter = codeFilter('c-main', CODES)!;
    expect([...filter.codes].sort()).toEqual(['700900', '700900 19001', '700900 19002']);
    expect(matchesCode({ code: codeOf('c-sub2') }, filter)).toBe(true);
    expect(matchesCode({ code: codeOf('c-other') }, filter)).toBe(false);
  });

  it('houdt een subcode bij zichzelf', () => {
    const filter = codeFilter('c-sub1', CODES)!;
    expect([...filter.codes]).toEqual(['700900 19001']);
    expect(matchesCode({ code: codeOf('c-main') }, filter)).toBe(false);
    expect(matchesCode({ code: codeOf('c-sub2') }, filter)).toBe(false);
  });

  it('laat een regel zonder code weg, en filtert niets zonder of met een onbekende code', () => {
    expect(matchesCode({ code: null }, codeFilter('c-main', CODES))).toBe(false);
    expect(codeFilter(undefined, CODES)).toBeNull();
    expect(codeFilter('', CODES)).toBeNull();
    expect(codeFilter('weg', CODES)).toBeNull();
    expect(matchesCode({ code: null }, null)).toBe(true);
  });
});

describe('de filter op een post', () => {
  it('aanvaardt enkel een post uit de keuzes, of Jaarwerking', () => {
    expect(postFilter('g-post', ['g-post'])).toBe('g-post');
    expect(postFilter(YEARLY_EVENT_CHOICE, [])).toBe(YEARLY_EVENT_CHOICE);
    expect(postFilter('g-onbekend', ['g-post'])).toBeNull();
    expect(postFilter(undefined, ['g-post'])).toBeNull();
  });

  it('kent een kassa aan de post die ze aanvroeg', () => {
    expect(matchesPost(register('2026-10-01'), 'g-post')).toBe(true);
    expect(matchesPost(register('2026-10-01', { groupId: 'g-ander' }), 'g-post')).toBe(false);
  });

  it('kent Jaarwerking aan de naam, niet aan een verwijderde post', () => {
    const yearly = register('2026-10-01', { groupId: null, postLabel: YEARLY_EVENT_LABEL });
    const deleted = register('2026-10-01', { groupId: null, postLabel: 'Opgeheven post' });
    expect(matchesPost(yearly, YEARLY_EVENT_CHOICE)).toBe(true);
    expect(matchesPost(deleted, YEARLY_EVENT_CHOICE)).toBe(false);
    expect(matchesPost(deleted, 'g-post')).toBe(false);
  });

  it('kent een vaste kassa aan haar post', () => {
    const line = permanentLine('2026-10-01', 'g-vast', 5_000);
    expect(matchesPost(line, 'g-vast')).toBe(true);
    expect(matchesPost(line, 'g-post')).toBe(false);
    expect(matchesPost(register('2026-10-01'), YEARLY_EVENT_CHOICE)).toBe(false);
  });

  it('laat een eigen regel van Beheer altijd weg: die heeft enkel een code', () => {
    expect(matchesPost(entry('2026-10-01', 'PURCHASE', 1_000, 'c-sub1'), 'g-post')).toBe(false);
    expect(matchesPost(entry('2026-10-01', 'PURCHASE', 1_000, 'c-sub1'), null)).toBe(true);
  });
});

describe('een gefilterd kasboek', () => {
  const lines = [
    entry('2025-09-01', 'WITHDRAWAL', 50_000),
    register('2025-10-10'),
    entry('2025-11-03', 'PURCHASE', 2_500, 'c-sub1'),
    entry('2026-08-20', 'RECEIPT', 1_200, 'c-main'),
    register('2026-09-15', { groupId: 'g-ander', accountingCode: codeOf('c-other') }),
    // Een kassa met verlies: € 5 minder terug dan erin ging.
    register('2026-10-02', { endCounts: { '1000': 9, '500': 1 } }),
    permanentLine('2026-11-01', 'g-post', 3_000),
    entry('2026-12-01', 'DEPOSIT', 40_000),
  ];
  const year = cashBookPeriod({}, today);
  const twoYears = cashBookPeriod({ van: '2025-08-01', tot: '2027-07-31' }, today);

  it('laat zonder code of post enkel de periode gelden', () => {
    expect(isFiltered(none)).toBe(false);
    expect(filterCashBookLines(lines, year, none)).toHaveLength(5);
    expect(filterCashBookLines(lines, twoYears, none)).toHaveLength(8);
  });

  it('neemt de grenzen van de periode mee', () => {
    const period = cashBookPeriod({ van: '2025-10-10', tot: '2026-08-20' }, today);
    expect(filterCashBookLines(lines, period, none).map((line) => line.date)).toEqual([
      day('2025-10-10'),
      day('2025-11-03'),
      day('2026-08-20'),
    ]);
  });

  it('filtert op een hoofdrekening met haar subcodes, over boekjaren heen', () => {
    const filter: CashBookFilter = { code: codeFilter('c-main', CODES), post: null };
    expect(isFiltered(filter)).toBe(true);
    const shown = filterCashBookLines(lines, twoYears, filter);
    expect(shown.map((line) => line.date)).toEqual([day('2025-10-10'), day('2025-11-03'), day('2026-08-20'), day('2026-10-02')]);
  });

  it('filtert op een post: haar kassa\'s en vaste kassa, geen eigen regels', () => {
    const filter: CashBookFilter = { code: null, post: 'g-post' };
    const shown = filterCashBookLines(lines, twoYears, filter);
    expect(shown.map((line) => line.source)).toEqual(['REGISTER', 'REGISTER', 'PERMANENT']);
  });

  it('zegt per code hoeveel eigen regels een post weglaat, niet over alle posten heen', () => {
    // Een aankoop op een code waar geen enkele kassa van deze post op staat.
    const extra = [...lines, entry('2026-10-20', 'PURCHASE', 900, 'c-cost')];
    const filter: CashBookFilter = { code: null, post: 'g-post' };
    const shown = filterCashBookLines(extra, twoYears, filter);
    const hidden = hiddenEntriesByCode(extra, shown, twoYears, filter, CODES);
    // De kassa's van de post staan op c-sub1 en c-other. Enkel de aankoop op
    // c-sub1 telt: de ontvangst op de hoofdrekening, de aankoop op c-cost en de
    // afhaling en storting zonder code staan op geen code van deze post.
    expect(hidden.map(({ code, purchases, receipts }) => [code.id, purchases, receipts])).toEqual([['c-sub1', 1, 0]]);
    expect(hiddenEntriesByCode(extra, shown, twoYears, none, CODES)).toEqual([]);
  });

  it('combineert code en post, en telt de eigen regels op die code en haar subcodes', () => {
    const filter: CashBookFilter = { code: codeFilter('c-main', CODES), post: 'g-post' };
    const shown = filterCashBookLines(lines, twoYears, filter);
    expect(shown.map((line) => line.date)).toEqual([day('2025-10-10'), day('2026-10-02')]);
    const count = (period: typeof year) =>
      hiddenEntriesByCode(lines, shown, period, filter, CODES).map(({ code, purchases, receipts }) => [
        code.id,
        purchases,
        receipts,
      ]);
    // De aankoop op de subcode (vorig boekjaar) en de ontvangst op de hoofdrekening.
    expect(count(twoYears)).toEqual([['c-main', 1, 1]]);
    expect(count(year)).toEqual([['c-main', 0, 1]]);
  });

  it('vindt een aankoop op een kostencode enkel met die kostencode in de filter', () => {
    // Na WEBSITE-106: een aankoop staat op een kostencode, een kassa op een opbrengst.
    const extra = [...lines, entry('2026-10-20', 'PURCHASE', 900, 'c-cost')];
    const byPost: CashBookFilter = { code: null, post: 'g-post' };
    const onPost = hiddenEntriesByCode(extra, filterCashBookLines(extra, year, byPost), year, byPost, CODES);
    expect(onPost.some(({ code }) => code.id === 'c-cost')).toBe(false);

    const byCost: CashBookFilter = { code: codeFilter('c-cost', CODES), post: 'g-post' };
    // Geen kassa van de post staat op een kostencode: de lijst is leeg, de aankoop wordt genoemd.
    expect(filterCashBookLines(extra, year, byCost)).toEqual([]);
    expect(
      hiddenEntriesByCode(extra, [], year, byCost, CODES).map(({ code, purchases, receipts }) => [
        code.id,
        purchases,
        receipts,
      ]),
    ).toEqual([['c-cost', 1, 0]]);
  });

  it('houdt het saldo van het hele kasboek bij een periode alleen', () => {
    const shown = filterCashBookLines(ledger(lines, { date: null, openingCents: 0 }), year, none);
    // 50.000 afgehaald, 10.000 van de kassa, 2.500 aangekocht ervoor: 57.500 bij het begin.
    expect(shown[0].balanceCents).toBe(57_500 + 1_200);
  });

  it('telt de inkomsten en uitgaven per bron, een kassa met verlies als uitgave', () => {
    const totals = filterTotals(filterCashBookLines(lines, year, none));
    expect(totals).toEqual({
      inCents: 1_200 + 10_000 + 3_000,
      outCents: 500 + 40_000,
      netCents: 1_200 + 10_000 + 3_000 - 500 - 40_000,
      count: 5,
      inByPart: { RECEIPT: 1_200, REGISTER: 10_000, PERMANENT: 3_000 },
      outByPart: { REGISTER: 500, DEPOSIT: 40_000 },
    });
    expect(filterTotals([])).toMatchObject({ inCents: 0, outCents: 0, netCents: 0, count: 0 });
  });
});

describe('de startdag van het kasboek', () => {
  const period = { from: day('2026-08-01'), to: day('2026-12-31') };

  it('laat de periode zoals ze is zonder startdag of met een startdag ervoor', () => {
    expect(effectivePeriod(period, null)).toEqual({ ...period, clipped: false });
    expect(effectivePeriod(period, day('2026-08-01'))).toEqual({ ...period, clipped: false });
    expect(effectivePeriod(period, day('2025-01-01'))).toEqual({ ...period, clipped: false });
  });

  it('begint de periode op de startdag als die erin valt', () => {
    expect(effectivePeriod(period, day('2026-10-01'))).toEqual({ from: day('2026-10-01'), to: day('2026-12-31'), clipped: true });
    expect(effectivePeriod(period, day('2026-12-31'))).toMatchObject({ from: day('2026-12-31'), clipped: true });
  });

  it('geeft niets voor een periode helemaal voor de startdag', () => {
    expect(effectivePeriod(period, day('2027-01-01'))).toBeNull();
  });
});

describe('de filter uit de URL', () => {
  it('zegt welke code of post niet (meer) bestaat', () => {
    expect(resolveCashBookFilter({ code: 'c-main', post: 'g-post' }, CODES, ['g-post'])).toMatchObject({
      filter: { post: 'g-post' },
      unknownCode: false,
      unknownPost: false,
    });
    expect(resolveCashBookFilter({ code: 'weg', post: 'g-weg' }, CODES, ['g-post'])).toEqual({
      filter: { code: null, post: null },
      unknownCode: true,
      unknownPost: true,
    });
  });

  it('ziet een leeg veld van het formulier niet als een onbekende code', () => {
    expect(resolveCashBookFilter({ code: '', post: '' }, CODES, [])).toEqual({
      filter: { code: null, post: null },
      unknownCode: false,
      unknownPost: false,
    });
  });
});

describe('de naam van de Excel van een selectie', () => {
  it('noemt code, post en periode', () => {
    expect(selectionFileName({ code: '700900', post: 'Post', from: day('2026-09-01'), to: day('2026-12-31') })).toBe(
      'Kasboek 700900 Post 2026-09-01 tot 2026-12-31.xlsx',
    );
    expect(selectionFileName({ code: null, post: null, from: day('2026-09-01'), to: day('2026-12-31') })).toBe(
      'Kasboek 2026-09-01 tot 2026-12-31.xlsx',
    );
  });

  it('haalt tekens weg die een bestandsnaam niet verdraagt', () => {
    expect(
      selectionFileName({ code: '700900 19001', post: 'Vice: intern/extern', from: day('2026-09-01'), to: day('2026-09-30') }),
    ).toBe('Kasboek 700900 19001 Vice intern extern 2026-09-01 tot 2026-09-30.xlsx');
  });
});

describe('de codes om op te filteren', () => {
  it('geeft de codes van de regels, een subcode enkel zonder haar hoofdrekening', () => {
    const ids = (lines: Array<{ code: { code: string; name: string } | null }>) =>
      codesOfLines(lines, CODES).map((code) => code.id);
    expect(ids([{ code: codeOf('c-sub1') }, { code: codeOf('c-sub2') }, { code: null }])).toEqual(['c-sub1', 'c-sub2']);
    expect(ids([{ code: codeOf('c-sub1') }, { code: codeOf('c-main') }, { code: codeOf('c-other') }])).toEqual([
      'c-main',
      'c-other',
    ]);
  });
});

describe('de links van het kasboek', () => {
  it('laten lege waarden weg, in een vaste volgorde', () => {
    expect(cashBookQuery({})).toBe('');
    expect(cashBookQuery({ tot: '2026-12-31', code: 'c-main', jaar: '2026', post: '' })).toBe(
      '?jaar=2026&code=c-main&tot=2026-12-31',
    );
  });

  it('geven de code en de post mee naar een ander jaar', () => {
    expect(filterParams({ code: codeFilter('c-main', CODES), post: 'g-post' })).toEqual({ code: 'c-main', post: 'g-post' });
    expect(filterParams(none)).toEqual({ code: undefined, post: undefined });
  });
});

describe('de Excel van een selectie', () => {
  const lines = [register('2026-10-10'), entry('2026-11-03', 'PURCHASE', 2_500, 'c-sub1')];
  const sheet = cashBookSelectionWorkbook(lines, {
    period: '1-8-2026 tot 31-7-2027',
    code: '700900 Hoofdrekening, met subcodes',
    post: 'Post',
    note: 'Eigen regels staan hier niet in.',
  });
  const cell = (row: number, column: number) => sheet.data[row - 1]?.[column] as CellObject | null | undefined;

  it('zet bovenaan wat geselecteerd is', () => {
    expect(sheet.sheet).toBe('Selectie');
    expect(cell(1, 3)?.value).toBe('PERIODE:');
    expect(cell(1, 5)?.value).toBe('1-8-2026 tot 31-7-2027');
    expect(cell(2, 3)?.value).toBe('CODE:');
    expect(cell(3, 3)?.value).toBe('POST:');
    expect(cell(3, 5)?.value).toBe('Post');
  });

  it('heeft de kolommen van het kasboek, zonder Totaal Kas', () => {
    expect(sheet.data[4].map((head) => (head as CellObject | null)?.value ?? null)).toEqual([
      'DATUM', 'STUK', 'CODERING', 'OMSCHRIJVING', null, null, null, null, 'Inkomsten', 'Uitgaven',
    ]);
    expect(sheet.columns).toHaveLength(10);
    expect(cell(6, 8)?.value).toBe(100);
    expect(cell(7, 9)?.value).toBe(25);
    expect(cell(7, 2)).toMatchObject({ value: '700900 19001', type: String });
    expect(cell(6, 10)).toBeUndefined();
  });

  it('telt onderaan de inkomsten, de uitgaven en het verschil', () => {
    expect(cell(8, 6)?.value).toBe('Totaal');
    expect(cell(8, 8)?.value).toBe('SUM(I6:I7)');
    expect(cell(8, 9)?.value).toBe('SUM(J6:J7)');
    expect(cell(9, 6)?.value).toBe('Netto');
    expect(cell(9, 8)).toMatchObject({ value: 'I8-J8', type: 'Formula', backgroundColor: CASH_BOOK_SHEET_STYLE.saldoFill });
    expect(cell(11, 0)?.value).toBe('Eigen regels staan hier niet in.');
  });

  it('werkt ook zonder code, post of regels', () => {
    const empty = cashBookSelectionWorkbook([], { period: '1-9-2026 tot 30-9-2026', code: null, post: null, note: null });
    const at = (row: number, column: number) => empty.data[row - 1]?.[column] as CellObject | null | undefined;
    expect(at(1, 3)?.value).toBe('PERIODE:');
    expect(at(3, 0)?.value).toBe('DATUM');
    expect(at(4, 6)?.value).toBe('Totaal');
    expect(at(4, 8)).toMatchObject({ value: 0, type: Number });
    expect(at(5, 8)?.value).toBe('I4-J4');
    expect(empty.data).toHaveLength(5);
  });

  it('wordt een xlsx met de formules erin', async () => {
    const buffer = await writeXlsxFile([sheet], {
      fontFamily: CASH_BOOK_SHEET_STYLE.fontFamily,
      fontSize: CASH_BOOK_SHEET_STYLE.fontSize,
    }).toBuffer();
    const zip = readZip(Buffer.from(buffer));
    expect(zip.get('xl/workbook.xml')?.().toString('utf8')).toContain('name="Selectie"');
    const xml = zip.get('xl/worksheets/sheet1.xml')?.().toString('utf8') ?? '';
    expect(xml).toContain('<f>SUM(I6:I7)</f>');
    expect(xml).toContain('<f>I8-J8</f>');
  });
});
