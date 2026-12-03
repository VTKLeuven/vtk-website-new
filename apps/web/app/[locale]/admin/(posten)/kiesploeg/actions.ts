"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@vtk/db";
import { requirePermission } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { type SaveState, saveError, saveOk } from "@/lib/saveState";
import { getGoogleConfig } from "@/lib/google/config";
import { renderAddress } from "@/lib/google/addresses";
import { normaliseEmail } from "@/lib/google/members";
import { pushMailGroupsForKiesploeg } from "@/lib/google/sync";
import { applyAccountState } from "@/lib/google/accountState";
import { defaultOrgUnitPath, normaliseOrgUnitPath } from "@/lib/google/kiesploeg";
import { ensureKiesploegCategory } from "@/lib/google/kiesploegCategory";
import { type ResolvedEntry, resolveMemberLines } from "@/lib/google/kiesploegMembers";

/**
 * Server actions van de kiesploeg.
 *
 * De kiesploeg is een parallelle structuur naast het praesidium: eigen posten,
 * eigen adressen, en leden met een account zonder Gmail tot ze aantreden. Zie
 * docs/design-decisions.md, "De kiesploeg is een aparte structuur" en
 * "Kiesploegaccounts zonder Gmail".
 */

const ADMIN = "/admin/kiesploeg";
const ADDRESSES = "/admin/groepsadressen";

function fields(formData: FormData) {
  return Object.fromEntries(formData.entries()) as Record<string, string>;
}

const kiesploegSchema = z.object({
  id: z.string().optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(/^[a-z0-9]+$/, "enkel kleine letters en cijfers"),
  workingYear: z.coerce.number().int().min(2020).max(2100),
  formalName: z.string().trim().min(2).max(120),
  informalName: z.string().trim().max(120).optional(),
  accountTemplate: z.string().trim().min(3).max(120),
  listTemplate: z.string().trim().min(3).max(120),
  teamTemplate: z.string().trim().min(1).max(120),
  orgUnitPath: z.string().trim().max(200).optional(),
  active: z.string().optional(),
});

export async function saveKiesploegAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requirePermission("kiesploeg.manage");
  const parsed = kiesploegSchema.safeParse(fields(formData));
  if (!parsed.success) return saveError("INVALID_INPUT");
  const input = parsed.data;

  const clash = await prisma.kiesploeg.findUnique({
    where: { code: input.code },
    select: { id: true },
  });
  if (clash && clash.id !== input.id) return saveError("DUPLICATE_CODE");

  // Leeg mag (de oude werkwijze), maar wat ingevuld is, moet een pad zijn dat de
  // Directory API aanvaardt. "/" is de OU van de volwaardige accounts.
  // Een nieuwe ploeg zonder ingevulde OU krijgt /<formele naam>: de nieuwe
  // werkwijze is de standaard, de oude kies je enkel nog door het veld van een
  // bestaande ploeg leeg te maken.
  const rawOu = input.orgUnitPath || (input.id ? "" : defaultOrgUnitPath(input.formalName));
  const orgUnitPath = rawOu ? normaliseOrgUnitPath(rawOu) : null;
  if (rawOu && !orgUnitPath) return saveError("INVALID_ORG_UNIT");

  const data = {
    code: input.code,
    workingYear: input.workingYear,
    formalName: input.formalName,
    informalName: input.informalName || null,
    accountTemplate: input.accountTemplate,
    listTemplate: input.listTemplate,
    teamTemplate: input.teamTemplate,
    orgUnitPath,
    // Een afgehandelde ploeg zet je uit: haar lijsten blijven, maar de sync
    // rekent haar leden niet meer mee bij het bepalen van de accountstaat.
    // Een uitgevinkte checkbox stuurt niets mee, vandaar de vergelijking met "on".
    active: input.active === "on",
  };

  if (input.id) {
    await prisma.kiesploeg.update({ where: { id: input.id }, data });
  } else {
    await prisma.kiesploeg.create({ data });
  }
  await logAudit({
    action: input.id ? "update" : "create",
    entity: "kiesploeg",
    entityId: input.id ?? null,
    target: input.formalName,
    summary: `kiesploeg ${input.code} (${input.workingYear})`,
  });

  revalidatePath(ADMIN);
  return saveOk();
}

