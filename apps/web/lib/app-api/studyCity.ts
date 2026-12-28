import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";

import { kringSashesOf } from "@/lib/app-api/studyEasterEggs";
import { NEW_YEAR_HAT_KEY, NEW_YEAR_WRAPPED, newYearHatOf, openNewYearGift } from "@/lib/app-api/studyNewYear";
import { secretBuildingsOf } from "@/lib/app-api/studySecretBuildings";

import {
  currentLandmarkKey,
  STUDY_AVATARS,
  studyAvatarBase,
  STUDY_AVATAR_DRAWN,
  STUDY_AVATAR_FIGURE,
  STUDY_DRAWING_PRICE,
  STUDY_DRAWING_SLOTS,
  STUDY_BAT_SITTINGS,
  STUDY_BUILDINGS,
  STUDY_SECRET_BUILDINGS,
  studyBuildingsFor,
  STUDY_EARNED_AVATARS,
  STUDY_FREE_DAY_PRICE,
  STUDY_HEDGEHOG_BEFORE,
  STUDY_NEW_YEAR_HAT,
  STUDY_LOOK_DEFAULT,
  STUDY_LOOK_SAME,
  STUDY_PARADE_HOURS,
  STUDY_RUIN_CLEAR_PRICE,
  STUDY_THEMES,
  STUDY_TIERS,
  isStudyDrawing,
  studyLookPaidKeys,
  studyLookPrice,
  type AppStudyAchievementKey,
  type AppStudyEarnedAvatarKey,
  type AppStudyLandmark,
  type AppStudyLandmarkKey,
  type AppStudyTier,
  type AppStudyBuild,
  type AppStudyCity,
  type AppStudyCityPeriod,
  type AppStudyCollection,
  type AppStudyLook,
  type AppStudyRuinCleared,
  type AppStudyShop,
  type AppStudyShopErrorCode,
} from "@/lib/app-api/contract";
import { appStudyLookSchema } from "@/lib/app-api/schemas";
import {
  clipSession,
  closeAbandonedSessions,
  dayStart,
  freeDaysOf,
  landmarkStates,
  netSeconds,
  overlapping,
  secondsWithin,
  totalsPerDay,
  type StudySessionRow,
} from "@/lib/app-api/study";
import { getBuildingLocks } from "@/lib/app-api/studyLocks";
import { studyNotesFor } from "@/lib/app-api/studyNotes";
import { inPlace } from "@/lib/app-api/studyPlots";
import { foundVisitors, visitorsToday } from "@/lib/app-api/studyVisitors";
import {
  brusselsMinutesOfDay,
  brusselsWallClockMinutes,
  brusselsYMD,
  isoWeekKey,
  parseYMD,
  shiftYMD,
  ymdKey,
  type YMD,
} from "@/lib/brussels";

/**
 * Het Leuven van een lid: de gebouwen per dag, week, maand en jaar, de winkel met
 * avatars, thema's en je figuur, de vrije dagen, de verzameling en de prestaties.
 *
 * Wat je bouwt en wat het oplevert, beslist `lib/app-api/study.ts` bij het
 * afsluiten; hier wordt het enkel getoond en uitgegeven. Zie "Samen blokken als
 * pixelstad" in `docs/design-decisions.md`.
 */

// ── Het eiland ──────────────────────────────────────────────────────────────

/** Meer gebouwen past er niet op een eiland, en zoveel bouwt niemand in een jaar. */
const MAX_BUILDS = 1000;

const firstOfMonth = (ymd: YMD): YMD => ({ year: ymd.year, month: ymd.month, day: 1 });

/** De eerste en de laatste dag van een periode. Een jaar loopt van 1 september. */
export function cityRange(period: AppStudyCityPeriod, back: number, now: Date): { from: YMD; to: YMD } {
  const today = brusselsYMD(now);
  if (period === "dag") {
    const day = shiftYMD(today, -back);
    return { from: day, to: day };
  }
  if (period === "week") {
    const weekday = (new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay() + 6) % 7;
    const monday = shiftYMD(today, -weekday - 7 * back);
    return { from: monday, to: shiftYMD(monday, 6) };
  }
  if (period === "maand") {
    const first = new Date(Date.UTC(today.year, today.month - 1 - back, 1));
    const from: YMD = { year: first.getUTCFullYear(), month: first.getUTCMonth() + 1, day: 1 };
    return { from, to: shiftYMD(firstOfMonth(shiftYMD(from, 31)), -1) };
  }
  const year = (today.month >= 9 ? today.year : today.year - 1) - back;
  return { from: { year, month: 9, day: 1 }, to: { year: year + 1, month: 8, day: 31 } };
}

export const studyBuildInclude = {
  sessions: { orderBy: { startedAt: "asc" }, select: { subject: true } },
} satisfies Prisma.StudyBuildInclude;

export function toAppBuild(build: Prisma.StudyBuildGetPayload<{ include: typeof studyBuildInclude }>): AppStudyBuild {
  return {
    id: build.id,
    building: build.building,
    startedAt: build.startedAt.toISOString(),
    seconds: build.seconds ?? 0,
    completed: build.completed,
    subject: build.sessions.find((session) => session.subject)?.subject ?? null,
    coins: build.coins,
  };
}

