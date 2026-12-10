import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@vtk/db";
import { paramGetter, parseTransactionFilter } from "@/lib/inkomsten/transactionFilter";
import {
  assignUnassignedGroup,
  countUnassigned,
  getIncomeConfig,
  listIncomeChannelOptions,
  listIncomeImports,
  listIncomeTransactions,
  listUnassignedGroups,
  loadIncomeOverview,
  rematchOpenTransactions,
  saveIncomeConfig,
  setPayoutCheck,
  type IncomeConfig,
} from "@/lib/inkomsten/server";

/**
 * Integratietest voor de SQL-aggregaties van /admin/inkomsten tegen Postgres:
 * - overzicht (totalen per code/bron, rekeningwissel op Brusselse dag, aparte factuur, Mollie-reserve, uitbetalingen over maandgrens, controlelijst)
 * - Na te kijken (groeperen per dag 9:00-9:00 en per tekst, afgesloten periodes overslaan, toewijzen)
 * - uitbetaling afvinken en gericht opnieuw koppelen.
 */
describe("online inkomsten database-aggregaties", () => {
  const tag = randomUUID().slice(0, 8);
  const payoutRef = `TEST-PAYOUT-${tag}`;
  const mollieTransferRef = `99999999.3902.01-${tag}`;
  const ids = {
    importId: `imp_${tag}`,
    chPayconiq: `ch_pq_${tag}`,
    chMollie: `ch_mo_${tag}`,
    chSumup: `ch_su_${tag}`,
    codeId: `ac_${tag}`,
    closedPeriodId: `per_${tag}`,
  };
  const codeNumber = `99${tag.replace(/[^0-9]/g, "0").slice(0, 4).padEnd(4, "1")}`;
  let previousConfig: IncomeConfig | null = null;

  beforeAll(async () => {
    previousConfig = await getIncomeConfig();
    await saveIncomeConfig({ ...previousConfig, separateFeeSources: ["SUMUP"] });

    await prisma.accountingCode.create({
      data: { id: ids.codeId, code: codeNumber, name: `Testcode ${tag}`, sortOrder: 99999 },
    });
    await prisma.incomeImport.create({
      data: {
        id: ids.importId,
        source: "PAYCONIQ",
        fileName: `test-${tag}.csv`,
        format: "payconiq",
        rowCount: 10,
        createdCount: 10,
        duplicateCount: 0,
        skippedCount: 0,
      },
    });
    await prisma.incomeChannel.createMany({
      data: [
        { id: ids.chPayconiq, source: "PAYCONIQ", identifier: `sticker-${tag}`, label: `Sticker ${tag}` },
        { id: ids.chMollie, source: "MOLLIE", identifier: `mollie-${tag}` },
        { id: ids.chSumup, source: "SUMUP", identifier: `sumup-${tag}`, label: `SumUp ${tag}` },
      ],
    });
    await prisma.incomeChannelAccount.createMany({
      data: [
        { channelId: ids.chPayconiq, from: new Date("2000-01-01T00:00:00Z"), bankAccount: `BE01-${tag}` },
        { channelId: ids.chPayconiq, from: new Date("2039-02-15T00:00:00Z"), bankAccount: `BE02-${tag}` },
        { channelId: ids.chMollie, from: new Date("2000-01-01T00:00:00Z"), bankAccount: `BE03-${tag}` },
      ],
    });
    // Afgesloten periode: 2038-12 (transacties daarin mogen niet bij Na te kijken tellen).
    await prisma.incomePeriod.create({
      data: {
        id: ids.closedPeriodId,
        fromMonth: new Date("2038-12-01T00:00:00Z"),
        toMonth: new Date("2038-12-01T00:00:00Z"),
      },
    });
    await prisma.incomePayout.createMany({
      data: [
        {
          source: "SUMUP",
          reference: payoutRef,
          paidOn: new Date("2039-02-02T00:00:00Z"),
          amountCents: null,
          importId: ids.importId,
        },
        {
          source: "MOLLIE",
          reference: mollieTransferRef,
          paidOn: new Date("2039-02-20T00:00:00Z"),
          amountCents: 2500,
          importId: ids.importId,
        },
      ],
    });
    await prisma.incomeMollieBalancePayment.createMany({
      data: [
        { paymentId: `tr_mo1_${tag}`, month: new Date("2039-02-01T00:00:00Z"), amountCents: 1500, importId: ids.importId },
        { paymentId: `tr_mo2_${tag}`, month: new Date("2039-02-01T00:00:00Z"), amountCents: 1500, importId: ids.importId },
      ],
    });

    await prisma.incomeTransaction.createMany({
      data: [
        // 1. Payconiq voor rekeningwissel (2039-02-14 22:30 UTC = 23:30 Brussel -> BE01)
        {
          source: "PAYCONIQ",
          kind: "PAYMENT",
          externalKey: `PAYMENT:pq1-${tag}`,
          occurredAt: new Date("2039-02-14T22:30:00Z"),
          periodMonth: new Date("2039-02-01T00:00:00Z"),
          amountCents: 1000,
          description: `Bier ${tag}`,
          channelId: ids.chPayconiq,
          importId: ids.importId,
          accountingCode: codeNumber,
          accountingCodeName: `Testcode ${tag}`,
          rule: "MANUAL",
        },
        // 2. Payconiq net over middernacht op wisseldag (2039-02-14 23:30 UTC = 2039-02-15 00:30 Brussel -> BE02)
        //    Open (Na te kijken), zonder referentie -> valt in dag-groep van 2039-02-14 (want voor 9:00 Brussel!).
        {
          source: "PAYCONIQ",
          kind: "PAYMENT",
          externalKey: `PAYMENT:pq2-${tag}`,
          occurredAt: new Date("2039-02-14T23:30:00Z"),
          periodMonth: new Date("2039-02-01T00:00:00Z"),
          amountCents: 500,
          description: `Cola ${tag}`,
          channelId: ids.chPayconiq,
          importId: ids.importId,
          rule: null,
        },
        // 3. Payconiq open op zelfde "dag" 2039-02-14 (18:00 UTC = 19:00 Brussel) -> samen in groep 2039-02-14
        {
          source: "PAYCONIQ",
          kind: "PAYMENT",
          externalKey: `PAYMENT:pq3-${tag}`,
          occurredAt: new Date("2039-02-14T18:00:00Z"),
          periodMonth: new Date("2039-02-01T00:00:00Z"),
          amountCents: 700,
          description: `Fanta ${tag}`,
          channelId: ids.chPayconiq,
          importId: ids.importId,
          rule: null,
        },
        // 4. Mollie open tekstgroep (twee ordernummers -> zelfde tekstgroep)
        {
          source: "MOLLIE",
          kind: "PAYMENT",
          externalKey: `PAYMENT:mo1-${tag}`,
          providerId: `tr_mo1_${tag}`,
          occurredAt: new Date("2039-02-10T12:00:00Z"),
          periodMonth: new Date("2039-02-01T00:00:00Z"),
          amountCents: 1500,
          description: `Cantus ${tag} - VTK-39-AAA111`,
          channelId: ids.chMollie,
          importId: ids.importId,
          rule: null,
        },
        {
          source: "MOLLIE",
          kind: "PAYMENT",
          externalKey: `PAYMENT:mo2-${tag}`,
          providerId: `tr_mo2_${tag}`,
          occurredAt: new Date("2039-02-11T12:00:00Z"),
          periodMonth: new Date("2039-02-01T00:00:00Z"),
          amountCents: 1500,
          description: `Cantus ${tag} - VTK-39-BBB222`,
          channelId: ids.chMollie,
          importId: ids.importId,
          rule: null,
        },
        // 5. Mollie balance fee in 2039-02
        {
          source: "MOLLIE",
          kind: "FEE",
          externalKey: `FEE:bal:2039-02-${tag}`,
          occurredAt: new Date("2039-02-28T22:59:59Z"),
          periodMonth: new Date("2039-02-01T00:00:00Z"),
          amountCents: -120,
          channelId: ids.chMollie,
          importId: ids.importId,
        },
        // 6. SumUp uitbetaling over de maandgrens heen (jan + feb), zonder bankrekening.
        //    SumUp staat op aparte factuur: de -50 fee telt wel in de uitbetaling, niet in overzicht/rekeningen.
        {
          source: "SUMUP",
          kind: "PAYMENT",
          externalKey: `PAYMENT:su1-${tag}`,
          occurredAt: new Date("2039-01-31T20:00:00Z"),
          periodMonth: new Date("2039-01-01T00:00:00Z"),
          amountCents: 2000,
          payoutReference: payoutRef,
          channelId: ids.chSumup,
          importId: ids.importId,
          accountingCode: codeNumber,
          accountingCodeName: `Testcode ${tag}`,
          rule: "MANUAL",
        },
        {
          source: "SUMUP",
          kind: "PAYMENT",
          externalKey: `PAYMENT:su2-${tag}`,
          occurredAt: new Date("2039-02-01T14:00:00Z"),
          periodMonth: new Date("2039-02-01T00:00:00Z"),
          amountCents: 3000,
          payoutReference: payoutRef,
          channelId: ids.chSumup,
          importId: ids.importId,
          accountingCode: codeNumber,
          accountingCodeName: `Testcode ${tag}`,
          rule: "MANUAL",
        },
        {
          source: "SUMUP",
          kind: "FEE",
          externalKey: `FEE:su2-${tag}`,
          occurredAt: new Date("2039-02-01T14:00:00Z"),
          periodMonth: new Date("2039-02-01T00:00:00Z"),
          amountCents: -50,
          payoutReference: payoutRef,
          channelId: ids.chSumup,
          importId: ids.importId,
        },
        // 7. Open transactie in afgesloten maand 2038-12 -> mag NIET meetellen bij Na te kijken
        {
          source: "PAYCONIQ",
          kind: "PAYMENT",
          externalKey: `PAYMENT:locked-${tag}`,
          occurredAt: new Date("2038-12-10T15:00:00Z"),
          periodMonth: new Date("2038-12-01T00:00:00Z"),
          amountCents: 999,
          description: `Afgesloten ${tag}`,
          channelId: ids.chPayconiq,
          importId: ids.importId,
          rule: null,
        },
      ],
    });
  });

  afterAll(async () => {
    if (previousConfig) await saveIncomeConfig(previousConfig);
    await prisma.incomePayoutCheck.deleteMany({ where: { payoutReference: payoutRef } });
    await prisma.incomePayout.deleteMany({ where: { reference: { in: [payoutRef, mollieTransferRef] } } });
    await prisma.incomeNameRule.deleteMany({ where: { accountingCodeId: ids.codeId } });
    await prisma.incomeImport.deleteMany({ where: { id: ids.importId } });
    await prisma.incomeChannel.deleteMany({ where: { id: { in: [ids.chPayconiq, ids.chMollie, ids.chSumup] } } });
    await prisma.incomePeriod.deleteMany({ where: { id: ids.closedPeriodId } });
    await prisma.accountingCode.deleteMany({ where: { id: ids.codeId } });
  });

  it("berekent het kwartaaloverzicht, aparte factuur, Mollie-reserve en uitbetaling over de maandgrens exact via SQL", async () => {
    // Enkel februari 2039 opvragen: de SumUp-uitbetaling moet toch ook het jan-deel (2000) meerekenen!
    const data = await loadIncomeOverview("2039-02", "2039-02");

    const codeRow = data.overview.codes.find((c) => c.code === codeNumber);
    expect(codeRow).toBeDefined();
    expect(codeRow?.bySource.PAYCONIQ).toBe(1000);
    expect(codeRow?.bySource.SUMUP).toBe(3000);
    expect(codeRow?.total).toBe(4000);

    // Open in 2039-02: 500 + 700 (Payconiq) + 1500 + 1500 (Mollie) = 4200
    expect(data.overview.unassigned.total).toBe(4200);
    expect(data.overview.unassigned.count).toBe(4);
    // SumUp-fee (-50) zit op aparte factuur, dus enkel Mollie-fee (-120) staat bij fees.
    expect(data.overview.fees.total).toBe(-120);
    expect(data.overview.separateFees.bySource.SUMUP).toBe(-50);

    // Mollie-reserve: overgeschreven 2500 min (3000 - 120 = 2880) = -380 -> Mollie-kolom = 2500.
    expect(data.mollieReserve.status).toBe("known");
    if (data.mollieReserve.status === "known") {
      expect(data.mollieReserve.cents).toBe(-380);
    }
    expect(data.overview.totals.bySource.MOLLIE).toBe(2500);

    // Rekeningwissel op 2039-02-15 Brussel:
    // BE01: 1000 + 700 = 1700, BE02: 500, SumUp zonder rekening: 3000 (zonder aparte-factuur fee -50!).
    const acct = new Map(data.overview.accounts.map((a) => [a.bankAccount, a.total]));
    expect(acct.get(`BE01-${tag}`)).toBe(1700);
    expect(acct.get(`BE02-${tag}`)).toBe(500);
    expect(acct.get(null)).toBe(3000);
    // withoutAccount telt enkel de SumUp-verkoop (1 rij, 3000), niet de SumUp-fee op aparte factuur!
    const acctCheck = data.checks.find((c) => c.key === "accounts");
    expect(acctCheck).toMatchObject({ key: "accounts", ok: false, count: 1, cents: 3000 });

    // Uitbetaling over maandgrens: jan 2000 + feb 3000 - 50 fee = 4950, open (niet in afgesloten maand)
    const payout = data.payouts.find((p) => p.reference === payoutRef);
    // Het deel van januari staat apart, zodat het scherm optelt (Dopl WEBSITE-104).
    expect(payout).toMatchObject({ payments: 5000, fees: -50, total: 4950, before: 2000, after: 0, count: 3, state: "open", locked: false });

    // Export met transactie in afgesloten maand 2038-12 staat als afgesloten gemarkeerd
    const imports = await listIncomeImports();
    expect(imports.find((imp) => imp.id === ids.importId)?.locked).toBe(true);

    // Transacties-telling: 4 Payconiq-rijen (1 in afgesloten 2038-12), dus assignable = 3
    const txList = await listIncomeTransactions(
      parseTransactionFilter(paramGetter(new URLSearchParams({ kanaal: ids.chPayconiq }))),
      1,
    );
    expect(txList.total).toBe(4);
    expect(txList.assignable).toBe(3);

    // Mollie-volledigheid en fees in orde
    expect(data.checks.find((c) => c.key === "mollieFees")?.ok).toBe(true);
    expect(data.checks.find((c) => c.key === "mollieFeesTwice")?.ok).toBe(true);
    expect(data.checks.find((c) => c.key === "mollieReserve")?.ok).toBe(true);
  });

  it("telt en groepeert Na te kijken in SQL (9:00-9:00 dag, tekstgroep zonder ordernummer, zonder afgesloten maanden)", async () => {
    const groups = await listUnassignedGroups();
    const dayGroup = groups.find((g) => g.channelId === ids.chPayconiq && g.type === "day");
    expect(dayGroup).toMatchObject({
      day: "2039-02-14",
      count: 2,
      totalCents: 1200,
    });
    // Afgesloten maand 2038-12 mag niet in de groepen zitten
    expect(groups.some((g) => g.channelId === ids.chPayconiq && g.day === "2038-12-10")).toBe(false);

    const textGroup = groups.find((g) => g.channelId === ids.chMollie && g.type === "text");
    expect(textGroup).toMatchObject({
      label: `Cantus ${tag}`,
      count: 2,
      totalCents: 3000,
    });

    const totalOpen = await countUnassigned();
    const sumCounts = groups.reduce((s, g) => s + g.count, 0);
    expect(totalOpen).toBe(sumCounts);

    // Lichtgewicht kanaalopties bevatten onze kanalen
    const options = await listIncomeChannelOptions();
    expect(options.some((c) => c.id === ids.chPayconiq && c.label === `Sticker ${tag}`)).toBe(true);

    // Toewijzen van de dag-groep wijst enkel die 2 open rijen toe
    const assignedDay = await assignUnassignedGroup(dayGroup!.key, { accountingCodeId: ids.codeId, remember: false }, null);
    expect(assignedDay).toEqual({ ok: true, count: 2 });

    // Toewijzen met onthouden koppelt beide Mollie-rijen via NAME_RULE
    const assignedText = await assignUnassignedGroup(textGroup!.key, { accountingCodeId: ids.codeId, remember: true }, null);
    expect(assignedText).toEqual({ ok: true, count: 2 });

    const afterGroups = await listUnassignedGroups();
    expect(afterGroups.some((g) => g.channelId === ids.chPayconiq || g.channelId === ids.chMollie)).toBe(false);
  });

  it("vinkt een uitbetaling af via groupBy en koppelt gericht opnieuw", async () => {
    expect(await setPayoutCheck(payoutRef, true, null)).toBe("OK");
    const check = await prisma.incomePayoutCheck.findUnique({ where: { payoutReference: payoutRef } });
    expect(check?.amountCents).toBe(4950);

    expect(await rematchOpenTransactions({ channelId: ids.chSumup })).toBe(0);
    expect(await setPayoutCheck(payoutRef, false, null)).toBe("OK");
  });
});
