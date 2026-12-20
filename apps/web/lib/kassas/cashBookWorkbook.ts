/**
 * Het kasboek als Excel voor de boekhouders, een tabblad per maand, in de
 * schikking van het rekenblad dat Beheer tot december 2026 zelf bijhield
 * ("Kasboek 25-26"): bovenaan de periode, dan DATUM, STUK, CODERING,
 * OMSCHRIJVING, Inkomsten, Uitgaven en Totaal Kas, en onderaan het totaal, het
 * voorgaand saldo en het saldo van de maand. Dezelfde kolommen op dezelfde
 * plaats (de omschrijving loopt van D tot H), zodat wie het oude blad kende,
 * dit leest zonder zoeken.
 *
 * Totaal Kas en het blok onderaan zijn formules, zoals in dat rekenblad, en
 * onder de laatste regel staan lege regels waarin de formule van Totaal Kas al
 * staat: wie er in Excel een regel bijzet, ziet alles meerekenen. Het voorgaand
 * saldo van een maand verwijst naar het saldo van het tabblad ervoor; de eerste
 * maand krijgt het als getal. Naast het saldo staat de controle uit het
 * rekenblad: WAAR zolang het saldo onderaan gelijk is aan Totaal Kas op de
 * laatste regel.
 *
 * De randen en opmaak zijn die van het rekenblad (Dopl WEBSITE-101: zonder leek
 * het een kaal lijstje): Arial 11pt (het rekenblad had aanhalingstekens rond
 * "Times New Roman", waardoor Excel, Sheets en Numbers terugvielen op Arial),
 * dunne zwarte lijnen rond elke kop (zonder tussenlijnen in de samengevoegde
 * omschrijving), een verticale lijn tussen de kolommen van elke regel, een lijn
 * onder de laatste regel, een dubbele lijn onder het totaal van Inkomsten en
 * Uitgaven, een kader rond de bedragen onderaan en een groen/rood controlevak
 * naast het saldo. De labels onderaan hebben, zoals daar, enkel hun grijze
 * vulling.
 *
 * Een formule staat hier zonder `=` vooraan: `write-excel-file` schrijft de
 * waarde letterlijk in `<f>` en `<formula>` (zie `lib/inkomsten/workbook.ts`).
 *
 * Altijd in het Nederlands: het is een stuk voor de boekhouders.
 */
import type { CellObject, Row, SheetData, SheetOptions } from "write-excel-file/node";
import { monthKeyText, type BalancedLine, type CashBookLine, type CashBookMonth } from "./cashBook";
import {
  BOOK_YEAR_FIRST_MONTH,
  bookPeriodEnd,
  bookPeriodFromMonths,
  bookPeriodMonths,
  bookPeriodShort,
  bookPeriodStart,
  bookYearEnd,
  bookYearPeriods,
  bookYearStart,
  formatBookYear,
} from "@/lib/bookYear";

/** De kleuren en notaties uit het rekenblad van Beheer. */
export const CASH_BOOK_SHEET_STYLE = {
  headFill: "#666666",
  headText: "#FFFFFF",
  saldoFill: "#D9D9D9",
  checkOkFill: "#B7E1CD",
  checkErrorFill: "#E06666",
  euro: '_(€* #,##0.00_);_(€* -#,##0.00;_(€* "-"??_);_(@_)',
  date: "d-m-yyyy",
  fontFamily: "Arial",
  fontSize: 11,
  border: "#000000",
} as const;

type CellStyle = Omit<CellObject, "value" | "type">;
type CellRow = Array<CellObject | null>;

type SideStyle = boolean | "thin" | "double";
type Sides = { left?: SideStyle; right?: SideStyle; top?: SideStyle; bottom?: SideStyle };

function sideBorder(side: SideStyle | undefined): "thin" | "double" | undefined {
  if (!side) return undefined;
  return side === true ? "thin" : side;
}

/**
 * Zwarte randen aan de gegeven kanten (standaard dun, of dubbel zoals onder
 * het totaal). Op een samengevoegd vak (de omschrijving) neemt
 * `write-excel-file` de stijl over op de verborgen cellen erachter, dus daar
 * vragen we enkel boven of onder en nooit links of rechts.
 */
