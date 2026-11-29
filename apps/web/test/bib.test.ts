import { describe, expect, it } from "vitest";

import { LIBRARIES, parseClock, parseWeek, toLibrary, type RawLibrary } from "@/lib/bib";

/**
 * De lezer van de bibliotheken. De gegevens hieronder zijn ingekort maar
 * letterlijk overgenomen van
 * https://bib.kuleuven.be/apps/ub/blokkeninleuven/api/libraries/ (november 2026).
 * Faalt deze test na een wijziging bij de bib, vergelijk dan eerst met hun API.
 */

const CBA = LIBRARIES.find((entry) => entry.id === "cba")!;
const AGORA = LIBRARIES.find((entry) => entry.id === "agora")!;

const cbaRaw: RawLibrary = {
  id: "19",
  afk: "cba",
  url_nl: "https://bib.kuleuven.be/2bergen/cba",
  bib_url_eng: "https://bib.kuleuven.be/english/2bergen/cba",
  zitjes: 700,
  occupancy: 312,
  hours: {
    "1": { date: "20261123", begin: "8.30", einde: "22.00" },
    "5": { date: "20261127", begin: "8.30", einde: "17.30" },
    "6": { date: "20261128", begin: "9.00", einde: "13.00" },
    "7": { date: "20261129", begin: "", einde: "" },
  },
};

const agoraRaw: RawLibrary = {
  id: "1",
  afk: "agora",
  url_nl: "http://bib.kuleuven.be/agora/",
  bib_url_eng: "http://bib.kuleuven.be/english/agora/index",
  zitjes: "500",
  occupancy: 234,
  hours: { "7": { date: "20261129", begin: "08.00", einde: "24.00" } },
};

/** Een moment op de Brusselse klok (november: UTC+1). */
const brussels = (iso: string) => new Date(`${iso}+01:00`);

describe("parseClock", () => {
  it("leest de uren zoals de bib ze schrijft", () => {
    expect(parseClock("8.30")).toBe(510);
    expect(parseClock("08.00")).toBe(480);
    expect(parseClock("24.00")).toBe(1440);
    expect(parseClock("")).toBeNull();
    expect(parseClock(undefined)).toBeNull();
  });
});

describe("parseWeek", () => {
  it("aanvaardt een object per weekdag en een lege lijst", () => {
    expect(parseWeek(cbaRaw.hours)).toContainEqual({ date: "2026-11-23", windows: [{ start: 510, end: 1320 }] });
    expect(parseWeek(cbaRaw.hours)).toContainEqual({ date: "2026-11-29", windows: [] });
    expect(parseWeek([])).toEqual([]);
  });
});

describe("toLibrary", () => {
  it("geeft de bezetting, het aantal zitjes en de link naar KURT", () => {
    const library = toLibrary(CBA, cbaRaw, [], brussels("2026-11-23T14:00:00"), "nl");
    expect(library).toMatchObject({
      id: "cba",
      shortName: "CBA",
      kurtUrl: "https://kurt3.ghum.kuleuven.be/locations/1",
      imageUrl: "https://bib.kuleuven.be/2bergen/cba/home/resolveuid/2a62acebfbf84b0aa1c6eeb499eaa84f/@@images/image/large",
      occupancy: 312,
      capacity: 700,
      openNow: true,
      detail: "tot 22:00",
      unavailable: false,
    });
  });

  it("leest zitjes ook als tekst en zet de link op https", () => {
    const library = toLibrary(AGORA, agoraRaw, [], brussels("2026-11-29T12:00:00"), "en");
    expect(library.capacity).toBe(500);
    expect(library.url).toBe("https://bib.kuleuven.be/english/agora/index");
    expect(library.name).toBe("AGORA Learning Centre");
    expect(library.openNow).toBe(true);
    expect(library.detail).toBe("until midnight");
  });

  it("kijkt op zondag naar de uren van volgende week", () => {
    const nextWeek = { "1": { date: "20261130", begin: "8.30", einde: "22.00" } };
    const library = toLibrary(CBA, cbaRaw, [nextWeek], brussels("2026-11-29T12:00:00"), "nl");
    expect(library.openNow).toBe(false);
    expect(library.detail).toBe("morgen 08:30");
  });

  it("geeft de uren vanaf vandaag tot twee weken ver, in volgorde", () => {
    const nextWeek = {
      "1": { date: "20261130", begin: "8.30", einde: "22.00" },
      "7": { date: "20261206", begin: "", einde: "" },
    };
    const weekAfter = { "7": { date: "20261213", begin: "10.00", einde: "18.00" } };
    const library = toLibrary(CBA, cbaRaw, [nextWeek, weekAfter], brussels("2026-11-29T12:00:00"), "nl");
    expect(library.days).toEqual([
      { date: "2026-11-29", windows: [] },
      { date: "2026-11-30", windows: [{ start: 510, end: 1320 }] },
      { date: "2026-12-06", windows: [] },
      // 13 december is de veertiende dag na vandaag en valt erbuiten.
    ]);
  });

  it("zegt niet 'gesloten' wanneer de uren ontbreken of de bron plat ligt", () => {
    const noHours = toLibrary(CBA, { ...cbaRaw, hours: [] }, [], brussels("2026-11-23T14:00:00"), "nl");
    expect(noHours.detail).toBe("Uren niet bekend");
    const down = toLibrary(CBA, undefined, [], brussels("2026-11-23T14:00:00"), "nl");
    expect(down).toMatchObject({ unavailable: true, occupancy: null, capacity: null });
  });
});
