import 'server-only';

import { prisma } from '@vtk/db';
import { deleteObject, listObjectKeys, putObject } from '@/lib/storage';
import { stopsTheRun, type ProvincieClient } from './fetch';
import { provincieImageToJpeg } from './image-file';
import {
  MAX_IMAGE_BYTES,
  PROVINCIE_IMAGE_PREFIX,
  imageKeyFor,
  imagePlan,
  mayDownloadMore,
  referencedSources,
  vanishedImages,
} from './images';
import type { ProvincieImageSyncState } from './schedule';

/**
 * De foto's van de provincie in onze bucket zetten, na de catalogus en binnen
 * hetzelfde slot (`sync.ts`). Wat beslist wordt, staat in `images.ts`; dit is
 * het uitvoeren.
 *
 * Elke foto is één aanvraag bij de provincie, met dezelfde pauze ervoor als
 * elke pagina van de catalogus. Al de rest (nakijken wat er in de bucket staat,
 * opruimen) gebeurt enkel bij ons.
 */

/** De bucket, in te pluggen zodat de tests geen S3 nodig hebben. */
export type ImageBucket = {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  remove(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
};

export const s3ImageBucket: ImageBucket = {
  put: putObject,
  remove: deleteObject,
  list: listObjectKeys,
};

export type ImageSyncProgress = { done: number; total: number };

function message(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 300);
}

export async function syncProvincieImages(input: {
  client: ProvincieClient;
  now: Date;
  limits: { maxDownloads: number; budgetMs: number };
  /** Het begin van de ronde, op `clock`: het tijdsbudget telt de catalogus mee. */
  startedAt: number;
  bucket?: ImageBucket;
  clock?: () => number;
  /** Verlengt het slot; `false` = het slot is niet meer van ons, stop. */
  heartbeat?: (progress: ImageSyncProgress) => Promise<boolean>;
  /** Enkel voor de integratietest: artikels op het begin van hun ID, foto's op dat stuk in hun bron. */
  scope?: { idPrefix: string };
}): Promise<ProvincieImageSyncState> {
  const bucket = input.bucket ?? s3ImageBucket;
  const clock = input.clock ?? Date.now;
  const scope = input.scope;

  // Wat de aanwezige artikels noemen. Een artikel met `missingSince` telt niet:
  // het staat nergens meer te zien, en komt het terug, dan noemt het zijn
  // foto's opnieuw (en binnen de week staan ze er nog).
  const items = await prisma.provincieItem.findMany({
    where: { missingSince: null, ...(scope ? { rentMagicId: { startsWith: scope.idPrefix } } : {}) },
    orderBy: [{ categoryName: 'asc' }, { name: 'asc' }],
    select: { imageSources: true },
  });
  const referenced = referencedSources(items.map((item) => item.imageSources ?? []));

  let stored = await prisma.provincieImage.findMany({
    where: scope ? { source: { contains: scope.idPrefix } } : undefined,
    select: { id: true, source: true, key: true, unreferencedSince: true },
  });

  // Staat elke kopie er nog? Eén lijst van `provincie/`, bij ons en niet bij de
  // provincie. Lukt die niet, dan gaan we ervan uit dat alles er nog is.
  let bucketKeys: Set<string> | null = null;
  try {
    bucketKeys = new Set(await bucket.list(PROVINCIE_IMAGE_PREFIX));
  } catch (error) {
    console.warn("[provincie] bucket niet te lezen, foto's niet nagekeken:", message(error));
  }
  const vanished = vanishedImages(stored, bucketKeys);
  if (vanished.length > 0) {
    await prisma.provincieImage.deleteMany({ where: { id: { in: vanished.map((row) => row.id) } } });
    const gone = new Set(vanished.map((row) => row.id));
    stored = stored.filter((row) => !gone.has(row.id));
  }

  const plan = imagePlan({ referenced, stored, now: input.now });
  if (plan.rereferenced.length > 0) {
    await prisma.provincieImage.updateMany({
      where: { id: { in: plan.rereferenced.map((row) => row.id) } },
      data: { unreferencedSince: null },
    });
  }
  if (plan.unreferenced.length > 0) {
    await prisma.provincieImage.updateMany({
      where: { id: { in: plan.unreferenced.map((row) => row.id) } },
      data: { unreferencedSince: input.now },
    });
  }

  // Eerst uit de bucket, dan de rij: mislukt het eerste, dan blijft de rij en
  // probeert de volgende ronde het opnieuw. Een key die al weg is, is geen fout.
  let removed = 0;
  for (const row of plan.remove) {
    try {
      await bucket.remove(row.key);
      await prisma.provincieImage.delete({ where: { id: row.id } });
      removed += 1;
    } catch (error) {
      console.warn('[provincie] foto niet weggehaald:', row.key, message(error));
    }
  }

  let attempted = 0;
  let downloaded = 0;
  let failed = 0;
  let stopped: string | null = null;
  for (const source of plan.download) {
    if (!mayDownloadMore({ attempted, startedAt: input.startedAt, now: clock(), limits: input.limits })) break;
    if (input.heartbeat && !(await input.heartbeat({ done: attempted, total: plan.download.length }))) {
      stopped = 'Het slot van de sync liep af; de rest volgt bij de volgende ronde.';
      break;
    }
    const key = imageKeyFor(source);
    if (!key) {
      failed += 1;
      continue;
    }

    attempted += 1;
    let bytes: Buffer;
    try {
      ({ bytes } = await input.client.getImage(source, MAX_IMAGE_BYTES));
    } catch (error) {
      if (stopsTheRun(error)) {
        // Geen verbinding, te veel aanvragen of een fout bij hen: niets meer
        // vragen tot de volgende ronde.
        stopped = message(error);
        break;
      }
      failed += 1;
      console.warn('[provincie] foto overgeslagen:', message(error));
      continue;
    }

    let jpeg: Awaited<ReturnType<typeof provincieImageToJpeg>>;
    try {
      jpeg = await provincieImageToJpeg(bytes);
    } catch (error) {
      failed += 1;
      console.warn('[provincie] foto niet te lezen, overgeslagen:', new URL(source).pathname, message(error));
      continue;
    }

    try {
      await bucket.put(key, jpeg.body, 'image/jpeg');
    } catch (error) {
      // Onze bucket, niet de provincie: verder vragen heeft dan geen zin.
      stopped = `Bucket: ${message(error)}`;
      break;
    }

    try {
      const data = { key, sizeBytes: jpeg.body.length, width: jpeg.width, height: jpeg.height, unreferencedSince: null };
      await prisma.provincieImage.upsert({ where: { source }, create: { source, ...data }, update: data });
      downloaded += 1;
    } catch (error) {
      failed += 1;
      console.warn('[provincie] foto niet bewaard:', key, message(error));
    }
  }

  return {
    referenced: referenced.length,
    stored: plan.kept.length + downloaded,
    downloaded,
    kept: plan.kept.length,
    removed,
    failed,
    pending: plan.download.length - downloaded,
    healed: vanished.length,
    requests: attempted,
    stopped,
  };
}
