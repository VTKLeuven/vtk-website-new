import "server-only";

import { prisma } from "@vtk/db";
import { KIESPLOEG_ROOT_CATEGORY, kiesploegCategoryName } from "./kiesploeg";

/**
 * De categorie van een kiesploeg in het overzicht van de groepsadressen:
 * Kiesploegen › Epsilon. Bestaat ze nog niet, dan maakt deze functie ze aan,
 * de hoofdcategorie inbegrepen.
 *
 * De standaardlijsten van een ploeg kwamen eerst zonder categorie in het
 * overzicht, onderaan bij de losse adressen, en moesten er met de hand in. Zie
 * docs/google-workspace.md, "De kiesploeg, stap voor stap door het jaar".
 *
 * Op naam en niet met een sleutel op de ploeg: wie de categorie hernoemt of
 * verplaatst, krijgt bij de volgende klik op "Standaardlijsten aanmaken" een
 * nieuwe. Dat is zichtbaar en onschuldig; een verborgen koppeling die een
 * hernoemde categorie blijft vullen, is dat niet.
 */
export async function ensureKiesploegCategory(formalName: string): Promise<string> {
  // `@@unique([parentId, name])` beschermt de hoofdcategorie niet: twee rijen
  // met `parentId` NULL zijn voor Postgres verschillend. Dus eerst zoeken.
  const root =
    (await prisma.mailGroupCategory.findFirst({
      where: { parentId: null, name: { equals: KIESPLOEG_ROOT_CATEGORY, mode: "insensitive" } },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    })) ??
    (await prisma.mailGroupCategory.create({
      data: { name: KIESPLOEG_ROOT_CATEGORY },
      select: { id: true },
    }));

  const name = kiesploegCategoryName(formalName);
  const child = await prisma.mailGroupCategory.findFirst({
    where: { parentId: root.id, name: { equals: name, mode: "insensitive" } },
    select: { id: true },
  });
  if (child) return child.id;
  const created = await prisma.mailGroupCategory.create({
    data: { name, parentId: root.id },
    select: { id: true },
  });
  return created.id;
}

/**
 * De categorie voor een nieuwe lijst met een kiesploeg of een kiesploegpost als
 * bron, of `null` wanneer geen enkele bron bij een kiesploeg hoort.
 */
export async function kiesploegCategoryForSources(
  sources: { kind: string; id: string }[],
): Promise<string | null> {
  const kiesploegId = sources.find((s) => s.kind === "kiesploeg")?.id;
  const postId = sources.find((s) => s.kind === "kiesploegPost")?.id;
  const kiesploeg = kiesploegId
    ? await prisma.kiesploeg.findUnique({ where: { id: kiesploegId }, select: { formalName: true } })
    : postId
      ? (await prisma.kiesploegPost.findUnique({
          where: { id: postId },
          select: { kiesploeg: { select: { formalName: true } } },
        }))?.kiesploeg ?? null
      : null;
  return kiesploeg ? ensureKiesploegCategory(kiesploeg.formalName) : null;
}
