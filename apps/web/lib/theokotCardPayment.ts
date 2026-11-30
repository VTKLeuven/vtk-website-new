/**
 * De pure regels van betalen met de SumUp Solo aan de afhaalbalie: hoeveel er
 * op de Solo komt, wat een transactie van SumUp voor de balie betekent, en hoe
 * de webhook en de foutcodes gelezen worden. De aanroepen naar SumUp staan in
 * `lib/sumup/client.ts`, de werking in `lib/theokotCardPayment-server.ts`.
 *
 * Zie docs/design-decisions.md, "Afhaalbalie: betalen met SumUp".
 */

export type CardPaymentStatus = "PENDING" | "SUCCESSFUL" | "FAILED" | "CANCELLED";

/**
 * Wat er voor een bestelling nog op de Solo moet: de bestelwaarde, min het
 * broodje dat medewerkersbonnetjes al betaalden. Exact wat de balie als "Nog te
 * betalen" toont, en niets meer: er is bewust geen losse verkoop aan de balie.
 */
export function orderAmountDueCents(order: {
  totalCents: number;
  voucherCoversCents: number;
  voucherRedeemed: boolean;
}): number {
  return order.voucherRedeemed ? Math.max(0, order.totalCents - order.voucherCoversCents) : order.totalCents;
}

/**
 * Wat een transactie van SumUp voor de balie betekent. `null` (SumUp kent ze
 * nog niet) is gewoon nog bezig. Een geslaagde transactie met een ander bedrag
 * of een andere munt telt niet als betaald: dan klopt er iets niet, en de balie
 * hoort dat te zeggen in plaats van het broodje als betaald te tonen.
 */
export function cardPaymentOutcome(
  transaction: { status: string; amount: number; currency: string } | null,
  expectedCents: number,
): { status: CardPaymentStatus; reason: string | null } {
  if (!transaction) return { status: "PENDING", reason: null };
  switch (transaction.status.toUpperCase()) {
    case "SUCCESSFUL": {
      const cents = Math.round(transaction.amount * 100);
      if (transaction.currency.toUpperCase() !== "EUR" || cents !== expectedCents) {
        return {
          status: "FAILED",
          reason: `SumUp boekte ${transaction.amount} ${transaction.currency} in plaats van ${(expectedCents / 100).toFixed(2)} EUR.`,
        };
      }
      return { status: "SUCCESSFUL", reason: null };
    }
    case "FAILED":
      return { status: "FAILED", reason: null };
    case "CANCELLED":
    case "REFUNDED":
      return { status: "CANCELLED", reason: null };
    default:
      return { status: "PENDING", reason: null };
  }
}

/**
 * De `client_transaction_id` uit een webhook van SumUp, of `null` voor alles
 * wat geen melding over een Solo-betaling is. Meer lezen we er niet uit: de
 * webhook is niet ondertekend, dus de uitkomst vraagt de server zelf op.
 */
export function soloWebhookTransactionId(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const record = body as { event_type?: unknown; payload?: { client_transaction_id?: unknown } };
  if (record.event_type !== "solo.transaction.updated") return null;
  const id = record.payload?.client_transaction_id;
  return typeof id === "string" && id.length > 0 && id.length <= 100 ? id : null;
}

/** Wat de shifter leest bij een fout van SumUp. Onbekende codes krijgen de zin van SumUp zelf. */
export function cardPaymentErrorMessage(code: string | null, detail: string, status?: number): string {
  // Een geweigerde sleutel is niets dat de shifter kan oplossen; wel wie Theokot beheert.
  if (status === 401) {
    return "SumUp weigert de API-sleutel. Vraag wie Theokot beheert om de SumUp-instellingen na te kijken.";
  }
  switch (code) {
    case "READER_BUSY":
      return "De Solo is nog bezig met een andere betaling. Breek die af op de Solo of wacht even.";
    case "READER_OFFLINE":
      return "De Solo is offline. Staat hij aan, en zit hij op de wifi?";
    case "INVALID_AFFILIATE_KEY":
      return "SumUp weigert de affiliate key. Kijk de SumUp-instellingen van Theokot na.";
    case "NOT_FOUND":
      return "SumUp kent deze Solo niet (meer). Koppel hem opnieuw in de instellingen.";
    default:
      return `SumUp weigerde de betaling: ${detail}`;
  }
}

/**
 * Hoe lang een betaling op de Solo mag wachten voor de balie ze opgeeft. SumUp
 * geeft 60 seconden om te beginnen; daarna nog tijd voor de kaart en de pincode.
 */
export const CARD_PAYMENT_GIVE_UP_MS = 3 * 60_000;

/**
 * Wat er bij SumUp in de verkopen staat. Bewust zonder naam of r-nummer: de
 * bestelling zit al in `foreign_transaction_id`, en de student hoeft niet in
 * het verkoopoverzicht van SumUp te staan.
 */
export function cardPaymentDescription(day: Date): string {
  const label = new Intl.DateTimeFormat("nl-BE", {
    timeZone: "Europe/Brussels",
    day: "2-digit",
    month: "2-digit",
  }).format(day);
  return `Theokot afhaalbalie ${label}`;
}

/** De code die een Solo toont bij het koppelen: 8 of 9 letters en cijfers. */
export function normalizePairingCode(raw: unknown): string | null {
  const code = typeof raw === "string" ? raw.replace(/[\s-]/g, "").toUpperCase() : "";
  return /^[A-Z0-9]{8,9}$/.test(code) ? code : null;
}

/** Een merchant code van SumUp, zoals `MH4H92C7`. */
export function normalizeMerchantCode(raw: unknown): string | null {
  const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return /^[A-Z0-9]{4,16}$/.test(code) ? code : null;
}

/** Een geheime API-sleutel van SumUp (`sup_sk_...`); een publieke (`sup_pk_`) kan geen betaling starten. */
export function isSumUpSecretKey(raw: string): boolean {
  return /^sup_sk_[A-Za-z0-9]{8,200}$/.test(raw);
}

/** De laatste vier tekens, om te tonen welke sleutel er staat zonder hem te tonen. */
export function secretHint(secret: string): string {
  return secret.length > 8 ? `…${secret.slice(-4)}` : "…";
}
