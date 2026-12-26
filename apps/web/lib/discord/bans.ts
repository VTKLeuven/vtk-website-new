import "server-only";
import { createHmac } from "node:crypto";
import type { DiscordBanSource, Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";

/**
 * De banlijst van de studentendiscord. Een ban hangt aan de persoon: `personKey`
 * is een HMAC van het r-nummer, zodat ze ook geldt voor een nieuw
 * Discord-account en na het wissen van het VTK-account, zonder dat het r-nummer
 * zelf bewaard blijft. Zie docs/discord-toegang.md.
 */

function secret(): string {
  const configured = process.env.BETTER_AUTH_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") throw new Error("BETTER_AUTH_SECRET ontbreekt");
  return "vtk-local-discord-ban-secret-change-me";
}

export function banPersonKey(rNumber: string | null | undefined): string | null {
  const normalized = rNumber?.trim().toLowerCase();
  if (!normalized) return null;
  return createHmac("sha256", secret()).update(`vtk-discord-ban:v1:${normalized}`).digest("hex");
}

export type BanIdentity = { userId?: string | null; discordId?: string | null; rNumber?: string | null };

function identityFilter(identity: BanIdentity): Prisma.DiscordBanWhereInput[] {
  const personKey = banPersonKey(identity.rNumber);
  return [
    ...(identity.userId ? [{ userId: identity.userId }] : []),
    ...(identity.discordId ? [{ discordId: identity.discordId }] : []),
    ...(personKey ? [{ personKey }] : []),
  ];
}

/** Elke lopende ban op deze persoon of dit Discord-account. */
export async function activeBans(identity: BanIdentity, now: Date) {
  const any = identityFilter(identity);
  // Zonder deze controle zou een lege OR bij een onbekende persoon niets of alles raken.
  if (any.length === 0) return [];
  return prisma.discordBan.findMany({
    where: { liftedAt: null, AND: [{ OR: any }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }] },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Bewaart een ban. Bestaat er al een lopende voor dit Discord-account of deze
 * persoon, dan komt er geen tweede bij: de bot mag dezelfde ban opnieuw melden.
 */
export async function recordBan(input: {
  discordId: string | null;
  discordUsername?: string | null;
  userId?: string | null;
  reason: string;
  source: DiscordBanSource;
  moderatorName?: string | null;
  createdById?: string | null;
  endsAt?: Date | null;
  now: Date;
}): Promise<{ id: string; created: boolean }> {
  const user = input.userId
    ? await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true, rNumber: true, discordId: true, discordUsername: true } })
    : input.discordId
      ? await prisma.user.findUnique({ where: { discordId: input.discordId }, select: { id: true, rNumber: true, discordId: true, discordUsername: true } })
      : null;
  const discordId = input.discordId ?? user?.discordId ?? null;
  const [existing] = await activeBans({ userId: user?.id, discordId, rNumber: user?.rNumber }, input.now);
  if (existing) return { id: existing.id, created: false };

  const ban = await prisma.$transaction(async (tx) => {
    // Ook loskoppelen: anders geeft de worker een geband lid later opnieuw een
    // POC-rol. Het Discord-id blijft op de ban staan.
    if (user) {
      await tx.user.update({
        where: { id: user.id },
        data: { discordId: null, discordUsername: null, discordVerifiedAt: null, discordRoleIds: { set: [] } },
      });
    }
    // Een rollentaak die nog openstond, zou het lid bij een nieuwe poging opnieuw toegang
    // geven. Bij een ban op Discord zelf volgt geen kick die ze laat vervallen.
    if (discordId) {
      await tx.discordBotTask.updateMany({ where: { discordId, kind: "SYNC_ROLES", doneAt: null }, data: { doneAt: input.now, error: null } });
    }
    return tx.discordBan.create({
      data: {
        discordId,
        discordUsername: input.discordUsername ?? user?.discordUsername ?? null,
        userId: user?.id ?? null,
        personKey: banPersonKey(user?.rNumber),
        reason: input.reason,
        source: input.source,
        moderatorName: input.moderatorName ?? null,
        createdById: input.createdById ?? null,
        endsAt: input.endsAt ?? null,
      },
      select: { id: true },
    });
  });
  return { id: ban.id, created: true };
}

/**
 * Iemand wil een geband Discord-account koppelen: vanaf nu hangt de ban aan de
 * persoon. Enkel aanroepen nadat Discord zelf bevestigde van wie het account is.
 */
export async function attachBansToPerson(
  person: { userId: string; rNumber: string | null; discordId: string },
  now: Date,
): Promise<void> {
  await prisma.discordBan.updateMany({
    where: { discordId: person.discordId, userId: null, liftedAt: null, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
    data: { userId: person.userId, personKey: banPersonKey(person.rNumber) },
  });
}
