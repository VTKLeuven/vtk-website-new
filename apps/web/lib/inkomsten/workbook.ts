/**
 * De Excel-bestanden van /admin/inkomsten, als pure bouwer (de server schrijft
 * ze met `write-excel-file`):
 *
 * - **het blad voor de boekhouder**: per hoofdrekening de code, de naam en het
 *   totaal, meer niet (`accountantSheet`);
 * - **het controlebestand voor Beheer**: het kwartaalblad in de schikking en de
 *   kleuren van het tabblad "4e Kwartaal" van het rekenblad van Beheer (een
 *   kolom per bron en per bankrekening, rechts een groen totaalblok per
 *   rekening), met in elke cel een `SUMIFS` op het tabblad Transacties, plus
 *   een tabblad per bron en de tussenstappen (per groep, per uitbetaling, wat
 *   na te kijken is, wat niet meetelt, de bestanden).
 *
 * De kleuren komen uit dat tabblad; zie `docs/inkomsten.md`.
 *
 * Een formule staat hier zonder `=` vooraan: `write-excel-file` schrijft de
 * waarde letterlijk in `<f>`, en daar hoort volgens de standaard geen `=`.
 * Met het teken erbij las openpyxl `==SUM(...)`.
 */
import type { Cell, CellObject, SheetData } from "write-excel-file/node";
import { brusselsMinutesOfDay, brusselsYMD } from "@/lib/brussels";
import { groupOverviewCodes } from "./codeGroups";
import { postName } from "./labels";
import { isSeparateFee, quarterLineKey, type LineRules } from "./lines";
import { codeKey } from "./match";
import { computeIncomeOverview } from "./overview";
import type { IncomeKindCode, IncomeSourceCode } from "./parse";

/** De kleuren en de getalnotatie van het kwartaalblad van Beheer. */
export const SHEET_STYLE = {
  headFill: "#0B5394",
  headText: "#F3F3F3",
  rowFill: "#C9DAF8",
  totalHeadFill: "#38761D",
  totalHeadText: "#FFFFFF",
  totalFill: "#B6D7A8",
  euro: "[$€-2]\\ #,##0.00",
} as const;

/**
 * De volgorde van de bronnen in het rekenblad: Europabank, SumUp, Mollie,
 * Payconiq, en de Overschrijvingen achteraan, zoals in het oude rekenblad.
 */
const SOURCE_ORDER: readonly IncomeSourceCode[] = ["EUROPABANK", "SUMUP", "MOLLIE", "PAYCONIQ", "TRANSFER"];
const SOURCE_NAMES: Record<IncomeSourceCode, string> = {
  EUROPABANK: "Europabank",
  SUMUP: "SumUp",
  MOLLIE: "Mollie",
  PAYCONIQ: "Payconiq",
  TRANSFER: "Overschrijvingen",
};

export type WorkbookTransaction = {
  occurredAt: Date;
  source: IncomeSourceCode;
  kind: IncomeKindCode;
  channel: string;
  description: string | null;
  amountCents: number;
  /** "2026-09": de maand waarin de regel telt. */
  periodMonth: string | null;
  payoutReference: string | null;
  bankAccount: string | null;
  accountingCode: string | null;
  accountingCodeName: string | null;
  excluded: boolean;
  /** Waarom deze regel deze code kreeg, in woorden. */
  reason: string;
};

export type WorkbookGroup = {
  source: IncomeSourceCode;
  channel: string;
  label: string;
  firstAt: Date;
  lastAt: Date;
  count: number;
  cents: number;
  codes: string;
  reasons: string;
};

export type WorkbookPayout = {
  source: IncomeSourceCode;
  reference: string;
  /** De dag van de overschrijving, als de export ze noemde. */
  paidOn: Date | null;
  firstAt: Date;
  lastAt: Date;
  payments: number;
  refunds: number;
  fees: number;
  reserve: number;
  total: number;
  /** Het deel van `total` in een maand vóór of na de periode (`PayoutGroup`). */
  before: number;
  after: number;
  /** Wat de provider zegt dat hij overschreef (Mollie); null als de export het niet zegt. */
  providerAmount: number | null;
  /** De dag en het bedrag op een opgeladen bankafschrift; null zonder. */
  bankOn: Date | null;
  bankAmount: number | null;
  /**
   * Stortte de provider deze uitbetaling samen met andere in één overschrijving
   * (SumUp-kanalen die samen uitbetaald worden), dan die andere en het bedrag
   * van de hele overschrijving; `bankAmount` is dan enkel het deel van deze.
   */
  bankTogether?: { references: string[]; lineCents: number } | null;
  checked: string;
};

export type WorkbookImport = {
  fileName: string;
  source: IncomeSourceCode;
  createdAt: Date;
  importedBy: string;
  rowsInPeriod: number;
};

