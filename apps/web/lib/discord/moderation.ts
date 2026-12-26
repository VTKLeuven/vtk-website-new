import "server-only";
import { prisma } from "@vtk/db";
import { logSystemAudit } from "@/lib/audit";
import { banIsActive } from "./access";
import { activeBans, recordBan } from "./bans";
import { cancelKick, enqueueBotTask, enqueueKick } from "./botQueue";
import { courseChannels, crowdedChannels } from "./courseChannels";
import { restoreRolesAfterJoin } from "./link";
import { removeDiscordRoles } from "./pocAccess";
import { rolePayload } from "./roleCatalog";

/**
 * Beheer vanuit Discord (`/vtk ...`), voor moderatoren zonder toegang tot de
 * admin. **Een antwoord zegt nooit wie er achter een account zit**: geen naam,
 * e-mailadres, r-nummer of VTK-id, en ook geen reden die op de site getypt is,
 * want daar kan een naam in staan. Zie docs/discord-toegang.md.
 */
export type Moderator = { id: string; name: string };

const PAGE = 10;
const CODE_LENGTH = 6;
const banCode = (id: string) => id.slice(-CODE_LENGTH);
const running = (now: Date) => ({ liftedAt: null, OR: [{ endsAt: null }, { endsAt: { gt: now } }] });

function audit(moderator: Moderator, action: "create" | "update", entity: "discordBan" | "user", discordId: string, what: string) {
  return logSystemAudit(
    { action, entity, target: `Discord-account ${discordId}`, summary: `${what} door ${moderator.name} (${moderator.id}) op Discord` },
    "VTK bot",
  );
}

/** Koppelt los en neemt alle rollen af, ook die van de POC's. Een ban blijft staan. */
export async function unlinkDiscord(where: { id: string } | { discordId: string }): Promise<{ id: string; name: string } | null> {
  const user = await prisma.user.findUnique({ where, select: { id: true, name: true, discordId: true, discordRoleIds: true } });
  if (!user) return null;
  const { discordId } = user;
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { discordId: null, discordUsername: null, discordVerifiedAt: null, discordApprovedById: null, discordRoleIds: { set: [] } },
    });
    if (!discordId) return;
    await tx.discordApproval.deleteMany({ where: { discordId } });
    await enqueueBotTask({ kind: "SYNC_ROLES", discordId, payload: rolePayload(false, []) }, tx);
  });
  if (discordId) await removeDiscordRoles(discordId, user.discordRoleIds);
  return { id: user.id, name: user.name };
}

export async function modBan(
  moderator: Moderator,
  input: { discordId: string; username: string | null; reason: string; days: number | null },
  now: Date,
) {
  const endsAt = input.days ? new Date(now.getTime() + input.days * 86_400_000) : null;
  const { created } = await recordBan({
    discordId: input.discordId,
    discordUsername: input.username,
    reason: input.reason,
    source: "DISCORD",
    moderatorName: moderator.name,
    endsAt,
    now,
  });
  if (created) {
    await enqueueKick(input.discordId, endsAt);
    await audit(moderator, "create", "discordBan", input.discordId, "geband");
  }
  return { created };
}

/** Op Discord-account, of op de code uit de lijst voor een ban zonder Discord-account. */
export async function modUnban(moderator: Moderator, input: { discordId: string | null; code: string | null }, now: Date) {
  const bans = input.discordId
    ? await prisma.discordBan.findMany({ where: { discordId: input.discordId, ...running(now) }, select: { id: true, discordId: true } })
    : input.code?.length === CODE_LENGTH
      ? await prisma.discordBan.findMany({ where: { id: { endsWith: input.code }, ...running(now) }, select: { id: true, discordId: true }, take: 2 })
      : [];
  // Een code die twee bans raakt, heft er geen op.
  if (bans.length === 0 || (!input.discordId && bans.length > 1)) return { lifted: 0 };
  const { count } = await prisma.discordBan.updateMany({
    where: { id: { in: bans.map((ban) => ban.id) }, liftedAt: null },
    data: { liftedAt: now },
  });
  for (const discordId of new Set(bans.map((ban) => ban.discordId))) if (discordId) await cancelKick(discordId);
  if (count > 0) await audit(moderator, "update", "discordBan", input.discordId ?? `ban ${input.code}`, "ban opgeheven");
  return { lifted: count };
}

export async function modBans(page: number, now: Date) {
  const where = running(now);
  const [total, bans] = await Promise.all([
    prisma.discordBan.count({ where }),
    prisma.discordBan.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE }),
  ]);
  return {
    total,
    pages: Math.max(1, Math.ceil(total / PAGE)),
    bans: bans.map((ban) => ({
      code: banCode(ban.id),
      discordId: ban.discordId,
      reason: ban.source === "DISCORD" ? ban.reason : null,
      moderator: ban.source === "DISCORD" ? ban.moderatorName : null,
      createdAt: ban.createdAt.toISOString(),
      endsAt: ban.endsAt?.toISOString() ?? null,
    })),
  };
}

export async function modStatus(discordId: string, now: Date) {
  const [user, approval, bans] = await Promise.all([
    prisma.user.findUnique({ where: { discordId }, select: { discordVerifiedAt: true } }),
    prisma.discordApproval.findUnique({ where: { discordId }, select: { discordId: true } }),
    prisma.discordBan.findMany({ where: { discordId } }),
  ]);
  return {
    linkedAt: user?.discordVerifiedAt?.toISOString() ?? null,
    approved: approval !== null,
    banned: bans.some((ban) => banIsActive(ban, now)),
    earlierBans: bans.filter((ban) => !banIsActive(ban, now)).length,
  };
}

/** Laat dit Discord-account koppelen met eender welk VTK-account, zonder studentenlogin. */
export async function modApprove(moderator: Moderator, discordId: string, now: Date) {
  if ((await activeBans({ discordId }, now)).length > 0) return { approved: false };
  await prisma.discordApproval.upsert({ where: { discordId }, create: { discordId, moderatorName: moderator.name }, update: {} });
  await audit(moderator, "update", "user", discordId, "toegelaten zonder studentenlogin");
  return { approved: true };
}

export async function modUnlink(moderator: Moderator, discordId: string) {
  const user = await unlinkDiscord({ discordId });
  const { count } = await prisma.discordApproval.deleteMany({ where: { discordId } });
  if (user || count > 0) await audit(moderator, "update", "user", discordId, "losgekoppeld");
  return { unlinked: user !== null, approvalRemoved: user !== null || count > 0 };
}

export async function modSyncRoles(discordId: string, now: Date) {
  return { queued: await restoreRolesAfterJoin(discordId, now) };
}

export async function modOverview(now: Date) {
  const [channels, linked, banned, failed] = await Promise.all([
    courseChannels(),
    prisma.user.count({ where: { discordId: { not: null }, discordVerifiedAt: { not: null }, deletedAt: null } }),
    prisma.discordBan.count({ where: running(now) }),
    prisma.discordBotTask.findMany({
      where: { doneAt: null, error: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { kind: true, discordId: true, error: true },
    }),
  ]);
  return { linked, banned, failed, crowded: crowdedChannels(channels).slice(0, 10).map(({ name, used }) => ({ name, used })) };
}
