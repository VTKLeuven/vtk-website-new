import "server-only";

import { brusselsWallClockMinutes, brusselsYMD, parseYMD, ymdKey } from "@/lib/brussels";
import type { AppBusRide, AppBusRides, AppBusStop } from "@/lib/app-api/contract";

/**
 * De bussen van De Lijn, voor de bus naar en van het station bij "Naar huis" in
 * de app (`/api/app/v1/bus/*`, december 2026).
 *
 * **De bron.** De open data van De Lijn (data.delijn.be): de Kern Open Data API
 * voor haltes, dienstregelingen en realtime doorkomsten, en de Zoek Open Data API
 * om een halte op naam te vinden. Allebei achter één sleutel, `DELIJN_API_KEY`
 * (de "Open Data Free"-inschrijving). Die sleutel staat enkel hier op de server;
 * zonder sleutel geven de routes `unavailable` en toont de app gewoon de treinen.
 *
 * **Een rit van halte naar halte.** De Lijn kent geen routeplanner in de open
 * data, maar wel per lijnrichting de dienstregeling van de dag, rit per rit, met
 * elke halte. Een rit die eerst een halte van `van` en daarna een van `naar`
 * aandoet, is een verbinding. De lijnen komen van de halte van de gebruiker (de
 * kant die geen station is): een station heeft tientallen lijnen, een halte op
 * campus er een paar. De dienstregeling van een lijnrichting staat ook de
 * eindhalte in, wat de doorkomsten van een halte zelf niet doen (een bus die aan
 * het station eindigt, stond er anders niet in).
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
 * **De cache.** Alles gaat door de Next data-cache: haltes rond een station een
 * week, de lijnen van een halte en de lijnnummers een dag, een dienstregeling
 * drie uur, de realtime doorkomsten dertig seconden. Zo kost een vrijdag met
 * honderden telefoons op dezelfde haltes De Lijn bijna niets.
 */

const ORIGIN = process.env.DELIJN_ORIGIN || "https://api.delijn.be";
const KERN = `${ORIGIN}/DLKernOpenData/api/v1`;
const ZOEK = `${ORIGIN}/DLZoekOpenData/v1`;

const DAY = 24 * 3600;

export function busAvailable(): boolean {
  return Boolean(process.env.DELIJN_API_KEY?.trim());
}

