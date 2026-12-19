import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildReservationData, type ReservationFormInput } from '@/lib/reservation-form';

// B4: een afhaaldatum na de start van het evenement wordt tegengehouden.
const { findItems, findFlesserke, findEvent } = vi.hoisted(() => ({
  findItems: vi.fn(),
  findFlesserke: vi.fn(),
  findEvent: vi.fn(),
}));

vi.mock('@vtk/db', () => ({
  prisma: {
    uitleenItem: { findMany: findItems },
    uitleenFlesserkeItem: { findMany: findFlesserke },
    uitleenEvent: { findUnique: findEvent },
  },
}));

/** Een lid van post g1; het team (`null`) wordt niet tegengehouden. */
const MEMBER = ['g1'];
const ITEM = { id: 'i1', name: 'Tafel', quantity: 5, priceCents: 0, depositCents: 0 };

function input(over: Partial<ReservationFormInput> = {}): ReservationFormInput {
  return {
    requesterType: 'INTERN',
    groupId: 'g1',
    eventName: 'Cantus',
    pickupDate: '2026-07-24',
    returnDate: '2026-07-25',
    lines: [{ itemId: 'i1', quantity: 1 }],
    ...over,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-07-20T10:00:00.000Z'));
  findItems.mockReset().mockResolvedValue([ITEM]);
  findFlesserke.mockReset().mockResolvedValue([]);
  findEvent.mockReset().mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('B4: afhaaldatum tegenover de start van het evenement', () => {
  it('weigert een afhaaldatum na het startmoment en noemt beide datums', async () => {
    const result = await buildReservationData(input({ eventStart: '2026-07-23T20:00' }), MEMBER);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('vr 24 juli 2026');
    expect(result.error).toContain('do 23 juli 2026');
    expect(result.error).not.toContain('—');
  });

  it('laat afhalen op de dag zelf toe, ook na het uur van de start', async () => {
    const result = await buildReservationData(input({ eventStart: '2026-07-24T09:00' }), MEMBER);
    expect(result.ok).toBe(true);
  });

  it('rekent met de Belgische dag: 00:30 in Brussel is nog die dag', async () => {
    // 00:30 op 24 juli in Brussel is 22:30 UTC op 23 juli.
    const result = await buildReservationData(input({ eventStart: '2026-07-24T00:30' }), MEMBER);
    expect(result.ok).toBe(true);
  });

  it('kijkt naar het gekozen evenement wanneer het formulier geen startmoment heeft', async () => {
    findEvent.mockResolvedValue({ startAt: new Date('2026-07-22T18:00:00.000Z') });
    const result = await buildReservationData(input({ eventId: 'ev1' }), MEMBER);
    expect(findEvent).toHaveBeenCalledWith({ where: { id: 'ev1' }, select: { startAt: true } });
    expect(result.ok).toBe(false);
  });

  it('laat een evenement zonder startmoment of een onbekend evenement door', async () => {
    findEvent.mockResolvedValue({ startAt: null });
    expect((await buildReservationData(input({ eventId: 'ev1' }), MEMBER)).ok).toBe(true);
    findEvent.mockResolvedValue(null);
    expect((await buildReservationData(input({ eventId: 'weg' }), MEMBER)).ok).toBe(true);
  });

  it('houdt een terugbrengdatum voor het einde niet tegen', async () => {
    const result = await buildReservationData(
      input({ eventStart: '2026-07-24T20:00', pickupDate: '2026-07-24', returnDate: '2026-07-24' }),
      null
    );
    expect(result.ok).toBe(true);
  });

  it('houdt het team niet tegen: dat zet een afhaling soms bewust na de start', async () => {
    const result = await buildReservationData(input({ eventStart: '2026-07-23T20:00' }), null);
    expect(result.ok).toBe(true);
  });

  it('meldt het in het Engels voor wie de site in het Engels zet', async () => {
    const result = await buildReservationData(input({ eventStart: '2026-07-23T20:00' }), MEMBER, 'en');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/^The pickup date \(Fri, 24 July 2026\) is after the start of the event \(Thu, 23 July 2026\)/);
  });
});
