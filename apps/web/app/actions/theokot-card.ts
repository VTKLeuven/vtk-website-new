"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@vtk/db";
import { requirePermission } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { requireCounterActor } from "@/lib/theokotCounter-server";
import {
  cancelCardPayment,
  refreshCardPayment,
  startCardPayment,
  startDirectCardPayment,
  type CardPaymentView,
} from "@/lib/theokotCardPayment-server";
import { getSumUpConfig, saveSumUpConfig } from "@/lib/sumup/config";
import { createReader, listReaders, SumUpError } from "@/lib/sumup/client";
import {
  isSumUpSecretKey,
  normalizeMerchantCode,
  normalizePairingCode,
} from "@/lib/theokotCardPayment";
import { CARD_TILES_SETTING_KEY, cardTilesFromForm } from "@/lib/theokotCardTiles";

/**
 * Betalen met de SumUp aan de afhaalbalie, en de koppeling met SumUp in
 * Theokot › Instellingen. Zie `lib/theokotCardPayment-server.ts` en
 * docs/design-decisions.md, "Afhaalbalie: betalen met SumUp".
 */

// -----------------------------------------------------------------------------
// Aan de balie (theokot.pickup of de balie-pc)
// -----------------------------------------------------------------------------

export type CardPaymentResult = { ok: true; payment: CardPaymentView } | { ok: false; error: string };

/**
 * Zet wat er voor deze bestelling nog te betalen is op de Solo van deze
 * balie-pc, met eventueel een bijbestelling erbij (`extraCents`, `note`).
 */
export async function startCardPaymentAction(
  orderId: string,
  expectedCents: number,
  extraCents = 0,
  note: string | null = null,
): Promise<CardPaymentResult> {
  const actor = await requireCounterActor();
  return startCardPayment({ orderId, expectedCents, extraCents, note, actor });
}

/** Een los bedrag op de Solo, zonder bestelling: een drankje, een koffie. */
export async function startDirectCardPaymentAction(
  amountCents: number,
  note: string | null = null,
): Promise<CardPaymentResult> {
  const actor = await requireCounterActor();
  return startDirectCardPayment({ amountCents, note, actor });
}

/** De balie vraagt zo om de twee seconden of de student al betaald heeft. */
export async function cardPaymentStatusAction(paymentId: string): Promise<CardPaymentResult> {
  await requireCounterActor();
  const exists = await prisma.theokotCardPayment.findUnique({ where: { id: paymentId }, select: { id: true } });
  if (!exists) return { ok: false, error: "Betaling niet gevonden." };
  return { ok: true, payment: await refreshCardPayment(paymentId) };
}

/** "Afbreken op de Solo": de student betaalt toch anders, of het bedrag klopte niet. */
export async function cancelCardPaymentAction(paymentId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireCounterActor();
  return cancelCardPayment(paymentId);
}

// -----------------------------------------------------------------------------
// Instellingen (theokot.manage)
// -----------------------------------------------------------------------------

function revalidateSettings() {
  revalidatePath("/admin/theokot/instellingen");
  revalidatePath("/en/admin/theokot/instellingen");
  revalidatePath("/[locale]/admin/theokot/afhalen", "page");
  revalidatePath("/[locale]/theokot/balie", "layout");
}

function sumUpRejected(error: unknown): SaveState {
  if (error instanceof SumUpError) {
    return saveError(error.status === 401 ? "SUMUP_UNAUTHORIZED" : "SUMUP_REJECTED", error.message);
  }
  console.error("[sumup] instellingen", error);
  return saveError("SUMUP_UNREACHABLE");
}

/**
 * Bewaart merchant code, API-sleutel en affiliate key, maar pas nadat SumUp
 * de combinatie aanvaardt: een sleutel die niet werkt, hoort niet stil op de
 * balie te liggen tot de eerste student met zijn kaart staat te wachten.
 * Lege geheime velden laten staan wat er stond.
 */
export async function saveSumUpConfigAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("theokot.manage");
  const merchantCode = normalizeMerchantCode(formData.get("merchantCode"));
  if (!merchantCode) return saveError("INVALID_MERCHANT_CODE");
  const apiKeyInput = String(formData.get("apiKey") ?? "").trim();
  if (apiKeyInput && !isSumUpSecretKey(apiKeyInput)) return saveError("INVALID_API_KEY");
  const affiliateAppId = String(formData.get("affiliateAppId") ?? "").trim().slice(0, 200);
  const affiliateKeyInput = String(formData.get("affiliateKey") ?? "").trim().slice(0, 500);

  const current = await getSumUpConfig();
  const apiKey = apiKeyInput || current?.apiKey;
  if (!apiKey) return saveError("API_KEY_REQUIRED");

  try {
    await listReaders({ merchantCode, apiKey });
  } catch (error) {
    return sumUpRejected(error);
  }

  await saveSumUpConfig({
    merchantCode,
    apiKey: apiKeyInput || null,
    affiliateAppId,
    affiliateKey: affiliateKeyInput || null,
  });
  await logAudit({
    action: "update",
    entity: "theokotSettings",
    target: "SumUp",
    summary: [
      `merchant ${merchantCode}`,
      apiKeyInput ? "nieuwe API-sleutel" : null,
      affiliateKeyInput ? "nieuwe affiliate key" : null,
    ]
      .filter(Boolean)
      .join(", "),
  });
  revalidateSettings();
  return saveOk();
}

