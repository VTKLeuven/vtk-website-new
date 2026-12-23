import { beforeEach, describe, expect, it, vi } from "vitest";

/** De verborgen gebouwen van Blokken (december 2026): wie het Triflexkot ziet, en wie niet. */

const { posts, granted } = vi.hoisted(() => ({
  posts: vi.fn(async () => 0),
  granted: vi.fn(async (): Promise<{ key: string }[]> => []),
}));
vi.mock("@vtk/db", () => ({ prisma: { groupMembership: { count: posts }, studySecretBuilding: { findMany: granted } } }));

import {
  STUDY_BUILDINGS,
  STUDY_SECRET_BUILDINGS,
  STUDY_SECRET_STAND_IN,
  isSecretStudyBuilding,
  stopwatchBuilding,
  studyBuildingMinutes,
  studyBuildingsFor,
} from "@/lib/app-api/contract";
import { secretBuildingsOf, veilBuilding } from "@/lib/app-api/studySecretBuildings";
import { currentWorkingYear } from "@/lib/workingYear";

describe("verborgen gebouwen", () => {
  beforeEach(() => vi.clearAllMocks());

  it("ziet enkel het huidige praesidium en wie aangeduid is", async () => {
    expect(await secretBuildingsOf("u")).toEqual([]);
    granted.mockResolvedValueOnce([{ key: "triflexkot" }, { key: "bestaatniet" }]);
    expect(await secretBuildingsOf("u")).toEqual(["triflexkot"]);
    posts.mockResolvedValueOnce(1);
    expect(await secretBuildingsOf("u")).toEqual(["triflexkot"]);
    expect(posts).toHaveBeenLastCalledWith({ where: { userId: "u", year: currentWorkingYear(), group: { type: "PRAESIDIUM" } } });
  });

  it("duurt 67 minuten en staat voor wie het heeft op zijn plaats in de lijst", () => {
    expect(studyBuildingMinutes("triflexkot")).toBe(67);
    expect(studyBuildingsFor(undefined)).toEqual(STUDY_BUILDINGS);
    const mine = studyBuildingsFor(["triflexkot"]);
    expect(mine).toHaveLength(STUDY_BUILDINGS.length + 1);
    expect(mine.map((entry) => entry.minutes)).toEqual([...mine.map((entry) => entry.minutes)].sort((a, b) => a - b));
  });

  it("zit niet in de gewone lijst, dus een stopwatch geeft het nooit vanzelf", () => {
    for (const { key, minutes } of STUDY_SECRET_BUILDINGS) {
      expect(STUDY_BUILDINGS.some((entry) => (entry.key as string) === key)).toBe(false);
      for (const seed of ["a", "b", "c"]) expect(stopwatchBuilding(minutes * 60, seed)).not.toBe(key);
      // De vervanger duurt minstens even lang: anders lijkt een werf te vroeg af.
      expect(studyBuildingMinutes(STUDY_SECRET_STAND_IN)).toBeGreaterThanOrEqual(minutes);
    }
    expect(isSecretStudyBuilding(STUDY_SECRET_STAND_IN)).toBe(false);
  });

  it("wordt een gewoon gebouw voor wie het niet kent", () => {
    expect(veilBuilding("triflexkot", [])).toBe(STUDY_SECRET_STAND_IN);
    expect(veilBuilding("triflexkot", ["triflexkot"])).toBe("triflexkot");
    expect(veilBuilding("cba", [])).toBe("cba");
    expect(veilBuilding(null, [])).toBeNull();
  });
});
