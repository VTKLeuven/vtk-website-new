import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@vtk/db';
import { toDateInputValue } from '@/lib/uitleen';

/**
 * Meldingen per teamlid (M21), tegen een echte database.
 *
 * Een gedeelde mailbox in de lijst van materiaal, drie teamleden en twee leden
 * die aanvragen. Anna (in de lijst) kiest zelf: nieuw en geannuleerd meteen,
 * aanpassingen per uur. Bram kiest per uur. Cas koos ook "meteen" maar is niet
 * (meer) in het team. Elke stap loopt langs de echte server actions en de echte
 * bundel van de onderhoudsworker; enkel de sessie, de mail en de Next-cache
 * zijn vervangen.
 */

type SentMail = { to: string; cc?: string | string[]; subject: string; text: string };
// `sent` per stap, `all` over de hele suite (voor wie nooit iets mocht krijgen).
const mail = vi.hoisted(() => ({ sent: [] as SentMail[], all: [] as SentMail[] }));

vi.mock('@vtk/mail', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vtk/mail')>()),
  sendMail: vi.fn(async (input: SentMail) => {
    mail.sent.push(input);
    mail.all.push(input);
    return true;
  }),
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

const { createReservationAction, editReservationAction, cancelReservationAction } = await import(
  '@/app/actions/uitleen'
);
const { saveNotifyPreferencesAction } = await import('@/app/actions/beheer/meldingen');
const { sendTeamDigests } = await import('@/lib/uitleen-mail');

const DAY = 24 * 60 * 60 * 1000;
const tag = randomUUID().slice(0, 8);

function dayFromNow(days: number): string {
  return toDateInputValue(new Date(Date.now() + days * DAY));
}

const ids = {
  lid: randomUUID(),
  ander: randomUUID(),
  anna: randomUUID(),
  bram: randomUUID(),
  cas: randomUUID(),
  feest: randomUUID(),
  tafel: randomUUID(),
};

const shared = `gedeeld-${tag}@vtk.test`;
const address = {
  annaUni: `anna-${tag}@vtk.test`,
  annaPersonal: `anna-${tag}@thuis.test`,
  bram: `bram-${tag}@vtk.test`,
  cas: `cas-${tag}@vtk.test`,
};

const team = (userId: string, name: string, email: string): Persona => ({
  userId,
  name,
  email,
  groups: [],
  permissions: ['logistiek.manage'],
});
const people = {
  lid: { userId: ids.lid, name: 'Lid Feest', email: `lid-${tag}@vtk.test`, groups: [{ id: ids.feest, type: 'PRAESIDIUM' as const }], permissions: [] },
  ander: { userId: ids.ander, name: 'Ander Lid', email: `ander-${tag}@vtk.test`, groups: [{ id: ids.feest, type: 'PRAESIDIUM' as const }], permissions: [] },
  anna: team(ids.anna, 'Anna Team', address.annaUni),
  bram: team(ids.bram, 'Bram Team', address.bram),
};

function as(who: keyof typeof people) {
  session.current = people[who];
}

function request(eventName: string, pickupInDays = 14) {
  return {
    requesterType: 'INTERN',
    groupId: ids.feest,
    eventName,
    eventLocation: 'Waaiberg',
    eventStart: `${dayFromNow(pickupInDays)}T20:00`,
    expectedAttendance: '100',
    contactName: 'Nonkel Roger',
    contactPhone: '0470 00 00 00',
    pickupDate: dayFromNow(pickupInDays),
    returnDate: dayFromNow(pickupInDays + 1),
    pickupPart: 'voormiddag',
    returnPart: 'voormiddag',
    createEvent: false,
    lines: [{ itemId: ids.tafel, quantity: 2 }],
  };
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

/** De negen keuzes; wat niet genoemd is, is "nooit". */
function choices(userId: string, materiaal: Partial<Record<'NEW' | 'CHANGED' | 'CANCELLED', string>>) {
  const fields: Record<string, string> = { userId };
  for (const kind of ['materiaal', 'flesserke', 'transport']) {
    for (const event of ['NEW', 'CHANGED', 'CANCELLED'] as const) {
      fields[`${kind}-${event}`] = (kind === 'materiaal' && materiaal[event]) || 'NEVER';
    }
  }
  return form(fields);
}

/** De mails waarin dit adres staat, als ontvanger of in kopie. */
function mailsTo(addr: string, from: SentMail[] = mail.sent): SentMail[] {
  return from.filter((sent) =>
    [sent.to, ...(Array.isArray(sent.cc) ? sent.cc : sent.cc ? [sent.cc] : [])]
      .map((value) => value.toLowerCase())
      .includes(addr.toLowerCase())
  );
}

/** Mails over aanvragen van deze test (de gedeelde database kan meer bevatten). */
function about(sent: SentMail[], eventName: string): SentMail[] {
  return sent.filter((entry) => entry.text.includes(eventName));
}

/** Een tick van de onderhoudsworker, met beide bundelklokken op nul. */
async function tick() {
  await prisma.setting.deleteMany({ where: { key: { in: ['logistiek.teamDigest', 'logistiek.teamNoticeDigest'] } } });
  // Vijf minuten verder: de bundel pakt pas op wat minstens twee minuten oud is.
  await sendTeamDigests(new Date(Date.now() + 5 * 60 * 1000));
}

const restore: Record<string, unknown> = {};
const SETTING_KEYS = ['logistiek.settings', 'logistiek.teamDigest', 'logistiek.teamNoticeDigest'];

beforeAll(async () => {
  for (const key of SETTING_KEYS) {
    restore[key] = (await prisma.setting.findUnique({ where: { key } }))?.value;
  }
  const current = (restore['logistiek.settings'] ?? {}) as Record<string, unknown>;
  const notifyEmails = { materiaal: [shared, address.annaUni], flesserke: [], transport: [] };
  await prisma.setting.upsert({
    where: { key: 'logistiek.settings' },
    create: { key: 'logistiek.settings', value: { notifyEmails } },
    update: { value: { ...current, notifyEmails } },
  });

  await prisma.user.createMany({
    data: [
      { id: ids.lid, name: people.lid.name, email: people.lid.email },
      { id: ids.ander, name: people.ander.name, email: people.ander.email },
      // Het recht via de superadmin-bypass: `userHasPermission` kijkt dat bij elke verzending na.
      {
        id: ids.anna,
        name: people.anna.name,
        email: address.annaUni,
        personalEmail: address.annaPersonal,
        emailPreference: 'PERSONAL',
        isSuperAdmin: true,
      },
      { id: ids.bram, name: people.bram.name, email: address.bram, isSuperAdmin: true },
      { id: ids.cas, name: 'Cas Oud-teamlid', email: address.cas },
    ],
  });
  await prisma.group.create({
    data: { id: ids.feest, code: `feest-${tag}`, slug: `feest-${tag}`, nameNl: `Feest ${tag}`, nameEn: `Party ${tag}`, type: 'PRAESIDIUM' },
  });
  await prisma.uitleenItem.create({ data: { id: ids.tafel, name: `Tafel ${tag}`, quantity: 50 } });
});

afterAll(async () => {
  const users = Object.values(ids);
  const reservations = await prisma.uitleenReservation.findMany({ where: { userId: { in: users } }, select: { id: true } });
  const reservationIds = reservations.map((row) => row.id);
  await prisma.uitleenTeamNotice.deleteMany({ where: { requesterId: { in: users } } });
  await prisma.uitleenAuditLog.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenReservationLine.deleteMany({ where: { reservationId: { in: reservationIds } } });
  await prisma.uitleenReservation.deleteMany({ where: { id: { in: reservationIds } } });
  await prisma.uitleenItem.deleteMany({ where: { id: ids.tafel } });
  await prisma.group.deleteMany({ where: { id: ids.feest } });
  // De keuzes gaan mee met de gebruiker (cascade).
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  for (const key of SETTING_KEYS) {
    const value = restore[key];
    if (value === undefined) await prisma.setting.deleteMany({ where: { key } });
    else
      await prisma.setting.upsert({
        where: { key },
        create: { key, value: value as object },
        update: { value: value as object },
      });
  }
});

beforeEach(() => {
  mail.sent.length = 0;
  session.current = null;
});

describe('Meldingen per teamlid', () => {
  const zonder = `TEST Zonder keuze ${tag}`;
  const quiz = `TEST Quiz ${tag}`;

  it('zonder eigen keuzes verandert er niets: de lijst krijgt de bundel, niemand meteen', async () => {
    as('lid');
    expect(await createReservationAction(request(zonder))).toMatchObject({ ok: true });
    expect(about(mail.sent, zonder)).toEqual([]);

    await tick();
    const sent = about(mail.sent, zonder);
    expect(sent).toHaveLength(1);
    expect(mailsTo(shared)).toHaveLength(1);
    // Anna staat in de lijst met haar universiteitsadres en krijgt de bundel mee.
    expect(about(mailsTo(address.annaUni), zonder)).toHaveLength(1);
  });

  it('een teamlid kiest zelf; voor iemand buiten het team kan dat niet', async () => {
    as('anna');
    expect(
      await saveNotifyPreferencesAction(
        { status: 'idle' },
        choices(ids.anna, { NEW: 'IMMEDIATE', CHANGED: 'HOURLY', CANCELLED: 'IMMEDIATE' })
      )
    ).toMatchObject({ status: 'success' });
    as('bram');
    expect(
      await saveNotifyPreferencesAction(
        { status: 'idle' },
        choices(ids.bram, { NEW: 'HOURLY', CANCELLED: 'HOURLY' })
      )
    ).toMatchObject({ status: 'success' });
    // Een lid zonder beheerrecht in het team zetten, lukt niet langs het scherm.
    expect(
      await saveNotifyPreferencesAction({ status: 'idle' }, choices(ids.lid, { NEW: 'IMMEDIATE' }))
    ).toMatchObject({ status: 'error', code: 'NOT_IN_TEAM' });
    expect(await prisma.uitleenNotifyPreference.count({ where: { userId: ids.anna } })).toBe(9);

    // Cas koos ooit "meteen" en is niet meer in het team.
    await prisma.uitleenNotifyPreference.createMany({
      data: (['NEW', 'CHANGED', 'CANCELLED'] as const).map((event) => ({
        userId: ids.cas,
        kind: 'materiaal' as const,
        event,
        timing: 'IMMEDIATE' as const,
      })),
    });
  });

  it('nieuw: meteen naar Anna op haar eigen adres, Bram en de lijst in de bundel, Anna niet nog eens', async () => {
    as('lid');
    expect(await createReservationAction(request(quiz))).toMatchObject({ ok: true });
    const meteen = about(mail.sent, quiz);
    expect(meteen).toHaveLength(1);
    expect(meteen[0]).toMatchObject({ to: address.annaPersonal });
    expect(meteen[0].subject).toBe(`VTK Logistiek: nieuwe materiaalaanvraag, ${quiz}`);

    mail.sent.length = 0;
    await tick();
    const list = about(mailsTo(shared), quiz);
    expect(list).toHaveLength(1);
    // Anna valt uit de lijst nu ze zelf koos: geen tweede mail.
    expect(list[0].cc ?? []).not.toContain(address.annaUni);
    expect(about(mailsTo(address.annaUni), quiz)).toEqual([]);
    expect(about(mailsTo(address.annaPersonal), quiz)).toEqual([]);
    expect(about(mailsTo(address.bram), quiz)).toHaveLength(1);
    expect(mailsTo(address.cas)).toEqual([]);
  });

  it('aangepast: enkel Anna, in de bundel, met de aanvraag zoals ze nu staat', async () => {
    const reservation = await prisma.uitleenReservation.findFirstOrThrow({ where: { eventName: quiz } });
    as('lid');
    expect(
      await editReservationAction(reservation.id, { ...request(quiz), lines: [{ itemId: ids.tafel, quantity: 7 }] })
    ).toMatchObject({ ok: true });
    expect(about(mail.sent, quiz)).toEqual([]);

    await tick();
    const sent = about(mail.sent, quiz);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(address.annaPersonal);
    expect(sent[0].subject).toBe(`VTK Logistiek: materiaalaanvraag aangepast, ${quiz}`);
    expect(sent[0].text).toContain(`- 7 x Tafel ${tag}`);
  });

  it('geannuleerd: meteen naar Anna, daarna naar Bram en de lijst in de bundel', async () => {
    const reservation = await prisma.uitleenReservation.findFirstOrThrow({ where: { eventName: quiz } });
    as('lid');
    expect(await cancelReservationAction(reservation.id)).toMatchObject({ ok: true });
    const meteen = about(mail.sent, quiz);
    expect(meteen).toHaveLength(1);
    expect(meteen[0]).toMatchObject({ to: address.annaPersonal });
    expect(meteen[0].subject).toBe(`VTK Logistiek: materiaalaanvraag geannuleerd, ${quiz}`);

    mail.sent.length = 0;
    await tick();
    expect(about(mailsTo(address.bram), quiz)).toHaveLength(1);
    expect(about(mailsTo(shared), quiz)).toHaveLength(1);
    expect(about(mailsTo(address.annaPersonal), quiz)).toEqual([]);
    expect(mailsTo(address.cas)).toEqual([]);
  });

  it('nieuw en geannuleerd binnen het uur: wie per uur koos, hoort er niets van', async () => {
    const kort = `TEST Kort ${tag}`;
    as('ander');
    expect(await createReservationAction(request(kort))).toMatchObject({ ok: true });
    const reservation = await prisma.uitleenReservation.findFirstOrThrow({ where: { eventName: kort } });
    expect(await cancelReservationAction(reservation.id)).toMatchObject({ ok: true });
    // Anna kreeg beide meteen.
    expect(about(mailsTo(address.annaPersonal), kort)).toHaveLength(2);

    mail.sent.length = 0;
    await tick();
    expect(about(mailsTo(address.bram), kort)).toEqual([]);
    expect(about(mail.sent, kort)).toEqual([]);
  });

  it('dringend: wie per uur koos, krijgt het meteen, net als de lijst', async () => {
    const morgen = `TEST Morgen ${tag}`;
    // De rem van drie mails per uur leegmaken: Anna kreeg er al twee over dit lid.
    await prisma.uitleenTeamNotice.deleteMany({ where: { requesterId: ids.ander } });
    as('ander');
    expect(await createReservationAction(request(morgen, 1))).toMatchObject({ ok: true });
    expect(about(mailsTo(address.annaPersonal), morgen)).toHaveLength(1);
    expect(about(mailsTo(address.bram), morgen)).toHaveLength(1);
    expect(about(mailsTo(shared), morgen)).toHaveLength(1);

    mail.sent.length = 0;
    await tick();
    expect(about(mail.sent, morgen)).toEqual([]);
  });

  it('de rem: na drie mails binnen het uur vertrekt niets meer meteen, de bundel brengt de rest', async () => {
    await prisma.uitleenTeamNotice.deleteMany({ where: { requesterId: ids.ander } });
    as('ander');
    const names = [1, 2, 3, 4].map((n) => `TEST Reeks ${n} ${tag}`);
    for (const name of names) expect(await createReservationAction(request(name))).toMatchObject({ ok: true });
    expect(names.map((name) => about(mailsTo(address.annaPersonal), name).length)).toEqual([1, 1, 1, 0]);

    mail.sent.length = 0;
    await tick();
    const anna = mailsTo(address.annaPersonal);
    expect(anna).toHaveLength(1);
    expect(anna[0].text).toContain(names[3]);
    expect(anna[0].text).not.toContain(names[0]);
    // Bram krijgt alle vier in één bundel.
    const bram = mailsTo(address.bram);
    expect(bram).toHaveLength(1);
    expect(bram[0].subject).toBe('VTK Logistiek: 4 nieuwe materiaalaanvragen');
  });

  it('over je eigen aanvraag krijg je niets', async () => {
    const eigen = `TEST Eigen ${tag}`;
    await prisma.uitleenTeamNotice.deleteMany({ where: { requesterId: ids.anna } });
    session.current = { ...people.anna, groups: [{ id: ids.feest, type: 'PRAESIDIUM' }] };
    expect(await createReservationAction(request(eigen))).toMatchObject({ ok: true });
    expect(about(mailsTo(address.annaPersonal), eigen)).toEqual([]);

    await tick();
    expect(about(mailsTo(address.annaPersonal), eigen)).toEqual([]);
    expect(about(mailsTo(address.bram), eigen)).toHaveLength(1);
  });

  it('wie uit het team is, kreeg in heel dit verhaal niets', () => {
    expect(mail.all.length).toBeGreaterThan(10);
    expect(mailsTo(address.cas, mail.all)).toEqual([]);
  });
});
