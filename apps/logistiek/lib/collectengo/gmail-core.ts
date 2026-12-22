/**
 * Het pure deel van de Gmail-bron voor de Collect&Go-import: de instelling, de
 * zoekopdracht en de vraag of een mail van Collect&Go komt. Zonder netwerk en
 * zonder database, zodat de tests het rechtstreeks kunnen aanroepen.
 *
 * Waarom Gmail: iedereen bestelt met het gedeelde account op transport@vtk.be,
 * een alias van de groep logistiek@vtk.be. De bevestiging landt dus ook in de
 * mailbox van het beheerdersaccount van de Google-koppeling, dat lid is van die
 * groep, en daar leest de website al de verificatiecode van Xtra
 * (`apps/web/lib/collectgo/mailCode.ts`). Zie docs/uitleendienst.md.
 */

export const GMAIL_SETTING_KEY = 'collectengo.gmail';
export const GMAIL_STATE_KEY = 'collectengo.gmail.state';

/** Wat het team instelt in /beheer/collectengo. */
export type CollectEnGoGmailSettings = {
  enabled: boolean;
  /** Leeg = het beheerdersaccount van de Google-koppeling (`subject`). */
  mailbox: string;
  /**
   * Mails van vóór dit moment blijven liggen. Gezet bij het aanzetten, zodat
   * een bestelling die het team al plakte niet een tweede keer binnenkomt.
   */
  since: Date | null;
};

/** Wat de laatste ronde deed, voor het scherm. Geen inhoud van mails. */
export type CollectEnGoGmailState = {
  /** `internalDate` van de laatst verwerkte mail, in ms. */
  cursor: number | null;
  lastRunAt: Date | null;
  lastError: string | null;
  /**
   * De laatste vijf mails van Collect&Go die niet als bevestiging te lezen
   * waren ("datum, onderwerp"). Over rondes heen, anders verdwijnt zo'n melding
   * vijf minuten later bij de volgende ronde.
   */
  unreadable: string[];
};

export const EMPTY_GMAIL_STATE: CollectEnGoGmailState = {
  cursor: null,
  lastRunAt: null,
  lastError: null,
  unreadable: [],
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function dateOrNull(value: unknown): Date | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function readGmailSettings(value: unknown): CollectEnGoGmailSettings {
  const raw = record(value);
  return {
    enabled: raw.enabled === true,
    mailbox: typeof raw.mailbox === 'string' ? raw.mailbox.trim().toLowerCase() : '',
    since: dateOrNull(raw.since),
  };
}

export function readGmailState(value: unknown): CollectEnGoGmailState {
  const raw = record(value);
  return {
    cursor: typeof raw.cursor === 'number' && Number.isFinite(raw.cursor) ? raw.cursor : null,
    lastRunAt: dateOrNull(raw.lastRunAt),
    lastError: typeof raw.lastError === 'string' && raw.lastError ? raw.lastError : null,
    unreadable: Array.isArray(raw.unreadable)
      ? raw.unreadable.filter((item): item is string => typeof item === 'string').slice(0, 5)
      : [],
  };
}

/** Een mailadres in kleine letters, `''` voor leeg, of `null` wanneer het er geen is. */
export function normalizeMailbox(input: string): string | null {
  const value = input.trim().toLowerCase();
  if (!value) return '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
}

/**
 * Twee minuten overlap tussen twee rondes. `after:` telt in seconden en een
 * mail kan met een paar seconden vertraging in de index staan; een mail die
 * twee keer langskomt, houdt de Message-ID tegen.
 */
export const GMAIL_OVERLAP_MS = 2 * 60 * 1000;

/**
 * De zoekopdracht in Gmail. Breed (elke mail die Collect&Go of een
 * reservatienummer noemt), want het groepsadres herschrijft de afzender: na
 * `logistiek@vtk.be` staat Collect&Go enkel nog in `Reply-To` of
 * `X-Original-From`, en daar zoekt Gmail niet in. De afzender toetsen we
 * daarna op de kopregels (`isCollectEnGoSender`), voor we de mail zelf openen.
 */
export function buildGmailQuery(afterMs: number): string {
  const after = Math.max(0, Math.floor((afterMs - GMAIL_OVERLAP_MS) / 1000));
  return `{reservatienummer collectandgo "collect&go" "collect & go"} after:${after}`;
}

/** Waar de zoekopdracht begint: na de laatst verwerkte mail, en nooit vóór `since`. */
export function gmailSearchStart(settings: CollectEnGoGmailSettings, state: CollectEnGoGmailState, now: number): number {
  const since = settings.since?.getTime() ?? now;
  return Math.max(since, state.cursor ?? 0);
}

/** "Collect & Go", "collect&go" en "collectandgo.be" worden allemaal "collectandgo". */
function squash(value: string): string {
  return value.toLowerCase().replace(/&/g, 'and').replace(/[\s'"_-]+/g, '');
}

/**
 * Komt deze mail van Collect&Go? We kijken naar elke kopregel waar de echte
 * afzender kan staan: `From` bij een rechtstreekse mail, `Reply-To` en
 * `X-Original-From` wanneer een Google-groep ze doorstuurde, en `Sender`. Een
 * mail die iemand van Logistiek doorstuurde, valt er bewust buiten: die heeft
 * een andere Message-ID en zou de bestelling een tweede keer binnenhalen.
 */
export function isCollectEnGoSender(
  headers: Record<string, string | undefined>,
  filter = 'collectandgo'
): boolean {
  const needle = squash(filter || 'collectandgo');
  const lower = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value ?? '']));
  return ['from', 'reply-to', 'x-original-from', 'x-original-sender', 'sender'].some((name) =>
    squash(lower[name] ?? '').includes(needle)
  );
}

/** Een `internalDate` van Gmail (ms als string) als getal. */
export function gmailInternalDate(value: unknown): number | null {
  const ms = typeof value === 'string' ? Number.parseInt(value, 10) : typeof value === 'number' ? value : Number.NaN;
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}
