import "server-only";

import { createHash } from "node:crypto";
import { ticketingBaseUrl } from "./config";

export function orderAccessCookieName(orderId: string): string {
  const suffix = createHash("sha256").update(orderId).digest("hex").slice(0, 24);
  return `vtk_ticket_order_${suffix}`;
}

/**
 * Kiest het cookie-domein wanneer `BETTER_AUTH_COOKIE_DOMAIN` gezet is (in
 * productie `.vtk.be`) en bij de host van het verzoek past. Zo overleeft een
 * gastcookie een sprong tussen `www.vtk.be` en `vtk.be` — net zoals de
 * sessiecookie — terwijl lokale of afwijkende hosts gewoon host-only blijven.
 */
export function orderAccessCookieDomain(
  requestHost?: string | null,
  configuredDomain = process.env.BETTER_AUTH_COOKIE_DOMAIN
): string | undefined {
  const domain = configuredDomain?.trim();
  const host = requestHost?.split(":")[0]?.trim().toLowerCase();
  if (!domain || !host) return undefined;

  const bareDomain = domain.replace(/^\.+/, "").toLowerCase();
  if (!bareDomain) return undefined;

  if (host === bareDomain || host.endsWith(`.${bareDomain}`)) {
    return domain;
  }
  return undefined;
}

export function orderAccessCookieOptions(expiresAt: Date, requestHost?: string | null) {
  const domain = orderAccessCookieDomain(requestHost);
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    ...(domain ? { domain } : {}),
    expires: expiresAt,
  };
}

/**
 * Zet lokale betaal- of bestel-URL's om naar een relatief pad voor de browser.
 *
 * Bancontact en gratis bestellingen landen op een pagina van onze eigen site.
 * Met een absoluut adres (`https://vtk.be/...`) springt iemand die vanaf een
 * alias zoals `www.vtk.be` afrekent weg van de host waarop zijn toegangscookie
 * gezet is. Externe betaalpagina's (Mollie) blijven ongewijzigd.
 */
export function browserCheckoutUrl(checkoutUrl: string, baseOrigin = ticketingBaseUrl()): string {
  try {
    const parsed = new URL(checkoutUrl);
    if (parsed.origin === baseOrigin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    // Geen absolute URL (al relatief): ongewijzigd doorgeven.
  }
  return checkoutUrl;
}

export function orderAccessExpiry(eventEndsAt: Date, now = new Date()): Date {
  const sevenDays = now.getTime() + 7 * 24 * 60 * 60 * 1000;
  const thirtyDaysAfterEvent = eventEndsAt.getTime() + 30 * 24 * 60 * 60 * 1000;
  return new Date(Math.max(sevenDays, thirtyDaysAfterEvent));
}
