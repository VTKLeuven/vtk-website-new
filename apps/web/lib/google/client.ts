import "server-only";

import jwt from "jsonwebtoken";
import type { GoogleConfig } from "./config";
import { fakeGoogleFetch, googleFakeEnabled } from "./fake";

/**
 * De Google Admin SDK, getypeerd en beperkt tot wat we effectief gebruiken.
 *
 * Drie dingen die je moet weten voor je hier iets toevoegt:
 *
 * - **We authenticeren als service-account met domain-wide delegation.** De
 *   sleutel tekent een JWT die we bij Google inruilen voor een access token, en
 *   `sub` is de beheerder die we impersonateren. Zonder die `sub` mag een
 *   service-account niets in de Directory: je krijgt dan een 401 met
 *   `unauthorized_client`, wat eruitziet als een fout in de sleutel maar het
 *   ontbreken van de delegatie is.
 * - **Groups Settings is een aparte API** (`groupssettings.googleapis.com`) met
 *   een eigen scope. Wie mag posten en of externe leden toegelaten zijn, staat
 *   daar en niet op het `Group`-object van de Directory API.
 * - **Een 404 is vaak een antwoord, geen fout.** Een groep die nog niet bestaat
 *   hoort `null` te geven, zodat de sync ze kan aanmaken.
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const DIRECTORY = "https://admin.googleapis.com/admin/directory/v1";
const GROUPS_SETTINGS = "https://www.googleapis.com/groups/v1/groups";
const DRIVE = "https://www.googleapis.com/drive/v3";

/**
 * Hoe lang één aanroep naar Google mag duren. Zonder grens wacht `fetch` tot vijf
 * minuten, en de sync van de groepsadressen staat zolang stil.
 */
const GOOGLE_TIMEOUT_MS = 30_000;

/**
 * Scopes voor het service-account, aangeroepen als de beheerder uit de config.
 * `admin.directory.user` (schrijven) is nodig om accounts aan te maken en om
 * iemand tussen organisatie-eenheden te verplaatsen.
 */
export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/admin.directory.group",
  "https://www.googleapis.com/auth/admin.directory.group.member",
  "https://www.googleapis.com/auth/admin.directory.user",
  "https://www.googleapis.com/auth/admin.directory.user.alias",
  "https://www.googleapis.com/auth/apps.groups.settings",
].join(" ");

/**
 * Scopes voor de Gmail-instellingen van één lid (afzenderadres, doorsturen).
 *
 * Die calls lopen **als dat lid**, niet als de beheerder: Gmail-instellingen
 * bestaan per postbus. Daarom een aparte tokenaanvraag met een andere `sub`, en
 * daarom moeten deze scopes ook los toegekend worden in de delegatie. Vergeet je
 * dat, dan werkt de rest gewoon en falen enkel deze twee dingen.
 */
export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.settings.basic",
  "https://www.googleapis.com/auth/gmail.settings.sharing",
].join(" ");

/**
 * Scope voor het lezen van de BO-map (`lib/bo/scan.ts`): mappen, namen en de
 * inhoud van de budgetten en resultaten.
 *
 * Ook dit is een aparte tokenaanvraag, als het account uit `driveSubject` en
 * niet als de beheerder: een beheerdersrol geeft geen toegang tot de bestanden
 * van een gedeelde drive waar je geen lid van bent. Staat de scope niet in de
 * delegatie, dan faalt enkel de BO-scan, niet de groepssync; zet hem dus nooit
 * in `GOOGLE_SCOPES`, anders ligt alles stil tot iemand de delegatie aanpast.
 */
export const DRIVE_SCOPES = "https://www.googleapis.com/auth/drive.readonly";

/**
 * Scope om het logboek van de Admin console te lezen, voor het terugzetten van
 * organisatie-eenheden (/admin/groepsadressen/organisatie-eenheden). Een eigen
 * tokenaanvraag, net als Drive: staat de scope niet in de delegatie, dan faalt
 * enkel dat scherm en niet de groepssync.
 */
export const REPORTS_SCOPES = "https://www.googleapis.com/auth/admin.reports.audit.readonly";

/**
 * Scopes om de chatruimtes van het domein te beheren (Google Admin ›
 * Chatruimtes), met `useAdminAccess`: als de beheerder uit `subject`, op elke
 * ruimte van het domein, ook waar die zelf geen lid van is.
 *
 * Eigen tokenaanvragen, zoals Drive: staan ze niet in de delegatie, dan faalt
 * enkel dat scherm. Verwijderen heeft een aparte scope (`chat.admin.delete`,
 * door Google "restricted" genoemd), zodat wie die niet wil delegeren, wel kan
 * bekijken en beheren maar niet verwijderen.
 */
export const CHAT_SCOPES = [
  "https://www.googleapis.com/auth/chat.admin.spaces",
  "https://www.googleapis.com/auth/chat.admin.memberships",
].join(" ");
export const CHAT_DELETE_SCOPES = "https://www.googleapis.com/auth/chat.admin.delete";

export class GoogleError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
    this.name = "GoogleError";
  }
}

type TokenCache = { token: string; expiresAt: number };

/**
 * Scope om de verificatiecode van Xtra uit een mailbox te lezen
 * (`lib/collectgo/mailCode.ts`). Een eigen tokenaanvraag, net als Drive: staat
 * de scope niet in de delegatie, dan faalt enkel het automatisch aanmelden bij
 * Xtra, en typt een beheerder de code zelf in.
 */
