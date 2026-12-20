import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { toDateInputValue } from '@/lib/uitleen';

/**
 * Het depot van de provincie (D14), tegen een echte database: een post vraagt
 * twee artikels aan, een externe kan het niet, Logistiek verlaagt het ene,
 * weigert of kent het andere toe, kiest een balie en zet "Besteld". De site
 * praat daarbij nooit met de provincie: er is geen netwerk in deze test, en de
 * artikels zijn rijen die de test zelf aanmaakt.
 */

type SentMail = { to: string; cc?: string | string[]; subject: string; text: string };
const mail = vi.hoisted(() => ({ sent: [] as SentMail[] }));

vi.mock('@vtk/mail', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vtk/mail')>()),
  sendMail: vi.fn(async (input: SentMail) => {
    mail.sent.push(input);
    return true;
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
// Mocht er toch iets naar buiten willen: elke fetch faalt luid.
vi.stubGlobal(
  'fetch',
  vi.fn(async () => {
    throw new Error('geen netwerk in deze test: de site praat niet met de provincie');
  })
);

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

const { createDepotReservationAction, cancelReservationAction, editReservationAction } = await import(
  '@/app/actions/uitleen'
);
const { approveReservationAction } = await import('@/app/actions/beheer/aanvragen');
const { saveDepotLineAction, setDepotWarehouseAction, setDepotOrderedAction } = await import(
  '@/app/actions/beheer/depot'
);
const { depotToOrder, depotCatalogue } = await import('@/lib/uitleen-server');
const { depotShortNotice } = await import('@/lib/depot');

const DAY = 24 * 60 * 60 * 1000;
const tag = randomUUID().slice(0, 8);

function dayFromNow(days: number): string {
  return toDateInputValue(new Date(Date.now() + days * DAY));
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const ids = {
  post: randomUUID(),
  extern: randomUUID(),
  team: randomUUID(),
  feest: randomUUID(),
  tafel: randomUUID(), // een gewoon VTK-item, om te zien dat het depot er niets van inneemt
  tent: `test-depot-tent-${tag}`,
  podium: `test-depot-podium-${tag}`,
  weg: `test-depot-weg-${tag}`,
};

const people = {
  post: {
    userId: ids.post,
    name: 'Depot Postlid',
    email: `depot-post-${tag}@vtk.test`,
    groups: [{ id: ids.feest, type: 'PRAESIDIUM' as const }],
    permissions: [],
  },
  extern: { userId: ids.extern, name: 'Depot Extern', email: `depot-extern-${tag}@vtk.test`, groups: [], permissions: [] },
  team: {
    userId: ids.team,
    name: 'Depot Team',
    email: `depot-team-${tag}@vtk.test`,
    groups: [],
    permissions: ['logistiek.manage'],
  },
} satisfies Record<string, Persona>;

function as(who: keyof typeof people) {
  session.current = people[who];
}

function depotRequest(
  eventName: string,
  depotLines: Array<{ itemId: string; quantity: number; note?: string }>,
  pickupDays = 30
) {
  return {
    requesterType: 'INTERN',
    groupId: ids.feest,
    eventName,
    eventLocation: 'Waaiberg',
    eventStart: `${dayFromNow(pickupDays)}T20:00`,
    expectedAttendance: '200',
    contactName: 'Nonkel Roger',
    contactPhone: '0470 00 00 00',
    pickupDate: dayFromNow(pickupDays),
    returnDate: dayFromNow(pickupDays + 2),
    pickupPart: 'voormiddag',
    returnPart: 'voormiddag',
    createEvent: true,
    lines: [],
    depotLines,
  };
}

async function reservationByEvent(eventName: string) {
  return prisma.uitleenReservation.findFirstOrThrow({
    where: { eventName },
    orderBy: { createdAt: 'desc' },
    include: { lines: true, depotLines: { orderBy: { itemName: 'asc' } } },
  });
}

beforeAll(async () => {
  await prisma.user.createMany({
    data: Object.values(people).map((p) => ({ id: p.userId, name: p.name, email: p.email })),
  });
  await prisma.group.create({
    data: { id: ids.feest, code: `depot-${tag}`, slug: `depot-${tag}`, nameNl: `Depot ${tag}`, nameEn: `Depot ${tag}`, type: 'PRAESIDIUM' },
  });
  await prisma.uitleenItem.create({ data: { id: ids.tafel, name: `Schraagtafel depot ${tag}`, quantity: 5 } });
  const now = new Date();
  await prisma.provincieItem.createMany({
    data: [
      {
        id: ids.tent,
        rentMagicId: `T${tag}1`,
        name: `Partytent ${tag}`,
        warehouses: ['Leuven', 'Asse'],
        periodPrices: [{ label: 'Weekend', price: 'EUR 40' }],
        maxPerCustomer: 3,
        itemUrl: 'https://example.invalid/tent',
        lastSeenAt: now,
      },
      {
        id: ids.podium,
        rentMagicId: `T${tag}2`,
        name: `Podiumelement ${tag}`,
        warehouses: ['Bekkevoort'],
        periodPrices: [],
        itemUrl: 'https://example.invalid/podium',
        lastSeenAt: now,
      },
      {
        id: ids.weg,
        rentMagicId: `T${tag}3`,
        name: `Verdwenen ${tag}`,
        warehouses: ['Leuven'],
        periodPrices: [],
        itemUrl: 'https://example.invalid/weg',
        lastSeenAt: now,
        missingSince: now,
      },
    ],
  });
});

afterAll(async () => {
  const users = Object.values(people).map((p) => p.userId);
  const reservations = await prisma.uitleenReservation.findMany({ where: { userId: { in: users } }, select: { id: true } });
  const reservationIds = reservations.map((r) => r.id);
  await prisma.uitleenAuditLog.deleteMany({ where: { reservationId: { in: reservationIds } } });
  // Eerst de lijnen: een artikel van de provincie met lijnen is niet te wissen.
  await prisma.uitleenDepotLine.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenReservationLine.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenReservation.deleteMany({ where: { id: { in: reservationIds } } });
  await prisma.uitleenEvent.deleteMany({ where: { createdById: { in: users } } });
  await prisma.provincieItem.deleteMany({ where: { id: { in: [ids.tent, ids.podium, ids.weg] } } });
  await prisma.uitleenItem.deleteMany({ where: { id: ids.tafel } });
  await prisma.group.deleteMany({ where: { id: ids.feest } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
});

beforeEach(() => {
  mail.sent.length = 0;
  session.current = null;
});

describe('Depot van de provincie (D14)', () => {
  const eventName = `TEST Depot ${tag}`;

  it('de catalogus toont wat er nog is, zonder prijzen', async () => {
    const catalogue = await depotCatalogue();
    const ours = catalogue.filter((item) => item.name.endsWith(tag));
    expect(ours.map((item) => item.id).sort()).toEqual([ids.podium, ids.tent].sort());
    expect(ours.every((item) => !('periodPrices' in item))).toBe(true);
  });

  it('een externe kan geen depotaanvraag indienen', async () => {
    as('extern');
    const result = await createDepotReservationAction({
      ...depotRequest(`${eventName} extern`, [{ itemId: ids.tent, quantity: 1 }]),
      requesterType: 'EXTERN',
      groupId: null,
    });
    expect(result.ok).toBe(false);
    expect(await prisma.uitleenReservation.count({ where: { userId: ids.extern } })).toBe(0);
  });

  it('meer dan de provincie per klant uitleent of een verdwenen artikel wordt geweigerd', async () => {
    as('post');
    const tooMany = await createDepotReservationAction(depotRequest(eventName, [{ itemId: ids.tent, quantity: 4 }]));
    expect(tooMany.ok).toBe(false);
    const gone = await createDepotReservationAction(depotRequest(eventName, [{ itemId: ids.weg, quantity: 1 }]));
    expect(gone.ok).toBe(false);
    const none = await createDepotReservationAction(depotRequest(eventName, []));
    expect(none.ok).toBe(false);
    expect(await prisma.uitleenReservation.count({ where: { eventName } })).toBe(0);
  });

  it('een post vraagt twee artikels aan; het team krijgt een melding', async () => {
    as('post');
    const result = await createDepotReservationAction(
      depotRequest(eventName, [
        { itemId: ids.tent, quantity: 3, note: 'Voor de bar' },
        { itemId: ids.podium, quantity: 4 },
      ])
    );
    expect(result).toMatchObject({ ok: true });
    const reservation = await reservationByEvent(eventName);
    expect(reservation.status).toBe('REQUESTED');
    expect(reservation.lines).toHaveLength(0);
    expect(reservation.depotLines.map((l) => [l.itemName, l.quantity, l.lineStatus])).toEqual([
      [`Partytent ${tag}`, 3, 'REQUESTED'],
      [`Podiumelement ${tag}`, 4, 'REQUESTED'],
    ]);
    expect(depotShortNotice(reservation.pickupDate, reservation.createdAt)).toBe(false);
  });

  it('het lid kan een depotaanvraag niet in het materiaalformulier bewerken', async () => {
    as('post');
    const reservation = await reservationByEvent(eventName);
    const result = await editReservationAction(reservation.id, {
      ...depotRequest(eventName, []),
      lines: [{ itemId: ids.tafel, quantity: 1 }],
    });
    expect(result.ok).toBe(false);
    expect(await prisma.uitleenReservationLine.count({ where: { reservationId: reservation.id } })).toBe(0);
  });

  it('een lid kan geen balie kiezen of iets als besteld zetten', async () => {
    as('post');
    const reservation = await reservationByEvent(eventName);
    await expect(setDepotWarehouseAction(reservation.depotLines[0].id, 'Leuven')).rejects.toThrow();
    await expect(setDepotOrderedAction(reservation.depotLines[0].id, true)).rejects.toThrow();
  });

  it('Logistiek verlaagt de tent en weigert het podium', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const [tent, podium] = reservation.depotLines;
    const lowered = await saveDepotLineAction(tent.id, { quantity: 2, lineStatus: 'REQUESTED', adminNote: '' });
    expect(lowered.ok).toBe(true);
    const tooMany = await saveDepotLineAction(tent.id, { quantity: 9, lineStatus: 'REQUESTED', adminNote: '' });
    expect(tooMany.ok).toBe(false);
    const rejected = await saveDepotLineAction(podium.id, {
      quantity: podium.quantity,
      lineStatus: 'REJECTED',
      adminNote: 'Bekkevoort is te ver',
    });
    expect(rejected.ok).toBe(true);

    const after = await reservationByEvent(eventName);
    expect(after.depotLines.map((l) => [l.quantity, l.requestedQuantity, l.lineStatus])).toEqual([
      [2, 3, 'REQUESTED'],
      [4, 4, 'REJECTED'],
    ]);
  });

  it('een balie buiten wat het artikel heeft, kan niet; een balie zonder goedkeuring nog niet bestellen', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const tent = reservation.depotLines[0];
    expect((await setDepotWarehouseAction(tent.id, 'Bekkevoort')).ok).toBe(false);
    expect((await setDepotWarehouseAction(tent.id, 'Asse')).ok).toBe(true);
    // Nog niet goedgekeurd: bestellen kan niet.
    expect((await setDepotOrderedAction(tent.id, true)).ok).toBe(false);
  });

  it('goedkeuren: de tent is toegekend, er gaat geen VTK-voorraad af, en ze staat op de lijst te bestellen', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const state = await approveReservationAction(
      { status: 'idle' },
      form({ reservationId: reservation.id, paymentMode: 'OFFLINE' })
    );
    expect(state).toMatchObject({ status: 'success' });
    const after = await reservationByEvent(eventName);
    expect(after.status).toBe('APPROVED');
    expect(after.depotLines.map((l) => l.lineStatus)).toEqual(['APPROVED', 'REJECTED']);
    expect(after.lines).toHaveLength(0);
    expect((await prisma.uitleenItem.findUniqueOrThrow({ where: { id: ids.tafel } })).quantity).toBe(5);
    expect(mail.sent.some((m) => m.to === people.post.email)).toBe(true);

    const groups = await depotToOrder();
    const asse = groups.find((g) => g.warehouse === 'Asse');
    expect(asse?.lines.some((l) => l.id === after.depotLines[0].id)).toBe(true);
    // Wat niet toegekend is, staat er niet op.
    expect(groups.flatMap((g) => g.lines).some((l) => l.id === after.depotLines[1].id)).toBe(false);
  });

  it('"Besteld bij de provincie" haalt de lijn van de lijst en schrijft het in de historiek', async () => {
    as('team');
    const reservation = await reservationByEvent(eventName);
    const tent = reservation.depotLines[0];
    expect((await setDepotOrderedAction(tent.id, true)).ok).toBe(true);
    const line = await prisma.uitleenDepotLine.findUniqueOrThrow({ where: { id: tent.id } });
    expect(line.orderedAt).not.toBeNull();
    expect(line.orderedById).toBe(ids.team);
    // Besteld ligt vast: eerst het vinkje uit.
    expect((await saveDepotLineAction(tent.id, { quantity: 1, lineStatus: 'APPROVED', adminNote: '' })).ok).toBe(false);
    expect((await depotToOrder()).flatMap((g) => g.lines).some((l) => l.id === tent.id)).toBe(false);
    const audit = await prisma.uitleenAuditLog.findMany({ where: { reservationId: reservation.id } });
    expect(audit.some((row) => row.note?.includes('Besteld bij de provincie'))).toBe(true);

    expect((await setDepotOrderedAction(tent.id, false)).ok).toBe(true);
    expect((await depotToOrder()).flatMap((g) => g.lines).some((l) => l.id === tent.id)).toBe(true);
    expect((await setDepotOrderedAction(tent.id, true)).ok).toBe(true);
  });

  it('een aanvraag binnen de drie weken wordt aanvaard maar is kort dag', async () => {
    as('post');
    const shortName = `${eventName} kort`;
    const result = await createDepotReservationAction(
      depotRequest(shortName, [{ itemId: ids.tent, quantity: 1 }], 7)
    );
    expect(result).toMatchObject({ ok: true });
    const reservation = await reservationByEvent(shortName);
    expect(depotShortNotice(reservation.pickupDate, reservation.createdAt)).toBe(true);
  });

  it('het lid annuleert de korte aanvraag', async () => {
    as('post');
    const reservation = await reservationByEvent(`${eventName} kort`);
    const result = await cancelReservationAction(reservation.id);
    expect(result.ok).toBe(true);
    expect((await reservationByEvent(`${eventName} kort`)).status).toBe('CANCELLED');
  });
});
