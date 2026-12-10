import { corsPreflight } from "@/lib/cors";
import { addressStops, busRides, isStopKey, stationStops, WALK_LIMIT, type BusSide } from "@/lib/delijn";
import { APP_ERROR } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Side = BusSide & { station: boolean };

const POINT = /^(station|adres):(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/;

/**
 * Een kant van de rit:
 * - `adres:50.87489,4.69998`: elke halte binnen `stappen` minuten wandelen
 *   (standaard 10, hoogstens `WALK_LIMIT`), met de wandeltijd erbij;
 * - `station:50.88124,4.71570`: de haltes aan een treinstation;
 * - de sleutels van haltes (`3_303227,3_303228`).
 * Enkel in België.
 */
async function sideOf(value: string | null, maxWalk: number): Promise<Side | null> {
  if (!value) return null;
  const point = POINT.exec(value);
  if (point) {
    const lat = Number(point[2]);
    const lon = Number(point[3]);
    if (lat < 49.4 || lat > 51.6 || lon < 2.4 || lon > 6.5) return null;
    if (point[1] === "station") return { keys: await stationStops(lat, lon), station: true };
    const walk = await addressStops(lat, lon, maxWalk);
    return { keys: [...walk.keys()], walk, station: false };
  }
  const keys = value.split(",").map((key) => key.trim());
  if (keys.length === 0 || keys.length > 8 || !keys.every(isStopKey)) return null;
  return { keys, station: false };
}

/**
 * De bussen van `van` naar `naar` op `datum` (standaard vandaag), vanaf vijf
 * minuten geleden: de bus naar of van het station bij "Naar huis". Eén kant is
 * een station, of (sinds december 2026, voor "van hier naar je kot" in de app) zijn
 * het twee adressen; twee stations niet. Zonder login; zie `lib/delijn`.
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const steps = Number(params.get("stappen") ?? 10);
    const maxWalk = Number.isFinite(steps) ? Math.min(Math.max(steps, 1), WALK_LIMIT) : 10;
    const [from, to] = await Promise.all([sideOf(params.get("van"), maxWalk), sideOf(params.get("naar"), maxWalk)]);
    if (!from || !to || (from.station && to.station)) {
      return appError(request, APP_ERROR.invalidRequest, 400, { message: "Geef een adres of halte en een station." });
    }
    if (from.station || to.station) {
      // Een halte aan het station telt niet als halte bij het adres: van perron naar perron is geen rit.
      const station = new Set((from.station ? from : to).keys);
      const own = from.station ? to : from;
      own.keys = own.keys.filter((key) => !station.has(key));
    } else {
      // Twee adressen: een halte die bij allebei ligt, is geen rit. Daar stap je.
      const near = new Set(from.keys);
      to.keys = to.keys.filter((key) => !near.has(key));
    }
    if (from.keys.length === 0 || to.keys.length === 0) return appJson(request, { rides: [], unavailable: false });
    const datum = params.get("datum") ?? undefined;
    return appJson(request, await busRides(from, to, datum));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
