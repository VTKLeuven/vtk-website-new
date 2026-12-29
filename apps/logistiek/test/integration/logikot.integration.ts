import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';

/**
 * Logikot (M28) tegen een echte database: Klaar en Mee per lijn voor de loods,
 * het depot en het flesserke, alles in één keer, wat geweigerd wordt, en hoe een
 * aanvraag van voor de nieuwe kolommen eruitziet. Alle rijen maakt de test zelf
 * aan; ze dragen een eigen tag en worden op het einde opgeruimd.
 */

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), refresh: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

type Persona = { userId: string; name: string; email: string; permissions: string[] };
const session = vi.hoisted(() => ({ current: null as Persona | null }));

vi.mock('@/lib/session', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/session')>();
  const payload = () => {
    const p = session.current;
    if (!p) throw new Error('geen persona gekozen');
    return {
      user: { id: p.userId, isSuperAdmin: false, name: p.name, email: p.email },
      groups: [],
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

const { setLogikotAllAction, setLogikotLineAction } = await import('@/app/actions/beheer/logikot');
const { setAllPreparedAction, setLinePreparedAction } = await import('@/app/actions/beheer/aanvragen');
const { logikotReservation, logikotUndecided, logikotWeekReservations } = await import(
  '@/lib/uitleen-server/logikot'
);
const { TAKEN_ALL_NOTE } = await import('@/lib/audit');

const tag = randomUUID().slice(0, 8);
const ids = {
  team: randomUUID(),
  post: randomUUID(),
  tafel: randomUUID(),
  kabel: randomUUID(),
  tent: `test-logikot-tent-${tag}`,
  flesCat: randomUUID(),
  cola: randomUUID(),
};
const people = {
  team: { userId: ids.team, name: 'Logikot Team', email: `logikot-team-${tag}@vtk.test`, permissions: ['logistiek.manage'] },
  post: { userId: ids.post, name: 'Logikot Post', email: `logikot-post-${tag}@vtk.test`, permissions: [] },
} satisfies Record<string, Persona>;

function as(who: keyof typeof people) {
  session.current = people[who];
}

/** Een afhaaldag die altijd in de week van vandaag valt: vandaag zelf. */
function today(): Date {
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date());
  return new Date(`${local}T00:00:00.000Z`);
}

type Status = 'REQUESTED' | 'APPROVED' | 'PICKED_UP' | 'RETURNED';

/** Een aanvraag met twee loodslijnen (één niet toegekend), een depotlijn en een flesserkelijn. */
async function request(status: Status, label: string) {
  const decided = status !== 'REQUESTED';
  const created = await prisma.uitleenReservation.create({
    data: {
      userId: ids.post,
      requesterType: 'INTERN',
      eventName: `TEST-Logikot ${label} ${tag}`,
      pickupDate: today(),
      returnDate: new Date(today().getTime() + 2 * 86_400_000),
      totalPriceCents: 0,
      totalDepositCents: 0,
      status,
      decidedAt: decided ? new Date() : null,
      // Een aanvraag die al afgehaald of teruggebracht is, van voor Logikot:
      // de lijnen dragen geen Klaar of Mee, enkel de aanvraag een afhaling.
      pickedUpAt: status === 'PICKED_UP' || status === 'RETURNED' ? new Date() : null,
      pickedUpById: status === 'PICKED_UP' || status === 'RETURNED' ? ids.team : null,
      returnedAt: status === 'RETURNED' ? new Date() : null,
      lines: {
        create: [
          { itemId: ids.tafel, itemName: 'Tafel', quantity: 4, unitPriceCents: 0, unitDepositCents: 0, lineStatus: decided ? 'APPROVED' : 'REQUESTED' },
          { itemId: ids.kabel, itemName: 'Kabel', quantity: 2, unitPriceCents: 0, unitDepositCents: 0, lineStatus: decided ? 'REJECTED' : 'REQUESTED' },
        ],
      },
      depotLines: {
        create: [{ provincieItemId: ids.tent, itemName: 'Tent', rentMagicId: `L${tag}`, quantity: 1, lineStatus: decided ? 'APPROVED' : 'REQUESTED' }],
      },
      flesserkeLines: { create: [{ flesserkeItemId: ids.cola, itemName: 'Cola', quantity: 6 }] },
    },
    select: {
      id: true,
      lines: { select: { id: true, itemName: true }, orderBy: { itemName: 'desc' } },
      depotLines: { select: { id: true } },
      flesserkeLines: { select: { id: true } },
    },
  });
  return {
    id: created.id,
    tafel: created.lines.find((line) => line.itemName === 'Tafel')!.id,
    kabel: created.lines.find((line) => line.itemName === 'Kabel')!.id,
    depot: created.depotLines[0].id,
    flesserke: created.flesserkeLines[0].id,
  };
}

async function checks(kind: 'loods' | 'depot' | 'flesserke', id: string) {
  const select = { preparedAt: true, preparedById: true, takenAt: true, takenById: true } as const;
  if (kind === 'loods') return prisma.uitleenReservationLine.findUniqueOrThrow({ where: { id }, select });
  if (kind === 'depot') return prisma.uitleenDepotLine.findUniqueOrThrow({ where: { id }, select });
  return prisma.uitleenFlesserkeLine.findUniqueOrThrow({ where: { id }, select });
}

beforeAll(async () => {
  await prisma.user.createMany({
    data: Object.values(people).map((p) => ({ id: p.userId, name: p.name, email: p.email })),
  });
  await prisma.uitleenItem.createMany({
    data: [
      { id: ids.tafel, name: `TEST-Logikot tafel ${tag}`, quantity: 20, locationShelf: '1L', locationRack: 'A1' },
      { id: ids.kabel, name: `TEST-Logikot kabel ${tag}`, quantity: 5 },
    ],
  });
  await prisma.provincieItem.create({
    data: {
      id: ids.tent,
      rentMagicId: `L${tag}`,
      name: `TEST-Logikot tent ${tag}`,
      warehouses: ['Leuven'],
      periodPrices: [],
      itemUrl: 'https://example.invalid/tent',
      lastSeenAt: new Date(),
    },
  });
  await prisma.uitleenFlesserkeCategory.create({ data: { id: ids.flesCat, name: `TEST-Logikot ${tag}` } });
  await prisma.uitleenFlesserkeItem.create({
    data: { id: ids.cola, name: `TEST-Logikot cola ${tag}`, categoryId: ids.flesCat, quantity: 24 },
  });
});

afterAll(async () => {
  await prisma.uitleenReservation.deleteMany({ where: { userId: ids.post } });
  await prisma.uitleenFlesserkeItem.deleteMany({ where: { id: ids.cola } });
  await prisma.uitleenFlesserkeCategory.deleteMany({ where: { id: ids.flesCat } });
  await prisma.provincieItem.deleteMany({ where: { id: ids.tent } });
  await prisma.uitleenItem.deleteMany({ where: { id: { in: [ids.tafel, ids.kabel] } } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(people).map((p) => p.userId) } } });
});