export async function studyBuild(userId: string, id: string): Promise<AppStudyBuild | null> {
  const build = await prisma.studyBuild.findFirst({
    where: { id, userId, endedAt: { not: null } },
    include: studyBuildInclude,
  });
  return build && toAppBuild(build);
}

/** Zoveel uur moet er in een bouwwerk zitten voor zijn werf blijft staan als je aan een ander werkt. */
const LANDMARK_STAYS_SECONDS = 60 * 60;

/**
 * De grote bouwwerken op een eiland: wat af is, waar je nu aan werkt, en waar je echt aan
 * gewerkt hebt. Een werf van enkele minuten van iemand die van gedacht veranderde, staat er
 * niet (28 december 2026, intake #73); haar tijd blijft wel tellen als je ze opnieuw kiest.
 */
export function landmarksOnIsland(landmarks: AppStudyLandmark[], current: AppStudyLandmarkKey | null): AppStudyLandmark[] {
  return landmarks.filter(
    ({ key, seconds, completed }) => seconds > 0 && (completed || key === current || seconds >= LANDMARK_STAYS_SECONDS),
  );
}

/** Tijd per vak, los van hoofdletters; de schrijfwijze van de laatste keer blijft staan. */
export function secondsPerSubject(sessions: StudySessionRow[], now: Date): AppStudyCity["subjects"] {
  const totals = new Map<string, { name: string | null; seconds: number }>();
  for (const session of sessions) {
    const name = session.subject?.trim() || null;
    const key = name?.toLowerCase() ?? "";
    const seconds = (totals.get(key)?.seconds ?? 0) + netSeconds(session, now);
    totals.set(key, { name, seconds });
  }
  return [...totals.values()].filter((entry) => entry.seconds > 0).sort((a, b) => b.seconds - a.seconds);
}

export async function studyCity(
  userId: string,
  period: AppStudyCityPeriod,
  back: number,
  now: Date = new Date(),
  request?: Request,
): Promise<AppStudyCity> {
  await closeAbandonedSessions(userId, now);
  const { from, to } = cityRange(period, back, now);
  const start = brusselsWallClockMinutes(from, 0);
  const end = brusselsWallClockMinutes(shiftYMD(to, 1), 0);

  const [builds, sessions, older, landmarks, profile, visitors, notes] = await Promise.all([
    prisma.studyBuild.findMany({
      where: { userId, endedAt: { not: null }, clearedAt: null, startedAt: { gte: start, lt: end } },
      orderBy: { startedAt: "desc" },
      take: MAX_BUILDS,
      include: studyBuildInclude,
    }),
    prisma.studySession.findMany({
      where: { userId, ...overlapping(start, end) },
      orderBy: { startedAt: "asc" },
    }),
    prisma.studySession.findFirst({ where: { userId, startedAt: { lt: start } }, select: { id: true } }),
    landmarkStates(userId, now, end),
    prisma.studyProfile.findUnique({ where: { userId }, select: { landmark: true } }),
    back === 0 ? visitorsToday(userId, now) : undefined,
    back === 0 && request ? studyNotesFor(request, userId, now) : undefined,
  ]);

  return {
    period,
    back,
    from: ymdKey(from),
    to: ymdKey(to),
    // Enkel wat binnen de periode liep; na middernacht telt voor de dag erna (15 december 2026).
    seconds: sessions.reduce((total, session) => total + secondsWithin(session, start, end, now), 0),
    builds: inPlace(builds.reverse()).map(toAppBuild),
    subjects: secondsPerSubject(
      sessions.flatMap((session) => clipSession(session, start, end, now) ?? []),
      now,
    ),
    hasOlder: older !== null,
    landmarks: landmarksOnIsland(landmarks, currentLandmarkKey(profile?.landmark)),
    visitors,
    notes,
    parade: back === 0 ? await paradeOf(userId, now) : null,
  };
}

/**
 * De parade: het grote bouwwerk dat het laatst af raakte, als dat minder dan een dag
 * geleden is. Wanneer het af raakte, zegt de avatar die het opleverde (`grantEarnedAvatars`
 * bij het afsluiten van die sessie).
 */
async function paradeOf(userId: string, now: Date): Promise<AppStudyCity["parade"]> {
  const since = new Date(now.getTime() - STUDY_PARADE_HOURS * 60 * 60 * 1000);
  const landmarkItems = STUDY_EARNED_AVATARS.flatMap((avatar) => ("landmark" in avatar ? [`avatar:${avatar.key}`] : []));
  const latest = await prisma.studyItem.findFirst({
    where: { userId, item: { in: landmarkItems }, createdAt: { gt: since } },
    orderBy: { createdAt: "desc" },
  });
  const avatar = latest && STUDY_EARNED_AVATARS.find((entry) => `avatar:${entry.key}` === latest.item);
  if (!latest || !avatar || !("landmark" in avatar)) return null;
  const [items, found] = await Promise.all([
    prisma.studyItem.findMany({ where: { userId, item: { startsWith: "avatar:" } }, orderBy: { createdAt: "asc" }, select: { item: true } }),
    foundVisitors(userId),
  ]);
  const avatars = [...FREE_ITEMS, ...items.map((row) => row.item)]
    .filter((item) => item.startsWith("avatar:"))
    .map((item) => item.slice("avatar:".length));
  return {
    landmark: avatar.landmark,
    until: new Date(latest.createdAt.getTime() + STUDY_PARADE_HOURS * 60 * 60 * 1000).toISOString(),
    avatars: [...new Set(avatars)],
    visitors: (found ?? []).filter((entry) => entry.count > 0).map((entry) => entry.key),
  };
}

