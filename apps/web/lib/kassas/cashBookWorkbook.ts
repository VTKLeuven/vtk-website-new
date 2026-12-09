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
 * Een formule staat hier zonder `=` vooraan: `write-excel-file` schrijft de
 * waarde letterlijk in `<f>` (zie `lib/inkomsten/workbook.ts`).
 *
 * Altijd in het Nederlands: het is een stuk voor de boekhouders.
 */
import type { CellObject, Row, SheetData } from "write-excel-file/node";
import { monthKeyText, type BalancedLine, type CashBookMonth } from "./cashBook";
import { ledgerYearQuarters, quarterEnd, quarterShort, quarterStart } from "./permanent";

/** De kleuren en notaties uit het rekenblad van Beheer. */
export const CASH_BOOK_SHEET_STYLE = {
  headFill: "#666666",
  headText: "#FFFFFF",
  saldoFill: "#D9D9D9",
  euro: '_(€* #,##0.00_);_(€* -#,##0.00;_(€* "-"??_);_(@_)',
  date: "d-m-yyyy",
  fontFamily: "Times New Roman",
  fontSize: 11,
} as const;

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

/**
 * Het rekenblad van Beheer loopt van augustus tot juli ("Augustus" tot "Juli"),
 * niet van 15 juli tot 14 juli zoals het werkingsjaar: de Excel voor een heel
 * jaar volgt het rekenblad.
 */
export const CASH_BOOK_FIRST_MONTH = 8;

/** De eerste rij met een regel (rij 4, zoals in het rekenblad). */
export const FIRST_LINE_ROW = 4;

/** Lege regels onder de laatste, om in Excel bij te schrijven; het rekenblad had er een tiental. */
export const SPARE_ROWS = 10;

export type CashBookSheet = {
  sheet: string;
  data: SheetData;
  columns: Array<{ width: number }>;
};

/** Een tabbladnaam tussen enkele aanhalingstekens, voor een verwijzing in een formule. */
function sheetRef(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

function euro(cents: number, style: CellObject = {}): CellObject {
  return { value: cents / 100, type: Number, format: CASH_BOOK_SHEET_STYLE.euro, ...style };
}

function formula(value: string, style: CellObject = {}): CellObject {
  return { value, type: "Formula", format: CASH_BOOK_SHEET_STYLE.euro, ...style };
}

const HEAD: CellObject = {
  fontWeight: "bold",
  textColor: CASH_BOOK_SHEET_STYLE.headText,
  backgroundColor: CASH_BOOK_SHEET_STYLE.headFill,
};

/**
 * CODERING zoals in het rekenblad: een hoofdrekening als getal (700100). Een
 * subcode ("700120 12002") blijft tekst, want als getal verloor ze de spatie.
 */
function codeCell(line: BalancedLine): CellObject | null {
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
function spareRow(row: number, openingRow: number): Row {
  return [null, null, null, { columnSpan: 5 }, null, null, null, null, null, null, runningBalance(row, openingRow)];
}

function lineRow(line: BalancedLine, row: number, openingRow: number): Row {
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
    runningBalance(row, openingRow),
  ];
}

/** Een label onderaan in kolom G en H, zoals "Totaal". */
function footRow(label: string, value: CellObject, extra: CellObject | null = null): Row {
  return [
    null,
    null,
    null,
    null,
    null,
    null,
    { ...HEAD, value: label, type: String, align: "right", columnSpan: 2 },
    null,
    value,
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

    const data: SheetData = [
      [
        null,
        null,
        null,
        { value: "PERIODE:", type: String },
        null,
        { value: MONTHS_NL[month.month - 1].toUpperCase(), type: String, fontWeight: "bold", align: "right" },
        { value: month.year, type: Number, fontWeight: "bold", align: "left" },
      ],
      [],
      [
        { ...HEAD, value: "DATUM", type: String },
        { ...HEAD, value: "STUK", type: String },
        { ...HEAD, value: "CODERING", type: String },
        { ...HEAD, value: "OMSCHRIJVING", type: String, columnSpan: 5 },
        null,
        null,
        null,
        null,
        { ...HEAD, value: "Inkomsten", type: String },
        { ...HEAD, value: "Uitgaven", type: String },
        { ...HEAD, value: "Totaal Kas", type: String },
      ],
      ...month.lines.map((line, lineIndex) => lineRow(line, FIRST_LINE_ROW + lineIndex, openingRow)),
      ...Array.from({ length: SPARE_ROWS }, (_, spare) =>
        spareRow(FIRST_LINE_ROW + month.lines.length + spare, openingRow),
      ),
      footRow("Totaal", sum("I"), sum("J")),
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
        // geen marge (zoals `lib/inkomsten/workbook.ts`).
        { value: `ROUND(I${saldoRow},2)=ROUND(K${lastLineRow},2)`, type: "Formula", align: "center" },
      ),
    ];

    return {
      sheet: names[index],
      data,
      columns: [
        { width: 11 },
        { width: 7 },
        { width: 12 },
        { width: 16 },
        { width: 8 },
        { width: 12 },
        { width: 12 },
        { width: 12 },
        { width: 14 },
        { width: 14 },
        { width: 14 },
      ],
    };
  });
}

