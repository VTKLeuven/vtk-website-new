import { describe, expect, it } from "vitest";

import {
  cardPaymentDescription,
  cardPaymentErrorMessage,
  cardPaymentOutcome,
  isSumUpSecretKey,
  normalizeCardNote,
  normalizeMerchantCode,
  parseEuroCents,
  normalizePairingCode,
  orderAmountDueCents,
  secretHint,
  soloWebhookTransactionId,
} from "@/lib/theokotCardPayment";
import { parseSumUpError } from "@/lib/sumup/client";

describe("orderAmountDueCents", () => {
  it("zet de bestelwaarde op de Solo", () => {
    expect(orderAmountDueCents({ totalCents: 520, voucherCoversCents: 280, voucherRedeemed: false })).toBe(520);
  });

  it("trekt het broodje af dat bonnetjes al betaalden, zoals de balie toont", () => {
    expect(orderAmountDueCents({ totalCents: 520, voucherCoversCents: 280, voucherRedeemed: true })).toBe(240);
    expect(orderAmountDueCents({ totalCents: 260, voucherCoversCents: 260, voucherRedeemed: true })).toBe(0);
  });
});

describe("cardPaymentOutcome", () => {
  const tx = (status: string, amount = 2.6, currency = "EUR") => ({ status, amount, currency });

  it("is nog bezig zolang SumUp de transactie niet kent", () => {
    expect(cardPaymentOutcome(null, 260)).toEqual({ status: "PENDING", reason: null });
    expect(cardPaymentOutcome(tx("PENDING"), 260).status).toBe("PENDING");
  });

  it("telt een geslaagde transactie van het juiste bedrag als betaald", () => {
    expect(cardPaymentOutcome(tx("SUCCESSFUL"), 260)).toEqual({ status: "SUCCESSFUL", reason: null });
    // SumUp geeft euro's terug; 2.3 * 100 is in floating point 229.99999999999997.
    expect(cardPaymentOutcome(tx("SUCCESSFUL", 2.3), 230).status).toBe("SUCCESSFUL");
  });

  it("telt een ander bedrag of een andere munt niet als betaald", () => {
    expect(cardPaymentOutcome(tx("SUCCESSFUL", 2.5), 260).status).toBe("FAILED");
    expect(cardPaymentOutcome(tx("SUCCESSFUL", 2.6, "GBP"), 260).status).toBe("FAILED");
  });

  it("leest mislukt, afgebroken en terugbetaald", () => {
    expect(cardPaymentOutcome(tx("FAILED"), 260).status).toBe("FAILED");
    expect(cardPaymentOutcome(tx("CANCELLED"), 260).status).toBe("CANCELLED");
    expect(cardPaymentOutcome(tx("REFUNDED"), 260).status).toBe("CANCELLED");
  });
});

describe("soloWebhookTransactionId", () => {
  it("haalt de client_transaction_id uit een melding over de Solo", () => {
    expect(
      soloWebhookTransactionId({
        id: "evt",
        event_type: "solo.transaction.updated",
        payload: { client_transaction_id: "abc-123", status: "successful" },
      }),
    ).toBe("abc-123");
  });

  it("negeert al de rest", () => {
    expect(soloWebhookTransactionId(null)).toBeNull();
    expect(soloWebhookTransactionId("solo.transaction.updated")).toBeNull();
    expect(soloWebhookTransactionId({ event_type: "checkout.status.updated", payload: { client_transaction_id: "x" } })).toBeNull();
    expect(soloWebhookTransactionId({ event_type: "solo.transaction.updated", payload: {} })).toBeNull();
    expect(
      soloWebhookTransactionId({ event_type: "solo.transaction.updated", payload: { client_transaction_id: "x".repeat(500) } }),
    ).toBeNull();
  });
});

describe("cardPaymentDescription", () => {
  it("zet geen naam of r-nummer in het verkoopoverzicht van SumUp", () => {
    // 30 november 2026, middernacht in Brussel.
    expect(cardPaymentDescription(new Date("2026-11-29T23:00:00Z"))).toBe("Theokot afhaalbalie 30/11");
  });
});

