import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { zipSync } from 'fflate';
import {
  safeFileName,
  type CollectGoSheetOrder,
  type MaterialListSheet,
  type WeekDownloadFormat,
} from '@/lib/material-list';

/**
 * De materiaallijsten van een week als PDF of zip (M15, D3).
 *
 * Getekend met `pdf-lib` en niet afgedrukt door een headless browser: dat is een
 * zware nieuwe afhankelijkheid in de image. De opmaak is daardoor een tweede
 * keer geschreven, maar de inhoud niet: kop, gegevens en regels komen uit
 * `materialListSheet`, net als op de afdruk in de browser (`print-sheet.tsx`).
 *
 * Zwart-wit en zonder huisstijlkleuren: dit gaat naar de printer in de loods.
 */

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 48;
const CONTENT_WIDTH = A4[0] - 2 * MARGIN;

const INK = rgb(0.04, 0.06, 0.12);
const MUTED = rgb(0.36, 0.4, 0.5);
const RULE = rgb(0.6, 0.63, 0.7);
const HAIRLINE = rgb(0.82, 0.84, 0.88);

type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont };

/**
 * De standaardfonts van PDF kennen enkel WinAnsi (Latijns schrift met accenten).
 * Een emoji of een ander schrift in een evenementnaam laat `drawText` gooien;
 * zo'n teken valt weg in plaats van een PDF die niet gemaakt wordt. Enkel een
 * teken dat helemaal niet te tonen is: accenten en € staan erin.
 */
function makeSanitizer(font: PDFFont): (text: string) => string {
  const supported = new Set(font.getCharacterSet());
  return (text: string) =>
    Array.from(text.normalize('NFC').replace(/[\r\n\t]+/g, ' '))
      .map((char) => {
        const code = char.codePointAt(0)!;
        if (supported.has(code)) return char;
        if (char === '→') return '->';
        if (char === '‘' || char === '’') return "'";
        return '';
      })
      .join('')
      .replace(/ {2,}/g, ' ')
      .trim();
}

/** Woorden op regels van hoogstens `width`; een te lang woord wordt geknipt. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let current = '';
  const fits = (value: string) => font.widthOfTextAtSize(value, size) <= width;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word;
    if (fits(candidate)) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    let rest = word;
    while (!fits(rest)) {
      let cut = rest.length - 1;
      while (cut > 1 && !fits(rest.slice(0, cut))) cut -= 1;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    current = rest;
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

/** Eén regel, met een beletselteken wanneer ze niet past. */
function fitLine(text: string, font: PDFFont, size: number, width: number): string {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let cut = text.length;
  while (cut > 1 && font.widthOfTextAtSize(`${text.slice(0, cut).trimEnd()}…`, size) > width) cut -= 1;
  return `${text.slice(0, cut).trimEnd()}…`;
}

/** Kolommen van de tabellen, in punten vanaf de linkermarge. */
const COL = {
  klaar: 0,
  mee: 30,
  terug: 60,
  check: 30,
  qtyRight: 128,
  name: 140,
  /** Bij flesserke schuiven aantal en naam op voor de lijn naast Terug. */
  flesserkeShift: 44,
  location: CONTENT_WIDTH - 86,
};
const BOX = 9;

/** Eén blad (of meer, bij een lange lijst) per aanvraag, in `doc`. */
class SheetWriter {
  private page!: PDFPage;
  private y = 0;
  private readonly clean: (text: string) => string;

  constructor(
    private readonly doc: PDFDocument,
    private readonly fonts: Fonts,
    private readonly sheet: MaterialListSheet
  ) {
    this.clean = makeSanitizer(fonts.regular);
  }

  private text(
    value: string,
    x: number,
    y: number,
    size: number,
    font: PDFFont = this.fonts.regular,
    color = INK
  ) {
    this.page.drawText(this.clean(value), { x: MARGIN + x, y, size, font, color });
  }

  private rightText(value: string, right: number, y: number, size: number, font: PDFFont, color = INK) {
    const clean = this.clean(value);
    const width = font.widthOfTextAtSize(clean, size);
    this.page.drawText(clean, { x: MARGIN + right - width, y, size, font, color });
  }

  private hline(y: number, color = HAIRLINE, thickness = 0.5) {
    this.page.drawLine({
      start: { x: MARGIN, y },
      end: { x: MARGIN + CONTENT_WIDTH, y },
      thickness,
      color,
    });
  }

