import "server-only";
import type { DiscordBotTaskKind, Prisma } from "@prisma/client";
import { prisma } from "@vtk/db";

/**
 * Werk voor de VTK bot. De bot haalt het zelf op, zodat zijn token (met
 * beheerdersrechten) nooit op de webserver staat. Een taak blijft open tot de
 * bot bevestigt; valt hij uit, dan komt ze na de lease terug.
 */
const LEASE_MS = 60_000;
const MAX_ATTEMPTS = 10;
const BATCH = 20;

export type RolesPayload = { add: string[]; remove: string[]; channels: string[] };

export function enqueueBotTask(
  task: { kind: DiscordBotTaskKind; discordId: string; payload?: RolesPayload },
  db: Prisma.TransactionClient = prisma,
) {
  return db.discordBotTask.create({
    data: { kind: task.kind, discordId: task.discordId, payload: task.payload },
    select: { id: true },
  });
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

export async function finishBotTask(id: string, error: string | null, now: Date): Promise<void> {
  await prisma.discordBotTask.updateMany({
    where: { id, doneAt: null },
    data: error === null ? { doneAt: now, error: null } : { error: error.slice(0, 500) },
  });
}
