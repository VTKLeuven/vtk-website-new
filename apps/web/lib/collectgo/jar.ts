/**
 * Een minimale cookie-jar voor de gesprekken met Xtra (`login.myxtra.be` en
 * `profiel.mijnxtra.be`). Puur, zodat ze getest kan worden; ze reist
 * versleuteld mee in de instelling `collectgo.state` (zie `connection.ts`).
 *
 * Bewust klein: geen paden, geen `SameSite`, geen publieke-suffixlijst. We
 * praten met twee vaste hosts, en wat die zetten is een sessiecookie per host
 * plus een paar op `.login.myxtra.be`. Een cookie zonder `Domain` hoort enkel
 * bij de host die hem zette; een met `Domain` ook bij elk subdomein.
 */

export type StoredCookie = {
  name: string;
  value: string;
  /** Zonder punt vooraan. */
  domain: string;
  /** `true` zonder `Domain`-attribuut: dan geldt de cookie enkel voor de host die hem zette. */
  hostOnly: boolean;
  /** Epoch-milliseconden; `null` = sessiecookie. */
  expiresAt: number | null;
};

export type CookieJar = StoredCookie[];

function keyOf(cookie: Pick<StoredCookie, "name" | "domain">): string {
  return `${cookie.domain}|${cookie.name}`;
}

function matches(cookie: StoredCookie, host: string): boolean {
  if (cookie.hostOnly) return host === cookie.domain;
  return host === cookie.domain || host.endsWith(`.${cookie.domain}`);
}

/**
 * Leest één `Set-Cookie`-regel. Een cookie met een vervaldatum in het verleden
 * (of `Max-Age=0`) is een verwijdering; die komt terug als `value: null`.
 */
export function parseSetCookie(
  line: string,
  host: string,
  now: number,
): { cookie: StoredCookie; remove: boolean } | null {
  const [pair, ...attributes] = line.split(";");
  const eq = pair.indexOf("=");
  if (eq <= 0) return null;
  const name = pair.slice(0, eq).trim();
  const value = pair.slice(eq + 1).trim();
  let domain = host;
  let hostOnly = true;
  let expiresAt: number | null = null;
  let maxAge: number | null = null;
  for (const attribute of attributes) {
    const i = attribute.indexOf("=");
    const key = (i === -1 ? attribute : attribute.slice(0, i)).trim().toLowerCase();
    const raw = i === -1 ? "" : attribute.slice(i + 1).trim();
    if (key === "domain" && raw) {
      const candidate = raw.replace(/^\./, "").toLowerCase();
      // Een server mag enkel cookies zetten voor zichzelf of een ouderdomein.
      if (host === candidate || host.endsWith(`.${candidate}`)) {
        domain = candidate;
        hostOnly = false;
      }
    } else if (key === "expires" && raw) {
      const time = Date.parse(raw);
      if (Number.isFinite(time)) expiresAt = time;
    } else if (key === "max-age" && raw) {
      const seconds = Number.parseInt(raw, 10);
      if (Number.isFinite(seconds)) maxAge = seconds;
    }
  }
  if (maxAge !== null) expiresAt = now + maxAge * 1000;
  const remove = value === "" || (expiresAt !== null && expiresAt <= now);
  return { cookie: { name, value, domain, hostOnly, expiresAt }, remove };
}

/** De jar na de `Set-Cookie`-regels van één antwoord. Geeft een nieuwe lijst terug. */
export function storeCookies(jar: CookieJar, url: string, setCookies: readonly string[], now = Date.now()): CookieJar {
  const host = new URL(url).hostname.toLowerCase();
  const byKey = new Map(jar.map((cookie) => [keyOf(cookie), cookie]));
  for (const line of setCookies) {
    const parsed = parseSetCookie(line, host, now);
    if (!parsed) continue;
    if (parsed.remove) byKey.delete(keyOf(parsed.cookie));
    else byKey.set(keyOf(parsed.cookie), parsed.cookie);
  }
  return [...byKey.values()];
}

/** De `Cookie`-header voor een aanvraag naar `url`, zonder vervallen cookies. */
export function cookieHeader(jar: CookieJar, url: string, now = Date.now()): string {
  const host = new URL(url).hostname.toLowerCase();
  return jar
    .filter((cookie) => matches(cookie, host) && (cookie.expiresAt === null || cookie.expiresAt > now))
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join("; ");
}

/** Vervallen cookies weg, zodat de jar in de database niet blijft groeien. */
export function pruneJar(jar: CookieJar, now = Date.now()): CookieJar {
  return jar.filter((cookie) => cookie.expiresAt === null || cookie.expiresAt > now);
}

/** Heeft de jar een cookie met deze naam voor deze host? */
export function hasCookie(jar: CookieJar, host: string, name: string, now = Date.now()): boolean {
  return jar.some(
    (cookie) => cookie.name === name && matches(cookie, host) && (cookie.expiresAt === null || cookie.expiresAt > now),
  );
}
