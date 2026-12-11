import { describe, expect, it } from "vitest";
import { decodeUpload, detectDelimiter } from "@/lib/csv";
import {
  bankProviderOf,
  coveredFromFileName,
  cutoffSetting,
  formatCutoff,
  isBankingDay,
  isCovered,
  matchBankLine,
  matchBankLines,
  nextBankingDay,
  normaliseAccount,
  paidPayouts,
  parseBankStatement,
  payoutGroupPeers,
  payoutGroups,
  parseCutoff,
  PAYCONIQ_DEFAULT_CUTOFF_MINUTES,
  payconiqBankDay,
  payconiqDayPayoutKey,
  payconiqDays,
  payconiqMessageParts,
  payconiqPayoutDay,
  payoutKey,
  reconcileAccounts,
  recognisesBankStatement,
  type BankMatch,
  type PayconiqDayPayout,
  type ReconRow,
  type SumUpDayPayout,
} from "@/lib/inkomsten/bank";
import { bankImportHasNews } from "@/lib/inkomsten/importSummary";
import { groupPayouts } from "@/lib/inkomsten/overview";
import { parseIncomeExport } from "@/lib/inkomsten/parse";

// Verzonnen gegevens in de vorm van een CSV-afschrift van KBC: geen echte
// namen, rekeningnummers of referenties.

const HEADER =
  "Rekeningnummer;Rubrieknaam;Naam;Munt;Afschriftnummer;Datum;Omschrijving;Valuta;Bedrag;Saldo;Credit;Debet;Rekening tegenpartij;BIC code tegenpartij;Naam tegenpartij;Adres tegenpartij;gestructureerde mededeling;vrije mededeling";
const line = (fields: { date: string; amount: string; name: string; bic?: string; message: string; counter?: string; nr?: string }) =>
  [
    '"BE00 0000 0000 0001"',
    '"Zichtrekening"',
    '"KRING VZW"',
    '"EUR"',
    `"${fields.nr ?? "2026089"}"`,
    `"${fields.date}"`,
    '"OVERSCHRIJVING"',
    `"${fields.date}"`,
    `"${fields.amount}"`,
    '"1000,00"',
    "",
    "",
    `"${fields.counter ?? "BE00 9999 9999 9999"}"`,
    `"${fields.bic ?? ""}"`,
    `"${fields.name}"`,
    '"STRAAT 1 3000 LEUVEN"',
    '""',
    `"${fields.message}"`,
    "",
  ].join(";");

// Losse CR als regeleinde en een puntkomma achteraan op elke regel, zoals KBC.
const STATEMENT = [
  HEADER,
  line({ date: "03/08/2026", amount: "198,96", name: "SumUp Limited", bic: "SXPYDKKKXXX", message: "MDA PID1234567" }),
  line({ date: "04/08/2026", amount: "1.234,56", name: "STICHTING MOLLIE PAYMENTS", bic: "CITINL2X", message: "REF T12345678.2608.01 MOLLIE" }),
  line({
    date: "17/09/2026",
    amount: "768,70",
    name: "BANCONTACT COMPANY NV",
    bic: "BBRUBEBB",
    message: "20260916-PAabcdef1234567890ABCDEFGH-NONE-PQ-BULKRECON-1a234b567",
  }),
  line({
    date: "14/09/2026",
    amount: "183,23",
    name: "EUROPABANK N.V.",
    bic: "EURBBE99",
    message: "MC-UID: 123456 01 DD. 2026-SEP-13                    BRUTO: 185,20 - COMM 1,97 OV.REF.038248",
  }),
  line({ date: "20/08/2026", amount: "68,75", name: "PERSOON A", bic: "KREDBEBB", message: "inschrijving galabal PERSOON A" }),
  line({ date: "21/08/2026", amount: "-19,00", name: "LEVERANCIER B", message: "factuur 123" }),
].join("\r");

const FILE_NAME = "BE00000000000001_01-08-2026_tot_30-09-2026.csv";

describe("een bankafschrift lezen", () => {
  it("herkent een afschrift van KBC, en geen export als afschrift", () => {
    expect(recognisesBankStatement(STATEMENT)).toBe(true);
    expect(parseIncomeExport(STATEMENT)).toMatchObject({ ok: false, error: "UNKNOWN_FORMAT" });
    const sumup =
      "email,Datum,Transactie-ID,Transactietype,Status,Totaal bedrag\nkassa@voorbeeld.be,2026-10-01 00:20:00,T1,Omzet,Succesvol,3.40";
    expect(recognisesBankStatement(sumup)).toBe(false);
  });

  it("vindt de puntkomma ook met een losse CR als regeleinde", () => {
    expect(detectDelimiter("a;b;c\rd,e;f,g,h,i,j,k\r")).toBe(";");
  });

  it("houdt enkel de regels van providers over, zonder naam of rekening van een lid", () => {
    const parsed = parseBankStatement(STATEMENT, FILE_NAME);
    expect(parsed).toMatchObject({ ok: true, account: "BE00000000000001", coveredFrom: "2026-08-01", coveredTo: "2026-09-30", lineCount: 6 });
    if (!parsed.ok) return;
    expect(parsed.lines.map((entry) => [entry.provider, entry.bookedOn, entry.amountCents, entry.reference])).toEqual([
      ["SUMUP", "2026-08-03", 19896, "MDA PID1234567"],
      ["MOLLIE", "2026-08-04", 123456, "12345678.2608.01"],
      ["PAYCONIQ", "2026-09-17", 76870, "PAABCDEF1234567890ABCDEFGH"],
      ["EUROPABANK", "2026-09-14", 18323, "38248"],
    ]);
    // Bij Payconiq ook de dag van Payconiq en de Bulk ID uit de mededeling.
    expect(parsed.lines.map((entry) => [entry.provider, entry.payoutDay, entry.bulkId])).toEqual([
      ["SUMUP", null, null],
      ["MOLLIE", null, null],
      ["PAYCONIQ", "2026-09-16", "NONE"],
      ["EUROPABANK", null, null],
    ]);
    const text = JSON.stringify(parsed);
    expect(text).not.toMatch(/PERSOON|LEVERANCIER|galabal|BE00 9999|9999|STRAAT|KRING/);
  });

  it("neemt zonder datums in de naam de dagen van de regels", () => {
    const parsed = parseBankStatement(STATEMENT, "afschrift.csv");
    expect(parsed).toMatchObject({ ok: true, coveredFrom: "2026-08-03", coveredTo: "2026-09-17" });
    expect(coveredFromFileName("x_31-09-2026_tot_30-09-2026.csv")).toBeNull();
  });

  it("weigert een bestand met twee rekeningen en een onleesbare regel", () => {
    const mixed = `${STATEMENT}\r${line({ date: "05/08/2026", amount: "1,00", name: "X", message: "y" }).replace("BE00 0000 0000 0001", "BE00 0000 0000 0002")}`;
    expect(parseBankStatement(mixed)).toEqual({ ok: false, error: "MIXED_ACCOUNTS" });
    const bad = `${STATEMENT}\r${line({ date: "32/08/2026", amount: "1,00", name: "X", message: "y" })}`;
    expect(parseBankStatement(bad)).toMatchObject({ ok: false, error: "BAD_ROW" });
  });

  it("geeft dezelfde regel in twee afschriften dezelfde sleutel, en twee gelijke regels elk een eigen", () => {
    const one = parseBankStatement(STATEMENT, FILE_NAME);
    const twice = parseBankStatement(`${STATEMENT}\r${STATEMENT.split("\r")[1]}`, FILE_NAME);
    if (!one.ok || !twice.ok) throw new Error("niet gelezen");
    expect(twice.lines[0].externalKey).toBe(one.lines[0].externalKey);
    expect(twice.lines.at(-1)!.externalKey).not.toBe(one.lines[0].externalKey);
  });

  it("herkent een provider aan de naam, niet aan de mededeling", () => {
    expect(bankProviderOf("STICHTING MOLLIE PAYMENTS")).toBe("MOLLIE");
    expect(bankProviderOf("Mollie B.V.")).toBe("MOLLIE");
    expect(bankProviderOf("Mollie Payments")).toBe("MOLLIE");
    expect(bankProviderOf("SumUp Limited")).toBe("SUMUP");
    expect(bankProviderOf("SUMUP PAYMENTS LTD")).toBe("SUMUP");
    expect(bankProviderOf("BANCONTACT COMPANY NV")).toBe("PAYCONIQ");
    expect(bankProviderOf("Payconiq International S.A.")).toBe("PAYCONIQ");
    expect(bankProviderOf("EUROPABANK N.V.")).toBe("EUROPABANK");
    expect(bankProviderOf("EUROPABANK  NV")).toBe("EUROPABANK");
    expect(bankProviderOf("PERSOON A")).toBeNull();
  });

  it("ziet een lid dat Mollie of Sumup heet, niet als provider", () => {
    // Het woord alleen volstaat niet: enkel de naam van het bedrijf telt.
    expect(bankProviderOf("JAN MOLLIE")).toBeNull();
    expect(bankProviderOf("MOLLIE AN")).toBeNull();
    expect(bankProviderOf("Mollie Peeters-Janssens")).toBeNull();
    expect(bankProviderOf("SUMUP JAN")).toBeNull();
    expect(bankProviderOf("PAYCONIQ PIETERS")).toBeNull();
    expect(bankProviderOf("EUROPABANK FAN CLUB")).toBeNull();
    const member = parseBankStatement(
      [HEADER, line({ date: "05/08/2026", amount: "25,00", name: "JAN MOLLIE", bic: "KREDBEBB", message: "inschrijving" })].join("\r"),
    );
    expect(member.ok && member.lines).toEqual([]);
    // Een lid dat "Mollie" in de mededeling zet, blijft een lid: de mededeling telt niet.
    const message = parseBankStatement(
      [HEADER, line({ date: "05/08/2026", amount: "5,00", name: "PERSOON C", message: "REF T12345678.2608.01 MOLLIE" })].join("\r"),
    );
    expect(message.ok && message.lines).toEqual([]);
  });

  it("leest Windows-1252 als UTF-8 niet lukt", () => {
    const bytes = new Uint8Array([0x52, 0xe9, 0x66]).buffer; // "Réf" in Windows-1252
    expect(decodeUpload(bytes)).toBe("Réf");
    expect(decodeUpload(new TextEncoder().encode("Réf").buffer as ArrayBuffer)).toBe("Réf");
  });

  it("normaliseert een rekening", () => {
    expect(normaliseAccount(" be00 0000.0000 0001 ")).toBe("BE00000000000001");
  });

  it("ziet een afschrift als nieuws wanneer het bestaande Payconiq-regels aanvult", () => {
    expect(bankImportHasNews({ created: 0, updated: 0, newCoverage: false })).toBe(false);
    expect(bankImportHasNews({ created: 1, updated: 0, newCoverage: false })).toBe(true);
    expect(bankImportHasNews({ created: 0, updated: 0, newCoverage: true })).toBe(true);
    expect(bankImportHasNews({ created: 0, updated: 3, newCoverage: false })).toBe(true);
  });
});

