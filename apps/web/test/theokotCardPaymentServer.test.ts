import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Het verloop van een kaartbetaling aan de balie, met SumUp en de database
 * nagebootst: wat er op de SumUp komt, wanneer niet, en dat de uitkomst enkel
 * uit de Transactions-API komt.
 */

const mocks = vi.hoisted(() => {
  class FakeSumUpError extends Error {
    constructor(
      readonly status: number,
      readonly code: string | null,
      message: string,
    ) {
      super(message);
    }
  }
  return {
    FakeSumUpError,
    orderFindUnique: vi.fn(),
    paymentCreate: vi.fn(),
    paymentUpdate: vi.fn(),
    paymentUpdateMany: vi.fn(),
    paymentFindUnique: vi.fn(),
    paymentFindUniqueOrThrow: vi.fn(),
    getSumUpConfig: vi.fn(),
    createReaderCheckout: vi.fn(),
    getTransactionByClientId: vi.fn(),
    terminateReaderCheckout: vi.fn(),
    currentCounterDevice: vi.fn(),
  };
});

vi.mock("@vtk/db", () => ({
  prisma: {
    theokotOrder: { findUnique: mocks.orderFindUnique },
    theokotCardPayment: {
      create: mocks.paymentCreate,
      update: mocks.paymentUpdate,
      updateMany: mocks.paymentUpdateMany,
      findUnique: mocks.paymentFindUnique,
      findUniqueOrThrow: mocks.paymentFindUniqueOrThrow,
    },
  },
}));
vi.mock("@vtk/payments", () => ({
  publicWebhookUrl: (base: string, path: string) => new URL(path, base).toString(),
}));
vi.mock("@/lib/ticketing/config", () => ({ ticketingBaseUrl: () => "https://vtk.be" }));
vi.mock("@/lib/theokot-pickup", () => ({
  mostExpensiveSandwichCents: (lines: Array<{ unitPriceCents: number }>) =>
    lines.reduce((highest, line) => Math.max(highest, line.unitPriceCents), 0),
}));
vi.mock("@/lib/sumup/config", () => ({ getSumUpConfig: mocks.getSumUpConfig }));
vi.mock("@/lib/sumup/client", () => ({
  SumUpError: mocks.FakeSumUpError,
  createReaderCheckout: mocks.createReaderCheckout,
  getTransactionByClientId: mocks.getTransactionByClientId,
  terminateReaderCheckout: mocks.terminateReaderCheckout,
}));
vi.mock("@/lib/theokotCounter-server", () => ({ currentCounterDevice: mocks.currentCounterDevice }));

import {
  refreshCardPayment,
  refreshCardPaymentByClientId,
  startCardPayment,
  startDirectCardPayment,
} from "@/lib/theokotCardPayment-server";

const CONFIG = { merchantCode: "MTEST123", apiKey: "sup_sk_test", affiliate: { appId: "be.vtk.balie", key: "aff" } };
const shifterPc = { kind: "device" as const, deviceId: "pc1", label: "Pc in de Theokot" };

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: "order1",
    status: "RESERVED",
    totalCents: 520,
    grocomeetId: null,
    session: { date: new Date("2026-11-29T23:00:00Z") },
    lines: [{ unitPriceCents: 260 }, { unitPriceCents: 260 }],
    voucherRedemption: null,
    cardPayments: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSumUpConfig.mockResolvedValue(CONFIG);
  mocks.currentCounterDevice.mockResolvedValue({
    id: "pc1",
    label: "Pc in de Theokot",
    sumupReaderId: "rdr_1",
    sumupReaderName: "SumUp Theokot",
  });
  mocks.orderFindUnique.mockResolvedValue(order());
  mocks.paymentCreate.mockResolvedValue({ id: "pay1" });
  mocks.createReaderCheckout.mockResolvedValue({ clientTransactionId: "ctx-1" });
});

