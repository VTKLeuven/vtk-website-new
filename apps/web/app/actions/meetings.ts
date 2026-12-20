"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@vtk/db";
import { Prisma, type MeetingKind } from "@prisma/client";
import { requirePermission, requireSession } from "@/lib/session";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { logAudit } from "@/lib/audit";
import { brusselsTimeOnDay, ymdKey } from "@/lib/brussels";
import { withSerializableTransaction } from "@/lib/ticketing/transactions";
import { sanitizeSourceKey } from "@/lib/ticketing/source";
import {
  bureauStockFor,
  chooseBureauSupply,
  friendRoleFromForm,
  isBigBureau,
  meetingCloseAt,
  meetingWindowState,
  parseDayValue,
  semesterForDate,
  semesterMonths,
  type Semester,
} from "@/lib/meetings";
import { currentWorkingYear } from "@/lib/workingYear";
import {
  extraSandwichesTaken,
  getBureauStock,
  getMeetingDrinks,
  linkGrocomeetOrders,
  offeringForMeeting,
  rebalanceMeetingSupply,
  releaseBigBureau,
  sessionForMeeting,
  syncMeetingReservations,
  usageForSessionItemsTx,
} from "@/lib/meetings-server";

// -----------------------------------------------------------------------------
// Hulpfuncties
// -----------------------------------------------------------------------------

/**
 * Wie dit soort moment mag beheren. De GM hoort bij admin en Theokot en het Bureau bij
 * Onderwijs; ze zien elkaars schermen dus niet, ook al draaien ze op dezelfde code.
 */
async function requireMeetingManager(kind: MeetingKind) {
  return requirePermission(kind === "GROCOMEET" ? "grocomeet.manage" : "bureau.manage");
}

function adminPath(kind: MeetingKind): string {
  return kind === "GROCOMEET" ? "/admin/grocomeet" : "/admin/bureau";
}

/** Het beheer van dit soort moment, met "layout" ook elk tabblad en de pagina van elke vergadering. */
function revalidateAdmin(kind: MeetingKind) {
  revalidatePath(adminPath(kind));
  revalidatePath(`/[locale]${adminPath(kind)}`, "layout");
}

/** Vernieuwt de schermen die op dit moment steunen, in beide talen. */
function revalidateMeeting(kind: MeetingKind, slug?: string) {
  revalidateAdmin(kind);
  if (kind === "GROCOMEET") {
    revalidatePath("/grocomeet");
    revalidatePath("/en/grocomeet");
  } else {
    revalidatePath("/bureau");
    revalidatePath("/en/bureau");
    revalidatePath("/bureau-inschrijving");
    revalidatePath("/en/bureau-inschrijving");
    if (slug) {
      revalidatePath(`/bureau/${slug}`);
      revalidatePath(`/en/bureau/${slug}`);
    }
  }
  // De broodjes van een vergadering gaan van dezelfde voorraad af als die van de
  // studenten, dus de bestelpagina, sessies en de turflijst kloppen anders niet meer.
  revalidatePath("/theokot");
  revalidatePath("/en/theokot");
  revalidatePath("/admin/theokot");
  revalidatePath("/en/admin/theokot");
  revalidatePath("/admin/theokot/turflijst");
  revalidatePath("/en/admin/theokot/turflijst");
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parseKind(value: FormDataEntryValue | null): MeetingKind | null {
  return value === "GROCOMEET" || value === "BUREAU" ? value : null;
}

function parseSemester(value: FormDataEntryValue | null): Semester | null {
  const n = Number(value);
  return n === 1 || n === 2 ? (n as Semester) : null;
}

/**
 * Er staat al een vergadering van deze soort op die dag (`@@unique([kind, day])`
 * op `Meeting`). Eén bureau en één grocomeet per dag: op productie stond elk
 * bureau dubbel nadat de planning van semester 2 de dagen van semester 1 er een
 * tweede keer in had gezet (zie `planMeetingsAction`). Een botsing
 * op de slug is iets anders en gooit gewoon door.
 */
async function isDayTaken(error: unknown, kind: MeetingKind, startsAt: Date): Promise<boolean> {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  const target = error.meta?.target;
  if (Array.isArray(target) ? target.includes("day") : String(target ?? "").includes("day")) return true;
  // Twee aanvragen tegelijk kiezen dezelfde slug (`bureau-2026-10-01`) en botsen
  // daarop voor ze aan de dag toekomen. Staat die dag er nu, dan is het dezelfde
  // situatie.
  const day = new Date(`${ymdKey(dayParts(startsAt))}T00:00:00Z`);
  return (await prisma.meeting.count({ where: { kind, day } })) > 0;
}

/** "YYYY-MM-DDTHH:mm" uit een datetime-local, als Brussel-wandkloktijd. */
function parseLocalDateTime(raw: string | null | undefined): Date | null {
  const match = raw?.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (!match) return null;
  const day = parseDayValue(match[1]);
  if (!day) return null;
  return brusselsTimeOnDay(day, match[2]);
}

/**
 * Een leesbare, unieke sleutel voor de deelbare link: "bureau-2026-10-15". Bij
 * twee momenten op dezelfde dag komt er een volgnummer bij.
 */
async function uniqueSlug(kind: MeetingKind, startsAt: Date): Promise<string> {
  const prefix = kind === "GROCOMEET" ? "gm" : "bureau";
  const base = `${prefix}-${ymdKey(dayParts(startsAt))}`;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
    const existing = await prisma.meeting.findUnique({ where: { slug }, select: { id: true } });
    if (!existing) return slug;
  }
  return `${base}-${Date.now()}`;
}

