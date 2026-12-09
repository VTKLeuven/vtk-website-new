import { describe, expect, it } from "vitest";
import { groupOverviewCodes, hasSubcodes, mainCodeOf } from "@/lib/inkomsten/codeGroups";
import { codeKey } from "@/lib/inkomsten/match";
import { computeIncomeOverview, INCOME_SOURCES, type OverviewTransaction } from "@/lib/inkomsten/overview";
import { NO_SEPARATE_FEES, quarterLineKey } from "@/lib/inkomsten/lines";

// Verzonnen codes en namen: niet het rekeningstelsel van de kring.

const tx = (partial: Partial<OverviewTransaction>): OverviewTransaction => ({
  source: "MOLLIE",
  kind: "PAYMENT",
  accountingCode: null,
  accountingCodeName: null,
  excluded: false,
  amountCents: 0,
  bankAccount: "BE00 0000 0000 0000",
  ...partial,
});

/** Een register zoals `listAccountingCodes` het geeft: hoofdrekening, dan haar subcodes. */
const register = [
  { code: "711000", name: "Opbrengsten A" },
  { code: "711000 00001", name: "Avond" },
  { code: "711000 00002", name: "Weekend" },
  { code: "722000", name: "Opbrengsten B" },
  { code: "733000", name: "Opbrengsten C" },
  { code: "733000 00009", name: "Losse verkoop" },
];
const order = new Map(register.map((code, index) => [codeKey(code.code), index]));
const names = new Map(register.map((code) => [codeKey(code.code), code.name]));
const nameOf = (code: string) => names.get(codeKey(code));
const rankOf = (code: string) => order.get(codeKey(code));
const inRegister = { nameOf, rankOf };

const transactions: OverviewTransaction[] = [
  tx({ accountingCode: "711000 00002", accountingCodeName: "Weekend", amountCents: 1500, source: "SUMUP" }),
  tx({ accountingCode: "733000 00009", accountingCodeName: "Losse verkoop", amountCents: 700 }),
  tx({ accountingCode: "711000 00001", accountingCodeName: "Avond", amountCents: 1000 }),
  tx({ accountingCode: "711000 00001", accountingCodeName: "Avond", amountCents: 250, source: "PAYCONIQ" }),
  tx({ accountingCode: "722000", accountingCodeName: "Opbrengsten B", amountCents: 400, source: "TRANSFER" }),
  tx({ accountingCode: "711000", accountingCodeName: "Opbrengsten A", amountCents: 90 }),
  tx({ accountingCode: "711000 00001", accountingCodeName: "Avond", amountCents: -100, kind: "REFUND" }),
  tx({ accountingCode: "711000 00002", accountingCodeName: "Weekend", amountCents: 5000, excluded: true }),
  tx({ amountCents: 60 }),
  tx({ kind: "FEE", amountCents: -30 }),
  tx({ kind: "RESERVE", amountCents: -20 }),
];