export const GMAIL_READ_SCOPES = "https://www.googleapis.com/auth/gmail.readonly";

// Per proces gecachet: een token is een uur geldig, en een nieuwe JWT-uitwisseling
// per aanroep zou elke sync tientallen round-trips extra kosten.
const tokens = new Map<string, TokenCache>();

function cacheKey(cfg: GoogleConfig, subject: string, scope: string): string {
  return `${cfg.clientEmail}|${subject}|${scope}`;
}

async function accessToken(
  cfg: GoogleConfig,
  subject: string = cfg.subject,
  scope: string = GOOGLE_SCOPES,
): Promise<string> {
  const key = cacheKey(cfg, subject, scope);
  const cached = tokens.get(key);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  const now = Math.floor(Date.now() / 1000);
  let assertion: string;
  try {
    assertion = jwt.sign(
      {
        iss: cfg.clientEmail,
        sub: subject,
        scope,
        aud: TOKEN_URL,
        iat: now,
        exp: now + 3600,
      },
      cfg.privateKey,
      { algorithm: "RS256" },
    );
  } catch (err) {
    // Een kapotte PEM faalt hier, nog voor er een request vertrekt. Dat is een
    // configuratiefout en geen storing bij Google; zeg dat ook zo.
    throw new GoogleError(
      `De private key van het service-account is onbruikbaar: ${err instanceof Error ? err.message : String(err)}`,
      0,
      null,
    );
  }

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  } | null;

  if (!res.ok || !body?.access_token) {
    const detail = body?.error_description ?? body?.error ?? "onbekende fout";
    throw new GoogleError(`Aanmelden bij Google is mislukt: ${detail}`, res.status, body);
  }

  tokens.set(key, {
    token: body.access_token,
    expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
  });
  return body.access_token;
}

/** Gooit het gecachete token weg; gebruikt na een 401. */
function forgetToken(cfg: GoogleConfig, subject: string, scope: string): void {
  tokens.delete(cacheKey(cfg, subject, scope));
}

/** Als welke gebruiker en met welke scopes een aanroep loopt. */
type As = { subject?: string; scope?: string };

