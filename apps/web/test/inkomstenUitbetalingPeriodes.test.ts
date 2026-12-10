/**
 * Een uitbetaling die over de rand van een periode loopt (Dopl WEBSITE-104).
 *
 * Beheer koos augustus en september. De eerste SumUp-uitbetaling van Fakbar,
 * op maandag 3 augustus, droeg ook de verkopen van vrijdag 31 juli. Op het
 * scherm stond ze met € 121,81 (de verkopen van 1 en 2 augustus met dat
 * uitbetalingsnummer) tegen € 198,96 op de bank: "€ 77,15 verschil". De
 * afstemming per rekening eronder telde die € 77,15 als "verkocht ervoor, op
 * de bank in de periode", en dus in orde.
 *
 * De som per uitbetaling telde toen al elke regel met haar nummer, in welke
 * maand ook. De verkopen van 31 juli droegen dat nummer niet: de export van
 * juli noemde het (nog) niet. Wat hier getoetst wordt:
 * - een uitbetaling telt elke regel met haar nummer en zegt welk deel buiten
 *   de periode valt, zonder dat iets van maand verandert;
 * - de uitbetaling ziet dezelfde verkopen zonder nummer op haar bankregel als
 *   de afstemming per rekening, en is dan in orde.
 *
 * De bedragen zijn die van de schermafbeelding; al de rest is verzonnen.
 */
import { describe, expect, it } from "vitest";
import { payoutKey, reconcileAccounts, type ReconRow } from "@/lib/inkomsten/bank";
import { lineRulesOf, parseIncomeConfig } from "@/lib/inkomsten/config";
import {
  computeIncomeChecks,
  computeIncomeOverview,
  groupPayouts,
  payoutState,
  salesOnSameLine,
  type OverviewTransaction,
  type PayoutRow,
} from "@/lib/inkomsten/overview";

const ACCOUNT = "BE00000000000001";
const FAKBAR = "ch_fakbar";
const REFERENCE = "MDA PID0000104";
const KEY = payoutKey("SUMUP", REFERENCE);
const AUGUST = { from: "2026-08", to: "2026-09" };

/** Een regel van SumUp, op een Brusselse dag en uur (zomertijd: UTC+2). */
const sumup = (day: string, hour: number, kind: PayoutRow["kind"], cents: number, reference = REFERENCE): PayoutRow => ({
  source: "SUMUP",
  reference,
  kind,
  amountCents: cents,
  occurredAt: new Date(`${day}T${String(hour - 2).padStart(2, "0")}:00:00Z`),
  periodMonth: day.slice(0, 7),
});

