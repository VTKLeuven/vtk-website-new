import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@vtk/db";
import { importIncomeExport } from "@/lib/inkomsten/server";
import { importBankStatement, loadBankLines } from "@/lib/inkomsten/bankServer";

/**
 * Twee SumUp-accounts die SumUp in één overschrijving uitbetaalt (Dopl
 * WEBSITE-103), tegen een echte database: zonder koppeling in Instellingen
 * vindt de regel op het afschrift niets, met de koppeling betaalt ze de
 * uitbetaling van beide accounts. Alles is verzonnen en ligt in 2035.
 */
describe("SumUp: twee accounts, één overschrijving", () => {
  const tag = randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
  const kassa = `kassa-${tag.toLowerCase()}@voorbeeld.invalid`;
  const pc = `pc-${tag.toLowerCase()}@voorbeeld.invalid`;
  const account = `BE97${tag}`;
  const importIds: string[] = [];

  const EXPORT = [
    "E-mail,Datum,Transactiecode,Status,Kaarttype,Betaalmethode,Beschrijving,Totaal bedrag,Netto verkoop,Belasting totaal,Kostenbedrag,Uitbetaling,Uitbetaling datum",
    `${kassa},2035-03-06 20:00:00 +0100,T${tag}1,Uitbetaald,VISA,Kaartlezer,,40.0,40.0,0.0,0.40,39.60,2035-03-07`,
    `${pc},2035-03-06 21:00:00 +0100,T${tag}2,Uitbetaald,VISA,Kaartlezer,,15.0,15.0,0.0,0.15,14.85,2035-03-07`,
  ].join("\n");
  const HEADER =
    "Rekeningnummer;Rubrieknaam;Naam;Munt;Afschriftnummer;Datum;Omschrijving;Valuta;Bedrag;Saldo;Credit;Debet;Rekening tegenpartij;BIC code tegenpartij;Naam tegenpartij;Adres tegenpartij;gestructureerde mededeling;vrije mededeling";
  // 39,60 + 14,85: één overschrijving op 7 maart 2035 (een woensdag).
  const STATEMENT = [
    HEADER,
    [`"${account}"`, '"Zicht"', '"KRING"', '"EUR"', '"2035001"', '"07/03/2035"', '"OVERSCHRIJVING"', '"07/03/2035"', '"54,45"', '"0"', "", "", '"BE00 9999 9999 9999"', '""', '"SumUp Limited"', '""', '""', '"MDA PID9999997"', ""].join(";"),
  ].join("\r");
  const fileName = `${account}_01-03-2035_tot_31-03-2035.csv`;

  afterAll(async () => {
    await prisma.incomeBankStatement.deleteMany({ where: { account } });
    await prisma.incomeTransaction.deleteMany({ where: { importId: { in: importIds } } });
    await prisma.incomePayout.deleteMany({ where: { source: "SUMUP", reference: { in: [`${kassa} 2035-03-07`, `${pc} 2035-03-07`] } } });
    await prisma.incomeImport.deleteMany({ where: { id: { in: importIds } } });
    await prisma.incomeChannel.updateMany({ where: { source: "SUMUP", identifier: { in: [kassa, pc] } }, data: { payoutWithId: null } });
    await prisma.incomeChannel.deleteMany({ where: { source: "SUMUP", identifier: { in: [kassa, pc] } } });
  });

  it("koppelt de som pas wanneer de kanalen samen uitbetaald worden", async () => {
    const imported = await importIncomeExport(EXPORT, "sumup-twee.csv", { dryRun: false, userId: null });
    if (!imported.ok) throw new Error(imported.error);
    if (imported.importId) importIds.push(imported.importId);

    const before = await importBankStatement(STATEMENT, fileName, { dryRun: true, userId: null });
    expect(before).toMatchObject({ ok: true, summary: { providerLines: 1, matched: 0 } });

    const [kassaChannel, pcChannel] = await Promise.all(
      [kassa, pc].map((identifier) => prisma.incomeChannel.findUniqueOrThrow({ where: { source_identifier: { source: "SUMUP", identifier } } })),
    );
    await prisma.incomeChannel.update({ where: { id: pcChannel.id }, data: { payoutWithId: kassaChannel.id } });

    const after = await importBankStatement(STATEMENT, fileName, { dryRun: false, userId: null });
    expect(after).toMatchObject({ ok: true, summary: { providerLines: 1, matched: 1 } });
    const [line] = (await loadBankLines("2035-03-01", "2035-03-31")).filter((entry) => entry.account === account);
    expect(line.reason).toBeNull();
    expect(line.shares.map((share) => [share.reference, share.amountCents])).toEqual([
      [`${kassa} 2035-03-07`, 3960],
      [`${pc} 2035-03-07`, 1485],
    ]);
  });
});