describe("een bankregel koppelen", () => {
  const known = new Map([
    [payoutKey("SUMUP", "MDA PID1234567"), "MDA PID1234567"],
    [payoutKey("PAYCONIQ", "paabcdef1234567890abcdefgh"), "paabcdef1234567890abcdefgh"],
    [payoutKey("EUROPABANK", "38248"), "38248"],
  ]);

  it("koppelt op de referentie, ook met andere hoofdletters of voorloopnullen", () => {
    expect(matchBankLine({ provider: "SUMUP", reference: "MDA  PID1234567" }, known)).toEqual({
      payoutKey: "SUMUP|MDA PID1234567",
      reference: "MDA PID1234567",
    });
    expect(matchBankLine({ provider: "PAYCONIQ", reference: "PAABCDEF1234567890ABCDEFGH" }, known)).toMatchObject({
      reference: "paabcdef1234567890abcdefgh",
    });
    expect(matchBankLine({ provider: "EUROPABANK", reference: "038248" }, known)).toMatchObject({ reference: "38248" });
  });

  it("zegt waarom een regel niets vond", () => {
    expect(matchBankLine({ provider: "MOLLIE", reference: null }, known)).toEqual({ payoutKey: null, reason: "NO_REFERENCE" });
    // Op de referentie alleen weet de site niet of de export die dag een payoutId noemde: dat zegt `matchBankLines`.
    expect(matchBankLine({ provider: "PAYCONIQ", reference: "PAZZZ" }, known)).toEqual({ payoutKey: null, reason: "NOT_FOUND" });
    expect(matchBankLine({ provider: "SUMUP", reference: "MDA PID7654321" }, known)).toEqual({ payoutKey: null, reason: "NOT_FOUND" });
  });

  it("vindt een uitbetaling uit de SumUp-lijst sinds december 2026 op haar nummer, zonder dag van uitbetaling", () => {
    const exported = parseIncomeExport(
      [
        "Rekening;Tijdstempel;Richting;Kenmerk;Transactietype;Status;Bedrag;Kostenbedrag;ID van uitbetaling",
        "kassa@voorbeeld.be;2026-08-01 10:00:00;CREDIT;TTEST000020;Betaling;Gelukt;200.00;2.00;MDA PID1234567",
        "kassa@voorbeeld.be;2026-08-01 11:00:00;CREDIT;TTEST000021;Betaling;Gelukt;0.97;0.01;MDA PID1234567",
      ].join("\n"),
    );
    if (!exported.ok) throw new Error(exported.error);
    expect(exported.payouts).toEqual([]);
    // Zoals `knownPayouts` op de server: de referenties op de regels.
    const fromRows = new Map(exported.rows.flatMap((row) => (row.payoutReference ? [[payoutKey("SUMUP", row.payoutReference), row.payoutReference] as const] : [])));
    const parsed = parseBankStatement(STATEMENT, FILE_NAME);
    if (!parsed.ok) throw new Error(parsed.error);
    const sumup = parsed.lines.filter((entry) => entry.provider === "SUMUP").map((entry) => ({ ...entry, account: parsed.account }));
    expect(matchBankLines(sumup, fromRows)).toEqual([{ payoutKey: "SUMUP|MDA PID1234567", reference: "MDA PID1234567" }]);
    // Wat op de bank kwam, is de som van de regels: 200,97 min 2,01 kosten.
    expect(exported.rows.reduce((sum, row) => sum + row.amountCents, 0)).toBe(sumup[0].amountCents);
  });
});

