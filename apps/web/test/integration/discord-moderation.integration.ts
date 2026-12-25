import { randomInt, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@vtk/db";
import { POST } from "@/app/api/discord/bot/route";
import { recordBan } from "@/lib/discord/bans";
import { linkVerifiedDiscord } from "@/lib/discord/link";

const SECRET = "test-secret-test-secret-test-secret";
const users: string[] = [];
const discordIds: string[] = [];
const snowflake = () => {
  const id = `8${randomInt(1e8, 9e8)}${randomInt(1e8, 9e8)}`;
  discordIds.push(id);
  return id;
};
const moderator = { id: "123456789012345678", name: "mod" };

async function call(type: string, fields: object = {}) {
  const response = await POST(
    new Request("https://localhost/api/discord/bot", {
      method: "POST",
      headers: { authorization: `Bearer ${SECRET}`, "content-type": "application/json" },
      body: JSON.stringify({ type, moderator, ...fields }),
    }),
  );
  expect(response.status).toBe(200);
  return response.json();
}

async function member(kulStudent = true) {
  const id = randomUUID();
  const rNumber = `r${randomInt(1_000_000, 9_999_999)}`;
  const name = `Geheim ${id.slice(0, 8)}`;
  users.push(id);
  await prisma.user.create({
    data: {
      id, name, email: `${id}@example.test`, rNumber, kulStudent,
      accounts: kulStudent ? { create: { id: randomUUID(), providerId: "kuleuven", accountId: `${rNumber}@kuleuven.be`, updatedAt: new Date() } } : undefined,
    },
  });
  return { id, rNumber, name };
}
const link = (userId: string, discordId: string) => linkVerifiedDiscord(userId, { discordId, username: "naam" }, new Date());
const tasks = (discordId: string) => prisma.discordBotTask.findMany({ where: { discordId }, orderBy: { createdAt: "asc" } });

describe("beheer vanuit Discord", () => {
  beforeAll(() => {
    process.env.DISCORD_BOT_SYNC_SECRET = SECRET;
  });
  afterAll(async () => {
    await prisma.discordBan.deleteMany({ where: { OR: [{ discordId: { in: discordIds } }, { userId: { in: users } }] } });
    await prisma.discordBotTask.deleteMany({ where: { discordId: { in: discordIds } } });
    await prisma.discordApproval.deleteMany({ where: { discordId: { in: discordIds } } });
    await prisma.adminAuditLog.deleteMany({ where: { summary: { contains: moderator.id } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("zegt in geen enkel antwoord wie er achter een account zit", async () => {
    const [linked, siteBan, noDiscord] = [await member(), await member(), await member()];
    const [a, b] = [snowflake(), snowflake()];
    await link(linked.id, a);
    await link(siteBan.id, b);
    const byAdmin = { source: "ADMIN" as const, createdById: linked.id, now: new Date() };
    await recordBan({ discordId: b, userId: siteBan.id, reason: `${siteBan.name} deed iets`, ...byAdmin });
    await recordBan({ discordId: null, userId: noDiscord.id, reason: `${noDiscord.name} ook`, ...byAdmin });

    const answers = JSON.stringify([
      await call("mod.status", { discordId: a }),
      await call("mod.status", { discordId: b }),
      await call("mod.bans", { page: 1 }),
      await call("mod.roles", { discordId: a }),
      await call("mod.overview"),
      await call("mod.ban", { discordId: a, username: "naam", reason: "spam", days: null }),
      await call("mod.bans", { page: 1 }),
      await call("mod.unban", { discordId: a, code: null }),
      await call("mod.approve", { discordId: a }),
      await call("mod.unlink", { discordId: a }),
    ]);
    for (const person of [linked, siteBan, noDiscord]) {
      for (const secret of [person.id, person.name, person.rNumber, "example.test"]) expect(answers).not.toContain(secret);
    }
    expect(answers).toContain(b);
  });

  it("bant de persoon, haalt het lid van de server en heft weer op", async () => {
    const { id } = await member();
    const discordId = snowflake();
    await link(id, discordId);
    const ban = { discordId, username: "naam", reason: "spam", days: 7 };
    expect(await call("mod.ban", ban)).toEqual({ created: true });
    expect(await call("mod.ban", ban)).toEqual({ created: false });
    const kicks = (await tasks(discordId)).filter((task) => task.kind === "KICK");
    expect(kicks).toHaveLength(1);
    const days = ((kicks[0].payload as { until: number }).until * 1000 - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(7);
    expect(await link(id, snowflake())).toEqual({ ok: false, reason: "BANNED" });
    expect(await call("mod.unban", { discordId, code: null })).toEqual({ lifted: 1 });
    expect(await link(id, discordId)).toEqual({ ok: true });
  });

  it("heft een ban zonder Discord-account op met de code", async () => {
    const { id } = await member();
    const { id: banId } = await recordBan({ discordId: null, userId: id, reason: "x", source: "ADMIN", now: new Date() });
    expect(await call("mod.unban", { discordId: null, code: "" })).toEqual({ lifted: 0 });
    expect(await call("mod.unban", { discordId: null, code: banId.slice(-6) })).toEqual({ lifted: 1 });
  });

  it("laat enkel het toegelaten Discord-account binnen, tot het losgekoppeld wordt", async () => {
    const { id } = await member(false);
    const [allowed, other] = [snowflake(), snowflake()];
    await call("mod.approve", { discordId: allowed });
    expect((await link(id, other)).ok).toBe(false);
    expect(await link(id, allowed)).toEqual({ ok: true });
    expect(await call("mod.unlink", { discordId: allowed })).toEqual({ unlinked: true, approvalRemoved: true });
    expect((await tasks(allowed)).at(-1)?.payload).toMatchObject({ add: [] });
    expect((await link(id, allowed)).ok).toBe(false);
  });
});
