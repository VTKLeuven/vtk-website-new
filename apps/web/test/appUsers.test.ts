import { describe, expect, it, vi } from "vitest";

vi.mock("@vtk/db", () => ({ prisma: {} }));

import {
  appUserTotals,
  filterAppUsers,
  formatStudySeconds,
  parsePopulation,
  parseSort,
  parseStatus,
  facultyOf,
  type AppUserRow,
} from "@/lib/app-users";

const now = new Date("2026-11-26T12:00:00Z");
const app = (lastSeenAt: string, platforms: Array<"ios" | "android"> = ["ios"], firstSeenAt = "2026-11-01T12:00:00Z") => ({
  platforms,
  firstSeenAt: new Date(firstSeenAt),
  lastSeenAt: new Date(lastSeenAt),
  pushEnabled: true,
  appVersion: "1.2.0",
});
const person = (name: string, extra: Partial<AppUserRow> = {}): AppUserRow => ({
  userId: name,
  name,
  email: `${name.toLowerCase()}@example.com`,
  rNumber: null,
  posts: [],
  faculty: "firw",
  app: null,
  study: null,
  ...extra,
});

const rows: AppUserRow[] = [
  person("Bram", { app: app("2026-11-25T12:00:00Z", ["ios", "android"]), posts: ["IT"], study: { seconds: 3 * 60 * 60 } }),
  person("Anna"),
  person("Cas", { app: app("2026-09-01T12:00:00Z", ["android"], "2026-08-15T12:00:00Z"), study: { seconds: 0 }, faculty: "onbekend" }),
  person("Dirk", { posts: ["Cultuur"] }),
];

describe("appUserTotals", () => {
  it("telt wie de app heeft, per platform en wie ze een maand niet opende", () => {
    expect(appUserTotals(rows, now)).toEqual({ total: 4, withApp: 2, ios: 1, android: 2, dormant: 1, outsidePraesidium: 1, facultyUnknown: 1 });
  });
});

describe("filterAppUsers", () => {
  it("zet wie de app niet heeft bovenaan, en sorteert daarbinnen op naam", () => {
    expect(filterAppUsers(rows, "alle", "").map((row) => row.name)).toEqual(["Anna", "Dirk", "Bram", "Cas"]);
  });

  it("filtert op met en zonder de app", () => {
    expect(filterAppUsers(rows, "met", "").map((row) => row.name)).toEqual(["Bram", "Cas"]);
    expect(filterAppUsers(rows, "zonder", "").map((row) => row.name)).toEqual(["Anna", "Dirk"]);
  });

  it("zet met `nieuw` wie de app het laatst kreeg bovenaan, en wie ze niet heeft onderaan", () => {
    expect(filterAppUsers(rows, "alle", "", "nieuw").map((row) => row.name)).toEqual(["Bram", "Cas", "Anna", "Dirk"]);
  });

  it("zoekt in naam, e-mail en post", () => {
    expect(filterAppUsers(rows, "alle", "cultuur").map((row) => row.name)).toEqual(["Dirk"]);
    expect(filterAppUsers(rows, "alle", "CAS@").map((row) => row.name)).toEqual(["Cas"]);
  });
});

describe("formatStudySeconds", () => {
  it("toont seconden zoals de app: minuten, hele uren en uren plus minuten", () => {
    expect(formatStudySeconds(0, true)).toBe("0 min");
    expect(formatStudySeconds(45 * 60, true)).toBe("45 min");
    expect(formatStudySeconds(90 * 60, true)).toBe("1u 30");
    expect(formatStudySeconds(2 * 60 * 60, true)).toBe("2u");
    expect(formatStudySeconds(2 * 60 * 60 + 5 * 60, true)).toBe("2u 05");
    expect(formatStudySeconds(100 * 60 * 60, true)).toBe("100u");
  });

  it("heet het uur `h` in het Engels", () => {
    expect(formatStudySeconds(2 * 60 * 60 + 5 * 60, false)).toBe("2h 05");
    expect(formatStudySeconds(45 * 60, false)).toBe("45 min");
  });
});

describe("facultyOf", () => {
  it("houdt nooit gecontroleerd apart van een andere faculteit", () => {
    expect(facultyOf({ firwStudent: true, firwStudentChangedAt: null })).toBe("firw");
    expect(facultyOf({ firwStudent: false, firwStudentChangedAt: now })).toBe("elders");
    expect(facultyOf({ firwStudent: false, firwStudentChangedAt: null })).toBe("onbekend");
  });
});

describe("parsers", () => {
  it("valt terug op het praesidium en op iedereen", () => {
    expect(parsePopulation(undefined)).toBe("praesidium");
    expect(parsePopulation("leden")).toBe("leden");
    expect(parsePopulation("x")).toBe("praesidium");
    expect(parsePopulation("buiten")).toBe("buiten");
    expect(parsePopulation("andere-faculteit")).toBe("andere-faculteit");
    expect(parseSort(undefined, "andere-faculteit")).toBe("nieuw");
    expect(parseSort(undefined, "alle")).toBe("nieuw");
    expect(parseSort(undefined, "praesidium")).toBe("naam");
    expect(parseSort("nieuw", "praesidium")).toBe("nieuw");
    expect(parseStatus("zonder")).toBe("zonder");
    expect(parseStatus("x")).toBe("alle");
  });
});
