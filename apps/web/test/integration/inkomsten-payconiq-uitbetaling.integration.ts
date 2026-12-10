import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@vtk/db";
import { importIncomeExport } from "@/lib/inkomsten/server";
import { importBankStatement, loadBankLines, loadBankOverview } from "@/lib/inkomsten/bankServer";

/**
 * Een Payconiq-regel op het afschrift zonder payoutId in de export (Dopl
 * WEBSITE-105), tegen een echte database: de dag van Payconiq in SQL met het
 * sluitingsuur van elk kanaal, de stickers op één rekening samen, een webshop
 * apart, een regel met payoutId die niet in de berekende som telt, en de
 * afstemming die de bankdag van de gekoppelde regel neemt. Alles is verzonnen
 * en ligt in 2035: 6 maart is een dinsdag in de winter (UTC+1), 31 maart een
 * zaterdag in de zomer (UTC+2).
 */
describe("Payconiq zonder payoutId, gekoppeld op rekening, sluitingsuur en dag", () => {
  const tag = randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
  const account = `BE97${tag}`;
  const stickerA = `Sticker A ${tag}`;
  const stickerB = `Sticker B ${tag}`;
  const webshop = `Webshop ${tag}`;
  const payoutId = `PA${tag}KNOWN0000000000`;
  const importIds: string[] = [];

  const OLD = [
    "id;date;time;amount;status;type;description;reference;shop_name;bulk_id",
    // Dag van Payconiq 6 maart (00:00 UTC): 10,00 + 5,00 (00:30 in Brussel is nog 6 maart in UTC) + 2,50.
    `tx${tag}01;06/03/2035;12:00:00;10.00;SUCCEEDED;CREDIT;;;${stickerA};`,
    `tx${tag}02;07/03/2035;00:30:00;5.00;SUCCEEDED;CREDIT;;;${stickerA};`,
    `tx${tag}03;06/03/2035;20:00:00;2.50;SUCCEEDED;CREDIT;;;${stickerB};`,
    // 01:30 in Brussel is 00:30 UTC: al 7 maart.
    `tx${tag}04;07/03/2035;01:30:00;4.00;SUCCEEDED;CREDIT;;;${stickerA};`,
    // De webshop sluit om 10:00 UTC (11:00 in Brussel in de winter).
    `tx${tag}05;06/03/2035;11:30:00;20.00;SUCCEEDED;CREDIT;;;${webshop};`,
    `tx${tag}06;07/03/2035;10:30:00;7.00;SUCCEEDED;CREDIT;;;${webshop};`,
    `tx${tag}07;07/03/2035;11:30:00;8.00;SUCCEEDED;CREDIT;;;${webshop};`,
    `tx${tag}08;08/03/2035;13:00:00;1.50;SUCCEEDED;CREDIT;;;${stickerB};`,
    // De laatste dag van maart, en een uur na middernacht in Brussel: samen op maandag 2 april.
    `tx${tag}09;31/03/2035;15:00:00;6.00;SUCCEEDED;CREDIT;;;${stickerA};`,
    `tx${tag}10;01/04/2035;01:00:00;1.00;SUCCEEDED;CREDIT;;;${stickerA};`,
  ].join("\n");
  // De export met payoutId: deze betaling hoort bij haar eigen uitbetaling, niet bij de berekende van 8 maart.
  const WITH_PAYOUT_ID = [
    "id,date,time,amount,status,type,description,reference,shopName,bulkId,payoutId",
    `tx${tag}11,08/03/2035,12:00:00,3.00,SUCCEEDED,CREDIT,,,${stickerA},,${payoutId}`,
  ].join("\n");

  const HEADER =
    "Rekeningnummer;Rubrieknaam;Naam;Munt;Afschriftnummer;Datum;Omschrijving;Valuta;Bedrag;Saldo;Credit;Debet;Rekening tegenpartij;BIC code tegenpartij;Naam tegenpartij;Adres tegenpartij;gestructureerde mededeling;vrije mededeling";
  const bankLine = (date: string, amount: string, day: string, reference: string) =>
    [
      `"${account}"`,
      '"Zicht"',
      '"KRING"',
      '"EUR"',
      '"2035001"',
      `"${date}"`,
      '"OVERSCHRIJVING"',
      `"${date}"`,
      `"${amount}"`,
      '"0"',
      "",
      "",
      '"BE00 9999 9999 9999"',
      '"BBRUBEBB"',
      '"BANCONTACT COMPANY NV"',
      '""',
      '""',
      `"${day}-${reference}-NONE-PQ-BULKRECON-0000000000000000TEST0000"`,
      "",
    ].join(";");
  const unknown = (n: number) => `PA${tag}ONBEKEND${String(n).padStart(4, "0")}`;

  afterAll(async () => {
    const channels = await prisma.incomeChannel.findMany({ where: { source: "PAYCONIQ", identifier: { in: [stickerA, stickerB, webshop] } }, select: { id: true } });
    const channelIds = channels.map((channel) => channel.id);
    await prisma.incomeBankStatement.deleteMany({ where: { account } });
    await prisma.incomeTransaction.deleteMany({ where: { importId: { in: importIds } } });
    await prisma.incomeImport.deleteMany({ where: { id: { in: importIds } } });
    await prisma.incomeChannelAccount.deleteMany({ where: { channelId: { in: channelIds } } });
    await prisma.incomeChannel.deleteMany({ where: { id: { in: channelIds } } });
  });

  it("vindt elke uitbetaling op het afschrift, ook zonder payoutId", async () => {
    for (const [text, name] of [
      [OLD, "payconiq.csv"],
      [WITH_PAYOUT_ID, "payconiq-payout.csv"],
    ] as const) {
      const outcome = await importIncomeExport(text, name, { dryRun: false, userId: null });
      if (!outcome.ok) throw new Error(outcome.error);
      if (outcome.importId) importIds.push(outcome.importId);
    }
    // Wat Beheer in Instellingen invult: de rekening van elk kanaal, en het sluitingsuur van de webshop.
    const channels = await prisma.incomeChannel.findMany({
      where: { source: "PAYCONIQ", identifier: { in: [stickerA, stickerB, webshop] } },
      select: { id: true, identifier: true },
    });
    expect(channels).toHaveLength(3);
    for (const channel of channels) {
      await prisma.incomeChannelAccount.create({ data: { channelId: channel.id, from: new Date("2000-01-01T00:00:00Z"), bankAccount: account } });
      if (channel.identifier === webshop) await prisma.incomeChannel.update({ where: { id: channel.id }, data: { payoutCutoffMinutes: 600 } });
    }

    const statement = [
      HEADER,
      bankLine("07/03/2035", "17,50", "20350306", unknown(1)),
      bankLine("07/03/2035", "27,00", "20350306", unknown(2)),
      bankLine("08/03/2035", "4,00", "20350307", unknown(3)),
      bankLine("08/03/2035", "8,00", "20350307", unknown(4)),
      bankLine("09/03/2035", "3,00", "20350308", payoutId),
      bankLine("09/03/2035", "1,50", "20350308", unknown(5)),
      bankLine("09/03/2035", "99,99", "20350308", unknown(6)),
      bankLine("02/04/2035", "7,00", "20350331", unknown(7)),
    ].join("\r");
    const outcome = await importBankStatement(statement, `${account}_01-03-2035_tot_30-04-2035.csv`, { dryRun: false, userId: null });
    expect(outcome).toMatchObject({ ok: true, summary: { providerLines: 8, matched: 7 } });

    const lines = (await loadBankLines("2035-03-01", "2035-04-30")).filter((entry) => entry.account === account);
    const byAmount = new Map(lines.map((entry) => [entry.amountCents, entry.payoutKey ?? entry.reason]));
    expect(Object.fromEntries(byAmount)).toEqual({
      1750: `PAYCONIQ|${account} 2035-03-06 00:00 UTC`,
      2700: `PAYCONIQ|${account} 2035-03-06 10:00 UTC`,
      400: `PAYCONIQ|${account} 2035-03-07 00:00 UTC`,
      800: `PAYCONIQ|${account} 2035-03-07 10:00 UTC`,
      300: `PAYCONIQ|${payoutId}`,
      // Zonder de betaling met payoutId: anders was het 4,50.
      150: `PAYCONIQ|${account} 2035-03-08 00:00 UTC`,
      9999: "NOT_FOUND",
      700: `PAYCONIQ|${account} 2035-03-31 00:00 UTC`,
    });
  });

  it("neemt in de afstemming de bankdag van de gekoppelde regel, ook aan de rand van de periode", async () => {
    const overview = await loadBankOverview("2035-03", "2035-03");
    const recon = overview?.accounts.find((entry) => entry.account === account);
    expect(recon).toBeDefined();
    expect(recon!.covered).toBe(true);
    // Verkocht in maart: alles behalve de euro van 1 april.
    expect(recon!.sold.cents).toBe(1000 + 500 + 250 + 400 + 2000 + 700 + 800 + 300 + 150 + 600);
    // 31 maart staat maandag 2 april op de bank, en dat weet de site van de regel: geen schatting.
    expect(recon!.laterOut).toEqual({ cents: 600, count: 1, estimated: 0 });
    expect(recon!.difference).toBe(9999);
    expect(overview!.unmatched.filter((entry) => entry.account === account).map((entry) => entry.amountCents)).toEqual([9999]);
  });
});
