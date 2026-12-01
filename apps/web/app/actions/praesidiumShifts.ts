"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@vtk/db";
import { logAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/session";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { currentWorkingYear, FIRST_WORKING_YEAR } from "@/lib/workingYear";
import { nameKey as toNameKey, cleanLabel } from "@/lib/praesidiumShifts/names";
import {
  createList,
  deleteAlias,
  ListInputError,
  loadRoster,
  MAX_UPLOAD_BYTES,
  replaceListFile,
  saveAlias,
  saveNameChoices,
  setCellOverride,
  setNecessity,
  setOwnPostApproval,
  isPraesidiumMember,
  setExemption,
  LIST_SELECT,
  loadCellOverrides,
  toStatsList,
} from "@/lib/praesidiumShifts/server";
import { CUDI_SHIFT_SOURCE } from "@/lib/cudiShiftMirror";
import { pushCudiRegistration } from "@/lib/cudiRegistrationSync";
import { attachOverrides, summarizeList, type ColorSetting, type SheetSetting } from "@/lib/praesidiumShifts/stats";

/*
 * Acties van het shiftenoverzicht van het praesidium. Elk ervan vraagt
 * `shift.praesidium` opnieuw: een server action is een gewoon POST-adres.
 */

function revalidateOverview() {
  revalidatePath("/[locale]/admin/shiftenoverzicht", "layout");
}

function base(formData: FormData): string {
  return formData.get("locale") === "en" ? "/en" : "";
}

function readFile(formData: FormData): File | SaveState {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return saveError("FILE_REQUIRED");
  if (file.size > MAX_UPLOAD_BYTES) return saveError("FILE_TOO_LARGE");
  if (!/\.xlsx$/i.test(file.name || "")) return saveError("NOT_XLSX");
  return file;
}

function inputError(err: unknown): SaveState {
  if (err instanceof ListInputError) return saveError(err.code, err.detail);
  throw err;
}

/** Namen op meetellende tabbladen en kleuren die nog op een keuze wachten. */
async function openNameCount(listId: string): Promise<number> {
  const [list, entries, names, cells] = await Promise.all([
    prisma.praesidiumShiftList.findUniqueOrThrow({ where: { id: listId }, select: LIST_SELECT }),
    prisma.praesidiumShiftEntry.findMany({
      where: { listId },
      select: { listId: true, nameKey: true, sheet: true, cell: true, color: true, hours: true, excluded: true },
    }),
    prisma.praesidiumShiftListName.findMany({
      where: { listId },
      select: { listId: true, nameKey: true, status: true, userId: true },
    }),
    loadCellOverrides([listId]),
  ]);
  return summarizeList(toStatsList(list), attachOverrides(entries, cells), names).unresolvedNames;
}

async function listOrNull(id: string) {
  return prisma.praesidiumShiftList.findUnique({
    where: { id },
    select: { id: true, name: true, kind: true, year: true, status: true },
  });
}

// ---------------------------------------------------------------------------
// Opladen
// ---------------------------------------------------------------------------

export async function uploadPraesidiumShiftListAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("shift.praesidium");
  const file = readFile(formData);
  if (!(file instanceof File)) return file;

  const kind = formData.get("kind") === "WEEKLY" ? "WEEKLY" : "EVENT";
  const year = Number(formData.get("year"));
  if (!Number.isInteger(year) || year < FIRST_WORKING_YEAR || year > currentWorkingYear() + 1) {
    return saveError("INVALID_INPUT");
  }
  const name = String(formData.get("name") ?? "").trim().slice(0, 120);
  if (!name) return saveError("NAME_REQUIRED");

  let created;
  try {
    created = await createList({
      kind,
      year,
      name,
      fileName: file.name.slice(0, 200),
      buffer: Buffer.from(await file.arrayBuffer()),
      uploadedById: session.user.id,
    });
  } catch (err) {
    return inputError(err);
  }
  await logAudit({
    action: "import",
    entity: "praesidiumShiftList",
    entityId: created.id,
    target: name,
    summary: `${created.names} namen, ${created.unresolved} nog te koppelen`,
  });
  revalidateOverview();
  // Naar het nakijkscherm: daar beslist de vice over de tabbladen en de namen.
  redirect(`${base(formData)}/admin/shiftenoverzicht/lijst/${created.id}`);
}

export async function replacePraesidiumShiftListFileAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("shift.praesidium");
  const list = await listOrNull(String(formData.get("listId") ?? ""));
  if (!list) return saveError("LIST_NOT_FOUND");
  const file = readFile(formData);
  if (!(file instanceof File)) return file;

  let result;
  try {
    result = await replaceListFile({
      listId: list.id,
      fileName: file.name.slice(0, 200),
      buffer: Buffer.from(await file.arrayBuffer()),
    });
  } catch (err) {
    return inputError(err);
  }
  await logAudit({
    action: "import",
    entity: "praesidiumShiftList",
    entityId: list.id,
    target: list.name,
    summary: `nieuwe versie, ${result.added} nieuwe namen${result.lostCells ? `, ${result.lostCells} keuzes per vakje vervallen` : ""}`,
  });
  revalidateOverview();
  const nl = formData.get("locale") !== "en";
  // Een keuze per vakje die vervalt, telt weer zoals de naam zegt: dat moet de
  // vice weten, anders staat de bekers wassen stil terug in de telling.
  const lost = result.lostCells
    ? nl
      ? ` ${result.lostCells} ${result.lostCells === 1 ? "vakje dat je met de hand regelde, staat" : "vakjes die je met de hand regelde, staan"} niet meer op de lijst; ${result.lostCells === 1 ? "die keuze is" : "die keuzes zijn"} vervallen.`
      : ` ${result.lostCells} cells you set by hand are no longer on the list; those choices were dropped.`
    : "";
  if (result.added === 0) {
    return saveOk(`${nl ? "Nieuwe versie ingelezen; er kwamen geen nieuwe namen bij." : "New version read; no new names."}${lost}`);
  }
  return saveOk(
    `${
      nl
        ? `Nieuwe versie ingelezen: ${result.added} nieuwe ${result.added === 1 ? "naam" : "namen"}, waarvan ${result.unresolved} op een keuze ${result.unresolved === 1 ? "wacht" : "wachten"}.`
        : `New version read: ${result.added} new names, ${result.unresolved} waiting for a choice.`
    }${lost}`,
  );
}

// ---------------------------------------------------------------------------
// Instellingen, bevestigen, verwijderen
// ---------------------------------------------------------------------------

function optionalNumber(value: FormDataEntryValue | null, { min, max }: { min: number; max: number }): number | null | "invalid" {
  const raw = String(value ?? "").trim().replace(",", ".");
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return "invalid";
  return n;
}

export async function savePraesidiumShiftListSettingsAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("shift.praesidium");
  const id = String(formData.get("listId") ?? "");
  const list = await prisma.praesidiumShiftList.findUnique({
    where: { id },
    select: { id: true, name: true, kind: true, sheets: true, colors: true },
  });
  if (!list) return saveError("LIST_NOT_FOUND");

  const name = String(formData.get("name") ?? "").trim().slice(0, 120);
  if (!name) return saveError("NAME_REQUIRED");
  const dateRaw = String(formData.get("eventDate") ?? "").trim();
  const eventDate = dateRaw ? new Date(`${dateRaw}T00:00:00Z`) : null;
  if (eventDate && Number.isNaN(eventDate.getTime())) return saveError("INVALID_INPUT");
  const expected = optionalNumber(formData.get("expectedPerMember"), { min: 0, max: 100 });
  const openSlots = optionalNumber(formData.get("openSlots"), { min: 0, max: 10_000 });
  const hours = optionalNumber(formData.get("hoursPerShift"), { min: 0.25, max: 24 });
  if (expected === "invalid" || openSlots === "invalid" || hours === "invalid") return saveError("INVALID_NUMBER");
  const countMode = formData.get("countMode") === "BY_DURATION" ? "BY_DURATION" : "PER_NAME";

  // Een niet-aangevinkt vakje stuurt niets mee: wat in het formulier stond en
  // ontbreekt, staat uit. `sheetsShown` zegt welke er in het formulier stonden.
  const counted = new Set(formData.getAll("sheet").map(String));
  const sheets = (list.sheets as SheetSetting[]).map((sheet) =>
    sheet.kind === "SHIFTS" || sheet.kind === "SCHEDULE" ? { ...sheet, counted: counted.has(sheet.name) } : sheet,
  );
  const countedColors = new Set(formData.getAll("color").map(String));
  const colors = (list.colors as ColorSetting[]).map((color) => ({
    ...color,
    counted: countedColors.has(color.color ?? "none"),
  }));
  if (list.kind === "EVENT" && colors.length > 0 && !colors.some((c) => c.counted)) return saveError("NO_COLOR");
  if (!sheets.some((s) => s.counted)) return saveError("NO_SHEET");

  await prisma.praesidiumShiftList.update({
    where: { id },
    data: {
      name,
      eventDate,
      expectedPerMember: expected,
      openSlots: openSlots === null ? null : Math.round(openSlots),
      countMode,
      // Uitgeschakeld bij "elke naam is één shift": dan komt er niets mee, en
      // blijft de vorige lengte staan voor wie later terugschakelt.
      ...(hours !== null ? { hoursPerShift: hours } : {}),
      sheets: sheets as Prisma.InputJsonValue,
      colors: colors as Prisma.InputJsonValue,
    },
  });
  await logAudit({ action: "update", entity: "praesidiumShiftList", entityId: id, target: name, summary: "instellingen" });
  revalidateOverview();
  return saveOk();
}

export async function confirmPraesidiumShiftListAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  await requirePermission("shift.praesidium");
  const list = await listOrNull(String(formData.get("listId") ?? ""));
  if (!list) return saveError("LIST_NOT_FOUND");
  await prisma.praesidiumShiftList.update({ where: { id: list.id }, data: { status: "ACTIVE" } });
  await logAudit({ action: "publish", entity: "praesidiumShiftList", entityId: list.id, target: list.name, summary: "bevestigd" });
  revalidateOverview();
  return saveOk();
}

export async function deletePraesidiumShiftListAction(formData: FormData): Promise<void | SaveState> {
  await requirePermission("shift.praesidium");
  const list = await listOrNull(String(formData.get("listId") ?? ""));
  if (!list) return saveError("LIST_NOT_FOUND");
  await prisma.praesidiumShiftList.delete({ where: { id: list.id } });
  await logAudit({ action: "delete", entity: "praesidiumShiftList", entityId: list.id, target: list.name });
  revalidateOverview();
  // De lijst bestaat niet meer, dus terug naar het tabblad waar ze stond.
  const tab = list.kind === "WEEKLY" ? "/praesidiumshiften" : "";
  redirect(`${base(formData)}/admin/shiftenoverzicht${tab}?jaar=${list.year}`);
}

// ---------------------------------------------------------------------------
// Namen en bijnamen
// ---------------------------------------------------------------------------

export async function savePraesidiumShiftNamesAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("shift.praesidium");
  const list = await listOrNull(String(formData.get("listId") ?? ""));
  if (!list) return saveError("LIST_NOT_FOUND");

  const roster = await loadRoster(list.year);
  const keys = formData.getAll("nameKey").map(String);
  const remembered = new Set(formData.getAll("remember").map(String));
  const choices = keys.map((nameKey) => ({
    nameKey,
    choice: String(formData.get(`choice:${nameKey}`) ?? ""),
    remember: remembered.has(nameKey),
  }));
  const result = await saveNameChoices({
    listId: list.id,
    choices,
    actorId: session.user.id,
    allowedUserIds: new Set(roster.map((m) => m.userId)),
  });

  const confirm = formData.get("intent") === "confirm" && list.status === "DRAFT";
  if (confirm) await prisma.praesidiumShiftList.update({ where: { id: list.id }, data: { status: "ACTIVE" } });
  if (result.changed > 0 || confirm) {
    await logAudit({
      action: confirm ? "publish" : "update",
      entity: "praesidiumShiftList",
      entityId: list.id,
      target: list.name,
      summary: `${result.changed} namen gekoppeld, ${result.remembered} als bijnaam onthouden${confirm ? ", bevestigd" : ""}`,
    });
  }
  revalidateOverview();

  const nl = formData.get("locale") !== "en";
  const open = await openNameCount(list.id);
  const rest =
    open > 0
      ? nl
        ? ` ${open} ${open === 1 ? "naam wacht" : "namen wachten"} nog op een keuze; hun shiften tellen voor niemand.`
        : ` ${open} names still wait for a choice; their shifts count for nobody.`
      : "";
  if (confirm) return saveOk(`${nl ? "Lijst bevestigd: ze telt nu mee." : "List confirmed: it counts now."}${rest}`);
  if (result.changed === 0) return saveOk(`${nl ? "Niets gewijzigd." : "Nothing changed."}${rest}`);
  const parts = nl
    ? [`${result.changed} ${result.changed === 1 ? "naam" : "namen"} bewaard`]
    : [`${result.changed} names saved`];
  if (result.remembered > 0) {
    parts.push(nl ? `${result.remembered} onthouden als bijnaam` : `${result.remembered} remembered as nickname`);
  }
  return saveOk(`${parts.join(", ")}.${rest}`);
}

export async function savePraesidiumShiftAliasAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("shift.praesidium");
  const label = cleanLabel(String(formData.get("label") ?? "")).slice(0, 80);
  const key = toNameKey(label);
  if (!key) return saveError("NAME_REQUIRED");
  const target = String(formData.get("target") ?? "");
  if (!target) return saveError("TARGET_REQUIRED");
  let userId: string | null = null;
  if (target !== "ignore" && target !== "noname") {
    const user = await prisma.user.findFirst({ where: { id: target, deletedAt: null }, select: { id: true } });
    if (!user) return saveError("TARGET_REQUIRED");
    userId = user.id;
  }
  await saveAlias({ nameKey: key, label, userId, notAName: target === "noname", actorId: session.user.id });
  await logAudit({
    action: "update",
    entity: "praesidiumShiftAlias",
    entityId: key,
    target: label,
    summary: userId ? "gekoppeld" : target === "noname" ? "geen naam" : "negeren",
  });
  revalidateOverview();
  return saveOk();
}

export async function deletePraesidiumShiftAliasAction(formData: FormData): Promise<SaveState> {
  await requirePermission("shift.praesidium");
  const key = String(formData.get("nameKey") ?? "");
  const alias = await prisma.praesidiumShiftAlias.findUnique({ where: { nameKey: key }, select: { label: true } });
  if (!alias) return saveError("ALIAS_NOT_FOUND");
  const lists = await deleteAlias(key);
  await logAudit({
    action: "delete",
    entity: "praesidiumShiftAlias",
    entityId: key,
    target: alias.label,
    summary: `${lists} lijsten opnieuw voorgesteld`,
  });
  revalidateOverview();
  return saveOk();
}

// ---------------------------------------------------------------------------
// Noodzaak op /shift
// ---------------------------------------------------------------------------

