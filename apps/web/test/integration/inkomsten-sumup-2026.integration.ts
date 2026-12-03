import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@vtk/db";
import { importIncomeExport } from "@/lib/inkomsten/server";
import { importBankStatement, loadBankLines } from "@/lib/inkomsten/bankServer";

/**
 * De transactielijst van SumUp sinds eind 2026 tegen een echte database: een
 * verkoop die al met de oude lijst binnenkwam, telt niet nog eens en houdt haar
 * uitbetalingsnummer; een nieuwe verkoop krijgt de uitbetaling van account en
 * dag; en een bankafschrift vindt die uitbetaling op bedrag en dag, want een
 * nummer is er niet meer. Alles is verzonnen en ligt in 2034.
 */
describe("SumUp, de transactielijst sinds eind 2026", () => {
  const tag = randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
  const email = `sumup-${tag.toLowerCase()}@voorbeeld.invalid`;
  const account = `BE98${tag}`;
  const oldPayout = `MDA PID${tag}`;
  const dayPayout = `${email} 2034-03-07`;
  const importIds: string[] = [];

  const OLD = [
    "email,Datum,Transactie-ID,Transactietype,Status,Kaarttype,Laatste 4 cijfers,Verwerken als,Betaalmethode,Invoerwijze,Autorisatiecode,Beschrijving,Totaal bedrag,Netto verkoop,Belastingbedrag,Bedrag fooi,Transactiekosten,Uitbetaling,Uitbetaling datum,Uitbetalingsnummer,Kenmerk",
    `${email},2034-03-01 12:00:00,T${tag}1,Omzet,Succesvol,VISA,4321,DEBIT,POS,CONTACTLESS,A1,,10.00,10.00,0.0,0.0,0.10,9.90,,,`,
    `${email},2034-03-01 12:00:03,T${tag}1,Uitbetaling,Betaald,VISA,4321,DEBIT,POS,CONTACTLESS,A1,,10.00,10.00,0.0,0.0,0.10,9.90,2034-03-02,${oldPayout},`,
  ].join("\n");
  const NEW = [
    "E-mail,Datum,Transactiecode,Status,Kaarttype,Betaalmethode,Beschrijving,Totaal bedrag,Netto verkoop,Belasting totaal,Kostenbedrag,Uitbetaling,Uitbetaling datum",
    `${email},2034-03-01 12:00:00 +0100,T${tag}1,Uitbetaald,VISA,Kaartlezer,,10.0,10.0,0.0,0.10,9.90,2034-03-02`,
    `${email},2034-03-06 20:00:00 +0100,T${tag}2,Uitbetaald,VISA,Kaartlezer,,40.0,40.0,0.0,0.40,39.60,2034-03-07`,
    `${email},2034-03-06 21:00:00 +0100,T${tag}3,Uitbetaald,MASTERCARD,Kaartlezer,,15.0,15.0,0.0,0.15,14.85,2034-03-07`,
    `${email},2034-03-06 22:00:00 +0100,T${tag}4,Mislukt,VISA,Kaartlezer,,5.0,5.0,0.0,0,5.0,`,
  ].join("\n");

  const HEADER =
    "Rekeningnummer;Rubrieknaam;Naam;Munt;Afschriftnummer;Datum;Omschrijving;Valuta;Bedrag;Saldo;Credit;Debet;Rekening tegenpartij;BIC code tegenpartij;Naam tegenpartij;Adres tegenpartij;gestructureerde mededeling;vrije mededeling";
  const bankLine = (date: string, amount: string, message: string) =>
    [`"${account}"`, '"Zicht"', '"KRING"', '"EUR"', '"2034001"', `"${date}"`, '"OVERSCHRIJVING"', `"${date}"`, `"${amount}"`, '"0"', "", "", '"BE00 9999 9999 9999"', '""', '"SumUp Limited"', '""', '""', `"${message}"`, ""].join(";");

  afterAll(async () => {
    await prisma.incomeBankStatement.deleteMany({ where: { account } });
    await prisma.incomeTransaction.deleteMany({ where: { importId: { in: importIds } } });
    await prisma.incomePayout.deleteMany({ where: { source: "SUMUP", reference: { in: [oldPayout, dayPayout, `${email} 2034-03-02`] } } });
    await prisma.incomeImport.deleteMany({ where: { id: { in: importIds } } });
    await prisma.incomeChannel.deleteMany({ where: { source: "SUMUP", identifier: email } });
  });

  it("telt een verkoop uit de oude lijst niet nog eens, en maakt voor die dag geen tweede uitbetaling", async () => {
    const old = await importIncomeExport(OLD, "sumup-oud.csv", { dryRun: false, userId: null });
    if (!old.ok) throw new Error(old.error);
    if (old.importId) importIds.push(old.importId);

    const fresh = await importIncomeExport(NEW, "sumup-nieuw.csv", { dryRun: false, userId: null });
    if (!fresh.ok) throw new Error(fresh.error);
    if (fresh.importId) importIds.push(fresh.importId);
    expect(fresh.summary).toMatchObject({ format: "sumup-2026", total: 4, skipped: 1, duplicates: 1, created: 2, payouts: 1 });

    const first = await prisma.incomeTransaction.findMany({ where: { providerId: `T${tag}1`, source: "SUMUP" }, select: { kind: true, payoutReference: true } });
    expect(first.map((row) => row.payoutReference)).toEqual([oldPayout, oldPayout]);
    expect(await prisma.incomePayout.count({ where: { source: "SUMUP", reference: `${email} 2034-03-02` } })).toBe(0);
    expect(await prisma.incomePayout.findUnique({ where: { source_reference: { source: "SUMUP", reference: dayPayout } } })).toMatchObject({
      amountCents: null,
    });
  });

  it("vindt de uitbetaling zonder nummer op een afschrift op bedrag en dag", async () => {
    // 40,00 + 15,00 min 0,55 kosten: 54,45 op 7 maart. Een andere regel van
    // SumUp met een bedrag dat bij niets past, blijft ongekoppeld.
    const statement = [HEADER, bankLine("07/03/2034", "54,45", "MDA PID9999999"), bankLine("08/03/2034", "12,34", "MDA PID9999998")].join("\r");
    const outcome = await importBankStatement(statement, `${account}_01-03-2034_tot_31-03-2034.csv`, { dryRun: false, userId: null });
    expect(outcome).toMatchObject({ ok: true, summary: { providerLines: 2, matched: 1 } });

    const lines = (await loadBankLines("2034-03-01", "2034-03-31")).filter((entry) => entry.account === account);
    expect(lines.map((entry) => [entry.bookedOn, entry.payoutKey, entry.reason])).toEqual([
      ["2034-03-07", `SUMUP|${dayPayout.toUpperCase()}`, null],
      ["2034-03-08", null, "NOT_FOUND"],
    ]);
  });
});
