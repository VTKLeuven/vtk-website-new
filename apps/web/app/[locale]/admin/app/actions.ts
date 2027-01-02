"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@vtk/db";
import { resolveMemberLines, type ResolvedEntry } from "@/lib/google/kiesploegMembers";
import { requirePermission, requireSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { type SaveState, saveError, saveOk } from "@/lib/saveState";
import { APP_LINKS_SETTING, cleanLink } from "@/lib/appLinks";
import { APP_GAMES } from "@/lib/app-api/contract";
import { spelDate } from "@/lib/spel/daily";
import { liveTurns, parseLineup, type SpelLineupConfig } from "@/lib/spel/lineup";
import { saveSpelLineup } from "@/lib/spel/lineupSetting";
import { cleanGameUrl, parseFeatured } from "@/lib/spel/featured";
import { getFeaturedGame, saveFeaturedGame } from "@/lib/spel/featuredSetting";
import { readImageField, resolveImageKey } from "@/lib/imageField";
import { saveBuildingLocks } from "@/lib/app-api/studyLocks";
import { parseBuildingLocks } from "@/lib/app-api/studyLockRules";
import { STUDY_BUILDINGS } from "@/lib/app-api/contract";
import {
  StudyEasterEggError,
  addStudyCouple,
  removeStudyCouple,
  removeStudyKringSash,
  onePerLine,
  setStudyKringSashes,
} from "@/lib/app-api/studyEasterEggs";
import { saveAllLeuvenConfig } from "@/lib/app-api/studyAllLeuven";
import { cleanDay } from "@/lib/app-api/studyAllLeuvenRules";
import { brusselsYMD, ymdKey } from "@/lib/brussels";
import { grantStudySecretBuilding, revokeStudySecretBuilding } from "@/lib/app-api/studySecretBuildings";
import { encryptSecret } from "@/lib/secrets";
import {
  ANDROID_STATUSES,
  ANDROID_TRACKS,
  APP_RELEASES_SETTING,
  VERSION_PATTERN,
  addReleaseLog,
  classifyDispatchError,
  dispatchRelease,
  getReleaseToken,
  releaseApp,
  verifyReleaseToken,
  type ReleaseLogEntry,
  type ReleasePlatform,
  type ReleaseRequest,
} from "@/lib/app-releases";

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
  const parsed = parseLineup({
    mode: formData.get("mode"),
    games,
    perTurn: formData.get("perTurn"),
    days: formData.get("days"),
    turns: readTurns(formData.get("turns")),
  });
  const config = { ...parsed, turns: liveTurns(parsed, spelDate(new Date())) };
  await saveSpelLineup(config);

  const off = Object.values(games).filter((state) => state === "off").length;
  const chosen = Object.keys(config.turns).length;
  await logAudit({
    action: "update",
    entity: "spelLineup",
    target: "Spelletjes in de app",
    summary:
      config.mode === "rotation"
        ? `rotatie: ${config.perTurn} per ${config.days} dag${config.days === 1 ? "" : "en"}${off ? `, ${off} uit` : ""}${chosen ? `, ${chosen} beurt${chosen === 1 ? "" : "en"} zelf gekozen` : ""}`
        : `alles tegelijk${off ? `, ${off} uit` : ""}`,
  });

  revalidatePath("/[locale]/admin/app/spelletjes", "page");
  return saveOk();
}

