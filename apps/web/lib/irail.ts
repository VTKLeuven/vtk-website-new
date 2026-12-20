import "server-only";

import type { AppTrainConnections } from "@/lib/app-api/contract";

/**
 * De treinen van iRail (api.irail.be, de open API op de gegevens van de NMBS), voor
 * `/api/app/v1/treinen` (december 2026): Naar huis en Treinen in de app.
 *
 * De app vroeg ze tot dan rechtstreeks aan iRail. Nu eerst hier, om twee redenen:
 * - **De cache.** Op vrijdag om vijf uur vragen honderden telefoons Leuven naar
 *   Hasselt. Een vraag zonder uur ("nu") blijft dertig seconden in de Next
 *   data-cache, een vraag met een uur een minuut; iRail ziet ze zo één keer.
 * - **Een hapering.** Antwoordt iRail niet, dan geeft de site het laatste goede
 *   antwoord van dezelfde vraag dat ze nog heeft (tot een half uur oud), met
 *   `fetchedAt` erbij. De app filtert er de treinen uit die al weg zijn.
 *
 * Kan ook dat niet, dan valt de app terug op iRail zelf, en daarna op wat ze op
 * het toestel bewaarde.
 */

const IRAIL = process.env.IRAIL_ORIGIN || "https://api.irail.be/v1";
// iRail vraagt een User-Agent met wie er vraagt; niets over de gebruiker zelf.
const HEADERS = { Accept: "application/json", "User-Agent": "VTK Leuven (https://vtk.be)" };
const STALE_MS = 30 * 60_000;

export type TrainQuery = {
  from: string;
  to: string;
  /** `DDMMYY`, zoals iRail het wil. */
  date?: string;
  /** `HHMM`. */
  time?: string;
  timesel: "departure" | "arrival";
  results: number;
  lang: "nl" | "en";
};

const STATION = /^BE\.NMBS\.\d{9}$/;

/** De vraag uit de parameters van de app, of `null` als er iets niet klopt. */
export function trainQuery(params: URLSearchParams): TrainQuery | null {
  const from = params.get("van") ?? "";
  const to = params.get("naar") ?? "";
  const date = params.get("datum") ?? undefined;
  const time = params.get("tijd") ?? undefined;
  const results = Number(params.get("aantal") ?? 6);
  if (!STATION.test(from) || !STATION.test(to) || from === to) return null;
  if (date !== undefined && !/^\d{6}$/.test(date)) return null;
  if (time !== undefined && !/^\d{4}$/.test(time)) return null;
  return {
    from,
    to,
    date,
    time,
    timesel: params.get("op") === "aankomst" ? "arrival" : "departure",
    results: Number.isFinite(results) ? Math.min(Math.max(Math.round(results), 1), 12) : 6,
    lang: params.get("taal") === "en" ? "en" : "nl",
  };
}

/** Het laatste goede antwoord per vraag, voor als iRail even niet antwoordt. */
const lastGood = new Map<string, { at: number; body: AppTrainConnections }>();

export async function trainConnections(query: TrainQuery): Promise<AppTrainConnections | null> {
  const params: Record<string, string> = {
    from: query.from,
    to: query.to,
    format: "json",
    lang: query.lang,
    timesel: query.timesel,
    results: String(query.results),
    alerts: "false",
  };
  if (query.date) params.date = query.date;
  if (query.time) params.time = query.time;
  const url = `${IRAIL}/connections/?${new URLSearchParams(params).toString()}`;
  try {
    const response = await fetch(url, {
      headers: HEADERS,
      next: { revalidate: query.time ? 60 : 30, tags: ["irail"] },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error(`iRail ${response.status}`);
    const raw = (await response.json()) as { connection?: unknown[]; timestamp?: string };
    const stamp = Number(raw.timestamp);
    const body: AppTrainConnections = {
      connection: Array.isArray(raw.connection) ? raw.connection : [],
      fetchedAt: new Date(Number.isFinite(stamp) && stamp > 0 ? stamp * 1000 : Date.now()).toISOString(),
    };
    lastGood.set(url, { at: Date.now(), body });
    if (lastGood.size > 500) lastGood.delete(lastGood.keys().next().value as string);
    return body;
  } catch {
    const kept = lastGood.get(url);
    return kept && Date.now() - kept.at < STALE_MS ? kept.body : null;
  }
}
