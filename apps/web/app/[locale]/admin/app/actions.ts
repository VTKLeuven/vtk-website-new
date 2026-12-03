"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@vtk/db";
import { requirePermission } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { type SaveState, saveError, saveOk } from "@/lib/saveState";
import { APP_LINKS_SETTING, cleanLink } from "@/lib/appLinks";
import { APP_GAMES } from "@/lib/app-api/contract";
import { parseLineup, type SpelLineupConfig } from "@/lib/spel/lineup";
import { saveSpelLineup } from "@/lib/spel/lineupSetting";

/**
 * Bewaart de links naar de app in de winkels (Admin › Website › App). Een leeg
 * veld wist de link; `vtk.be/app` toont dan enkel nog de andere winkel.
 */
export async function saveAppLinksAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("home.edit");

  const rawIos = String(formData.get("ios") ?? "").trim();
  const rawAndroid = String(formData.get("android") ?? "").trim();
  const ios = cleanLink(rawIos);
  const android = cleanLink(rawAndroid);
  // Iets ingevuld dat geen https-link is: niet stil weggooien maar melden.
  if ((rawIos && !ios) || (rawAndroid && !android)) return saveError("INVALID_LINK");

  await prisma.setting.upsert({
    where: { key: APP_LINKS_SETTING },
    create: { key: APP_LINKS_SETTING, value: { ios, android } },
    update: { value: { ios, android } },
  });
  await logAudit({
    action: "update",
    entity: "appLinks",
    target: "Links naar de app",
    summary: [ios ? "App Store" : null, android ? "Google Play" : null].filter(Boolean).join(" en ") || "gewist",
  });

  revalidatePath("/[locale]/admin/app/links", "page");
  revalidatePath("/[locale]/app", "page");
  return saveOk();
}

/**
 * Welke spelletjes de app toont (Admin › Website › App › Spelletjes). De app
 * leest het mee met `GET /api/app/v1/spel`, dus het geldt meteen, zonder update.
 */
export async function saveSpelLineupAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("home.edit");

  const games: SpelLineupConfig["games"] = {};
  for (const { key } of APP_GAMES) {
    const state = formData.get(`game:${key}`);
    if (state === "off" || state === "always") games[key] = state;
  }
  const config = parseLineup({
    mode: formData.get("mode"),
    games,
    perTurn: formData.get("perTurn"),
    days: formData.get("days"),
  });
  await saveSpelLineup(config);

  const off = Object.values(games).filter((state) => state === "off").length;
  await logAudit({
    action: "update",
    entity: "spelLineup",
    target: "Spelletjes in de app",
    summary:
      config.mode === "rotation"
        ? `rotatie: ${config.perTurn} per ${config.days} dag${config.days === 1 ? "" : "en"}${off ? `, ${off} uit` : ""}`
        : `alles tegelijk${off ? `, ${off} uit` : ""}`,
  });

  revalidatePath("/[locale]/admin/app/spelletjes", "page");
  return saveOk();
}
