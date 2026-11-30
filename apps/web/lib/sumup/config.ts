import "server-only";

import { prisma } from "@vtk/db";
import { decryptSecret, encryptSecret } from "@/lib/secrets";
import { secretHint } from "@/lib/theokotCardPayment";
import type { SumUpCredentials } from "./client";

/**
 * De koppeling met SumUp: merchant code, API-sleutel en affiliate key, in
 * `Setting` onder {@link SUMUP_SETTING_KEY}. De twee geheimen staan versleuteld
 * (`lib/secrets.ts`) en komen nooit terug naar een browser: het scherm toont
 * enkel dat ze ingesteld zijn en hoe ze eindigen.
 *
 * Wie de sleutel heeft, kan op het SumUp-account terugbetalen en alle
 * transacties lezen. Een leesresource (MCP, fixtures) neemt deze rij daarom
 * nooit mee: die bouwen hun `Setting`-filter uit een allowlist.
 */
export const SUMUP_SETTING_KEY = "theokot.sumup";

type Stored = {
  merchantCode?: string;
  apiKey?: string;
  affiliateAppId?: string;
  affiliateKey?: string;
};

export type SumUpConfig = SumUpCredentials & {
  affiliate: { appId: string; key: string } | null;
};

export type SumUpConfigSummary = {
  merchantCode: string;
  apiKeyHint: string | null;
  affiliateAppId: string;
  affiliateKeyHint: string | null;
  /** Merchant code en sleutel staan er: de balie kan betalingen starten. */
  ready: boolean;
};

async function readStored(): Promise<Stored> {
  const row = await prisma.setting.findUnique({ where: { key: SUMUP_SETTING_KEY } });
  const value = row?.value;
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Stored) : {};
}

function decrypt(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return decryptSecret(value);
  } catch (error) {
    // Een andere BETTER_AUTH_SECRET (een kopie van de database op een andere
    // server) maakt de sleutel onleesbaar. Dan is SumUp gewoon niet ingesteld.
    console.error("[sumup] sleutel kon niet ontsleuteld worden", error);
    return null;
  }
}

/** De volledige koppeling, of `null` wanneer er geen merchant code of sleutel is. */
export async function getSumUpConfig(): Promise<SumUpConfig | null> {
  const stored = await readStored();
  const apiKey = decrypt(stored.apiKey);
  if (!stored.merchantCode || !apiKey) return null;
  const affiliateKey = decrypt(stored.affiliateKey);
  return {
    merchantCode: stored.merchantCode,
    apiKey,
    affiliate: stored.affiliateAppId && affiliateKey ? { appId: stored.affiliateAppId, key: affiliateKey } : null,
  };
}

/** Wat het instellingenscherm mag tonen: geen geheimen, enkel of ze er staan. */
export async function getSumUpConfigSummary(): Promise<SumUpConfigSummary> {
  const stored = await readStored();
  const apiKey = decrypt(stored.apiKey);
  const affiliateKey = decrypt(stored.affiliateKey);
  return {
    merchantCode: stored.merchantCode ?? "",
    apiKeyHint: apiKey ? secretHint(apiKey) : null,
    affiliateAppId: stored.affiliateAppId ?? "",
    affiliateKeyHint: affiliateKey ? secretHint(affiliateKey) : null,
    ready: Boolean(stored.merchantCode && apiKey),
  };
}

/**
 * Bewaart de koppeling. Een leeg geheim betekent "laat staan wat er staat":
 * het formulier toont de sleutel nooit, dus wie enkel de merchant code
 * aanpast, mag de sleutel niet kwijtraken.
 */
export async function saveSumUpConfig(input: {
  merchantCode: string;
  apiKey: string | null;
  affiliateAppId: string;
  affiliateKey: string | null;
}): Promise<void> {
  const stored = await readStored();
  const value: Stored = {
    merchantCode: input.merchantCode,
    apiKey: input.apiKey ? encryptSecret(input.apiKey) : stored.apiKey,
    affiliateAppId: input.affiliateAppId || undefined,
    affiliateKey: input.affiliateKey ? encryptSecret(input.affiliateKey) : stored.affiliateKey,
  };
  await prisma.setting.upsert({
    where: { key: SUMUP_SETTING_KEY },
    update: { value },
    create: { key: SUMUP_SETTING_KEY, value },
  });
}