  private box(x: number, top: number, checked = false) {
    this.page.drawRectangle({
      x: MARGIN + x,
      y: top - BOX,
      width: BOX,
      height: BOX,
      borderColor: INK,
      borderWidth: 0.7,
    });
    if (checked) {
      // Hetzelfde vinkje als `CheckBox` in print-checks.tsx.
      const ox = MARGIN + x;
      const oy = top - BOX;
      this.page.drawLine({ start: { x: ox + 1.8, y: oy + 4.6 }, end: { x: ox + 3.8, y: oy + 2.2 }, thickness: 1.2, color: INK });
      this.page.drawLine({ start: { x: ox + 3.8, y: oy + 2.2 }, end: { x: ox + 7.6, y: oy + 7.2 }, thickness: 1.2, color: INK });
    }
  }

  private newPage(continued: boolean) {
    this.page = this.doc.addPage(A4);
    this.y = A4[1] - MARGIN;
    if (continued) {
      const { bold, regular } = this.fonts;
      const room = CONTENT_WIDTH - regular.widthOfTextAtSize(this.clean(this.sheet.pickup), 9) - 16;
      const suffix = ' (vervolg)';
      const title = fitLine(this.clean(this.sheet.title), bold, 10, room - bold.widthOfTextAtSize(suffix, 10));
      this.text(`${title}${suffix}`, 0, this.y - 10, 10, bold);
      this.rightText(this.sheet.pickup, CONTENT_WIDTH, this.y - 10, 9, regular, MUTED);
      this.y -= 18;
      this.hline(this.y, RULE, 0.8);
      this.y -= 8;
    }
  }

  /** Begint een nieuw blad wanneer `height` er niet meer op past. */
  private ensure(height: number, onBreak?: () => void) {
    if (this.y - height >= MARGIN) return;
    this.newPage(true);
    onBreak?.();
  }

  private header() {
    const { bold, regular } = this.fonts;
    this.text('VTK LOGISTIEK · KLAARZETLIJST', 0, this.y - 8, 7.5, bold, MUTED);
    this.rightText(this.sheet.pickup, CONTENT_WIDTH, this.y - 8, 10, bold);
    this.rightText(this.sheet.returns, CONTENT_WIDTH, this.y - 21, 9.5, regular, MUTED);
    // De titel wijkt voor de datums rechts.
    const titleWidth = CONTENT_WIDTH - 200;
    const titleLines = wrap(this.clean(this.sheet.title), bold, 18, titleWidth);
    let y = this.y - 30;
    for (const line of titleLines) {
      this.text(line, 0, y, 18, bold);
      y -= 21;
    }
    this.y = Math.min(y + 9, this.y - 30);
    this.hline(this.y, RULE, 0.8);
    this.y -= 14;
  }

  private facts() {
    const { regular, bold } = this.fonts;
    const half = CONTENT_WIDTH / 2;
    const facts = this.sheet.facts;
    for (let i = 0; i < facts.length; i += 2) {
      const row = facts.slice(i, i + 2);
      let rowHeight = 0;
      row.forEach((fact, column) => {
        const x = column * half;
        const labelWidth = regular.widthOfTextAtSize(fact.label, 9) + 6;
        const lines = wrap(this.clean(fact.value), bold, 9, half - labelWidth - 12);
        this.text(fact.label, x, this.y - 9, 9, regular, MUTED);
        lines.forEach((line, index) => this.text(line, x + labelWidth, this.y - 9 - index * 11.5, 9, bold));
        rowHeight = Math.max(rowHeight, lines.length * 11.5);
      });
      this.y -= rowHeight + 2;
    }
  }

  private tableHead(kind: 'material' | 'flesserke' | 'collectgo') {
    const { bold, regular } = this.fonts;
    this.ensure(40);
    const base = this.y - 10;
    this.text('Klaar', COL.klaar, base, 7.5, bold);
    this.text('Mee', COL.mee + 1, base, 7.5, bold);
    // Collect&Go komt niet terug in een rek: enkel Klaar en Mee (M10).
    if (kind !== 'collectgo') this.text('Terug', COL.terug, base, 7.5, bold);
    if (kind === 'flesserke') {
      this.text('(ongeopend)', COL.terug + 22, base, 7.5, regular, MUTED);
    }
    const shift = kind === 'flesserke' ? COL.flesserkeShift : 0;
    this.rightText('Aantal', COL.qtyRight + shift, base, 9, bold);
    const title = { material: 'Materiaal', flesserke: 'Flesserke', collectgo: 'Product' }[kind];
    this.text(title, COL.name + shift, base, 9, bold);
    if (kind === 'material') this.text('Plaats', COL.location, base, 9, bold);
    if (kind === 'collectgo') this.text('Categorie', COL.location, base, 9, bold);
    this.y -= 15;
    this.hline(this.y, RULE, 0.8);
  }

