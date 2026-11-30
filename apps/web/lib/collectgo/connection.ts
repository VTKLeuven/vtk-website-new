import "server-only";

import { randomUUID } from "node:crypto";
import { prisma } from "@vtk/db";
import { decryptSecret, encryptSecret } from "@/lib/secrets";
import type { B2cSettings } from "./b2c";
import { pruneJar, type CookieJar } from "./jar";

/**
 * De verbinding met het Xtra-profiel van de kring: het account (in
 * `collectgo.config`) en de toestand van de sessie (in `collectgo.state`).
 *
 * Wat geheim is, staat versleuteld met `encryptSecret` (sleutel afgeleid van
 * `BETTER_AUTH_SECRET`): het wachtwoord, en de cookies plus een lopende
 * aanmelding, want met die cookies kan je de kastickets van de kring lezen.
 * Beide sleutels staan bewust niet in de allowlist van de MCP-server
 * (`lib/mcp/read.ts`) en niet in de fixtures.
 */

export const COLLECTGO_CONFIG_KEY = "collectgo.config";
export const COLLECTGO_STATE_KEY = "collectgo.state";
const COLLECTGO_LOCK_KEY = "collectgo.lock";

type StoredConfig = { email?: string; passwordEnc?: string; codeMailbox?: string };

export type CollectGoConfig = {
  /** Het mailadres van het Xtra-account; ook waar de verificatiecode heen gaat. */
  email: string;
  /** Leeg als nog niemand het invulde. */
  password: string;
  /**
   * De mailbox waar de site de verificatiecode leest via Gmail. Leeg = het
   * beheerdersaccount van de Google-koppeling (zie `lib/collectgo/mailCode.ts`).
   */
  codeMailbox: string;
};

export async function getCollectGoConfig(): Promise<CollectGoConfig> {
  const row = await prisma.setting.findUnique({ where: { key: COLLECTGO_CONFIG_KEY } });
  const stored = (row?.value ?? {}) as StoredConfig;
  let password = "";
  if (stored.passwordEnc) {
    try {
      password = decryptSecret(stored.passwordEnc);
    } catch {
      // Een gewijzigde BETTER_AUTH_SECRET maakt het onleesbaar; dan is het
      // gewoon opnieuw in te vullen, en het scherm zegt dat het ontbreekt.
      password = "";
    }
  }
  return { email: stored.email ?? "", password, codeMailbox: stored.codeMailbox ?? "" };
}

/** Bewaart het account. Een leeg wachtwoord laat het bestaande staan. */
export async function saveCollectGoConfig(input: { email: string; password: string; codeMailbox: string }): Promise<void> {
  const row = await prisma.setting.findUnique({ where: { key: COLLECTGO_CONFIG_KEY } });
  const stored = (row?.value ?? {}) as StoredConfig;
  const value: StoredConfig = {
    email: input.email,
    passwordEnc: input.password ? encryptSecret(input.password) : stored.passwordEnc,
    codeMailbox: input.codeMailbox || undefined,
  };
  await prisma.setting.upsert({
    where: { key: COLLECTGO_CONFIG_KEY },
    create: { key: COLLECTGO_CONFIG_KEY, value },
    update: { value },
  });
}

/**
 * Een aanmelding die op een code wacht. De B2C-transactie (`settings`) hoort
 * bij de cookies in dezelfde jar; samen bewaard, samen versleuteld.
 */
export type PendingLogin = {
  /** De stap die op de code uit de mail wacht. Een sms-code bestaat hier niet: de site laat er nooit een vertrekken. */
  settings: B2cSettings;
  /** Epoch-ms: wanneer de code gevraagd werd. Een mail van vóór dit moment is een oude code. */
  requestedAt: number;
};

export type ConnectionStatus =
  /** Nooit aangemeld, of het account staat niet ingevuld. */
  | "NOT_CONNECTED"
  | "CONNECTED"
  /** De sessie is verlopen en de site raakt er zelf niet meer in. */
  | "NEEDS_LOGIN"
  /** Een aanmelding wacht op de code uit de mail, die de site niet zelf kon lezen. */
  | "WAITING_FOR_CODE";

