import "server-only";

import { cellText, readWorkbook, XlsxError, type Sheet } from "@/lib/praesidiumShifts/xlsx";
import { decodeUpload, detectDelimiter, parseCsv } from "@/lib/csv";
import type { CodeSheet } from "./import";

/**
 * Een lijst met codes is nooit zo groot. Een tabblad met een losse cel ver
 * buiten de lijst zou anders een tabel van een miljoen rijen worden.
 */
export const MAX_SHEET_ROWS = 5000;
export const MAX_SHEET_COLUMNS = 200;
/**
 * Hoeveel XML er uit de xlsx mag komen, alle tabbladen samen. Het voorstel van
 * Beheer is een paar honderd kilobyte; meer dan dit is geen lijst met codes
 * meer, of een bestand dat uitgepakt het geheugen wil vullen.
 */
export const MAX_WORKBOOK_BYTES = 16 * 1024 * 1024;

export type CodeSheetsResult = { ok: true; sheets: CodeSheet[] } | { ok: false; error: "UNREADABLE" | "SHEET_TOO_LARGE" };

/** Een xlsx is een zip: "PK", 3, 4 vooraan. */
function isZip(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
}

/**
 * Een oud .xls (een OLE-bestand, D0 CF 11 E0 vooraan) of ander binair bestand.
 * Als CSV gelezen gaf dat "geen codes herkend", terwijl het bestand gewoon niet
 * te openen is: een CSV heeft geen nulbytes.
 */
function isBinary(buffer: Buffer): boolean {
  const ole = buffer.length >= 4 && buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
  return ole || buffer.subarray(0, 8192).includes(0);
}

function sheetGrid(sheet: Sheet): string[][] | null {
  let rows = 0;
  let cols = 0;
  for (const cell of sheet.cells.values()) {
    if (!cellText(cell).trim()) continue;
    rows = Math.max(rows, cell.row);
    cols = Math.max(cols, cell.col);
  }
  if (rows > MAX_SHEET_ROWS || cols > MAX_SHEET_COLUMNS) return null;
  const grid = Array.from({ length: rows }, () => Array.from({ length: cols }, () => ""));
  for (const cell of sheet.cells.values()) {
    if (cell.row > rows || cell.col > cols) continue;
    // De lezer telt vanaf 1, zoals Excel; de tabel vanaf 0.
    grid[cell.row - 1][cell.col - 1] = cellText(cell);
  }
  return grid;
}

/**
 * Het opgeladen bestand als tabbladen: elk zichtbaar tabblad van een xlsx, of
 * de ene tabel van een CSV (genoemd naar het bestand). Een verborgen tabblad
 * telt niet mee: daar staat meestal een oude versie of een hulptabel.
 */
export function readCodeSheets(buffer: Buffer, fileName: string): CodeSheetsResult {
  if (!isZip(buffer)) {
    if (isBinary(buffer)) return { ok: false, error: "UNREADABLE" };
    // Een CSV uit een Belgische Excel is vaak Windows-1252, geen UTF-8.
    const bytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    const text = decodeUpload(bytes).replace(/^﻿/, "");
    return { ok: true, sheets: [{ name: fileName, grid: parseCsv(text, detectDelimiter(text)) }] };
  }
  let sheets: Sheet[];
  try {
    sheets = readWorkbook(buffer, { maxTotalBytes: MAX_WORKBOOK_BYTES }).sheets.filter((sheet) => !sheet.hidden);
  } catch (error) {
    // `readWorkbook` maakt ook van een kapotte zip of XML een `XlsxError`.
    if (error instanceof XlsxError) return { ok: false, error: error.message === "TOO_LARGE" ? "SHEET_TOO_LARGE" : "UNREADABLE" };
    throw error;
  }
  const result: CodeSheet[] = [];
  for (const sheet of sheets) {
    const grid = sheetGrid(sheet);
    if (!grid) return { ok: false, error: "SHEET_TOO_LARGE" };
    result.push({ name: sheet.name, grid });
  }
  return { ok: true, sheets: result };
}
