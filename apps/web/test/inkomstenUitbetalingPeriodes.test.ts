/**
 * Een uitbetaling die over de rand van een periode loopt (Dopl WEBSITE-104).
 *
 * Beheer koos augustus en september. De eerste SumUp-uitbetaling van Fakbar,
 * op maandag 3 augustus, droeg ook de verkopen van vrijdag 31 juli. Op het
 * scherm stond ze met € 121,81 (de verkopen van 1 en 2 augustus met dat
 * uitbetalingsnummer) tegen € 198,96 op de bank: "€ 77,15 verschil". De
 * afstemming per rekening eronder telde die € 77,15 als "verkocht ervoor, op
 * de bank in de periode".
 *
 * De som per uitbetaling telde toen al elke regel met haar nummer, in welke
 * maand ook. De verkopen van 31 juli droegen dat nummer niet: SumUp zet het
 * pas op een verkoop wanneer ze uitbetaald is, en de export van juli was van
 * daarvoor. Wat hier getoetst wordt:
 * - een uitbetaling telt elke regel met haar nummer en zegt welk deel buiten
 *   de periode valt, zonder dat iets van maand verandert;
 * - wat hetzelfde account in de week voor de bankregel zonder nummer heeft,
 *   staat erbij, zonder dat de uitbetaling daardoor in orde is.
 *
 * De bedragen zijn die van de schermafbeelding; al de rest is verzonnen.
 */
import { describe, expect, it } from "vitest";
import { payoutKey } from "@/lib/inkomsten/bank";
import { lineRulesOf, parseIncomeConfig } from "@/lib/inkomsten/config";
import {
  computeIncomeChecks,
  computeIncomeOverview,
  groupPayouts,
  payoutState,
  unnumberedBefore,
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

describe("regels zonder uitbetalingsnummer voor de bankregel van een SumUp-uitbetaling", () => {
  // Zoals op de site van Beheer: de verkopen van 31 juli zonder het nummer,
  // samengeteld per kanaal en UTC-dag, met hun eerste en laatste Brusselse dag.
  const rows = (partial: Partial<{ channelId: string; utcDay: string; firstDay: string; lastDay: string; amountCents: number }> = {}) => ({
    channelId: FAKBAR,
    utcDay: "2026-07-31",
    firstDay: "2026-07-31",
    lastDay: "2026-07-31",
    amountCents: 7715,
    ...partial,
  });
  const payout = { key: KEY, channelId: FAKBAR, bankDay: "2026-08-03" };

  it("noemt de € 77,15 van vrijdag 31 juli bij de uitbetaling van maandag 3 augustus, zonder ze in orde te maken", () => {
    const found = unnumberedBefore({ payouts: [payout], rows: [rows()] });
    expect(found.get(KEY)).toEqual({ cents: 7715, firstDay: "2026-07-31", lastDay: "2026-07-31" });
    // Ter info: de som blijft 121,81, en het verschil blijft een verschil.
    expect(payoutState(12181, null, null, 19896)).toBe("bankDiffers");
  });

  it("knipt de dag zoals SumUp, in UTC", () => {
    const found = unnumberedBefore({
      payouts: [payout],
      rows: [
        // Maandag 3 augustus om 0:30 in Brussel is zondag 22:30 UTC: SumUp betaalt die maandag uit.
        rows({ utcDay: "2026-08-02", firstDay: "2026-08-03", lastDay: "2026-08-03", amountCents: 340 }),
        // Maandag 3 augustus overdag: die komt pas dinsdag.
        rows({ utcDay: "2026-08-03", firstDay: "2026-08-03", lastDay: "2026-08-03", amountCents: 1200 }),
      ],
    });
    expect(found.get(KEY)).toEqual({ cents: 340, firstDay: "2026-08-03", lastDay: "2026-08-03" });
  });

  it("kijkt een week terug, en enkel naar hetzelfde account", () => {
    const found = unnumberedBefore({
      payouts: [payout],
      rows: [
        rows({ utcDay: "2026-07-27", firstDay: "2026-07-27", lastDay: "2026-07-27", amountCents: 500 }),
        rows({ utcDay: "2026-07-26", firstDay: "2026-07-26", lastDay: "2026-07-26", amountCents: 900 }),
        rows({ channelId: "ch_theokot", amountCents: 1300 }),
        rows(),
      ],
    });
    expect(found.get(KEY)).toEqual({ cents: 8215, firstDay: "2026-07-27", lastDay: "2026-07-31" });
  });

  it("geeft een terugbetaling zonder nummer met haar teken, en niets voor een som van nul", () => {
    expect(unnumberedBefore({ payouts: [payout], rows: [rows({ amountCents: -340 })] }).get(KEY)?.cents).toBe(-340);
    expect(unnumberedBefore({ payouts: [payout], rows: [rows({ amountCents: 340 }), rows({ amountCents: -340 })] }).size).toBe(0);
    expect(unnumberedBefore({ payouts: [{ ...payout, channelId: null }], rows: [rows()] }).size).toBe(0);
  });

  it("laat het verschil open in de controlelijst", () => {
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
      payouts: [{ total: 12181, checkedAmount: null, providerAmount: null, bankAmount: 19896 }],
      open: { count: 0, cents: 0 },
      withoutAccount: { count: 0, cents: 0 },
      hasFees: false,
      feeCodeChosen: false,
      mollieReserve: { status: "none" },
    });
    expect(checks.find((check) => check.key === "payouts")).toMatchObject({ ok: false, total: 1, bankDiffers: 1 });
  });
});
