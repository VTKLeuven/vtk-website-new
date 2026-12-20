import "server-only";

import type { AppBusAddress } from "@/lib/app-api/contract";

/**
 * Een adres zoeken, voor de bus bij "Naar huis": je kot, of thuis. De bron is de
 * geolocatiedienst van de Vlaamse overheid (Geopunt, `geo.api.vlaanderen.be`), op
 * de adressenregisters van Vlaanderen en Brussel. Open, zonder sleutel. Wallonië
 * staat er niet in, maar daar rijdt De Lijn ook niet.
 *
 * Eerst `Suggestion`, die ook een half getikt adres aanvult ("naamsestr 80"),
 * dan per voorstel `Location` voor de coördinaten. Alles een week in de cache:
 * een adres verhuist niet.
 */

const ORIGIN = process.env.GEOPUNT_ORIGIN || "https://geo.api.vlaanderen.be";
const WEEK = 7 * 24 * 3600;

async function geo<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${ORIGIN}${path}`, {
      headers: { Accept: "application/json" },
      next: { revalidate: WEEK, tags: ["geopunt"] },
      signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

type RawLocation = { FormattedAddress?: string; Location?: { Lat_WGS84?: number; Lon_WGS84?: number } };

function toAddress(raw: RawLocation | undefined): AppBusAddress | null {
  const lat = raw?.Location?.Lat_WGS84;
  const lon = raw?.Location?.Lon_WGS84;
  if (!raw?.FormattedAddress || typeof lat !== "number" || typeof lon !== "number") return null;
  return { name: raw.FormattedAddress, lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 };
}

async function locate(q: string, count: number): Promise<AppBusAddress[]> {
  const body = await geo<{ LocationResult?: RawLocation[] }>(
    `/geolocation/v4/Location?q=${encodeURIComponent(q)}&c=${count}`,
  );
  return (body?.LocationResult ?? []).map(toAddress).filter((item): item is AppBusAddress => item !== null);
}

export async function searchAddresses(query: string): Promise<AppBusAddress[]> {
  const q = query.trim().replace(/\s+/g, " ").slice(0, 80);
  if (q.length < 3) return [];
  const suggestions = await geo<{ SuggestionResult?: string[] }>(
    `/geolocation/v4/Suggestion?q=${encodeURIComponent(q)}&c=6`,
  );
  const names = suggestions?.SuggestionResult ?? [];
  if (names.length === 0) return locate(q, 5);
  const found = await Promise.all(names.map((name) => locate(name, 1)));
  const seen = new Set<string>();
  return found
    .map((list) => list[0])
    .filter((item): item is AppBusAddress => Boolean(item) && !seen.has(item.name) && Boolean(seen.add(item.name)));
}