describe("het overzicht per hoofdrekening", () => {
  const overview = computeIncomeOverview(transactions, order, NO_SEPARATE_FEES);
  const groups = groupOverviewCodes(overview.codes, inRegister);

  it("neemt een subcode bij haar hoofdrekening", () => {
    expect(mainCodeOf("711000 00001")).toBe("711000");
    expect(mainCodeOf("711000")).toBe("711000");
  });

  it("zet de hoofdrekeningen en hun regels in de volgorde van het register", () => {
    expect(groups.map((group) => group.code)).toEqual(["711000", "722000", "733000"]);
    expect(groups[0].rows.map((row) => row.code)).toEqual(["711000", "711000 00001", "711000 00002"]);
  });

  it("telt elke groep exact zoals de regels van het kwartaalblad, per bron", () => {
    // Zelf opgeteld met de sleutel van het blad voor de boekhouder.
    const expected = new Map<string, Record<string, number>>();
    for (const transaction of transactions) {
      const line = quarterLineKey(transaction, NO_SEPARATE_FEES);
      if (line === null || line === "Kosten" || line === "Reserve" || line === "Na te kijken") continue;
      const sums = expected.get(mainCodeOf(line)) ?? {};
      sums[transaction.source] = (sums[transaction.source] ?? 0) + transaction.amountCents;
      expected.set(mainCodeOf(line), sums);
    }
    for (const group of groups) {
      for (const source of INCOME_SOURCES) expect(group.bySource[source]).toBe(expected.get(group.code)?.[source] ?? 0);
      expect(group.total).toBe(Object.values(expected.get(group.code) ?? {}).reduce((sum, cents) => sum + cents, 0));
    }
    expect(groups[0].bySource).toMatchObject({ MOLLIE: 990, SUMUP: 1500, PAYCONIQ: 250 });
    expect(groups[0].total).toBe(2740);
    expect(groups[0].count).toBe(5);
  });

  it("verandert het totaal niet: groepen, Na te kijken, kosten en reserve zijn samen het totaal", () => {
    for (const source of INCOME_SOURCES) {
      const sum =
        groups.reduce((total, group) => total + group.bySource[source], 0) +
        overview.unassigned.bySource[source] +
        overview.fees.bySource[source] +
        overview.reserve.bySource[source];
      expect(sum).toBe(overview.totals.bySource[source]);
    }
    expect(groups.reduce((total, group) => total + group.total, 0)).toBe(
      overview.codes.reduce((total, row) => total + row.total, 0),
    );
  });

  it("noemt de groep naar de hoofdrekening en elke regel naar haar eigen code", () => {
    expect(groups[0].name).toBe("Opbrengsten A");
    expect(groups[0].rows.map((row) => row.name)).toEqual(["Opbrengsten A", "Avond", "Weekend"]);
    expect(groups[2].name).toBe("Opbrengsten C");
    expect(groups[2].rows[0].name).toBe("Losse verkoop");
  });

  it("klapt enkel open waar een subcode onder staat", () => {
    expect(groups.map(hasSubcodes)).toEqual([true, false, true]);
    expect(groups[1].rows).toHaveLength(1);
  });

  it("valt terug op de naam op de transactie wanneer een code niet meer in het register staat", () => {
    const gone = computeIncomeOverview(
      [
        tx({ accountingCode: "744000 00001", accountingCodeName: "Oud feest", amountCents: 100 }),
        tx({ accountingCode: "755000 00001", accountingCodeName: "Eerste", amountCents: 200 }),
        tx({ accountingCode: "755000 00002", accountingCodeName: "Tweede", amountCents: 300 }),
      ],
      new Map(),
      NO_SEPARATE_FEES,
    );
    const [one, two] = groupOverviewCodes(gone.codes, { nameOf: () => undefined, rankOf: () => undefined });
    // Eén subcode: zoals de rij zonder groep heette (`postName`).
    expect(one).toMatchObject({ code: "744000", name: "Oud feest", total: 100 });
    // Twee subcodes delen geen naam: dan de code zelf.
    expect(two).toMatchObject({ code: "755000", name: "755000", total: 500 });
    expect(two.rows.map((row) => row.name)).toEqual(["Eerste", "Tweede"]);
  });

  it("zet een groep waar haar hoofdrekening staat, ook als haar regels niet meer in het register staan", () => {
    const orphans = computeIncomeOverview(
      [
        // 722000 staat in het register, haar subcode niet meer, en op 722000 zelf staat niets.
        tx({ accountingCode: "722000 00005", accountingCodeName: "Weg", amountCents: 100 }),
        // 715000 en 799000 staan er helemaal niet (meer) in.
        tx({ accountingCode: "799000 00001", accountingCodeName: "Laatste", amountCents: 50 }),
        tx({ accountingCode: "715000 00001", accountingCodeName: "Tussen", amountCents: 200 }),
        tx({ accountingCode: "733000 00009", accountingCodeName: "Losse verkoop", amountCents: 300 }),
        tx({ accountingCode: "711000 00001", accountingCodeName: "Avond", amountCents: 400 }),
      ],
      order,
      NO_SEPARATE_FEES,
    );
    // Zonder register staan de regels van 722000, 715000 en 799000 achteraan.
    expect(orphans.codes.map((row) => row.code)).toEqual(["711000 00001", "733000 00009", "715000 00001", "722000 00005", "799000 00001"]);
    const grouped = groupOverviewCodes(orphans.codes, inRegister);
    expect(grouped.map((group) => group.code)).toEqual(["711000", "715000", "722000", "733000", "799000"]);
    expect(grouped[2]).toMatchObject({ name: "Opbrengsten B", total: 100 });
  });

  it("volgt het register, ook waar dat niet op nummer staat", () => {
    // Beheer kan de volgorde van het register zelf kiezen (een import met de hele lijst).
    const shuffled = new Map([[codeKey("733000"), 0], [codeKey("711000"), 1]]);
    const rows = computeIncomeOverview(
      [
        tx({ accountingCode: "711000", amountCents: 100 }),
        tx({ accountingCode: "720000 00001", accountingCodeName: "Weg", amountCents: 100 }),
        tx({ accountingCode: "733000", amountCents: 100 }),
        tx({ accountingCode: "700000 00001", accountingCodeName: "Weg", amountCents: 100 }),
      ],
      shuffled,
      NO_SEPARATE_FEES,
    ).codes;
    const grouped = groupOverviewCodes(rows, { nameOf: () => undefined, rankOf: (code) => shuffled.get(codeKey(code)) });
    // 720000 hoort voor 733000, de eerstvolgende op nummer; 700000 voor 711000.
    expect(grouped.map((group) => group.code)).toEqual(["720000", "733000", "700000", "711000"]);
  });

  it("is leeg zonder codes", () => {
    expect(groupOverviewCodes([], inRegister)).toEqual([]);
  });
});
