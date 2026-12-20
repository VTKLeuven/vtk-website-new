/**
 * De boekhoudcodes uit een bestand lezen en vergelijken met het register, voor
 * `/admin/boekhoudcodes`. Puur: geen database en geen `node:`-modules
 * (`test/accountingCodesImport.test.ts`). Het rekenblad zelf openen gebeurt in
 * `importFile.ts`; hier komt elk tabblad binnen als een tabel van tekst.
 *
 * De lijst van de penning staat in een rekenblad; dit laat haar die opladen in
 * plaats van elke code met de hand in te tikken. Twee schikkingen:
 *
 * - een lijst met kolomnamen bovenaan (Boekhoudcode, Subcode, Naam), zoals een
 *   CSV die iemand voor deze pagina maakt;
 * - het rekeningstelsel zoals Beheer het bijhoudt ("Voorstel Analytisch
 *   boekhouden", Dopl WEBSITE-106): geen kolomnamen, een tussenkop per klasse
 *   ("70 opbrengsten"), de code met de naam ernaast, een subcode een kolom
 *   verder op de regels eronder, en de opbrengsten en de kosten als twee tabellen
 *   naast elkaar.
 *
 * Een code die niet meer in het bestand staat, wordt nooit vanzelf verwijderd:
 * ticketverkopen en bestellingen hangen eraan.
 */
import { detectDelimiter, parseCsv } from "@/lib/csv";
import { MAX_ACCOUNTING_NAME, normalizeCodeInput, parseMainCode, parseSubSuffix, subCode } from "./codes";

/**
 * Eén code uit het bestand. `line` is de regel (de rij in het rekenblad);
 * `cell` de cel van de code ("L5") wanneer het bestand twee tabellen naast
 * elkaar heeft en de regel alleen niet zegt welke.
 */
export type CodeFileRow = { line: number; cell?: string; main: string; sub: string | null; name: string };

export type CodeFileError = { line: number; cell?: string; message: string };

export type CodeFileResult =
  | { ok: true; rows: CodeFileRow[]; errors: CodeFileError[] }
  | { ok: false; error: "EMPTY" | "COLUMNS" };

/** Kolomnamen die we herkennen, in kleine letters. */
const MAIN_NAMES = ["boekhoudcode", "code", "hoofdrekening", "rekening", "grootboekrekening", "account", "accounting code"];
const SUB_NAMES = ["subcode", "analytische code", "analytisch", "analytic", "analytic code", "analytische rekening"];
const NAME_NAMES = ["naam", "omschrijving", "benaming", "name", "description", "post"];

/** Een CSV: één tabel. */
export function parseAccountingCodesCsv(text: string): CodeFileResult {
  return parseAccountingCodesGrid(parseCsv(text, detectDelimiter(text)));
}

/**
 * Een tabel (een CSV, of een tabblad van een rekenblad): eerst met kolomnamen,
 * en zonder herkende kolomnamen als rekeningstelsel. Leeg is `EMPTY`; geen
 * kolomnamen en geen enkele code van zes cijfers met een naam ernaast is
 * `COLUMNS`.
 */
export function parseAccountingCodesGrid(grid: readonly (readonly string[])[]): CodeFileResult {
  const rows = grid.map((row) => row.map((cell) => (cell ?? "").trim()));
  const first = rows.findIndex((row) => row.some(Boolean));
  if (first === -1) return { ok: false, error: "EMPTY" };
  const byHeader = parseWithHeader(rows, first);
  if (byHeader) return byHeader;
  return parseChartLayout(rows);
}