describe("een SumUp-uitbetaling zonder nummer koppelen op bedrag en dag", () => {
  const ACCOUNT = "BE00000000000001";
  const OTHER = "BE00000000000002";
  const dayPayout = (reference: string, paidOn: string, amountCents: number, account: string | null = ACCOUNT): SumUpDayPayout => ({
    payoutKey: payoutKey("SUMUP", reference),
    reference,
    paidOn,
    amountCents,
    account,
  });
  const line = (bookedOn: string, amountCents: number, reference: string | null = "MDA PID7654321", account = ACCOUNT) => ({
    provider: "SUMUP" as const,
    reference,
    bookedOn,
    amountCents,
    account,
  });
  const known = new Map([[payoutKey("SUMUP", "MDA PID1234567"), "MDA PID1234567"]]);

  it("vindt de uitbetaling op de dag zelf en op de bankdag erna", () => {
    const payouts = [dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1525), dayPayout("kassa@voorbeeld.be 2026-10-09", "2026-10-09", 800)];
    // 9 oktober 2026 is een vrijdag: de bankdag erna is maandag 12 oktober.
    expect(matchBankLines([line("2026-10-02", 1525), line("2026-10-12", 800)], known, payouts)).toEqual([
      { payoutKey: "SUMUP|KASSA@VOORBEELD.BE 2026-10-02", reference: "kassa@voorbeeld.be 2026-10-02" },
      { payoutKey: "SUMUP|KASSA@VOORBEELD.BE 2026-10-09", reference: "kassa@voorbeeld.be 2026-10-09" },
    ]);
  });

  it("koppelt niet bij een ander bedrag, een dag te laat of een andere rekening", () => {
    const payouts = [dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1525)];
    expect(matchBankLines([line("2026-10-02", 1524)], known, payouts)).toEqual([{ payoutKey: null, reason: "NOT_FOUND" }]);
    expect(matchBankLines([line("2026-10-06", 1525)], known, payouts)).toEqual([{ payoutKey: null, reason: "NOT_FOUND" }]);
    expect(matchBankLines([line("2026-10-02", 1525, "MDA PID7654321", OTHER)], known, payouts)).toEqual([
      { payoutKey: null, reason: "NOT_FOUND" },
    ]);
  });

  it("koppelt wel zonder rekening bij het kanaal", () => {
    const payouts = [dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1525, null)];
    expect(matchBankLines([line("2026-10-02", 1525, null, OTHER)], known, payouts)[0]).toMatchObject({
      reference: "kassa@voorbeeld.be 2026-10-02",
    });
  });

  it("laat twee gelijke kandidaten allebei ongekoppeld", () => {
    // Twee accounts met hetzelfde bedrag op dezelfde rekening en dag.
    const payouts = [dayPayout("a@voorbeeld.be 2026-10-02", "2026-10-02", 1000), dayPayout("b@voorbeeld.be 2026-10-02", "2026-10-02", 1000)];
    expect(matchBankLines([line("2026-10-02", 1000)], known, payouts)).toEqual([{ payoutKey: null, reason: "NOT_FOUND" }]);
    // En twee regels voor één uitbetaling: ook geen van beide.
    const one = [dayPayout("a@voorbeeld.be 2026-10-02", "2026-10-02", 1000)];
    expect(matchBankLines([line("2026-10-02", 1000), line("2026-10-05", 1000)], known, one)).toEqual([
      { payoutKey: null, reason: "NOT_FOUND" },
      { payoutKey: null, reason: "NOT_FOUND" },
    ]);
  });

  it("gebruikt een uitbetaling die al op haar nummer een regel vond niet nog eens, en raakt andere providers niet aan", () => {
    const payouts = [dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1525)];
    const withNumber = new Map([...known, [payoutKey("SUMUP", "kassa@voorbeeld.be 2026-10-02"), "kassa@voorbeeld.be 2026-10-02"]]);
    const matches = matchBankLines(
      [line("2026-10-02", 1525, "kassa@voorbeeld.be 2026-10-02"), line("2026-10-02", 1525), { ...line("2026-10-02", 1525), provider: "PAYCONIQ" as const }],
      withNumber,
      payouts,
    );
    expect(matches.map((match) => match.payoutKey)).toEqual(["SUMUP|KASSA@VOORBEELD.BE 2026-10-02", null, null]);
  });

  it("koppelt een regel met een gekend nummer zoals voorheen", () => {
    const payouts = [dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1525)];
    expect(matchBankLines([line("2026-10-02", 1525, "MDA PID1234567")], known, payouts)).toEqual([
      { payoutKey: "SUMUP|MDA PID1234567", reference: "MDA PID1234567" },
    ]);
  });
});

