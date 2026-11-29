import "server-only";

import { almaStatus } from "@/lib/alma";
import type { AlmaHoursKind, AlmaWindow } from "@/lib/alma/parse";
import { brusselsYMD, isoWeekKey, shiftYMD, ymdKey } from "@/lib/brussels";
import type { AppLibraries, AppLibrary, AppLocale } from "@/lib/app-api/contract";

/**
 * De bibliotheken van KU Leuven, voor `/api/app/v1/bib`: hoe vol ze nu zitten,
 * of ze open zijn, en de link naar die bib in KURT.
 *
 * **De bron.** KU Leuven Bibliotheken heeft een kleine JSON-API achter hun
 * widget "Blokken in Leuven" (bib.kuleuven.be/apps/ub/blokkeninleuven), die
 * ook de bezettingsbalk op bv. bib.kuleuven.be/agora tekent. `api/libraries/`
 * geeft per bibliotheek de teller aan de deur (`occupancy`), het aantal
 * zitjes (`zitjes`) en de uren van deze week; `api/libraries/hours/{week}/{jaar}`
 * geeft de uren van een andere week, per numerieke id. Geen login, geen sleutel.
 *
 * Eén aanvraag voor alle bibs samen gaat door de Next data-cache met een minuut
 * `revalidate`: zo vraagt de site de bib hooguit één keer per minuut, hoeveel
 * telefoons er ook kijken. De uren van de twee weken daarna (voor "morgen 08:30"
 * op zondag, en de uren van de komende weken in de app) een uur. Lukt het niet,
 * dan krijgt elke bib `unavailable`.
 *
 * KURT kent zijn eigen nummers; die staan hieronder naast de afkorting.
 *
 * `photo` is een foto van de bib op haar eigen pagina op bib.kuleuven.be, als
 * vast pad in Plone (een `resolveuid` of het pad van de afbeelding, zonder de
 * hash die Plone aan een schaal hangt), zodat het niet breekt wanneer zij hun
 * pagina bewerken. PBIB en SBIB zitten samen in Vleminckxveld en delen de
 * tekening van dat gebouw; EBIB heeft er geen, en dan toont de app een icoon.
 */

export const LIBRARIES = [
  { id: "cba", kurt: 1, name: "Campusbibliotheek Arenberg", nameEn: "Arenberg Campus Library", shortName: "CBA", photo: "2bergen/cba/home/resolveuid/2a62acebfbf84b0aa1c6eeb499eaa84f" },
  { id: "agora", kurt: 10, name: "Leercentrum AGORA", nameEn: "AGORA Learning Centre", shortName: "AGORA", photo: "agora/afbeeldingen/startpagina/homepagina-agora-buitengevel2.jpg" },
  { id: "mgas", kurt: 2, name: "Leercentrum Désiré Collen", nameEn: "Désiré Collen Learning Centre", shortName: "Gasthuisberg", photo: "2bergen/mgas/afbeeldingen/DSC_0039.JPG" },
  { id: "lbib", kurt: 3, name: "Erasmushuis", nameEn: "Erasmushuis", shortName: "Erasmushuis", photo: "artes/erasmushuis/afbeeldingen/erasmushuis" },
  { id: "fbib", kurt: 9, name: "Bibliotheek Wijsbegeerte", nameEn: "Philosophy Library", shortName: "FBIB", photo: "fbib/afbeeldingen/boekenrekhome" },
  { id: "rbib", kurt: 26, name: "Bibliotheek Rechtsgeleerdheid", nameEn: "Law Library", shortName: "RBIB", photo: "rbib/afbeeldingen/jvd_240514_kuleuven_frc_imagebank_0303.jpg" },
  { id: "gbib", kurt: 11, name: "Maurits Sabbe", nameEn: "Maurits Sabbe Library", shortName: "Maurits Sabbe", photo: "msb/afbeeldingen/erfgoed/erfgoed.jpg" },
  { id: "ebib", kurt: 7, name: "Bibliotheek Economie en Bedrijfswetenschappen", nameEn: "Economics and Business Library", shortName: "EBIB", photo: null },
  { id: "pbib", kurt: 16, name: "Bibliotheek Psychologie en Pedagogische Wetenschappen", nameEn: "Psychology and Educational Sciences Library", shortName: "PBIB", photo: "vleminckxveld/over-bibliotheek-vleminckxveld/vlem-visual2.png" },
  { id: "sbib", kurt: 12, name: "Bibliotheek Sociale Wetenschappen", nameEn: "Social Sciences Library", shortName: "SBIB", photo: "vleminckxveld/over-bibliotheek-vleminckxveld/vlem-visual2.png" },
] as const satisfies readonly { id: string; kurt: number; name: string; nameEn: string; shortName: string; photo: string | null }[];

const ORIGIN = process.env.BIB_ORIGIN || "https://bib.kuleuven.be";
const API = `${ORIGIN}/apps/ub/blokkeninleuven/api/libraries`;
const KURT = "https://kurt3.ghum.kuleuven.be";

/** Eén dag zoals de bib hem schrijft: `{ date: "20261129", begin: "8.30", einde: "22.00" }`. */
type RawDay = { date?: unknown; begin?: unknown; einde?: unknown };
/** Een week: een object met de sleutels "1" tot "7", of een lege lijst zonder uren. */
type RawWeek = Record<string, RawDay> | RawDay[];

