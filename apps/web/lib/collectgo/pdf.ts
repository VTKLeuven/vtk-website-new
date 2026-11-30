import "server-only";

import type { PdfTextItem } from "./receipts";

/**
 * De tekst van een kasticket-PDF, per bladzijde, met de positie van elk stuk.
 * Zelfde aanpak als de kaften van Bakske (`lib/magazineCover.ts`): pdf.js in
 * Node, `pdfjs-dist` in `serverExternalPackages`. Een kasticket heeft geen
 * ingesloten lettertypes nodig om tekst te lezen, dus zonder
 * `standardFontDataUrl`; de waarschuwing daarover zwijgt met `verbosity: 0`.
 */
export async function receiptPdfText(bytes: Uint8Array, maxPages = 10): Promise<PdfTextItem[][]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // pdf.js neemt de buffer over; een kopie houdt het origineel bruikbaar voor de upload.
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, verbosity: 0 }).promise;
  try {
    const pages: PdfTextItem[][] = [];
    for (let number = 1; number <= Math.min(pdf.numPages, maxPages); number += 1) {
      const page = await pdf.getPage(number);
      try {
        const content = await page.getTextContent();
        const items: PdfTextItem[] = [];
        for (const item of content.items) {
          if (!("str" in item) || !item.str.trim()) continue;
          items.push({ str: item.str, x: item.transform[4], y: item.transform[5] });
        }
        pages.push(items);
      } finally {
        page.cleanup();
      }
    }
    return pages;
  } finally {
    await pdf.destroy();
  }
}