function dayParts(date: Date) {
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Brussels",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(date)
    .split("-")
    .map(Number);
  return { year, month, day };
}

// -----------------------------------------------------------------------------
// Beheer: de kalender van een semester invullen
// -----------------------------------------------------------------------------

/** "Bureau van 12/03/2026 12:30" — genoeg om een moment te herkennen in het logboek. */
function meetingLabel(kind: MeetingKind, startsAt: Date): string {
  const when = new Intl.DateTimeFormat("nl-BE", {
    timeZone: "Europe/Brussels",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(startsAt);
  return `${kind === "BUREAU" ? "Bureau" : "Grocomeet"} van ${when}`;
}

/**
 * Zet de momenten van één semester klaar vanuit de kalender: elke aangeduide dag
 * wordt een moment, met haar eigen uur en plaats. Die twee staan per dag, want
 * een vergadering verhuist geregeld naar een ander lokaal of een ander uur.
 *
 * Bestaande dagen worden bijgewerkt met wat de kalender toont (de velden staan er
 * ingevuld met de huidige waarden, dus opnieuw opslaan verandert niets zolang je
 * niets aanraakt). Weggeklikte dagen verdwijnen enkel wanneer er nog niets voor
 * gereserveerd is: een moment met reservaties weghalen zou zonder waarschuwing
 * bestellingen van anderen wissen.
 */
export async function planMeetingsAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const kind = parseKind(formData.get("kind"));
  if (!kind) return saveError("INVALID_INPUT");
  const session = await requireMeetingManager(kind);

  const year = Number(formData.get("year"));
  const semester = parseSemester(formData.get("semester"));
  if (!Number.isInteger(year) || !semester) return saveError("INVALID_INPUT");

  const opensDaysRaw = Number(formData.get("opensDaysBefore"));
  const opensDaysBefore =
    kind === "BUREAU" && Number.isInteger(opensDaysRaw) && opensDaysRaw > 0 ? opensDaysRaw : null;

  // Enkel dagen uit de maanden van dit semester. Zo kwamen de dubbele bureaus
  // van 2026-27 op productie: de planner hield na het wisselen van semestertab
  // de dagen van semester 1 vast (onzichtbaar, want buiten de getoonde
  // maanden), en opslaan zette ze een tweede keer in onder semester 2.
  const allowedMonths = new Set(semesterMonths(year, semester).map((m) => `${m.year}-${m.month}`));

  const dayCount = Number(formData.get("dayCount")) || 0;
  const days: Array<{ day: Date; time: string; location: string | null }> = [];
  for (let i = 0; i < dayCount; i += 1) {
    const raw = String(formData.get(`day-${i}-date`) ?? "");
    const day = parseDayValue(raw);
    if (!day) continue;
    if (!allowedMonths.has(`${Number(raw.slice(0, 4))}-${Number(raw.slice(5, 7))}`)) {
      return saveError("DAY_OUTSIDE_SEMESTER");
    }
    const time = String(formData.get(`day-${i}-time`) ?? "");
    if (!HHMM.test(time)) return saveError("INVALID_TIME");
    days.push({
      day,
      time,
      location: String(formData.get(`day-${i}-location`) ?? "").trim() || null,
    });
  }

  const existing = await prisma.meeting.findMany({
    where: { kind, year, semester },
    include: { _count: { select: { reservations: true } } },
  });
  const existingByDay = new Map(existing.map((meeting) => [ymdKey(dayParts(meeting.startsAt)), meeting]));
  const keptDays = new Set<string>();

  for (const entry of days) {
    const key = ymdKey(dayParts(entry.day));
    keptDays.add(key);
    const startsAt = brusselsTimeOnDay(entry.day, entry.time);
    const current = existingByDay.get(key);

    if (current) {
      // Enkel schrijven wanneer er echt iets verandert, zodat `updatedAt` niet bij
      // elke herbevestiging van de kalender verspringt.
      if (current.startsAt.getTime() !== startsAt.getTime() || current.location !== entry.location) {
        await prisma.meeting.update({
          where: { id: current.id },
          data: { startsAt, location: entry.location },
        });
      }
      continue;
    }

    let created;
    try {
      created = await prisma.meeting.create({
        data: {
          kind,
          year,
          semester,
          slug: await uniqueSlug(kind, startsAt),
          startsAt,
          location: entry.location,
          opensAt: opensDaysBefore ? new Date(startsAt.getTime() - opensDaysBefore * 86400000) : null,
          createdById: session.user.id,
        },
      });
    } catch (error) {
      // Die dag bestaat al, bv. door een tweede opslag die tegelijk liep. Laten
      // staan; er is er maar één per dag.
      if (await isDayTaken(error, kind, startsAt)) continue;
      throw error;
    }
    // Een GM die er pas bijkomt terwijl er die dag al besteld is.
    await linkGrocomeetOrders(created);
  }

  let keptWithReservations = 0;
  for (const meeting of existing) {
    const key = ymdKey(dayParts(meeting.startsAt));
    if (keptDays.has(key)) continue;
    if (meeting._count.reservations > 0) {
      keptWithReservations += 1;
      continue;
    }
    await prisma.meeting.delete({ where: { id: meeting.id } });
  }

  await prisma.meetingPlan.upsert({
    where: { kind_year_semester: { kind, year, semester } },
    update: { plannedById: session.user.id },
    create: { kind, year, semester, plannedById: session.user.id },
  });

  await logAudit({
    action: "update",
    entity: "meeting",
    target: `${kind === "BUREAU" ? "Bureau" : "Grocomeet"} ${year}, semester ${semester}`,
    summary: `${days.length} moment(en) ingepland${
      keptWithReservations > 0
        ? `; ${keptWithReservations} dag(en) met reservaties bleven staan`
        : ""
    }`,
  });

  revalidateMeeting(kind);
  // Geen stille afloop: wie een dag wegklikte waar al voor besteld is, moet weten
  // dat die dag er nog staat.
  return keptWithReservations > 0 ? saveError("KEPT_WITH_RESERVATIONS") : saveOk();
}

// -----------------------------------------------------------------------------
// Beheer: één moment
// -----------------------------------------------------------------------------

export async function createMeetingAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const kind = parseKind(formData.get("kind"));
  if (!kind) return saveError("INVALID_INPUT");
  const session = await requireMeetingManager(kind);

  const startsAt = parseLocalDateTime(String(formData.get("startsAt") ?? ""));
  if (!startsAt) return saveError("INVALID_DATE");

  const location = String(formData.get("location") ?? "").trim() || null;
  const year = Number(formData.get("year"));

  let created;
  try {
    created = await prisma.meeting.create({
      data: {
        kind,
        year: Number.isInteger(year) ? year : currentWorkingYear(startsAt),
        semester: semesterForDate(startsAt),
        slug: await uniqueSlug(kind, startsAt),
        startsAt,
        location,
        createdById: session.user.id,
      },
    });
  } catch (error) {
    if (await isDayTaken(error, kind, startsAt)) return saveError("DAY_TAKEN");
    throw error;
  }

  await logAudit({
    action: "create",
    entity: "meeting",
    entityId: created.id,
    target: meetingLabel(kind, startsAt),
    summary: location ? `in ${location}` : null,
  });

  await linkGrocomeetOrders(created);

  revalidateMeeting(kind);
  return saveOk();
}

