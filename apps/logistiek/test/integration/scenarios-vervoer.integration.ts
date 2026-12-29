import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { currentWorkingYear } from '@vtk/auth';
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
    requireOwnerManage: vi.fn(async (owner: 'LOGISTIEK' | 'THEOKOT') => {
      const p = payload();
      if (!original.canManageOwner(p as never, owner)) throw new Error('FORBIDDEN');
      return p;
    }),
  };
});

const { saveTripsWantedAction } = await import('@/app/actions/ritten-per-week');
const { addTripHelperAction, setAvailabilityDayAction, setAvailabilityNoteAction } = await import(
  '@/app/actions/uitleen'
);
const { availabilityDayBounds } = await import('@/lib/availability-day');
const { buildTransportFeed } = await import('@/lib/calendar/transport-feed');
const {
  availabilityNoteForWeek,
  availabilityNotesInRange,
  driverWeekLoads,
  postMemberNames,
  tripPreferenceForWeek,
  vanBookingForMember,
} = await import('@/lib/uitleen-server');

const DAY = 24 * 60 * 60 * 1000;
const tag = randomUUID().slice(0, 8);

const ids = {
  karchauffeur: randomUUID(),
  autochauffeur: randomUUID(),
  team: randomUUID(),
  kar: randomUUID(),
  // M25
  aanvrager: randomUUID(), // praesidiumlid van Feest, vraagt de rit aan
  collega: randomUUID(), // ook van Feest, met een gsm-nummer op zijn profiel
  ander: randomUUID(), // praesidiumlid van Cultuur
  feest: randomUUID(),
  cultuur: randomUUID(),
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
  aanvrager: {
    userId: ids.aanvrager,
    name: `Aanvrager Feest ${tag}`,
    email: `aanvrager-${tag}@vtk.test`,
    groups: [{ id: ids.feest, type: 'PRAESIDIUM' }],
    permissions: [],
  },
  collega: {
    userId: ids.collega,
    name: `Collega Feest ${tag}`,
    email: `collega-${tag}@vtk.test`,
    groups: [{ id: ids.feest, type: 'PRAESIDIUM' }],
    permissions: [],
  },
  ander: {
    userId: ids.ander,
    name: `Lid Cultuur ${tag}`,
    email: `cultuur-${tag}@vtk.test`,
    groups: [{ id: ids.cultuur, type: 'PRAESIDIUM' }],
    permissions: [],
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
  await prisma.user.update({ where: { id: ids.collega }, data: { phone: '0470 11 22 33' } });
  await prisma.group.createMany({
    data: [
      { id: ids.feest, code: `feest-${tag}`, slug: `feest-${tag}`, nameNl: `Feest ${tag}`, nameEn: `Party ${tag}`, type: 'PRAESIDIUM' },
      { id: ids.cultuur, code: `cultuur-${tag}`, slug: `cultuur-${tag}`, nameNl: `Cultuur ${tag}`, nameEn: `Culture ${tag}`, type: 'PRAESIDIUM' },
    ],
  });
  const year = currentWorkingYear();
  await prisma.groupMembership.createMany({
    data: [
      { userId: ids.aanvrager, groupId: ids.feest, year },
      { userId: ids.collega, groupId: ids.feest, year },
      { userId: ids.ander, groupId: ids.cultuur, year },
    ],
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
  await prisma.uitleenDriverAvailability.deleteMany({ where: { userId: { in: users } } });
  await prisma.uitleenDriver.deleteMany({ where: { userId: { in: users } } });
  await prisma.uitleenVehicle.deleteMany({ where: { id: ids.kar } });
  await prisma.groupMembership.deleteMany({ where: { groupId: { in: [ids.feest, ids.cultuur] } } });
  await prisma.group.deleteMany({ where: { id: { in: [ids.feest, ids.cultuur] } } });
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

describe('M14: een dag opnieuw intekenen wist de nota bij een venster niet', () => {
  const HOUR = 60 * 60 * 1000;
  const friday = new Date(monday.getTime() + 4 * DAY);
  const saturday = new Date(monday.getTime() + 5 * DAY);
  const fridayDay = availabilityDayBounds(friday);
  const saturdayDay = availabilityDayBounds(saturday);
  const note = 'enkel met de auto';

  it('vrijdag 18:00 tot zaterdag 08:00 met een nota, en zaterdagochtend opnieuw getekend', async () => {
    // Vrijdag 18:00 is 13 uur na het begin van de vrijdagdag (05:00), zaterdag
    // 08:00 drie uur na het begin van de zaterdagdag.
    await prisma.uitleenDriverAvailability.create({
      data: {
        userId: ids.karchauffeur,
        startAt: new Date(fridayDay.dayStart.getTime() + 13 * HOUR),
        endAt: new Date(saturdayDay.dayStart.getTime() + 3 * HOUR),
        kind: 'JA',
        note,
      },
    });

    as('karchauffeur');
    // 05:00-06:00 weg, 06:00-08:00 blijft staan.
    const result = await setAvailabilityDayAction({
      day: toDateInputValue(saturday),
      hours: [1, 2].map((hour) => ({ hour, kind: 'JA' as const })),
    });
    expect(result).toMatchObject({ ok: true });

    const rows = await prisma.uitleenDriverAvailability.findMany({
      where: { userId: ids.karchauffeur },
      orderBy: { startAt: 'asc' },
      select: { startAt: true, endAt: true, note: true },
    });
    expect(rows).toEqual([
      {
        startAt: new Date(fridayDay.dayStart.getTime() + 13 * HOUR),
        endAt: saturdayDay.dayStart,
        note,
      },
      {
        startAt: new Date(saturdayDay.dayStart.getTime() + HOUR),
        endAt: new Date(saturdayDay.dayStart.getTime() + 3 * HOUR),
        note,
      },
    ]);
  });
});

describe('M25: een bijrijder kiezen uit de leden van de post', () => {
  let bookingId = '';
  let oldHelperId = '';

  it('een rit van de post met een bijrijder van vroeger, met de hand ingetikt', async () => {
    const booking = await prisma.uitleenTransportBooking.create({
      data: {
        userId: ids.aanvrager,
        groupId: ids.feest,
        requesterType: 'INTERN',
        vehicleId: ids.kar,
        startAt: new Date(wednesday.getTime() + 21 * DAY),
        endAt: new Date(wednesday.getTime() + 21 * DAY + 3 * 60 * 60 * 1000),
        purpose: `Bijrijders ${tag}`,
        pricingMode: 'FREE',
        rateCents: 0,
        status: 'APPROVED',
        helpers: { create: { name: 'Jan van vroeger', phone: '0499 00 00 00' } },
      },
      include: { helpers: true },
    });
    bookingId = booking.id;
    oldHelperId = booking.helpers[0].id;
    expect(booking.helpers[0].userId).toBeNull();
  });

  it('de keuzelijst noemt de leden van de post met enkel hun naam, ook de aanvrager, en niemand van een andere post', async () => {
    const names = (await postMemberNames([ids.feest])).get(ids.feest) ?? [];
    expect(names.map((member) => member.id).sort()).toEqual([ids.aanvrager, ids.collega].sort());
    for (const member of names) expect(Object.keys(member).sort()).toEqual(['id', 'name']);
  });

  it('één klik voegt een collega toe; de server zet zelf de naam en het nummer', async () => {
    as('aanvrager');
    const result = await addTripHelperAction(bookingId, { memberId: ids.collega, name: 'verzonnen naam' });
    expect(result).toMatchObject({ ok: true });
    const helper = await prisma.uitleenTransportHelper.findFirstOrThrow({
      where: { transportBookingId: bookingId, userId: ids.collega },
    });
    expect(helper).toMatchObject({ name: `Collega Feest ${tag}`, phone: '0470 11 22 33', addedById: ids.aanvrager });
  });

  it('dezelfde collega een tweede keer kiezen, weigert met een melding', async () => {
    as('aanvrager');
    const result = await addTripHelperAction(bookingId, { memberId: ids.collega });
    expect(result).toEqual({ ok: false, error: `Collega Feest ${tag} rijdt al mee.` });
  });

  it('iemand van een andere post kan je niet kiezen, ook niet met zijn id', async () => {
    as('aanvrager');
    const result = await addTripHelperAction(bookingId, { memberId: ids.ander });
    expect(result).toEqual({ ok: false, error: 'Dit lid hoort niet bij de post van deze rit.' });
    expect(await prisma.uitleenTransportHelper.count({ where: { userId: ids.ander } })).toBe(0);
  });

  it('een praesidiumlid van een andere post kan geen lid van deze post kiezen, ook niet met zijn id', async () => {
    // Met de hand een bijrijder toevoegen mag elk praesidiumlid (F6.24); een lid
    // van de post kiezen, met diens nummer erbij, niet.
    as('ander');
    const result = await addTripHelperAction(bookingId, { memberId: ids.aanvrager });
    expect(result).toEqual({ ok: false, error: 'Enkel de post van deze rit kan er een lid als bijrijder kiezen.' });
    expect(
      await prisma.uitleenTransportHelper.count({ where: { transportBookingId: bookingId, userId: ids.aanvrager } })
    ).toBe(0);
  });

  it('de aanvrager mag zichzelf kiezen, ook zonder nummer', async () => {
    as('collega');
    const result = await addTripHelperAction(bookingId, { memberId: ids.aanvrager });
    expect(result).toMatchObject({ ok: true });
    const helper = await prisma.uitleenTransportHelper.findFirstOrThrow({
      where: { transportBookingId: bookingId, userId: ids.aanvrager },
    });
    expect(helper.phone).toBeNull();
  });

  it('"Iemand anders" werkt zoals voordien en hangt aan geen lid', async () => {
    as('collega');
    const result = await addTripHelperAction(bookingId, { name: 'Neef van Jan', phone: '0488 12 34 56' });
    expect(result).toMatchObject({ ok: true });
    const helper = await prisma.uitleenTransportHelper.findFirstOrThrow({
      where: { transportBookingId: bookingId, name: 'Neef van Jan' },
    });
    expect(helper).toMatchObject({ phone: '0488 12 34 56', userId: null });
  });

  it('de bijrijder van vroeger staat er nog precies zoals hij was, en de post ziet ze alle vier', async () => {
    const old = await prisma.uitleenTransportHelper.findUniqueOrThrow({ where: { id: oldHelperId } });
    expect(old).toMatchObject({ name: 'Jan van vroeger', phone: '0499 00 00 00', userId: null });
    const seen = await vanBookingForMember(bookingId, ids.collega, [ids.feest]);
    expect(seen?.helpers.map((helper) => helper.name)).toEqual([
      'Jan van vroeger',
      `Collega Feest ${tag}`,
      `Aanvrager Feest ${tag}`,
      'Neef van Jan',
    ]);
  });

  it('het nummer van een gekozen lid ziet enkel de chauffeur, niet de rest van de post', async () => {
    // Zolang Logistiek niet beslist of de post het mag zien (M25, privacy): het
    // nummer kan het contactnummer zijn dat dat lid enkel aan Logistiek gaf.
    await prisma.uitleenTransportBooking.update({ where: { id: bookingId }, data: { driverId: ids.karchauffeur } });
    // Een ICS vouwt lange regels om; terug aan elkaar voor de vergelijking.
    const feedOf = async (userId: string) => (await buildTransportFeed('DRIVER', userId)).replace(/\r\n[ \t]/g, '');
    const ofPost = await feedOf(ids.aanvrager);
    expect(ofPost).toContain(`Collega Feest ${tag}`);
    expect(ofPost).not.toContain('0470 11 22 33');
    // Wat de post zelf intikte, blijft ze zien.
    expect(ofPost).toContain('0488 12 34 56');
    const ofDriver = await feedOf(ids.karchauffeur);
    expect(ofDriver).toContain('0470 11 22 33');
    // Bewaard blijft het wel.
    const stored = await prisma.uitleenTransportHelper.findFirstOrThrow({
      where: { transportBookingId: bookingId, userId: ids.collega },
    });
    expect(stored.phone).toBe('0470 11 22 33');
  });
});
