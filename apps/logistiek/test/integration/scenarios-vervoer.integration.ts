import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { SAVE_IDLE } from '@vtk/ui/save-state';
import { startOfWeek, toDateInputValue } from '@/lib/uitleen';

/**
 * Vervoer uit de meeting van december 2026, tegen een echte database: hoeveel
 * ritten een chauffeur wil (M17, M20) en een bijrijder kiezen uit de leden van
 * de post (M25).
 *
 * Dezelfde opzet als `scenarios.integration.ts`: de echte server actions, met
 * enkel de sessie, de mail en de Next-cache vervangen, en elke `describe` een
 * verhaal waarvan de stappen op elkaar voortbouwen.
 */

vi.mock('@vtk/mail', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vtk/mail')>()),
  sendMail: vi.fn(async () => true),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

type Persona = {
  userId: string;
  name: string;
  email: string;
  groups: Array<{ id: string; type: 'PRAESIDIUM' | 'WERKGROEP' | 'JAARWERKING' }>;
  permissions: string[];
};
const session = vi.hoisted(() => ({ current: null as Persona | null }));

vi.mock('@/lib/session', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/session')>();
  const payload = () => {
    const p = session.current;
    if (!p) throw new Error('geen persona gekozen');
    return {
      user: { id: p.userId, isSuperAdmin: false, name: p.name, email: p.email },
      groups: p.groups,
      permissions: p.permissions,
      roleIds: [],
    };
  };
  return {
    ...original,
    getSession: vi.fn(async () => (session.current ? payload() : null)),
    requireSession: vi.fn(async () => payload()),
    requireManage: vi.fn(async () => {
      const p = payload();
      if (!p.permissions.includes('logistiek.manage')) throw new Error('FORBIDDEN');
      return p;
    }),
  };
});

const { saveTripsWantedAction } = await import('@/app/actions/ritten-per-week');
const { setAvailabilityNoteAction } = await import('@/app/actions/uitleen');
const { availabilityNoteForWeek, availabilityNotesInRange, driverWeekLoads, tripPreferenceForWeek } = await import(
  '@/lib/uitleen-server'
);

const DAY = 24 * 60 * 60 * 1000;
const tag = randomUUID().slice(0, 8);

const ids = {
  karchauffeur: randomUUID(),
  autochauffeur: randomUUID(),
  team: randomUUID(),
  kar: randomUUID(),
};

const people = {
  karchauffeur: {
    userId: ids.karchauffeur,
    name: `Karchauffeur ${tag}`,
    email: `kar-${tag}@vtk.test`,
    groups: [],
    permissions: [],
  },
  autochauffeur: {
    userId: ids.autochauffeur,
    name: `Autochauffeur ${tag}`,
    email: `auto-${tag}@vtk.test`,
    groups: [],
    permissions: [],
  },
  team: {
    userId: ids.team,
    name: `Teamlid ${tag}`,
    email: `team-${tag}@vtk.test`,
    groups: [],
    permissions: ['logistiek.manage'],
  },
} satisfies Record<string, Persona>;