/**
 * Theokot kan de extern bestelde broodjes niet terugnemen, ook niet met de
 * bureauvoorraad (big bureau uitzetten).
 */
class ExternalLeftError extends Error {
  constructor() {
    super("EXTERNAL_LEFT");
  }
}

/**
 * Uur, plaats, opening, toelichting, de aanbodbron en big bureau van één moment.
 *
 * Big bureau mag op elk moment aan, ook wanneer er al besteld is: dan verdeelt
 * `syncMeetingReservations` de bestaande broodjes opnieuw en komt wat boven de
 * limiet valt meteen terug vrij voor studenten. Uitzetten kan enkel wanneer
 * Theokot alle extern bestelde broodjes nog kan leveren, uit de gewone voorraad
 * of de bureauvoorraad; anders zou dat stilletjes meer van de voorraad nemen dan
 * er is.
 */
export async function saveMeetingAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const id = String(formData.get("meetingId") ?? "");
  const meeting = await prisma.meeting.findUnique({ where: { id } });
  if (!meeting) return saveError("NOT_FOUND");
  await requireMeetingManager(meeting.kind);
  const nl = formData.get("locale") !== "en";

  const startsAt = parseLocalDateTime(String(formData.get("startsAt") ?? ""));
  if (!startsAt) return saveError("INVALID_DATE");
  const opensAt = parseLocalDateTime(String(formData.get("opensAt") ?? ""));
  const useTheokot = formData.get("useTheokot") === "on";
  const friendsBureau = meeting.kind === "BUREAU" && formData.get("friendsBureau") === "on";

  let theokotLimit: number | null = null;
  if (meeting.kind === "BUREAU" && useTheokot && formData.get("bigBureau") === "on") {
    const raw = String(formData.get("theokotLimit") ?? "").trim();
    const limit = Number(raw);
    if (raw === "" || !Number.isInteger(limit) || limit < 0) return saveError("INVALID_LIMIT");
    theokotLimit = limit;
  }
  const wasBig = isBigBureau(meeting);
  const isBig = isBigBureau({ kind: meeting.kind, useTheokot, theokotLimit });
  // Een eigen aanbod maakt elk Theokot-broodje sowieso ongeldig; dan valt er
  // niets terug te geven.
  const releasing = wasBig && !isBig && useTheokot;

  try {
    await withSerializableTransaction(async (tx) => {
      await tx.meeting.update({
        where: { id },
        data: {
          startsAt,
          year: currentWorkingYear(startsAt),
          semester: semesterForDate(startsAt),
          location: String(formData.get("location") ?? "").trim() || null,
          opensAt,
          useTheokot,
          theokotLimit,
          friendsBureau,
          noteNl: String(formData.get("noteNl") ?? "").trim() || null,
          noteEn: String(formData.get("noteEn") ?? "").trim() || null,
        },
      });
      if (releasing && (await releaseBigBureau(tx, id)) > 0) throw new ExternalLeftError();
    });
  } catch (error) {
    if (error instanceof ExternalLeftError) return saveError("EXTERNAL_LEFT");
    if (await isDayTaken(error, meeting.kind, startsAt)) return saveError("DAY_TAKEN");
    throw error;
  }

  const changes = [
    meeting.startsAt.getTime() === startsAt.getTime()
      ? "plaats, opening of toelichting gewijzigd"
      : `verplaatst vanaf ${meetingLabel(meeting.kind, meeting.startsAt)}`,
  ];
  if (meeting.theokotLimit !== theokotLimit) {
    changes.push(
      theokotLimit === null
        ? "big bureau uitgezet: alle broodjes weer van Theokot"
        : `big bureau: Theokot levert de eerste ${theokotLimit} broodje(s)`,
    );
  }
  if (meeting.friendsBureau !== friendsBureau) {
    changes.push(friendsBureau ? "vriendjesbureau aangezet" : "vriendjesbureau uitgezet");
  }
  await logAudit({
    action: "update",
    entity: "meeting",
    entityId: id,
    target: meetingLabel(meeting.kind, startsAt),
    summary: changes.join("; "),
  });

  // Een ander uur betekent een andere verkoopdag, en een omgeschakeld aanbod
  // betekent een ander lijstje broodjes: allebei kunnen bestaande reservaties
  // onmogelijk maken. Bij een big bureau verdeelt dit ook de broodjes opnieuw.
  await syncMeetingReservations(id);
  revalidateMeeting(meeting.kind, meeting.slug);

  // Met een eigen aanbod is er niets van Theokot meer om over te zeggen.
  if (meeting.theokotLimit === theokotLimit || !useTheokot) return saveOk();
  // Wie big bureau aanzet terwijl er al besteld is, moet meteen zien wat dat deed.
  if (!isBig) {
    return saveOk(
      nl
        ? "Big bureau staat uit: alle broodjes komen weer van Theokot."
        : "Big bureau is off: all sandwiches come from Theokot again.",
    );
  }
  const split = await supplySplit(id);
  return saveOk(
    nl
      ? `Big bureau staat aan: ${split.theokot} broodje(s) van Theokot, ${split.external} extern te bestellen.`
      : `Big bureau is on: ${split.theokot} sandwich(es) from Theokot, ${split.external} to order externally.`,
  );
}

