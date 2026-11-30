import "server-only";

import { prisma } from "@vtk/db";
import { publicWebhookUrl } from "@vtk/payments";
import { ticketingBaseUrl } from "@/lib/ticketing/config";
import { mostExpensiveSandwichCents } from "@/lib/theokot-pickup";
import { getSumUpConfig, type SumUpConfig } from "@/lib/sumup/config";
import {
  createReaderCheckout,
  getTransactionByClientId,
  SumUpError,
  terminateReaderCheckout,
} from "@/lib/sumup/client";
import { currentCounterDevice } from "@/lib/theokotCounter-server";
import {
  CARD_PAYMENT_GIVE_UP_MS,
  cardPaymentDescription,
  cardPaymentErrorMessage,
  cardPaymentOutcome,
  orderAmountDueCents,
  type CardPaymentStatus,
} from "@/lib/theokotCardPayment";
import type { CounterActor } from "@/lib/theokotCounter";

/**
 * Betalen met de SumUp Solo aan de afhaalbalie: een bedrag op de Solo zetten,
 * de uitkomst bij SumUp opvragen en een betaling afbreken. De balie-acties
 * (`app/actions/theokot-card.ts`) en de webhook (`app/api/sumup/solo`) zijn
 * enkel de deuren ernaartoe.
 *
 * De status van een betaling komt altijd uit de Transactions-API van SumUp. De
 * webhook zegt enkel "kijk eens", want hij is niet ondertekend: wie het adres
 * kent, kan er alles naar sturen.
 */

/** Waar SumUp de uitkomst meldt. */
export const SOLO_WEBHOOK_PATH = "/api/sumup/solo";

export type CardReaderAtCounter = {
  deviceId: string;
  readerId: string;
  readerName: string | null;
};

/**
 * De Solo van de balie-pc waarop deze request binnenkomt, wanneer SumUp
 * ingesteld is. Zonder balie-pc, zonder Solo of zonder sleutel: `null`, en dan
 * toont de balie geen kaartknop. Een Theokotter op zijn eigen laptop betaalt
 * dus nooit op de Solo die in de Theokot ligt.
 */
export async function cardReaderAtCounter(): Promise<CardReaderAtCounter | null> {
  const device = await currentCounterDevice();
  if (!device?.sumupReaderId) return null;
  const config = await getSumUpConfig();
  if (!config) return null;
  return { deviceId: device.id, readerId: device.sumupReaderId, readerName: device.sumupReaderName };
}

export type CardPaymentView = {
  paymentId: string;
  status: CardPaymentStatus;
  amountCents: number;
  /** Wat de shifter leest bij een mislukte betaling. */
  message: string | null;
};

type StartResult = { ok: true; payment: CardPaymentView } | { ok: false; error: string };

/**
 * Zet wat er voor deze bestelling nog te betalen is op de Solo van deze
 * balie-pc. Het bedrag rekent de server zelf uit; `expectedCents` is wat de
 * balie de student zei, en wijkt dat af, dan gaat er niets naar de Solo.
 */
export async function startCardPayment(input: {
  orderId: string;
  expectedCents: number;
  actor: CounterActor;
}): Promise<StartResult> {
  const reader = await cardReaderAtCounter();
  if (!reader) return { ok: false, error: "Deze pc heeft geen SumUp Solo gekoppeld." };
  const config = await getSumUpConfig();
  if (!config) return { ok: false, error: "SumUp is niet ingesteld." };

  const order = await prisma.theokotOrder.findUnique({
    where: { id: input.orderId },
    select: {
      id: true,
      status: true,
      totalCents: true,
      grocomeetId: true,
      session: { select: { date: true } },
      lines: { select: { unitPriceCents: true } },
      voucherRedemption: { select: { id: true } },
      cardPayments: {
        where: { status: { in: ["PENDING", "SUCCESSFUL"] } },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, amountCents: true, createdAt: true },
      },
    },
  });
  if (!order) return { ok: false, error: "Bestelling niet gevonden." };
  if (order.grocomeetId) {
    return { ok: false, error: "Deze bestelling wordt bij de grocomeet afgerekend, niet aan de balie." };
  }
  if (order.status === "CANCELLED") return { ok: false, error: "Deze bestelling is geannuleerd." };
  if (order.lines.length === 0) return { ok: false, error: "Er staat niets meer op deze bestelling." };

  if (order.cardPayments.some((payment) => payment.status === "SUCCESSFUL")) {
    return { ok: false, error: "Deze bestelling is al met de kaart betaald." };
  }
  // Een betaling die nog op de Solo staat, eerst afmaken of afbreken: anders
  // betaalt de student twee keer.
  const running = order.cardPayments.find(
    (payment) => payment.status === "PENDING" && Date.now() - payment.createdAt.getTime() < CARD_PAYMENT_GIVE_UP_MS,
  );
  if (running) {
    return { ok: true, payment: await refreshCardPayment(running.id) };
  }

  const amountCents = orderAmountDueCents({
    totalCents: order.totalCents,
    voucherCoversCents: mostExpensiveSandwichCents(order.lines),
    voucherRedeemed: order.voucherRedemption !== null,
  });
  if (amountCents <= 0) return { ok: false, error: "Er valt voor deze bestelling niets meer te betalen." };
  if (amountCents !== input.expectedCents) {
    return {
      ok: false,
      error: `Deze bestelling kost intussen ${(amountCents / 100).toFixed(2).replace(".", ",")} euro. Er staat niets op de Solo; zoek de student opnieuw op.`,
    };
  }

  const payment = await prisma.theokotCardPayment.create({
    data: {
      orderId: order.id,
      deviceId: reader.deviceId,
      readerId: reader.readerId,
      amountCents,
      startedById: input.actor.kind === "user" ? input.actor.userId : null,
    },
    select: { id: true },
  });

  const webhook = publicWebhookUrl(ticketingBaseUrl(), SOLO_WEBHOOK_PATH);
  try {
    const { clientTransactionId } = await createReaderCheckout(config, reader.readerId, {
      amountCents,
      description: cardPaymentDescription(order.session.date),
      // SumUp neemt enkel https; lokaal valt de balie terug op zelf opvragen.
      returnUrl: webhook?.startsWith("https://") ? webhook : null,
      affiliate: config.affiliate
        ? { appId: config.affiliate.appId, key: config.affiliate.key, foreignTransactionId: payment.id }
        : null,
    });
    await prisma.theokotCardPayment.update({
      where: { id: payment.id },
      data: { clientTransactionId },
    });
  } catch (error) {
    const message =
      error instanceof SumUpError
        ? cardPaymentErrorMessage(error.code, error.message, error.status)
        : "SumUp antwoordt niet. Probeer opnieuw, of reken af zonder de Solo.";
    await prisma.theokotCardPayment.update({
      where: { id: payment.id },
      data: { status: "FAILED", failureReason: message, completedAt: new Date() },
    });
    if (!(error instanceof SumUpError)) console.error("[sumup] betaling starten mislukt", error);
    return { ok: false, error: message };
  }

  return { ok: true, payment: { paymentId: payment.id, status: "PENDING", amountCents, message: null } };
}

