import "server-only";

import { prisma } from "@vtk/db";

import type { AppFeaturedGame, AppLocale } from "@/lib/app-api/contract";
import { absoluteMediaUrl } from "@/lib/app-api/media";
import { siteUrl } from "@/lib/seo";

import { featuredCard, ownCover, parseFeatured, type FeaturedGameConfig } from "./featured";

/** De `Setting` met het uitgelichte spel; zie `featured.ts`. */
export const SPEL_FEATURED_SETTING = "spel.featured";

export async function getFeaturedGame(): Promise<FeaturedGameConfig> {
  const row = await prisma.setting.findUnique({ where: { key: SPEL_FEATURED_SETTING } });
  return parseFeatured(row?.value);
}

export async function saveFeaturedGame(config: FeaturedGameConfig): Promise<void> {
  const value = { ...config };
  await prisma.setting.upsert({
    where: { key: SPEL_FEATURED_SETTING },
    create: { key: SPEL_FEATURED_SETTING, value },
    update: { value },
  });
}

/** De kaart zoals de app ze krijgt, of `null`. */
export async function appFeaturedGame(request: Request, locale: AppLocale): Promise<AppFeaturedGame | null> {
  const config = await getFeaturedGame();
  const card = featuredCard(config, locale);
  if (!card) return null;
  // Een eigen omslag is een los bestand van de site. app.vtk.be geeft enkel `/api` door aan
  // de site, dus daar moet het adres van de site zelf in staan en niet dat van de aanvraag.
  const own = ownCover(config.url);
  return { ...card, imageUrl: absoluteMediaUrl(request, config.imageKey) ?? (own ? `${siteUrl()}${own}` : null) };
}