/** Hoeveel broodjes van een moment van Theokot komen en hoeveel extern. */
async function supplySplit(meetingId: string): Promise<{ theokot: number; external: number }> {
  const rows = await prisma.meetingReservation.groupBy({
    by: ["external"],
    where: { meetingId, status: "ACTIVE", itemNameNl: { not: null } },
    _count: { _all: true },
  });
  return {
    theokot: rows.find((row) => !row.external)?._count._all ?? 0,
    external: rows.find((row) => row.external)?._count._all ?? 0,
  };
}

/** Void, zodat `DeleteIconButton` deze rechtstreeks kan aanroepen. */
export async function deleteMeetingAction(formData: FormData): Promise<void> {
  const id = String(formData.get("meetingId") ?? "");
  const meeting = await prisma.meeting.findUnique({ where: { id } });
  if (!meeting) return;
  await requireMeetingManager(meeting.kind);

  await prisma.meeting.delete({ where: { id } });
  await logAudit({
    action: "delete",
    entity: "meeting",
    entityId: id,
    target: meetingLabel(meeting.kind, meeting.startsAt),
    summary: "het moment en alle reservaties erop zijn weg",
  });
  revalidateMeeting(meeting.kind, meeting.slug);

  // Vanop de pagina van de vergadering zelf: die bestaat nu niet meer, dus terug
  // naar de lijst. Enkel een pad binnen het eigen beheer, geen open redirect.
  const redirectTo = String(formData.get("redirectTo") ?? "");
  const listPath = adminPath(meeting.kind);
  if (redirectTo === listPath || redirectTo === `/en${listPath}`) redirect(redirectTo);
}