function view(payment: {
  id: string;
  status: CardPaymentStatus;
  amountCents: number;
  failureReason: string | null;
}): CardPaymentView {
  return {
    paymentId: payment.id,
    status: payment.status,
    amountCents: payment.amountCents,
    message:
      payment.status === "FAILED"
        ? payment.failureReason ?? "De betaling op de Solo is mislukt."
        : payment.status === "CANCELLED"
          ? "De betaling op de Solo is afgebroken."
          : null,
  };
}

/**
 * Vraagt de uitkomst van een betaling op bij SumUp en bewaart ze. Een betaling
 * die al afgelopen is, vraagt niets meer op. Een betaling die SumUp na
 * {@link CARD_PAYMENT_GIVE_UP_MS} nog altijd niet kent, is nooit op de Solo
 * begonnen en wordt opgegeven.
 */
export async function refreshCardPayment(paymentId: string, configIn?: SumUpConfig | null): Promise<CardPaymentView> {
  const payment = await prisma.theokotCardPayment.findUniqueOrThrow({
    where: { id: paymentId },
    select: {
      id: true,
      status: true,
      amountCents: true,
      failureReason: true,
      clientTransactionId: true,
      createdAt: true,
    },
  });
  if (payment.status !== "PENDING") return view(payment);

  const config = configIn === undefined ? await getSumUpConfig() : configIn;
  if (!config || !payment.clientTransactionId) return view(payment);

  let outcome: { status: CardPaymentStatus; reason: string | null; code: string | null } = {
    status: "PENDING",
    reason: null,
    code: null,
  };
  try {
    const transaction = await getTransactionByClientId(config, payment.clientTransactionId);
    outcome = { ...cardPaymentOutcome(transaction, payment.amountCents), code: transaction?.transactionCode ?? null };
    if (!transaction && Date.now() - payment.createdAt.getTime() > CARD_PAYMENT_GIVE_UP_MS) {
      outcome = {
        status: "FAILED",
        reason: "De Solo meldde geen betaling. Kijk op de Solo wat er gebeurde voor je opnieuw probeert.",
        code: null,
      };
    }
  } catch (error) {
    // Even geen antwoord van SumUp: de betaling blijft lopen, de balie vraagt het
    // zo meteen opnieuw.
    console.error("[sumup] uitkomst opvragen mislukt", error);
    return view(payment);
  }
  if (outcome.status === "PENDING") return view(payment);

  // Voorwaardelijk: de webhook en de balie kunnen tegelijk vragen.
  await prisma.theokotCardPayment.updateMany({
    where: { id: payment.id, status: "PENDING" },
    data: {
      status: outcome.status,
      failureReason: outcome.reason,
      transactionCode: outcome.code,
      completedAt: new Date(),
    },
  });
  const updated = await prisma.theokotCardPayment.findUniqueOrThrow({
    where: { id: payment.id },
    select: { id: true, status: true, amountCents: true, failureReason: true },
  });
  return view(updated);
}

/** Wat de webhook doet: de betaling bij die `client_transaction_id` opnieuw opvragen. */
export async function refreshCardPaymentByClientId(clientTransactionId: string): Promise<void> {
  const payment = await prisma.theokotCardPayment.findUnique({
    where: { clientTransactionId },
    select: { id: true },
  });
  if (payment) await refreshCardPayment(payment.id);
}

/**
 * Breekt een betaling af die op de Solo wacht. SumUp antwoordt asynchroon: de
 * betaling wordt daarna FAILED, en dat haalt de balie zelf op.
 */
export async function cancelCardPayment(paymentId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const payment = await prisma.theokotCardPayment.findUnique({
    where: { id: paymentId },
    select: { status: true, readerId: true },
  });
  if (!payment) return { ok: false, error: "Betaling niet gevonden." };
  if (payment.status !== "PENDING") return { ok: true };
  const config = await getSumUpConfig();
  if (!config) return { ok: false, error: "SumUp is niet ingesteld." };
  try {
    await terminateReaderCheckout(config, payment.readerId);
  } catch (error) {
    if (error instanceof SumUpError) {
      return { ok: false, error: `De Solo brak de betaling niet af: ${error.message}` };
    }
    throw error;
  }
  return { ok: true };
}