describe("SumUp-kanalen die samen uitbetaald worden (Dopl WEBSITE-103)", () => {
  const ACCOUNT = "BE00000000000001";
  const OTHER = "BE00000000000002";
  const dayPayout = (
    reference: string,
    paidOn: string,
    amountCents: number,
    group: string | null = "kassa",
    account: string | null = ACCOUNT,
  ): SumUpDayPayout => ({ payoutKey: payoutKey("SUMUP", reference), reference, paidOn, amountCents, account, group });
  const line = (bookedOn: string, amountCents: number, account = ACCOUNT) => ({
    provider: "SUMUP" as const,
    reference: "MDA PID7654321",
    bookedOn,
    amountCents,
    account,
  });
  const known = new Map<string, string>();

  it("maakt groepen van gekoppelde kanalen, ook via een ander kanaal en met een lus", () => {
    const groups = payoutGroups([
      { id: "c", payoutWithId: "b" },
      { id: "b", payoutWithId: null },
      { id: "d", payoutWithId: "b" },
      { id: "e", payoutWithId: null },
      { id: "f", payoutWithId: "g" },
      { id: "g", payoutWithId: "f" },
      { id: "h", payoutWithId: "weg" },
    ]);
    expect(Object.fromEntries(groups)).toEqual({ b: "b", c: "b", d: "b", e: "e", f: "f", g: "f", h: "h" });
  });

  it("noemt in Instellingen de hele groep, ook een kanaal dat naar hetzelfde kanaal wijst", () => {
    const peers = payoutGroupPeers([
      { id: "a", payoutWithId: null, account: "BE00 0000 0000 0001" },
      { id: "b", payoutWithId: "a", account: ACCOUNT },
      { id: "c", payoutWithId: "a", account: ACCOUNT },
      { id: "d", payoutWithId: null, account: OTHER },
    ]);
    expect(peers.get("b")?.peers).toEqual(["a", "c"]);
    expect(peers.get("c")?.peers).toEqual(["a", "b"]);
    expect(peers.get("a")?.peers).toEqual(["b", "c"]);
    // Zonder koppeling geen groep, dus niets te melden.
    expect(peers.has("d")).toBe(false);
    // Dezelfde rekening, anders geschreven: geen melding.
    expect(peers.get("b")?.otherAccount).toEqual([]);
  });

  it("meldt een kanaal van de groep met een andere rekening of zonder rekening", () => {
    const peers = payoutGroupPeers([
      { id: "kassa", payoutWithId: null, account: ACCOUNT },
      { id: "pc", payoutWithId: "kassa", account: OTHER },
      { id: "bar", payoutWithId: "kassa", account: null },
    ]);
    expect(peers.get("kassa")?.otherAccount).toEqual(["pc", "bar"]);
    expect(peers.get("pc")?.otherAccount).toEqual(["kassa", "bar"]);
    // Een kanaal zonder rekening meldt Instellingen al als "Nog geen rekening".
    expect(peers.get("bar")?.otherAccount).toEqual([]);
  });

  it("vindt de som niet wanneer de kanalen van de groep op verschillende rekeningen staan", () => {
    // Wat "niet dezelfde rekening als" in Instellingen voorkomt.
    const payouts = [
      dayPayout("pc@voorbeeld.be 2026-10-02", "2026-10-02", 525, "kassa", OTHER),
      dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1000),
    ];
    const notFound = [{ payoutKey: null, reason: "NOT_FOUND" }];
    expect(matchBankLines([line("2026-10-05", 1525)], known, payouts)).toEqual(notFound);
    expect(matchBankLines([line("2026-10-05", 1525, OTHER)], known, payouts)).toEqual(notFound);
  });

  it("koppelt de som van beide accounts per dag aan één regel, die ze allebei betaalt", () => {
    const payouts = [dayPayout("pc@voorbeeld.be 2026-10-02", "2026-10-02", 525), dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1000)];
    const [match] = matchBankLines([line("2026-10-05", 1525)], known, payouts);
    expect(match).toEqual({
      payoutKey: "SUMUP|KASSA@VOORBEELD.BE 2026-10-02",
      reference: "kassa@voorbeeld.be 2026-10-02",
      shares: [
        { payoutKey: "SUMUP|KASSA@VOORBEELD.BE 2026-10-02", reference: "kassa@voorbeeld.be 2026-10-02", amountCents: 1000 },
        { payoutKey: "SUMUP|PC@VOORBEELD.BE 2026-10-02", reference: "pc@voorbeeld.be 2026-10-02", amountCents: 525 },
      ],
    });
    expect(paidPayouts(match, 1525).map((share) => share.amountCents)).toEqual([1000, 525]);
  });

  it("zoekt dan enkel de som: een deel alleen vindt niets", () => {
    const payouts = [dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1000), dayPayout("pc@voorbeeld.be 2026-10-02", "2026-10-02", 525)];
    expect(matchBankLines([line("2026-10-02", 1000), line("2026-10-02", 525)], known, payouts)).toEqual([
      { payoutKey: null, reason: "NOT_FOUND" },
      { payoutKey: null, reason: "NOT_FOUND" },
    ]);
  });

  it("zonder koppeling vindt de som niets, zoals voor deze wijziging", () => {
    const payouts = [
      dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1000, null),
      dayPayout("pc@voorbeeld.be 2026-10-02", "2026-10-02", 525, null),
    ];
    expect(matchBankLines([line("2026-10-02", 1525)], known, payouts)).toEqual([{ payoutKey: null, reason: "NOT_FOUND" }]);
  });

  it("een dag waarop maar één account verkocht, koppelt zoals een gewone uitbetaling", () => {
    const payouts = [dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1000), dayPayout("pc@voorbeeld.be 2026-10-09", "2026-10-09", 525)];
    expect(matchBankLines([line("2026-10-02", 1000), line("2026-10-12", 525)], known, payouts)).toEqual([
      { payoutKey: "SUMUP|KASSA@VOORBEELD.BE 2026-10-02", reference: "kassa@voorbeeld.be 2026-10-02" },
      { payoutKey: "SUMUP|PC@VOORBEELD.BE 2026-10-09", reference: "pc@voorbeeld.be 2026-10-09" },
    ]);
  });

  it("houdt de regels van elk kanaal apart: rekening, dag en uniek", () => {
    // Het ene account heeft een andere rekening dan het afschrift.
    const otherAccount = [dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1000), dayPayout("pc@voorbeeld.be 2026-10-02", "2026-10-02", 525, "kassa", OTHER)];
    expect(matchBankLines([line("2026-10-02", 1525)], known, otherAccount)[0].payoutKey).toBeNull();
    // Zonder rekening bij een kanaal mag het wel.
    const noAccount = [dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1000), dayPayout("pc@voorbeeld.be 2026-10-02", "2026-10-02", 525, "kassa", null)];
    expect(matchBankLines([line("2026-10-02", 1525)], known, noAccount)[0].payoutKey).not.toBeNull();
    // Een dag te laat, of twee regels met dezelfde som: niets.
    expect(matchBankLines([line("2026-10-06", 1525)], known, noAccount)[0].payoutKey).toBeNull();
    expect(matchBankLines([line("2026-10-02", 1525), line("2026-10-05", 1525)], known, noAccount).map((match) => match.payoutKey)).toEqual([null, null]);
    // Een andere groep op dezelfde dag telt niet mee.
    const twoGroups = [dayPayout("kassa@voorbeeld.be 2026-10-02", "2026-10-02", 1000), dayPayout("bar@voorbeeld.be 2026-10-02", "2026-10-02", 525, "bar")];
    expect(matchBankLines([line("2026-10-02", 1525)], known, twoGroups)[0].payoutKey).toBeNull();
  });

  it("zet de dag op de bank voor elke uitbetaling die de regel betaalt", () => {
    // Vrijdag 30 oktober verkocht, maandag 2 november op de bank: in oktober
    // verkocht en erna op de bank, voor beide accounts op de echte dag.
    const reconRow = (amountCents: number, reference: string): ReconRow => ({
      source: "SUMUP",
      account: ACCOUNT,
      saleDay: "2026-10-30",
      amountCents,
      payout: payoutKey("SUMUP", reference),
    });
    const recon = (alsoPays?: string[]) =>
      reconcileAccounts({
        from: "2026-10-01",
        to: "2026-10-31",
        rows: [reconRow(1000, "kassa@voorbeeld.be 2026-10-30"), reconRow(525, "pc@voorbeeld.be 2026-10-30")],
        transfers: [],
        payoutDays: new Map(),
        lines: [{ account: ACCOUNT, bookedOn: "2026-11-02", amountCents: 1525, payout: payoutKey("SUMUP", "kassa@voorbeeld.be 2026-10-30"), alsoPays }],
        coverage: new Map([[ACCOUNT, [{ from: "2026-10-01", to: "2026-11-30" }]]]),
        byHand: new Map(),
      })[0];
    expect(recon([payoutKey("SUMUP", "pc@voorbeeld.be 2026-10-30")]).laterOut).toEqual({ cents: 1525, count: 2, estimated: 0 });
    expect(recon().laterOut).toEqual({ cents: 1525, count: 2, estimated: 1 });
  });

  it("met de tussenlijst: twee accounts, één regel op het afschrift", () => {
    const exported = parseIncomeExport(
      [
        "E-mail,Datum,Transactiecode,Status,Kaarttype,Betaalmethode,Beschrijving,Totaal bedrag,Netto verkoop,Belasting totaal,Kostenbedrag,Uitbetaling,Uitbetaling datum",
        "kassa@voorbeeld.be,2026-10-01 12:00:00 +0200,TTEST000030,Uitbetaald,VISA,Kaartlezer,,10.00,10.00,0.0,0.10,9.90,2026-10-02",
        "pc@voorbeeld.be,2026-10-01 13:00:00 +0200,TTEST000031,Uitbetaald,VISA,Kaartlezer,,5.30,5.30,0.0,0.05,5.25,2026-10-02",
      ].join("\n"),
    );
    if (!exported.ok) throw new Error(exported.error);
    // Zoals `loadSumUpDayPayouts`: per referentie de som, met de groep van het kanaal.
    const sums = new Map<string, number>();
    for (const row of exported.rows) sums.set(row.payoutReference!, (sums.get(row.payoutReference!) ?? 0) + row.amountCents);
    const payouts = [...sums].map(([reference, amountCents]) => dayPayout(reference, "2026-10-02", amountCents));
    expect(payouts.map((payout) => payout.amountCents)).toEqual([990, 525]);
    const matches = matchBankLines([line("2026-10-05", 1515)], known, payouts);
    expect(paidPayouts(matches[0], 1515).map((share) => share.reference)).toEqual(["kassa@voorbeeld.be 2026-10-02", "pc@voorbeeld.be 2026-10-02"]);
  });

  it("met een uitbetalingsnummer is er niets in te stellen: twee accounts met hetzelfde nummer zijn één uitbetaling", () => {
    const exported = parseIncomeExport(
      [
        "Rekening;Tijdstempel;Richting;Kenmerk;Transactietype;Status;Bedrag;Kostenbedrag;ID van uitbetaling",
        "kassa@voorbeeld.be;2026-12-01 10:00:00;CREDIT;TTEST000040;Betaling;Gelukt;10.00;0.10;MDA PID1234567",
        "pc@voorbeeld.be;2026-12-01 11:00:00;CREDIT;TTEST000041;Betaling;Gelukt;5.30;0.05;MDA PID1234567",
      ].join("\n"),
    );
    if (!exported.ok) throw new Error(exported.error);
    expect(new Set(exported.rows.map((row) => row.channel))).toEqual(new Set(["kassa@voorbeeld.be", "pc@voorbeeld.be"]));
    const grouped = groupPayouts(
      exported.rows.map((row) => ({ source: row.source, reference: row.payoutReference!, kind: row.kind, amountCents: row.amountCents, occurredAt: row.occurredAt })),
    );
    expect(grouped.map((payout) => [payout.reference, payout.total])).toEqual([["MDA PID1234567", 1515]]);
    const byNumber = new Map([[payoutKey("SUMUP", "MDA PID1234567"), "MDA PID1234567"]]);
    expect(matchBankLines([{ ...line("2026-12-02", 1515), reference: "MDA PID1234567" }], byNumber)).toEqual([
      { payoutKey: "SUMUP|MDA PID1234567", reference: "MDA PID1234567" },
    ]);
  });
});

