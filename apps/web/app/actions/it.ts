"use server";

import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";
import { checkS3Connection, resetS3Client } from "@vtk/storage";
import { requireSession } from "@/lib/session";
import { encryptSecret } from "@/lib/secrets";
import {
  getS3Config,
  S3_SETTING_KEY,
  SENTRY_SETTING_KEY,
  type StoredS3,
  type StoredSentry,
} from "@/lib/runtimeConfig";
import { DOOR_SETTING_KEY, getDoorConfig, type StoredDoor } from "@/lib/door-config";
import { AI_SETTING_KEY, DEFAULT_AI_MODEL, getAiConfig, type StoredAiConfig } from "@/lib/ai/config";
import { AiTranslator, type AiTranslateErrorCode } from "@/lib/ai/translate";
import { VAULT_SETTING_KEY, type StoredVault } from "@/lib/vault/config";
import {
  GOOGLE_SETTING_KEY,
  forgetGoogleGateState,
  normalisePrivateKey,
  type StoredGoogle,
} from "@/lib/google/config";
import { switchExamRecall } from "@/lib/app-api/studyExamRecallSwitch";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { logAudit } from "@/lib/audit";

/** Alle IT-acties zijn superadmin-only, net als de IT-tab zelf. */
async function requireSuperAdmin() {
  const session = await requireSession();
  if (!session.user.isSuperAdmin) throw new Error("FORBIDDEN");
  return session;
}

/**
 * Server-side Sentry-test (admin/IT). Legt bewust een fout vast via de
 * server-SDK (sentry.server.config.ts) zodat een superadmin kan verifiëren dat
 * server-events in Sentry aankomen. We vangen de fout expliciet op i.p.v. ze te
 * gooien, zodat de UI netjes het event-ID kan tonen en er geen dubbele melding
 * via `onRequestError` ontstaat.
 *
 * Geeft het Sentry-event-ID terug, of `undefined` wanneer er geen DSN is
 * geconfigureerd (dan is de SDK inert en wordt er niets verstuurd).
 */
export async function triggerSentryServerError(): Promise<string | undefined> {
  await requireSuperAdmin();

  const eventId = Sentry.captureException(
    new Error("Sentry server test error (triggered from admin/IT)"),
  );

  // In een langlopende container is dit niet strikt nodig, maar het maakt de
  // test betrouwbaar: wacht kort tot het event effectief verstuurd is.
  await Sentry.flush(2000);

  return eventId;
}

// ---- S3 / objectopslag ------------------------------------------------------

const s3Schema = z.object({
  endpoint: z.string().min(1).url(),
  accessKeyId: z.string().min(1),
  secretAccessKey: z.string().optional(),
  bucket: z.string().min(1),
  region: z.string().min(1),
  forcePathStyle: z.boolean(),
});

/**
 * Bewaart de S3-config in de `Setting`-tabel. De secret-key wordt versleuteld en
 * nooit teruggegeven aan de UI; blijft het veld leeg, dan houden we de bestaande
 * secret. Reset daarna de gecachte client zodat opslag meteen de nieuwe config
 * gebruikt (geen herstart nodig).
 */
