import "server-only";

import { VaultError, field } from "./client";

/**
 * De admin-API van Vaultwarden (`/admin`), voor wat het botaccount niet mag:
 * een account verwijderen.
 *
 * Waarom dat nodig is: iemand die zijn master password vergeten is, raakt niet
 * meer in zijn kluis, en de weg die Bitwarden zelf aanbiedt ("account
 * verwijderen" vanaf het aanmeldscherm) stuurt een mail. Onze Vaultwarden heeft
 * geen SMTP, dus die weg antwoordt enkel "contact the administrator". Het
 * botaccount is eigenaar van de organisatie, maar dat geeft geen macht over een
 * account zelf: daarvoor is het `ADMIN_TOKEN` nodig.
 *
 * Twee dingen die je hier moet weten:
 *
 * - **Er is geen bearer-token.** De admin-API kent enkel de cookie `VW_ADMIN`,
 *   die je krijgt door het token als formulier naar `POST /admin` te sturen. Die
 *   cookie is een JWT die 20 minuten geldt (`ADMIN_SESSION_LIFETIME`); we
 *   bewaren hem per proces, want het aanmelden heeft een rate limit (standaard
 *   drie keer per vijf minuten per IP), en alle aanvragen van de site komen van
 *   hetzelfde IP.
 * - **De POST-routes eisen `content-type: application/json`**, ook zonder body.
 *   Zonder die header valt de route niet en krijg je een 404.
 *
 * Zie `docs/wachtwoorden.md`.
 */

export type AdminConfig = { url: string; token: string };

const TIMEOUT_MS = 15_000;
/** Iets korter dan de 20 minuten van Vaultwarden, zodat hij nooit onderweg verloopt. */
const SESSION_MS = 15 * 60_000;

const sessions = new Map<string, { cookie: string; expiresAt: number }>();

function cacheKey(cfg: AdminConfig): string {
  return `${cfg.url}\n${cfg.token}`;
}

async function login(cfg: AdminConfig): Promise<string> {
  const cached = sessions.get(cacheKey(cfg));
  if (cached && cached.expiresAt > Date.now()) return cached.cookie;

  const res = await fetch(`${cfg.url}/admin`, {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: cfg.token }).toString(),
    redirect: "manual",
    cache: "no-store",
  });
  if (res.status === 429) {
    throw new VaultError("Te veel aanmeldpogingen bij de kluis; probeer over vijf minuten opnieuw.", 429, null);
  }
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0]!)
    .find((c) => c.startsWith("VW_ADMIN="));
  if (!cookie) {
    // Een fout token geeft 401, een kluis zonder ADMIN_TOKEN een 200 met de
    // tekst "The admin panel is disabled". In beide gevallen geen cookie.
    throw new VaultError(
      res.status === 401
        ? "Het admin-token wordt geweigerd door de kluis."
        : "De kluis gaf geen adminsessie terug; staat ADMIN_TOKEN aan?",
      res.status,
      null,
    );
  }
  sessions.set(cacheKey(cfg), { cookie, expiresAt: Date.now() + SESSION_MS });
  return cookie;
}

async function adminRequest(
  cfg: AdminConfig,
  method: "GET" | "POST",
  path: string,
  retry = true,
): Promise<unknown> {
  const res = await fetch(`${cfg.url}/admin${path}`, {
    method,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      cookie: await login(cfg),
      ...(method === "POST" ? { "content-type": "application/json" } : {}),
    },
    redirect: "manual",
    cache: "no-store",
  });

  if (res.status === 401 && retry) {
    // Sessie verlopen of het token gewijzigd: één keer opnieuw aanmelden.
    sessions.delete(cacheKey(cfg));
    return adminRequest(cfg, method, path, false);
  }

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  if (!res.ok) {
    const message =
      field<string>(parsed, "message") ??
      field<string>(field(parsed, "errorModel"), "message") ??
      `Kluis gaf ${res.status} op ${method} /admin${path}.`;
    throw new VaultError(message, res.status, parsed);
  }
  return parsed;
}

export type VaultAccount = {
  id: string;
  email: string;
  name: string;
  /** Uitgenodigd maar nog nooit aangemeld: er is nog geen master password. */
  invitedOnly: boolean;
  /** "2026-11-29 10:51:51 CET", zoals Vaultwarden het opmaakt; null = nooit. */
  lastActive: string | null;
  /** Aantal organisaties waarin het account bevestigd is. */
  organizations: number;
};

/**
 * Alle accounts in de kluis. De API geeft per account ook de versleutelde
 * sleutels mee; die laten we hier vallen, zodat ze nooit verder reizen.
 */
export async function listAccounts(cfg: AdminConfig): Promise<VaultAccount[]> {
  const res = await adminRequest(cfg, "GET", "/users");
  const list = Array.isArray(res) ? res : [];
  return list.map((raw) => ({
    id: field<string>(raw, "id")!,
    email: (field<string>(raw, "email") ?? "").trim().toLowerCase(),
    name: field<string>(raw, "name") ?? "",
    // `_status` 1 is Invited: een account zonder wachtwoordhash.
    invitedOnly: field<number>(raw, "_status") === 1,
    lastActive: field<string>(raw, "lastActive") ?? null,
    organizations: (field<unknown[]>(raw, "organizations") ?? []).length,
  }));
}

/** Eén account op id, of `null` wanneer het niet (meer) bestaat. */
export async function getAccount(cfg: AdminConfig, id: string): Promise<VaultAccount | null> {
  const accounts = await listAccounts(cfg);
  return accounts.find((a) => a.id === id) ?? null;
}

/**
 * Verwijdert het account en alles wat eraan hangt: de persoonlijke kluis, de
 * lidmaatschappen van organisaties, de koppeling met SSO en de apparaten.
 * Gedeelde items van de organisatie blijven staan; die zijn van de organisatie.
 */
export async function deleteAccount(cfg: AdminConfig, id: string): Promise<void> {
  await adminRequest(cfg, "POST", `/users/${encodeURIComponent(id)}/delete`);
}
