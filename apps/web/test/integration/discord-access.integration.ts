import { randomInt, randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@vtk/db";
import { activeBans, recordBan } from "@/lib/discord/bans";
import { cancelKick, enqueueKick, finishBotTask, leaseBotTasks, waitForBot } from "@/lib/discord/botQueue";
import { saveCourseChannels } from "@/lib/discord/courseChannels";
import { linkVerifiedDiscord, restoreRolesAfterJoin } from "@/lib/discord/link";
import { unlinkDiscord } from "@/lib/discord/moderation";
import { VERIFIED_ROLE_NAME } from "@/lib/discord/roleCatalog";
import { eraseUserData } from "@/lib/privacy/account";
import { purgeDiscordRecords } from "@/lib/privacy/retention";

const users: string[] = [];
const discordIds: string[] = [];
const snowflake = () => {
  const id = `9${randomInt(1e8, 9e8)}${randomInt(1e8, 9e8)}`;
  discordIds.push(id);
  return id;
};
const newRNumber = () => `r${randomInt(1_000_000, 9_999_999)}`;

async function student(rNumber = newRNumber(), over: { kulStudent?: boolean; loginAt?: Date } = {}) {
  const id = randomUUID();
  users.push(id);
  await prisma.user.create({
    data: {
      id,
      name: "Student",
      email: `${id}@example.test`,
      rNumber,
      kulStudent: over.kulStudent ?? true,
      studyYears: ["MASTER_1"],
      studyProgrammes: ["COMPUTER_SCIENCE"],
      accounts: { create: { id: randomUUID(), providerId: "kuleuven", accountId: `${rNumber}@kuleuven.be`, updatedAt: over.loginAt ?? new Date() } },
    },
  });
  return { id, rNumber };
}
const tasksFor = (discordId: string) => prisma.discordBotTask.findMany({ where: { discordId }, orderBy: { createdAt: "asc" } });
const link = (userId: string, discordId: string) => linkVerifiedDiscord(userId, { discordId, username: "naam" }, new Date());

describe("toegang tot de studentendiscord", () => {
  beforeEach(async () => {
    await prisma.discordBotTask.deleteMany({ where: { discordId: { in: discordIds } } });
  });
  afterAll(async () => {
    await prisma.discordBan.deleteMany({ where: { discordId: { in: discordIds } } });
    await prisma.discordBotTask.deleteMany({ where: { discordId: { in: discordIds } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("koppelt een student en zet de voorgestelde rollen klaar", async () => {
    const { id } = await student();
    const discordId = snowflake();
    expect(await link(id, discordId)).toEqual({ ok: true });
    const [task] = await tasksFor(discordId);
    // De eerste keer neemt de bot niets af wat iemand al op Discord had.
    expect(task.payload).toEqual({ add: [VERIFIED_ROLE_NAME, "Master", "CW"], remove: [], channels: [] });
    expect(await restoreRolesAfterJoin(discordId, new Date())).toBe(true);
  });

  it("weigert een oude login, een niet-student en een bezet Discord-account", async () => {
    const old = await student(undefined, { loginAt: new Date(Date.now() - 3_600_000) });
    expect(await link(old.id, snowflake())).toEqual({ ok: false, reason: "LOGIN_TOO_OLD" });
    const other = await student(undefined, { kulStudent: false });
    expect(await link(other.id, snowflake())).toEqual({ ok: false, reason: "NOT_STUDENT" });
    const [a, b] = [await student(), await student()];
    const shared = snowflake();
    await link(a.id, shared);
    expect(await link(b.id, shared)).toEqual({ ok: false, reason: "DISCORD_TAKEN" });
  });

  it("houdt een gebande student buiten, ook met een nieuw Discord-account", async () => {
    const { id } = await student();
    const discordId = snowflake();
    await link(id, discordId);
    const input = { discordId, reason: "spam", source: "DISCORD" as const, now: new Date() };
    const first = await recordBan(input);
    expect(first.created).toBe(true);
    expect(await recordBan(input)).toEqual({ id: first.id, created: false });
    expect(await restoreRolesAfterJoin(discordId, new Date())).toBe(false);
    // Losgekoppeld, dus de POC-worker kan dit lid geen rol meer geven.
    expect(await prisma.user.findUniqueOrThrow({ where: { id }, select: { discordId: true } })).toEqual({ discordId: null });
    expect(await link(id, snowflake())).toEqual({ ok: false, reason: "BANNED" });
  });

  it("schuift een ban zonder VTK-account door naar wie dat Discord-account koppelt", async () => {
    const { id } = await student();
    const banned = snowflake();
    await recordBan({ discordId: banned, reason: "spam", source: "DISCORD", now: new Date() });
    expect(await link(id, banned)).toEqual({ ok: false, reason: "BANNED" });
    expect(await link(id, snowflake())).toEqual({ ok: false, reason: "BANNED" });
  });

  it("onthoudt de ban nadat het VTK-account gewist en opnieuw gemaakt is", async () => {
    const { id, rNumber } = await student();
    const discordId = snowflake();
    await link(id, discordId);
    const { id: banId } = await recordBan({ discordId, reason: "spam", source: "ADMIN", now: new Date() });
    await eraseUserData(id);
    const ban = await prisma.discordBan.findUniqueOrThrow({ where: { id: banId } });
    expect(ban.userId).toBeNull();
    expect(JSON.stringify(ban)).not.toContain(rNumber);
    const again = await student(rNumber);
    expect(await link(again.id, snowflake())).toEqual({ ok: false, reason: "BANNED" });
  });

  it("raakt geen andere bans bij een onbekende persoon", async () => {
    await recordBan({ discordId: snowflake(), reason: "spam", source: "DISCORD", now: new Date() });
    expect(await activeBans({ userId: null, discordId: null, rNumber: null }, new Date())).toEqual([]);
  });

  it("geeft een taak één keer uit en opnieuw na de lease", async () => {
    const discordId = snowflake();
    const { id } = await prisma.discordBotTask.create({ data: { kind: "KICK", discordId } });
    const now = new Date();
    const has = async (at: Date) => (await leaseBotTasks(at)).some((task) => task.id === id);
    expect(await has(now)).toBe(true);
    expect(await has(now)).toBe(false);
    const later = new Date(now.getTime() + 61_000);
    expect(await has(later)).toBe(true);
    await finishBotTask(id, null, later);
    expect(await has(new Date(later.getTime() + 61_000))).toBe(false);
  });

  it("wist een ban een jaar na het einde en laat een lopende ban staan", async () => {
    const now = new Date();
    const days = (n: number) => new Date(now.getTime() - n * 86_400_000);
    const make = (data: { endsAt?: Date; liftedAt?: Date }) =>
      prisma.discordBan.create({ data: { discordId: snowflake(), reason: "x", source: "ADMIN", createdAt: days(900), ...data } });
    const gone = [await make({ endsAt: days(366) }), await make({ liftedAt: days(366) })];
    const kept = [await make({}), await make({ endsAt: days(300) })];
    await purgeDiscordRecords(now);
    const left = await prisma.discordBan.findMany({ where: { id: { in: [...gone, ...kept].map((b) => b.id) } }, select: { id: true } });
    expect(left.map((b) => b.id).sort()).toEqual(kept.map((b) => b.id).sort());
  });

  it("geeft gekozen vakken mee, zonder verdwenen kanalen, en neemt ze af bij loskoppelen", async () => {
    const { id } = await student();
    const [discordId, course, gone] = [snowflake(), snowflake(), snowflake()];
    await saveCourseChannels([{ id: course, name: "analyse", category: "POC", used: 3 }]);
    await prisma.user.update({ where: { id }, data: { discordChosenChannels: [course, gone] } });
    await link(id, discordId);
    await unlinkDiscord({ id });
    const payloads = (await tasksFor(discordId)).map((task) => (task.payload as { channels: string[] }).channels);
    expect(payloads).toEqual([[course], []]);
  });

  it("neemt bij de eerste koppeling over wat iemand al op Discord had, en neemt tot dan niets af", async () => {
    const { id } = await student();
    const discordId = snowflake();
    await link(id, discordId);
    const [first] = await tasksFor(discordId);
    // Meteen opnieuw rollen vragen, voor de bot antwoordde: ook dat mag niets afnemen.
    await restoreRolesAfterJoin(discordId, new Date());
    const [old, second] = await tasksFor(discordId);
    expect(old.doneAt).not.toBeNull();
    expect(second.payload).toMatchObject({ remove: [] });
    await finishBotTask(first.id, null, new Date(), ["ELT"]); // vervallen, telt niet meer
    await finishBotTask(second.id, null, new Date(), ["3de bachelor", "Alle vakken", "Technician", "Roze"]);
    const user = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect([...user.discordChosenRoles].sort()).toEqual(["ALLES", "BA3", "CW", "MASTER", "ROZE"]);
    // Daarna telt enkel nog de site.
    await restoreRolesAfterJoin(discordId, new Date());
    const third = (await tasksFor(discordId)).at(-1)!;
    expect((third.payload as { remove: string[] }).remove).toContain("ELT");
    await finishBotTask(third.id, null, new Date(), ["ELT"]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).discordChosenRoles).not.toContain("ELT");
  });

  it("geeft na loskoppelen of een ban nooit een oude taak opnieuw uit", async () => {
    const { id } = await student();
    const discordId = snowflake();
    await link(id, discordId);
    expect(await waitForBot(discordId, 2, 1)).toBe(false);
    const now = new Date();
    const [task] = (await leaseBotTasks(now)).filter((t) => t.discordId === discordId);
    await finishBotTask(task.id, "vol", now);
    await unlinkDiscord({ id });
    const later = (await leaseBotTasks(new Date(now.getTime() + 61_000))).filter((t) => t.discordId === discordId);
    expect(later.map((t) => (t.payload as { add: string[] }).add)).toEqual([[]]);

    await enqueueKick(discordId, null);
    expect((await tasksFor(discordId)).filter((t) => !t.doneAt).map((t) => t.kind)).toEqual(["KICK"]);
    await cancelKick(discordId);
    expect(await waitForBot(discordId, 2, 1)).toBe(true);
    expect((await tasksFor(discordId)).filter((t) => !t.doneAt)).toEqual([]);
  });
});