/**
 * Het eigen aanbod van een moment (lasagne, broodjes van een bakker). Rijen komen
 * als `option-<i>-{id,nameNl,nameEn,price}` plus `optionCount`.
 */
export async function saveMeetingOptionsAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const id = String(formData.get("meetingId") ?? "");
  const meeting = await prisma.meeting.findUnique({ where: { id }, include: { options: true } });
  if (!meeting) return saveError("NOT_FOUND");
  await requireMeetingManager(meeting.kind);

  const count = Number(formData.get("optionCount")) || 0;
  const keepIds = new Set<string>();

  for (let i = 0; i < count; i += 1) {
    const nameNl = String(formData.get(`option-${i}-nameNl`) ?? "").trim();
    if (!nameNl) continue;
    const optionId = String(formData.get(`option-${i}-id`) ?? "");
    const data = {
      nameNl,
      nameEn: String(formData.get(`option-${i}-nameEn`) ?? "").trim() || null,
      priceCents: euroToCents(formData.get(`option-${i}-price`)) ?? 0,
      order: i,
    };
    if (optionId) {
      keepIds.add(optionId);
      await prisma.meetingOption.update({ where: { id: optionId }, data });
    } else {
      const created = await prisma.meetingOption.create({ data: { ...data, meetingId: id } });
      keepIds.add(created.id);
    }
  }

  for (const option of meeting.options) {
    if (!keepIds.has(option.id)) await prisma.meetingOption.delete({ where: { id: option.id } });
  }

  await logAudit({
    action: "update",
    entity: "meeting",
    entityId: id,
    target: meetingLabel(meeting.kind, meeting.startsAt),
    summary: `aanbod aangepast naar ${keepIds.size} keuze(s)`,
  });

  // Een geschrapte keuze maakt de reservaties die erop stonden ongeldig.
  await syncMeetingReservations(id);
  revalidateMeeting(meeting.kind, meeting.slug);
  return saveOk();
}

/** "2,60" / "2.60" / "€2,60" -> 260 eurocent. Null bij ongeldige invoer. */
function euroToCents(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[€\s]/g, "").replace(",", ".");
  if (cleaned === "") return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

/** De drankkeuze en -prijs, gedeeld door alle momenten. */
export async function saveMeetingDrinksAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const kind = parseKind(formData.get("kind"));
  if (!kind) return saveError("INVALID_INPUT");
  await requireMeetingManager(kind);

  const items = String(formData.get("items") ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (items.length === 0) return saveError("NO_DRINKS");

  const priceCents = euroToCents(formData.get("price"));
  if (priceCents === null) return saveError("INVALID_PRICE");

  const value = { priceCents, items };
  await prisma.setting.upsert({
    where: { key: "meetings.drinks" },
    update: { value },
    create: { key: "meetings.drinks", value },
  });

  await logAudit({
    action: "update",
    entity: "meeting",
    target: "Drankaanbod",
    summary: `${items.length} drank(en) aan ${(priceCents / 100).toFixed(2)} euro`,
  });

  revalidateAdmin("GROCOMEET");
  revalidateAdmin("BUREAU");
  revalidateMeeting(kind);
  return saveOk();
}

/** Vinkt af dat iemand zijn broodje en drankje betaald heeft (enkel de GM). */
export async function toggleReservationPaidAction(formData: FormData): Promise<void> {
  const id = String(formData.get("reservationId") ?? "");
  const reservation = await prisma.meetingReservation.findUnique({
    where: { id },
    include: { meeting: { select: { kind: true } } },
  });
  if (!reservation) return;
  const session = await requireMeetingManager(reservation.meeting.kind);

  await prisma.meetingReservation.update({
    where: { id },
    data: reservation.paidAt
      ? { paidAt: null, paidById: null }
      : { paidAt: new Date(), paidById: session.user.id },
  });

  const buyer = await prisma.user.findUnique({
    where: { id: reservation.userId },
    select: { name: true },
  });
  await logAudit({
    action: "update",
    entity: "meetingReservation",
    entityId: id,
    target: buyer?.name ?? reservation.userId,
    summary: reservation.paidAt ? "afgevinkt als niet betaald" : "afgevinkt als betaald",
  });

  revalidateAdmin(reservation.meeting.kind);
}