// ── De winkel ───────────────────────────────────────────────────────────────

export class StudyShopError extends Error {
  constructor(readonly code: AppStudyShopErrorCode) {
    super(code);
    this.name = "StudyShopError";
  }
}

const PRICES: ReadonlyMap<string, number> = new Map([
  ...STUDY_AVATARS.map((avatar) => [`avatar:${avatar.key}`, avatar.price] as const),
  [`avatar:${STUDY_AVATAR_DRAWN}`, STUDY_DRAWING_PRICE] as const,
  ...STUDY_THEMES.map((theme) => [`theme:${theme.key}`, theme.price] as const),
]);
/**
 * Wat iedereen heeft, zoals het in `owned` staat. De gratis stukken van je figuur
 * horen er niet bij: dat zijn er meer dan honderd, en prijs 0 zegt het al.
 */
const FREE_ITEMS = [...PRICES].filter(([, price]) => price === 0).map(([item]) => item);
const EARNED_ITEMS: ReadonlySet<string> = new Set(STUDY_EARNED_AVATARS.map((avatar) => `avatar:${avatar.key}`));
const DEFAULT_THEME = STUDY_THEMES[0].key;
/** Een stuk van je figuur in de winkel: `look:top.labojas`. */
const LOOK_PREFIX = "look:";

/**
 * Wat iets in de winkel kost, of `null` voor iets dat niet bestaat of niet te koop is
 * (een stuk voor het praesidium).
 */
export function studyItemPrice(item: string): number | null {
  if (item.startsWith(LOOK_PREFIX)) {
    const price = studyLookPrice(item.slice(LOOK_PREFIX.length));
    return typeof price === "number" ? price : null;
  }
  return PRICES.get(item) ?? null;
}

/**
 * Of je op een post van het praesidium staat of stond, in welk werkingsjaar ook: dan
 * zijn het lint en de praesidiumkleren van jou. Je lint hou je ook na je jaar.
 */
async function wasPraesidium(userId: string): Promise<boolean> {
  const posts = await prisma.groupMembership.count({ where: { userId, group: { type: "PRAESIDIUM" } } });
  return posts > 0;
}

/**
 * Een easter egg (december 2026): de praeses van een andere kring krijgt het lint van zijn
 * kring (de stukken met `"kring"` in `STUDY_LOOK_ITEMS`). Wie, duidt het bestuur aan onder
 * Admin › Website › App › Easter eggs (`StudyKringSash`), per gebruiker en niet op naam.
 *
 * Wie op 1 januari om middernacht blokte, krijgt zo ook een hoedje (`studyNewYear.ts`).
 */
async function grantedLookKeys(userId: string, now: Date = new Date()): Promise<string[]> {
  return (await Promise.all([kringSashesOf(userId), newYearHatOf(userId, now)])).flat();
}

const LOOK_FIELDS = Object.keys(appStudyLookSchema.shape) as (keyof AppStudyLook)[];

/**
 * Je figuur zoals hij bewaard is, of `null` voor nog geen. Een veld dat niet meer kan
 * (een stuk dat er niet meer is), wordt dat van `STUDY_LOOK_DEFAULT`: liever een
 * gewoon T-shirt dan een winkel of groep die niet laadt. Van de extra's vallen enkel
 * die weg die niet meer bestaan.
 */
export function readStudyLook(stored: unknown): AppStudyLook | null {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return null;
  const fields = stored as Record<string, unknown>;
  return Object.fromEntries(
    LOOK_FIELDS.map((field) => {
      if (field === "extras" && Array.isArray(fields.extras)) {
        const extras = fields.extras.filter((extra) => appStudyLookSchema.shape.extras.element.safeParse(extra).success);
        const value = appStudyLookSchema.shape.extras.safeParse([...new Set(extras)]);
        return [field, value.success ? value.data : []];
      }
      const value = appStudyLookSchema.shape[field].safeParse(fields[field]);
      return [field, value.success ? value.data : STUDY_LOOK_DEFAULT[field]];
    }),
  ) as AppStudyLook;
}

/**
 * Wat je moet hebben om deze figuur te dragen: per stuk dat iets kost de sleutels in
 * `StudyItem` waarvan er één volstaat (de pet ook achterstevoren), en of er iets voor
 * het praesidium bij is.
 */
