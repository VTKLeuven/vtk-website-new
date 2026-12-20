import "server-only";

import { brusselsWallClockMinutes, brusselsYMD, parseYMD, ymdKey } from "@/lib/brussels";
import type { AppBusLineColor, AppBusRide, AppBusRides, AppPoint } from "@/lib/app-api/contract";

/**
 * De bussen van De Lijn, voor de bus naar en van het station bij "Naar huis" in
 * de app (`/api/app/v1/bus/*`, december 2026).
 *
 * **De bron.** De Kern Open Data API van De Lijn (data.delijn.be) voor haltes,
 * dienstregelingen en realtime doorkomsten, achter één sleutel, `DELIJN_API_KEY`
 * (de "Open Data Free"-inschrijving). Die sleutel staat enkel hier op de server;
 * zonder sleutel geven de routes `unavailable` en toont de app gewoon de treinen.
 * Een adres vinden gaat niet via De Lijn maar via Geopunt; zie `addresses.ts`.
 *
 * **Een adres, geen halte** (december 2026). Rond een kot liggen vaak zes haltes
 * die allemaal kunnen. De gebruiker geeft dus een adres, en elke halte binnen zijn
 * wandelafstand telt mee, met haar eigen wandeltijd. **Die wandeltijd is die langs de
 * straat** (10 december 2026, `streetWalks`): de voetgangersrouter OSRM op OpenStreetMap
 * (routing.openstreetmap.de, van FOSSGIS), met drie minuten marge (`WALK_SLACK`), zodat ze klopt met
 * De Lijn en Apple Kaarten. In vogelvlucht met een kwart erbij was rond Arenberg tot de
 * helft te kort (de Dijle, het park, de ring), en dan mis je je bus. Antwoordt de router
 * niet, dan valt het terug op `walkMinutes`, dat bewust ruim rekent. Per rit kiest de server de halte die het
 * best uitkomt: aan de kant van het vertrek die waar je het laatst weg moet, aan de
 * kant van de aankomst die waar je het vroegst thuis bent.
 *
 * **Een rit van halte naar halte.** De Lijn kent geen routeplanner in de open
 * data, maar wel per lijnrichting de dienstregeling van de dag, rit per rit, met
 * elke halte. Een rit die eerst een halte van `van` en daarna een van `naar`
 * aandoet, is een verbinding. Enkel de lijnrichtingen die aan beide kanten stoppen,
 * worden gelezen. De dienstregeling van een lijnrichting staat ook de eindhalte in,
 * wat de doorkomsten van een halte zelf niet doen (een bus die aan het station
 * eindigt, stond er anders niet in).
 *
 * **Realtime.** De realtime doorkomsten van De Lijn reiken ongeveer twee uur
 * vooruit. Ze dragen dezelfde `doorkomstId` als de dienstregeling, dus de
 * verwachte tijd komt er per halte bovenop. Heeft de aankomst geen eigen
 * realtime (een eindhalte), dan neemt ze de vertraging van het vertrek over.
 *
 * **Een station** is elke halte binnen 250 m van zijn coördinaten, plus wat
 * binnen 500 m "Station" in de naam draagt (Leuven Station perron 15 ligt wat
 * verder).
 *
 * **De cache.** Alles gaat door de Next data-cache: haltes rond een punt een
 * week, de lijnen van een halte, de haltes van een lijn en de lijnnummers een dag,
 * een dienstregeling zes uur, de realtime doorkomsten dertig seconden. Zo kost een vrijdag met
 * honderden telefoons op dezelfde haltes De Lijn bijna niets.
 */

const ORIGIN = process.env.DELIJN_ORIGIN || "https://api.delijn.be";
export const KERN = `${ORIGIN}/DLKernOpenData/api/v1`;

export const DAY = 24 * 3600;

export function busAvailable(): boolean {
  return Boolean(process.env.DELIJN_API_KEY?.trim());
}

