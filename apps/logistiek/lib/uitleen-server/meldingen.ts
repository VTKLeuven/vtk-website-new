import 'server-only';
import { prisma } from '@vtk/db';
import { currentWorkingYear, type Permission } from '@vtk/auth';
import { userHasPermission } from '@vtk/auth/grants';
import { NOTIFY_KINDS, type NotifyKind } from '@/lib/uitleen';
import {
  NOTIFY_EVENTS,
  type KindChoices,
  type NotifyChoices,
  type PreferenceRow,
  type TeamRecipient,
} from '@/lib/uitleen-notify';

/**
 * Meldingen per teamlid (M21): wie is het team, wat koos elk lid, en bewaren.
 *
 * Staat bewust niet in de barrel `lib/uitleen-server.ts`: enkel het
 * instellingenscherm en `uitleen-mail.ts` hebben dit nodig.
 */

type MailUser = {
  id: string;
  name: string;
  email: string;
  personalEmail: string | null;
  emailPreference: string;
};

/** Hetzelfde adres als de mails naar de aanvrager (`recipientOf` in uitleen-mail). */
export function preferredAddress(user: Pick<MailUser, 'email' | 'personalEmail' | 'emailPreference'>): string {
  return user.emailPreference === 'PERSONAL' && user.personalEmail ? user.personalEmail : user.email;
}

function addressesOf(user: Pick<MailUser, 'email' | 'personalEmail'>): string[] {
  return [user.email, user.personalEmail].filter((value): value is string => Boolean(value));
}

const mailUserSelect = {
  id: true,
  name: true,
  email: true,
  personalEmail: true,
  emailPreference: true,
} as const;

/**
 * Iedereen die een eigen keuze heeft en vandaag nog `logistiek.manage` houdt.
 *
 * Het recht wordt bij elke verzending opnieuw nagekeken: rollen resetten op 15
 * juli, de rijen in deze tabel niet. Wie uit het team is, krijgt geen
 * aanvragen met namen en adressen meer in zijn mailbox.
 */
export async function teamRecipients(): Promise<TeamRecipient[]> {
  const rows = await prisma.uitleenNotifyPreference.findMany({
    select: { kind: true, event: true, timing: true, user: { select: mailUserSelect } },
  });
  const byUser = new Map<string, { user: MailUser; rows: PreferenceRow[] }>();
  for (const row of rows) {
    const entry = byUser.get(row.user.id) ?? { user: row.user, rows: [] };
    entry.rows.push({ kind: row.kind, event: row.event, timing: row.timing });
    byUser.set(row.user.id, entry);
  }

  const recipients: TeamRecipient[] = [];
  for (const { user, rows: userRows } of byUser.values()) {
    if (!(await userHasPermission(user.id, 'logistiek.manage'))) continue;
    const choices: Partial<Record<NotifyKind, KindChoices>> = {};
    for (const row of userRows) {
      choices[row.kind] ??= { NEW: 'NEVER', CHANGED: 'NEVER', CANCELLED: 'NEVER' };
      choices[row.kind]![row.event] = row.timing;
    }
    recipients.push({ userId: user.id, to: preferredAddress(user), addresses: addressesOf(user), choices });
  }
  return recipients;
}

