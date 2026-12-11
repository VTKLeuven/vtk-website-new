import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@vtk/db";
import { importIncomeExport, loadIncomeOverview, loadIncomeWorkbookModel, type ImportSummary } from "@/lib/inkomsten/server";
import { importBankStatement } from "@/lib/inkomsten/bankServer";

/**
 * Dopl WEBSITE-104 tegen een echte database. De eerste SumUp-uitbetaling van
 * een periode (maandag 3 augustus) droeg ook de verkopen van vrijdag 31 juli.
 * SumUp zet het uitbetalingsnummer pas op een verkoop wanneer ze uitbetaald is:
 * tot dan staat er in de oude lijst een regel "Gepland" zonder nummer of dag
 * (zo in de export van Beheer van 1 augustus tot 1 december 2026). De export
 * van juli werd op 1 of 2 augustus genomen, dus de verkopen van 31 juli kregen
 * geen nummer. Op het afschrift staat het geheel.
 *
 * - De voorvertoning van zo'n export zegt dat er verkopen nog niet uitbetaald
 *   waren.
 * - De uitbetaling blijft een verschil, en zegt hoeveel van dat account nog
 *   zonder nummer staat. Regels met een ander nummer tellen daar niet mee.
 * - Een export van juli van na de uitbetaling vult het nummer aan, behalve
 *   in een afgesloten periode (en dat zegt de voorvertoning dan), en dan is de
 *   uitbetaling in orde.
 *
 * De bedragen zijn die van de schermafbeelding van Beheer; al de rest is
 * verzonnen en ligt in 2037 (31 juli is daar ook een vrijdag).
 */
