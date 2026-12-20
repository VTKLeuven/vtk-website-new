/**
 * Wanneer de catalogus van de provincie gelezen mag worden. Puur, zodat de
 * regels getest zijn zonder klok of database.
 *
 * De nachtronde, uit beleefdheid tegenover een API die niet van ons is (D8:
 * "rustig, één keer per nacht"):
 *
 * - enkel tussen 2 en 6 uur Brusselse tijd;
 * - na een geslaagde sync niet opnieuw binnen 20 uur (ook niet na een
 *   geslaagde ronde met de knop);
 * - na een mislukte niet opnieuw binnen het uur. Zonder die regel probeert de
 *   maintenance-route, die elke minuut loopt, het elke minuut opnieuw zolang hun
 *   API plat ligt.
 *
 * De knop "Nu bijwerken" (D10): op elk uur van de dag, zodra de laatste ronde
 * (geslaagd of mislukt, nacht of knop) minstens een uur geleden is.
 */

export const MIN_INTERVAL_MS = 20 * 60 * 60 * 1000;
export const RETRY_AFTER_FAILURE_MS = 60 * 60 * 1000;
/** De knop: hoogstens één ronde per uur (D10). */
export const MANUAL_INTERVAL_MS = 60 * 60 * 1000;

export type ProvincieSyncTrigger = 'nacht' | 'knop';
export const NIGHT_START_HOUR = 2;
export const NIGHT_END_HOUR = 6;

/** Wat er in de `Setting` `logistiek.provincieSync` staat. Datums als ISO-tekst. */
export type ProvincieSyncState = {
  lastAttemptAt?: string;
  lastSuccessAt?: string;
  /** Uitkomst van de laatste poging. */
  ok?: boolean;
  trigger?: ProvincieSyncTrigger;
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
  /** De foto's van die ronde (`image-sync.ts`); ontbreekt voor een ronde van vóór de foto's. */
  images?: ProvincieImageSyncState;
};

/** Wat een ronde met de foto's deed. */
export type ProvincieImageSyncState = {
  /** Verschillende foto's die de aanwezige artikels noemen. */
  referenced: number;
  /** Daarvan met een kopie in de bucket, na de ronde. */
  stored: number;
  /** Nieuw opgehaald in deze ronde. */
  downloaded: number;
  /** Stonden er al en bleven staan. */
  kept: number;
  /** Uit de bucket gehaald: een week door geen enkel artikel meer genoemd. */
  removed: number;
  /** Overgeslagen: geen afbeelding, te groot, niet te lezen of niet gevonden. */
  failed: number;
  /** Nog zonder kopie na de ronde; volgen bij de volgende. */
  pending: number;
  /** Kopieën die niet meer in de bucket stonden en dus opnieuw opgehaald worden. */
  healed: number;
  /** Aanvragen bij de provincie voor foto's. */
  requests: number;
  /** Waarom de ronde vroeger stopte met ophalen (een storing bij hen, de bucket), of `null`. */
  stopped: string | null;
  /** De stap met de foto's liep vast op iets onverwachts; de catalogus is wel bijgewerkt. */
  error?: string;
};

function time(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Vanaf wanneer een nieuwe sync mag; `null` = nu meteen. Zonder `trigger` de nachtronde. */
export function nextAllowedAt(state: ProvincieSyncState, trigger: ProvincieSyncTrigger = 'nacht'): Date | null {
  if (trigger === 'knop') {
    // De laatste ronde, wat haar uitkomst ook was. `lastAttemptAt` staat er bij
    // elke ronde; `lastSuccessAt` enkel voor een Setting van vóór dat veld.
    const last = [time(state.lastAttemptAt), time(state.lastSuccessAt)].filter(
      (value): value is number => value !== null
    );
    return last.length === 0 ? null : new Date(Math.max(...last) + MANUAL_INTERVAL_MS);
  }
  const candidates: number[] = [];
  const success = time(state.lastSuccessAt);
  if (success !== null) candidates.push(success + MIN_INTERVAL_MS);
  const attempt = time(state.lastAttemptAt);
  if (attempt !== null && state.ok === false) candidates.push(attempt + RETRY_AFTER_FAILURE_MS);
  if (candidates.length === 0) return null;
  return new Date(Math.max(...candidates));
}

export function mayRunNow(state: ProvincieSyncState, now: Date, trigger: ProvincieSyncTrigger = 'nacht'): boolean {
  const next = nextAllowedAt(state, trigger);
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
    images: readImageState(row.images),
  };
}

function readImageState(value: unknown): ProvincieImageSyncState | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  const num = (key: string) => (typeof row[key] === 'number' && Number.isFinite(row[key]) ? (row[key] as number) : 0);
  return {
    referenced: num('referenced'),
    stored: num('stored'),
    downloaded: num('downloaded'),
    kept: num('kept'),
    removed: num('removed'),
    failed: num('failed'),
    pending: num('pending'),
    healed: num('healed'),
    requests: num('requests'),
    stopped: typeof row.stopped === 'string' ? row.stopped : null,
    ...(typeof row.error === 'string' ? { error: row.error } : {}),
  };
}
