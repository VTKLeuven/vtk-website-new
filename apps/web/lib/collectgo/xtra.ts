import "server-only";

import {
  b2cConfirmedUrl,
  b2cUrl,
  classifyB2cPage,
  readB2cResponse,
  XTRA_PROFILE_ORIGIN,
  XTRA_RECEIPTS_URL,
  type B2cSettings,
  type B2cStep,
} from "./b2c";
import { cookieHeader, storeCookies, type CookieJar } from "./jar";

/**
 * Het gesprek met Xtra, zonder browser: gewone HTTP-aanvragen met een eigen
 * cookie-jar, precies de stappen die de pagina's van Xtra zelf zetten. Hoe die
 * stappen eruitzien en waarom het zo moet, staat in docs/collectgo.md.
 *
 * Twee dingen om te weten:
 *
 * - **Een sessie is genoeg om te lezen.** Met de cookie `__session` van
 *   `profiel.mijnxtra.be` geeft `/receipts` de volledige lijst en
 *   `/receipts/file/<id>` de PDF. Al de rest hieronder is het verkrijgen van
 *   die cookie.
 * - **Een wachtwoord intikken vraagt bijna altijd een sms.** Xtra beslist met
 *   reCAPTCHA of een aanmelding verdacht is, en een server zonder browser heeft
 *   geen reCAPTCHA-token. Daarom tikt de achtergrondtaak nooit zelf het
 *   wachtwoord in; dat doet enkel een beheerder die op "Aanmelden" klikt en de
 *   sms-code kan doorgeven. Zie `allowPassword` hieronder.
 */

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 20;

type Page = { status: number; url: string; contentType: string; body: Buffer; jar: CookieJar };

async function send(jar: CookieJar, url: string, init: { method?: string; body?: URLSearchParams; headers?: Record<string, string> } = {}) {
  const res = await fetch(url, {
    method: init.method ?? "GET",
    body: init.body,
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      "user-agent": USER_AGENT,
      "accept-language": "nl-BE,nl;q=0.9",
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      ...(cookieHeader(jar, url) ? { cookie: cookieHeader(jar, url) } : {}),
      ...(init.headers ?? {}),
    },
  });
  return { res, jar: storeCookies(jar, url, res.headers.getSetCookie()) };
}

/** Een GET die redirects volgt, met de cookies bij elke stap. */
async function follow(jar: CookieJar, url: string, first?: { method: string; body: URLSearchParams; headers: Record<string, string> }): Promise<Page> {
  let current = url;
  let step = await send(jar, current, first);
  for (let hop = 0; step.res.status >= 300 && step.res.status < 400 && hop < MAX_REDIRECTS; hop += 1) {
    const location = step.res.headers.get("location");
    if (!location) break;
    await step.res.arrayBuffer().catch(() => undefined);
    current = new URL(location, current).toString();
    step = await send(step.jar, current);
  }
  const body = Buffer.from(await step.res.arrayBuffer());
  return { status: step.res.status, url: current, contentType: step.res.headers.get("content-type") ?? "", body, jar: step.jar };
}

/** Een POST naar een B2C-stap, zoals `$i2e.sendDataWithRetry` het doet. */
async function postStep(jar: CookieJar, settings: B2cSettings, path: string, fields: Record<string, string>) {
  const { res, jar: next } = await send(jar, b2cUrl(settings, path), {
    method: "POST",
    body: new URLSearchParams(fields),
    headers: {
      "x-csrf-token": settings.csrf,
      "x-requested-with": "XMLHttpRequest",
      "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
      accept: "application/json, text/javascript, */*; q=0.01",
      origin: "https://login.myxtra.be",
    },
  });
  return { result: readB2cResponse(await res.text()), jar: next };
}

function isReceiptsPage(page: Page): boolean {
  const url = new URL(page.url);
  return (
    url.origin === XTRA_PROFILE_ORIGIN &&
    url.pathname.startsWith("/receipts") &&
    page.status === 200 &&
    /<title>[^<]*Kastickets/i.test(page.body.toString("utf8"))
  );
}