/** Een aanroep met token, en bij een 401 één keer opnieuw met een vers token. */
async function authorizedFetch(
  cfg: GoogleConfig,
  method: string,
  url: string,
  body: unknown,
  as: As,
): Promise<Response> {
  // Lokaal, met GOOGLE_FAKE=1: geen Google, maar een JSON-bestand (`fake.ts`).
  // Alles boven deze regel is de echte code.
  if (googleFakeEnabled()) return fakeGoogleFetch(method, url, body);

  const subject = as.subject ?? cfg.subject;
  const scope = as.scope ?? GOOGLE_SCOPES;
  const send = async () =>
    fetch(url, {
      method,
      signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
      headers: {
        authorization: `Bearer ${await accessToken(cfg, subject, scope)}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });

  const res = await send();
  if (res.status !== 401) return res;
  // Token ingetrokken of verlopen: één keer opnieuw, dan pas opgeven.
  forgetToken(cfg, subject, scope);
  return send();
}

async function request<T>(
  cfg: GoogleConfig,
  method: string,
  url: string,
  body?: unknown,
  as: As = {},
): Promise<T | null> {
  const res = await authorizedFetch(cfg, method, url, body, as);

  // Een onbestaande groep of een lid dat er al niet meer in zit is geen storing.
  if (res.status === 404) return null;

  const text = await res.text();
  const parsed: unknown = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const message =
      (parsed as { error?: { message?: string } } | null)?.error?.message ??
      `${res.status} ${res.statusText}`;
    throw new GoogleError(message, res.status, parsed);
  }
  return (parsed ?? null) as T | null;
}

// -----------------------------------------------------------------------------
// Groepen
// -----------------------------------------------------------------------------

export type GoogleGroup = {
  id: string;
  email: string;
  name: string;
  description?: string;
  /** Aantal directe leden, als string zoals Google het teruggeeft. */
  directMembersCount?: string;
  /** Andere adressen van dezelfde groep. */
  aliases?: string[];
};

export async function getGroup(cfg: GoogleConfig, key: string): Promise<GoogleGroup | null> {
  return request<GoogleGroup>(cfg, "GET", `${DIRECTORY}/groups/${encodeURIComponent(key)}`);
}

export async function createGroup(
  cfg: GoogleConfig,
  input: { email: string; name: string; description?: string },
): Promise<GoogleGroup> {
  const created = await request<GoogleGroup>(cfg, "POST", `${DIRECTORY}/groups`, input);
  if (!created) throw new GoogleError("Google gaf geen groep terug bij het aanmaken.", 0, null);
  return created;
}

export async function updateGroup(
  cfg: GoogleConfig,
  key: string,
  input: { name?: string; description?: string },
): Promise<void> {
  await request(cfg, "PUT", `${DIRECTORY}/groups/${encodeURIComponent(key)}`, input);
}

/**
 * Verwijdert een groep in Google, met haar aliassen en het archief van haar
 * berichten. Een groep die er al niet meer is, geeft `false` en geen fout:
 * dat is de toestand die we wilden.
 *
 * Enkel aangeroepen vanuit een expliciete keuze van een beheerder op
 * /admin/groepsadressen, nooit door de sync. Zie docs/design-decisions.md.
 */
export async function deleteGroup(cfg: GoogleConfig, key: string): Promise<boolean> {
  const res = await authorizedFetch(
    cfg,
    "DELETE",
    `${DIRECTORY}/groups/${encodeURIComponent(key)}`,
    undefined,
    {},
  );
  if (res.status === 404) return false;
  if (!res.ok) {
    const parsed = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new GoogleError(parsed?.error?.message ?? `${res.status} ${res.statusText}`, res.status, parsed);
  }
  return true;
}

/** Alle groepen van het domein, voor het koppelscherm. */
export async function listGroups(cfg: GoogleConfig): Promise<GoogleGroup[]> {
  const out: GoogleGroup[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ domain: cfg.domain, maxResults: "200" });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await request<{ groups?: GoogleGroup[]; nextPageToken?: string }>(
      cfg,
      "GET",
      `${DIRECTORY}/groups?${params.toString()}`,
    );
    out.push(...(page?.groups ?? []));
    pageToken = page?.nextPageToken;
  } while (pageToken);
  return out;
}

/**
 * Een extra adres op een groep. Een alias die er al op staat, is goed (409);
 * een alias die bij een ander adres hoort, geeft wel een fout.
 */
export async function addGroupAlias(cfg: GoogleConfig, groupKey: string, alias: string): Promise<void> {
  try {
    await request(cfg, "POST", `${DIRECTORY}/groups/${encodeURIComponent(groupKey)}/aliases`, { alias });
  } catch (err) {
    if (err instanceof GoogleError && err.status === 409) {
      // 409 zegt enkel "bestaat al": staat ze op deze groep, dan is dat goed.
      const group = await getGroup(cfg, groupKey);
      if (group?.aliases?.some((existing) => existing.toLowerCase() === alias.toLowerCase())) return;
    }
    throw err;
  }
}

/** Haalt een alias van een groep. Een alias die er al niet meer is, is goed. */
export async function removeGroupAlias(cfg: GoogleConfig, groupKey: string, alias: string): Promise<void> {
  await request(
    cfg,
    "DELETE",
    `${DIRECTORY}/groups/${encodeURIComponent(groupKey)}/aliases/${encodeURIComponent(alias)}`,
  );
}

// -----------------------------------------------------------------------------
// Leden
// -----------------------------------------------------------------------------

export type GoogleMember = {
  id: string;
  email: string;
  /** OWNER, MANAGER of MEMBER. Wij beheren enkel MEMBER. */
  role: "OWNER" | "MANAGER" | "MEMBER";
  /** USER, GROUP, CUSTOMER of EXTERNAL. */
  type: string;
  status?: string;
};

export async function listMembers(cfg: GoogleConfig, groupKey: string): Promise<GoogleMember[]> {
  const out: GoogleMember[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ maxResults: "200" });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await request<{ members?: GoogleMember[]; nextPageToken?: string }>(
      cfg,
      "GET",
      `${DIRECTORY}/groups/${encodeURIComponent(groupKey)}/members?${params.toString()}`,
    );
    out.push(...(page?.members ?? []));
    pageToken = page?.nextPageToken;
  } while (pageToken);
  // Een lid zonder adres (een verwijderd account) kunnen we nergens mee
  // vergelijken; laat het staan in plaats van erover te struikelen.
  return out.filter((m) => Boolean(m.email));
}

export async function addMember(
  cfg: GoogleConfig,
  groupKey: string,
  email: string,
): Promise<void> {
  try {
    await request(cfg, "POST", `${DIRECTORY}/groups/${encodeURIComponent(groupKey)}/members`, {
      email,
      role: "MEMBER",
    });
  } catch (err) {
    // 409 = zit er al in. Dat is precies de toestand die we wilden bereiken.
    if (err instanceof GoogleError && err.status === 409) return;
    throw err;
  }
}

export async function removeMember(
  cfg: GoogleConfig,
  groupKey: string,
  memberKey: string,
): Promise<void> {
  await request(
    cfg,
    "DELETE",
    `${DIRECTORY}/groups/${encodeURIComponent(groupKey)}/members/${encodeURIComponent(memberKey)}`,
  );
}

// -----------------------------------------------------------------------------
// Groepsinstellingen (aparte API)
// -----------------------------------------------------------------------------

export type GoogleGroupSettings = {
  whoCanPostMessage?: string;
  allowExternalMembers?: string;
  whoCanJoin?: string;
  whoCanViewGroup?: string;
  whoCanContactOwner?: string;
  whoCanViewMembership?: string;
  whoCanModerateMembers?: string;
  messageModerationLevel?: string;
};

export async function getGroupSettings(
  cfg: GoogleConfig,
  groupEmail: string,
): Promise<GoogleGroupSettings | null> {
  return request<GoogleGroupSettings>(
    cfg,
    "GET",
    `${GROUPS_SETTINGS}/${encodeURIComponent(groupEmail)}?alt=json`,
  );
}

export async function patchGroupSettings(
  cfg: GoogleConfig,
  groupEmail: string,
  settings: GoogleGroupSettings,
): Promise<void> {
  await request(
    cfg,
    "PATCH",
    `${GROUPS_SETTINGS}/${encodeURIComponent(groupEmail)}?alt=json`,
    settings,
  );
}

// -----------------------------------------------------------------------------
// Gebruikers (alleen lezen, voor het koppelscherm)
// -----------------------------------------------------------------------------

export type GoogleUser = {
  id: string;
  primaryEmail: string;
  name?: { givenName?: string; familyName?: string; fullName?: string };
  suspended?: boolean;
  orgUnitPath?: string;
  /** Nodig om te weten of een voorgesteld adres al bezet is. */
  aliases?: string[];
};

export async function listUsers(cfg: GoogleConfig): Promise<GoogleUser[]> {
  const out: GoogleUser[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      domain: cfg.domain,
      maxResults: "200",
      orderBy: "email",
      // `full` en niet `basic`: we hebben de aliassen nodig om te zien of een
      // voorgesteld adres al bezet is. Een alias van iemand anders levert
      // anders pas bij het aanmaken een 409 op.
      projection: "full",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await request<{ users?: GoogleUser[]; nextPageToken?: string }>(
      cfg,
      "GET",
      `${DIRECTORY}/users?${params.toString()}`,
    );
    out.push(...(page?.users ?? []));
    pageToken = page?.nextPageToken;
  } while (pageToken);
  return out;
}


/**
 * Elk account, maar enkel wat een overzicht nodig heeft: adres, naam, OU en of
 * het geschorst is. Met `fields` en 500 per pagina in plaats van 200 met alles
 * erbij; dat maakt van een tiental zware aanroepen er een paar lichte, en dat
 * merk je op /admin/groepsadressen/organisatie-eenheden bij elke keer laden.
 * Geen aliassen: wie die nodig heeft, gebruikt `listUsers`.
 */
export async function listUsersLite(cfg: GoogleConfig): Promise<GoogleUser[]> {
  const out: GoogleUser[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      domain: cfg.domain,
      maxResults: "500",
      orderBy: "email",
      projection: "basic",
      fields: "nextPageToken,users(id,primaryEmail,name/fullName,suspended,orgUnitPath)",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await request<{ users?: GoogleUser[]; nextPageToken?: string }>(
      cfg,
      "GET",
      `${DIRECTORY}/users?${params.toString()}`,
    );
    out.push(...(page?.users ?? []));
    pageToken = page?.nextPageToken;
  } while (pageToken);
  return out;
}

export async function getUser(cfg: GoogleConfig, key: string): Promise<GoogleUser | null> {
  return request<GoogleUser>(cfg, "GET", `${DIRECTORY}/users/${encodeURIComponent(key)}`);
}

/**
 * Maakt een account aan.
 *
 * `changePasswordAtNextLogin` staat altijd aan: het wachtwoord dat wij genereren
 * is een doorgeefwachtwoord, geen wachtwoord om mee te leven.
 */
export async function createUser(
  cfg: GoogleConfig,
  input: {
    primaryEmail: string;
    givenName: string;
    familyName: string;
    password: string;
    orgUnitPath?: string;
  },
): Promise<GoogleUser> {
  const created = await request<GoogleUser>(cfg, "POST", `${DIRECTORY}/users`, {
    primaryEmail: input.primaryEmail,
    name: { givenName: input.givenName, familyName: input.familyName },
    password: input.password,
    changePasswordAtNextLogin: true,
    ...(input.orgUnitPath ? { orgUnitPath: input.orgUnitPath } : {}),
  });
  if (!created) {
    throw new GoogleError("Google gaf geen account terug bij het aanmaken.", 0, null);
  }
  return created;
}

/** Verplaatst iemand naar een andere organisatie-eenheid. */
export async function moveUser(
  cfg: GoogleConfig,
  key: string,
  orgUnitPath: string,
): Promise<void> {
  await request(cfg, "PUT", `${DIRECTORY}/users/${encodeURIComponent(key)}`, { orgUnitPath });
}

/**
 * Schorst een account of heft de schorsing op. Een geschorst account kan niet
 * aanmelden en ontvangt geen mail meer, maar het adres en de mailbox blijven
 * bestaan; dat is waarom we schorsen en nooit verwijderen.
 */
export async function setUserSuspended(
  cfg: GoogleConfig,
  key: string,
  suspended: boolean,
): Promise<void> {
  await request(cfg, "PUT", `${DIRECTORY}/users/${encodeURIComponent(key)}`, { suspended });
}

/** Haalt een alias van een account. Een alias die er al niet meer is, is goed. */
export async function removeAlias(cfg: GoogleConfig, key: string, alias: string): Promise<void> {
  await request(
    cfg,
    "DELETE",
    `${DIRECTORY}/users/${encodeURIComponent(key)}/aliases/${encodeURIComponent(alias)}`,
  );
}

export async function addAlias(cfg: GoogleConfig, key: string, alias: string): Promise<void> {
  try {
    await request(cfg, "POST", `${DIRECTORY}/users/${encodeURIComponent(key)}/aliases`, {
      alias,
    });
  } catch (err) {
    // 409 = die alias staat er al op; dat is de toestand die we wilden.
    if (err instanceof GoogleError && err.status === 409) return;
    throw err;
  }
}

// -----------------------------------------------------------------------------
// Gmail-instellingen van één lid
// -----------------------------------------------------------------------------
// Deze aanroepen lopen als dat lid (`subject`), niet als de beheerder.

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users";

function asUser(email: string): As {
  return { subject: email, scope: GMAIL_SCOPES };
}

export type SendAs = {
  sendAsEmail: string;
  isDefault?: boolean;
  isPrimary?: boolean;
  verificationStatus?: string;
};

export async function listSendAs(cfg: GoogleConfig, email: string): Promise<SendAs[]> {
  const res = await request<{ sendAs?: SendAs[] }>(
    cfg,
    "GET",
    `${GMAIL}/${encodeURIComponent(email)}/settings/sendAs`,
    undefined,
    asUser(email),
  );
  return res?.sendAs ?? [];
}

/**
 * Zet een alias als afzenderadres en maakt hem de standaard.
 *
 * Dit is het enige wat we programmatisch kunnen doen aan "stuur vanaf je
 * kiesploegadres". Verhinderen dat iemand tóch zijn primaire adres kiest, kan
 * enkel met een routing-regel op de organisatie-eenheid; daar is geen API voor.
 * Zie docs/design-decisions.md.
 */
export async function ensureDefaultSendAs(
  cfg: GoogleConfig,
  email: string,
  alias: string,
): Promise<void> {
  const existing = await listSendAs(cfg, email);
  const current = existing.find((s) => s.sendAsEmail.toLowerCase() === alias.toLowerCase());
  if (!current) {
    await request(
      cfg,
      "POST",
      `${GMAIL}/${encodeURIComponent(email)}/settings/sendAs`,
      { sendAsEmail: alias, isDefault: true, treatAsAlias: true },
      asUser(email),
    );
    return;
  }
  if (current.isDefault) return;
  await request(
    cfg,
    "PATCH",
    `${GMAIL}/${encodeURIComponent(email)}/settings/sendAs/${encodeURIComponent(alias)}`,
    { isDefault: true },
    asUser(email),
  );
}

/**
 * Zet een alias als bijkomend afzenderadres, zonder er de standaard van te
 * maken. Voor wie al een volwaardig account heeft en daarnaast vanaf zijn
 * kiesploegadres moet kunnen mailen.
 */
export async function addSendAs(cfg: GoogleConfig, email: string, alias: string): Promise<void> {
  const existing = await listSendAs(cfg, email);
  if (existing.some((s) => s.sendAsEmail.toLowerCase() === alias.toLowerCase())) return;
  await request(
    cfg,
    "POST",
    `${GMAIL}/${encodeURIComponent(email)}/settings/sendAs`,
    { sendAsEmail: alias, treatAsAlias: true },
    asUser(email),
  );
}

/** Haalt een afzenderadres weg in Gmail (na het wegnemen van de alias). */
export async function deleteSendAs(cfg: GoogleConfig, email: string, alias: string): Promise<void> {
  await request(
    cfg,
    "DELETE",
    `${GMAIL}/${encodeURIComponent(email)}/settings/sendAs/${encodeURIComponent(alias)}`,
    undefined,
    asUser(email),
  );
}

/** Zet het primaire adres terug als standaardafzender. */
export async function resetDefaultSendAs(cfg: GoogleConfig, email: string): Promise<void> {
  const existing = await listSendAs(cfg, email);
  const primary = existing.find((s) => s.isPrimary);
  if (!primary || primary.isDefault) return;
  await request(
    cfg,
    "PATCH",
    `${GMAIL}/${encodeURIComponent(email)}/settings/sendAs/${encodeURIComponent(primary.sendAsEmail)}`,
    { isDefault: true },
    asUser(email),
  );
}

/**
 * Stuurt alle inkomende mail door naar `target` en houdt geen kopie.
 *
 * Google stuurt bij het aanmaken van een doorstuuradres een bevestigingsmail
 * naar dat adres; zolang die niet aanvaard is, blijft de status `pending` en
 * gebeurt er niets. Dat is hier geen probleem maar een kenmerk: die bevestiging
 * is meteen het bewijs dat het adres van hen is.
 */
export async function enableForwarding(
  cfg: GoogleConfig,
  email: string,
  target: string,
): Promise<{ pending: boolean }> {
  const created = await request<{ verificationStatus?: string }>(
    cfg,
    "POST",
    `${GMAIL}/${encodeURIComponent(email)}/settings/forwardingAddresses`,
    { forwardingEmail: target },
    asUser(email),
  );
  const pending = (created?.verificationStatus ?? "accepted") !== "accepted";
  if (pending) return { pending: true };

  await request(
    cfg,
    "PUT",
    `${GMAIL}/${encodeURIComponent(email)}/settings/autoForwarding`,
    { enabled: true, emailAddress: target, disposition: "markRead" },
    asUser(email),
  );
  return { pending: false };
}

export async function disableForwarding(cfg: GoogleConfig, email: string): Promise<void> {
  await request(
    cfg,
    "PUT",
    `${GMAIL}/${encodeURIComponent(email)}/settings/autoForwarding`,
    { enabled: false },
    asUser(email),
  );
}

// -----------------------------------------------------------------------------
// Drive (lezen van de BO-map)
// -----------------------------------------------------------------------------

export const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";
export const DRIVE_SHORTCUT_MIME = "application/vnd.google-apps.shortcut";
export const DRIVE_SHEET_MIME = "application/vnd.google-apps.spreadsheet";
export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  createdTime?: string;
  modifiedTime?: string;
  webViewLink?: string;
  /** In bytes, als string; ontbreekt bij Google-documenten en mappen. */
  size?: string;
  shortcutDetails?: { targetId: string; targetMimeType?: string };
};

const DRIVE_FILE_FIELDS = "id,name,mimeType,createdTime,modifiedTime,webViewLink,size,shortcutDetails";

/** Een Drive-id komt in een zoekvraag terecht; laat er enkel id-tekens door. */
function assertDriveId(id: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new GoogleError(`Ongeldige Drive-id: ${id}`, 0, null);
  return id;
}

/**
 * De inhoud van een map, mappen en snelkoppelingen inbegrepen, zonder wat in de
 * prullenbak zit. Werkt ook voor de wortel van een gedeelde drive: de id van de
 * drive is de id van die map.
 */
export async function listDriveChildren(
  cfg: GoogleConfig,
  subject: string,
  folderId: string,
): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      q: `'${assertDriveId(folderId)}' in parents and trashed = false`,
      fields: `nextPageToken, files(${DRIVE_FILE_FIELDS})`,
      pageSize: "1000",
      corpora: "allDrives",
      includeItemsFromAllDrives: "true",
      supportsAllDrives: "true",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await request<{ files?: DriveFile[]; nextPageToken?: string }>(
      cfg,
      "GET",
      `${DRIVE}/files?${params.toString()}`,
      undefined,
      { subject, scope: DRIVE_SCOPES },
    );
    out.push(...(page?.files ?? []));
    pageToken = page?.nextPageToken;
  } while (pageToken);
  return out;
}

/** `null` wanneer het bestand niet bestaat of het account er niet bij kan. */
export async function getDriveFile(
  cfg: GoogleConfig,
  subject: string,
  fileId: string,
): Promise<DriveFile | null> {
  const params = new URLSearchParams({ fields: DRIVE_FILE_FIELDS, supportsAllDrives: "true" });
  return request<DriveFile>(
    cfg,
    "GET",
    `${DRIVE}/files/${assertDriveId(fileId)}?${params.toString()}`,
    undefined,
    { subject, scope: DRIVE_SCOPES },
  );
}

/**
 * Een rekenblad als xlsx: een Google Sheet wordt geëxporteerd, een opgeladen
 * xlsx gewoon gedownload. Zo leest één lezer (`lib/praesidiumShifts/xlsx.ts`)
 * beide, met de laatst berekende waarde van elke formule.
 */
export async function downloadSpreadsheet(
  cfg: GoogleConfig,
  subject: string,
  file: { id: string; mimeType: string },
): Promise<Buffer> {
  const id = assertDriveId(file.id);
  const url =
    file.mimeType === DRIVE_SHEET_MIME
      ? `${DRIVE}/files/${id}/export?${new URLSearchParams({ mimeType: XLSX_MIME }).toString()}`
      : `${DRIVE}/files/${id}?${new URLSearchParams({ alt: "media", supportsAllDrives: "true" }).toString()}`;
  const res = await authorizedFetch(cfg, "GET", url, undefined, { subject, scope: DRIVE_SCOPES });
  if (!res.ok) {
    const parsed = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new GoogleError(parsed?.error?.message ?? `${res.status} ${res.statusText}`, res.status, parsed);
  }
  return Buffer.from(await res.arrayBuffer());
}

export const DRIVE_DOC_MIME = "application/vnd.google-apps.document";
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * Een tekstdocument als docx: een Google Doc wordt geëxporteerd, een opgeladen
 * docx gewoon gedownload. Zoals bij de rekenbladen leest zo één lezer beide
 * (`lib/bo/attendance/parse.ts`, de verslagen van het BO).
 */
export async function downloadDocument(
  cfg: GoogleConfig,
  subject: string,
  file: { id: string; mimeType: string },
): Promise<Buffer> {
  const id = assertDriveId(file.id);
  const url =
    file.mimeType === DRIVE_DOC_MIME
      ? `${DRIVE}/files/${id}/export?${new URLSearchParams({ mimeType: DOCX_MIME }).toString()}`
      : `${DRIVE}/files/${id}?${new URLSearchParams({ alt: "media", supportsAllDrives: "true" }).toString()}`;
  const res = await authorizedFetch(cfg, "GET", url, undefined, { subject, scope: DRIVE_SCOPES });
  if (!res.ok) {
    const parsed = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new GoogleError(parsed?.error?.message ?? `${res.status} ${res.statusText}`, res.status, parsed);
  }
  return Buffer.from(await res.arrayBuffer());
}

// -----------------------------------------------------------------------------
// Logboek van de Admin console (Reports API, enkel lezen)
// -----------------------------------------------------------------------------

const REPORTS = "https://admin.googleapis.com/admin/reports/v1";

export type OrgUnitMoveEvent = {
  email: string;
  /** De OU waar het account stond (`ORG_UNIT_NAME`). */
  from: string;
  /** De OU waarheen het verplaatst werd (`NEW_VALUE`). */
  to: string;
  at: string;
  /** Wie het deed: het beheerdersaccount van de site of een mens. */
  actor: string | null;
};

/**
 * Elke verhuizing van een account naar een andere organisatie-eenheid in de
 * periode, uit het logboek van de Admin console (`MOVE_USER_TO_ORG_UNIT`, de
 * regel "x is verplaatst van /A naar /B").
 */
export async function listOrgUnitMoves(
  cfg: GoogleConfig,
  startTime: Date,
  endTime: Date,
): Promise<OrgUnitMoveEvent[]> {
  type Activity = {
    id?: { time?: string };
    actor?: { email?: string };
    events?: { name?: string; parameters?: { name?: string; value?: string }[] }[];
  };
  const out: OrgUnitMoveEvent[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      eventName: "MOVE_USER_TO_ORG_UNIT",
      startTime: startTime.toISOString(),
      endTime: endTime.toISOString(),
      maxResults: "1000",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await request<{ items?: Activity[]; nextPageToken?: string }>(
      cfg,
      "GET",
      `${REPORTS}/activity/users/all/applications/admin?${params.toString()}`,
      undefined,
      { scope: REPORTS_SCOPES },
    );
    for (const item of page?.items ?? []) {
      for (const event of item.events ?? []) {
        if (event.name !== "MOVE_USER_TO_ORG_UNIT") continue;
        const value = (name: string) => event.parameters?.find((p) => p.name === name)?.value ?? null;
        const email = value("USER_EMAIL");
        const from = value("ORG_UNIT_NAME");
        const to = value("NEW_VALUE");
        if (!email || !from || !to) continue;
        out.push({
          email: email.toLowerCase(),
          from,
          to,
          at: item.id?.time ?? "",
          actor: item.actor?.email?.toLowerCase() ?? null,
        });
      }
    }
    pageToken = page?.nextPageToken;
  } while (pageToken);
  return out;
}

// -----------------------------------------------------------------------------
// Chatruimtes (Google Chat, met beheerderstoegang)
// -----------------------------------------------------------------------------
// Alles met `useAdminAccess=true`, als de beheerder (`cfg.subject`). Zie
// docs/google-workspace.md, "Chatruimtes".

const CHAT = "https://chat.googleapis.com/v1";
const chatAs = (scope: string = CHAT_SCOPES): As => ({ scope });

export type ChatSpace = {
  /** `spaces/AAAA...` */
  name: string;
  displayName?: string;
  spaceType?: string;
  externalUserAllowed?: boolean;
  spaceDetails?: { description?: string; guidelines?: string };
  membershipCount?: { joinedDirectHumanUserCount?: number; joinedGroupCount?: number };
  createTime?: string;
  lastActiveTime?: string;
  spaceUri?: string;
};

export type ChatSpaceOrder = "members" | "lastActive" | "created";

const CHAT_ORDER: Record<ChatSpaceOrder, string> = {
  members: "membershipCount.joined_direct_human_user_count",
  lastActive: "lastActiveTime",
  created: "createTime",
};

/** Een ruimte-id uit de URL: enkel wat Google zelf in een id zet. */
export function assertChatSpaceId(id: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new GoogleError(`Ongeldige ruimte-id: ${id}`, 0, null);
  return id;
}

/** Een tekst in een zoekvraag van Chat: tussen aanhalingstekens, zonder ze te breken. */
function chatQueryString(value: string): string {
  return `"${value.replace(/["\\]/g, " ").trim()}"`;
}