export async function deleteKiesploegAction(formData: FormData): Promise<void> {
  await requirePermission("kiesploeg.manage");
  const id = (formData.get("id") as string) ?? "";
  if (!id) return;
  const row = await prisma.kiesploeg.findUnique({
    where: { id },
    select: { formalName: true },
  });
  if (!row) return;

  // De kiesploeg en haar posten en leden verdwijnen; de accounts en de groepen
  // in Google blijven staan. Dat is bewust: die zijn van de mensen zelf.
  await prisma.kiesploeg.delete({ where: { id } });
  await logAudit({
    action: "delete",
    entity: "kiesploeg",
    entityId: id,
    target: row.formalName,
    summary: "kiesploeg verwijderd; accounts en groepen in Google blijven bestaan",
  });
  revalidatePath(ADMIN);
  revalidatePath(ADDRESSES);
}

const postSchema = z.object({
  kiesploegId: z.string().min(1),
  code: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .regex(/^[a-z0-9]+$/, "enkel kleine letters en cijfers"),
  name: z.string().trim().min(2).max(60),
  isG5: z.string().optional(),
});

export async function addKiesploegPostAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requirePermission("kiesploeg.manage");
  const parsed = postSchema.safeParse(fields(formData));
  if (!parsed.success) return saveError("INVALID_INPUT");
  const { kiesploegId, code, name } = parsed.data;
  const isG5 = parsed.data.isG5 === "on";

  const existing = await prisma.kiesploegPost.findUnique({
    where: { kiesploegId_code: { kiesploegId, code } },
    select: { id: true },
  });
  if (existing) return saveError("DUPLICATE_CODE");

  const count = await prisma.kiesploegPost.count({ where: { kiesploegId } });
  await prisma.kiesploegPost.create({
    data: { kiesploegId, code, name, isG5, order: count },
  });
  await logAudit({
    action: "create",
    entity: "kiesploeg",
    entityId: kiesploegId,
    target: name,
    summary: `kiesploegpost toegevoegd (${code})`,
  });

  revalidatePath(ADMIN);
  revalidatePath(ADDRESSES);
  return saveOk();
}

export async function removeKiesploegPostAction(formData: FormData): Promise<void> {
  await requirePermission("kiesploeg.manage");
  const id = (formData.get("id") as string) ?? "";
  if (!id) return;
  const row = await prisma.kiesploegPost.findUnique({
    where: { id },
    select: { name: true, kiesploegId: true },
  });
  if (!row) return;

  await prisma.kiesploegPost.delete({ where: { id } });
  await logAudit({
    action: "delete",
    entity: "kiesploeg",
    entityId: row.kiesploegId,
    target: row.name,
    summary: "kiesploegpost verwijderd",
  });
  revalidatePath(ADMIN);
  revalidatePath(ADDRESSES);
  after(() => pushMailGroupsForKiesploeg(row.kiesploegId));
}

/**
 * Leest een geplakte lijst en zegt per regel wie het werd. Bewaart niets: het
 * scherm toont het resultaat, de beheerder kiest de twijfelgevallen, en pas
 * {@link addKiesploegMembersAction} voegt toe.
 */
