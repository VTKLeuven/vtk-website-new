import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";

import {
  STUDY_ACTIVE_DAYS,
  STUDY_RUIN_CART_PRICE,
  STUDY_RUIN_CLEAR_PRICE,
  STUDY_RUIN_HELP_DAYS,
  STUDY_RUIN_LATE_PRICE,
  studyRuinCarts,
  type AppLocale,
  type AppStudyGroupRuins,
  type AppStudyRuin,
  type AppStudyRuinCart,
  type AppStudyRuinCleared,
} from "@/lib/app-api/contract";
import { absoluteMediaUrl } from "@/lib/app-api/media";
import type { VisitorNames } from "@/lib/app-api/memberNames";
import { usersWantingTopic } from "@/lib/app-api/notificationPrefs";
import type { PushMessage } from "@/lib/app-api/push";
import { groupMemberIds, visitorNames, visitorsOf } from "@/lib/app-api/studyGroups";
import { sendNamedPush } from "@/lib/app-api/studyNamedPush";
import { payStudyCoins } from "@/lib/app-api/studyPurse";
import { secretBuildingsOf, veilBuilding } from "@/lib/app-api/studySecretBuildings";
import { StudyShopError } from "@/lib/app-api/studyShopError";

/**
 * Samen puin ruimen (29 december 2026). Een ruïne is een paar karren puin, en groepsgenoten en
 * vrienden nemen er elk hoogstens één. De eerste week kan enkel een ander ze ruimen; daarna kan
 * het zelf ook, voor `STUDY_RUIN_LATE_PRICE` bakstenen.
 *
 * Hoeveel karren het zijn, volgt uit hoeveel mensen er echt zijn om te helpen: wie de laatste week
 * studeerde en een groep met je deelt of je vriend is, iedereen één keer geteld. Een groep van
 * vijftig waar niemand nog studeert, helpt je niet. Is er niemand, dan ruim je ze meteen zelf,
 * voor `STUDY_RUIN_CLEAR_PRICE`, zoals voordien.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const RUIN = { endedAt: { not: null }, completed: false, clearedAt: null } as const;

/** Wie van deze mensen de laatste `STUDY_ACTIVE_DAYS` dagen studeerde. */
export async function activeAmong(userIds: string[], now: Date): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const rows = await prisma.studySession.findMany({
    where: {
      userId: { in: userIds },
      startedAt: { gte: new Date(now.getTime() - STUDY_ACTIVE_DAYS * DAY_MS) },
      user: { deletedAt: null },
    },
    distinct: ["userId"],
    select: { userId: true },
  });
  return new Set(rows.map((row) => row.userId));
}

/** Per eigenaar: hoeveel karren een ruïne van hem nu zou zijn. */
async function cartsFor(ownerIds: string[], now: Date): Promise<Map<string, number>> {
  const visitors = await visitorsOf([...new Set(ownerIds)]);
  const active = await activeAmong([...new Set([...visitors.values()].flatMap((ids) => [...ids]))], now);
  return new Map([...visitors].map(([owner, ids]) => [owner, studyRuinCarts([...ids].filter((id) => active.has(id)).length)]));
}

export type RuinRow = { id: string; userId: string; endedAt: Date | null; ruinCarts: number | null };

/** Hoe elke ruïne ervoor staat, voor wie kijkt. */
export async function ruinStates(
  request: Request,
  rows: RuinRow[],
  viewerId: string,
  now: Date,
  /** Als de beller ze al opvroeg. */
  names?: Promise<VisitorNames>,
): Promise<Map<string, AppStudyRuin>> {
  if (rows.length === 0) return new Map();
  const open = rows.filter((row) => row.ruinCarts === null).map((row) => row.userId);
  const [carts, taken] = await Promise.all([
    open.length > 0 ? cartsFor(open, now) : new Map<string, number>(),
    prisma.studyRuinCart.findMany({
      where: { buildId: { in: rows.map((row) => row.id) } },
      orderBy: { createdAt: "asc" },
      include: { user: { select: { name: true, avatarKey: true, studyProfile: { select: { avatar: true } } } } },
    }),
  ]);
  const visitorName = taken.length > 0 ? await (names ?? visitorNames([viewerId])) : null;
  return new Map(
    rows.map((row) => {
      const own = row.userId === viewerId;
      const counted = row.ruinCarts ?? carts.get(row.userId) ?? 0;
      // Wie op bezoek is, kan altijd helpen, ook als hij zelf al een week niet studeerde.
      const total = own ? counted : Math.max(1, counted);
      const mine = taken.filter((cart) => cart.buildId === row.id);
      const endedAt = row.endedAt ?? now;
      return [
        row.id,
        {
          carts: total,
          helpers: mine.map((cart) => ({
            userId: cart.userId,
            ...visitorName!(viewerId, { id: cart.userId, name: cart.user.name }, "Iemand", own),
            avatar: cart.user.studyProfile?.avatar ?? null,
            avatarUrl: absoluteMediaUrl(request, cart.user.avatarKey),
          })),
          canHelp: !own && mine.length < total && !mine.some((cart) => cart.userId === viewerId),
          self: own ? selfClear(total, endedAt) : null,
        } satisfies AppStudyRuin,
      ];
    }),
  );
}