function parseWithHeader(rows: string[][], headerIndex: number): CodeFileResult | null {
  const header = rows[headerIndex].map((cell) => cell.toLowerCase());
  // In de volgorde van de lijst: heeft het blad een kolom "Post" én "Naam", dan wint "Naam".
  const find = (names: string[]) => {
    for (const name of names) {
      const index = header.indexOf(name);
      if (index !== -1) return index;
    }
    return -1;
  };
  const mainCol = find(MAIN_NAMES);
  const subCol = find(SUB_NAMES);
  const nameCol = find(NAME_NAMES);
  if (mainCol === -1 || nameCol === -1) return null;
  if (!rows.slice(headerIndex + 1).some((row) => row.some(Boolean))) return { ok: false, error: "EMPTY" };

  const result: CodeFileRow[] = [];
  const errors: CodeFileError[] = [];
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const line = i + 1;
    const raw = rows[i];
    const mainRaw = raw[mainCol] ?? "";
    const subRaw = subCol === -1 ? "" : (raw[subCol] ?? "");
    const name = cleanName(raw[nameCol] ?? "");
    if (!mainRaw && !subRaw && !name) continue;

    // "700120 12002" of "70012012002" in één cel.
    const inline = !subRaw ? splitInline(mainRaw) : null;
    const main = parseMainCode(inline?.main ?? mainRaw);
    if (!main) {
      errors.push({ line, message: `"${mainRaw}" is geen hoofdrekening van zes cijfers` });
      continue;
    }
    let sub: string | null = null;
    const subText = inline?.sub ?? subRaw;
    if (subText) {
      sub = parseSubSuffix(subText, main);
      if (!sub) {
        errors.push({ line, message: `"${subText}" is geen subcode van vijf cijfers` });
        continue;
      }
    }
    if (!name) {
      errors.push({ line, message: "de naam ontbreekt" });
      continue;
    }
    result.push({ line, main, sub, name });
  }
  return { ok: true, rows: result, errors };
}

/** Enkel cijfers, na spaties en punten weg ("700 100" is een code, "70 opbrengsten" niet). */
function digitsOnly(cell: string): string | null {
  const digits = normalizeCodeInput(cell);
  return /^\d+$/.test(digits) ? digits : null;
}

/** "700120 12002" of "70012012002": hoofdrekening en subcode in één cel. */
function splitInline(cell: string): { main: string; sub: string } | null {
  const digits = digitsOnly(cell);
  return digits?.length === 11 ? { main: digits.slice(0, 6), sub: digits.slice(6) } : null;
}

function cleanName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").slice(0, MAX_ACCOUNTING_NAME);
}