describe("een SumUp-uitbetaling over de rand van een periode", () => {
  const tag = randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
  const account = `BE98${tag}`;
  const payout = `MDA PID${tag}`;
  const other = `MDA PID${tag}X`;
  const email = `periode-${tag.toLowerCase()}@voorbeeld.invalid`;
  const dayPayout = `${email} 2037-07-30`;
  const importIds: string[] = [];
  let julyPreview: ImportSummary;

  const SUMUP_HEADER =
    "email,Datum,Transactie-ID,Transactietype,Status,Kaarttype,Laatste 4 cijfers,Verwerken als,Betaalmethode,Invoerwijze,Autorisatiecode,Beschrijving,Totaal bedrag,Netto verkoop,Belastingbedrag,Bedrag fooi,Transactiekosten,Uitbetaling,Uitbetaling datum,Uitbetalingsnummer,Kenmerk";
  // Donderdag 30 juli: vrijdag uitbetaald, met een eigen nummer dat op geen afschrift staat.
  const thursday = [
    `${email},2037-07-30 20:00:00,T${tag}D,Omzet,Succesvol,VISA,4321,DEBIT,POS,CONTACTLESS,A0,,9.00,9.00,0.0,0.0,0.10,8.90,,,`,
    `${email},2037-07-30 20:00:03,T${tag}D,Uitbetaling,Betaald,VISA,4321,DEBIT,POS,CONTACTLESS,A0,,9.00,9.00,0.0,0.0,0.10,8.90,2037-07-31,${other},`,
  ];
  const friday = `${email},2037-07-31 22:00:00,T${tag}J,Omzet,Succesvol,VISA,4321,DEBIT,POS,CONTACTLESS,A1,,78.00,78.00,0.0,0.0,0.85,77.15,,,`;
  // Juli, genomen op 1 augustus: de verkoop van vrijdag is nog "Gepland", zonder nummer of dag.
  const julyEarly = [
    SUMUP_HEADER,
    ...thursday,
    friday,
    `${email},2037-07-31 22:00:03,T${tag}J,Uitbetaling,Gepland,VISA,4321,DEBIT,POS,CONTACTLESS,A1,,78.00,78.00,0.0,0.0,0.85,77.15,,,`,
  ].join("\n");
  // Dezelfde maand, genomen na 3 augustus.
  const julyLate = [
    SUMUP_HEADER,
    ...thursday,
    friday,
    `${email},2037-07-31 22:00:03,T${tag}J,Uitbetaling,Betaald,VISA,4321,DEBIT,POS,CONTACTLESS,A1,,78.00,78.00,0.0,0.0,0.85,77.15,2037-08-03,${payout},`,
  ].join("\n");
  // De tussenlijst geeft "account + dag" als uitbetaling: woensdag 29 juli, uitbetaald donderdag.
  const between = [
    "E-mail,Datum,Transactiecode,Status,Kaarttype,Betaalmethode,Beschrijving,Totaal bedrag,Netto verkoop,Belasting totaal,Kostenbedrag,Uitbetaling,Uitbetaling datum",
    `${email},2037-07-29 12:00:00 +0200,T${tag}W,Uitbetaald,VISA,Kaartlezer,,5.0,5.0,0.0,0.05,4.95,2037-07-30`,
  ].join("\n");
  const august = [
    SUMUP_HEADER,
    `${email},2037-08-01 21:00:00,T${tag}A,Omzet,Succesvol,VISA,4321,DEBIT,POS,CONTACTLESS,A2,,123.00,123.00,0.0,0.0,1.19,121.81,,,`,
    `${email},2037-08-01 21:00:03,T${tag}A,Uitbetaling,Betaald,VISA,4321,DEBIT,POS,CONTACTLESS,A2,,123.00,123.00,0.0,0.0,1.19,121.81,2037-08-03,${payout},`,
  ].join("\n");

  const BANK_HEADER =
    "Rekeningnummer;Rubrieknaam;Naam;Munt;Afschriftnummer;Datum;Omschrijving;Valuta;Bedrag;Saldo;Credit;Debet;Rekening tegenpartij;BIC code tegenpartij;Naam tegenpartij;Adres tegenpartij;gestructureerde mededeling;vrije mededeling";
  const statement = [
    BANK_HEADER,
    [`"${account}"`, '"Zicht"', '"KRING"', '"EUR"', '"2037001"', '"03/08/2037"', '"OVERSCHRIJVING"', '"03/08/2037"', '"198,96"', '"0"', "", "", '"BE00 9999 9999 9998"', '""', '"SumUp Limited"', '""', '""', `"${payout}"`, ""].join(";"),
  ].join("\r");

  const upload = async (text: string, name: string, dryRun = false, seen?: Set<string>): Promise<ImportSummary> => {
    const outcome = await importIncomeExport(text, name, { dryRun, userId: null, seen });
    if (!outcome.ok) throw new Error(outcome.error);
    if (outcome.importId) importIds.push(outcome.importId);
    return outcome.summary;
  };
  const fakbarPayout = async () => (await loadIncomeOverview("2037-08", "2037-09")).payouts.find((entry) => entry.reference === payout);

  beforeAll(async () => {
    julyPreview = await upload(julyEarly, "sumup-juli.csv", true);
    await upload(julyEarly, "sumup-juli.csv");
    await upload(between, "sumup-tussenlijst.csv");
    await upload(august, "sumup-augustus.csv");
    const channel = await prisma.incomeChannel.findFirstOrThrow({ where: { source: "SUMUP", identifier: email }, select: { id: true } });
    await prisma.incomeChannelAccount.create({ data: { channelId: channel.id, from: new Date("2000-01-01T00:00:00Z"), bankAccount: account } });
    const bank = await importBankStatement(statement, `${account}_01-08-2037_tot_30-09-2037.csv`, { dryRun: false, userId: null });
    if (!bank.ok) throw new Error(bank.error);
  });

  afterAll(async () => {
    await prisma.incomeBankStatement.deleteMany({ where: { account } });
    await prisma.incomeTransaction.deleteMany({ where: { importId: { in: importIds } } });
    await prisma.incomePayout.deleteMany({ where: { source: "SUMUP", reference: { in: [payout, other, dayPayout] } } });
    await prisma.incomeImport.deleteMany({ where: { id: { in: importIds } } });
    await prisma.incomeChannel.deleteMany({ where: { source: "SUMUP", identifier: email } });
  });

  it("zegt bij het opladen dat de verkoop van vrijdag nog niet uitbetaald was", () => {
    expect(julyPreview).toMatchObject({ created: 2, unpaid: 1, lockedPayouts: 0 });
  });

  it("blijft een verschil, en zegt hoeveel van dat account nog zonder nummer staat", async () => {
    const data = await loadIncomeOverview("2037-08", "2037-09");
    const row = data.payouts.find((entry) => entry.reference === payout);
    // De verkopen van donderdag (eigen nummer) en woensdag (dag-uitbetaling) tellen niet mee.
    expect(row).toMatchObject({
      payments: 12300,
      fees: -119,
      total: 12181,
      before: 0,
      after: 0,
      bank: { bookedOn: "2037-08-03", amountCents: 19896 },
      unnumbered: { cents: 7715, firstDay: "2037-07-31", lastDay: "2037-07-31" },
      state: "bankDiffers",
    });
    expect(data.checks.find((check) => check.key === "payouts")).toMatchObject({ ok: false });

    // De afstemming per rekening telt de verkoop van vrijdag op de bank in augustus.
    const recon = data.bank?.accounts.find((entry) => entry.account === account);
    expect(recon).toMatchObject({ covered: true, earlierIn: { cents: 7715 }, bank: 19896, difference: 0 });

    // Het overzicht van augustus kent enkel de verkoop van augustus (zonder code: Na te kijken).
    expect(data.overview.unassigned.bySource.SUMUP).toBe(12300);
  });

  it("zet in het controlebestand het verschil, zonder raden", async () => {
    const model = await loadIncomeWorkbookModel("2037-08", "2037-09", true);
    const row = model.payouts.find((entry) => entry.reference === payout);
    expect(row).toMatchObject({ total: 12181, before: 0, bankAmount: 19896, checked: "nee, ander bedrag op de bank" });
  });

  it("vult het nummer niet aan in een afgesloten periode, en telt daar ook niets als nog niet uitbetaald", async () => {
    const unpaidInJuly = [
      SUMUP_HEADER,
      `${email},2037-07-31 23:00:00,T${tag}L,Omzet,Succesvol,VISA,4321,DEBIT,POS,CONTACTLESS,A3,,12.00,12.00,0.0,0.0,0.13,11.87,,,`,
      `${email},2037-07-31 23:00:03,T${tag}L,Uitbetaling,Gepland,VISA,4321,DEBIT,POS,CONTACTLESS,A3,,12.00,12.00,0.0,0.0,0.13,11.87,,,`,
    ].join("\n");
    const period = await prisma.incomePeriod.create({
      data: { fromMonth: new Date("2037-07-01T00:00:00Z"), toMonth: new Date("2037-07-01T00:00:00Z") },
    });
    try {
      const preview = await upload(julyLate, "sumup-juli-later.csv", true);
      expect(preview).toMatchObject({ created: 0, updated: 0, lockedPayouts: 1, unpaid: 0 });
      // Nieuwe én al gekende onbetaalde verkopen in een afgesloten periode tellen niet bij unpaid.
      expect(await upload(unpaidInJuly, "sumup-juli-nieuw.csv", true)).toMatchObject({ created: 0, locked: 1, unpaid: 0 });
      expect(await upload(julyEarly, "sumup-juli-vroeg.csv", true)).toMatchObject({ created: 0, duplicates: 2, unpaid: 0 });
    } finally {
      await prisma.incomePeriod.delete({ where: { id: period.id } });
    }
  });

  it("telt een nog niet uitbetaalde verkoop maar één keer in een keuze van meerdere bestanden", async () => {
    const unpaidNew = [
      SUMUP_HEADER,
      `${email},2037-07-31 23:05:00,T${tag}N,Omzet,Succesvol,VISA,4321,DEBIT,POS,CONTACTLESS,A4,,15.00,15.00,0.0,0.0,0.16,14.84,,,`,
      `${email},2037-07-31 23:05:03,T${tag}N,Uitbetaling,Gepland,VISA,4321,DEBIT,POS,CONTACTLESS,A4,,15.00,15.00,0.0,0.0,0.16,14.84,,,`,
    ].join("\n");
    const seenFresh = new Set<string>();
    expect(await upload(unpaidNew, "sumup-nieuw-1.csv", true, seenFresh)).toMatchObject({ created: 1, unpaid: 1 });
    expect(await upload(unpaidNew, "sumup-nieuw-2.csv", true, seenFresh)).toMatchObject({ created: 0, duplicates: 1, unpaid: 0 });

    const seenKnown = new Set<string>();
    expect(await upload(julyEarly, "sumup-juli-1.csv", true, seenKnown)).toMatchObject({ created: 0, duplicates: 2, unpaid: 1 });
    expect(await upload(julyEarly, "sumup-juli-2.csv", true, seenKnown)).toMatchObject({ created: 0, duplicates: 2, unpaid: 0 });

    const seenUpdated = new Set<string>();
    expect(await upload(julyLate, "sumup-juli-later.csv", true, seenUpdated)).toMatchObject({ created: 0, updated: 1, unpaid: 0 });
    expect(await upload(julyEarly, "sumup-juli-vroeg.csv", true, seenUpdated)).toMatchObject({ created: 0, duplicates: 2, unpaid: 0 });
  });

  it("is in orde zodra een export van na de uitbetaling het nummer aanvult, zonder iets van maand te veranderen", async () => {
    const summary = await upload(julyLate, "sumup-juli-later.csv");
    expect(summary).toMatchObject({ created: 0, updated: 1, lockedPayouts: 0, unpaid: 0 });

    // De vroege export opnieuw kiezen nadat het nummer al aangevuld is, meldt niets meer als onbetaald.
    expect(await upload(julyEarly, "sumup-juli-vroeg.csv", true)).toMatchObject({ created: 0, duplicates: 2, updated: 0, unpaid: 0 });

    expect(await fakbarPayout()).toMatchObject({
      payments: 20100,
      fees: -204,
      total: 19896,
      before: 7715,
      bank: { amountCents: 19896 },
      unnumbered: null,
      state: "bank",
    });
    const data = await loadIncomeOverview("2037-08", "2037-09");
    expect(data.overview.unassigned.bySource.SUMUP).toBe(12300);
    expect(data.bank?.accounts.find((entry) => entry.account === account)).toMatchObject({ earlierIn: { cents: 7715 }, difference: 0 });
  });
});