export type Landing =
  | { kind: "receipts"; html: string; jar: CookieJar }
  | { kind: "step"; step: B2cStep; jar: CookieJar }
  | { kind: "error"; message: string; jar: CookieJar };

function land(page: Page): Landing {
  if (isReceiptsPage(page)) return { kind: "receipts", html: page.body.toString("utf8"), jar: page.jar };
  const step = classifyB2cPage(page.body.toString("utf8"));
  if (step) return { kind: "step", step, jar: page.jar };
  return { kind: "error", message: `Onverwachte pagina bij Xtra (${page.status} ${new URL(page.url).pathname}).`, jar: page.jar };
}

/** Open de kastickets. Zonder geldige sessie landt dit op een stap van de aanmelding. */
export async function openReceipts(jar: CookieJar): Promise<Landing> {
  return land(await follow(jar, XTRA_RECEIPTS_URL));
}

export type PdfResult = { kind: "pdf"; bytes: Buffer; jar: CookieJar } | { kind: "expired"; jar: CookieJar } | { kind: "error"; message: string; jar: CookieJar };

/** Eén kasticket als PDF. */
export async function downloadReceiptPdf(jar: CookieJar, xtraId: string, fileName: string): Promise<PdfResult> {
  const url = `${XTRA_PROFILE_ORIGIN}/receipts/file/${encodeURIComponent(xtraId)}?filename=${encodeURIComponent(fileName)}`;
  const page = await follow(jar, url);
  if (page.status === 200 && page.body.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
    return { kind: "pdf", bytes: page.body, jar: page.jar };
  }
  if (classifyB2cPage(page.body.toString("utf8"))) return { kind: "expired", jar: page.jar };
  return { kind: "error", message: `Kasticket ${xtraId} gaf geen PDF (${page.status}).`, jar: page.jar };
}

export type LoginOptions = {
  email: string;
  password: string;
  /** Mag het wachtwoord ingetikt worden? Enkel bij een beheerder die meekijkt. */
  allowPassword: boolean;
  /** Mag er een sms vertrekken? Idem: iemand moet de code kunnen doorgeven. */
  allowSms: boolean;
};

export type LoginOutcome =
  | { kind: "done"; html: string; jar: CookieJar }
  /** Er is een code nodig; de stap staat in `settings`, de jar hoort erbij. */
  | { kind: "code"; via: "sms" | "email"; settings: B2cSettings; maskedNumber: string | null; jar: CookieJar }
  /** Verder kan enkel met een mens erbij: het wachtwoord, of een sms. */
  | { kind: "human"; reason: "password" | "sms"; jar: CookieJar }
  | { kind: "error"; message: string; jar: CookieJar };

const SEND_EMAIL_CODE = "SelfAsserted/DisplayControlAction/vbeta/EmailVerificationForStepUpControl/SendCode";
const VERIFY_EMAIL_CODE = "SelfAsserted/DisplayControlAction/vbeta/EmailVerificationForStepUpControl/VerifyCode";

function stepError(message: string | null, fallback: string, jar: CookieJar): LoginOutcome {
  return { kind: "error", message: message ?? fallback, jar };
}

/**
 * Loop de aanmelding af vanaf waar ze nu staat, tot de kastickets open zijn of
 * tot er een code nodig is. Elke stap die geen mens vraagt, zet dit zelf:
 * de keuze "via e-mail" en het insturen van een al gekende sessie.
 */
