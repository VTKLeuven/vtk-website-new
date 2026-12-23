"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@vtk/db";
import { logAudit } from "@/lib/audit";
import { recordBan } from "@/lib/discord/bans";
import { enqueueBotTask } from "@/lib/discord/botQueue";
import { rolePayload } from "@/lib/discord/roleCatalog";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { requirePermission } from "@/lib/session";

const SNOWFLAKE = /^\d{15,22}$/;

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function done(): SaveState {
  revalidatePath("/[locale]/admin/discord", "page");
  return saveOk();
}

/** `2027-03-01` geldt tot en met die dag. Leeg is zonder einddatum. */
function endOfDay(value: string, now: Date): Date | null | "INVALID" {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "INVALID";
  const date = new Date(`${value}T23:59:59Z`);
  return Number.isNaN(date.getTime()) || date <= now ? "INVALID" : date;
}

/** Bant een lid (r-nummer) of een los Discord-account (id). Een kick volgt via de bot. */
export async function banFromDiscordAction(_previous: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("discord.manage");
  const now = new Date();
  const who = text(formData, "who");
  const reason = text(formData, "reason").slice(0, 1000);
  if (!who) return saveError("WHO_MISSING");
  if (!reason) return saveError("REASON_MISSING");
  const endsAt = endOfDay(text(formData, "endsAt"), now);
  if (endsAt === "INVALID") return saveError("END_INVALID");

  const isDiscordId = SNOWFLAKE.test(who);
  const user = await prisma.user.findFirst({
    where: isDiscordId ? { discordId: who } : { rNumber: { equals: who, mode: "insensitive" }, deletedAt: null },
    select: { id: true, name: true, discordId: true, discordUsername: true },
  });
  if (!user && !isDiscordId) return saveError("USER_NOT_FOUND");

  const discordId = user?.discordId ?? (isDiscordId ? who : null);
  const ban = await recordBan({
    discordId,
    discordUsername: user?.discordUsername,
    userId: user?.id,
    reason,
    source: "ADMIN",
    createdById: session.user.id,
    endsAt,
    now,
  });
  if (!ban.created) return saveError("ALREADY_BANNED");
  if (discordId) await enqueueBotTask({ kind: "KICK", discordId });
  await logAudit({
    action: "create",
    entity: "discordBan",
    entityId: ban.id,
    target: user?.name ?? `Discord-account ${who}`,
    summary: `geband van de studentendiscord: ${reason}`,
  });
  return done();
}

export async function liftDiscordBanAction(formData: FormData): Promise<SaveState> {
  const session = await requirePermission("discord.manage");
  const id = text(formData, "id");
  const ban = await prisma.discordBan.findUnique({ where: { id }, select: { userId: true, discordId: true, discordUsername: true } });
  const { count } = await prisma.discordBan.updateMany({
    where: { id, liftedAt: null },
    data: { liftedAt: new Date(), liftedById: session.user.id },
  });
  if (!ban || count === 0) return saveError("NOT_FOUND");
  const user = ban.userId ? await prisma.user.findUnique({ where: { id: ban.userId }, select: { name: true } }) : null;
  await logAudit({
    action: "update",
    entity: "discordBan",
    entityId: id,
    target: user?.name ?? ban.discordUsername ?? `Discord-account ${ban.discordId ?? "onbekend"}`,
    summary: "ban van de studentendiscord opgeheven",
  });
  return done();
}

/** Laat iemand zonder studentenlogin toe (alumni, personeel). Die moet zelf nog koppelen. */
export async function approveForDiscordAction(_previous: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("discord.manage");
  const email = text(formData, "email");
  if (!email) return saveError("WHO_MISSING");
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, deletedAt: null, active: true },
    select: { id: true, name: true },
  });
  if (!user) return saveError("USER_NOT_FOUND");
  await prisma.user.update({ where: { id: user.id }, data: { discordApprovedById: session.user.id } });
  await logAudit({ action: "update", entity: "user", entityId: user.id, target: user.name, summary: "goedgekeurd voor de studentendiscord" });
  return done();
}

/** Maakt de koppeling los en trekt de goedkeuring in. Een ban blijft staan. */
export async function unlinkDiscordByAdminAction(formData: FormData): Promise<SaveState> {
  await requirePermission("discord.manage");
  const id = text(formData, "id");
  const name = await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id }, select: { name: true, discordId: true } });
    if (!user) return null;
    await tx.user.update({
      where: { id },
      data: { discordId: null, discordUsername: null, discordVerifiedAt: null, discordApprovedById: null, discordRoleIds: { set: [] } },
    });
    if (user.discordId) {
      await enqueueBotTask({ kind: "SYNC_ROLES", discordId: user.discordId, payload: rolePayload(false, []) }, tx);
    }
    return user.name;
  });
  if (name === null) return saveError("NOT_FOUND");
  await logAudit({ action: "update", entity: "user", entityId: id, target: name, summary: "Discord-koppeling losgemaakt door het beheer" });
  return done();
}
