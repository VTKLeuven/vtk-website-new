import { describe, expect, it, vi } from "vitest";

/**
 * VTK-dagen op het eiland. Wat hier vastligt: een evenement staat er vanaf middernacht in
 * Brussel op zijn eerste dag tot zijn einde, een onbekende of lege scène telt niet mee, en
 * de titel volgt de taal.
 */

vi.mock("@vtk/db", () => ({ prisma: {} }));

import { brusselsMidnight, pickFestivity, type FestivityRow } from "@/lib/app-api/studyFestivity";

// December: Brussel is UTC+1.
const at = (day: number, hhmm: string) => new Date(`2026-12-${String(day).padStart(2, "0")}T${hhmm}:00+01:00`);

const galabal: FestivityRow = {
  id: "gala",
  slug: "galabal-der-ingenieurs-2026",
  titleNl: "Galabal der Ingenieurs",
  titleEn: "Engineers' Gala",
  start: at(10, "20:00"),
  end: at(11, "04:00"),
  islandScene: "galabal",
};

describe("brusselsMidnight", () => {
  it("geeft middernacht in Brussel, ook net na middernacht UTC", () => {
    expect(brusselsMidnight(at(10, "00:30")).toISOString()).toBe("2026-12-09T23:00:00.000Z");
  });
});

describe("pickFestivity", () => {
  it("staat er vanaf middernacht op de eerste dag", () => {
    expect(pickFestivity([galabal], at(9, "23:59"), "nl")).toBeNull();
    expect(pickFestivity([galabal], at(10, "00:00"), "nl")?.scene).toBe("galabal");
    expect(pickFestivity([galabal], at(10, "14:00"), "nl")).toMatchObject({
      eventId: "gala",
      from: "2026-12-09T23:00:00.000Z",
      until: "2026-12-11T03:00:00.000Z",
    });
  });

  it("verdwijnt op het einde, ook in de nacht erna", () => {
    expect(pickFestivity([galabal], at(11, "03:59"), "nl")?.scene).toBe("galabal");
    expect(pickFestivity([galabal], at(11, "04:00"), "nl")).toBeNull();
  });

  it("slaat een scène over die de app niet kent, en een lege", () => {
    expect(pickFestivity([{ ...galabal, islandScene: "kermis" }], at(10, "21:00"), "nl")).toBeNull();
    expect(pickFestivity([{ ...galabal, islandScene: null }], at(10, "21:00"), "nl")).toBeNull();
  });

  it("neemt het evenement dat het eerst begon", () => {
    const loop: FestivityRow = { ...galabal, id: "loop", islandScene: "urenloop", start: at(9, "20:00"), end: at(10, "20:00") };
    expect(pickFestivity([galabal, loop], at(10, "12:00"), "nl")?.eventId).toBe("loop");
  });

  it("geeft de Engelse titel, of de Nederlandse als die er niet is", () => {
    expect(pickFestivity([galabal], at(10, "21:00"), "en")?.title).toBe("Engineers' Gala");
    expect(pickFestivity([{ ...galabal, titleEn: null }], at(10, "21:00"), "en")?.title).toBe("Galabal der Ingenieurs");
  });
});