/** De zelf gekozen beurten uit het formulier; `parseLineup` kijkt na wat erin staat. */
function readTurns(raw: FormDataEntryValue | null): unknown {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Het uitgelichte spel onder Almadle (Admin › Website › App › Spelletjes). Ook dit
 * leest de app mee met `GET /api/app/v1/spel`.
 */
export async function saveFeaturedGameAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("home.edit");

  const field = (name: string) => String(formData.get(name) ?? "").trim();
  const enabled = formData.get("enabled") === "1";
  const url = field("url");
  // Uit mag onvolledig blijven; een link die er staat, moet wel altijd kloppen.
  if (enabled && !field("title")) return saveError("MISSING_TITLE");
  if (url ? !cleanGameUrl(url) : enabled) return saveError("INVALID_LINK");
  const image = readImageField(formData);
  if (image.kind === "invalid") return saveError("INVALID_IMAGE");

  const config = parseFeatured({
    enabled,
    title: field("title"),
    textNl: field("textNl"),
    textEn: field("textEn"),
    url,
    imageKey: resolveImageKey(image, (await getFeaturedGame()).imageKey),
  });
  await saveFeaturedGame(config);
  await logAudit({
    action: "update",
    entity: "spelFeatured",
    target: "Uitgelicht spel in de app",
    summary: `${enabled ? "aan" : "uit"}${config.title ? `: ${config.title}` : ""}`,
  });

  revalidatePath("/[locale]/admin/app/spelletjes", "page");
  return saveOk();
}

/**
 * Heel Leuven aan of uit, met een laatste dag (Admin › Website › App › Blokken). De app
 * leest het mee met het overzicht van Blokken, dus het werkt zonder update.
 */
export async function saveAllLeuvenAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("home.edit");

  const on = formData.get("on") === "1";
  const raw = String(formData.get("until") ?? "").trim();
  const until = raw ? cleanDay(raw) : null;
  if (raw && !until) return saveError("INVALID_DATE");
  // Uitzetten mag altijd, ook met een oude datum die er nog stond.
  if (on && until && until < ymdKey(brusselsYMD(new Date()))) return saveError("PAST_DATE");
  await saveAllLeuvenConfig({ on, until });
  await logAudit({
    action: "update",
    entity: "studyAllLeuven",
    target: "Heel Leuven in Blokken",
    summary: on ? (until ? `aan tot en met ${until}` : "aan") : "uit",
  });

  revalidatePath("/[locale]/admin/app/blokken", "page");
  return saveOk();
}

/**
 * Welke gebouwen in Blokken je eerst ontgrendelt, en voor hoeveel bakstenen (Admin ›
 * Website › App › Gebouwen). Leeg of 0 is open. Wie al betaalde, houdt het gebouw.
 */
export async function saveBuildingLocksAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("home.edit");

  const raw: Record<string, string> = {};
  for (const { key } of STUDY_BUILDINGS) {
    const value = String(formData.get(`price:${key}`) ?? "").trim();
    if (value && !/^\d+$/.test(value)) return saveError("INVALID_PRICE");
    raw[key] = value;
  }
  const locks = parseBuildingLocks(raw);
  await saveBuildingLocks(locks);

  const count = Object.keys(locks).length;
  await logAudit({
    action: "update",
    entity: "studyBuildingLocks",
    target: "Vergrendelde gebouwen in Blokken",
    summary: count === 0 ? "alles open" : Object.entries(locks).map(([key, price]) => `${key}: ${price}`).join(", "),
  });

  revalidatePath("/[locale]/admin/app/gebouwen", "page");
  return saveOk();
}

/**
 * Start een build van een app op GitHub Actions, per gekozen platform een run
 * (Admin › Website › App › App releases). Met "indienen" gaat de build daarna
 * naar TestFlight of naar een track in de Play Console. Zie docs/app-releases.md.
 */