/** Kolom 0 is A, 26 is AA: zoals het rekenblad de cel noemt. */
export function cellRef(rowIndex: number, colIndex: number): string {
  let letters = "";
  for (let n = colIndex + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return `${letters}${rowIndex + 1}`;
}

/**
 * Het rekeningstelsel zonder kolomnamen. Een codekolom is een kolom met minstens
 * één hoofdrekening van zes cijfers (of hoofdrekening en subcode aaneen, elf
 * cijfers) en een naam ernaast; elke codekolom is een tabel, en de tabellen
 * worden van links naar rechts gelezen, elk van boven naar onder. Zo staan de
 * opbrengsten (links) voor de kosten (rechts) in de volgorde van het register.
 *
 * De kolom rechts van een codekolom is nooit zelf een codekolom: daar staan de
 * subcodes. Eén tikfout van zes cijfers tussen de subcodes ("410015", of
 * "41001.5" zonder het punt) maakte er anders een tabel van hoofdrekeningen van,
 * en dan was elke goede subcode in die kolom een fout. Nu is het één fout, op
 * die ene cel.
 *
 * Per regel van zo'n tabel, met de code in kolom C:
 *
 * - zes cijfers in C: een hoofdrekening, met de naam in C+1. Staat in C+1 een
 *   subcode (enkel cijfers), dan is het die subcode en staat de naam in C+2;
 * - elf cijfers in C: hoofdrekening en subcode aaneen, de naam in C+1;
 * - C leeg en enkel cijfers in C+1: een subcode van de laatste hoofdrekening
 *   erboven, met de naam in C+2;
 * - andere tekst in C ("70 opbrengsten"): een tussenkop. Een subcode eronder
 *   hoort bij geen hoofdrekening meer.
 *
 * Wat ernaast staat (e-mailadressen, "Bestaand/nieuw?", BTW) wordt niet gelezen.
 * Cijfers in de codekolom die geen code zijn, en een subcode die geen vijf
 * cijfers heeft, zijn een fout: liever een melding dan een code die stil
 * ontbreekt. Een subcode als getal verliest in een rekenblad haar nullen
 * vooraan ("00001" wordt 1); die moet als tekst in het blad staan.
 */
function parseChartLayout(rows: string[][]): CodeFileResult {
  const cell = (r: number, c: number) => rows[r]?.[c] ?? "";
  const width = Math.max(0, ...rows.map((row) => row.length));
  const codeColumns: number[] = [];
  const isCode = (text: string) => {
    const length = digitsOnly(text)?.length;
    return length === 6 || length === 11;
  };
  for (let c = 0; c < width; c++) {
    if (codeColumns.at(-1) === c - 1) continue;
    if (rows.some((_, r) => isCode(cell(r, c)) && cell(r, c + 1) !== "")) codeColumns.push(c);
  }
  if (codeColumns.length === 0) return { ok: false, error: "COLUMNS" };

  const result: CodeFileRow[] = [];
  const errors: CodeFileError[] = [];
  for (const c of codeColumns) {
    let current: string | null = null;
    for (let r = 0; r < rows.length; r++) {
      const at = cell(r, c);
      const next = cell(r, c + 1);
      const line = r + 1;
      const ref = cellRef(r, c);
      const fail = (where: string, message: string) => errors.push({ line, cell: where, message });

      if (at) {
        const digits = digitsOnly(at);
        if (digits === null) {
          current = null;
          continue;
        }
        const inline = splitInline(at);
        const main = parseMainCode(inline?.main ?? at);
        if (!main) {
          current = null;
          fail(ref, `"${at}" is geen hoofdrekening van zes cijfers`);
          continue;
        }
        current = main;
        // De subcode in de volgende kolom, op dezelfde regel als haar hoofdrekening.
        const subText = inline?.sub ?? (digitsOnly(next) !== null ? next : "");
        const name = cleanName(inline ? next : subText ? cell(r, c + 2) : next);
        let sub: string | null = null;
        if (subText) {
          sub = parseSubSuffix(subText, main);
          if (!sub) {
            fail(inline ? ref : cellRef(r, c + 1), `"${subText}" is geen subcode van vijf cijfers`);
            continue;
          }
        }
        if (!name) {
          fail(ref, "de naam ontbreekt");
          continue;
        }
        result.push({ line, cell: ref, main, sub, name });
        continue;
      }

      if (digitsOnly(next) === null) continue;
      const subRef = cellRef(r, c + 1);
      if (!current) {
        fail(subRef, `de subcode "${next}" staat niet onder een hoofdrekening`);
        continue;
      }
      const sub = parseSubSuffix(next, current);
      if (!sub) {
        fail(subRef, `"${next}" is geen subcode van vijf cijfers`);
        continue;
      }
      const name = cleanName(cell(r, c + 2));
      if (!name) {
        fail(subRef, "de naam ontbreekt");
        continue;
      }
      result.push({ line, cell: subRef, main: current, sub, name });
    }
  }
  return { ok: true, rows: result, errors };
}

/** Een tabblad van een rekenblad (of de ene tabel van een CSV), als tekst per cel. */
export type CodeSheet = { name: string; grid: string[][] };

/** Een tabblad waarin codes staan, met hoeveel, voor de keuze bij het opladen. */
export type CodeSheetOption = { name: string; codes: number };

export type CodeSheetChoice =
  | { ok: true; sheet: string; file: { rows: CodeFileRow[]; errors: CodeFileError[] }; options: CodeSheetOption[] }
  | { ok: false; error: "EMPTY" | "COLUMNS" };

/**
 * Welk tabblad gelezen wordt: het gevraagde (`wanted`), of anders dat met de
 * meeste codes. Een rekenblad heeft vaak meer tabbladen met codes (het
 * voorstel van Beheer heeft er twee, waarvan één zonder de meeste subcodes);
 * die samenvoegen zou van twee lijsten één maken die niemand zo opschreef.
 * `options` noemt elk tabblad met codes, zodat het scherm een ander kan laten
 * kiezen.
 */
export function chooseCodeSheet(sheets: readonly CodeSheet[], wanted: string | null): CodeSheetChoice {
  const parsed = sheets.map((sheet) => ({ name: sheet.name, result: parseAccountingCodesGrid(sheet.grid) }));
  const usable = parsed.flatMap((entry) =>
    entry.result.ok && entry.result.rows.length + entry.result.errors.length > 0
      ? [{ name: entry.name, file: { rows: entry.result.rows, errors: entry.result.errors } }]
      : [],
  );
  if (usable.length === 0) {
    const anyContent = parsed.some((entry) => entry.result.ok || entry.result.error === "COLUMNS");
    return { ok: false, error: anyContent ? "COLUMNS" : "EMPTY" };
  }
  const options = usable.map((entry) => ({ name: entry.name, codes: entry.file.rows.length }));
  const chosen =
    usable.find((entry) => entry.name === wanted) ??
    usable.reduce((best, entry) => (entry.file.rows.length > best.file.rows.length ? entry : best));
  return { ok: true, sheet: chosen.name, file: chosen.file, options };
}

export type ExistingCode = { id: string; code: string; name: string; parentId: string | null };

export type CodeImportPlan = {
  /** Nieuwe codes, hoofdrekeningen eerst. */
  create: Array<{ code: string; name: string; parentCode: string | null }>;
  rename: Array<{ code: string; from: string; to: string }>;
  unchanged: number;
  /** In het register, niet in het bestand: blijft staan. */
  missing: Array<{ code: string; name: string }>;
  errors: CodeFileError[];
  /** Elke code van het bestand, in de volgorde van het bestand. */
  order: string[];
  /**
   * Of de volgorde van het bestand die van het register wordt: enkel als het
   * bestand de hele lijst bevat. Een bestand met een paar codes zou anders de
   * volgorde van de rest door elkaar schudden; dan komen nieuwe codes achteraan.
   */
  reorder: boolean;
};

/** "op regel 5", of "in L5" wanneer het bestand de cel noemt. */
function where(row: { line: number; cell?: string }): string {
  return row.cell ? `in ${row.cell}` : `op regel ${row.line}`;
}

/** Wat opladen zou doen. Bevat `errors` iets, dan laadt de site niets op. */
export function planAccountingCodeImport(file: { rows: CodeFileRow[]; errors: CodeFileError[] }, existing: readonly ExistingCode[]): CodeImportPlan {
  const byCode = new Map(existing.map((code) => [code.code, code]));
  const errors = [...file.errors];
  const seen = new Map<string, CodeFileRow>();
  const create: CodeImportPlan["create"] = [];
  const rename: CodeImportPlan["rename"] = [];
  const order: string[] = [];
  let unchanged = 0;

  const mainsInFile = new Set(file.rows.filter((row) => !row.sub).map((row) => row.main));
  for (const row of file.rows) {
    const code = row.sub ? subCode(row.main, row.sub) : row.main;
    const earlier = seen.get(code);
    if (earlier !== undefined) {
      errors.push({ line: row.line, cell: row.cell, message: `${code} staat er al ${where(earlier)}` });
      continue;
    }
    seen.set(code, row);
    if (row.sub && !mainsInFile.has(row.main) && !byCode.has(row.main)) {
      errors.push({ line: row.line, cell: row.cell, message: `de hoofdrekening ${row.main} van ${code} staat niet in het bestand en niet in het register` });
      continue;
    }
    order.push(code);
    const current = byCode.get(code);
    if (!current) create.push({ code, name: row.name, parentCode: row.sub ? row.main : null });
    else if (current.name !== row.name) rename.push({ code, from: current.name, to: row.name });
    else unchanged += 1;
  }

  create.sort((a, b) => (a.parentCode ? 1 : 0) - (b.parentCode ? 1 : 0));
  const inFile = new Set(order);
  const missing = existing.filter((code) => !inFile.has(code.code)).map((code) => ({ code: code.code, name: code.name }));
  errors.sort((a, b) => a.line - b.line);
  return { create, rename, unchanged, missing, errors, order, reorder: missing.length === 0 };
}
