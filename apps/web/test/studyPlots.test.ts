import { describe, expect, it, vi } from "vitest";

vi.mock("@vtk/db", () => ({ prisma: {} }));

import { inPlace } from "@/lib/app-api/studyPlots";

const at = (hour: number) => new Date(Date.UTC(2026, 11, 14, hour));

describe("de volgorde van de gebouwen op je eiland", () => {
  it("is die waarin je ze bouwde, tot je er twee van plaats wisselt", () => {
    const a = { id: "a", startedAt: at(8), placeAt: null };
    const b = { id: "b", startedAt: at(10), placeAt: null };
    const c = { id: "c", startedAt: at(12), placeAt: null };
    expect(inPlace([a, b, c]).map((row) => row.id)).toEqual(["a", "b", "c"]);
    // a en c geruild: elk op het moment van de ander.
    expect(inPlace([{ ...a, placeAt: at(12) }, b, { ...c, placeAt: at(8) }]).map((row) => row.id)).toEqual(["c", "b", "a"]);
  });
});
