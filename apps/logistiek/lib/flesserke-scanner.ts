import type { BarcodeFormat } from '@zxing/browser';

/**
 * De streepjescodes die de camerascanner van het Flesserke leest (M2), in de
 * namen van `BarcodeDetector`. Enkel wat op een fles, een bak of een pak staat:
 * geen QR, zodat een affiche op de achtergrond geen product wordt.
 */
export const SCAN_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'code_128'] as const;

export type ScanFormat = (typeof SCAN_FORMATS)[number];

/** Dezelfde formaten in de namen van zxing (`BarcodeFormat`). */
export const ZXING_FORMAT_NAMES: Record<ScanFormat, keyof typeof BarcodeFormat> = {
  ean_13: 'EAN_13',
  ean_8: 'EAN_8',
  upc_a: 'UPC_A',
  upc_e: 'UPC_E',
  itf: 'ITF',
  code_128: 'CODE_128',
};

/** De formaten als waarden van zxing; de enum komt van wie zxing al laadde. */
export function zxingFormats(barcodeFormat: typeof BarcodeFormat): BarcodeFormat[] {
  return SCAN_FORMATS.map((format) => barcodeFormat[ZXING_FORMAT_NAMES[format]]);
}

export type ScanEngine = 'native' | 'zxing';

/**
 * Welke lezer de camera gebruikt. `nativeFormats` is wat
 * `BarcodeDetector.getSupportedFormats()` teruggaf, of `null` wanneer de
 * browser geen `BarcodeDetector` heeft (Safari op een iPhone).
 *
 * De browser zelf wanneer die minstens één van onze formaten leest; anders
 * zxing, dat pas dan geladen wordt. Zonder camera-API (geen https, of een
 * browser zonder `getUserMedia`) geen van beide.
 */
export function chooseScanEngine(nativeFormats: readonly string[] | null, hasCamera: boolean): ScanEngine | null {
  if (!hasCamera) return null;
  if (nativeFormats && SCAN_FORMATS.some((format) => nativeFormats.includes(format))) return 'native';
  return 'zxing';
}

/** De formaten die we aan `BarcodeDetector` vragen: enkel wat die ook kent. */
export function nativeScanFormats(nativeFormats: readonly string[] | null): ScanFormat[] {
  if (!nativeFormats) return [...SCAN_FORMATS];
  return SCAN_FORMATS.filter((format) => nativeFormats.includes(format));
}