describe("een uitbetaling over de rand van een periode", () => {
  // De export van juli met het nummer erin: zo hoort het, en dan telt alles mee.
  const rows: PayoutRow[] = [
    sumup("2026-07-31", 22, "PAYMENT", 7800),
    sumup("2026-07-31", 22, "FEE", -85),
    sumup("2026-08-01", 21, "PAYMENT", 12300),
    sumup("2026-08-01", 21, "FEE", -119),
  ];

  it("telt elke regel met haar nummer, ook die van juli, en zegt welk deel vóór de periode valt", () => {
    const [payout] = groupPayouts(rows, AUGUST);
    expect(payout).toMatchObject({ payments: 20100, fees: -204, total: 19896, before: 7715, after: 0, count: 4 });
  });

  it("zegt in juli welk deel na de periode valt, en zonder periode niets", () => {
    expect(groupPayouts(rows, { from: "2026-07", to: "2026-07" })[0]).toMatchObject({ total: 19896, before: 0, after: 12181 });
    expect(groupPayouts(rows)[0]).toMatchObject({ total: 19896, before: 0, after: 0 });
  });

  it("vergelijkt het hele bedrag met de bank, het vinkje en de provider", () => {
    const [payout] = groupPayouts(rows, AUGUST);
    expect(payoutState(payout.total, null, null, 19896)).toBe("bank");
    expect(payoutState(payout.total, 19896, null, null)).toBe("checked");
  });

  it("laat elke regel in het overzicht per code in de maand van de betaling", () => {
    const rules = lineRulesOf(parseIncomeConfig({ separateFeeSources: ["SUMUP"] }));
    const coded = (row: PayoutRow): OverviewTransaction => ({
      source: row.source,
      kind: row.kind,
      accountingCode: row.kind === "PAYMENT" ? "700100" : null,
      accountingCodeName: "Fakbar",
      excluded: false,
      amountCents: row.amountCents,
      bankAccount: ACCOUNT,
    });
    // Het overzicht van augustus krijgt enkel de regels van augustus, zoals de database ze geeft.
    const august = computeIncomeOverview(
      rows.filter((row) => row.periodMonth === "2026-08").map(coded),
      new Map(),
      rules,
    );
    expect(august.codes.map((code) => [code.code, code.total])).toEqual([["700100", 12300]]);
    const july = computeIncomeOverview(
      rows.filter((row) => row.periodMonth === "2026-07").map(coded),
      new Map(),
      rules,
    );
    expect(july.codes.map((code) => [code.code, code.total])).toEqual([["700100", 7800]]);
  });

  it("werkt zo ook voor Mollie en Europabank", () => {
    const payouts = groupPayouts(
      [
        // Mollie: betalingen van 30 september, overgeschreven op 5 oktober.
        { source: "MOLLIE", reference: "12345678.2610.01", kind: "PAYMENT", amountCents: 50000, occurredAt: new Date("2026-09-30T08:00:00Z"), periodMonth: "2026-09" },
        { source: "MOLLIE", reference: "12345678.2610.01", kind: "PAYMENT", amountCents: 20200, occurredAt: new Date("2026-10-01T08:00:00Z"), periodMonth: "2026-10" },
        // Europabank: een OV-ref van 31 juli, geboekt in augustus.
        { source: "EUROPABANK", reference: "4711", kind: "PAYMENT", amountCents: 3000, occurredAt: new Date("2026-07-31T18:00:00Z"), periodMonth: "2026-07" },
        { source: "EUROPABANK", reference: "4711", kind: "FEE", amountCents: -30, occurredAt: new Date("2026-07-31T18:00:00Z"), periodMonth: "2026-07" },
      ],
      AUGUST,
    );
    expect(payouts.map((payout) => [payout.source, payout.total, payout.before, payout.after])).toEqual([
      ["MOLLIE", 70200, 0, 20200],
      ["EUROPABANK", 2970, 2970, 0],
    ]);
  });
});