/** Vanaf wanneer het zelf kan, en voor hoeveel. */
export function selfClear(carts: number, endedAt: Date): { from: string; price: number } {
  return carts === 0
    ? { from: endedAt.toISOString(), price: STUDY_RUIN_CLEAR_PRICE }
    : { from: new Date(endedAt.getTime() + STUDY_RUIN_HELP_DAYS * DAY_MS).toISOString(), price: STUDY_RUIN_LATE_PRICE };
}

const purse = async (userId: string) =>
  (await prisma.studyProfile.findUnique({ where: { userId }, select: { coins: true } }))?.coins ?? 0;

/**
 * Zelf een ruïne ruimen. Ze verdwijnt van je eiland (en van dat van wie op bezoek komt), maar de
 * rij blijft, want je tijd, de muntjes en je cijfers horen er nog bij. Wie twee keer tikt, betaalt
 * één keer: de voorwaarde `clearedAt: null` zit in de update zelf, in dezelfde transactie als het
 * betalen, dus zonder genoeg bakstenen blijft de ruïne gewoon staan.
 *
 * `price` is wat de app toonde: is het intussen iets anders, dan betaalt niemand honderd
 * bakstenen op een knop waar tien op stond. Een oudere app stuurt niets en toonde tien.
 */
export async function clearStudyRuin(
  userId: string,
  id: string,
  now: Date = new Date(),
  price: number = STUDY_RUIN_CLEAR_PRICE,
): Promise<AppStudyRuinCleared> {
  const row = await prisma.studyBuild.findFirst({
    where: { id, userId, endedAt: { not: null }, completed: false },
    select: { endedAt: true, clearedAt: true, ruinCarts: true },
  });
  if (!row) throw new StudyShopError("NOT_A_RUIN");
  if (row.clearedAt !== null) return { coins: await purse(userId) };
  const carts = row.ruinCarts ?? (await cartsFor([userId], now)).get(userId) ?? 0;
  const self = selfClear(carts, row.endedAt ?? now);
  if (now < new Date(self.from)) throw new StudyShopError("NEEDS_HELP");
  if (price !== self.price) throw new StudyShopError("PRICE_CHANGED");
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.studyBuild.updateMany({ where: { id, userId, ...RUIN }, data: { clearedAt: now } });
    if (count > 0) await payStudyCoins(tx, userId, self.price);
  });
  return { coins: await purse(userId) };
}

/**
 * In de taal van de app van wie de ruïne heeft. Een tik opent dat gebouw op je eiland, met de karren die er
 * nog liggen; is het laatste puin weg, dan staat het er niet meer op en opent gewoon je eiland. Met `/studies`
 * ervoor: het korte `/leuven` is in de app een doorverwijzing die `?gebouw=` verliest.
 */
export function cartMessage(sender: string, buildId: string, left: number, locale: AppLocale): PushMessage {
  const en = locale === "en";
  if (left === 0)
    return {
      title: en ? "Your ruin is cleared" : "Je ruïne is geruimd",
      body: en ? `${sender} took the last cart of rubble.` : `${sender} nam de laatste kar puin.`,
      path: "/studies/leuven",
    };
  return {
    title: en ? `${sender} is clearing your rubble` : `${sender} helpt je puin ruimen`,
    body: en ? `${left} more ${left === 1 ? "cart" : "carts"} to go.` : `Nog ${left} ${left === 1 ? "kar" : "karren"} te gaan.`,
    path: `/studies/leuven?gebouw=${encodeURIComponent(buildId)}`,
  };
}