/**
 * Eén pagina ruimtes van het domein. Google bladert met een token, niet met
 * een paginanummer; het totaal is een schatting boven 10.000.
 */
export async function searchChatSpaces(
  cfg: GoogleConfig,
  options: {
    name?: string;
    external?: boolean | null;
    order: ChatSpaceOrder;
    direction: "asc" | "desc";
    pageSize?: number;
    pageToken?: string;
  },
): Promise<{ spaces: ChatSpace[]; nextPageToken: string | null; totalSize: number | null }> {
  const clauses = ['customer = "customers/my_customer"', 'spaceType = "SPACE"'];
  const name = options.name?.trim();
  if (name) clauses.push(`displayName:${chatQueryString(name)}`);
  if (options.external === true) clauses.push("externalUserAllowed = true");
  if (options.external === false) clauses.push("externalUserAllowed = false");
  const params = new URLSearchParams({
    useAdminAccess: "true",
    query: clauses.join(" AND "),
    orderBy: `${CHAT_ORDER[options.order]} ${options.direction === "asc" ? "ASC" : "DESC"}`,
    pageSize: String(Math.min(Math.max(options.pageSize ?? 50, 1), 1000)),
  });
  if (options.pageToken) params.set("pageToken", options.pageToken);
  const page = await request<{
    results?: { space?: ChatSpace }[];
    spaces?: ChatSpace[];
    nextPageToken?: string;
    totalSize?: number;
  }>(cfg, "GET", `${CHAT}/spaces:search?${params.toString()}`, undefined, chatAs());
  const spaces =
    page?.results?.flatMap((result) => (result.space ? [result.space] : [])) ?? page?.spaces ?? [];
  return {
    spaces,
    nextPageToken: page?.nextPageToken || null,
    totalSize: typeof page?.totalSize === "number" ? page.totalSize : null,
  };
}