describe("een Payconiq-uitbetaling zonder payoutId koppelen op rekening, sluitingsuur en dag", () => {
  // De bedragen komen van de afschriften en de export van september 2026
  // (Dopl WEBSITE-105); de namen en rekeningen zijn verzonnen.
  const A = "BE00000000000001";
  const B = "BE00000000000002";
  const START = "2000-01-01";
  const channels = [
    { id: "ev1", cutoffMinutes: 0, accounts: [{ from: START, bankAccount: "BE00 0000 0000 0001" }] },
    { id: "ev3", cutoffMinutes: 0, accounts: [{ from: START, bankAccount: "be00 0000 0000 0001" }] },
    { id: "ev4", cutoffMinutes: 0, accounts: [{ from: START, bankAccount: A }] },
    // Het ticketsysteem: zelfde rekening, maar het sluit om 12:00 in de Belgische zomer.
    { id: "tickets", cutoffMinutes: 600, accounts: [{ from: START, bankAccount: A }] },
    { id: "theokot", cutoffMinutes: 0, accounts: [{ from: START, bankAccount: B }] },
    { id: "zonder", cutoffMinutes: 0, accounts: [] },
    // Wisselt op 20 september van rekening.
    {
      id: "wissel",
      cutoffMinutes: 0,
      accounts: [
        { from: START, bankAccount: A },
        { from: "2026-09-20", bankAccount: B },
      ],
    },
  ];
  const group = (channelId: string, day: string, amountCents: number, bulkId: string | null = null, payoutReference: string | null = null) => ({
    channelId,
    bulkId,
    day,
    payoutReference,
    amountCents,
  });
  const payout = (
    account: string | null,
    day: string,
    amountCents: number,
    cutoffMinutes = 0,
    bulkId: string | null = null,
  ): PayconiqDayPayout => ({
    ...payconiqDayPayoutKey({ account: account ?? "(zonder)", day, cutoffMinutes, bulkId }),
    day,
    bankDay: payconiqBankDay(day, cutoffMinutes),
    amountCents,
    account,
    bulkId,
  });
  /** Een regel met de dag van Payconiq uit haar mededeling, of zonder (opgeladen voor die dag bewaard werd). */
  const line = (bookedOn: string, amountCents: number, payoutDay: string | null, account = A, bulkId: string | null = payoutDay ? "NONE" : null) => ({
    provider: "PAYCONIQ" as const,
    reference: "PAONBEKEND000000000000000",
    bookedOn,
    amountCents,
    payoutDay,
    bulkId,
    account,
  });
  const none = new Map<string, string>();
  const keys = (matches: BankMatch[]) => matches.map((match) => (match.payoutKey === null ? match.reason : match.reference));

  it("rekent de dag van Payconiq uit het moment en het sluitingsuur", () => {
    // Een sticker op zondag 16 augustus om 00:52 in Brussel: 15 augustus in UTC,
    // en zo staat ze op het afschrift ("20260815-PA...") van maandag 17 augustus.
    expect(payconiqPayoutDay(new Date("2026-08-16T00:52:40+02:00"), 0)).toBe("2026-08-15");
    expect(payconiqPayoutDay(new Date("2026-08-16T02:00:00+02:00"), 0)).toBe("2026-08-16");
    // Het ticketsysteem sluit om 10:00 UTC: 11:59 in Brussel hoort nog bij de dag ervoor.
    expect(payconiqPayoutDay(new Date("2026-09-18T11:59:59+02:00"), 600)).toBe("2026-09-17");
    expect(payconiqPayoutDay(new Date("2026-09-18T12:00:00+02:00"), 600)).toBe("2026-09-18");
  });

  it("verwacht de bankdag op de eerste bankdag vanaf de Brusselse dag waarop de dag sluit", () => {
    // 00:00 en 10:00 UTC: de bankdag na de dag, zoals op de afschriften van augustus en september.
    expect(payconiqBankDay("2026-09-17", 0)).toBe("2026-09-18");
    expect(payconiqBankDay("2026-09-17", 600)).toBe("2026-09-18");
    expect(payconiqBankDay("2026-09-25", 600)).toBe("2026-09-28");
    expect(payconiqBankDay("2026-09-26", 0)).toBe("2026-09-28");
    // 22:00 UTC is in de zomer al middernacht in Brussel: de dag sluit pas op 19 september (een zaterdag).
    expect(payconiqBankDay("2026-09-17", 22 * 60)).toBe("2026-09-21");
    // In de winter is 22:00 UTC nog 23:00 in Brussel.
    expect(payconiqBankDay("2026-12-02", 22 * 60)).toBe("2026-12-03");
    expect(payconiqBankDay("2026-12-02", 23 * 60)).toBe("2026-12-04");
  });

  it("leest en schrijft een sluitingsuur, en bewaart de standaard niet als eigen uur", () => {
    expect(parseCutoff("10:00")).toBe(600);
    expect(parseCutoff(" 9:30 ")).toBe(570);
    expect(parseCutoff("00:00")).toBe(0);
    expect(parseCutoff("24:00")).toBeNull();
    expect(parseCutoff("10:60")).toBeNull();
    expect(parseCutoff("tien uur")).toBeNull();
    expect(formatCutoff(600)).toBe("10:00");
    expect(formatCutoff(570)).toBe("09:30");
    expect(formatCutoff(PAYCONIQ_DEFAULT_CUTOFF_MINUTES)).toBe("00:00");
    expect(cutoffSetting("")).toBeNull();
    expect(cutoffSetting("00:00")).toBeNull();
    expect(cutoffSetting("10:00")).toBe(600);
    expect(cutoffSetting("25:00")).toBe("BAD");
  });

  it("leest de dag van Payconiq en de Bulk ID uit de mededeling", () => {
    expect(payconiqMessageParts("20260913-PA4A1YKKSZBMP3FLEPY95Q0E-NONE-PQ-BULKRECON-5F992B865AFB8E0006AFF1F6")).toEqual({
      day: "2026-09-13",
      bulkId: "NONE",
    });
    expect(payconiqMessageParts("20260913-PAABC-feest-2026-PQ-BULKRECON-0001")).toEqual({ day: "2026-09-13", bulkId: "FEEST-2026" });
    // Afgekapt na de referentie: de dag staat er nog, de Bulk ID niet.
    expect(payconiqMessageParts("20260913-PAABC")).toEqual({ day: "2026-09-13", bulkId: null });
    expect(payconiqMessageParts("20261313-PAABC-NONE-PQ-BULKRECON-1")).toEqual({ day: null, bulkId: "NONE" });
    expect(payconiqMessageParts("betaling feestje")).toEqual({ day: null, bulkId: null });
  });

  it("bundelt de kanalen met dezelfde rekening en hetzelfde sluitingsuur, per dag", () => {
    const { payouts } = payconiqDays(
      [
        // 17 september: drie stickers samen 768,70, het ticketsysteem apart 173,00.
        group("ev1", "2026-09-17", 72610),
        group("ev3", "2026-09-17", 2100),
        group("ev4", "2026-09-17", 2160),
        group("tickets", "2026-09-17", 17300),
        group("theokot", "2026-09-17", 200),
        // Een kanaal zonder rekening bundelt niet mee: met welke andere zou het samen gaan?
        group("zonder", "2026-09-17", 999),
        // Een Bulk ID gaat apart.
        group("ev1", "2026-09-18", 1000),
        group("ev1", "2026-09-18", 500, "FEEST"),
        // Een wissel van rekening op 20 september.
        group("wissel", "2026-09-19", 100),
        group("wissel", "2026-09-20", 300),
      ],
      channels,
    );
    const summary = payouts.map((entry) => [entry.account, entry.day, entry.bankDay, entry.amountCents, entry.bulkId]);
    expect(summary).toEqual([
      [A, "2026-09-17", "2026-09-18", 76870, null],
      [A, "2026-09-17", "2026-09-18", 17300, null],
      [B, "2026-09-17", "2026-09-18", 200, null],
      [null, "2026-09-17", "2026-09-18", 999, null],
      [A, "2026-09-18", "2026-09-21", 1000, null],
      [A, "2026-09-18", "2026-09-21", 500, "FEEST"],
      [A, "2026-09-19", "2026-09-21", 100, null],
      [B, "2026-09-20", "2026-09-21", 300, null],
    ]);
    expect(payouts[0].reference).toBe(`${A} 2026-09-17 00:00 UTC`);
    expect(payouts[1].reference).toBe(`${A} 2026-09-17 10:00 UTC`);
    expect(payouts[5].reference).toBe(`${A} 2026-09-18 00:00 UTC FEEST`);
    expect(payouts[0].payoutKey).toBe(payoutKey("PAYCONIQ", `${A} 2026-09-17 00:00 UTC`));
  });

  it("rekent een dag met een payoutId niet uit, en geeft zijn transacties zonder payoutId die uitbetaling", () => {
    const { payouts, payoutOf } = payconiqDays(
      [
        // 30 september: de export van september zonder payoutId, die van oktober (vanaf
        // middernacht in Brussel, nog 30 september voor Payconiq) met.
        group("ev1", "2026-09-30", 4000),
        group("ev3", "2026-09-30", 500, null, "PAOKTOBER0000000000000000"),
        // Twee payoutIds op één dag: de site kiest er geen.
        group("ev1", "2026-09-29", 100),
        group("ev1", "2026-09-29", 200, null, "PAEEN000000000000000000000"),
        group("ev4", "2026-09-29", 300, null, "PATWEE00000000000000000000"),
        group("ev1", "2026-09-28", 700),
      ],
      channels,
    );
    expect(payouts.map((entry) => [entry.day, entry.amountCents])).toEqual([["2026-09-28", 700]]);
    expect(payoutOf({ channelId: "ev1", bulkId: null, day: "2026-09-30" })).toBe(payoutKey("PAYCONIQ", "PAOKTOBER0000000000000000"));
    expect(payoutOf({ channelId: "ev1", bulkId: null, day: "2026-09-29" })).toBeNull();
    expect(payoutOf({ channelId: "ev1", bulkId: null, day: "2026-09-28" })).toBe(payouts[0].payoutKey);
    // Een kanaal zonder rekening heeft geen uitbetaling op een rekening.
    expect(payoutOf({ channelId: "zonder", bulkId: null, day: "2026-09-28" })).toBeNull();
  });

  it("vindt elke uitbetaling op de dag in de mededeling, ook drie gelijke van een weekend en een die later komt", () => {
    const payouts = [
      payout(A, "2026-09-17", 76870),
      payout(A, "2026-09-17", 17300, 600),
      // Vrijdag, zaterdag en zondag, elk 19,20: drie regels op maandag 28 september.
      payout(A, "2026-09-25", 1920),
      payout(A, "2026-09-26", 1920),
      payout(A, "2026-09-27", 1920),
      payout(B, "2026-09-28", 200),
    ];
    const lines = [
      line("2026-09-18", 76870, "2026-09-17"),
      line("2026-09-18", 17300, "2026-09-17"),
      line("2026-09-28", 1920, "2026-09-26"),
      line("2026-09-28", 1920, "2026-09-25"),
      line("2026-09-28", 1920, "2026-09-27"),
      // Een dag later op de bank dan verwacht: de dag in de mededeling blijft dezelfde.
      line("2026-09-30", 200, "2026-09-28", B),
    ];
    expect(keys(matchBankLines(lines, none, [], payouts))).toEqual([
      `${A} 2026-09-17 00:00 UTC`,
      `${A} 2026-09-17 10:00 UTC`,
      `${A} 2026-09-26 00:00 UTC`,
      `${A} 2026-09-25 00:00 UTC`,
      `${A} 2026-09-27 00:00 UTC`,
      `${B} 2026-09-28 00:00 UTC`,
    ]);
  });

  it("laat de Bulk ID in de mededeling beslissen tussen twee gelijke bedragen", () => {
    const payouts = [payout(A, "2026-09-18", 1000), payout(A, "2026-09-18", 1000, 0, "FEEST")];
    expect(keys(matchBankLines([line("2026-09-21", 1000, "2026-09-18", A, "feest"), line("2026-09-21", 1000, "2026-09-18")], none, [], payouts))).toEqual([
      `${A} 2026-09-18 00:00 UTC FEEST`,
      `${A} 2026-09-18 00:00 UTC`,
    ]);
    // Zonder Bulk ID in de mededeling kiest de site niet.
    expect(keys(matchBankLines([line("2026-09-21", 1000, "2026-09-18", A, null)], none, [], payouts))).toEqual(["PAYCONIQ_AMBIGUOUS"]);
  });

  it("koppelt een regel zonder dag in de mededeling op de verwachte bankdag, maar niet bij twijfel", () => {
    const payouts = [payout(A, "2026-09-17", 76870), payout(A, "2026-09-17", 17300, 600), payout(A, "2026-09-25", 1920), payout(A, "2026-09-26", 1920)];
    expect(keys(matchBankLines([line("2026-09-18", 76870, null), line("2026-09-18", 17300, null)], none, [], payouts))).toEqual([
      `${A} 2026-09-17 00:00 UTC`,
      `${A} 2026-09-17 10:00 UTC`,
    ]);
    // Vrijdag en zaterdag hetzelfde bedrag: op maandag weet de site niet welke welke is.
    expect(keys(matchBankLines([line("2026-09-28", 1920, null), line("2026-09-28", 1920, null)], none, [], payouts))).toEqual([
      "PAYCONIQ_AMBIGUOUS",
      "PAYCONIQ_AMBIGUOUS",
    ]);
  });

  it("koppelt niet bij een ander bedrag, een andere rekening of een andere dag, en zegt waarom", () => {
    const payouts = [payout(A, "2026-09-17", 76870), payout(null, "2026-09-20", 500)];
    // De site heeft die dag verkopen zonder payoutId: dan klopt de rekening of het sluitingsuur niet.
    expect(keys(matchBankLines([line("2026-09-18", 76869, "2026-09-17")], none, [], payouts))).toEqual(["PAYCONIQ_WITHOUT_PAYOUT_ID"]);
    expect(keys(matchBankLines([line("2026-09-18", 76870, "2026-09-17", B)], none, [], payouts))).toEqual(["PAYCONIQ_WITHOUT_PAYOUT_ID"]);
    // Ook een kanaal zonder rekening telt mee voor die uitleg.
    expect(keys(matchBankLines([line("2026-09-21", 500, "2026-09-20")], none, [], payouts))).toEqual(["PAYCONIQ_WITHOUT_PAYOUT_ID"]);
    // Een dag waarop de site geen verkopen zonder payoutId heeft: dan ontbreekt de export.
    expect(keys(matchBankLines([line("2026-09-19", 76870, "2026-09-18")], none, [], payouts))).toEqual(["NOT_FOUND"]);
    // Twee regels voor één uitbetaling: geen van beide.
    expect(keys(matchBankLines([line("2026-09-18", 76870, "2026-09-17"), line("2026-09-18", 76870, "2026-09-17")], none, [], payouts))).toEqual([
      "PAYCONIQ_AMBIGUOUS",
      "PAYCONIQ_AMBIGUOUS",
    ]);
  });

  it("geeft in een export met en zonder payoutId elke regel haar eigen reden", () => {
    // Augustus zonder payoutId, september met: een regel van augustus die niets vindt, wijst naar Instellingen.
    const known = new Map([[payoutKey("PAYCONIQ", "PASEPTEMBER000000000000000"), "PASEPTEMBER000000000000000"]]);
    const payouts = [payout(A, "2026-08-14", 5000)];
    const matches = matchBankLines(
      [line("2026-08-17", 4999, "2026-08-14"), { ...line("2026-09-18", 76870, "2026-09-17"), reference: "PASEPTEMBER000000000000000" }, line("2026-09-21", 300, "2026-09-18")],
      known,
      [],
      payouts,
    );
    expect(keys(matches)).toEqual(["PAYCONIQ_WITHOUT_PAYOUT_ID", "PASEPTEMBER000000000000000", "NOT_FOUND"]);
  });

  it("laat een payoutId voorgaan, laat een regel zonder referentie met rust en raakt SumUp niet aan", () => {
    const known = new Map([[payoutKey("PAYCONIQ", "PAKEND00000000000000000000"), "PAKEND00000000000000000000"]]);
    const payouts = [payout(A, "2026-09-17", 76870)];
    const matches = matchBankLines(
      [
        { ...line("2026-09-18", 76870, "2026-09-17"), reference: "PAKEND00000000000000000000" },
        { ...line("2026-09-18", 76870, null), reference: null },
        { ...line("2026-09-18", 76870, null), provider: "SUMUP" as const, reference: "MDA PID1" },
      ],
      known,
      [],
      payouts,
    );
    expect(matches).toEqual([
      { payoutKey: "PAYCONIQ|PAKEND00000000000000000000", reference: "PAKEND00000000000000000000" },
      { payoutKey: null, reason: "NO_REFERENCE" },
      { payoutKey: null, reason: "NOT_FOUND" },
    ]);
  });

  it("koppelt in dezelfde ronde naast de SumUp-kanalen die samen uitbetaald worden (WEBSITE-103)", () => {
    // Zelfde rekening, dag en bedrag bij beide providers: elk vindt enkel de zijne.
    const sumUp = (reference: string, amountCents: number): SumUpDayPayout => ({
      payoutKey: payoutKey("SUMUP", reference),
      reference,
      paidOn: "2026-09-18",
      amountCents,
      account: A,
      group: "kassa",
    });
    const matches = matchBankLines(
      [
        line("2026-09-18", 1525, "2026-09-17"),
        { ...line("2026-09-18", 1525, null), provider: "SUMUP" as const, reference: "MDA PID7654321" },
      ],
      none,
      [sumUp("kassa@voorbeeld.be 2026-09-18", 1000), sumUp("pc@voorbeeld.be 2026-09-18", 525)],
      [payout(A, "2026-09-17", 1525)],
    );
    expect(matches[0]).toEqual({ payoutKey: payout(A, "2026-09-17", 1525).payoutKey, reference: `${A} 2026-09-17 00:00 UTC` });
    expect(matches[1]).toMatchObject({
      payoutKey: payoutKey("SUMUP", "kassa@voorbeeld.be 2026-09-18"),
      shares: [
        { reference: "kassa@voorbeeld.be 2026-09-18", amountCents: 1000 },
        { reference: "pc@voorbeeld.be 2026-09-18", amountCents: 525 },
      ],
    });
  });

  it("schat de bankdag in de afstemming vanaf de dag van Payconiq, en neemt die van de gekoppelde regel", () => {
    const key = payout(A, "2026-09-29", 1000).payoutKey;
    const recon = reconcileAccounts({
      from: "2026-07-01",
      to: "2026-09-30",
      rows: [
        // 30 september om 01:00 in Brussel valt op 29 september van Payconiq:
        // op de bank op 30 september, dus niet "op de bank erna".
        { source: "PAYCONIQ", account: A, saleDay: "2026-09-30", bankDay: payconiqBankDay("2026-09-29", 0), amountCents: 1000, payout: key },
        // Zonder dag van Payconiq blijft het de bankdag na de verkoop.
        { source: "PAYCONIQ", account: A, saleDay: "2026-09-30", amountCents: 500, payout: null },
        // Een berekende uitbetaling die op het afschrift staat, krijgt de dag van die regel.
        {
          source: "PAYCONIQ",
          account: A,
          saleDay: "2026-09-30",
          bankDay: payconiqBankDay("2026-09-30", 0),
          amountCents: 700,
          payout: payout(A, "2026-09-30", 700).payoutKey,
        },
      ],
      transfers: [],
      payoutDays: new Map(),
      lines: [{ account: A, bookedOn: "2026-10-01", amountCents: 700, payout: payout(A, "2026-09-30", 700).payoutKey }],
      coverage: new Map([[A, [{ from: "2026-07-01", to: "2026-10-31" }]]]),
      byHand: new Map(),
    });
    expect(recon[0].laterOut).toEqual({ cents: 1200, count: 2, estimated: 1 });
  });
});

