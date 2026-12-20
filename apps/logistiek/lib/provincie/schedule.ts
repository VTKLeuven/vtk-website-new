/**
 * Wanneer de catalogus van de provincie gelezen mag worden. Puur, zodat de
 * regels getest zijn zonder klok of database.
 *
 * Twee regels, allebei uit beleefdheid tegenover een API die niet van ons is
 * (D8: "rustig, één keer per nacht"):
 *
 * - na een geslaagde sync niet opnieuw binnen 20 uur, ook niet met de knop;
 * - na een mislukte niet opnieuw binnen het uur. Zonder die regel probeert de
 *   maintenance-route, die elke minuut loopt, het elke minuut opnieuw zolang hun
 *   API plat ligt.
 *
 * De nachtronde loopt enkel tussen 2 en 6 uur Brusselse tijd; de knop mag de
 * hele dag, binnen dezelfde twee regels.
 */

export const MIN_INTERVAL_MS = 20 * 60 * 60 * 1000;
export const RETRY_AFTER_FAILURE_MS = 60 * 60 * 1000;
export const NIGHT_START_HOUR = 2;
export const NIGHT_END_HOUR = 6;

/** Wat er in de `Setting` `logistiek.provincieSync` staat. Datums als ISO-tekst. */
export type ProvincieSyncState = {
  lastAttemptAt?: string;
  lastSuccessAt?: string;
  /** Uitkomst van de laatste poging. */
  ok?: boolean;
  trigger?: 'nacht' | 'knop';
  error?: string | null;
  categories?: number;
  items?: number;
  created?: number;
  /** Bij deze sync als verdwenen gemarkeerd. */
  missing?: number;
  /** Stond als verdwenen en is terug. */
  returned?: number;
  /** De sync vond veel minder dan er stond en markeerde daarom niets als verdwenen. */
  suspicious?: boolean;
  requests?: number;
  durationMs?: number;
};

function time(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Vanaf wanneer een nieuwe sync mag; `null` = nu meteen. */
export function nextAllowedAt(state: ProvincieSyncState): Date | null {
  const candidates: number[] = [];
  const success = time(state.lastSuccessAt);
  if (success !== null) candidates.push(success + MIN_INTERVAL_MS);
  const attempt = time(state.lastAttemptAt);
  if (attempt !== null && state.ok === false) candidates.push(attempt + RETRY_AFTER_FAILURE_MS);
  if (candidates.length === 0) return null;
  return new Date(Math.max(...candidates));
}

export function mayRunNow(state: ProvincieSyncState, now: Date): boolean {
  const next = nextAllowedAt(state);
  return next === null || next.getTime() <= now.getTime();
}

/** Het uur op de Brusselse klok, ook rond de omschakeling naar zomertijd. */
export function brusselsHour(now: Date): number {
  const hour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(now)
    .find((part) => part.type === 'hour')?.value;
  return Number(hour ?? '0');
}

/** Moet de maintenance-route nu de nachtronde starten? */
export function shouldRunNightly(state: ProvincieSyncState, now: Date): boolean {
  const hour = brusselsHour(now);
  if (hour < NIGHT_START_HOUR || hour >= NIGHT_END_HOUR) return false;
  return mayRunNow(state, now);
}

/** Leest wat er in de Setting staat, zonder te vertrouwen op de vorm. */
export function readSyncState(value: unknown): ProvincieSyncState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const row = value as Record<string, unknown>;
  const str = (key: string) => (typeof row[key] === 'string' ? (row[key] as string) : undefined);
  const num = (key: string) => (typeof row[key] === 'number' ? (row[key] as number) : undefined);
  const trigger = str('trigger');
  return {
    lastAttemptAt: str('lastAttemptAt'),
    lastSuccessAt: str('lastSuccessAt'),
    ok: typeof row.ok === 'boolean' ? row.ok : undefined,
    trigger: trigger === 'nacht' || trigger === 'knop' ? trigger : undefined,
    error: str('error') ?? null,
    categories: num('categories'),
    items: num('items'),
    created: num('created'),
    missing: num('missing'),
    returned: num('returned'),
    suspicious: typeof row.suspicious === 'boolean' ? row.suspicious : undefined,
    requests: num('requests'),
    durationMs: num('durationMs'),
  };
}
