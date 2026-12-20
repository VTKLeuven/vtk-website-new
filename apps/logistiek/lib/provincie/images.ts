/**
 * De foto's van de provincie in onze bucket: welke key een foto krijgt, en wat
 * een sync moet ophalen, houden en weghalen. Puur, zodat de regels getest zijn
 * zonder bucket, database of netwerk; het uitvoeren staat in `image-sync.ts`.
 *
 * Een foto hoort niet bij één artikel: een set noemt haar eigen foto en die van
 * haar onderdelen, onder het ID van dat onderdeel. We werken dus per bron (de
 * URL bij RentMagic), halen elke bron één keer op, en halen ze pas weg wanneer
 * geen enkel aanwezig artikel ze nog noemt.
 */
import { createHash } from 'node:crypto';
import { RENTMAGIC_ORIGIN } from './parse';
import type { ProvincieSyncTrigger } from './schedule';

/** De map in de bucket. Staat bewust niet in `CLEANUP_PREFIXES` (apps/web): de sync ruimt zelf op. */
export const PROVINCIE_IMAGE_PREFIX = 'provincie/';

/**
 * Zo lang blijft een foto staan nadat geen aanwezig artikel ze nog noemt.
 *
 * De bucket is gedeeld tussen dev en productie, en beide lopen deze sync met een
 * eigen database. Wat de ene omgeving vandaag niet meer noemt, noemt de andere
 * tot haar volgende ronde nog wel. Een week wachten laat de andere omgeving die
 * ronde doen (en dan noemt ze de foto zelf ook niet meer), ook als ze een paar
 * nachten overslaat. Een artikel dat even wegvalt en terugkomt, houdt zo ook
 * zijn foto's zonder ze opnieuw op te halen.
 */
export const IMAGE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** Groter dan dit halen we niet op; hun foto's waren bij het bouwen 500 px en 40 kB. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/**
 * Hoeveel foto's één ronde ophaalt, en hoe lang ze daaraan mag beginnen
 * (gemeten vanaf de start van de ronde, de catalogus inbegrepen).
 *
 * - De nacht haalt alles op wat ontbreekt: de eerste keer een duizendtal foto's,
 *   na elkaar met anderhalve seconde ertussen, een halfuur. Wat dan nog
 *   ontbreekt, volgt de nacht erna.
 * - De knop wacht op het antwoord, dus ze stopt na 45 seconden en hoogstens
 *   dertig foto's: de rest volgt in de nacht. Zo blijft "Nu bijwerken" één
 *   vraag per uur die binnen een minuut klaar is, en geen duizend.
 */
export const IMAGE_LIMITS: Record<ProvincieSyncTrigger, { maxDownloads: number; budgetMs: number }> = {
  nacht: { maxDownloads: 1500, budgetMs: 50 * 60 * 1000 },
  knop: { maxDownloads: 30, budgetMs: 45 * 1000 },
};

const SHOP_IMAGE_PATH = /^\/api\/v\d+\/shop\/(items|compositions)\/([^/]+)\/image\/([^/]+)$/;

function hash(value: string, length: number): string {
  return createHash('sha256').update(value).digest('hex').slice(0, length);
}

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Een stuk van een key: enkel letters, cijfers, `-` en `_`. Een ID dat zo al
 * goed is ("011020", "i62925") blijft leesbaar; al de rest ("SET LS ACCU-1")
 * krijgt de opgeschoonde vorm plus acht tekens van een hash van het origineel,
 * zodat twee ID's die gelijk opschonen, toch twee keys krijgen.
 */
export function safeKeySegment(raw: string): string {
  const clean = raw
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  if (clean === raw && clean !== '') return clean;
  return `${clean || 'x'}-${hash(raw, 8)}`;
}

/**
 * De key van de kopie van een foto: uit de bron afgeleid, dus in elke omgeving
 * en bij elke ronde dezelfde. Een put is daardoor idempotent, en twee omgevingen
 * die dezelfde bucket delen, schrijven dezelfde foto op dezelfde plaats.
 *
 * `provincie/items/<artikel>/<foto>.jpg` en `provincie/compositions/<set>/<foto>.jpg`;
 * een pad dat we niet herkennen, `provincie/andere/<hash>.jpg`. Altijd `.jpg`:
 * de sync zet elke foto om naar JPEG. `null` voor een URL die niet van RentMagic is.
 */
