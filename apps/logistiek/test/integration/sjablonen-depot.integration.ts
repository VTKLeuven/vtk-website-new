import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { SAVE_IDLE, type SaveState } from '@vtk/ui/save-state';

/**
 * Sjablonen met materiaal uit het depot van de provincie (D15), tegen een echte
 * database: bewaren vanaf een aanvraag (gemengd en enkel depot), met de hand in
 * de editor, vanuit het mandje op /materiaal, en weghalen. De artikels zijn
 * rijen die de test zelf aanmaakt; er is geen netwerk.
 */

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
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
    requireOwnerManage: vi.fn(async (owner: 'LOGISTIEK' | 'THEOKOT') => {
      const p = payload();
      if (!original.canManageOwner(p as never, owner)) throw new Error('FORBIDDEN');
      return p;
    }),
  };
});

const { createTemplateFromSelectionAction } = await import('@/app/actions/uitleen');
const { saveTemplateAction, saveTemplateFromReservationAction, deleteTemplateAction } = await import(
  '@/app/actions/beheer/sjablonen'
);
const { requestTemplates, adminRequestTemplates } = await import('@/lib/uitleen-server');

const tag = randomUUID().slice(0, 8);
const ids = {
  post: randomUUID(),
  extern: randomUUID(),
  team: randomUUID(),
  feest: randomUUID(),
  tafel: randomUUID(),
  tent: `test-sjabloon-tent-${tag}`,
  podium: `test-sjabloon-podium-${tag}`,
  weg: `test-sjabloon-weg-${tag}`,
  los: `test-sjabloon-los-${tag}`, // enkel in een sjabloon, nergens in een aanvraag
};

