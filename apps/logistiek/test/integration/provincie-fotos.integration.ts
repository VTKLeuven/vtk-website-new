import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@vtk/db';
import { createClient, type FetchLike } from '@/lib/provincie/fetch';
import { syncProvincieImages, type ImageBucket } from '@/lib/provincie/image-sync';
import { IMAGE_RETENTION_MS } from '@/lib/provincie/images';
import { RENTMAGIC_ORIGIN, type ParsedProvincieItem } from '@/lib/provincie/parse';
import { provincieAlternativesFor, provincieContentFor } from '@/lib/provincie/server';
import { storeCatalogue } from '@/lib/provincie/sync';

/**
 * De foto's van de provincie in onze bucket: een ronde haalt op wat ontbreekt,
 * een tweede ronde haalt niets, een foto die een ander artikel nog noemt blijft,
 * en wat een week niets meer noemt, gaat uit de bucket en de tabel.
 *
 * Met de echte database, maar zonder netwerk en zonder S3: `fetch` is
 * nagebootst (hij geeft een echte PNG terug, zodat sharp ze echt omzet) en de
 * bucket is een `Map`. Alles heeft een eigen voorvoegsel in het ID van het
 * artikel en dus in de bron van de foto, en de sync krijgt dat als scope: de
 * echte catalogus en haar foto's in de lokale database blijven onaangeroerd.
 */

const prefix = `TEST-${randomUUID().slice(0, 8)}-`;
const day = 24 * 60 * 60 * 1000;

const source = (owner: string, image: string, kind: 'items' | 'compositions' = 'items') =>
  new URL(`/api/v2/shop/${kind}/${prefix}${owner}/image/${image}`, RENTMAGIC_ORIGIN).toString();

const A1 = source('A', 'i1');
const PART = source('P', 'i2');
const B1 = source('B', 'i3');
const SET = source('SET X', 'i9', 'compositions');
const HTML = source('Z', 'html');

function item(id: string, imageSources: string[]): ParsedProvincieItem {
  return {
    rentMagicId: `${prefix}${id}`,
    slug: null,
    name: `Artikel ${id}`,
    subtitle: null,
    brand: null,
    categoryId: 1,
    categoryName: 'Geluid',
    subcategoryId: null,
    subcategoryName: null,
    warehouses: ['Leuven'],
    periodPrices: [],
    maxPerCustomer: null,
    maxReservationDays: null,
    imageUrl: imageSources[0] ?? null,
    itemUrl: `https://uitleendienst.vlaamsbrabant.be/product/details/${prefix}${id}`,
    description: `Beschrijving van ${id}\n- met een lijst`,
    imageSources,
    properties: [{ group: null, name: 'Geschikt om buiten te gebruiken', value: false }],
    attachments: [
      {
        id: '1',
        label: 'Handleiding',
        fileName: 'Handleiding.pdf',
        sizeBytes: 10,
        url: `${RENTMAGIC_ORIGIN}/Uploads/Item/Handleiding.pdf`,
      },
    ],
  };
}

class MemoryBucket implements ImageBucket {
  objects = new Map<string, { body: Buffer; contentType: string }>();
  async put(key: string, body: Buffer, contentType: string) {
    this.objects.set(key, { body, contentType });
  }
  async remove(key: string) {
    this.objects.delete(key);
  }
  async list(prefix: string) {
    return [...this.objects.keys()].filter((key) => key.startsWith(prefix));
  }
}

