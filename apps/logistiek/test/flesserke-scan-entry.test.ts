import { describe, expect, it } from 'vitest';
import {
  CAMERA_GONE_MS,
  MAX_SCAN_QUANTITY,
  SCAN_BURST,
  burstAdd,
  burstScan,
  cameraSaw,
  expiryDigitsFromIso,
  formatExpiryDigits,
  formatExpiryLong,
  formatExpiryShort,
  nextExpiryDigits,
  parseExpiryDigits,
  parseScanQuantity,
  scanStep,
  stepScanQuantity,
  type CameraMemory,
  type KeyBurst,
} from '@/lib/flesserke-scan-entry';

const TODAY = '2026-12-22';

/** Typt een tekst zoals een toetsenbord: telkens het hele veld na één toets. */
function type(text: string, start = ''): string {
  let digits = start;
  for (const char of text) digits = nextExpiryDigits(digits, formatExpiryDigits(digits) + char);
  return digits;
}

describe('de vervaldatum als cijfers', () => {
  it('zes cijfers zijn dag, maand en jaar: 150327 is 15/03/2027', () => {
    expect(parseExpiryDigits('150327', TODAY)).toEqual({ status: 'valid', iso: '2027-03-15', yearGuessed: false });
    expect(parseExpiryDigits('15032027', TODAY)).toEqual({ status: 'valid', iso: '2027-03-15', yearGuessed: false });
  });

  it('vier cijfers kiezen het eerstvolgende jaar, vandaag inbegrepen', () => {
    expect(parseExpiryDigits('1503', TODAY)).toEqual({ status: 'valid', iso: '2027-03-15', yearGuessed: true });
    expect(parseExpiryDigits('2212', TODAY)).toEqual({ status: 'valid', iso: '2026-12-22', yearGuessed: true });
    expect(parseExpiryDigits('3112', TODAY)).toEqual({ status: 'valid', iso: '2026-12-31', yearGuessed: true });
    // 29 februari: het eerstvolgende schrikkeljaar.
    expect(parseExpiryDigits('2902', TODAY)).toEqual({ status: 'valid', iso: '2028-02-29', yearGuessed: true });
  });

  it('een dag die niet bestaat, is ongeldig en rolt niet door', () => {
    expect(parseExpiryDigits('310227', TODAY)).toEqual({ status: 'invalid' });
    expect(parseExpiryDigits('290227', TODAY)).toEqual({ status: 'invalid' });
    expect(parseExpiryDigits('151327', TODAY)).toEqual({ status: 'invalid' });
    expect(parseExpiryDigits('000327', TODAY)).toEqual({ status: 'invalid' });
    expect(parseExpiryDigits('3104', TODAY)).toEqual({ status: 'invalid' });
    expect(parseExpiryDigits('290228', TODAY)).toEqual({ status: 'valid', iso: '2028-02-29', yearGuessed: false });
  });

  it('halverwege is nog niet fout, leeg is leeg', () => {
    expect(parseExpiryDigits('', TODAY)).toEqual({ status: 'empty' });
    for (const partial of ['1', '15', '150', '15032', '1503202']) {
      expect(parseExpiryDigits(partial, TODAY)).toEqual({ status: 'partial' });
    }
  });

  it('het veld zet de schuine strepen er zelf tussen', () => {
    expect(formatExpiryDigits('')).toBe('');
    expect(formatExpiryDigits('15')).toBe('15');
    expect(formatExpiryDigits('150')).toBe('15/0');
    expect(formatExpiryDigits('1503')).toBe('15/03');
    expect(formatExpiryDigits('150327')).toBe('15/03/27');
    expect(formatExpiryDigits('15032027')).toBe('15/03/2027');
  });

  it('typen, plakken en wissen', () => {
    expect(type('150327')).toBe('150327');
    // Een eigen streep na één cijfer vult aan met een nul: 1/3/27.
    expect(type('1/3/27')).toBe('010327');
    expect(parseExpiryDigits(type('1/3/27'), TODAY)).toMatchObject({ iso: '2027-03-01' });
    // Een streep die het veld al zette, nog eens typen verandert niets.
    expect(type('15/03/27')).toBe('150327');
    expect(nextExpiryDigits('', '15.03.2027')).toBe('15032027');
    expect(nextExpiryDigits('', '150320271')).toBe('15032027');
    // Backspace achteraan wist een cijfer, en de streep gaat mee weg.
    expect(nextExpiryDigits('1503', '15/0')).toBe('150');
    expect(nextExpiryDigits('150', '15/')).toBe('15');
    expect(formatExpiryDigits('15')).toBe('15');
    // Enkel de streep wissen (de cursor erachter) wist ook een cijfer; anders kwam ze meteen terug.
    expect(nextExpiryDigits('1503', '1503')).toBe('150');
  });

  it('"Zelfde als vorige" en de weergave', () => {
    expect(expiryDigitsFromIso('2027-03-15')).toBe('15032027');
    expect(parseExpiryDigits(expiryDigitsFromIso('2027-03-15'), TODAY)).toMatchObject({ iso: '2027-03-15' });
    expect(formatExpiryShort('2027-03-15')).toBe('15/03/2027');
    expect(formatExpiryLong('2027-03-15')).toMatch(/15 maart 2027/);
  });
});

