import { describe, expect, it, vi } from "vitest";

/**
 * Spelen: het weetje en de quiz van de dag.
 *
 * Wat hier vastligt: dat er genoeg is voor twee jaar zonder herhaling (weetjes
 * voor iedereen, vragen per vriendengroep), dat elke vraag vier verschillende
 * mogelijkheden heeft, en dat de server de juiste terugvindt na het schudden.
 */

vi.mock("@vtk/db", () => ({ prisma: {} }));

import { APP_GAMES, betterGameScore } from "@/lib/app-api/contract";
import {
  correctPosition,
  dayNumber,
  factFor,
  optionOrder,
  questionsFor,
  QUIZ_EPOCH,
  QUIZ_SERIES,
  QUIZ_SIZE,
  spelDate,
  spelWeek,
} from "@/lib/spel/daily";
import { QUIZVRAGEN } from "@/lib/spel/quizvragen";
import { CATEGORIEEN, dagReeks, poolSize, vraagById, type Vraag } from "@/lib/spel/vragen";
import { WEETJES } from "@/lib/spel/weetjes";

const TWO_YEARS = 730;

function addDays(date: string, days: number): string {
  const next = new Date(`${date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

describe("weetjes", () => {
  it("heeft er genoeg voor twee jaar, elk met een eigen id", () => {
    expect(WEETJES.length).toBeGreaterThanOrEqual(TWO_YEARS);
    expect(new Set(WEETJES.map((weetje) => weetje.id)).size).toBe(WEETJES.length);
    expect(new Set(WEETJES.map((weetje) => weetje.nl)).size).toBe(WEETJES.length);
  });

  it("herhaalt geen weetje binnen twee jaar", () => {
    const seen = new Set<string>();
    for (let day = 0; day < TWO_YEARS; day += 1) seen.add(factFor(addDays("2027-01-01", day)).id);
    expect(seen.size).toBe(TWO_YEARS);
  });

  it("heeft geen em-dash, in geen van beide talen", () => {
    for (const weetje of WEETJES) {
      expect(weetje.nl).not.toContain("—");
      expect(weetje.en).not.toContain("—");
    }
  });
});

describe("quizvragen", () => {
  it("heeft er genoeg voor twee jaar aan tien per dag", () => {
    expect(poolSize()).toBeGreaterThanOrEqual(TWO_YEARS * 10);
  });

  it("heeft overal vier verschillende, niet-lege mogelijkheden", () => {
    // Eén `expect` op het einde: een per tekst is bij achtduizend vragen te traag.
    const problems: string[] = [];
    const ids = new Set<string>();
    for (const categorie of CATEGORIEEN) {
      for (let index = 0; index < categorie.size; index += 1) {
        const vraag = categorie.get(index);
        if (ids.has(vraag.id)) problems.push(`${vraag.id}: dubbel id`);
        ids.add(vraag.id);
        for (const texts of [vraag.nl, vraag.en]) {
          const line = `${vraag.id}: ${texts.join(" | ")}`;
          if (texts.length !== 5 || texts.some((text) => !text.trim())) problems.push(`${line} (leeg of niet vijf)`);
          if (new Set(texts.slice(1).map((text) => text.trim())).size !== 4) problems.push(`${line} (dubbele mogelijkheid)`);
          if (/\u2014|NaN|undefined|Infinity/.test(line)) problems.push(`${line} (kapotte tekst)`);
        }
        if (vraagById(vraag.id)?.id !== vraag.id) problems.push(`${vraag.id}: niet terug te vinden`);
      }
    }
    expect(problems).toEqual([]);
  }, 30_000);

  it.each(["groep-a", "groep-b", "u_12", "cm0x9k2", "z"])("geeft groep %s twee jaar lang geen vraag twee keer, en elke dag tien soorten", (group) => {
    const seen = new Set<string>();
    let day = 0;
    for (const picked of dagReeks(group, dayNumber(QUIZ_EPOCH))) {
      if (day === TWO_YEARS) break;
      expect(picked).toHaveLength(10);
      const kinds = new Set(picked.map((vraag) => (vraag.id.startsWith("g:") ? vraag.id.split(":")[1] : "hand")));
      expect(kinds.size).toBe(10);
      for (const vraag of picked) {
        expect(seen.has(vraag.id), `${vraag.id} op dag ${day}`).toBe(false);
        seen.add(vraag.id);
      }
      day += 1;
    }
  }, 30_000);

  it("geeft via de datum dezelfde vragen als de doorlopende reeks", () => {
    const reeks = dagReeks("groep-a", dayNumber(QUIZ_EPOCH));
    for (let day = 0; day < 40; day += 1) {
      const fromSeries = (reeks.next().value as Vraag[]).map((vraag) => vraag.id);
      if (day % 13 === 0) expect(questionsFor(addDays(QUIZ_EPOCH, day), "groep-a").map((vraag) => vraag.id)).toEqual(fromSeries);
    }
  });

  it("geeft dezelfde reeks dezelfde vragen en een andere reeks andere", () => {
    const date = "2027-03-14";
    const a = questionsFor(date, "groep-a").map((vraag) => vraag.id);
    expect(questionsFor(date, "groep-a").map((vraag) => vraag.id)).toEqual(a);
    expect(questionsFor(date, "groep-b").map((vraag) => vraag.id)).not.toEqual(a);
  });

  it("geeft zonder reeks iedereen dezelfde vragen", () => {
    const date = "2027-03-14";
    expect(questionsFor(date).map((vraag) => vraag.id)).toEqual(questionsFor(date, QUIZ_SERIES).map((vraag) => vraag.id));
    expect(questionsFor(date)).toHaveLength(QUIZ_SIZE);
  });

  it("vindt de juiste mogelijkheid terug na het schudden", () => {
    const order = optionOrder("2027-01-01", "q001");
    expect([...order].sort()).toEqual([0, 1, 2, 3]);
    expect(order[correctPosition("2027-01-01", "q001")]).toBe(0);
  });

  it("heeft unieke id's in de handgeschreven bank", () => {
    expect(new Set(QUIZVRAGEN.map((vraag) => vraag.id)).size).toBe(QUIZVRAGEN.length);
  });
});

describe("dagen en weken", () => {
  it("rekent in Brussel, ook net na middernacht", () => {
    // 23.30 u UTC op 31 maart is 1.30 u op 1 april in Brussel (zomeruur).
    expect(spelDate(new Date("2027-03-31T23:30:00Z"))).toBe("2027-04-01");
    expect(spelWeek(new Date("2027-04-04T12:00:00Z"))).toBe("2027-03-29");
    expect(spelWeek(new Date("2027-03-29T08:00:00Z"))).toBe("2027-03-29");
    expect(dayNumber("1970-01-02")).toBe(1);
  });
});

describe("spellen", () => {
  it("weet per spel wat beter is", () => {
    expect(betterGameScore("rekenen", 10, 9)).toBe(true);
    expect(betterGameScore("relais", 180, 220)).toBe(true);
    expect(betterGameScore("relais", 220, 180)).toBe(false);
    expect(APP_GAMES).toHaveLength(31);
    expect(new Set(APP_GAMES.map((game) => game.key)).size).toBe(APP_GAMES.length);
  });
});