export async function getChatSpace(cfg: GoogleConfig, spaceId: string): Promise<ChatSpace | null> {
  return request<ChatSpace>(
    cfg,
    "GET",
    `${CHAT}/spaces/${assertChatSpaceId(spaceId)}?useAdminAccess=true`,
    undefined,
    chatAs(),
  );
}

/** De naam en de beschrijving. Google wil `description` en `guidelines` samen. */
export async function updateChatSpace(
  cfg: GoogleConfig,
  spaceId: string,
  input: { displayName: string; description: string; guidelines: string },
): Promise<void> {
  const params = new URLSearchParams({ useAdminAccess: "true", updateMask: "displayName,spaceDetails" });
  await request(
    cfg,
    "PATCH",
    `${CHAT}/spaces/${assertChatSpaceId(spaceId)}?${params.toString()}`,
    {
      displayName: input.displayName,
      spaceDetails: { description: input.description, guidelines: input.guidelines },
    },
    chatAs(),
  );
}

/** Verwijdert een ruimte met al haar berichten en leden. Een ruimte die er al niet is, is goed. */
export async function deleteChatSpace(cfg: GoogleConfig, spaceId: string): Promise<void> {
  await request(
    cfg,
    "DELETE",
    `${CHAT}/spaces/${assertChatSpaceId(spaceId)}?useAdminAccess=true`,
    undefined,
    chatAs(CHAT_DELETE_SCOPES),
  );
}

