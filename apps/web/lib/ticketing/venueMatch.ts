/**
 * Vaste locaties herkennen aan de naam die een event draagt. Bewust zonder
 * "server-only": het eventformulier toont met dezelfde regel welk adres een
 * event krijgt. De lijst zelf staat in `venues.ts`.
 */
export type VenueLike = {
  name: string;
  aliases: string[];
  address: string;
  latitude: number;
  longitude: number;
};

/**
 * "De Waaiberg", "waaiberg" en "Waaiberg!" zijn dezelfde plek, "'t Elixir" en
 * "Elixir" ook, en "Alma 3" en "alma3": hoofdletters, accenten, een lidwoord
 * vooraan, spaties en leestekens tellen niet mee.
 */
export function normalizeVenueName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/^(?:de|het|the|['\u2019]t)\s+/, "")
    .replace(/[^a-z0-9]+/g, "");
}

/**
 * De stukken van een locatie zoals mensen ze intypen: "Waaiberg, Tervuursevest
 * 60, 3000 Leuven", "Tervuursevest 60, 3000 Leuven (Waaiberg)" of "Alma 3 -
 * eerste verdiep". Een streepje telt enkel met spaties errond, anders valt
 * "Sint-Pieters" in twee.
 */
function locationParts(location: string): string[] {
  return [location, ...location.split(/[,()|:/]|\s[-\u2013\u2014]\s/)];
}

/**
 * De vaste locatie die een event bedoelt: de hele naam, of één stuk ervan
 * tussen komma's, haakjes of een streepje, is precies de naam (of een andere
 * naam) van een vaste locatie. Meer raden we niet: "Alma 2" is geen "Alma 3",
 * en "Waaiberg en daarna Doc's" herkennen we niet.
 */
export function findVenue<T extends Pick<VenueLike, "name" | "aliases">>(
  location: string | null | undefined,
  venues: readonly T[]
): T | null {
  if (!location) return null;
  const wanted = new Set(locationParts(location).map(normalizeVenueName).filter(Boolean));
  if (wanted.size === 0) return null;
  return venues.find((venue) => [venue.name, ...venue.aliases].some((name) => wanted.has(normalizeVenueName(name)))) ?? null;
}

export type ResolvedEventAddress = {
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  /** De vaste locatie waar het adres vandaan komt; null bij een eigen adres. */
  venueName: string | null;
};

/**
 * Het adres van een event: een eigen adres gaat altijd voor, ook zonder
 * coördinaten (dan wist de beheerder iets dat de lijst niet weet). Anders het
 * adres van de vaste locatie met dezelfde naam. Opgezocht wanneer het nodig is
 * en niet bij het event bewaard, zodat een gecorrigeerd adres meteen voor elk
 * event geldt en ook oudere events het krijgen.
 */
export function resolveEventAddress(
  event: {
    location: string | null;
    locationAddress: string | null;
    locationLatitude: number | null;
    locationLongitude: number | null;
  },
  venues: readonly VenueLike[]
): ResolvedEventAddress {
  if (event.locationAddress?.trim()) {
    return {
      address: event.locationAddress,
      latitude: event.locationLatitude,
      longitude: event.locationLongitude,
      venueName: null,
    };
  }
  const venue = findVenue(event.location, venues);
  if (!venue) return { address: null, latitude: null, longitude: null, venueName: null };
  return { address: venue.address, latitude: venue.latitude, longitude: venue.longitude, venueName: venue.name };
}