/**
 * Koppelt een nieuwe Solo met de code die hij toont, en zet hem meteen bij een
 * balie-pc wanneer er een gekozen is.
 */
export async function pairSumUpReaderAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("theokot.manage");
  const config = await getSumUpConfig();
  if (!config) return saveError("NOT_CONFIGURED");
  const code = normalizePairingCode(formData.get("pairingCode"));
  if (!code) return saveError("INVALID_PAIRING_CODE");
  const name = String(formData.get("name") ?? "").trim().slice(0, 100) || "SumUp Theokot";
  const deviceId = String(formData.get("deviceId") ?? "");

  let reader;
  try {
    reader = await createReader(config, code, name);
  } catch (error) {
    if (error instanceof SumUpError && error.status === 404) return saveError("PAIRING_CODE_UNKNOWN");
    return sumUpRejected(error);
  }

  if (deviceId) {
    await prisma.theokotCounterDevice.updateMany({
      where: { id: deviceId, revokedAt: null },
      data: { sumupReaderId: reader.id, sumupReaderName: reader.name },
    });
  }
  await logAudit({
    action: "create",
    entity: "theokotSettings",
    target: `SumUp ${reader.name}`,
    summary: deviceId ? "SumUp gekoppeld en bij een balie-pc gezet" : "SumUp gekoppeld",
  });
  revalidateSettings();
  return saveOk();
}

/**
 * Welke Solo naast welke balie-pc ligt. Eén formulier voor alle pc's: het zijn
 * er hooguit een paar, en zo kan je een Solo van de ene naar de andere zetten
 * in één keer.
 */
export async function assignSumUpReadersAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("theokot.manage");
  const config = await getSumUpConfig();
  if (!config) return saveError("NOT_CONFIGURED");

  let readers;
  try {
    readers = await listReaders(config);
  } catch (error) {
    return sumUpRejected(error);
  }
  const byId = new Map(readers.map((reader) => [reader.id, reader]));

  const devices = await prisma.theokotCounterDevice.findMany({
    where: { revokedAt: null },
    select: { id: true, label: true, sumupReaderId: true },
  });
  const changes: string[] = [];
  for (const device of devices) {
    const raw = formData.get(`reader:${device.id}`);
    if (raw === null) continue;
    const readerId = String(raw);
    if (readerId && !byId.has(readerId)) return saveError("UNKNOWN_READER");
    if ((device.sumupReaderId ?? "") === readerId) continue;
    await prisma.theokotCounterDevice.update({
      where: { id: device.id },
      data: {
        sumupReaderId: readerId || null,
        sumupReaderName: readerId ? byId.get(readerId)!.name : null,
      },
    });
    changes.push(readerId ? `${device.label}: ${byId.get(readerId)!.name}` : `${device.label}: geen SumUp`);
  }

  if (changes.length > 0) {
    await logAudit({
      action: "update",
      entity: "theokotCounterDevice",
      target: "SumUp per balie-pc",
      summary: changes.join("; "),
    });
  }
  revalidateSettings();
  return saveOk();
}

const euroText = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/**
 * De tegels van de kassa aan de balie: de bedragen, en de knoppen voor
 * "waarvoor" met een prijs of zonder. Zie `lib/theokotCardTiles.ts`.
 */
export async function saveCardTilesAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("theokot.manage");
  const parsed = cardTilesFromForm({
    amounts: formData.getAll("amount").map(String),
    labels: formData.getAll("itemLabel").map(String),
    prices: formData.getAll("itemPrice").map(String),
  });
  if (!parsed.ok) return saveError(parsed.error);
  const { tiles } = parsed;

  await prisma.setting.upsert({
    where: { key: CARD_TILES_SETTING_KEY },
    create: { key: CARD_TILES_SETTING_KEY, value: tiles },
    update: { value: tiles },
  });
  await logAudit({
    action: "update",
    entity: "theokotSettings",
    target: "Tegels van de SumUp-kassa",
    summary: [
      `bedragen ${tiles.amounts.map(euroText).join(", ") || "geen"}`,
      `knoppen ${
        tiles.items.map((item) => (item.cents === null ? item.label : `${item.label} ${euroText(item.cents)}`)).join(", ") ||
        "geen"
      }`,
    ].join("; "),
  });
  revalidateSettings();
  return saveOk();
}
