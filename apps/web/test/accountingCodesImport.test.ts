import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import writeXlsxFile from "write-excel-file/node";
import {
  cellRef,
  chooseCodeSheet,
  parseAccountingCodesCsv,
  parseAccountingCodesGrid,
  planAccountingCodeImport,
  type ExistingCode,
} from "@/lib/accounting/import";
import { MAX_WORKBOOK_BYTES, readCodeSheets } from "@/lib/accounting/importFile";
import { readWorkbook, XlsxError } from "@/lib/praesidiumShifts/xlsx";

const existing: ExistingCode[] = [
  { id: "a", code: "700100", name: "Activiteiten opbrengsten", parentId: null },
  { id: "b", code: "700100 10001", name: "Cantussen", parentId: "a" },
  { id: "c", code: "740100", name: "Logistiek opbrengsten", parentId: null },
];

function plan(text: string) {
  const parsed = parseAccountingCodesCsv(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return planAccountingCodeImport(parsed, existing);
}

describe("boekhoudcodes opladen", () => {
  it("leest code, subcode en naam, met puntkomma of komma", () => {
    const result = parseAccountingCodesCsv("Boekhoudcode;Subcode;Naam\n700 100;;Activiteiten opbrengsten\n700100;10002;TD\n");
    expect(result).toEqual({
      ok: true,
      errors: [],
      rows: [
        { line: 2, main: "700100", sub: null, name: "Activiteiten opbrengsten" },
        { line: 3, main: "700100", sub: "10002", name: "TD" },
      ],
    });
  });

  it("leest een subcode in dezelfde cel als de code, met of zonder spatie", () => {
    const result = parseAccountingCodesCsv("Code,Naam\n700100 10003,Partybus\n70010010004,Toernooitjes\n");
    expect(result.ok && result.rows.map((row) => [row.main, row.sub])).toEqual([
      ["700100", "10003"],
      ["700100", "10004"],
    ]);
  });

  it("verkiest de kolom Naam boven een kolom Post", () => {
    const result = parseAccountingCodesCsv("Post,Boekhoudcode,Naam\nActiviteiten,700100,Activiteiten opbrengsten\n");
    expect(result.ok && result.rows[0].name).toBe("Activiteiten opbrengsten");
  });

  it("zegt welke kolommen het verwacht", () => {
    expect(parseAccountingCodesCsv("Iets,Anders\n1,2\n")).toEqual({ ok: false, error: "COLUMNS" });
  });

  it("toont wat nieuw is, wat hernoemd wordt en wat niet in het bestand staat", () => {
    const result = plan("Boekhoudcode,Subcode,Naam\n700100,,Activiteiten\n700100,10001,Cantussen\n700100,10002,TD\n700110,,Cultuur opbrengsten\n700110,11001,Quiz\n");
    expect(result.create).toEqual([
      { code: "700110", name: "Cultuur opbrengsten", parentCode: null },
      { code: "700100 10002", name: "TD", parentCode: "700100" },
      { code: "700110 11001", name: "Quiz", parentCode: "700110" },
    ]);
    expect(result.rename).toEqual([{ code: "700100", from: "Activiteiten opbrengsten", to: "Activiteiten" }]);
    expect(result.unchanged).toBe(1);
    // Niet in het bestand: blijft staan, wordt nooit vanzelf verwijderd.
    expect(result.missing).toEqual([{ code: "740100", name: "Logistiek opbrengsten" }]);
    expect(result.order).toEqual(["700100", "700100 10001", "700100 10002", "700110", "700110 11001"]);
    expect(result.errors).toEqual([]);
    // 740100 staat niet in het bestand: dan bepaalt het bestand de volgorde niet.
    expect(result.reorder).toBe(false);
  });

  it("neemt de volgorde van het bestand over als het de hele lijst bevat", () => {
    const result = plan("Boekhoudcode,Subcode,Naam\n740100,,Logistiek opbrengsten\n700100,,Activiteiten opbrengsten\n700100,10001,Cantussen\n");
    expect(result.reorder).toBe(true);
    expect(result.order).toEqual(["740100", "700100", "700100 10001"]);
  });

  it("weigert een foute regel, een dubbele code en een subcode zonder hoofdrekening", () => {
    const result = plan("Boekhoudcode,Subcode,Naam\n12345,,Te kort\n700100,1,Te korte subcode\n700100,10001,Cantussen\n700100,10001,Nog eens\n799999,10001,Wees\n");
    expect(result.errors.map((error) => error.line)).toEqual([2, 3, 5, 6]);
  });
});

/*
 * Het rekeningstelsel zoals Beheer het bijhoudt (Dopl WEBSITE-106): geen
 * kolomnamen, een tussenkop per klasse, de opbrengsten links en de kosten
 * rechts, een subcode een kolom verder op de regel onder haar hoofdrekening, en
 * kolommen ernaast die niet gelezen worden. Nagebouwd met verzonnen namen; het
 * bestand zelf komt niet in de repo.
 */
const CHART: string[][] = [
  [],
  [],
  ["", "70 opbrengsten", "", "", "", "Bestaand/nieuw?", "BTW", "", "", "", "60 Handelsgoederen", "", "", "", "Bestaand/nieuw?"],
  ["", "700 000", "Verkoop A ", "", "", "", "", "", "", "", "600 000", "Kosten A", "", "", ""],
  ["", "", "00001", "Printer", "", "", "", "", "", "", "", "00001", "Printer", "", ""],
  ["", "700 100", "Activiteiten opbrengsten", "", "", "", "1", "", "", "", "600 100", "Activiteiten kosten", "", "", ""],
  ["", "", "10001", "Cantussen", "", "", "", "", "", "", "", "10001", "Cantussen", "", ""],
  ["", "", "", "", "", "", "", "", "", "", "", "10002", "Artiesten", "", ""],
  [],
  ["", "74 Andere opbrengsten", "", "", "", "", "", "", "", "", "65 Financiële kosten", "", "", "", ""],
  ["", "740 100 ", "Logistiek opbrengsten", "", "", "", "", "", "", "", "657 000", "Financiële kosten", "", "", ""],
];

describe("het rekeningstelsel opladen zoals Beheer het bijhoudt", () => {
  it("leest beide tabellen, links eerst, met hun subcodes en zonder de kolommen ernaast", () => {
    const result = parseAccountingCodesGrid(CHART);
    if (!result.ok) throw new Error(result.error);
    expect(result.errors).toEqual([]);
    expect(result.rows.map((row) => [row.cell, row.main, row.sub, row.name])).toEqual([
      ["B4", "700000", null, "Verkoop A"],
      ["C5", "700000", "00001", "Printer"],
      ["B6", "700100", null, "Activiteiten opbrengsten"],
      ["C7", "700100", "10001", "Cantussen"],
      ["B11", "740100", null, "Logistiek opbrengsten"],
      ["K4", "600000", null, "Kosten A"],
      ["L5", "600000", "00001", "Printer"],
      ["K6", "600100", null, "Activiteiten kosten"],
      ["L7", "600100", "10001", "Cantussen"],
      ["L8", "600100", "10002", "Artiesten"],
      ["K11", "657000", null, "Financiële kosten"],
    ]);
  });

  it("voegt de kosten toe naast de opbrengsten die er al zijn, en neemt de volgorde van het bestand", () => {
    const result = parseAccountingCodesGrid(CHART);
    if (!result.ok) throw new Error(result.error);
    const register: ExistingCode[] = [
      { id: "a", code: "700000", name: "Verkoop A", parentId: null },
      { id: "b", code: "700000 00001", name: "Printer", parentId: "a" },
      { id: "c", code: "700100", name: "Activiteiten opbrengsten", parentId: null },
      { id: "d", code: "700100 10001", name: "Cantussen", parentId: "c" },
      { id: "e", code: "740100", name: "Logistiek opbrengsten", parentId: null },
    ];
    const plan = planAccountingCodeImport(result, register);
    expect(plan.errors).toEqual([]);
    expect(plan.unchanged).toBe(5);
    expect(plan.rename).toEqual([]);
    expect(plan.create.map((code) => code.code)).toEqual([
      "600000",
      "600100",
      "657000",
      "600000 00001",
      "600100 10001",
      "600100 10002",
    ]);
    // De hele lijst staat in het bestand: opbrengsten eerst, dan de kosten.
    expect(plan.reorder).toBe(true);
    expect(plan.order.slice(0, 6)).toEqual(["700000", "700000 00001", "700100", "700100 10001", "740100", "600000"]);
  });

  it("noemt de cel bij een fout, en een subcode zonder hoofdrekening of zonder nullen vooraan", () => {
    const result = parseAccountingCodesGrid([
      ["70 opbrengsten", ""],
      ["", "10001", "Wees"],
      ["700100", "Activiteiten"],
      ["", "1", "Zonder nullen"],
      ["70010", "Te kort"],
      ["", "10002", "Na een foute code"],
      ["700200", ""],
    ]);
    if (!result.ok) throw new Error(result.error);
    expect(result.errors).toEqual([
      { line: 2, cell: "B2", message: 'de subcode "10001" staat niet onder een hoofdrekening' },
      { line: 4, cell: "B4", message: '"1" is geen subcode van vijf cijfers' },
      { line: 5, cell: "A5", message: '"70010" is geen hoofdrekening van zes cijfers' },
      { line: 6, cell: "B6", message: 'de subcode "10002" staat niet onder een hoofdrekening' },
      { line: 7, cell: "A7", message: "de naam ontbreekt" },
    ]);
    expect(result.rows.map((row) => row.main)).toEqual(["700100"]);
  });

  it("weigert een dubbele code met de cel waar ze eerst stond", () => {
    const result = parseAccountingCodesGrid([
      ["700100", "Activiteiten", "", "700100", "Nog eens"],
    ]);
    if (!result.ok) throw new Error(result.error);
    const plan = planAccountingCodeImport(result, []);
    expect(plan.errors).toEqual([{ line: 1, cell: "D1", message: "700100 staat er al in A1" }]);
  });

  it("leest een subcode op dezelfde regel als haar hoofdrekening", () => {
    const result = parseAccountingCodesGrid([["700100", "10001", "Cantussen"], ["", "10002", "TD's"]]);
    expect(result.ok && result.rows.map((row) => [row.main, row.sub, row.name])).toEqual([
      ["700100", "10001", "Cantussen"],
      ["700100", "10002", "TD's"],
    ]);
  });

  it("zegt dat er niets herkend is in een tabel zonder codes", () => {
    expect(parseAccountingCodesGrid([["Naam", "Mail"], ["Jan", "jan@example.com"]])).toEqual({ ok: false, error: "COLUMNS" });
    expect(parseAccountingCodesGrid([[], ["", ""]])).toEqual({ ok: false, error: "EMPTY" });
  });

  it("noemt een kolom zoals het rekenblad", () => {
    expect(cellRef(0, 0)).toBe("A1");
    expect(cellRef(4, 11)).toBe("L5");
    expect(cellRef(9, 26)).toBe("AA10");
  });
});

describe("een tabblad kiezen", () => {
  const partial: string[][] = [["700100", "Activiteiten opbrengsten"]];

  it("leest het tabblad met de meeste codes, en noemt de andere", () => {
    const choice = chooseCodeSheet(
      [
        { name: "Accounts", grid: partial },
        { name: "Leeg", grid: [["Notities"]] },
        { name: "Blad1", grid: CHART },
      ],
      null,
    );
    if (!choice.ok) throw new Error(choice.error);
    expect(choice.sheet).toBe("Blad1");
    expect(choice.options).toEqual([
      { name: "Accounts", codes: 1 },
      { name: "Blad1", codes: 11 },
    ]);
  });

  it("leest het gevraagde tabblad", () => {
    const choice = chooseCodeSheet(
      [
        { name: "Accounts", grid: partial },
        { name: "Blad1", grid: CHART },
      ],
      "Accounts",
    );
    expect(choice.ok && choice.sheet).toBe("Accounts");
    expect(choice.ok && choice.file.rows).toHaveLength(1);
  });

  it("zegt dat er geen codes zijn wanneer geen enkel tabblad er heeft", () => {
    expect(chooseCodeSheet([{ name: "Leeg", grid: [["Notities"]] }], null)).toEqual({ ok: false, error: "COLUMNS" });
  });
});

describe("het bestand openen", () => {
  it("leest een Excel met meer tabbladen, met een subcode als tekst", async () => {
    const cells = (rows: string[][]) => rows.map((row) => row.map((value) => (value ? { value } : null)));
    const buffer = Buffer.from(
      await writeXlsxFile([
        { data: cells(partial()), sheet: "Accounts" },
        { data: cells(CHART), sheet: "Blad1" },
      ]).toBuffer(),
    );
    const read = readCodeSheets(buffer, "Voorstel.xlsx");
    if (!read.ok) throw new Error(read.error);
    expect(read.sheets.map((sheet) => sheet.name)).toEqual(["Accounts", "Blad1"]);
    const choice = chooseCodeSheet(read.sheets, null);
    if (!choice.ok) throw new Error(choice.error);
    expect(choice.sheet).toBe("Blad1");
    expect(choice.file.rows.find((row) => row.cell === "C5")).toMatchObject({ main: "700000", sub: "00001" });

    function partial(): string[][] {
      return [["700100", "Activiteiten opbrengsten"]];
    }
  });

  it("leest een CSV als één tabel, genoemd naar het bestand", () => {
    const read = readCodeSheets(Buffer.from("\uFEFFBoekhoudcode;Naam\n600100;Kosten\n"), "codes.csv");
    if (!read.ok) throw new Error(read.error);
    expect(read.sheets).toHaveLength(1);
    expect(read.sheets[0].name).toBe("codes.csv");
    const parsed = parseAccountingCodesGrid(read.sheets[0].grid);
    expect(parsed.ok && parsed.rows).toEqual([{ line: 2, main: "600100", sub: null, name: "Kosten" }]);
  });

  it("weigert een kapotte xlsx", () => {
    const zipHeader = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
    expect(readCodeSheets(zipHeader, "kapot.xlsx")).toEqual({ ok: false, error: "UNREADABLE" });
  });
});

describe("een tikfout tussen de subcodes", () => {
  // Review WEBSITE-106: de kolom met subcodes werd een tabel van hoofdrekeningen
  // zodra er één cel van zes cijfers in stond, en dan was elke subcode een fout.
  it("is één fout op die cel, geen fout op elke subcode", () => {
    for (const typo of ["410015", "41001.5"]) {
      const result = parseAccountingCodesGrid([
        ["700100", "Activiteiten"],
        ["", "10001", "Cantussen"],
        ["", typo, "Tikfout"],
        ["", "10002", "TD's"],
      ]);
      if (!result.ok) throw new Error(result.error);
      expect(result.errors).toEqual([{ line: 3, cell: "B3", message: `"${typo}" is geen subcode van vijf cijfers` }]);
      expect(result.rows.map((row) => row.sub)).toEqual([null, "10001", "10002"]);
    }
  });

  it("leest een lijst zonder kolomnamen met enkel hoofdrekening en subcode aaneen", () => {
    const result = parseAccountingCodesGrid([["70010010001", "Cantussen"], ["700100 10002", "TD's"]]);
    if (!result.ok) throw new Error(result.error);
    expect(result.errors).toEqual([]);
    expect(result.rows.map((row) => [row.cell, row.main, row.sub])).toEqual([
      ["A1", "700100", "10001"],
      ["A2", "700100", "10002"],
    ]);
  });
});

/**
 * Een zip met de hand, om kapotte bestanden te maken die een rekenblad zelf
 * nooit schrijft. De lezer kijkt de CRC niet na, dus die blijft 0.
 */
function zip(files: { name: string; data: Buffer; deflated?: boolean; localOffset?: number }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const method = file.deflated ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(file.data.length, 18);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(file.data.length, 20);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(file.localOffset ?? offset, 42);
    locals.push(local, name, file.data);
    centrals.push(central, name);
    offset += 30 + name.length + file.data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

function workbook(sheet: { data: Buffer; deflated?: boolean; localOffset?: number }): Buffer {
  return zip([
    {
      name: "xl/workbook.xml",
      data: Buffer.from('<workbook><sheets><sheet name="Blad1" r:id="rId1"/></sheets></workbook>'),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: Buffer.from('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    },
    { name: "xl/worksheets/sheet1.xml", ...sheet },
  ]);
}

const sheetXml = (text: string) =>
  Buffer.from(
    `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>700100</t></is></c>` +
      `<c r="B1" t="inlineStr"><is><t>${text}</t></is></c></row></sheetData></worksheet>`,
  );

describe("een kapot of te groot bestand", () => {
  // Review WEBSITE-106: dit gooide een RangeError of een zlib-fout, en de
  // server action eindigde in een 500 in plaats van in een melding.
  it("leest een goed werkboek (de zip hierboven klopt)", () => {
    const read = readCodeSheets(workbook({ data: deflateRawSync(sheetXml("Activiteiten")), deflated: true }), "a.xlsx");
    expect(read.ok && read.sheets[0].grid).toEqual([["700100", "Activiteiten"]]);
  });

  it("meldt een kapotte deflate-stroom als onleesbaar", () => {
    const read = readCodeSheets(workbook({ data: Buffer.from([0xff, 0xff, 0xff, 0xff]), deflated: true }), "a.xlsx");
    expect(read).toEqual({ ok: false, error: "UNREADABLE" });
  });

  it("meldt een verwijzing buiten het bestand als onleesbaar", () => {
    const read = readCodeSheets(workbook({ data: sheetXml("Activiteiten"), localOffset: 0xffffff }), "a.xlsx");
    expect(read).toEqual({ ok: false, error: "UNREADABLE" });
  });

  it("meldt een teken dat niet bestaat als onleesbaar", () => {
    const read = readCodeSheets(workbook({ data: sheetXml("Activiteiten &#x110000;") }), "a.xlsx");
    expect(read).toEqual({ ok: false, error: "UNREADABLE" });
  });

  it("pakt niet meer uit dan de grens, ook niet uit een klein bestand", () => {
    const bomb = deflateRawSync(Buffer.alloc(MAX_WORKBOOK_BYTES + 1, 0x20));
    expect(bomb.length).toBeLessThan(100_000);
    expect(readCodeSheets(workbook({ data: bomb, deflated: true }), "a.xlsx")).toEqual({ ok: false, error: "SHEET_TOO_LARGE" });
  });

  it("telt alle stukken samen", () => {
    const buffer = workbook({ data: sheetXml("Activiteiten") });
    expect(() => readWorkbook(buffer, { maxTotalBytes: 100 })).toThrow(XlsxError);
    expect(readWorkbook(buffer).sheets).toHaveLength(1);
  });

  it("meldt een oud .xls als onleesbaar in plaats van als een CSV zonder codes", () => {
    const xls = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(512)]);
    expect(readCodeSheets(xls, "oud.xls")).toEqual({ ok: false, error: "UNREADABLE" });
  });

  it("leest een CSV uit een Belgische Excel (Windows-1252)", () => {
    const csv = Buffer.concat([Buffer.from("757000;Financi"), Buffer.from([0xeb]), Buffer.from("le opbrengsten\n")]);
    const read = readCodeSheets(csv, "codes.csv");
    expect(read.ok && read.sheets[0].grid).toEqual([["757000", "Financiële opbrengsten"]]);
  });
});

