import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sessionFindMany: vi.fn(),
  sessionFindFirst: vi.fn(),
  profileFindUnique: vi.fn(),
  buildFindMany: vi.fn(),
  freeDayFindMany: vi.fn(),
  examFindMany: vi.fn(),
}));

vi.mock("@vtk/db", () => ({
  prisma: {
    studySession: {
      findMany: mocks.sessionFindMany,
      findFirst: mocks.sessionFindFirst,
    },
    studyProfile: { findUnique: mocks.profileFindUnique },
    studyBuild: { findMany: mocks.buildFindMany },
    studyFreeDay: { findMany: mocks.freeDayFindMany },
    studyExam: { findMany: mocks.examFindMany },
  },
}));

import type { StudySessionRow } from "@/lib/app-api/study";
import { canReadStudyReport, studyReport, type McpStudyReportInput } from "@/lib/mcp/studyReport";
import { principalFromAuthInfo } from "@/lib/mcp/policy";

/** Zaterdag 19 december 2026, 11:00 Brussel (ook 10:00 UTC, zomaar een vaste klok). */
const NOW = new Date("2026-12-19T10:00:00Z");

function oauthPrincipal(scopes: string[] = ["mcp:read"]) {
  return principalFromAuthInfo({
    token: "[redacted]",
    clientId: "claude",
    scopes,
    extra: {
      authKind: "oauth",
      userId: "user-1",
      userName: "Jan Praesidium",
      permissions: ["mcp.use"],
      allPermissions: false,
      groupCodes: [],
      allGroups: false,
      roleCodes: [],
    },
  });
}

function staticPrincipal() {
  return principalFromAuthInfo({
    token: "[redacted]",
    clientId: "codex",
    scopes: ["mcp:read", "mcp:create"],
    extra: {
      authKind: "static",
      permissions: [],
      allPermissions: true,
      groupCodes: [],
      allGroups: true,
      roleCodes: [],
    },
  });
}

let counter = 0;

type FixtureRow = StudySessionRow & { endedReason?: string | null };

function row(overrides: Partial<FixtureRow> & { startedAt: Date }): FixtureRow {
  counter += 1;
  return {
    id: `s${counter}`,
    userId: "user-1",
    subject: null,
    subjectHidden: false,
    endedAt: null,
    pausedAt: null,
    pausedSeconds: 0,
    pauses: null,
    lastSeenAt: overrides.startedAt,
    seconds: null,
    locked: false,
    buildId: null,
    focusSeconds: null,
    breakSeconds: null,
    cycleOffset: 0,
    cycleSkip: 0,
    landmark: null,
    build: null,
    ...overrides,
  };
}