/**
 * "26-27" voor een heel kasboekjaar (augustus tot juli, zoals "Kasboek 25-26"),
 * "Q4 2026" voor precies een kalenderkwartaal, anders "2026-10 tot 2026-12".
 */
export function cashBookFileLabel(from: { year: number; month: number }, to: { year: number; month: number }): string {
  const pad = (month: number) => String(month).padStart(2, "0");
  if (from.month === CASH_BOOK_FIRST_MONTH && to.year === from.year + 1 && to.month === CASH_BOOK_FIRST_MONTH - 1) {
    return `${pad(from.year % 100)}-${pad(to.year % 100)}`;
  }
  if (from.year === to.year && (from.month - 1) % 3 === 0 && to.month === from.month + 2) {
    return `Q${(from.month + 2) / 3} ${from.year}`;
  }
  if (from.year === to.year && from.month === to.month) return `${from.year}-${pad(from.month)}`;
  return `${from.year}-${pad(from.month)} tot ${to.year}-${pad(to.month)}`;
}

/** Een Excel om te downloaden: van welke maand tot welke ("YYYY-MM", zoals de export ze leest). */
export type CashBookDownload = { label: string; from: string; to: string };

/**
 * Welke Excels de pagina van werkingsjaar `year` aanbiedt. Per kalenderkwartaal
 * (juli tot juni, zoals ze naar de boekhouders gaan) wat begonnen is en niet
 * helemaal voor de startdag ligt, en heel het jaar van augustus tot juli zoals
 * het rekenblad. Heel het jaar hangt niet af van de kwartalen: die lopen tot
 * eind juni, en met een startdag van 1 tot 14 juli is er geen enkel kwartaal,
 * terwijl die julidagen wel bij dit werkingsjaar en op het tabblad Juli horen.
 */
export function cashBookDownloads(
  year: number,
  startDate: Date | null,
  today: Date,
): { quarters: CashBookDownload[]; wholeYear: CashBookDownload | null } {
  const quarters = ledgerYearQuarters(year)
    .filter(
      (quarter) =>
        quarterStart(quarter).getTime() <= today.getTime() &&
        (!startDate || quarterEnd(quarter).getTime() >= startDate.getTime()),
    )
    .map((quarter) => ({
      label: quarterShort(quarter),
      from: monthKeyText({ year: quarter.year, month: quarter.quarter * 3 - 2 }),
      to: monthKeyText({ year: quarter.year, month: quarter.quarter * 3 }),
    }));
  // Het werkingsjaar loopt van 15 juli tot 14 juli, zoals `workingYearOf`.
  const yearStart = Date.UTC(year, 6, 15);
  const yearEnd = Date.UTC(year + 1, 6, 14);
  const wholeYear =
    yearStart <= today.getTime() && (!startDate || startDate.getTime() <= yearEnd)
      ? {
          label: String(year),
          from: monthKeyText({ year, month: CASH_BOOK_FIRST_MONTH }),
          to: monthKeyText({ year: year + 1, month: CASH_BOOK_FIRST_MONTH - 1 }),
        }
      : null;
  return { quarters, wholeYear };
}