describe('Logikot: Klaar en Mee per lijn', () => {
  for (const kind of ['loods', 'depot', 'flesserke'] as const) {
    it(`${kind}: Klaar, Mee, Mee weg en Klaar weg blijven bewaard`, async () => {
      as('team');
      const r = await request('APPROVED', `per lijn ${kind}`);
      const lineId = kind === 'loods' ? r.tafel : kind === 'depot' ? r.depot : r.flesserke;

      expect(await setLogikotLineAction(kind, lineId, 'klaar', true)).toEqual({ ok: true });
      let line = await checks(kind, lineId);
      expect(line.preparedAt).toBeInstanceOf(Date);
      expect(line.preparedById).toBe(ids.team);
      expect(line.takenAt).toBeNull();
      const preparedAt = line.preparedAt;

      expect(await setLogikotLineAction(kind, lineId, 'mee', true)).toEqual({ ok: true });
      line = await checks(kind, lineId);
      expect(line.takenAt).toBeInstanceOf(Date);
      expect(line.takenById).toBe(ids.team);
      // Wie het klaarzette, blijft staan.
      expect(line.preparedAt).toEqual(preparedAt);

      expect(await setLogikotLineAction(kind, lineId, 'mee', false)).toEqual({ ok: true });
      line = await checks(kind, lineId);
      expect(line.takenAt).toBeNull();
      expect(line.takenById).toBeNull();
      expect(line.preparedAt).toEqual(preparedAt);

      await setLogikotLineAction(kind, lineId, 'mee', true);
      expect(await setLogikotLineAction(kind, lineId, 'klaar', false)).toEqual({ ok: true });
      line = await checks(kind, lineId);
      // Niet klaar is ook niet mee.
      expect(line).toEqual({ preparedAt: null, preparedById: null, takenAt: null, takenById: null });
    });
  }

  it('Mee zonder Klaar zet ook Klaar', async () => {
    as('team');
    const r = await request('APPROVED', 'mee zonder klaar');
    await setLogikotLineAction('depot', r.depot, 'mee', true);
    const line = await checks('depot', r.depot);
    expect(line.takenAt).toBeInstanceOf(Date);
    expect(line.preparedAt).toBeInstanceOf(Date);
  });

  it('de klaarzetlijst op de aanvraag zelf loopt langs dezelfde weg', async () => {
    as('team');
    const r = await request('APPROVED', 'oude lijst');
    expect(await setLinePreparedAction(r.tafel, true)).toMatchObject({ ok: true });
    expect((await checks('loods', r.tafel)).preparedById).toBe(ids.team);
    await setLogikotLineAction('loods', r.tafel, 'mee', true);
    // Uitvinken op de aanvraag haalt ook Mee weg.
    await setLinePreparedAction(r.tafel, false);
    expect(await checks('loods', r.tafel)).toMatchObject({ preparedAt: null, takenAt: null });
  });
});

