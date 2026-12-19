import { describe, expect, it } from 'vitest';
import type { CalcContext } from '@/lib/bo/budget/calc';
import { checksOf } from '@/lib/bo/budget/checks';
import {
  collectGoProductId,
  flesserkeFill,
  flesserkeFor,
  normalizeProductKey,
  type FlesserkeStock,
} from '@/lib/bo/budget/flesserke';
import { templateContent } from '@/lib/bo/budget/templates';
import { DEFAULT_SETTINGS, type CostRow, type CostSection } from '@/lib/bo/budget/types';

/*
 * M9: bij een budget zien of het uit het flesserke kan. Enkel lezen en enkel een
 * hint; de voorraad komt uit de tabellen van de uitleendienst.
 */

const COLA_URL = 'https://www.collectandgo.be/nl/zoek?searchTerm=cola#pdp_3074457345616677861';

const stock: FlesserkeStock = {
  items: [
    {
      id: 'cola',
      name: 'COCA-COLA Regular 6x1,5L',
      available: 4,
      productIds: ['3074457345616677861'],
      keys: ['coca cola regular 6x1 5l'],
    },
    { id: 'chips', name: 'Chips paprika', available: 0, productIds: [], keys: ['chips paprika'] },
    { id: 'servetten', name: 'Servetten', available: 30, productIds: [], keys: ['servetten', 'everyday servetten 3 laags'] },
  ],
};

const row = (extra: Partial<CostRow> = {}): CostRow => ({
  id: 'r1',
  name: 'Cola',
  qty: 10,
  price: 9.99,
  basis: 'incl',
  source: { type: 'collectgo', url: COLA_URL },
  ...extra,
});

const withRow = (r: CostRow) => {
  const content = templateContent('standaard', true);
  const section = content.sections.find((s) => s.type === 'fixed') as CostSection;
  section.rows = [r];
  return content;
};

const ctx = (flesserke: FlesserkeStock | null): CalcContext => ({
  postKey: 'g:test',
  settings: DEFAULT_SETTINGS,
  flesserke,
});

describe('normalizeProductKey', () => {
  it('maakt dezelfde sleutel als de uitleendienst (`CollectEnGoProductMatch.productKey`)', () => {
    expect(normalizeProductKey('COCA-COLA Regular 6x1,5L')).toBe('coca cola regular 6x1 5l');
    expect(normalizeProductKey('  Crème  fraîche 35% ')).toBe('creme fraiche 35%');
  });
});

describe('flesserkeFor', () => {
  it('vindt het item op het product van collectandgo.be', () => {
    expect(collectGoProductId(COLA_URL)).toBe('3074457345616677861');
    expect(flesserkeFor(row(), stock)?.id).toBe('cola');
  });

  it('valt terug op de naam van de prijscontrole en dan op de naam van de regel', () => {
    const byCheck = row({
      source: { type: 'collectgo', url: 'https://www.collectandgo.be/nl/assortiment/iets' },
      lastCheck: { at: '2026-12-01T10:00:00Z', status: 'ok', price: 1.2, name: 'EVERYDAY Servetten 3-laags' },
    });
    expect(flesserkeFor(byCheck, stock)?.id).toBe('servetten');
    expect(flesserkeFor(row({ name: 'Servetten', source: { type: 'flesserke' } }), stock)?.id).toBe('servetten');
  });

  it('kijkt niet bij een zaal, een offerte of zonder voorraad', () => {
    expect(flesserkeFor(row({ name: 'Servetten', source: { type: 'offerte', note: 'x' } }), stock)).toBeNull();
    expect(flesserkeFor(row({ name: 'Servetten', source: null }), stock)).toBeNull();
    expect(flesserkeFor(row(), null)).toBeNull();
    expect(flesserkeFor(row({ name: 'Bier', source: { type: 'collectgo' } }), stock)).toBeNull();
  });

  it('vult in tot wat nodig is of wat er is', () => {
    expect(flesserkeFill(10, 4)).toBe(4);
    expect(flesserkeFill(3, 30)).toBe(3);
    expect(flesserkeFill(5, 0)).toBe(0);
  });
});

describe('de controle bij een budget', () => {
  const hints = (content: ReturnType<typeof withRow>, flesserke: FlesserkeStock | null) =>
    checksOf(content, ctx(flesserke), true).filter((check) => check.text.includes('flesserke heeft er nog'));

  it('zegt het wanneer bij Collect&Go besteld wordt wat het flesserke nog heeft, als info', () => {
    const found = hints(withRow(row()), stock);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ level: 'info', rowId: 'r1' });
    expect(found[0].text).toContain('10 bij Collect&Go besteld');
    expect(found[0].text).toContain('nog 4');
  });

  it('zwijgt zonder voorraad, zonder koppeling, of wanneer alles al uit het flesserke komt', () => {
    expect(hints(withRow(row()), null)).toHaveLength(0);
    expect(hints(withRow(row({ name: 'Chips paprika', source: { type: 'collectgo' } })), stock)).toHaveLength(0);
    expect(hints(withRow(row({ flesserke: 10 })), stock)).toHaveLength(0);
  });

  it('een ingelezen rekenblad krijgt dezelfde controle: ze kijkt enkel naar de inhoud', () => {
    // `importSheet.ts` levert een gewone BudgetContent; de controle hangt niet af
    // van waar de inhoud vandaan komt.
    const content = withRow(row({ name: 'COCA-COLA Regular 6x1,5L', source: { type: 'collectgo' } }));
    expect(hints(content, stock)).toHaveLength(1);
  });
});