export type RawLibrary = {
  id?: unknown;
  afk?: unknown;
  occupancy?: unknown;
  zitjes?: unknown;
  hours?: RawWeek;
  url_nl?: unknown;
  bib_url_eng?: unknown;
};

async function fetchJson<T>(url: string, revalidate: number): Promise<T | null> {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "VTK-app (vtk.be)", Accept: "application/json" },
      next: { revalidate, tags: ["bib"] },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** "8.30" of "08.00" naar minuten sinds middernacht; "24.00" is 1440. Leeg is geen uur. */
export function parseClock(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2})[.:](\d{2})$/.exec(value.trim());
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes >= 0 && minutes <= 1440 ? minutes : null;
}

/** "20261129" naar "2026-11-29". */
function dateKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(value.trim());
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

/** De dagen van een week, elk met hooguit één venster (de bib kent geen middagpauze). */
export function parseWeek(week: RawWeek | undefined): AlmaHoursKind["days"] {
  if (!week) return [];
  const days = Array.isArray(week) ? week : Object.values(week);
  return days.flatMap((day) => {
    const date = dateKey(day?.date);
    if (!date) return [];
    const start = parseClock(day.begin);
    const end = parseClock(day.einde);
    const windows: AlmaWindow[] = start !== null && end !== null && end > start ? [{ start, end }] : [];
    return [{ date, windows }];
  });
}

function count(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(number) && number >= 0 ? Math.round(number) : null;
}

/** Zo ver vooruit gaan de uren in `days`: vandaag en de dertien dagen erna. */
export const LIBRARY_DAYS = 14;

/**
 * Eén bibliotheek uit de ruwe gegevens. `later` zijn de uren van de weken na
 * deze voor deze bib, zodat zondag "morgen 08:30" kan zeggen in plaats van
 * "gesloten", en de app de uren van de komende weken kan tonen.
 */
export function toLibrary(
  entry: (typeof LIBRARIES)[number],
  raw: RawLibrary | undefined,
  later: (RawWeek | undefined)[],
  now: Date,
  locale: AppLocale,
): AppLibrary {
  const base = {
    id: entry.id,
    name: locale === "en" ? entry.nameEn : entry.name,
    shortName: entry.shortName,
    kurtUrl: `${KURT}/locations/${entry.kurt}`,
    imageUrl: entry.photo ? `${ORIGIN}/${entry.photo}/@@images/image/large` : null,
    url:
      (locale === "en" ? (raw?.bib_url_eng as string | undefined) : (raw?.url_nl as string | undefined))?.replace(/^http:/, "https:") ??
      `${ORIGIN}/${entry.id}`,
  };
  if (!raw) {
    return {
      ...base,
      occupancy: null,
      capacity: null,
      openNow: false,
      detail: locale === "en" ? "Unavailable" : "Niet beschikbaar",
      today: [],
      days: [],
      unavailable: true,
    };
  }

  const days = [raw.hours, ...later].flatMap((week) => parseWeek(week));
  const known = days.some((day) => day.windows.length > 0);
  const status = known
    ? almaStatus([{ kind: "open", days }], now, locale)
    : { openNow: false, detail: locale === "en" ? "Hours unknown" : "Uren niet bekend", today: [] };
  // AGORA is open tot 24.00; "tot 00:00" leest als een fout.
  if (status.openNow && /00:00$/.test(status.detail)) status.detail = locale === "en" ? "until midnight" : "tot middernacht";

  // Vanaf vandaag, elke dag één keer, in volgorde; wat de bib nog niet kent, ontbreekt.
  const today = ymdKey(brusselsYMD(now));
  const last = ymdKey(shiftYMD(brusselsYMD(now), LIBRARY_DAYS - 1));
  const byDate = new Map(days.map((day) => [day.date, day.windows]));
  const upcoming = [...byDate.entries()]
    .filter(([date]) => date >= today && date <= last)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, windows]) => ({ date, windows }));

  return {
    ...base,
    occupancy: count(raw.occupancy),
    capacity: count(raw.zitjes) || null,
    ...status,
    days: upcoming,
    unavailable: false,
  };
}

export async function loadLibraries(locale: AppLocale, now = new Date()): Promise<AppLibraries> {
  // De twee weken ná deze, zoals de bib ze nummert: ISO-week en ISO-jaar.
  const weekUrl = (days: number) => {
    const [year, week] = isoWeekKey(shiftYMD(brusselsYMD(now), days)).split("-W");
    return `${API}/hours/${week}/${year}`;
  };
  const [all, ...later] = await Promise.all([
    fetchJson<RawLibrary[]>(`${API}/`, 60),
    fetchJson<Record<string, RawWeek>>(weekUrl(7), 3600),
    fetchJson<Record<string, RawWeek>>(weekUrl(14), 3600),
  ]);
  const byId = new Map((Array.isArray(all) ? all : []).map((raw) => [String(raw.afk), raw]));

  return {
    libraries: LIBRARIES.map((entry) => {
      const raw = byId.get(entry.id);
      const weeks = later.map((week) => (raw && week && typeof week === "object" ? week[String(raw.id)] : undefined));
      return toLibrary(entry, raw, weeks, now, locale);
    }),
  };
}
