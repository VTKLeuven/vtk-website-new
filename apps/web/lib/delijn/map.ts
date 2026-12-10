import "server-only";

import type {
  AppBusDeparture,
  AppBusDepartures,
  AppBusLineColor,
  AppBusRideDetail,
  AppBusStop,
  AppBusStops,
  AppPoint,
  AppWalkRoute,
} from "@/lib/app-api/contract";
import {
  busAvailable,
  DAY,
  dl,
  FOOT,
  KERN,
  lineColors,
  nearby,
  rideRef,
  stopNames,
  streetWalks,
  WALK_SLACK,
  wallClock,
  type RawLine,
  type RawLineDirection,
  type RawPassage,
  type RawRide,
} from "./index";

/**
 * De bus op de kaart in de app (10 december 2026): een rit met al haar haltes en de weg
 * die de bus rijdt, de wandeling naar een halte, de haltes in de buurt en wat er aan een
 * halte vertrekt. Zo hoeft wie de bus neemt de app van De Lijn niet meer open te doen.
 *
 * De haltes en tijden komen van De Lijn (zie `index.ts`). Hun Kern Open Data geeft geen
 * vorm van een rit, hun GTFS wel: de weg van de bus komt per stuk tussen twee haltes uit
 * `shapes.json` (`scripts/delijn-shapes.py`), en anders langs de straat zonder omwegen
 * (`busPath`).
 * De wandeling komt van OSRM voor voetgangers (routing.openstreetmap.de, van FOSSGIS).
 * Alles een week in de cache, behalve de tijden: een rit zes uur, realtime dertig seconden.
 */

const HEADERS = { "User-Agent": "vtk.be (VTK Leuven)", Accept: "application/json" };

const REF = /^(\d{4}-\d{2}-\d{2})~(\d{1,2})~(\d{1,6})~(HEEN|TERUG)~(\d{1,8})~(\d{1,7})~(\d{0,7})$/;

export function isRideRef(value: string): boolean {
  return REF.test(value);
}

type Live = { at: Date | null; realtime: boolean; cancelled: boolean };

function liveOf(passage: RawPassage): Live {
  const statuses = passage.predictionStatussen ?? [];
  return {
    at: wallClock(passage["real-timeTijdstip"] ?? passage.doorkomstTijdstip),
    realtime: statuses.includes("REALTIME"),
    cancelled: passage.status === "CANCELLED" || statuses.includes("GESCHRAPT"),
  };
}