export async function startAppReleaseAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("app.release");

  const app = releaseApp(String(formData.get("app") ?? ""));
  if (!app) return saveError("UNKNOWN_APP");
  const platforms = (["ios", "android"] as const).filter((p) => formData.get(`platform:${p}`) === "on");
  if (platforms.length === 0) return saveError("NO_PLATFORM");
  const version = String(formData.get("version") ?? "").trim().replace(/^v/, "");
  if (!VERSION_PATTERN.test(version)) return saveError("INVALID_VERSION");
  const track = String(formData.get("track") ?? "internal");
  const status = String(formData.get("status") ?? "draft");
  if (!(ANDROID_TRACKS as readonly string[]).includes(track) || !(ANDROID_STATUSES as readonly string[]).includes(status)) {
    return saveError("INVALID_TRACK");
  }
  const submit = formData.get("submit") === "on";
  const changesNotSentForReview = formData.get("changesNotSentForReview") === "on";
  const notes = String(formData.get("notes") ?? "").trim();

  const { token } = await getReleaseToken();
  if (!token) return saveError("NO_TOKEN");

  const started: ReleaseLogEntry[] = [];
  let failed = 0;
  let lastError: ReturnType<typeof classifyDispatchError> = "GITHUB_FAILED";
  for (const platform of platforms) {
    const request: ReleaseRequest = {
      platform,
      version,
      submit,
      track: track as ReleaseRequest["track"],
      status: status as ReleaseRequest["status"],
      changesNotSentForReview,
      notes,
    };
    try {
      const runId = await dispatchRelease(token, app, request);
      started.push({
        app: app.key,
        platform,
        runId,
        version,
        submit,
        ...(platform === "android" ? { track, status } : {}),
        by: session.user.name,
        at: new Date().toISOString(),
      });
    } catch (error) {
      console.error(`[app-releases] ${app.name} ${platform} niet gestart`, error);
      lastError = classifyDispatchError(error);
      failed++;
    }
  }

  if (started.length) {
    await addReleaseLog(started);
    const label: Record<ReleasePlatform, string> = { ios: "iOS", android: "Android" };
    await logAudit({
      action: "create",
      entity: "appRelease",
      target: `${app.name} ${version}`,
      summary: started
        .map((s) =>
          s.platform === "ios"
            ? `${label.ios}${s.submit ? " naar TestFlight" : ""}`
            : `${label.android}${s.submit ? ` naar ${s.track} (${s.status}${changesNotSentForReview ? ", handmatige review" : ""})` : ""}`,
        )
        .join(", "),
    });
  }
  revalidatePath("/[locale]/admin/app/releases", "page");
  if (failed) return saveError(started.length ? "PARTIAL" : lastError);
  return saveOk();
}

/**
 * De GitHub-token waarmee de site de workflows start. Enkel een superadmin: wie
 * ze heeft, kan in elke repo van die persoon schrijven. Leeg laten houdt de
 * bestaande; `clear` wist ze (dan geldt `APP_RELEASES_GITHUB_TOKEN` weer).
 */
export async function saveAppReleaseTokenAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requireSession();
  if (!session.user.isSuperAdmin) throw new Error("FORBIDDEN");

  const token = String(formData.get("token") ?? "").trim();
  const clear = formData.get("intent") === "clear";
  if (!clear && !token) return saveError("EMPTY_TOKEN");
  if (token && !/^(ghp_|github_pat_)[A-Za-z0-9_]+$/.test(token)) return saveError("INVALID_TOKEN");

  if (clear) {
    await prisma.setting.deleteMany({ where: { key: APP_RELEASES_SETTING } });
  } else {
    const check = await verifyReleaseToken(token);
    if (!check.ok) return saveError(check.reason);
    const value = { tokenEnc: encryptSecret(token) };
    await prisma.setting.upsert({
      where: { key: APP_RELEASES_SETTING },
      create: { key: APP_RELEASES_SETTING, value },
      update: { value },
    });
  }
  await logAudit({
    action: "update",
    entity: "appReleaseSettings",
    target: "GitHub-token voor app releases",
    summary: clear ? "gewist" : "vervangen",
  });
  revalidatePath("/[locale]/admin/app/releases", "page");
  return saveOk();
}

/**
 * De easter eggs van Blokken (Admin › Website › App › Easter eggs): koppels op de
 * groepsfoto van het praesidium, kringlinten en verborgen gebouwen, per gebruiker. Je zoekt mensen op naam,
 * dus naast `home.edit` ook `users.search`, zoals de zoekbalk zelf.
 */
