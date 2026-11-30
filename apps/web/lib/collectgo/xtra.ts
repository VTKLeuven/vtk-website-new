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
import { xtraRequest } from "./transport";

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
 * - **De site laat nooit een sms vertrekken.** Xtra vraagt op eigen inschatting
 *   een sms-code naar de telefoon van het account. Dat versturen is een aparte
 *   aanvraag (`Phonefactor/verify` met `VERIFICATION_REQUEST`), en die staat
 *   bewust nergens in deze code: komt de aanmelding op die stap, dan stopt ze.
 *   Om die stap te vermijden loopt elke aanvraag langs de relay
 *   (`transport.ts`), en tikt enkel een beheerder het wachtwoord in, nooit de
 *   achtergrondtaak (`allowPassword`).
 */

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 20;

type Page = { status: number; url: string; contentType: string; body: Buffer; jar: CookieJar };

/** Enkel deze hosts; een redirect naar elders volgt de site niet. */
const XTRA_HOSTS = new Set(["login.myxtra.be", "profiel.mijnxtra.be"]);

const SEND_EMAIL_CODE = "SelfAsserted/DisplayControlAction/vbeta/EmailVerificationForStepUpControl/SendCode";
const VERIFY_EMAIL_CODE = "SelfAsserted/DisplayControlAction/vbeta/EmailVerificationForStepUpControl/VerifyCode";

/**
 * De enige drie dingen die de site ooit naar Xtra POST: een stap insturen
 * (wachtwoord, de keuze "via e-mail", de mailcode), de mailcode laten sturen en
 * ze nakijken. Een sms vertrekt pas op een POST die hier niet bij staat
 * (`Phonefactor/verify`, of een `SendCode` van een telefooncontrole), en elke
 * andere POST weigert `send` voor ze de server verlaat. Een GET verstuurt bij
 * Xtra niets.
 */
const ALLOWED_POSTS = ["SelfAsserted", SEND_EMAIL_CODE, VERIFY_EMAIL_CODE];

export function isAllowedXtraPost(url: string): boolean {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return false;
  }
  if (target.hostname !== "login.myxtra.be") return false;
  if (/phone|sms/i.test(target.pathname)) return false;
  return ALLOWED_POSTS.some((path) => target.pathname.endsWith(`/${path}`));
}

/** Velden die enkel bij een telefoonstap horen; die stuurt de site nooit in. */
const PHONE_FIELD = /phone|sms|auth_type|verification_request/i;

async function send(jar: CookieJar, url: string, init: { method?: string; body?: URLSearchParams; headers?: Record<string, string> } = {}) {
  if (!XTRA_HOSTS.has(new URL(url).hostname)) throw new Error(`Xtra stuurde door naar ${new URL(url).hostname}; daar gaat de site niet heen.`);
  if ((init.method ?? "GET") !== "GET") {
    if (!isAllowedXtraPost(url)) throw new SmsBlockedError(`De site weigerde een aanvraag naar ${new URL(url).pathname}: enkel de aanmelding per wachtwoord en per mail is toegelaten.`);
    for (const [key, value] of init.body ?? []) {
      if (PHONE_FIELD.test(key) || (key === "request_type" && value !== "RESPONSE")) {
        throw new SmsBlockedError(`De site weigerde het veld "${key}" naar Xtra te sturen: dat hoort bij een sms.`);
      }
    }
  }
  const cookie = cookieHeader(jar, url);
  const res = await xtraRequest(
    url,
    {
      method: init.method ?? "GET",
      body: init.body?.toString(),
      headers: {
        "user-agent": USER_AGENT,
        "accept-language": "nl-BE,nl;q=0.9",
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        ...(cookie ? { cookie } : {}),
        ...(init.headers ?? {}),
      },
    },
    TIMEOUT_MS,
  );
  return { res, jar: storeCookies(jar, url, res.setCookies) };
}

