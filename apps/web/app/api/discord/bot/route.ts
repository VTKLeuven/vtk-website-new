import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { recordBan } from "@/lib/discord/bans";
import { restoreRolesAfterJoin } from "@/lib/discord/link";
import { finishBotTask, leaseBotTasks } from "@/lib/discord/botQueue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Hier praat de VTK bot met de site (`Authorization: Bearer
 * $DISCORD_BOT_SYNC_SECRET`; geen secret = uit). De bot belt, de site niet.
 *
 * `ban` antwoordt pas `saved: true` wanneer de ban bewaard is: enkel dan mag de
 * bot ze op Discord opheffen. Zie docs/discord-toegang.md.
 */
const snowflake = z.string().regex(/^\d{15,22}$/);
const message = z.discriminatedUnion("type", [
  z.object({ type: z.literal("poll") }),
  z.object({ type: z.literal("result"), taskId: z.string().min(1).max(64), error: z.string().max(2000).nullable() }),
  z.object({ type: z.literal("join"), discordId: snowflake }),
  z.object({
    type: z.literal("ban"),
    discordId: snowflake,
    username: z.string().max(100).nullable(),
    reason: z.string().max(1000).nullable(),
    moderator: z.string().max(100).nullable(),
  }),
]);

function authorized(request: Request): boolean {
  const secret = process.env.DISCORD_BOT_SYNC_SECRET?.trim();
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function POST(request: Request) {
  if (!authorized(request)) return Response.json({ error: "UNAUTHORIZED" }, { status: 401 });
  const parsed = message.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "INVALID" }, { status: 400 });

  const now = new Date();
  const body = parsed.data;
  switch (body.type) {
    case "poll":
      return Response.json({ tasks: await leaseBotTasks(now) });
    case "result":
      await finishBotTask(body.taskId, body.error, now);
      return Response.json({ ok: true });
    case "join":
      return Response.json({ restored: await restoreRolesAfterJoin(body.discordId, now) });
    case "ban": {
      const ban = await recordBan({
        discordId: body.discordId,
        discordUsername: body.username,
        reason: body.reason?.trim() || "Geen reden opgegeven op Discord",
        source: "DISCORD",
        moderatorName: body.moderator,
        now,
      });
      return Response.json({ saved: true, banId: ban.id });
    }
  }
}
