import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Het eiland van een groep (december 2026): wat de groep in een periode bouwde, en de werven
 * van wie nu bezig is. Tot dan stond enkel die werf er, en verdween een gebouw zodra het af was.
 */

const findBuilds = vi.fn();
const findSessions = vi.fn();
const secret = vi.fn(async (): Promise<string[]> => []);
vi.mock("@vtk/db", () => ({
  prisma: { studyBuild: { findMany: (...args: unknown[]) => findBuilds(...args) }, studySession: { findMany: (...args: unknown[]) => findSessions(...args) } },
}));
vi.mock("@/lib/app-api/studyGroups", async (original) => ({
  ...(await original<typeof import("@/lib/app-api/studyGroups")>()),
  groupForHistory: vi.fn(async () => ({ since: new Date("2026-11-01T00:00:00Z"), members: ["a", "b"], postsOf: new Map() })),
}));
vi.mock("@/lib/app-api/studyLocks", () => ({ lockedBuildingsFor: vi.fn(async () => new Map()) }));

vi.mock("@/lib/app-api/studySecretBuildings", async (original) => ({
  ...(await original<typeof import("@/lib/app-api/studySecretBuildings")>()),
  secretBuildingsOf: () => secret(),
}));

import { STUDY_GROUP_CITY_MAX, STUDY_SECRET_STAND_IN } from "@/lib/app-api/contract";
import { studyGroupCity } from "@/lib/app-api/studyStats";

const NOW = new Date("2026-12-14T11:00:00.000Z");
const build = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  userId: "a",
  building: "station",
  mode: "timer",
  startedAt: new Date("2026-12-14T08:00:00.000Z"),
  endedAt: new Date("2026-12-14T10:00:00.000Z"),
  seconds: 7200,
  completed: true,
  ...overrides,
});
const session = (buildId: string, lastSeenAt: Date) => ({
  id: `s-${buildId}`,
  userId: "b",
  subject: null,
  subjectHidden: false,
  startedAt: new Date("2026-12-14T10:30:00.000Z"),
  endedAt: null,
  pausedAt: null,
  pausedSeconds: 0,
  lastSeenAt,
  seconds: null,
  locked: true,
  buildId,
  focusSeconds: null,
  breakSeconds: null,
  cycleOffset: 0,
  cycleSkip: 0,
  landmark: null,
  pauses: null,
});

describe("studyGroupCity", () => {
  beforeEach(() => {
    findBuilds.mockReset();
    findSessions.mockReset();
  });

  it("houdt een afgewerkt gebouw op het eiland, naast de werf van nu", async () => {
    findBuilds.mockResolvedValue([build("werf", { userId: "b", endedAt: null, seconds: null, completed: false, startedAt: new Date("2026-12-14T10:30:00.000Z") }), build("af")]);
    findSessions.mockResolvedValue([session("werf", NOW)]);
    const city = await studyGroupCity("a", "g", "dag", 0, "nl", NOW);
    expect(city.from).toBe("2026-12-14");
    expect(city.builds.map((entry) => [entry.id, entry.completed, entry.live])).toEqual([
      ["af", true, false],
      ["werf", false, true],
    ]);
    expect(city.builds[1].seconds).toBe(30 * 60);
  });

  it("toont een verborgen gebouw enkel aan wie het kent, en altijd aan wie het bouwde", async () => {
    findBuilds.mockResolvedValue([build("eigen", { building: "triflexkot" }), build("ander", { userId: "b", building: "triflexkot" })]);
    findSessions.mockResolvedValue([]);
    const seen = async () => Object.fromEntries((await studyGroupCity("a", "g", "dag", 0, "nl", NOW)).builds.map((entry) => [entry.id, entry.building]));
    expect(await seen()).toEqual({ eigen: "triflexkot", ander: STUDY_SECRET_STAND_IN });
    secret.mockResolvedValueOnce(["triflexkot"]);
    expect(await seen()).toEqual({ eigen: "triflexkot", ander: "triflexkot" });
  });

  it("laat een werf zonder levensteken weg tot ze sluit", async () => {
    findBuilds.mockResolvedValue([build("weg", { userId: "b", endedAt: null, seconds: null, completed: false })]);
    findSessions.mockResolvedValue([session("weg", new Date("2026-12-14T06:00:00.000Z"))]);
    const city = await studyGroupCity("a", "g", "dag", 0, "nl", NOW);
    expect(city.builds).toEqual([]);
  });

  it("vraagt niets van voor de groep bestond", async () => {
    const city = await studyGroupCity("a", "g", "maand", 2, "nl", NOW);
    expect(city.from).toBe("2026-10-01");
    expect(city.hasOlder).toBe(false);
    expect(findBuilds).not.toHaveBeenCalled();
  });

  it("houdt bij te veel gebouwen de nieuwste en elke werf", async () => {
    const done = Array.from({ length: STUDY_GROUP_CITY_MAX + 10 }, (_, index) =>
      build(`b${index}`, { startedAt: new Date(NOW.getTime() - (index + 1) * 60_000) }),
    );
    findBuilds.mockResolvedValue([build("werf", { userId: "b", endedAt: null, seconds: null, completed: false, startedAt: NOW }), ...done]);
    findSessions.mockResolvedValue([session("werf", NOW)]);
    const city = await studyGroupCity("a", "g", "week", 0, "nl", NOW);
    expect(city.total).toBe(STUDY_GROUP_CITY_MAX + 11);
    expect(city.builds).toHaveLength(STUDY_GROUP_CITY_MAX);
    expect(city.builds.at(-1)?.id).toBe("werf");
    expect(city.builds.some((entry) => entry.id === `b${STUDY_GROUP_CITY_MAX + 9}`)).toBe(false);
  });

  it("stuurt met alle elk gebouw, voor de archipel", async () => {
    const done = Array.from({ length: STUDY_GROUP_CITY_MAX + 10 }, (_, index) =>
      build(`b${index}`, { startedAt: new Date(NOW.getTime() - (index + 1) * 60_000) }),
    );
    findBuilds.mockResolvedValue(done);
    const city = await studyGroupCity("a", "g", "week", 0, "nl", NOW, true);
    expect(city.total).toBe(STUDY_GROUP_CITY_MAX + 10);
    expect(city.builds).toHaveLength(STUDY_GROUP_CITY_MAX + 10);
    expect(city.builds[0]?.id).toBe(`b${STUDY_GROUP_CITY_MAX + 9}`);
  });

  it("de periode begint bij het semester of de blok en kent geen terug", async () => {
    findBuilds.mockResolvedValue([]);
    const city = await studyGroupCity("a", "g", "periode", 3, "nl", NOW);
    expect(city.back).toBe(0);
    expect(city.to).toBe("2026-12-14");
    expect(city.hasOlder).toBe(false);
  });
});