describe("de volgende bankdag", () => {
  it("slaat het weekend en de sluitingsdagen van TARGET2 over", () => {
    expect(nextBankingDay("2026-09-17")).toBe("2026-09-18");
    // Vrijdag, zaterdag (15 augustus) en zondag komen maandag.
    expect(nextBankingDay("2026-08-14")).toBe("2026-08-17");
    expect(nextBankingDay("2026-08-15")).toBe("2026-08-17");
    // Kerstmis op vrijdag en tweede kerstdag op zaterdag.
    expect(nextBankingDay("2026-12-24")).toBe("2026-12-28");
    // Goede Vrijdag (3 april 2026) en Paasmaandag (6 april).
    expect(nextBankingDay("2026-04-02")).toBe("2026-04-07");
    expect(isBankingDay("2026-05-01")).toBe(false);
    expect(isBankingDay("2026-07-21")).toBe(true);
  });

  it("weet wanneer afschriften een periode dekken", () => {
    const ranges = [
      { from: "2026-07-01", to: "2026-07-31" },
      { from: "2026-08-01", to: "2026-09-30" },
    ];
    expect(isCovered(ranges, "2026-07-01", "2026-09-30")).toBe(true);
    expect(isCovered([ranges[1]], "2026-07-01", "2026-09-30")).toBe(false);
    expect(isCovered([{ from: "2026-07-01", to: "2026-09-29" }], "2026-07-01", "2026-09-30")).toBe(false);
  });
});