export function imageKeyFor(source: string): string | null {
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return null;
  }
  if (url.origin !== RENTMAGIC_ORIGIN) return null;
  const match = url.search || url.hash ? null : SHOP_IMAGE_PATH.exec(url.pathname);
  if (!match) return `${PROVINCIE_IMAGE_PREFIX}andere/${hash(url.toString(), 24)}.jpg`;
  const [, kind, owner, image] = match;
  return `${PROVINCIE_IMAGE_PREFIX}${kind}/${safeKeySegment(decoded(owner))}/${safeKeySegment(decoded(image))}.jpg`;
}

/**
 * De bronnen die aanwezige artikels noemen, in de volgorde waarin we ze
 * ophalen: eerst de eerste foto van elk artikel (dan heeft elke kaart haar foto,
 * ook als een ronde niet alles haalt), dan de tweede, enzovoort.
 */
export function referencedSources(lists: ReadonlyArray<readonly string[]>): string[] {
  const order: string[] = [];
  const seen = new Set<string>();
  const longest = lists.reduce((max, list) => Math.max(max, list.length), 0);
  for (let index = 0; index < longest; index += 1) {
    for (const list of lists) {
      const source = list[index];
      if (source && !seen.has(source)) {
        seen.add(source);
        order.push(source);
      }
    }
  }
  return order;
}

export type StoredImage = {
  id: string;
  source: string;
  key: string;
  unreferencedSince: Date | null;
};

export type ImagePlan = {
  /** Bronnen zonder kopie, in de volgorde van `referencedSources`. */
  download: string[];
  /** Genoemd en al gekopieerd. */
  kept: StoredImage[];
  /** Weer genoemd na een tijd zonder: `unreferencedSince` terug op `NULL`. */
  rereferenced: StoredImage[];
  /** Pas niet meer genoemd: krijgt nu `unreferencedSince`. */
  unreferenced: StoredImage[];
  /** Al een week niet meer genoemd: uit de bucket en uit de tabel. */
  remove: StoredImage[];
};

/** Wat een ronde met de foto's doet. Geen enkele stap vraagt de provincie iets, behalve `download`. */
export function imagePlan(input: {
  referenced: readonly string[];
  stored: readonly StoredImage[];
  now: Date;
  retentionMs?: number;
}): ImagePlan {
  const retention = input.retentionMs ?? IMAGE_RETENTION_MS;
  const referenced = new Set(input.referenced);
  const storedSources = new Set(input.stored.map((row) => row.source));
  const plan: ImagePlan = {
    download: input.referenced.filter((source) => !storedSources.has(source)),
    kept: [],
    rereferenced: [],
    unreferenced: [],
    remove: [],
  };
  for (const row of input.stored) {
    if (referenced.has(row.source)) {
      plan.kept.push(row);
      if (row.unreferencedSince) plan.rereferenced.push(row);
    } else if (!row.unreferencedSince) {
      plan.unreferenced.push(row);
    } else if (input.now.getTime() - row.unreferencedSince.getTime() >= retention) {
      plan.remove.push(row);
    }
  }
  return plan;
}

/**
 * Rijen waarvan de kopie niet meer in de bucket staat (een andere omgeving
 * haalde ze weg, of een terugzetting van de database noemt een oude key). Die
 * rij valt weg, zodat de bron als ontbrekend telt en opnieuw opgehaald wordt.
 * Enkel met een volledige lijst van de bucket; zonder (`null`) verandert er
 * niets. Nooit andersom: een object in de bucket zonder rij is misschien van de
 * andere omgeving, en dat laten we staan.
 */
export function vanishedImages(stored: readonly StoredImage[], bucketKeys: ReadonlySet<string> | null): StoredImage[] {
  if (!bucketKeys) return [];
  return stored.filter((row) => !bucketKeys.has(row.key));
}

/**
 * Mag de ronde nog een foto beginnen? `attempted` telt elke aanvraag, ook een
 * die mislukte: het plafond is er voor de provincie, niet voor ons.
 */
export function mayDownloadMore(input: {
  attempted: number;
  startedAt: number;
  now: number;
  limits: { maxDownloads: number; budgetMs: number };
}): boolean {
  return input.attempted < input.limits.maxDownloads && input.now - input.startedAt < input.limits.budgetMs;
}
