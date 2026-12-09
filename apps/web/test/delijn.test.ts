import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { busRides, searchBusStops, stationStops } from "@/lib/delijn";

/**
 * De bus bij "Naar huis". De vormen hieronder zijn ingekort maar letterlijk die
 * van de Kern- en Zoek-API van De Lijn (december 2026): een doorkomst zonder
 * haltenummer in de realtime lijst, `real-timeTijdstip` in plaats van wat de spec
 * `doorkomstTijdstip` noemt, en een zoekresultaat met lengte en breedte omgewisseld.
 */

const KERN = "https://api.delijn.be/DLKernOpenData/api/v1";

const responses: Record<string, unknown> = {
  [`${KERN}/haltes/3/303227/lijnrichtingen`]: {
    lijnrichtingen: [
      { entiteitnummer: "3", lijnnummer: "2", richting: "TERUG" },
      { entiteitnummer: "3", lijnnummer: "520", richting: "TERUG" },
    ],
  },
  [`${KERN}/haltes/3/303228/lijnrichtingen`]: {
    lijnrichtingen: [{ entiteitnummer: "3", lijnnummer: "2", richting: "HEEN" }],
  },
  [`${KERN}/lijnen/3/2/lijnrichtingen/TERUG/dienstregelingen?datum=2026-12-11`]: {
    ritDoorkomsten: [
      {
        ritnummer: "200",
        bestemming: "Leuven Engels Plein",
        plaatsBestemming: "Leuven Engels Plein",
        doorkomsten: [
          { doorkomstId: "2026-12-11_3002_200_10_303227", haltenummer: "303227", dienstregelingTijdstip: "2026-12-11T16:22:00" },
          { doorkomstId: "2026-12-11_3002_200_30_303135", haltenummer: "303135", dienstregelingTijdstip: "2026-12-11T16:36:00" },
          { doorkomstId: "2026-12-11_3002_200_40_999999", haltenummer: "999999", dienstregelingTijdstip: "2026-12-11T16:45:00" },
        ],
      },
      {
        // Al lang weg: valt buiten "vanaf vijf minuten geleden".
        ritnummer: "190",
        doorkomsten: [
          { doorkomstId: "2026-12-11_3002_190_10_303227", haltenummer: "303227", dienstregelingTijdstip: "2026-12-11T15:12:00" },
          { doorkomstId: "2026-12-11_3002_190_30_303135", haltenummer: "303135", dienstregelingTijdstip: "2026-12-11T15:26:00" },
        ],
      },
    ],
  },
  [`${KERN}/lijnen/3/2/lijnrichtingen/HEEN/dienstregelingen?datum=2026-12-11`]: {
    // De andere richting: komt eerst aan het station en dan pas op campus.
    ritDoorkomsten: [
      {
        ritnummer: "201",
        doorkomsten: [
          { doorkomstId: "x1", haltenummer: "303135", dienstregelingTijdstip: "2026-12-11T16:30:00" },
          { doorkomstId: "x2", haltenummer: "303228", dienstregelingTijdstip: "2026-12-11T16:50:00" },
        ],
      },
    ],
  },
  [`${KERN}/lijnen/3/520/lijnrichtingen/TERUG/dienstregelingen?datum=2026-12-11`]: {
    // Rijdt niet langs het station.
    ritDoorkomsten: [
      { ritnummer: "7", doorkomsten: [{ doorkomstId: "y1", haltenummer: "303227", dienstregelingTijdstip: "2026-12-11T16:25:00" }] },
    ],
  },
  [`${KERN}/haltes/lijst/3_303227_3_303228_3_303135/real-time?maxAantalDoorkomsten=30`]: {
    halteDoorkomstenLijst: [
      {
        halteDoorkomsten: [
          {
            haltenummer: "303227",
            doorkomsten: [
              {
                doorkomstId: "2026-12-11_3002_200_10_303227",
                lijnnummer: 2,
                dienstregelingTijdstip: "2026-12-11T16:22:00",
                "real-timeTijdstip": "2026-12-11T16:24:30",
                predictionStatussen: ["REALTIME"],
              },
            ],
          },
        ],
      },
    ],
  },
  [`${KERN}/lijnen/lijst/3_2_3_520`]: {
    lijnen: [
      { entiteitnummer: "3", lijnnummer: "2", lijnnummerPubliek: "2" },
      { entiteitnummer: "3", lijnnummer: "520", lijnnummerPubliek: "520" },
    ],
  },
  [`${KERN}/haltes/lijst/3_303227_3_303228_3_303135`]: {
    haltes: [
      { haltenummer: "303227", omschrijving: "Kantineplein", omschrijvingLang: "Heverlee Kantineplein" },
      { haltenummer: "303135", omschrijving: "Station perron 9", omschrijvingLang: "Leuven Station perron 9" },
    ],
  },
  [`${KERN}/haltes/indebuurt/50.88228,4.71587?radius=500&maxAantalHaltes=50`]: {
    haltes: [
      { id: "303135", naam: "Leuven Station perron 9", afstand: 130, links: [{ rel: "real-time", url: `${KERN}/haltes/3/303135/real-time` }] },
      { id: "304909", naam: "Leuven Station perron 15", afstand: 281, links: [{ rel: "real-time", url: `${KERN}/haltes/3/304909/real-time` }] },
      { id: "303070", naam: "Leuven Kleine Gevangenis", afstand: 292, links: [{ rel: "real-time", url: `${KERN}/haltes/3/303070/real-time` }] },
    ],
  },
  "https://api.delijn.be/DLZoekOpenData/v1/zoek/haltes/kantineplein?maxAantalHits=40": {
    haltes: [
      { entiteitnummer: "3", haltenummer: "303228", omschrijving: "Heverlee Kantineplein", geoCoordinaat: { latitude: 4.68635, longitude: 50.86086 } },
      { entiteitnummer: "3", haltenummer: "303227", omschrijving: "Heverlee Kantineplein", geoCoordinaat: { latitude: 4.68625, longitude: 50.86075 } },
    ],
  },
};