describe("MCP studierapport", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sessionFindMany.mockResolvedValue([]);
    mocks.sessionFindFirst.mockResolvedValue(null);
    mocks.profileFindUnique.mockResolvedValue({ dailyGoalMinutes: 240, weeklyGoalMinutes: null });
    mocks.buildFindMany.mockResolvedValue([]);
    mocks.freeDayFindMany.mockResolvedValue([]);
    mocks.examFindMany.mockResolvedValue([]);
  });

  it("leest alleen de studietijd van het eigen OAuth-lid", async () => {
    const report = await studyReport(oauthPrincipal(), { period: "day" }, NOW);
    expect(report).toMatchObject({ resource: "study_report", period: "day", from: "2026-12-19", to: "2026-12-19" });
    expect(mocks.sessionFindMany.mock.calls[0][0].where).toMatchObject({ userId: "user-1" });
    expect(mocks.sessionFindMany.mock.calls[1][0].where).toMatchObject({ userId: "user-1" });
  });

  it("kent een statisch serviceaccount of een token zonder mcp:read geen studierapport toe", () => {
    expect(canReadStudyReport(oauthPrincipal())).toBe(true);
    expect(canReadStudyReport(oauthPrincipal(["mcp:create"]))).toBe(false);
    // Ook met `MCP_PERMISSIONS="*"`: studietijd is persoonlijk en een
    // serviceaccount heeft geen persoon achter wie het leest.
    expect(canReadStudyReport(staticPrincipal())).toBe(false);
  });

  it("weigert een niet-OAuth-aanroeper met FORBIDDEN", async () => {
    await expect(studyReport(staticPrincipal(), { period: "day" }, NOW))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.sessionFindMany).not.toHaveBeenCalled();
  });

  it("geeft tijd per dag, per week, per vak en per studiebeurt voor een dag", async () => {
    // 08:00–09:30 Brussel-tijd, afgesloten met 5400 netto seconden.
    mocks.sessionFindMany.mockResolvedValue([
      row({
        startedAt: new Date("2026-12-19T07:00:00Z"),
        endedAt: new Date("2026-12-19T08:30:00Z"),
        seconds: 5400,
        subject: "Wiskunde",
        lastSeenAt: new Date("2026-12-19T08:30:00Z"),
        endedReason: "user",
        buildId: "b1",
      }),
    ]);
    mocks.buildFindMany.mockResolvedValue([
      { id: "b1", building: "universiteitshal", mode: "timer", minutes: 120 },
    ]);

    const report = await studyReport(oauthPrincipal(), { period: "day" }, NOW);
    expect(report.totalSeconds).toBe(5400);
    expect(report.goal).toEqual({ dailyMinutes: 240, weeklyMinutes: null });
    expect(report.streakDays).toBe(0);
    // 5400 seconden is geen dagdoel van 240 minuten, en er is geen weekdoel.
    expect(report.days).toEqual([{ date: "2026-12-19", seconds: 5400, goalMet: false }]);
    expect(report.weeks).toEqual([{ week: "2026-W51", seconds: 5400, goalMet: null }]);
    expect(report.subjects).toEqual([{ subject: "Wiskunde", seconds: 5400 }]);
    expect(report.sessions).toEqual([
      {
        startedAt: "2026-12-19T07:00:00.000Z",
        endedAt: "2026-12-19T08:30:00.000Z",
        seconds: 5400,
        pausedSeconds: 0,
        pauses: [],
        endedReason: "user",
        locked: false,
        building: { building: "universiteitshal", mode: "timer", minutes: 120 },
        subject: "Wiskunde",
        live: false,
      },
    ]);
    expect(report.hasMore).toBe(false);
  });

  it("geeft de details van een keer: pauzes, hoe ze eindigde, het slot en het gebouw", async () => {
    const pauseFrom = new Date("2026-12-19T07:30:00Z").getTime();
    const pauseTo = new Date("2026-12-19T07:45:00Z").getTime();
    mocks.sessionFindMany.mockResolvedValue([
      row({
        startedAt: new Date("2026-12-19T07:00:00Z"),
        endedAt: new Date("2026-12-19T08:30:00Z"),
        seconds: 4500,
        pausedSeconds: 900,
        pauses: [[pauseFrom, pauseTo]],
        endedReason: "cap",
        locked: true,
        buildId: "b1",
        lastSeenAt: new Date("2026-12-19T08:30:00Z"),
      }),
    ]);
    mocks.buildFindMany.mockResolvedValue([
      { id: "b1", building: "burgieclan", mode: "pomodoro", minutes: 50 },
    ]);

    const report = await studyReport(oauthPrincipal(), { period: "day" }, NOW);
    expect(report.pausedSeconds).toBe(900);
    expect(report.sessions[0]).toMatchObject({
      seconds: 4500,
      pausedSeconds: 900,
      pauses: [{ from: "2026-12-19T07:30:00.000Z", to: "2026-12-19T07:45:00.000Z" }],
      endedReason: "cap",
      locked: true,
      building: { building: "burgieclan", mode: "pomodoro", minutes: 50 },
      live: false,
    });
  });

  it("geeft null voor pauzes van een keer van vóór december 2026", async () => {
    mocks.sessionFindMany.mockResolvedValue([
      row({
        startedAt: new Date("2026-12-19T07:00:00Z"),
        endedAt: new Date("2026-12-19T08:30:00Z"),
        seconds: 4500,
        // Een rij van daarvoor bewaarde alleen de som, niet waar de pauzes vielen.
        pausedSeconds: 900,
        pauses: null,
        lastSeenAt: new Date("2026-12-19T08:30:00Z"),
      }),
    ]);

    const report = await studyReport(oauthPrincipal(), { period: "day" }, NOW);
    expect(report.sessions[0].pauses).toBeNull();
    expect(report.sessions[0].pausedSeconds).toBe(900);
  });

  it("telt een nachtbrug op de dag waarin ze eindigde, niet op die waarin ze begon", async () => {
    // Brussel: 18 december 23:00 tot 19 december 01:00, dus het uur van de
    // nieuwe dag telt voor 19 december (dezelfde regel als in de app).
    mocks.sessionFindMany.mockResolvedValue([
      row({
        startedAt: new Date("2026-12-18T22:00:00Z"),
        endedAt: new Date("2026-12-19T00:00:00Z"),
        seconds: 7200,
        subject: "Analyse",
        lastSeenAt: new Date("2026-12-19T00:00:00Z"),
      }),
    ]);

    const report = await studyReport(oauthPrincipal(), { period: "day" }, NOW);
    expect(report.days).toEqual([{ date: "2026-12-19", seconds: 3600, goalMet: false }]);
    expect(report.totalSeconds).toBe(3600);
    expect(report.sessions[0]).toMatchObject({
      startedAt: "2026-12-18T23:00:00.000Z",
      endedAt: "2026-12-19T00:00:00.000Z",
      seconds: 3600,
    });
  });

  it("houdt een lopende sessie open en telt haar tot nu", async () => {
    mocks.sessionFindMany.mockResolvedValue([
      row({
        startedAt: new Date("2026-12-19T09:00:00Z"),
        lastSeenAt: NOW,
        subject: "Werktuigbouwkunde",
      }),
    ]);

    const report = await studyReport(oauthPrincipal(), { period: "day" }, NOW);
    expect(report.sessions).toHaveLength(1);
    expect(report.sessions[0]).toMatchObject({
      startedAt: "2026-12-19T09:00:00.000Z",
      endedAt: null,
      seconds: 3600,
      subject: "Werktuigbouwkunde",
      endedReason: null,
      live: true,
    });
  });

  it("toont ook een voor groepsgenoten verborgen vak in het eigen rapport", async () => {
    mocks.sessionFindMany.mockResolvedValue([
      row({
        startedAt: new Date("2026-12-19T07:00:00Z"),
        endedAt: new Date("2026-12-19T08:00:00Z"),
        seconds: 3600,
        subject: "Geheim vak",
        subjectHidden: true,
        lastSeenAt: new Date("2026-12-19T08:00:00Z"),
      }),
    ]);

    const report = await studyReport(oauthPrincipal(), { period: "day" }, NOW);
    expect(report.subjects).toEqual([{ subject: "Geheim vak", seconds: 3600 }]);
    expect(report.sessions[0].subject).toBe("Geheim vak");
  });

  it("neemt het hele werkingsjaar mee voor period year", async () => {
    const report = await studyReport(oauthPrincipal(), { period: "year" }, NOW);
    // Het werkingsjaar van de app: 1 september t/m 31 augustus. In december
    // 2026 hoort dat bij 2026-2027.
    expect(report).toMatchObject({ period: "year", from: "2026-09-01", to: "2027-08-31" });
    expect(report.days).toHaveLength(365);
  });

  it("validate een aangepaste periode", async () => {
    await expect(studyReport(oauthPrincipal(), { period: "custom" }, NOW))
      .rejects.toMatchObject({ code: "INVALID_PERIOD" });
    await expect(studyReport(oauthPrincipal(), { period: "custom", from: "2026-13-01", to: "2026-12-31" }, NOW))
      .rejects.toMatchObject({ code: "INVALID_PERIOD" });
    await expect(
      studyReport(oauthPrincipal(), { period: "custom", from: "2026-12-20", to: "2026-12-01" }, NOW),
    ).rejects.toMatchObject({ code: "END_BEFORE_START" });
    await expect(
      studyReport(oauthPrincipal(), { period: "custom", from: "2024-01-01", to: "2026-12-19" }, NOW),
    ).rejects.toMatchObject({ code: "PERIOD_TOO_LONG" });
    expect(mocks.sessionFindMany).not.toHaveBeenCalled();

    const report = await studyReport(
      oauthPrincipal(),
      { period: "custom", from: "2026-12-01", to: "2026-12-19" },
      NOW,
    );
    expect(report).toMatchObject({ period: "custom", from: "2026-12-01", to: "2026-12-19" });
  });

  it("lopen forever vanaf de eerste sessie, en is leeg zonder sessies", async () => {
    const empty = await studyReport(oauthPrincipal(), { period: "forever" }, NOW);
    expect(empty).toMatchObject({ from: null, to: null, totalSeconds: 0, sessions: [] });
    expect(mocks.sessionFindFirst).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      orderBy: { startedAt: "asc" },
      select: { startedAt: true },
    });

    mocks.sessionFindFirst.mockResolvedValue({ startedAt: new Date("2024-09-02T18:00:00Z") });
    mocks.sessionFindMany.mockResolvedValue([
      row({
        startedAt: new Date("2024-09-02T18:00:00Z"),
        endedAt: new Date("2024-09-02T19:00:00Z"),
        seconds: 3600,
        lastSeenAt: new Date("2024-09-02T19:00:00Z"),
      }),
    ]);
    const report = await studyReport(oauthPrincipal(), { period: "forever" }, NOW);
    expect(report).toMatchObject({ from: "2024-09-02", to: "2026-12-19", totalSeconds: 3600 });
  });

  it("vergelijkt weken met het weekdoel", async () => {
    mocks.profileFindUnique.mockResolvedValue({ dailyGoalMinutes: 240, weeklyGoalMinutes: 60 });
    mocks.sessionFindMany.mockResolvedValue([
      row({
        startedAt: new Date("2026-12-19T07:00:00Z"),
        endedAt: new Date("2026-12-19T08:30:00Z"),
        seconds: 5400,
        lastSeenAt: new Date("2026-12-19T08:30:00Z"),
      }),
    ]);

    const report = await studyReport(oauthPrincipal(), { period: "day" }, NOW);
    expect(report.goal).toEqual({ dailyMinutes: 240, weeklyMinutes: 60 });
    // 5400 seconden is meer dan het weekdoel van 60 minuten.
    expect(report.weeks).toEqual([{ week: "2026-W51", seconds: 5400, goalMet: true }]);
  });

  it("telt de huidige reeks dagen op rij met het dagdoel", async () => {
    mocks.profileFindUnique.mockResolvedValue({ dailyGoalMinutes: 60, weeklyGoalMinutes: null });
    const met = (day: string) =>
      row({
        startedAt: new Date(`${day}T07:00:00Z`),
        endedAt: new Date(`${day}T08:30:00Z`),
        seconds: 5400,
        lastSeenAt: new Date(`${day}T08:30:00Z`),
      });
    mocks.sessionFindMany.mockResolvedValue([met("2026-12-19"), met("2026-12-18")]);

    const report = await studyReport(oauthPrincipal(), { period: "day" }, NOW);
    expect(report.streakDays).toBe(2);

    // Vandaag nog niet gehaald: de reeks telt dan vanaf gisteren door.
    mocks.sessionFindMany.mockResolvedValue([met("2026-12-18")]);
    const pending = await studyReport(oauthPrincipal(), { period: "day" }, NOW);
    expect(pending.streakDays).toBe(1);
  });

  it("pagineert studiebeurten maar nooit de dagtotalen", async () => {
    mocks.sessionFindMany.mockResolvedValue([
      row({ startedAt: new Date("2026-12-19T07:00:00Z"), endedAt: new Date("2026-12-19T08:00:00Z"), seconds: 3600, buildId: "b1", lastSeenAt: new Date("2026-12-19T08:00:00Z") }),
      row({ startedAt: new Date("2026-12-19T09:00:00Z"), endedAt: new Date("2026-12-19T10:00:00Z"), seconds: 3600, buildId: "b2", lastSeenAt: new Date("2026-12-19T10:00:00Z") }),
    ]);

    const first = await studyReport(oauthPrincipal(), { period: "day", limit: 1, offset: 0 }, NOW);
    expect(first.sessions).toHaveLength(1);
    expect(first.hasMore).toBe(true);
    expect(first.days).toHaveLength(1);

    const second = await studyReport(oauthPrincipal(), { period: "day", limit: 1, offset: 1 }, NOW);
    expect(second.sessions).toHaveLength(1);
    expect(second.sessions[0].startedAt).toBe("2026-12-19T09:00:00.000Z");
    expect(second.hasMore).toBe(false);
    expect(second.totalSeconds).toBe(7200);
  });

  it("geeft een leesbare fout bij kapotte invoer", async () => {
    // Test we deliberate slechte input: een onbekende periode en een filter dat
    // er niet is (een agent leest het rapport van niemand anders).
    await expect(
      studyReport(oauthPrincipal(), { period: "decade" } as unknown as McpStudyReportInput, NOW),
    ).rejects.toThrow();
    await expect(
      studyReport(oauthPrincipal(), { period: "day", member: "user-2" } as unknown as McpStudyReportInput, NOW),
    ).rejects.toThrow();
    expect(mocks.sessionFindMany).not.toHaveBeenCalled();
  });
});