function requiredLookItems(look: AppStudyLook): { bought: string[][]; praesidium: boolean; granted: string[] } {
  const bought: string[][] = [];
  const granted: string[] = [];
  let praesidium = false;
  for (const key of studyLookPaidKeys(look)) {
    const same = STUDY_LOOK_SAME[key];
    const price = studyLookPrice(key);
    if (price === "praesidium") praesidium = true;
    else if (price === "kring" || price === "nieuwjaar") granted.push(key);
    else bought.push([`${LOOK_PREFIX}${key}`, ...(same ? [`${LOOK_PREFIX}${same}`] : [])]);
  }
  return { bought, praesidium, granted };
}

/**
 * Wat iets kost: een avatar of thema uit het contract, een stuk van je figuur, of een
 * gebouw dat het bestuur vergrendelde. `undefined`: dat bestaat niet.
 */
async function priceOf(item: string): Promise<number | undefined> {
  if (item.startsWith("building:")) return (await getBuildingLocks())[item.slice("building:".length)];
  return studyItemPrice(item) ?? undefined;
}

export async function studyShop(userId: string, now: Date = new Date()): Promise<AppStudyShop> {
  await grantEarnedAvatars(userId, now);
  const [profile, items, locks, praesidium, granted] = await Promise.all([
    prisma.studyProfile.findUnique({
      where: { userId },
      select: { coins: true, avatar: true, theme: true, look: true, drawings: true, drawingSlot: true },
    }),
    prisma.studyItem.findMany({ where: { userId }, select: { item: true } }),
    getBuildingLocks(),
    wasPraesidium(userId),
    grantedLookKeys(userId, now),
  ]);
  return {
    coins: profile?.coins ?? 0,
    owned: [...FREE_ITEMS, ...items.map((row) => row.item).filter((item) => item !== NEW_YEAR_WRAPPED)],
    buildings: Object.entries(locks).map(([key, price]) => ({ key, price })),
    avatar: profile?.avatar ?? null,
    theme: profile?.theme ?? DEFAULT_THEME,
    look: readStudyLook(profile?.look),
    praesidium,
    granted,
    drawings: readStudyDrawings(profile?.drawings),
    drawingSlot: profile?.drawingSlot ?? 0,
  };
}

/**
 * Muntjes afhouden, enkel wanneer er genoeg zijn. De voorwaarde zit in de update
 * zelf, zodat twee aankopen tegelijk het saldo niet onder nul krijgen.
 */
async function pay(tx: Prisma.TransactionClient, userId: string, price: number): Promise<void> {
  const { count } = await tx.studyProfile.updateMany({
    where: { userId, coins: { gte: price } },
    data: { coins: { decrement: price } },
  });
  if (count === 0) throw new StudyShopError("NOT_ENOUGH_COINS");
}

const isDuplicate = (error: unknown) => (error as { code?: string } | null)?.code === "P2002";

/**
 * Kopen, één ding of een lijst. Een lijst koopt alles of niets, voor de som; wat
 * niets kost of wat je al hebt, slaat ze over. Kopen wat je al hebt, kost dus niets
 * en is geen fout: twee keer tikken mag.
 */
export async function buyStudyItem(userId: string, items: string | readonly string[]): Promise<void> {
  const rows: { userId: string; item: string; price: number }[] = [];
  for (const item of [...new Set(typeof items === "string" ? [items] : items)].sort()) {
    // Een verdiende avatar koop je niet; die staat dus niet in de prijzen.
    const price = await priceOf(item);
    if (price === undefined) throw new StudyShopError("UNKNOWN_ITEM");
    if (price > 0) rows.push({ userId, item, price });
  }
  if (rows.length === 0) return;
  await prisma.$transaction(async (tx) => {
    // Wat er al staat, ook wat een aankoop tegelijk net kocht, slaat de databank
    // over, en betaald wordt enkel wat er echt bijkwam. Altijd in dezelfde volgorde,
    // zodat twee lijsten tegelijk elkaar niet vastzetten.
    const bought = await tx.studyItem.createManyAndReturn({ data: rows, skipDuplicates: true, select: { price: true } });
    const total = bought.reduce((sum, row) => sum + row.price, 0);
    if (total > 0) await pay(tx, userId, total);
  });
}

async function requireOwned(userId: string, item: string): Promise<void> {
  if (!PRICES.has(item) && !EARNED_ITEMS.has(item)) throw new StudyShopError("UNKNOWN_ITEM");
  if (FREE_ITEMS.includes(item)) return;
  const owned = await prisma.studyItem.count({ where: { userId, item } });
  if (owned === 0) throw new StudyShopError("NOT_OWNED");
}

/**
 * `null` is je profielfoto; `figuur` je figuur, en die moet er dan al zijn; `tekening`
 * de tekening op plaats `slot`, met het tekenblad gekocht; `panda.bamboe` een andere
 * tekening van een avatar die je hebt (`STUDY_AVATAR_VARIANTS`).
 */
