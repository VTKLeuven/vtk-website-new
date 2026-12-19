// Puur, zonder server-only: de scanner in de browser en de tests gebruiken dit ook.

/**
 * Een gescande streepjescode in de vorm waarop ze bewaard en opgezocht wordt
 * (M2), of null als het er geen is.
 *
 * Een USB- of bluetoothscanner gedraagt zich als een toetsenbord: hij typt de
 * code en een Enter. Wat er dan in het veld staat, kan spaties of een
 * prefix-teken van de scanner bevatten. Producten in de winkel dragen een EAN-13,
 * EAN-8 of UPC-A (enkel cijfers); een bak soms een ITF-14. Een Code 128 met
 * letters laten we ook toe, zodat een eigen etiket werkt.
 */
export function normalizeBarcode(input: string): string | null {
  const code = input.trim().replace(/\s+/g, '').toUpperCase();
  if (!/^[0-9A-Z\-.]{4,48}$/.test(code)) return null;
  return code;
}

/**
 * Klopt het controlecijfer van een EAN-8, UPC-A, EAN-13 of ITF-14? Een code met
 * een ander aantal cijfers of met letters kan het niet zeggen en geeft null.
 *
 * Enkel om een verkeerd ingetikte code te melden; een code met een fout
 * controlecijfer wordt niet geweigerd (een eigen etiket heeft er geen).
 */
export function gtinCheckDigitValid(code: string): boolean | null {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return null;
  const digits = code.split('').map(Number);
  const check = digits.pop()!;
  // Van rechts naar links, beginnend bij het cijfer naast het controlecijfer: x3, x1, x3, ...
  const sum = digits.reverse().reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

export type ScanItem = { id: string; name: string; brand: string | null; content: string | null };

/** Zoeken in de keuzelijst bij een onbekende code: elk woord moet ergens in naam, merk of inhoud staan. */
export function searchScanItems<T extends ScanItem>(items: T[], query: string, limit = 8): T[] {
  const words = query
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return [];
  const haystack = (item: T) =>
    [item.brand, item.name, item.content]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  return items.filter((item) => words.every((word) => haystack(item).includes(word))).slice(0, limit);
}