export async function saveS3ConfigAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requireSuperAdmin();

  const parsed = s3Schema.safeParse({
    endpoint: ((formData.get("endpoint") as string) ?? "").trim(),
    accessKeyId: ((formData.get("accessKeyId") as string) ?? "").trim(),
    secretAccessKey: ((formData.get("secretAccessKey") as string) ?? "").trim() || undefined,
    bucket: ((formData.get("bucket") as string) ?? "").trim(),
    region: ((formData.get("region") as string) ?? "").trim() || "us-east-1",
    forcePathStyle: formData.get("forcePathStyle") === "on",
  });
  if (!parsed.success) return saveError("INVALID_INPUT");
  const p = parsed.data;

  const existingRow = await prisma.setting.findUnique({ where: { key: S3_SETTING_KEY } });
  const existing = (existingRow?.value ?? null) as unknown as StoredS3 | null;

  let secretAccessKeyEnc: string;
  if (p.secretAccessKey) {
    secretAccessKeyEnc = encryptSecret(p.secretAccessKey);
  } else if (existing?.secretAccessKeyEnc) {
    secretAccessKeyEnc = existing.secretAccessKeyEnc; // leeg gelaten: behouden
  } else {
    return saveError("S3_SECRET_REQUIRED");
  }

  const value: StoredS3 = {
    endpoint: p.endpoint,
    accessKeyId: p.accessKeyId,
    secretAccessKeyEnc,
    bucket: p.bucket,
    region: p.region,
    forcePathStyle: p.forcePathStyle,
  };

  await prisma.setting.upsert({
    where: { key: S3_SETTING_KEY },
    create: { key: S3_SETTING_KEY, value: value as unknown as Prisma.InputJsonValue },
    update: { value: value as unknown as Prisma.InputJsonValue },
  });

  resetS3Client();
  await logAudit({
    action: "update",
    entity: "itConfig",
    target: "Objectopslag (S3)",
    summary: `endpoint ${p.endpoint}, bucket ${p.bucket}${
      p.secretAccessKey ? ", secret vervangen" : ""
    }`,
  });
  revalidatePath("/admin/it");
  return saveOk();
}

/**
 * Test de live (opgeslagen) S3-config door een HeadBucket te doen. Geeft een
 * leesbare foutmelding terug bij mislukking, zodat een superadmin credentials of
 * endpoint kan bijstellen.
 */
export async function testS3ConnectionAction(): Promise<{ ok: boolean; error?: string }> {
  await requireSuperAdmin();
  try {
    await checkS3Connection(await getS3Config());
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ---- Sentry -----------------------------------------------------------------

/**
 * Bewaart de Sentry-DSN (server + client delen dezelfde) versleuteld in de
 * `Setting`-tabel. Blijft het veld leeg, dan houden we de bestaande DSN. De
 * client-DSN wordt bij de volgende paginalading opnieuw ingespoten; de
 * server-DSN geldt pas na een herstart van de container (Sentry initialiseert
 * bij het opstarten).
 */
export async function saveSentryConfigAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requireSuperAdmin();

  const dsn = ((formData.get("dsn") as string) ?? "").trim();

  const existingRow = await prisma.setting.findUnique({ where: { key: SENTRY_SETTING_KEY } });
  const existing = (existingRow?.value ?? null) as unknown as StoredSentry | null;

  let dsnEnc: string;
  if (dsn) {
    try {
      new URL(dsn);
    } catch {
      return saveError("INVALID_INPUT");
    }
    dsnEnc = encryptSecret(dsn);
  } else if (existing?.dsnEnc) {
    dsnEnc = existing.dsnEnc;
  } else {
    return saveError("SENTRY_DSN_REQUIRED");
  }

  const value: StoredSentry = { dsnEnc };
  await prisma.setting.upsert({
    where: { key: SENTRY_SETTING_KEY },
    create: { key: SENTRY_SETTING_KEY, value: value as unknown as Prisma.InputJsonValue },
    update: { value: value as unknown as Prisma.InputJsonValue },
  });

  await logAudit({
    action: "update",
    entity: "itConfig",
    target: "Sentry",
    summary: dsn ? "DSN vervangen" : "opgeslagen zonder de DSN te wijzigen",
  });

  // Root-layout verversen zodat de nieuwe client-DSN ingespoten wordt.
  revalidatePath("/", "layout");
  revalidatePath("/admin/it");
  return saveOk();
}

/**
 * Bewaart de deurscanner-config (Pi-adres, unlock-pulse, gedeeld device-secret).
 * Het secret staat versleuteld; laat het veld leeg om het bestaande te behouden.
 * Superadmin-only, net als de rest van de IT-tab.
 */
export async function saveDoorConfigAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requireSuperAdmin();

  const piUrl = ((formData.get("piUrl") as string) ?? "").trim().replace(/\/+$/, "");
  const unlockRaw = ((formData.get("unlockSeconds") as string) ?? "").trim();
  const secret = ((formData.get("deviceSecret") as string) ?? "").trim();

  if (piUrl) {
    try {
      const u = new URL(piUrl);
      if (u.protocol !== "http:" && u.protocol !== "https:") return saveError("INVALID_URL");
    } catch {
      return saveError("INVALID_URL");
    }
  }

  let unlockSeconds: number | undefined;
  if (unlockRaw) {
    const n = Number(unlockRaw);
    if (!Number.isFinite(n) || n <= 0 || n > 60) return saveError("INVALID_SECONDS");
    unlockSeconds = n;
  }

  const existingRow = await prisma.setting.findUnique({ where: { key: DOOR_SETTING_KEY } });
  const existing = (existingRow?.value ?? null) as unknown as StoredDoor | null;

  const value: StoredDoor = {
    piUrl: piUrl || existing?.piUrl,
    unlockSeconds: unlockSeconds ?? existing?.unlockSeconds,
    deviceSecretEnc: secret ? encryptSecret(secret) : existing?.deviceSecretEnc,
  };

  await prisma.setting.upsert({
    where: { key: DOOR_SETTING_KEY },
    create: { key: DOOR_SETTING_KEY, value: value as unknown as Prisma.InputJsonValue },
    update: { value: value as unknown as Prisma.InputJsonValue },
  });

  await logAudit({
    action: "update",
    entity: "itConfig",
    target: "Deurscanner",
    summary: `Pi op ${value.piUrl ?? "geen adres"}${secret ? ", device-secret vervangen" : ""}`,
  });

  revalidatePath("/admin/it");
  return saveOk();
}

