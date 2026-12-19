/**
 * Testscenario's voor de uitleendienst: evenementen, materiaal-, flesserke- en
 * ritaanvragen in elke toestand die een post of Logistiek tegenkomt.
 *
 * De gewone seed zet enkel de voertuigen; de inventaris komt in productie uit
 * een import. Een lege dev-site toont dus nergens een afgewezen lijn, een
 * conflict tussen twee aanvragen, een verzette aanvraag of twee ritten die
 * bewust over elkaar liggen, en precies die schermen wil je kunnen aanklikken.
 *
 * **Wat het maakt** (alles begint met "TEST ", data relatief aan vandaag):
 *
 * - een kleine inventaris en een flesserke met ladingen, waarvan er enkele
 *   binnen de maand vervallen en één al vervallen is;
 * - negen evenementen van verschillende posten, twee werkgroepen en een externe;
 * - materiaalaanvragen in elke status: open (ook een last-minute), goedgekeurd
 *   met niet toegekende lijnen ("op"), goedgekeurd en deels klaargezet,
 *   afgehaald, teruggebracht, afgewezen (dubbel, foute datum, overlap),
 *   geannuleerd door de aanvrager, aangepast door het team, verzet, twee
 *   aanvragen die om dezelfde statafels vechten, en een gemengde aanvraag;
 * - flesserkeaanvragen: open, goedgekeurd, teruggebracht met verbruik;
 * - ritten: open, goedgekeurd met chauffeur, heen en terug, twee bewust
 *   overlappende ritten met de kar, afgewezen, geannuleerd, de bakfiets,
 *   bijrijders, en een afgeronde rit;
 * - drie testchauffeurs met beschikbaarheid voor de komende week.
 *
 * De aanvragers zijn zoveel mogelijk de profielen van de test-login
 * (`/test-login`: Carol, Dave, Frank, Eve), zodat je als lid je eigen aanvragen
 * ziet en kan annuleren of aanpassen. Bestaat zo'n profiel nog niet, dan maakt
 * het script de gebruiker aan zoals de test-login dat zou doen; die rijen
 * blijven staan, want de test-login maakt ze toch. Beslissingen staan op naam
 * van Alice (test logistiek).
 *
 * **Er vertrekt geen mail.** Het script roept geen actions aan maar schrijft de
 * rijen zoals de actions dat doen, inclusief de historiek, en zet
 * `teamNotifiedAt`, zodat de bundel van de onderhoudsworker ze overslaat.
 *
 * **Opnieuw draaien** ruimt eerst op wat de vorige keer gemaakt werd en zet alles
 * opnieuw, met datums vanaf vandaag. `--reset` ruimt enkel op. Opruimen gaat op
 * de id's die in de `Setting` `logistiek.scenarioTestdata` staan, en enkel voor
 * rijen die ook het voorvoegsel "TEST" dragen: niets anders wordt aangeraakt.
 * Een TEST-item dat intussen in een echte aanvraag staat, wordt niet verwijderd
 * maar uit de catalogus gehaald.
 *
 * **Lokaal** (Postgres uit `make up`):
 *
 *   cd apps/logistiek
 *   npx dotenv -e ../../.env -- tsx scripts/scenario-testdata.ts
 *   npx dotenv -e ../../.env -- tsx scripts/scenario-testdata.ts --reset
 *
 * **Op dev**, in de logistiek-container (die draagt de env en `tsx`). Het script
 * zit in de image vanaf de deploy die het meebracht; anders kopieer je het eerst:
 *
 *   cd ~/vtk-website-new
 *   docker compose -f infra/docker-compose.yml cp \
 *     apps/logistiek/scripts/scenario-testdata.ts logistiek:/app/apps/logistiek/scripts/scenario-testdata.ts
 *   docker compose -f infra/docker-compose.yml exec logistiek sh -lc \
 *     "cd /app/apps/logistiek && npx tsx scripts/scenario-testdata.ts"
 *
 * Het weigert te draaien wanneer `VTK_MAIN_URL` niet naar dev of localhost wijst.
 *
 * Bewust zonder imports uit de app: enkel `@prisma/client`, zodat het los te
 * kopiëren is en niet afhangt van `server-only` of Next.
 */
import { PrismaClient, type Prisma } from '@prisma/client';

const prisma = new PrismaClient();

const REGISTRY_KEY = 'logistiek.scenarioTestdata';
const PREFIX = 'TEST';
const DAY_MS = 24 * 60 * 60 * 1000;

type Registry = {
  createdAt: string;
  categoryIds: string[];
  itemIds: string[];
  flesserkeCategoryIds: string[];
  flesserkeItemIds: string[];
  eventIds: string[];
  reservationIds: string[];
  bookingIds: string[];
  driverUserIds: string[];
  availabilityIds: string[];
};

function emptyRegistry(): Registry {
  return {
    createdAt: new Date().toISOString(),
    categoryIds: [],
    itemIds: [],
    flesserkeCategoryIds: [],
    flesserkeItemIds: [],
    eventIds: [],
    reservationIds: [],
    bookingIds: [],
    driverUserIds: [],
    availabilityIds: [],
  };
}

// ---------------------------------------------------------------------------
// Tijd: alles in Brusselse tijd, relatief aan vandaag.
// ---------------------------------------------------------------------------

function brusselsToday(): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

const TODAY = brusselsToday();

/**
 * Aangemaakt `days` dagen geleden, en minstens drie uur geleden. Nooit "nu": de
 * opruiming van een E2E-run (`e2e/support/data.ts`) neemt alles van de
 * testprofielen dat na haar start ontstond, en dan ook deze rijen als ze
 * tegelijk draaien.
 */
function createdAgo(days: number): Date {
  return new Date(Date.now() - Math.max(days * DAY_MS, 3 * 60 * 60 * 1000));
}

/** Een kalenderdag (`@db.Date`), zoals `parseDateOnly`: middernacht UTC. */
function day(offset: number): Date {
  return new Date(Date.UTC(TODAY.y, TODAY.m - 1, TODAY.d + offset));
}

function brusselsOffsetMinutes(instant: Date): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Brussels', timeZoneName: 'shortOffset' })
    .formatToParts(instant)
    .find((p) => p.type === 'timeZoneName')?.value;
  const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name ?? '');
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return match[1] === '-' ? -minutes : minutes;
}

/** Een moment op de Brusselse klok, `offset` dagen van vandaag. Kwartieren, zoals de ritten eisen. */
function at(offset: number, hour: number, minute = 0): Date {
  const guess = Date.UTC(TODAY.y, TODAY.m - 1, TODAY.d + offset, hour, minute);
  return new Date(guess - brusselsOffsetMinutes(new Date(guess)) * 60_000);
}

/** "di 13 januari 2027", zoals `formatDateOnly` in `lib/uitleen.ts`. */
function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function formatMoment(date: Date): string {
  return new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'Europe/Brussels',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatTime(date: Date): string {
  return new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' }).format(
    date
  );
}

/** Werkingsjaar zoals `currentWorkingYear` in `@vtk/auth`: wissel op 15 juli. */
function workingYear(): number {
  const after = TODAY.m > 7 || (TODAY.m === 7 && TODAY.d >= 15);
  return Math.max(after ? TODAY.y : TODAY.y - 1, 2026);
}

/** Studiejaar zoals `currentStudyYear`: wissel op 14 september. */
function studyYear(): number {
  const after = TODAY.m > 9 || (TODAY.m === 9 && TODAY.d >= 14);
  return after ? TODAY.y : TODAY.y - 1;
}

// ---------------------------------------------------------------------------
// Veiligheid
// ---------------------------------------------------------------------------

function assertDevEnvironment(): void {
  const site = process.env.VTK_MAIN_URL ?? process.env.BETTER_AUTH_URL ?? '';
  const isDev = /(^https?:\/\/)?(dev\.|localhost|127\.0\.0\.1)/.test(site);
  if (!isDev) {
    throw new Error(
      `Dit script maakt testaanvragen en -ritten aan en draait enkel tegen dev of lokaal. ` +
        `VTK_MAIN_URL is "${site || '(leeg)'}".`
    );
  }
}

// ---------------------------------------------------------------------------
// Opruimen
// ---------------------------------------------------------------------------

async function readRegistry(): Promise<Registry | null> {
  const row = await prisma.setting.findUnique({ where: { key: REGISTRY_KEY } });
  if (!row) return null;
  return { ...emptyRegistry(), ...(row.value as Partial<Registry>) };
}

