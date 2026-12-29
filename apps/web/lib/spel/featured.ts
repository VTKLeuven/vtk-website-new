/**
 * Het uitgelichte spel (29 december 2026): één kaart onder Almadle, op Home en onder
 * Spelen in de app, voor een spel dat op een eigen adres staat. Het eerste is Angela
 * Unleashed. Alles op de kaart staat in een `Setting`, zodat een volgend spel enkel
 * Admin › Website › App › Spelletjes vraagt en geen update van de app.
 *
 * Geen `server-only` en geen databank: het formulier toont er al tijdens het typen de
 * kaart mee, en de tests rekenen er rechtstreeks mee.
 */

export type FeaturedGameConfig = {
  enabled: boolean;
  title: string;
  textNl: string;
  /** Leeg is de Nederlandse tekst. */
  textEn: string;
  url: string;
  /** Een geüploade omslag, of `null` voor de standaard. */
  imageKey: string | null;
};

/** Langer past niet op de kaart van een telefoon. */
export const MAX_FEATURED_TITLE = 30;
export const MAX_FEATURED_TEXT = 60;

export const DEFAULT_FEATURED: FeaturedGameConfig = {
  enabled: true,
  title: "Angela Unleashed",
  textNl: "Race door Leuven tegen je vrienden",
  textEn: "Race your friends through Leuven",
  url: "https://angela-unleashed.vtk.be/",
  imageKey: null,
};

/** Omslagen die de site zelf meebrengt, per adres van het spel. */
const OWN_COVERS: Record<string, string> = {
  "angela-unleashed.vtk.be": "/spel/angela-unleashed.webp",
};

/** Enkel een volledig https-adres; de app opent het in de browser van het toestel. */
export function cleanGameUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/** De omslag die de site zelf heeft voor dit adres, of `null`: dan toont de app een icoon. */
export function ownCover(url: string): string | null {
  const clean = cleanGameUrl(url);
  return clean ? (OWN_COVERS[new URL(clean).hostname] ?? null) : null;
}

/** Een bewaarde instelling, of wat er ook in de databank staat, als geldige config. */
export function parseFeatured(raw: unknown): FeaturedGameConfig {
  // Nooit ingesteld: Angela staat aan.
  if (!raw || typeof raw !== "object") return DEFAULT_FEATURED;
  const value = raw as Record<string, unknown>;
  const text = (key: string, max: number) => (typeof value[key] === "string" ? (value[key] as string).trim().slice(0, max) : "");
  return {
    enabled: value.enabled === true,
    title: text("title", MAX_FEATURED_TITLE),
    textNl: text("textNl", MAX_FEATURED_TEXT),
    textEn: text("textEn", MAX_FEATURED_TEXT),
    url: typeof value.url === "string" ? (cleanGameUrl(value.url) ?? "") : "",
    imageKey: typeof value.imageKey === "string" && value.imageKey ? value.imageKey : null,
  };
}

/** Wat er op de kaart staat in deze taal, of `null` wanneer ze uit staat of niet af is. */
export function featuredCard(config: FeaturedGameConfig, locale: "nl" | "en"): { title: string; text: string; url: string } | null {
  if (!config.enabled || !config.title || !config.url) return null;
  return { title: config.title, text: (locale === "en" && config.textEn) || config.textNl, url: config.url };
}
