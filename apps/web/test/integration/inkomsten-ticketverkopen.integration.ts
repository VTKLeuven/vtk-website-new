import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@vtk/db";
import { changeTransactions } from "@/lib/inkomsten/server";
import {
  approveTicketCode,
  approveTicketCodes,
  listTicketCodeReview,
  withdrawTicketCodeApproval,
  type TicketCodeView,
} from "@/lib/inkomsten/ticketCodesServer";

/**
 * Beheer keurt de code van een ticketverkoop goed in /admin/inkomsten/ticketverkopen
 * (Dopl WEBSITE-96), tegen een echte database: goedkeuren, een tweede klik, de
 * post die intussen een andere code koos, een andere code met bestellingen die
 * hun kopie houden (ook wat nog op betaling wacht, maar niet wat gratis of met
 * de hand ging), de betalingen in Transacties die nog te verbeteren zijn,
 * meerdere tegelijk, en terugdraaien. Alles is verzonnen; de verkopen liggen
 * in 2032.
 */
describe("ticketverkopen nakijken", () => {
  const tag = randomUUID().slice(0, 8);
  const ids = {
    user: randomUUID(),
    group: randomUUID(),
    fresh: randomUUID(),
    changed: randomUUID(),
    sold: randomUUID(),
    other: randomUUID(),
    twice: randomUUID(),
    import: randomUUID(),
  };
  const codes: Record<"a" | "b" | "c", { id: string; code: string }> = {
    a: { id: "", code: "" },
    b: { id: "", code: "" },
    c: { id: "", code: "" },
  };
  const orderIds: string[] = [];
  /** De betalingen in Transacties van de bestellingen bij Mollie (ook die te laat betaald werd). */
  const transactionIds: string[] = [];

  const event = (id: string, title: string, codeId: string, createdAt: Date, approvedId: string | null = null) =>
    prisma.ticketEvent.create({
      data: {
        id,
        ownerGroupId: ids.group,
        slug: `w96-${title}-${id}`,
        titleNl: `W96 ${title}`,
        status: "PUBLISHED",
        startsAt: new Date("2032-03-20T19:00:00.000Z"),
        endsAt: new Date("2032-03-21T01:00:00.000Z"),
        createdById: ids.user,
        createdAt,
        accountingCodeId: codeId,
        accountingCodeApprovedId: approvedId,
      },
    });

  /**
   * Een bestelling op de verkochte verkoop. `provider` is de betaling erbij:
   * `mollie` geslaagd (online), `free` (gratis), `manual` (met de hand), of
   * geen betaling (wacht nog op een keuze). `EXPIRED` met `mollie` is wie te
   * laat betaalde: de betaling slaagde en staat apart om terug te betalen,
   * de bestelling bleef verlopen (`recordPaymentNeedingRefund`).
   */
  const order = async (
    status: "PAID" | "PENDING_PAYMENT" | "EXPIRED",
    code: { code: string },
    provider: "mollie" | "free" | "manual" | null,
  ) => {
    const id = randomUUID();
    orderIds.push(id);
    const now = new Date();
    const totalCents = provider === "free" ? 0 : 1000;
    await prisma.ticketOrder.create({
      data: {
        id,
        eventId: ids.sold,
        reference: `W96-${id.slice(0, 12)}`,
        accessTokenHash: `w96-${id}`,
        accessExpiresAt: new Date(now.getTime() + 86_400_000),
        buyerName: "Koper",
        buyerEmail: `${id}@example.test`,
        status,
        subtotalCents: totalCents,
        totalCents,
        reservationExpiresAt: new Date(now.getTime() + 30 * 60_000),
        paidAt: status === "PAID" ? now : null,
        accountingCode: code.code,
        accountingCodeName: "W96",
      },
    });
    if (!provider) return;
    const payment = await prisma.ticketPayment.create({
      data: {
        orderId: id,
        provider,
        providerPaymentId: `w96_${id}`,
        idempotencyKey: `${id}:1`,
        status: status === "PENDING_PAYMENT" ? "CREATED" : "SUCCEEDED",
        succeededAt: status === "PENDING_PAYMENT" ? null : now,
        setAside: status === "EXPIRED" ? "NEEDS_REFUND" : null,
        amountCents: totalCents,
      },
    });
    if (provider !== "mollie") return;
    // Opgeladen in Transacties, en gekoppeld zoals de regel WEBSITE het doet.
    const transaction = await prisma.incomeTransaction.create({
      data: {
        source: "MOLLIE",
        kind: "PAYMENT",
        externalKey: `w96-${id}`,
        providerId: payment.providerPaymentId,
        occurredAt: new Date("2032-03-01T10:00:00.000Z"),
        periodMonth: new Date("2032-03-01T00:00:00.000Z"),
        amountCents: totalCents,
        importId: ids.import,
        accountingCode: code.code,
        accountingCodeName: "W96",
        rule: "WEBSITE",
        ticketPaymentId: payment.id,
      },
    });
    transactionIds.push(transaction.id);
  };

  /** De rij van een verkoop, over alle pagina's: een oude staat niet per se op de eerste. */
  const findRow = async (view: TicketCodeView, id: string) => {
    const list = await listTicketCodeReview(view, 1);
    let row = list.rows.find((candidate) => candidate.id === id);
    for (let page = 2; !row && page <= list.pages; page += 1) {
      row = (await listTicketCodeReview(view, page)).rows.find((candidate) => candidate.id === id);
    }
    return row;
  };

  beforeAll(async () => {
    const digits = String(10000 + (parseInt(tag.slice(0, 5), 16) % 89999));
    for (const [key, prefix] of [["a", "7"], ["b", "8"], ["c", "9"]] as const) {
      const created = await prisma.accountingCode.create({ data: { code: `${prefix}${digits}`, name: `W96 ${key}` } });
      codes[key] = { id: created.id, code: created.code };
    }
    await prisma.user.create({ data: { id: ids.user, name: "W96 Beheer", email: `${ids.user}@example.test`, active: true } });
    await prisma.group.create({
      data: { id: ids.group, code: `w96-${ids.group}`, slug: `w96-${ids.group}`, nameNl: "W96", nameEn: "W96" },
    });
    // Een nieuwe verkoop, en een oude die de post veranderde na de goedkeuring.
    await event(ids.fresh, "nieuw", codes.a.id, new Date());
    await event(ids.changed, "gewijzigd", codes.b.id, new Date("2020-01-01T00:00:00.000Z"), codes.a.id);
    await event(ids.sold, "verkocht", codes.a.id, new Date("2021-01-01T00:00:00.000Z"));
    await event(ids.other, "ander", codes.a.id, new Date("2021-01-02T00:00:00.000Z"));
    await event(ids.twice, "dubbel", codes.a.id, new Date("2021-01-03T00:00:00.000Z"));
    await prisma.incomeImport.create({
      data: {
        id: ids.import,
        source: "MOLLIE",
        fileName: "w96.csv",
        format: "w96-test",
        rowCount: 3,
        createdCount: 3,
        duplicateCount: 0,
        skippedCount: 0,
      },
    });
    await order("PAID", codes.a, "mollie");
    await order("PAID", codes.a, "mollie");
    await order("PENDING_PAYMENT", codes.a, null);
    await order("EXPIRED", codes.a, "mollie");
    // Geen van deze ging langs een provider: ze tellen nergens mee.
    await order("PAID", codes.a, "free");
    await order("PAID", codes.a, "manual");
    await order("PENDING_PAYMENT", codes.a, "free");
  });

  afterAll(async () => {
    const events = Object.values(ids).filter((id) => id !== ids.user && id !== ids.group && id !== ids.import);
    await prisma.incomeImport.deleteMany({ where: { id: ids.import } });
    await prisma.ticketPayment.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.ticketOrder.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.ticketAuditLog.deleteMany({ where: { eventId: { in: events } } });
    await prisma.ticketEvent.deleteMany({ where: { id: { in: events } } });
    await prisma.group.deleteMany({ where: { id: ids.group } });
    await prisma.user.deleteMany({ where: { id: ids.user } });
    await prisma.accountingCode.deleteMany({ where: { id: { in: Object.values(codes).map((code) => code.id) } } });
    await prisma.$disconnect();
  });

  it("zet een code die na de goedkeuring veranderde boven een nieuwere verkoop", async () => {
    const { rows } = await listTicketCodeReview("open", 1);
    const changed = rows.findIndex((row) => row.id === ids.changed);
    const fresh = rows.findIndex((row) => row.id === ids.fresh);
    expect(changed).toBeGreaterThanOrEqual(0);
    expect(fresh).toBeGreaterThan(changed);
    expect(rows[changed]).toMatchObject({ state: "changed", approvedCode: { code: codes.a.code } });
  });

  it("telt enkel wat online betaald is, en wat nog op betaling wacht apart", async () => {
    // Wel wie te laat betaalde; niet de gratis bestellingen en niet het ticket met de hand.
    expect(await findRow("open", ids.sold)).toMatchObject({ pending: 1, orders: { total: 3 }, toCorrect: [] });
  });

  it("keurt goed, en een tweede klik verandert niets", async () => {
    const first = await approveTicketCode({ eventId: ids.fresh, expectedCodeId: codes.a.id, codeId: codes.a.id, userId: ids.user });
    expect(first).toMatchObject({ ok: true, already: false, replaced: null });
    const stamped = await prisma.ticketEvent.findUniqueOrThrow({
      where: { id: ids.fresh },
      select: { accountingCodeApprovedId: true, accountingCodeApprovedAt: true, accountingCodeApprovedById: true },
    });
    expect(stamped).toMatchObject({ accountingCodeApprovedId: codes.a.id, accountingCodeApprovedById: ids.user });

    const second = await approveTicketCode({ eventId: ids.fresh, expectedCodeId: codes.a.id, codeId: codes.a.id, userId: ids.user });
    expect(second).toMatchObject({ ok: true, already: true });
    const after = await prisma.ticketEvent.findUniqueOrThrow({ where: { id: ids.fresh }, select: { accountingCodeApprovedAt: true } });
    expect(after.accountingCodeApprovedAt).toEqual(stamped.accountingCodeApprovedAt);
    expect(await prisma.ticketAuditLog.count({ where: { eventId: ids.fresh, action: "ACCOUNTING_CODE_APPROVED" } })).toBe(1);
  });

  it("verandert niets wanneer de post intussen een andere code koos", async () => {
    // De pagina toonde A; de post zette B.
    const outcome = await approveTicketCode({ eventId: ids.changed, expectedCodeId: codes.a.id, codeId: codes.c.id, userId: ids.user });
    expect(outcome).toEqual({ ok: false, error: "CODE_CHANGED" });
    expect(
      await prisma.ticketEvent.findUniqueOrThrow({ where: { id: ids.changed }, select: { accountingCodeId: true, accountingCodeApprovedId: true } }),
    ).toEqual({ accountingCodeId: codes.b.id, accountingCodeApprovedId: codes.a.id });
  });

  it("een andere code geldt vanaf nu; betaalde en wachtende bestellingen houden de oude", async () => {
    const outcome = await approveTicketCode({ eventId: ids.sold, expectedCodeId: codes.a.id, codeId: codes.c.id, userId: ids.user });
    expect(outcome).toMatchObject({ ok: true, already: false, replaced: { code: codes.a.code }, otherOrders: 4 });
    expect(
      await prisma.ticketEvent.findUniqueOrThrow({ where: { id: ids.sold }, select: { accountingCodeId: true, accountingCodeApprovedId: true } }),
    ).toEqual({ accountingCodeId: codes.c.id, accountingCodeApprovedId: codes.c.id });
    const orders = await prisma.ticketOrder.findMany({ where: { id: { in: orderIds } }, select: { accountingCode: true } });
    expect(orders.every((row) => row.accountingCode === codes.a.code)).toBe(true);
  });

  it("wat in Transacties nog onder de oude code staat, valt weg zodra Beheer het verbetert", async () => {
    expect((await findRow("approved", ids.sold))?.toCorrect).toEqual([{ code: codes.a.code, name: "W96", count: 3 }]);
    // Beheer verbetert de eerste in Transacties; dat maakt de koppeling los.
    expect(await changeTransactions({ ids: [transactionIds[0]] }, { accountingCodeId: codes.c.id }, ids.user)).toMatchObject({
      ok: true,
      count: 1,
      unlinked: 1,
    });
    expect((await findRow("approved", ids.sold))?.toCorrect).toEqual([{ code: codes.a.code, name: "W96", count: 2 }]);
    await changeTransactions({ ids: transactionIds.slice(1) }, { accountingCodeId: codes.c.id }, ids.user);
    const row = await findRow("approved", ids.sold);
    expect(row?.toCorrect).toEqual([]);
    // De bestellingen zelf houden hun code: dat blijft ter info staan.
    expect(row?.orders).toMatchObject({ total: 3, otherCount: 3 });
  });

  it("twee klikken tegelijk keuren één keer goed", async () => {
    const both = await Promise.all(
      [0, 1].map(() => approveTicketCode({ eventId: ids.twice, expectedCodeId: codes.a.id, codeId: codes.a.id, userId: ids.user })),
    );
    expect(both.map((outcome) => outcome.ok && outcome.already).sort()).toEqual([false, true]);
    expect(await prisma.ticketAuditLog.count({ where: { eventId: ids.twice, action: "ACCOUNTING_CODE_APPROVED" } })).toBe(1);
  });

  it("meerdere tegelijk: telt al goedgekeurd en gewijzigd apart", async () => {
    const outcome = await approveTicketCodes(
      [
        { eventId: ids.other, codeId: codes.a.id },
        { eventId: ids.fresh, codeId: codes.a.id },
        { eventId: ids.changed, codeId: codes.a.id },
      ],
      ids.user,
    );
    expect(outcome.approved.map((row) => row.id)).toEqual([ids.other]);
    expect(outcome).toMatchObject({ already: 1, changed: 1 });
  });

  it("terugdraaien zet de verkoop weer bij Na te kijken en laat de code staan; een tweede klik doet niets", async () => {
    expect(await withdrawTicketCodeApproval(ids.other, ids.user)).toMatchObject({ ok: true, already: false });
    expect(
      await prisma.ticketEvent.findUniqueOrThrow({ where: { id: ids.other }, select: { accountingCodeId: true, accountingCodeApprovedId: true } }),
    ).toEqual({ accountingCodeId: codes.a.id, accountingCodeApprovedId: null });
    expect(await withdrawTicketCodeApproval(ids.other, ids.user)).toMatchObject({ ok: true, already: true });
    expect(await prisma.ticketAuditLog.count({ where: { eventId: ids.other, action: "ACCOUNTING_CODE_APPROVAL_WITHDRAWN" } })).toBe(1);
  });
});
