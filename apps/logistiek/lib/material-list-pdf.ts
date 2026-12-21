import {
  PDFDocument,
  StandardFonts,
  LineCapStyle,
  rgb,
  setCharacterSpacing,
  type PDFFont,
  type PDFPage,
  type RGB,
} from 'pdf-lib';
import { zipSync } from 'fflate';
import {
  safeFileName,
  type MaterialListSheet,
  type SheetNote,
  type WeekDownloadFormat,
} from '@/lib/material-list';
import {
  CHECK_LABELS,
  NOTE_BY_LABEL,
  NOTES_LABEL,
  printedAtLabel,
  SHEET_KIND,
  SHEET_MM,
  SIGNATURE_FIELDS,
  sheetFactRows,
  sheetReference,
  sheetSections,
  type SheetFact,
  type SheetSection,
  type SheetSectionRow,
} from '@/lib/material-list-layout';
import { VTK_LOGO_PATH, VTK_LOGO_SIZE } from '@/lib/vtk-logo';

/**
 * De materiaallijsten van een week als PDF of zip (M15, D3).
 *
 * Getekend met `pdf-lib` en niet afgedrukt door een headless browser: dat is een
 * zware nieuwe afhankelijkheid in de image. De opmaak is daardoor een tweede
 * keer geschreven, maar de inhoud niet en de vorm evenmin: kop, gegevens en
 * regels komen uit `materialListSheet`, secties, kolommen en maten uit
 * `lib/material-list-layout.ts`, net als op de afdruk in de browser
 * (`print-sheet.tsx`, `print-parts.tsx`, `app/design/print.css`). Verander je
 * daar iets aan de vorm, teken het dan hier mee (M27).
 *
 * Inkt op wit, zoals uit de printer in de loods: de tinten zijn die van
 * `--sheet-*` in `theme.css`, met enkel het geel onder de titel als accent.
 * Helvetica en niet Inter: de standaardfonts van PDF hoeven niet ingebed te
 * worden.
 */

const PT_PER_MM = 72 / 25.4;
const mm = (value: number) => value * PT_PER_MM;

const PAGE: [number, number] = [mm(SHEET_MM.pageWidth), mm(SHEET_MM.pageHeight)];
const LEFT = mm(SHEET_MM.marginX);
const CONTENT_WIDTH = PAGE[0] - 2 * LEFT;
const TOP = PAGE[1] - mm(SHEET_MM.marginTop);

/** De voetregel staat op elke pagina; de inhoud stopt erboven. */
const FOOTER_BASELINE = mm(SHEET_MM.marginBottom) + mm(0.6);
const FOOTER_SIZE = 7;
const FOOTER_RULE = FOOTER_BASELINE + FOOTER_SIZE + mm(1.6);
const CONTENT_BOTTOM = FOOTER_RULE + mm(4);

