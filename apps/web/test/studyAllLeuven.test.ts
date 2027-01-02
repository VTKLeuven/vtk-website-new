import { beforeEach, describe, expect, it, vi } from "vitest";

/** Heel Leuven (2 januari 2027): wat iedereen vandaag bouwde, met enkel initialen. */

const findBuilds = vi.fn();
const findSessions = vi.fn();
const findSetting = vi.fn();
const secret = vi.fn(async (): Promise<string[]> => []);
vi.mock("server-only", () => ({}));
vi.mock("@vtk/db", () => ({
  prisma: {
    studyBuild: { findMany: (...args: unknown[]) => findBuilds(...args) },
    studySession: { findMany: (...args: unknown[]) => findSessions(...args) },
    setting: { findUnique: (...args: unknown[]) => findSetting(...args) },
  },
}));
vi.mock("@/lib/app-api/studyLocks", () => ({ lockedBuildingsFor: vi.fn(async () => new Map()) }));
vi.mock("@/lib/app-api/studySecretBuildings", async (original) => ({
  ...(await original<typeof import("@/lib/app-api/studySecretBuildings")>()),
  secretBuildingsOf: () => secret(),
}));

import { STUDY_ALL_LEUVEN_MAX, STUDY_SECRET_STAND_IN } from "@/lib/app-api/contract";
import { dottedInitials } from "@/lib/app-api/memberNames";
import { allLeuvenActive, cleanDay, parseAllLeuven } from "@/lib/app-api/studyAllLeuvenRules";

