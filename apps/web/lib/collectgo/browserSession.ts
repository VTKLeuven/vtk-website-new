import { storeCookies, type CookieJar } from "./jar";

/**
 * Een sessie bij Xtra overnemen uit de browser van een beheerder.
 *
 * Vanaf de server (ook langs de relay) vraagt Xtra na het wachtwoord een sms:
 * in een echte browser draagt de aanmelding een reCAPTCHA-token en een gekend
 * toestel mee, en dat kan een server niet nabootsen. Een beheerder meldt dus
 * aan in zijn eigen browser, kopieert in DevTools de aanvragen als cURL, en
 * plakt die op het tabblad Verbinding. De cookies daaruit worden de jar van de
 * server; daarna gaat die zelf verder (de bevestiging per mail vraagt geen
 * wachtwoord en geen sms).
 *
 * De cookies zijn HttpOnly, dus een bladwijzer of een pagina op vtk.be kan ze
 * niet lezen; DevTools wel. Puur, zodat het getest kan worden.
 *
 * Twee vormen: cURL-opdrachten (Chrome en Edge: "Copy all as cURL"; Safari
 * per aanvraag) en een HAR-export (Safari: Export, Chrome: "Save all as HAR
 * with content"). Een HAR is het volledigst: ze bevat ook de `Set-Cookie` van
 * de antwoorden, en net zo komt de blijvende sessie van de aanmelding binnen.
 */

/** Enkel cookies voor deze hosts; al de rest in wat geplakt werd, laten we liggen. */
export const XTRA_COOKIE_HOSTS = ["login.myxtra.be", "profiel.mijnxtra.be"] as const;

/** Splitst één shellregel (bash-stijl, zoals "Copy as cURL" ze schrijft) in argumenten. */
function shellWords(command: string): string[] {
  const words: string[] = [];
  let current = "";
  let inWord = false;
  let i = 0;
  while (i < command.length) {
    const char = command[i];
    if (char === "\\" && command[i + 1] === "\n") {
      i += 2;
      continue;
    }
    if (/\s/.test(char)) {
      if (inWord) words.push(current);
      current = "";
      inWord = false;
      i += 1;
      continue;
    }
    inWord = true;
    if (char === "'") {
      const end = command.indexOf("'", i + 1);
      const stop = end === -1 ? command.length : end;
      current += command.slice(i + 1, stop);
      i = stop + 1;
    } else if (char === "$" && command[i + 1] === "'") {
      // $'...': Chrome gebruikt dit wanneer er een ' of een stuurteken in staat.
      i += 2;
      while (i < command.length && command[i] !== "'") {
        if (command[i] === "\\" && i + 1 < command.length) {
          const next = command[i + 1];
          if (next === "u" && /^[0-9a-fA-F]{4}$/.test(command.slice(i + 2, i + 6))) {
            current += String.fromCharCode(Number.parseInt(command.slice(i + 2, i + 6), 16));
            i += 6;
            continue;
          }
          current += next === "n" ? "\n" : next === "t" ? "\t" : next === "r" ? "\r" : next;
          i += 2;
        } else {
          current += command[i];
          i += 1;
        }
      }
      i += 1;
    } else if (char === '"') {
      i += 1;
      while (i < command.length && command[i] !== '"') {
        if (command[i] === "\\" && i + 1 < command.length && /["\\$`]/.test(command[i + 1])) {
          current += command[i + 1];
          i += 2;
        } else {
          current += command[i];
          i += 1;
        }
      }
      i += 1;
    } else if (char === "\\" && i + 1 < command.length) {
      current += command[i + 1];
      i += 2;
    } else {
      current += char;
      i += 1;
    }
  }
  if (inWord) words.push(current);
  return words;
}

export type CurlRequest = { url: string; cookie: string };

/**
 * Elke `curl`-opdracht in de tekst: het adres en de cookies (`-b`, `--cookie`
 * of `-H 'cookie: ...'`). Werkt voor "Copy as cURL" en "Copy all as cURL" van
 * Chrome, Edge en Firefox (bash). Opdrachten zonder cookies vallen weg.
 */
export function parseCurlRequests(text: string): CurlRequest[] {
  const normalized = text.replace(/\r\n?/g, "\n");
  const commands = normalized.split(/(?:^|[\n;&])\s*(?=curl\s)/).filter((part) => part.trimStart().startsWith("curl"));
  const requests: CurlRequest[] = [];
  for (const command of commands) {
    const words = shellWords(command);
    let url = "";
    const cookies: string[] = [];
    for (let i = 1; i < words.length; i += 1) {
      const word = words[i];
      if (word === "-b" || word === "--cookie") {
        cookies.push(words[i + 1] ?? "");
        i += 1;
      } else if (word === "-H" || word === "--header") {
        const header = words[i + 1] ?? "";
        const match = /^cookie\s*:\s*(.*)$/is.exec(header);
        if (match) cookies.push(match[1]);
        i += 1;
      } else if (word === "--url") {
        url = words[i + 1] ?? url;
        i += 1;
      } else if (!url && /^https?:\/\//i.test(word)) {
        url = word;
      }
    }
    const cookie = cookies.filter(Boolean).join("; ");
    if (url && cookie) requests.push({ url, cookie });
  }
  return requests;
}

export type BrowserSession = {
  jar: CookieJar;
  /** Hoeveel cookies per host. */
  counts: Record<string, number>;
  /** Zit de blijvende sessie van de aanmelding erbij? Zonder vraagt Xtra na een dag opnieuw het wachtwoord. */
  hasLoginSession: boolean;
};

/** De Xtra-host van een adres, of null voor al de rest (en voor gewone http). */
function xtraHost(raw: string): string | null {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (XTRA_COOKIE_HOSTS as readonly string[]).includes(host) ? host : null;
  } catch {
    return null;
  }
}

