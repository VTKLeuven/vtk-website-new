import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock("@vtk/db", () => ({ prisma: { appPageVisit: { create: mocks.create } } }));

import { cleanVia, inAppBrowser, isAppPageUrl, recordAppPageVisit, withVia } from "@/lib/appPageVisits";

const IPHONE_INSTAGRAM =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,3; iOS 18_1; nl_BE; nl; scale=3.00; 1290x2796; 663658431)";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const DISCORD_PREVIEW = "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)";

describe("isAppPageUrl", () => {
  it("herkent vtk.be/app, ook in het Engels en met parameters", () => {
    expect(isAppPageUrl("https://vtk.be/app")).toBe(true);
    expect(isAppPageUrl("https://www.vtk.be/en/app/")).toBe(true);
    expect(isAppPageUrl("https://vtk.be/app?utm=1")).toBe(true);
    expect(isAppPageUrl("/app")).toBe(true);
  });

  it("laat een andere pagina of een andere site staan", () => {
    expect(isAppPageUrl("https://vtk.be/apps/groepjesmaker")).toBe(false);
    expect(isAppPageUrl("https://vtk.be/kalender")).toBe(false);
    expect(isAppPageUrl("https://example.com/app")).toBe(false);
  });
});

describe("withVia", () => {
  it("zet de slug op een link naar vtk.be/app", () => {
    expect(withVia("https://vtk.be/app", "app-d")).toBe("https://vtk.be/app?via=app-d");
  });

  it("laat een ander doel en een met de hand gezette via staan", () => {
    expect(withVia("https://vtk.be/kalender", "kal")).toBe("https://vtk.be/kalender");
    expect(withVia("https://vtk.be/app?via=affiche", "app")).toBe("https://vtk.be/app?via=affiche");
  });
});

describe("cleanVia", () => {
  it("neemt een slug aan en weigert de rest", () => {
    expect(cleanVia("App-D")).toBe("app-d");
    expect(cleanVia("")).toBeNull();
    expect(cleanVia("<script>")).toBeNull();
    expect(cleanVia("a".repeat(80))).toBeNull();
  });
});

describe("inAppBrowser", () => {
  it("herkent de browser van Instagram", () => {
    expect(inAppBrowser(IPHONE_INSTAGRAM)).toBe("instagram");
    expect(inAppBrowser(ANDROID_CHROME)).toBeNull();
  });
});

describe("recordAppPageVisit", () => {
  beforeEach(() => mocks.create.mockReset());

  it("bewaart platform, app en of het naar de winkel ging, zonder user-agent", async () => {
    await recordAppPageVisit({ via: "app", userAgent: IPHONE_INSTAGRAM, toStore: true });
    expect(mocks.create).toHaveBeenCalledWith({ data: { via: "app", platform: "ios", inApp: "instagram", toStore: true } });
  });

  it("telt een linkvoorbeeld van Discord niet", async () => {
    await recordAppPageVisit({ via: "app-d", userAgent: DISCORD_PREVIEW, toStore: false });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("slikt een fout in de databank in", async () => {
    mocks.create.mockRejectedValueOnce(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(recordAppPageVisit({ via: null, userAgent: ANDROID_CHROME, toStore: true })).resolves.toBeUndefined();
  });
});
