import { describe, expect, it } from "vitest";
import { findVenue, normalizeVenueName, resolveEventAddress } from "@/lib/ticketing/venueMatch";

const waaiberg = {
  name: "De Waaiberg",
  aliases: ["Waaiberg zaal"],
  address: "Tervuursevest 60, 3000 Leuven",
  latitude: 50.873,
  longitude: 4.708,
};
const alma = { name: "Alma 3", aliases: [], address: "Alma 3, Leuven", latitude: 50.86, longitude: 4.68 };
const venues = [waaiberg, alma];

describe("normalizeVenueName", () => {
  it("negeert hoofdletters, accenten, een lidwoord, spaties en leestekens", () => {
    expect(normalizeVenueName("De Waaiberg")).toBe("waaiberg");
    expect(normalizeVenueName("  waaiberg! ")).toBe("waaiberg");
    expect(normalizeVenueName("Alma 3")).toBe(normalizeVenueName("alma3"));
    expect(normalizeVenueName("Café Élixir")).toBe("cafeelixir");
  });
});

describe("findVenue", () => {
  it("herkent de naam en de andere namen", () => {
    expect(findVenue("waaiberg", venues)).toBe(waaiberg);
    expect(findVenue("Waaiberg Zaal", venues)).toBe(waaiberg);
    expect(findVenue("ALMA 3", venues)).toBe(alma);
  });

  it("herkent de namen zoals ze op vtk.be echt ingetypt worden", () => {
    const elixir = { name: "Elixir", aliases: [], address: "Leuven", latitude: 50.87, longitude: 4.7 };
    const all = [...venues, elixir];
    expect(findVenue("'t Elixir", all)).toBe(elixir);
    expect(findVenue("’t ElixIr", all)).toBe(elixir);
    expect(findVenue("Waaiberg, Tervuursevest 60, 3000 Leuven", all)).toBe(waaiberg);
    expect(findVenue("Tervuursevest 60, 3000 Leuven (Waaiberg)", all)).toBe(waaiberg);
    expect(findVenue("De Waaiberg, Tervuursevest 60, 3000 Leuven", all)).toBe(waaiberg);
    expect(findVenue("Alma 3 - eerste verdiep", all)).toBe(alma);
  });

  it("herkent geen andere plek of een naam waarin de locatie enkel voorkomt", () => {
    expect(findVenue("Alma 2", venues)).toBeNull();
    expect(findVenue("Waaiberg en daarna Doc's", venues)).toBeNull();
    expect(findVenue("", venues)).toBeNull();
    expect(findVenue(null, venues)).toBeNull();
  });
});

describe("resolveEventAddress", () => {
  it("geeft een event zonder eigen adres dat van de vaste locatie", () => {
    expect(
      resolveEventAddress(
        { location: "Waaiberg", locationAddress: null, locationLatitude: null, locationLongitude: null },
        venues
      )
    ).toEqual({ address: waaiberg.address, latitude: waaiberg.latitude, longitude: waaiberg.longitude, venueName: "De Waaiberg" });
  });

  it("laat een eigen adres voorgaan, ook zonder coördinaten", () => {
    expect(
      resolveEventAddress(
        { location: "De Waaiberg", locationAddress: "Ergens anders 1", locationLatitude: null, locationLongitude: null },
        venues
      )
    ).toEqual({ address: "Ergens anders 1", latitude: null, longitude: null, venueName: null });
  });

  it("geeft niets voor een onbekende locatie", () => {
    expect(
      resolveEventAddress({ location: "Doc's Bar", locationAddress: "", locationLatitude: null, locationLongitude: null }, venues)
    ).toEqual({ address: null, latitude: null, longitude: null, venueName: null });
  });
});