export async function wearStudyAvatar(userId: string, avatar: string | null, slot = 0): Promise<void> {
  if (avatar === STUDY_AVATAR_FIGURE) {
    const profile = await prisma.studyProfile.findUnique({ where: { userId }, select: { look: true } });
    if (!profile || readStudyLook(profile.look) === null) throw new StudyShopError("NO_LOOK");
    await prisma.studyProfile.update({ where: { userId }, data: { avatar } });
    return;
  }
  if (avatar === STUDY_AVATAR_DRAWN) {
    await requireOwned(userId, `avatar:${STUDY_AVATAR_DRAWN}`);
    const profile = await prisma.studyProfile.findUnique({ where: { userId }, select: { drawings: true } });
    if (readStudyDrawings(profile?.drawings)[slot] == null) throw new StudyShopError("NO_DRAWING");
    await prisma.studyProfile.update({ where: { userId }, data: { avatar, drawingSlot: slot } });
    return;
  }
  if (avatar !== null) {
    // Een variant (`panda.bamboe`) mag wie de gewone heeft.
    const base = studyAvatarBase(avatar);
    if (base === null) throw new StudyShopError("NOT_OWNED");
    await requireOwned(userId, `avatar:${base}`);
  }
  await prisma.studyProfile.upsert({ where: { userId }, update: { avatar }, create: { userId, avatar } });
}

/**
 * Je figuur bewaren. Elk stuk erin dat iets kost, moet je gekocht hebben; het lint en de
 * praesidiumkleren zijn van wie op een post stond, het lint van een andere kring van wie
 * het kreeg (`StudyKringSash`, Admin › Website › App › Easter eggs).
 */
export async function saveStudyLook(userId: string, input: unknown, now: Date = new Date()): Promise<void> {
  const parsed = appStudyLookSchema.safeParse(input);
  if (!parsed.success) throw new StudyShopError("BAD_LOOK");
  const look = parsed.data;
  const { bought, praesidium, granted } = requiredLookItems(look);
  if (praesidium && !(await wasPraesidium(userId))) throw new StudyShopError("NOT_OWNED");
  if (granted.length > 0) {
    const mine = await grantedLookKeys(userId, now);
    if (!granted.every((key) => mine.includes(key))) throw new StudyShopError("NOT_OWNED");
  }
  if (bought.length > 0) {
    const rows = await prisma.studyItem.findMany({
      where: { userId, item: { in: bought.flat() } },
      select: { item: true },
    });
    const owned = new Set(rows.map((row) => row.item));
    if (!bought.every((options) => options.some((item) => owned.has(item)))) throw new StudyShopError("NOT_OWNED");
  }
  // Het hoedje van oudejaarsnacht opgezet zonder het cadeau te openen: het ligt nu vast, ook na dit jaar.
  if (granted.includes(NEW_YEAR_HAT_KEY)) await openNewYearGift(userId, now);
  await prisma.studyProfile.upsert({ where: { userId }, update: { look }, create: { userId, look } });
}

/**
 * Het hoedje van oudejaarsnacht openen, en met `wear` meteen opzetten. Wie nog geen figuur had,
 * krijgt de gewone figuur met het hoedje, en draagt die ook als avatar zolang hij er geen andere
 * koos, zoals bij de eerste keer bewaren in de app. Een gekozen avatar of foto blijft staan.
 */
export async function openStudyGift(userId: string, gift: string, wear: boolean, now: Date = new Date()): Promise<void> {
  if (gift !== NEW_YEAR_HAT_KEY || !(await openNewYearGift(userId, now))) throw new StudyShopError("NOT_OWNED");
  if (!wear) return;
  const profile = await prisma.studyProfile.findUnique({ where: { userId }, select: { avatar: true, look: true } });
  const own = readStudyLook(profile?.look);
  const look: AppStudyLook = { ...(own ?? STUDY_LOOK_DEFAULT), head: STUDY_NEW_YEAR_HAT };
  const avatar = !own && !profile?.avatar ? { avatar: STUDY_AVATAR_FIGURE } : {};
  await prisma.studyProfile.upsert({ where: { userId }, update: { look, ...avatar }, create: { userId, look, ...avatar } });
}

/** Je tekeningen, altijd `STUDY_DRAWING_SLOTS` plaatsen; `null` voor een lege of een die niet (meer) kan. */
export function readStudyDrawings(stored: readonly string[] | null | undefined): (string | null)[] {
  return Array.from({ length: STUDY_DRAWING_SLOTS }, (_, slot) => {
    const drawing = stored?.[slot];
    return isStudyDrawing(drawing) ? drawing : null;
  });
}

/** De tekening die een lid draagt, of `null`. */
export function wornStudyDrawing(profile: { avatar: string | null; drawings: string[]; drawingSlot: number }): string | null {
  return profile.avatar === STUDY_AVATAR_DRAWN ? (readStudyDrawings(profile.drawings)[profile.drawingSlot] ?? null) : null;
}

/**
 * Een tekening bewaren op plaats `slot`, of met `null` die plaats leegmaken. Bewaren mag
 * ook zonder het tekenblad: zo teken je al terwijl je ervoor spaart. Enkel dragen als
 * avatar vraagt het blad (`wearStudyAvatar`). Wie de tekening wist die hij draagt,
 * krijgt zijn foto terug.
 */
