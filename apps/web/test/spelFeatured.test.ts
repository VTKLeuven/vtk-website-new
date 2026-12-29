import { existsSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Het uitgelichte spel onder Almadle in de app (29 december 2026). */
const { find, upsert, audit } = vi.hoisted(() => ({ find: vi.fn(), upsert: vi.fn(), audit: vi.fn() }));
vi.mock("@vtk/db", () => ({ prisma: { setting: { findUnique: find, upsert } } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/session", () => ({ requirePermission: vi.fn(async () => ({})), requireSession: vi.fn() }));
vi.mock("@/lib/audit", () => ({ logAudit: audit }));

import { saveFeaturedGameAction } from "@/app/[locale]/admin/app/actions";
import { requirePermission } from "@/lib/session";
import { DEFAULT_FEATURED, MAX_FEATURED_TEXT, MAX_FEATURED_TITLE, cleanGameUrl, featuredCard, ownCover, parseFeatured } from "@/lib/spel/featured";
import { appFeaturedGame } from "@/lib/spel/featuredSetting";

const request = new Request("https://intern/api/app/v1/spel", { headers: { "x-forwarded-host": "app.vtk.be", "x-forwarded-proto": "https" } });
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const save = (fields: Record<string, string>) => saveFeaturedGameAction({} as never, form(fields));
const saved = () => upsert.mock.calls.at(-1)?.[0].update.value;

describe("het uitgelichte spel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    find.mockResolvedValue(null);
  });

  it("is Angela zolang niemand iets instelde, met een omslag die bestaat en op vtk.be zelf staat", async () => {
    const game = await appFeaturedGame(request, "nl");
    expect(game).toMatchObject({ title: "Angela Unleashed", url: "https://angela-unleashed.vtk.be/" });
    // app.vtk.be geeft enkel /api door aan de site.
    expect(game!.imageUrl).toMatch(/\/spel\/angela-unleashed\.webp$/);
    expect(game!.imageUrl).not.toContain("app.vtk.be");
    expect(existsSync(path.join(process.cwd(), "public", ownCover(DEFAULT_FEATURED.url)!))).toBe(true);
    expect(DEFAULT_FEATURED.title.length).toBeLessThanOrEqual(MAX_FEATURED_TITLE);
    expect(Math.max(DEFAULT_FEATURED.textNl.length, DEFAULT_FEATURED.textEn.length)).toBeLessThanOrEqual(MAX_FEATURED_TEXT);
  });

  it("verdwijnt uit de app wanneer het uit staat, en onthoudt wat er stond", async () => {
    expect(await save({ ...asFields(DEFAULT_FEATURED), enabled: "0" })).toMatchObject({ status: "success" });
    expect(saved()).toEqual({ ...DEFAULT_FEATURED, enabled: false });
    find.mockResolvedValue({ value: saved() });
    expect(await appFeaturedGame(request, "nl")).toBeNull();
  });

  it("toont een ander spel met zijn eigen omslag, en Nederlands als het Engels ontbreekt", async () => {
    await save({ enabled: "1", title: " Kubb ", textNl: "Gooi ze om", textEn: "", url: "https://kubb.example/spel", imageKey: "images/abc.jpg" });
    find.mockResolvedValue({ value: saved() });
    expect(await appFeaturedGame(request, "en")).toEqual({
      title: "Kubb",
      text: "Gooi ze om",
      url: "https://kubb.example/spel",
      imageUrl: "https://app.vtk.be/api/media/images/abc.jpg",
    });
  });

  it("laat de omslag staan tenzij je ze wist, en geeft een ander spel nooit die van Angela", async () => {
    const other = { enabled: "1", title: "Kubb", textNl: "x", textEn: "", url: "https://kubb.example/", imageKey: "" };
    find.mockResolvedValue({ value: { ...DEFAULT_FEATURED, imageKey: "images/abc.jpg" } });
    await save(other);
    expect(saved().imageKey).toBe("images/abc.jpg");
    await save({ ...other, imageKey__cleared: "1" });
    expect(saved().imageKey).toBeNull();
    find.mockResolvedValue({ value: saved() });
    expect((await appFeaturedGame(request, "nl"))!.imageUrl).toBeNull();
  });

  it("weigert een slechte link, een lege naam en een vreemd bestand", async () => {
    const good = { enabled: "1", title: "Kubb", url: "https://kubb.example/" };
    for (const [fields, code] of [
      [{ ...good, url: "http://kubb.example/" }, "INVALID_LINK"],
      [{ ...good, url: "javascript:alert(1)" }, "INVALID_LINK"],
      [{ ...good, url: "" }, "INVALID_LINK"],
      [{ ...good, title: " " }, "MISSING_TITLE"],
      [{ ...good, imageKey: "bonnetjes/x.pdf" }, "INVALID_IMAGE"],
      [{ enabled: "0", title: "", url: "kubb" }, "INVALID_LINK"],
    ] as const) {
      expect(JSON.stringify(await save(fields))).toContain(code);
    }
    expect(upsert).not.toHaveBeenCalled();
    // Uit en leeg mag.
    expect(await save({ enabled: "0", title: "", url: "" })).toMatchObject({ status: "success" });
  });

  it("vraagt het recht home.edit", async () => {
    vi.mocked(requirePermission).mockRejectedValueOnce(new Error("geen recht"));
    await expect(save(asFields(DEFAULT_FEATURED))).rejects.toThrow("geen recht");
    expect(upsert).not.toHaveBeenCalled();
  });

  it("maakt van rommel in de databank niets dat de app kan openen", () => {
    expect(featuredCard(parseFeatured({ enabled: true, title: 4, url: "javascript:1" }), "nl")).toBeNull();
    expect(featuredCard(parseFeatured({ enabled: "ja", title: "x", url: "https://x.be" }), "nl")).toBeNull();
    expect(cleanGameUrl("https://jan:geheim@x.be")).toBeNull();
  });
});

function asFields(config: typeof DEFAULT_FEATURED): Record<string, string> {
  return { enabled: config.enabled ? "1" : "0", title: config.title, textNl: config.textNl, textEn: config.textEn, url: config.url, imageKey: config.imageKey ?? "" };
}
