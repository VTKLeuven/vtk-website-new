import 'server-only';

import { randomUUID } from 'node:crypto';
import { prisma } from '@vtk/db';
import { createClient, fetchCatalogue, type ClientOptions } from './fetch';
import { syncProvincieImages, type ImageBucket, type ImageSyncProgress } from './image-sync';
import { IMAGE_LIMITS } from './images';
import { missingPlan, type ParsedProvincieItem } from './parse';
import {
  mayRunNow,
  nextAllowedAt,
  readSyncState,
  shouldRunNightly,
  type ProvincieImageSyncState,
  type ProvincieSyncState,
  type ProvincieSyncTrigger,
} from './schedule';

/** De uitkomst van de laatste poging; op /beheer/provincie getoond. */
export const SYNC_STATE_KEY = 'logistiek.provincieSync';
/** Eén sync tegelijk: de nacht en de knop mogen niet allebei lopen. */
const SYNC_LOCK_KEY = 'logistiek.provincieSync.lock';
/**
 * Ruim boven de catalogus (een halve minuut bij het bouwen). De foto's daarna
 * kunnen een halfuur duren: elke foto verlengt het slot, zodat het enkel
 * vervalt wanneer een ronde echt vastloopt of het proces stopt.
 */
const LOCK_TTL_MS = 15 * 60 * 1000;

export async function readProvincieSyncState(): Promise<ProvincieSyncState> {
  const row = await prisma.setting.findUnique({ where: { key: SYNC_STATE_KEY } });
  return readSyncState(row?.value ?? null);
}

async function writeState(state: ProvincieSyncState): Promise<void> {
  const value = JSON.parse(JSON.stringify(state)) as object;
  await prisma.setting.upsert({
    where: { key: SYNC_STATE_KEY },
    create: { key: SYNC_STATE_KEY, value },
    update: { value },
  });
}

/**
 * Loopt er nu een sync? Voor het scherm: de knop zegt dan dat ze bezig is.
 */
export async function provincieSyncRunning(now = Date.now()): Promise<boolean> {
  return (await provincieSyncProgress(now)).running;
}

/**
 * Loopt er een sync, en hoe ver staan de foto's? Het slot draagt de voortgang:
 * elke foto verlengt het en schrijft ze erbij.
 */
export async function provincieSyncProgress(
  now = Date.now()
): Promise<{ running: boolean; images: ImageSyncProgress | null }> {
  const row = await prisma.setting.findUnique({ where: { key: SYNC_LOCK_KEY } });
  const value = row?.value as { until?: unknown; progress?: { done?: unknown; total?: unknown } } | null | undefined;
  const running = typeof value?.until === 'number' && value.until > now;
  const progress = value?.progress;
  const images =
    running && typeof progress?.done === 'number' && typeof progress?.total === 'number'
      ? { done: progress.done, total: progress.total }
      : null;
  return { running, images };
}

/**
 * Een lease in `Setting`, zoals `withConnectionLock` in
 * `apps/web/lib/collectgo/connection.ts`, en om dezelfde reden geen advisory
 * lock: Prisma neemt per query een andere verbinding uit de pool, en een
 * sessielock zou op een andere verbinding vrijgegeven worden dan waar hij
 * genomen werd. De lease vervalt vanzelf, zodat een gecrashte ronde niets
 * blijvend vastzet.
 */