describe('Logikot: alles in één keer', () => {
  it('Alles mee zet elke lijn die meegaat op Mee en Klaar, met één historiekregel', async () => {
    as('team');
    const r = await request('APPROVED', 'alles mee');
    const result = await setLogikotAllAction(r.id, 'mee', true);
    expect(result).toEqual({ ok: true, message: 'Alles mee (3 lijnen).' });

    for (const [kind, id] of [['loods', r.tafel], ['depot', r.depot], ['flesserke', r.flesserke]] as const) {
      const line = await checks(kind, id);
      expect(line.takenAt, kind).toBeInstanceOf(Date);
      expect(line.preparedAt, kind).toBeInstanceOf(Date);
    }
    // De niet toegekende kabel gaat niet mee.
    expect(await checks('loods', r.kabel)).toMatchObject({ preparedAt: null, takenAt: null });

    const notes = await prisma.uitleenAuditLog.findMany({ where: { reservationId: r.id, kind: 'NOTE' } });
    expect(notes.map((n) => n.note)).toEqual([`${TAKEN_ALL_NOTE} (3 lijnen aangevinkt)`]);

    // Nog eens: niets te doen, geen tweede regel.
    expect(await setLogikotAllAction(r.id, 'mee', true)).toEqual({ ok: true, message: 'Alles stond al op mee.' });
    expect(await prisma.uitleenAuditLog.count({ where: { reservationId: r.id, kind: 'NOTE' } })).toBe(1);

    // Klaar weghalen voor alles: ook Mee is weg.
    expect(await setLogikotAllAction(r.id, 'klaar', false)).toMatchObject({ ok: true });
    for (const [kind, id] of [['loods', r.tafel], ['depot', r.depot], ['flesserke', r.flesserke]] as const) {
      expect(await checks(kind, id), kind).toEqual({ preparedAt: null, preparedById: null, takenAt: null, takenById: null });
    }
  });

  it('"Alles klaar" op de aanvraag zelf raakt enkel de loods, zoals voordien', async () => {
    as('team');
    const r = await request('APPROVED', 'alles klaar loods');
    expect(await setAllPreparedAction(r.id)).toMatchObject({ ok: true, message: 'Alles klaargezet (1 lijn).' });
    expect((await checks('loods', r.tafel)).preparedAt).toBeInstanceOf(Date);
    expect((await checks('depot', r.depot)).preparedAt).toBeNull();
    expect((await checks('flesserke', r.flesserke)).preparedAt).toBeNull();
  });
});

