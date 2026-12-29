import 'server-only';
import { prisma } from '@vtk/db';
import { currentStudyYear, currentWorkingYear, type SessionPayload } from '@vtk/auth';
import { testLoginMode } from './test-login-gate';

/**
 * Test-login voor de uitleendienst. Op een testomgeving (dev.vtk.be, lokaal) is
 * er geraken via de echte KU Leuven-login lastig, en logistiek heeft zelf geen
 * auth; het valideert normaal de gedeelde cookie tegen de hoofdsite. Met de
 * toggle `LOGISTIEK_TEST_LOGIN=true` kan je in plaats daarvan als een vaste
 * test-gebruiker inloggen via /test-login, om de verschillende toegangsprofielen
 * (beheer, gewone post, werkgroep, extern) los van de hoofdsite te testen.
 *
 * De personas geven echte permissies (inclusief superadmin) zonder wachtwoord.
 * Daarom staat de toggle in productie hoe dan ook uit (zie `testLoginMode`), en
 * mag op een gedeelde testomgeving enkel wie logistiek beheert nog wisselen (zie
 * `mayUseTestLogin`). Standaard verandert er niets en werkt enkel de gewone
 * website-login.
 */

/**
 * Aan in gelijk welke stand behalve `off`. Wie mag wisselen is een tweede vraag;
 * die staat in `mayUseTestLogin` en wordt beantwoord in `lib/session.ts`.
 */
export function testLoginEnabled(): boolean {
  return testLoginMode() !== 'off';
}

/** Cookie die onthoudt als welke test-gebruiker je bent ingelogd. */
export const TEST_USER_COOKIE = 'logistiek-test-user';

export type TestUserKey = 'logistiek' | 'theokot' | 'it' | 'post' | 'mechanix' | 'beide' | 'student';

export const TEST_USER_KEYS: TestUserKey[] = [
  'logistiek',
  'theokot',
  'it',
  'post',
  'mechanix',
  'beide',
  'student',
];

/** Enkel code + rol; naam/slug komen uit de DB (zie buildTestSession). */
type TestGroup = {
  code: string;
  role: 'MEMBER' | 'LEAD';
};

type TestPersona = {
  key: TestUserKey;
  name: string;
  /** Korte uitleg op de picker: welk profiel dit dekt. */
  descriptionNl: string;
  descriptionEn: string;
  isSuperAdmin: boolean;
  groups: TestGroup[];
  permissions: string[];
  roleIds: string[];
};

/**
 * De vaste test-profielen. Elk dekt een ander toegangsniveau van de uitleendienst:
 * - logistiek : lid van post LOGISTIEK, heeft `logistiek.manage` -> ziet /beheer.
 * - theokot   : groco van post THEOKOT, heeft `logistiek.theokot` -> ziet /beheer
 *               met enkel de aanvragen en de inventaris van het Theokot.
 * - it        : superadmin (post IT) -> ziet alles, bypasst elke check.
 * - post      : gewoon praesidiumlid (random post) -> INTERN aanvragen, geen beheer.
 * - mechanix  : werkgrooplid -> WERKGROEP aanvragen, geen beheer.
 * - beide     : post én werkgroep -> moet kiezen namens wie hij aanvraagt.
 * - student   : gewone student zonder posten -> enkel EXTERN aanvragen.
 */
