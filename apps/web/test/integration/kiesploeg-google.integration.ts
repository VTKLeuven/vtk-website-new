import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@vtk/db";
import { SAVE_IDLE } from "@/lib/saveState";

vi.mock("@/lib/session", () => ({
  requireSession: vi.fn(async () => ({ user: { id: "test", isSuperAdmin: true }, permissions: [] })),
  requirePermission: vi.fn(async () => ({ user: { id: "test", isSuperAdmin: true }, permissions: [] })),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
// `after()` buiten een request gooit; hier draaien we het mee en wachten erop.
const later = vi.hoisted(() => ({ jobs: [] as Promise<unknown>[] }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (fn: () => unknown) => {
    later.jobs.push(Promise.resolve().then(fn));
  },
}));

/**
 * De kiesploeg zonder Gmail, van een geplakte lijst tot 15 juli, tegen een
 * echte database en de nagebootste Workspace (`lib/google/fake.ts`) in een
 * tijdelijk bestand.
 *
 * De ploeg treedt aan in 2090, zodat de rondes van de accountstaat (die over
 * elk gekoppeld account gaan) niets doen met de accounts van een andere ploeg in
 * dezelfde database: die hebben in 2089 en 2090 geen post en geen postverdeling,
 * en blijven dus staan.
 */
describe("kiesploeg zonder Gmail", () => {
  const tag = randomUUID().replace(/-/g, "").slice(0, 8);
  const code = `t${tag}`;
  const ou = `/Kiesploeg ${tag}`;
  const year = 2090;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiesploeg-google-"));
  const ids: Record<string, string> = {};
  let kiesploegId = "";
  let groupId = "";

  const rNumber = (n: number) => `r9${tag.replace(/[a-f]/g, "1").slice(0, 4)}${String(n).padStart(2, "0")}`;

  async function flush() {
    while (later.jobs.length) await later.jobs.shift();
  }
  function store() {
    return JSON.parse(fs.readFileSync(path.join(dir, "store.json"), "utf8")) as {
      users: { primaryEmail: string; orgUnitPath: string; suspended: boolean }[];
      groups: { email: string; members: { email: string }[] }[];
    };
  }

  beforeAll(async () => {
    process.env.GOOGLE_FAKE = "1";
    process.env.GOOGLE_FAKE_FILE = path.join(dir, "store.json");
    const { emptyFakeStore, fakeUser } = await import("@/lib/google/fake");
    const initial = emptyFakeStore();
    initial.users.push(fakeUser({ email: `praes${tag}@vtk.be`, givenName: "Praes", familyName: tag, orgUnitPath: "/Praesidium" }));
    initial.gmailOffOrgUnits = [ou];
    fs.writeFileSync(process.env.GOOGLE_FAKE_FILE, JSON.stringify(initial));

    const group = await prisma.group.create({
      data: { code: `KP${tag}`, slug: `kp-${tag}`, nameNl: `Post ${tag}`, nameEn: `Post ${tag}`, active: false },
    });
    groupId = group.id;

    const make = async (key: string, first: string, last: string, n: number, extra: object = {}) => {
      const user = await prisma.user.create({
        data: {
          name: `${first} ${last}`,
          firstName: first,
          lastName: last,
          email: `${key}-${tag}@student.kuleuven.be`,
          rNumber: rNumber(n),
          ...extra,
        },
      });
      ids[key] = user.id;
    };
    await make("praes", "Praes", tag, 1, {
      googleEmail: `praes${tag}@vtk.be`,
      googleUserId: `fake-praes${tag}vtkbe`,
      googleAccountState: "FULL",
    });
    await make("nieuw", "Nieuw", `Lid${tag}`, 2);
    await make("zonder", "Zonder", `Post${tag}`, 3);
    await make("dubbel1", "Dubbel", `Naam${tag}`, 4);
    await make("dubbel2", "Dubbel", `Naam${tag}`, 5);
    // Het praesidiumlid heeft een post vóór en na de overgang.
    for (const y of [year - 1, year]) {
      await prisma.groupMembership.create({ data: { groupId, userId: ids.praes, year: y } });
    }

    const kiesploeg = await prisma.kiesploeg.create({
      data: {
        code,
        workingYear: year,
        formalName: `Kiesploeg ${tag}`,
        orgUnitPath: ou,
        posts: { create: [{ code: "g5", name: "G5", isG5: true }] },
      },
    });
    kiesploegId = kiesploeg.id;
  });

  afterAll(async () => {
    await prisma.mailGroup.deleteMany({ where: { email: { startsWith: code } } });
    await prisma.mailGroupCategory.deleteMany({ where: { name: tag } });
    // De hoofdcategorie enkel wanneer ze leeg is: elders kan ze in gebruik zijn.
    await prisma.mailGroupCategory.deleteMany({
      where: { name: "Kiesploegen", parentId: null, children: { none: {} }, mailGroups: { none: {} } },
    });
    await prisma.kiesploeg.deleteMany({ where: { id: kiesploegId } });
    await prisma.groupMembership.deleteMany({ where: { groupId } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
    await prisma.group.deleteMany({ where: { id: groupId } });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("leest een geplakte lijst: r-nummer, adres, naam, twijfelgeval en onbekende", async () => {
    const { resolveMemberLines } = await import("@/lib/google/kiesploegMembers");
    const entries = await resolveMemberLines({
      kiesploegId,
      domain: "vtk.be",
      text: [
        `${rNumber(1)}`,
        `nieuw-${tag}@student.kuleuven.be\tnieuw@gmail.test`,
        `Zonder Post${tag}`,
        `Dubbel Naam${tag}\tdubbel@gmail.test`,
        `Niemand ${tag}\tniemand@gmail.test`,
      ].join("\n"),
    });
    expect(entries.map((e) => [e.status, e.user?.id ?? null, e.forwardTo])).toEqual([
      ["matched", ids.praes, null],
      ["matched", ids.nieuw, "nieuw@gmail.test"],
      ["matched", ids.zonder, null],
      ["ambiguous", null, "dubbel@gmail.test"],
      ["notFound", null, "niemand@gmail.test"],
    ]);
    expect(entries[3].options.map((o) => o.id).sort()).toEqual([ids.dubbel1, ids.dubbel2].sort());
  });

  it("voegt in één keer toe, met post en privéadres, en weigert een adres op het eigen domein", async () => {
    const { addKiesploegMembersAction } = await import("@/app/[locale]/admin/(posten)/kiesploeg/actions");
    const g5 = await prisma.kiesploegPost.findFirstOrThrow({ where: { kiesploegId, code: "g5" } });

    const bad = new FormData();
    bad.set("kiesploegId", kiesploegId);
    bad.append("userId", ids.nieuw);
    bad.set(`forwardTo:${ids.nieuw}`, `nieuw.lid${tag}@vtk.be`);
    expect(await addKiesploegMembersAction(SAVE_IDLE, bad)).toMatchObject({ status: "error", code: "FORWARD_OWN_DOMAIN" });

    const form = new FormData();
    form.set("kiesploegId", kiesploegId);
    for (const key of ["praes", "nieuw", "zonder"]) form.append("userId", ids[key]);
    form.set(`postId:${ids.praes}`, g5.id);
    form.set(`forwardTo:${ids.nieuw}`, "Nieuw@Gmail.test");
    expect(await addKiesploegMembersAction(SAVE_IDLE, form)).toMatchObject({ status: "success" });
    await flush();

    const members = await prisma.kiesploegMember.findMany({ where: { kiesploegId }, select: { userId: true, postId: true, forwardTo: true } });
    expect(members).toHaveLength(3);
    expect(members.find((m) => m.userId === ids.praes)?.postId).toBe(g5.id);
    expect(members.find((m) => m.userId === ids.nieuw)?.forwardTo).toBe("nieuw@gmail.test");
  });

  it("maakt de lijst van de ploeg en die van de posten, in Kiesploegen › naam", async () => {
    const { createKiesploegListsAction } = await import("@/app/[locale]/admin/(posten)/kiesploeg/actions");
    const form = new FormData();
    form.set("kiesploegId", kiesploegId);
    expect(await createKiesploegListsAction(SAVE_IDLE, form)).toMatchObject({ status: "success" });
    // Twee keer: niets dubbel.
    expect(await createKiesploegListsAction(SAVE_IDLE, form)).toMatchObject({ status: "success" });
    await flush();

    const lists = await prisma.mailGroup.findMany({
      where: { email: { startsWith: code } },
      select: { email: true, category: { select: { name: true, parent: { select: { name: true } } } } },
      orderBy: { email: "asc" },
    });
    expect(lists.map((l) => l.email)).toEqual([`${code}.g5@vtk.be`, `${code}@vtk.be`]);
    for (const list of lists) expect(list.category).toEqual({ name: tag, parent: { name: "Kiesploegen" } });
  });

  it("maakt enkel accounts voor wie er geen heeft, in de OU zonder Gmail, zonder alias", async () => {
    const { createGoogleAccountsAction } = await import("@/app/[locale]/admin/groepsadressen/accounts/actions");
    const form = new FormData();
    form.set("bron", `kiesploeg:${kiesploegId}`);
    for (const key of ["praes", "nieuw", "zonder"]) form.append("userId", ids[key]);
    const result = await createGoogleAccountsAction({ status: "idle" }, form);
    expect(result.status).toBe("done");
    if (result.status !== "done") return;
    // Het eerste wachtwoord is het r-nummer, in kleine letters.
    expect(result.created.map((c) => [c.email, c.password, c.passwordIsRNumber, c.error])).toEqual([
      [`nieuw.lid${tag}@vtk.be`, rNumber(2), true, null],
      [`zonder.post${tag}@vtk.be`, rNumber(3), true, null],
    ]);
    await flush();

    const google = store();
    const created = google.users.filter((u) => u.primaryEmail.endsWith(`${tag}@vtk.be`) && !u.primaryEmail.startsWith("praes"));
    expect(created.map((u) => u.orgUnitPath)).toEqual([ou, ou]);
    expect(google.users.some((u) => "aliases" in u && (u as { aliases: string[] }).aliases.length > 0)).toBe(false);

    const states = await prisma.user.findMany({
      where: { id: { in: [ids.praes, ids.nieuw, ids.zonder] } },
      select: { id: true, googleAccountState: true },
    });
    expect(Object.fromEntries(states.map((s) => [s.id, s.googleAccountState]))).toEqual({
      [ids.praes]: "FULL",
      [ids.nieuw]: "NO_GMAIL",
      [ids.zonder]: "NO_GMAIL",
    });

    // Het praesidiumlid en de nieuwe accounts staan met hun @vtk.be-adres in de lijst van de ploeg.
    const team = google.groups.find((g) => g.email === `${code}@vtk.be`);
    expect(team?.members.map((m) => m.email).sort()).toEqual(
      [`nieuw.lid${tag}@vtk.be`, `praes${tag}@vtk.be`, `zonder.post${tag}@vtk.be`].sort(),
    );
  });

  it("zet in de CSV enkel wie zonder Gmail is en een privéadres heeft", async () => {
    const { addressMapMembers } = await import("@/lib/google/kiesploegAddressMap");
    const { addressMapCsv } = await import("@/lib/google/kiesploeg");
    const rows = await addressMapMembers(kiesploegId);
    expect(rows).toHaveLength(2);
    expect(addressMapCsv(rows)).toBe(`nieuw.lid${tag}@vtk.be, nieuw@gmail.test\r\n`);
  });

  it("laat de sync niets aan Gmail doen voor de ploeg aantreedt", async () => {
    const { reconcileAccountStates } = await import("@/lib/google/sync");
    const { getGoogleConfig } = await import("@/lib/google/config");
    const cfg = await getGoogleConfig();
    const outcome = await reconcileAccountStates(cfg!, year - 1);
    expect(outcome.warnings.filter((w) => w.includes(tag))).toEqual([]);
    expect(store().users.find((u) => u.primaryEmail === `nieuw.lid${tag}@vtk.be`)?.orgUnitPath).toBe(ou);
  });

  it("op 15 juli: wie een post kreeg, wordt volwaardig en verlaat de OU; wie niet, wordt geschorst", async () => {
    await prisma.groupMembership.create({ data: { groupId, userId: ids.nieuw, year } });
    const { reconcileAccountStates } = await import("@/lib/google/sync");
    const { getGoogleConfig } = await import("@/lib/google/config");
    const cfg = await getGoogleConfig();
    await reconcileAccountStates(cfg!, year);

    const google = store();
    const nieuw = google.users.find((u) => u.primaryEmail === `nieuw.lid${tag}@vtk.be`);
    const zonder = google.users.find((u) => u.primaryEmail === `zonder.post${tag}@vtk.be`);
    expect(nieuw).toMatchObject({ orgUnitPath: "/", suspended: false });
    expect(zonder).toMatchObject({ orgUnitPath: ou, suspended: true });
    expect(google.users.find((u) => u.primaryEmail === `praes${tag}@vtk.be`)?.orgUnitPath).toBe("/Praesidium");

    const states = await prisma.user.findMany({
      where: { id: { in: [ids.nieuw, ids.zonder] } },
      select: { id: true, googleAccountState: true },
    });
    expect(Object.fromEntries(states.map((s) => [s.id, s.googleAccountState]))).toEqual({
      [ids.nieuw]: "FULL",
      [ids.zonder]: "SUSPENDED",
    });
  });
});
