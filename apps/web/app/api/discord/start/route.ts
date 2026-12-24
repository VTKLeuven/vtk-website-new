import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { linkRefusal } from "@/lib/discord/link";
import { DISCORD_STATE_COOKIE, discordAuthorizeUrl, discordLoginConfigured } from "@/lib/discord/oauth";
import { getActualSession } from "@/lib/session";
import { siteUrl } from "@/lib/seo";

export const runtime = "nodejs";

/**
 * Stuurt een lid dat mag koppelen naar Discord. De `state` beschermt enkel de
 * terugkeer; wie het lid is, komt daar uit de sessie en nooit uit de state.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const locale = url.searchParams.get("locale") === "en" ? "en" : "nl";
  // Niet de host van het verzoek: achter de proxy is dat het adres in de container.
  const origin = siteUrl();
  const base = `${origin}${locale === "en" ? "/en" : ""}`;

  const session = await getActualSession();
  if (!session) return Response.redirect(`${base}/inloggen?next=${encodeURIComponent("/discord")}`, 302);
  if (!discordLoginConfigured()) return Response.redirect(`${base}/discord?fout=NOT_CONFIGURED`, 302);
  const refusal = await linkRefusal(session.user.id, null, new Date());
  // Een moderator kan het Discord-account zelf toegelaten hebben. Welk account dat is,
  // weten we pas na Discord, dus daar beslist de callback.
  if (refusal === "BANNED" || refusal === "INACTIVE") return Response.redirect(`${base}/discord?fout=${refusal}`, 302);

  const state = `${locale}.${randomBytes(24).toString("base64url")}`;
  (await cookies()).set(DISCORD_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: (await headers()).get("x-forwarded-proto") === "https",
    path: "/",
    maxAge: 600,
  });
  return Response.redirect(discordAuthorizeUrl(origin, state), 302);
}
