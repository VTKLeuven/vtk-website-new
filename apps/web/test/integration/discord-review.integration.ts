import { randomInt, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@vtk/db";

const session = vi.hoisted(() => ({ userId: "" }));
const removed = vi.hoisted(() => [] as { discordId: string; roleIds: readonly string[] }[]);
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: (work: () => unknown) => work() }));
vi.mock("@/lib/audit", () => ({ logAudit: async () => {}, logSystemAudit: async () => {} }));
vi.mock("@/lib/session", () => ({
  requireSession: async () => ({ user: { id: session.userId } }),
  requirePermission: async () => ({ user: { id: session.userId } }),
}));
vi.mock("@/lib/discord/pocAccess", () => ({
  removeDiscordRoles: async (discordId: string, roleIds: readonly string[]) => void removed.push({ discordId, roleIds }),
  syncDiscordRolesForUser: async () => {},
}));

import { banFromDiscordAction } from "@/app/actions/discord-admin";
import { linkDiscordAccountAction } from "@/app/actions/discord-link";
import { recordBan } from "@/lib/discord/bans";
import { enqueueKick } from "@/lib/discord/botQueue";
import { linkVerifiedDiscord } from "@/lib/discord/link";
import { createDiscordLinkToken } from "@/lib/discord/linkToken";
import { eraseUserData } from "@/lib/privacy/account";
import { SAVE_IDLE } from "@/lib/saveState";

const users: string[] = [];
const discordIds: string[] = [];
const snowflake = () => {
  const id = `7${randomInt(1e8, 9e8)}${randomInt(1e8, 9e8)}`;
  discordIds.push(id);
  return id;
};

async function student() {
  const id = randomUUID();
  const rNumber = `r${randomInt(1_000_000, 9_999_999)}`;
  users.push(id);
  await prisma.user.create({
    data: {
      id, name: "Student", email: `${id}@example.test`, rNumber, kulStudent: true,
      accounts: { create: { id: randomUUID(), providerId: "kuleuven", accountId: `${rNumber}@kuleuven.be` } },
    },
  });
  return { id, rNumber };
}
const verify = (userId: string, discordId: string) => linkVerifiedDiscord(userId, { discordId, username: "naam" }, new Date());
const openTasks = (discordId: string) => prisma.discordBotTask.findMany({ where: { discordId, doneAt: null } });
/** De koppellink van de peilingen, zoals het lid hem opent. */
function pollLink(userId: string, discordId: string) {
  session.userId = userId;
  const form = new FormData();
  form.set("token", createDiscordLinkToken(discordId, "naam"));
  return linkDiscordAccountAction(SAVE_IDLE, form);
}

describe("andere wegen naar en van de studentendiscord", () => {
  afterAll(async () => {
    await prisma.discordBan.deleteMany({ where: { OR: [{ discordId: { in: discordIds } }, { userId: { in: users } }] } });
    await prisma.discordBotTask.deleteMany({ where: { discordId: { in: discordIds } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("neemt de verificatie niet mee naar een ander account via de link van de peilingen", async () => {
    const { id } = await student();
    const [own, other] = [snowflake(), snowflake()];
    expect(await verify(id, own)).toEqual({ ok: true });
    expect((await pollLink(id, own)).status).toBe("success");
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).discordVerifiedAt).not.toBeNull();

    expect((await pollLink(id, other)).status).toBe("success");
    expect(await prisma.user.findUniqueOrThrow({ where: { id }, select: { discordId: true, discordVerifiedAt: true } })).toEqual({
      discordId: other,
      discordVerifiedAt: null,
    });
    expect((await openTasks(own)).map((task) => (task.payload as { add: string[] }).add)).toEqual([[]]);
  });

  it("weigert een geband lid ook via de link van de peilingen", async () => {
    const { id } = await student();
    await recordBan({ discordId: null, userId: id, reason: "spam", source: "ADMIN", now: new Date() });
    expect(await pollLink(id, snowflake())).toMatchObject({ status: "error", code: "BANNED" });
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).discordId).toBeNull();
  });

  it("neemt de POC-rollen van het vorige account af", async () => {
    const { id } = await student();
    const [first, second] = [snowflake(), snowflake()];
    await verify(id, first);
    await prisma.user.update({ where: { id }, data: { discordRoleIds: ["poc-cw"] } });
    await verify(id, second);
    expect(removed).toContainEqual({ discordId: first, roleIds: ["poc-cw"] });
  });

  it("laat bij een ban op Discord zelf geen rollentaak openstaan", async () => {
    const { id } = await student();
    const discordId = snowflake();
    await verify(id, discordId);
    expect(await openTasks(discordId)).toHaveLength(1);
    await recordBan({ discordId, reason: "spam", source: "DISCORD", now: new Date() });
    expect(await openTasks(discordId)).toEqual([]);
  });

  it("voert een kick van een afgelopen ban niet meer uit na het koppelen", async () => {
    const { id } = await student();
    const discordId = snowflake();
    await enqueueKick(discordId, new Date(Date.now() - 1000));
    await verify(id, discordId);
    expect((await openTasks(discordId)).map((task) => task.kind)).toEqual(["SYNC_ROLES"]);
  });

  it("neemt de toegang af wanneer het VTK-account gewist wordt", async () => {
    const { id } = await student();
    const discordId = snowflake();
    await verify(id, discordId);
    await eraseUserData(id);
    expect((await openTasks(discordId)).map((task) => task.payload)).toMatchObject([{ add: [] }]);
  });

  it("laat een ban lopen tot en met de gekozen dag in Brussel", async () => {
    const [admin, target] = [await student(), await student()];
    session.userId = admin.id;
    const form = new FormData();
    form.set("who", target.rNumber);
    form.set("reason", "spam");
    form.set("endsAt", "2099-03-01");
    expect((await banFromDiscordAction(SAVE_IDLE, form)).status).toBe("success");
    const ban = await prisma.discordBan.findFirstOrThrow({ where: { userId: target.id } });
    expect(ban.endsAt?.toISOString()).toBe("2099-03-01T22:59:59.000Z");
  });
});
