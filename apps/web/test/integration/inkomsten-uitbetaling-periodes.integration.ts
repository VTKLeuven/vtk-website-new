import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@vtk/db";
import { importIncomeExport, loadIncomeOverview, loadIncomeWorkbookModel } from "@/lib/inkomsten/server";
import { importBankStatement } from "@/lib/inkomsten/bankServer";

/**
 * Dopl WEBSITE-104 tegen een echte database. De eerste SumUp-uitbetaling van
 * een periode (maandag 3 augustus) droeg ook de verkopen van vrijdag 31 juli,
 * maar de export van juli werd genomen voor die uitbetaling er was, en noemt
 * haar nummer dus niet. Op het afschrift staat het geheel. De uitbetaling
 * hoort dan in orde te zijn, met die verkopen erbij, zoals de afstemming per
 * rekening ze als "verkocht ervoor, op de bank in de periode" telt; het
 * overzicht van augustus telt de verkoop van juli niet.
 *
 * De bedragen zijn die van de schermafbeelding van Beheer; al de rest is
 * verzonnen en ligt in 2037 (31 juli is daar ook een vrijdag).
 */
describe("een SumUp-uitbetaling over de rand van een periode", () => {
  const tag = randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
  const account = `BE98${tag}`;
  const payout = `MDA PID${tag}`;
  const email = `periode-${tag.toLowerCase()}@voorbeeld.invalid`;
  const importIds: string[] = [];

  const SUMUP_HEADER =
    "email,Datum,Transactie-ID,Transactietype,Status,Kaarttype,Laatste 4 cijfers,Verwerken als,Betaalmethode,Invoerwijze,Autorisatiecode,Beschrijving,Totaal bedrag,Netto verkoop,Belastingbedrag,Bedrag fooi,Transactiekosten,Uitbetaling,Uitbetaling datum,Uitbetalingsnummer,Kenmerk";
  // Juli, genomen voor de uitbetaling: geen regel Uitbetaling, dus geen nummer.
  const july = [SUMUP_HEADER, `${email},2037-07-31 22:00:00,T${tag}J,Omzet,Succesvol,VISA,4321,DEBIT,POS,CONTACTLESS,A1,,78.00,78.00,0.0,0.0,0.85,77.15,,,`].join("\n");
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

  beforeAll(async () => {
    for (const [text, name] of [
      [july, "sumup-juli.csv"],
      [august, "sumup-augustus.csv"],
    ]) {
      const outcome = await importIncomeExport(text, name, { dryRun: false, userId: null });
      if (!outcome.ok) throw new Error(outcome.error);
      if (outcome.importId) importIds.push(outcome.importId);
    }
    const channel = await prisma.incomeChannel.findFirstOrThrow({ where: { source: "SUMUP", identifier: email }, select: { id: true } });
    await prisma.incomeChannelAccount.create({ data: { channelId: channel.id, from: new Date("2000-01-01T00:00:00Z"), bankAccount: account } });
    const bank = await importBankStatement(statement, `${account}_01-08-2037_tot_30-09-2037.csv`, { dryRun: false, userId: null });
    if (!bank.ok) throw new Error(bank.error);
  });

  afterAll(async () => {
    await prisma.incomeBankStatement.deleteMany({ where: { account } });
    await prisma.incomeTransaction.deleteMany({ where: { importId: { in: importIds } } });
    await prisma.incomePayout.deleteMany({ where: { source: "SUMUP", reference: payout } });
    await prisma.incomeImport.deleteMany({ where: { id: { in: importIds } } });
    await prisma.incomeChannel.deleteMany({ where: { source: "SUMUP", identifier: email } });
  });

  it("is in orde met de verkopen van 31 juli erbij, zonder hun maand te veranderen", async () => {
    const data = await loadIncomeOverview("2037-08", "2037-09");
    const row = data.payouts.find((entry) => entry.reference === payout);
    expect(row).toMatchObject({
      payments: 12300,
      fees: -119,
      total: 12181,
      before: 0,
      after: 0,
      bank: { bookedOn: "2037-08-03", amountCents: 19896 },
      sameLine: { cents: 7715, count: 2, firstDay: "2037-07-31", lastDay: "2037-07-31", estimated: true },
      state: "bank",
    });

    // De afstemming per rekening zegt hetzelfde.
    const recon = data.bank?.accounts.find((entry) => entry.account === account);
    expect(recon).toMatchObject({ covered: true, earlierIn: { cents: 7715 }, bank: 19896, difference: 0 });

    // Het overzicht van augustus kent enkel de verkoop van augustus (zonder code: Na te kijken).
    expect(data.overview.unassigned.bySource.SUMUP).toBe(12300);
  });

  it("zet hetzelfde in het controlebestand", async () => {
    const model = await loadIncomeWorkbookModel("2037-08", "2037-09", true);
    const row = model.payouts.find((entry) => entry.reference === payout);
    expect(row).toMatchObject({ total: 12181, bankAmount: 19896, sameLine: 7715 });
    expect(row?.checked).toBe("ja, op het uittreksel, samen met verkopen op 31/7/2037 zonder dit uitbetalingsnummer (bankdag geschat)");
  });
});