export function borders(sides: Sides): CellStyle {
  const color = CASH_BOOK_SHEET_STYLE.border;
  const style: CellStyle = {};
  const left = sideBorder(sides.left);
  const right = sideBorder(sides.right);
  const top = sideBorder(sides.top);
  const bottom = sideBorder(sides.bottom);
  if (left) Object.assign(style, { leftBorderStyle: left, leftBorderColor: color });
  if (right) Object.assign(style, { rightBorderStyle: right, rightBorderColor: color });
  if (top) Object.assign(style, { topBorderStyle: top, topBorderColor: color });
  if (bottom) Object.assign(style, { bottomBorderStyle: bottom, bottomBorderColor: color });
  return style;
}

const BOX = borders({ left: true, right: true, top: true, bottom: true });
const TOTAL_BOX = borders({ left: true, right: true, top: true, bottom: "double" });

const MONTHS_NL = [
  "Januari",
  "Februari",
  "Maart",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Augustus",
  "September",
  "Oktober",
  "November",
  "December",
];

/** De eerste rij met een regel (rij 4, zoals in het rekenblad). */
export const FIRST_LINE_ROW = 4;

/** Lege regels onder de laatste, om in Excel bij te schrijven; het rekenblad had er een tiental. */
export const SPARE_ROWS = 10;

export type CashBookSheet = {
  sheet: string;
  data: SheetData;
  columns: Array<{ width: number }>;
  /** Weglaten in plaats van leeg: een lege lijst laat `write-excel-file` struikelen. */
  conditionalFormatting?: NonNullable<SheetOptions<never>["conditionalFormatting"]>;
};