export type ChatMembership = {
  /** `spaces/AAAA/members/BBBB` */
  name: string;
  state?: string;
  role?: string;
  /** `users/{id}`: het id van het account in de directory. */
  member?: { name?: string; displayName?: string; type?: string };
  /** `groups/{id}`: het id van de groep in de directory. */
  groupMember?: { name?: string };
};

/** Alle mensen en groepen in een ruimte (bots kunnen niet met beheerderstoegang). */
export async function listChatMembers(cfg: GoogleConfig, spaceId: string): Promise<ChatMembership[]> {
  const out: ChatMembership[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      useAdminAccess: "true",
      pageSize: "1000",
      showGroups: "true",
      filter: 'member.type != "BOT"',
    });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await request<{ memberships?: ChatMembership[]; nextPageToken?: string }>(
      cfg,
      "GET",
      `${CHAT}/spaces/${assertChatSpaceId(spaceId)}/members?${params.toString()}`,
      undefined,
      chatAs(),
    );
    out.push(...(page?.memberships ?? []));
    pageToken = page?.nextPageToken || undefined;
  } while (pageToken);
  return out;
}

/** Een account (op e-mailadres) of een groep (op id uit de directory) toevoegen. */
export async function addChatMember(
  cfg: GoogleConfig,
  spaceId: string,
  target: { userEmail: string } | { groupId: string },
): Promise<void> {
  const body =
    "userEmail" in target
      ? { member: { name: `users/${target.userEmail}`, type: "HUMAN" } }
      : { groupMember: { name: `groups/${target.groupId}` } };
  await request(
    cfg,
    "POST",
    `${CHAT}/spaces/${assertChatSpaceId(spaceId)}/members?useAdminAccess=true`,
    body,
    chatAs(),
  );
}

