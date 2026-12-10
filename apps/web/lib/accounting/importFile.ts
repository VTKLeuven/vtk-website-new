import "server-only";

import { cellText, readWorkbook, XlsxError, type Sheet } from "@/lib/praesidiumShifts/xlsx";
import { detectDelimiter, parseCsv } from "@/lib/csv";
import type { CodeSheet } from "./import";

/**
 * Een lijst met codes is nooit zo groot. Een tabblad met een losse cel ver
 * buiten de lijst zou anders een tabel van een miljoen rijen worden.
 */
export const MAX_SHEET_ROWS = 5000;
export const MAX_SHEET_COLUMNS = 200;

export type CodeSheetsResult = { ok: true; sheets: CodeSheet[] } | { ok: false; error: "UNREADABLE" | "SHEET_TOO_LARGE" };

/** Een xlsx is een zip: "PK", 3, 4 vooraan. */
function isZip(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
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
    const text = buffer.toString("utf8").replace(/^﻿/, "");
    return { ok: true, sheets: [{ name: fileName, grid: parseCsv(text, detectDelimiter(text)) }] };
  }
  let sheets: Sheet[];
  try {
    sheets = readWorkbook(buffer).sheets.filter((sheet) => !sheet.hidden);
  } catch (error) {
    if (error instanceof XlsxError) return { ok: false, error: "UNREADABLE" };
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