/**
 * Test de verbinding met de Pi-listener over Tailscale: een GET naar `/health`
 * met het device-secret. Geeft een leesbare status terug voor de IT-tab.
 */
export async function testDoorConnectionAction(): Promise<{ ok: boolean; error?: string }> {
  await requireSuperAdmin();
  const cfg = await getDoorConfig();
  if (!cfg.piUrl) return { ok: false, error: "no_url" };
  if (!cfg.deviceSecret) return { ok: false, error: "no_secret" };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${cfg.piUrl}/health`, {
      headers: { Authorization: `Bearer ${cfg.deviceSecret}` },
      signal: controller.signal,
      cache: "no-store",
    });
    if (res.status === 401) return { ok: false, error: "unauthorized" };
    if (!res.ok) return { ok: false, error: "pi_error" };
    return { ok: true };
  } catch {
    return { ok: false, error: "unreachable" };
  } finally {
    clearTimeout(timeout);
  }
}

// -----------------------------------------------------------------------------
// Wachtwoordkluis (Vaultwarden)
// -----------------------------------------------------------------------------

const vaultSchema = z.object({
  url: z.string().trim().url(),
  orgId: z.string().trim().min(1),
  clientId: z.string().trim().min(1),
  clientSecret: z.string().trim().optional(),
  orgKey: z.string().trim().optional(),
  adminToken: z.string().trim().optional(),
});

/**
 * Bewaart de koppeling met de kluis. De twee geheimen (de API-key van het
 * botaccount en de organisatiesleutel) worden versleuteld weggeschreven en
 * blijven staan wanneer je het veld leeg laat, zoals bij de S3-config.
 *
 * De organisatiesleutel wordt gecontroleerd op lengte: base64 van 64 bytes. Een
 * verkeerd geplakte sleutel is de meest waarschijnlijke fout hier, en zonder deze
 * controle merk je dat pas wanneer een item onleesbaar in iemands extensie staat.
 */
export async function saveVaultConfigAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requireSuperAdmin();

  const parsed = vaultSchema.safeParse({
    url: ((formData.get("url") as string) ?? "").trim(),
    orgId: ((formData.get("orgId") as string) ?? "").trim(),
    clientId: ((formData.get("clientId") as string) ?? "").trim(),
    clientSecret: ((formData.get("clientSecret") as string) ?? "").trim() || undefined,
    orgKey: ((formData.get("orgKey") as string) ?? "").trim() || undefined,
    adminToken: ((formData.get("adminToken") as string) ?? "").trim() || undefined,
  });
  if (!parsed.success) return saveError("INVALID_INPUT");
  const p = parsed.data;
  const clearAdminToken = formData.get("clearAdminToken") === "on";

  if (!p.clientId.startsWith("user.")) return saveError("VAULT_CLIENT_ID");

  const existingRow = await prisma.setting.findUnique({ where: { key: VAULT_SETTING_KEY } });
  const existing = (existingRow?.value ?? null) as unknown as StoredVault | null;

  let clientSecretEnc: string;
  if (p.clientSecret) clientSecretEnc = encryptSecret(p.clientSecret);
  else if (existing?.clientSecretEnc) clientSecretEnc = existing.clientSecretEnc;
  else return saveError("VAULT_SECRET_REQUIRED");

  let orgKeyEnc: string;
  if (p.orgKey) {
    const raw = Buffer.from(p.orgKey, "base64");
    if (raw.length !== 64) return saveError("VAULT_ORG_KEY");
    orgKeyEnc = encryptSecret(p.orgKey);
  } else if (existing?.orgKeyEnc) {
    orgKeyEnc = existing.orgKeyEnc;
  } else {
    return saveError("VAULT_ORG_KEY_REQUIRED");
  }

  // Optioneel, en net als de andere geheimen blijft het staan bij een leeg veld.
  // Het vinkje is de enige manier om het weg te halen.
  const adminTokenEnc = clearAdminToken
    ? undefined
    : p.adminToken
      ? encryptSecret(p.adminToken)
      : existing?.adminTokenEnc;

  const value: StoredVault = {
    url: p.url.replace(/\/+$/, ""),
    orgId: p.orgId,
    clientId: p.clientId,
    clientSecretEnc,
    orgKeyEnc,
    ...(adminTokenEnc ? { adminTokenEnc } : {}),
  };

  await prisma.setting.upsert({
    where: { key: VAULT_SETTING_KEY },
    create: { key: VAULT_SETTING_KEY, value: value as unknown as Prisma.InputJsonValue },
    update: { value: value as unknown as Prisma.InputJsonValue },
  });

  await logAudit({
    action: "update",
    entity: "itConfig",
    target: "Wachtwoordkluis",
    // Nooit de sleutel of het secret zelf in het logboek; enkel dát er gewijzigd is.
    summary: `kluisconfiguratie bijgewerkt (${value.url})`,
  });

  revalidatePath("/admin/it");
  revalidatePath("/admin/wachtwoorden/beheer");
  return saveOk();
}


const googleSchema = z.object({
  domain: z.string().trim().min(3).max(120),
  subject: z.string().trim().email(),
  clientEmail: z.string().trim().email(),
  privateKey: z.string().trim().optional(),
  oauthClientId: z.string().trim().max(200).optional(),
  oauthClientSecret: z.string().trim().max(200).optional(),
  fullOrgUnit: z.string().trim().max(200).optional(),
  restrictedOrgUnit: z.string().trim().max(200).optional(),
  aliasSenderOrgUnit: z.string().trim().max(200).optional(),
  driveSubject: z.string().trim().email().optional(),
  linkGateEnabled: z.string().optional(),
});

/**
 * Bewaart de koppeling met Google Workspace (de groepsadressen).
 *
 * De private key wordt versleuteld weggeschreven en nooit teruggetoond; leeg
 * laten betekent "hou de bestaande". Zelfde patroon als de kluis, en om dezelfde
 * reden: met domain-wide delegation is dit een sleutel over het hele domein.
 */
export async function saveGoogleConfigAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requireSuperAdmin();

  const parsed = googleSchema.safeParse({
    domain: ((formData.get("domain") as string) ?? "").trim().toLowerCase(),
    subject: ((formData.get("subject") as string) ?? "").trim().toLowerCase(),
    clientEmail: ((formData.get("clientEmail") as string) ?? "").trim(),
    privateKey: ((formData.get("privateKey") as string) ?? "").trim() || undefined,
    oauthClientId: ((formData.get("oauthClientId") as string) ?? "").trim() || undefined,
    oauthClientSecret: ((formData.get("oauthClientSecret") as string) ?? "").trim() || undefined,
    fullOrgUnit: ((formData.get("fullOrgUnit") as string) ?? "").trim() || undefined,
    restrictedOrgUnit: ((formData.get("restrictedOrgUnit") as string) ?? "").trim() || undefined,
    aliasSenderOrgUnit: ((formData.get("aliasSenderOrgUnit") as string) ?? "").trim() || undefined,
    driveSubject: ((formData.get("driveSubject") as string) ?? "").trim().toLowerCase() || undefined,
    linkGateEnabled: (formData.get("linkGateEnabled") as string) ?? undefined,
  });
  if (!parsed.success) return saveError("INVALID_INPUT");
  const p = parsed.data;

  const existingRow = await prisma.setting.findUnique({ where: { key: GOOGLE_SETTING_KEY } });
  const existing = (existingRow?.value ?? null) as unknown as StoredGoogle | null;

  let privateKeyEnc: string;
  if (p.privateKey) {
    const pem = normalisePrivateKey(p.privateKey);
    // Vroeg falen op een geplakte JSON of een half gekopieerde sleutel: anders
    // faalt pas de eerste sync, met een OpenSSL-melding die niets zegt.
    if (!pem.includes("BEGIN") || !pem.includes("PRIVATE KEY")) {
      return saveError("GOOGLE_KEY_INVALID");
    }
    privateKeyEnc = encryptSecret(pem);
  } else if (existing?.privateKeyEnc) {
    privateKeyEnc = existing.privateKeyEnc;
  } else {
    return saveError("GOOGLE_KEY_REQUIRED");
  }

  // Het secret van de OAuth-client volgt hetzelfde patroon als de private key:
  // leeg laten houdt het bestaande. De client-id zelf is geen geheim.
  let oauthClientSecretEnc = existing?.oauthClientSecretEnc;
  if (p.oauthClientSecret) oauthClientSecretEnc = encryptSecret(p.oauthClientSecret);

  const value: StoredGoogle = {
    domain: p.domain,
    subject: p.subject,
    clientEmail: p.clientEmail,
    privateKeyEnc,
    oauthClientId: p.oauthClientId ?? existing?.oauthClientId,
    oauthClientSecretEnc,
    fullOrgUnit: p.fullOrgUnit,
    restrictedOrgUnit: p.restrictedOrgUnit,
    aliasSenderOrgUnit: p.aliasSenderOrgUnit,
    driveSubject: p.driveSubject,
    // Een uitgevinkte checkbox stuurt niets mee. Standaard dus uit, en dat is
    // de bedoeling: de koppeling opzetten mag nooit vanzelf een melding op het
    // scherm van elk praesidiumlid zetten.
    linkGateEnabled: p.linkGateEnabled === "on",
  };

  await prisma.setting.upsert({
    where: { key: GOOGLE_SETTING_KEY },
    create: { key: GOOGLE_SETTING_KEY, value: value as unknown as Prisma.InputJsonValue },
    update: { value: value as unknown as Prisma.InputJsonValue },
  });

  await logAudit({
    action: "update",
    entity: "itConfig",
    target: "Google Workspace",
    // Nooit de sleutel zelf in het logboek; enkel dát er gewijzigd is.
    summary: `Google-configuratie bijgewerkt (${value.domain})`,
  });

  forgetGoogleGateState();
  revalidatePath("/admin/it");
  revalidatePath("/admin/groepsadressen");
  revalidatePath("/admin/bestuursorgaan");
  return saveOk();
}

// ---- AI-vertaling (vLLM / Open WebUI) ---------------------------------------

/**
 * Bewaart de AI-vertaalconfiguratie in de `Setting`-tabel. De API-sleutel wordt
 * versleuteld opgeslagen; leeg laten behoudt de bestaande sleutel (of schakelt
 * over op zonder sleutel als `clearApiKey` aangevinkt is).
 */
export async function saveAiConfigAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requireSuperAdmin();

  const apiUrlRaw = ((formData.get("apiUrl") as string) ?? "").trim().replace(/\/+$/, "");
  const modelRaw = ((formData.get("model") as string) ?? "").trim();
  const apiKeyRaw = ((formData.get("apiKey") as string) ?? "").trim();
  const clearApiKey = formData.get("clearApiKey") === "on";

  if (apiUrlRaw) {
    try {
      const u = new URL(apiUrlRaw);
      if (u.protocol !== "http:" && u.protocol !== "https:") return saveError("INVALID_URL");
    } catch {
      return saveError("INVALID_URL");
    }
  }

  const existingRow = await prisma.setting.findUnique({ where: { key: AI_SETTING_KEY } });
  const existing = (existingRow?.value ?? null) as unknown as StoredAiConfig | null;

  let apiKeyEnc: string | undefined;
  if (clearApiKey) {
    apiKeyEnc = undefined;
  } else if (apiKeyRaw) {
    apiKeyEnc = encryptSecret(apiKeyRaw);
  } else {
    apiKeyEnc = existing?.apiKeyEnc;
  }

  const value: StoredAiConfig = {
    apiUrl: apiUrlRaw || undefined,
    model: modelRaw || DEFAULT_AI_MODEL,
    apiKeyEnc,
  };

  await prisma.setting.upsert({
    where: { key: AI_SETTING_KEY },
    create: { key: AI_SETTING_KEY, value: value as unknown as Prisma.InputJsonValue },
    update: { value: value as unknown as Prisma.InputJsonValue },
  });

  await logAudit({
    action: "update",
    entity: "itConfig",
    target: "External LLM",
    summary: value.apiUrl
      ? `Externe LLM-configuratie bijgewerkt (${value.apiUrl}, model ${value.model})`
      : "Externe LLM-koppeling uitgeschakeld",
  });

  revalidatePath("/admin", "layout");
  return saveOk();
}

/** Test de opgeslagen AI-configuratie met een korte proefvertaling. */
export async function testAiConnectionAction(): Promise<
  { ok: true; model: string; sample: string } | { ok: false; error: AiTranslateErrorCode; detail?: string }
> {
  await requireSuperAdmin();
  const cfg = await getAiConfig();
  if (!cfg.apiUrl) return { ok: false, error: "NOT_CONFIGURED" };
  const translator = new AiTranslator(cfg, { timeoutMs: 45_000 });
  return translator.testConnection();
}

// ---- "Wat vroegen ze?" ------------------------------------------------------

/** Zet "Wat vroegen ze?" (de examenvragen in de app en op Burgieclan) aan of uit. Geldt meteen. */
export async function saveExamRecallAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireSuperAdmin();

  const on = formData.get("on") === "true";
  await switchExamRecall(on);
  await logAudit({ action: "update", entity: "examRecall", target: "Wat vroegen ze?", summary: on ? "aangezet" : "uitgezet" });

  revalidatePath("/[locale]/admin/it", "page");
  return saveOk();
}