const PERSONAS: Record<TestUserKey, TestPersona> = {
  logistiek: {
    key: 'logistiek',
    name: 'Alice (test logistiek)',
    descriptionNl: 'Lid van post Logistiek met beheerrechten (logistiek.manage).',
    descriptionEn: 'Logistics post member with management rights (logistiek.manage).',
    isSuperAdmin: false,
    groups: [group('LOGISTIEK', 'LEAD')],
    permissions: ['logistiek.manage', 'modules.logistiek.access'],
    roleIds: ['test-role-logistiek'],
  },
  theokot: {
    key: 'theokot',
    name: 'Grace (test Theokot)',
    descriptionNl: 'Groco van post Theokot: beheert enkel het materiaal van het Theokot (logistiek.theokot).',
    descriptionEn: 'Head of the Theokot post: only manages equipment from Theokot (logistiek.theokot).',
    isSuperAdmin: false,
    groups: [group('THEOKOT', 'LEAD')],
    permissions: ['logistiek.theokot'],
    roleIds: ['test-role-theokot'],
  },
  it: {
    key: 'it',
    name: 'Bob (test IT)',
    descriptionNl: 'Superadmin (post IT): volledige toegang, bypasst elke check.',
    descriptionEn: 'Super admin (IT post): full access, bypasses every check.',
    isSuperAdmin: true,
    groups: [group('IT', 'LEAD')],
    permissions: [],
    roleIds: ['test-role-admin'],
  },
  post: {
    key: 'post',
    name: 'Carol (test post)',
    descriptionNl: 'Gewoon praesidiumlid (post Sport): geen beheer, wel interne aanvragen.',
    descriptionEn: 'Regular praesidium member (Sports post): no management, internal requests.',
    isSuperAdmin: false,
    groups: [group('SPORT', 'MEMBER')],
    permissions: ['calendar.create', 'photos.upload', 'tickets.create', 'users.search'],
    roleIds: ['test-role-praesidium'],
  },
  mechanix: {
    key: 'mechanix',
    name: 'Dave (test Mechanix)',
    descriptionNl: 'Werkgrooplid (Mechanix): werkgroep-aanvragen, geen beheer.',
    descriptionEn: 'Work group member (Mechanix): work group requests, no management.',
    isSuperAdmin: false,
    groups: [group('MECHANIX', 'MEMBER')],
    permissions: [],
    roleIds: ['test-role-werkgroep-mechanix'],
  },
  beide: {
    key: 'beide',
    name: 'Frank (test post + werkgroep)',
    descriptionNl: 'Lid van post Cultuur én werkgroep Revue: kiest zelf namens wie hij aanvraagt.',
    descriptionEn: 'Member of the Culture post and the Revue work group: picks who they request for.',
    isSuperAdmin: false,
    groups: [group('CULTUUR', 'MEMBER'), group('REVUE', 'LEAD')],
    permissions: ['calendar.create', 'tickets.create'],
    roleIds: ['test-role-praesidium', 'test-role-werkgroep-revue'],
  },
  student: {
    key: 'student',
    name: 'Eve (test student)',
    descriptionNl: 'Gewone student zonder posten: enkel externe aanvragen.',
    descriptionEn: 'Regular student without posts: external requests only.',
    isSuperAdmin: false,
    groups: [],
    permissions: [],
    roleIds: [],
  },
};

function group(code: string, role: 'MEMBER' | 'LEAD'): TestGroup {
  return { code, role };
}

/** Alleen wat de picker nodig heeft (geen sessie-payload). */
export function listTestPersonas() {
  return TEST_USER_KEYS.map((key) => {
    const p = PERSONAS[key];
    return { key: p.key, name: p.name, descriptionNl: p.descriptionNl, descriptionEn: p.descriptionEn };
  });
}

/** De naam van één profiel, voor de balk die zegt als wie je kijkt. */
export function testPersonaName(key: TestUserKey): string {
  return PERSONAS[key].name;
}

export function isTestUserKey(value: string | undefined | null): value is TestUserKey {
  return value != null && (TEST_USER_KEYS as string[]).includes(value);
}

/** Stabiele, door ons gecontroleerde ids/emails, zodat FK's blijven kloppen. */
function testUserId(key: TestUserKey): string {
  return `test-user-${key}`;
}
function testUserEmail(key: TestUserKey): string {
  return `${key}@test.vtk.be`;
}

/**
 * Zorgt dat de test-gebruiker als een échte User-rij bestaat, met de posten van
 * zijn profiel erbij. Nodig omdat elke uitleen-aanvraag een FK op `userId` legt:
 * een verzonnen sessie-id geeft anders een foreign key-fout. Idempotent; enkel
 * bedoeld voor de test-login. Draai dit in een mutatie-context (server action),
 * niet tijdens het renderen.
 */
export async function ensureTestUser(key: TestUserKey): Promise<void> {
  const p = PERSONAS[key];
  const id = testUserId(key);
  await prisma.user.upsert({
    where: { id },
    update: { name: p.name, isSuperAdmin: p.isSuperAdmin, active: true },
    create: {
      id,
      email: testUserEmail(key),
      name: p.name,
      locale: 'NL',
      active: true,
      isSuperAdmin: p.isSuperAdmin,
      onboardedAt: new Date(),
      studyConfirmedYear: currentStudyYear(),
    },
  });
  await ensureTestMemberships(p, id);
}