export async function saveStudyDrawing(userId: string, drawing: string | null, slot: number): Promise<void> {
  if (drawing !== null && !isStudyDrawing(drawing)) throw new StudyShopError("BAD_DRAWING");
  await prisma.$transaction(async (tx) => {
    const profile = await tx.studyProfile.findUnique({
      where: { userId },
      select: { drawings: true, avatar: true, drawingSlot: true },
    });
    const drawings = readStudyDrawings(profile?.drawings).map((current, index) => (index === slot ? drawing : current) ?? "");
    const unworn = drawing === null && profile?.avatar === STUDY_AVATAR_DRAWN && profile.drawingSlot === slot;
    await tx.studyProfile.upsert({
      where: { userId },
      update: { drawings, ...(unworn ? { avatar: null } : {}) },
      create: { userId, drawings },
    });
  });
}

export async function chooseStudyTheme(userId: string, theme: string): Promise<void> {
  await requireOwned(userId, `theme:${theme}`);
  await prisma.studyProfile.upsert({ where: { userId }, update: { theme }, create: { userId, theme } });
}

/** Hoeveel dagen vooruit je een vrije dag kan nemen. Achteraf kan enkel gisteren nog. */
const FREE_DAY_AHEAD = 14;

export function freeDayAllowed(date: string, now: Date): boolean {
  const today = brusselsYMD(now);
  return date >= ymdKey(shiftYMD(today, -1)) && date <= ymdKey(shiftYMD(today, FREE_DAY_AHEAD));
}

export async function buyFreeDay(userId: string, date: string, now: Date = new Date()): Promise<void> {
  const day = parseYMD(date);
  if (!day || !freeDayAllowed(date, now)) throw new StudyShopError("DAY_NOT_ALLOWED");
  if ((await freeDaysOf(userId)).has(date)) return;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.studyFreeDay.create({
        data: { userId, date, week: isoWeekKey(day), price: STUDY_FREE_DAY_PRICE },
      });
      await pay(tx, userId, STUDY_FREE_DAY_PRICE);
    });
  } catch (error) {
    if (isDuplicate(error)) throw new StudyShopError("ONE_PER_WEEK");
    throw error;
  }
}

/**
 * Een ruïne ruimen: een werf die niet af raakte en die je dus nooit meer afmaakt. Ze
 * verdwijnt van je eiland (en van dat van wie op bezoek komt), maar de rij blijft, want je
 * tijd, de muntjes en je cijfers horen er nog bij. Wie twee keer tikt, betaalt één keer:
 * de voorwaarde `clearedAt: null` zit in de update zelf, in dezelfde transactie als het
 * betalen, dus zonder genoeg bakstenen blijft de ruïne gewoon staan.
 */
export async function clearStudyRuin(userId: string, id: string, now: Date = new Date()): Promise<AppStudyRuinCleared> {
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.studyBuild.updateMany({
      where: { id, userId, endedAt: { not: null }, completed: false, clearedAt: null },
      data: { clearedAt: now },
    });
    if (count > 0) return pay(tx, userId, STUDY_RUIN_CLEAR_PRICE);
    const cleared = await tx.studyBuild.count({ where: { id, userId, completed: false, clearedAt: { not: null } } });
    if (cleared === 0) throw new StudyShopError("NOT_A_RUIN");
  });
  const profile = await prisma.studyProfile.findUnique({ where: { userId }, select: { coins: true } });
  return { coins: profile?.coins ?? 0 };
}

// ── De verzameling en de prestaties ─────────────────────────────────────────

type FinishedBuild = { building: string; startedAt: Date; seconds: number; completed: boolean };

/** De langste reeks ooit: dagen waarop het doel gehaald werd; een vrije dag breekt ze niet. */
export function longestStreak(totals: Map<string, number>, goalSeconds: number, freeDays: ReadonlySet<string>): number {
  const days = [...totals.keys(), ...freeDays].sort();
  if (days.length === 0 || goalSeconds <= 0) return 0;
  let day = parseYMD(days[0]);
  const last = days[days.length - 1];
  let best = 0;
  let current = 0;
  while (day && ymdKey(day) <= last) {
    const key = ymdKey(day);
    if ((totals.get(key) ?? 0) >= goalSeconds) current += 1;
    else if (!freeDays.has(key)) current = 0;
    best = Math.max(best, current);
    day = shiftYMD(day, 1);
  }
  return best;
}

type TierState = { progress: number; target: number };

