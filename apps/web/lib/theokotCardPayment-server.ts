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
  CARD_PAYMENT_MAX_CENTS,
  normalizeCardNote,
  cardPaymentDescription,
  cardPaymentErrorMessage,
  cardPaymentOutcome,
  orderAmountDueCents,
  type CardPaymentStatus,
} from "@/lib/theokotCardPayment";
import type { CounterActor } from "@/lib/theokotCounter";
import { brusselsWallClockMinutes, brusselsYMD } from "@/lib/brussels";
import { CARD_TILES_SETTING_KEY, parseCardTiles, type CardTiles } from "@/lib/theokotCardTiles";

/**
 * Betalen met de SumUp aan de afhaalbalie: een bedrag op de Solo zetten,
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
  /** Het hele bedrag op de Solo. */
  amountCents: number;
  /** Wat er bovenop de bestelling bijkwam; bij een los bedrag het hele bedrag. */
  extraCents: number;
  note: string | null;
  /** Wat de shifter leest bij een mislukte betaling. */
  message: string | null;
};

type StartResult = { ok: true; payment: CardPaymentView } | { ok: false; error: string };

const euro = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

const TOO_MUCH = `Meer dan ${euro(CARD_PAYMENT_MAX_CENTS)} euro zet de balie niet op de SumUp. Klopt het bedrag?`;

/**
 * Zet wat er voor deze bestelling nog te betalen is op de Solo van deze
 * balie-pc, eventueel met een bijbestelling erbij (een drankje). Het bedrag
 * van de bestelling rekent de server zelf uit; `expectedCents` is wat de balie
 * de student zei, en wijkt dat af, dan gaat er niets naar de Solo.
 */
export async function startCardPayment(input: {
  orderId: string;
  expectedCents: number;
  extraCents?: number;
  note?: string | null;
  actor: CounterActor;
}): Promise<StartResult> {
  const extraCents = input.extraCents ?? 0;
  if (!Number.isInteger(extraCents) || extraCents < 0 || extraCents > CARD_PAYMENT_MAX_CENTS) {
    return { ok: false, error: "Dat bedrag voor de bijbestelling klopt niet." };
  }
  const reader = await cardReaderAtCounter();
  if (!reader) return { ok: false, error: "Deze pc heeft geen SumUp gekoppeld." };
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
    return {
      ok: false,
      error: "Deze bestelling is al met de kaart betaald. Een drankje erbij gaat als los bedrag op de SumUp.",
    };
  }
  // Een betaling die nog op de Solo staat, eerst afmaken of afbreken: anders
  // betaalt de student twee keer.
  const running = order.cardPayments.find(
    (payment) => payment.status === "PENDING" && Date.now() - payment.createdAt.getTime() < CARD_PAYMENT_GIVE_UP_MS,
  );
  if (running) {
    return { ok: true, payment: await refreshCardPayment(running.id) };
  }

  const dueCents = orderAmountDueCents({
    totalCents: order.totalCents,
    voucherCoversCents: mostExpensiveSandwichCents(order.lines),
    voucherRedeemed: order.voucherRedemption !== null,
  });
  if (dueCents !== input.expectedCents) {
    return {
      ok: false,
      error: `Deze bestelling kost intussen ${euro(dueCents)} euro. Er staat niets op de SumUp; zoek de student opnieuw op.`,
    };
  }
  const amountCents = dueCents + extraCents;
  if (amountCents <= 0) return { ok: false, error: "Er valt voor deze bestelling niets meer te betalen." };
  if (amountCents > CARD_PAYMENT_MAX_CENTS) return { ok: false, error: TOO_MUCH };

  return sendToReader({
    orderId: order.id,
    amountCents,
    extraCents,
    note: extraCents > 0 ? normalizeCardNote(input.note) : null,
    day: order.session.date,
    actor: input.actor,
    reader,
    config,
  });
}

/**
 * Zet een los bedrag op de Solo, zonder bestelling: een drankje, een tweede
 * koffie. Het aanraakscherm van de Solo is daarvoor niet nodig; de balie is
 * zijn toetsenbord. Broodjes horen hier niet: die gaan langs een bestelling.
 */
export async function startDirectCardPayment(input: {
  amountCents: number;
  note?: string | null;
  actor: CounterActor;
}): Promise<StartResult> {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    return { ok: false, error: "Tik een bedrag in, zoals 1,50." };
  }
  if (input.amountCents > CARD_PAYMENT_MAX_CENTS) return { ok: false, error: TOO_MUCH };
  const reader = await cardReaderAtCounter();
  if (!reader) return { ok: false, error: "Deze pc heeft geen SumUp gekoppeld." };
  const config = await getSumUpConfig();
  if (!config) return { ok: false, error: "SumUp is niet ingesteld." };

  return sendToReader({
    orderId: null,
    amountCents: input.amountCents,
    extraCents: input.amountCents,
    note: normalizeCardNote(input.note),
    day: new Date(),
    actor: input.actor,
    reader,
    config,
  });
}