export type WorkbookModel = {
  title: string;
  nl: boolean;
  transactions: readonly WorkbookTransaction[];
  /** De plaats van een code in het register (`codeKey` -> index). */
  codeOrder: ReadonlyMap<string, number>;
  /** De naam van een hoofdrekening ("700100" -> "Activiteiten opbrengsten"). */
  mainNames: ReadonlyMap<string, string>;
  /** Wat meetelt: dezelfde regels als het overzicht. */
  lineRules: LineRules;
  /**
   * Wat Mollie in de periode overschreef, wanneer de site de reserve kent: het
   * controleblok van Mollie zet het naast de kolom van het kwartaalblad.
   */
  mollieTransfers: { cents: number; count: number } | null;
  feeCode: { code: string; name: string } | null;
  groups: readonly WorkbookGroup[];
  payouts: readonly WorkbookPayout[];
  imports: readonly WorkbookImport[];
};

export type SheetSpec = {
  sheet: string;
  data: SheetData;
  columns: Array<{ width: number }>;
  stickyRowsCount?: number;
};

// -----------------------------------------------------------------------------
// Hulp
// -----------------------------------------------------------------------------

/** "A", ..., "Z", "AA": de letter van een kolom (0 = A). */
export function columnLetter(index: number): string {
  let n = index + 1;
  let letters = "";
  while (n > 0) {
    const rest = (n - 1) % 26;
    letters = String.fromCharCode(65 + rest) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/** Een tekst in een formule: aanhalingstekens verdubbeld. */
function quote(text: string): string {
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * Excel kent geen tijdzones: een datum wordt getoond zoals hij in UTC staat. Dus
 * geven we de Brusselse wandklok door alsof het UTC is, anders stond een betaling
 * van 00:18 op 1 oktober als 22:18 op 30 september in het bestand.
 */
export function wallClock(date: Date): Date {
  const day = brusselsYMD(date);
  const minutes = brusselsMinutesOfDay(date);
  return new Date(Date.UTC(day.year, day.month - 1, day.day, Math.floor(minutes / 60), minutes % 60, date.getUTCSeconds()));
}

type CellStyle = Omit<CellObject, "value" | "type">;

function euro(cents: number, style: CellStyle = {}): CellObject {
  return { value: cents / 100, type: Number, format: SHEET_STYLE.euro, ...style };
}

// -----------------------------------------------------------------------------
// Het kwartaalblad
// -----------------------------------------------------------------------------

/** De naam van een rij in het Transacties-tabblad, ook voor wat niet meetelt. */
function lineLabel(tx: WorkbookTransaction, model: WorkbookModel): string {
  const { nl } = model;
  if (tx.excluded) return nl ? "Telt niet mee" : "Does not count";
  if (isSeparateFee(tx, model.lineRules)) return nl ? "Kosten, aparte factuur" : "Fees, separate invoice";
  return quarterLineKey(tx, model.lineRules) ?? "";
}

type QuarterColumn = { source: IncomeSourceCode; account: string };
type QuarterLine = { key: string; post: string; main: string | number; analytic: string };

const NO_ACCOUNT_NL = "Rekening niet ingesteld";
const NO_ACCOUNT_EN = "Account not set";

function accountName(account: string | null, nl: boolean): string {
  return account ?? (nl ? NO_ACCOUNT_NL : NO_ACCOUNT_EN);
}

/** Waar het kwartaalblad begint: drie kolommen tekst, dan de bronnen; drie koprijen, dan de regels. */
const QUARTER_FIRST_SOURCE = 3;
const QUARTER_FIRST_DATA_ROW = 4;

/** De kolommen en regels van het kwartaalblad; de tabbladen per bron zoeken er hun cellen in. */
type QuarterLayout = {
  counted: WorkbookTransaction[];
  columns: QuarterColumn[];
  accounts: string[];
  lines: QuarterLine[];
};

function quarterLayout(model: WorkbookModel): QuarterLayout {
  const { nl } = model;
  const counted = model.transactions.filter((tx) => quarterLineKey(tx, model.lineRules) !== null);

  // Kolommen: per bron en per rekening; daarna het totaalblok per rekening.
  const columnKeys = new Map<string, QuarterColumn>();
  for (const tx of counted) {
    const account = accountName(tx.bankAccount, nl);
    columnKeys.set(`${tx.source}|${account}`, { source: tx.source, account });
  }
  const sortAccounts = (a: string, b: string) =>
    (a === accountName(null, nl) ? 1 : 0) - (b === accountName(null, nl) ? 1 : 0) || a.localeCompare(b);
  const columns = [...columnKeys.values()].sort(
    (a, b) => SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source) || sortAccounts(a.account, b.account),
  );
  const accounts = [...new Set(columns.map((column) => column.account))].sort(sortAccounts);

  // Rijen: de codes in de volgorde van het register, dan kosten, reserve en wat nog na te kijken is.
  const codes = [...new Set(counted.flatMap((tx) => (tx.accountingCode && tx.kind !== "FEE" && tx.kind !== "RESERVE" ? [tx.accountingCode] : [])))];
  const rank = (code: string) => model.codeOrder.get(codeKey(code)) ?? Number.MAX_SAFE_INTEGER;
  codes.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const names = new Map(counted.map((tx) => [tx.accountingCode ?? "", tx.accountingCodeName ?? ""]));
  const lines: QuarterLine[] = codes.map((code) => {
    const [main, analytic = ""] = code.split(" ");
    return {
      key: code,
      post: postName(code, names.get(code) ?? null, (name) => model.mainNames.get(name)),
      main: /^\d+$/.test(main) ? Number(main) : main,
      analytic,
    };
  });
  const hasKind = (kind: IncomeKindCode) => counted.some((tx) => tx.kind === kind);
  if (hasKind("FEE")) {
    const [main, analytic = ""] = (model.feeCode?.code ?? "").split(" ");
    lines.push({
      key: "Kosten",
      post: nl ? "Financiële kosten" : "Financial costs",
      main: /^\d+$/.test(main) ? Number(main) : main,
      analytic,
    });
  }
  if (hasKind("RESERVE")) {
    // Zonder boekhoudcode: het is geld dat Mollie nog bijhoudt, geen opbrengst
    // van een post (Beheer, november 2026). Het rekenblad zette er "x".
    lines.push({ key: "Reserve", post: nl ? "Wijziging dynamische reserve" : "Change in rolling reserve", main: "", analytic: "" });
  }
  if (counted.some((tx) => quarterLineKey(tx, model.lineRules) === "Na te kijken")) {
    lines.push({ key: "Na te kijken", post: nl ? "Na te kijken (nog geen code)" : "To review (no code yet)", main: "", analytic: "" });
  }
  return { counted, columns, accounts, lines };
}

/**
 * Het kwartaalblad. Met `formulas` telt elke cel met een `SUMIFS` op het tabblad
 * Transacties (voor het controlebestand); zonder staan er de bedragen zelf,
 * waarmee de tests het blad narekenen.
 */
export function quarterSheet(model: WorkbookModel, options: { formulas: boolean }, layout = quarterLayout(model)): SheetSpec {
  const { nl } = model;
  const { counted, columns, accounts, lines } = layout;

  const sums = new Map<string, number>();
  for (const tx of counted) {
    const key = `${quarterLineKey(tx, model.lineRules)}|${tx.source}|${accountName(tx.bankAccount, nl)}`;
    sums.set(key, (sums.get(key) ?? 0) + tx.amountCents);
  }

  const head: CellStyle = { backgroundColor: SHEET_STYLE.headFill, textColor: SHEET_STYLE.headText };
  const headBold: CellStyle = { ...head, fontWeight: "bold" };
  const totalHead: CellStyle = { backgroundColor: SHEET_STYLE.totalHeadFill, textColor: SHEET_STYLE.totalHeadText };
  const row: CellStyle = { backgroundColor: SHEET_STYLE.rowFill };
  const firstSource = QUARTER_FIRST_SOURCE;
  const lastSource = firstSource + columns.length - 1;
  const firstAccount = lastSource + 1;
  const firstDataRow = QUARTER_FIRST_DATA_ROW;
  const lastDataRow = firstDataRow + lines.length - 1;
  const sourceRange = (r: number) => `$${columnLetter(firstSource)}${r}:$${columnLetter(lastSource)}${r}`;
  /** De rekening per bronkolom staat in rij 3: daar zoekt het totaalblok op. */
  const accountHeaderRange = `$${columnLetter(firstSource)}$3:$${columnLetter(lastSource)}$3`;
  const accountBorders = (index: number, extra: CellStyle = {}): CellStyle => ({
    ...(index === 0 ? { leftBorderStyle: "thin", leftBorderColor: "#000000" } : {}),
    ...(index === accounts.length - 1 ? { rightBorderStyle: "thin", rightBorderColor: "#000000" } : {}),
    ...extra,
  });

  const data: SheetData = [];

  // Rij 1: de titel over de bronnen, "Totaal" over het totaalblok.
  data.push([
    { value: model.title, ...headBold, columnSpan: 3 + columns.length },
    ...Array<Cell>(2 + columns.length).fill(null),
    ...(accounts.length
      ? [
          {
            value: nl ? "Totaal" : "Total",
            ...totalHead,
            fontWeight: "bold" as const,
            align: "center" as const,
            columnSpan: accounts.length,
            topBorderStyle: "thin" as const,
            leftBorderStyle: "thin" as const,
            rightBorderStyle: "thin" as const,
          },
          ...Array<Cell>(accounts.length - 1).fill(null),
        ]
      : []),
  ]);
  // Rij 2: de bron per kolom; in het totaalblok de rekening, over twee rijen.
  data.push([
    { value: "", ...head },
    { value: "", ...head },
    { value: "", ...head },
    ...columns.map((column) => ({ value: SOURCE_NAMES[column.source], ...head })),
    ...accounts.map((account, index) => ({
      value: account,
      ...accountBorders(index, { ...totalHead, rowSpan: 2, bottomBorderStyle: "thin" }),
    })),
  ]);
  // Rij 3: de koppen van de rijen, en per bronkolom haar rekening.
  data.push([
    { value: nl ? "Post" : "Post", ...head },
    { value: nl ? "Boekhoudcode" : "Accounting code", ...head },
    { value: nl ? "Analytische code" : "Analytic code", ...head },
    ...columns.map((column) => ({ value: column.account, ...head })),
    ...Array<Cell>(accounts.length).fill(null),
  ]);

  lines.forEach((line, lineIndex) => {
    const r = firstDataRow + lineIndex;
    const isLast = lineIndex === lines.length - 1;
    data.push([
      { value: line.post, ...row },
      typeof line.main === "number" ? { value: line.main, type: Number, ...row } : { value: line.main, ...row },
      { value: line.analytic, ...row },
      ...columns.map((column): Cell => {
        if (options.formulas) {
          return {
            type: "Formula",
            value: `SUMIFS(Transacties!$E:$E,Transacties!$I:$I,${quote(line.key)},Transacties!$B:$B,${quote(SOURCE_NAMES[column.source])},Transacties!$H:$H,${quote(column.account)})`,
            format: SHEET_STYLE.euro,
            ...row,
            fontWeight: "bold",
          };
        }
        const cents = sums.get(`${line.key}|${column.source}|${column.account}`);
        return cents === undefined ? { value: "", ...row } : euro(cents, { ...row, fontWeight: "bold" });
      }),
      ...accounts.map((account, index): Cell => {
        const style = accountBorders(index, {
          backgroundColor: SHEET_STYLE.totalFill,
          ...(isLast ? { bottomBorderStyle: "thin" as const, bottomBorderColor: "#000000" } : {}),
        });
        if (options.formulas) {
          return {
            type: "Formula",
            value: `SUMIF(${accountHeaderRange},${quote(account)},${sourceRange(r)})`,
            format: SHEET_STYLE.euro,
            ...style,
          };
        }
        const cents = columns
          .filter((column) => column.account === account)
          .reduce((sum, column) => sum + (sums.get(`${line.key}|${column.source}|${column.account}`) ?? 0), 0);
        return euro(cents, style);
      }),
    ]);
  });

  // TOTAAL GEHEEL
  const columnTotal = (index: number, values: () => number): CellObject =>
    options.formulas && lines.length > 0
      ? {
          type: "Formula",
          value: `SUM(${columnLetter(index)}${firstDataRow}:${columnLetter(index)}${lastDataRow})`,
          format: SHEET_STYLE.euro,
        }
      : euro(values());
  data.push([
    { value: "", ...head },
    { value: nl ? "TOTAAL GEHEEL" : "GRAND TOTAL", ...headBold },
    { value: "", ...head },
    ...columns.map((column, index) => ({
      ...columnTotal(firstSource + index, () =>
        counted
          .filter((tx) => tx.source === column.source && accountName(tx.bankAccount, nl) === column.account)
          .reduce((sum, tx) => sum + tx.amountCents, 0),
      ),
      ...headBold,
    })),
    ...accounts.map((account, index) => ({
      ...columnTotal(firstAccount + index, () =>
        counted.filter((tx) => accountName(tx.bankAccount, nl) === account).reduce((sum, tx) => sum + tx.amountCents, 0),
      ),
      ...accountBorders(index, {
        backgroundColor: SHEET_STYLE.totalHeadFill,
        textColor: SHEET_STYLE.headText,
        fontWeight: "bold",
        bottomBorderStyle: "thin",
      }),
    })),
  ]);

  return {
    sheet: nl ? "Kwartaalblad" : "Quarter sheet",
    data,
    columns: [{ width: 28 }, { width: 19 }, { width: 17 }, ...columns.map(() => ({ width: 18 })), ...accounts.map(() => ({ width: 25 }))],
  };
}

// -----------------------------------------------------------------------------
// De tussenstappen
// -----------------------------------------------------------------------------

function headerRow(labels: string[]): Cell[] {
  return labels.map((label) => ({
    value: label,
    fontWeight: "bold",
    backgroundColor: SHEET_STYLE.headFill,
    textColor: SHEET_STYLE.headText,
  }));
}

const DATE_TIME = "dd/mm/yyyy hh:mm";
const DATE = "dd/mm/yyyy";

function kindLabel(kind: IncomeKindCode, nl: boolean): string {
  const labels: Record<IncomeKindCode, [string, string]> = {
    PAYMENT: ["Betaling", "Payment"],
    REFUND: ["Terugbetaling", "Refund"],
    FEE: ["Kosten", "Fees"],
    RESERVE: ["Reserve", "Reserve"],
  };
  return labels[kind][nl ? 0 : 1];
}

/**
 * Elke transactie van de periode, met de regel van het kwartaalblad waarin ze
 * telt (kolom I): daar rekenen de formules van het kwartaalblad op. De kolommen
 * liggen dus vast; schuif er niets tussen zonder `quarterSheet` mee te passen.
 */
export function transactionsSheet(model: WorkbookModel): SheetSpec {
  const { nl } = model;
  const data: SheetData = [
    headerRow(
      nl
        ? ["Datum", "Bron", "Kanaal", "Omschrijving", "Bedrag", "Maand", "Uitbetaling", "Rekening", "Regel in kwartaalblad", "Boekhoudcode", "Naam code", "Soort", "Telt mee", "Waarom"]
        : ["Date", "Source", "Channel", "Description", "Amount", "Month", "Payout", "Account", "Quarter sheet line", "Accounting code", "Code name", "Kind", "Counts", "Why"],
    ),
  ];
  const sorted = [...model.transactions].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  for (const tx of sorted) {
    const counts = quarterLineKey(tx, model.lineRules) !== null;
    data.push([
      { value: wallClock(tx.occurredAt), type: Date, format: DATE_TIME },
      SOURCE_NAMES[tx.source],
      tx.channel,
      tx.description ?? "",
      euro(tx.amountCents),
      tx.periodMonth ?? "",
      tx.payoutReference ?? "",
      accountName(tx.bankAccount, nl),
      lineLabel(tx, model),
      tx.accountingCode ?? "",
      tx.accountingCodeName ?? "",
      kindLabel(tx.kind, nl),
      counts ? (nl ? "ja" : "yes") : nl ? "nee" : "no",
      tx.reason,
    ]);
  }
  return {
    // Vaste naam in beide talen: de formules van het kwartaalblad verwijzen ernaar.
    sheet: "Transacties",
    data,
    columns: [18, 10, 20, 40, 12, 9, 18, 24, 20, 16, 24, 13, 9, 50].map((width) => ({ width })),
    stickyRowsCount: 1,
  };
}

/** Waar het tabblad van een bron zijn totaal in het kwartaalblad vindt. */
export type QuarterTotalCells = {
  /** De naam van het tabblad kwartaalblad. */
  sheet: string;
  /** De rij TOTAAL GEHEEL, 1-gebaseerd. */
  totalRow: number;
  /** De kolommen van deze bron (een per rekening), als letters; leeg als niets ervan meetelt. */
  columns: string[];
};

/** Een tabbladnaam in een formule: altijd tussen enkele aanhalingstekens. */
function sheetRef(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

/**
 * Eén bron, zoals een tabblad van het rekenblad: haar regels met dezelfde
 * kolommen als Transacties (zonder Bron), en rechtsboven een controleblok met
 * formules op die regels: per soort, wat meetelt, wat niet, wat het
 * kwartaalblad voor deze bron telt, en het verschil. Dat verschil hoort nul te
 * zijn: is het dat niet, dan tellen het kwartaalblad en dit tabblad iets
 * anders.
 */
export function sourceSheet(model: WorkbookModel, source: IncomeSourceCode, quarter: QuarterTotalCells): SheetSpec {
  const { nl } = model;
  const yes = nl ? "ja" : "yes";
  const no = nl ? "nee" : "no";
  const rows = model.transactions
    .filter((tx) => tx.source === source)
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  const last = 1 + rows.length;
  const range = (column: string) => `$${column}$2:$${column}$${last}`;
  // Bedrag (D), Soort (K) en Telt mee (L): de kolommen hieronder, zonder Bron.
  const amounts = range("D");
  const kinds = range("K");
  const counts = range("L");

  const formula = (value: string, style: CellStyle = {}): CellObject => ({ type: "Formula", value, format: SHEET_STYLE.euro, ...style });
  const summary: Array<[string, CellObject]> = [];
  const kindTotals: Record<IncomeKindCode, [string, string]> = {
    PAYMENT: ["Betalingen", "Payments"],
    REFUND: ["Terugbetalingen", "Refunds"],
    FEE: ["Kosten", "Fees"],
    RESERVE: ["Reserve", "Reserve"],
  };
  for (const kind of ["PAYMENT", "REFUND", "FEE", "RESERVE"] as const) {
    if (!rows.some((tx) => tx.kind === kind && quarterLineKey(tx, model.lineRules) !== null)) continue;
    summary.push([
      kindTotals[kind][nl ? 0 : 1],
      formula(`SUMIFS(${amounts},${kinds},${quote(kindLabel(kind, nl))},${counts},${quote(yes)})`),
    ]);
  }
  const countedRow = 2 + summary.length;
  summary.push([nl ? "Telt mee" : "Counts", formula(`SUMIFS(${amounts},${counts},${quote(yes)})`, { fontWeight: "bold" })]);
  let notCountedRow: number | null = null;
  if (rows.some((tx) => quarterLineKey(tx, model.lineRules) === null)) {
    notCountedRow = 2 + summary.length;
    summary.push([nl ? "Telt niet mee" : "Does not count", formula(`SUMIFS(${amounts},${counts},${quote(no)})`)]);
  }
  const quarterRow = 2 + summary.length;
  summary.push([
    nl ? "In het kwartaalblad" : "In the quarter sheet",
    quarter.columns.length > 0
      ? formula(`SUM(${quarter.columns.map((column) => `${sheetRef(quarter.sheet)}!${column}${quarter.totalRow}`).join(",")})`)
      : euro(0),
  ]);
  // Afgerond op de cent: twee sommen van dezelfde bedragen in een andere volgorde
  // verschillen anders in de vijftiende decimaal, en dat toont Excel als -0,00.
  summary.push([
    nl ? "Verschil (hoort 0 te zijn)" : "Difference (should be 0)",
    formula(`ROUND(P${countedRow}-P${quarterRow},2)`, { fontWeight: "bold" }),
  ]);
  // Mollie: met de berekende reserve is de kolom wat Mollie overschreef, min wat
  // niet meetelt. Een tweede controle die nul hoort te zijn.
  if (source === "MOLLIE" && model.mollieTransfers) {
    const transfersRow = 2 + summary.length;
    summary.push([
      nl ? `Overgeschreven (${model.mollieTransfers.count})` : `Transferred (${model.mollieTransfers.count})`,
      euro(model.mollieTransfers.cents),
    ]);
    summary.push([
      nl ? "Kwartaalblad min overgeschreven, plus wat niet meetelt (hoort 0 te zijn)" : "Quarter sheet minus transferred, plus what does not count (should be 0)",
      formula(`ROUND(P${quarterRow}-P${transfersRow}${notCountedRow ? `+P${notCountedRow}` : ""},2)`, { fontWeight: "bold" }),
    ]);
  }

  const data: SheetData = [
    [
      ...headerRow(
        nl
          ? ["Datum", "Kanaal", "Omschrijving", "Bedrag", "Maand", "Uitbetaling", "Rekening", "Regel in kwartaalblad", "Boekhoudcode", "Naam code", "Soort", "Telt mee", "Waarom"]
          : ["Date", "Channel", "Description", "Amount", "Month", "Payout", "Account", "Quarter sheet line", "Accounting code", "Code name", "Kind", "Counts", "Why"],
      ),
      null,
      ...headerRow([nl ? `Controle ${SOURCE_NAMES[source]}` : `Check ${SOURCE_NAMES[source]}`, ""]),
    ],
  ];
  const height = Math.max(rows.length, summary.length);
  for (let index = 0; index < height; index++) {
    const tx = rows[index];
    const line = summary[index];
    data.push([
      ...(tx
        ? [
            { value: wallClock(tx.occurredAt), type: Date, format: DATE_TIME },
            tx.channel,
            tx.description ?? "",
            euro(tx.amountCents),
            tx.periodMonth ?? "",
            tx.payoutReference ?? "",
            accountName(tx.bankAccount, nl),
            lineLabel(tx, model),
            tx.accountingCode ?? "",
            tx.accountingCodeName ?? "",
            kindLabel(tx.kind, nl),
            quarterLineKey(tx, model.lineRules) !== null ? yes : no,
            tx.reason,
          ]
        : Array<Cell>(13).fill(null)),
      null,
      ...(line ? [{ value: line[0], fontWeight: line[1].fontWeight }, line[1]] : [null, null]),
    ] as Cell[]);
  }
  return {
    sheet: SOURCE_NAMES[source],
    data,
    columns: [18, 20, 40, 12, 9, 18, 24, 20, 16, 24, 13, 9, 50, 3, 26, 14].map((width) => ({ width })),
    stickyRowsCount: 1,
  };
}

export function groupsSheet(model: WorkbookModel): SheetSpec {
  const { nl } = model;
  const data: SheetData = [
    headerRow(
      nl
        ? ["Bron", "Kanaal", "Dag of tekst", "Eerste", "Laatste", "Aantal", "Bedrag", "Boekhoudcode", "Waarom"]
        : ["Source", "Channel", "Day or text", "First", "Last", "Count", "Amount", "Accounting code", "Why"],
    ),
  ];
  for (const group of model.groups) {
    data.push([
      SOURCE_NAMES[group.source],
      group.channel,
      group.label,
      { value: wallClock(group.firstAt), type: Date, format: DATE_TIME },
      { value: wallClock(group.lastAt), type: Date, format: DATE_TIME },
      { value: group.count, type: Number },
      euro(group.cents),
      group.codes,
      group.reasons,
    ]);
  }
  return {
    sheet: nl ? "Per groep" : "Per group",
    data,
    columns: [10, 20, 34, 18, 18, 8, 12, 24, 50].map((width) => ({ width })),
    stickyRowsCount: 1,
  };
}

export function payoutsSheet(model: WorkbookModel): SheetSpec {
  const { nl } = model;
  const data: SheetData = [
    headerRow(
      nl
        ? ["Bron", "Uitbetaling", "Overgeschreven op", "Eerste regel", "Laatste regel", "Betalingen", "Terugbetalingen", "Kosten", "Reserve", "Totaal", "Waarvan vóór de periode", "Waarvan na de periode", "Volgens de provider", "Op de bank op", "Bedrag op de bank", "Samen overgeschreven met", "Hele overschrijving", "Afgevinkt"]
        : ["Source", "Payout", "Transferred on", "First row", "Last row", "Payments", "Refunds", "Fees", "Reserve", "Total", "Of which before the period", "Of which after the period", "According to the provider", "On the bank on", "Amount on the bank", "Transferred together with", "Whole transfer", "Checked"],
    ),
  ];
  for (const payout of model.payouts) {
    data.push([
      SOURCE_NAMES[payout.source],
      payout.reference,
      payout.paidOn ? { value: payout.paidOn, type: Date, format: DATE } : "",
      { value: wallClock(payout.firstAt), type: Date, format: DATE },
      { value: wallClock(payout.lastAt), type: Date, format: DATE },
      euro(payout.payments),
      euro(payout.refunds),
      euro(payout.fees),
      euro(payout.reserve),
      euro(payout.total, { fontWeight: "bold" }),
      payout.before ? euro(payout.before) : "",
      payout.after ? euro(payout.after) : "",
      payout.providerAmount === null ? "" : euro(payout.providerAmount),
      payout.bankOn ? { value: payout.bankOn, type: Date, format: DATE } : "",
      payout.bankAmount === null ? "" : euro(payout.bankAmount),
      // Op het afschrift staat de hele overschrijving, niet het deel hierboven.
      payout.bankTogether ? payout.bankTogether.references.join(", ") : "",
      payout.bankTogether ? euro(payout.bankTogether.lineCents) : "",
      payout.checked,
    ]);
  }
  return {
    sheet: nl ? "Per uitbetaling" : "Per payout",
    data,
    columns: [12, 20, 16, 14, 14, 13, 15, 12, 12, 13, 15, 15, 18, 14, 16, 28, 16, 36].map((width) => ({ width })),
    stickyRowsCount: 1,
  };
}

/** Wat nog na te kijken is, of wat niet meetelt, als een kortere lijst. */
export function filteredSheet(model: WorkbookModel, which: "open" | "excluded"): SheetSpec {
  const { nl } = model;
  const rows = model.transactions.filter((tx) =>
    // "Telt niet mee" is wat met de hand uitgesloten werd; de kosten met een
    // aparte factuur zijn honderden regels die elk zo horen, die staan hier niet.
    which === "open" ? quarterLineKey(tx, model.lineRules) === "Na te kijken" : tx.excluded,
  );
  const data: SheetData = [
    headerRow(nl ? ["Datum", "Bron", "Kanaal", "Omschrijving", "Bedrag", "Waarom"] : ["Date", "Source", "Channel", "Description", "Amount", "Why"]),
  ];
  for (const tx of [...rows].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())) {
    data.push([
      { value: wallClock(tx.occurredAt), type: Date, format: DATE_TIME },
      SOURCE_NAMES[tx.source],
      tx.channel,
      tx.description ?? "",
      euro(tx.amountCents),
      tx.reason,
    ]);
  }
  return {
    sheet: which === "open" ? (nl ? "Na te kijken" : "To review") : nl ? "Telt niet mee" : "Does not count",
    data,
    columns: [18, 10, 20, 40, 12, 50].map((width) => ({ width })),
    stickyRowsCount: 1,
  };
}

export function importsSheet(model: WorkbookModel): SheetSpec {
  const { nl } = model;
  const data: SheetData = [
    headerRow(nl ? ["Bestand", "Bron", "Geüpload op", "Door", "Regels in deze periode"] : ["File", "Source", "Uploaded on", "By", "Rows in this period"]),
  ];
  for (const file of model.imports) {
    data.push([
      file.fileName,
      SOURCE_NAMES[file.source],
      { value: wallClock(file.createdAt), type: Date, format: DATE_TIME },
      file.importedBy,
      { value: file.rowsInPeriod, type: Number },
    ]);
  }
  return {
    sheet: nl ? "Bestanden" : "Files",
    data,
    columns: [40, 10, 18, 24, 20].map((width) => ({ width })),
    stickyRowsCount: 1,
  };
}

/**
 * Het blad voor de boekhouder: per hoofdrekening de boekhoudcode, haar naam en
 * het totaal over alle bronnen en rekeningen. De boekhouders vroegen het zo in
 * december 2026 (Dopl WEBSITE-R47): de eerste, tweede en laatste kolom van het
 * overzicht op het scherm. Het rekent dan ook met dezelfde twee functies
 * (`computeIncomeOverview`, `groupOverviewCodes`); wat nog na te kijken is, de
 * kosten en de reserve staan eronder, zodat het totaal dat van het scherm is.
 */
export function accountantSheet(model: WorkbookModel): SheetSpec {
  const { nl, feeCode } = model;
  const overview = computeIncomeOverview(model.transactions, model.codeOrder, model.lineRules);
  const groups = groupOverviewCodes(overview.codes, {
    nameOf: (code) => model.mainNames.get(code),
    rankOf: (code) => model.codeOrder.get(codeKey(code)),
  });
  const lines = [
    ...groups.map((group) => ({ code: group.code, name: group.name, cents: group.total, count: group.count })),
    {
      code: "",
      name: nl ? "Na te kijken (nog geen code)" : "To review (no code yet)",
      cents: overview.unassigned.total,
      count: overview.unassigned.count,
    },
    {
      code: feeCode?.code ?? "",
      name: feeCode?.name ?? (nl ? "Financiële kosten" : "Financial costs"),
      cents: overview.fees.total,
      count: overview.fees.count,
    },
    {
      code: "",
      name: nl ? "Wijziging dynamische reserve" : "Change in rolling reserve",
      cents: overview.reserve.total,
      count: overview.reserve.count,
    },
  ].filter((line) => line.count > 0);

  const head: CellStyle = { backgroundColor: SHEET_STYLE.headFill, textColor: SHEET_STYLE.headText, fontWeight: "bold" };
  const row: CellStyle = { backgroundColor: SHEET_STYLE.rowFill };
  return {
    sheet: nl ? "Online inkomsten" : "Online income",
    data: [
      [{ value: model.title, ...head, columnSpan: 3 }, null, null],
      [
        { value: nl ? "Boekhoudcode" : "Accounting code", ...head },
        { value: nl ? "Naam" : "Name", ...head },
        { value: nl ? "Totaal" : "Total", ...head, align: "right" },
      ],
      ...lines.map((line): Cell[] => [
        // Een getal, zoals in het kwartaalblad: Excel klaagt anders over tekst.
        /^\d+$/.test(line.code)
          ? { value: Number(line.code), type: Number, align: "left", ...row }
          : { value: line.code, ...row },
        { value: line.name, ...row },
        euro(line.cents, { ...row, fontWeight: "bold" }),
      ]),
      [{ value: "", ...head }, { value: nl ? "TOTAAL" : "TOTAL", ...head }, euro(overview.totals.total, head)],
    ],
    columns: [16, 44, 18].map((width) => ({ width })),
    stickyRowsCount: 2,
  };
}

/** Het bestand voor de boekhouder: één tabblad. */
export function accountantWorkbook(model: WorkbookModel): SheetSpec[] {
  return [accountantSheet(model)];
}

/** Het controlebestand voor Beheer: het kwartaalblad met formules, en elke tussenstap. */
export function controlWorkbook(model: WorkbookModel): SheetSpec[] {
  const layout = quarterLayout(model);
  const quarter = quarterSheet(model, { formulas: true }, layout);
  // Een tabblad per bron met regels in de periode, in de volgorde van het kwartaalblad.
  const sources = SOURCE_ORDER.filter((source) => model.transactions.some((tx) => tx.source === source));
  return [
    quarter,
    transactionsSheet(model),
    ...sources.map((source) =>
      sourceSheet(model, source, {
        sheet: quarter.sheet,
        totalRow: QUARTER_FIRST_DATA_ROW + layout.lines.length,
        columns: layout.columns.flatMap((column, index) => (column.source === source ? [columnLetter(QUARTER_FIRST_SOURCE + index)] : [])),
      }),
    ),
    groupsSheet(model),
    payoutsSheet(model),
    filteredSheet(model, "open"),
    filteredSheet(model, "excluded"),
    importsSheet(model),
  ];
}