/** Hoe ver je bent per prestatie, voor brons, zilver en goud. Brons is wat de prestatie altijd was. */
export function achievementProgress(input: {
  builds: FinishedBuild[];
  totals: Map<string, number>;
  goalSeconds: number;
  freeDays: ReadonlySet<string>;
  /** Hoeveel keer je iets achterliet bij een groepsgenoot. */
  visits?: number;
}): Record<AppStudyAchievementKey, [TierState, TierState, TierState]> {
  const done = input.builds.filter((build) => build.completed);
  const weeks = new Map<string, number>();
  let total = 0;
  for (const [date, seconds] of input.totals) {
    total += seconds;
    const day = parseYMD(date);
    if (!day) continue;
    const week = isoWeekKey(day);
    weeks.set(week, (weeks.get(week) ?? 0) + seconds);
  }
  const early = input.builds.filter((build) => {
    const minutes = brusselsMinutesOfDay(build.startedAt);
    return build.seconds >= 25 * 60 && minutes >= 5 * 60 && minutes < 8 * 60;
  });
  const times = (key: string) => done.filter((build) => build.building === key).length;
  const allAtLeast = (count: number) => STUDY_BUILDINGS.filter((entry) => times(entry.key) >= count).length;
  const same = (progress: number, targets: [number, number, number]) =>
    targets.map((target) => ({ progress, target })) as [TierState, TierState, TierState];
  const hour = 60 * 60;
  return {
    first: same(done.length, [1, 25, 100]),
    cba10: same(times("cba"), [10, 25, 50]),
    week25: same(Math.max(0, ...weeks.values()), [25 * hour, 35 * hour, 45 * hour]),
    early5: same(early.length, [5, 20, 50]),
    streak14: same(longestStreak(input.totals, input.goalSeconds, input.freeDays), [14, 30, 60]),
    all: [1, 3, 5].map((count) => ({ progress: allAtLeast(count), target: STUDY_BUILDINGS.length })) as [
      TierState,
      TierState,
      TierState,
    ],
    hours: same(total, [25 * hour, 100 * hour, 250 * hour]),
    visits: same(input.visits ?? 0, [5, 20, 50]),
  };
}

/** Onder welke sleutel een niveau bewaard wordt: brons onder de prestatie zelf, zoals altijd. */
const tierKey = (key: AppStudyAchievementKey, tier: AppStudyTier) => (tier === "brons" ? key : `${key}:${tier}`);

/**
 * Welke verdiende avatars je nu hebt: een per groot bouwwerk dat af is, de vleermuis na
 * vijf keer beginnen tussen middernacht en vier uur, de egel na een zondag voor half negen.
 * Telt enkel keren van minstens een kwartier.
 */
export function earnedAvatarKeys(input: {
  landmarks: AppStudyLandmark[];
  builds: { startedAt: Date; seconds: number }[];
}): AppStudyEarnedAvatarKey[] {
  const sittings = input.builds.filter((build) => build.seconds >= 15 * 60);
  const night = sittings.filter((build) => brusselsMinutesOfDay(build.startedAt) < 4 * 60).length;
  const sunday = sittings.some((build) => {
    const day = brusselsYMD(build.startedAt);
    const minutes = brusselsMinutesOfDay(build.startedAt);
    return new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay() === 0 && minutes >= 4 * 60 && minutes < STUDY_HEDGEHOG_BEFORE;
  });
  return STUDY_EARNED_AVATARS.filter((avatar) => {
    if ("landmark" in avatar) return input.landmarks.some((landmark) => landmark.key === avatar.landmark && landmark.completed);
    if (avatar.key === "vleermuis") return night >= STUDY_BAT_SITTINGS;
    return sunday;
  }).map((avatar) => avatar.key);
}

/**
 * Wat je verdiende, als `StudyItem` zonder prijs: zo hou je het, ook als een sessie later
 * korter wordt of wegvalt. Geeft terug wat er net bijkwam.
 */
export async function grantEarnedAvatars(
  userId: string,
  now: Date,
  known?: { landmarks: AppStudyLandmark[]; builds: { startedAt: Date; seconds: number }[] },
): Promise<AppStudyEarnedAvatarKey[]> {
  const [landmarks, builds, owned] = await Promise.all([
    known?.landmarks ?? landmarkStates(userId, now),
    known?.builds ??
      prisma.studyBuild
        .findMany({ where: { userId, endedAt: { not: null }, seconds: { gte: 15 * 60 } }, select: { startedAt: true, seconds: true } })
        .then((rows) => rows.map((row) => ({ startedAt: row.startedAt, seconds: row.seconds ?? 0 }))),
    prisma.studyItem.findMany({ where: { userId, item: { in: [...EARNED_ITEMS] } }, select: { item: true } }),
  ]);
  const have = new Set(owned.map((row) => row.item));
  const fresh = earnedAvatarKeys({ landmarks, builds }).filter((key) => !have.has(`avatar:${key}`));
  if (fresh.length > 0) {
    await prisma.studyItem.createMany({
      data: fresh.map((key) => ({ userId, item: `avatar:${key}`, price: 0, createdAt: now })),
      skipDuplicates: true,
    });
  }
  return fresh;
}

/**
 * De verzameling, en meteen bewaren welke prestaties gehaald zijn. Een prestatie
 * wordt nooit teruggenomen: wie later zijn dagdoel verhoogt, houdt zijn 14 dagen.
 */