function cookiePairs(header: string): string[] {
  return header
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.indexOf("=") > 0);
}

type HarCookie = { name?: unknown; value?: unknown };
type HarHeader = { name?: unknown; value?: unknown };
type HarEntry = {
  startedDateTime?: unknown;
  request?: { url?: unknown; cookies?: HarCookie[]; headers?: HarHeader[] };
  response?: { cookies?: HarCookie[]; headers?: HarHeader[] };
};

/**
 * Een HAR: per aanvraag de cookies die de browser meestuurde, en daarna de
 * `Set-Cookie` van het antwoord, in de volgorde van de aanvragen. Null als het
 * geen HAR is.
 */
function jarFromHar(text: string, now: number): CookieJar | null {
  let entries: HarEntry[];
  try {
    const parsed = JSON.parse(text) as { log?: { entries?: unknown } };
    if (!Array.isArray(parsed.log?.entries)) return null;
    entries = parsed.log.entries as HarEntry[];
  } catch {
    return null;
  }
  const ordered = [...entries].sort((a, b) => String(a.startedDateTime ?? "").localeCompare(String(b.startedDateTime ?? "")));
  let jar: CookieJar = [];
  for (const entry of ordered) {
    const host = typeof entry.request?.url === "string" ? xtraHost(entry.request.url) : null;
    if (!host) continue;
    const url = `https://${host}/`;
    const sent = (entry.request?.headers ?? [])
      .filter((header) => String(header.name).toLowerCase() === "cookie" && typeof header.value === "string")
      .flatMap((header) => cookiePairs(String(header.value)));
    const listed = (entry.request?.cookies ?? [])
      .filter((cookie) => typeof cookie.name === "string" && cookie.name && typeof cookie.value === "string")
      .map((cookie) => `${String(cookie.name)}=${String(cookie.value)}`);
    jar = storeCookies(jar, url, sent.length ? sent : listed, now);
    // Het antwoord zette of wiste cookies; met de attributen, dus ook een vervaldatum.
    const setCookies = (entry.response?.headers ?? [])
      .filter((header) => String(header.name).toLowerCase() === "set-cookie" && typeof header.value === "string")
      .flatMap((header) => String(header.value).split("\n"));
    jar = storeCookies(jar, url, setCookies, now);
  }
  return jar;
}

/** De jar uit cURL-opdrachten. Een latere opdracht wint: de laatste waarde is de huidige. */
function jarFromCurl(text: string, now: number): CookieJar {
  let jar: CookieJar = [];
  for (const request of parseCurlRequests(text)) {
    const host = xtraHost(request.url);
    if (host) jar = storeCookies(jar, `https://${host}/`, cookiePairs(request.cookie), now);
  }
  return jar;
}

/** Een sessie uit wat een beheerder plakte of oplaadde: een HAR, of cURL-opdrachten. */
export function browserSessionFromText(text: string, now = Date.now()): BrowserSession {
  const jar = (text.trimStart().startsWith("{") ? jarFromHar(text, now) : null) ?? jarFromCurl(text, now);
  const counts: Record<string, number> = {};
  for (const cookie of jar) counts[cookie.domain] = (counts[cookie.domain] ?? 0) + 1;
  const hasLoginSession = jar.some((cookie) => cookie.domain === "login.myxtra.be" && cookie.name.startsWith("x-ms-cpim-sso"));
  return { jar, counts, hasLoginSession };
}