export type ConnectionState = {
  status: ConnectionStatus;
  jar: CookieJar;
  pending: PendingLogin | null;
  /** Epoch-ms van de laatste geslaagde aanmelding. */
  lastLoginAt: number | null;
  /** De laatste poging om de lijst op te halen, geslaagd of niet. */
  lastSyncAt: number | null;
  lastSyncOkAt: number | null;
  /** De laatste keer dat de achtergrondtaak zelf probeerde aan te melden. */
  lastAutoLoginAt: number | null;
  /** Wat er de laatste keer misliep, in mensentaal; null als alles goed ging. */
  lastError: string | null;
  /** Hoeveel kastickets de laatste ronde binnenhaalde. */
  lastImported: number;
};

type StoredState = Omit<ConnectionState, "jar" | "pending"> & { secretEnc?: string };

const EMPTY_STATE: ConnectionState = {
  status: "NOT_CONNECTED",
  jar: [],
  pending: null,
  lastLoginAt: null,
  lastSyncAt: null,
  lastSyncOkAt: null,
  lastAutoLoginAt: null,
  lastError: null,
  lastImported: 0,
};

/** Hoe lang een gevraagde code geldig blijft. Xtra zegt een uur; de transactie van B2C houdt het korter. */
export const PENDING_LOGIN_TTL_MS = 30 * 60 * 1000;

export async function getConnectionState(): Promise<ConnectionState> {
  const row = await prisma.setting.findUnique({ where: { key: COLLECTGO_STATE_KEY } });
  if (!row) return { ...EMPTY_STATE };
  const stored = row.value as unknown as StoredState;
  let jar: CookieJar = [];
  let pending: PendingLogin | null = null;
  if (stored.secretEnc) {
    try {
      const secret = JSON.parse(decryptSecret(stored.secretEnc)) as { jar?: CookieJar; pending?: PendingLogin | null };
      jar = Array.isArray(secret.jar) ? secret.jar : [];
      pending = secret.pending ?? null;
    } catch {
      jar = [];
      pending = null;
    }
  }
  const state: ConnectionState = { ...EMPTY_STATE, ...stored, jar, pending };
  // Een vervallen code is geen wachtende aanmelding meer: dan moet er opnieuw
  // aangemeld worden, en dat moet het scherm ook zo zeggen.
  if (state.status === "WAITING_FOR_CODE" && (!pending || Date.now() - pending.requestedAt > PENDING_LOGIN_TTL_MS)) {
    state.status = "NEEDS_LOGIN";
    state.pending = null;
  }
  return state;
}

export async function saveConnectionState(state: ConnectionState): Promise<void> {
  const { jar, pending, ...rest } = state;
  const value: StoredState = {
    ...rest,
    secretEnc: encryptSecret(JSON.stringify({ jar: pruneJar(jar), pending })),
  };
  await prisma.setting.upsert({
    where: { key: COLLECTGO_STATE_KEY },
    create: { key: COLLECTGO_STATE_KEY, value: value as object },
    update: { value: value as object },
  });
}

/**
 * Eén gesprek met Xtra tegelijk. De achtergrondtaak en een beheerder die op
 * "Aanmelden" klikt, mogen niet elk met dezelfde cookies een aanmelding
 * beginnen: de tweede maakt de transactie van de eerste ongeldig, en een
 * gevraagde code klopt dan niet meer.
 *
 * Een lease in `Setting` en geen advisory lock: Prisma neemt per query een
 * andere verbinding uit de pool, en een sessielock zou op een andere
 * verbinding vrijgegeven worden dan waar hij genomen werd. De lease vervalt
 * vanzelf, zodat een gecrashte ronde niets blijvend vastzet.
 */
export async function withConnectionLock<T>(
  ttlMs: number,
  run: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false }> {
  const owner = randomUUID();
  const now = Date.now();
  const value = JSON.stringify({ until: now + ttlMs, owner });
  const taken = await prisma.$queryRaw<Array<{ key: string }>>`
    INSERT INTO "Setting" ("key", "value", "updatedAt")
    VALUES (${COLLECTGO_LOCK_KEY}, ${value}::jsonb, now())
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = now()
    WHERE COALESCE(("Setting"."value"->>'until')::bigint, 0) < ${now}
    RETURNING "key"`;
  if (taken.length === 0) return { ok: false };
  try {
    return { ok: true, value: await run() };
  } finally {
    await prisma.$executeRaw`
      UPDATE "Setting" SET "value" = jsonb_build_object('until', 0), "updatedAt" = now()
      WHERE "key" = ${COLLECTGO_LOCK_KEY} AND "value"->>'owner' = ${owner}`;
  }
}