async function requireEasterEggAdmin() {
  const session = await requirePermission("home.edit");
  if (!session.user.isSuperAdmin && !session.permissions.includes("users.search")) {
    throw new Error("FORBIDDEN");
  }
}

function easterEggError(err: unknown): SaveState {
  if (err instanceof StudyEasterEggError) return saveError(err.code);
  throw err;
}

async function nameOf(userId: string): Promise<string> {
  return (await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? userId;
}

export async function addStudyCoupleAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireEasterEggAdmin();
  const a = String(formData.get("a") ?? "");
  const b = String(formData.get("b") ?? "");
  try {
    await addStudyCouple(a, b);
  } catch (err) {
    return easterEggError(err);
  }
  await logAudit({ action: "create", entity: "studyEasterEggs", target: `${await nameOf(a)} en ${await nameOf(b)}`, summary: "koppel" });
  revalidatePath("/[locale]/admin/app/easter-eggs", "page");
  return saveOk();
}

export async function removeStudyCoupleAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireEasterEggAdmin();
  const userId = String(formData.get("userId") ?? "");
  const name = await nameOf(userId);
  await removeStudyCouple(userId);
  await logAudit({ action: "delete", entity: "studyEasterEggs", target: name, summary: "koppel" });
  revalidatePath("/[locale]/admin/app/easter-eggs", "page");
  return saveOk();
}

/** Leest een geplakte lijst namen en zegt per regel wie het werd. Bewaart niets. */
export async function resolveSashPeopleAction(text: string): Promise<ResolvedEntry[] | null> {
  await requireEasterEggAdmin();
  if (typeof text !== "string" || text.length > 50_000) return null;
  return resolveMemberLines({ text: onePerLine(text), domain: "vtk.be" });
}

/** Iedereen uit de lijst (`userId` per persoon) het lint van één kring (`key`). */
export async function setStudyKringSashesAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireEasterEggAdmin();
  const userIds = formData.getAll("userId").map(String);
  const key = String(formData.get("key") ?? "");
  try {
    await setStudyKringSashes(userIds, key);
  } catch (err) {
    return easterEggError(err);
  }
  const people = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { name: true }, orderBy: { name: "asc" } });
  await logAudit({ action: "create", entity: "studyEasterEggs", target: people.map((user) => user.name).join(", "), summary: key });
  revalidatePath("/[locale]/admin/app/easter-eggs", "page");
  return saveOk();
}

export async function removeStudyKringSashAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireEasterEggAdmin();
  const userId = String(formData.get("userId") ?? "");
  const name = await nameOf(userId);
  await removeStudyKringSash(userId);
  await logAudit({ action: "delete", entity: "studyEasterEggs", target: name, summary: "kringlint" });
  revalidatePath("/[locale]/admin/app/easter-eggs", "page");
  return saveOk();
}

export async function grantStudySecretBuildingAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireEasterEggAdmin();
  const userId = String(formData.get("userId") ?? "");
  const key = String(formData.get("key") ?? "");
  try {
    await grantStudySecretBuilding(userId, key);
  } catch (err) {
    return easterEggError(err);
  }
  await logAudit({ action: "create", entity: "studyEasterEggs", target: await nameOf(userId), summary: `gebouw ${key}` });
  revalidatePath("/[locale]/admin/app/easter-eggs", "page");
  return saveOk();
}

export async function revokeStudySecretBuildingAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requireEasterEggAdmin();
  const userId = String(formData.get("userId") ?? "");
  const key = String(formData.get("key") ?? "");
  const name = await nameOf(userId);
  await revokeStudySecretBuilding(userId, key);
  await logAudit({ action: "delete", entity: "studyEasterEggs", target: name, summary: `gebouw ${key}` });
  revalidatePath("/[locale]/admin/app/easter-eggs", "page");
  return saveOk();
}