function as(who: keyof typeof people) {
  session.current = people[who];
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

/** Een week ver genoeg in de toekomst dat er geen echte ritten in staan. */
const monday = startOfWeek(new Date(Date.now() + 70 * DAY));
const week = toDateInputValue(monday);
/** Woensdag van die week om 14:00 Belgische tijd (13:00 UTC in de winter, 12:00 in de zomer; het uur doet er niet toe). */
const wednesday = new Date(monday.getTime() + 2 * DAY + 13 * 60 * 60 * 1000);

beforeAll(async () => {
  await prisma.user.createMany({
    data: Object.values(people).map((p) => ({ id: p.userId, name: p.name, email: p.email })),
  });
  await prisma.uitleenDriver.createMany({
    data: [
      { userId: ids.karchauffeur, canDriveVan: true },
      { userId: ids.autochauffeur, canDriveVan: false },
    ],
  });
  await prisma.uitleenVehicle.create({
    data: { id: ids.kar, code: `kar-${tag}`, nameNl: `Testkar ${tag}`, nameEn: `Test van ${tag}` },
  });
});

afterAll(async () => {
  const users = Object.values(people).map((p) => p.userId);
  const bookings = await prisma.uitleenTransportBooking.findMany({
    where: { OR: [{ userId: { in: users } }, { vehicleId: ids.kar }] },
    select: { id: true },
  });
  const bookingIds = bookings.map((b) => b.id);
  await prisma.uitleenAuditLog.deleteMany({ where: { transportBookingId: { in: bookingIds } } });
  await prisma.uitleenTransportHelper.deleteMany({ where: { transportBookingId: { in: bookingIds } } });
  await prisma.uitleenTransportBooking.deleteMany({ where: { id: { in: bookingIds } } });
  await prisma.uitleenDriverAvailabilityNote.deleteMany({ where: { userId: { in: users } } });
  await prisma.uitleenDriver.deleteMany({ where: { userId: { in: users } } });
  await prisma.uitleenVehicle.deleteMany({ where: { id: ids.kar } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
});

beforeEach(() => {
  session.current = null;
});

describe('M17 + M20: hoeveel ritten een chauffeur wil', () => {
  it('een chauffeur van vóór deze feature heeft niets ingevuld, en het scherm verzint geen getal', async () => {
    expect(await tripPreferenceForWeek(ids.karchauffeur, monday)).toEqual({ perWeek: null, thisWeek: null, done: 0 });
    const loads = await driverWeekLoads(monday, new Date(monday.getTime() + 7 * DAY));
    expect(loads[week]?.[ids.karchauffeur]).toBeUndefined();
  });

  it('een autochauffeur geeft niets door: dat is enkel voor karchauffeurs, zoals de beschikbaarheid', async () => {
    as('autochauffeur');
    const result = await saveTripsWantedAction(SAVE_IDLE, form({ week, perWeek: '2', thisWeekMode: 'usual' }));
    expect(result).toMatchObject({ status: 'error', code: 'NOT_VAN_DRIVER' });
  });

  it('een getal buiten 0 tot 20 wordt geweigerd met een melding, niet stil leeggemaakt', async () => {
    as('karchauffeur');
    for (const perWeek of ['-1', '2.5', '99', 'drie']) {
      const result = await saveTripsWantedAction(SAVE_IDLE, form({ week, perWeek, thisWeekMode: 'usual' }));
      expect(result).toMatchObject({ status: 'error', code: 'INVALID_NUMBER' });
    }
    // "Deze week liever" zonder getal is ook geen keuze.
    const empty = await saveTripsWantedAction(SAVE_IDLE, form({ week, perWeek: '3', thisWeekMode: 'custom', thisWeek: '' }));
    expect(empty).toMatchObject({ status: 'error', code: 'INVALID_NUMBER' });
    const driver = await prisma.uitleenDriver.findUniqueOrThrow({ where: { userId: ids.karchauffeur } });
    expect(driver.tripsPerWeekWanted).toBeNull();
  });

  it('de chauffeur wil gewoonlijk drie ritten, en deze week liever één', async () => {
    as('karchauffeur');
    const result = await saveTripsWantedAction(
      SAVE_IDLE,
      form({ week, perWeek: '3', thisWeekMode: 'custom', thisWeek: '1' })
    );
    expect(result).toMatchObject({ status: 'success' });
    expect(await tripPreferenceForWeek(ids.karchauffeur, monday)).toEqual({ perWeek: 3, thisWeek: 1, done: 0 });

    // De rij voor die week bestaat enkel voor het getal: ze is geen lege nota,
    // niet op het scherm van de chauffeur en niet in de strook van het team.
    expect(await availabilityNoteForWeek(ids.karchauffeur, monday)).toBeNull();
    const notes = await availabilityNotesInRange(monday, new Date(monday.getTime() + 7 * DAY));
    expect(notes.some((note) => note.userId === ids.karchauffeur)).toBe(false);
  });

  it('een nota schrijven en weer leegmaken laat het aantal van die week staan', async () => {
    as('karchauffeur');
    expect((await setAvailabilityNoteAction({ week, text: 'examens' })).ok).toBe(true);
    expect(await availabilityNoteForWeek(ids.karchauffeur, monday)).toBe('examens');
    expect((await setAvailabilityNoteAction({ week, text: '' })).ok).toBe(true);
    expect(await availabilityNoteForWeek(ids.karchauffeur, monday)).toBeNull();
    expect((await tripPreferenceForWeek(ids.karchauffeur, monday)).thisWeek).toBe(1);
  });

  it('de planning telt de goedgekeurde ritten van die week, niet de aanvragen of de afgewezen', async () => {
    const trip = (offsetDays: number, status: 'APPROVED' | 'COMPLETED' | 'REQUESTED' | 'REJECTED') => ({
      userId: ids.team,
      vehicleId: ids.kar,
      driverId: ids.karchauffeur,
      startAt: new Date(wednesday.getTime() + offsetDays * DAY),
      endAt: new Date(wednesday.getTime() + offsetDays * DAY + 2 * 60 * 60 * 1000),
      purpose: `Testrit ${tag}`,
      pricingMode: 'FREE' as const,
      rateCents: 0,
      status,
    });
    await prisma.uitleenTransportBooking.createMany({
      data: [trip(0, 'APPROVED'), trip(1, 'COMPLETED'), trip(1, 'REQUESTED'), trip(2, 'REJECTED'), trip(7, 'APPROVED')],
    });

    // Een venster dat midden in de week begint, telt de hele week.
    const loads = await driverWeekLoads(wednesday, new Date(wednesday.getTime() + DAY));
    expect(loads[week]?.[ids.karchauffeur]).toEqual({ done: 2, wanted: 1 });
    expect((await tripPreferenceForWeek(ids.karchauffeur, monday)).done).toBe(2);

    // De week erna: zijn gewoonte, met de ene rit van die week.
    const nextMonday = new Date(monday.getTime() + 7 * DAY);
    const next = await driverWeekLoads(nextMonday, new Date(nextMonday.getTime() + 7 * DAY));
    expect(next[toDateInputValue(nextMonday)]?.[ids.karchauffeur]).toEqual({ done: 1, wanted: 3 });
  });

  it('terug naar "zoals gewoonlijk" zonder nota ruimt de rij van die week op', async () => {
    as('karchauffeur');
    const result = await saveTripsWantedAction(SAVE_IDLE, form({ week, perWeek: '3', thisWeekMode: 'usual' }));
    expect(result).toMatchObject({ status: 'success' });
    expect(
      await prisma.uitleenDriverAvailabilityNote.count({ where: { userId: ids.karchauffeur, weekStart: monday } })
    ).toBe(0);
    const loads = await driverWeekLoads(monday, new Date(monday.getTime() + 7 * DAY));
    expect(loads[week]?.[ids.karchauffeur]).toEqual({ done: 2, wanted: 3 });
  });

  it('leeg maken van de gewoonte zet ze terug op "niet ingevuld", nooit op nul', async () => {
    as('karchauffeur');
    await saveTripsWantedAction(SAVE_IDLE, form({ week, perWeek: '', thisWeekMode: 'usual' }));
    const driver = await prisma.uitleenDriver.findUniqueOrThrow({ where: { userId: ids.karchauffeur } });
    expect(driver.tripsPerWeekWanted).toBeNull();
  });
});