async function reset(): Promise<void> {
  const registry = await readRegistry();
  if (!registry) {
    console.log('Niets op te ruimen: er staat geen register van een vorige run.');
    return;
  }
  const startsWithTest = { startsWith: PREFIX };

  // Ritten eerst (bijrijders, nota's en historiek gaan mee via cascade).
  const bookings = await prisma.uitleenTransportBooking.deleteMany({
    where: { id: { in: registry.bookingIds }, purpose: startsWithTest },
  });
  // Aanvragen: lijnen, flesserkelijnen en historiek gaan mee via cascade.
  const reservations = await prisma.uitleenReservation.deleteMany({
    where: { id: { in: registry.reservationIds }, eventName: startsWithTest },
  });
  const events = await prisma.uitleenEvent.deleteMany({
    where: { id: { in: registry.eventIds }, name: startsWithTest },
  });
  const availability = await prisma.uitleenDriverAvailability.deleteMany({
    where: { id: { in: registry.availabilityIds }, note: startsWithTest },
  });

  // Testchauffeurs: enkel de gebruikers die dit script maakte, herkenbaar aan hun adres.
  const driverUsers = await prisma.user.findMany({
    where: { id: { in: registry.driverUserIds }, email: { startsWith: 'scenario.' }, name: startsWithTest },
    select: { id: true },
  });
  const driverIds = driverUsers.map((user) => user.id);
  await prisma.uitleenDriverAvailability.deleteMany({ where: { userId: { in: driverIds } } });
  await prisma.uitleenDriver.deleteMany({ where: { userId: { in: driverIds } } });
  const users = await prisma.user.deleteMany({ where: { id: { in: driverIds } } });

  // Items: verwijderen, of uit de catalogus halen als een echte aanvraag ze nog noemt.
  let itemsRemoved = 0;
  let itemsDeactivated = 0;
  for (const id of registry.itemIds) {
    const item = await prisma.uitleenItem.findFirst({ where: { id, name: startsWithTest }, select: { id: true } });
    if (!item) continue;
    const inUse = await prisma.uitleenReservationLine.count({ where: { itemId: id } });
    if (inUse > 0) {
      await prisma.uitleenItem.update({ where: { id }, data: { active: false } });
      itemsDeactivated += 1;
    } else {
      await prisma.uitleenRequestTemplateLine.deleteMany({ where: { itemId: id } });
      await prisma.uitleenItem.delete({ where: { id } });
      itemsRemoved += 1;
    }
  }
  let flesserkeRemoved = 0;
  let flesserkeDeactivated = 0;
  for (const id of registry.flesserkeItemIds) {
    const item = await prisma.uitleenFlesserkeItem.findFirst({
      where: { id, name: startsWithTest },
      select: { id: true },
    });
    if (!item) continue;
    const inUse = await prisma.uitleenFlesserkeLine.count({ where: { flesserkeItemId: id } });
    if (inUse > 0) {
      await prisma.uitleenFlesserkeItem.update({ where: { id }, data: { active: false } });
      flesserkeDeactivated += 1;
    } else {
      // Ladingen gaan mee via cascade.
      await prisma.uitleenFlesserkeItem.delete({ where: { id } });
      flesserkeRemoved += 1;
    }
  }
  const remainingItems = await prisma.uitleenItem.count({ where: { categoryId: { in: registry.categoryIds } } });
  if (remainingItems === 0) {
    await prisma.uitleenCategory.deleteMany({ where: { id: { in: registry.categoryIds }, name: startsWithTest } });
  }
  const remainingFlesserke = await prisma.uitleenFlesserkeItem.count({
    where: { categoryId: { in: registry.flesserkeCategoryIds } },
  });
  if (remainingFlesserke === 0) {
    await prisma.uitleenFlesserkeCategory.deleteMany({
      where: { id: { in: registry.flesserkeCategoryIds }, name: startsWithTest },
    });
  }

  await prisma.setting.delete({ where: { key: REGISTRY_KEY } });
  console.log(
    [
      `Opgeruimd: ${reservations.count} aanvragen, ${bookings.count} ritten, ${events.count} evenementen,`,
      `${availability.count} beschikbaarheden, ${users.count} testchauffeurs,`,
      `${itemsRemoved} items (${itemsDeactivated} enkel uit de catalogus),`,
      `${flesserkeRemoved} flesserkeproducten (${flesserkeDeactivated} enkel uit de catalogus).`,
    ].join(' ')
  );
}

// ---------------------------------------------------------------------------
// Mensen
// ---------------------------------------------------------------------------

type PersonaKey = 'logistiek' | 'post' | 'mechanix' | 'beide' | 'student';

/** Dezelfde profielen als `lib/test-users.ts`; enkel wat nodig is om de rij te maken. */
const PERSONAS: Record<
  PersonaKey,
  { name: string; isSuperAdmin: boolean; groups: Array<{ code: string; role: 'MEMBER' | 'LEAD' }> }
> = {
  logistiek: { name: 'Alice (test logistiek)', isSuperAdmin: false, groups: [{ code: 'LOGISTIEK', role: 'LEAD' }] },
  post: { name: 'Carol (test post)', isSuperAdmin: false, groups: [{ code: 'SPORT', role: 'MEMBER' }] },
  mechanix: { name: 'Dave (test Mechanix)', isSuperAdmin: false, groups: [{ code: 'MECHANIX', role: 'MEMBER' }] },
  beide: {
    name: 'Frank (test post + werkgroep)',
    isSuperAdmin: false,
    groups: [
      { code: 'CULTUUR', role: 'MEMBER' },
      { code: 'REVUE', role: 'LEAD' },
    ],
  },
  student: { name: 'Eve (test student)', isSuperAdmin: false, groups: [] },
};

/**
 * De gebruiker van een test-loginprofiel, aangemaakt zoals `ensureTestUser` dat
 * doet als hij nog niet bestaat. Een bestaande rij blijft zoals ze is.
 */
async function ensurePersona(key: PersonaKey): Promise<string> {
  const id = `test-user-${key}`;
  const persona = PERSONAS[key];
  const existing = await prisma.user.findUnique({ where: { id }, select: { id: true } });
  if (existing) return id;
  await prisma.user.create({
    data: {
      id,
      email: `${key}@test.vtk.be`,
      name: persona.name,
      locale: 'NL',
      active: true,
      isSuperAdmin: persona.isSuperAdmin,
      onboardedAt: new Date(),
      studyConfirmedYear: studyYear(),
    },
  });
  const year = workingYear();
  for (const group of persona.groups) {
    const row = await prisma.group.findUnique({ where: { code: group.code }, select: { id: true } });
    if (!row) continue;
    await prisma.groupMembership.upsert({
      where: { userId_groupId_year: { userId: id, groupId: row.id, year } },
      update: {},
      create: { userId: id, groupId: row.id, year, role: group.role },
    });
  }
  return id;
}

type Group = { id: string; code: string; nameNl: string; type: string };

async function groupByCode(code: string): Promise<Group | null> {
  return prisma.group.findUnique({ where: { code }, select: { id: true, code: true, nameNl: true, type: true } });
}

/**
 * Een seedgebruiker van een post (`sport@vtk.prototype`) als die bestaat en lid is
 * van die post; anders het testprofiel. Zo krijgen de evenementen verschillende
 * aanvragers zonder dat het script gebruikers moet verzinnen.
 */
async function ownerFor(
  email: string,
  groupCode: string,
  fallback: PersonaKey
): Promise<{ userId: string; group: Group | null }> {
  const group = await groupByCode(groupCode);
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (user && group) {
    const member = await prisma.groupMembership.findFirst({
      where: { userId: user.id, groupId: group.id, year: workingYear() },
      select: { id: true },
    });
    if (member) return { userId: user.id, group };
  }
  const userId = await ensurePersona(fallback);
  const membership = await prisma.groupMembership.findFirst({
    where: { userId, year: workingYear() },
    select: { group: { select: { id: true, code: true, nameNl: true, type: true } } },
  });
  return { userId, group: membership?.group ?? null };
}