beforeEach(() => {
  vi.stubEnv("DELIJN_API_KEY", "test");
  vi.useFakeTimers({ toFake: ["Date"] });
  // Vrijdag 11 december 2026, 16:10 in Brussel.
  vi.setSystemTime(new Date("2026-12-11T15:10:00Z"));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const body = responses[url];
      return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response("{}", { status: 404 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("De Lijn", () => {
  it("vindt de bus van de halte naar het station, met realtime en de vertraging tot aan de eindhalte", async () => {
    const result = await busRides(["3_303227", "3_303228"], ["3_303135"], "from", "2026-12-11");
    expect(result.unavailable).toBe(false);
    expect(result.rides).toHaveLength(1);
    const [ride] = result.rides;
    expect(ride).toMatchObject({
      line: "2",
      headsign: "Leuven Engels Plein",
      from: "Heverlee Kantineplein",
      to: "Leuven Station perron 9",
      departsPlanned: "2026-12-11T15:22:00.000Z",
      departs: "2026-12-11T15:24:30.000Z",
      arrivesPlanned: "2026-12-11T15:36:00.000Z",
      // Geen realtime aan het station: de vertraging van het vertrek schuift mee.
      arrives: "2026-12-11T15:38:30.000Z",
      realtime: true,
      cancelled: false,
    });
    expect(ride.id).toBe("2026-12-11_3_2_TERUG_200");
  });

  it("geeft unavailable zonder sleutel, zonder De Lijn te vragen", async () => {
    vi.stubEnv("DELIJN_API_KEY", "");
    const result = await busRides(["3_303227"], ["3_303135"], "from", "2026-12-11");
    expect(result).toEqual({ rides: [], unavailable: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("neemt de haltes van een station: dichtbij, of verder met Station in de naam", async () => {
    expect(await stationStops(50.88228, 4.715866)).toEqual(["3_303135", "3_304909"]);
  });

  it("voegt de perrons van een halte samen onder één naam", async () => {
    expect(await searchBusStops("kantineplein")).toEqual([
      { id: "3_303228", name: "Heverlee Kantineplein", keys: ["3_303228", "3_303227"] },
    ]);
  });
});
