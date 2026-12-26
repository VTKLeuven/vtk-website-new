import "server-only";
import type { DiscordBotTaskKind, Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";
import { cleanRoleChoice, codesForRoleNames } from "./roleCatalog";

/**
 * Werk voor de VTK bot. De bot haalt het zelf op, zodat zijn token (met
 * beheerdersrechten) nooit op de webserver staat. Een taak blijft open tot de
 * bot bevestigt; valt hij uit, dan komt ze na de lease terug.
 */
const LEASE_MS = 60_000;
const MAX_ATTEMPTS = 10;
const BATCH = 20;

export type RolesPayload = { add: string[]; remove: string[]; channels: string[] };

/** Voor het bericht dat de bot net voor de kick stuurt: tot wanneer de ban loopt, in seconden. */
export type KickPayload = { until: number | null };

export function enqueueKick(discordId: string, endsAt: Date | null) {
  const payload: KickPayload = { until: endsAt ? Math.floor(endsAt.getTime() / 1000) : null };
  return enqueueBotTask({ kind: "KICK", discordId, payload });
}

/** Een eerste koppeling neemt niets af: de bot meldt dan welke rollen iemand al had. */
export function isFirstLink(payload: unknown): boolean {
  const roles = payload as Partial<RolesPayload> | null;
  return Boolean(roles?.add?.length) && roles?.remove?.length === 0;
}

/**
 * Een taak bevat de volledige stand, dus een oudere open taak voor dat account
 * vervalt. Anders zet een mislukte taak bij een nieuwe poging een oude stand terug,
 * ook toegang die intussen afgenomen is. Een kick vervalt nooit door een rollentaak.
 */
export async function enqueueBotTask(
  task: { kind: DiscordBotTaskKind; discordId: string; payload?: RolesPayload | KickPayload },
  db: Prisma.TransactionClient = prisma,
) {
  const open = { discordId: task.discordId, kind: "SYNC_ROLES", doneAt: null } as const;
  let payload = task.payload;
  if (payload && "add" in payload && payload.add.length > 0) {
    const older = await db.discordBotTask.findMany({ where: open, select: { payload: true } });
    // Nog niet overgenomen wat het lid al had: dan mag ook deze taak niets afnemen.
    if (older.some((other) => isFirstLink(other.payload))) payload = { ...payload, remove: [] };
  }
  await db.discordBotTask.updateMany({ where: open, data: { doneAt: new Date(), error: null } });
  return db.discordBotTask.create({
    data: { kind: task.kind, discordId: task.discordId, payload },
    select: { id: true },
  });
}

/** Na het opheffen van een ban: een kick die nog klaarstond, mag niet meer doorgaan. */
export async function cancelKick(discordId: string, db: Prisma.TransactionClient = prisma): Promise<void> {
  await db.discordBotTask.updateMany({ where: { discordId, kind: "KICK", doneAt: null }, data: { doneAt: new Date(), error: null } });
}

/** Er draait één bot; de voorwaarde op `leasedAt` vangt een dubbele aanvraag op. */
export async function leaseBotTasks(now: Date) {
  const free: Prisma.DiscordBotTaskWhereInput = {
    doneAt: null,
    attempts: { lt: MAX_ATTEMPTS },
    OR: [{ leasedAt: null }, { leasedAt: { lt: now } }],
  };
  const candidates = await prisma.discordBotTask.findMany({
    where: free,
    orderBy: { createdAt: "asc" },
    take: BATCH,
    select: { id: true, kind: true, discordId: true, payload: true },
  });
  const leased = [];
  for (const task of candidates) {
    const { count } = await prisma.discordBotTask.updateMany({
      where: { AND: [{ id: task.id }, free] },
      data: { leasedAt: new Date(now.getTime() + LEASE_MS), attempts: { increment: 1 } },
    });
    if (count === 1) leased.push(task);
  }
  return leased;
}

/** `roles`: de rollen die het lid had voor deze taak. */
export async function finishBotTask(id: string, error: string | null, now: Date, roles: readonly string[] | null = null): Promise<void> {
  const { count } = await prisma.discordBotTask.updateMany({
    where: { id, doneAt: null },
    data: error === null ? { doneAt: now, error: null } : { error: error.slice(0, 500) },
  });
  if (count === 0 || error !== null || !roles?.length) return;
  const task = await prisma.discordBotTask.findUnique({ where: { id }, select: { kind: true, discordId: true, payload: true } });
  if (task?.kind !== "SYNC_ROLES" || !isFirstLink(task.payload)) return;
  const user = await prisma.user.findUnique({ where: { discordId: task.discordId }, select: { id: true, discordVerifiedAt: true, discordChosenRoles: true } });
  if (!user?.discordVerifiedAt) return;
  const chosen = cleanRoleChoice([...user.discordChosenRoles, ...codesForRoleNames(roles)]);
  await prisma.user.update({ where: { id: user.id }, data: { discordChosenRoles: { set: chosen } } });
}

/**
 * Wacht even tot de bot klaar is met dit account, zodat de pagina na het koppelen
 * meteen toont welke rollen iemand al had. `false` als het te lang duurt.
 */
export async function waitForBot(discordId: string, tries = 10, pauseMs = 1000): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if ((await prisma.discordBotTask.count({ where: { discordId, doneAt: null } })) === 0) return true;
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
  return false;
}
