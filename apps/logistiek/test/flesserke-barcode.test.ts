import { describe, expect, it } from 'vitest';
import { gtinCheckDigitValid, normalizeBarcode, searchScanItems } from '@/lib/flesserke-barcode';

describe('normalizeBarcode', () => {
  it('neemt wat een scanner of een hand intikt', () => {
    expect(normalizeBarcode('5449000000996')).toBe('5449000000996');
    expect(normalizeBarcode(' 5449 000 000 996 \n')).toBe('5449000000996');
    expect(normalizeBarcode('vtk-0042')).toBe('VTK-0042');
  });

  it('weigert wat geen code is', () => {
    expect(normalizeBarcode('')).toBeNull();
    expect(normalizeBarcode('123')).toBeNull();
    expect(normalizeBarcode('cola; bak')).toBeNull();
    expect(normalizeBarcode('1'.repeat(49))).toBeNull();
  });
});

describe('gtinCheckDigitValid', () => {
  it('kent het controlecijfer van EAN-13, EAN-8, UPC-A en ITF-14', () => {
    expect(gtinCheckDigitValid('5449000000996')).toBe(true); // Coca-Cola
    expect(gtinCheckDigitValid('5449000000997')).toBe(false);
    expect(gtinCheckDigitValid('96385074')).toBe(true);
    expect(gtinCheckDigitValid('036000291452')).toBe(true);
    expect(gtinCheckDigitValid('15449000000993')).toBe(true);
  });

  it('zegt niets over een code die geen GTIN is', () => {
    expect(gtinCheckDigitValid('VTK-0042')).toBeNull();
    expect(gtinCheckDigitValid('12345')).toBeNull();
  });
});

describe('searchScanItems', () => {
  const items = [
    { id: 'a', name: 'Cola 1,5 L', brand: 'Coca-Cola', content: null },
    { id: 'b', name: 'Cola zero', brand: null, content: '33 cl' },
    { id: 'c', name: 'Crème fraîche', brand: 'Boni', content: '200 ml' },
  ];

  it('zoekt op elk woord in naam, merk en inhoud, zonder accenten', () => {
    expect(searchScanItems(items, 'cola').map((i) => i.id)).toEqual(['a', 'b']);
    expect(searchScanItems(items, 'cola 33').map((i) => i.id)).toEqual(['b']);
    expect(searchScanItems(items, 'creme boni').map((i) => i.id)).toEqual(['c']);
    expect(searchScanItems(items, '   ')).toEqual([]);
  });
});