/**
 * Idem voor wat een groco zelf bij Theokot bestelde en in de doos van de GM
 * meeging: dat wordt niet aan de balie betaald, maar bij de grocomeet.
 */
export async function toggleGrocomeetOrderPaidAction(formData: FormData): Promise<void> {
  await requireMeetingManager("GROCOMEET");
  const id = String(formData.get("orderId") ?? "");
  const order = await prisma.theokotOrder.findUnique({
    where: { id },
    select: { grocomeetId: true, grocomeetPaidAt: true, user: { select: { name: true } } },
  });
  if (!order?.grocomeetId) return;

  await prisma.theokotOrder.update({
    where: { id },
    data: { grocomeetPaidAt: order.grocomeetPaidAt ? null : new Date() },
  });

  await logAudit({
    action: "update",
    entity: "theokotOrder",
    entityId: id,
    target: order.user.name,
    summary: order.grocomeetPaidAt
      ? "Theokot-bestelling voor de grocomeet afgevinkt als niet betaald"
      : "Theokot-bestelling voor de grocomeet afgevinkt als betaald",
  });

  revalidateAdmin("GROCOMEET");
}

/**
 * Vinkt alles af wat iemand nog openstaan heeft over het werkingsjaar: zijn
 * broodjes en drankjes van elke grocomeet, en wat hij bij Theokot bestelde voor
 * in de doos. Een groco betaalt zijn schuld in één keer, niet per vergadering;
 * per vergadering afvinken (op de vergadering zelf) blijft voor wie dat wil.
 *
 * Dezelfde rijen als `loadGrocomeetDebts`: enkel wat geld kost en nog niet
 * betaald is.
 */