describe('het aantal', () => {
  it('leest een geheel getal van 1 tot het maximum', () => {
    expect(parseScanQuantity('6')).toBe(6);
    expect(parseScanQuantity(' 12 ')).toBe(12);
    expect(parseScanQuantity('0')).toBeNull();
    expect(parseScanQuantity('')).toBeNull();
    expect(parseScanQuantity('1,5')).toBeNull();
    expect(parseScanQuantity(String(MAX_SCAN_QUANTITY + 1))).toBeNull();
  });

  it('min en plus blijven tussen 1 en het maximum', () => {
    expect(stepScanQuantity('1', 1)).toBe(2);
    expect(stepScanQuantity('1', -1)).toBe(1);
    expect(stepScanQuantity('', 1)).toBe(1);
    expect(stepScanQuantity('', -1)).toBe(1);
    expect(stepScanQuantity(String(MAX_SCAN_QUANTITY), 1)).toBe(MAX_SCAN_QUANTITY);
  });
});

describe('een scan terwijl er al een product open staat', () => {
  it('zonder kaart opent de code', () => {
    expect(scanStep(null, '5449000000996')).toEqual({ kind: 'open' });
  });

  it('dezelfde code telt er één bij', () => {
    expect(scanStep({ code: '5449000000996', quantity: 1, touched: false }, '5449000000996')).toEqual({
      kind: 'increment',
      quantity: 2,
    });
    expect(scanStep({ code: '5449000000996', quantity: 5, touched: true }, '5449000000996')).toEqual({
      kind: 'increment',
      quantity: 6,
    });
  });

  it('een andere code vervangt een lege kaart, maar niet een kaart met ingevulde waarden', () => {
    expect(scanStep({ code: '5449000000996', quantity: 1, touched: false }, '5410013108009')).toEqual({ kind: 'replace' });
    expect(scanStep({ code: '5449000000996', quantity: 3, touched: true }, '5410013108009')).toEqual({ kind: 'blocked' });
  });
});

/** Tikt een tekst in met de gegeven pauzes (ms) tussen de tekens, en geeft wat Enter daarna zegt. */
function typed(text: string, gaps: number | number[], enterGap?: number): string | null {
  const gapAt = (index: number) => (Array.isArray(gaps) ? gaps[index] : gaps);
  let burst: KeyBurst | null = null;
  let at = 1000;
  [...text].forEach((char, index) => {
    if (index > 0) at += gapAt(index - 1);
    burst = burstAdd(burst, char, at);
  });
  return burstScan(burst, at + (enterGap ?? (Array.isArray(gaps) ? 5 : gaps)));
}

describe('een scanner die in een ander veld tikt', () => {
  it('herkent een scanner aan het tempo', () => {
    expect(typed('5449000000996', 4)).toBe('5449000000996');
    expect(typed('5449000000996', SCAN_BURST.maxAverageGapMs)).toBe('5449000000996');
  });

  it('ook met een trage tussenpauze, zoals op een drukke pagina', () => {
    // Gemeten in de e2e-test tegen de dev-server: Playwright tikt, React rendert per toets.
    expect(typed('5449000000996', [20, 11, 11, 11, 35, 15, 30, 53, 8, 16, 41, 10])).toBe('5449000000996');
  });

  it('een mens die typt, is geen scan, ook niet snel', () => {
    expect(typed('150327', 120)).toBeNull();
    expect(typed('15032027', 60)).toBeNull();
    // Een pauze breekt de reeks: wat erna komt, is te kort.
    let burst: KeyBurst | null = null;
    burst = burstAdd(burst, '1', 0);
    burst = burstAdd(burst, '5', 20);
    burst = burstAdd(burst, '0', 20 + SCAN_BURST.maxGapMs + 1);
    burst = burstAdd(burst, '3', 120);
    expect(burst.chars).toBe('03');
    expect(burstScan(burst, 125)).toBeNull();
  });

  it('te kort of een trage Enter is geen scan', () => {
    expect(typed('12345', 4)).toBeNull();
    expect(typed('5449000000996', 4, SCAN_BURST.maxGapMs + 1)).toBeNull();
    expect(burstScan(null, 0)).toBeNull();
  });

  it('geeft de code zoals het scanveld ze zou bewaren', () => {
    expect(typed('vtk-0042', 3)).toBe('VTK-0042');
    expect(typed('cola;bak', 3)).toBeNull();
  });
});

describe('de camera, die blijft lopen', () => {
  it('telt een nieuwe code meteen', () => {
    expect(cameraSaw({}, 'A', 0)).toEqual({ memory: { A: 0 }, accept: true });
  });

  it('telt hetzelfde blik niet opnieuw zolang het in beeld blijft, ook met een gemist beeld ertussen', () => {
    let memory: CameraMemory = {};
    const accepted: number[] = [];
    // Vier beelden per seconde, drie seconden lang, met een gat van 750 ms.
    for (const at of [0, 250, 500, 750, 1500, 1750, 2000, 2250, 2500, 2750]) {
      const seen = cameraSaw(memory, 'A', at);
      memory = seen.memory;
      if (seen.accept) accepted.push(at);
    }
    expect(accepted).toEqual([0]);
  });

  it('telt hetzelfde product opnieuw wanneer het even uit beeld was', () => {
    let memory = cameraSaw({}, 'A', 0).memory;
    const again = cameraSaw(memory, 'A', CAMERA_GONE_MS);
    expect(again.accept).toBe(true);
    memory = again.memory;
    expect(cameraSaw(memory, 'A', CAMERA_GONE_MS + 250).accept).toBe(false);
  });

  it('houdt twee codes in beeld elk één keer bij, en vergeet wat lang weg is', () => {
    let memory: CameraMemory = {};
    const accepted: string[] = [];
    for (const [code, at] of [
      ['A', 0],
      ['B', 100],
      ['A', 250],
      ['B', 350],
    ] as const) {
      const seen = cameraSaw(memory, code, at);
      memory = seen.memory;
      if (seen.accept) accepted.push(code);
    }
    expect(accepted).toEqual(['A', 'B']);
    expect(Object.keys(cameraSaw(memory, 'C', 350 + CAMERA_GONE_MS).memory)).toEqual(['C']);
  });
});