  private materialTable() {
    const { regular, bold, italic } = this.fonts;
    const nameWidth = COL.location - COL.name - 10;
    this.y -= 10;
    this.tableHead('material');
    for (const row of this.sheet.material) {
      const nameLines = wrap(this.clean(row.name), regular, 10, nameWidth);
      const noteLines = row.notes.flatMap((note) => wrap(this.clean(note), italic, 8.5, nameWidth));
      const locationLines = row.location ? wrap(this.clean(row.location), regular, 9.5, 86) : [];
      const height =
        Math.max(nameLines.length * 12.5 + noteLines.length * 10.5, locationLines.length * 12, 14) + 8;
      this.ensure(height, () => this.tableHead('material'));
      const top = this.y - 5;
      this.box(COL.klaar + 8, top, row.prepared);
      this.box(COL.mee + 6, top);
      this.box(COL.terug + 6, top);
      this.rightText(`${row.quantity}×`, COL.qtyRight, top - 9, 10, bold);
      let y = top - 9;
      for (const line of nameLines) {
        this.text(line, COL.name, y, 10);
        y -= 12.5;
      }
      for (const line of noteLines) {
        this.text(line, COL.name, y + 1.5, 8.5, italic, MUTED);
        y -= 10.5;
      }
      locationLines.forEach((line, index) => this.text(line, COL.location, top - 9 - index * 12, 9.5));
      this.y -= height;
      this.hline(this.y);
    }
  }

  private flesserkeTable() {
    const { regular, bold } = this.fonts;
    const shift = COL.flesserkeShift;
    const nameWidth = CONTENT_WIDTH - COL.name - shift;
    this.y -= 14;
    this.tableHead('flesserke');
    for (const row of this.sheet.flesserke) {
      const nameLines = wrap(this.clean(row.name), regular, 10, nameWidth);
      const height = Math.max(nameLines.length * 12.5, 14) + 8;
      this.ensure(height, () => this.tableHead('flesserke'));
      const top = this.y - 5;
      this.box(COL.klaar + 8, top);
      this.box(COL.mee + 6, top);
      this.box(COL.terug + 6, top);
      // Bij flesserke: naast Terug een lijn voor het aantal ongeopend.
      this.page.drawLine({
        start: { x: MARGIN + COL.terug + 19, y: top - BOX },
        end: { x: MARGIN + COL.terug + 60, y: top - BOX },
        thickness: 0.7,
        color: INK,
      });
      this.rightText(`${row.quantity}×`, COL.qtyRight + shift, top - 9, 10, bold);
      nameLines.forEach((line, index) => this.text(line, COL.name + shift, top - 9 - index * 12.5, 10));
      this.y -= height;
      this.hline(this.y);
    }
  }

  /**
   * Eén bestelling van Collect&Go (M10), onder een eigen kop en los van het
   * flesserke: de producten tellen niet als voorraad. Dezelfde rijen als op de
   * afdruk in de browser (`collectGoSheetOrders`).
   */
  private collectGoTable(order: CollectGoSheetOrder) {
    const { regular, bold } = this.fonts;
    const nameWidth = COL.location - COL.name - 10;
    this.y -= 14;
    // De kop en minstens één regel samen: geen kop alleen onderaan een blad.
    this.ensure(56);
    const label = 'Collect&Go: ';
    const labelWidth = bold.widthOfTextAtSize(label, 9.5);
    this.text(label, 0, this.y - 10, 9.5, bold);
    const caption = fitLine(this.clean(order.label), regular, 9.5, CONTENT_WIDTH - labelWidth);
    this.text(caption, labelWidth, this.y - 10, 9.5, regular, MUTED);
    this.y -= 14;
    this.tableHead('collectgo');
    for (const row of order.rows) {
      const nameLines = wrap(this.clean(row.name), regular, 10, nameWidth);
      const categoryLines = row.category ? wrap(this.clean(row.category), regular, 8.5, 86) : [];
      const height = Math.max(nameLines.length * 12.5, categoryLines.length * 10.5, 14) + 8;
      this.ensure(height, () => this.tableHead('collectgo'));
      const top = this.y - 5;
      this.box(COL.klaar + 8, top);
      this.box(COL.mee + 6, top);
      this.rightText(row.quantity, COL.qtyRight, top - 9, 10, bold);
      nameLines.forEach((line, index) => this.text(line, COL.name, top - 9 - index * 12.5, 10));
      categoryLines.forEach((line, index) =>
        this.text(line, COL.location, top - 9 - index * 10.5, 8.5, regular, MUTED)
      );
      this.y -= height;
      this.hline(this.y);
    }
  }

