import "server-only";

import { prisma } from "@vtk/db";

import { parseYMD } from "@/lib/brussels";
import {
  ALMA_RATING_MIN,
  type AppAlma,
  type AppAlmaDish,
  type AppAlmaRating,
  type AppAlmaRatingInput,
} from "@/lib/app-api/contract";
import { loadAlma } from "./index";

/**
 * Scores voor Alma-gerechten (december 2026): elke student geeft een gerecht 1 tot
 * 5, en de app toont het gemiddelde bij het menu.
 *
 * - **Wat te scoren valt**, beslist de server: elk gerecht met een prijs (sinds 18
 *   december 2026 ook broodjes, salades, snacks en desserts, met of zonder foto),
 *   maar geen gratis extra zoals geraspte kaas, geen drank en niets uit Diversen
 *   (snoep, een wafel uit de verpakking). Tot dan enkel de warme maaltijden en de
 *   soep, en die hadden bijna altijd een foto: het leek of je enkel kon scoren wat
 *   een foto had. De bel in de app volgt nog de oude regel (`almaRotates`).
 * - **Herkend aan de naam**, zoals die favorieten: de id van alma.be geldt maar
 *   voor één menu. Altijd de Nederlandse naam, zodat een score in het Engels bij
 *   dezelfde telt; de ids zijn in beide talen dezelfde, en daarlangs vertalen we.
 * - **Wanneer**: altijd (sinds 18 december 2026). Een score hoort bij het gerecht
 *   en niet bij de dag, dus wie het vorige week at, scoort het ook op het menu van
 *   volgende week. Tot dan enkel vanaf de dag zelf tot een week erna.
 * - Een gemiddelde vanaf `ALMA_RATING_MIN` scores, sinds 10 december 2026 vanaf de
 *   eerste: met vijf stond er onder vijf niets, en vond niemand dat je kon scoren.
 *   Het aantal staat er altijd naast, zodat "5,0 (1)" leest als wat het is.
 */

/** Een gerecht los van de schrijfwijze: geen hoofdletters, geen maat zoals "(G)". De vegan versie (met een punt) apart. */
export function almaDishKey(name: string): string {
  const vegan = /\.\s*$/.test(name);
  const base = name
    .trim()
    .replace(/[.\s]+$/, "")
    .replace(/\s*\([A-Za-z]{1,2}\)$/, "")
    .replace(/[.\s]+$/, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
  return vegan ? `${base} .` : base;
}

/** Of een gerecht een score kan krijgen: alles met een prijs, behalve drank en Diversen. */
export function almaRateable(sectionTitle: string, dish: Pick<AppAlmaDish, "prices">): boolean {
  const packaged = /^(drank|drinks?|diversen|misc)/i.test(sectionTitle.trim());
  return !packaged && dish.prices.kuleuven !== 0;
}

/** Of het menu van `date` te scoren valt: elke dag, zolang het een datum is. */
export function almaRatingOpen(date: string): boolean {
  return Boolean(parseYMD(date));
}

type Summary = { average: number | null; count: number; mine: number | null };

async function summaries(keys: string[], userId: string | null): Promise<Map<string, Summary>> {
  const result = new Map<string, Summary>();
  if (keys.length === 0) return result;
  const [groups, own] = await Promise.all([
    prisma.almaRating.groupBy({
      by: ["dishKey"],
      where: { dishKey: { in: keys } },
      _avg: { score: true },
      _count: { _all: true },
    }),
    userId
      ? prisma.almaRating.findMany({ where: { userId, dishKey: { in: keys } }, select: { dishKey: true, score: true } })
      : Promise.resolve([]),
  ]);
  const mine = new Map(own.map((row) => [row.dishKey, row.score]));
  for (const key of keys) result.set(key, { average: null, count: 0, mine: mine.get(key) ?? null });
  for (const group of groups) {
    const count = group._count._all;
    const average = group._avg.score;
    result.set(group.dishKey, {
      count,
      // Eén cijfer na de komma, zoals de app het toont.
      average: count >= ALMA_RATING_MIN && average !== null ? Math.round(average * 10) / 10 : null,
      mine: mine.get(group.dishKey) ?? null,
    });
  }
  return result;
}

/**
 * Zet bij elk gerecht dat te scoren valt zijn score. `nl` is hetzelfde antwoord in
 * het Nederlands (of `alma` zelf, als dat al Nederlands is): daaruit komt de naam
 * waaraan een gerecht herkend wordt.
 */
export async function withAlmaRatings(alma: AppAlma, nl: AppAlma, userId: string | null): Promise<AppAlma> {
  const nlNames = new Map<string, string>();
  for (const restaurant of nl.restaurants) {
    for (const section of restaurant.menu) {
      for (const group of section.groups) for (const dish of group.dishes) nlNames.set(`${restaurant.slug}|${dish.id}`, dish.name);
    }
  }

  const keyOf = (slug: string, dish: AppAlmaDish) => almaDishKey(nlNames.get(`${slug}|${dish.id}`) ?? dish.name);
  const keys = new Set<string>();
  for (const restaurant of alma.restaurants) {
    for (const section of restaurant.menu) {
      for (const group of section.groups) {
        for (const dish of group.dishes) if (almaRateable(section.title, dish)) keys.add(keyOf(restaurant.slug, dish));
      }
    }
  }
  const byKey = await summaries([...keys], userId);
  const open = almaRatingOpen(alma.date);

  return {
    ...alma,
    restaurants: alma.restaurants.map((restaurant) => ({
      ...restaurant,
      menu: restaurant.menu.map((section) => ({
        ...section,
        groups: section.groups.map((group) => ({
          ...group,
          dishes: group.dishes.map((dish): AppAlmaDish => {
            if (!almaRateable(section.title, dish)) return { ...dish, rating: null };
            const key = keyOf(restaurant.slug, dish);
            const summary = byKey.get(key) ?? { average: null, count: 0, mine: null };
            return { ...dish, rating: { key, ...summary, open } };
          }),
        })),
      })),
    })),
  };
}

export type AlmaRatingError = "NOT_FOUND" | "RATING_CLOSED";

/**
 * Een score geven, aanpassen of (met 0) wissen. Het gerecht moet op dat menu
 * staan en te scoren zijn. Geeft de nieuwe
 * stand terug, zoals `/alma` ze bij het gerecht zet.
 */
export async function rateAlmaDish(
  userId: string,
  input: AppAlmaRatingInput,
  now = new Date(),
): Promise<AppAlmaRating | AlmaRatingError> {
  if (!almaRatingOpen(input.date)) return "RATING_CLOSED";

  const alma = await loadAlma("nl", input.date, now, { all: true });
  const restaurant = alma.restaurants.find((entry) => entry.slug === input.restaurant);
  if (!restaurant || restaurant.menuDate !== input.date) return "NOT_FOUND";
  let found: { name: string } | null = null;
  for (const section of restaurant.menu) {
    for (const group of section.groups) {
      const dish = group.dishes.find((entry) => entry.id === input.dishId);
      if (dish && almaRateable(section.title, dish)) found = dish;
    }
  }
  if (!found) return "NOT_FOUND";

  const dishKey = almaDishKey(found.name);
  if (input.score === 0) {
    await prisma.almaRating.deleteMany({ where: { userId, dishKey } });
  } else {
    await prisma.almaRating.upsert({
      where: { userId_dishKey: { userId, dishKey } },
      create: { userId, dishKey, score: input.score },
      update: { score: input.score },
    });
  }
  const summary = (await summaries([dishKey], userId)).get(dishKey) ?? { average: null, count: 0, mine: null };
  return { key: dishKey, ...summary, open: true };
}