export async function setPraesidiumShiftNecessityAction(formData: FormData): Promise<SaveState> {
  const session = await requirePermission("shift.praesidium");
  const shiftId = String(formData.get("shiftId") ?? "");
  const userIds = String(formData.get("userIds") ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const necessary = formData.get("necessary") === "1";
  const shift = await prisma.shift.findUnique({ where: { id: shiftId }, select: { id: true, name: true } });
  if (!shift || userIds.length === 0) return saveError("SHIFT_NOT_FOUND");

  await setNecessity({ shiftId, userIds, necessary, actorId: session.user.id });
  await logAudit({
    action: "update",
    entity: "praesidiumShiftNecessity",
    entityId: shiftId,
    target: shift.name,
    summary: `${userIds.length} ${necessary ? "noodzakelijk" : "vrije wil"}`,
  });
  revalidateOverview();
  return saveOk();
}

/**
 * Een shift van de eigen post goedkeuren (Fakbar op een Fakbarshift): het rode
 * bolletje bij de naam verdwijnt. `approved=0` neemt de goedkeuring terug.
 */
export async function setPraesidiumOwnPostApprovalAction(formData: FormData): Promise<SaveState> {
  const session = await requirePermission("shift.praesidium");
  const shiftId = String(formData.get("shiftId") ?? "");
  const userId = String(formData.get("userId") ?? "");
  const approved = formData.get("approved") !== "0";
  const shift = await prisma.shift.findUnique({ where: { id: shiftId }, select: { name: true } });
  if (!shift || !userId) return saveError("SHIFT_NOT_FOUND");

  const done = await setOwnPostApproval({ shiftId, userId, approved, actorId: session.user.id });
  if (!done) return saveError("SHIFT_NOT_FOUND");
  await logAudit({
    action: "update",
    entity: "praesidiumShiftOwnPostApproval",
    entityId: shiftId,
    target: shift.name,
    summary: approved ? `eigen post goedgekeurd (${userId})` : `goedkeuring eigen post teruggenomen (${userId})`,
  });
  revalidateOverview();
  return saveOk();
}

/**
 * Een praesidiumlid van een shift op /shift halen, ook na de shift: de
 * inschrijving verdwijnt, en daarmee de aanduiding noodzakelijk en de
 * goedkeuring. Enkel voor wie in het werkingsjaar van de shift op een
 * praesidiumpost staat: dit scherm beheert geen inschrijvingen van studenten.
 */
export async function removePraesidiumSiteShiftAction(formData: FormData): Promise<SaveState> {
  await requirePermission("shift.praesidium");
  const shiftId = String(formData.get("shiftId") ?? "");
  const userId = String(formData.get("userId") ?? "");
  const shift = await prisma.shift.findUnique({
    where: { id: shiftId },
    select: { name: true, startTime: true, sourceSystem: true, sourceId: true },
  });
  if (!shift || !userId) return saveError("SHIFT_NOT_FOUND");
  if (!(await isPraesidiumMember(userId, currentWorkingYear(shift.startTime)))) return saveError("NOT_MEMBER");

  // Een cursusdienstshift staat ook op cudi: eerst daar weghalen, anders zet de
  // spiegeling de inschrijving terug.
  if (shift.sourceSystem === CUDI_SHIFT_SOURCE && shift.sourceId) {
    const push = await pushCudiRegistration("unregister", shift.sourceId, userId);
    if (!push.ok) return saveError("CUDI_SYNC_FAILED");
  }

  const { count } = await prisma.shiftParticipant.deleteMany({ where: { shiftId, userId } });
  if (count === 0) return saveError("SHIFT_NOT_FOUND");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  await logAudit({
    action: "delete",
    entity: "shift",
    entityId: shiftId,
    target: shift.name,
    summary: `${user?.name ?? userId} van de shift gehaald (shiftenoverzicht)`,
  });
  revalidateOverview();
  revalidatePath("/[locale]/admin/shiften", "layout");
  return saveOk();
}

// ---------------------------------------------------------------------------
// Iemand overslaan of voor een deel laten meetellen op een lijst
// ---------------------------------------------------------------------------

/**
 * Hoeveel een lijst voor iemand weegt, uit een percentage zoals de vice het
 * intikt ("50", "50%", "33,5"). 0 is overslaan, 100 is weer volledig (`null`:
 * de uitzondering verdwijnt). `"invalid"` buiten 0 tot 100.
 */
function readWeight(formData: FormData): number | null | "invalid" {
  const raw = String(formData.get("percent") ?? "").trim().replace(/%$/, "").trim().replace(",", ".");
  const percent = Number(raw);
  if (!raw || !Number.isFinite(percent) || percent < 0 || percent > 100) return "invalid";
  const rounded = Math.round(percent);
  return rounded >= 100 ? null : rounded / 100;
}

function weightSummary(weight: number | null): string {
  if (weight === null) return "telt weer volledig mee";
  if (weight === 0) return "overgeslagen";
  return `telt voor ${Math.round(weight * 100)}%`;
}

/** Eén of meer praesidiumleden op een lijst overslaan, voor een deel laten meetellen, of weer volledig. */
export async function setPraesidiumShiftSkipAction(formData: FormData): Promise<SaveState> {
  const session = await requirePermission("shift.praesidium");
  const list = await listOrNull(String(formData.get("listId") ?? ""));
  if (!list) return saveError("LIST_NOT_FOUND");
  const userIds = String(formData.get("userIds") ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  if (userIds.length === 0) return saveError("INVALID_INPUT");
  const weight = readWeight(formData);
  if (weight === "invalid") return saveError("INVALID_PERCENT");
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 80) || null;
  const count = await setExemption({ listId: list.id, year: list.year, userIds, weight, reason, actorId: session.user.id });
  await logAudit({
    action: "update",
    entity: "praesidiumShiftList",
    entityId: list.id,
    target: list.name,
    summary: `${count} ${weightSummary(weight)}${reason ? ` (${reason})` : ""}`,
  });
  revalidateOverview();
  return saveOk();
}

/**
 * Iedereen van een post op een lijst overslaan of voor een deel laten
 * meetellen ("Logistiek" op 24UL). De postnaam wordt de reden, zodat de lijst
 * toont waarom.
 */
export async function skipPraesidiumShiftPostAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requirePermission("shift.praesidium");
  const list = await listOrNull(String(formData.get("listId") ?? ""));
  if (!list) return saveError("LIST_NOT_FOUND");
  const groupId = String(formData.get("groupId") ?? "");
  if (!groupId) return saveError("GROUP_REQUIRED");
  const weight = readWeight(formData);
  if (weight === "invalid") return saveError("INVALID_PERCENT");
  const group = await prisma.group.findFirst({
    where: { id: groupId, type: "PRAESIDIUM" },
    select: { nameNl: true, nameEn: true, memberships: { where: { year: list.year }, select: { userId: true } } },
  });
  if (!group) return saveError("GROUP_REQUIRED");
  const nl = formData.get("locale") !== "en";
  const reason = (nl ? group.nameNl : group.nameEn).slice(0, 80);
  const count = await setExemption({
    listId: list.id,
    year: list.year,
    userIds: group.memberships.map((m) => m.userId),
    weight,
    reason,
    actorId: session.user.id,
  });
  await logAudit({
    action: "update",
    entity: "praesidiumShiftList",
    entityId: list.id,
    target: list.name,
    summary: `${reason} ${weightSummary(weight)} (${count})`,
  });
  revalidateOverview();
  const percent = weight === null ? null : Math.round(weight * 100);
  if (count === 0) {
    return saveOk(
      nl
        ? `Niets gewijzigd: wie van ${reason} in het praesidium zit, ${percent === null ? "telde al volledig mee" : percent === 0 ? "werd al overgeslagen" : `telde al voor ${percent}%`}.`
        : `Nothing changed: everyone from ${reason} ${percent === null ? "already counted in full" : percent === 0 ? "was already skipped" : `already counted for ${percent}%`}.`,
    );
  }
  const members = nl ? `${count} ${count === 1 ? "lid" : "leden"} van ${reason}` : `${count} members of ${reason}`;
  const one = count === 1;
  return saveOk(
    nl
      ? percent === null
        ? `${members} ${one ? "telt" : "tellen"} weer volledig mee op ${list.name}.`
        : percent === 0
          ? `${members} ${one ? "wordt" : "worden"} overgeslagen op ${list.name}.`
          : `${members} ${one ? "telt" : "tellen"} voor ${percent}% op ${list.name}.`
      : percent === null
        ? `${members} count in full on ${list.name} again.`
        : percent === 0
          ? `${members} are skipped on ${list.name}.`
          : `${members} count for ${percent}% on ${list.name}.`,
  );
}