export async function resolveKiesploegMembersAction(input: {
  kiesploegId: string;
  text: string;
}): Promise<{ ok: true; entries: ResolvedEntry[] } | { ok: false; code: string }> {
  await requirePermission("kiesploeg.manage");
  if (!input.kiesploegId || typeof input.text !== "string") return { ok: false, code: "INVALID_INPUT" };
  if (input.text.length > 50_000) return { ok: false, code: "TOO_LONG" };
  const cfg = await getGoogleConfig();
  const entries = await resolveMemberLines({
    text: input.text,
    kiesploegId: input.kiesploegId,
    domain: cfg?.domain ?? "vtk.be",
  });
  return { ok: true, entries };
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Voegt in één keer toe wie in de lijst op het scherm staat: per lid een post
 * (mag leeg) en een privéadres (mag leeg). Een lid dat al in de ploeg zit,
 * krijgt enkel wat ingevuld is erbij; een lege post of een leeg adres wist
 * niets.
 *
 * Velden: `userId` per lid, en `postId:<userId>` en `forwardTo:<userId>`.
 */
export async function addKiesploegMembersAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requirePermission("kiesploeg.manage");
  const kiesploegId = String(formData.get("kiesploegId") ?? "");
  const userIds = [...new Set(formData.getAll("userId").map(String).filter(Boolean))];
  if (!kiesploegId || userIds.length === 0) return saveError("NOTHING_SELECTED");
  if (userIds.length > 300) return saveError("INVALID_INPUT");

  const kiesploeg = await prisma.kiesploeg.findUnique({
    where: { id: kiesploegId },
    select: { formalName: true, posts: { select: { id: true } } },
  });
  if (!kiesploeg) return saveError("INVALID_INPUT");
  const postIds = new Set(kiesploeg.posts.map((p) => p.id));
  const domain = `@${(await getGoogleConfig())?.domain ?? "vtk.be"}`;

  const rows: { userId: string; postId: string | null; forwardTo: string | null }[] = [];
  for (const userId of userIds) {
    const postId = String(formData.get(`postId:${userId}`) ?? "") || null;
    if (postId && !postIds.has(postId)) return saveError("INVALID_INPUT");
    const raw = String(formData.get(`forwardTo:${userId}`) ?? "").trim();
    const forwardTo = raw ? normaliseEmail(raw) : null;
    if (forwardTo && !EMAIL.test(forwardTo)) return saveError("INVALID_EMAIL");
    // Het privéadres is waar de mail van het @vtk.be-account naartoe gaat; een
    // adres op het eigen domein zou in een kring rondsturen.
    if (forwardTo?.endsWith(domain)) return saveError("FORWARD_OWN_DOMAIN");
    rows.push({ userId, postId, forwardTo });
  }

  const users = await prisma.user.findMany({
    where: { id: { in: userIds }, active: true, deletedAt: null },
    select: { id: true },
  });
  if (users.length !== userIds.length) return saveError("INVALID_INPUT");

  const existing = new Set(
    (
      await prisma.kiesploegMember.findMany({
        where: { kiesploegId, userId: { in: userIds } },
        select: { userId: true },
      })
    ).map((m) => m.userId),
  );

  await prisma.$transaction(
    rows.map((row) =>
      prisma.kiesploegMember.upsert({
        where: { kiesploegId_userId: { kiesploegId, userId: row.userId } },
        create: { kiesploegId, userId: row.userId, postId: row.postId, forwardTo: row.forwardTo },
        update: {
          ...(row.postId ? { postId: row.postId } : {}),
          ...(row.forwardTo ? { forwardTo: row.forwardTo } : {}),
        },
      }),
    ),
  );
  const added = rows.filter((r) => !existing.has(r.userId)).length;
  await logAudit({
    action: "create",
    entity: "kiesploeg",
    entityId: kiesploegId,
    target: kiesploeg.formalName,
    summary: `${added} leden toegevoegd, ${rows.length - added} bijgewerkt`,
  });

  revalidatePath(ADMIN);
  revalidatePath(ADDRESSES);
  after(() => pushMailGroupsForKiesploeg(kiesploegId));
  return saveOk();
}

const updateMemberSchema = z.object({
  id: z.string().min(1),
  postId: z.string().optional(),
  role: z.enum(["MEMBER", "LEAD"]).optional(),
  // Leeg = geen functie. Beheer krijgt de rekeningen van de ploeg
  // (`lib/rekeningen/server.ts`), de andere drie zijn enkel een aanduiding.
  function: z.enum(["", "PRAESES", "VICE", "SECRETARIS", "BEHEER"]).optional(),
  forwardTo: z.string().trim().max(200).optional(),
});

/**
 * Post, rol, functie en privéadres van één kiesploeglid.
 *
 * De override wordt hier alleen opgeslagen, niet meteen in Google toegepast: dat
 * doet de reconcile. Zo is er één plek waar de accountstaat berekend wordt, en
 * kan dit scherm niet uit de pas lopen met de sync.
 */
