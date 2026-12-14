import "server-only";

import { prisma } from "@vtk/db";

import { platformFromUserAgent } from "./appLinks";
import { isLinkPreviewAgent } from "./media-share-shared";
import { siteUrl } from "./seo";

/**
 * Langs waar mensen op `vtk.be/app` komen (december 2026): via een verkorte link op
 * on.vtk.be, die zijn slug als `?via=` meegeeft, of rechtstreeks (de QR-code op de
 * affiches). Discord kreeg `on.vtk.be/app-d` en Instagram `on.vtk.be/app`, zodat die
 * twee los staan van het gewone adres. De statistieken staan onder Admin › Website ›
 * App › Statistieken, "Waar de downloads vandaan komen".
 *
 * Wat we níét weten: of iemand de app daarna ook installeerde. De App Store en Google
 * Play zeggen dat niet aan de site. Een telefoon die hier binnenkomt, gaat wel meteen
 * naar de winkel (`toStore`); dat is het dichtste bij een download dat we kunnen meten.
 */

/** Zo lang mag `via` zijn; een slug is korter, en de rest is iemand die zelf typt. */
const MAX_VIA = 64;

/**
 * De app waarin een link openging, aan wat ze in haar user-agent zet. Discord en
 * WhatsApp openen een link in de gewone browser (of een venster daarvan) en zetten er
 * niets bij; die staan dus onder "browser".
 */
export function inAppBrowser(userAgent: string): string | null {
  if (/instagram/i.test(userAgent)) return "instagram";
  if (/\bFBAN|\bFBAV|\bFB_IAB|FBIOS/i.test(userAgent)) return "facebook";
  if (/musical_ly|BytedanceWebview|\bTikTok/i.test(userAgent)) return "tiktok";
  if (/snapchat/i.test(userAgent)) return "snapchat";
  if (/LinkedInApp/i.test(userAgent)) return "linkedin";
  if (/\bdiscord\//i.test(userAgent)) return "discord";
  return null;
}

/** Of een adres `vtk.be/app` is (of `/en/app`), met of zonder parameters. */
export function isAppPageUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw, siteUrl());
  } catch {
    return false;
  }
  const own = new URL(siteUrl()).host;
  const host = url.host.toLowerCase();
  if (host !== own && host !== "vtk.be" && host !== "www.vtk.be") return false;
  return /^\/(en\/)?app\/?$/.test(url.pathname);
}

/**
 * Het doel van een verkorte link, met de slug als `?via=` wanneer dat doel
 * `vtk.be/app` is. Een ander doel blijft zoals het is, en een `via` die er al staat
 * (met de hand gezet) wint.
 */
export function withVia(target: string, slug: string): string {
  if (!isAppPageUrl(target)) return target;
  const url = new URL(target, siteUrl());
  if (!url.searchParams.has("via")) url.searchParams.set("via", slug);
  return url.toString();
}

/** De `via` uit de adresbalk, of null wanneer ze er niet (bruikbaar) staat. */
export function cleanVia(raw: string | undefined | null): string | null {
  const value = raw?.trim().toLowerCase();
  if (!value || value.length > MAX_VIA || !/^[a-z0-9][a-z0-9_-]*$/.test(value)) return null;
  return value;
}

/**
 * Schrijft een bezoek weg. Vangt elke fout op: een statistiek mag nooit iemand
 * tegenhouden die de app wil downloaden. Een linkvoorbeeld (Discord, WhatsApp, een
 * zoekrobot) telt niet.
 */
export async function recordAppPageVisit({
  via,
  userAgent,
  toStore,
}: {
  via: string | null;
  userAgent: string | null;
  toStore: boolean;
}): Promise<void> {
  if (isLinkPreviewAgent(userAgent)) return;
  const agent = userAgent ?? "";
  try {
    await prisma.appPageVisit.create({
      data: {
        via,
        platform: platformFromUserAgent(agent) ?? "other",
        inApp: inAppBrowser(agent),
        toStore,
      },
    });
  } catch (error) {
    console.error("[app-page] bezoek niet bewaard", error);
  }
}
