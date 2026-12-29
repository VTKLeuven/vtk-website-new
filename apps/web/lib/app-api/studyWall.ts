import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";

import {
  STUDY_DRAWING_PALETTE,
  STUDY_WALL_PIXEL_SECONDS,
  STUDY_WALL_STEP,
  studyWallScale,
  type AppLocale,
  type AppStudyWall,
  type AppStudyWallErrorCode,
  type AppStudyWallPixel,
} from "@/lib/app-api/contract";
import { dayStart } from "@/lib/app-api/study";
import { FRIENDS_GROUP_ID, groupForHistory, visitorNames } from "@/lib/app-api/studyGroups";
import { activeAmong } from "@/lib/app-api/studyRuins";
import { ownTallies } from "@/lib/app-api/studyTallies";
import { brusselsWallClockMinutes } from "@/lib/brussels";

/**
 * De muur van een groep (29 december 2026): samen één tekening, een pixel per tien minuten studeren.
 *
 * - Iedereen in de groep tekent, ook over wat een ander zette; er is geen volgorde en geen baas.
 * - Je pixels zijn je studietijd sinds je in de groep zit, min wat je al zette. Ook wat intussen
 *   overtekend werd, blijft gezet, anders wint wie het laatst komt.
 * - De muur groeit met hoeveel leden er studeren (`studyWallScale`): op een muur voor vier is voor
 *   vijftig man geen plaats. Ze krimpt nooit, want dan verdwijnt er iets.
 * - Elke pixel is een eigen rij, dus twee mensen die tegelijk tekenen, wissen elkaar niet uit.
 */

export class StudyWallError extends Error {
  constructor(readonly code: AppStudyWallErrorCode) {
    super(code);
    this.name = "StudyWallError";
  }
}

/**
 * De maandag voor de week waarin de muur er kwam: studietijd van daarvoor geeft geen pixels. Eerst was het de
 * maandag van die week zelf, maar dan hadden de meesten nog niets om mee te beginnen.
 */
const WALL_FROM = brusselsWallClockMinutes({ year: 2026, month: 12, day: 21 }, 0);

type Wall = { scale: number; earned: number; seconds: number };

async function wallFor(userId: string, groupId: string, locale: AppLocale, now: Date): Promise<Wall> {
  // Die is voor iedereen een andere: een muur heeft er geen vaste mensen.
  if (groupId === FRIENDS_GROUP_ID) throw new StudyWallError("NOT_FOUND");
  const group = await groupForHistory(userId, groupId, locale);
  const [member, stored, active] = await Promise.all([
    prisma.studyGroupMember.findUnique({ where: { groupId_userId: { groupId, userId } }, select: { joinedAt: true } }),
    prisma.studyWall.findUnique({ where: { groupId }, select: { scale: true } }),
    activeAmong(group.members, now),
  ]);
  const from = dayStart(new Date(Math.max(WALL_FROM.getTime(), group.since.getTime(), member?.joinedAt.getTime() ?? 0)));
  const seconds = from < now ? (await ownTallies(userId, from, now)).since(from) : 0;

  let scale = stored?.scale ?? 0;
  const wanted = studyWallScale(active.size);
  if (wanted > scale) {
    scale = wanted;
    // Groeit ze op twee toestellen tegelijk, dan wint de grootste.
    await prisma.$executeRaw`
      INSERT INTO "StudyWall" ("groupId", "scale") VALUES (${groupId}, ${scale})
      ON CONFLICT ("groupId") DO UPDATE SET "scale" = GREATEST("StudyWall"."scale", EXCLUDED."scale")
    `;
  }
  return { scale, seconds, earned: Math.floor(seconds / STUDY_WALL_PIXEL_SECONDS) };
}

const sizeOf = (scale: number) => ({ width: scale * STUDY_WALL_STEP.width, height: scale * STUDY_WALL_STEP.height });

