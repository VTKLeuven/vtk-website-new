import { cookies } from "next/headers";
import { logAudit } from "@/lib/audit";
import { linkVerifiedDiscord } from "@/lib/discord/link";
import { DISCORD_STATE_COOKIE, exchangeDiscordCode } from "@/lib/discord/oauth";
import { getActualSession } from "@/lib/session";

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
  const base = `${url.origin}${expected?.startsWith("en.") ? "/en" : ""}`;
  const fail = (code: string) => Response.redirect(`${base}/discord?fout=${code}`, 302);

  const session = await getActualSession();
  if (!session) return Response.redirect(`${base}/inloggen?next=${encodeURIComponent("/discord")}`, 302);
  if (!expected || url.searchParams.get("state") !== expected) return fail("STATE");
  if (url.searchParams.get("error")) return fail("CANCELLED");
  const code = url.searchParams.get("code");
  if (!code) return fail("STATE");

  const identity = await exchangeDiscordCode(url.origin, code);
  if (!identity) return fail("DISCORD_FAILED");
  const result = await linkVerifiedDiscord(session.user.id, identity, new Date());
  if (!result.ok) return fail(result.reason);

  await logAudit({
    action: "update",
    entity: "user",
    entityId: session.user.id,
    target: session.user.name,
    summary: `zelf gekoppeld aan het Discord-account ${identity.username || identity.discordId}`,
  });
  return Response.redirect(`${base}/discord?gekoppeld=1`, 302);
}
