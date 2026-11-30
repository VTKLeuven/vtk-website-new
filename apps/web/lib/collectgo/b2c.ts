/**
 * De pagina's van de Xtra-login (Azure AD B2C op `login.myxtra.be`) lezen.
 * Puur, zodat het getest kan worden; het gesprek zelf staat in `xtra.ts`.
 *
 * Elke B2C-pagina draagt haar toestand in een script: `var SETTINGS = {...}`
 * met de `csrf`-token, de transactie (`transId`), het beleid
 * (`hosts.policy`) en welke stap het is (`api`). Een stap insturen is een POST
 * naar `<tenant>/<policy>/<api of SelfAsserted>?tx=...&p=...` met die token in
 * `X-CSRF-TOKEN`, en daarna een GET naar `<tenant>/<policy>/api/<api>/confirmed`,
 * dat doorstuurt naar de volgende stap of terug naar de site. Zo doet de
 * JavaScript van Microsoft het ook (`$i2e.sendDataWithRetry` en
 * `redirectToServer("confirmed")`).
 */

export const XTRA_LOGIN_ORIGIN = "https://login.myxtra.be";
export const XTRA_PROFILE_ORIGIN = "https://profiel.mijnxtra.be";
export const XTRA_RECEIPTS_URL = `${XTRA_PROFILE_ORIGIN}/receipts`;

export type B2cSettings = {
  csrf: string;
  transId: string;
  /** "/dcsxtraprod.onmicrosoft.com/B2C_1A_signin": tenant en beleid samen. */
  tenantPath: string;
  policy: string;
  api: string;
  remoteResource: string;
};

/**
 * Welke stap een B2C-pagina vraagt:
 * - `password`: e-mail en wachtwoord (`CombinedSigninAndSignup`);
 * - `sms`: een sms-code naar het telefoonnummer van het account
 *   (`Phonefactor`). Xtra vraagt die op eigen inschatting, en een server zonder
 *   browser lijkt voor reCAPTCHA altijd verdacht; zie docs/collectgo.md;
 * - `stepupChoice`: kies hoe je je identiteit bevestigt voor de kastickets;
 * - `stepupEmail`: de code die naar het mailadres van het account ging.
 */
export type B2cStep =
  | { kind: "password"; settings: B2cSettings }
  | { kind: "sms"; settings: B2cSettings; maskedNumber: string | null; phoneId: string }
  | { kind: "stepupChoice"; settings: B2cSettings }
  | { kind: "stepupEmail"; settings: B2cSettings }
  | { kind: "unknown"; settings: B2cSettings };

/** `var SETTINGS = {...};` uit de pagina, of null als het geen B2C-pagina is. */
export function parseB2cSettings(html: string): B2cSettings | null {
  const match = /var SETTINGS = (\{[\s\S]*?\});\s*(?:var |<\/script>)/.exec(html);
  if (!match) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(match[1]) as Record<string, unknown>;
  } catch {
    return null;
  }
  const hosts = (raw.hosts ?? {}) as Record<string, unknown>;
  const csrf = typeof raw.csrf === "string" ? raw.csrf : "";
  const transId = typeof raw.transId === "string" ? raw.transId : "";
  const tenantPath = typeof hosts.tenant === "string" ? hosts.tenant : "";
  const policy = typeof hosts.policy === "string" ? hosts.policy : "";
  if (!csrf || !transId || !tenantPath || !policy) return null;
  return {
    csrf,
    transId,
    tenantPath,
    policy,
    api: typeof raw.api === "string" ? raw.api : "",
    remoteResource: typeof raw.remoteResource === "string" ? raw.remoteResource : "",
  };
}

/** De stap die deze pagina vraagt, of null als het geen B2C-pagina is. */
export function classifyB2cPage(html: string): B2cStep | null {
  const settings = parseB2cSettings(html);
  if (!settings) return null;
  if (settings.api === "CombinedSigninAndSignup") return { kind: "password", settings };
  if (settings.api === "Phonefactor") {
    const phones = /var UV_PHONE = (\{[\s\S]*?\});/.exec(html);
    let maskedNumber: string | null = null;
    let phoneId = "1";
    if (phones) {
      try {
        const parsed = JSON.parse(phones[1]) as { PhoneNumbers?: Array<{ Id?: unknown; MaskedNumber?: unknown }> };
        const first = parsed.PhoneNumbers?.[0];
        if (first) {
          if (typeof first.MaskedNumber === "string") maskedNumber = first.MaskedNumber;
          if (first.Id !== undefined && first.Id !== null) phoneId = String(first.Id);
        }
      } catch {
        // Zonder nummer kan de stap nog steeds: we sturen naar het eerste.
      }
    }
    return { kind: "sms", settings, maskedNumber, phoneId };
  }
  if (settings.api === "SelfAsserted") {
    if (/EmailVerificationForStepUpControl/.test(html)) return { kind: "stepupEmail", settings };
    if (/stepUpPreferredMethod/i.test(settings.remoteResource) || /mfaMethod/.test(html)) {
      return { kind: "stepupChoice", settings };
    }
    // Een stap rond een telefoon zonder e-mailcontrole: behandel ze als de
    // sms-stap, zodat de aanmelding stopt in plaats van iets in te sturen.
    if (/PhoneVerification|phoneNumber|Phonefactor|\bsms\b/i.test(html)) {
      return { kind: "sms", settings, maskedNumber: null, phoneId: "" };
    }
  }
  return { kind: "unknown", settings };
}

/** `https://login.myxtra.be/<tenant>/<policy>/<pad>?tx=...&p=...` */
export function b2cUrl(settings: B2cSettings, path: string): string {
  return `${XTRA_LOGIN_ORIGIN}${settings.tenantPath}/${path}?tx=${settings.transId}&p=${settings.policy}`;
}

/** De GET na een geslaagde stap; B2C stuurt van daar door naar de volgende. */
export function b2cConfirmedUrl(settings: B2cSettings): string {
  return (
    `${XTRA_LOGIN_ORIGIN}${settings.tenantPath}/api/${settings.api}/confirmed` +
    `?csrf_token=${encodeURIComponent(settings.csrf)}&tx=${settings.transId}&p=${settings.policy}`
  );
}

/**
 * Het antwoord van een POST naar een B2C-stap: `{"status":"200"}` bij succes,
 * anders een status met een `message` (in de taal van de pagina).
 */
export function readB2cResponse(body: string): { ok: boolean; status: string; message: string | null } {
  try {
    const parsed = JSON.parse(body) as { status?: unknown; message?: unknown };
    const status = typeof parsed.status === "string" ? parsed.status : String(parsed.status ?? "");
    const message = typeof parsed.message === "string" && parsed.message ? parsed.message : null;
    return { ok: status === "200", status, message };
  } catch {
    return { ok: false, status: "", message: null };
  }
}
