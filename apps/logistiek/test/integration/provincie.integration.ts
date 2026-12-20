import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@vtk/db';
import { storeCatalogue } from '@/lib/provincie/sync';
import type { ParsedProvincieItem } from '@/lib/provincie/parse';

/**
 * De catalogus van de provincie in de database (M24): een artikel dat wegvalt,
 * wordt gemarkeerd en niet gewist, en zijn koppeling met ons item blijft staan.
 *
 * Op de gedeelde lokale database: alles hier heeft een eigen voorvoegsel, en
 * `storeCatalogue` krijgt dat mee als scope, zodat de echte catalogus die daar
 * misschien al staat, niet als verdwenen gemarkeerd wordt.
 */

const prefix = `TEST-${randomUUID().slice(0, 8)}-`;

function item(id: string, name = `Artikel ${id}`): ParsedProvincieItem {
  return {
    rentMagicId: `${prefix}${id}`,
    slug: null,
    name,
    subtitle: null,
    brand: null,
    categoryId: 20,
    categoryName: 'Organisatorisch materiaal',
    subcategoryId: null,
    subcategoryName: null,
    warehouses: ['Leuven'],
    periodPrices: [{ period: 'Week', label: 'Week', cents: 140 }],
    maxPerCustomer: null,
    maxReservationDays: null,
    imageUrl: null,
    itemUrl: `https://uitleendienst.vlaamsbrabant.be/product/details/${prefix}${id}`,
    description: null,
    imageSources: [],
    properties: [],
    attachments: [],
  };
}

describe('provincie: catalogus opslaan', () => {
  const ourItemId = randomUUID();

  beforeAll(async () => {
    await prisma.uitleenItem.create({ data: { id: ourItemId, name: `${prefix}walkietalkie` } });
  });

  afterAll(async () => {
    await prisma.provincieItem.deleteMany({ where: { rentMagicId: { startsWith: prefix } } });
    await prisma.uitleenItem.deleteMany({ where: { id: ourItemId } });
  });

  it('maakt nieuwe artikels aan', async () => {
    const result = await storeCatalogue([item('a'), item('b'), item('c')], new Date('2026-12-20T02:00:00Z'), {
      idPrefix: prefix,
    });
    expect(result).toEqual({ created: 3, returned: 0, missing: 0, suspicious: false });
  });

  it('markeert wat wegvalt, zonder het te wissen, en de koppeling blijft', async () => {
    const b = await prisma.provincieItem.findUniqueOrThrow({ where: { rentMagicId: `${prefix}b` } });
    await prisma.provincieItemMatch.create({ data: { provincieItemId: b.id, uitleenItemId: ourItemId } });

    const now = new Date('2026-12-21T02:00:00Z');
    const result = await storeCatalogue([item('a', 'Nieuwe naam'), item('c'), item('d')], now, { idPrefix: prefix });
    expect(result).toEqual({ created: 1, returned: 0, missing: 1, suspicious: false });

    const after = await prisma.provincieItem.findUniqueOrThrow({
      where: { rentMagicId: `${prefix}b` },
      include: { matches: true },
    });
    expect(after.missingSince?.toISOString()).toBe(now.toISOString());
    expect(after.matches).toHaveLength(1);

    const renamed = await prisma.provincieItem.findUniqueOrThrow({ where: { rentMagicId: `${prefix}a` } });
    expect(renamed.name).toBe('Nieuwe naam');
    expect(renamed.lastSeenAt.toISOString()).toBe(now.toISOString());
    expect(renamed.firstSeenAt.toISOString()).toBe('2026-12-20T02:00:00.000Z');
  });

  it('haalt de markering weg wanneer het artikel terugkomt', async () => {
    const result = await storeCatalogue([item('a'), item('b'), item('c'), item('d')], new Date('2026-12-22T02:00:00Z'), {
      idPrefix: prefix,
    });
    expect(result).toEqual({ created: 0, returned: 1, missing: 0, suspicious: false });
    const b = await prisma.provincieItem.findUniqueOrThrow({ where: { rentMagicId: `${prefix}b` } });
    expect(b.missingSince).toBeNull();
  });

  it('markeert niets wanneer bijna alles tegelijk wegvalt', async () => {
    const result = await storeCatalogue([item('a')], new Date('2026-12-23T02:00:00Z'), { idPrefix: prefix });
    expect(result).toMatchObject({ missing: 0, suspicious: true });
    const missing = await prisma.provincieItem.count({
      where: { rentMagicId: { startsWith: prefix }, missingSince: { not: null } },
    });
    expect(missing).toBe(0);
  });

  it('wist de koppeling mee wanneer ons item verdwijnt, en het artikel blijft', async () => {
    await prisma.uitleenItem.delete({ where: { id: ourItemId } });
    const b = await prisma.provincieItem.findUniqueOrThrow({
      where: { rentMagicId: `${prefix}b` },
      include: { matches: true },
    });
    expect(b.matches).toHaveLength(0);
  });
});