/** Rol van een lid: eigenaar (`ROLE_MANAGER`), beheerder (`ROLE_ASSISTANT_MANAGER`) of lid. */
export async function setChatMemberRole(
  cfg: GoogleConfig,
  membershipName: string,
  role: "ROLE_MEMBER" | "ROLE_MANAGER" | "ROLE_ASSISTANT_MANAGER",
): Promise<void> {
  const params = new URLSearchParams({ useAdminAccess: "true", updateMask: "role" });
  await request(cfg, "PATCH", `${CHAT}/${assertMembershipName(membershipName)}?${params.toString()}`, { role }, chatAs());
}

export async function removeChatMember(cfg: GoogleConfig, membershipName: string): Promise<void> {
  await request(
    cfg,
    "DELETE",
    `${CHAT}/${assertMembershipName(membershipName)}?useAdminAccess=true`,
    undefined,
    chatAs(),
  );
}

function assertMembershipName(name: string): string {
  if (!/^spaces\/[A-Za-z0-9_-]{1,64}\/members\/[A-Za-z0-9_.@+-]{1,128}$/.test(name)) {
    throw new GoogleError(`Ongeldig lidmaatschap: ${name}`, 0, null);
  }
  return name;
}

// -----------------------------------------------------------------------------
// Gmail lezen (de verificatiecode van Xtra)
// -----------------------------------------------------------------------------