describe("startCardPayment", () => {
  it("zet het bedrag van de bestelling op de SumUp van deze balie-pc", async () => {
    const result = await startCardPayment({ orderId: "order1", expectedCents: 520, actor: shifterPc });

    expect(result).toEqual({
      ok: true,
      payment: { paymentId: "pay1", status: "PENDING", amountCents: 520, extraCents: 0, note: null, message: null },
    });
    expect(mocks.paymentCreate).toHaveBeenCalledWith({
      data: {
        orderId: "order1",
        deviceId: "pc1",
        readerId: "rdr_1",
        amountCents: 520,
        extraCents: 0,
        note: null,
        startedById: null,
      },
      select: { id: true },
    });
    expect(mocks.createReaderCheckout).toHaveBeenCalledWith(CONFIG, "rdr_1", {
      amountCents: 520,
      description: "Theokot afhaalbalie 30/11",
      returnUrl: "https://vtk.be/api/sumup/solo",
      affiliate: { appId: "be.vtk.balie", key: "aff", foreignTransactionId: "pay1" },
    });
    expect(mocks.paymentUpdate).toHaveBeenCalledWith({ where: { id: "pay1" }, data: { clientTransactionId: "ctx-1" } });
  });

  it("telt een bijbestelling erbij, met de notitie enkel bij ons", async () => {
    const result = await startCardPayment({
      orderId: "order1",
      expectedCents: 520,
      extraCents: 150,
      note: "  cola  ",
      actor: shifterPc,
    });

    expect(result.ok).toBe(true);
    expect(mocks.paymentCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ amountCents: 670, extraCents: 150, note: "cola" }) }),
    );
    // Naar SumUp gaat het totaal, niet wat de shifter intikte.
    expect(mocks.createReaderCheckout).toHaveBeenCalledWith(
      CONFIG,
      "rdr_1",
      expect.objectContaining({ amountCents: 670, description: "Theokot afhaalbalie 30/11" }),
    );
  });

  it("zet geen bedrag boven het maximum op de SumUp", async () => {
    const result = await startCardPayment({ orderId: "order1", expectedCents: 520, extraCents: 99_00, actor: shifterPc });

    expect(result.ok).toBe(false);
    expect(mocks.createReaderCheckout).not.toHaveBeenCalled();
  });

  it("weigert een negatieve of gebroken bijbestelling", async () => {
    for (const extraCents of [-50, 1.5]) {
      const result = await startCardPayment({ orderId: "order1", expectedCents: 520, extraCents, actor: shifterPc });
      expect(result.ok).toBe(false);
    }
    expect(mocks.paymentCreate).not.toHaveBeenCalled();
  });

  it("rekent het broodje van de bonnetjes niet nog eens aan", async () => {
    mocks.orderFindUnique.mockResolvedValue(order({ voucherRedemption: { id: "v1" } }));

    const result = await startCardPayment({ orderId: "order1", expectedCents: 260, actor: shifterPc });

    expect(result.ok).toBe(true);
    expect(mocks.createReaderCheckout).toHaveBeenCalledWith(CONFIG, "rdr_1", expect.objectContaining({ amountCents: 260 }));
  });

  it("zet niets op de SumUp wanneer het bedrag afwijkt van wat de balie zei", async () => {
    const result = await startCardPayment({ orderId: "order1", expectedCents: 500, actor: shifterPc });

    expect(result.ok).toBe(false);
    expect(mocks.paymentCreate).not.toHaveBeenCalled();
    expect(mocks.createReaderCheckout).not.toHaveBeenCalled();
  });

  it("laat een bestelling geen twee keer betalen", async () => {
    mocks.orderFindUnique.mockResolvedValue(
      order({ cardPayments: [{ id: "old", status: "SUCCESSFUL", amountCents: 520, createdAt: new Date() }] }),
    );

    const result = await startCardPayment({ orderId: "order1", expectedCents: 520, actor: shifterPc });

    expect(result.ok).toBe(false);
    expect(mocks.createReaderCheckout).not.toHaveBeenCalled();
  });

  it("neemt een betaling die nog op de SumUp staat weer op in plaats van een tweede te starten", async () => {
    mocks.orderFindUnique.mockResolvedValue(
      order({ cardPayments: [{ id: "running", status: "PENDING", amountCents: 520, createdAt: new Date() }] }),
    );
    mocks.paymentFindUniqueOrThrow.mockResolvedValue({
      id: "running",
      status: "PENDING",
      amountCents: 520,
      extraCents: 0,
      note: null,
      failureReason: null,
      clientTransactionId: "ctx-running",
      createdAt: new Date(),
    });
    mocks.getTransactionByClientId.mockResolvedValue(null);

    const result = await startCardPayment({ orderId: "order1", expectedCents: 520, actor: shifterPc });

    expect(result).toEqual({
      ok: true,
      payment: { paymentId: "running", status: "PENDING", amountCents: 520, extraCents: 0, note: null, message: null },
    });
    expect(mocks.createReaderCheckout).not.toHaveBeenCalled();
  });

  it("betaalt niet aan de balie wat bij de grocomeet afgerekend wordt", async () => {
    mocks.orderFindUnique.mockResolvedValue(order({ grocomeetId: "gm1" }));

    const result = await startCardPayment({ orderId: "order1", expectedCents: 520, actor: shifterPc });

    expect(result.ok).toBe(false);
    expect(mocks.createReaderCheckout).not.toHaveBeenCalled();
  });

  it("toont geen kaartbetaling op een pc zonder SumUp", async () => {
    mocks.currentCounterDevice.mockResolvedValue({ id: "pc1", label: "x", sumupReaderId: null, sumupReaderName: null });

    const result = await startCardPayment({ orderId: "order1", expectedCents: 520, actor: shifterPc });

    expect(result).toEqual({ ok: false, error: "Deze pc heeft geen SumUp gekoppeld." });
  });

  it("zet de betaling op mislukt met een zin voor de shifter wanneer SumUp weigert", async () => {
    mocks.createReaderCheckout.mockRejectedValue(new mocks.FakeSumUpError(422, "READER_OFFLINE", "The device is offline."));

    const result = await startCardPayment({ orderId: "order1", expectedCents: 520, actor: shifterPc });

    expect(result).toEqual({ ok: false, error: "De SumUp is offline. Staat hij aan, en zit hij op de wifi?" });
    expect(mocks.paymentUpdate).toHaveBeenCalledWith({
      where: { id: "pay1" },
      data: expect.objectContaining({ status: "FAILED" }),
    });
  });

  it("zet op naam van wie ingelogd is, wanneer er iemand is", async () => {
    await startCardPayment({
      orderId: "order1",
      expectedCents: 520,
      actor: { kind: "user", userId: "u1", name: "Theokotter", manage: true },
    });

    expect(mocks.paymentCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ startedById: "u1" }) }),
    );
  });
});

