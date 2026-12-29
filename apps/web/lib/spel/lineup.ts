import { APP_GAMES, type AppGameKey, type AppGameLineup } from "@/lib/app-api/contract";

import { hashString, shuffled } from "./random";

/**
 * Welke spelletjes de app toont (Admin › Website › App › Spelletjes).
 *
 * Twee standen:
 * - `all`: elk spel dat aan staat, tegelijk.
 * - `rotation`: `perTurn` spelletjes tegelijk, en elke `days` dagen de volgende.
 *   Een spel op "altijd" staat er elke beurt bij, buiten de telling.
 *   **In een beurt zit hoogstens een rekenspel** (`CALCULATION_GAMES`, 29 december
 *   2026, gevraagd door de gebruiker): twee keer rekenen op een dag was te veel.
 *   Een beurt kan het bestuur ook zelf kiezen (`turns`); die gaat dan voor op de rotatie.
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
  /** Zelf gekozen beurten, op hun eerste dag (`yyyy-mm-dd`); wat hier niet staat, kiest de rotatie. */
  turns: Record<string, AppGameKey[]>;
};

export const DEFAULT_LINEUP: SpelLineupConfig = { mode: "all", games: {}, perTurn: 2, days: 2, turns: {} };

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
    turns: parseTurns(value.turns),
  };
}

/** Meer beurten vooruit bewaren we niet. */
const MAX_TURNS = 400;

function parseTurns(raw: unknown): Record<string, AppGameKey[]> {
  const known = new Set<string>(APP_GAMES.map(({ key }) => key));
  const entries = raw && typeof raw === "object" && !Array.isArray(raw) ? Object.entries(raw) : [];
  return Object.fromEntries(
    entries
      .filter(
        ([date, games]) =>
          /^\d{4}-\d{2}-\d{2}$/.test(date) && Array.isArray(games) && games.length > 0 && games.every((key) => known.has(key)) && new Set(games).size === games.length,
      )
      .slice(0, MAX_TURNS),
  );
}

/**
 * Wat er van de zelf gekozen beurten nog iets doet vanaf `date`: een beurt die voorbij is, of die niet
 * meer bestaat omdat het aantal spelletjes of dagen veranderde, valt weg. Zo komt een oude keuze niet
 * onverwacht terug.
 */
export function liveTurns(config: SpelLineupConfig, date: string): SpelLineupConfig["turns"] {
  if (config.mode !== "rotation") return config.turns;
  const current = turnStart(turnOf(date, config.days), config.days);
  return Object.fromEntries(
    Object.entries(config.turns).filter(
      ([from]) => from >= current && turnStart(turnOf(from, config.days), config.days) === from && holdsTurn(config, config.turns[from]),
    ),
  );
}

/** Kan deze keuze nog? Een spel dat intussen uit staat (of altijd), of een ander aantal: dan kiest de rotatie weer. */
function holdsTurn(config: SpelLineupConfig, games: readonly AppGameKey[] | undefined): games is readonly AppGameKey[] {
  return games?.length === config.perTurn && games.every((key) => stateOf(config, key) === "on");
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
 * De spelletjes waarin je telt of rekent. In een rotatie staat er per beurt hoogstens
 * een van deze. Komt er een rekenspel bij, zet het dan hier.
 */
export const CALCULATION_GAMES: readonly AppGameKey[] = [
  "rekenen",
  "eenheden",
  "poorten",
  "binair",
  "grafiek",
  "tandwielen",
  "hefboom",
  "netwerk",
  "afgeleiden",
  "matrix",
  "complex",
  "reeksen",
  "reacties",
  "katrol",
];

/** Een keer geschud; hangt enkel af van welke spelletjes meedoen. */
function shuffledPool(pool: AppGameKey[], salt: string): AppGameKey[] {
  return shuffled(pool.length, hashString(`spel-rotatie:${salt}${pool.join(",")}`)).map((index) => pool[index]);
}

/**
 * De volgorde waarin de rotatie de spelletjes afloopt: geschud, met de rekenspelletjes
 * gelijk verdeeld over de kring. Tussen twee rekenspelletjes liggen dan minstens
 * `floor(alles / rekenspelletjes)` plaatsen, ook van het einde terug naar het begin.
 */
export function rotationOrder(pool: AppGameKey[]): AppGameKey[] {
  const sums = shuffledPool(pool.filter((key) => CALCULATION_GAMES.includes(key)), "reken:");
  const rest = shuffledPool(pool.filter((key) => !CALCULATION_GAMES.includes(key)), "");
  const places = new Set(sums.map((_, index) => Math.floor((index * pool.length) / sums.length)));
  return pool.map((_, index) => (places.has(index) ? sums.shift() : rest.shift()) as AppGameKey);
}

/** De spelletjes van een beurt: het volgende stuk van de kring, met hoogstens een rekenspel. */
function gamesOfTurn(pool: AppGameKey[], perTurn: number, turn: number): AppGameKey[] {
  const slice = (order: AppGameKey[], count: number) =>
    Array.from({ length: Math.min(count, order.length) }, (_, index) => order[(((turn * count) % order.length) + order.length + index) % order.length]);
  const order = rotationOrder(pool);
  const sums = order.filter((key) => CALCULATION_GAMES.includes(key));
  if (sums.length === 0 || perTurn <= Math.floor(order.length / sums.length)) return slice(order, perTurn);
  // Zoveel tegelijk dat er in een stuk van de kring twee zouden zitten: dan elke beurt een
  // rekenspel en de rest uit de andere. Elk spel komt nog aan bod, maar niet meer even vaak.
  return [...slice(sums, 1), ...slice(order.filter((key) => !CALCULATION_GAMES.includes(key)), perTurn - 1)];
}

/**
 * Dagen waarop de keuze vastligt. De volgorde hangt af van welke spelletjes meedoen, dus een nieuw spel
 * in het contract schudt ze meteen, ook midden op een dag waarop mensen al speelden. Zet dan de dag van
 * de uitrol hier met wat er die ochtend stond (29 december 2026: negentien nieuwe spelletjes 's avonds);
 * de nieuwe volgorde begint zo pas om middernacht. Een dag die voorbij is, mag weg.
 */
export const FIXED_DAYS: Record<string, readonly AppGameKey[]> = {
  "2026-12-29": ["poorten", "geheugen"],
};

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

  const turn = turnOf(date, config.days);
  const chosen = [config.turns[turnStart(turn, config.days)], FIXED_DAYS[date]].find((games) => holdsTurn(config, games));
  const rotating = chosen ?? gamesOfTurn(on, config.perTurn, turn);
  // Wat nu in de beurt zit, vooraan: dat is het nieuwe.
  return { games: [...rotating, ...always], changesOn: turnStart(turn + 1, config.days) };
}