export async function studyCollection(userId: string, now: Date = new Date()): Promise<AppStudyCollection> {
  const [rows, sessions, profile, freeDays, stored, landmarks, visitors, visits, open] = await Promise.all([
    prisma.studyBuild.findMany({
      where: { userId, endedAt: { not: null } },
      orderBy: { startedAt: "asc" },
      select: { building: true, startedAt: true, seconds: true, completed: true },
    }),
    prisma.studySession.findMany({ where: { userId, startedAt: { lt: new Date(dayStart(now).getTime() + 864e5) } } }),
    prisma.studyProfile.findUnique({ where: { userId }, select: { dailyGoalMinutes: true } }),
    freeDaysOf(userId),
    prisma.studyAchievement.findMany({ where: { userId } }),
    landmarkStates(userId, now),
    foundVisitors(userId),
    prisma.studyNote.count({ where: { fromId: userId } }),
    secretBuildingsOf(userId),
  ]);
  const builds = rows.map((row) => ({ ...row, seconds: row.seconds ?? 0 }));
  // Een verborgen gebouw staat er enkel voor wie het mag bouwen, of het ooit bouwde.
  const secret = STUDY_SECRET_BUILDINGS.map((entry) => entry.key).filter(
    (key) => open.includes(key) || builds.some((build) => build.completed && build.building === key),
  );
  const progress = achievementProgress({
    builds,
    totals: totalsPerDay(sessions, now),
    goalSeconds: (profile?.dailyGoalMinutes ?? 240) * 60,
    freeDays,
    visits,
  });

  const achievedAt = new Map(stored.map((row) => [row.key, row.achievedAt]));
  const entries = Object.entries(progress) as [AppStudyAchievementKey, [TierState, TierState, TierState]][];
  const fresh = entries.flatMap(([key, tiers]) =>
    tiers.flatMap((state, index) => {
      const stored = tierKey(key, STUDY_TIERS[index]);
      return state.progress >= state.target && !achievedAt.has(stored) ? [stored] : [];
    }),
  );
  if (fresh.length > 0) {
    await prisma.studyAchievement.createMany({
      data: fresh.map((key) => ({ userId, key, achievedAt: now })),
      skipDuplicates: true,
    });
    for (const key of fresh) achievedAt.set(key, now);
  }

  await grantEarnedAvatars(userId, now, { landmarks, builds: builds.filter((build) => build.seconds >= 15 * 60) });
  const earnedItems = await prisma.studyItem.findMany({
    where: { userId, item: { in: [...EARNED_ITEMS] } },
    select: { item: true, createdAt: true },
  });
  const earnedAt = new Map(earnedItems.map((row) => [row.item.slice("avatar:".length), row.createdAt]));

  return {
    buildings: studyBuildingsFor(secret).map(({ key }) => {
      const mine = builds.filter((build) => build.completed && build.building === key);
      return { key, count: mine.length, firstAt: mine[0]?.startedAt.toISOString() ?? null };
    }),
    landmarks,
    visitors,
    achievements: entries.map(([key, tiers]) => ({
      key,
      ...tiers[0],
      achievedAt: achievedAt.get(key)?.toISOString() ?? null,
      tiers: tiers.map((state, index) => ({
        tier: STUDY_TIERS[index],
        ...state,
        achievedAt: achievedAt.get(tierKey(key, STUDY_TIERS[index]))?.toISOString() ?? null,
      })),
    })),
    // Een verborgen avatar staat er pas als je hem hebt.
    earned: STUDY_EARNED_AVATARS.filter((avatar) => !("hidden" in avatar) || earnedAt.has(avatar.key)).map((avatar) => ({
      key: avatar.key,
      achievedAt: earnedAt.get(avatar.key)?.toISOString() ?? null,
    })),
  };
}

/** Wat er net bijkwam, voor het scherm na een sessie: brons, zilver of goud, en verdiende avatars. */
export async function newAchievements(
  userId: string,
  now: Date,
): Promise<{
  achievements: AppStudyAchievementKey[];
  tiers: { key: AppStudyAchievementKey; tier: AppStudyTier; target: number }[];
  earned: AppStudyEarnedAvatarKey[];
}> {
  const [before, earnedBefore] = await Promise.all([
    prisma.studyAchievement.findMany({ where: { userId }, select: { key: true } }).then((rows) => new Set(rows.map((row) => row.key))),
    prisma.studyItem.findMany({ where: { userId, item: { in: [...EARNED_ITEMS] } }, select: { item: true } }).then((rows) => new Set(rows.map((row) => row.item))),
  ]);
  const collection = await studyCollection(userId, now);
  const achievements: AppStudyAchievementKey[] = [];
  const tiers: { key: AppStudyAchievementKey; tier: AppStudyTier; target: number }[] = [];
  for (const entry of collection.achievements) {
    for (const state of entry.tiers ?? []) {
      if (!state.achievedAt || before.has(tierKey(entry.key, state.tier))) continue;
      if (state.tier === "brons") achievements.push(entry.key);
      else tiers.push({ key: entry.key, tier: state.tier, target: state.target });
    }
  }
  const earned = (collection.earned ?? []).filter((entry) => entry.achievedAt && !earnedBefore.has(`avatar:${entry.key}`)).map((entry) => entry.key);
  return { achievements, tiers, earned };
}
