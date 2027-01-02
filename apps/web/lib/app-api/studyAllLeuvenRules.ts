/**
 * De schakelaar van Heel Leuven (2 januari 2027), het eiland van iedereen die vandaag blokt: aan of
 * uit, met een laatste dag. Geen `server-only` en geen databank, want het formulier rekent er ook mee.
 *
 * **Standaard uit**: zonder rij, of met iets wat geen geldige instelling is, bestaat het voor niemand.
 */
export type AllLeuvenConfig = {
  on: boolean;
  /** De laatste dag dat het er staat, `yyyy-mm-dd` in Brussel; `null` is tot iemand het uitzet. */
  until: string | null;
};

export const DEFAULT_ALL_LEUVEN: AllLeuvenConfig = { on: false, until: null };

/** Een dag die bestaat: `2027-02-30` is er geen. */
export function cleanDay(raw: unknown): string | null {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const at = new Date(`${raw}T12:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(raw) ? raw : null;
}

export function parseAllLeuven(raw: unknown): AllLeuvenConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_ALL_LEUVEN;
  const value = raw as Record<string, unknown>;
  // Een einddag die niet te lezen is, mag het niet voor altijd aan laten staan.
  if (value.until != null && cleanDay(value.until) === null) return DEFAULT_ALL_LEUVEN;
  return { on: value.on === true, until: cleanDay(value.until) };
}

/** Of het er op deze dag (`yyyy-mm-dd` in Brussel) staat; de laatste dag telt mee. */
export function allLeuvenActive(config: AllLeuvenConfig, today: string): boolean {
  return config.on && (config.until === null || today <= config.until);
}
