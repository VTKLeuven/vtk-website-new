import { describe, expect, it, vi } from "vitest";

/** Almadle: de ranglijst zet de snelste eerst, en wie geen tijd heeft achteraan. */

vi.mock("server-only", () => ({}));
vi.mock("@vtk/db", () => ({ prisma: {} }));
vi.mock("@/lib/app-api/studyGroups", () => ({ praesidiumGroupMembers: async () => [] }));

import { rankAlmadle } from "@/lib/spel/almadle";

const row = (name: string, score: number, seconds: number | null) => ({ friendId: name, name, me: false, score, seconds });

describe("rankAlmadle", () => {
  it("snelst eerst, dan minder beurten, zonder tijd achteraan", () => {
    const ranked = rankAlmadle([row("An", 2, 90), row("Bo", 4, null), row("Cas", 5, 30), row("Dee", 1, 90)]);
    expect(ranked.map((entry) => entry.name)).toEqual(["Cas", "Dee", "An", "Bo"]);
  });
});