const NOW = new Date("2027-01-05T11:00:00.000Z");
const build = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  userId: "a",
  building: "station",
  mode: "timer",
  minutes: 120,
  startedAt: new Date("2027-01-05T08:00:00.000Z"),
  endedAt: new Date("2027-01-05T10:00:00.000Z"),
  seconds: 7200,
  completed: true,
  user: { name: "Maxime Van Insberghe" },
  ...overrides,
});
const session = (buildId: string, lastSeenAt: Date) => ({
  id: `s-${buildId}`,
  userId: "b",
  subject: null,
  subjectHidden: false,
  startedAt: new Date("2027-01-05T10:30:00.000Z"),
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
const site = (id: string, overrides: Record<string, unknown> = {}) =>
  build(id, { userId: "b", endedAt: null, seconds: null, completed: false, user: { name: "An Peeters" }, ...overrides });

/** Telkens een verse module: de stand blijft anders twintig seconden in het geheugen. */
async function island(userId = "x") {
  vi.resetModules();
  const { studyAllLeuven } = await import("@/lib/app-api/studyAllLeuven");
  return studyAllLeuven(userId, NOW);
}

describe("de schakelaar", () => {
  it("staat uit zonder instelling, en bij iets onleesbaars", () => {
    for (const raw of [undefined, null, "aan", { on: "ja" }, { on: true, until: "morgen" }, { on: true, until: "2027-02-30" }]) {
      expect(allLeuvenActive(parseAllLeuven(raw), "2027-01-05")).toBe(false);
    }
  });
  it("telt de laatste dag mee en gaat daarna vanzelf uit", () => {
    const config = parseAllLeuven({ on: true, until: "2027-01-31" });
    expect(allLeuvenActive(config, "2027-01-31")).toBe(true);
    expect(allLeuvenActive(config, "2027-02-01")).toBe(false);
    expect(allLeuvenActive(parseAllLeuven({ on: true, until: null }), "2030-01-01")).toBe(true);
  });
  it("kent enkel dagen die bestaan", () => {
    expect(cleanDay("2028-02-29")).toBe("2028-02-29");
    expect(cleanDay("2027-02-29")).toBeNull();
    expect(cleanDay("2027-1-5")).toBeNull();
  });
});

describe("dottedInitials", () => {
  it.each([
    ["Maxime Van Insberghe", "M.V.I."],
    ["jan de smet", "J.D.S."],
    ["Élise  O'Neill", "É.O."],
    ["Jean-Pierre Claes", "J.C."],
    ["Cher", "C."],
    ["", "?"],
    [null, "?"],
  ])("%s wordt %s", (name, initials) => expect(dottedInitials(name)).toBe(initials));
});

describe("studyAllLeuven", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    findBuilds.mockReset().mockResolvedValue([]);
    findSessions.mockReset().mockResolvedValue([]);
    findSetting.mockReset().mockResolvedValue({ value: { on: true, until: null } });
  });

  it("bestaat niet zolang het uit staat, en rekent dan ook niets", async () => {
    findSetting.mockResolvedValue(null);
    expect(await island()).toBeNull();
    expect(findBuilds).not.toHaveBeenCalled();
  });

  it("toont initialen en stand, en nooit wie, welk gebouw in de databank of hoelang", async () => {
    findBuilds.mockResolvedValue([build("geheim-id"), site("werf-id")]);
    findSessions.mockResolvedValue([session("werf-id", NOW)]);
    const city = await island();
    expect(city).toMatchObject({ day: "2027-01-05", total: 2, live: 1 });
    expect(city?.builds.map(({ id, ...rest }) => (expect(id).toMatch(/^[0-9a-f]{12}$/), rest))).toEqual([
      { initials: "M.V.I.", building: "station", progress: 1, live: false },
      // Dertig van de honderdtwintig minuten.
      { initials: "A.P.", building: "station", progress: 0.25, live: true },
    ]);
    expect(JSON.stringify(city)).not.toMatch(/geheim-id|werf-id|Maxime|Peeters|userId|seconds|7200/);
  });

  it("duidt enkel aan wat van jou is", async () => {
    findBuilds.mockResolvedValue([build("1"), build("2", { userId: "b" })]);
    expect((await island("a"))?.builds.map((entry) => entry.mine)).toEqual([true, undefined]);
  });

  it("vraagt wat vandaag in Brussel begon of eindigde, en elke open werf", async () => {
    await island();
    const gte = new Date("2027-01-04T23:00:00.000Z");
    const lt = new Date("2027-01-05T23:00:00.000Z");
    expect(findBuilds.mock.calls[0][0].where).toEqual({
      clearedAt: null,
      OR: [{ startedAt: { gte, lt } }, { endedAt: { gte, lt } }, { endedAt: null }],
    });
  });

  it("laat een werf zonder levensteken weg en toont een ruïne nooit als af", async () => {
    findBuilds.mockResolvedValue([site("weg"), build("puin", { completed: false, seconds: 7199 })]);
    findSessions.mockResolvedValue([session("weg", new Date("2027-01-05T06:00:00.000Z"))]);
    const city = await island();
    expect(city).toMatchObject({ total: 1, live: 0 });
    expect(city?.builds[0]).toMatchObject({ progress: 0.95, live: false });
  });

  it("toont een verborgen gebouw enkel aan wie het kent en aan wie het bouwde", async () => {
    findBuilds.mockResolvedValue([build("1", { building: "triflexkot" })]);
    expect((await island("x"))?.builds[0].building).toBe(STUDY_SECRET_STAND_IN);
    expect((await island("a"))?.builds[0].building).toBe("triflexkot");
    secret.mockResolvedValueOnce(["triflexkot"]);
    expect((await island("x"))?.builds[0].building).toBe("triflexkot");
  });

  it("laat bij te veel gebouwen de oudste vallen, nooit een werf van nu, en houdt het totaal juist", async () => {
    const done = Array.from({ length: STUDY_ALL_LEUVEN_MAX + 10 }, (_, index) => build(`b${index}`, { user: { name: `${index < 11 ? "O" : "N"} X` } }));
    findBuilds.mockResolvedValue([site("werf"), ...done]);
    findSessions.mockResolvedValue([session("werf", NOW)]);
    const city = await island();
    expect(city?.total).toBe(STUDY_ALL_LEUVEN_MAX + 11);
    expect(city?.builds).toHaveLength(STUDY_ALL_LEUVEN_MAX);
    expect(city?.builds[0].live).toBe(true);
    expect(city?.builds.some((entry) => entry.initials === "O.X.")).toBe(false);
  });
});