export type GmailPart = {
  mimeType?: string;
  headers?: Array<{ name: string; value: string }>;
  body?: { data?: string; size?: number };
  parts?: GmailPart[];
};

export type GmailMessage = { id: string; internalDate?: string; payload?: GmailPart };

/** De id's van de berichten die op `query` passen (Gmail-zoeksyntax), nieuwste eerst. */
export async function searchGmail(cfg: GoogleConfig, mailbox: string, query: string, max = 10): Promise<string[]> {
  const params = new URLSearchParams({ q: query, maxResults: String(max) });
  const res = await request<{ messages?: Array<{ id: string }> }>(
    cfg,
    "GET",
    `${GMAIL}/${encodeURIComponent(mailbox)}/messages?${params.toString()}`,
    undefined,
    { subject: mailbox, scope: GMAIL_READ_SCOPES },
  );
  return (res?.messages ?? []).map((message) => message.id);
}

/** Eén bericht met kopregels en body (`format=full`); `null` als het weg is. */
export async function getGmailMessage(cfg: GoogleConfig, mailbox: string, id: string): Promise<GmailMessage | null> {
  return request<GmailMessage>(
    cfg,
    "GET",
    `${GMAIL}/${encodeURIComponent(mailbox)}/messages/${encodeURIComponent(id)}?format=full`,
    undefined,
    { subject: mailbox, scope: GMAIL_READ_SCOPES },
  );
}
