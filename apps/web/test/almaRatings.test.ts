import { describe, expect, it, vi } from "vitest";

vi.mock("@vtk/db", () => ({ prisma: {} }));

import { almaDishKey, almaRateable, almaRatingOpen } from "@/lib/alma/ratings";

/**
 * De regels rond een score voor een Alma-gerecht (`lib/alma/ratings.ts`). De
 * sleutel moet dezelfde blijven als die van de favorieten in de app
 * (`dishKey` in `vtk-app/src/almaFavorites.ts`).
 */
describe("almaDishKey", () => {
  it("negeert de maat en de hoofdletters", () => {
    expect(almaDishKey("Romige tomatensoep (G)")).toBe("romige tomatensoep");
    expect(almaDishKey("Romige Tomatensoep (K)")).toBe("romige tomatensoep");
  });

  it("houdt de vegan versie apart", () => {
    expect(almaDishKey("Spaghetti bolognaise.")).toBe("spaghetti bolognaise .");
    expect(almaDishKey("Spaghetti bolognaise")).toBe("spaghetti bolognaise");
  });
});

describe("almaRateable", () => {
  const priced = { prices: { kuleuven: 615, student: null, other: null } };
  const free = { prices: { kuleuven: 0, student: null, other: null } };

  it("enkel wat wisselt, in beide talen", () => {
    expect(almaRateable("Warm buffet", priced)).toBe(true);
    expect(almaRateable("Soep", priced)).toBe(true);
    expect(almaRateable("Soup", priced)).toBe(true);
    expect(almaRateable("Broodjes", priced)).toBe(false);
    expect(almaRateable("Drank", priced)).toBe(false);
  });

  it("geen gratis extra", () => {
    expect(almaRateable("Warm buffet", free)).toBe(false);
  });
});

describe("almaRatingOpen", () => {
  // Donderdag 10 december 2026, 13:00 in Brussel.
  const now = new Date("2026-12-10T12:00:00Z");

  it("vanaf de dag zelf tot zes dagen erna", () => {
    expect(almaRatingOpen("2026-12-10", now)).toBe(true);
    expect(almaRatingOpen("2026-12-04", now)).toBe(true);
    expect(almaRatingOpen("2026-12-03", now)).toBe(false);
  });

  it("niet voor een menu dat nog moet komen", () => {
    expect(almaRatingOpen("2026-12-11", now)).toBe(false);
  });

  it("niet voor iets dat geen datum is", () => {
    expect(almaRatingOpen("gisteren", now)).toBe(false);
  });
});