async function dl<T>(url: string, revalidate: number): Promise<T | null> {
  const key = process.env.DELIJN_API_KEY?.trim();
  if (!key) return null;
  try {
    const response = await fetch(url, {
      headers: { "Ocp-Apim-Subscription-Key": key, Accept: "application/json" },
      next: { revalidate, tags: ["delijn"] },
      signal: AbortSignal.timeout(8_000),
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
  entiteitnummer?: string;
  haltenummer?: string;
  omschrijving?: string;
  omschrijvingLang?: string;
  geoCoordinaat?: { latitude?: number; longitude?: number };
};

/**
 * Haltes zoeken op naam. Een halte heeft vaak twee perrons, één per richting,
 * met dezelfde naam ("Heverlee Kantineplein"); die worden één halte met twee
 * sleutels, want welke richting naar het station rijdt, zoekt de server zelf uit.
 */
export async function searchBusStops(query: string): Promise<AppBusStop[]> {
  const q = query.trim().slice(0, 60);
  if (q.length < 2) return [];
  const body = await dl<{ haltes?: RawStop[] }>(
    `${ZOEK}/zoek/haltes/${encodeURIComponent(q)}?maxAantalHits=40`,
    DAY,
  );
  const grouped = new Map<string, AppBusStop>();
  for (const stop of body?.haltes ?? []) {
    const name = stop.omschrijving?.trim();
    const key = `${stop.entiteitnummer}_${stop.haltenummer}`;
    if (!name || !KEY.test(key)) continue;
    const existing = grouped.get(name);
    if (existing) {
      if (!existing.keys.includes(key)) existing.keys.push(key);
    } else {
      grouped.set(name, { id: key, name, keys: [key] });
    }
  }
  return [...grouped.values()].slice(0, 20);
}

type RawNearby = { id?: string; naam?: string; afstand?: number; links?: { rel?: string; url?: string }[] };

/** De haltes van De Lijn aan een treinstation; zie boven. */
export async function stationStops(lat: number, lon: number): Promise<string[]> {
  const body = await dl<{ haltes?: RawNearby[]; punten?: RawNearby[] }>(
    `${KERN}/haltes/indebuurt/${lat.toFixed(5)},${lon.toFixed(5)}?radius=500&maxAantalHaltes=50`,
    7 * DAY,
  );
  const keys: string[] = [];
  for (const stop of body?.haltes ?? body?.punten ?? []) {
    const near = (stop.afstand ?? 9999) <= 250;
    const named = /station/i.test(stop.naam ?? "") && (stop.afstand ?? 9999) <= 500;
    if (!near && !named) continue;
    // De entiteit staat enkel in de link: `/haltes/3/303124/...`.
    const match = (stop.links ?? []).map((link) => /\/haltes\/(\d+)\/(\d+)/.exec(link.url ?? "")).find(Boolean);
    if (match) keys.push(`${match[1]}_${match[2]}`);
  }
  return [...new Set(keys)].slice(0, 30);
}

type RawLineDirection = { entiteitnummer?: string; lijnnummer?: string; richting?: string };
type RawPassage = {
  doorkomstId?: string;
  haltenummer?: string;
  dienstregelingTijdstip?: string;
  "real-timeTijdstip"?: string;
  doorkomstTijdstip?: string;
  predictionStatussen?: string[];
  status?: string;
};
type RawRide = { ritnummer?: string; bestemming?: string; plaatsBestemming?: string; doorkomsten?: RawPassage[] };
type RawLine = { entiteitnummer?: string; lijnnummer?: string; lijnnummerPubliek?: string };

/** "2026-12-11T16:22:00" in Brussel naar een instant. */
function wallClock(value: string | undefined): Date | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(value ?? "");
  if (!match) return null;
  const ymd = parseYMD(match[1]);
  if (!ymd) return null;
  const at = brusselsWallClockMinutes(ymd, Number(match[2]) * 60 + Number(match[3]));
  return new Date(at.getTime() + Number(match[4] ?? 0) * 1000);
}

type Live = { at: Date | null; realtime: boolean; cancelled: boolean };

/**
 * De ritten van `from` naar `to` op `date`, vanaf vijf minuten geleden. `from`
 * en `to` zijn sleutels (`3_303227`); `lineSide` zegt van welke kant de lijnen
 * komen (die van de gebruiker, niet het station).
 */
export async function busRides(
  from: string[],
  to: string[],
  lineSide: "from" | "to",
  date?: string,
): Promise<AppBusRides> {
  if (!busAvailable()) return { rides: [], unavailable: true };
  const day = date && parseYMD(date) ? date : ymdKey(brusselsYMD(new Date()));
  const fromSet = new Set(from.map((key) => key.split("_")[1]));
  const toSet = new Set(to.map((key) => key.split("_")[1]));
  const own = lineSide === "from" ? from : to;

  // 1. De lijnrichtingen aan de halte van de gebruiker.
  const directions = new Map<string, { entity: string; line: string; direction: string }>();
  const lists = await Promise.all(
    own.map((key) => {
      const [entity, stop] = key.split("_");
      return dl<{ lijnrichtingen?: RawLineDirection[] }>(`${KERN}/haltes/${entity}/${stop}/lijnrichtingen`, DAY);
    }),
  );
  if (lists.every((list) => list === null)) return { rides: [], unavailable: true };
  for (const list of lists) {
    for (const item of list?.lijnrichtingen ?? []) {
      if (!item.entiteitnummer || !item.lijnnummer || (item.richting !== "HEEN" && item.richting !== "TERUG")) continue;
      directions.set(`${item.entiteitnummer}_${item.lijnnummer}_${item.richting}`, {
        entity: item.entiteitnummer,
        line: item.lijnnummer,
        direction: item.richting,
      });
    }
  }
  const lineDirections = [...directions.values()].slice(0, 16);

  // 2. Hun dienstregeling van die dag, de realtime doorkomsten aan beide kanten,
  // en de publieke lijnnummers, tegelijk.
  const lineKeys = [...new Set(lineDirections.map((item) => `${item.entity}_${item.line}`))];
  const [schedules, live, lines] = await Promise.all([
    Promise.all(
      lineDirections.map((item) =>
        dl<{ ritDoorkomsten?: RawRide[] }>(
          `${KERN}/lijnen/${item.entity}/${item.line}/lijnrichtingen/${item.direction}/dienstregelingen?datum=${day}`,
          3 * 3600,
        ),
      ),
    ),
    dl<{ halteDoorkomstenLijst?: { halteDoorkomsten?: { haltenummer?: string; doorkomsten?: RawPassage[] }[] }[] }>(
      `${KERN}/haltes/lijst/${[...new Set([...from, ...to])].join("_")}/real-time?maxAantalDoorkomsten=30`,
      30,
    ),
    lineKeys.length > 0 ? dl<{ lijnen?: RawLine[] }>(`${KERN}/lijnen/lijst/${lineKeys.join("_")}`, DAY) : null,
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
  const names = await stopNames([...new Set([...from, ...to])]);

  // 3. Elke rit die eerst `from` en daarna `to` aandoet.
  const since = Date.now() - 5 * 60_000;
  const rides: AppBusRide[] = [];
  lineDirections.forEach((item, index) => {
    for (const ride of schedules[index]?.ritDoorkomsten ?? []) {
      const passages = ride.doorkomsten ?? [];
      let start: RawPassage | null = null;
      for (const passage of passages) {
        const stop = passage.haltenummer ?? "";
        if (fromSet.has(stop)) start = passage;
        else if (start && toSet.has(stop)) {
          const ride1 = toRide(item, ride, start, passage, liveById, publicNumber, names);
          if (ride1 && Date.parse(ride1.departs) >= since) rides.push(ride1);
          break;
        }
      }
    }
  });
  rides.sort((a, b) => Date.parse(a.departs) - Date.parse(b.departs));
  return { rides: rides.slice(0, 80), unavailable: false };
}

function toRide(
  item: { entity: string; line: string; direction: string },
  ride: RawRide,
  start: RawPassage,
  end: RawPassage,
  liveById: Map<string, Live>,
  publicNumber: Map<string, string>,
  names: Map<string, string>,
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
  const fromName = names.get(start.haltenummer ?? "") ?? "";
  const toName = names.get(end.haltenummer ?? "") ?? "";
  return {
    id: `${departsPlanned.toISOString().slice(0, 10)}_${item.entity}_${item.line}_${item.direction}_${ride.ritnummer ?? ""}`,
    line: publicNumber.get(`${item.entity}_${item.line}`) ?? item.line,
    headsign: ride.plaatsBestemming || ride.bestemming || "",
    from: fromName,
    to: toName,
    departs: departs.toISOString(),
    departsPlanned: departsPlanned.toISOString(),
    arrives: arrives.toISOString(),
    arrivesPlanned: arrivesPlanned.toISOString(),
    realtime: Boolean(startLive?.realtime),
    cancelled: Boolean(startLive?.cancelled || endLive?.cancelled),
  };
}

/** De volledige namen van haltes ("Leuven Station perron 9"), een dag in de cache. */
async function stopNames(keys: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (keys.length === 0) return names;
  const body = await dl<{ haltes?: RawStop[] }>(`${KERN}/haltes/lijst/${keys.join("_")}`, DAY);
  for (const stop of body?.haltes ?? []) {
    const name = stop.omschrijvingLang || stop.omschrijving;
    if (stop.haltenummer && name) names.set(stop.haltenummer, name);
  }
  return names;
}