export async function continueLogin(start: Landing, options: LoginOptions): Promise<LoginOutcome> {
  let landing = start;
  // Een B2C-reis heeft een handvol stappen; meer is een lus.
  for (let guard = 0; guard < 8; guard += 1) {
    if (landing.kind === "receipts") return { kind: "done", html: landing.html, jar: landing.jar };
    if (landing.kind === "error") return { kind: "error", message: landing.message, jar: landing.jar };
    const { step, jar } = landing;
    switch (step.kind) {
      case "password": {
        if (!options.allowPassword) return { kind: "human", reason: "password", jar };
        if (!options.email || !options.password) {
          return { kind: "error", message: "Het Xtra-account (mailadres en wachtwoord) staat niet ingevuld.", jar };
        }
        const posted = await postStep(jar, step.settings, "SelfAsserted", {
          request_type: "RESPONSE",
          signInName: options.email,
          password: options.password,
        });
        if (!posted.result.ok) return stepError(posted.result.message, "Xtra aanvaardde het mailadres of het wachtwoord niet.", posted.jar);
        // "Aangemeld blijven": een blijvende sessie bij Xtra, zodat een
        // volgende aanmelding zonder wachtwoord kan.
        const confirmed = b2cConfirmedUrl(step.settings).replace("?", "?rememberMe=true&");
        landing = land(await follow(posted.jar, confirmed));
        break;
      }
      case "sms": {
        if (!options.allowSms) return { kind: "human", reason: "sms", jar };
        const posted = await postStep(jar, step.settings, "Phonefactor/verify", {
          request_type: "VERIFICATION_REQUEST",
          auth_type: "onewaysms",
          id: step.phoneId,
        });
        if (!posted.result.ok) return stepError(posted.result.message, "Xtra kon geen sms sturen.", posted.jar);
        return { kind: "code", via: "sms", settings: step.settings, maskedNumber: step.maskedNumber, jar: posted.jar };
      }
      case "stepupChoice": {
        const posted = await postStep(jar, step.settings, "SelfAsserted", { mfaMethod: "email", request_type: "RESPONSE" });
        if (!posted.result.ok) return stepError(posted.result.message, "Xtra aanvaardde de keuze voor e-mail niet.", posted.jar);
        landing = land(await follow(posted.jar, b2cConfirmedUrl(step.settings)));
        break;
      }
      case "stepupEmail": {
        const posted = await postStep(jar, step.settings, SEND_EMAIL_CODE, { email: options.email });
        if (!posted.result.ok) return stepError(posted.result.message, "Xtra kon geen code mailen.", posted.jar);
        return { kind: "code", via: "email", settings: step.settings, maskedNumber: null, jar: posted.jar };
      }
      default:
        return { kind: "error", message: `Onbekende stap bij Xtra ("${step.settings.api}").`, jar };
    }
  }
  return { kind: "error", message: "De aanmelding bij Xtra bleef rondgaan.", jar: landing.jar };
}

/** Een code insturen en daarna verder aanmelden. */
export async function submitLoginCode(
  jar: CookieJar,
  pending: { via: "sms" | "email"; settings: B2cSettings },
  code: string,
  options: LoginOptions,
): Promise<LoginOutcome | { kind: "wrongCode"; message: string; jar: CookieJar }> {
  if (pending.via === "sms") {
    const posted = await postStep(jar, pending.settings, "Phonefactor/verify", {
      request_type: "VALIDATION_REQUEST",
      verification_code: code,
    });
    if (!posted.result.ok) {
      return { kind: "wrongCode", message: posted.result.message ?? "Xtra aanvaardde de code niet.", jar: posted.jar };
    }
    return continueLogin(land(await follow(posted.jar, b2cConfirmedUrl(pending.settings))), options);
  }
  const verified = await postStep(jar, pending.settings, VERIFY_EMAIL_CODE, { email: options.email, verificationCode: code });
  if (!verified.result.ok) {
    return { kind: "wrongCode", message: verified.result.message ?? "Xtra aanvaardde de code niet.", jar: verified.jar };
  }
  const submitted = await postStep(verified.jar, pending.settings, "SelfAsserted", {
    email: options.email,
    verificationCode: code,
    request_type: "RESPONSE",
  });
  if (!submitted.result.ok) return stepError(submitted.result.message, "Xtra rondde de verificatie niet af.", submitted.jar);
  return continueLogin(land(await follow(submitted.jar, b2cConfirmedUrl(pending.settings))), options);
}