/** Een tabbladnaam tussen enkele aanhalingstekens, voor een verwijzing in een formule. */
function sheetRef(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

function euro(cents: number, style: CellStyle = {}): CellObject {
  return { value: cents / 100, type: Number, format: CASH_BOOK_SHEET_STYLE.euro, align: "right", ...style };
}

function formula(value: string, style: CellStyle = {}): CellObject {
  return { value, type: "Formula", format: CASH_BOOK_SHEET_STYLE.euro, align: "right", ...style };
}

const HEAD: CellStyle = {
  fontWeight: "bold",
  textColor: CASH_BOOK_SHEET_STYLE.headText,
  backgroundColor: CASH_BOOK_SHEET_STYLE.headFill,
};

/** De kolommen van een regel met een verticale lijn aan beide kanten: alles behalve de omschrijving. */
const LINE_COLUMNS_WITH_SIDES = new Set([0, 1, 2, 8, 9, 10]);

/**
 * De randen van een regel (een ingevulde of een lege): links en rechts van elke
 * kolom, de omschrijving niet (haar buren tekenen die lijnen al), en onder de
 * laatste regel een lijn over de hele breedte. Een lege cel krijgt dan een
 * stijl zonder waarde, anders valt de lijn daar weg.
 */
function withLineBorders(row: CellRow, last: boolean): Row {
  return row.map((cell, column) => {
    if (column === 3) return last ? { ...(cell ?? {}), ...borders({ bottom: true }) } : cell;
    // De verborgen cellen achter de omschrijving (E tot H) volgen haar stijl.
    if (column > 3 && column < 8) return cell;
    if (!LINE_COLUMNS_WITH_SIDES.has(column)) return cell;
    return { ...(cell ?? {}), ...borders({ left: true, right: true, bottom: last }) };
  });
}

/**
 * CODERING zoals in het rekenblad: een hoofdrekening als getal (700100). Een
 * subcode ("700120 12002") blijft tekst, want als getal verloor ze de spatie.
 */
function codeCell(line: CashBookLine): CellObject | null {
  if (!line.code) return null;
  const code = line.code.code;
  return /^\d+$/.test(code)
    ? { value: Number(code), type: Number, align: "center" }
    : { value: code, type: String, align: "center" };
}

/** Totaal Kas van de eerste regel vertrekt van het voorgaand saldo onderaan, zoals in het rekenblad. */
function runningBalance(row: number, openingRow: number): CellObject {
  const previous = row === FIRST_LINE_ROW ? `I${openingRow}` : `K${row - 1}`;
  return formula(`${previous}+I${row}-J${row}`);
}

/** Een lege regel: de omschrijving al samengevoegd en Totaal Kas al als formule. */
function spareRow(row: number, openingRow: number): CellRow {
  return [null, null, null, { columnSpan: 5 }, null, null, null, null, null, null, runningBalance(row, openingRow)];
}

/**
 * De kop van de tabel: elk vak omkaderd. De samengevoegde omschrijving (D tot
 * H) krijgt enkel boven en onder, anders tekent `write-excel-file` verticale
 * lijnen op de verborgen cellen E tot H; links en rechts komen van C en I.
 */
function headRow(withBalance = true): Row {
  const head = (value: string, extra: CellStyle = {}): CellObject => ({ ...HEAD, ...BOX, value, type: String, ...extra });
  return [
    head("DATUM"),
    head("STUK", { align: "center" }),
    head("CODERING", { align: "center" }),
    { ...HEAD, ...borders({ top: true, bottom: true }), value: "OMSCHRIJVING", type: String, columnSpan: 5 },
    null,
    null,
    null,
    null,
    head("Inkomsten"),
    head("Uitgaven"),
    ...(withBalance ? [head("Totaal Kas")] : []),
  ];
}

/** De vakken van een regel tot en met Uitgaven: alles behalve Totaal Kas. */
function lineCells(line: CashBookLine): CellRow {
  return [
    { value: line.date, type: Date, format: CASH_BOOK_SHEET_STYLE.date, align: "right" },
    line.piece === null ? null : { value: line.piece, type: Number, align: "center" },
    codeCell(line),
    { value: line.description, type: String, columnSpan: 5 },
    null,
    null,
    null,
    null,
    line.cents > 0 ? euro(line.cents) : null,
    line.cents < 0 ? euro(-line.cents) : null,
  ];
}

function lineRow(line: BalancedLine, row: number, openingRow: number): CellRow {
  return [...lineCells(line), runningBalance(row, openingRow)];
}

/**
 * Een label onderaan in kolom G en H, zoals "Totaal". De bedragen in kolom I
 * staan samen in één kader met een dubbele lijn onder het totaal, zoals in het
 * rekenblad: `position` zegt of dit de eerste of de laatste rij ervan is.
 */
function footRow(
  label: string,
  value: CellObject,
  extra: CellObject | null = null,
  position: "first" | "middle" | "last" = "middle",
): Row {
  const valueBorders =
    position === "first"
      ? TOTAL_BOX
      : borders({ left: true, right: true, bottom: position === "last" });
  return [
    null,
    null,
    null,
    null,
    null,
    null,
    { ...HEAD, value: label, type: String, align: "right", columnSpan: 2 },
    null,
    { ...value, ...valueBorders },
    extra,
  ];
}

/**
 * Een tabblad per maand. `months` komt uit `cashBookMonths()`: aaneensluitend,
 * zodat het voorgaand saldo van elke maand naar het tabblad ervoor kan wijzen.
 */
export function cashBookWorkbook(months: readonly CashBookMonth[]): CashBookSheet[] {
  // Dezelfde maand twee keer (juli tot juli) krijgt het jaar erbij.
  const counts = new Map<number, number>();
  for (const month of months) counts.set(month.month, (counts.get(month.month) ?? 0) + 1);
  const names = months.map((month) => {
    const name = MONTHS_NL[month.month - 1];
    return (counts.get(month.month) ?? 0) > 1 ? `${name} ${month.year}` : name;
  });

  const saldoRows: number[] = [];
  return months.map((month, index) => {
    const rows = month.lines.length + SPARE_ROWS;
    const lastLineRow = FIRST_LINE_ROW + rows - 1;
    const totalRow = FIRST_LINE_ROW + rows;
    const openingRow = totalRow + 1;
    const subtotalRow = totalRow + 2;
    const expensesRow = totalRow + 3;
    const saldoRow = totalRow + 4;
    saldoRows.push(saldoRow);

    const sum = (column: "I" | "J") => formula(`SUM(${column}${FIRST_LINE_ROW}:${column}${lastLineRow})`);
    const opening =
      index === 0
        ? euro(month.openingCents)
        : formula(`${sheetRef(names[index - 1])}!I${saldoRows[index - 1]}`);

    const lineRows: Row[] = [
      ...month.lines.map((line, lineIndex) => lineRow(line, FIRST_LINE_ROW + lineIndex, openingRow)),
      ...Array.from({ length: SPARE_ROWS }, (_, spare) =>
        spareRow(FIRST_LINE_ROW + month.lines.length + spare, openingRow),
      ),
    ].map((row, index, all) => withLineBorders(row, index === all.length - 1));

    const data: SheetData = [
      [
        null,
        null,
        null,
        { value: "PERIODE:", type: String },
        null,
        { value: MONTHS_NL[month.month - 1].toUpperCase(), type: String, fontWeight: "bold", align: "right" },
        { value: month.year, type: Number, fontWeight: "bold", align: "center" },
      ],
      [],
      headRow(),
      ...lineRows,
      // Het totaal van de uitgaven (J) krijgt net als I een dubbele onderlijn.
      footRow("Totaal", sum("I"), { ...sum("J"), ...TOTAL_BOX }, "first"),
      footRow("Voorgaand saldo", opening),
      footRow("Subtotaal", formula(`SUM(I${totalRow}:I${openingRow})`)),
      footRow("Af te trekken uitgaven", formula(`-J${totalRow}`)),
      footRow(
        "Saldo",
        formula(`SUM(I${subtotalRow}:I${expensesRow})`, {
          fontWeight: "bold",
          backgroundColor: CASH_BOOK_SHEET_STYLE.saldoFill,
        }),
        // De controle uit het rekenblad: WAAR zolang beide saldo's kloppen. Op de
        // cent afgerond: een SUM en een kolom die regel per regel optelt, geven
        // met kommagetallen een verschil van een paar bits, en `=` in Excel kent
        // geen marge (zoals `lib/inkomsten/workbook.ts`). De voorwaardelijke
        // opmaak kleurt het vak groen bij WAAR en rood bij ONWAAR, met tekst in
        // dezelfde kleur zodat het zoals in het rekenblad een kleurblokje is.
        { value: `ROUND(I${saldoRow},2)=ROUND(K${lastLineRow},2)`, type: "Formula", align: "center" },
        "last",
      ),
    ];

    const checkCell = { row: saldoRow, column: 10 };
    return {
      sheet: names[index],
      data,
      columns: [
        { width: 12 },
        { width: 8 },
        { width: 14 },
        { width: 16 },
        { width: 8 },
        { width: 13 },
        { width: 13 },
        { width: 13 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
      ],
      conditionalFormatting: [
        {
          cellRange: { from: checkCell, to: checkCell },
          condition: { formula: `J${saldoRow}=TRUE` },
          style: {
            backgroundColor: CASH_BOOK_SHEET_STYLE.checkOkFill,
            textColor: CASH_BOOK_SHEET_STYLE.checkOkFill,
          },
        },
        {
          cellRange: { from: checkCell, to: checkCell },
          condition: { formula: `J${saldoRow}=FALSE` },
          style: {
            backgroundColor: CASH_BOOK_SHEET_STYLE.checkErrorFill,
            textColor: CASH_BOOK_SHEET_STYLE.checkErrorFill,
          },
        },
      ],
    };
  });
}

/** Wat bovenaan de Excel van een selectie staat: de filter, in woorden. */
export type CashBookSelectionHeader = {
  /** "1-9-2026 tot 31-12-2026". */
  period: string;
  /** "700110 Cultuur opbrengsten, met subcodes", of `null` zonder code. */
  code: string | null;
  /** "Cultuur", of `null` zonder post. */
  post: string | null;
  /** Een zin onder de tabel, bv. dat de eigen regels er bij een post niet in staan. */
  note: string | null;
};

/** "PERIODE:" in D en de waarde vet in F, zoals de periode bovenaan een maand. */
function metaRow(label: string, value: string): Row {
  return [null, null, null, { value: label, type: String }, null, { value, type: String, fontWeight: "bold" }];
}

/**
 * Een selectie van het kasboek als Excel (Dopl WEBSITE-107): de regels van een
 * code, een post of een periode op één tabblad, met dezelfde kolommen en
 * opmaak als het kasboek voor de boekhouders, maar zonder Totaal Kas en zonder
 * saldo. Een selectie op code of post laat regels weg, en dan zegt een saldo
 * niets; ze is een stuk voor een audit, niet voor de boekhouders. Bovenaan
 * staat wat geselecteerd is, onderaan het totaal van de inkomsten en de
 * uitgaven en het verschil (Netto).
 */
export function cashBookSelectionWorkbook(
  lines: readonly CashBookLine[],
  header: CashBookSelectionHeader,
): CashBookSheet {
  const meta: Row[] = [
    metaRow("PERIODE:", header.period),
    ...(header.code ? [metaRow("CODE:", header.code)] : []),
    ...(header.post ? [metaRow("POST:", header.post)] : []),
  ];
  // Rijnummers in Excel tellen vanaf 1: de meta, een lege rij, de kop, de regels.
  const firstLineRow = meta.length + 3;
  const lastLineRow = firstLineRow + lines.length - 1;
  const totalRow = lastLineRow + 1;
  const sum = (column: "I" | "J") =>
    lines.length > 0 ? formula(`SUM(${column}${firstLineRow}:${column}${lastLineRow})`) : euro(0);

  const data: SheetData = [
    ...meta,
    [],
    headRow(false),
    ...lines.map((line, index) => withLineBorders(lineCells(line), index === lines.length - 1)),
    footRow("Totaal", sum("I"), { ...sum("J"), ...TOTAL_BOX }, "first"),
    footRow(
      "Netto",
      formula(`I${totalRow}-J${totalRow}`, { fontWeight: "bold", backgroundColor: CASH_BOOK_SHEET_STYLE.saldoFill }),
      null,
      "last",
    ),
    ...(header.note ? [[], [{ value: header.note, type: String }] as Row] : []),
  ];

  return {
    sheet: "Selectie",
    data,
    columns: [
      { width: 12 },
      { width: 8 },
      { width: 14 },
      { width: 16 },
      { width: 8 },
      { width: 13 },
      { width: 13 },
      { width: 13 },
      { width: 14 },
      { width: 14 },
    ],
  };
}

/**
 * "26-27" voor een heel boekjaar (augustus tot juli, zoals "Kasboek 25-26"),
 * "Q3 2026" of "Juli 2027" voor precies een periode van het boekjaar
 * (`lib/bookYear.ts`), anders "2026-10" of "2026-10 tot 2027-01".
 */
export function cashBookFileLabel(from: { year: number; month: number }, to: { year: number; month: number }): string {
  const pad = (month: number) => String(month).padStart(2, "0");
  if (from.month === BOOK_YEAR_FIRST_MONTH && to.year === from.year + 1 && to.month === BOOK_YEAR_FIRST_MONTH - 1) {
    return formatBookYear(from.year);
  }
  const period = bookPeriodFromMonths(from, to);
  if (period) return bookPeriodShort(period);
  if (from.year === to.year && from.month === to.month) return `${from.year}-${pad(from.month)}`;
  return `${from.year}-${pad(from.month)} tot ${to.year}-${pad(to.month)}`;
}

/** Een Excel om te downloaden: van welke maand tot welke ("YYYY-MM", zoals de export ze leest). */
export type CashBookDownload = { label: string; from: string; to: string };

/**
 * Welke Excels de pagina van boekjaar `year` aanbiedt: per periode van het
 * boekjaar (Q3, Q4, Q1, Q2 en juli, zoals ze naar de boekhouders gaan) wat
 * begonnen is en niet helemaal voor de startdag ligt, en heel het jaar van
 * augustus tot juli zoals het rekenblad, zodra het begonnen is en niet
 * helemaal voor de startdag ligt.
 */
export function cashBookDownloads(
  year: number,
  startDate: Date | null,
  today: Date,
  nl = true,
): { periods: CashBookDownload[]; wholeYear: CashBookDownload | null } {
  const periods = bookYearPeriods(year)
    .filter(
      (period) =>
        bookPeriodStart(period).getTime() <= today.getTime() &&
        (!startDate || bookPeriodEnd(period).getTime() >= startDate.getTime()),
    )
    .map((period) => {
      const months = bookPeriodMonths(period);
      return { label: bookPeriodShort(period, nl), from: monthKeyText(months.from), to: monthKeyText(months.to) };
    });
  const wholeYear =
    bookYearStart(year).getTime() <= today.getTime() &&
    (!startDate || startDate.getTime() <= bookYearEnd(year).getTime())
      ? {
          label: formatBookYear(year),
          from: monthKeyText({ year, month: BOOK_YEAR_FIRST_MONTH }),
          to: monthKeyText({ year: year + 1, month: BOOK_YEAR_FIRST_MONTH - 1 }),
        }
      : null;
  return { periods, wholeYear };
}
