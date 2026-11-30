import { NextResponse } from "next/server";
import { soloWebhookTransactionId } from "@/lib/theokotCardPayment";
import { refreshCardPaymentByClientId } from "@/lib/theokotCardPayment-server";

/**
 * Waar SumUp meldt dat een betaling op de Solo afgelopen is
 * (`solo.transaction.updated`, de `return_url` van een betaling).
 *
 * De melding is niet ondertekend, dus ze beslist niets: ze zegt enkel welke
 * betaling er opnieuw opgevraagd moet worden, en de uitkomst komt uit de
 * Transactions-API van SumUp (`refreshCardPayment`). Een onbekende of verzonnen
 * id doet niets. Altijd 200, zodat SumUp niet blijft herhalen wat we toch niet
 * kennen; de balie vraagt de uitkomst ook zelf op.
 */
export async function POST(request: Request) {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: true });
  }
  const clientTransactionId = soloWebhookTransactionId(body);
  if (clientTransactionId) {
    try {
      await refreshCardPaymentByClientId(clientTransactionId);
    } catch (error) {
      console.error("[sumup] webhook verwerken mislukt", error);
    }
  }
  return NextResponse.json({ ok: true });
}
