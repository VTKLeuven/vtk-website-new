import "server-only";

import { prisma } from "@vtk/db";

import { parseLineup, type SpelLineupConfig } from "./lineup";

/** De `Setting` met welke spelletjes de app toont; zie `lineup.ts`. */
export const SPEL_LINEUP_SETTING = "spel.lineup";

export async function getSpelLineup(): Promise<SpelLineupConfig> {
  const row = await prisma.setting.findUnique({ where: { key: SPEL_LINEUP_SETTING } });
  return parseLineup(row?.value);
}

export async function saveSpelLineup(config: SpelLineupConfig): Promise<void> {
  const value = { mode: config.mode, games: config.games, perTurn: config.perTurn, days: config.days, turns: config.turns };
  await prisma.setting.upsert({
    where: { key: SPEL_LINEUP_SETTING },
    create: { key: SPEL_LINEUP_SETTING, value },
    update: { value },
  });
}