export async function dl<T>(url: string, revalidate: number, timeout = 8_000): Promise<T | null> {
  const key = process.env.DELIJN_API_KEY?.trim();
  if (!key) return null;
  try {
    const response = await fetch(url, {
      headers: { "Ocp-Apim-Subscription-Key": key, Accept: "application/json" },
      next: { revalidate, tags: ["delijn"] },
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** `3_303227`: entiteit en haltenummer, zoals De Lijn ze in een lijst wil. */
const KEY = /^(\d{1,2})_(\d{1,7})$/;

export function isStopKey(value: string): boolean {
  return KEY.test(value);
}

type RawStop = {
  haltenummer?: string;
  omschrijving?: string;
  omschrijvingLang?: string;
  geoCoordinaat?: { latitude?: number; longitude?: number };
};

type RawNearby = {
  id?: string;
  naam?: string;
  afstand?: number;
  geoCoordinaat?: { latitude?: number; longitude?: number };
  links?: { rel?: string; url?: string }[];
};
export type NearbyStop = { key: string; name: string; distance: number; lat: number | null; lon: number | null };

/** Haltes binnen een straal, met hun afstand in vogelvlucht. */
export async function nearby(lat: number, lon: number, radius: number): Promise<NearbyStop[]> {
  const body = await dl<{ haltes?: RawNearby[]; punten?: RawNearby[] }>(
    `${KERN}/haltes/indebuurt/${lat.toFixed(4)},${lon.toFixed(4)}?radius=${radius}&maxAantalHaltes=50`,
    7 * DAY,
  );
  const stops: NearbyStop[] = [];
  for (const stop of body?.haltes ?? body?.punten ?? []) {
    // De entiteit staat enkel in de link: `/haltes/3/303124/...`.
    const match = (stop.links ?? []).map((link) => /\/haltes\/(\d+)\/(\d+)/.exec(link.url ?? "")).find(Boolean);
    if (match && stop.afstand !== undefined) {
      const at = stop.geoCoordinaat;
      stops.push({
        key: `${match[1]}_${match[2]}`,
        name: stop.naam ?? "",
        distance: stop.afstand,
        lat: typeof at?.latitude === "number" ? at.latitude : null,
        lon: typeof at?.longitude === "number" ? at.longitude : null,
      });
    }
  }
  return stops.sort((a, b) => a.distance - b.distance);
}

/** De haltes van De Lijn aan een treinstation; zie boven. */
export async function stationStops(lat: number, lon: number): Promise<string[]> {
  const keys = (await nearby(lat, lon, 500))
    .filter((stop) => stop.distance <= 250 || (/station/i.test(stop.name) && stop.distance <= 500))
    .map((stop) => stop.key);
  return [...new Set(keys)].slice(0, 30);
}

/**
 * Wandelen in vogelvlucht, als de router niet antwoordt: de helft om voor de straten
 * (rond Arenberg is de weg vaak twee keer de rechte lijn), 72 m per minuut, naar boven
 * afgerond en de marge van `WALK_SLACK`. Liever te vroeg aan de halte dan de bus missen.
 */
export function walkMinutes(meters: number): number {
  return Math.ceil((meters * 1.5) / 72) + WALK_SLACK;
}

/**
 * Drie minuten marge bovenop elke wandeling van of naar een halte (10 december 2026, eerst
 * een): de deur uit, een rood licht, de straat over. Liever wachten aan de halte dan de bus
 * zien vertrekken.
 */
export const WALK_SLACK = 3;

export const FOOT = process.env.FOOT_ROUTER_ORIGIN || "https://routing.openstreetmap.de/routed-foot";

/**
 * De wandeltijd langs de straat van een punt naar elke halte, in minuten, met de marge
 * van `WALK_SLACK`; `null` voor een halte zonder coördinaten of zonder route. Eén vraag aan OSRM
 * (`/table`), een week in de cache: een kot verhuist niet en de straten ook niet. Het
 * punt gaat op vier decimalen mee (zo'n tien meter), zoals bij De Lijn.
 */
export async function streetWalks(lat: number, lon: number, stops: NearbyStop[]): Promise<(number | null)[] | null> {
  const located = stops.filter((stop) => stop.lat !== null && stop.lon !== null);
  if (located.length === 0) return null;
  const points = [`${lon.toFixed(4)},${lat.toFixed(4)}`, ...located.map((stop) => `${stop.lon!.toFixed(5)},${stop.lat!.toFixed(5)}`)];
  try {
    const response = await fetch(`${FOOT}/table/v1/foot/${points.join(";")}?sources=0&annotations=duration`, {
      headers: { "User-Agent": "vtk.be (VTK Leuven)", Accept: "application/json" },
      next: { revalidate: 7 * DAY, tags: ["osrm"] },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { code?: string; durations?: (number | null)[][] };
    const row = body.code === "Ok" ? body.durations?.[0] : undefined;
    if (!row || row.length !== points.length) return null;
    const byKey = new Map(located.map((stop, index) => [stop, row[index + 1]]));
    return stops.map((stop) => {
      const seconds = byKey.get(stop);
      return typeof seconds === "number" && Number.isFinite(seconds) ? Math.ceil(seconds / 60) + WALK_SLACK : null;
    });
  } catch {
    return null;
  }
}

/**
 * De langste wandeling naar een halte die de app mag vragen, in minuten. Twintig:
 * 's avonds rijden er minder bussen en is een verdere halte vaak de enige die past.
 * Dat blijft betaalbaar omdat een verre halte enkel meetelt als er een lijn stopt
 * die geen dichtere halte heeft (`busRides`).
 */
export const WALK_LIMIT = 20;

/**
 * Hoeveel zwaarder een minuut stappen weegt dan een minuut later vertrekken of
 * vroeger thuis zijn, bij de keuze van de halte per rit. Dezelfde als in de app.
 */
export const WALK_WEIGHT = 2;

/**
 * De haltes rond een adres die je binnen `maxWalk` minuten bereikt, met hun
 * wandeltijd: sleutel naar minuten. Alle die De Lijn geeft (hoogstens vijftig);
 * `busRides` laat er daarna de verre vallen die niets toevoegen.
 */
export async function addressStops(lat: number, lon: number, maxWalk: number): Promise<Map<string, number>> {
  const minutes = Math.min(Math.max(1, Math.round(maxWalk)), WALK_LIMIT);
  // Langs de straat is het nooit korter dan in vogelvlucht: 80 m per minuut is ruim.
  const radius = minutes * 80;
  const found = await nearby(lat, lon, radius);
  const street = await streetWalks(lat, lon, found);
  const stops = new Map<string, number>();
  found.forEach((stop, index) => {
    const walk = street?.[index] ?? walkMinutes(stop.distance);
    if (walk <= minutes && !stops.has(stop.key)) stops.set(stop.key, walk);
  });
  return new Map([...stops.entries()].sort((a, b) => a[1] - b[1]));
}

export type RawLineDirection = { entiteitnummer?: string; lijnnummer?: string; richting?: string };
export type RawPassage = {
  doorkomstId?: string;
  haltenummer?: string;
  dienstregelingTijdstip?: string;
  "real-timeTijdstip"?: string;
  doorkomstTijdstip?: string;
  predictionStatussen?: string[];
  status?: string;
};
export type RawRide = { ritnummer?: string; bestemming?: string; plaatsBestemming?: string; doorkomsten?: RawPassage[] };
export type RawLine = { entiteitnummer?: string; lijnnummer?: string; lijnnummerPubliek?: string };

/** "2026-12-11T16:22:00" in Brussel naar een instant. */
export function wallClock(value: string | undefined): Date | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(value ?? "");
  if (!match) return null;
  const ymd = parseYMD(match[1]);
  if (!ymd) return null;
  const at = brusselsWallClockMinutes(ymd, Number(match[2]) * 60 + Number(match[3]));
  return new Date(at.getTime() + Number(match[4] ?? 0) * 1000);
}

type Live = { at: Date | null; realtime: boolean; cancelled: boolean };

/** Een kant van een rit: haltes, en bij een adres de wandeltijd naar elk ervan. */
export type BusSide = { keys: string[]; walk?: Map<string, number> };

/** De lijnrichtingen aan deze haltes, samen en per halte. */
async function directionsAt(keys: string[]) {
  const lists = await Promise.all(
    keys.map((key) => {
      const [entity, stop] = key.split("_");
      return dl<{ lijnrichtingen?: RawLineDirection[] }>(`${KERN}/haltes/${entity}/${stop}/lijnrichtingen`, DAY);
    }),
  );
  if (lists.every((list) => list === null)) return null;
  const directions = new Map<string, { entity: string; line: string; direction: string }>();
  const perStop = new Map<string, Set<string>>();
  lists.forEach((list, index) => {
    const here = new Set<string>();
    for (const item of list?.lijnrichtingen ?? []) {
      if (!item.entiteitnummer || !item.lijnnummer || (item.richting !== "HEEN" && item.richting !== "TERUG")) continue;
      const key = `${item.entiteitnummer}_${item.lijnnummer}_${item.richting}`;
      here.add(key);
      directions.set(key, { entity: item.entiteitnummer, line: item.lijnnummer, direction: item.richting });
    }
    perStop.set(keys[index], here);
  });
  return { directions, perStop };
}

/**
 * Van de haltes rond een adres enkel die waar een lijn stopt die geen dichtere
 * halte heeft: de verre halte van dezelfde bus voegt niets toe en kost wel een
 * aanvraag. Zo kan de wandelafstand groot zijn zonder dat het aantal haltes meegroeit.
 */
function usefulStops(side: BusSide, perStop: Map<string, Set<string>>, shared: Set<string>): BusSide {
  if (!side.walk) return side;
  const walk = side.walk;
  const covered = new Set<string>();
  const keys = [...side.keys]
    .sort((a, b) => (walk.get(a) ?? 0) - (walk.get(b) ?? 0))
    .filter((key) => {
      const fresh = [...(perStop.get(key) ?? [])].filter((dir) => shared.has(dir) && !covered.has(dir));
      fresh.forEach((dir) => covered.add(dir));
      return fresh.length > 0;
    });
  return { keys, walk: new Map(keys.map((key) => [key, walk.get(key) ?? 0])) };
}

/**
 * De ritten van `from` naar `to` op `date`, vanaf vijf minuten geleden. Een kant
 * is een lijst sleutels (`3_303227`); bij een adres staat de wandeltijd naar elke
 * halte erbij, en dan draagt elke rit die in `walk`.
 */
export async function busRides(fromSide: BusSide, toSide: BusSide, date?: string): Promise<AppBusRides> {
  if (!busAvailable()) return { rides: [], unavailable: true };
  const day = date && parseYMD(date) ? date : ymdKey(brusselsYMD(new Date()));
  const number = (key: string) => key.split("_")[1];
  const fromAddress = Boolean(fromSide.walk);
  const toAddress = Boolean(toSide.walk);

  // 1. De lijnrichtingen die aan beide kanten stoppen, en aan een adres enkel de
  // haltes die daar iets aan toevoegen.
  const [atFrom, atTo] = await Promise.all([directionsAt(fromSide.keys), directionsAt(toSide.keys)]);
  if (!atFrom || !atTo) return { rides: [], unavailable: true };
  const sharedKeys = new Set([...atFrom.directions.keys()].filter((key) => atTo.directions.has(key)));
  const from = usefulStops(fromSide, atFrom.perStop, sharedKeys);
  const to = usefulStops(toSide, atTo.perStop, sharedKeys);
  const fromWalk = new Map(from.keys.map((key) => [number(key), from.walk?.get(key) ?? 0]));
  const toWalk = new Map(to.keys.map((key) => [number(key), to.walk?.get(key) ?? 0]));
  const shared = [...atFrom.directions.entries()].filter(([key]) => sharedKeys.has(key)).map(([, item]) => item);
  // Enkel de richting die eerst langs `from` en daarna langs `to` rijdt: de haltes van
  // een lijnrichting staan in volgorde en zijn klein, een dienstregeling niet.
  const orders = await Promise.all(
    shared.map((item) =>
      dl<{ haltes?: { haltenummer?: string }[] }>(
        `${KERN}/lijnen/${item.entity}/${item.line}/lijnrichtingen/${item.direction}/haltes`,
        DAY,
      ),
    ),
  );
  const lineDirections = shared
    .filter((_, index) => {
      const stops = orders[index]?.haltes?.map((stop) => stop.haltenummer ?? "");
      if (!stops) return true;
      const first = stops.findIndex((stop) => fromWalk.has(stop));
      return first >= 0 && stops.some((stop, at) => at > first && toWalk.has(stop));
    })
    .slice(0, 40);
  if (lineDirections.length === 0) return { rides: [], unavailable: false };

  // 2. Hun dienstregeling van die dag, de realtime doorkomsten aan beide kanten,
  // en de publieke lijnnummers, tegelijk.
  const allKeys = [...new Set([...from.keys, ...to.keys])];
  const lineKeys = [...new Set(lineDirections.map((item) => `${item.entity}_${item.line}`))];
  const [schedules, live, lines, names, colors] = await Promise.all([
    Promise.all(
      lineDirections.map((item) =>
        dl<{ ritDoorkomsten?: RawRide[] }>(
          `${KERN}/lijnen/${item.entity}/${item.line}/lijnrichtingen/${item.direction}/dienstregelingen?datum=${day}`,
          6 * 3600,
          // Een drukke lijn is een megabyte; koud duurt dat even, daarna zit ze in de cache.
          15_000,
        ),
      ),
    ),
    dl<{ halteDoorkomstenLijst?: { halteDoorkomsten?: { haltenummer?: string; doorkomsten?: RawPassage[] }[] }[] }>(
      `${KERN}/haltes/lijst/${allKeys.join("_")}/real-time?maxAantalDoorkomsten=20`,
      30,
    ),
    dl<{ lijnen?: RawLine[] }>(`${KERN}/lijnen/lijst/${lineKeys.join("_")}`, DAY),
    stopNames(allKeys),
    lineColors(lineKeys),
  ]);

  const liveById = new Map<string, Live>();
  for (const group of live?.halteDoorkomstenLijst ?? []) {
    for (const stop of group.halteDoorkomsten ?? []) {
      for (const passage of stop.doorkomsten ?? []) {
        if (!passage.doorkomstId) continue;
        const statuses = passage.predictionStatussen ?? [];
        liveById.set(passage.doorkomstId, {
          at: wallClock(passage["real-timeTijdstip"] ?? passage.doorkomstTijdstip),
          realtime: statuses.includes("REALTIME"),
          cancelled: passage.status === "CANCELLED" || statuses.includes("GESCHRAPT"),
        });
      }
    }
  }
  const publicNumber = new Map<string, string>();
  for (const line of lines?.lijnen ?? []) {
    if (line.entiteitnummer && line.lijnnummer) {
      publicNumber.set(`${line.entiteitnummer}_${line.lijnnummer}`, line.lijnnummerPubliek || line.lijnnummer);
    }
  }

  // 3. Per rit het beste paar: eerst een halte van `from`, daarna een van `to`.
  // Aan een adres telt de wandeling mee; anders de laatste instap en de eerste uitstap.
  const since = Date.now() - 5 * 60_000;
  const minute = (passage: RawPassage) => wallClock(passage.dienstregelingTijdstip)?.getTime() ?? Number.NaN;
  const rides: AppBusRide[] = [];
  lineDirections.forEach((item, index) => {
    for (const ride of schedules[index]?.ritDoorkomsten ?? []) {
      const passages = ride.doorkomsten ?? [];
      let best: { start: RawPassage; end: RawPassage; score: [number, number] } | null = null;
      let start: RawPassage | null = null;
      for (const passage of passages) {
        const stop = passage.haltenummer ?? "";
        if (start && toWalk.has(stop)) {
          // Een minuut stappen weegt zwaarder (`WALK_WEIGHT`), zoals in de app.
          const leave = minute(start) - (fromWalk.get(start.haltenummer ?? "") ?? 0) * WALK_WEIGHT * 60_000;
          const home = minute(passage) + (toWalk.get(stop) ?? 0) * WALK_WEIGHT * 60_000;
          // Vroeg thuis gaat voor, tenzij het vertrek aan een adres ligt: dan zo laat mogelijk weg.
          const score: [number, number] = toAddress || !fromAddress ? [home, -leave] : [-leave, home];
          if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1])) {
            best = { start, end: passage, score };
          }
        }
        if (fromWalk.has(stop)) {
          const leave = minute(passage) - (fromWalk.get(stop) ?? 0) * WALK_WEIGHT * 60_000;
          const current = start ? minute(start) - (fromWalk.get(start.haltenummer ?? "") ?? 0) * WALK_WEIGHT * 60_000 : -Infinity;
          if (!fromAddress || leave >= current) start = passage;
        }
      }
      if (!best) continue;
      const walk = fromAddress
        ? (fromWalk.get(best.start.haltenummer ?? "") ?? 0)
        : toAddress
          ? (toWalk.get(best.end.haltenummer ?? "") ?? 0)
          : 0;
      const ride1 = toRide(day, item, ride, best.start, best.end, walk, liveById, publicNumber, names, colors);
      if (ride1 && Date.parse(ride1.departs) >= since) rides.push(ride1);
    }
  });
  rides.sort((a, b) => Date.parse(a.departs) - Date.parse(b.departs));
  return { rides: rides.slice(0, 200), unavailable: false };
}

function toRide(
  day: string,
  item: { entity: string; line: string; direction: string },
  ride: RawRide,
  start: RawPassage,
  end: RawPassage,
  walk: number,
  liveById: Map<string, Live>,
  publicNumber: Map<string, string>,
  names: Map<string, { name: string; at: AppPoint | null }>,
  colors: Map<string, AppBusLineColor>,
): AppBusRide | null {
  const departsPlanned = wallClock(start.dienstregelingTijdstip);
  const arrivesPlanned = wallClock(end.dienstregelingTijdstip);
  if (!departsPlanned || !arrivesPlanned) return null;
  const startLive = start.doorkomstId ? liveById.get(start.doorkomstId) : undefined;
  const endLive = end.doorkomstId ? liveById.get(end.doorkomstId) : undefined;
  const departs = startLive?.at ?? departsPlanned;
  const delay = departs.getTime() - departsPlanned.getTime();
  // Een eindhalte heeft geen eigen realtime: dan rijdt de bus even laat aan als hij vertrok.
  const arrives = endLive?.at ?? new Date(arrivesPlanned.getTime() + (startLive?.at ? delay : 0));
  const fromStop = names.get(start.haltenummer ?? "");
  const toStop = names.get(end.haltenummer ?? "");
  return {
    id: `${departsPlanned.toISOString().slice(0, 10)}_${item.entity}_${item.line}_${item.direction}_${ride.ritnummer ?? ""}`,
    line: publicNumber.get(`${item.entity}_${item.line}`) ?? item.line,
    headsign: ride.plaatsBestemming || ride.bestemming || "",
    from: fromStop?.name ?? "",
    to: toStop?.name ?? "",
    departs: departs.toISOString(),
    departsPlanned: departsPlanned.toISOString(),
    arrives: arrives.toISOString(),
    arrivesPlanned: arrivesPlanned.toISOString(),
    realtime: Boolean(startLive?.realtime),
    cancelled: Boolean(startLive?.cancelled || endLive?.cancelled),
    walk,
    color: colors.get(`${item.entity}_${item.line}`) ?? null,
    fromAt: fromStop?.at ?? null,
    toAt: toStop?.at ?? null,
    ref: rideRef(day, item, ride.ritnummer ?? "", start.haltenummer ?? "", end.haltenummer ?? ""),
  };
}

/**
 * Een rit terugvinden voor de kaart (`/bus/rit`): dag van de dienstregeling, lijnrichting,
 * ritnummer, en de halte van in- en uitstappen (leeg: tot de eindhalte).
 */
export function rideRef(
  day: string,
  item: { entity: string; line: string; direction: string },
  trip: string,
  from: string,
  to: string,
): string {
  return [day, item.entity, item.line, item.direction, trip, from, to].join("~");
}

/**
 * De volledige namen van haltes ("Leuven Station perron 9") en waar ze liggen, een
 * dag in de cache.
 */
export async function stopNames(keys: string[]): Promise<Map<string, { name: string; at: AppPoint | null }>> {
  const names = new Map<string, { name: string; at: AppPoint | null }>();
  if (keys.length === 0) return names;
  const body = await dl<{ haltes?: RawStop[] }>(`${KERN}/haltes/lijst/${keys.join("_")}`, DAY);
  for (const stop of body?.haltes ?? []) {
    const name = stop.omschrijvingLang || stop.omschrijving;
    const lat = stop.geoCoordinaat?.latitude;
    const lon = stop.geoCoordinaat?.longitude;
    const at = typeof lat === "number" && typeof lon === "number" ? { lat, lon } : null;
    if (stop.haltenummer && name) names.set(stop.haltenummer, { name, at });
  }
  return names;
}

type RawColorCode = { code?: string };
type RawLineColors = {
  voorgrond?: RawColorCode;
  achtergrond?: RawColorCode;
  voorgrondRand?: RawColorCode;
  achtergrondRand?: RawColorCode;
};
type RawLineColorEntry = { lijn?: { entiteitnummer?: string; lijnnummer?: string }; lijnkleurCodes?: RawLineColors };

/**
 * De kleuren van lijnen (`3_2` naar geel met zwart), zoals op de bus. De Lijn geeft
 * per lijn codes ("GE", "ZW") en apart wat die codes zijn; allebei een dag in de
 * cache. De lijst heet bij De Lijn `lijnLijnkleurCodesijst`, met een letter te
 * weinig; de juiste spelling staat er ook, voor als ze het ooit rechtzetten.
 */
export async function lineColors(lineKeys: string[]): Promise<Map<string, AppBusLineColor>> {
  const colors = new Map<string, AppBusLineColor>();
  if (lineKeys.length === 0) return colors;
  type Lists = { lijnLijnkleurCodesijst?: RawLineColorEntry[]; lijnLijnkleurCodesLijst?: RawLineColorEntry[] };
  const [lists, palette] = await Promise.all([
    dl<Lists>(`${KERN}/lijnen/lijst/${lineKeys.join("_")}/lijnkleuren`, DAY),
    dl<{ kleuren?: { code?: string; hex?: string }[] }>(`${KERN}/kleuren`, 7 * DAY),
  ]);
  const hex = new Map<string, string>();
  for (const color of palette?.kleuren ?? []) {
    if (color.code && color.hex && /^[0-9a-f]{6}$/i.test(color.hex)) hex.set(color.code, `#${color.hex.toUpperCase()}`);
  }
  for (const entry of lists?.lijnLijnkleurCodesijst ?? lists?.lijnLijnkleurCodesLijst ?? []) {
    const line = entry.lijn;
    const codes = entry.lijnkleurCodes;
    const background = hex.get(codes?.achtergrond?.code ?? "");
    const text = hex.get(codes?.voorgrond?.code ?? "");
    if (!line?.entiteitnummer || !line.lijnnummer || !background || !text) continue;
    colors.set(`${line.entiteitnummer}_${line.lijnnummer}`, {
      background,
      text,
      border: hex.get(codes?.achtergrondRand?.code ?? "") ?? background,
    });
  }
  return colors;
}