/** Maakt de rij aan en zet het bedrag op de Solo; gedeeld door een bestelling en een los bedrag. */
async function sendToReader(input: {
  orderId: string | null;
  amountCents: number;
  extraCents: number;
  note: string | null;
  day: Date;
  actor: CounterActor;
  reader: CardReaderAtCounter;
  config: SumUpConfig;
}): Promise<StartResult> {
  const payment = await prisma.theokotCardPayment.create({
    data: {
      orderId: input.orderId,
      deviceId: input.reader.deviceId,
      readerId: input.reader.readerId,
      amountCents: input.amountCents,
      extraCents: input.extraCents,
      note: input.note,
      startedById: input.actor.kind === "user" ? input.actor.userId : null,
    },
    select: { id: true },
  });

  const webhook = publicWebhookUrl(ticketingBaseUrl(), SOLO_WEBHOOK_PATH);
  try {
    const { clientTransactionId } = await createReaderCheckout(input.config, input.reader.readerId, {
      amountCents: input.amountCents,
      // Zonder de notitie: wat een shifter intikt, hoort niet in het
      // verkoopoverzicht van SumUp.
      description: cardPaymentDescription(input.day),
      // SumUp neemt enkel https; lokaal valt de balie terug op zelf opvragen.
      returnUrl: webhook?.startsWith("https://") ? webhook : null,
      affiliate: input.config.affiliate
        ? { appId: input.config.affiliate.appId, key: input.config.affiliate.key, foreignTransactionId: payment.id }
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
        : "SumUp antwoordt niet. Probeer opnieuw, of reken af zonder de SumUp.";
    await prisma.theokotCardPayment.update({
      where: { id: payment.id },
      data: { status: "FAILED", failureReason: message, completedAt: new Date() },
    });
    if (!(error instanceof SumUpError)) console.error("[sumup] betaling starten mislukt", error);
    return { ok: false, error: message };
  }

  return {
    ok: true,
    payment: {
      paymentId: payment.id,
      status: "PENDING",
      amountCents: input.amountCents,
      extraCents: input.extraCents,
      note: input.note,
      message: null,
    },
  };
}

function view(payment: {
  id: string;
  status: CardPaymentStatus;
  amountCents: number;
  extraCents: number;
  note: string | null;
  failureReason: string | null;
}): CardPaymentView {
  return {
    paymentId: payment.id,
    status: payment.status,
    amountCents: payment.amountCents,
    extraCents: payment.extraCents,
    note: payment.note,
    message:
      payment.status === "FAILED"
        ? payment.failureReason ?? "De SumUp weigerde de kaart. Probeer opnieuw, of laat anders betalen."
        : payment.status === "CANCELLED"
          ? "De betaling op de SumUp is afgebroken. Er is niets betaald."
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
      extraCents: true,
      note: true,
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
        reason: "De SumUp meldde geen betaling. Kijk op de SumUp wat er gebeurde voor je opnieuw probeert.",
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
    select: { id: true, status: true, amountCents: true, extraCents: true, note: true, failureReason: true },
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
      return { ok: false, error: `De SumUp brak de betaling niet af: ${error.message}` };
    }
    throw error;
  }
  return { ok: true };
}

/** De tegels van de kassa aan de balie, of de standaard zonder instelling. */
export async function getCardTiles(): Promise<CardTiles> {
  const row = await prisma.setting.findUnique({ where: { key: CARD_TILES_SETTING_KEY } });
  return parseCardTiles(row?.value);
}

/** Eén rij onder "Vandaag op de SumUp". */
export type TodayCardPayment = {
  id: string;
  /** "12:41", op de Brusselse klok. */
  time: string;
  /** Wie (bij een bestelling) of waarvoor (bij een los bedrag); `null` voor een los bedrag zonder notitie. */
  label: string | null;
  /** De notitie bij een bestelling ("cola"), apart van de naam. */
  note: string | null;
  amountCents: number;
  status: CardPaymentStatus;
};

/** Zoveel rijen toont de kassa; meer staat in het overzicht per dag. */
const TODAY_LIMIT = 6;

/**
 * Wat er vandaag op deze Solo liep, het laatste eerst: zodat de shifter ziet
 * dat de vorige betaling binnen is zonder het overzicht te openen. Enkel deze
 * Solo; de andere balie heeft haar eigen lijst.
 */
export async function listTodayCardPayments(readerId: string, now = new Date()): Promise<TodayCardPayment[]> {
  const rows = await prisma.theokotCardPayment.findMany({
    where: { readerId, createdAt: { gte: brusselsWallClockMinutes(brusselsYMD(now), 0) } },
    orderBy: { createdAt: "desc" },
    take: TODAY_LIMIT,
    select: {
      id: true,
      createdAt: true,
      amountCents: true,
      status: true,
      note: true,
      order: { select: { user: { select: { name: true } } } },
    },
  });
  const time = new Intl.DateTimeFormat("nl-BE", { timeZone: "Europe/Brussels", hour: "2-digit", minute: "2-digit" });
  return rows.map((row) => ({
    id: row.id,
    time: time.format(row.createdAt),
    label: row.order ? row.order.user.name : row.note,
    note: row.order ? row.note : null,
    amountCents: row.amountCents,
    status: row.status,
  }));
}
