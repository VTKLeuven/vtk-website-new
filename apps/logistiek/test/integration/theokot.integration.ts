import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { currentWorkingYear } from '@vtk/auth';
import { SAVE_IDLE } from '@vtk/ui/save-state';

/**
 * Het Theokot leent zijn eigen materiaal uit via dezelfde tabellen, hetzelfde
 * formulier en dezelfde acties als Logistiek, maar los ervan: een eigen
 * aanvraag, een eigen recht, eigen lijsten en een eigen melding.
 */

const mail = vi.hoisted(() => ({
  sent: [] as Array<{ to: string; cc?: string | string[]; from?: string; subject: string; text: string }>,
}));
vi.mock('@vtk/mail', () => ({
  sendMail: vi.fn(async (input: (typeof mail.sent)[number]) => {
    mail.sent.push(input);
    return true;
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

type FakeSession = {
  user: { id: string; isSuperAdmin: boolean; name: string; email: string };
  groups: Array<{ id: string; type: string; nameNl: string; nameEn: string }>;
  permissions: string[];
  roleIds: string[];
};
const current = vi.hoisted(() => ({ session: null as unknown }));
vi.mock('@/lib/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/session')>();
  type Session = Parameters<typeof actual.canManage>[0];
  const session = () => current.session as Session;
  const need = (ok: boolean) => {
    if (!ok) throw new Error('FORBIDDEN');
    return session();
  };
  return {
    ...actual,
    getSession: async () => session(),
    requireSession: async () => session(),
    requireManage: async () => need(actual.canManage(session())),
    requireOwnerManage: async (owner: 'LOGISTIEK' | 'THEOKOT') => need(actual.canManageOwner(session(), owner)),
  };
});

const { cancelReservationAction, createReservationAction, editReservationAction } = await import(
  '@/app/actions/uitleen'
);
const { approveReservationAction, bulkMarkPickedUpAction, markPickedUpAction, markReturnedAction, saveItemAction } =
  await import('@/app/actions/beheer');
const { adminInventory, adminReservationsOpen, getCatalog } = await import('@/lib/uitleen-server');
const { sendTeamDigests } = await import('@/lib/uitleen-mail');

const run = randomUUID().slice(0, 8);
const ids = {
  lid: randomUUID(),
  beheer: randomUUID(),
  groep: `theo-groep-${run}`,
  rol: `theo-rol-${run}`,
  loods: `theo-loods-${run}`,
  spel: `theo-spel-${run}`,
};

const member = (): FakeSession => ({
  user: { id: ids.lid, isSuperAdmin: false, name: 'Lid Voorbeeld', email: `lid-${run}@vtk.test` },
  groups: [{ id: ids.groep, type: 'PRAESIDIUM', nameNl: 'Testpost', nameEn: 'Test post' }],
  permissions: [],
  roleIds: [],
});
const manager = (permission: string): FakeSession => ({
  user: { id: ids.beheer, isSuperAdmin: false, name: 'Beheer Voorbeeld', email: `beheer-${run}@vtk.test` },
  groups: [],
  permissions: [permission],
  roleIds: [],
});
const approve = (id: string) => {
  const form = new FormData();
  form.set('reservationId', id);
  form.set('paymentMode', 'OFFLINE');
  return approveReservationAction(SAVE_IDLE, form);
};
const as = (session: FakeSession) => {
  current.session = session;
};

const input = (lines: Array<{ itemId: string; quantity: number }>, over: Record<string, unknown> = {}) => ({
  requesterType: 'INTERN',
  groupId: ids.groep,
  eventName: `Spelavond ${run}`,
  pickupDate: '2031-03-10',
  returnDate: '2031-03-11',
  lines,
  ...over,
});
const mine = () =>
  prisma.uitleenReservation.findMany({
    where: { userId: ids.lid },
    include: { lines: true },
    orderBy: { owner: 'asc' },
  });

let digestBefore: { value: unknown } | null = null;

beforeAll(async () => {
  digestBefore = await prisma.setting.findUnique({ where: { key: 'logistiek.teamDigest' } });
  await prisma.user.createMany({
    data: [
      { id: ids.lid, name: 'Lid Voorbeeld', email: `lid-${run}@vtk.test` },
      { id: ids.beheer, name: 'Beheer Voorbeeld', email: `beheer-${run}@vtk.test` },
    ],
  });
  await prisma.group.create({
    data: { id: ids.groep, code: `T${run}`, slug: ids.groep, nameNl: 'Testpost', nameEn: 'Test post', type: 'PRAESIDIUM' },
  });
  await prisma.uitleenItem.createMany({
    data: [
      { id: ids.loods, name: `Statafel ${run}`, quantity: 10 },
      { id: ids.spel, name: `Catan ${run}`, quantity: 2, owner: 'THEOKOT' },
    ],
  });
  await prisma.role.create({
    data: {
      id: ids.rol,
      code: ids.rol,
      nameNl: 'Test Theokot',
      nameEn: 'Test Theokot',
      permissions: { create: [{ permission: { connect: { code: 'logistiek.theokot' } } }] },
    },
  });
  await prisma.userRole.create({ data: { userId: ids.beheer, roleId: ids.rol, year: currentWorkingYear() } });
});

beforeEach(async () => {
  mail.sent.length = 0;
  await prisma.uitleenReservation.deleteMany({ where: { userId: ids.lid } });
  await prisma.setting.deleteMany({ where: { key: 'logistiek.teamDigest' } });
  as(member());
});

afterAll(async () => {
  await prisma.uitleenReservation.deleteMany({ where: { userId: ids.lid } });
  await prisma.uitleenItem.deleteMany({ where: { id: { in: [ids.loods, ids.spel] } } });
  await prisma.uitleenItem.deleteMany({ where: { name: { contains: run } } });
  await prisma.userRole.deleteMany({ where: { roleId: ids.rol } });
  await prisma.role.delete({ where: { id: ids.rol } });
  await prisma.group.delete({ where: { id: ids.groep } });
  await prisma.user.deleteMany({ where: { id: { in: [ids.lid, ids.beheer] } } });
  await prisma.setting.deleteMany({ where: { key: 'logistiek.teamDigest' } });
  if (digestBefore) {
    await prisma.setting.create({ data: { key: 'logistiek.teamDigest', value: digestBefore.value as object } });
  }
});

describe('aanvragen bij het Theokot', () => {
  it('splitst één formulier in twee aanvragen, elk met enkel het eigen materiaal', async () => {
    const result = await createReservationAction(
      input(
        [
          { itemId: ids.loods, quantity: 3 },
          { itemId: ids.spel, quantity: 1 },
        ],
        { delivery: true, deliveryNote: 'zaal 2' }
      )
    );
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && [...(result.owners ?? [])].sort()).toEqual(['LOGISTIEK', 'THEOKOT']);

    const [logistiek, theokot] = await mine();
    expect(logistiek).toMatchObject({ owner: 'LOGISTIEK', delivery: true });
    expect(logistiek.lines.map((line) => line.itemId)).toEqual([ids.loods]);
    // De levering is een dienst van Logistiek, voor hun materiaal.
    expect(theokot).toMatchObject({ owner: 'THEOKOT', delivery: false });
    expect(theokot.lines.map((line) => line.itemId)).toEqual([ids.spel]);
  });

  it('dient er één in wanneer alles van het Theokot is', async () => {
    const result = await createReservationAction(input([{ itemId: ids.spel, quantity: 1 }]));
    expect(result).toMatchObject({ ok: true, owners: ['THEOKOT'] });
    expect((await mine()).map((row) => row.owner)).toEqual(['THEOKOT']);
  });

  it('bewaart niets wanneer een van de twee niet kan', async () => {
    const result = await createReservationAction(
      input([
        { itemId: ids.loods, quantity: 1 },
        { itemId: ids.spel, quantity: 3 },
      ])
    );
    expect(result.ok).toBe(false);
    expect(await mine()).toHaveLength(0);
  });

  it('geeft een externe geen materiaal van het Theokot', async () => {
    as({ ...member(), groups: [] });
    const result = await createReservationAction(
      input([{ itemId: ids.spel, quantity: 1 }], { requesterType: 'EXTERN', groupId: null, requesterName: 'Iemand' })
    );
    expect(result.ok).toBe(false);
    expect(await mine()).toHaveLength(0);
  });

  it('laat bij het bewerken geen materiaal van de andere eigenaar toe', async () => {
    await createReservationAction(input([{ itemId: ids.spel, quantity: 1 }]));
    const [row] = await mine();
    const result = await editReservationAction(row.id, input([{ itemId: ids.loods, quantity: 1 }]));
    expect(result.ok).toBe(false);
    expect((await mine())[0].lines.map((line) => line.itemId)).toEqual([ids.spel]);
  });
});

describe('beheer', () => {
  it('houdt de lijsten, de catalogus en de inventaris uit elkaar', async () => {
    await createReservationAction(
      input([
        { itemId: ids.loods, quantity: 1 },
        { itemId: ids.spel, quantity: 1 },
      ])
    );
    const [logistiek, theokot] = await mine();
    const listed = async (kind: 'material' | 'theokot') =>
      (await adminReservationsOpen(undefined, kind)).map((row) => row.id);
    expect(await listed('material')).toContain(logistiek.id);
    expect(await listed('material')).not.toContain(theokot.id);
    expect(await listed('theokot')).toEqual(expect.arrayContaining([theokot.id]));
    expect(await listed('theokot')).not.toContain(logistiek.id);

    const names = (catalog: Awaited<ReturnType<typeof getCatalog>>) =>
      catalog.flatMap((category) => category.items.map((item) => item.id));
    expect(names(await getCatalog())).not.toContain(ids.spel);
    expect(names(await getCatalog('THEOKOT'))).toContain(ids.spel);
    expect((await adminInventory('THEOKOT')).items.map((item) => item.id)).not.toContain(ids.loods);
  });

  it('geeft het ene recht het andere niet', async () => {
    await createReservationAction(
      input([
        { itemId: ids.loods, quantity: 1 },
        { itemId: ids.spel, quantity: 1 },
      ])
    );
    const [logistiek, theokot] = await mine();

    as(manager('logistiek.manage'));
    await expect(approve(theokot.id)).rejects.toThrow('FORBIDDEN');
    as(manager('logistiek.theokot'));
    await expect(approve(logistiek.id)).rejects.toThrow('FORBIDDEN');
    // Ook niet in een selectie waar een eigen aanvraag tussen zit.
    await expect(bulkMarkPickedUpAction([theokot.id, logistiek.id])).rejects.toThrow('FORBIDDEN');
    expect((await mine()).map((row) => row.status)).toEqual(['REQUESTED', 'REQUESTED']);
  });

  it('loopt van goedkeuren tot terugbrengen, met een mail van het Theokot', async () => {
    await createReservationAction(input([{ itemId: ids.spel, quantity: 1 }]));
    const [row] = await mine();
    mail.sent.length = 0;

    as(manager('logistiek.theokot'));
    expect(await approve(row.id)).toMatchObject({ status: 'success' });
    const decision = mail.sent.find((sent) => sent.to === `lid-${run}@vtk.test`);
    expect(decision?.subject).toContain('VTK Theokot');
    expect(decision?.text).toContain('Theokot');
    expect(decision?.text).not.toMatch(/Logistiek/);

    expect(await markPickedUpAction(row.id)).toMatchObject({ ok: true });
    expect(await markReturnedAction(row.id, {})).toMatchObject({ ok: true });
    expect((await mine())[0].status).toBe('RETURNED');
  });

  it('zet een nieuw item in de inventaris van wie het toevoegt, en nergens anders', async () => {
    const form = (owner: string) => {
      const data = new FormData();
      data.set('name', `Nieuw ${owner} ${run}`);
      data.set('quantity', '1');
      data.set('condition', 'WERKT');
      data.set('owner', owner);
      return data;
    };
    as(manager('logistiek.theokot'));
    expect((await saveItemAction(SAVE_IDLE, form('THEOKOT'))).status).toBe('success');
    await expect(saveItemAction(SAVE_IDLE, form('LOGISTIEK'))).rejects.toThrow('FORBIDDEN');
    const rows = await prisma.uitleenItem.findMany({ where: { name: { startsWith: 'Nieuw', endsWith: run } } });
    expect(rows.map((item) => item.owner)).toEqual(['THEOKOT']);
  });
});

describe('melding aan het Theokot', () => {
  const toManager = () => mail.sent.filter((sent) => [sent.to].flat().includes(`beheer-${run}@vtk.test`));

  it('gaat naar wie het recht heeft, enkel over het Theokot', async () => {
    await createReservationAction(
      input([
        { itemId: ids.loods, quantity: 1 },
        { itemId: ids.spel, quantity: 1 },
      ])
    );
    mail.sent.length = 0;
    await sendTeamDigests();
    const received = toManager();
    expect(received).toHaveLength(1);
    expect(received[0].subject).toContain('VTK Theokot');
    expect(received[0].text).toContain(`Catan ${run}`);
    expect(received[0].text).not.toContain(`Statafel ${run}`);
    expect(received[0].text).toContain('/beheer/theokot/aanvragen');
    // En de melding van Logistiek noemt het spel niet.
    for (const sent of mail.sent.filter((entry) => !toManager().includes(entry))) {
      if (!sent.subject.includes('Theokot')) expect(sent.text).not.toContain(`Catan ${run}`);
    }
  });

  it('meldt een annulatie van iets wat al goedgekeurd was', async () => {
    await createReservationAction(input([{ itemId: ids.spel, quantity: 1 }]));
    const [row] = await mine();
    await prisma.uitleenReservation.update({
      where: { id: row.id },
      data: { status: 'APPROVED', teamNotifiedAt: new Date() },
    });
    mail.sent.length = 0;
    expect(await cancelReservationAction(row.id)).toMatchObject({ ok: true });
    await sendTeamDigests();
    expect(toManager().map((sent) => sent.subject).join()).toMatch(/geannuleerd/);
  });
});