/** Een lijn van punten langs de straat, of `null` als de router niet antwoordt. */
async function osrmPath(origin: string, profile: string, points: AppPoint[]): Promise<{ path: AppPoint[]; meters: number; seconds: number } | null> {
  if (points.length < 2) return null;
  const coords = points.map((point) => `${point.lon.toFixed(5)},${point.lat.toFixed(5)}`).join(";");
  try {
    const response = await fetch(`${origin}/route/v1/${profile}/${coords}?overview=full&geometries=geojson`, {
      headers: HEADERS,
      next: { revalidate: 7 * DAY, tags: ["osrm"] },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      code?: string;
      routes?: { distance?: number; duration?: number; geometry?: { coordinates?: [number, number][] } }[];
    };
    const route = body.code === "Ok" ? body.routes?.[0] : undefined;
    const line = route?.geometry?.coordinates;
    if (!route || !line || line.length < 2) return null;
    // Hoogstens zo'n vierhonderd punten: genoeg voor een stad, licht voor de telefoon.
    const step = Math.max(1, Math.ceil(line.length / 400));
    const path = line
      .filter((_, index) => index % step === 0 || index === line.length - 1)
      .map(([lon, lat]) => ({ lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 }));
    return { path, meters: Math.round(route.distance ?? 0), seconds: route.duration ?? 0 };
  } catch {
    return null;
  }
}

const CAR = process.env.CAR_ROUTER_ORIGIN || "https://routing.openstreetmap.de/routed-car";

/** Afstand in meter in vogelvlucht. */
function meters(a: AppPoint, b: AppPoint): number {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

/**
 * Een stuk langs de straat telt enkel als het hoogstens zoveel langer is dan de rechte
 * lijn: anders rijdt een auto om waar de bus niet moet (een busstrook, het centrum).
 */
const DETOUR = 1.4;
const DETOUR_SLACK = 120;

type Leg = { distance?: number; steps?: { geometry?: { coordinates?: [number, number][] } }[] };

/** De stukken van een route langs alle haltes, per profiel; `null` zonder antwoord. */
async function routeLegs(origin: string, profile: string, stops: AppPoint[]): Promise<Leg[] | null> {
  const coords = stops.map((point) => `${point.lon.toFixed(5)},${point.lat.toFixed(5)}`).join(";");
  try {
    const response = await fetch(`${origin}/route/v1/${profile}/${coords}?overview=false&steps=true&geometries=geojson&continue_straight=true`, {
      headers: HEADERS,
      next: { revalidate: 7 * DAY, tags: ["osrm"] },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { code?: string; routes?: { legs?: Leg[] }[] };
    const legs = body.code === "Ok" ? body.routes?.[0]?.legs : undefined;
    return legs && legs.length === stops.length - 1 ? legs : null;
  } catch {
    return null;
  }
}

/** Een gecodeerde polyline (precisie 5, zoals van Google) als punten. */
export function decodePolyline(text: string): AppPoint[] {
  const points: AppPoint[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = text.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < text.length);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < text.length) {
    lat += next();
    lon += next();
    points.push({ lat: lat / 1e5, lon: lon / 1e5 });
  }
  return points;
}

let shapes: Promise<Record<string, string>> | null = null;
/**
 * De weg van de bus tussen twee opeenvolgende haltes, uit de GTFS van De Lijn
 * (`shapes.json`, gemaakt door `scripts/delijn-shapes.py`): `"<halte>-<halte>"`. Pas
 * geladen bij de eerste rit op de kaart; het bestand is zo'n anderhalve MB.
 */
function busShapes(): Promise<Record<string, string>> {
  shapes ??= import("./shapes.json").then((module) => module.default as Record<string, string>);
  return shapes;
}

/**
 * De weg van de bus langs de haltes, zoals op de kaart van De Lijn. Per stuk tussen twee
 * haltes de vorm uit hun GTFS (`busShapes`), de echte weg van de bus, ook over busstroken
 * en door het centrum. Staat een stuk daar niet in (een nieuwe halte, een omleiding), dan
 * de weg langs de straat (OSRM voor de auto, anders voor voetgangers), maar enkel waar die
 * niet veel langer is dan de rechte lijn: een autoroute langs alle haltes gaf in Leuven
 * lussen die geen bus rijdt. Anders een rechte lijn.
 */
async function busPath(stops: { number: string; at: AppPoint }[]): Promise<AppPoint[]> {
  const points = stops.map((stop) => stop.at);
  if (stops.length < 2) return points;
  const known = await busShapes().catch(() => ({}) as Record<string, string>);
  const fromShapes: (AppPoint[] | null)[] = stops.slice(1).map((to, index) => {
    const text = known[`${stops[index].number}-${to.number}`];
    return text ? decodePolyline(text) : null;
  });
  // Eerst de weg voor de auto; waar die omrijdt (eenrichtingsverkeer, een busstrook, het
  // centrum), die voor voetgangers: dezelfde straten, zonder rijrichting en met de
  // voetgangerszones waar de bus wel door mag. Pas dan een rechte lijn. De router neemt
  // hoogstens zo'n honderd punten; een lange streekbus valt daar terug op rechte lijnen.
  const missing = fromShapes.some((leg) => leg === null);
  const [car, foot] =
    missing && points.length <= 100 ? await Promise.all([routeLegs(CAR, "driving", points), routeLegs(FOOT, "foot", points)]) : [null, null];
  const round = (value: number) => Math.round(value * 1e5) / 1e5;
  const legs: AppPoint[][] = points.slice(1).map((to, index) => {
    const shaped = fromShapes[index];
    if (shaped) return shaped;
    const from = points[index];
    const limit = meters(from, to) * DETOUR + DETOUR_SLACK;
    for (const leg of [car?.[index], foot?.[index]]) {
      const line = (leg?.steps ?? []).flatMap((step) => step.geometry?.coordinates ?? []);
      if (leg && line.length >= 2 && (leg.distance ?? Infinity) <= limit) {
        return line.map(([lon, lat]) => ({ lat: round(lat), lon: round(lon) }));
      }
    }
    return [];
  });
  // Hoogstens zo'n duizend punten, maar elke halte blijft erin: de lijn loopt er precies door.
  const total = legs.reduce((sum, leg) => sum + leg.length, 0);
  const step = Math.max(1, Math.ceil(total / 1000));
  const path: AppPoint[] = [points[0]];
  legs.forEach((leg, index) => {
    leg.forEach((point, at) => {
      if (at % step === 0) path.push(point);
    });
    path.push(points[index + 1]);
  });
  return path;
}

/** Te voet langs de straat van `from` naar `to`; `null` als de router niet antwoordt. */
export async function walkRoute(from: AppPoint, to: AppPoint): Promise<AppWalkRoute | null> {
  // Het vertrekpunt (een kot) op vier decimalen, zoals bij het zoeken van haltes.
  const start = { lat: Math.round(from.lat * 1e4) / 1e4, lon: Math.round(from.lon * 1e4) / 1e4 };
  const route = await osrmPath(FOOT, "foot", [start, to]);
  if (!route) return null;
  return { path: route.path, meters: route.meters, minutes: Math.ceil(route.seconds / 60) + WALK_SLACK };
}

async function publicNumbers(lineKeys: string[]): Promise<Map<string, string>> {
  const numbers = new Map<string, string>();
  if (lineKeys.length === 0) return numbers;
  const lines = await dl<{ lijnen?: RawLine[] }>(`${KERN}/lijnen/lijst/${lineKeys.join("_")}`, DAY);
  for (const line of lines?.lijnen ?? []) {
    if (line.entiteitnummer && line.lijnnummer) numbers.set(`${line.entiteitnummer}_${line.lijnnummer}`, line.lijnnummerPubliek || line.lijnnummer);
  }
  return numbers;
}

/**
 * Eén rit van de halte waar je instapt tot waar je uitstapt (of de eindhalte), met elke
 * halte en de weg. De vertraging aan de instap schuift mee met de haltes erna, tenzij een
 * halte haar eigen realtime heeft.
 */
export async function rideDetail(ref: string): Promise<AppBusRideDetail | null> {
  const match = REF.exec(ref);
  if (!match || !busAvailable()) return null;
  const [, day, entity, line, direction, trip, fromStop, toStop] = match;
  const lineKey = `${entity}_${line}`;
  const [schedule, numbers, colors] = await Promise.all([
    dl<{ ritDoorkomsten?: RawRide[] }>(`${KERN}/lijnen/${entity}/${line}/lijnrichtingen/${direction}/dienstregelingen?datum=${day}`, 6 * 3600, 15_000),
    publicNumbers([lineKey]),
    lineColors([lineKey]),
  ]);
  const ride = schedule?.ritDoorkomsten?.find((entry) => entry.ritnummer === trip);
  if (!ride) return null;
  const passages = ride.doorkomsten ?? [];
  const first = passages.findIndex((passage) => passage.haltenummer === fromStop);
  if (first < 0) return null;
  const lastFound = toStop ? passages.findIndex((passage, index) => index > first && passage.haltenummer === toStop) : passages.length - 1;
  if (lastFound <= first) return null;
  const segment = passages.slice(first, lastFound + 1);
  const keys = [...new Set(segment.map((passage) => `${entity}_${passage.haltenummer ?? ""}`))];

  const ends = [...new Set([`${entity}_${fromStop}`, `${entity}_${segment[segment.length - 1].haltenummer ?? ""}`])];
  const [names, live] = await Promise.all([
    stopNames(keys),
    dl<{ halteDoorkomstenLijst?: { halteDoorkomsten?: { doorkomsten?: RawPassage[] }[] }[] }>(
      `${KERN}/haltes/lijst/${ends.join("_")}/real-time?maxAantalDoorkomsten=20`,
      30,
    ),
  ]);
  const liveById = new Map<string, Live>();
  for (const group of live?.halteDoorkomstenLijst ?? []) {
    for (const stop of group.halteDoorkomsten ?? []) {
      for (const passage of stop.doorkomsten ?? []) if (passage.doorkomstId) liveById.set(passage.doorkomstId, liveOf(passage));
    }
  }
  const startLive = segment[0].doorkomstId ? liveById.get(segment[0].doorkomstId) : undefined;
  const startPlanned = wallClock(segment[0].dienstregelingTijdstip);
  const delay = startLive?.at && startPlanned ? startLive.at.getTime() - startPlanned.getTime() : 0;

  const stops = segment.flatMap((passage) => {
    const planned = wallClock(passage.dienstregelingTijdstip);
    if (!planned) return [];
    const own = passage.doorkomstId ? liveById.get(passage.doorkomstId) : undefined;
    const expected = own?.at ?? new Date(planned.getTime() + delay);
    const named = names.get(passage.haltenummer ?? "");
    return [
      {
        key: `${entity}_${passage.haltenummer ?? ""}`,
        name: named?.name ?? passage.haltenummer ?? "",
        at: named?.at ?? null,
        planned: planned.toISOString(),
        expected: expected.toISOString(),
      },
    ];
  });

  const located = stops.flatMap((stop) => (stop.at ? [{ number: stop.key.split("_")[1] ?? "", at: stop.at }] : []));
  const path = await busPath(located);

  return {
    line: numbers.get(lineKey) ?? line,
    headsign: ride.plaatsBestemming || ride.bestemming || "",
    color: colors.get(lineKey) ?? null,
    realtime: Boolean(startLive?.realtime),
    stops,
    path,
  };
}

/** De haltes binnen een kwartier stappen, de dichtste eerst, met hun lijnen. */
export async function stopsNear(lat: number, lon: number): Promise<AppBusStops> {
  if (!busAvailable()) return { stops: [], unavailable: true };
  const found = (await nearby(lat, lon, 900)).filter((stop) => stop.lat !== null && stop.lon !== null).slice(0, 30);
  if (found.length === 0) return { stops: [], unavailable: false };
  const [walks, directions] = await Promise.all([
    streetWalks(lat, lon, found),
    Promise.all(
      found.map((stop) => {
        const [entity, number] = stop.key.split("_");
        return dl<{ lijnrichtingen?: RawLineDirection[] }>(`${KERN}/haltes/${entity}/${number}/lijnrichtingen`, DAY);
      }),
    ),
  ]);
  const lineKeys = [
    ...new Set(
      directions.flatMap((list) =>
        (list?.lijnrichtingen ?? []).flatMap((item) => (item.entiteitnummer && item.lijnnummer ? [`${item.entiteitnummer}_${item.lijnnummer}`] : [])),
      ),
    ),
  ];
  const [numbers, colors] = await Promise.all([publicNumbers(lineKeys), lineColors(lineKeys)]);
  const stops: AppBusStop[] = found.map((stop, index) => {
    const seen = new Set<string>();
    const lines: AppBusStop["lines"] = [];
    for (const item of directions[index]?.lijnrichtingen ?? []) {
      if (!item.entiteitnummer || !item.lijnnummer) continue;
      const key = `${item.entiteitnummer}_${item.lijnnummer}`;
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push({ line: numbers.get(key) ?? item.lijnnummer, color: colors.get(key) ?? null });
    }
    lines.sort((a, b) => a.line.localeCompare(b.line, "nl", { numeric: true }));
    return { key: stop.key, name: stop.name, at: { lat: stop.lat!, lon: stop.lon! }, walk: walks?.[index] ?? null, lines };
  });
  // Een halte waar niets meer stopt (een oude paal), laten we weg.
  return { stops: stops.filter((stop) => stop.lines.length > 0), unavailable: false };
}

type RawLivePassage = RawPassage & {
  entiteitnummer?: string;
  lijnnummer?: string | number;
  richting?: string;
  ritnummer?: string;
  bestemming?: string;
  plaatsBestemming?: string;
};

/** Wat er de komende tijd aan een halte vertrekt, met realtime. */
export async function stopDepartures(key: string): Promise<AppBusDepartures> {
  if (!busAvailable()) return { departures: [], unavailable: true };
  const [entity, number] = key.split("_");
  const body = await dl<{ halteDoorkomsten?: { doorkomsten?: RawLivePassage[] }[] }>(
    `${KERN}/haltes/${entity}/${number}/real-time?maxAantalDoorkomsten=15`,
    30,
  );
  if (!body) return { departures: [], unavailable: true };
  const passages = body.halteDoorkomsten?.flatMap((stop) => stop.doorkomsten ?? []) ?? [];
  const lineKeys = [...new Set(passages.flatMap((passage) => (passage.entiteitnummer && passage.lijnnummer !== undefined ? [`${passage.entiteitnummer}_${passage.lijnnummer}`] : [])))];
  const [numbers, colors] = await Promise.all([publicNumbers(lineKeys), lineColors(lineKeys)]);
  const departures: AppBusDeparture[] = passages.flatMap((passage) => {
    const planned = wallClock(passage.dienstregelingTijdstip);
    if (!planned || passage.lijnnummer === undefined) return [];
    const live = liveOf(passage);
    const lineKey = `${passage.entiteitnummer ?? entity}_${passage.lijnnummer}`;
    // De dag van de dienstregeling staat vooraan in de id van de doorkomst.
    const day = /^(\d{4}-\d{2}-\d{2})_/.exec(passage.doorkomstId ?? "")?.[1];
    const ref =
      day && passage.ritnummer && (passage.richting === "HEEN" || passage.richting === "TERUG")
        ? rideRef(day, { entity: passage.entiteitnummer ?? entity, line: String(passage.lijnnummer), direction: passage.richting }, passage.ritnummer, number, "")
        : null;
    return [
      {
        line: numbers.get(lineKey) ?? String(passage.lijnnummer),
        headsign: passage.plaatsBestemming || passage.bestemming || "",
        color: (colors.get(lineKey) as AppBusLineColor | undefined) ?? null,
        planned: planned.toISOString(),
        expected: (live.at ?? planned).toISOString(),
        realtime: live.realtime,
        cancelled: live.cancelled,
        ref,
      },
    ];
  });
  departures.sort((a, b) => Date.parse(a.expected) - Date.parse(b.expected));
  return { departures, unavailable: false };
}