/** De tinten van `--sheet-*` in theme.css. */
function hex(value: string): RGB {
  const n = Number.parseInt(value.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
const INK = hex('#0a0f1f');
const BODY = hex('#2b3448');
const MUTED = hex('#4d566b');
const HAIRLINE = hex('#a9afbc');
const GUIDE = hex('#8d94a3');
const ACCENT = hex('#ffd23f');

const HAIR = 0.6;
const STRONG = 1;

type Fonts = { regular: PDFFont; bold: PDFFont };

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

/**
 * Woorden op regels van hoogstens `width`; een te lang woord wordt geknipt.
 * `firstWidth` is de breedte van de eerste regel, wanneer er iets voor staat
 * (het label van een nota).
 */
function wrap(text: string, font: PDFFont, size: number, width: number, firstWidth = width): string[] {
  const lines: string[] = [];
  let current = '';
  const room = () => (lines.length === 0 ? firstWidth : width);
  const fits = (value: string) => font.widthOfTextAtSize(value, size) <= room();
  // Enkel op een gewone spatie: een vaste spatie (`keepNumbersTogether`) houdt samen.
  for (const word of text.split(/[ \t\r\n]+/).filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word;
    if (fits(candidate)) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      current = '';
    }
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

/** De basislijn van een regel tekst in een regelvak van `lineHeight`, zoals CSS het tekent. */
function baseline(lineTop: number, size: number, lineHeight: number): number {
  return lineTop - (lineHeight - size) / 2 - size * 0.78;
}

/** Kolommen van een sectie, van links naar rechts: aantal, naam, plaats, notities, vakjes. */
type Columns = {
  quantity: { x: number; w: number };
  name: { x: number; w: number };
  detail: { x: number; w: number } | null;
  notes: { x: number; w: number };
  checks: Array<{ x: number; w: number; kind: 'box' | 'unopened' }>;
};

function sectionColumns(section: SheetSection): Columns {
  const checkWidths: Array<{ w: number; kind: 'box' | 'unopened' }> = [
    { w: mm(SHEET_MM.check), kind: 'box' },
    { w: mm(SHEET_MM.check), kind: 'box' },
  ];
  if (section.checks === 'all') checkWidths.push({ w: mm(SHEET_MM.check), kind: 'box' });
  if (section.checks === 'unopened') checkWidths.push({ w: mm(SHEET_MM.checkUnopened), kind: 'unopened' });
  const checksWidth = checkWidths.reduce((sum, check) => sum + check.w, 0);
  const quantity = { x: 0, w: mm(SHEET_MM.quantity) };
  const detailWidth = section.detailLabel ? mm(SHEET_MM.detail) : 0;
  const notesWidth = mm(SHEET_MM.notes);
  const nameWidth = CONTENT_WIDTH - quantity.w - detailWidth - notesWidth - checksWidth;
  const name = { x: quantity.w, w: nameWidth };
  const detail = section.detailLabel ? { x: name.x + name.w, w: detailWidth } : null;
  const notes = { x: name.x + name.w + detailWidth, w: notesWidth };
  let x = notes.x + notes.w;
  const checks = checkWidths.map((check) => {
    const column = { x, ...check };
    x += check.w;
    return column;
  });
  return { quantity, name, detail, notes, checks };
}

/** De padding van een cel, zoals `.sheet-table td`. */
const CELL_X = mm(2);
const CELL_TOP = mm(2.2);
const CELL_BOTTOM = mm(2);
const ROW_TEXT = { size: 10, line: 13 };
const NOTE_TEXT = { size: 8.5, line: 11.05 };
const LABEL = { size: 6.5, spacing: 0.12 };

/** Eén blad (of meer, bij een lange lijst) per aanvraag, in `doc`. */
class SheetWriter {
  private page!: PDFPage;
  private readonly pages: PDFPage[] = [];
  private y = 0;
  private readonly clean: (text: string) => string;
  private readonly reference: string;

  constructor(
    private readonly doc: PDFDocument,
    private readonly fonts: Fonts,
    private readonly sheet: MaterialListSheet,
    private readonly printedAt: Date
  ) {
    this.clean = makeSanitizer(fonts.regular);
    this.reference = sheetReference(sheet);
  }

  // --- Tekenen -------------------------------------------------------------

  private text(value: string, x: number, y: number, size: number, font: PDFFont, color = INK, spacing = 0) {
    const clean = this.clean(value);
    if (!clean) return;
    if (spacing) this.page.pushOperators(setCharacterSpacing(spacing));
    this.page.drawText(clean, { x: LEFT + x, y, size, font, color });
    if (spacing) this.page.pushOperators(setCharacterSpacing(0));
  }

  /** De breedte van tekst met letterafstand, zonder de afstand na de laatste letter. */
  private width(value: string, size: number, font: PDFFont, spacing = 0): number {
    const clean = this.clean(value);
    return font.widthOfTextAtSize(clean, size) + spacing * Math.max(0, Array.from(clean).length - 1);
  }

  private rightText(value: string, right: number, y: number, size: number, font: PDFFont, color = INK, spacing = 0) {
    this.text(value, right - this.width(value, size, font, spacing), y, size, font, color, spacing);
  }

  private centerText(value: string, center: number, y: number, size: number, font: PDFFont, color = INK, spacing = 0) {
    this.text(value, center - this.width(value, size, font, spacing) / 2, y, size, font, color, spacing);
  }

  /** Een label in kleine hoofdletters met letterafstand, zoals de kolomkoppen. */
  private label(value: string, x: number, y: number, color = MUTED, size = LABEL.size, spacingEm = LABEL.spacing) {
    this.text(value.toUpperCase(), x, y, size, this.fonts.bold, color, size * spacingEm);
  }

  private labelWidth(value: string, size = LABEL.size, spacingEm = LABEL.spacing) {
    return this.width(value.toUpperCase(), size, this.fonts.bold, size * spacingEm);
  }

  private hline(y: number, from = 0, to = CONTENT_WIDTH, color = HAIRLINE, thickness = HAIR, dashArray?: number[]) {
    this.page.drawLine({
      start: { x: LEFT + from, y },
      end: { x: LEFT + to, y },
      thickness,
      color,
      ...(dashArray ? { dashArray } : {}),
    });
  }

  private vline(x: number, top: number, bottom: number, color = HAIRLINE, thickness = HAIR) {
    this.page.drawLine({ start: { x: LEFT + x, y: top }, end: { x: LEFT + x, y: bottom }, thickness, color });
  }

  /** Een rechthoek met afgeronde hoeken; `top` is de bovenrand. */
  private roundedBox(x: number, top: number, width: number, height: number, radius: number, thickness: number) {
    const w = width;
    const h = height;
    const r = radius;
    const path =
      `M ${r} 0 L ${w - r} 0 Q ${w} 0 ${w} ${r} L ${w} ${h - r} Q ${w} ${h} ${w - r} ${h} ` +
      `L ${r} ${h} Q 0 ${h} 0 ${h - r} L 0 ${r} Q 0 0 ${r} 0 Z`;
    this.page.drawSvgPath(path, { x: LEFT + x, y: top, borderColor: INK, borderWidth: thickness });
  }

  /** Een vakje om aan te kruisen, met een vinkje wanneer het al digitaal afgetikt is. */
  private box(x: number, top: number, checked = false) {
    const size = mm(SHEET_MM.box);
    this.roundedBox(x, top, size, size, mm(0.6), 0.9);
    if (checked) {
      // Hetzelfde vinkje als `CheckBox` in print-checks.tsx (viewBox 16).
      const unit = size / 16;
      this.page.drawSvgPath('M 3.5 8.5 L 6.5 11.5 L 12.5 4.5', {
        x: LEFT + x,
        y: top,
        scale: unit,
        borderColor: INK,
        borderWidth: 2.2 * unit,
        borderLineCap: LineCapStyle.Round,
      });
    }
  }

  private logo(x: number, bottom: number, height: number) {
    const scale = height / VTK_LOGO_SIZE.height;
    this.page.drawSvgPath(VTK_LOGO_PATH, { x: LEFT + x, y: bottom + height, scale, color: INK });
    return VTK_LOGO_SIZE.width * scale;
  }

  // --- Pagina's ------------------------------------------------------------

  private newPage(continued: boolean) {
    this.page = this.doc.addPage(PAGE);
    this.pages.push(this.page);
    this.y = TOP;
    if (continued) this.continuationHeader();
  }

  /** Een smalle kop op een volgend blad van dezelfde lijst. */
  private continuationHeader() {
    const { bold, regular } = this.fonts;
    const logoHeight = mm(4.2);
    const bottom = this.y - logoHeight;
    const logoWidth = this.logo(0, bottom, logoHeight);
    const refWidth = this.width(this.reference, 8, regular);
    const suffix = '(vervolg)';
    const gap = regular.widthOfTextAtSize(' ', 9);
    const room = CONTENT_WIDTH - logoWidth - mm(3) - refWidth - mm(6) - gap - this.width(suffix, 9, regular);
    const title = fitLine(this.clean(this.sheet.title), bold, 9, room);
    this.text(title, logoWidth + mm(3), bottom + 0.5, 9, bold);
    this.text(suffix, logoWidth + mm(3) + this.width(title, 9, bold) + gap, bottom + 0.5, 9, regular, MUTED);
    this.rightText(this.reference, CONTENT_WIDTH, bottom + 0.5, 8, regular, MUTED);
    this.y = bottom - mm(2.4);
    this.hline(this.y, 0, CONTENT_WIDTH, INK, STRONG);
    this.y -= mm(3);
  }

  /** Is er nog `height` plaats boven de voetregel? Anders een volgend blad. */
  private ensure(height: number): boolean {
    if (this.y - height >= CONTENT_BOTTOM) return false;
    this.newPage(true);
    return true;
  }

  // --- Kop en gegevens -----------------------------------------------------

  private masthead() {
    const { bold, regular } = this.fonts;
    const logoHeight = mm(7);
    const bottom = this.y - logoHeight;
    const logoWidth = this.logo(0, bottom, logoHeight);
    this.text('Logistiek', logoWidth + mm(2.4), bottom + 1, 12, bold);
    this.rightText(this.reference, CONTENT_WIDTH, bottom + 1, 8, regular, MUTED);
    this.rightText(SHEET_KIND.toUpperCase(), CONTENT_WIDTH, bottom + 1 + 8 + mm(0.8), 7.5, bold, INK, 7.5 * 0.16);
    this.y = bottom - mm(2.4);
    this.hline(this.y, 0, CONTENT_WIDTH, INK, STRONG);

    // De titel, met de gele lijn eronder zo breed als de titel zelf.
    const size = 20;
    const lineHeight = size * 1.12;
    const lines = wrap(this.clean(this.sheet.title), bold, size, CONTENT_WIDTH);
    let top = this.y - mm(5.5);
    for (const line of lines) {
      this.text(line, 0, baseline(top, size, lineHeight), size, bold);
      top -= lineHeight;
    }
    const ruleWidth = lines.length > 1 ? CONTENT_WIDTH : Math.min(CONTENT_WIDTH, bold.widthOfTextAtSize(lines[0], size));
    const ruleTop = top - mm(2.4);
    this.page.drawRectangle({ x: LEFT, y: ruleTop - mm(1), width: ruleWidth, height: mm(1), color: ACCENT });
    this.y = ruleTop - mm(1);
  }

  private facts(rows: SheetFact[][]) {
    if (rows.length === 0) return;
    const { regular, bold } = this.fonts;
    const column = CONTENT_WIDTH / 4;
    this.y -= mm(5);
    this.hline(this.y, 0, CONTENT_WIDTH, INK, STRONG);
    rows.forEach((row, rowIndex) => {
      if (rowIndex > 0) this.hline(this.y);
      let x = 0;
      const cells = row.map((fact, index) => {
        const width = column * fact.span;
        const padLeft = index === 0 ? 0 : mm(3);
        const font = fact.note ? regular : bold;
        const lines = wrap(this.clean(fact.value), font, 9.5, width - padLeft - mm(3));
        const cell = { fact, x, padLeft, font, lines };
        x += width;
        return cell;
      });
      const labelLine = LABEL.size * 1.3;
      const valueLine = 9.5 * 1.25;
      const height =
        mm(1.6) + labelLine + mm(0.7) + Math.max(...cells.map((cell) => cell.lines.length)) * valueLine + mm(1.9);
      const top = this.y;
      for (const [index, cell] of cells.entries()) {
        if (index > 0) this.vline(cell.x, top, top - height);
        this.label(cell.fact.label, cell.x + cell.padLeft, baseline(top - mm(1.6), LABEL.size, labelLine));
        let lineTop = top - mm(1.6) - labelLine - mm(0.7);
        for (const line of cell.lines) {
          this.text(line, cell.x + cell.padLeft, baseline(lineTop, 9.5, valueLine), 9.5, cell.font, cell.fact.note ? BODY : INK);
          lineTop -= valueLine;
        }
      }
      this.y -= height;
    });
    this.hline(this.y);
  }

  // --- Secties -------------------------------------------------------------

  /** De hoogte van de kolomkoppen: twee regels bij Terug met "ongeopend". */
  private tableHeadHeight(section: SheetSection) {
    return LABEL.size * 1.3 + (section.checks === 'unopened' ? 6 * 1.3 + mm(0.3) : 0) + mm(1.4);
  }

  private tableHead(section: SheetSection, columns: Columns) {
    const height = this.tableHeadHeight(section);
    const top = this.y;
    const bottomLine = top - height + mm(1.4);
    const base = bottomLine + LABEL.size * 0.25;
    this.rightText('AANTAL', columns.quantity.x + columns.quantity.w - CELL_X, base, LABEL.size, this.fonts.bold, MUTED, LABEL.size * LABEL.spacing);
    this.label(section.itemLabel, columns.name.x + CELL_X, base);
    if (columns.detail && section.detailLabel) this.label(section.detailLabel, columns.detail.x + CELL_X, base);
    this.label(NOTES_LABEL, columns.notes.x + CELL_X, base);
    const labels = [CHECK_LABELS.prepared, CHECK_LABELS.taken, CHECK_LABELS.returned];
    columns.checks.forEach((check, index) => {
      const center = check.x + check.w / 2;
      const spacing = LABEL.size * 0.06;
      if (check.kind === 'unopened') {
        this.centerText(CHECK_LABELS.unopened, center, base, 6, this.fonts.bold, MUTED);
        this.centerText(labels[index].toUpperCase(), center, base + 6 * 1.3 + mm(0.3), LABEL.size, this.fonts.bold, MUTED, spacing);
      } else {
        this.centerText(labels[index].toUpperCase(), center, base, LABEL.size, this.fonts.bold, MUTED, spacing);
      }
    });
    this.vline(columns.checks[0].x, top, top - height);
    this.y = top - height;
    this.hline(this.y, 0, CONTENT_WIDTH, INK, STRONG);
  }

  /** De nota's van een regel als getekende regels: label en tekst, elk met hun breedte. */
  private noteLines(notes: SheetNote[], width: number) {
    const { regular, bold } = this.fonts;
    return notes.map((note) => {
      const label = NOTE_BY_LABEL[note.by];
      const labelWidth = this.labelWidth(label, 6, 0.1) + mm(0.8) + regular.widthOfTextAtSize(' ', NOTE_TEXT.size);
      const lines = wrap(this.clean(note.text), regular, NOTE_TEXT.size, width, width - labelWidth);
      return { label, labelWidth, lines, bold };
    });
  }

  private rowHeight(section: SheetSection, columns: Columns, row: SheetSectionRow) {
    const { regular, bold } = this.fonts;
    const nameLines = wrap(this.clean(row.name), regular, ROW_TEXT.size, columns.name.w - 2 * CELL_X);
    const detailLines =
      columns.detail && row.detail ? wrap(this.clean(row.detail), regular, ROW_TEXT.size, columns.detail.w - 2 * CELL_X) : [];
    const quantityLines = wrap(this.clean(row.quantity), bold, ROW_TEXT.size, columns.quantity.w - CELL_X);
    const notes = this.noteLines(row.notes, columns.notes.w - 2 * CELL_X);
    const notesHeight =
      notes.reduce((sum, note) => sum + note.lines.length * NOTE_TEXT.line, 0) + Math.max(0, notes.length - 1) * mm(0.8);
    const content = Math.max(
      nameLines.length * ROW_TEXT.line,
      detailLines.length * ROW_TEXT.line,
      quantityLines.length * ROW_TEXT.line,
      notesHeight
    );
    const height = Math.max(mm(SHEET_MM.rowMin), CELL_TOP + content + CELL_BOTTOM, mm(1.7) + mm(SHEET_MM.box) + mm(1));
    return { height, nameLines, detailLines, quantityLines, notes };
  }

  private section(section: SheetSection) {
    const { regular, bold } = this.fonts;
    const columns = sectionColumns(section);
    const headHeight = mm(6.5) + 11 * 1.3 + mm(1.6) + this.tableHeadHeight(section);
    // De kop, de kolomkoppen en de eerste regel samen: geen kop alleen onderaan een blad.
    const first = section.rows[0] ? this.rowHeight(section, columns, section.rows[0]).height : 0;
    if (!this.ensure(headHeight + first)) this.y -= mm(6.5);

    const headLine = 11 * 1.3;
    const headBase = baseline(this.y, 11, headLine);
    this.text(section.title, 0, headBase, 11, bold);
    if (section.caption) {
      const titleWidth = bold.widthOfTextAtSize(this.clean(section.title), 11) + mm(4);
      const caption = fitLine(this.clean(section.caption), regular, 8, CONTENT_WIDTH - titleWidth);
      this.rightText(caption, CONTENT_WIDTH, headBase, 8, regular, MUTED);
    }
    this.y -= headLine + mm(1.6);
    this.tableHead(section, columns);

    for (const row of section.rows) {
      const layout = this.rowHeight(section, columns, row);
      if (this.ensure(layout.height)) this.tableHead(section, columns);
      this.row(section, columns, row, layout);
    }
  }

  private row(
    section: SheetSection,
    columns: Columns,
    row: SheetSectionRow,
    layout: ReturnType<SheetWriter['rowHeight']>
  ) {
    const { regular, bold } = this.fonts;
    const top = this.y;
    const bottom = top - layout.height;

    let lineTop = top - CELL_TOP;
    for (const line of layout.quantityLines) {
      this.rightText(line, columns.quantity.x + columns.quantity.w - CELL_X, baseline(lineTop, ROW_TEXT.size, ROW_TEXT.line), ROW_TEXT.size, bold);
      lineTop -= ROW_TEXT.line;
    }
    lineTop = top - CELL_TOP;
    for (const line of layout.nameLines) {
      this.text(line, columns.name.x + CELL_X, baseline(lineTop, ROW_TEXT.size, ROW_TEXT.line), ROW_TEXT.size, regular);
      lineTop -= ROW_TEXT.line;
    }
    if (columns.detail) {
      lineTop = top - CELL_TOP;
      for (const line of layout.detailLines) {
        this.text(line, columns.detail.x + CELL_X, baseline(lineTop, ROW_TEXT.size, ROW_TEXT.line), ROW_TEXT.size, regular);
        lineTop -= ROW_TEXT.line;
      }
    }

    // Notities: wat er al staat, met klein wie het schreef; anders een stippellijn voor de pen.
    const notesX = columns.notes.x + CELL_X;
    if (layout.notes.length === 0) {
      this.hline(bottom + mm(1.7), notesX, columns.notes.x + columns.notes.w - CELL_X, GUIDE, 0.8, [0.8, 1.6]);
    } else {
      lineTop = top - CELL_TOP;
      layout.notes.forEach((note, index) => {
        if (index > 0) lineTop -= mm(0.8);
        note.lines.forEach((line, lineIndex) => {
          const base = baseline(lineTop, NOTE_TEXT.size, NOTE_TEXT.line);
          if (lineIndex === 0) {
            this.label(note.label, notesX, base, MUTED, 6, 0.1);
            this.text(line, notesX + note.labelWidth, base, NOTE_TEXT.size, regular, BODY);
          } else {
            this.text(line, notesX, base, NOTE_TEXT.size, regular, BODY);
          }
          lineTop -= NOTE_TEXT.line;
        });
      });
    }

    // De vakjes tegen de rechterrand.
    const boxTop = top - mm(1.7);
    const box = mm(SHEET_MM.box);
    columns.checks.forEach((check, index) => {
      if (check.kind === 'unopened') {
        const line = mm(12);
        const gap = mm(1.6);
        const left = check.x + (check.w - (box + gap + line)) / 2;
        this.box(left, boxTop);
        this.hline(boxTop - box, left + box + gap, left + box + gap + line, INK, 0.9);
      } else {
        // Klaar en Mee zoals in Logikot (`sheetLineChecks`); Terug blijft voor de pen.
        const checked = (index === 0 && row.prepared) || (index === 1 && row.taken);
        this.box(check.x + (check.w - box) / 2, boxTop, checked);
      }
    });
    this.vline(columns.checks[0].x, top, bottom);

    this.y = bottom;
    this.hline(this.y);
  }

  // --- Onderaan ------------------------------------------------------------

  /**
   * De handtekeningvelden, samen. Past de lijst op één blad, dan onderaan dat
   * blad; anders meteen na de laatste regel. Zo doet de afdruk in de browser het
   * ook (`.sheet-end` in print.css: `margin-top: auto` in een blad van één A4).
   */
  private signatures() {
    const height = mm(17);
    const gapAbove = mm(8);
    if (this.y - gapAbove - height < CONTENT_BOTTOM) this.newPage(true);
    const top = this.pages.length === 1 ? CONTENT_BOTTOM + height : this.y - gapAbove;
    const gap = mm(6);
    const width = (CONTENT_WIDTH - gap) / 2;
    SIGNATURE_FIELDS.forEach((field, index) => {
      const x = index * (width + gap);
      this.roundedBox(x, top, width, height, mm(1), 0.9);
      this.label(field.label, x + mm(2.6), baseline(top - mm(1.8), LABEL.size, LABEL.size * 1.3), INK);
      this.rightText(field.hint, x + width - mm(2.6), top - height + mm(1.6) + 1.5, 7, this.fonts.regular, MUTED);
    });
    this.y = top - height;
  }

  /** Op elke pagina: kenmerk, wanneer afgedrukt, en blad x van y. */
  private footers() {
    const { regular } = this.fonts;
    const printed = printedAtLabel(this.printedAt);
    this.pages.forEach((page, index) => {
      this.page = page;
      this.hline(FOOTER_RULE);
      this.text(this.reference, 0, FOOTER_BASELINE, FOOTER_SIZE, regular, MUTED);
      this.centerText(printed, CONTENT_WIDTH / 2, FOOTER_BASELINE, FOOTER_SIZE, regular, MUTED);
      this.rightText(`Blad ${index + 1} van ${this.pages.length}`, CONTENT_WIDTH, FOOTER_BASELINE, FOOTER_SIZE, regular, MUTED);
    });
  }

  write() {
    this.newPage(false);
    this.masthead();
    this.facts(sheetFactRows(this.sheet));
    for (const section of sheetSections(this.sheet)) this.section(section);
    this.signatures();
    this.footers();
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
  };
  return { doc, fonts };
}

/** Alle lijsten na elkaar in één PDF; elke aanvraag begint op een nieuw blad. */
export async function materialListsPdf(
  sheets: MaterialListSheet[],
  title: string,
  printedAt: Date = new Date()
): Promise<Uint8Array> {
  const { doc, fonts } = await newDocument(title);
  for (const sheet of sheets) new SheetWriter(doc, fonts, sheet, printedAt).write();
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