describe('provincie: foto’s in de bucket', () => {
  const bucket = new MemoryBucket();
  const requested: string[] = [];
  let png: Buffer;
  let ourItemId: string;

  const fetch: FetchLike = async (url) => {
    requested.push(url);
    if (url === HTML) return new Response('<html></html>', { headers: { 'content-type': 'text/html' } });
    return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } });
  };

  async function round(now: Date, limits = { maxDownloads: 100, budgetMs: 60_000 }) {
    requested.length = 0;
    return syncProvincieImages({
      client: createClient({ fetch, sleep: async () => undefined, pauseMs: 0 }),
      now,
      limits,
      startedAt: Date.now(),
      bucket,
      scope: { idPrefix: prefix },
    });
  }

  const rows = () =>
    prisma.provincieImage.findMany({ where: { source: { contains: prefix } }, orderBy: { source: 'asc' } });

  beforeAll(async () => {
    png = await sharp({ create: { width: 8, height: 6, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } })
      .png()
      .toBuffer();
    ourItemId = randomUUID();
    await prisma.uitleenItem.create({ data: { id: ourItemId, name: `${prefix}luidspreker` } });
  });

  afterAll(async () => {
    await prisma.provincieImage.deleteMany({ where: { source: { contains: prefix } } });
    await prisma.provincieItem.deleteMany({ where: { rentMagicId: { startsWith: prefix } } });
    await prisma.uitleenItem.deleteMany({ where: { id: ourItemId } });
  });

  it('haalt elke foto één keer op, ook een die twee artikels delen', async () => {
    const now = new Date('2026-12-21T02:00:00Z');
    await storeCatalogue([item('A', [A1, PART]), item('B', [B1, PART]), item('SET X', [SET, PART])], now, {
      idPrefix: prefix,
    });
    const result = await round(now);
    expect(result).toMatchObject({ referenced: 4, downloaded: 4, kept: 0, removed: 0, failed: 0, pending: 0, requests: 4 });
    // Eerst de eerste foto van elk artikel, dan de gedeelde.
    expect(requested).toEqual([A1, B1, SET, PART]);

    const stored = await rows();
    expect(stored).toHaveLength(4);
    const keys = stored.map((row) => row.key).sort();
    expect(keys).toContain(`provincie/items/${prefix}A/i1.jpg`);
    expect(keys).toContain(`provincie/items/${prefix}P/i2.jpg`);
    expect(keys.find((key) => key.startsWith('provincie/compositions/'))).toMatch(
      new RegExp(`^provincie/compositions/${prefix}SET-X-[0-9a-f]{8}/i9\\.jpg$`)
    );
    // De volledige key staat in de database, en de bucket heeft er een JPEG onder.
    for (const key of keys) {
      const object = bucket.objects.get(key);
      expect(object?.contentType).toBe('image/jpeg');
      expect(object?.body.subarray(0, 2).toString('hex')).toBe('ffd8');
    }
    expect(stored.every((row) => row.width === 8 && row.height === 6 && row.sizeBytes > 0)).toBe(true);
  });

  it('haalt bij een tweede ronde niets op', async () => {
    const result = await round(new Date('2026-12-22T02:00:00Z'));
    expect(result).toMatchObject({ referenced: 4, downloaded: 0, kept: 4, removed: 0, requests: 0, pending: 0 });
    expect(requested).toEqual([]);
  });

  it('toont de kopieën in de inhoud van een artikel, in de volgorde van de shop', async () => {
    const a = await prisma.provincieItem.findUniqueOrThrow({ where: { rentMagicId: `${prefix}A` } });
    await prisma.provincieItemMatch.create({ data: { provincieItemId: a.id, uitleenItemId: ourItemId } });
    const content = (await provincieContentFor([a.id], 'en')).get(a.id);
    expect(content).toMatchObject({
      photoKeys: [`provincie/items/${prefix}A/i1.jpg`, `provincie/items/${prefix}P/i2.jpg`],
      fallbackImageUrl: null,
      photoCount: 2,
      description: 'Beschrijving van A\n- met een lijst',
      propertyGroups: [{ title: null, properties: [{ label: 'Geschikt om buiten te gebruiken', value: 'No' }] }],
      downloads: [{ label: 'Handleiding', url: `${RENTMAGIC_ORIGIN}/Uploads/Item/Handleiding.pdf` }],
    });
    const [alternative] = await provincieAlternativesFor(ourItemId, 'nl');
    expect(alternative.content.photoKeys).toHaveLength(2);
    expect(alternative.content.propertyGroups[0].properties[0].value).toBe('Nee');
    expect(alternative).not.toHaveProperty('periodPrices');
  });

  it('houdt een foto die één artikel losliet maar een ander nog noemt', async () => {
    const now = new Date('2026-12-23T02:00:00Z');
    // A laat de gedeelde foto los, B laat zijn eigen foto los.
    await storeCatalogue([item('A', [A1]), item('B', [PART]), item('SET X', [SET, PART])], now, { idPrefix: prefix });
    const result = await round(now);
    expect(result).toMatchObject({ referenced: 3, downloaded: 0, kept: 3, removed: 0 });
    const b1 = (await rows()).find((row) => row.source === B1);
    // Niet meteen weg: een andere omgeving op dezelfde bucket noemt ze misschien nog.
    expect(b1?.unreferencedSince?.toISOString()).toBe(now.toISOString());
    expect(bucket.objects.has(b1!.key)).toBe(true);
  });

  it('haalt een foto die een week niets meer noemt, uit de bucket en de tabel', async () => {
    const b1 = (await rows()).find((row) => row.source === B1)!;
    const result = await round(new Date(new Date('2026-12-23T02:00:00Z').getTime() + IMAGE_RETENTION_MS));
    expect(result).toMatchObject({ removed: 1, kept: 3, requests: 0 });
    expect(bucket.objects.has(b1.key)).toBe(false);
    expect((await rows()).map((row) => row.source)).not.toContain(B1);
    expect(bucket.objects.has(`provincie/items/${prefix}P/i2.jpg`)).toBe(true);
  });

  it('ruimt ook de foto’s op van een artikel dat verdwenen is', async () => {
    const now = new Date('2027-01-05T02:00:00Z');
    await prisma.provincieItem.update({ where: { rentMagicId: `${prefix}SET X` }, data: { missingSince: now } });
    const first = await round(now);
    // De foto van de set staat nergens anders; de gedeelde foto noemt B nog.
    expect(first).toMatchObject({ referenced: 2, kept: 2, removed: 0 });
    const later = await round(new Date(now.getTime() + 8 * day));
    expect(later).toMatchObject({ removed: 1 });
    expect((await rows()).map((row) => row.source).sort()).toEqual([A1, PART].sort());
  });

  it('haalt hoogstens het plafond op, en de volgende ronde de rest zonder iets opnieuw te vragen', async () => {
    const now = new Date('2027-01-20T02:00:00Z');
    const fresh = [1, 2, 3].map((n) => source('C', `n${n}`));
    await storeCatalogue([item('A', [A1]), item('B', [PART]), item('C', fresh)], now, { idPrefix: prefix });
    const first = await round(now, { maxDownloads: 2, budgetMs: 60_000 });
    expect(first).toMatchObject({ downloaded: 2, pending: 1, requests: 2 });
    expect(requested).toEqual(fresh.slice(0, 2));
    const second = await round(now, { maxDownloads: 2, budgetMs: 60_000 });
    expect(second).toMatchObject({ downloaded: 1, pending: 0, requests: 1 });
    expect(requested).toEqual([fresh[2]]);
  });

  it('haalt opnieuw op wat uit de bucket verdween, en slaat iets wat geen foto is over', async () => {
    const now = new Date('2027-01-21T02:00:00Z');
    bucket.objects.delete(`provincie/items/${prefix}A/i1.jpg`);
    await storeCatalogue([item('A', [A1]), item('B', [PART]), item('C', [source('C', 'n1')]), item('Z', [HTML])], now, {
      idPrefix: prefix,
    });
    const result = await round(now);
    expect(result).toMatchObject({ healed: 1, downloaded: 1, failed: 1, pending: 1 });
    expect(bucket.objects.has(`provincie/items/${prefix}A/i1.jpg`)).toBe(true);
    expect((await rows()).map((row) => row.source)).not.toContain(HTML);
  });

  it('stopt met vragen zodra de provincie een storing geeft', async () => {
    const now = new Date('2027-01-22T02:00:00Z');
    await storeCatalogue([item('A', [A1]), item('D', [source('D', 'x1'), source('D', 'x2')])], now, { idPrefix: prefix });
    const calls: string[] = [];
    const result = await syncProvincieImages({
      client: createClient({
        fetch: async (url) => {
          calls.push(url);
          return new Response('', { status: 503 });
        },
        sleep: async () => undefined,
        pauseMs: 0,
      }),
      now,
      limits: { maxDownloads: 100, budgetMs: 60_000 },
      startedAt: Date.now(),
      bucket,
      scope: { idPrefix: prefix },
    });
    expect(calls).toHaveLength(1);
    expect(result.stopped).toMatch(/HTTP 503/);
    expect(result.downloaded).toBe(0);
  });
});
