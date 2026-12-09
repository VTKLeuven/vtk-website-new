import { corsPreflight } from "@/lib/cors";
import { busRides, isStopKey, stationStops } from "@/lib/delijn";
import { APP_ERROR } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Side = { keys: string[]; station: boolean };

/**
 * Een kant van de rit: de sleutels van een halte (`3_303227,3_303228`), of een
 * treinstation als `station:50.88124,4.71570`, waarvan de server de haltes zelf
 * zoekt. Enkel in België.
 */
async function sideOf(value: string | null): Promise<Side | null> {
  if (!value) return null;
  const station = /^station:(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(value);
  if (station) {
    const lat = Number(station[1]);
    const lon = Number(station[2]);
    if (lat < 49.4 || lat > 51.6 || lon < 2.4 || lon > 6.5) return null;
    return { keys: await stationStops(lat, lon), station: true };
  }
  const keys = value.split(",").map((key) => key.trim());
  if (keys.length === 0 || keys.length > 8 || !keys.every(isStopKey)) return null;
  return { keys, station: false };
}

/**
 * De bussen van `van` naar `naar` op `datum` (standaard vandaag), vanaf vijf
 * minuten geleden: de bus naar of van het station bij "Naar huis". Zonder login;
 * zie `lib/delijn`.
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const [from, to] = await Promise.all([sideOf(params.get("van")), sideOf(params.get("naar"))]);
    if (!from || !to || (from.station && to.station)) {
      return appError(request, APP_ERROR.invalidRequest, 400, { message: "Geef een halte en een station." });
    }
    if (from.keys.length === 0 || to.keys.length === 0) return appJson(request, { rides: [], unavailable: false });
    const datum = params.get("datum") ?? undefined;
    return appJson(request, await busRides(from.keys, to.keys, from.station ? "to" : "from", datum));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
