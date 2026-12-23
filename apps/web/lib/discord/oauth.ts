import "server-only";

/**
 * "Aanmelden met Discord": bewijst van wie het Discord-account is. Een knop met
 * een ondertekende link volstaat daar niet voor, want die link kan je doorsturen
 * zodat iemand anders jouw Discord-account aan zijn VTK-account hangt.
 *
 * Dit is de applicatie van de VTK bot, niet die van de peilingen.
 */
const VTK_BOT_APPLICATION_ID = "1556007049379188796";
const TIMEOUT_MS = 10_000;

export const DISCORD_STATE_COOKIE = "vtk_discord_link_state";

function clientSecret(): string | null {
  return process.env.DISCORD_LINK_CLIENT_SECRET?.trim() || null;
}

function clientId(): string {
  return process.env.DISCORD_LINK_CLIENT_ID?.trim() || VTK_BOT_APPLICATION_ID;
}

export function discordLoginConfigured(): boolean {
  return clientSecret() !== null;
}

export function discordRedirectUri(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/api/discord/callback`;
}

export function discordAuthorizeUrl(origin: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: discordRedirectUri(origin),
    response_type: "code",
    // Enkel wie het is: geen e-mailadres, geen lijst van servers.
    scope: "identify",
    state,
  });
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

export type DiscordIdentity = { discordId: string; username: string };

/** Ruilt de code in en vraagt Discord wie er aangemeld is. Het token bewaren we niet. */
export async function exchangeDiscordCode(origin: string, code: string): Promise<DiscordIdentity | null> {
  const secret = clientSecret();
  if (!secret) return null;
  try {
    const tokenResponse = await fetch("https://discord.com/api/v10/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId(),
        client_secret: secret,
        grant_type: "authorization_code",
        code,
        redirect_uri: discordRedirectUri(origin),
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!tokenResponse.ok) return null;
    const token = (await tokenResponse.json()) as { access_token?: unknown };
    if (typeof token.access_token !== "string") return null;

    const meResponse = await fetch("https://discord.com/api/v10/users/@me", {
      headers: { authorization: `Bearer ${token.access_token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!meResponse.ok) return null;
    const me = (await meResponse.json()) as { id?: unknown; username?: unknown };
    if (typeof me.id !== "string" || !/^\d{15,22}$/.test(me.id)) return null;
    return { discordId: me.id, username: typeof me.username === "string" ? me.username : "" };
  } catch {
    return null;
  }
}
