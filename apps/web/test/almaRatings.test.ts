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

  it("alles met een prijs, ook zonder foto, in beide talen", () => {
    expect(almaRateable("Warm buffet", priced)).toBe(true);
    expect(almaRateable("Soep", priced)).toBe(true);
    expect(almaRateable("Soup", priced)).toBe(true);
    expect(almaRateable("Broodjes", priced)).toBe(true);
    expect(almaRateable("Sandwiches", priced)).toBe(true);
    expect(almaRateable("Diverse snacks", priced)).toBe(true);
    expect(almaRateable("Dessert", priced)).toBe(true);
  });

  it("geen drank en niets uit Diversen", () => {
    expect(almaRateable("Drank", priced)).toBe(false);
    expect(almaRateable("Drinks", priced)).toBe(false);
    expect(almaRateable("Diversen", priced)).toBe(false);
  });

  it("geen gratis extra", () => {
    expect(almaRateable("Warm buffet", free)).toBe(false);
  });
});

describe("almaRatingOpen", () => {
  it("elke dag, ook vroeger en later", () => {
    expect(almaRatingOpen("2026-12-10")).toBe(true);
    expect(almaRatingOpen("2026-11-03")).toBe(true);
    expect(almaRatingOpen("2027-01-11")).toBe(true);
  });

  it("niet voor iets dat geen datum is", () => {
    expect(almaRatingOpen("gisteren")).toBe(false);
  });
});