const people = {
  post: {
    userId: ids.post,
    name: 'Sjabloon Postlid',
    email: `sjabloon-post-${tag}@vtk.test`,
    groups: [{ id: ids.feest, type: 'PRAESIDIUM' as const }],
    permissions: [],
  },
  extern: {
    userId: ids.extern,
    name: 'Sjabloon Extern',
    email: `sjabloon-extern-${tag}@vtk.test`,
    groups: [],
    permissions: [],
  },
  team: {
    userId: ids.team,
    name: 'Sjabloon Team',
    email: `sjabloon-team-${tag}@vtk.test`,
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

function day(offset: number): Date {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  return new Date(date.getTime() + offset * 24 * 60 * 60 * 1000);
}

/** Een aanvraag zoals ze na het indienen in de database staat, met lijnen uit de loods en het depot. */
async function reservation(
  eventName: string,
  lines: Array<{ itemId: string; quantity: number }>,
  depotLines: Array<{ provincieItemId: string; quantity: number; requestedQuantity?: number }>
): Promise<string> {
  const created = await prisma.uitleenReservation.create({
    data: {
      userId: ids.post,
      requesterType: 'INTERN',
      groupId: ids.feest,
      eventName,
      pickupDate: day(30),
      returnDate: day(32),
      totalPriceCents: 0,
      totalDepositCents: 0,
      lines: {
        create: lines.map((line) => ({
          itemId: line.itemId,
          itemName: 'Schraagtafel',
          quantity: line.quantity,
          unitPriceCents: 0,
          unitDepositCents: 0,
        })),
      },
      depotLines: {
        create: depotLines.map((line) => ({
          provincieItemId: line.provincieItemId,
          itemName: line.provincieItemId,
          rentMagicId: line.provincieItemId,
          quantity: line.quantity,
          requestedQuantity: line.requestedQuantity ?? null,
        })),
      },
    },
    select: { id: true },
  });
  return created.id;
}

async function templateNamed(name: string) {
  return prisma.uitleenRequestTemplate.findFirstOrThrow({
    where: { name },
    include: {
      lines: { select: { itemId: true, quantity: true } },
      depotLines: { select: { provincieItemId: true, quantity: true }, orderBy: { provincieItemId: 'asc' } },
    },
  });
}

async function saveState(action: (prev: SaveState, data: FormData) => Promise<SaveState>, fields: Record<string, string>) {
  return action(SAVE_IDLE, form(fields));
}

beforeAll(async () => {
  await prisma.user.createMany({
    data: Object.values(people).map((p) => ({ id: p.userId, name: p.name, email: p.email })),
  });
  await prisma.group.create({
    data: {
      id: ids.feest,
      code: `sjabloon-${tag}`,
      slug: `sjabloon-${tag}`,
      nameNl: `Sjabloon ${tag}`,
      nameEn: `Sjabloon ${tag}`,
      type: 'PRAESIDIUM',
    },
  });
  await prisma.uitleenItem.create({ data: { id: ids.tafel, name: `Schraagtafel sjabloon ${tag}`, quantity: 8 } });
  const now = new Date();
  await prisma.provincieItem.createMany({
    data: [
      {
        id: ids.tent,
        rentMagicId: `S${tag}1`,
        name: `Partytent sjabloon ${tag}`,
        warehouses: ['Leuven'],
        periodPrices: [{ label: 'Weekend', price: 'EUR 40' }],
        maxPerCustomer: 3,
        itemUrl: 'https://example.invalid/tent',
        lastSeenAt: now,
      },
      {
        id: ids.podium,
        rentMagicId: `S${tag}2`,
        name: `Podiumelement sjabloon ${tag}`,
        warehouses: ['Asse'],
        periodPrices: [],
        itemUrl: 'https://example.invalid/podium',
        lastSeenAt: now,
      },
      {
        id: ids.weg,
        rentMagicId: `S${tag}3`,
        name: `Verdwenen sjabloon ${tag}`,
        warehouses: ['Leuven'],
        periodPrices: [],
        maxPerCustomer: 2,
        itemUrl: 'https://example.invalid/weg',
        lastSeenAt: now,
        missingSince: now,
      },
    ],
  });
});

afterAll(async () => {
  const users = Object.values(people).map((p) => p.userId);
  // Een sjabloon weghalen neemt zijn lijnen mee; daarna houdt niets de artikels nog vast.
  await prisma.uitleenRequestTemplate.deleteMany({ where: { createdById: { in: users } } });
  await prisma.uitleenReservation.deleteMany({ where: { userId: { in: users } } });
  await prisma.provincieItem.deleteMany({ where: { id: { in: [ids.tent, ids.podium, ids.weg, ids.los] } } });
  await prisma.uitleenItem.deleteMany({ where: { id: ids.tafel } });
  await prisma.group.deleteMany({ where: { id: ids.feest } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
});

beforeEach(() => {
  session.current = null;
});

describe('Sjablonen met depotlijnen (D15)', () => {
  it('"Opslaan als sjabloon" op een gemengde aanvraag houdt beide soorten, met het aantal van de aanvraag', async () => {
    // Het team kende 2 van de 3 gevraagde tenten toe: het sjabloon neemt wat er
    // nu staat, zoals bij de loods.
    const id = await reservation(
      `TEST Sjabloon gemengd ${tag}`,
      [{ itemId: ids.tafel, quantity: 4 }],
      [
        { provincieItemId: ids.tent, quantity: 2, requestedQuantity: 3 },
        { provincieItemId: ids.podium, quantity: 6 },
      ]
    );
    as('team');
    const result = await saveState(saveTemplateFromReservationAction, {
      reservationId: id,
      name: `TEST Gemengd ${tag}`,
    });
    expect(result).toMatchObject({ status: 'success', detail: undefined });
    const template = await templateNamed(`TEST Gemengd ${tag}`);
    expect(template.groupId).toBe(ids.feest);
    expect(template.lines).toEqual([{ itemId: ids.tafel, quantity: 4 }]);
    expect(template.depotLines).toEqual(
      [
        { provincieItemId: ids.tent, quantity: 2 },
        { provincieItemId: ids.podium, quantity: 6 },
      ].sort((a, b) => a.provincieItemId.localeCompare(b.provincieItemId))
    );
  });

  it('een aanvraag met enkel depotlijnen wordt een sjabloon; wat verdween of te veel is, zegt de melding', async () => {
    // Een oude aanvraag: het podium is intussen weg bij de provincie, en de
    // provincie leent nu nog maar 3 tenten per keer uit.
    const id = await reservation(`TEST Sjabloon depot ${tag}`, [], [
      { provincieItemId: ids.tent, quantity: 5 },
      { provincieItemId: ids.weg, quantity: 1 },
    ]);
    as('team');
    const result = await saveState(saveTemplateFromReservationAction, {
      reservationId: id,
      name: `TEST Enkel depot ${tag}`,
    });
    expect(result.status).toBe('success');
    expect(result.status === 'success' ? result.detail : '').toBe(
      `Sjabloon bewaard; het staat nu in het aanvraagformulier. "Verdwenen sjabloon ${tag}" staat niet meer in de catalogus van de provincie en is weggelaten. Afgetopt op het maximum van de provincie per aanvraag: "Partytent sjabloon ${tag}" op 3.`
    );
    const template = await templateNamed(`TEST Enkel depot ${tag}`);
    expect(template.lines).toEqual([]);
    expect(template.depotLines).toEqual([{ provincieItemId: ids.tent, quantity: 3 }]);
  });

  it('een aanvraag met enkel verdwenen depotartikels zegt waarom er geen sjabloon komt', async () => {
    const id = await reservation(`TEST Sjabloon weg ${tag}`, [], [{ provincieItemId: ids.weg, quantity: 1 }]);
    as('team');
    const result = await saveState(saveTemplateFromReservationAction, {
      reservationId: id,
      name: `TEST Niets over ${tag}`,
    });
    expect(result).toMatchObject({ status: 'error', code: 'DEPOT_GONE' });
    expect(await prisma.uitleenRequestTemplate.count({ where: { name: `TEST Niets over ${tag}` } })).toBe(0);
  });

  it('de editor bewaart depotlijnen, voegt dubbele samen en topt af op het maximum', async () => {
    as('team');
    const result = await saveState(saveTemplateAction, {
      name: `TEST Editor ${tag}`,
      lines: JSON.stringify([{ itemId: ids.tafel, quantity: 2 }]),
      depotLines: JSON.stringify([
        { provincieItemId: ids.tent, quantity: 2 },
        { provincieItemId: ids.tent, quantity: 2 },
        { provincieItemId: ids.podium, quantity: 12 },
      ]),
    });
    expect(result.status).toBe('success');
    expect(result.status === 'success' ? result.detail : '').toBe(
      `Sjabloon aangemaakt; het staat nu in het aanvraagformulier. Afgetopt op het maximum van de provincie per aanvraag: "Partytent sjabloon ${tag}" op 3.`
    );
    const template = await templateNamed(`TEST Editor ${tag}`);
    expect(template.lines).toEqual([{ itemId: ids.tafel, quantity: 2 }]);
    expect(template.depotLines).toEqual(
      [
        { provincieItemId: ids.tent, quantity: 3 },
        { provincieItemId: ids.podium, quantity: 12 },
      ].sort((a, b) => a.provincieItemId.localeCompare(b.provincieItemId))
    );

    // Bijwerken: enkel nog het podium, en geen loods meer.
    const updated = await saveState(saveTemplateAction, {
      templateId: template.id,
      name: `TEST Editor ${tag}`,
      lines: '[]',
      depotLines: JSON.stringify([{ provincieItemId: ids.podium, quantity: 1 }]),
    });
    expect(updated).toMatchObject({ status: 'success', detail: undefined });
    const after = await templateNamed(`TEST Editor ${tag}`);
    expect(after.lines).toEqual([]);
    expect(after.depotLines).toEqual([{ provincieItemId: ids.podium, quantity: 1 }]);
  });

  it('de editor weigert een verdwenen of onbekend artikel, met de naam, en bewaart dan niets', async () => {
    as('team');
    const gone = await saveState(saveTemplateAction, {
      name: `TEST Editor weg ${tag}`,
      lines: JSON.stringify([{ itemId: ids.tafel, quantity: 1 }]),
      depotLines: JSON.stringify([{ provincieItemId: ids.weg, quantity: 1 }]),
    });
    expect(gone).toMatchObject({ status: 'error', code: 'DEPOT_GONE' });
    expect(gone.status === 'error' ? gone.detail : '').toContain(`"Verdwenen sjabloon ${tag}" staat niet meer`);

    const unknown = await saveState(saveTemplateAction, {
      name: `TEST Editor weg ${tag}`,
      depotLines: JSON.stringify([{ provincieItemId: `bestaat-niet-${tag}`, quantity: 1 }]),
    });
    expect(unknown).toMatchObject({ status: 'error', code: 'DEPOT_GONE' });
    expect(await prisma.uitleenRequestTemplate.count({ where: { name: `TEST Editor weg ${tag}` } })).toBe(0);

    const empty = await saveState(saveTemplateAction, {
      name: `TEST Editor leeg ${tag}`,
      lines: '[]',
      depotLines: JSON.stringify([{ provincieItemId: ids.tent, quantity: 0 }]),
    });
    expect(empty).toMatchObject({ status: 'error', code: 'NO_LINES' });
  });

  it('"Sjabloon maken" vanuit het mandje houdt de depotlijnen, afgetopt op het maximum', async () => {
    as('post');
    const result = await createTemplateFromSelectionAction({
      name: `TEST Mandje ${tag}`,
      groupId: ids.feest,
      lines: [{ itemId: ids.tafel, quantity: 3 }],
      depotLines: [
        { itemId: ids.tent, quantity: 9 },
        { itemId: ids.podium, quantity: 2 },
      ],
    });
    expect(result).toMatchObject({ ok: true });
    const template = await templateNamed(`TEST Mandje ${tag}`);
    expect(template.groupId).toBe(ids.feest);
    expect(template.lines).toEqual([{ itemId: ids.tafel, quantity: 3 }]);
    expect(template.depotLines).toEqual(
      [
        { provincieItemId: ids.tent, quantity: 3 },
        { provincieItemId: ids.podium, quantity: 2 },
      ].sort((a, b) => a.provincieItemId.localeCompare(b.provincieItemId))
    );

    // Enkel depot mag ook.
    const depotOnly = await createTemplateFromSelectionAction({
      name: `TEST Mandje depot ${tag}`,
      lines: [],
      depotLines: [{ itemId: ids.podium, quantity: 1 }],
    });
    expect(depotOnly).toMatchObject({ ok: true });
  });

  it('"Sjabloon maken" weigert een verdwenen artikel met zijn naam', async () => {
    as('post');
    const result = await createTemplateFromSelectionAction({
      name: `TEST Mandje weg ${tag}`,
      lines: [{ itemId: ids.tafel, quantity: 1 }],
      depotLines: [{ itemId: ids.weg, quantity: 1 }],
    });
    expect(result).toEqual({
      ok: false,
      error: `"Verdwenen sjabloon ${tag}" staat niet meer in de catalogus van de provincie. Haal het uit je aanvraag en bewaar het sjabloon opnieuw.`,
    });
    expect(await prisma.uitleenRequestTemplate.count({ where: { name: `TEST Mandje weg ${tag}` } })).toBe(0);
  });

  it('een externe kan geen depotlijnen in een sjabloon zetten: de server weigert het hele sjabloon', async () => {
    as('extern');
    const result = await createTemplateFromSelectionAction({
      name: `TEST Extern ${tag}`,
      lines: [],
      depotLines: [{ itemId: ids.tent, quantity: 1 }],
    });
    expect(result).toEqual({ ok: false, error: 'Sjablonen zijn er voor de posten en werkgroepen van VTK.' });
    expect(await prisma.uitleenRequestTemplate.count({ where: { createdById: ids.extern } })).toBe(0);
  });

  it('het aanvraagformulier krijgt de depotlijnen met naam en "verdwenen", zonder prijzen', async () => {
    // Een sjabloon dat een artikel noemt dat later verdween: rechtstreeks, want
    // geen enkele actie laat dat nog toe.
    const created = await prisma.uitleenRequestTemplate.create({
      data: {
        name: `TEST Met verdwenen ${tag}`,
        createdById: ids.team,
        depotLines: {
          create: [
            { provincieItemId: ids.tent, quantity: 1 },
            { provincieItemId: ids.weg, quantity: 2 },
          ],
        },
      },
    });
    const forForm = (await requestTemplates()).find((template) => template.id === created.id);
    expect(forForm?.lines).toEqual([]);
    expect(forForm?.depotLines).toEqual([
      { provincieItemId: ids.tent, name: `Partytent sjabloon ${tag}`, quantity: 1, missing: false },
      { provincieItemId: ids.weg, name: `Verdwenen sjabloon ${tag}`, quantity: 2, missing: true },
    ]);
    const admin = (await adminRequestTemplates()).find((template) => template.id === created.id);
    expect(admin?.depotLines.map((line) => line.provincieItem.name)).toEqual([
      `Partytent sjabloon ${tag}`,
      `Verdwenen sjabloon ${tag}`,
    ]);
    // Wat niet geselecteerd wordt, staat ook niet in de HTML (D14).
    expect(JSON.stringify(forForm)).not.toContain('EUR 40');
    expect(JSON.stringify(admin)).not.toContain('EUR 40');
    expect(JSON.stringify(admin)).not.toContain('periodPrices');
  });

  it('een artikel met sjabloonlijnen is niet te wissen; een sjabloon weghalen neemt zijn depotlijnen mee', async () => {
    await prisma.provincieItem.create({
      data: {
        id: ids.los,
        rentMagicId: `S${tag}4`,
        name: `Los artikel sjabloon ${tag}`,
        warehouses: ['Leuven'],
        periodPrices: [],
        itemUrl: 'https://example.invalid/los',
        lastSeenAt: new Date(),
      },
    });
    as('team');
    expect(
      await saveState(saveTemplateAction, {
        name: `TEST Weg te halen ${tag}`,
        lines: JSON.stringify([{ itemId: ids.tafel, quantity: 1 }]),
        depotLines: JSON.stringify([{ provincieItemId: ids.los, quantity: 1 }]),
      })
    ).toMatchObject({ status: 'success' });
    const template = await templateNamed(`TEST Weg te halen ${tag}`);
    // Restrict, zoals bij een item uit de loods: de sync wist sowieso niets.
    await expect(prisma.provincieItem.delete({ where: { id: ids.los } })).rejects.toThrow();

    expect(await deleteTemplateAction(template.id)).toMatchObject({ ok: true });
    expect(await prisma.uitleenRequestTemplate.count({ where: { id: template.id } })).toBe(0);
    expect(await prisma.uitleenRequestTemplateDepotLine.count({ where: { templateId: template.id } })).toBe(0);
    expect(await prisma.uitleenRequestTemplateLine.count({ where: { templateId: template.id } })).toBe(0);
    // Daarna houdt niets het artikel nog vast.
    await prisma.provincieItem.delete({ where: { id: ids.los } });
  });
});