describe("startDirectCardPayment", () => {
  it("zet een los bedrag op de SumUp, zonder bestelling", async () => {
    const result = await startDirectCardPayment({ amountCents: 150, note: "cola", actor: shifterPc });

    expect(result.ok).toBe(true);
    expect(mocks.orderFindUnique).not.toHaveBeenCalled();
    expect(mocks.paymentCreate).toHaveBeenCalledWith({
      data: {
        orderId: null,
        deviceId: "pc1",
        readerId: "rdr_1",
        amountCents: 150,
        extraCents: 150,
        note: "cola",
        startedById: null,
      },
      select: { id: true },
    });
    expect(mocks.createReaderCheckout).toHaveBeenCalledWith(
      CONFIG,
      "rdr_1",
      expect.objectContaining({ amountCents: 150, affiliate: expect.objectContaining({ foreignTransactionId: "pay1" }) }),
    );
  });

  it("weigert nul, een gebroken bedrag en meer dan het maximum", async () => {
    for (const amountCents of [0, -100, 1.5, 100_01]) {
      const result = await startDirectCardPayment({ amountCents, actor: shifterPc });
      expect(result.ok).toBe(false);
    }
    expect(mocks.createReaderCheckout).not.toHaveBeenCalled();
  });

  it("werkt enkel op een balie-pc met een SumUp", async () => {
    mocks.currentCounterDevice.mockResolvedValue(null);

    const result = await startDirectCardPayment({ amountCents: 150, actor: shifterPc });

    expect(result).toEqual({ ok: false, error: "Deze pc heeft geen SumUp gekoppeld." });
  });
});

describe("refreshCardPayment", () => {
  const pending = {
    id: "pay1",
    status: "PENDING",
    amountCents: 520,
    extraCents: 0,
    note: null,
    failureReason: null,
    clientTransactionId: "ctx-1",
    createdAt: new Date(),
  };

  it("neemt de uitkomst over van de Transactions-API", async () => {
    mocks.paymentFindUniqueOrThrow
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce({ id: "pay1", status: "SUCCESSFUL", amountCents: 520, extraCents: 0, note: null, failureReason: null });
    mocks.getTransactionByClientId.mockResolvedValue({
      id: "tx",
      transactionCode: "TEENSK4W2K",
      status: "SUCCESSFUL",
      amount: 5.2,
      currency: "EUR",
    });

    const view = await refreshCardPayment("pay1");

    expect(view.status).toBe("SUCCESSFUL");
    expect(mocks.paymentUpdateMany).toHaveBeenCalledWith({
      where: { id: "pay1", status: "PENDING" },
      data: expect.objectContaining({ status: "SUCCESSFUL", transactionCode: "TEENSK4W2K" }),
    });
  });

  it("vraagt niets meer op voor een betaling die al afgelopen is", async () => {
    mocks.paymentFindUniqueOrThrow.mockResolvedValue({ ...pending, status: "SUCCESSFUL" });

    await refreshCardPayment("pay1");

    expect(mocks.getTransactionByClientId).not.toHaveBeenCalled();
  });

  it("geeft een betaling op die SumUp na drie minuten nog niet kent", async () => {
    mocks.paymentFindUniqueOrThrow
      .mockResolvedValueOnce({ ...pending, createdAt: new Date(Date.now() - 4 * 60_000) })
      .mockResolvedValueOnce({ id: "pay1", status: "FAILED", amountCents: 520, extraCents: 0, note: null, failureReason: "x" });
    mocks.getTransactionByClientId.mockResolvedValue(null);

    await refreshCardPayment("pay1");

    expect(mocks.paymentUpdateMany).toHaveBeenCalledWith({
      where: { id: "pay1", status: "PENDING" },
      data: expect.objectContaining({ status: "FAILED" }),
    });
  });

  it("laat een betaling lopen wanneer SumUp even niet antwoordt", async () => {
    mocks.paymentFindUniqueOrThrow.mockResolvedValue(pending);
    mocks.getTransactionByClientId.mockRejectedValue(new Error("timeout"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const view = await refreshCardPayment("pay1");

    expect(view.status).toBe("PENDING");
    expect(mocks.paymentUpdateMany).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("refreshCardPaymentByClientId (webhook)", () => {
  it("doet niets met een id die niet van ons is", async () => {
    mocks.paymentFindUnique.mockResolvedValue(null);

    await refreshCardPaymentByClientId("verzonnen");

    expect(mocks.getTransactionByClientId).not.toHaveBeenCalled();
    expect(mocks.paymentUpdateMany).not.toHaveBeenCalled();
  });
});
