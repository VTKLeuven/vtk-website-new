import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Overuren als gebouw (december 2026): wie langer zat dan zijn timer, maakt van die tijd
 * een tweede gebouw. Het eerste houdt zijn eigen duur, het tweede krijgt de rest.
 */

const { secret, findFirst, update, create, remove, transaction } = vi.hoisted(() => ({
  secret: vi.fn(async (): Promise<string[]> => []),
  findFirst: vi.fn(),
  update: vi.fn((args: unknown) => ({ op: "update", args })),
  create: vi.fn((args: unknown) => ({ op: "create", args })),
  remove: vi.fn((args: unknown) => ({ op: "delete", args })),
  transaction: vi.fn(async (ops: unknown[]) => ops),
}));
vi.mock("@vtk/db", () => ({
  prisma: {
    studyBuild: { findFirst: (...args: unknown[]) => findFirst(...args), update, create, delete: remove },
    studyProfile: { findUnique: vi.fn(async () => ({ coins: 42 })) },
    $transaction: (ops: unknown[]) => transaction(ops),
  },
}));
vi.mock("@/lib/app-api/studyLocks", () => ({ lockedBuildingsOf: vi.fn(async () => []) }));
vi.mock("@/lib/app-api/studySecretBuildings", () => ({ secretBuildingsOf: secret }));

import { STUDY_BUILDINGS, studyBuildingMinutes } from "@/lib/app-api/contract";
import { chooseOvertimeBuilding, chooseStopwatchBuilding } from "@/lib/app-api/studySittings";

const BIG = STUDY_BUILDINGS[STUDY_BUILDINGS.length - 1].key;
const SMALL = STUDY_BUILDINGS[0];
const own = (studyBuildingMinutes(BIG) ?? 0) * 60;
const START = new Date("2026-12-14T08:00:00.000Z");
const build = (overrides: Record<string, unknown> = {}) => ({
  id: "b1",
  userId: "u1",
  building: BIG,
  minutes: studyBuildingMinutes(BIG),
  mode: "timer",
  startedAt: START,
  endedAt: new Date(START.getTime() + (own + 3600) * 1000),
  seconds: own + 3600,
  completed: true,
  coins: 30,
  overtime: null,
  ...overrides,
});

describe("chooseOvertimeBuilding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maakt van de overuren een tweede gebouw, zonder bakstenen", async () => {
    findFirst.mockResolvedValue(build());
    const result = await chooseOvertimeBuilding("u1", "b1", SMALL.key);
    expect(result).toEqual({ seconds: own, coinsLost: 0, coins: 42, building: SMALL.key });
    expect(update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { seconds: own } });
    expect(create.mock.calls[0][0]).toMatchObject({ data: { building: SMALL.key, seconds: 3600, completed: true, coins: 0, overtimeOfId: "b1" } });
  });

  it("geeft een verborgen gebouw enkel aan wie het mag bouwen", async () => {
    findFirst.mockResolvedValue(build({ seconds: own + 67 * 60 }));
    await expect(chooseOvertimeBuilding("u1", "b1", "triflexkot")).rejects.toMatchObject({ code: "NOT_REACHED" });
    secret.mockResolvedValueOnce(["triflexkot"]);
    await chooseOvertimeBuilding("u1", "b1", "triflexkot");
    expect(create.mock.calls[0][0]).toMatchObject({ data: { building: "triflexkot", minutes: 67 } });
  });

  it("vervangt het gebouw uit de overuren bij een nieuwe keuze", async () => {
    findFirst.mockResolvedValue(build({ seconds: own, overtime: { id: "o1", seconds: 3600 } }));
    await chooseOvertimeBuilding("u1", "b1", SMALL.key);
    expect(create).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({ where: { id: "o1" }, data: { building: SMALL.key, minutes: SMALL.minutes, seconds: 3600 } });
  });

  it("geeft de tijd terug met null", async () => {
    findFirst.mockResolvedValue(build({ seconds: own, overtime: { id: "o1", seconds: 3600 } }));
    const result = await chooseOvertimeBuilding("u1", "b1", null);
    expect(result.seconds).toBe(own + 3600);
    expect(remove).toHaveBeenCalledWith({ where: { id: "o1" } });
    expect(update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { seconds: own + 3600 } });
  });

  it("weigert een gebouw dat langer duurt dan de overuren", async () => {
    // Ook langer dan de duur van voor 18 december 2026 (10 minuten voor het park).
    findFirst.mockResolvedValue(build({ seconds: own + 8 * 60 }));
    await expect(chooseOvertimeBuilding("u1", "b1", SMALL.key)).rejects.toMatchObject({ code: "NOT_REACHED" });
  });

  it("aanvaardt de oude duur, want een oudere app biedt die nog aan", async () => {
    // Het park duurt nu 15 minuten; een app van voor 18 december 2026 kent er 10.
    findFirst.mockResolvedValue(build({ seconds: own + 12 * 60 }));
    await chooseOvertimeBuilding("u1", "b1", SMALL.key);
    expect(create.mock.calls[0][0]).toMatchObject({ data: { building: SMALL.key, minutes: 10, seconds: 12 * 60 } });
    // Een gebouw dat toen nog niet bestond, heeft geen oude duur.
    findFirst.mockResolvedValue(build({ seconds: own + 40 * 60 }));
    await expect(chooseOvertimeBuilding("u1", "b1", "waaiberg")).rejects.toMatchObject({ code: "NOT_REACHED" });
  });

  it("laat na een stopwatch ook een gebouw kiezen dat met de oude duur volstond", async () => {
    // 50 minuten: de CBA duurt nu 60, voor 18 december 2026 was dat 45.
    findFirst.mockResolvedValue(build({ mode: "stopwatch", building: "waaiberg", minutes: 45, seconds: 50 * 60 }));
    expect(await chooseStopwatchBuilding("u1", "b1", "cba")).toMatchObject({ building: "cba" });
    expect(update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { building: "cba", minutes: 45, completed: true } });
    await expect(chooseStopwatchBuilding("u1", "b1", "begijnhof")).rejects.toMatchObject({ code: "NOT_REACHED" });
  });

  it("niet bij een stopwatch of een werf die niet af raakte", async () => {
    findFirst.mockResolvedValue(build({ mode: "stopwatch" }));
    await expect(chooseOvertimeBuilding("u1", "b1", SMALL.key)).rejects.toMatchObject({ code: "NO_OVERTIME" });
    findFirst.mockResolvedValue(build({ completed: false }));
    await expect(chooseOvertimeBuilding("u1", "b1", SMALL.key)).rejects.toMatchObject({ code: "NO_OVERTIME" });
  });
});
