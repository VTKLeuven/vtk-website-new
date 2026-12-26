import "server-only";
import { prisma } from "@vtk/db";
import { accessRefusal, guestsAllowed, studentLoginAt, type AccessRefusal } from "./access";
import { activeBans, attachBansToPerson } from "./bans";
import { cancelKick, enqueueBotTask } from "./botQueue";
import { cleanChannelChoice, courseChannels } from "./courseChannels";
import type { DiscordIdentity } from "./oauth";
import { removeDiscordRoles } from "./pocAccess";
import { cleanRoleChoice, rolePayload, suggestedRoles } from "./roleCatalog";

export type LinkResult = { ok: true } | { ok: false; reason: AccessRefusal | "DISCORD_TAKEN" };

const LINK_SELECT = {
  id: true,
  active: true,
  deletedAt: true,
  kulStudent: true,
  rNumber: true,
  discordId: true,
  discordRoleIds: true,
  discordApprovedById: true,
  discordChosenRoles: true,
  discordChosenChannels: true,
  studyYears: true,
  studyProgrammes: true,
  accounts: { where: { providerId: "kuleuven" }, select: { accountId: true, updatedAt: true } },
} as const;

/** Mag dit lid nu koppelen? Zonder `discordId` is dat de vraag vóór het naar Discord gaat. */
export async function linkRefusal(userId: string, discordId: string | null, now: Date): Promise<AccessRefusal | null> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: LINK_SELECT });
  // Enkel voor het Discord-account dat Discord net bevestigde.
  const approval = discordId ? await prisma.discordApproval.findUnique({ where: { discordId } }) : null;
  return accessRefusal({
    account: { ...user, approved: user.discordApprovedById !== null || approval !== null },
    bans: await activeBans({ userId, discordId: discordId ?? user.discordId, rNumber: user.rNumber }, now),
    kulLoginAt: studentLoginAt(user.accounts),
    now,
    guests: guestsAllowed({
      DISCORD_TEST_GUESTS: process.env.DISCORD_TEST_GUESTS,
      BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
    }),
  });
}

/**
 * Koppelt het Discord-account dat zich net bij Discord aanmeldde, en zet de
 * rollen klaar voor de bot. Is dat Discord-account geband, dan schuift de ban
 * eerst door naar de persoon; zo helpt een tweede Discord-account niet meer.
 */
export async function linkVerifiedDiscord(userId: string, identity: DiscordIdentity, now: Date): Promise<LinkResult> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: LINK_SELECT });
  const taken = await prisma.user.findUnique({ where: { discordId: identity.discordId }, select: { id: true } });
  if (taken && taken.id !== userId) return { ok: false, reason: "DISCORD_TAKEN" };

  await attachBansToPerson({ userId, rNumber: user.rNumber, discordId: identity.discordId }, now);
  const refusal = await linkRefusal(userId, identity.discordId, now);
  if (refusal) return { ok: false, reason: refusal };

  const chosen = user.discordChosenRoles.length > 0 ? cleanRoleChoice(user.discordChosenRoles) : suggestedRoles(user);
  // Bij de eerste keer neemt de bot niets af: wat iemand al op Discord koos, blijft
  // staan tot hij zijn rollen hier zelf opslaat.
  const payload = rolePayload(true, chosen, cleanChannelChoice(user.discordChosenChannels, await courseChannels()));
  if (user.discordChosenRoles.length === 0) payload.remove = [];
  const previous = user.discordId && user.discordId !== identity.discordId ? user.discordId : null;
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        discordId: identity.discordId,
        discordUsername: identity.username || null,
        discordVerifiedAt: now,
        discordChosenRoles: { set: chosen },
        // De POC-rollen hangen aan het vorige account; de worker deelt ze opnieuw uit.
        ...(previous ? { discordRoleIds: { set: [] } } : {}),
      },
    });
    // Wie mag koppelen, is niet meer geband: een kick die nog openstond, mag niet meer doorgaan.
    await cancelKick(identity.discordId, tx);
    if (previous) await enqueueBotTask({ kind: "SYNC_ROLES", discordId: previous, payload: rolePayload(false, []) }, tx);
    await enqueueBotTask({ kind: "SYNC_ROLES", discordId: identity.discordId, payload }, tx);
  });
  // De bot van de studentendiscord kent de POC-rollen niet; die neemt de site zelf af.
  if (previous) await removeDiscordRoles(previous, user.discordRoleIds);
  return { ok: true };
}

/** Wie geverifieerd is en opnieuw op de server komt, krijgt meteen zijn rollen terug. */
export async function restoreRolesAfterJoin(discordId: string, now: Date): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { discordId },
    select: { id: true, rNumber: true, active: true, discordVerifiedAt: true, discordChosenRoles: true, discordChosenChannels: true },
  });
  if (!user?.active || !user.discordVerifiedAt) return false;
  if ((await activeBans({ userId: user.id, discordId, rNumber: user.rNumber }, now)).length > 0) return false;
  const payload = rolePayload(
    true,
    cleanRoleChoice(user.discordChosenRoles),
    cleanChannelChoice(user.discordChosenChannels, await courseChannels()),
  );
  await enqueueBotTask({ kind: "SYNC_ROLES", discordId, payload });
  return true;
}