export async function saveKiesploegMemberAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requirePermission("kiesploeg.manage");
  const parsed = updateMemberSchema.safeParse(fields(formData));
  if (!parsed.success) return saveError("INVALID_INPUT");

  const forwardTo = parsed.data.forwardTo ? normaliseEmail(parsed.data.forwardTo) : null;
  if (forwardTo && !EMAIL.test(forwardTo)) {
    return saveError("INVALID_EMAIL");
  }
  if (forwardTo?.endsWith(`@${(await getGoogleConfig())?.domain ?? "vtk.be"}`)) {
    return saveError("FORWARD_OWN_DOMAIN");
  }

  const row = await prisma.kiesploegMember.findUnique({
    where: { id: parsed.data.id },
    select: { kiesploegId: true, user: { select: { name: true } } },
  });
  if (!row) return saveError("INVALID_INPUT");

  await prisma.kiesploegMember.update({
    where: { id: parsed.data.id },
    data: {
      postId: parsed.data.postId || null,
      role: parsed.data.role ?? "MEMBER",
      function: parsed.data.function || null,
      // `sendFromAlias` staat niet meer op het scherm: een nieuwe ploeg mailt
      // vanaf haar privéadressen. Een bestaande waarde blijft staan tot de
      // ploeg aantreedt.
      forwardTo,
    },
  });
  await logAudit({
    action: "update",
    entity: "kiesploeg",
    entityId: row.kiesploegId,
    target: row.user.name,
    summary: "kiesploeglid bijgewerkt",
  });

  revalidatePath(ADMIN);
  revalidatePath(ADDRESSES);
  // De functie Beheer opent of sluit de rekeningen van de ploeg.
  revalidatePath("/admin/rekeningen");
  after(() => pushMailGroupsForKiesploeg(row.kiesploegId));
  return saveOk();
}

/**
 * Heft de schorsing op van een kiesploeglid dat geen post kreeg.
 *
 * Een bewuste handeling, dus met `force`: de sync zou dit nooit vanzelf doen.
 * `keepAccount` zorgt dat de volgende ronde het niet opnieuw schorst. Vraagt
 * ook `googleAccounts.manage`: een account openzetten is accountbeheer, niet
 * enkel de ploeg opvolgen.
 */
export async function restoreKiesploegAccountAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requirePermission("kiesploeg.manage");
  await requirePermission("googleAccounts.manage");
  const id = (formData.get("id") as string) ?? "";
  const member = await prisma.kiesploegMember.findUnique({
    where: { id },
    select: {
      id: true,
      user: { select: { id: true, name: true, googleEmail: true, googleAccountState: true } },
    },
  });
  if (!member) return saveError("INVALID_INPUT");
  if (!member.user.googleEmail) return saveError("NO_ACCOUNT");

  const cfg = await getGoogleConfig();
  if (!cfg) return saveError("NOT_CONFIGURED");

  await prisma.kiesploegMember.update({ where: { id }, data: { keepAccount: true } });
  try {
    await applyAccountState(
      cfg,
      {
        userId: member.user.id,
        name: member.user.name,
        googleEmail: member.user.googleEmail,
        current: member.user.googleAccountState,
      },
      "FULL",
      { force: true },
    );
  } catch {
    return saveError("GOOGLE_UNREACHABLE");
  }

  revalidatePath(ADMIN);
  return saveOk();
}

export async function removeKiesploegMemberAction(formData: FormData): Promise<void> {
  await requirePermission("kiesploeg.manage");
  const id = (formData.get("id") as string) ?? "";
  if (!id) return;
  const row = await prisma.kiesploegMember.findUnique({
    where: { id },
    select: { kiesploegId: true, user: { select: { name: true } } },
  });
  if (!row) return;

  await prisma.kiesploegMember.delete({ where: { id } });
  await logAudit({
    action: "delete",
    entity: "kiesploeg",
    entityId: row.kiesploegId,
    target: row.user.name,
    summary: "geen lid meer van de kiesploeg",
  });
  revalidatePath(ADMIN);
  revalidatePath(ADDRESSES);
  after(() => pushMailGroupsForKiesploeg(row.kiesploegId));
}

