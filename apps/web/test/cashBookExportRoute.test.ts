import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readZip } from '@/lib/praesidiumShifts/xlsx';
import { entryLine, registerLine, type CashBookLine } from '@/lib/kassas/cashBook';

// Verzonnen gegevens: geen echte activiteiten, bedragen, posten of codes van VTK.

const mocks = vi.hoisted(() => ({
  requireAccess: vi.fn(),
  loadCashBook: vi.fn(),
  postChoices: vi.fn(),
  listCodes: vi.fn(),
}));

vi.mock('@/lib/session', () => ({ authErrorResponse: vi.fn() }));
vi.mock('@/lib/kassas/server', () => ({ requireCashRegisterAccess: mocks.requireAccess }));
vi.mock('@/lib/kassas/cashBookServer', () => ({
  loadCashBook: mocks.loadCashBook,
  cashBookPostChoices: mocks.postChoices,
}));
vi.mock('@/lib/accounting/server', () => ({ listAccountingCodes: mocks.listCodes }));

import { GET } from '@/app/api/admin/kassas/kasboek/export/route';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const CODE = { id: 'c-main', code: '700900', name: 'Hoofdrekening', parentId: null, sortOrder: 0, depth: 0 as const };

function register(date: string): CashBookLine {
  return registerLine(
    {
      id: `r-${date}`,
      date: day(date),
      createdAt: new Date(`${date}T09:00:00.000Z`),
      activity: 'Avond',
      groupId: 'g-post',
      postLabel: 'Post',
      startCounts: { '1000': 10 },
      endCounts: { '1000': 20 },
      accountingCode: { code: CODE.code, name: CODE.name },
    },
    true,
  )!;
}

const lines: CashBookLine[] = [
  register('2026-09-15'),
  register('2026-10-15'),
  entryLine({
    id: 'k1',
    kind: 'PURCHASE',
    date: day('2026-10-20'),
    createdAt: new Date('2026-10-20T10:00:00.000Z'),
    amountCents: 900,
    description: 'Aankoop',
    note: null,
    pieceNumber: 1,
    accountingCode: { code: CODE.code, name: CODE.name },
    createdBy: null,
    invoiceKey: 'bonnetjes/x.pdf',
  }),
];

function request(query: string) {
  return new Request(`https://vtk.be/api/admin/kassas/kasboek/export?${query}`);
}

/** Alle tekst in de xlsx: de waarden staan inline of in de gedeelde strings. */
async function xlsxText(response: Response): Promise<string> {
  const zip = readZip(Buffer.from(await response.arrayBuffer()));
  return [...zip.keys()].map((name) => zip.get(name)?.().toString('utf8') ?? '').join('\n');
}

describe('GET /api/admin/kassas/kasboek/export, een selectie', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAccess.mockResolvedValue({ canManage: true });
    mocks.listCodes.mockResolvedValue([CODE]);
    mocks.postChoices.mockResolvedValue([
      { value: 'jaarwerking', label: 'Jaarwerking' },
      { value: 'g-post', label: 'Vice: intern/extern' },
    ]);
    mocks.loadCashBook.mockResolvedValue({
      lines,
      start: { date: day('2026-10-01'), openingCents: 0 },
      config: {},
      entriesBeforeStart: 0,
    });
  });

  it('weigert een code die niet bestaat, in plaats van een Excel zonder filter', async () => {
    const response = await GET(request('van=2026-08-01&tot=2026-12-31&code=weg'));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'UNKNOWN_CODE' });
    expect(mocks.loadCashBook).not.toHaveBeenCalled();
  });

  it('weigert een post die niet bestaat', async () => {
    const response = await GET(request('van=2026-08-01&tot=2026-12-31&post=g-weg'));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'UNKNOWN_POST' });
  });

  it('geeft 404 voor een periode helemaal voor de startdag, zoals per maand', async () => {
    const response = await GET(request('van=2026-08-01&tot=2026-09-30&code=c-main'));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'BEFORE_START' });
  });

  it('telt vanaf de startdag en zegt dat in de Excel', async () => {
    const response = await GET(request('van=2026-08-01&tot=2026-12-31&code=c-main'));
    expect(response.status).toBe(200);
    const text = await xlsxText(response);
    expect(text).toContain('1-10-2026 tot 31-12-2026');
    expect(text).toContain('Het kasboek van de site begint op 1-10-2026');
    // De kassa van 15 september valt voor de startdag: twee regels, rij 5 en 6.
    expect(text).toContain('<f>SUM(I5:I6)</f>');
    expect(response.headers.get('content-disposition')).toContain('Kasboek 700900 2026-10-01 tot 2026-12-31.xlsx');
  });

  it('zet geen "/" of ":" uit de naam van een post in de bestandsnaam', async () => {
    const response = await GET(request('van=2026-10-01&tot=2026-12-31&post=g-post'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toContain(
      'filename="Kasboek Vice intern extern 2026-10-01 tot 2026-12-31.xlsx"',
    );
    const text = await xlsxText(response);
    expect(text).not.toContain('Het kasboek van de site begint op');
    expect(text).toContain('hebben geen post en staan hier niet in');
  });
});
