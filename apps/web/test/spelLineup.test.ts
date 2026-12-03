import { describe, expect, it } from "vitest";

import { APP_GAMES } from "@/lib/app-api/contract";
import { DEFAULT_LINEUP, LINEUP_EPOCH, lineupFor, parseLineup, turnOf, turnStart } from "@/lib/spel/lineup";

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
    // Drie keer de hele kring rond.
    for (let turn = 0; turn < ALL.length; turn += 1) {
      for (const key of lineupFor(config, turnStart(turn, 1)).games) seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    expect(seen.size).toBe(ALL.length);
    expect(new Set(seen.values())).toEqual(new Set([3]));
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
    });
  });
});