/**
 * Maakt de standaardlijsten van een kiesploeg aan: het adres van de hele ploeg
 * (`epsilon@vtk.be`, uit `teamTemplate`) en één per post (`epsilon.g5@vtk.be`).
 *
 * De g5 wordt als **zichtbare tweede bron** aan elke postlijst gehangen, net
 * zoals Groep 5 bij het praesidium. Dat staat dus in de bronnenlijst en niet
 * als verstopte regel in de sync; wie het anders wil, verwijdert de rij.
 *
 * Elke lijst van de ploeg komt in de categorie Kiesploegen › Epsilon, ook een
 * lijst die al bestond en nog geen categorie had. Bestaat een adres al, dan
 * wordt het verder overgeslagen: deze knop is bedoeld om twee keer te kunnen
 * indrukken zonder brokken.
 */
export async function createKiesploegListsAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requirePermission("kiesploeg.manage");
  const kiesploegId = (formData.get("kiesploegId") as string) ?? "";
  if (!kiesploegId) return saveError("INVALID_INPUT");

  const cfg = await getGoogleConfig();
  if (!cfg) return saveError("NOT_CONFIGURED");

  const kiesploeg = await prisma.kiesploeg.findUnique({
    where: { id: kiesploegId },
    select: {
      code: true,
      formalName: true,
      listTemplate: true,
      teamTemplate: true,
      posts: { orderBy: { order: "asc" }, select: { id: true, code: true, name: true, isG5: true } },
    },
  });
  if (!kiesploeg) return saveError("INVALID_INPUT");

  const categoryId = await ensureKiesploegCategory(kiesploeg.formalName);
  const g5 = kiesploeg.posts.find((p) => p.isG5) ?? null;

  const wanted: {
    email: string;
    name: string;
    sources: { kiesploegId?: string; kiesploegPostId?: string }[];
  }[] = [
    {
      email: renderAddress(kiesploeg.teamTemplate, { code: kiesploeg.code }, cfg.domain),
      name: kiesploeg.formalName,
      // De hele ploeg: wie een account heeft, staat erin met zijn @vtk.be-adres.
      // Dat is het adres om de ploeg in een chatruimte of op een drive te zetten.
      sources: [{ kiesploegId }],
    },
    ...kiesploeg.posts.map((post) => ({
      email: renderAddress(kiesploeg.listTemplate, { code: kiesploeg.code, post: post.code }, cfg.domain),
      name: `${post.name} (${kiesploeg.formalName})`,
      sources: [
        { kiesploegPostId: post.id },
        // De g5 zit in elke lijst van de ploeg, maar als zichtbare rij.
        ...(g5 && g5.id !== post.id ? [{ kiesploegPostId: g5.id }] : []),
      ],
    })),
  ];

  let created = 0;
  for (const list of wanted) {
    const existing = await prisma.mailGroup.findUnique({ where: { email: list.email }, select: { id: true } });
    if (existing) continue;
    await prisma.mailGroup.create({
      data: {
        email: list.email,
        name: list.name,
        description: `Automatisch aangemaakt voor ${kiesploeg.formalName}.`,
        categoryId,
        sources: { create: list.sources },
      },
    });
    created += 1;
  }

  // Wat er al stond zonder categorie (aangemaakt voor deze knop dat deed, of
  // met de hand), komt er ook in. Een lijst die al een categorie heeft, houdt
  // die: iemand koos ze.
  const sorted = await prisma.mailGroup.updateMany({
    where: {
      categoryId: null,
      sources: { some: { OR: [{ kiesploegId }, { kiesploegPost: { kiesploegId } }] } },
    },
    data: { categoryId },
  });

  await logAudit({
    action: "create",
    entity: "mailGroup",
    entityId: kiesploegId,
    target: kiesploeg.formalName,
    summary: `${created} groepsadressen aangemaakt voor de kiesploeg, ${sorted.count} in de categorie gezet`,
  });

  revalidatePath(ADMIN);
  revalidatePath(ADDRESSES);
  // Meteen naar Google, zoals een nieuw adres op het overzicht; de reconcile
  // haalt een hapering in.
  if (created > 0) after(() => pushMailGroupsForKiesploeg(kiesploegId));
  return saveOk();
}
