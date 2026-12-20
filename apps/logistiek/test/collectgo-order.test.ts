import { describe, expect, it } from 'vitest';
import {
  collectGoQuantityLabel,
  latestCollectGoOrders,
  normalizeCollectGoOrderNumber,
  orderNumberKey,
  parseCollectGoOrderField,
  sameOrderNumber,
} from '@/lib/collectgo-order';

describe('normalizeCollectGoOrderNumber', () => {
  it('neemt een nummer zoals het in de mail of de app staat', () => {
    expect(normalizeCollectGoOrderNumber('40288042')).toBe('40288042');
    expect(normalizeCollectGoOrderNumber(' 40 288 042 ')).toBe('40288042');
    expect(normalizeCollectGoOrderNumber('#40288042')).toBe('40288042');
    expect(normalizeCollectGoOrderNumber('4028-8042')).toBe('40288042');
    expect(normalizeCollectGoOrderNumber('40.288.042')).toBe('40288042');
  });

  it('weigert wat geen ordernummer is', () => {
    expect(normalizeCollectGoOrderNumber('')).toBeNull();
    expect(normalizeCollectGoOrderNumber('abc')).toBeNull();
    expect(normalizeCollectGoOrderNumber('12345')).toBeNull();
    expect(normalizeCollectGoOrderNumber('1234567890123')).toBeNull();
    expect(normalizeCollectGoOrderNumber('4028804a')).toBeNull();
  });
});

describe('orderNumberKey en sameOrderNumber', () => {
  it('vergelijkt zonder voorloopnullen en spaties', () => {
    expect(orderNumberKey('0040288042')).toBe('40288042');
    expect(orderNumberKey('000000')).toBe('0');
    expect(sameOrderNumber('040 288 042', '40288042')).toBe(true);
    expect(sameOrderNumber('40288042', '40288043')).toBe(false);
    expect(sameOrderNumber(null, '40288042')).toBe(false);
    expect(sameOrderNumber('onzin', 'onzin')).toBe(false);
  });
});

describe('parseCollectGoOrderField', () => {
  it('laat een ontbrekend veld ongemoeid', () => {
    expect(parseCollectGoOrderField(undefined)).toEqual({ ok: true, value: undefined });
    expect(parseCollectGoOrderField(null)).toEqual({ ok: true, value: undefined });
  });

  it('maakt van een leeg veld null: niet besteld', () => {
    expect(parseCollectGoOrderField('')).toEqual({ ok: true, value: null });
    expect(parseCollectGoOrderField('   ')).toEqual({ ok: true, value: null });
  });

  it('geeft een fout terug in plaats van te gooien', () => {
    const nl = parseCollectGoOrderField('bestelling van dinsdag');
    expect(nl.ok).toBe(false);
    if (!nl.ok) expect(nl.error).toContain('cijfers');
    const en = parseCollectGoOrderField('42', 'en');
    expect(en.ok).toBe(false);
    if (!en.ok) expect(en.error).toContain('digits');
    expect(parseCollectGoOrderField(12345678).ok).toBe(false);
  });

  it('bewaart de cijfers', () => {
    expect(parseCollectGoOrderField('40 288 042')).toEqual({ ok: true, value: '40288042' });
  });
});

describe('latestCollectGoOrders', () => {
  it('houdt per ordernummer enkel de nieuwste mail, ook met voorloopnullen', () => {
    const orders = [
      { id: 'nieuw', reservationNumber: '040288042' },
      { id: 'ander', reservationNumber: '51111111' },
      { id: 'oud', reservationNumber: '40288042' },
    ];
    expect(latestCollectGoOrders(orders).map((order) => order.id)).toEqual(['nieuw', 'ander']);
  });
});

describe('collectGoQuantityLabel', () => {
  it('toont stuks als aantal en gewicht zoals de mail het zegt', () => {
    expect(collectGoQuantityLabel({ quantity: 3, quantityText: null, unit: 'PIECE' })).toBe('3×');
    expect(collectGoQuantityLabel({ quantity: 1, quantityText: '1,2 kg', unit: 'WEIGHT' })).toBe('1,2 kg');
    expect(collectGoQuantityLabel({ quantity: 2, quantityText: null, unit: 'WEIGHT' })).toBe('2×');
  });
});