/**
 * Zet de posten van het profiel ook echt in `GroupMembership`.
 *
 * `buildTestSession` draagt ze enkel in de sessie, en dat volstaat voor elke
 * check die naar `session.groups` kijkt. Maar een groot deel van de
 * uitleendienst vraagt het lidmaatschap aan de databank, want het gaat daar over
 * *andere* mensen dan wie er kijkt: de chauffeurslijst (`logistiekTeamMembers`),
 * "ben ik chauffeur via mijn post" (`isDriver`), wie een doorgegeven rit mag
 * invullen (`groupMemberOptions`) en naar wie de mail daarover vertrekt
 * (`groupLeads`). Zonder deze rijen is een testprofiel voor al die schermen geen
 * lid van de post die hij naar eigen zeggen is, en dat faalt stil: je ziet een
 * lege keuzelijst, geen fout.
 *
 * Het werkingsjaar is dat van vandaag. De rijen lopen dus mee met de 15
 * juli-wissel, net als bij een echt lid; wat na de wissel blijft staan is
 * historiek van vorig jaar en hoort niet opgeruimd te worden.
 *
 * Neveneffect om te kennen: dit maakt de testgebruiker een gewoon postlid voor
 * de hele site, dus hij verschijnt op /praesidium van de testomgeving. Dat is de
 * prijs van een profiel dat overal hetzelfde betekent, en de test-login staat in
 * productie hoe dan ook uit (zie `testLoginMode`).
 */
async function ensureTestMemberships(persona: TestPersona, userId: string): Promise<void> {
  const year = currentWorkingYear();
  const codes = persona.groups.map((group) => group.code);
  const rows = codes.length
    ? await prisma.group.findMany({ where: { code: { in: codes } }, select: { id: true, code: true } })
    : [];
  const idByCode = new Map(rows.map((row) => [row.code, row.id]));

  // Een post die nog niet geseed is, valt stil weg; dat doet `buildTestSession`
  // met dezelfde reden, en anders kan je op een halve databank niet inloggen.
  const wanted = persona.groups.flatMap((group) => {
    const groupId = idByCode.get(group.code);
    return groupId ? [{ groupId, role: group.role }] : [];
  });

  // Eerst weg wat dit profiel niet (meer) is: de personas hierboven worden
  // aangepast, en een post die uit de lijst verdween zou anders aan de
  // testgebruiker blijven plakken tot iemand de rij met de hand weghaalt.
  // Enkel dit jaar, en enkel voor dit vaste `test-user-*`-id.
  await prisma.groupMembership.deleteMany({
    where: {
      userId,
      year,
      ...(wanted.length > 0 ? { groupId: { notIn: wanted.map((row) => row.groupId) } } : {}),
    },
  });

  for (const row of wanted) {
    await prisma.groupMembership.upsert({
      where: { userId_groupId_year: { userId, groupId: row.groupId, year } },
      update: { role: row.role },
      create: { userId, groupId: row.groupId, year, role: row.role },
    });
  }
}

/**
 * Bouwt een volwaardige SessionPayload voor de gekozen test-gebruiker. De posten
 * worden opgezocht in de DB zodat de sessie ECHTE Group-ids draagt (interne
 * materiaalaanvragen leggen een FK op de post). Ontbreekt een post in de DB
 * (nog niet geseed), dan valt die stil weg.
 */
export async function buildTestSession(key: TestUserKey): Promise<SessionPayload> {
  const p = PERSONAS[key];
  const codes = p.groups.map((g) => g.code);
  const rows = codes.length
    ? await prisma.group.findMany({
        where: { code: { in: codes } },
        select: { id: true, code: true, slug: true, nameNl: true, nameEn: true, type: true },
      })
    : [];
  const byCode = new Map(rows.map((r) => [r.code, r]));

  return {
    token: `test:${p.key}`,
    // Ver in de toekomst; deze sessie leeft enkel zolang de cookie bestaat.
    expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString(),
    user: {
      id: testUserId(key),
      email: testUserEmail(key),
      name: p.name,
      avatarKey: null,
      locale: 'NL',
      isSuperAdmin: p.isSuperAdmin,
      onboarded: true,
      studyConfirmedYear: currentStudyYear(),
      isStudent: true,
      // Testgebruikers van de uitleendienst raken de Google-koppeling niet aan;
      // "gekoppeld" houdt de koppelgate uit de weg.
      googleLinked: true,
      googleLinkDeferredAt: null,
    },
    groups: p.groups.flatMap((g) => {
      const row = byCode.get(g.code);
      if (!row) return [];
      return [
        {
          id: row.id,
          code: row.code,
          slug: row.slug,
          nameNl: row.nameNl,
          nameEn: row.nameEn,
          role: g.role,
          type: row.type,
        },
      ];
    }),
    permissions: p.permissions,
    roleIds: p.roleIds,
  };
}
