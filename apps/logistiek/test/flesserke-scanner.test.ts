import { describe, expect, it } from 'vitest';
import { BarcodeFormat } from '@zxing/browser';
import {
  SCAN_FORMATS,
  chooseScanEngine,
  nativeScanFormats,
  zxingFormats,
} from '@/lib/flesserke-scanner';

describe('chooseScanEngine', () => {
  it('gebruikt de browser zelf wanneer die onze formaten leest (Chrome op Android)', () => {
    expect(chooseScanEngine(['qr_code', 'ean_13', 'ean_8'], true)).toBe('native');
  });

  it('valt terug op zxing zonder BarcodeDetector (Safari op een iPhone)', () => {
    expect(chooseScanEngine(null, true)).toBe('zxing');
  });

  it('valt terug op zxing wanneer BarcodeDetector geen enkel formaat van ons kent', () => {
    expect(chooseScanEngine([], true)).toBe('zxing');
    expect(chooseScanEngine(['qr_code', 'aztec'], true)).toBe('zxing');
  });

  it('heeft geen camera zonder camera-API (geen https)', () => {
    expect(chooseScanEngine(null, false)).toBeNull();
    expect(chooseScanEngine(['ean_13'], false)).toBeNull();
  });
});

describe('nativeScanFormats', () => {
  it('vraagt enkel wat de browser kent', () => {
    expect(nativeScanFormats(['qr_code', 'ean_13', 'code_128'])).toEqual(['ean_13', 'code_128']);
  });

  it('vraagt alles wanneer de browser niet zegt wat hij kent', () => {
    expect(nativeScanFormats(null)).toEqual([...SCAN_FORMATS]);
  });
});

describe('zxingFormats', () => {
  it('zet elk formaat om naar het formaat van zxing', () => {
    expect(zxingFormats(BarcodeFormat)).toEqual([
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
      BarcodeFormat.ITF,
      BarcodeFormat.CODE_128,
    ]);
  });

  it('laat geen formaat zonder tegenhanger achter', () => {
    expect(zxingFormats(BarcodeFormat).every((value) => typeof value === 'number')).toBe(true);
    expect(zxingFormats(BarcodeFormat)).not.toContain(BarcodeFormat.QR_CODE);
  });
});