describe("per rekening afstemmen", () => {
  const A = "BE00000000000001";
  const row = (partial: Partial<ReconRow>): ReconRow => ({ source: "PAYCONIQ", account: A, saleDay: "2026-08-10", amountCents: 0, payout: null, ...partial });

  it("schuift de laatste en de eerste dagen naar de periode waarin hun geld op de bank kwam", () => {
    const recon = reconcileAccounts({
      from: "2026-07-01",
      to: "2026-09-30",
      rows: [
        row({ amountCents: 10000 }),
        // Verkocht op de laatste dag, geschat de volgende bankdag (1 oktober).
        row({ saleDay: "2026-09-30", amountCents: 2500 }),
        // Verkocht op 30 juni, op de bank op 1 juli.
        row({ saleDay: "2026-06-30", amountCents: 700 }),
        // Een SumUp-uitbetaling die over de rand loopt: de dag komt uit de bankregel.
        row({ source: "SUMUP", saleDay: "2026-09-29", amountCents: 4000, payout: "SUMUP|MDA PID1" }),
        row({ source: "SUMUP", saleDay: "2026-09-29", amountCents: -40, payout: "SUMUP|MDA PID1" }),
        // Een rij die niet meetelt, telt hier wel: het geld kwam toch op de bank.
        row({ saleDay: "2026-08-11", amountCents: 300 }),
        // Ver buiten de periode: telt nergens.
        row({ saleDay: "2026-05-01", amountCents: 999 }),
      ],
      transfers: [
        { account: A, paidOn: "2026-08-03", amountCents: 50000, payout: "MOLLIE|1.2608.01" },
        { account: A, paidOn: "2026-10-05", amountCents: 9999, payout: "MOLLIE|1.2610.01" },
      ],
      payoutDays: new Map([["SUMUP|MDA PID1", "2026-09-30"]]),
      lines: [
        { account: A, bookedOn: "2026-09-30", amountCents: 3960, payout: "SUMUP|MDA PID1" },
        { account: A, bookedOn: "2026-08-03", amountCents: 50000, payout: "MOLLIE|1.2608.01" },
        { account: A, bookedOn: "2026-08-11", amountCents: 11000, payout: null },
      ],
      coverage: new Map([[A, [{ from: "2026-07-01", to: "2026-09-30" }]]]),
      byHand: new Map([[A, 6875]]),
    });
    expect(recon).toHaveLength(1);
    const [account] = recon;
    expect(account.covered).toBe(true);
    expect(account.sold).toMatchObject({ cents: 10000 + 2500 + 4000 - 40 + 300, count: 5 });
    expect(account.laterOut).toEqual({ cents: 2500, count: 1, estimated: 1 });
    expect(account.earlierIn).toEqual({ cents: 700, count: 1, estimated: 1 });
    expect(account.mollie).toMatchObject({ cents: 50000, count: 1 });
    expect(account.expected).toBe(16760 - 2500 + 700 + 50000);
    expect(account.bank).toBe(3960 + 50000 + 11000);
    expect(account.difference).toBe(account.bank - account.expected);
    expect(account.byHand).toBe(6875);
  });

  it("geeft geen oordeel zonder afschrift voor de hele periode", () => {
    const [account] = reconcileAccounts({
      from: "2026-07-01",
      to: "2026-09-30",
      rows: [row({ amountCents: 100 })],
      transfers: [],
      payoutDays: new Map(),
      lines: [],
      coverage: new Map([[A, [{ from: "2026-08-01", to: "2026-09-30" }]]]),
      byHand: new Map(),
    });
    expect(account.covered).toBe(false);
  });

  it("laat verkopen na de periode buiten verkocht, laterOut en earlierIn", () => {
    const B = "BE00000000000002";
    const recon = reconcileAccounts({
      from: "2026-09-01",
      to: "2026-09-30",
      rows: [
        // Laatste dag van september, samen uitbetaald met een verkoop van 1 oktober voor het sluitingsuur.
        row({ saleDay: "2026-09-30", bankDay: "2026-10-01", amountCents: 1200, payout: "PAYCONIQ|PAOKT" }),
        row({ saleDay: "2026-10-01", bankDay: "2026-10-01", amountCents: 300, payout: "PAYCONIQ|PAOKT" }),
        // Zelfs met een bankdag binnen de periode telt een verkoop na `to` nergens mee.
        row({ account: B, saleDay: "2026-10-01", bankDay: "2026-09-30", amountCents: 999, payout: null }),
      ],
      transfers: [],
      payoutDays: new Map(),
      lines: [{ account: A, bookedOn: "2026-10-01", amountCents: 1500, payout: "PAYCONIQ|PAOKT" }],
      coverage: new Map([[A, [{ from: "2026-09-01", to: "2026-10-31" }]]]),
      byHand: new Map(),
    });
    expect(recon.map((entry) => entry.account)).toEqual([A]);
    expect(recon[0].sold).toEqual({ cents: 1200, count: 1, estimated: 0 });
    expect(recon[0].laterOut).toEqual({ cents: 1200, count: 1, estimated: 0 });
    expect(recon[0].earlierIn).toEqual({ cents: 0, count: 0, estimated: 0 });
    expect(recon[0].expected).toBe(0);
    expect(recon[0].difference).toBe(0);
  });
});

