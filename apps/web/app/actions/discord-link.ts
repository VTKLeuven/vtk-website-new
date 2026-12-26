"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { prisma } from "@vtk/db";
import { activeBans } from "@/lib/discord/bans";
import { enqueueBotTask } from "@/lib/discord/botQueue";
import { cleanChannelChoice, courseChannels, MAX_EXTRA_CHANNELS, newlyChosenFull } from "@/lib/discord/courseChannels";
import { readDiscordLinkToken } from "@/lib/discord/linkToken";
import { removeDiscordRoles, syncDiscordRolesForUser } from "@/lib/discord/pocAccess";
import { mergeRoleChoice, rolePayload } from "@/lib/discord/roleCatalog";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { requireSession } from "@/lib/session";

/** Koppelt het Discord-account uit de link aan wie nu aangemeld is. */
export async function linkDiscordAccountAction(_previous: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requireSession();
  const token = formData.get("token");
  const link = typeof token === "string" ? readDiscordLinkToken(token) : null;
  if (!link) return saveError("DISCORD_LINK_EXPIRED");

  const [taken, current] = await Promise.all([
    prisma.user.findUnique({ where: { discordId: link.discordId }, select: { id: true } }),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { discordId: true, discordRoleIds: true, discordVerifiedAt: true, rNumber: true } }),
  ]);
  if (taken && taken.id !== session.user.id) return saveError("DISCORD_TAKEN");
  // Een ban koppelt los; zonder deze controle gaf de worker via deze weg opnieuw een POC-rol.
  const bans = await activeBans({ userId: session.user.id, discordId: link.discordId, rNumber: current?.rNumber }, new Date());
  if (bans.length > 0) return saveError("BANNED");

  // Wisselt iemand van Discord-account, dan gaan de rollen niet mee naar twee accounts.
  const previous = current?.discordId && current.discordId !== link.discordId ? current : null;

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: session.user.id },
      data: {
        discordId: link.discordId,
        discordUsername: link.username || null,
        // Deze link bewijst niet van wie het account is (je kan hem doorsturen), dus de
        // verificatie van het vorige account gaat niet mee: dat gebeurt op /discord.
        ...(previous ? { discordRoleIds: { set: [] }, discordVerifiedAt: null } : {}),
      },
    });
    if (previous?.discordId && previous.discordVerifiedAt) {
      await enqueueBotTask({ kind: "SYNC_ROLES", discordId: previous.discordId, payload: rolePayload(false, []) }, tx);
    }
  });
  after(async () => {
    if (previous?.discordId) await removeDiscordRoles(previous.discordId, previous.discordRoleIds);
    await syncDiscordRolesForUser(session.user.id);
  });
  revalidatePath("/[locale]/account", "page");
  revalidatePath("/[locale]/discord", "page");
  return saveOk();
}

export async function unlinkDiscordAccountAction(): Promise<SaveState> {
  const session = await requireSession();
  const current = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { discordId: true, discordRoleIds: true, discordVerifiedAt: true },
  });
  await prisma.user.update({
    where: { id: session.user.id },
    data: { discordId: null, discordUsername: null, discordRoleIds: { set: [] }, discordVerifiedAt: null },
  });
  if (current?.discordId) {
    const { discordId, discordRoleIds } = current;
    // Wie nooit geverifieerd was (bestaande leden), houdt zijn toegang.
    if (current.discordVerifiedAt) {
      await enqueueBotTask({ kind: "SYNC_ROLES", discordId, payload: rolePayload(false, []) });
    }
    after(() => removeDiscordRoles(discordId, discordRoleIds));
  }
  revalidatePath("/[locale]/account", "page");
  revalidatePath("/[locale]/discord", "page");
  return saveOk();
}

/** De rollen die een geverifieerd lid op /discord kiest. */
export async function saveDiscordRolesAction(_previous: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requireSession();
  const picked = (name: string) => formData.getAll(name).filter((v): v is string => typeof v === "string");
  const available = await courseChannels();
  const channels = cleanChannelChoice(picked("channel"), available);
  if (channels.length > MAX_EXTRA_CHANNELS) return saveError("TOO_MANY_CHANNELS");
  const refused = await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: session.user.id },
      select: { discordId: true, discordVerifiedAt: true, discordChosenRoles: true, discordChosenChannels: true },
    });
    if (!user?.discordId || !user.discordVerifiedAt) return "DISCORD_NOT_LINKED";
    if (newlyChosenFull(channels, user.discordChosenChannels, available).length > 0) return "COURSE_FULL";
    const chosen = mergeRoleChoice([...picked("role"), ...picked("colour")], user.discordChosenRoles, picked("shown"));
    await tx.user.update({ where: { id: session.user.id }, data: { discordChosenRoles: { set: chosen }, discordChosenChannels: { set: channels } } });
    await enqueueBotTask({ kind: "SYNC_ROLES", discordId: user.discordId, payload: rolePayload(true, chosen, channels) }, tx);
    return null;
  });
  if (refused) return saveError(refused);
  revalidatePath("/[locale]/discord", "page");
  return saveOk();
}
