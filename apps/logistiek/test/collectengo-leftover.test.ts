import { describe, expect, it } from 'vitest';
import {
  contentUnitOption,
  leftoverBatchNote,
  leftoverHasCode,
  leftoverOrderLabel,
  leftoverTarget,
  newProductFromName,
  recentLeftoverOrders,
} from '@/lib/collectengo/leftover';
import { normalizeProductKey, type MatchCandidate } from '@/lib/collectengo/match';

const items: MatchCandidate[] = [
  { id: 'cola', name: 'Cola', brand: 'Coca-Cola', contentAmount: '1,5', contentUnit: 'L' },
  { id: 'bubbles', name: 'Choco Bubbles', brand: 'BONI', contentAmount: '750', contentUnit: 'g' },
  { id: 'chips', name: 'Chips paprika', brand: 'Lay’s', contentAmount: null, contentUnit: null },
];

describe('waar een product uit de bestelling landt', () => {
  it('een lijn die al een code kreeg, gaat daarheen', () => {
    expect(leftoverTarget({ productName: 'BONI Choco Bubbles 750g', flesserkeItemId: 'chips' }, items, new Map())).toEqual({
      kind: 'existing',
      itemId: 'chips',
      confidence: 'LINKED',
    });
  });

  it('daarna wat onthouden is, dan wat er exact op lijkt', () => {
    const remembered = new Map([[normalizeProductKey('LAY’S Paprika 250g'), 'chips']]);
    expect(leftoverTarget({ productName: 'LAY’S Paprika 250g', flesserkeItemId: null }, items, remembered)).toMatchObject({
      itemId: 'chips',
      confidence: 'REMEMBERED',
    });
    expect(leftoverTarget({ productName: 'BONI Choco Bubbles 750g', flesserkeItemId: null }, items, new Map())).toEqual({
      kind: 'existing',
      itemId: 'bubbles',
      confidence: 'EXACT',
    });
  });

  it('een lijn wiens item niet meer actief is, valt terug op het voorstel', () => {
    expect(leftoverTarget({ productName: 'BONI Choco Bubbles 750g', flesserkeItemId: 'weg' }, items, new Map())).toMatchObject({
      itemId: 'bubbles',
    });
  });

  it('zonder voorstel een nieuw product, voorgevuld uit de naam in de mail', () => {
    expect(leftoverTarget({ productName: 'EVERYDAY Zakdoeken 10x9st', flesserkeItemId: null }, items, new Map())).toEqual({
      kind: 'new',
      name: 'Zakdoeken',
      brand: 'EVERYDAY',
      contentAmount: '10x9',
      contentUnit: 'stuks',
    });
  });
});

describe('een nieuw product uit de naam in de mail', () => {
  it('splitst merk, naam en inhoud', () => {
    expect(newProductFromName('BONI Choco Bubbles 750g')).toEqual({
      name: 'Choco Bubbles',
      brand: 'BONI',
      contentAmount: '750',
      contentUnit: 'g',
    });
    expect(newProductFromName('Coca-Cola 6x1,5L')).toEqual({
      name: 'Coca-Cola',
      brand: '',
      contentAmount: '6x1,5',
      contentUnit: 'L',
    });
    expect(newProductFromName('Ijsbergsla')).toEqual({ name: 'Ijsbergsla', brand: '', contentAmount: '', contentUnit: '' });
  });

  it('kent de eenheden van de keuzelijst', () => {
    expect(contentUnitOption('KG')).toBe('kg');
    expect(contentUnitOption('cl')).toBe('cl');
    expect(contentUnitOption('st')).toBe('stuks');
    expect(contentUnitOption('doos')).toBe('');
    expect(contentUnitOption(null)).toBe('');
  });
});

describe('heeft een product van de bestelling al een code?', () => {
  const withCode = new Set(['cola']);
  it('ja wanneer het met zekerheid op een product met een code landt', () => {
    expect(leftoverHasCode({ kind: 'existing', itemId: 'cola', confidence: 'REMEMBERED' }, withCode)).toBe(true);
    expect(leftoverHasCode({ kind: 'existing', itemId: 'cola', confidence: 'LINKED' }, withCode)).toBe(true);
    expect(leftoverHasCode({ kind: 'existing', itemId: 'cola', confidence: 'EXACT' }, withCode)).toBe(true);
  });

  it('niet bij een voorstel op gelijkenis, een product zonder code of een nieuw product', () => {
    expect(leftoverHasCode({ kind: 'existing', itemId: 'cola', confidence: 'FUZZY' }, withCode)).toBe(false);
    expect(leftoverHasCode({ kind: 'existing', itemId: 'chips', confidence: 'EXACT' }, withCode)).toBe(false);
    expect(
      leftoverHasCode({ kind: 'new', name: 'Cola', brand: '', contentAmount: '', contentUnit: '' }, withCode)
    ).toBe(false);
  });
});

describe('de notitie van de lading', () => {
  it('noemt het evenement, anders de aanvraag, en het reservatienummer', () => {
    expect(leftoverBatchNote({ reservationNumber: '40288042', eventName: 'Livecantus', reservationName: 'Cantus' })).toBe(
      'Overschot Livecantus, C&G 40288042'
    );
    expect(leftoverBatchNote({ reservationNumber: '40288042', eventName: null, reservationName: 'BBQ Sport' })).toBe(
      'Overschot BBQ Sport, C&G 40288042'
    );
    expect(leftoverBatchNote({ reservationNumber: '40288042', eventName: null, reservationName: '  ' })).toBe(
      'Overschot C&G 40288042'
    );
  });
});

describe('de bestellingen in de keuzelijst van de scanner', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  const day = (offset: number) => new Date(now.getTime() + offset * 24 * 60 * 60 * 1000);
  const order = (id: string, reservationNumber: string, pickupOffset: number | null, receivedOffset: number) => ({
    id,
    reservationNumber,
    pickupFrom: pickupOffset === null ? null : day(pickupOffset),
    receivedAt: day(receivedOffset),
  });

  it('de laatste zestig dagen, de recentste eerst, per nummer enkel de nieuwste mail', () => {
    const shown = recentLeftoverOrders(
      [
        order('oud', '11111111', -70, -72),
        order('cantus', '22222222', -3, -5),
        order('bbq-v1', '33333333', -1, -4),
        order('bbq-v2', '033333333', -1, -2),
        order('zonder-afhaal', '44444444', null, -10),
        order('zonder-afhaal-oud', '55555555', null, -61),
        order('komt-nog', '66666666', 2, -1),
      ],
      now
    );
    expect(shown.map((o) => o.id)).toEqual(['komt-nog', 'bbq-v2', 'cantus', 'zonder-afhaal']);
  });

  it('een label met de activiteit, het afhaalmoment en het nummer', () => {
    const label = leftoverOrderLabel({
      reservationNumber: '40288042',
      eventName: 'Livecantus',
      reservationName: null,
      pickupFrom: new Date('2026-12-16T15:00:00Z'),
      receivedAt: new Date('2026-12-14T09:00:00Z'),
    });
    expect(label).toMatch(/^Livecantus, afhalen .*16 dec.*, 40288042$/);
    expect(
      leftoverOrderLabel({
        reservationNumber: '40288042',
        eventName: null,
        reservationName: null,
        pickupFrom: null,
        receivedAt: new Date('2026-12-14T09:00:00Z'),
      })
    ).toMatch(/^Zonder evenement, mail van .*14 dec.*, 40288042$/);
  });
});