async function withSyncLock<T>(
  run: (heartbeat: (progress?: ImageSyncProgress) => Promise<boolean>) => Promise<T>
): Promise<{ ok: true; value: T } | { ok: false }> {
  const owner = randomUUID();
  const now = Date.now();
  const value = JSON.stringify({ until: now + LOCK_TTL_MS, owner });
  const taken = await prisma.$queryRaw<Array<{ key: string }>>`
    INSERT INTO "Setting" ("key", "value", "updatedAt")
    VALUES (${SYNC_LOCK_KEY}, ${value}::jsonb, now())
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = now()
    WHERE COALESCE(("Setting"."value"->>'until')::bigint, 0) < ${now}
    RETURNING "key"`;
  if (taken.length === 0) return { ok: false };
  // Verlengt de lease, met de voortgang erbij. `false` wanneer het slot niet
  // meer van ons is (het verviel en een andere ronde nam het).
  const heartbeat = async (progress?: ImageSyncProgress) => {
    const next = JSON.stringify({ until: Date.now() + LOCK_TTL_MS, owner, ...(progress ? { progress } : {}) });
    const renewed = await prisma.$queryRaw<Array<{ key: string }>>`
      UPDATE "Setting" SET "value" = ${next}::jsonb, "updatedAt" = now()
      WHERE "key" = ${SYNC_LOCK_KEY} AND "value"->>'owner' = ${owner}
      RETURNING "key"`;
    return renewed.length > 0;
  };
  try {
    return { ok: true, value: await run(heartbeat) };
  } finally {
    await prisma.$executeRaw`
      UPDATE "Setting" SET "value" = jsonb_build_object('until', 0), "updatedAt" = now()
      WHERE "key" = ${SYNC_LOCK_KEY} AND "value"->>'owner' = ${owner}`;
  }
}

const EMPTY_IMAGES: ProvincieImageSyncState = {
  referenced: 0,
  stored: 0,
  downloaded: 0,
  kept: 0,
  removed: 0,
  failed: 0,
  pending: 0,
  healed: 0,
  requests: 0,
  stopped: null,
};

export type ProvincieSyncOutcome =
  | { status: 'done'; state: ProvincieSyncState }
  | { status: 'failed'; state: ProvincieSyncState }
  | { status: 'busy' }
  | { status: 'too-soon'; nextAt: Date | null }
  | { status: 'not-now' };

function itemData(item: ParsedProvincieItem) {
  return {
    slug: item.slug,
    name: item.name,
    subtitle: item.subtitle,
    brand: item.brand,
    categoryId: item.categoryId,
    categoryName: item.categoryName,
    subcategoryId: item.subcategoryId,
    subcategoryName: item.subcategoryName,
    warehouses: item.warehouses,
    periodPrices: item.periodPrices,
    maxPerCustomer: item.maxPerCustomer,
    maxReservationDays: item.maxReservationDays,
    imageUrl: item.imageUrl,
    itemUrl: item.itemUrl,
    description: item.description,
    imageSources: item.imageSources,
    properties: item.properties,
    attachments: item.attachments,
  };
}

/**
 * De gevonden artikels in de database zetten, en wat niet meer terugkwam markeren.
 *
 * `scope` beperkt welke bestaande rijen meetellen, op het begin van hun ID. Enkel
 * voor de integratietest, die op de gedeelde lokale database draait en de echte
 * catalogus daar niet als verdwenen mag markeren.
 */
export async function storeCatalogue(items: ParsedProvincieItem[], now: Date, scope?: { idPrefix: string }) {
  const existing = await prisma.provincieItem.findMany({
    where: scope ? { rentMagicId: { startsWith: scope.idPrefix } } : undefined,
    select: { rentMagicId: true, missingSince: true, categoryId: true },
  });
  const known = new Map(existing.map((row) => [row.rentMagicId, row]));

  let created = 0;
  let returned = 0;
  for (const item of items) {
    const before = known.get(item.rentMagicId);
    if (!before) created += 1;
    else if (before.missingSince) returned += 1;
    await prisma.provincieItem.upsert({
      where: { rentMagicId: item.rentMagicId },
      create: { rentMagicId: item.rentMagicId, ...itemData(item), firstSeenAt: now, lastSeenAt: now },
      update: { ...itemData(item), lastSeenAt: now, missingSince: null },
    });
  }

  const plan = missingPlan({
    presentIds: existing.filter((row) => row.missingSince === null).map((row) => row.rentMagicId),
    seenIds: new Set(items.map((item) => item.rentMagicId)),
    categoryOf: new Map(existing.map((row) => [row.rentMagicId, row.categoryId])),
    seenCategories: new Set(items.flatMap((item) => (item.categoryId == null ? [] : [item.categoryId]))),
  });
  const { count: missing } =
    plan.markMissing.length > 0
      ? await prisma.provincieItem.updateMany({
          where: { rentMagicId: { in: plan.markMissing }, missingSince: null },
          data: { missingSince: now },
        })
      : { count: 0 };

  return { created, returned, missing, suspicious: plan.suspicious };
}

