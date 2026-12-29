import "server-only";

import { prisma } from "@vtk/db";

import { STUDY_LOOK_ITEMS, studyLookKey } from "@/lib/app-api/contract";

/**
 * De easter eggs van Blokken die bij een persoon horen (december 2026): wie op de
 * groepsfoto van het praesidium hand in hand staat (`StudyCouple`), en wie het lint van
 * een andere kring krijgt (`StudyKringSash`). Het bestuur duidt ze aan onder Admin ›
 * Website › App › Easter eggs; tot dan stonden de linten op naam in de code, en namen
 * horen niet in GitHub.
 */

/** De stukken van je figuur die je van je kring krijgt (`"kring"` in `STUDY_LOOK_ITEMS`). */
export const STUDY_KRING_SASH_KEYS: readonly string[] = Object.entries(STUDY_LOOK_ITEMS).flatMap(([part, items]) =>
  Object.entries(items as Record<string, unknown>)
    .filter(([, price]) => price === "kring")
    .map(([name]) => studyLookKey(part as never, name)),
);

export class StudyEasterEggError extends Error {
  constructor(readonly code: "INVALID_USER" | "SAME_USER" | "ALREADY_COUPLED" | "INVALID_SASH" | "INVALID_BUILDING" | "NOTHING_SELECTED") {
    super(code);
  }
}

/** De linten die deze persoon kreeg, als sleutels zoals `extras.lint_lbk`. */
export async function kringSashesOf(userId: string): Promise<string[]> {
  const row = await prisma.studyKringSash.findUnique({ where: { userId }, select: { key: true } });
  return row && STUDY_KRING_SASH_KEYS.includes(row.key) ? [row.key] : [];
}

/** Met wie elk van deze mensen hand in hand staat, enkel wanneer die ander er ook bij is. */
export async function partnersAmong(userIds: readonly string[]): Promise<Map<string, string>> {
  if (userIds.length < 2) return new Map();
  const rows = await prisma.studyCouple.findMany({
    where: { userId: { in: [...userIds] }, partnerId: { in: [...userIds] } },
    select: { userId: true, partnerId: true },
  });
  return new Map(rows.map((row) => [row.userId, row.partnerId]));
}

export type StudyCoupleRow = {
  a: { id: string; name: string };
  b: { id: string; name: string };
  createdAt: Date;
};

/** Alle koppels voor de admin, elk één keer, het nieuwste eerst. */
export async function listStudyCouples(): Promise<StudyCoupleRow[]> {
  const rows = await prisma.studyCouple.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      userId: true,
      partnerId: true,
      createdAt: true,
      user: { select: { id: true, name: true } },
      partner: { select: { id: true, name: true } },
    },
  });
  // Elk koppel staat er twee keer; toon het één keer.
  return rows
    .filter((row) => row.userId < row.partnerId)
    .map((row) => ({ a: row.user, b: row.partner, createdAt: row.createdAt }));
}

export type StudyKringSashRow = { user: { id: string; name: string }; key: string; wearing: boolean };

/** Alle kringlinten voor de admin, met of de figuur het lint nu draagt. */
export async function listStudyKringSashes(): Promise<StudyKringSashRow[]> {
  const rows = await prisma.studyKringSash.findMany({
    orderBy: { createdAt: "asc" },
    select: { key: true, user: { select: { id: true, name: true, studyProfile: { select: { look: true } } } } },
  });
  return rows.map((row) => {
    const look = row.user.studyProfile?.look as { extras?: unknown } | null | undefined;
    const extras = Array.isArray(look?.extras) ? look.extras : [];
    return {
      user: { id: row.user.id, name: row.user.name },
      key: row.key,
      wearing: extras.includes(row.key.replace(/^extras\./, "")),
    };
  });
}

/** Twee mensen als koppel. Wie al in een koppel staat, eerst daaruit. */
export async function addStudyCouple(a: string, b: string): Promise<void> {
  if (!a || !b) throw new StudyEasterEggError("INVALID_USER");
  if (a === b) throw new StudyEasterEggError("SAME_USER");
  const users = await prisma.user.count({ where: { id: { in: [a, b] } } });
  if (users !== 2) throw new StudyEasterEggError("INVALID_USER");
  const taken = await prisma.studyCouple.count({ where: { userId: { in: [a, b] } } });
  if (taken > 0) throw new StudyEasterEggError("ALREADY_COUPLED");
  await prisma.studyCouple.createMany({
    data: [
      { userId: a, partnerId: b },
      { userId: b, partnerId: a },
    ],
  });
}

/** Een koppel uit elkaar: beide rijen weg. */
export async function removeStudyCouple(userId: string): Promise<void> {
  await prisma.studyCouple.deleteMany({ where: { OR: [{ userId }, { partnerId: userId }] } });
}

/**
 * Mensen het lint van een kring geven, in één keer. Iedereen heeft er hoogstens één: wie al dat
 * van een andere kring had, krijgt dit in de plaats.
 */
export async function setStudyKringSashes(userIds: readonly string[], key: string): Promise<void> {
  if (!STUDY_KRING_SASH_KEYS.includes(key)) throw new StudyEasterEggError("INVALID_SASH");
  const ids = [...new Set(userIds)];
  if (ids.length === 0) throw new StudyEasterEggError("NOTHING_SELECTED");
  const users = await prisma.user.count({ where: { id: { in: ids } } });
  if (users !== ids.length) throw new StudyEasterEggError("INVALID_USER");
  await prisma.$transaction([
    prisma.studyKringSash.updateMany({ where: { userId: { in: ids } }, data: { key } }),
    prisma.studyKringSash.createMany({ data: ids.map((userId) => ({ userId, key })), skipDuplicates: true }),
  ]);
}

/**
 * Een lijst namen zoals een kring ze doorstuurt, met één persoon per regel: zonder streepjes of
 * nummers ervoor, en "Jan Peeters, An Janssens" op één regel uit elkaar. "Peeters, Jan" blijft
 * één persoon, net als een regel met een adres of een r-nummer.
 */
export function onePerLine(text: string): string {
  return text
    .split(/\r?\n/)
    .flatMap((raw) => {
      const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "");
      if (/[@\d]/.test(line)) return [line];
      const names = line.split(/[,;]/).map((name) => name.trim()).filter(Boolean);
      return names.length > 1 && names.every((name) => name.includes(" ")) ? names : [line];
    })
    .join("\n");
}

export async function removeStudyKringSash(userId: string): Promise<void> {
  await prisma.studyKringSash.deleteMany({ where: { userId } });
}