describe("verkopen zonder nummer op de bankregel van een SumUp-uitbetaling", () => {
  // Zoals op de site van Beheer: de verkopen van 31 juli zonder het nummer.
  const sales = (partial: Partial<{ channelId: string; payout: string | null; saleDay: string; amountCents: number; count: number }> = {}) => ({
    channelId: FAKBAR,
    payout: null,
    saleDay: "2026-07-31",
    amountCents: 7715,
    count: 6,
    ...partial,
  });
  const own = sales({ payout: KEY, saleDay: "2026-08-01", amountCents: 12181, count: 2 });
  const payout = { key: KEY, channelId: FAKBAR, bankDay: "2026-08-03" };
  const onBank = new Set([KEY]);

  it("zet de verkopen van vrijdag 31 juli bij de uitbetaling van maandag 3 augustus", () => {
    const found = salesOnSameLine({ payouts: [payout], rows: [own, sales()], payoutDays: new Map(), onBank });
    expect(found.get(KEY)).toEqual({ cents: 7715, count: 6, firstDay: "2026-07-31", lastDay: "2026-07-31", estimated: true });
    // Met de verkopen erbij is de uitbetaling in orde; de som zelf blijft 121,81.
    expect(payoutState(12181, null, null, 19896, 7715)).toBe("bank");
    expect(payoutState(12181, null, null, 19896)).toBe("bankDiffers");
    expect(payoutState(12181, null, null, 19896, 7000)).toBe("bankDiffers");
  });

  it("vindt dezelfde verkopen als de afstemming per rekening", () => {
    const found = salesOnSameLine({ payouts: [payout], rows: [own, sales()], payoutDays: new Map(), onBank });
    const reconRows: ReconRow[] = [own, sales()].map((row) => ({
      source: "SUMUP",
      account: ACCOUNT,
      saleDay: row.saleDay,
      amountCents: row.amountCents,
      payout: row.payout,
      count: row.count,
    }));
    const [account] = reconcileAccounts({
      from: "2026-08-01",
      to: "2026-09-30",
      rows: reconRows,
      transfers: [],
      payoutDays: new Map(),
      lines: [{ account: ACCOUNT, bookedOn: "2026-08-03", amountCents: 19896, payout: KEY }],
      coverage: new Map([[ACCOUNT, [{ from: "2026-08-01", to: "2026-09-30" }]]]),
      byHand: new Map(),
    });
    expect(account.earlierIn.cents).toBe(found.get(KEY)?.cents);
    expect(account.difference).toBe(0);
  });

  it("neemt verkopen onder een ander nummer mee waarvan de uitbetaling op die dag zonder eigen bankregel is", () => {
    // De tussenlijst geeft "account + dag" als uitbetaling, met de dag van SumUp.
    const other = payoutKey("SUMUP", "fakbar@voorbeeld.be 2026-08-03");
    const found = salesOnSameLine({
      payouts: [payout],
      rows: [own, sales({ payout: other })],
      payoutDays: new Map([[other, "2026-08-03"]]),
      onBank,
    });
    expect(found.get(KEY)).toMatchObject({ cents: 7715, estimated: false });
  });

  it("laat staan wat op een andere dag, op een eigen bankregel of op een ander account binnenkomt", () => {
    const elsewhere = payoutKey("SUMUP", "MDA PID0000103");
    const found = salesOnSameLine({
      payouts: [payout],
      rows: [
        own,
        // Donderdag 30 juli: de volgende bankdag is vrijdag 31 juli.
        sales({ saleDay: "2026-07-30", amountCents: 500 }),
        // Met een eigen uitbetaling op het afschrift.
        sales({ payout: elsewhere, amountCents: 900 }),
        // Een ander SumUp-account.
        sales({ channelId: "ch_theokot", amountCents: 1300 }),
      ],
      payoutDays: new Map(),
      onBank: new Set([KEY, elsewhere]),
    });
    expect(found.size).toBe(0);
  });

  it("geeft niets wanneer twee uitbetalingen van één account op dezelfde dag op de bank staan", () => {
    const second = payoutKey("SUMUP", "MDA PID0000105");
    const found = salesOnSameLine({
      payouts: [payout, { key: second, channelId: FAKBAR, bankDay: "2026-08-03" }],
      rows: [own, sales()],
      payoutDays: new Map(),
      onBank: new Set([KEY, second]),
    });
    expect(found.size).toBe(0);
  });

  it("telt in de controlelijst als in orde", () => {
    const checks = computeIncomeChecks({
      months: ["2026-08", "2026-09"],
      currentMonth: "2026-12",
      sourcesInUse: new Set(),
      rowsPerSourceMonth: new Map(),
      channelsInUse: [],
      rowsPerChannelMonth: new Map(),
      molliePaymentMonths: new Set(),
      mollieFeeMonths: new Set(),
      mollieFeeMonthsTwice: new Set(),
      payouts: [{ total: 12181, checkedAmount: null, providerAmount: null, bankAmount: 19896, sameLine: 7715 }],
      open: { count: 0, cents: 0 },
      withoutAccount: { count: 0, cents: 0 },
      hasFees: false,
      feeCodeChosen: false,
      mollieReserve: { status: "none" },
    });
    expect(checks.find((check) => check.key === "payouts")).toMatchObject({ ok: true, total: 1, checked: 1, bank: 1, bankDiffers: 0 });
  });
});
