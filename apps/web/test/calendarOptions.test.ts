import { describe, expect, it } from "vitest";

import { distanceFromNow, sortByNearness } from "@/lib/ticketing/calendarOptions";

const now = new Date("2026-12-02T18:00:00Z");
const event = (id: string, start: string, end: string) => ({
  id,
  titleNl: id,
  titleEn: null,
  start: new Date(start),
  end: new Date(end),
});

describe("sortByNearness", () => {
  it("zet wat nu loopt eerst, dan wat het dichtst bij ligt, in beide richtingen", () => {
    const sorted = sortByNearness(
      [
        event("galabal", "2027-03-01T19:00:00Z", "2027-03-02T03:00:00Z"),
        event("cantus-vorig-jaar", "2025-12-10T19:00:00Z", "2025-12-11T01:00:00Z"),
        event("kerstcantus", "2026-12-10T19:00:00Z", "2026-12-11T00:30:00Z"),
        event("td-gisteren", "2026-12-01T21:00:00Z", "2026-12-02T03:00:00Z"),
        event("beurs-nu", "2026-12-02T09:00:00Z", "2026-12-02T20:00:00Z"),
      ],
      now,
    );
    expect(sorted.map((e) => e.id)).toEqual([
      "beurs-nu",
      "td-gisteren",
      "kerstcantus",
      "galabal",
      "cantus-vorig-jaar",
    ]);
  });

  it("geeft bij een gelijke afstand voorrang aan wat nog moet komen", () => {
    const sorted = sortByNearness(
      [
        event("voorbij", "2026-12-01T10:00:00Z", "2026-12-01T18:00:00Z"),
        event("komend", "2026-12-03T18:00:00Z", "2026-12-03T22:00:00Z"),
      ],
      now,
    );
    expect(sorted.map((e) => e.id)).toEqual(["komend", "voorbij"]);
  });

  it("rekent een lopend event als afstand nul", () => {
    expect(distanceFromNow(event("x", "2026-12-02T17:00:00Z", "2026-12-02T19:00:00Z"), now)).toBe(0);
  });
});