/**
 * Eén sync, als het mag.
 *
 * - `nacht`: enkel tussen 2 en 6 uur, niet binnen 20 uur na een geslaagde ronde
 *   en niet binnen het uur na een mislukte (`schedule.ts`).
 * - `knop`: elk uur van de dag, zodra de laatste ronde een uur geleden is (D10).
 *
 * Na de catalogus de foto's (`image-sync.ts`): wat ontbreekt ophalen, tot het
 * plafond van `IMAGE_LIMITS` (de knop een handvol, de nacht alles), en wat een
 * week door niets meer genoemd wordt, uit de bucket halen.
 *
 * Een fout van de provincie gooit niet: die komt in de Setting en op het scherm.
 */
export async function runProvincieSync(
  trigger: ProvincieSyncTrigger,
  options: {
    now?: Date;
    client?: ClientOptions;
    /** De bucket voor de foto's; standaard S3 (`@vtk/storage`). */
    bucket?: ImageBucket;
    clock?: () => number;
  } = {}
): Promise<ProvincieSyncOutcome> {
  const now = options.now ?? new Date();
  const before = await readProvincieSyncState();
  if (trigger === 'nacht' && !shouldRunNightly(before, now)) return { status: 'not-now' };
  if (!mayRunNow(before, now, trigger)) return { status: 'too-soon', nextAt: nextAllowedAt(before, trigger) };

  const locked = await withSyncLock(async (heartbeat): Promise<ProvincieSyncOutcome> => {
    // Opnieuw lezen binnen het slot: wie net voor ons klaar was, telt mee.
    const current = await readProvincieSyncState();
    if (!mayRunNow(current, now, trigger)) return { status: 'too-soon', nextAt: nextAllowedAt(current, trigger) };

    const clock = options.clock ?? Date.now;
    const started = clock();
    try {
      // Eén client voor de catalogus en de foto's: dezelfde pauze tussen elke
      // aanvraag, ook tussen de laatste pagina en de eerste foto.
      const client = createClient(options.client);
      const catalogue = await fetchCatalogue(options.client, client);
      const stored = await storeCatalogue(catalogue.items, now);
      // De foto's na de catalogus. Wat daar misloopt, maakt de ronde niet
      // mislukt: de catalogus staat erin, en de foto's volgen de volgende keer.
      const images = await syncProvincieImages({
        client,
        now,
        limits: IMAGE_LIMITS[trigger],
        startedAt: started,
        bucket: options.bucket,
        clock,
        heartbeat,
      }).catch((error: unknown): ProvincieImageSyncState => {
        const message = error instanceof Error ? error.message : String(error);
        console.error('[provincie] foto\'s:', message);
        return { ...EMPTY_IMAGES, error: message.slice(0, 300) };
      });
      const state: ProvincieSyncState = {
        lastAttemptAt: now.toISOString(),
        lastSuccessAt: now.toISOString(),
        ok: true,
        trigger,
        error: null,
        categories: catalogue.categories,
        items: catalogue.items.length,
        ...stored,
        requests: catalogue.requests,
        durationMs: clock() - started,
        images,
      };
      await writeState(state);
      return { status: 'done', state };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[provincie] sync mislukt:', message);
      const state: ProvincieSyncState = {
        ...current,
        lastAttemptAt: now.toISOString(),
        ok: false,
        trigger,
        error: message.slice(0, 300),
        durationMs: clock() - started,
      };
      await writeState(state);
      return { status: 'failed', state };
    }
  });

  return locked.ok ? locked.value : { status: 'busy' };
}