export async function settleGrocomeetDebtAction(formData: FormData): Promise<SaveState> {
  const session = await requireMeetingManager("GROCOMEET");
  const userId = String(formData.get("userId") ?? "");
  if (!userId) return saveError("NOT_FOUND");
  const year = currentWorkingYear();
  const now = new Date();

  const [reservations, orders, user] = await Promise.all([
    prisma.meetingReservation.updateMany({
      where: {
        userId,
        status: "ACTIVE",
        paidAt: null,
        meeting: { kind: "GROCOMEET", year },
        OR: [{ itemNameNl: { not: null } }, { drinkName: { not: null } }],
      },
      data: { paidAt: now, paidById: session.user.id },
    }),
    prisma.theokotOrder.updateMany({
      where: {
        userId,
        status: { in: ["RESERVED", "PICKED_UP"] },
        grocomeetPaidAt: null,
        grocomeet: { kind: "GROCOMEET", year },
      },
      data: { grocomeetPaidAt: now },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);

  const count = reservations.count + orders.count;
  if (count > 0) {
    await logAudit({
      action: "update",
      entity: "meetingReservation",
      target: user?.name ?? userId,
      summary: `volledige grocomeet-schuld afgevinkt als betaald (${count} ${count === 1 ? "bestelling" : "bestellingen"})`,
    });
  }

  revalidateAdmin("GROCOMEET");
  return saveOk();
}

// -----------------------------------------------------------------------------
// Reserveren
// -----------------------------------------------------------------------------

/**
 * Bewaart de keuze van één persoon voor één moment: een broodje, een drankje,
 * allebei of geen van beide (dan verdwijnt de reservatie).
 *
 * De prijzen worden hier vastgeklikt: wat de catalogus later doet met haar
 * prijzen, mag een openstaande schuld niet veranderen. Het broodje gaat binnen
 * dezelfde transactie van de voorraad af als de bestellingen van studenten.
 */
export async function saveMeetingReservationAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const meetingId = String(formData.get("meetingId") ?? "");
  const meeting = await prisma.meeting.findUnique({
    where: { id: meetingId },
    include: { options: { orderBy: { order: "asc" } } },
  });
  if (!meeting) return saveError("NOT_FOUND");

  const session =
    meeting.kind === "GROCOMEET" ? await requirePermission("grocomeet.reserve") : await requireSession();
  const userId = session.user.id;

  const theokotSession = await sessionForMeeting(meeting);
  const now = new Date();
  const state = meetingWindowState(meeting, theokotSession, now);
  if (state === "UPCOMING") return saveError("NOT_OPEN_YET");
  if (state === "CLOSED") return saveError("CLOSED");

  const choiceKey = String(formData.get("choice") ?? "");
  const drinkName = String(formData.get("drink") ?? "").trim();
  const comment =
    meeting.kind === "BUREAU" ? String(formData.get("comment") ?? "").trim() || null : null;
  // Herkomst van een bureau-inschrijving, enkel voor een nieuwe rij (zie de
  // `create` hieronder). Opnieuw gesaniteerd: een hidden field is aan te
  // passen. Leeg wordt "direct" en geen `null`: `null` is voorbehouden voor
  // inschrijvingen van voor de meting, en wie instuurt voor de browser de
  // herkomst las, is wel gemeten.
  const origin =
    meeting.kind === "BUREAU"
      ? {
          source: sanitizeSourceKey(formData.get("source")) ?? "direct",
          sourceCampaign: sanitizeSourceKey(formData.get("sourceCampaign")),
        }
      : {};

  // Vriendjesbureau: enkel een student van de faculteit kan een vriendje
  // meenemen of er een zijn. Die status staat niet in de sessie, dus één lezing,
  // en enkel wanneer de vraag er is.
  const asksFriend = meeting.kind === "BUREAU" && meeting.friendsBureau;
  const facultyStudent = asksFriend
    ? ((await prisma.user.findUnique({ where: { id: userId }, select: { firwStudent: true } }))?.firwStudent ??
      false)
    : false;
  const friendRole = friendRoleFromForm(formData.get("friendRole"), {
    kind: meeting.kind,
    friendsBureau: meeting.friendsBureau,
    facultyStudent,
  });

  const drinks = await getMeetingDrinks();
  if (drinkName && !drinks.items.includes(drinkName)) return saveError("UNKNOWN_DRINK");

  const offering = await offeringForMeeting(meeting, theokotSession);
  const choice = choiceKey ? offering.find((option) => option.key === choiceKey) : undefined;
  if (choiceKey && !choice) return saveError("UNKNOWN_CHOICE");

  // Bij een big bureau is er nooit iets uitverkocht: de volgorde van inschrijven
  // beslist of het broodje van Theokot komt of extern besteld wordt.
  const bigBureau = isBigBureau(meeting);
  // Is het broodje voor studenten op, dan kan een bureau nog uit de
  // bureauvoorraad putten: Theokot maakt die bovenop het aanbod.
  const extraSandwiches = bureauStockFor(meeting, await getBureauStock());

  // Niets besteld is geen lege bestelling maar een inschrijving: wie komt zonder
  // broodje of drankje hoort even goed op de aanwezigheidslijst, en zijn
  // opmerking hoort bij het beheer te raken. Uitschrijven gebeurt met "Inschrijving
  // annuleren" (`cancelMeetingReservationAction`), niet door alles op "geen" te
  // zetten: dat wiste hier de inschrijving en gaf toch een groene toast.

  try {
    await withSerializableTransaction(async (tx) => {
      let extra = false;
      if (!bigBureau && choice?.sessionItemId && theokotSession) {
        const used = await usageForSessionItemsTx(tx, theokotSession.id);
        const item = theokotSession.items.find((row) => row.id === choice.sessionItemId);
        const existing = await tx.meetingReservation.findUnique({
          where: { meetingId_userId: { meetingId, userId } },
          select: { sessionItemId: true, status: true, extra: true },
        });
        // De eigen, nog actieve reservatie op ditzelfde broodje telt al mee in
        // `used`; anders kan niemand zijn eigen keuze bevestigen bij het laatste
        // exemplaar. Een eigen broodje uit de bureauvoorraad zit niet in `used`.
        const ownAlreadyCounted =
          existing?.status === "ACTIVE" && existing.sessionItemId === choice.sessionItemId && !existing.extra
            ? 1
            : 0;
        const taken = (used.get(choice.sessionItemId) ?? 0) - ownAlreadyCounted;
        if (item) {
          const supply = chooseBureauSupply({
            stockLeft: item.quantity - taken,
            extraTaken:
              extraSandwiches > 0
                ? await extraSandwichesTaken(meetingId, { exceptUserId: userId, db: tx })
                : 0,
            extraSandwiches,
          });
          if (supply === "SOLD_OUT") throw new Error("SOLD_OUT");
          extra = supply === "EXTRA";
        }
      }

      const data = {
        status: "ACTIVE" as const,
        itemNameNl: choice?.nameNl ?? null,
        itemNameEn: choice?.nameEn ?? null,
        itemPriceCents: choice?.priceCents ?? 0,
        productId: choice?.productId ?? null,
        optionId: choice?.optionId ?? null,
        // Bij een big bureau zet de verdeling hieronder dit broodje bij Theokot
        // of bij de externe bestelling.
        sessionItemId: bigBureau ? null : choice?.sessionItemId ?? null,
        external: false,
        extra,
        drinkName: drinkName || null,
        drinkPriceCents: drinkName ? drinks.priceCents : 0,
        comment,
        // Zonder vraag blijft wat er stond (zie `friendRoleFromForm`).
        ...(friendRole === undefined ? {} : { friendRole }),
        invalidatedAt: null,
        invalidatedReason: null,
      };

      // De herkomst gaat enkel in `create`: wie later zijn broodje wijzigt via
      // een andere link, overschrijft niet langs waar hij eerst binnenkwam.
      await tx.meetingReservation.upsert({
        where: { meetingId_userId: { meetingId, userId } },
        update: data,
        create: { ...data, ...origin, meetingId, userId },
      });
      if (bigBureau) await rebalanceMeetingSupply(tx, meetingId);
    });
  } catch (error) {
    if (error instanceof Error && error.message === "SOLD_OUT") return saveError("SOLD_OUT");
    throw error;
  }

  revalidateMeeting(meeting.kind, meeting.slug);
  return saveOk();
}

/** Haalt de eigen reservatie weg (broodje noch drankje). Void voor `DeleteButton`. */
export async function cancelMeetingReservationAction(formData: FormData): Promise<void> {
  const meetingId = String(formData.get("meetingId") ?? "");
  const meeting = await prisma.meeting.findUnique({ where: { id: meetingId } });
  if (!meeting) return;

  const session =
    meeting.kind === "GROCOMEET" ? await requirePermission("grocomeet.reserve") : await requireSession();

  const theokotSession = await sessionForMeeting(meeting);
  if (new Date() >= meetingCloseAt(meeting, theokotSession)) return;

  if (isBigBureau(meeting)) {
    // Een vrijgekomen Theokot-broodje gaat naar de eerstvolgende die extern stond.
    await withSerializableTransaction(async (tx) => {
      await tx.meetingReservation.deleteMany({ where: { meetingId, userId: session.user.id } });
      await rebalanceMeetingSupply(tx, meetingId);
    });
  } else {
    await prisma.meetingReservation.deleteMany({ where: { meetingId, userId: session.user.id } });
  }
  revalidateMeeting(meeting.kind, meeting.slug);
}

const PROMOTION_LABEL_MAX = 120;
/**
 * Zo ver voor het bureau mag een reclamemoment liggen. Een bureau opent een
 * paar weken op voorhand; een moment dat verder ligt, is bijna altijd een
 * verkeerd jaartal, en dat zou de lijn op de tab Statistieken maanden naar
 * achter oprekken.
 */
const PROMOTION_MAX_DAYS_BEFORE = 60;

/** De keuze "Iets anders..." in het logboek; dan telt `sourceCustom`. */
const OTHER_PROMOTION_SOURCE = "__other";

function revalidateBureauStats() {
  revalidatePath("/admin/bureau/statistieken");
  revalidatePath("/en/admin/bureau/statistieken");
}

/**
 * Een reclamemoment noteren bij een bureau: wanneer een mail vertrok of een
 * story online kwam. Verschijnt als markering op de cumulatieve lijn van
 * /admin/bureau/statistieken. Het kanaal en de naam zijn optioneel en worden
 * opgeschoond zoals de herkomst van een inschrijving, zodat ze naast elkaar
 * te leggen zijn.
 */
export async function addMeetingPromotionAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const meetingId = String(formData.get("meetingId") ?? "");
  const meeting = await prisma.meeting.findUnique({ where: { id: meetingId } });
  if (!meeting || meeting.kind !== "BUREAU") return saveError("NOT_FOUND");
  const session = await requireMeetingManager(meeting.kind);

  const at = parseLocalDateTime(String(formData.get("at") ?? ""));
  if (!at) return saveError("INVALID_DATE");
  const earliest = new Date(
    Math.min(meeting.startsAt.getTime(), meeting.opensAt?.getTime() ?? Infinity) -
      PROMOTION_MAX_DAYS_BEFORE * 86_400_000,
  );
  // Ten laatste op de dag van het bureau: wat erna komt, verandert niets meer.
  const latest = new Date(meeting.startsAt.getTime() + 86_400_000);
  if (at < earliest || at > latest) return saveError("DATE_OUT_OF_RANGE");
  const label = String(formData.get("label") ?? "").trim();
  if (!label) return saveError("LABEL_REQUIRED");
  if (label.length > PROMOTION_LABEL_MAX) return saveError("LABEL_TOO_LONG");

  await prisma.meetingPromotion.create({
    data: {
      meetingId,
      at,
      label,
      source:
        formData.get("source") === OTHER_PROMOTION_SOURCE
          ? sanitizeSourceKey(formData.get("sourceCustom"))
          : sanitizeSourceKey(formData.get("source")),
      sourceCampaign: sanitizeSourceKey(formData.get("sourceCampaign")),
      createdById: session.user.id,
    },
  });
  revalidateBureauStats();
  return saveOk();
}

/** Een genoteerd reclamemoment weghalen; de inschrijvingen blijven staan. */
export async function deleteMeetingPromotionAction(formData: FormData): Promise<SaveState> {
  const id = String(formData.get("promotionId") ?? "");
  const promotion = await prisma.meetingPromotion.findUnique({
    where: { id },
    include: { meeting: { select: { kind: true } } },
  });
  if (!promotion) return saveError("NOT_FOUND");
  await requireMeetingManager(promotion.meeting.kind);

  await prisma.meetingPromotion.delete({ where: { id } });
  revalidateBureauStats();
  return saveOk();
}