// ---------------------------------------------------------------------------
// Eén vakje met de hand regelen
// ---------------------------------------------------------------------------

/**
 * Eén vakje laten tellen voor iemand anders dan de naam zegt, voor niemand
 * ("telt niet mee": de shift ging niet door, of hoort niet bij deze lijst), of
 * weer zoals de naam. `target` is een id, `none` of `follow`.
 */
export async function setPraesidiumShiftCellAction(formData: FormData): Promise<SaveState> {
  const session = await requirePermission("shift.praesidium");
  const list = await listOrNull(String(formData.get("listId") ?? ""));
  if (!list) return saveError("LIST_NOT_FOUND");
  const sheet = String(formData.get("sheet") ?? "");
  const cell = String(formData.get("cell") ?? "");
  const nameKey = String(formData.get("nameKey") ?? "");
  const raw = String(formData.get("target") ?? "");
  if (!sheet || !cell || !nameKey || !raw) return saveError("INVALID_INPUT");
  const target = raw === "none" ? null : raw;

  const result = await setCellOverride({
    listId: list.id,
    year: list.year,
    sheet,
    cell,
    nameKey,
    target,
    actorId: session.user.id,
  });
  if (result === "not-found") return saveError("CELL_NOT_FOUND");
  if (result === "not-member") return saveError("NOT_MEMBER");

  let summary = "volgt weer de naam";
  if (result === "saved" && target === null) summary = "telt niet mee";
  if (result === "saved" && target) {
    const user = await prisma.user.findUnique({ where: { id: target }, select: { name: true } });
    summary = `telt voor ${user?.name ?? target}`;
  }
  await logAudit({
    action: "update",
    entity: "praesidiumShiftList",
    entityId: list.id,
    target: list.name,
    summary: `vakje ${sheet}!${cell} (${nameKey}): ${summary}`,
  });
  revalidateOverview();
  return saveOk();
}
