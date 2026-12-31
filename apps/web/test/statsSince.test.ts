import { describe, expect, it } from "vitest";
import { BLOKKEN_STATS_SINCE, THEOKOT_STATS_SINCE, statsFrom } from "@/lib/statsSince";
import { brusselsDay } from "@/lib/app-usage-series";
import { workingYearStart } from "@/lib/workingYear";

describe("statsFrom", () => {
  it("begint op middernacht in Brussel", () => {
    expect(brusselsDay(BLOKKEN_STATS_SINCE)).toBe("2026-12-13");
    expect(brusselsDay(new Date(BLOKKEN_STATS_SINCE.getTime() - 1))).toBe("2026-12-12");
    expect(brusselsDay(THEOKOT_STATS_SINCE)).toBe("2026-09-20");
    expect(brusselsDay(new Date(THEOKOT_STATS_SINCE.getTime() - 1))).toBe("2026-09-19");
  });

  it("laat de testen weg uit 26-27 en uit alles", () => {
    expect(statsFrom(workingYearStart(2026), THEOKOT_STATS_SINCE)).toEqual(THEOKOT_STATS_SINCE);
    expect(statsFrom(null, THEOKOT_STATS_SINCE)).toEqual(THEOKOT_STATS_SINCE);
    expect(statsFrom(null, BLOKKEN_STATS_SINCE)).toEqual(BLOKKEN_STATS_SINCE);
  });

  it("verandert niets aan een later werkingsjaar of een periode erna", () => {
    expect(statsFrom(workingYearStart(2027), THEOKOT_STATS_SINCE)).toEqual(workingYearStart(2027));
    const later = new Date("2027-01-15T12:00:00Z");
    expect(statsFrom(later, BLOKKEN_STATS_SINCE)).toEqual(later);
  });
});
