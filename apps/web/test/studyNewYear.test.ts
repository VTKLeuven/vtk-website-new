import { describe, expect, it, vi } from "vitest";

/**
 * Het hoedje van oudejaarsnacht: wie zat om 0:00 in Brussel te blokken? De regel staat in
 * `studyNewYear.ts`; hier ligt vast wat hij zegt over een pauze, een vergeten teller, een
 * telefoon zonder netwerk en tijd die er achteraf bij kwam.
 */
vi.mock("@vtk/db", () => ({ prisma: {} }));

import type { StudySessionRow } from "@/lib/app-api/study";
import { newYearOf, studiedIntoNewYear } from "@/lib/app-api/studyNewYear";

/** Een uur op de klok van Brussel in die nacht (`+01:00`): `t("31T23:50")`, `t("01T00:10")`. */
const t = (at: string) => {
  const [day, time] = at.split("T");
  return new Date(`${day === "31" ? "2026-12" : "2027-01"}-${day}T${time.length === 5 ? `${time}:00` : time}+01:00`);
};
const M = t("01T00:00");
const LATER = t("02T12:00");

let id = 0;
function row(from: string, to: string | null, overrides: Partial<StudySessionRow> = {}): StudySessionRow {
  const endedAt = to ? t(to) : null;
  return {
    id: `s${(id += 1)}`,
    userId: "u1",
    subject: null,
    subjectHidden: false,
    startedAt: t(from),
    endedAt,
    pausedAt: null,
    pausedSeconds: 0,
    pauses: [],
    lastSeenAt: endedAt ?? t(from),
    seconds: null,
    locked: false,
    buildId: "b1",
    focusSeconds: null,
    breakSeconds: null,
    cycleOffset: 0,
    cycleSkip: 0,
    landmark: null,
    endedReason: endedAt ? "user" : null,
    ...overrides,
  };
}
const pause = (from: string, to: string) => [[t(from).getTime(), t(to).getTime()]];
const earned = (rows: StudySessionRow[], now: Date = LATER) => studiedIntoNewYear(rows, M, now);

describe("middernacht", () => {
  it("is die van Brussel, ook als de server op UTC loopt", () => {
    expect(newYearOf(new Date("2026-12-31T23:00:00Z"))).toEqual({ year: 2027, midnight: new Date("2026-12-31T23:00:00Z") });
    expect(newYearOf(new Date("2026-12-31T22:59:59Z")).year).toBe(2026);
    expect(newYearOf(new Date("2027-07-01T00:00:00Z")).midnight).toEqual(M);
  });
});

describe("wie zat te blokken", () => {
  it("een teller die liep", () => {
    expect(earned([row("31T22:00", "01T00:30")])).toBe(true);
    expect(earned([row("31T23:59:59", "01T00:00:01")])).toBe(true);
    expect(earned([row("01T00:00", "01T01:00")])).toBe(true);
  });

  it("net ervoor gestopt of net erna begonnen niet", () => {
    expect(earned([row("31T22:00", "01T00:00")])).toBe(false);
    expect(earned([row("31T20:00", "31T23:59:59")])).toBe(false);
    expect(earned([row("01T00:00:01", "01T01:00")])).toBe(false);
    expect(earned([])).toBe(false);
  });

  it("een wissel van slot, vak of gebouw om middernacht telt door", () => {
    expect(earned([row("31T22:00", "01T00:00"), row("01T00:00", "01T01:00")])).toBe(true);
    expect(earned([row("31T22:00", "31T23:58"), row("01T00:01", "01T01:00", { buildId: "b2" })])).toBe(true);
    expect(earned([row("31T22:00", "31T23:50"), row("01T00:01", "01T01:00", { buildId: "b2" })])).toBe(false);
  });

  it("de pauze van een pomodoro is geen stop", () => {
    // 50 + 10 minuten vanaf 23:05: van 23:55 tot 0:05 pauze.
    expect(earned([row("31T23:05", "01T01:00", { focusSeconds: 3000, breakSeconds: 600 })])).toBe(true);
  });
});

describe("een pauze over middernacht", () => {
  it("van hoogstens een halfuur ervoor, met erna verder blokken, telt mee", () => {
    expect(earned([row("31T22:00", "01T01:00", { pauses: pause("31T23:45", "01T00:20") })])).toBe(true);
    expect(earned([row("31T22:00", "31T23:45"), row("01T00:20", "01T01:00")])).toBe(true);
  });

  it("die langer voor middernacht begon, of waarna je niet verder ging, telt niet", () => {
    expect(earned([row("31T20:00", "01T02:00", { pauses: pause("31T22:30", "01T01:00") })])).toBe(false);
    expect(earned([row("31T22:00", "01T01:00", { pauses: pause("31T23:45", "01T01:00") })])).toBe(false);
  });

  it("die nog loopt, is nog niet beslist", () => {
    const paused = row("31T22:00", null, { pausedAt: t("31T23:50"), lastSeenAt: t("31T23:50") });
    expect(earned([paused], t("01T00:10"))).toBe(false);
  });
});

describe("een teller die nog loopt", () => {
  it("telt tot het laatste levensteken", () => {
    expect(earned([row("31T22:00", null, { lastSeenAt: t("31T23:59:40") })], t("01T00:00:20"))).toBe(false);
    expect(earned([row("31T22:00", null, { lastSeenAt: t("01T00:00:40") })], t("01T00:00:41"))).toBe(true);
  });

  it("en wie vergat te stoppen, weet het pas na zijn antwoord", () => {
    const forgotten = row("31T19:00", null, { lastSeenAt: t("31T20:00") });
    expect(earned([forgotten], t("01T01:00"))).toBe(false);
    // "Ja, ik was gestopt": hij koos 21:00. "Nee": alles telt.
    expect(earned([{ ...forgotten, endedAt: t("31T21:00") }])).toBe(false);
    expect(earned([{ ...forgotten, lastSeenAt: t("01T01:00") }], t("01T01:00"))).toBe(true);
  });
});

it("tijd die er achteraf bij kwam, verdient niets", () => {
  expect(earned([row("31T20:00", "31T22:00"), row("31T22:00", "01T02:00", { endedReason: "edit" })])).toBe(false);
  expect(earned([row("31T20:00", "31T23:59"), row("31T23:59", "01T02:00", { endedReason: "edit" })])).toBe(false);
});
