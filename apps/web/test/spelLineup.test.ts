import { describe, expect, it } from "vitest";

import { APP_GAMES } from "@/lib/app-api/contract";
import { boardPeriod, CALCULATION_GAMES, DEFAULT_LINEUP, FIXED_DAYS, LINEUP_EPOCH, lineupFor, liveTurns, parseLineup, turnOf, turnStart } from "@/lib/spel/lineup";
import { attemptSeed } from "@/lib/spel/random";

const ALL = APP_GAMES.map((game) => game.key);

describe("welke spelletjes de app toont", () => {
  it("toont standaard alles, in de volgorde van het contract", () => {
    expect(lineupFor(DEFAULT_LINEUP, "2026-12-03")).toEqual({ games: ALL, changesOn: null });
    expect(lineupFor(parseLineup(null), "2026-12-03").games).toEqual(ALL);
  });

  it("laat weg wat uit staat", () => {
    const config = parseLineup({ mode: "all", games: { kraan: "off", relais: "always" } });
    const { games } = lineupFor(config, "2026-12-03");
    expect(games).not.toContain("kraan");
    expect(games).toContain("relais");
    expect(games).toHaveLength(ALL.length - 1);
  });

  it("wisselt in een rotatie op het einde van een beurt, om middernacht", () => {
    const config = parseLineup({ mode: "rotation", perTurn: 1, days: 2 });
    // De rotatie telt vanaf een maandag: maandag en dinsdag zijn de eerste beurt.
    expect(turnOf(LINEUP_EPOCH, 2)).toBe(0);
    expect(turnOf("2026-12-01", 2)).toBe(0);
    expect(turnOf("2026-12-02", 2)).toBe(1);
    expect(turnStart(1, 2)).toBe("2026-12-02");
    const tuesday = lineupFor(config, "2026-12-01");
    const wednesday = lineupFor(config, "2026-12-02");
    expect(tuesday.games).toHaveLength(1);
    expect(tuesday.changesOn).toBe("2026-12-02");
    expect(wednesday.changesOn).toBe("2026-12-04");
    expect(wednesday.games[0]).not.toBe(tuesday.games[0]);
  });

  it("komt in een rotatie elk spel even vaak tegen", () => {
    const config = parseLineup({ mode: "rotation", perTurn: 3, days: 1 });
    const seen = new Map<string, number>();
    // De hele kring rond, drie keer.
    for (let turn = 0; turn < ALL.length; turn += 1) {
      for (const key of lineupFor(config, turnStart(turn, 1)).games) seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    expect(seen.size).toBe(ALL.length);
    expect(new Set(seen.values())).toEqual(new Set([3]));
  });

  it("zet nooit twee rekenspelletjes in een beurt, hoeveel er ook tegelijk staan", () => {
    const sums = (games: string[]) => games.filter((key) => (CALCULATION_GAMES as readonly string[]).includes(key)).length;
    for (const perTurn of [1, 2, 3, 4, 6, 10, 30]) {
      const config = parseLineup({ mode: "rotation", perTurn, days: 1 });
      const seen = new Set<string>();
      for (let turn = -20; turn < 200; turn += 1) {
        const { games } = lineupFor(config, turnStart(turn, 1));
        expect(games).toHaveLength(perTurn);
        expect(new Set(games).size).toBe(perTurn);
        expect(sums(games)).toBeLessThanOrEqual(1);
        games.forEach((key) => seen.add(key));
      }
      expect(seen.size).toBe(ALL.length);
    }
  });

  it("houdt ook met enkel een paar spelletjes hoogstens een rekenspel per beurt", () => {
    const on = ["rekenen", "binair", "matrix", "kraan", "relais"];
    const config = parseLineup({ mode: "rotation", perTurn: 2, days: 1, games: Object.fromEntries(ALL.map((key) => [key, on.includes(key) ? "on" : "off"])) });
    for (let turn = 0; turn < 40; turn += 1) {
      const { games } = lineupFor(config, turnStart(turn, 1));
      expect(games.filter((key) => (CALCULATION_GAMES as readonly string[]).includes(key))).toHaveLength(1);
      expect(games).toHaveLength(2);
    }
  });

  it("zet wat altijd staat er elke beurt bij, buiten de telling", () => {
    const config = parseLineup({ mode: "rotation", perTurn: 2, days: 7, games: { schatten: "always", kraan: "off" } });
    for (let turn = 0; turn < 20; turn += 1) {
      const { games } = lineupFor(config, turnStart(turn, 7));
      expect(games).toHaveLength(3);
      expect(games[2]).toBe("schatten");
      expect(games).not.toContain("kraan");
    }
  });

  it("toont alles wat aan staat als de rotatie groter is dan wat er is", () => {
    const games = Object.fromEntries(ALL.slice(2).map((key) => [key, "off"]));
    const config = parseLineup({ mode: "rotation", perTurn: 5, days: 2, games });
    expect(lineupFor(config, "2026-12-03")).toEqual({ games: ALL.slice(0, 2), changesOn: null });
  });

  it("maakt van rommel in de databank iets geldigs", () => {
    expect(parseLineup({ mode: "iets", perTurn: -4, days: "900", games: { kraan: "misschien", bestaatniet: "off" } })).toEqual({
      mode: "all",
      games: {},
      perTurn: 1,
      days: 31,
      turns: {},
    });
  });
});

describe("de periode van de ranglijst", () => {
  it("is zonder rotatie een week van maandag tot en met zondag", () => {
    expect(boardPeriod(DEFAULT_LINEUP, "2026-12-12")).toEqual({ from: "2026-12-07", until: "2026-12-13" });
    expect(boardPeriod(DEFAULT_LINEUP, "2026-12-14")).toEqual({ from: "2026-12-14", until: "2026-12-20" });
  });

  it("volgt in een rotatie de beurt", () => {
    const config = parseLineup({ mode: "rotation", perTurn: 1, days: 2 });
    expect(boardPeriod(config, "2026-12-01")).toEqual({ from: "2026-11-30", until: "2026-12-01" });
    expect(boardPeriod(config, "2026-12-12")).toEqual({ from: "2026-12-12", until: "2026-12-13" });
    expect(boardPeriod(config, "2026-12-13")).toEqual({ from: "2026-12-12", until: "2026-12-13" });
    // Elke dag van een beurt hoort bij de periode die de rotatie toont.
    for (const date of ["2026-12-02", "2026-12-03"]) {
      expect(boardPeriod(config, date).from).toBe(turnStart(turnOf(date, 2), 2));
    }
  });

  it("is een week wanneer er niet meer spelletjes aan staan dan er per beurt getoond worden", () => {
    const games = Object.fromEntries(ALL.map((key, index) => [key, index < 2 ? "on" : "off"]));
    const config = parseLineup({ mode: "rotation", perTurn: 2, days: 3, games });
    expect(lineupFor(config, "2026-12-12").changesOn).toBeNull();
    expect(boardPeriod(config, "2026-12-12")).toEqual({ from: "2026-12-07", until: "2026-12-13" });
  });
});

describe("het zaadje van een poging", () => {
  it("is voor iedereen hetzelfde, en anders per poging, spel en periode", () => {
    const first = attemptSeed("rekenen", "2026-12-07", 1);
    expect(attemptSeed("rekenen", "2026-12-07", 1)).toBe(first);
    expect(attemptSeed("rekenen", "2026-12-07", 2)).not.toBe(first);
    expect(attemptSeed("binair", "2026-12-07", 1)).not.toBe(first);
    expect(attemptSeed("rekenen", "2026-12-14", 1)).not.toBe(first);
  });

  it("valt binnen wat een uitdaging aanvaardt", () => {
    for (let attempt = 1; attempt <= 500; attempt += 1) {
      const seed = attemptSeed("kraan", "2026-12-07", attempt);
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThanOrEqual(2_147_483_647);
    }
  });
});

describe("een vaste dag", () => {
  it("houdt de spelletjes van die dag, en wisselt de dag erna", () => {
    const config = { ...DEFAULT_LINEUP, mode: "rotation" as const, days: 1 };
    const today = lineupFor(config, "2026-12-29");
    expect(today).toEqual({ games: ["poorten", "geheugen"], changesOn: "2026-12-30" });
    const tomorrow = lineupFor(config, "2026-12-30");
    expect(tomorrow.changesOn).toBe("2026-12-31");
    expect(tomorrow.games).not.toEqual(today.games);
    expect(tomorrow.games).toHaveLength(2);
  });

  it("toont geen spel dat het bestuur uitzette", () => {
    const config = { ...DEFAULT_LINEUP, mode: "rotation" as const, days: 1, games: { poorten: "off" as const } };
    const { games } = lineupFor(config, "2026-12-29");
    expect(games).toHaveLength(2);
    expect(games).not.toContain("poorten");
    expect(Object.keys(FIXED_DAYS)).toContain("2026-12-29");
  });
});

describe("zelf gekozen beurten", () => {
  const base = { mode: "rotation" as const, perTurn: 2, days: 1 };

  it("gaan voor op de rotatie, en raken de andere dagen niet", () => {
    const plain = parseLineup(base);
    const config = parseLineup({ ...base, turns: { "2027-01-05": ["douane", "wipper"] } });
    expect(lineupFor(config, "2027-01-05")).toEqual({ games: ["douane", "wipper"], changesOn: "2027-01-06" });
    for (const date of ["2027-01-04", "2027-01-06", "2027-01-07"]) expect(lineupFor(config, date)).toEqual(lineupFor(plain, date));
  });

  it("gelden voor de hele beurt", () => {
    const start = turnStart(turnOf("2027-01-05", 3), 3);
    const config = parseLineup({ ...base, days: 3, turns: { [start]: ["douane", "wipper"] } });
    expect(lineupFor(config, "2027-01-05").games).toEqual(["douane", "wipper"]);
    expect(lineupFor(config, turnStart(turnOf("2027-01-05", 3) + 1, 3)).games).not.toEqual(["douane", "wipper"]);
  });

  it("vallen terug op de rotatie als een spel uit staat of het aantal verandert", () => {
    const turns = { "2027-01-05": ["douane", "wipper"] };
    const off = parseLineup({ ...base, games: { douane: "off" }, turns });
    expect(lineupFor(off, "2027-01-05").games).not.toContain("douane");
    expect(lineupFor(off, "2027-01-05").games).toHaveLength(2);
    expect(lineupFor(parseLineup({ ...base, perTurn: 3, turns }), "2027-01-05").games).toHaveLength(3);
  });

  it("bewaren enkel wat klopt en nog komt", () => {
    const config = parseLineup({
      ...base,
      turns: { "2027-01-01": ["douane", "wipper"], "2027-01-05": ["douane", "wipper"], "2027-01-06": ["douane"], "2027-01-07": ["bestaat", "niet"], "2027-01-08": ["douane", "douane"], morgen: ["douane", "wipper"] },
    });
    expect(Object.keys(liveTurns(config, "2027-01-04"))).toEqual(["2027-01-05"]);
    expect(parseLineup({ ...base, turns: ["x"] }).turns).toEqual({});
  });
});
