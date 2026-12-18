import { describe, expect, it, vi } from "vitest";

/**
 * Intake #38 (18 december 2026): een app met de duur van voor die dag toonde de
 * Universiteitshal op 6u, en de timer liep 8u. De timer volgt nu wat de app toonde.
 */

vi.mock("@vtk/db", () => ({ prisma: {} }));

import { STUDY_BUILDINGS_BEFORE_2026_12_18, studyBuildingMinutes } from "@/lib/app-api/contract";
import { studyStartMinutes } from "@/lib/app-api/study";

const now = studyBuildingMinutes("hal");
const before = STUDY_BUILDINGS_BEFORE_2026_12_18.hal;

describe("studyStartMinutes", () => {
  it("geeft een oudere app, die geen duur meestuurt, de duur die ze toont", () => {
    expect(before).toBe(360);
    expect(studyStartMinutes("hal", undefined, true)).toBe(before);
  });

  it("geeft een nieuw gebouw dat een oudere app niet kent de duur van nu", () => {
    expect(studyStartMinutes("waaiberg", undefined, true)).toBe(studyBuildingMinutes("waaiberg"));
  });

  it("geeft Burgieclan, zonder app-kop, de duur van nu", () => {
    expect(studyStartMinutes("hal", undefined, false)).toBe(now);
  });

  it("volgt een nieuwere app, maar enkel met een duur die het gebouw had", () => {
    expect(studyStartMinutes("hal", now ?? 0, true)).toBe(now);
    expect(studyStartMinutes("hal", before, true)).toBe(before);
    expect(studyStartMinutes("hal", 1, true)).toBe(now);
  });
});
