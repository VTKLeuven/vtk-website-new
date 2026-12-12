import { APP_GAMES, type AppGameKey, type AppGameLineup } from "@/lib/app-api/contract";

import { hashString, shuffled } from "./random";

/**
 * Welke spelletjes de app toont (Admin › Website › App › Spelletjes).
 *
 * Twee standen:
 * - `all`: elk spel dat aan staat, tegelijk.
 * - `rotation`: `perTurn` spelletjes tegelijk, en elke `days` dagen de volgende.
 *   Een spel op "altijd" staat er elke beurt bij, buiten de telling.
 *
 * Een spel kan uit staan, aan, of altijd. Wat de admin nooit aanraakte, staat aan:
 * zo verschijnt een nieuw spel vanzelf, ook in een bestaande rotatie.
 *
 * Geen `server-only` en geen databank: de tests rekenen hier rechtstreeks mee, en
 * het formulier in de admin toont er al tijdens het kiezen de rotatie mee. Daarom
 * ook niets uit `daily.ts`, dat de hele vragenbank meesleept.
 */

/** Dagen sinds 1 januari 1970 voor een `yyyy-mm-dd` (zoals `dayNumber` in `daily.ts`). */
function dayNumber(date: string): number {
  return Math.floor(Date.parse(`${date}T12:00:00Z`) / 86_400_000);
}

export type GameState = "off" | "on" | "always";
export const GAME_STATES: readonly GameState[] = ["off", "on", "always"];

export type SpelLineupConfig = {
  mode: "all" | "rotation";
  games: Partial<Record<AppGameKey, GameState>>;
  perTurn: number;
  days: number;
};

export const DEFAULT_LINEUP: SpelLineupConfig = { mode: "all", games: {}, perTurn: 2, days: 2 };

export const MAX_PER_TURN = APP_GAMES.length;
export const MAX_DAYS = 31;

/**
 * De dag waarop de rotatie begint te tellen: een maandag. Met een beurt van
 * zeven dagen wisselt ze dus op maandag; met twee om de andere dag.
 */
export const LINEUP_EPOCH = "2026-11-30";

/** Een bewaarde instelling, of wat er ook in de databank staat, als geldige config. */
export function parseLineup(raw: unknown): SpelLineupConfig {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const games: Partial<Record<AppGameKey, GameState>> = {};
  const rawGames = (value.games && typeof value.games === "object" ? value.games : {}) as Record<string, unknown>;
  for (const { key } of APP_GAMES) {
    const state = rawGames[key];
    if (state === "off" || state === "on" || state === "always") games[key] = state;
  }
  return {
    mode: value.mode === "rotation" ? "rotation" : "all",
    games,
    perTurn: clampInt(value.perTurn, 1, MAX_PER_TURN, DEFAULT_LINEUP.perTurn),
    days: clampInt(value.days, 1, MAX_DAYS, DEFAULT_LINEUP.days),
  };
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const number = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : Number.NaN;
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

export function stateOf(config: SpelLineupConfig, key: AppGameKey): GameState {
  return config.games[key] ?? "on";
}

/**
 * De volgorde waarin de rotatie de spelletjes afloopt: één keer geschud, zodat
 * twee rekenspelletjes niet na elkaar komen omdat ze in het contract naast elkaar
 * staan. Ze hangt enkel af van welke spelletjes meedoen.
 */
export function rotationOrder(pool: AppGameKey[]): AppGameKey[] {
  const order = shuffled(pool.length, hashString(`spel-rotatie:${pool.join(",")}`));
  return order.map((index) => pool[index]);
}

/** De beurt van een dag: 0 voor de eerste beurt vanaf `LINEUP_EPOCH`. */
export function turnOf(date: string, days: number): number {
  return Math.floor((dayNumber(date) - dayNumber(LINEUP_EPOCH)) / days);
}

/** `yyyy-mm-dd` van de eerste dag van een beurt. */
export function turnStart(turn: number, days: number): string {
  const day = dayNumber(LINEUP_EPOCH) + turn * days;
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

/** Draait er echt een rotatie? Met niet meer spelletjes aan dan `perTurn` staat alles er. */
function rotates(config: SpelLineupConfig): boolean {
  if (config.mode === "all") return false;
  return APP_GAMES.filter(({ key }) => stateOf(config, key) === "on").length > config.perTurn;
}

/**
 * De periode van de ranglijst van de spelletjes op `date` (sinds december 2026):
 * een beurt van de rotatie, zodat de ranglijst wisselt wanneer de spelletjes
 * wisselen. Zonder rotatie is dat een week, van maandag tot en met zondag
 * (`LINEUP_EPOCH` is een maandag). `until` is de laatste dag, inbegrepen.
 */
export function boardPeriod(config: SpelLineupConfig, date: string): { from: string; until: string } {
  const days = rotates(config) ? config.days : 7;
  const turn = turnOf(date, days);
  const next = dayNumber(turnStart(turn + 1, days)) - 1;
  return { from: turnStart(turn, days), until: new Date(next * 86_400_000).toISOString().slice(0, 10) };
}

/** Wat de app toont op `date` (`yyyy-mm-dd`, Brussel). */
export function lineupFor(config: SpelLineupConfig, date: string): AppGameLineup {
  const always = APP_GAMES.map(({ key }) => key).filter((key) => stateOf(config, key) === "always");
  const on = APP_GAMES.map(({ key }) => key).filter((key) => stateOf(config, key) === "on");

  if (!rotates(config)) {
    // Alles wat aan staat, in de volgorde van het contract.
    return { games: APP_GAMES.map(({ key }) => key).filter((key) => stateOf(config, key) !== "off"), changesOn: null };
  }

  const order = rotationOrder(on);
  const turn = turnOf(date, config.days);
  const offset = (((turn * config.perTurn) % order.length) + order.length) % order.length;
  const rotating = Array.from({ length: config.perTurn }, (_, index) => order[(offset + index) % order.length]);
  // Wat nu in de beurt zit, vooraan: dat is het nieuwe.
  return { games: [...rotating, ...always], changesOn: turnStart(turn + 1, config.days) };
}
