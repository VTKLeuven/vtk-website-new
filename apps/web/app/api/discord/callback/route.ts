import { cookies } from "next/headers";
import { waitForBot } from "@/lib/discord/botQueue";
import { linkVerifiedDiscord } from "@/lib/discord/link";
import { DISCORD_STATE_COOKIE, exchangeDiscordCode } from "@/lib/discord/oauth";
import { getActualSession } from "@/lib/session";
import { siteUrl } from "@/lib/seo";

export const runtime = "nodejs";

/**
 * Terugkeer van Discord. Dit adres staat in de Developer Portal bij Redirects;
 * daarom zit de taal in de state en niet in de URL.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const expected = jar.get(DISCORD_STATE_COOKIE)?.value;
  jar.delete(DISCORD_STATE_COOKIE);
  // Niet de host van het verzoek: achter de proxy is dat het adres in de container.
  const origin = siteUrl();
  const base = `${origin}${expected?.startsWith("en.") ? "/en" : ""}`;
  const fail = (code: string) => Response.redirect(`${base}/discord?fout=${code}`, 302);

  const session = await getActualSession();
  if (!session) return Response.redirect(`${base}/inloggen?next=${encodeURIComponent("/discord")}`, 302);
  if (!expected || url.searchParams.get("state") !== expected) return fail("STATE");
  if (url.searchParams.get("error")) return fail("CANCELLED");
  const code = url.searchParams.get("code");
  if (!code) return fail("STATE");

  const identity = await exchangeDiscordCode(origin, code);
  if (!identity) return fail("DISCORD_FAILED");
  const result = await linkVerifiedDiscord(session.user.id, identity, new Date());
  if (!result.ok) return fail(result.reason);

  const ready = await waitForBot(identity.discordId);
  return Response.redirect(`${base}/discord?gekoppeld=${ready ? "1" : "wacht"}`, 302);
}