async function answer(userId: string, groupId: string, wall: Wall): Promise<AppStudyWall> {
  const { width, height } = sizeOf(wall.scale);
  const [pixels, member, last] = await Promise.all([
    prisma.$queryRaw<AppStudyWallPixel[]>`SELECT "x", "y", "color" FROM "StudyWallPixel" WHERE "groupId" = ${groupId}`,
    prisma.studyWallMember.findUnique({ where: { groupId_userId: { groupId, userId } }, select: { placed: true } }),
    prisma.studyWallPixel.findFirst({
      where: { groupId, userId: { not: null } },
      orderBy: { placedAt: "desc" },
      select: { placedAt: true, user: { select: { id: true, name: true } } },
    }),
  ]);
  const cells = new Array<string>(width * height).fill(".");
  for (const { x, y, color } of pixels) {
    const column = x + width / 2;
    const row = y + height / 2;
    if (column >= 0 && column < width && row >= 0 && row < height) cells[row * width + column] = color.toString(36);
  }
  return {
    width,
    height,
    pixels: cells.join(""),
    left: Math.max(0, wall.earned - (member?.placed ?? 0)),
    nextIn: STUDY_WALL_PIXEL_SECONDS - (Math.floor(wall.seconds) % STUDY_WALL_PIXEL_SECONDS),
    last: last?.user
      ? { ...(await visitorNames([userId]))(userId, last.user, "Iemand"), at: last.placedAt.toISOString() }
      : null,
  };
}

export async function studyWall(userId: string, groupId: string, locale: AppLocale, now: Date = new Date()): Promise<AppStudyWall> {
  return answer(userId, groupId, await wallFor(userId, groupId, locale, now));
}

/** Pixels zetten: alles of niets. Een pixel die al die kleur heeft, kost niets. */
export async function drawOnStudyWall(
  userId: string,
  groupId: string,
  input: AppStudyWallPixel[],
  locale: AppLocale,
  now: Date = new Date(),
): Promise<AppStudyWall> {
  const wall = await wallFor(userId, groupId, locale, now);
  const { width, height } = sizeOf(wall.scale);
  const inside = ({ x, y, color }: AppStudyWallPixel) =>
    x >= -width / 2 && x < width / 2 && y >= -height / 2 && y < height / 2 && color >= 0 && color < STUDY_DRAWING_PALETTE.length;
  if (!input.every(inside)) throw new StudyWallError("OUTSIDE");
  // Eén keer per plaats, en altijd in dezelfde volgorde: zo wachten twee tekenaars nooit op elkaar.
  const wanted = [...new Map(input.map((pixel) => [`${pixel.x},${pixel.y}`, pixel])).values()].sort((a, b) => a.y - b.y || a.x - b.x);

  if (wanted.length > 0) {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO "StudyWallMember" ("groupId", "userId") VALUES (${groupId}, ${userId}) ON CONFLICT DO NOTHING
      `;
      const [{ placed }] = await tx.$queryRaw<{ placed: number }[]>`
        SELECT "placed" FROM "StudyWallMember" WHERE "groupId" = ${groupId} AND "userId" = ${userId} FOR UPDATE
      `;
      const places = Prisma.join(wanted.map(({ x, y }) => Prisma.sql`(${x}::int, ${y}::int)`));
      const there = await tx.$queryRaw<AppStudyWallPixel[]>`
        SELECT "x", "y", "color" FROM "StudyWallPixel" WHERE "groupId" = ${groupId} AND ("x", "y") IN (${places})
      `;
      const colorAt = new Map(there.map(({ x, y, color }) => [`${x},${y}`, color]));
      const fresh = wanted.filter(({ x, y, color }) => colorAt.get(`${x},${y}`) !== color);
      if (fresh.length === 0) return;
      if (placed + fresh.length > wall.earned) throw new StudyWallError("NOT_ENOUGH_PIXELS");
      const rows = Prisma.join(
        fresh.map(({ x, y, color }) => Prisma.sql`(${groupId}, ${x}::int, ${y}::int, ${color}::int, ${userId}, ${now})`),
      );
      await tx.$executeRaw`
        INSERT INTO "StudyWallPixel" ("groupId", "x", "y", "color", "userId", "placedAt") VALUES ${rows}
        ON CONFLICT ("groupId", "x", "y") DO UPDATE
        SET "color" = EXCLUDED."color", "userId" = EXCLUDED."userId", "placedAt" = EXCLUDED."placedAt"
      `;
      await tx.studyWallMember.update({
        where: { groupId_userId: { groupId, userId } },
        data: { placed: { increment: fresh.length } },
      });
    });
  }
  return answer(userId, groupId, wall);
}