  private notes() {
    const { regular, bold } = this.fonts;
    if (this.sheet.notes.length > 0) this.y -= 8;
    for (const note of this.sheet.notes) {
      const label = `${note.label}: `;
      const labelWidth = bold.widthOfTextAtSize(label, 9.5);
      const lines = wrap(this.clean(note.text), regular, 9.5, CONTENT_WIDTH - labelWidth);
      this.ensure(lines.length * 12 + 6);
      this.text(label, 0, this.y - 10, 9.5, bold);
      lines.forEach((line, index) => this.text(line, labelWidth, this.y - 10 - index * 12, 9.5));
      this.y -= lines.length * 12 + 4;
    }
  }

  private signatures() {
    const { regular } = this.fonts;
    this.ensure(64);
    this.y -= 26;
    const half = CONTENT_WIDTH / 2;
    this.text('Klaargezet door', 0, this.y, 9.5, regular, MUTED);
    this.text('Afgehaald door (naam + handtekening)', half + 12, this.y, 9.5, regular, MUTED);
    const lineY = this.y - 26;
    for (const [from, to] of [
      [0, half - 12],
      [half + 12, CONTENT_WIDTH],
    ]) {
      this.page.drawLine({
        start: { x: MARGIN + from, y: lineY },
        end: { x: MARGIN + to, y: lineY },
        thickness: 0.7,
        color: INK,
      });
    }
    this.y = lineY;
  }

  write() {
    this.newPage(false);
    this.header();
    this.facts();
    if (this.sheet.material.length > 0) this.materialTable();
    if (this.sheet.flesserke.length > 0) this.flesserkeTable();
    for (const order of this.sheet.collectGo) this.collectGoTable(order);
    this.notes();
    this.signatures();
  }
}

async function newDocument(title: string): Promise<{ doc: PDFDocument; fonts: Fonts }> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('VTK Logistiek');
  doc.setProducer('VTK Logistiek');
  const fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
  };
  return { doc, fonts };
}

/** Alle lijsten na elkaar in één PDF; elke aanvraag begint op een nieuw blad. */
export async function materialListsPdf(sheets: MaterialListSheet[], title: string): Promise<Uint8Array> {
  const { doc, fonts } = await newDocument(title);
  for (const sheet of sheets) new SheetWriter(doc, fonts, sheet).write();
  return doc.save();
}

/** De naam van de losse PDF van één lijst, met de volgorde van de stapel ervoor. */
export function sheetFileName(sheet: MaterialListSheet, index: number): string {
  return `${String(index + 1).padStart(2, '0')} ${safeFileName(sheet.title)}.pdf`;
}

export type WeekDownload = {
  body: Uint8Array;
  contentType: 'application/pdf' | 'application/zip';
  fileName: string;
};

/**
 * De download zoals ingesteld (D3). `stem` is de naam zonder extensie, bv.
 * "materiaallijsten-2026-12-21".
 */
export async function buildWeekDownload(
  sheets: MaterialListSheet[],
  format: WeekDownloadFormat,
  stem: string,
  title: string
): Promise<WeekDownload> {
  if (format === 'PDF') {
    return { body: await materialListsPdf(sheets, title), contentType: 'application/pdf', fileName: `${stem}.pdf` };
  }

  const files: Record<string, Uint8Array> = {};
  const singlesDir = format === 'BOTH' ? 'per aanvraag/' : '';
  if (format === 'BOTH') files[`${stem}.pdf`] = await materialListsPdf(sheets, title);
  for (const [index, sheet] of sheets.entries()) {
    files[`${singlesDir}${sheetFileName(sheet, index)}`] = await materialListsPdf([sheet], sheet.title);
  }
  // Niet opnieuw comprimeren: een PDF van pdf-lib is al gecomprimeerd.
  const body = zipSync(
    Object.fromEntries(Object.entries(files).map(([name, data]) => [name, [data, { level: 0 }]])),
    { mtime: new Date() }
  );
  return { body, contentType: 'application/zip', fileName: `${stem}.zip` };
}

