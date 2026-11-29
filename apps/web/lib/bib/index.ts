import "server-only";

import { almaStatus } from "@/lib/alma";
import type { AlmaHoursKind, AlmaWindow } from "@/lib/alma/parse";
import { brusselsYMD, isoWeekKey, shiftYMD } from "@/lib/brussels";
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
 * telefoons er ook kijken. De uren van volgende week (voor "morgen 08:30" op
 * zondag) een uur. Lukt het niet, dan krijgt elke bib `unavailable`.
 *
 * KURT kent zijn eigen nummers; die staan hieronder naast de afkorting.
 */

export const LIBRARIES = [
  { id: "cba", kurt: 1, name: "Campusbibliotheek Arenberg", nameEn: "Arenberg Campus Library", shortName: "CBA" },
  { id: "agora", kurt: 10, name: "Leercentrum AGORA", nameEn: "AGORA Learning Centre", shortName: "AGORA" },
  { id: "mgas", kurt: 2, name: "Leercentrum Désiré Collen", nameEn: "Désiré Collen Learning Centre", shortName: "Gasthuisberg" },
  { id: "lbib", kurt: 3, name: "Erasmushuis", nameEn: "Erasmushuis", shortName: "Erasmushuis" },
  { id: "fbib", kurt: 9, name: "Bibliotheek Wijsbegeerte", nameEn: "Philosophy Library", shortName: "FBIB" },
  { id: "rbib", kurt: 26, name: "Bibliotheek Rechtsgeleerdheid", nameEn: "Law Library", shortName: "RBIB" },
  { id: "gbib", kurt: 11, name: "Maurits Sabbe", nameEn: "Maurits Sabbe Library", shortName: "Maurits Sabbe" },
  { id: "ebib", kurt: 7, name: "Bibliotheek Economie en Bedrijfswetenschappen", nameEn: "Economics and Business Library", shortName: "EBIB" },
  { id: "pbib", kurt: 16, name: "Bibliotheek Psychologie en Pedagogische Wetenschappen", nameEn: "Psychology and Educational Sciences Library", shortName: "PBIB" },
  { id: "sbib", kurt: 12, name: "Bibliotheek Sociale Wetenschappen", nameEn: "Social Sciences Library", shortName: "SBIB" },
] as const;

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

/**
 * Eén bibliotheek uit de ruwe gegevens. `nextWeek` zijn de uren van volgende
 * week voor deze bib, zodat zondag "morgen 08:30" kan zeggen in plaats van
 * "gesloten".
 */
export function toLibrary(
  entry: (typeof LIBRARIES)[number],
  raw: RawLibrary | undefined,
  nextWeek: RawWeek | undefined,
  now: Date,
  locale: AppLocale,
): AppLibrary {
  const base = {
    id: entry.id,
    name: locale === "en" ? entry.nameEn : entry.name,
    shortName: entry.shortName,
    kurtUrl: `${KURT}/locations/${entry.kurt}`,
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
      unavailable: true,
    };
  }

  const days = [...parseWeek(raw.hours), ...parseWeek(nextWeek)];
  const known = days.some((day) => day.windows.length > 0);
  const status = known
    ? almaStatus([{ kind: "open", days }], now, locale)
    : { openNow: false, detail: locale === "en" ? "Hours unknown" : "Uren niet bekend", today: [] };
  // AGORA is open tot 24.00; "tot 00:00" leest als een fout.
  if (status.openNow && /00:00$/.test(status.detail)) status.detail = locale === "en" ? "until midnight" : "tot middernacht";

  return {
    ...base,
    occupancy: count(raw.occupancy),
    capacity: count(raw.zitjes) || null,
    ...status,
    unavailable: false,
  };
}

export async function loadLibraries(locale: AppLocale, now = new Date()): Promise<AppLibraries> {
  // De week ná vandaag, zoals de bib ze nummert: ISO-week en ISO-jaar.
  const [year, week] = isoWeekKey(shiftYMD(brusselsYMD(now), 7)).split("-W");
  const [all, next] = await Promise.all([
    fetchJson<RawLibrary[]>(`${API}/`, 60),
    fetchJson<Record<string, RawWeek>>(`${API}/hours/${week}/${year}`, 3600),
  ]);
  const byId = new Map((Array.isArray(all) ? all : []).map((raw) => [String(raw.afk), raw]));

  return {
    libraries: LIBRARIES.map((entry) => {
      const raw = byId.get(entry.id);
      const nextWeek = raw && next && typeof next === "object" ? next[String(raw.id)] : undefined;
      return toLibrary(entry, raw, nextWeek, now, locale);
    }),
  };
}