/** Een GET die redirects volgt, met de cookies bij elke stap. */
async function follow(jar: CookieJar, url: string): Promise<Page> {
  let current = url;
  let step = await send(jar, current);
  for (let hop = 0; step.res.status >= 300 && step.res.status < 400 && hop < MAX_REDIRECTS; hop += 1) {
    if (!step.res.location) break;
    current = new URL(step.res.location, current).toString();
    step = await send(step.jar, current);
  }
  return { status: step.res.status, url: current, contentType: step.res.contentType, body: step.res.body, jar: step.jar };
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
  return { result: readB2cResponse(res.body.toString("utf8")), jar: next };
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
};

export type LoginOutcome =
  | { kind: "done"; html: string; jar: CookieJar }
  /** De code die Xtra mailde; de stap staat in `settings`, de jar hoort erbij. */
  | { kind: "code"; settings: B2cSettings; jar: CookieJar }
  /** Hier stopt het: het wachtwoord zonder beheerder, of Xtra wil een sms sturen. */
  | { kind: "human"; reason: "password" | "sms"; jar: CookieJar }
  | { kind: "error"; message: string; jar: CookieJar };

/** Een aanvraag die tot een sms zou kunnen leiden, en die de site daarom niet verstuurde. */
export class SmsBlockedError extends Error {}

function stepError(message: string | null, fallback: string, jar: CookieJar): LoginOutcome {
  return { kind: "error", message: message ?? fallback, jar };
}

/**
 * Loop de aanmelding af vanaf waar ze nu staat, tot de kastickets open zijn of
 * tot er een code nodig is. Elke stap die geen mens vraagt, zet dit zelf:
 * de keuze "via e-mail" en het insturen van een al gekende sessie.
 */
export async function continueLogin(start: Landing, options: LoginOptions): Promise<LoginOutcome> {
  try {
    return await walkLogin(start, options);
  } catch (error) {
    // De blokkade hierboven: niets verstuurd, en de aanmelding stopt zoals bij de sms-stap.
    if (error instanceof SmsBlockedError) return { kind: "human", reason: "sms", jar: start.jar };
    throw error;
  }
}

async function walkLogin(start: Landing, options: LoginOptions): Promise<LoginOutcome> {
  let landing = start;
  // Na de keuze "via e-mail" moet de mailstap volgen. Komt er iets anders (Xtra
  // bood geen e-mail aan, of koos zelf voor sms), dan stopt het hier.
  let choseEmail = false;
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
      case "sms":
        // Nooit verder: de sms vertrekt pas op een aanvraag die de site niet doet.
        return { kind: "human", reason: "sms", jar };
      case "stepupChoice": {
        if (choseEmail) return { kind: "human", reason: "sms", jar };
        choseEmail = true;
        const posted = await postStep(jar, step.settings, "SelfAsserted", { mfaMethod: "email", request_type: "RESPONSE" });
        if (!posted.result.ok) return stepError(posted.result.message, "Xtra aanvaardde de keuze voor e-mail niet.", posted.jar);
        landing = land(await follow(posted.jar, b2cConfirmedUrl(step.settings)));
        break;
      }
      case "stepupEmail": {
        choseEmail = false;
        const posted = await postStep(jar, step.settings, SEND_EMAIL_CODE, { email: options.email });
        if (!posted.result.ok) return stepError(posted.result.message, "Xtra kon geen code mailen.", posted.jar);
        return { kind: "code", settings: step.settings, jar: posted.jar };
      }
      default:
        return { kind: "error", message: `Onbekende stap bij Xtra ("${step.settings.api}").`, jar };
    }
  }
  return { kind: "error", message: "De aanmelding bij Xtra bleef rondgaan.", jar: landing.jar };
}

/** De code uit de mail insturen en daarna verder aanmelden. */
export async function submitLoginCode(
  jar: CookieJar,
  pending: { settings: B2cSettings },
  code: string,
  options: LoginOptions,
): Promise<LoginOutcome | { kind: "wrongCode"; message: string; jar: CookieJar }> {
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