/** Een kar puin nemen bij iemand die een groep met je deelt of je vriend is. */
export async function takeRuinCart(
  request: Request,
  userId: string,
  groupId: string,
  memberId: string,
  buildId: string,
  locale: AppLocale,
  now: Date = new Date(),
): Promise<AppStudyRuinCart> {
  if (memberId === userId) throw new StudyShopError("NOT_ALLOWED");
  const group = await groupMemberIds(userId, groupId, locale);
  if (!group.members.includes(memberId)) throw new StudyShopError("NOT_A_RUIN");
  const computed = Math.max(1, (await cartsFor([memberId], now)).get(memberId) ?? 0);

  const { fresh, left } = await prisma.$transaction(async (tx) => {
    // De rij op slot: twee mensen die samen de laatste kar nemen, komen na elkaar.
    const [row] = await tx.$queryRaw<{ ruinCarts: number | null; clearedAt: Date | null }[]>`
      SELECT "ruinCarts", "clearedAt" FROM "StudyBuild"
      WHERE "id" = ${buildId} AND "userId" = ${memberId} AND "endedAt" IS NOT NULL AND NOT "completed"
      FOR UPDATE
    `;
    if (!row) throw new StudyShopError("NOT_A_RUIN");
    const carts = row.ruinCarts ?? computed;
    const taken = await tx.studyRuinCart.findMany({ where: { buildId }, select: { userId: true } });
    if (taken.some((cart) => cart.userId === userId)) return { fresh: false, left: Math.max(0, carts - taken.length) };
    if (row.clearedAt !== null) throw new StudyShopError("NOT_A_RUIN");
    await payStudyCoins(tx, userId, STUDY_RUIN_CART_PRICE);
    await tx.studyRuinCart.create({ data: { buildId, userId, createdAt: now } });
    const rest = Math.max(0, carts - taken.length - 1);
    await tx.studyBuild.update({ where: { id: buildId }, data: { ruinCarts: carts, ...(rest === 0 ? { clearedAt: now } : {}) } });
    return { fresh: true, left: rest };
  });

  if (fresh) {
    const [sender, wanting] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
      usersWantingTopic([memberId], "study.visit"),
    ]);
    await sendNamedPush(wanting, { id: userId, name: sender?.name }, "Iemand", (name, receiverLocale) =>
      cartMessage(name, buildId, left, receiverLocale),
    );
  }
  const row = await prisma.studyBuild.findUniqueOrThrow({
    where: { id: buildId },
    select: { id: true, userId: true, endedAt: true, ruinCarts: true },
  });
  const [coins, states] = await Promise.all([purse(userId), ruinStates(request, [row], userId, now)]);
  return { coins, cleared: left === 0, ruin: states.get(buildId)! };
}

/** Zoveel ruïnes toont een groep hoogstens. */
const GROUP_RUINS = 12;

/** Bij wie in de groep je nu een kar kan nemen. */
export async function studyGroupRuins(
  userId: string,
  groupId: string,
  locale: AppLocale,
  now: Date = new Date(),
): Promise<AppStudyGroupRuins> {
  const group = await groupMemberIds(userId, groupId, locale);
  const rows = await prisma.studyBuild.findMany({
    where: {
      userId: { in: group.members.filter((member) => member !== userId) },
      ...RUIN,
      endedAt: { gte: new Date(now.getTime() - STUDY_RUIN_HELP_DAYS * DAY_MS) },
      carts: { none: { userId } },
    } satisfies Prisma.StudyBuildWhereInput,
    orderBy: { endedAt: "desc" },
    take: GROUP_RUINS,
    select: {
      id: true,
      userId: true,
      building: true,
      seconds: true,
      ruinCarts: true,
      user: { select: { name: true } },
      _count: { select: { carts: true } },
    },
  });
  if (rows.length === 0) return { ruins: [] };
  const [carts, names, secret] = await Promise.all([
    cartsFor(rows.flatMap((row) => (row.ruinCarts === null ? [row.userId] : [])), now),
    visitorNames([userId]),
    secretBuildingsOf(userId),
  ]);
  return {
    ruins: rows.map((row) => ({
      id: row.id,
      building: veilBuilding(row.building, secret),
      seconds: row.seconds ?? 0,
      userId: row.userId,
      ...names(userId, { id: row.userId, name: row.user.name }, "Iemand"),
      left: Math.max(1, (row.ruinCarts ?? carts.get(row.userId) ?? 0) - row._count.carts),
    })),
  };
}