/** Wie dit werkingsjaar een recht heeft via een rol of een post; zonder de superadmin-bypass. */
async function permissionHolders(code: Permission, options: { exceptRole?: string } = {}): Promise<Set<string>> {
  const year = currentWorkingYear();
  const roles = await prisma.role.findMany({
    where: {
      permissions: { some: { permission: { code } } },
      ...(options.exceptRole ? { code: { not: options.exceptRole } } : {}),
    },
    select: { id: true },
  });
  const roleIds = roles.map((role) => role.id);
  const [direct, grants] = await Promise.all([
    prisma.userRole.findMany({ where: { roleId: { in: roleIds }, year }, select: { userId: true } }),
    prisma.groupRole.findMany({ where: { roleId: { in: roleIds } }, select: { groupId: true, kind: true } }),
  ]);
  const memberships = await prisma.groupMembership.findMany({
    where: { groupId: { in: grants.map((grant) => grant.groupId) }, year },
    select: { userId: true, groupId: true, role: true },
  });
  const ids = new Set<string>(direct.map((row) => row.userId));
  for (const membership of memberships) {
    const kinds = grants.filter((grant) => grant.groupId === membership.groupId).map((grant) => grant.kind);
    if (kinds.includes('DEFAULT') || (kinds.includes('LEADER') && membership.role === 'LEAD')) {
      ids.add(membership.userId);
    }
  }
  return ids;
}

export type TeamMemberPreferences = {
  userId: string;
  name: string;
  address: string;
  addresses: string[];
  rows: PreferenceRow[];
};

/**
 * Het team voor het raster: wie dit werkingsjaar `logistiek.manage` krijgt via
 * een rol of een post, plus wie al een eigen keuze heeft (zodat een oud teamlid
 * met rijen zichtbaar blijft) en wie kijkt.
 *
 * Geen superadmins die het recht enkel via de bypass hebben: dan stond heel IT
 * in de lijst van Logistiek.
 */
export async function teamPreferences(viewerId: string): Promise<TeamMemberPreferences[]> {
  const [holders, withRows] = await Promise.all([
    permissionHolders('logistiek.manage'),
    prisma.uitleenNotifyPreference.findMany({ distinct: ['userId'], select: { userId: true } }),
  ]);
  const ids = new Set<string>([viewerId, ...holders, ...withRows.map((row) => row.userId)]);

  const users = await prisma.user.findMany({
    where: { id: { in: [...ids] } },
    orderBy: { name: 'asc' },
    select: {
      ...mailUserSelect,
      uitleenNotifyPreferences: { select: { kind: true, event: true, timing: true } },
    },
  });
  return users.map((user) => ({
    userId: user.id,
    name: user.name,
    address: preferredAddress(user),
    addresses: addressesOf(user),
    rows: user.uitleenNotifyPreferences,
  }));
}

/**
 * Naar wie een aanvraag bij het Theokot gaat: iedereen die dit werkingsjaar
 * `logistiek.theokot` heeft via een rol of een post, op zijn voorkeursadres.
 *
 * Geen adreslijst om bij te houden: wie de rol krijgt of kwijtraakt, volgt
 * vanzelf, ook na de reset van 15 juli. Geen superadmins en geen rol `admin`:
 * die hebben het recht om te kunnen helpen, niet om elke aanvraag in hun
 * mailbox te krijgen.
 */
export async function theokotRecipients(): Promise<string[]> {
  const ids = await permissionHolders('logistiek.theokot', { exceptRole: 'admin' });
  const users = await prisma.user.findMany({
    where: { id: { in: [...ids] } },
    orderBy: { name: 'asc' },
    select: mailUserSelect,
  });
  return users.map(preferredAddress);
}

/**
 * Alle negen keuzes van een teamlid in één keer bewaren.
 *
 * Altijd alle soorten samen: zodra iemand opslaat, beslist hij voor elke soort
 * zelf, ook waar hij niets veranderde. Anders hing het van de volgorde van
 * klikken af of zijn adres voor een soort nog in de gedeelde lijst meetelt.
 */
export async function savePreferences(userId: string, choices: NotifyChoices): Promise<void> {
  await prisma.$transaction(
    NOTIFY_KINDS.flatMap((kind) =>
      NOTIFY_EVENTS.map((event) =>
        prisma.uitleenNotifyPreference.upsert({
          where: { userId_kind_event: { userId, kind, event } },
          create: { userId, kind, event, timing: choices[kind][event] },
          update: { timing: choices[kind][event] },
        })
      )
    )
  );
}