describe("een uitbetaling op het afschrift", () => {
  it("is in orde met hetzelfde bedrag, of bij Mollie met de overschrijving; een vinkje gaat voor", async () => {
    const { payoutState } = await import("@/lib/inkomsten/overview");
    expect(payoutState(1000, null, null, 1000)).toBe("bank");
    expect(payoutState(1000, null, null, 990)).toBe("bankDiffers");
    // Mollie: de som van de betalingen verschilt (reserve), de bank toont de overschrijving.
    expect(payoutState(1000, null, 950, 950)).toBe("bank");
    expect(payoutState(1000, null, 950, 940)).toBe("bankDiffers");
    // Een vinkje met de hand gaat voor op de bank.
    expect(payoutState(1000, 1000, null, 990)).toBe("checked");
    // Zonder afschrift zoals vroeger.
    expect(payoutState(1000, null, 1000)).toBe("provider");
    expect(payoutState(1000, null, null)).toBe("open");
  });

  it("telt in de controlelijst als in orde, een ander bedrag niet", async () => {
    const { computeIncomeChecks } = await import("@/lib/inkomsten/overview");
    const checks = computeIncomeChecks({
      months: ["2026-09"],
      currentMonth: "2026-10",
      sourcesInUse: new Set(),
      rowsPerSourceMonth: new Map(),
      channelsInUse: [],
      rowsPerChannelMonth: new Map(),
      molliePaymentMonths: new Set(),
      mollieFeeMonths: new Set(),
      mollieFeeMonthsTwice: new Set(),
      payouts: [
        { total: 1000, checkedAmount: null, providerAmount: null, bankAmount: 1000 },
        { total: 2000, checkedAmount: null, providerAmount: null, bankAmount: 1990 },
      ],
      open: { count: 0, cents: 0 },
      withoutAccount: { count: 0, cents: 0 },
      hasFees: false,
      feeCodeChosen: false,
      mollieReserve: { status: "none" },
    });
    expect(checks.find((check) => check.key === "payouts")).toMatchObject({ ok: false, total: 2, checked: 1, bank: 1, bankDiffers: 1 });
  });

  it("zet de dag en het bedrag op de bank in het controlebestand, en laat het kwartaalblad zoals het was", async () => {
    const { payoutsSheet, quarterSheet } = await import("@/lib/inkomsten/workbook");
    const { NO_SEPARATE_FEES } = await import("@/lib/inkomsten/lines");
    const model = {
      title: "t",
      nl: true,
      transactions: [],
      codeOrder: new Map(),
      mainNames: new Map(),
      lineRules: NO_SEPARATE_FEES,
      mollieTransfers: null,
      feeCode: null,
      groups: [],
      payouts: [
        {
          source: "SUMUP" as const,
          reference: "MDA PID1234567",
          paidOn: new Date("2026-08-03T00:00:00Z"),
          firstAt: new Date("2026-08-01T10:00:00Z"),
          lastAt: new Date("2026-08-02T10:00:00Z"),
          payments: 20000,
          refunds: 0,
          fees: -104,
          reserve: 0,
          total: 19896,
          before: 0,
          after: 0,
          providerAmount: null,
          bankOn: new Date("2026-08-03T00:00:00Z"),
          bankAmount: 19896,
          checked: "ja, op het uittreksel",
        },
        // Dopl WEBSITE-104: een uitbetaling met een deel in juli, en een ander bedrag op de bank.
        {
          source: "SUMUP" as const,
          reference: "MDA PID7654321",
          paidOn: new Date("2026-08-03T00:00:00Z"),
          firstAt: new Date("2026-07-31T10:00:00Z"),
          lastAt: new Date("2026-08-02T10:00:00Z"),
          payments: 12300,
          refunds: 0,
          fees: -119,
          reserve: 0,
          total: 12181,
          before: 2000,
          after: 0,
          providerAmount: null,
          bankOn: new Date("2026-08-03T00:00:00Z"),
          bankAmount: 19896,
          checked: "nee, ander bedrag op de bank",
        },
      ],
      imports: [],
    };
    const sheet = payoutsSheet(model);
    const text = (cell: unknown) => (cell && typeof cell === "object" ? (cell as { value: unknown }).value : cell);
    expect(sheet.data[0].slice(9).map(text)).toEqual([
      "Totaal",
      "Waarvan vóór de periode",
      "Waarvan na de periode",
      "Volgens de provider",
      "Op de bank op",
      "Bedrag op de bank",
      "Samen overgeschreven met",
      "Hele overschrijving",
      "Afgevinkt",
    ]);
    expect(sheet.data[1].slice(14).map(text)).toEqual([198.96, "", "", "ja, op het uittreksel"]);
    expect([9, 10, 11, 14, 17].map((index) => text(sheet.data[2][index]))).toEqual([121.81, 20, "", 198.96, "nee, ander bedrag op de bank"]);
    // Samen met een ander account in één overschrijving (WEBSITE-103): het deel
    // van deze uitbetaling, en wat er echt op het afschrift staat.
    const together = payoutsSheet({
      ...model,
      payouts: [{ ...model.payouts[0], bankAmount: 3960, bankTogether: { references: ["sumup-2026-11-03-pc"], lineCents: 5445 } }],
    });
    expect(together.data[1].slice(14).map(text)).toEqual([39.6, "sumup-2026-11-03-pc", 54.45, "ja, op het uittreksel"]);
    // Het kwartaalblad kent de afschriften niet.
    expect(JSON.stringify(quarterSheet(model, { formulas: false }).data)).not.toMatch(/bank op|uittreksel/);
  });
});
