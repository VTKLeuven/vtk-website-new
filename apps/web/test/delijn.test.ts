import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { addressStops, busRides, stationStops, walkMinutes } from "@/lib/delijn";

/**
 * De bus bij "Naar huis". De vormen hieronder zijn ingekort maar letterlijk die
 * van de Kern- en Zoek-API van De Lijn (december 2026): een doorkomst zonder
 * haltenummer in de realtime lijst, `real-timeTijdstip` in plaats van wat de spec
 * `doorkomstTijdstip` noemt.
 */

const KERN = "https://api.delijn.be/DLKernOpenData/api/v1";
const FOOT = "https://routing.openstreetmap.de/routed-foot";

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
  [`${KERN}/haltes/3/303135/lijnrichtingen`]: {
    lijnrichtingen: [
      { entiteitnummer: "3", lijnnummer: "2", richting: "TERUG" },
      { entiteitnummer: "3", lijnnummer: "2", richting: "HEEN" },
    ],
  },
  [`${KERN}/lijnen/3/2/lijnrichtingen/TERUG/dienstregelingen?datum=2026-12-11`]: {
    ritDoorkomsten: [
      {
        ritnummer: "200",
        bestemming: "Leuven Engels Plein",
        plaatsBestemming: "Leuven Engels Plein",
        doorkomsten: [
          { doorkomstId: "2026-12-11_3002_200_05_303226", haltenummer: "303226", dienstregelingTijdstip: "2026-12-11T16:19:00" },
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
  [`${KERN}/haltes/lijst/3_303227_3_303228_3_303135/real-time?maxAantalDoorkomsten=20`]: {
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
  [`${KERN}/haltes/3/303226/lijnrichtingen`]: {
    lijnrichtingen: [{ entiteitnummer: "3", lijnnummer: "2", richting: "TERUG" }],
  },
  [`${KERN}/lijnen/lijst/3_2`]: {
    lijnen: [{ entiteitnummer: "3", lijnnummer: "2", lijnnummerPubliek: "2" }],
  },
  [`${KERN}/haltes/lijst/3_303227_3_303228_3_303135`]: {
    haltes: [
      { haltenummer: "303226", omschrijving: "Celestijnenlaan", omschrijvingLang: "Heverlee Celestijnenlaan" },
      { haltenummer: "303227", omschrijving: "Kantineplein", omschrijvingLang: "Heverlee Kantineplein" },
      { haltenummer: "303135", omschrijving: "Station perron 9", omschrijvingLang: "Leuven Station perron 9" },
    ],
  },
  [`${KERN}/haltes/indebuurt/50.8609,4.6863?radius=800&maxAantalHaltes=50`]: {
    haltes: [
      { id: "303227", naam: "Heverlee Kantineplein", afstand: 120, geoCoordinaat: { latitude: 50.86086, longitude: 4.68635 }, links: [{ url: `${KERN}/haltes/3/303227` }] },
      { id: "303228", naam: "Heverlee Kantineplein", afstand: 130, geoCoordinaat: { latitude: 50.86075, longitude: 4.68625 }, links: [{ url: `${KERN}/haltes/3/303228` }] },
      { id: "303226", naam: "Heverlee Celestijnenlaan", afstand: 470, geoCoordinaat: { latitude: 50.86406, longitude: 4.68076 }, links: [{ url: `${KERN}/haltes/3/303226` }] },
      { id: "303999", naam: "Heverlee Ver weg", afstand: 640, geoCoordinaat: { latitude: 50.86, longitude: 4.67 }, links: [{ url: `${KERN}/haltes/3/303999` }] },
    ],
  },
  // De wandeltijd langs de straat, in seconden (OSRM, voetganger).
  [`${FOOT}/table/v1/foot/4.6863,50.8609;4.68635,50.86086;4.68625,50.86075;4.68076,50.86406;4.67000,50.86000?sources=0&annotations=duration`]: {
    code: "Ok",
    durations: [[0, 70, 75, 420, 900]],
  },
  [`${KERN}/haltes/indebuurt/50.8823,4.7159?radius=500&maxAantalHaltes=50`]: {
    haltes: [
      { id: "303135", naam: "Leuven Station perron 9", afstand: 130, links: [{ rel: "real-time", url: `${KERN}/haltes/3/303135/real-time` }] },
      { id: "304909", naam: "Leuven Station perron 15", afstand: 281, links: [{ rel: "real-time", url: `${KERN}/haltes/3/304909/real-time` }] },
      { id: "303070", naam: "Leuven Kleine Gevangenis", afstand: 292, links: [{ rel: "real-time", url: `${KERN}/haltes/3/303070/real-time` }] },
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
  it("neemt per rit de halte waar je het laatst weg moet, met de wandeltijd", async () => {
    const walk = await addressStops(50.86086, 4.6863, 10);
    expect([...walk.entries()]).toEqual([
      ["3_303227", 5],
      ["3_303228", 5],
      ["3_303226", 10],
    ]);
    const result = await busRides({ keys: [...walk.keys()], walk }, { keys: ["3_303135"] }, "2026-12-11");
    expect(result.unavailable).toBe(false);
    expect(result.rides).toHaveLength(1);
    const [ride] = result.rides;
    // Celestijnenlaan (10 min) heeft geen lijn die Kantineplein (5 min) niet heeft: die valt weg.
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
      walk: 5,
    });
    expect(ride.id).toBe("2026-12-11_3_2_TERUG_200");
    // Om de rit op de kaart terug te vinden: dag, lijnrichting, rit, in- en uitstap.
    expect(ride.ref).toBe("2026-12-11~3~2~TERUG~200~303227~303135");
  });

  it("vraagt een verre halte niet op wanneer een dichtere dezelfde lijnen heeft", async () => {
    const walk = await addressStops(50.86086, 4.6863, 10);
    await busRides({ keys: [...walk.keys()], walk }, { keys: ["3_303135"] }, "2026-12-11");
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => url.includes("/real-time?") && url.includes("303226"))).toBe(false);
  });

  it("rekent zonder router ruim: de helft om, 72 m per minuut, en drie minuten marge", () => {
    expect(walkMinutes(120)).toBe(6);
    expect(walkMinutes(600)).toBe(16);
    expect(walkMinutes(10)).toBe(4);
  });

  it("valt terug op vogelvlucht als de router niet antwoordt", async () => {
    const real = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url) =>
      String(url).startsWith(FOOT) ? new Response("{}", { status: 503 }) : real(url),
    );
    const walk = await addressStops(50.86086, 4.6863, 10);
    expect([...walk.entries()]).toEqual([
      ["3_303227", 6],
      ["3_303228", 6],
    ]);
  });

  it("geeft unavailable zonder sleutel, zonder De Lijn te vragen", async () => {
    vi.stubEnv("DELIJN_API_KEY", "");
    const result = await busRides({ keys: ["3_303227"] }, { keys: ["3_303135"] }, "2026-12-11");
    expect(result).toEqual({ rides: [], unavailable: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("neemt de haltes van een station: dichtbij, of verder met Station in de naam", async () => {
    expect(await stationStops(50.88228, 4.715866)).toEqual(["3_303135", "3_304909"]);
  });
});
