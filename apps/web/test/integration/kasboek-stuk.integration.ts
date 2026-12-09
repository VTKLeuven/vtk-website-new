import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@vtk/db";
import {
  nextPieceNumber,
  raisePieceCounter,
  writeCashBookEntry,
  type CashBookEntryFields,
} from "@/lib/kassas/cashBookEntries";
import { bookYearOf } from "@/lib/bookYear";

/**
 * Het stuknummer (STUK) van het kasboek tegen een echte database: het volgende
 * nummer per boekjaar (augustus tot juli), een verwijderde regel die haar nummer niet
 * teruggeeft, een regel die van jaar verandert, regels die tegelijk opgeslagen
 * worden, en een mislukte regel die geen nummer opgebruikt. Alles is verzonnen
 * en ligt in de boekjaren 2041 tot 2045. Ook het eerste stuknummer uit de
 * instellingen, dat de teller enkel hoger zet, en dat enkel een regel met een
 * upload (een factuur of bewijs) een nummer krijgt (Dopl WEBSITE-101).
 */
describe("stuknummers in het kasboek", () => {
  const tag = `stuk-test-${randomUUID().slice(0, 8)}`;
  const years = [2041, 2042, 2043, 2044, 2045];

  // Standaard een aankoop met een factuur: enkel zo'n regel krijgt een nummer.
  // De key bestaat niet in de opslag, maar het bewaren raakt de opslag niet.
  const upload = { invoiceKey: `bonnetjes/${tag}.pdf`, invoiceName: "bon.pdf", invoiceMime: "application/pdf", invoiceSize: 1 };
  /** Een regel zonder upload: zonder `invoice*`-velden, zoals het formulier ze stuurt. */
  const bare = (day: string, extra: Partial<CashBookEntryFields> = {}): CashBookEntryFields => {
    const date = new Date(`${day}T00:00:00.000Z`);
    return {
      kind: "PURCHASE",
      date,
      bookYear: bookYearOf(date),
      amountCents: 1_000,
      description: tag,
      note: null,
      accountingCodeId: null,
      ...extra,
    };
  };
  const fields = (day: string, extra: Partial<CashBookEntryFields> = {}): CashBookEntryFields =>
    bare(day, { ...upload, ...extra });
  /** Een afhaling of storting: zonder upload. */
  const deposit = (day: string, extra: Partial<CashBookEntryFields> = {}): CashBookEntryFields =>
    bare(day, { kind: "DEPOSIT", ...extra });
  const write = async (id: string | null, data: CashBookEntryFields) => {
    const written = await writeCashBookEntry({ id, data, createdById: null });
    if (!written) throw new Error(`regel ${id} bestaat niet`);
    return written.saved;
  };
  const create = (day: string, extra: Partial<CashBookEntryFields> = {}) => write(null, fields(day, extra));

  async function cleanUp() {
    await prisma.cashBookEntry.deleteMany({ where: { bookYear: { in: years } } });
    await prisma.cashBookPieceCounter.deleteMany({ where: { bookYear: { in: years } } });
  }

  beforeAll(async () => {
    // Een vorige run die halverwege stopte, mag deze niet beïnvloeden.
    await cleanUp();
  });
  afterAll(cleanUp);

  it("geeft per boekjaar het volgende nummer, ook bij een vroegere datum", async () => {
    const first = await create("2041-09-10");
    const second = await create("2041-10-02");
    // Later ingegeven met een vroegere datum: het volgende nummer, niets schuift op.
    const third = await create("2041-08-01");
    expect([first.pieceNumber, second.pieceNumber, third.pieceNumber]).toEqual([1, 2, 3]);
  });

  it("geeft het nummer van een verwijderde regel niet opnieuw uit", async () => {
    const last = await prisma.cashBookEntry.findFirstOrThrow({ where: { bookYear: 2041, pieceNumber: 3 } });
    await prisma.cashBookEntry.delete({ where: { id: last.id } });
    const next = await create("2041-11-15");
    expect(next.pieceNumber).toBe(4);
    expect(await prisma.cashBookEntry.count({ where: { bookYear: 2041, pieceNumber: 3 } })).toBe(0);
  });

  it("houdt het nummer bij een aanpassing in hetzelfde jaar", async () => {
    const entry = await prisma.cashBookEntry.findFirstOrThrow({ where: { bookYear: 2041, pieceNumber: 1 } });
    const saved = await write(entry.id, fields("2042-02-20", { amountCents: 2_500, description: `${tag} aangepast` }));
    // Februari 2042 hoort nog bij het boekjaar 2041.
    expect(saved).toEqual({ id: entry.id, pieceNumber: 1, bookYear: 2041 });
  });

  it("geeft een regel die van jaar verandert het volgende nummer van dat jaar, en het oude komt niet terug", async () => {
    const entry = await prisma.cashBookEntry.findFirstOrThrow({ where: { bookYear: 2041, pieceNumber: 2 } });
    const moved = await write(entry.id, fields("2042-08-20"));
    expect(moved).toEqual({ id: entry.id, pieceNumber: 1, bookYear: 2042 });
    expect(await prisma.cashBookEntry.findUniqueOrThrow({ where: { id: entry.id } })).toMatchObject({
      bookYear: 2042,
      pieceNumber: 1,
    });
    expect((await create("2041-12-01")).pieceNumber).toBe(5);
  });

  it("legt de grens van het boekjaar op 1 augustus: heel juli telt verder in het jaar ervoor", async () => {
    expect((await create("2042-07-14")).pieceNumber).toBe(6);
    expect((await create("2042-07-15")).pieceNumber).toBe(7);
    expect((await create("2042-07-31")).pieceNumber).toBe(8);
    expect((await create("2042-08-01")).pieceNumber).toBe(2);
  });

  it("geeft regels die tegelijk opgeslagen worden elk een eigen nummer", async () => {
    const saved = await Promise.all(Array.from({ length: 6 }, (_, index) => create(`2042-09-${10 + index}`)));
    expect(saved.map((entry) => entry.pieceNumber ?? 0).sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7, 8]);
  });

  it("gebruikt geen nummer op voor een regel die niet bewaard raakt", async () => {
    await expect(create("2042-10-01", { accountingCodeId: `bestaat-niet-${tag}` })).rejects.toThrow();
    expect((await create("2042-10-02")).pieceNumber).toBe(9);
  });

  it("meldt een regel die intussen verwijderd is, in plaats van te falen", async () => {
    const gone = await create("2042-10-03");
    await prisma.cashBookEntry.delete({ where: { id: gone.id } });
    expect(await writeCashBookEntry({ id: gone.id, data: fields("2042-10-04"), createdById: null })).toBeNull();
  });

  it("gebruikt één nieuw nummer wanneer twee aanpassingen dezelfde regel tegelijk van jaar laten veranderen", async () => {
    const entry = await create("2042-10-05");
    const before = await nextPieceNumber(2043);
    const both = await Promise.all([write(entry.id, fields("2043-08-01")), write(entry.id, fields("2043-08-02"))]);
    expect(both[0].pieceNumber).toBe(before);
    expect(both[1].pieceNumber).toBe(before);
    expect(await nextPieceNumber(2043)).toBe(before + 1);
  });

  it("zet de teller met een eerste stuknummer hoger, en nooit lager", async () => {
    const raise = (piece: number) => prisma.$transaction((tx) => raisePieceCounter(tx, 2044, piece));
    // Nog geen teller voor het jaar: het eerste stuknummer maakt er een.
    expect(await nextPieceNumber(2044)).toBe(1);
    expect(await raise(38)).toBe(true);
    expect(await nextPieceNumber(2044)).toBe(38);
    // Hetzelfde nummer nog eens: verandert niets, maar klopt.
    expect(await raise(38)).toBe(true);
    expect((await create("2044-09-01")).pieceNumber).toBe(38);
    // Lager dan of gelijk aan wat al uitgegeven is: er verandert niets, en dat wordt gemeld.
    expect(await raise(10)).toBe(false);
    expect(await raise(38)).toBe(false);
    expect(await raise(39)).toBe(true);
    expect((await create("2044-09-02")).pieceNumber).toBe(39);
    expect(await raise(60)).toBe(true);
    expect((await create("2044-09-03")).pieceNumber).toBe(60);
    // Het eerste stuknummer van 2044 raakt de andere jaren niet.
    expect(await nextPieceNumber(2042)).toBe(12);
  });

  it("geeft een afhaling of storting zonder upload geen nummer, en houdt de teller staan", async () => {
    const first = await create("2045-08-10");
    const plain = await write(null, deposit("2045-08-11"));
    const withdrawal = await write(null, { ...deposit("2045-08-12"), kind: "WITHDRAWAL" });
    const second = await create("2045-08-13");
    expect([first.pieceNumber, plain.pieceNumber, withdrawal.pieceNumber, second.pieceNumber]).toEqual([1, null, null, 2]);
    // Twee regels zonder nummer botsen niet op de unieke index.
    expect(await prisma.cashBookEntry.count({ where: { bookYear: 2045, pieceNumber: null } })).toBe(2);
  });

  it("geeft een storting die een aankoop wordt het volgende nummer, ook met een vroegere datum", async () => {
    const plain = await write(null, deposit("2045-08-01"));
    expect(plain.pieceNumber).toBeNull();
    const bought = await write(plain.id, fields("2045-08-01"));
    expect(bought).toEqual({ id: plain.id, pieceNumber: 3, bookYear: 2045 });
  });

  it("laat een aankoop die een storting wordt, haar nummer en haar upload houden", async () => {
    const bought = await create("2045-09-01");
    expect(bought.pieceNumber).toBe(4);
    // Zonder nieuwe upload: zo stuurt het formulier een aanpassing.
    const saved = await write(bought.id, deposit("2045-09-01"));
    expect(saved.pieceNumber).toBe(4);
    expect(await prisma.cashBookEntry.findUniqueOrThrow({ where: { id: bought.id } })).toMatchObject({
      kind: "DEPOSIT",
      pieceNumber: 4,
      invoiceKey: upload.invoiceKey,
    });
  });

  it("geeft een storting zonder upload die van boekjaar verandert, nog altijd geen nummer", async () => {
    const plain = await write(null, deposit("2045-10-01"));
    const moved = await write(plain.id, deposit("2044-10-01"));
    expect(moved).toEqual({ id: plain.id, pieceNumber: null, bookYear: 2044 });
  });
});
