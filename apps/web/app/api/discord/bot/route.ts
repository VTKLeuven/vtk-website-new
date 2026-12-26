import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { recordBan } from "@/lib/discord/bans";
import { restoreRolesAfterJoin } from "@/lib/discord/link";
import { courseChannelsSchema, saveCourseChannels } from "@/lib/discord/courseChannels";
import { finishBotTask, leaseBotTasks } from "@/lib/discord/botQueue";
import { modApprove, modBan, modBans, modOverview, modStatus, modSyncRoles, modUnban, modUnlink } from "@/lib/discord/moderation";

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
const moderator = { moderator: z.object({ id: snowflake, name: z.string().min(1).max(100) }) };
const message = z.discriminatedUnion("type", [
  z.object({ type: z.literal("poll") }),
  z.object({ type: z.literal("result"), taskId: z.string().min(1).max(64), error: z.string().max(2000).nullable(), roles: z.array(z.string().max(100)).max(250).nullish() }),
  z.object({ type: z.literal("join"), discordId: snowflake }),
  z.object({ type: z.literal("channels"), channels: courseChannelsSchema }),
  z.object({
    type: z.literal("ban"),
    discordId: snowflake,
    username: z.string().max(100).nullable(),
    reason: z.string().max(1000).nullable(),
    moderator: z.string().max(100).nullable(),
  }),
  z.object({
    type: z.literal("mod.ban"),
    ...moderator,
    discordId: snowflake,
    username: z.string().max(100).nullable(),
    reason: z.string().trim().min(1).max(500),
    days: z.number().int().min(1).max(3650).nullable(),
  }),
  z.object({ type: z.literal("mod.unban"), ...moderator, discordId: snowflake.nullable(), code: z.string().max(20).nullable() }),
  z.object({ type: z.literal("mod.bans"), ...moderator, page: z.number().int().min(1).max(1000) }),
  z.object({ type: z.literal("mod.status"), ...moderator, discordId: snowflake }),
  z.object({ type: z.literal("mod.approve"), ...moderator, discordId: snowflake }),
  z.object({ type: z.literal("mod.unlink"), ...moderator, discordId: snowflake }),
  z.object({ type: z.literal("mod.roles"), ...moderator, discordId: snowflake }),
  z.object({ type: z.literal("mod.overview"), ...moderator }),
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
      await finishBotTask(body.taskId, body.error, now, body.roles);
      return Response.json({ ok: true });
    case "join":
      return Response.json({ restored: await restoreRolesAfterJoin(body.discordId, now) });
    case "channels":
      await saveCourseChannels(body.channels);
      return Response.json({ ok: true });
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
    // De bot controleerde al of dit een moderator is; zie lib/discord/moderation.ts.
    case "mod.ban":
      return Response.json(await modBan(body.moderator, body, now));
    case "mod.unban":
      return Response.json(await modUnban(body.moderator, body, now));
    case "mod.bans":
      return Response.json(await modBans(body.page, now));
    case "mod.status":
      return Response.json(await modStatus(body.discordId, now));
    case "mod.approve":
      return Response.json(await modApprove(body.moderator, body.discordId, now));
    case "mod.unlink":
      return Response.json(await modUnlink(body.moderator, body.discordId));
    case "mod.roles":
      return Response.json(await modSyncRoles(body.discordId, now));
    case "mod.overview":
      return Response.json(await modOverview(now));
  }
}
