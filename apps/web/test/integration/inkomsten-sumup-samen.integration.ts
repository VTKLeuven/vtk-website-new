import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@vtk/db";
import { SAVE_IDLE } from "@/lib/saveState";

// De action van Instellingen, zonder Next en zonder ingelogde gebruiker.
vi.mock("@/lib/session", () => ({
  requirePermission: vi.fn(async () => ({ user: { id: "" } })),
  requireSession: vi.fn(async () => ({ user: { id: "" } })),
  getCurrentSession: vi.fn(async () => null),
  getActualSession: vi.fn(async () => null),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(async () => undefined) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const { importIncomeExport, loadIncomeOverview } = await import("@/lib/inkomsten/server");
const { importBankStatement, loadBankLines } = await import("@/lib/inkomsten/bankServer");
const { saveIncomeChannelAction } = await import("@/app/actions/inkomsten");
const { CHANNEL_FROM_START } = await import("@/lib/inkomsten/overview");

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
    await prisma.incomeChannelAccount.deleteMany({ where: { channel: { source: "SUMUP", identifier: { in: [kassa, pc] } } } });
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
    // Beide accounts storten op dezelfde rekening, zoals Instellingen vraagt.
    for (const channel of [kassaChannel, pcChannel]) {
      await prisma.incomeChannelAccount.create({
        data: { channelId: channel.id, from: new Date(`${CHANNEL_FROM_START}T00:00:00Z`), bankAccount: account },
      });
    }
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

  it("toont op het overzicht elke uitbetaling op de bank, en de aansluiting klopt", async () => {
    const data = await loadIncomeOverview("2035-03", "2035-03");
    const payouts = data.payouts.filter((payout) => payout.reference === `${kassa} 2035-03-07` || payout.reference === `${pc} 2035-03-07`);
    expect(payouts.map((payout) => [payout.reference, payout.state, payout.bank?.amountCents, payout.bank?.together])).toEqual(
      expect.arrayContaining([
        [`${kassa} 2035-03-07`, "bank", 3960, { references: [`${pc} 2035-03-07`], lineCents: 5445 }],
        [`${pc} 2035-03-07`, "bank", 1485, { references: [`${kassa} 2035-03-07`], lineCents: 5445 }],
      ]),
    );
    expect(payouts).toHaveLength(2);
    // Het deel van de pc telt op de rekening mee, dus geen verschil met het afschrift.
    const recon = data.bank?.accounts.find((entry) => entry.account === account);
    expect(recon).toMatchObject({ covered: true, bank: 5445, bankCount: 1, difference: 0 });
    expect(data.bank?.unmatched.filter((entry) => entry.account === account) ?? []).toEqual([]);
  });
});

/**
 * "Samen uitbetaald met" opslaan (saveIncomeChannelAction): elke groep blijft
 * één kanaal met de andere eraan. Ook twee opslagen tegelijk maken geen lus.
 */
describe("SumUp: samen uitbetaald met opslaan", () => {
  const tag = randomUUID().replace(/-/g, "").slice(0, 10).toLowerCase();
  const identifiers = ["a", "b", "c"].map((name) => `${name}-${tag}@voorbeeld.invalid`);
  const ids: Record<"a" | "b" | "c" | "payconiq", string> = { a: "", b: "", c: "", payconiq: "" };

  const save = (id: string, payoutWithId: string) => {
    const form = new FormData();
    form.set("id", id);
    form.set("payoutWithId", payoutWithId);
    return saveIncomeChannelAction(SAVE_IDLE, form);
  };
  const links = async () =>
    Object.fromEntries(
      (await prisma.incomeChannel.findMany({ where: { id: { in: Object.values(ids) } }, select: { id: true, payoutWithId: true } })).map(
        (channel) => [Object.entries(ids).find(([, id]) => id === channel.id)![0], channel.payoutWithId],
      ),
    );
  const invalid = { status: "error", code: "PAYOUT_WITH_INVALID" };

  beforeEach(async () => {
    if (!ids.a) {
      const [a, b, c] = await Promise.all(identifiers.map((identifier) => prisma.incomeChannel.create({ data: { source: "SUMUP", identifier } })));
      const payconiq = await prisma.incomeChannel.create({ data: { source: "PAYCONIQ", identifier: `payconiq-${tag}` } });
      Object.assign(ids, { a: a.id, b: b.id, c: c.id, payconiq: payconiq.id });
    }
    await prisma.incomeChannel.updateMany({ where: { id: { in: Object.values(ids) } }, data: { payoutWithId: null } });
  });

  afterAll(async () => {
    await prisma.incomeChannel.updateMany({ where: { id: { in: Object.values(ids) } }, data: { payoutWithId: null } });
    await prisma.incomeChannel.deleteMany({ where: { id: { in: Object.values(ids) } } });
  });

  it("koppelt aan een kanaal dat zelf nergens naar wijst, en koppelt terug los", async () => {
    expect(await save(ids.b, ids.a)).toMatchObject({ status: "success" });
    expect(await save(ids.c, ids.a)).toMatchObject({ status: "success" });
    expect(await links()).toMatchObject({ a: null, b: ids.a, c: ids.a });
    expect(await save(ids.b, "")).toMatchObject({ status: "success" });
    expect(await links()).toMatchObject({ a: null, b: null, c: ids.a });
  });

  it("weigert een keten, een kanaal met andere eraan, zichzelf en een ander soort kanaal", async () => {
    expect(await save(ids.b, ids.a)).toMatchObject({ status: "success" });
    // c naar b: b wijst al naar a.
    expect(await save(ids.c, ids.b)).toMatchObject(invalid);
    // a naar c: b wijst al naar a.
    expect(await save(ids.a, ids.c)).toMatchObject(invalid);
    expect(await save(ids.c, ids.c)).toMatchObject(invalid);
    expect(await save(ids.c, ids.payconiq)).toMatchObject(invalid);
    expect(await save(ids.c, "bestaat-niet")).toMatchObject(invalid);
    expect(await links()).toMatchObject({ a: null, b: ids.a, c: null });
  });

  it("koppelt een lus die er toch kwam, terug los", async () => {
    await prisma.incomeChannel.update({ where: { id: ids.a }, data: { payoutWithId: ids.b } });
    await prisma.incomeChannel.update({ where: { id: ids.b }, data: { payoutWithId: ids.a } });
    expect(await save(ids.a, "")).toMatchObject({ status: "success" });
    expect(await links()).toMatchObject({ a: null, b: ids.a });
  });

  it("laat van twee opslagen tegelijk die elk naar het andere wijzen er één slagen", async () => {
    for (let round = 0; round < 5; round++) {
      await prisma.incomeChannel.updateMany({ where: { id: { in: [ids.a, ids.b, ids.c] } }, data: { payoutWithId: null } });
      const results = await Promise.all([save(ids.a, ids.b), save(ids.b, ids.a)]);
      expect(results.filter((result) => result.status === "success")).toHaveLength(1);
      expect(results.filter((result) => result.status === "error")).toEqual([expect.objectContaining(invalid)]);
      const now = await links();
      expect([now.a, now.b].filter(Boolean)).toHaveLength(1);
    }
    // En een keten via een derde kanaal: a naar b en b naar c tegelijk.
    for (let round = 0; round < 5; round++) {
      await prisma.incomeChannel.updateMany({ where: { id: { in: [ids.a, ids.b, ids.c] } }, data: { payoutWithId: null } });
      const results = await Promise.all([save(ids.a, ids.b), save(ids.b, ids.c)]);
      expect(results.filter((result) => result.status === "success")).toHaveLength(1);
      const now = await links();
      expect(now.a && now.b).toBeFalsy();
    }
  });
});