async function ensureDriver(
  registry: Registry,
  slug: string,
  name: string,
  options: { canDriveVan: boolean; colorIndex: number; phone: string }
): Promise<string> {
  const email = `scenario.${slug}@test.vtk.be`;
  const user = await prisma.user.upsert({
    where: { email },
    update: { name, active: true },
    create: {
      email,
      name,
      locale: 'NL',
      active: true,
      onboardedAt: new Date(),
      studyConfirmedYear: studyYear(),
      phone: options.phone,
    },
    select: { id: true },
  });
  await prisma.uitleenDriver.upsert({
    where: { userId: user.id },
    update: { canDriveVan: options.canDriveVan, colorIndex: options.colorIndex, phone: options.phone },
    create: {
      userId: user.id,
      canDriveVan: options.canDriveVan,
      colorIndex: options.colorIndex,
      phone: options.phone,
      note: `${PREFIX}: testchauffeur van scenario-testdata.ts`,
    },
  });
  registry.driverUserIds.push(user.id);
  return user.id;
}

// ---------------------------------------------------------------------------
// Bouwstenen die schrijven zoals de actions
// ---------------------------------------------------------------------------

type Audit = {
  kind: 'STATUS_CHANGED' | 'PAYMENT_MARKED' | 'EDITED' | 'NOTE';
  from?: string;
  to?: string;
  note?: string;
  actorId: string;
  at: Date;
};

type MaterialLine = {
  item: { id: string; name: string; priceCents: number; depositCents: number };
  quantity: number;
  lineStatus?: 'REQUESTED' | 'APPROVED' | 'REJECTED';
  adminNote?: string;
  prepared?: boolean;
  note?: string;
};

type FlesserkeLine = { item: { id: string; name: string }; quantity: number; returned?: number };

type ReservationSpec = {
  ownerId: string;
  requesterType: 'INTERN' | 'WERKGROEP' | 'EXTERN';
  group: Group | null;
  requesterName?: string;
  event: { id: string; name: string; location: string; startAt: Date; expectedAttendance: number };
  pickup: number;
  ret: number;
  pickupPart?: 'VOORMIDDAG' | 'NAMIDDAG' | 'AVOND';
  returnPart?: 'VOORMIDDAG' | 'NAMIDDAG' | 'AVOND';
  status: 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'PICKED_UP' | 'RETURNED';
  lines?: MaterialLine[];
  flesserke?: FlesserkeLine[];
  memberNote?: string;
  adminNote?: string;
  contactName?: string;
  contactPhone?: string;
  delivery?: boolean;
  deliveryNote?: string;
  createdDaysAgo: number;
  paymentMode?: 'ONLINE' | 'OFFLINE';
  audits?: Audit[];
  /** Laat de badge "aangepast door Logistiek" staan bij de aanvrager. */
  unseenByRequester?: boolean;
};

async function createReservation(registry: Registry, spec: ReservationSpec, teamId: string): Promise<string> {
  const createdAt = createdAgo(spec.createdDaysAgo);
  const lines = spec.lines ?? [];
  // Zoals `buildReservationData`: prijs en waarborg per stuk, gesnapshot.
  const totalPriceCents = lines.reduce((sum, line) => sum + line.item.priceCents * line.quantity, 0);
  const totalDepositCents = lines.reduce((sum, line) => sum + line.item.depositCents * line.quantity, 0);
  const decided = spec.status !== 'REQUESTED' && spec.status !== 'CANCELLED';
  const decidedAt = decided ? new Date(createdAt.getTime() + 2 * 60 * 60 * 1000) : null;

  const reservation = await prisma.uitleenReservation.create({
    data: {
      userId: spec.ownerId,
      status: spec.status,
      requesterType: spec.requesterType,
      // Een werkgroep draagt geen groupId maar haar naam (`deriveMemberRequester`).
      groupId: spec.requesterType === 'INTERN' ? (spec.group?.id ?? null) : null,
      requesterName:
        spec.requesterType === 'INTERN' ? null : (spec.requesterName ?? spec.group?.nameNl ?? 'Externe aanvrager'),
      eventId: spec.event.id,
      eventName: spec.event.name,
      eventLocation: spec.event.location,
      eventStart: spec.event.startAt,
      expectedAttendance: spec.event.expectedAttendance,
      contactName: spec.contactName ?? null,
      contactPhone: spec.contactPhone ?? null,
      delivery: spec.delivery ?? false,
      deliveryNote: spec.delivery ? (spec.deliveryNote ?? null) : null,
      pickupDate: day(spec.pickup),
      returnDate: day(spec.ret),
      pickupPart: spec.pickupPart ?? null,
      returnPart: spec.returnPart ?? null,
      memberNote: spec.memberNote ?? null,
      adminNote: spec.adminNote ?? null,
      totalPriceCents,
      totalDepositCents,
      paymentMode: decided && spec.status !== 'REJECTED' ? (spec.paymentMode ?? 'OFFLINE') : null,
      decidedAt,
      decidedById: decided ? teamId : null,
      pickedUpAt: spec.status === 'PICKED_UP' || spec.status === 'RETURNED' ? at(spec.pickup, 14) : null,
      pickedUpById: spec.status === 'PICKED_UP' || spec.status === 'RETURNED' ? teamId : null,
      returnedAt: spec.status === 'RETURNED' ? at(spec.ret, 11) : null,
      returnedById: spec.status === 'RETURNED' ? teamId : null,
      // Er vertrekt geen bundelmail voor testdata.
      teamNotifiedAt: createdAt,
      requesterSeenAt: spec.unseenByRequester ? null : decidedAt,
      createdAt,
      lines: {
        create: lines.map((line) => ({
          itemId: line.item.id,
          itemName: line.item.name,
          quantity: line.quantity,
          unitPriceCents: line.item.priceCents,
          unitDepositCents: line.item.depositCents,
          note: line.note ?? null,
          adminNote: line.adminNote ?? null,
          lineStatus:
            line.lineStatus ??
            (spec.status === 'REQUESTED' || spec.status === 'CANCELLED' || spec.status === 'REJECTED'
              ? 'REQUESTED'
              : 'APPROVED'),
          preparedAt: line.prepared ? at(spec.pickup - 1, 20) : null,
          preparedById: line.prepared ? teamId : null,
        })),
      },
      flesserkeLines: {
        create: (spec.flesserke ?? []).map((line) => ({
          flesserkeItemId: line.item.id,
          itemName: line.item.name,
          quantity: line.quantity,
          returnedQuantity: spec.status === 'RETURNED' ? (line.returned ?? 0) : null,
        })),
      },
    },
    select: { id: true },
  });
  registry.reservationIds.push(reservation.id);

  for (const audit of spec.audits ?? []) {
    await prisma.uitleenAuditLog.create({
      data: {
        reservationId: reservation.id,
        kind: audit.kind,
        fromStatus: audit.from ?? null,
        toStatus: audit.to ?? null,
        note: audit.note ?? null,
        actorId: audit.actorId,
        createdAt: audit.at,
      },
    });
  }
  return reservation.id;
}

/** De historiek van een gewone levensloop, zoals de actions ze schrijven. */
function lifecycle(
  status: ReservationSpec['status'],
  options: {
    teamId: string;
    ownerId: string;
    createdDaysAgo: number;
    pickup: number;
    ret: number;
    paymentMode?: 'ONLINE' | 'OFFLINE';
    rejectedLines?: number;
    totalLines?: number;
    reason?: string;
  }
): Audit[] {
  const decidedAt = new Date(createdAgo(options.createdDaysAgo).getTime() + 2 * 60 * 60 * 1000);
  const audits: Audit[] = [];
  if (status === 'REJECTED') {
    audits.push({
      kind: 'STATUS_CHANGED',
      from: 'REQUESTED',
      to: 'REJECTED',
      note: `reden: ${options.reason ?? ''}`,
      actorId: options.teamId,
      at: decidedAt,
    });
    return audits;
  }
  if (status === 'CANCELLED') {
    audits.push({
      kind: 'STATUS_CHANGED',
      from: 'REQUESTED',
      to: 'CANCELLED',
      note: 'Geannuleerd door de aanvrager',
      actorId: options.ownerId,
      at: decidedAt,
    });
    return audits;
  }
  if (status === 'REQUESTED') return audits;
  const rejected = options.rejectedLines ?? 0;
  audits.push({
    kind: 'STATUS_CHANGED',
    from: 'REQUESTED',
    to: 'APPROVED',
    note: [
      options.paymentMode === 'ONLINE' ? 'online betalen' : 'betalen aan de balie',
      rejected > 0 ? `${rejected} van de ${options.totalLines} items niet toegekend` : null,
    ]
      .filter(Boolean)
      .join('; '),
    actorId: options.teamId,
    at: decidedAt,
  });
  if (status === 'PICKED_UP' || status === 'RETURNED') {
    audits.push({
      kind: 'STATUS_CHANGED',
      from: 'APPROVED',
      to: 'PICKED_UP',
      actorId: options.teamId,
      at: at(options.pickup, 14),
    });
  }
  if (status === 'RETURNED') {
    audits.push({
      kind: 'STATUS_CHANGED',
      from: 'PICKED_UP',
      to: 'RETURNED',
      actorId: options.teamId,
      at: at(options.ret, 11),
    });
  }
  return audits;
}

