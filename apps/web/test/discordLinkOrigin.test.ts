import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }));
const session = vi.hoisted(() => ({ value: null as null | { user: { id: string } } }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => jar, headers: async () => new Headers({ "x-forwarded-proto": "https" }) }));
vi.mock("@/lib/session", () => ({ getActualSession: async () => session.value }));
vi.mock("@/lib/discord/link", () => ({ linkRefusal: async () => null, linkVerifiedDiscord: async () => ({ ok: true }) }));

import { GET as callback } from "@/app/api/discord/callback/route";
import { GET as start } from "@/app/api/discord/start/route";

// Zo ziet de container het verzoek achter de proxy.
const inside = (path: string) => new Request(`https://localhost:3000${path}`);
const location = (response: Response) => response.headers.get("location") ?? "";

describe("adressen van de Discord-koppeling achter de proxy", () => {
  beforeEach(() => {
    vi.stubEnv("VTK_MAIN_URL", undefined);
    vi.stubEnv("BETTER_AUTH_URL", "https://dev.vtk.be");
    vi.stubEnv("DISCORD_LINK_CLIENT_SECRET", "x".repeat(32));
    session.value = null;
  });
  afterEach(() => vi.unstubAllEnvs());

  it("stuurt een bezoeker zonder sessie naar het publieke adres", async () => {
    expect(location(await start(inside("/api/discord/start?locale=nl")))).toBe("https://dev.vtk.be/inloggen?next=%2Fdiscord");
    expect(location(await callback(inside("/api/discord/callback")))).toMatch(/^https:\/\/dev\.vtk\.be\//);
  });

  it("geeft Discord het publieke adres om naar terug te keren", async () => {
    session.value = { user: { id: "u" } };
    const target = new URL(location(await start(inside("/api/discord/start?locale=nl"))));
    expect(target.searchParams.get("redirect_uri")).toBe("https://dev.vtk.be/api/discord/callback");
  });
});