describe('Logikot: wat geweigerd wordt', () => {
  it('een aanvraag die nog niet beslist is', async () => {
    as('team');
    const r = await request('REQUESTED', 'open');
    expect(await setLogikotLineAction('loods', r.tafel, 'klaar', true)).toMatchObject({ ok: false, code: 'NOT_DECIDED' });
    expect(await setLogikotAllAction(r.id, 'mee', true)).toMatchObject({ ok: false, code: 'NOT_DECIDED' });
    expect(await checks('loods', r.tafel)).toMatchObject({ preparedAt: null, takenAt: null });
  });

  it('een aanvraag die al teruggebracht is', async () => {
    as('team');
    const r = await request('RETURNED', 'terug');
    expect(await setLogikotLineAction('depot', r.depot, 'klaar', true)).toMatchObject({ ok: false, code: 'RETURNED' });
    expect(await setLogikotLineAction('flesserke', r.flesserke, 'mee', false)).toMatchObject({ ok: false, code: 'RETURNED' });
    expect(await setLogikotAllAction(r.id, 'klaar', true)).toMatchObject({ ok: false, code: 'RETURNED' });
  });

  it('Mee na de afhaling ligt vast; Klaar mag nog', async () => {
    as('team');
    const r = await request('PICKED_UP', 'afgehaald');
    expect(await setLogikotLineAction('loods', r.tafel, 'mee', false)).toMatchObject({ ok: false, code: 'PICKED_UP' });
    expect(await setLogikotAllAction(r.id, 'mee', true)).toMatchObject({ ok: false, code: 'PICKED_UP' });
    expect(await setLogikotLineAction('loods', r.tafel, 'klaar', true)).toEqual({ ok: true });
  });

  it('een lijn die niet toegekend is, een lijn die er niet is, en rommel', async () => {
    as('team');
    const r = await request('APPROVED', 'weigeringen');
    expect(await setLogikotLineAction('loods', r.kabel, 'klaar', true)).toMatchObject({ ok: false, code: 'LINE_NOT_GOING' });
    // Wegvinken van iets dat niet meegaat mag: dat ruimt enkel op.
    expect(await setLogikotLineAction('loods', r.kabel, 'klaar', false)).toEqual({ ok: true });
    expect(await setLogikotLineAction('depot', randomUUID(), 'klaar', true)).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    // Een lijn-id van een andere soort bestaat in die tabel niet.
    expect(await setLogikotLineAction('flesserke', r.tafel, 'klaar', true)).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(
      await setLogikotLineAction('kast' as never, r.tafel, 'klaar', true)
    ).toMatchObject({ ok: false, error: 'Onbekende soort lijn of vinkje.' });
    expect(await setLogikotAllAction(randomUUID(), 'klaar', true)).toMatchObject({ ok: false, error: 'Aanvraag niet gevonden.' });
  });

  it('enkel voor het team', async () => {
    as('post');
    const r = await request('APPROVED', 'niet van het team');
    await expect(setLogikotLineAction('loods', r.tafel, 'klaar', true)).rejects.toThrow('FORBIDDEN');
    await expect(setLogikotAllAction(r.id, 'mee', true)).rejects.toThrow('FORBIDDEN');
  });
});

describe('Logikot: wat het scherm toont', () => {
  it('een aanvraag van voor Logikot die al afgehaald is, staat helemaal op Mee, afgeleid', async () => {
    as('team');
    const r = await request('PICKED_UP', 'van voordien');
    // Zoals de migratie ze achterlaat: geen enkel vinkje op de lijnen.
    expect(await checks('loods', r.tafel)).toMatchObject({ preparedAt: null, takenAt: null });

    const view = await logikotReservation(r.id);
    expect(view).not.toBeNull();
    const lines = view!.sections.flatMap((section) => section.lines);
    expect(lines.map((line) => line.kind).sort()).toEqual(['depot', 'flesserke', 'loods']);
    for (const line of lines) {
      expect(line.mee, line.kind).toMatchObject({ done: true, derived: true });
      expect(line.klaar, line.kind).toMatchObject({ done: true, derived: true });
    }
    expect(view!.progress).toEqual({ klaar: { done: 3, total: 3 }, mee: { done: 3, total: 3 } });
    expect(view!.pickedUpLabel).toMatch(/^Afgehaald/);
  });

  it('een goedgekeurde aanvraag van voordien begint op nul', async () => {
    as('team');
    const r = await request('APPROVED', 'nul');
    const view = await logikotReservation(r.id);
    expect(view!.progress).toEqual({ klaar: { done: 0, total: 3 }, mee: { done: 0, total: 3 } });
    // De niet toegekende kabel staat er niet in.
    expect(view!.sections.flatMap((s) => s.lines).some((line) => line.id === r.kabel)).toBe(false);
  });

  it('de week toont beslist werk en telt wat nog open staat', async () => {
    as('team');
    const approved = await request('APPROVED', 'week goed');
    const open = await request('REQUESTED', 'week open');
    const monday = new Date(today());
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const nextMonday = new Date(monday.getTime() + 7 * 86_400_000);

    const week = await logikotWeekReservations(monday, nextMonday);
    const shown = new Set(week.map((request) => request.id));
    expect(shown.has(approved.id)).toBe(true);
    expect(shown.has(open.id)).toBe(false);

    const undecided = await logikotUndecided(monday, nextMonday);
    const key = today().toISOString().slice(0, 10);
    expect(undecided.get(key)?.total ?? 0).toBeGreaterThanOrEqual(1);
  });
});