/** Wat `consumeFlesserkeStock` doet: oudste vervaldatum eerst, ladingen zonder datum als laatste. */
async function consumeFlesserke(itemId: string, amount: number): Promise<void> {
  const batches = await prisma.uitleenFlesserkeBatch.findMany({ where: { itemId, quantity: { gt: 0 } } });
  batches.sort((a, b) => {
    if (a.expiryDate && b.expiryDate) return a.expiryDate.getTime() - b.expiryDate.getTime();
    if (a.expiryDate) return -1;
    if (b.expiryDate) return 1;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
  let left = amount;
  for (const batch of batches) {
    if (left <= 0) break;
    const take = Math.min(batch.quantity, left);
    await prisma.uitleenFlesserkeBatch.update({ where: { id: batch.id }, data: { quantity: batch.quantity - take } });
    left -= take;
  }
  await syncFlesserkeTotals(itemId);
}

/** Wat `syncFlesserkeItemTotals` doet. */
async function syncFlesserkeTotals(itemId: string): Promise<void> {
  const batches = await prisma.uitleenFlesserkeBatch.findMany({
    where: { itemId },
    select: { quantity: true, expiryDate: true },
  });
  const quantity = batches.reduce((total, batch) => total + batch.quantity, 0);
  const dates = batches
    .filter((batch) => batch.quantity > 0)
    .map((batch) => batch.expiryDate)
    .filter((date): date is Date => date !== null);
  const expiryDate = dates.length > 0 ? new Date(Math.min(...dates.map((d) => d.getTime()))) : null;
  await prisma.uitleenFlesserkeItem.update({ where: { id: itemId }, data: { quantity, expiryDate } });
}

type Vehicle = {
  id: string;
  code: string;
  nameNl: string;
  pricingMode: 'FREE' | 'PER_HOUR' | 'PER_KM' | 'FLAT';
  rateCents: number;
  needsVanDriver: boolean;
};

/** Zoals `transportPriceCents`. */
function priceFor(vehicle: Vehicle, startAt: Date, endAt: Date, kilometers?: number): number | null {
  switch (vehicle.pricingMode) {
    case 'FREE':
      return 0;
    case 'FLAT':
      return vehicle.rateCents;
    case 'PER_HOUR':
      return Math.max(1, Math.ceil((endAt.getTime() - startAt.getTime()) / (60 * 60 * 1000))) * vehicle.rateCents;
    case 'PER_KM':
      return kilometers != null ? kilometers * vehicle.rateCents : null;
    default:
      return null;
  }
}

type TripSpec = {
  ownerId: string;
  requesterType: 'INTERN' | 'WERKGROEP' | 'EXTERN';
  group: Group | null;
  memberGroupId?: string | null;
  vehicle: Vehicle;
  event: { id: string; name: string } | null;
  purpose: string;
  startAt: Date;
  endAt: Date;
  status: 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'COMPLETED';
  driverId?: string | null;
  pickupAddress?: string;
  destination?: string;
  cargoNote?: string;
  contactPhone?: string;
  memberNote?: string;
  adminNote?: string;
  helpers?: Array<{ name: string; phone?: string }>;
  tripGroupId?: string | null;
  tripLeg?: 'HEEN' | 'TERUG' | null;
  kilometers?: number;
  createdDaysAgo: number;
  audits?: Audit[];
  plannedByTeam?: boolean;
};

async function createTrip(registry: Registry, spec: TripSpec, teamId: string): Promise<string> {
  const createdAt = createdAgo(spec.createdDaysAgo);
  const decided = spec.status === 'APPROVED' || spec.status === 'REJECTED' || spec.status === 'COMPLETED';
  const decidedAt = decided ? new Date(createdAt.getTime() + 3 * 60 * 60 * 1000) : null;
  const booking = await prisma.uitleenTransportBooking.create({
    data: {
      userId: spec.ownerId,
      vehicleId: spec.vehicle.id,
      status: spec.status,
      requesterType: spec.requesterType,
      groupId: spec.requesterType === 'INTERN' ? (spec.group?.id ?? null) : null,
      requesterName: spec.requesterType === 'INTERN' ? null : (spec.group?.nameNl ?? 'Externe aanvrager'),
      startAt: spec.startAt,
      endAt: spec.endAt,
      eventId: spec.event?.id ?? null,
      eventName: spec.event?.name ?? null,
      purpose: spec.purpose,
      cargoNote: spec.cargoNote ?? null,
      pickupAddress: spec.pickupAddress ?? null,
      destination: spec.destination ?? null,
      contactPhone: spec.contactPhone ?? null,
      memberNote: spec.memberNote ?? null,
      adminNote: spec.adminNote ?? null,
      tripGroupId: spec.tripGroupId ?? null,
      tripLeg: spec.tripLeg ?? null,
      driverId: spec.driverId ?? null,
      // "Post kiest zelf de chauffeur" (F6.10): niet bij een voertuig met karchauffeur.
      assignedGroupId: spec.memberGroupId && !spec.vehicle.needsVanDriver && !spec.driverId ? spec.memberGroupId : null,
      plannedByTeam: spec.plannedByTeam ?? false,
      pricingMode: spec.vehicle.pricingMode,
      rateCents: spec.vehicle.rateCents,
      kilometers: spec.kilometers ?? null,
      priceCents: priceFor(spec.vehicle, spec.startAt, spec.endAt, spec.kilometers),
      paymentMode: spec.status === 'APPROVED' || spec.status === 'COMPLETED' ? 'OFFLINE' : null,
      decidedAt,
      decidedById: decided ? teamId : null,
      completedAt: spec.status === 'COMPLETED' ? spec.endAt : null,
      completedById: spec.status === 'COMPLETED' ? teamId : null,
      requesterSeenAt: decidedAt,
      teamNotifiedAt: createdAt,
      createdAt,
      helpers: {
        create: (spec.helpers ?? []).map((helper) => ({
          name: helper.name,
          phone: helper.phone ?? null,
          addedById: spec.ownerId,
        })),
      },
    },
    select: { id: true },
  });
  registry.bookingIds.push(booking.id);

  const audits: Audit[] = [...(spec.audits ?? [])];
  if (spec.status === 'APPROVED' || spec.status === 'COMPLETED') {
    audits.unshift({
      kind: 'STATUS_CHANGED',
      from: 'REQUESTED',
      to: 'APPROVED',
      note: 'betalen aan de balie',
      actorId: teamId,
      at: decidedAt!,
    });
  }
  if (spec.status === 'COMPLETED') {
    audits.push({
      kind: 'STATUS_CHANGED',
      from: 'APPROVED',
      to: 'COMPLETED',
      note: spec.kilometers != null ? `${spec.kilometers} km` : undefined,
      actorId: teamId,
      at: spec.endAt,
    });
  }
  if (spec.status === 'REJECTED') {
    audits.unshift({
      kind: 'STATUS_CHANGED',
      from: 'REQUESTED',
      to: 'REJECTED',
      note: `reden: ${spec.adminNote ?? ''}`,
      actorId: teamId,
      at: decidedAt!,
    });
  }
  if (spec.status === 'CANCELLED') {
    audits.unshift({
      kind: 'STATUS_CHANGED',
      from: 'REQUESTED',
      to: 'CANCELLED',
      note: 'Geannuleerd door de aanvrager',
      actorId: spec.ownerId,
      at: new Date(createdAt.getTime() + DAY_MS),
    });
  }
  for (const audit of audits) {
    await prisma.uitleenAuditLog.create({
      data: {
        transportBookingId: booking.id,
        kind: audit.kind,
        fromStatus: audit.from ?? null,
        toStatus: audit.to ?? null,
        note: audit.note ?? null,
        actorId: audit.actorId,
        createdAt: audit.at,
      },
    });
  }
  return booking.id;
}

/** Zoals `bookingLabel` in `app/actions/beheer/vervoer.ts`, voor de overlapnota. */
function tripLabel(trip: { eventName: string | null; purpose: string; startAt: Date; endAt: Date }): string {
  const what = trip.eventName ? `${trip.eventName} (${trip.purpose})` : trip.purpose;
  return `${what}, ${formatMoment(trip.startAt)} tot ${formatTime(trip.endAt)}`;
}

// ---------------------------------------------------------------------------
// Het scenario
// ---------------------------------------------------------------------------

async function seed(): Promise<void> {
  const registry = emptyRegistry();
  // Het register eerst, zodat een run die halverwege faalt nog op te ruimen is.
  const saveRegistry = () =>
    prisma.setting.upsert({
      where: { key: REGISTRY_KEY },
      create: { key: REGISTRY_KEY, value: registry as unknown as Prisma.InputJsonValue },
      update: { value: registry as unknown as Prisma.InputJsonValue },
    });
  await saveRegistry();

  try {
    await build(registry);
  } finally {
    await saveRegistry();
  }
}

async function build(registry: Registry): Promise<void> {
  // ---- mensen ------------------------------------------------------------
  const team = await ensurePersona('logistiek');
  const carol = await ensurePersona('post');
  const dave = await ensurePersona('mechanix');
  const frank = await ensurePersona('beide');
  const eve = await ensurePersona('student');

  const sport = await groupByCode('SPORT');
  const cultuur = await groupByCode('CULTUUR');
  const revue = await groupByCode('REVUE');
  const mechanix = await groupByCode('MECHANIX');
  const galabalOwner = await ownerFor('vice@vtk.prototype', 'GROEP5', 'post');
  const careerOwner = await ownerFor('career@vtk.prototype', 'BEDRIJVENRELATIES', 'post');
  const quizOwner = await ownerFor('onderwijs@vtk.prototype', 'ONDERWIJS', 'beide');
  const theokotOwner = await ownerFor('theokot@vtk.prototype', 'THEOKOT', 'beide');

  const jana = await ensureDriver(registry, 'jana', 'TEST Jana Karchauffeur', {
    canDriveVan: true,
    colorIndex: 3,
    phone: '+32 470 00 00 01',
  });
  const pieter = await ensureDriver(registry, 'pieter', 'TEST Pieter Autochauffeur', {
    canDriveVan: false,
    colorIndex: 11,
    phone: '+32 470 00 00 02',
  });
  const lien = await ensureDriver(registry, 'lien', 'TEST Lien Reserve', {
    canDriveVan: true,
    colorIndex: 19,
    phone: '+32 470 00 00 03',
  });

  const vehicles = await prisma.uitleenVehicle.findMany({
    where: { code: { in: ['kar', 'auto', 'bakfiets'] } },
    select: { id: true, code: true, nameNl: true, pricingMode: true, rateCents: true, needsVanDriver: true },
  });
  const vehicle = (code: string): Vehicle => {
    const found = vehicles.find((v) => v.code === code);
    if (!found) throw new Error(`Voertuig "${code}" ontbreekt; draai eerst de seed (packages/db/prisma/seed.ts).`);
    return found;
  };
  const kar = vehicle('kar');
  const auto = vehicle('auto');
  const bakfiets = vehicle('bakfiets');

  // ---- inventaris --------------------------------------------------------
  const category = await prisma.uitleenCategory.create({ data: { name: `${PREFIX} Scenario's`, sortIndex: 999 } });
  registry.categoryIds.push(category.id);
  const item = async (
    name: string,
    quantity: number,
    extra: Partial<{
      priceCents: number;
      depositCents: number;
      locationShelf: string;
      locationRack: string;
      condition: 'WERKT' | 'KAPOT' | 'TESTEN' | 'ONVOLLEDIG';
      conditionNote: string;
    }> = {}
  ) => {
    const created = await prisma.uitleenItem.create({
      data: {
        name: `${PREFIX} ${name}`,
        quantity,
        categoryId: category.id,
        priceCents: extra.priceCents ?? 0,
        depositCents: extra.depositCents ?? 0,
        locationShelf: extra.locationShelf ?? null,
        locationRack: extra.locationRack ?? null,
        condition: extra.condition ?? 'WERKT',
        conditionNote: extra.conditionNote ?? null,
      },
      select: { id: true, name: true, priceCents: true, depositCents: true },
    });
    registry.itemIds.push(created.id);
    return created;
  };
  const statafel = await item('Statafel', 6, { locationShelf: '1L', locationRack: 'A2' });
  const tent = await item('Partytent 3x3', 2, {
    priceCents: 1000,
    depositCents: 5000,
    locationShelf: '3R',
    locationRack: 'C1',
  });
  const kabel = await item('Verlengkabel 25 m', 10, { locationShelf: '2R', locationRack: 'B1' });
  const haspel = await item('Haspel 50 m', 4, { locationShelf: '2R', locationRack: 'B2' });
  const bbq = await item('Barbecue', 3, { locationShelf: '4L', locationRack: 'D1' });
  const gasvuur = await item('Gasvuur', 2, {
    locationShelf: '4L',
    locationRack: 'D2',
    condition: 'TESTEN',
    conditionNote: 'Ontsteking hapert soms',
  });
  const geluid = await item('Geluidsinstallatie set', 1, {
    priceCents: 2500,
    depositCents: 10000,
    locationShelf: '5R',
    locationRack: 'E1',
  });
  const walkie = await item('Walkietalkie', 8, { locationShelf: '1R', locationRack: 'A4' });
  const nadar = await item('Nadar', 20, { locationShelf: 'buiten', locationRack: 'garage' });
  const bierbank = await item('Bierbank set', 15, {
    priceCents: 300,
    depositCents: 1000,
    locationShelf: '3L',
    locationRack: 'C3',
  });

  // ---- flesserke ---------------------------------------------------------
  const flCategory = await prisma.uitleenFlesserkeCategory.create({
    data: { name: `${PREFIX} Flesserke`, sortIndex: 999 },
  });
  registry.flesserkeCategoryIds.push(flCategory.id);
  const fles = async (
    name: string,
    info: { brand?: string; amount?: string; unit?: string },
    batches: Array<{ quantity: number; expiresIn: number | null; note?: string }>
  ) => {
    const created = await prisma.uitleenFlesserkeItem.create({
      data: {
        name: `${PREFIX} ${name}`,
        brand: info.brand ?? null,
        contentAmount: info.amount ?? null,
        contentUnit: info.unit ?? null,
        categoryId: flCategory.id,
        locationShelf: 'F1',
        batches: {
          create: batches.map((batch) => ({
            quantity: batch.quantity,
            expiryDate: batch.expiresIn === null ? null : day(batch.expiresIn),
            note: batch.note ?? null,
          })),
        },
      },
      select: { id: true, name: true },
    });
    registry.flesserkeItemIds.push(created.id);
    await syncFlesserkeTotals(created.id);
    return created;
  };
  const cola = await fles('Cola', { brand: 'Coca-Cola', amount: '1,5', unit: 'L' }, [
    { quantity: 24, expiresIn: 150 },
    { quantity: 12, expiresIn: 20, note: 'Vervalt binnen de maand' },
  ]);
  const jupiler = await fles('Jupiler bak', { brand: 'Jupiler', amount: '24 x 25', unit: 'cl' }, [
    { quantity: 10, expiresIn: 90 },
  ]);
  const chips = await fles('Chips paprika', { brand: "Lay's", amount: '250', unit: 'g' }, [
    { quantity: 30, expiresIn: 12 },
  ]);
  const wodka = await fles('Wodka', { brand: 'Eristoff', amount: '0,7', unit: 'L' }, [
    { quantity: 6, expiresIn: null },
  ]);
  await fles('Ketchup', { brand: 'Heinz', amount: '500', unit: 'ml' }, [
    { quantity: 8, expiresIn: -3, note: 'Al vervallen' },
  ]);
  const gft = await fles('GFT-zakken', {}, [{ quantity: 40, expiresIn: null }]);

  // ---- evenementen -------------------------------------------------------
  const event = async (
    name: string,
    offset: number,
    hour: number,
    location: string,
    group: Group | null,
    createdById: string,
    attendance: number
  ) => {
    const startAt = at(offset, hour);
    const created = await prisma.uitleenEvent.create({
      data: {
        name: `${PREFIX} ${name}`,
        location,
        startAt,
        endAt: at(offset, Math.min(hour + 5, 23)),
        // Een werkgroep of externe hangt niet aan een post (zoals `resolveEventId`).
        groupId: group && group.type === 'PRAESIDIUM' ? group.id : null,
        createdById,
        expectedAttendance: attendance,
        createdAt: createdAgo(30),
      },
      select: { id: true, name: true, location: true, startAt: true },
    });
    registry.eventIds.push(created.id);
    return {
      id: created.id,
      name: created.name,
      location: created.location ?? location,
      startAt,
      expectedAttendance: attendance,
    };
  };
  const galabal = await event('Galabal', 6, 19, 'Hal 5, Kessel-Lo', galabalOwner.group, galabalOwner.userId, 600);
  const cantus = await event('Cantus', 3, 20, 'Waaiberg', cultuur, frank, 150);
  const careerFair = await event('Career Fair', 7, 9, 'Alma 2', careerOwner.group, careerOwner.userId, 800);
  const sportdag = await event('Sportdag', 10, 13, 'Sportkot', sport, carol, 200);
  const quiz = await event('Quiz', 1, 20, 'Aula Pieter De Somer', quizOwner.group, quizOwner.userId, 120);
  const bbqEvent = await event('BBQ werkgroep Mechanix', 2, 18, 'Kantine Arenberg', mechanix, dave, 80);
  const trouwfeest = await event('Extern trouwfeest', 14, 15, 'Parochiezaal Heverlee', null, eve, 90);
  const afterparty = await event('Theokot afterparty', -5, 21, 'Theokot', theokotOwner.group, theokotOwner.userId, 100);
  const revueAvond = await event('Revue repetitie', 9, 19, 'Stuk', revue, frank, 40);

  // ---- materiaal ---------------------------------------------------------
  const intern = (owner: { userId: string; group: Group | null }) =>
    owner.group && owner.group.type === 'PRAESIDIUM'
      ? { requesterType: 'INTERN' as const, group: owner.group }
      : { requesterType: 'WERKGROEP' as const, group: owner.group };

  // 1. Galabal: goedgekeurd, twee van de vier lijnen al klaargezet. Neemt 5 van de 6 statafels,
  //    beide tenten en de enige geluidsinstallatie.
  await createReservation(
    registry,
    {
      ownerId: galabalOwner.userId,
      ...intern(galabalOwner),
      event: galabal,
      pickup: 5,
      ret: 8,
      pickupPart: 'NAMIDDAG',
      returnPart: 'VOORMIDDAG',
      status: 'APPROVED',
      contactName: 'Galabalverantwoordelijke',
      contactPhone: '+32 470 11 22 33',
      delivery: true,
      deliveryNote: 'Graag leveren aan de achteringang van Hal 5, laadkade 2.',
      lines: [
        { item: statafel, quantity: 5, prepared: true },
        { item: tent, quantity: 2, prepared: true },
        { item: geluid, quantity: 1 },
        { item: nadar, quantity: 10, note: 'Voor de rij aan de ingang' },
      ],
      createdDaysAgo: 20,
      audits: lifecycle('APPROVED', {
        teamId: team,
        ownerId: galabalOwner.userId,
        createdDaysAgo: 20,
        pickup: 5,
        ret: 8,
      }),
    },
    team
  );

  // 2. Career Fair: open en botst met de Galabal om de statafels (4 gevraagd, 1 vrij).
  await createReservation(
    registry,
    {
      ownerId: careerOwner.userId,
      ...intern(careerOwner),
      event: careerFair,
      pickup: 6,
      ret: 8,
      status: 'REQUESTED',
      memberNote: 'Statafels voor de bedrijvenstands; als het er minder zijn, lukt het ook met bierbanken.',
      lines: [
        { item: statafel, quantity: 4 },
        { item: kabel, quantity: 6 },
        { item: haspel, quantity: 2 },
      ],
      createdDaysAgo: 4,
    },
    team
  );

  // 3. Cantus: goedgekeurd, maar de tenten zijn "op" (al aan de Galabal). Lijn niet toegekend.
  await createReservation(
    registry,
    {
      ownerId: frank,
      requesterType: 'INTERN',
      group: cultuur,
      event: cantus,
      pickup: 3,
      ret: 4,
      pickupPart: 'NAMIDDAG',
      returnPart: 'VOORMIDDAG',
      status: 'APPROVED',
      lines: [
        { item: bierbank, quantity: 8 },
        {
          item: tent,
          quantity: 1,
          lineStatus: 'REJECTED',
          adminNote: 'op: beide tenten zijn die week al uitgeleend aan het Galabal',
        },
        { item: kabel, quantity: 2 },
      ],
      createdDaysAgo: 12,
      audits: [
        ...lifecycle('APPROVED', {
          teamId: team,
          ownerId: frank,
          createdDaysAgo: 12,
          pickup: 3,
          ret: 4,
          rejectedLines: 1,
          totalLines: 3,
        }),
        {
          kind: 'EDITED',
          note: `Niet toegekend: 1× ${tent.name} (op: beide tenten zijn die week al uitgeleend aan het Galabal)`,
          actorId: team,
          at: new Date(Date.now() - 12 * DAY_MS + 60 * 60 * 1000),
        },
      ],
    },
    team
  );

  // 4. Quiz: last-minute (afhalen morgen), nog open.
  await createReservation(
    registry,
    {
      ownerId: quizOwner.userId,
      ...intern(quizOwner),
      event: quiz,
      pickup: 1,
      ret: 2,
      pickupPart: 'VOORMIDDAG',
      status: 'REQUESTED',
      memberNote: 'Sorry, vergeten aan te vragen. Walkietalkies voor de quizmasters.',
      lines: [{ item: walkie, quantity: 4 }],
      createdDaysAgo: 0,
    },
    team
  );

  // 5. Quiz: afgewezen wegens overlap met de Galabal om de enige geluidsinstallatie.
  await createReservation(
    registry,
    {
      ownerId: quizOwner.userId,
      ...intern(quizOwner),
      event: quiz,
      pickup: 5,
      ret: 6,
      status: 'REJECTED',
      adminNote:
        'overlap met TEST Galabal: de enige geluidsinstallatie is die dagen al uitgeleend. Vraag bij LIMEL of Agora.',
      lines: [{ item: geluid, quantity: 1 }],
      createdDaysAgo: 3,
      audits: lifecycle('REJECTED', {
        teamId: team,
        ownerId: quizOwner.userId,
        createdDaysAgo: 3,
        pickup: 5,
        ret: 6,
        reason:
          'overlap met TEST Galabal: de enige geluidsinstallatie is die dagen al uitgeleend. Vraag bij LIMEL of Agora.',
      }),
    },
    team
  );

  // 6. Sportdag: open.
  const sportdagRequest = await createReservation(
    registry,
    {
      ownerId: carol,
      requesterType: 'INTERN',
      group: sport,
      event: sportdag,
      pickup: 9,
      ret: 11,
      pickupPart: 'NAMIDDAG',
      returnPart: 'VOORMIDDAG',
      status: 'REQUESTED',
      contactName: 'Carol',
      contactPhone: '+32 470 44 55 66',
      lines: [
        { item: nadar, quantity: 8 },
        { item: kabel, quantity: 3 },
        { item: bbq, quantity: 1 },
      ],
      createdDaysAgo: 6,
    },
    team
  );

  // 7. Sportdag: dezelfde aanvraag nog eens ingediend, afgewezen als dubbel.
  await createReservation(
    registry,
    {
      ownerId: carol,
      requesterType: 'INTERN',
      group: sport,
      event: sportdag,
      pickup: 9,
      ret: 11,
      status: 'REJECTED',
      adminNote: 'dubbele aanvraag: dezelfde lijst staat al open voor TEST Sportdag. Pas die aan als er iets bij moet.',
      lines: [
        { item: nadar, quantity: 8 },
        { item: kabel, quantity: 3 },
      ],
      createdDaysAgo: 5,
      audits: lifecycle('REJECTED', {
        teamId: team,
        ownerId: carol,
        createdDaysAgo: 5,
        pickup: 9,
        ret: 11,
        reason: 'dubbele aanvraag: dezelfde lijst staat al open voor TEST Sportdag. Pas die aan als er iets bij moet.',
      }),
    },
    team
  );

  // 8. Cantus: afgewezen wegens foute datum (afhalen na het evenement).
  await createReservation(
    registry,
    {
      ownerId: frank,
      requesterType: 'INTERN',
      group: cultuur,
      event: cantus,
      pickup: 8,
      ret: 9,
      status: 'REJECTED',
      adminNote: `foute datum: afhalen op ${formatDate(day(8))}, maar de cantus is op ${formatDate(day(3))}. Dien opnieuw in met de juiste datum.`,
      lines: [{ item: haspel, quantity: 1 }],
      createdDaysAgo: 9,
      audits: lifecycle('REJECTED', {
        teamId: team,
        ownerId: frank,
        createdDaysAgo: 9,
        pickup: 8,
        ret: 9,
        reason: `foute datum: afhalen op ${formatDate(day(8))}, maar de cantus is op ${formatDate(day(3))}. Dien opnieuw in met de juiste datum.`,
      }),
    },
    team
  );

  // 9. Revue: geannuleerd door de aanvrager (werkgroep).
  await createReservation(
    registry,
    {
      ownerId: frank,
      requesterType: 'WERKGROEP',
      group: revue,
      event: revueAvond,
      pickup: 9,
      ret: 10,
      status: 'CANCELLED',
      memberNote: 'Toch niet nodig, de repetitie gaat door in een lokaal met eigen materiaal.',
      lines: [
        { item: kabel, quantity: 2 },
        { item: walkie, quantity: 2 },
      ],
      createdDaysAgo: 7,
      audits: lifecycle('CANCELLED', { teamId: team, ownerId: frank, createdDaysAgo: 7, pickup: 9, ret: 10 }),
    },
    team
  );

  // 10. Extern trouwfeest: goedgekeurd en daarna door het team aangepast (10 → 8 bierbanken,
  //     kabel erbij). Het lid heeft de wijziging nog niet gezien.
  await createReservation(
    registry,
    {
      ownerId: eve,
      requesterType: 'EXTERN',
      group: null,
      requesterName: 'Eve (test student), privéfeest',
      event: trouwfeest,
      pickup: 13,
      ret: 15,
      status: 'APPROVED',
      paymentMode: 'OFFLINE',
      contactName: 'Eve',
      contactPhone: '+32 470 77 88 99',
      lines: [
        { item: bierbank, quantity: 8 },
        { item: kabel, quantity: 1 },
      ],
      createdDaysAgo: 15,
      unseenByRequester: true,
      audits: [
        ...lifecycle('APPROVED', {
          teamId: team,
          ownerId: eve,
          createdDaysAgo: 15,
          pickup: 13,
          ret: 15,
          paymentMode: 'OFFLINE',
        }),
        {
          kind: 'EDITED',
          note: `${bierbank.name}: 10 → 8; ${kabel.name}: toegevoegd (1)`,
          actorId: team,
          at: new Date(Date.now() - 1 * DAY_MS),
        },
      ],
    },
    team
  );

  // 11. Career Fair: goedgekeurd en een dag verzet om plaats te maken.
  const careerShiftFrom = { pickup: 7, ret: 8 };
  await createReservation(
    registry,
    {
      ownerId: careerOwner.userId,
      ...intern(careerOwner),
      event: careerFair,
      pickup: 8,
      ret: 9,
      status: 'APPROVED',
      lines: [
        { item: walkie, quantity: 6 },
        { item: haspel, quantity: 1 },
      ],
      adminNote: 'Een dag later afhalen: de walkietalkies komen pas terug van de Quiz.',
      createdDaysAgo: 10,
      audits: [
        ...lifecycle('APPROVED', { teamId: team, ownerId: careerOwner.userId, createdDaysAgo: 10, pickup: 8, ret: 9 }),
        {
          kind: 'EDITED',
          note: `Afhalen: ${formatDate(day(careerShiftFrom.pickup))} → ${formatDate(day(8))}; Terugbrengen: ${formatDate(day(careerShiftFrom.ret))} → ${formatDate(day(9))}`,
          actorId: team,
          at: new Date(Date.now() - 2 * DAY_MS),
        },
      ],
    },
    team
  );

  // 12. BBQ Mechanix: gemengd materiaal + flesserke, al afgehaald.
  await createReservation(
    registry,
    {
      ownerId: dave,
      requesterType: 'WERKGROEP',
      group: mechanix,
      event: bbqEvent,
      pickup: 0,
      ret: 3,
      pickupPart: 'NAMIDDAG',
      status: 'PICKED_UP',
      lines: [
        { item: bbq, quantity: 2 },
        { item: gasvuur, quantity: 1, note: 'Met volle gasfles graag' },
      ],
      flesserke: [
        { item: cola, quantity: 6 },
        { item: chips, quantity: 10 },
      ],
      createdDaysAgo: 14,
      audits: lifecycle('PICKED_UP', { teamId: team, ownerId: dave, createdDaysAgo: 14, pickup: 0, ret: 3 }),
    },
    team
  );

  // 13. Theokot afterparty: materiaal teruggebracht.
  await createReservation(
    registry,
    {
      ownerId: theokotOwner.userId,
      ...intern(theokotOwner),
      event: afterparty,
      pickup: -6,
      ret: -4,
      status: 'RETURNED',
      lines: [
        { item: kabel, quantity: 2 },
        { item: haspel, quantity: 1 },
      ],
      createdDaysAgo: 25,
      audits: lifecycle('RETURNED', {
        teamId: team,
        ownerId: theokotOwner.userId,
        createdDaysAgo: 25,
        pickup: -6,
        ret: -4,
      }),
    },
    team
  );

  // ---- flesserke-aanvragen -----------------------------------------------
  // 14. Open (Sportdag).
  await createReservation(
    registry,
    {
      ownerId: carol,
      requesterType: 'INTERN',
      group: sport,
      event: sportdag,
      pickup: 10,
      ret: 10,
      pickupPart: 'VOORMIDDAG',
      status: 'REQUESTED',
      flesserke: [
        { item: cola, quantity: 12 },
        { item: chips, quantity: 10 },
      ],
      createdDaysAgo: 2,
    },
    team
  );

  // 15. Goedgekeurd (Galabal).
  await createReservation(
    registry,
    {
      ownerId: galabalOwner.userId,
      ...intern(galabalOwner),
      event: galabal,
      pickup: 6,
      ret: 7,
      status: 'APPROVED',
      flesserke: [
        { item: wodka, quantity: 3 },
        { item: gft, quantity: 10 },
      ],
      createdDaysAgo: 8,
      audits: lifecycle('APPROVED', {
        teamId: team,
        ownerId: galabalOwner.userId,
        createdDaysAgo: 8,
        pickup: 6,
        ret: 7,
      }),
    },
    team
  );

  // 16. Teruggebracht met verbruik (afterparty): 4 bakken mee, 1 terug; wodka alles terug.
  await createReservation(
    registry,
    {
      ownerId: theokotOwner.userId,
      ...intern(theokotOwner),
      event: afterparty,
      pickup: -5,
      ret: -4,
      status: 'RETURNED',
      flesserke: [
        { item: jupiler, quantity: 4, returned: 1 },
        { item: wodka, quantity: 2, returned: 2 },
      ],
      createdDaysAgo: 18,
      audits: lifecycle('RETURNED', {
        teamId: team,
        ownerId: theokotOwner.userId,
        createdDaysAgo: 18,
        pickup: -5,
        ret: -4,
      }),
    },
    team
  );
  await consumeFlesserke(jupiler.id, 3);

  // ---- ritten ------------------------------------------------------------
  const sportGroupId = sport?.id ?? null;

  // T1. Open ritaanvraag met de kar, met bijrijders.
  await createTrip(
    registry,
    {
      ownerId: carol,
      requesterType: 'INTERN',
      group: sport,
      memberGroupId: sportGroupId,
      vehicle: kar,
      event: { id: sportdag.id, name: sportdag.name },
      purpose: 'TEST Nadars en BBQ naar het Sportkot',
      status: 'REQUESTED',
      startAt: at(9, 14),
      endAt: at(9, 16),
      pickupAddress: 'Loods, Blok 6',
      destination: 'Sportkot, Tervuursevest 101',
      cargoNote: '8 nadars, 1 barbecue, kabels',
      helpers: [
        { name: 'Carol', phone: '+32 470 44 55 66' },
        { name: 'Sam (Sport)', phone: '+32 470 44 55 67' },
      ],
      createdDaysAgo: 6,
    },
    team
  );

  // T2. Goedgekeurd met de auto, chauffeur toegewezen.
  await createTrip(
    registry,
    {
      ownerId: careerOwner.userId,
      requesterType: 'INTERN',
      group: careerOwner.group,
      memberGroupId: careerOwner.group?.id ?? null,
      vehicle: auto,
      event: { id: careerFair.id, name: careerFair.name },
      purpose: 'TEST Banners en goodies ophalen bij de drukker',
      startAt: at(6, 10),
      endAt: at(6, 11, 30),
      destination: 'Drukkerij, Diestsesteenweg',
      status: 'APPROVED',
      driverId: pieter,
      createdDaysAgo: 9,
    },
    team
  );

  // T3. Heen en terug met de kar voor de Galabal, met bijrijder, goedgekeurd.
  const galabalPair = crypto.randomUUID();
  for (const leg of ['HEEN', 'TERUG'] as const) {
    await createTrip(
      registry,
      {
        ownerId: galabalOwner.userId,
        requesterType: 'INTERN',
        group: galabalOwner.group,
        memberGroupId: galabalOwner.group?.id ?? null,
        vehicle: kar,
        event: { id: galabal.id, name: galabal.name },
        purpose: leg === 'HEEN' ? 'TEST Opbouw Galabal: materiaal leveren' : 'TEST Afbraak Galabal: materiaal terug',
        startAt: leg === 'HEEN' ? at(5, 14) : at(8, 10),
        endAt: leg === 'HEEN' ? at(5, 17) : at(8, 13),
        pickupAddress: leg === 'HEEN' ? 'Loods, Blok 6' : 'Hal 5, Kessel-Lo',
        destination: leg === 'HEEN' ? 'Hal 5, Kessel-Lo' : 'Loods, Blok 6',
        status: 'APPROVED',
        driverId: jana,
        tripGroupId: galabalPair,
        tripLeg: leg,
        helpers: [{ name: 'Galabalcomité', phone: '+32 470 11 22 33' }],
        createdDaysAgo: 20,
      },
      team
    );
  }

  // T4. Twee ritten met de kar die bewust over elkaar liggen (Cantus en Quiz).
  const cantusTrip = {
    eventName: cantus.name,
    purpose: 'TEST Bierbanken naar de Waaiberg',
    startAt: at(3, 15),
    endAt: at(3, 17),
  };
  await createTrip(
    registry,
    {
      ownerId: frank,
      requesterType: 'INTERN',
      group: cultuur,
      memberGroupId: cultuur?.id ?? null,
      vehicle: kar,
      event: { id: cantus.id, name: cantus.name },
      purpose: cantusTrip.purpose,
      startAt: cantusTrip.startAt,
      endAt: cantusTrip.endAt,
      status: 'APPROVED',
      driverId: jana,
      createdDaysAgo: 10,
    },
    team
  );
  await createTrip(
    registry,
    {
      ownerId: quizOwner.userId,
      requesterType: quizOwner.group?.type === 'PRAESIDIUM' ? 'INTERN' : 'WERKGROEP',
      group: quizOwner.group,
      memberGroupId: quizOwner.group?.id ?? null,
      vehicle: kar,
      event: { id: quiz.id, name: quiz.name },
      purpose: 'TEST Quizpodium ophalen',
      startAt: at(3, 16),
      endAt: at(3, 18),
      status: 'APPROVED',
      driverId: lien,
      createdDaysAgo: 4,
      audits: [
        {
          kind: 'NOTE',
          note: `bewust ingepland over ${tripLabel(cantusTrip)}`,
          actorId: team,
          at: new Date(Date.now() - 3 * DAY_MS),
        },
      ],
    },
    team
  );

  // T5. Afgewezen met reden.
  await createTrip(
    registry,
    {
      ownerId: dave,
      requesterType: 'WERKGROEP',
      group: mechanix,
      memberGroupId: mechanix?.id ?? null,
      vehicle: auto,
      event: { id: bbqEvent.id, name: bbqEvent.name },
      purpose: 'TEST Inkopen BBQ bij de Makro',
      startAt: at(1, 9),
      endAt: at(1, 12),
      status: 'REJECTED',
      adminNote: 'Geen autochauffeur beschikbaar die voormiddag; de C&G-rit van maandag kan het meenemen.',
      createdDaysAgo: 3,
    },
    team
  );

  // T6. Geannuleerd door de aanvrager.
  await createTrip(
    registry,
    {
      ownerId: frank,
      requesterType: 'WERKGROEP',
      group: revue,
      memberGroupId: revue?.id ?? null,
      vehicle: bakfiets,
      event: { id: revueAvond.id, name: revueAvond.name },
      purpose: 'TEST Decor naar het Stuk',
      startAt: at(9, 13),
      endAt: at(9, 14),
      status: 'CANCELLED',
      createdDaysAgo: 7,
    },
    team
  );

  // T7. De bakfiets, last-minute (morgen), open, zonder chauffeur nodig.
  await createTrip(
    registry,
    {
      ownerId: carol,
      requesterType: 'INTERN',
      group: sport,
      memberGroupId: sportGroupId,
      vehicle: bakfiets,
      event: null,
      purpose: 'TEST Ballen en kegels naar het Sportkot',
      status: 'REQUESTED',
      startAt: at(1, 16),
      endAt: at(1, 17),
      destination: 'Sportkot',
      memberNote: 'Last minute, sorry: ik rijd zelf.',
      createdDaysAgo: 0,
    },
    team
  );

  // T8. Afgerond (afterparty), met kilometers.
  await createTrip(
    registry,
    {
      ownerId: theokotOwner.userId,
      requesterType: 'INTERN',
      group: theokotOwner.group,
      memberGroupId: theokotOwner.group?.id ?? null,
      vehicle: auto,
      event: { id: afterparty.id, name: afterparty.name },
      purpose: 'TEST Drank ophalen voor de afterparty',
      startAt: at(-5, 15),
      endAt: at(-5, 16, 30),
      status: 'COMPLETED',
      driverId: pieter,
      kilometers: 18,
      createdDaysAgo: 12,
    },
    team
  );

  // T9. Open rit met de kar, gekoppeld aan de Sportdag-aanvraag (terugbrengen), door het team ingepland.
  const booking = await createTrip(
    registry,
    {
      ownerId: team,
      requesterType: 'INTERN',
      group: sport,
      vehicle: kar,
      event: { id: sportdag.id, name: sportdag.name },
      purpose: 'TEST Sportdag: materiaal terug naar de loods',
      startAt: at(11, 10),
      endAt: at(11, 11, 30),
      status: 'APPROVED',
      driverId: lien,
      plannedByTeam: true,
      createdDaysAgo: 1,
    },
    team
  );
  await prisma.uitleenTransportBooking.update({ where: { id: booking }, data: { reservationId: sportdagRequest } });

  // ---- beschikbaarheid ---------------------------------------------------
  const windows: Array<{
    userId: string;
    offset: number;
    from: number;
    to: number;
    kind: 'JA' | 'LIEVER_NIET' | 'NOOD';
  }> = [];
  for (let offset = 1; offset <= 7; offset += 1) {
    windows.push({ userId: jana, offset, from: 9, to: 13, kind: 'JA' });
    windows.push({ userId: jana, offset, from: 14, to: 18, kind: offset % 3 === 0 ? 'LIEVER_NIET' : 'JA' });
    if (offset % 2 === 0) windows.push({ userId: pieter, offset, from: 8, to: 12, kind: 'JA' });
    if (offset % 2 === 1) windows.push({ userId: pieter, offset, from: 18, to: 22, kind: 'NOOD' });
    windows.push({ userId: lien, offset, from: 12, to: 17, kind: offset >= 6 ? 'JA' : 'LIEVER_NIET' });
  }
  for (const window of windows) {
    const created = await prisma.uitleenDriverAvailability.create({
      data: {
        userId: window.userId,
        startAt: at(window.offset, window.from),
        endAt: at(window.offset, window.to),
        kind: window.kind,
        note: `${PREFIX} scenario`,
      },
      select: { id: true },
    });
    registry.availabilityIds.push(created.id);
  }

  console.log(
    [
      `Aangemaakt: ${registry.eventIds.length} evenementen, ${registry.reservationIds.length} aanvragen,`,
      `${registry.bookingIds.length} ritten, ${registry.itemIds.length} items, ${registry.flesserkeItemIds.length} flesserkeproducten,`,
      `${registry.driverUserIds.length} testchauffeurs, ${registry.availabilityIds.length} beschikbaarheden.`,
      `Log in via /test-login als Alice (beheer), Carol, Dave, Frank of Eve om ze te zien.`,
    ].join(' ')
  );
}

async function main(): Promise<void> {
  assertDevEnvironment();
  const onlyReset = process.argv.includes('--reset');
  // Een tweede run vervangt de vorige, zodat de datums weer vanaf vandaag lopen.
  await reset();
  if (!onlyReset) await seed();
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