describe("invoer van de instellingen", () => {
  it("herkent een koppelcode van de Solo", () => {
    expect(normalizePairingCode("ab12 cd34")).toBe("AB12CD34");
    expect(normalizePairingCode("AB12-CD34-5")).toBe("AB12CD345");
    expect(normalizePairingCode("AB12")).toBeNull();
    expect(normalizePairingCode("AB12CD34EF")).toBeNull();
  });

  it("herkent een merchant code", () => {
    expect(normalizeMerchantCode(" mh4h92c7 ")).toBe("MH4H92C7");
    expect(normalizeMerchantCode("MH4H 92C7")).toBeNull();
    expect(normalizeMerchantCode("")).toBeNull();
  });

  it("aanvaardt enkel een geheime sleutel", () => {
    expect(isSumUpSecretKey("sup_sk_ABCDEFGH12345678")).toBe(true);
    expect(isSumUpSecretKey("sup_pk_ABCDEFGH12345678")).toBe(false);
    expect(isSumUpSecretKey("sup_sk_ met spatie")).toBe(false);
  });

  it("toont van een geheim enkel het einde", () => {
    expect(secretHint("sup_sk_ABCDEFGH12345678")).toBe("…5678");
    expect(secretHint("kort")).toBe("…");
  });
});

describe("parseEuroCents", () => {
  it("leest een bedrag zoals een shifter het tikt", () => {
    expect(parseEuroCents("2,50")).toBe(250);
    expect(parseEuroCents("2.5")).toBe(250);
    expect(parseEuroCents("3")).toBe(300);
    expect(parseEuroCents("€ 1,20")).toBe(120);
    expect(parseEuroCents("0,05")).toBe(5);
  });

  it("weigert wat geen bedrag is, nul en duizendtallen", () => {
    expect(parseEuroCents("")).toBeNull();
    expect(parseEuroCents("0")).toBeNull();
    expect(parseEuroCents("-2")).toBeNull();
    expect(parseEuroCents("2,505")).toBeNull();
    // Aan de balie bestaat geen 1.250 euro; dit is een tikfout.
    expect(parseEuroCents("1.250")).toBeNull();
    expect(parseEuroCents("twee")).toBeNull();
    expect(parseEuroCents(null)).toBeNull();
  });
});

describe("normalizeCardNote", () => {
  it("trimt, kort in en laat leeg weg", () => {
    expect(normalizeCardNote("  cola   zero ")).toBe("cola zero");
    expect(normalizeCardNote("   ")).toBeNull();
    expect(normalizeCardNote("x".repeat(200))).toHaveLength(80);
  });
});

describe("parseSumUpError", () => {
  it("leest de drie foutvormen van SumUp", () => {
    const busy = parseSumUpError(422, { errors: { type: "READER_BUSY", detail: "There is a pending checkout for the device." } });
    expect(busy.code).toBe("READER_BUSY");
    expect(busy.message).toBe("There is a pending checkout for the device.");

    const offline = parseSumUpError(422, {
      type: "https://developer.sumup.com/problem/reader-offline",
      title: "Reader Offline",
      status: 422,
      detail: "The device is offline.",
    });
    expect(offline.code).toBe("READER_OFFLINE");
    expect(offline.message).toBe("The device is offline.");

    const missing = parseSumUpError(404, { error_code: "NOT_FOUND", message: "Resource not found" });
    expect(missing.code).toBe("NOT_FOUND");
    expect(missing.status).toBe(404);
  });

  it("valt terug op de status zonder leesbaar antwoord", () => {
    const error = parseSumUpError(502, null);
    expect(error.code).toBeNull();
    expect(error.message).toContain("502");
  });
});

describe("cardPaymentErrorMessage", () => {
  it("zegt de shifter wat hij kan doen", () => {
    expect(cardPaymentErrorMessage("READER_OFFLINE", "The device is offline.")).toContain("wifi");
    expect(cardPaymentErrorMessage("READER_BUSY", "x")).toContain("andere betaling");
    expect(cardPaymentErrorMessage(null, "Unauthorized", 401)).toContain("API-sleutel");
    expect(cardPaymentErrorMessage("SOMETHING_NEW", "Iets onverwachts.")).toBe(
      "SumUp weigerde de betaling: Iets onverwachts.",
    );
  });
});
