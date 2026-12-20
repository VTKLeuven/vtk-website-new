import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';

vi.mock('@vtk/db', () => ({ prisma: {} }));

const {
  FLESSERKE_RESERVING_STATUSES,
  checkFlesserkeStock,
  findFlesserkeShortage,
  flesserkeReserved,
} = await import('@/lib/uitleen-server/flesserke');

/**
 * Flesserke reserveert vanaf het indienen (M3, D1). Een nep-transactie die de
 * `where` van de echte query toepast op een handvol lijnen, zodat de test de
 * filter zelf nakijkt en niet enkel dat er een query vertrok.
 */
type Line = {
  reservationId: string;
  status: string;
  flesserkeItemId: string;
  quantity: number;
  /** Sinds M26; een lijn zonder telt als niet geweigerd, zoals na de migratie. */
  lineStatus?: 'REQUESTED' | 'APPROVED' | 'REJECTED';
};

function fakeTx(lines: Line[], items: Array<{ id: string; name: string; quantity: number }> = []) {
  return {
    uitleenFlesserkeLine: {
      findMany: async ({
        where,
      }: {
        where: {
          lineStatus?: { not: string };
          reservation: { status: { in: string[] }; id?: { not: string } };
        };
      }) =>
        lines
          .filter((line) => !where.lineStatus || (line.lineStatus ?? 'REQUESTED') !== where.lineStatus.not)
          .filter((line) => where.reservation.status.in.includes(line.status))
          .filter((line) => !where.reservation.id || line.reservationId !== where.reservation.id.not)
          .map(({ flesserkeItemId, quantity }) => ({ flesserkeItemId, quantity })),
    },
    uitleenFlesserkeItem: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        items.filter((item) => where.id.in.includes(item.id)),
    },
  } as unknown as Prisma.TransactionClient;
}

const LINES: Line[] = [
  { reservationId: 'r-requested', status: 'REQUESTED', flesserkeItemId: 'cola', quantity: 4 },
  { reservationId: 'r-approved', status: 'APPROVED', flesserkeItemId: 'cola', quantity: 3 },
  { reservationId: 'r-picked', status: 'PICKED_UP', flesserkeItemId: 'cola', quantity: 2 },
  { reservationId: 'r-returned', status: 'RETURNED', flesserkeItemId: 'cola', quantity: 50 },
  { reservationId: 'r-rejected', status: 'REJECTED', flesserkeItemId: 'cola', quantity: 50 },
  { reservationId: 'r-cancelled', status: 'CANCELLED', flesserkeItemId: 'cola', quantity: 50 },
  { reservationId: 'r-approved', status: 'APPROVED', flesserkeItemId: 'chips', quantity: 1 },
];

describe('flesserkeReserved', () => {
  it('counts requested, approved and picked-up requests, not returned, rejected or cancelled ones', async () => {
    expect([...FLESSERKE_RESERVING_STATUSES]).toEqual(['REQUESTED', 'APPROVED', 'PICKED_UP']);
    const reserved = await flesserkeReserved(fakeTx(LINES));
    expect(reserved.get('cola')).toBe(4 + 3 + 2);
    expect(reserved.get('chips')).toBe(1);
  });

  it('skips a rejected line, also on a request that is still open (M26)', async () => {
    const reserved = await flesserkeReserved(
      fakeTx([
        ...LINES,
        { reservationId: 'r-open', status: 'REQUESTED', flesserkeItemId: 'cola', quantity: 30, lineStatus: 'REJECTED' },
        { reservationId: 'r-open', status: 'REQUESTED', flesserkeItemId: 'chips', quantity: 2, lineStatus: 'APPROVED' },
      ])
    );
    expect(reserved.get('cola')).toBe(4 + 3 + 2);
    expect(reserved.get('chips')).toBe(1 + 2);
  });

  it('counts a lowered line with its new amount: the lowered part is free again (M26)', async () => {
    // Gevraagd 10, toegekend 6: `quantity` is 6, en dat is wat vastligt.
    const reserved = await flesserkeReserved(
      fakeTx([{ reservationId: 'r-open', status: 'REQUESTED', flesserkeItemId: 'cola', quantity: 6, lineStatus: 'REQUESTED' }])
    );
    expect(reserved.get('cola')).toBe(6);
  });

  it('leaves out the request that is being edited', async () => {
    const reserved = await flesserkeReserved(fakeTx(LINES), { excludeReservationId: 'r-requested' });
    expect(reserved.get('cola')).toBe(3 + 2);
  });
});

describe('findFlesserkeShortage', () => {
  const stock = new Map([['cola', { name: 'Cola', quantity: 15 }]]);

  it('accepts a request that fits in stock minus reserved', () => {
    const lines = [{ flesserkeItemId: 'cola', itemName: 'Cola', quantity: 7 }];
    expect(findFlesserkeShortage(lines, stock, new Map([['cola', 8]]))).toBeNull();
  });

  it('names the item and what is still free when it does not fit', () => {
    const lines = [{ flesserkeItemId: 'cola', itemName: 'Cola', quantity: 10 }];
    expect(findFlesserkeShortage(lines, stock, new Map([['cola', 8]]))).toEqual({
      itemId: 'cola',
      itemName: 'Cola',
      available: 7,
    });
  });

  it('adds up two lines of the same item', () => {
    const lines = [
      { flesserkeItemId: 'cola', itemName: 'Cola', quantity: 4 },
      { flesserkeItemId: 'cola', itemName: 'Cola', quantity: 4 },
    ];
    expect(findFlesserkeShortage(lines, stock, new Map([['cola', 8]]))?.available).toBe(7);
  });

  it('never reports a negative amount when an old request overbooked the item', () => {
    const lines = [{ flesserkeItemId: 'cola', itemName: 'Cola', quantity: 1 }];
    expect(findFlesserkeShortage(lines, stock, new Map([['cola', 20]]))?.available).toBe(0);
  });
});

describe('checkFlesserkeStock (the submit check)', () => {
  const items = [{ id: 'cola', name: 'Cola', quantity: 10 }];

  it('refuses a new request that only fits if the other open requests are ignored', async () => {
    // 4 + 3 + 2 = 9 van de 10 zijn gereserveerd, dus 1 vrij.
    const shortage = await checkFlesserkeStock(fakeTx(LINES, items), [
      { flesserkeItemId: 'cola', itemName: 'Cola', quantity: 2 },
    ]);
    expect(shortage).toEqual({ itemId: 'cola', itemName: 'Cola', available: 1 });
  });

  it('lets an edit keep what its own request already held', async () => {
    const lines = [{ flesserkeItemId: 'cola', itemName: 'Cola', quantity: 5 }];
    // Zonder uitsluiting: 1 vrij. Met de eigen 4 erbuiten: 5 vrij.
    expect(await checkFlesserkeStock(fakeTx(LINES, items), lines)).not.toBeNull();
    expect(
      await checkFlesserkeStock(fakeTx(LINES, items), lines, { excludeReservationId: 'r-requested' })
    ).toBeNull();
  });

  it('does not query anything for a request without flesserke', async () => {
    expect(await checkFlesserkeStock({} as Prisma.TransactionClient, [])).toBeNull();
  });
});
