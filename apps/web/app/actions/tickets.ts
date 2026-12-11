"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath, updateTag } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { prisma } from "@vtk/db";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { requirePermission, requireSession } from "@/lib/session";
import { acceptsAccountingCode } from "@/lib/accounting/codes";
import {
  canCreateTicketEventForGroup,
  requireTicketEventCapability,
} from "@/lib/ticketing/authorization";
import { parseEuroAmount } from "@/lib/ticketing/money";
import { MAX_NON_MEMBER_DELAY_MINUTES } from "@/lib/ticketing/presale";
import { newPresaleToken } from "@/lib/ticketing/presaleLink";
import { newPrivateToken } from "@/lib/ticketing/privateLink";
import { NEWS_TAG } from "@/lib/news/load";
import { markPaymentRefundedManually } from "@/lib/ticketing/orders";
import { fetchBancontactRefundAccount } from "@/lib/ticketing/refundAccount";
import { requestTicketRefund } from "@/lib/ticketing/refunds";
import { voidTicketWithoutRefund } from "@/lib/ticketing/voidTicket";
import {
  ATTENDEE_MESSAGE,
  TICKET_CANCELLED,
  TICKET_CHANGED,
  type AttendeeMessagePayload,
  type TicketCancelledPayload,
  type TicketChangedPayload,
} from "@/lib/ticketing/outbox";
import { issueManualTicket, ManualTicketError } from "@/lib/ticketing/orders";
import { queueConfirmationResend } from "@/lib/ticketing/resendConfirmation";
import { CHANGE_TYPE_ERRORS, changeTicketType } from "@/lib/ticketing/changeTicketType";
import { pickRecipients } from "@/lib/ticketing/attendeeRecipients";
import { recipientCandidates } from "@/lib/ticketing/attendeeRecipientsServer";
import { parseAttendeeGroup, type AttendeeGroup } from "@/lib/ticketing/attendeeGroups";
import { slugify } from "@/lib/ticketing/slug";
import { ticketColorKey } from "@/lib/ticketing/ticketColors";
import { geocodeAddress } from "@/lib/ticketing/geocode";
import { localDateTimeToUtc } from "@/lib/ticketing/time";
import { withSerializableTransaction } from "@/lib/ticketing/transactions";
import {
  parseTicketDesignDraft,
  readTicketDesignSettings,
  ticketDesignSettingsWith,
  type TicketDesignDraft,
} from "@/lib/ticketing/design";
import { logAudit } from "@/lib/audit";
import { deleteObject } from "@vtk/storage";
import { readImageField, resolveImageKey } from "@/lib/imageField";
import { readImageFocus } from "@/lib/imageFocus";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import { TICKET_TERMS_SETTING_KEY } from "@/lib/ticketing/terms";
import { ticketAudienceFrom, ticketAudienceLabel, type TicketAudience } from "@/lib/ticketing/audience";
import { getTicketEventTemplate } from "@/lib/ticketing/templateStore";
import { ticketCodeToWrite } from "@/lib/inkomsten/ticketCodes";
import {
  applyTicketTemplateType,
  defaultTicketPool,
  parseTicketSetup,
  ticketPoolCode,
} from "@/lib/ticketing/templates";

const localeSchema = z.enum(["nl", "en"]);

/**
 * Een checkbox uit een formulier. De verborgen "false" staat vóór de checkbox in
 * de markup, zodat een uitgevinkt vakje toch een waarde meestuurt; daarom kijken
 * we naar alle waarden en niet enkel naar de eerste.
 */
function checkboxValue(formData: FormData, name: string): boolean {
  return formData.getAll(name).some((entry) => entry === "on" || entry === "true");
}
const roleSchema = z.enum(["OWNER", "MANAGER", "FINANCE", "SCANNER", "REPORTER"]);
const statusSchema = z.enum([
  "DRAFT",
  "PUBLISHED",
  "SALES_PAUSED",
  "SALES_CLOSED",
  "CANCELLED",
  "ARCHIVED",
]);

export type TicketEventFormActionState = {
  status: "idle" | "success" | "error";
  code?: string;
  /** De Nederlandse zin van `parseTicketSetup`, die zegt welke rij en wat. */
  detail?: string;
};

/** Een ticketrij die niet klopt, met de zin die zegt welke en waarom. */
class InvalidTicketTypesError extends Error {
  constructor(readonly detail: string) {
    super("INVALID_TICKET_TYPES");
  }
}

const EXPECTED_EVENT_FORM_ERRORS = new Set([
  "NO_TICKET_TYPES",
  "GROUP_REQUIRED",
  "FORBIDDEN",
  "INVALID_CALENDAR_EVENT",
  "TITLE_REQUIRED",
  "INVALID_EVENT_DATES",
  "INVALID_SALES_DATES",
  "INVALID_SLUG",
  "SLUG_ALREADY_EXISTS",
  "TICKET_TYPE_REQUIRED_TO_PUBLISH",
  "INVALID_MAXTICKETSPERORDER",
  "INVALID_CAPACITY",
  "INVALID_CONTACTEMAIL",
  "PRESALE_NEEDS_SALES_START",
  "PRESALE_NEEDS_AUDIENCE",
  "LABEL_REQUIRED",
  "INVALID_LABELNL",
  "INVALID_LABELEN",
  "ACCOUNTING_CODE_REQUIRED",
  "INVALID_ACCOUNTING_CODE",
  "REVENUE_CODE_REQUIRED",
]);

/**
 * De boekhoudcode uit het eventformulier. Verplicht: ze gaat vooraan in de
 * betaalinfo bij Mollie en Bancontact (zie `TicketOrder.accountingCode`). Een
 * id die niet meer bestaat, is een pagina die ouder is dan de codelijst.
 */
async function accountingCodeFromForm(formData: FormData) {
  const id = optionalValue(formData, "accountingCodeId");
  if (!id) throw new Error("ACCOUNTING_CODE_REQUIRED");
  const code = await prisma.accountingCode.findUnique({
    where: { id },
    select: { id: true, code: true, name: true },
  });
  if (!code) throw new Error("INVALID_ACCOUNTING_CODE");
  // Een ticketverkoop is een opbrengst; ook een code die er al stond en
  // ondertussen een kostencode is, moet eerst vervangen worden.
  if (!acceptsAccountingCode("revenue", code.code)) throw new Error("REVENUE_CODE_REQUIRED");
  return code;
}

/**
 * Hoe een verkoop op haar kalenderevent staat: op de eventpagina of apart, met
 * welke naam, en of ze eigen uren heeft. Zonder kalenderevent is dat allemaal
 * uit; zie `TicketEvent.onEventPage`.
 *
 * Staan er al andere verkopen van hetzelfde event op de eventpagina, dan is een
 * naam verplicht: de titel komt van het event en is voor elke tab dezelfde.
 */
async function eventPagePlacement(
  formData: FormData,
  calendarEventId: string | null,
  currentEventId: string | null,
) {
  if (!calendarEventId) {
    return { onEventPage: false, ownTimes: false, labelNl: null, labelEn: null };
  }
  const onEventPage = checkboxValue(formData, "onEventPage");
  const labelNl = limitedOptionalValue(formData, "labelNl", 80);
  const labelEn = limitedOptionalValue(formData, "labelEn", 80);
  if (onEventPage && !labelNl) {
    const others = await prisma.ticketEvent.count({
      where: {
        calendarEventId,
        onEventPage: true,
        ...(currentEventId ? { id: { not: currentEventId } } : {}),
      },
    });
    if (others > 0) throw new Error("LABEL_REQUIRED");
  }
  return { onEventPage, ownTimes: checkboxValue(formData, "ownTimes"), labelNl, labelEn };
}

function value(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

/** Het woord dat in de auditlijn staat; de UI vertaalt zelf. */
function ticketAudienceAuditLabel(audience: TicketAudience): string {
  if (audience === "PUBLIC") return "publiek";
  return ticketAudienceLabel(audience, "nl").toLowerCase();
}

/**
 * De ledenprijs uit het formulier: null wanneer het veld leeg is of het ticket
 * niet voor iedereen is (dan is er geen gewone prijs om naast te staan, zie
 * `ticketTypeMemberPrice`). Een ledenprijs die niet lager ligt dan de gewone,
 * is geen ledenprijs.
 */
function memberPriceFromForm(
  formData: FormData,
  audience: TicketAudience,
  unitPriceCents: number,
): { ok: true; cents: number | null } | { ok: false; code: "INVALID_AMOUNT" | "MEMBER_PRICE_NOT_LOWER" } {
  const raw = String(formData.get("memberPrice") ?? "").trim();
  if (audience !== "PUBLIC" || raw === "") return { ok: true, cents: null };
  let cents: number;
  try {
    cents = parseEuroAmount(raw);
  } catch {
    return { ok: false, code: "INVALID_AMOUNT" };
  }
  if (cents >= unitPriceCents) return { ok: false, code: "MEMBER_PRICE_NOT_LOWER" };
  return { ok: true, cents };
}

/**
 * De ereledenprijs uit het formulier: uitgevinkt is geen ereledenprijs,
 * aangevinkt standaard 0 (gratis). Ze mag niet hoger liggen dan de gewone
 * prijs: anders koopt een erelid per ongeluk duurder dan zijn vrienden. Gelijk
 * mag wel, zodat een gratis ticket ook een gratis erelidticket kan hebben.
 */
function honoraryPriceFromForm(
  formData: FormData,
  unitPriceCents: number,
): { ok: true; cents: number | null } | { ok: false; code: "INVALID_AMOUNT" | "HONORARY_PRICE_TOO_HIGH" } {
  if (formData.get("honoraryPriceOn") !== "true") return { ok: true, cents: null };
  const raw = String(formData.get("honoraryPrice") ?? "").trim();
  if (raw === "") return { ok: true, cents: 0 };
  let cents: number;
  try {
    cents = parseEuroAmount(raw);
  } catch {
    return { ok: false, code: "INVALID_AMOUNT" };
  }
  if (cents > unitPriceCents) return { ok: false, code: "HONORARY_PRICE_TOO_HIGH" };
  return { ok: true, cents };
}

/**
 * Hoe lang niet-leden na de leden wachten, in minuten (het formulier rekent
 * uren en minuten al om). Enkel bij "leden en niet-leden", en enkel met een
 * verkoopstart om van af te tellen: zonder start staat de verkoop al voor
 * iedereen open, en een wachttijd die stil niets doet is erger dan een melding.
 */
function nonMemberDelayFromForm(
  formData: FormData,
  audience: TicketAudience,
  salesStart: Date | null,
):
  | { ok: true; minutes: number | null }
  | { ok: false; code: "INVALID_NON_MEMBER_DELAY" | "NON_MEMBER_DELAY_NEEDS_START" } {
  const raw = String(formData.get("nonMemberDelayMinutes") ?? "").trim();
  if (audience !== "PUBLIC" || raw === "") return { ok: true, minutes: null };
  const minutes = Number(raw);
  if (!Number.isSafeInteger(minutes) || minutes < 0 || minutes > MAX_NON_MEMBER_DELAY_MINUTES) {
    return { ok: false, code: "INVALID_NON_MEMBER_DELAY" };
  }
  if (minutes === 0) return { ok: true, minutes: null };
  if (!salesStart) return { ok: false, code: "NON_MEMBER_DELAY_NEEDS_START" };
  return { ok: true, minutes };
}

function optionalValue(formData: FormData, key: string): string | null {
  return value(formData, key) || null;
}

function limitedValue(formData: FormData, key: string, maxLength: number): string {
  const raw = value(formData, key);
  if (raw.length > maxLength) throw new Error(`INVALID_${key.toUpperCase()}`);
  return raw;
}

function limitedOptionalValue(formData: FormData, key: string, maxLength: number): string | null {
  return limitedValue(formData, key, maxLength) || null;
}

function emailValue(formData: FormData, key: string): string | null {
  const raw = limitedOptionalValue(formData, key, 320);
  if (!raw) return null;
  return z.string().email().parse(raw.toLowerCase());
}

function dateValue(formData: FormData, key: string, required = false): Date | null {
  const raw = value(formData, key);
  if (!raw && !required) return null;
  if (!raw) throw new Error(`INVALID_${key.toUpperCase()}`);
  try {
    return localDateTimeToUtc(raw);
  } catch {
    throw new Error(`INVALID_${key.toUpperCase()}`);
  }
}

function integerValue(formData: FormData, key: string, fallback: number): number {
  const parsed = Number.parseInt(value(formData, key), 10);
  return Number.isSafeInteger(parsed) ? parsed : fallback;
}

function boundedIntegerValue(
  formData: FormData,
  key: string,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  const raw = value(formData, key);
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`INVALID_${key.toUpperCase()}`);
  }
  return parsed;
}

/**
 * De voorverkoop uit het formulier, in minuten.
 *
 * Het formulier vraagt een getal en een eenheid (uren of dagen); de database
 * bewaart minuten, zodat er maar één grootheid is om mee te rekenen. Leeg of 0
 * betekent geen voorverkoop.
 */
function presaleLeadMinutesValue(formData: FormData): number | null {
  const raw = value(formData, "presaleLeadValue");
  if (!raw) return null;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error("INVALID_PRESALELEADVALUE");
  if (parsed === 0) return null;
  const perUnit = value(formData, "presaleLeadUnit") === "days" ? 1_440 : 60;
  const minutes = parsed * perUnit;
  // Een jaar is ruim genoeg voor elke voorverkoop en houdt een typfout
  // ("100 dagen" i.p.v. "10") uit de database.
  if (minutes > 365 * 1_440) throw new Error("INVALID_PRESALELEADVALUE");
  return minutes;
}

/**
 * De voorverkoop zoals het eventformulier ze meestuurt, gecontroleerd tegen de
 * verkoopstart. Gedeeld door aanmaken en bewerken: een voorverkoop zonder
 * verkoopstart of zonder iemand die erin mag, is bij allebei even zinloos.
 */
function presaleFromForm(formData: FormData, salesStartAt: Date | null) {
  const presaleLeadMinutes = presaleLeadMinutesValue(formData);
  const presalePraesidium = checkboxValue(formData, "presalePraesidium");
  const presaleHelpers = checkboxValue(formData, "presaleHelpers");
  // Een formulier van voor dit vinkje stuurt het veld niet mee; dan blijft de
  // standaard (aan) staan in plaats van stil uit te vallen.
  const presaleHonorary = formData.has("presaleHonorary")
    ? checkboxValue(formData, "presaleHonorary")
    : true;
  const presaleGroupIds = [
    ...new Set(formData.getAll("presaleGroupIds").map((entry) => String(entry)).filter(Boolean)),
  ];
  if (presaleLeadMinutes !== null) {
    // Een voorverkoop is een duur vóór de verkoopstart; zonder die start staat
    // de verkoop al voor iedereen open en is er niets om vroeger te zetten.
    if (!salesStartAt) throw new Error("PRESALE_NEEDS_SALES_START");
    if (!presalePraesidium && !presaleHelpers && !presaleHonorary && presaleGroupIds.length === 0) {
      throw new Error("PRESALE_NEEDS_AUDIENCE");
    }
  }
  return { presaleLeadMinutes, presalePraesidium, presaleHelpers, presaleHonorary, presaleGroupIds };
}

function codeFrom(input: string): string {
  return slugify(input).replace(/-/g, "_").toUpperCase().slice(0, 48) || randomBytes(4).toString("hex").toUpperCase();
}

function localePath(locale: "nl" | "en", path: string): string {
  return `${locale === "en" ? "/en" : ""}${path}`;
}

function coordinateValue(formData: FormData, field: string, bound: number): number | null {
  const parsed = Number.parseFloat(String(formData.get(field) ?? ""));
  return Number.isFinite(parsed) && Math.abs(parsed) <= bound ? parsed : null;
}

/** Het adresveld is optioneel en dient enkel om coördinaten te krijgen voor de
 * geofence op een walletticket; de zichtbare locatienaam blijft vrije tekst
 * ("Theokot"). Mislukt het opzoeken, dan bewaren we het adres zonder
 * coördinaten (geen geofence) in plaats van de opslag te laten falen. */
async function resolveLocationGeo(
  formData: FormData,
  event: { locationAddress: string | null; locationLatitude: number | null; locationLongitude: number | null }
): Promise<{ locationAddress: string | null; locationLatitude: number | null; locationLongitude: number | null }> {
  const next = limitedOptionalValue(formData, "locationAddress", 300)?.trim() || null;
  if (!next) return { locationAddress: null, locationLatitude: null, locationLongitude: null };

  // De adreskiezer stuurt de coördinaten van het aangeklikte adres mee; die
  // komen van dezelfde geocoder en zijn al door de beheerder bevestigd, dus we
  // zoeken niet nog eens op.
  const latitude = coordinateValue(formData, "locationLatitude", 90);
  const longitude = coordinateValue(formData, "locationLongitude", 180);
  if (latitude !== null && longitude !== null) {
    return { locationAddress: next, locationLatitude: latitude, locationLongitude: longitude };
  }

  if (next === event.locationAddress && event.locationLatitude !== null && event.locationLongitude !== null) {
    return {
      locationAddress: next,
      locationLatitude: event.locationLatitude,
      locationLongitude: event.locationLongitude,
    };
  }
  // Vrij ingetypt adres zonder keuze uit de lijst: alsnog proberen op te zoeken.
  const found = await geocodeAddress(next);
  return {
    locationAddress: next,
    locationLatitude: found?.latitude ?? null,
    locationLongitude: found?.longitude ?? null,
  };
}

type TicketBanner = {
  imageKey: string | null;
  imageFocusX: number;
  imageFocusY: number;
  imageCategoryId: string | null;
};

/**
 * De banner uit `TicketBannerField`: een eigen foto, de standaardbanner van een
 * kalenderthema, of geen van beide (dan die van het kalenderevent, zie
 * lib/ticketing/poster.ts). Hoogstens één van de twee blijft staan. Zonder
 * `bannerMode` in het formulier verandert er niets.
 */
async function readTicketBanner(formData: FormData, existing: TicketBanner): Promise<TicketBanner> {
  const mode = value(formData, "bannerMode");
  if (mode === "own") {
    const image = readImageField(formData);
    if (image.kind === "invalid") throw new Error("INVALID_BANNER");
    const imageKey = resolveImageKey(image, existing.imageKey);
    const focus = readImageFocus(formData);
    return { imageKey, imageFocusX: focus.x, imageFocusY: focus.y, imageCategoryId: null };
  }
  if (mode === "category") {
    const imageCategoryId = value(formData, "imageCategoryId");
    // Enkel een thema dat een banner draagt: een doelgroep heeft er geen, en
    // een thema zonder banner zou een ticketevent zonder foto opleveren terwijl
    // het scherm een keuze toonde.
    const category = imageCategoryId
      ? await prisma.calendarCategory.findFirst({
          where: { id: imageCategoryId, audience: null, imageKey: { not: null } },
          select: { id: true },
        })
      : null;
    if (!category) throw new Error("INVALID_BANNER");
    return { imageKey: null, imageFocusX: 0.5, imageFocusY: 0.5, imageCategoryId: category.id };
  }
  if (mode === "inherit") {
    return { imageKey: null, imageFocusX: 0.5, imageFocusY: 0.5, imageCategoryId: null };
  }
  return existing;
}

/** De vervangen of gewiste eigen foto opruimen; mislukt dat, dan is dat geen opslaanfout. */
async function removeReplacedBanner(previous: string | null, next: string | null) {
  if (!previous || previous === next) return;
  try {
    await deleteObject(previous);
  } catch {
    /* ignore */
  }
}

function refreshTicketEvent(locale: "nl" | "en", eventId: string) {
  revalidatePath(localePath(locale, "/admin/tickets"));
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}`));
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/instellingen`));
  revalidatePath(localePath(locale, "/tickets"));
}

export async function saveTicketTermsAction(
  _previousState: SaveState,
  formData: FormData,
): Promise<SaveState> {
  await requirePermission("tickets.manageAll");

  const version = value(formData, "version");
  const bodyNl = String(formData.get("bodyNl") ?? "").trim();
  const bodyEn = String(formData.get("bodyEn") ?? "").trim();
  if (!version || version.length > 80) return saveError("INVALID_VERSION");
  if (!bodyNl || !bodyEn || bodyNl.length > 100_000 || bodyEn.length > 100_000) {
    return saveError("INVALID_CONTENT");
  }

  const terms = { version, bodyNl, bodyEn } satisfies Prisma.InputJsonObject;
  await prisma.setting.upsert({
    where: { key: TICKET_TERMS_SETTING_KEY },
    update: { value: terms },
    create: { key: TICKET_TERMS_SETTING_KEY, value: terms },
  });
  await logAudit({
    action: "update",
    entity: "ticketTerms",
    target: "Algemene ticketvoorwaarden",
    summary: `versie ${version}`,
  });

  revalidatePath("/tickets/voorwaarden");
  revalidatePath("/en/tickets/voorwaarden");
  revalidatePath("/admin/tickets/voorwaarden");
  revalidatePath("/en/admin/tickets/voorwaarden");
  return saveOk();
}

/**
 * Titel van het ticketevent, voor een leesbare regel in het adminlogboek. De
 * ticketmodule heeft haar eigen auditlog per event (TicketAuditLog); dit is de
 * korte samenvatting die in het overzicht van álle admin-acties terechtkomt.
 */
async function ticketEventTitle(eventId: string): Promise<string> {
  const event = await prisma.ticketEvent.findUnique({
    where: { id: eventId },
    select: { titleNl: true },
  });
  return event?.titleNl ?? eventId;
}

/** Save a non-live ticket layout. The current published layout remains the one
 * copied into newly issued tickets until this draft is explicitly published. */
export async function saveTicketDesignDraftAction(
  eventId: string,
  locale: "nl" | "en",
  rawDesign: unknown
): Promise<{ revision: number | null }> {
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");
  const draft = parseTicketDesignDraft(rawDesign, eventId);
  const revision = await withSerializableTransaction(async (tx) => {
    const current = await tx.ticketEvent.findUniqueOrThrow({
      where: { id: eventId },
      select: { settings: true },
    });
    const existing = readTicketDesignSettings(current.settings, eventId);
    await tx.ticketEvent.update({
      where: { id: eventId },
      data: { settings: ticketDesignSettingsWith(current.settings, { ...existing, draft }) as Prisma.InputJsonValue },
    });
    await tx.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "TICKET_DESIGN_DRAFT_SAVED",
        entityType: "TicketEvent",
        entityId: eventId,
      },
    });
    return existing.published?.revision ?? null;
  });
  refreshTicketEvent(locale, eventId);
  return { revision };
}

/** Publishing is atomic with saving the draft, and advances the immutable
 * revision that is copied onto tickets at payment fulfilment. */
export async function publishTicketDesignAction(
  eventId: string,
  locale: "nl" | "en",
  rawDesign: unknown
): Promise<{ revision: number }> {
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");
  const draft: TicketDesignDraft = parseTicketDesignDraft(rawDesign, eventId);
  const revision = await withSerializableTransaction(async (tx) => {
    const current = await tx.ticketEvent.findUniqueOrThrow({
      where: { id: eventId },
      select: { settings: true },
    });
    const existing = readTicketDesignSettings(current.settings, eventId);
    const published = {
      ...draft,
      revision: (existing.published?.revision ?? 0) + 1,
      publishedAt: new Date().toISOString(),
    };
    await tx.ticketEvent.update({
      where: { id: eventId },
      data: { settings: ticketDesignSettingsWith(current.settings, { draft, published }) as Prisma.InputJsonValue },
    });
    await tx.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "TICKET_DESIGN_PUBLISHED",
        entityType: "TicketEvent",
        entityId: eventId,
        metadata: { revision: published.revision },
      },
    });
    return published.revision;
  });
  await logAudit({
    action: "publish",
    entity: "ticketDesign",
    entityId: eventId,
    target: await ticketEventTitle(eventId),
    summary: `ticketontwerp gepubliceerd (revisie ${revision})`,
  });
  refreshTicketEvent(locale, eventId);
  return { revision };
}

export async function submitTicketEventFormAction(
  _previousState: TicketEventFormActionState,
  formData: FormData
): Promise<TicketEventFormActionState> {
  try {
    if (value(formData, "eventId")) {
      await updateTicketEventAction(formData);
      return { status: "success" };
    }
    await createTicketEventAction(formData);
    return { status: "success" };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof InvalidTicketTypesError) {
      return { status: "error", code: error.message, detail: error.detail };
    }
    const code = error instanceof Error ? error.message : "";
    if (EXPECTED_EVENT_FORM_ERRORS.has(code) || code.startsWith("INVALID_")) {
      return { status: "error", code };
    }
    console.error("Ticket event form action failed", error);
    throw error;
  }
}

/**
 * Het ticketontwerp uit een sjabloon als `settings` voor een nieuw event.
 *
 * Een sjabloon draagt enkel de sjabloonkeuze, de kleuren en de footer; artwork
 * en logo's staan per event in object storage en reizen bewust niet mee. De
 * eventId is daarom leeg: er zijn geen assetkeys om tegen te controleren. Is de
 * bewaarde vorm om een of andere reden stuk, dan start het event gewoon met het
 * standaardontwerp in plaats van het aanmaken te laten falen.
 */
function templateDesignSettings(design: unknown): Prisma.InputJsonValue | undefined {
  if (!design) return undefined;
  try {
    return ticketDesignSettingsWith({}, { draft: parseTicketDesignDraft(design, "") }) as Prisma.InputJsonValue;
  } catch {
    return undefined;
  }
}

export async function createTicketEventAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const ownerGroupId = value(formData, "ownerGroupId") || value(formData, "groupId");
  if (!ownerGroupId) throw new Error("GROUP_REQUIRED");
  if (!(await canCreateTicketEventForGroup(session.user.id, ownerGroupId, session.user.isSuperAdmin))) {
    throw new Error("FORBIDDEN");
  }

  const calendarEventId = optionalValue(formData, "calendarEventId");
  const calendarEvent = calendarEventId
    ? await prisma.calendarEvent.findUnique({ where: { id: calendarEventId } })
    : null;
  if (calendarEventId && (!calendarEvent || calendarEvent.groupId !== ownerGroupId)) {
    throw new Error("INVALID_CALENDAR_EVENT");
  }

  const placement = await eventPagePlacement(formData, calendarEventId, null);
  const accountingCode = await accountingCodeFromForm(formData);
  const titleNl = limitedValue(formData, "titleNl", 200) || calendarEvent?.titleNl || "";
  if (!titleNl) throw new Error("TITLE_REQUIRED");
  // Een gekoppelde verkoop volgt de uren van het kalenderevent, tenzij ze eigen
  // uren heeft (een eerstejaarsuur, een wave).
  const followsCalendar = calendarEvent !== null && !placement.ownTimes;
  const startsAt = followsCalendar
    ? calendarEvent.start
    : (dateValue(formData, "startsAt") ?? calendarEvent?.start ?? null);
  const endsAt = followsCalendar
    ? calendarEvent.end
    : (dateValue(formData, "endsAt") ?? calendarEvent?.end ?? null);
  if (!startsAt || !endsAt || endsAt <= startsAt) throw new Error("INVALID_EVENT_DATES");
  const salesStartAt = dateValue(formData, "salesStartAt");
  const salesEndAt = dateValue(formData, "salesEndAt");
  if (salesStartAt && salesEndAt && salesEndAt <= salesStartAt) {
    throw new Error("INVALID_SALES_DATES");
  }
  const { presaleLeadMinutes, presalePraesidium, presaleHelpers, presaleHonorary, presaleGroupIds } =
    presaleFromForm(formData, salesStartAt);
  const requestedSlug = slugify(value(formData, "slug") || titleNl) || `event-${randomBytes(4).toString("hex")}`;
  const slugExists = await prisma.ticketEvent.findUnique({ where: { slug: requestedSlug } });
  const slug = slugExists ? `${requestedSlug}-${randomBytes(3).toString("hex")}` : requestedSlug;
  const createdLocationGeo = await resolveLocationGeo(formData, { locationAddress: null, locationLatitude: null, locationLongitude: null });
  const createdBanner = await readTicketBanner(formData, {
    imageKey: null,
    imageFocusX: 0.5,
    imageFocusY: 0.5,
    imageCategoryId: null,
  });

  // De tickettypes komen altijd uit de rijen van het formulier, met of zonder
  // sjabloon: wat daar staat is wat er verkocht wordt. Een event zonder
  // tickettype is niet publiceerbaar en verkoopt niets, dus dat is geen
  // zinvolle tussenstand.
  //
  // De plaatsen reizen mee als potten: één met alle tickets erin, of meerdere
  // wanneer tickets een eigen aantal hebben (studenten en proffen). Een
  // formulier van voor de potten stuurt enkel `capacity`; dat is één pot.
  let ticketTypesPayload: unknown;
  let poolsPayload: unknown;
  try {
    ticketTypesPayload = JSON.parse(value(formData, "ticketTypesData"));
    poolsPayload = formData.has("poolsData")
      ? JSON.parse(value(formData, "poolsData"))
      : [defaultTicketPool(boundedIntegerValue(formData, "capacity", 100, 1, 1_000_000))];
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("INVALID_")) throw error;
    throw new Error("INVALID_TICKET_TYPES");
  }
  const setup = parseTicketSetup(ticketTypesPayload, poolsPayload);
  if (typeof setup === "string") throw new InvalidTicketTypesError(setup);
  const ticketTypes = setup.types.filter((type) => type.enabled);
  if (ticketTypes.length === 0) throw new Error("NO_TICKET_TYPES");
  // Een wachttijd voor niet-leden telt af van een verkoopstart; zonder start
  // zou ze stil niets doen, en dat is erger dan een melding.
  const delayWithoutStart = ticketTypes.find(
    (type) =>
      type.nonMemberDelayMinutes !== null &&
      !applyTicketTemplateType(type, startsAt).salesStartAt &&
      !salesStartAt,
  );
  if (delayWithoutStart) {
    throw new InvalidTicketTypesError(
      `${delayWithoutStart.nameNl}: niet-leden later laten kopen vraagt een verkoopstart. Vul de start van de verkoop in, of maak de wachttijd leeg.`,
    );
  }
  // Enkel de potten met een ticket dat aangemaakt wordt: een uitgevinkt
  // sjabloonticket laat anders een pot achter die niemand kan kopen.
  const pools = setup.pools.filter((pool) =>
    ticketTypes.some((type) => ticketPoolCode(type, setup.pools) === pool.code)
  );

  // Het sjabloon waaruit dit event ontstaat. Het levert wat het scherm niet
  // vraagt: de deelnemersvragen en het ticketontwerp. De rest heeft het
  // formulier al voorgevuld, en wat daar staat, wint.
  const templateSlug = optionalValue(formData, "templateSlug");
  const template = templateSlug ? await getTicketEventTemplate(templateSlug) : null;
  const templateQuestions = template?.questions ?? [];
  const templateSettings = templateDesignSettings(template?.design);

  const event = await prisma.$transaction(async (tx) => {
    const created = await tx.ticketEvent.create({
      data: {
        calendarEventId,
        ...placement,
        ownerGroupId,
        accountingCodeId: accountingCode.id,
        slug,
        titleNl,
        titleEn: limitedOptionalValue(formData, "titleEn", 200) ?? calendarEvent?.titleEn,
        descriptionNl: limitedOptionalValue(formData, "descriptionNl", 20_000) ?? calendarEvent?.descriptionNl,
        descriptionEn: limitedOptionalValue(formData, "descriptionEn", 20_000) ?? calendarEvent?.descriptionEn,
        location: limitedOptionalValue(formData, "location", 300) ?? calendarEvent?.location,
        ...createdLocationGeo,
        ...createdBanner,
        startsAt,
        endsAt,
        salesStartAt,
        salesEndAt,
        maxTicketsPerAccount: boundedIntegerValue(
          formData,
          formData.has("maxTicketsPerAccount") ? "maxTicketsPerAccount" : "maxTicketsPerOrder",
          8,
          1,
          50,
        ),
        oneTicketPerOrder: checkboxValue(formData, "oneTicketPerOrder"),
        requireLogin: checkboxValue(formData, "requireLogin"),
        honoraryOneTicket: checkboxValue(formData, "honoraryOneTicket"),
        cardCheckIn: checkboxValue(formData, "cardCheckIn"),
        openScanning: checkboxValue(formData, "openScanning"),
        contactEmail: emailValue(formData, "contactEmail"),
        confirmationMessageNl: limitedOptionalValue(formData, "confirmationMessageNl", 5_000),
        confirmationMessageEn: limitedOptionalValue(formData, "confirmationMessageEn", 5_000),
        presaleLeadMinutes,
        presalePraesidium,
        presaleHelpers,
        presaleHonorary,
        ...(templateSettings ? { settings: templateSettings } : {}),
        createdById: session.user.id,
      },
    });
    const poolIds = new Map<string, string>();
    for (const pool of pools) {
      const row = await tx.ticketInventoryPool.create({
        data: {
          eventId: created.id,
          code: pool.code,
          nameNl: pool.nameNl,
          nameEn: pool.nameEn || null,
          capacity: pool.capacity,
          memberCapacity: pool.memberCapacity,
          nonMemberCapacity: pool.nonMemberCapacity,
        },
      });
      poolIds.set(pool.code, row.id);
    }
    // De groepen die naast het praesidium in de voorverkoop mogen, zoals bij
    // bewerken: zonder voorverkoop blijft er niets staan.
    if (presaleLeadMinutes !== null && presaleGroupIds.length > 0) {
      const existing = await tx.group.findMany({
        where: { id: { in: presaleGroupIds } },
        select: { id: true },
      });
      await tx.ticketEventPresaleGroup.createMany({
        data: existing.map((group) => ({ eventId: created.id, groupId: group.id })),
      });
    }
    for (let index = 0; index < ticketTypes.length; index += 1) {
      const type = ticketTypes[index];
      const window = applyTicketTemplateType(type, startsAt);
      await tx.ticketType.create({
        data: {
          eventId: created.id,
          inventoryPoolId: poolIds.get(ticketPoolCode(type, setup.pools))!,
          code: type.code,
          nameNl: type.nameNl,
          nameEn: type.nameEn || null,
          descriptionNl: type.descriptionNl || null,
          descriptionEn: type.descriptionEn || null,
          unitPriceCents: type.unitPriceCents,
          // De ledenprijs enkel wanneer ze nog klopt tegen de prijs die in het
          // aanmaakscherm kan zijn bijgesteld: een sjabloon van 17 euro met 14
          // voor leden, hier verlaagd naar 12, zou anders een "korting" van 14
          // op 12 opleveren. `parseTemplateTypes` bewaakt dezelfde regel.
          memberPriceCents:
            type.audience === "PUBLIC" &&
            type.memberPriceCents !== null &&
            type.memberPriceCents < type.unitPriceCents
              ? type.memberPriceCents
              : null,
          // Dezelfde regel voor de ereledenprijs: niet hoger dan de gewone prijs.
          honoraryPriceCents:
            type.honoraryPriceCents !== null && type.honoraryPriceCents <= type.unitPriceCents
              ? type.honoraryPriceCents
              : null,
          // Gecontroleerd hierboven: er is een verkoopstart om van af te tellen.
          nonMemberDelayMinutes: type.audience === "PUBLIC" ? type.nonMemberDelayMinutes : null,
          audience: type.audience,
          color: type.color,
          minPerOrder: type.minPerOrder,
          maxPerOrder: type.maxPerOrder,
          salesStartAt: window.salesStartAt,
          salesEndAt: window.salesEndAt,
          sortOrder: index,
        },
      });
    }

    // De deelnemersvragen van het sjabloon. Ze worden bij het aanmaken niet
    // getoond: wie ze wil bijstellen doet dat in de instellingen, waar de
    // vragenbeheerder al staat.
    for (let index = 0; index < templateQuestions.length; index += 1) {
      const question = templateQuestions[index];
      const linkedType = question.ticketTypeCode
        ? await tx.ticketType.findFirst({
            where: { eventId: created.id, code: question.ticketTypeCode },
            select: { id: true },
          })
        : null;
      await tx.ticketQuestion.create({
        data: {
          eventId: created.id,
          ticketTypeId: linkedType?.id ?? null,
          code: question.code,
          labelNl: question.labelNl,
          labelEn: question.labelEn || null,
          descriptionNl: question.descriptionNl || null,
          descriptionEn: question.descriptionEn || null,
          type: question.type,
          required: question.required,
          options: question.options.length > 0 ? question.options : undefined,
          sortOrder: index,
        },
      });
    }
    await tx.ticketEventUserGrant.create({
      data: {
        eventId: created.id,
        userId: session.user.id,
        role: "OWNER",
        grantedById: session.user.id,
      },
    });
    await tx.ticketEventGroupGrant.create({
      data: {
        eventId: created.id,
        groupId: ownerGroupId,
        role: "MANAGER",
        // De hele post, niet enkel de verantwoordelijke: wie een cantus
        // organiseert, is zelden alleen de lead. Zie docs/design-decisions.md,
        // "Een ticketevent is van de hele post".
        scope: "ALL_MEMBERS",
        grantedById: session.user.id,
      },
    });
    await tx.ticketGate.create({
      data: { eventId: created.id, code: "MAIN", name: locale === "nl" ? "Hoofdingang" : "Main entrance" },
    });
    await tx.ticketAuditLog.create({
      data: {
        eventId: created.id,
        actorUserId: session.user.id,
        action: "EVENT_CREATED",
        entityType: "TicketEvent",
        entityId: created.id,
      },
    });
    return created;
  });

  await logAudit({
    action: "create",
    entity: "ticketEvent",
    entityId: event.id,
    target: titleNl,
    summary: [
      template ? `sjabloon "${template.label}"` : null,
      pools.length === 1
        ? `capaciteit ${pools[0].capacity}`
        : `${pools.length} delen plaatsen (${pools.map((pool) => `${pool.nameNl} ${pool.capacity}`).join(", ")})`,
      `${ticketTypes.length} tickettype(s)`,
      `boekhoudcode ${accountingCode.code}`,
    ]
      .filter(Boolean)
      .join(", "),
  });

  refreshTicketEvent(locale, event.id);
  // De tickets staan er al, dus het scherm hoeft niet op "tickettype toevoegen"
  // open te springen.
  redirect(localePath(locale, `/admin/tickets/${event.id}/instellingen`));
}

export async function updateTicketEventAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId") || value(formData, "id");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session, event } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");
  const status = statusSchema.parse(value(formData, "status") || event.status);
  if (status === "PUBLISHED") {
    const activeTypes = await prisma.ticketType.count({ where: { eventId, active: true } });
    if (activeTypes === 0) throw new Error("TICKET_TYPE_REQUIRED_TO_PUBLISH");
  }

  // Hangt er een kalenderevent aan, dan zijn titel, beschrijving, locatie en
  // datums daarvan; het formulier toont ze dan als overgenomen en stuurt ze niet
  // mee. Zonder deze uitzondering zou opslaan ze op null zetten.
  //
  // De koppeling kan hier ook gezet of gewijzigd worden: een verkoop die al
  // bestond voor ze bij een event mocht (de losse cantussen naast de volledige
  // 12u), moet achteraf aan dat event kunnen hangen.
  const calendarEventId = formData.has("calendarEventId")
    ? optionalValue(formData, "calendarEventId")
    : event.calendarEventId;
  const linked = calendarEventId
    ? await prisma.calendarEvent.findUnique({ where: { id: calendarEventId } })
    : null;
  if (calendarEventId && (!linked || linked.groupId !== event.ownerGroupId)) {
    throw new Error("INVALID_CALENDAR_EVENT");
  }
  const placement = await eventPagePlacement(formData, calendarEventId, eventId);
  const accountingCode = await accountingCodeFromForm(formData);
  // Enkel schrijven wat de post zelf veranderde: een formulier dat al openstond
  // toen Beheer de code verbeterde, zette die anders stil terug. Zie
  // `ticketCodeToWrite`. Een andere code staat bij Beheer weer bij Na te kijken,
  // want de goedgekeurde code is dan niet meer de huidige.
  const writeAccountingCodeId = ticketCodeToWrite({
    submitted: accountingCode.id,
    loaded: formData.has("accountingCodeIdLoaded") ? optionalValue(formData, "accountingCodeIdLoaded") : undefined,
    stored: event.accountingCodeId,
  });
  const previousAccountingCode =
    writeAccountingCodeId && event.accountingCodeId
      ? await prisma.accountingCode.findUnique({
          where: { id: event.accountingCodeId },
          select: { code: true },
        })
      : null;
  // Nieuw gekoppeld en nog zonder naam: de eigen titel wordt de naam op de
  // eventpagina. Die titel wordt hieronder door die van het event vervangen, en
  // anders was "Cantussen apart" nergens meer te lezen.
  if (linked && !event.calendarEventId && !placement.labelNl && event.titleNl !== linked.titleNl) {
    placement.labelNl = event.titleNl;
  }

  const followsCalendar = linked !== null && !placement.ownTimes;
  const startsAt = followsCalendar
    ? linked.start
    : (dateValue(formData, "startsAt") ?? event.startsAt);
  const endsAt = followsCalendar ? linked.end : (dateValue(formData, "endsAt") ?? event.endsAt);
  if (endsAt <= startsAt) throw new Error("INVALID_EVENT_DATES");
  const maxTicketsPerAccount = boundedIntegerValue(
    formData,
    formData.has("maxTicketsPerAccount") ? "maxTicketsPerAccount" : "maxTicketsPerOrder",
    event.maxTicketsPerAccount,
    1,
    50
  );
  const nextSlug = slugify(value(formData, "slug") || event.slug);
  if (!nextSlug) throw new Error("INVALID_SLUG");
  const slugConflict = await prisma.ticketEvent.findFirst({
    where: { slug: nextSlug, id: { not: eventId } },
    select: { id: true },
  });
  if (slugConflict) throw new Error("SLUG_ALREADY_EXISTS");
  const salesStartAt = dateValue(formData, "salesStartAt");
  const salesEndAt = dateValue(formData, "salesEndAt");
  if (salesStartAt && salesEndAt && salesEndAt <= salesStartAt) {
    throw new Error("INVALID_SALES_DATES");
  }
  const { presaleLeadMinutes, presalePraesidium, presaleHelpers, presaleHonorary, presaleGroupIds } =
    presaleFromForm(formData, salesStartAt);
  const locationGeo = await resolveLocationGeo(formData, event);
  const banner = await readTicketBanner(formData, event);

  await prisma.$transaction(async (tx) => {
    await tx.ticketEvent.update({
      where: { id: eventId },
      data: {
        slug: nextSlug,
        calendarEventId,
        ...placement,
        // Geldt vanaf de volgende bestelling; wat al verkocht is, draagt zijn
        // eigen kopie (`TicketOrder.accountingCode`). Niet gewijzigd: het veld
        // blijft weg, zodat ook een wijziging van Beheer tussen het lezen
        // hierboven en dit schrijven blijft staan.
        ...(writeAccountingCodeId ? { accountingCodeId: writeAccountingCodeId } : {}),
        titleNl: linked?.titleNl ?? (limitedValue(formData, "titleNl", 200) || event.titleNl),
        titleEn: linked ? linked.titleEn : limitedOptionalValue(formData, "titleEn", 200),
        descriptionNl: linked
          ? linked.descriptionNl
          : limitedOptionalValue(formData, "descriptionNl", 20_000),
        descriptionEn: linked
          ? linked.descriptionEn
          : limitedOptionalValue(formData, "descriptionEn", 20_000),
        location: linked ? linked.location : limitedOptionalValue(formData, "location", 300),
        ...locationGeo,
        ...banner,
        startsAt,
        endsAt,
        salesStartAt,
        salesEndAt,
        presaleLeadMinutes,
        presalePraesidium,
        presaleHelpers,
        presaleHonorary,
        status,
        maxTicketsPerAccount,
        oneTicketPerOrder: checkboxValue(formData, "oneTicketPerOrder"),
        requireLogin: checkboxValue(formData, "requireLogin"),
        honoraryOneTicket: checkboxValue(formData, "honoraryOneTicket"),
        cardCheckIn: checkboxValue(formData, "cardCheckIn"),
        contactEmail: emailValue(formData, "contactEmail"),
        confirmationMessageNl: limitedOptionalValue(formData, "confirmationMessageNl", 5_000),
        confirmationMessageEn: limitedOptionalValue(formData, "confirmationMessageEn", 5_000),
        publishedAt: status === "PUBLISHED" ? event.publishedAt ?? new Date() : event.publishedAt,
        archivedAt: status === "ARCHIVED" ? new Date() : null,
      },
    });
    // De groepen die naast het praesidium in de voorverkoop mogen. Vervangen en
    // niet bijwerken: het formulier stuurt de volledige keuze mee, en zonder
    // voorverkoop hoort er niets te blijven staan.
    await tx.ticketEventPresaleGroup.deleteMany({ where: { eventId } });
    if (presaleLeadMinutes !== null && presaleGroupIds.length > 0) {
      const existing = await tx.group.findMany({
        where: { id: { in: presaleGroupIds } },
        select: { id: true },
      });
      await tx.ticketEventPresaleGroup.createMany({
        data: existing.map((group) => ({ eventId, groupId: group.id })),
      });
    }
    // Een gearchiveerd event heeft de r-nummers niet meer nodig: ze dienden enkel
    // om een gescande studentenkaart aan de deur tot een ticket te herleiden.
    // Zonder deze opkuis blijft de deelnemerslijst van elke cantus onbeperkt een
    // lijst KU Leuven-nummers. Zie docs/privacy-processors.md.
    if (status === "ARCHIVED" && event.status !== "ARCHIVED") {
      await tx.ticketOrderItem.updateMany({
        where: { eventId, rNumber: { not: null } },
        data: { rNumber: null },
      });
    }
    await tx.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "EVENT_UPDATED",
        entityType: "TicketEvent",
        entityId: eventId,
        metadata: {
          status,
          ...(writeAccountingCodeId
            ? { accountingCode: { from: previousAccountingCode?.code ?? null, to: accountingCode.code } }
            : {}),
        },
      },
    });
  });
  // Een codewissel apart vermeld: de penning wil achteraf kunnen nagaan
  // wanneer een verkoop van code veranderde en door wie.
  const codeChange = writeAccountingCodeId
    ? `boekhoudcode ${previousAccountingCode?.code ?? "geen"} -> ${accountingCode.code}`
    : null;
  await logAudit({
    action: "update",
    entity: "ticketEvent",
    entityId: eventId,
    target: await ticketEventTitle(eventId),
    summary: [
      status === event.status ? "instellingen bewerkt" : `status gezet op ${status}`,
      codeChange,
    ]
      .filter(Boolean)
      .join(", "),
  });
  await removeReplacedBanner(event.imageKey, banner.imageKey);
  refreshTicketEvent(locale, eventId);
}

export type PublishTicketEventResult = { ok: true } | { ok: false; error: string };

/**
 * Zet een ticketevent live.
 *
 * Bestond eerst niet: publiceren betekende de status in een keuzelijst ergens
 * halverwege een lang formulier omzetten en dan onderaan opslaan, waarbij je de
 * blokkade ("er is nog geen actief tickettype") pas ná het opslaan te zien kreeg.
 * Als eigen actie kan de knop vooraf zeggen waarom ze niet kan.
 */
export async function publishTicketEventAction(
  formData: FormData,
): Promise<PublishTicketEventResult> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  try {
    const { session, event } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");
    const activeTypes = await prisma.ticketType.count({ where: { eventId, active: true } });
    if (activeTypes === 0) return { ok: false, error: "TICKET_TYPE_REQUIRED_TO_PUBLISH" };
    // Zonder code gaat de betaalinfo zonder code naar de provider; een nieuw
    // event hoort dat niet te kunnen. Zie `TicketEvent.accountingCodeId`.
    if (!event.accountingCodeId) return { ok: false, error: "ACCOUNTING_CODE_REQUIRED" };

    await prisma.$transaction(async (tx) => {
      await tx.ticketEvent.update({
        where: { id: eventId },
        data: { status: "PUBLISHED", publishedAt: event.publishedAt ?? new Date() },
      });
      await tx.ticketAuditLog.create({
        data: {
          eventId,
          actorUserId: session.user.id,
          action: "EVENT_UPDATED",
          entityType: "TicketEvent",
          entityId: eventId,
          metadata: { status: "PUBLISHED" },
        },
      });
    });
    await logAudit({
      action: "publish",
      entity: "ticketEvent",
      entityId: eventId,
      target: event.titleNl,
      summary: "ticketverkoop live gezet",
    });
    refreshTicketEvent(locale, eventId);
    return { ok: true };
  } catch (error) {
    unstable_rethrow(error);
    const code = error instanceof Error ? error.message : "";
    if (code === "FORBIDDEN") return { ok: false, error: code };
    console.error("Publishing ticket event failed", error);
    throw error;
  }
}

/**
 * Hangt een verkoop zonder kalenderevent aan het event dat het ticketbeheer
 * voorstelt (`lib/ticketing/calendarSuggestion.ts`), met één klik vanuit de
 * publiceerbalk.
 *
 * Doet wat het formulier doet bij een nieuwe koppeling (titel, beschrijving en
 * locatie komen voortaan van het event; de eigen titel wordt de naam op de
 * eventpagina wanneer die verschilt), met twee keuzes die niets aan de
 * ticketpagina zelf veranderen: de verkoop houdt haar eigen pagina
 * (`onEventPage` uit, de eventpagina krijgt een knop) en, wanneer haar uren
 * afwijken, haar eigen uren. Wie de tickets op de eventpagina zelf wil, zet dat
 * daarna aan bij Basisinformatie.
 */
export async function linkTicketEventToCalendarAction(
  formData: FormData,
): Promise<PublishTicketEventResult> {
  const eventId = value(formData, "eventId");
  const calendarEventId = value(formData, "calendarEventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  try {
    const { session, event } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");
    // Intussen al gekoppeld (een tweede tabblad, een collega): niets overschrijven.
    if (event.calendarEventId) return { ok: false, error: "ALREADY_LINKED" };
    const linked = calendarEventId
      ? await prisma.calendarEvent.findUnique({ where: { id: calendarEventId } })
      : null;
    if (!linked || linked.groupId !== event.ownerGroupId) {
      return { ok: false, error: "INVALID_CALENDAR_EVENT" };
    }

    const sameTimes =
      event.startsAt.getTime() === linked.start.getTime() &&
      event.endsAt.getTime() === linked.end.getTime();
    const labelNl =
      event.labelNl ?? (event.titleNl !== linked.titleNl ? event.titleNl : null);

    await prisma.$transaction(async (tx) => {
      await tx.ticketEvent.update({
        where: { id: eventId },
        data: {
          calendarEventId: linked.id,
          onEventPage: false,
          ownTimes: !sameTimes,
          labelNl,
          titleNl: linked.titleNl,
          titleEn: linked.titleEn,
          descriptionNl: linked.descriptionNl,
          descriptionEn: linked.descriptionEn,
          location: linked.location,
        },
      });
      await tx.ticketAuditLog.create({
        data: {
          eventId,
          actorUserId: session.user.id,
          action: "EVENT_UPDATED",
          entityType: "TicketEvent",
          entityId: eventId,
          metadata: { calendarEventId: linked.id },
        },
      });
    });
    await logAudit({
      action: "update",
      entity: "ticketEvent",
      entityId: eventId,
      target: event.titleNl,
      summary: `gekoppeld aan kalenderevent ${linked.titleNl}`,
    });
    refreshTicketEvent(locale, eventId);
    revalidatePath(localePath(locale, `/admin/tickets/${eventId}/instellingen`));
    revalidatePath(localePath(locale, `/tickets/${event.slug}`));
    revalidatePath("/kalender/[slugOrId]", "page");
    revalidatePath("/kalender");
    return { ok: true };
  } catch (error) {
    unstable_rethrow(error);
    const code = error instanceof Error ? error.message : "";
    if (code === "FORBIDDEN") return { ok: false, error: code };
    console.error("Linking ticket event to calendar failed", error);
    throw error;
  }
}

/**
 * De uitkomst van een verwijderactie in het ticketbeheer.
 *
 * Bewust een teruggegeven code en geen gegooide fout: "er is intussen al
 * besteld" is een verwachte uitkomst (de knop stond er op het moment dat de
 * pagina geladen werd, de bestelling kwam daarna) en hoort een rode toast te
 * geven, geen error boundary. Zelfde vorm als {@link PublishTicketEventResult}.
 */
export type TicketDeleteResult = { ok: true } | { ok: false; error: string };

/**
 * Een ticketevent waar nog geen enkele bestelling op staat, echt weggooien.
 *
 * Archiveren is er voor een event dat geweest is: de bestellingen, de betalingen
 * en de tickets moeten blijven, dus het event dat ze dragen ook. Een event dat
 * nooit iets verkocht heeft, draagt niets: een concept dat een dubbel bleek, een
 * cantus die niet doorging. Dat als "gearchiveerd" in de lijst laten staan maakt
 * het overzicht onleesbaar voor iedereen die er niets mee te maken had.
 *
 * De grens is één bestelling, niet één betaalde bestelling. Een vervallen of
 * geannuleerde bestelling is een spoor van een echte bezoeker in de kassa, met
 * een betaalpoging eraan; die gooien we niet weg om op te ruimen. Staat er zo
 * één, dan blijft archiveren over.
 *
 * Wat mee weg moet, gaat er hier met de hand uit: het ticketlogboek, de
 * uitgaande berichten en de scanlijnen wijzen met `Restrict` naar het event
 * (ze horen een verwijderde bestelling te overleven, niet een verwijderd event).
 * De rest (tickettypes, voorraadpotten, vragen, grants, poorten, toestellen)
 * hangt met `Cascade` en verdwijnt vanzelf. De regel in het adminlogboek blijft:
 * die staat los en vertelt wie dit deed.
 */
export async function deleteTicketEventAction(formData: FormData): Promise<TicketDeleteResult> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  try {
    const { event } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");

    const deleted = await prisma.$transaction(async (tx) => {
      // Binnen de transactie opnieuw tellen: tussen het laden van de pagina en
      // deze klik kan er besteld zijn. De databank weigert het daarna ook zelf
      // (`onDelete: Restrict` op TicketOrder), maar dan als ruwe FK-fout.
      const orders = await tx.ticketOrder.count({ where: { eventId } });
      if (orders > 0) return false;
      await tx.ticketScanLog.deleteMany({ where: { eventId } });
      await tx.ticketOutboxMessage.deleteMany({ where: { eventId } });
      await tx.ticketAuditLog.deleteMany({ where: { eventId } });
      await tx.ticketEvent.delete({ where: { id: eventId } });
      return true;
    });
    if (!deleted) return { ok: false, error: "TICKET_EVENT_HAS_ORDERS" };

    await logAudit({
      action: "delete",
      entity: "ticketEvent",
      entityId: eventId,
      target: event.titleNl,
      summary: "ticketevent verwijderd; er stond nog geen enkele bestelling op",
    });
    await removeReplacedBanner(event.imageKey, null);
    refreshTicketEvent(locale, eventId);
  } catch (error) {
    unstable_rethrow(error);
    const code = error instanceof Error ? error.message : "";
    if (code === "FORBIDDEN" || code === "TICKET_EVENT_NOT_FOUND") return { ok: false, error: code };
    console.error("Deleting ticket event failed", error);
    throw error;
  }
  // Het scherm waar deze knop op stond, bestaat niet meer; die navigatie is
  // zelf de bevestiging. Buiten de try/catch, want `redirect` werkt via throw.
  redirect(localePath(locale, "/admin/tickets"));
}

/**
 * De plafonds voor leden en niet-leden uit een formulier. Leeg is geen plafond;
 * een plafond boven de capaciteit zegt niets en wijst bijna altijd op een
 * tikfout, dus dat wordt geweigerd.
 */
function seatCapsFromForm(
  formData: FormData,
  capacity: number
):
  | { ok: true; memberCapacity: number | null; nonMemberCapacity: number | null }
  | { ok: false; code: string } {
  const read = (key: string) => {
    const raw = value(formData, key);
    if (raw === "") return null;
    const parsed = Number(raw);
    return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= capacity ? parsed : Number.NaN;
  };
  // Het vinkje "apart maximum voor leden en niet-leden" uit: beide weg, ook
  // als er nog een getal in een verborgen veld stond.
  if (formData.has("seatCaps") && !checkboxValue(formData, "seatCaps")) {
    return { ok: true, memberCapacity: null, nonMemberCapacity: null };
  }
  const memberCapacity = read("memberCapacity");
  const nonMemberCapacity = read("nonMemberCapacity");
  if (Number.isNaN(memberCapacity) || Number.isNaN(nonMemberCapacity)) {
    return { ok: false, code: "INVALID_SEAT_CAPS" };
  }
  return { ok: true, memberCapacity, nonMemberCapacity };
}

/** "80 leden, 20 niet-leden" voor de audit; leeg zonder plafonds. */
function seatCapsSummary(memberCapacity: number | null, nonMemberCapacity: number | null): string {
  return [
    memberCapacity === null ? null : `hoogstens ${memberCapacity} leden`,
    nonMemberCapacity === null ? null : `hoogstens ${nonMemberCapacity} niet-leden`,
  ]
    .filter(Boolean)
    .join(", ");
}

export async function updateInventoryPoolAction(
  _previousState: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const poolId = value(formData, "poolId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_INVENTORY");
  const pool = await prisma.ticketInventoryPool.findFirst({ where: { id: poolId, eventId } });
  if (!pool) return saveError("POOL_NOT_FOUND");
  const rawCapacity = Number(value(formData, "capacity") || pool.capacity);
  if (!Number.isSafeInteger(rawCapacity) || rawCapacity < 0 || rawCapacity > 1_000_000) {
    return saveError("INVALID_CAPACITY");
  }
  const capacity = rawCapacity;
  if (capacity < pool.soldCount + pool.reservedCount) return saveError("CAPACITY_BELOW_ALLOCATED");
  const caps = seatCapsFromForm(formData, capacity);
  if (!caps.ok) return saveError(caps.code);
  // Een plafond onder wat al verkocht is, mag: dan stopt enkel de verkoop aan
  // die soort, en dat is net wat iemand bedoelt die het verlaagt.
  await prisma.$transaction([
    prisma.ticketInventoryPool.update({
      where: { id: pool.id },
      data: {
        nameNl: limitedValue(formData, "nameNl", 160) || pool.nameNl,
        nameEn: limitedOptionalValue(formData, "nameEn", 160),
        capacity,
        memberCapacity: caps.memberCapacity,
        nonMemberCapacity: caps.nonMemberCapacity,
        active: formData.has("active")
          ? formData.getAll("active").some((entry) => entry === "on" || entry === "true")
          : pool.active,
      },
    }),
    prisma.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "INVENTORY_UPDATED",
        entityType: "TicketInventoryPool",
        entityId: pool.id,
        metadata: {
          capacity,
          memberCapacity: caps.memberCapacity,
          nonMemberCapacity: caps.nonMemberCapacity,
        },
      },
    }),
  ]);
  const capsSummary = seatCapsSummary(caps.memberCapacity, caps.nonMemberCapacity);
  await logAudit({
    action: "update",
    entity: "ticketEvent",
    entityId: eventId,
    target: await ticketEventTitle(eventId),
    summary: `plaatsen "${pool.nameNl}" op ${capacity}${capsSummary ? ` (${capsSummary})` : ""}`,
  });
  refreshTicketEvent(locale, eventId);
  return saveOk();
}

/**
 * Een extra pot plaatsen bij een bestaand event, voor tickets die een eigen
 * aantal krijgen (proffen naast studenten). Het ticket kies je daarna bij dat
 * ticket zelf, of bij een nieuw ticket.
 */
export async function createInventoryPoolAction(
  _previousState: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_INVENTORY");
  const nameNl = limitedValue(formData, "nameNl", 160);
  if (!nameNl) return saveError("NAME_REQUIRED");
  const capacity = Number(value(formData, "capacity"));
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 1_000_000) {
    return saveError("INVALID_CAPACITY");
  }
  const caps = seatCapsFromForm(formData, capacity);
  if (!caps.ok) return saveError(caps.code);

  const created = await prisma.$transaction(async (tx) => {
    const pool = await tx.ticketInventoryPool.create({
      data: {
        eventId,
        code: `${codeFrom(nameNl)}_${randomBytes(2).toString("hex").toUpperCase()}`,
        nameNl,
        nameEn: limitedOptionalValue(formData, "nameEn", 160),
        capacity,
        memberCapacity: caps.memberCapacity,
        nonMemberCapacity: caps.nonMemberCapacity,
      },
    });
    await tx.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "INVENTORY_CREATED",
        entityType: "TicketInventoryPool",
        entityId: pool.id,
        metadata: { capacity, memberCapacity: caps.memberCapacity, nonMemberCapacity: caps.nonMemberCapacity },
      },
    });
    return pool;
  });
  await logAudit({
    action: "create",
    entity: "ticketEvent",
    entityId: eventId,
    target: await ticketEventTitle(eventId),
    summary: `plaatsen "${created.nameNl}" toegevoegd (${capacity})`,
  });
  refreshTicketEvent(locale, eventId);
  return saveOk();
}

/**
 * Een pot weghalen. Enkel zolang er geen ticket aan hangt en er nooit uit
 * besteld is: een bestelregel blijft naar haar pot wijzen, ook na een
 * terugbetaling.
 */
export async function deleteInventoryPoolAction(formData: FormData): Promise<TicketDeleteResult> {
  const eventId = value(formData, "eventId");
  const poolId = value(formData, "poolId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  try {
    const { session } = await requireTicketEventCapability(eventId, "MANAGE_INVENTORY");
    const pool = await prisma.ticketInventoryPool.findFirst({ where: { id: poolId, eventId } });
    if (!pool) return { ok: false, error: "POOL_NOT_FOUND" };
    const result = await prisma.$transaction(async (tx) => {
      const [types, ordered] = await Promise.all([
        tx.ticketType.count({ where: { eventId, inventoryPoolId: pool.id } }),
        tx.ticketOrderItem.count({ where: { eventId, inventoryPoolId: pool.id } }),
      ]);
      if (types > 0) return "POOL_HAS_TICKET_TYPES";
      if (ordered > 0) return "POOL_HAS_ORDERS";
      await tx.ticketInventoryPool.delete({ where: { id: pool.id } });
      await tx.ticketAuditLog.create({
        data: {
          eventId,
          actorUserId: session.user.id,
          action: "INVENTORY_DELETED",
          entityType: "TicketInventoryPool",
          entityId: pool.id,
          metadata: { nameNl: pool.nameNl, capacity: pool.capacity },
        },
      });
      return null;
    });
    if (result) return { ok: false, error: result };
    await logAudit({
      action: "delete",
      entity: "ticketEvent",
      entityId: eventId,
      target: await ticketEventTitle(eventId),
      summary: `plaatsen "${pool.nameNl}" verwijderd`,
    });
    refreshTicketEvent(locale, eventId);
    return { ok: true };
  } catch (error) {
    unstable_rethrow(error);
    const code = error instanceof Error ? error.message : "";
    if (code === "FORBIDDEN") return { ok: false, error: code };
    throw error;
  }
}

export async function createTicketTypeAction(
  _previousState: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session, event } = await requireTicketEventCapability(eventId, "MANAGE_INVENTORY");
  const nameNl = limitedValue(formData, "nameNl", 160) || limitedValue(formData, "name", 160);
  if (!nameNl) return saveError("NAME_REQUIRED");
  let unitPriceCents: number;
  try {
    unitPriceCents = parseEuroAmount(formData.get("unitPrice") ?? formData.get("price"));
  } catch {
    return saveError("INVALID_AMOUNT");
  }
  if (unitPriceCents > 99_999_999) return saveError("INVALID_AMOUNT");
  const minPerOrder = boundedIntegerValue(formData, "minPerOrder", 1, 1, 50);
  const maxPerOrder = boundedIntegerValue(
    formData,
    "maxPerOrder",
    event.maxTicketsPerAccount,
    1,
    50
  );
  if (maxPerOrder < minPerOrder) return saveError("INVALID_ORDER_LIMITS");
  const salesStartAt = dateValue(formData, "salesStartAt");
  const salesEndAt = dateValue(formData, "salesEndAt");
  if (salesStartAt && salesEndAt && salesEndAt <= salesStartAt) {
    return saveError("INVALID_SALES_DATES");
  }
  const audience = ticketAudienceFrom(value(formData, "audience"));
  const memberPrice = memberPriceFromForm(formData, audience, unitPriceCents);
  if (!memberPrice.ok) return saveError(memberPrice.code);
  const honoraryPrice = honoraryPriceFromForm(formData, unitPriceCents);
  if (!honoraryPrice.ok) return saveError(honoraryPrice.code);
  const nonMemberDelay = nonMemberDelayFromForm(formData, audience, salesStartAt ?? event.salesStartAt);
  if (!nonMemberDelay.ok) return saveError(nonMemberDelay.code);
  let inventoryPoolId = value(formData, "inventoryPoolId") || value(formData, "poolId");

  await prisma.$transaction(async (tx) => {
    if (!inventoryPoolId) {
      const pool = await tx.ticketInventoryPool.create({
        data: {
          eventId,
          code: `${codeFrom(nameNl)}_${randomBytes(2).toString("hex").toUpperCase()}`,
          nameNl,
          nameEn: limitedOptionalValue(formData, "nameEn", 160),
          capacity: boundedIntegerValue(formData, "capacity", 100, 1, 1_000_000),
        },
      });
      inventoryPoolId = pool.id;
    } else {
      const pool = await tx.ticketInventoryPool.findFirst({ where: { id: inventoryPoolId, eventId } });
      if (!pool) throw new Error("POOL_NOT_FOUND");
    }
    const created = await tx.ticketType.create({
      data: {
        eventId,
        inventoryPoolId,
        code: `${codeFrom(value(formData, "code") || nameNl)}_${randomBytes(2).toString("hex").toUpperCase()}`,
        nameNl,
        nameEn: limitedOptionalValue(formData, "nameEn", 160),
        descriptionNl: limitedOptionalValue(formData, "descriptionNl", 5_000),
        descriptionEn: limitedOptionalValue(formData, "descriptionEn", 5_000),
        unitPriceCents,
        memberPriceCents: memberPrice.cents,
        honoraryPriceCents: honoraryPrice.cents,
        nonMemberDelayMinutes: nonMemberDelay.minutes,
        currency: event.currency,
        audience,
        color: ticketColorKey(formData.get("color")),
        salesStartAt,
        salesEndAt,
        minPerOrder,
        maxPerOrder,
        sortOrder:
          integerValue(formData, "sortOrder", -1) >= 0
            ? integerValue(formData, "sortOrder", 0)
            : ((await tx.ticketType.findFirst({
                where: { eventId },
                orderBy: { sortOrder: "desc" },
                select: { sortOrder: true },
              }))?.sortOrder ?? -1) + 1,
      },
    });
    await tx.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "TICKET_TYPE_CREATED",
        entityType: "TicketType",
        entityId: created.id,
      },
    });
  });
  await logAudit({
    action: "create",
    entity: "ticketType",
    entityId: eventId,
    target: `${event.titleNl}: ${nameNl}`,
    summary:
      memberPrice.cents === null
        ? `${(unitPriceCents / 100).toFixed(2)} euro per ticket`
        : `${(unitPriceCents / 100).toFixed(2)} euro per ticket, ${(memberPrice.cents / 100).toFixed(2)} euro voor leden`,
  });
  refreshTicketEvent(locale, eventId);
  return saveOk();
}

export async function reorderTicketTypesAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  await requireTicketEventCapability(eventId, "MANAGE_INVENTORY");
  const ids = formData.getAll("ids").map(String);
  await prisma.$transaction(
    ids.map((id, index) =>
      prisma.ticketType.update({
        where: { id },
        data: { sortOrder: index },
      })
    )
  );
  await logAudit({
    action: "reorder",
    entity: "ticketType",
    entityId: eventId,
    target: `${await ticketEventTitle(eventId)}`,
    summary: "volgorde van tickettypes gewijzigd",
  });
  refreshTicketEvent(locale, eventId);
}

/**
 * De kleur en de doelgroep van een bestaand tickettype. Apart van het aanmaken,
 * want dit zijn de twee velden die je pas wil kiezen wanneer het event al loopt:
 * de kleur wanneer de drie types naast elkaar staan (water, bier, eigen drank
 * aan een cantus), de doelgroep wanneer de verkoop halverwege opengaat voor
 * niet-leden of net dichtgaat.
 *
 * De doelgroep geldt enkel voor **nieuwe** bestellingen. Reeds verkochte
 * tickets blijven geldig: `audience` wordt alleen bij het afrekenen gelezen
 * (`lib/ticketing/orders.ts`), en de bestelregel draagt haar eigen naam- en
 * prijskopie.
 */
export async function saveTicketTypeAction(
  _previousState: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const ticketTypeId = value(formData, "ticketTypeId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session, event } = await requireTicketEventCapability(eventId, "MANAGE_INVENTORY");
  const type = await prisma.ticketType.findFirst({ where: { id: ticketTypeId, eventId } });
  if (!type) return saveError("TICKET_TYPE_NOT_FOUND");

  const color = ticketColorKey(formData.get("color"));
  const audience = ticketAudienceFrom(value(formData, "audience"));

  // Naam, prijs, aantallen en verkoopvenster zijn hier ook te wijzigen, ook
  // wanneer het event al gepubliceerd staat en er al besteld is. Wat verkocht
  // is, verandert niet mee: `TicketOrderItem` bewaart zijn eigen naam en prijs,
  // dus een correctie geldt enkel voor wat er daarna besteld wordt. Dit stond
  // vroeger vast vanaf het aanmaken, en dan was een typfout in de prijs of in
  // "maximum per bestelling" enkel op te lossen door het type te archiveren en
  // opnieuw aan te maken.
  const nameNl = limitedValue(formData, "nameNl", 160) || type.nameNl;
  const nameEn = limitedOptionalValue(formData, "nameEn", 160) ?? null;
  const descriptionNl = limitedOptionalValue(formData, "descriptionNl", 2_000) ?? null;
  const descriptionEn = limitedOptionalValue(formData, "descriptionEn", 2_000) ?? null;
  const unitPriceCents = formData.has("unitPrice")
    ? parseEuroAmount(formData.get("unitPrice"))
    : type.unitPriceCents;
  if (unitPriceCents > 99_999_999) return saveError("INVALID_AMOUNT");
  // Een formulier zonder het veld (bv. een oudere pagina) laat de ledenprijs staan.
  const memberPrice = formData.has("memberPrice")
    ? memberPriceFromForm(formData, audience, unitPriceCents)
    : ({ ok: true, cents: audience === "PUBLIC" ? type.memberPriceCents : null } as const);
  if (!memberPrice.ok) return saveError(memberPrice.code);
  const memberPriceCents = memberPrice.cents;
  const minPerOrder = boundedIntegerValue(formData, "minPerOrder", type.minPerOrder, 1, 50);
  const maxPerOrder = boundedIntegerValue(formData, "maxPerOrder", type.maxPerOrder, 1, 50);
  if (maxPerOrder < minPerOrder) return saveError("INVALID_ORDER_LIMITS");
  const salesStartAt = formData.has("salesStartAt")
    ? dateValue(formData, "salesStartAt")
    : type.salesStartAt;
  const salesEndAt = formData.has("salesEndAt")
    ? dateValue(formData, "salesEndAt")
    : type.salesEndAt;
  if (salesStartAt && salesEndAt && salesEndAt <= salesStartAt) {
    return saveError("INVALID_SALES_DATES");
  }
  // Naar andere plaatsen verhuizen mag ook na de eerste verkoop: elke
  // bestelregel onthoudt zelf uit welke pot ze kwam (`inventoryPoolId`), dus
  // wat verkocht is, blijft in de oude pot tellen en komt daar ook terug.
  const requestedPoolId = value(formData, "inventoryPoolId") || type.inventoryPoolId;
  if (requestedPoolId !== type.inventoryPoolId) {
    const pool = await prisma.ticketInventoryPool.findFirst({
      where: { id: requestedPoolId, eventId },
      select: { id: true },
    });
    if (!pool) return saveError("POOL_NOT_FOUND");
  }
  const inventoryPoolId = requestedPoolId;
  // Een formulier zonder het veld (een oudere pagina) laat de ereledenprijs staan.
  const honoraryPrice = formData.has("honoraryPriceOn")
    ? honoraryPriceFromForm(formData, unitPriceCents)
    : ({ ok: true, cents: type.honoraryPriceCents } as const);
  if (!honoraryPrice.ok) return saveError(honoraryPrice.code);
  const honoraryPriceCents = honoraryPrice.cents;
  // Idem voor de wachttijd voor niet-leden. Het veld ontbreekt ook wanneer de
  // doelgroep geen "leden en niet-leden" is; dan valt ze sowieso weg.
  const nonMemberDelay =
    formData.has("nonMemberDelayMinutes") || audience !== "PUBLIC"
      ? nonMemberDelayFromForm(formData, audience, salesStartAt ?? event.salesStartAt)
      : ({ ok: true, minutes: type.nonMemberDelayMinutes } as const);
  if (!nonMemberDelay.ok) return saveError(nonMemberDelay.code);
  const nonMemberDelayMinutes = nonMemberDelay.minutes;

  const data = {
    inventoryPoolId,
    honoraryPriceCents,
    nonMemberDelayMinutes,
    color,
    audience,
    nameNl,
    nameEn,
    descriptionNl,
    descriptionEn,
    unitPriceCents,
    memberPriceCents,
    minPerOrder,
    maxPerOrder,
    salesStartAt,
    salesEndAt,
  };
  const unchanged =
    inventoryPoolId === type.inventoryPoolId &&
    honoraryPriceCents === type.honoraryPriceCents &&
    nonMemberDelayMinutes === type.nonMemberDelayMinutes &&
    color === type.color &&
    audience === type.audience &&
    nameNl === type.nameNl &&
    nameEn === type.nameEn &&
    descriptionNl === type.descriptionNl &&
    descriptionEn === type.descriptionEn &&
    unitPriceCents === type.unitPriceCents &&
    memberPriceCents === type.memberPriceCents &&
    minPerOrder === type.minPerOrder &&
    maxPerOrder === type.maxPerOrder &&
    salesStartAt?.getTime() === type.salesStartAt?.getTime() &&
    salesEndAt?.getTime() === type.salesEndAt?.getTime();
  if (unchanged) return saveOk();

  await prisma.$transaction([
    prisma.ticketType.update({ where: { id: type.id }, data }),
    prisma.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "TICKET_TYPE_UPDATED",
        entityType: "TicketType",
        entityId: type.id,
        metadata: {
          color,
          audience,
          unitPriceCents,
          memberPriceCents,
          honoraryPriceCents,
          nonMemberDelayMinutes,
          minPerOrder,
          maxPerOrder,
        },
      },
    }),
  ]);
  const changes = [
    inventoryPoolId === type.inventoryPoolId ? null : "andere plaatsen gekozen",
    honoraryPriceCents === type.honoraryPriceCents
      ? null
      : honoraryPriceCents === null
        ? "ereledenprijs verwijderd"
        : `ereledenprijs op ${honoraryPriceCents === 0 ? "gratis" : `${(honoraryPriceCents / 100).toFixed(2)} euro`}`,
    nonMemberDelayMinutes === type.nonMemberDelayMinutes
      ? null
      : nonMemberDelayMinutes === null
        ? "niet-leden weer tegelijk met de leden"
        : `niet-leden ${nonMemberDelayMinutes} minuten na de leden`,
    color === type.color ? null : `kleur op ${color}`,
    audience === type.audience ? null : `doelgroep op ${ticketAudienceAuditLabel(audience)}`,
    nameNl === type.nameNl ? null : `naam op ${nameNl}`,
    unitPriceCents === type.unitPriceCents
      ? null
      : `prijs op ${(unitPriceCents / 100).toFixed(2)} euro`,
    memberPriceCents === type.memberPriceCents
      ? null
      : memberPriceCents === null
        ? "ledenprijs verwijderd"
        : `ledenprijs op ${(memberPriceCents / 100).toFixed(2)} euro`,
    minPerOrder === type.minPerOrder ? null : `minimum per bestelling op ${minPerOrder}`,
    maxPerOrder === type.maxPerOrder ? null : `maximum per bestelling op ${maxPerOrder}`,
    salesStartAt?.getTime() === type.salesStartAt?.getTime() ? null : "verkoopstart gewijzigd",
    salesEndAt?.getTime() === type.salesEndAt?.getTime() ? null : "verkoopeinde gewijzigd",
  ].filter((change): change is string => change !== null);
  await logAudit({
    action: "update",
    entity: "ticketType",
    entityId: eventId,
    target: `${await ticketEventTitle(eventId)}: ${type.nameNl}`,
    summary: changes.join(", "),
  });
  refreshTicketEvent(locale, eventId);
  return saveOk();
}

export async function archiveTicketTypeAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const ticketTypeId = value(formData, "ticketTypeId") || value(formData, "id");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_INVENTORY");
  const type = await prisma.ticketType.findFirst({ where: { id: ticketTypeId, eventId } });
  if (!type) throw new Error("TICKET_TYPE_NOT_FOUND");
  await prisma.$transaction([
    prisma.ticketType.update({ where: { id: type.id }, data: { active: false } }),
    prisma.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "TICKET_TYPE_ARCHIVED",
        entityType: "TicketType",
        entityId: type.id,
      },
    }),
  ]);
  await logAudit({
    action: "delete",
    entity: "ticketType",
    entityId: eventId,
    target: `${await ticketEventTitle(eventId)}: ${type.nameNl}`,
    summary: "tickettype gearchiveerd; verkochte tickets blijven geldig",
  });
  refreshTicketEvent(locale, eventId);
}

/**
 * Een tickettype dat nog nooit besteld is, echt weggooien.
 *
 * Archiveren bestaat omdat een verkocht ticket naar zijn type blijft wijzen: de
 * bestelregel bewaart wel haar eigen naam en prijs, maar `TicketOrderItem`
 * houdt een `Restrict`-verwijzing naar `TicketType`. Zodra er één besteld is, is
 * verwijderen dus geen keuze meer. Vóór de eerste bestelling is het dat wel, en
 * dan is een gearchiveerde regel die voor altijd in de lijst blijft staan enkel
 * ruis: een typfout bij het aanmaken, een type dat toch niet doorging.
 *
 * De vragen die enkel aan dit type hingen, gaan mee: ze wijzen er met
 * `Restrict` naar en hebben zonder hun type geen betekenis meer. Staat er toch
 * een antwoord op zo'n vraag, dan stopt het hier; dat is een gegeven van een
 * deelnemer en dat gooien we niet weg om een tickettype op te ruimen.
 */
export async function deleteTicketTypeAction(formData: FormData): Promise<TicketDeleteResult> {
  const eventId = value(formData, "eventId");
  const ticketTypeId = value(formData, "ticketTypeId") || value(formData, "id");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  try {
    const { session } = await requireTicketEventCapability(eventId, "MANAGE_INVENTORY");
    const type = await prisma.ticketType.findFirst({ where: { id: ticketTypeId, eventId } });
    if (!type) return { ok: false, error: "TICKET_TYPE_NOT_FOUND" };

    const deleted = await prisma.$transaction(async (tx) => {
      // Opnieuw tellen binnen de transactie: tussen het tonen van de knop en
      // deze klik kan er besteld zijn. De databank weigert het daarna ook zelf
      // (`onDelete: Restrict`), maar dan als ruwe FK-fout.
      const ordered = await tx.ticketOrderItem.count({ where: { eventId, ticketTypeId: type.id } });
      if (ordered > 0) return false;
      const answered = await tx.ticketOrderItemAnswer.count({
        where: { eventId, question: { ticketTypeId: type.id } },
      });
      if (answered > 0) return false;
      await tx.ticketQuestion.deleteMany({ where: { eventId, ticketTypeId: type.id } });
      await tx.ticketType.delete({ where: { id: type.id } });
      await tx.ticketAuditLog.create({
        data: {
          eventId,
          actorUserId: session.user.id,
          action: "TICKET_TYPE_DELETED",
          entityType: "TicketType",
          entityId: type.id,
          metadata: { nameNl: type.nameNl, code: type.code },
        },
      });
      return true;
    });
    if (!deleted) return { ok: false, error: "TICKET_TYPE_HAS_ORDERS" };

    await logAudit({
      action: "delete",
      entity: "ticketType",
      entityId: eventId,
      target: `${await ticketEventTitle(eventId)}: ${type.nameNl}`,
      summary: "tickettype verwijderd; er was nog niets van besteld",
    });
    refreshTicketEvent(locale, eventId);
    return { ok: true };
  } catch (error) {
    unstable_rethrow(error);
    const code = error instanceof Error ? error.message : "";
    if (code === "FORBIDDEN" || code === "TICKET_EVENT_NOT_FOUND") return { ok: false, error: code };
    console.error("Deleting ticket type failed", error);
    throw error;
  }
}

/**
 * Het r-nummer van één deelnemer, vanuit de deelnemerspagina.
 *
 * De kassa vult enkel het nummer van de **ingelogde koper** in; wie voor vier man
 * bestelt, laat er drie leeg. Dit is de plek waar die aangevuld worden, en waar
 * een tikfout rechtgezet wordt. Leeg opslaan wist het nummer weer.
 *
 * Een dubbel r-nummer is een verwachte invoerfout en komt als foutcode terug, niet
 * als een gegooide serverfout: twee tickets met hetzelfde nummer zouden een
 * gescande kaart dubbelzinnig maken, maar dat is iets om te tonen en niet om de
 * pagina op te laten crashen.
 */
export async function saveAttendeeRNumberAction(
  _previousState: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const orderItemId = value(formData, "orderItemId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");
  const item = await prisma.ticketOrderItem.findFirst({ where: { id: orderItemId, eventId } });
  if (!item) return saveError("ATTENDEE_NOT_FOUND");

  const raw = value(formData, "rNumber").trim().toLowerCase();
  if (raw && !/^[rsu]\d{7}$/.test(raw)) return saveError("INVALID_R_NUMBER");
  const rNumber = raw || null;
  if (rNumber === item.rNumber) return saveOk();

  if (rNumber) {
    const taken = await prisma.ticketOrderItem.findFirst({
      where: { eventId, rNumber, id: { not: orderItemId } },
      select: { attendeeName: true },
    });
    if (taken) {
      return saveError(
        "R_NUMBER_TAKEN",
        locale === "nl"
          ? `Niet opgeslagen: ${rNumber} hangt al aan het ticket van ${taken.attendeeName}.`
          : `Not saved: ${rNumber} is already on the ticket of ${taken.attendeeName}.`,
      );
    }
  }

  await prisma.$transaction([
    prisma.ticketOrderItem.update({ where: { id: item.id }, data: { rNumber } }),
    prisma.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "ATTENDEE_UPDATED",
        entityType: "TicketOrderItem",
        entityId: item.id,
        // Bewust niet het nummer zelf: het auditlogboek overleeft het archiveren
        // van het event, en dan is de opkuis van de r-nummers zinloos.
        metadata: { rNumber: rNumber ? "set" : "cleared" },
      },
    }),
  ]);
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/deelnemers`));
  return saveOk();
}

export async function createTicketQuestionAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");
  const labelNl = limitedValue(formData, "labelNl", 300) || limitedValue(formData, "label", 300);
  if (!labelNl) throw new Error("LABEL_REQUIRED");
  const type = z
    .enum(["SHORT_TEXT", "LONG_TEXT", "SINGLE_CHOICE", "MULTIPLE_CHOICE", "BOOLEAN"])
    .parse(value(formData, "type") || "SHORT_TEXT");
  const options = value(formData, "options")
    .split(/[\n,]/)
    .map((option) => option.trim())
    .filter(Boolean);
  if (options.length > 50 || options.some((option) => option.length > 300)) {
    throw new Error("INVALID_QUESTION_OPTIONS");
  }
  if (["SINGLE_CHOICE", "MULTIPLE_CHOICE"].includes(type) && options.length < 2) {
    throw new Error("QUESTION_OPTIONS_REQUIRED");
  }
  const ticketTypeId = optionalValue(formData, "ticketTypeId");
  if (ticketTypeId) {
    const ticketType = await prisma.ticketType.findFirst({ where: { id: ticketTypeId, eventId } });
    if (!ticketType) throw new Error("TICKET_TYPE_NOT_FOUND");
  }
  const question = await prisma.ticketQuestion.create({
    data: {
      eventId,
      ticketTypeId,
      code: `${codeFrom(value(formData, "code") || labelNl)}_${randomBytes(2).toString("hex").toUpperCase()}`,
      labelNl,
      labelEn: limitedOptionalValue(formData, "labelEn", 300),
      descriptionNl: limitedOptionalValue(formData, "descriptionNl", 2_000),
      descriptionEn: limitedOptionalValue(formData, "descriptionEn", 2_000),
      type,
      required: formData.get("required") === "on" || formData.get("required") === "true",
      options: options.length ? options : undefined,
      sortOrder:
        integerValue(formData, "sortOrder", -1) >= 0
          ? integerValue(formData, "sortOrder", 0)
          : ((await prisma.ticketQuestion.findFirst({
              where: { eventId },
              orderBy: { sortOrder: "desc" },
              select: { sortOrder: true },
            }))?.sortOrder ?? -1) + 1,
    },
  });
  await prisma.ticketAuditLog.create({
    data: {
      eventId,
      actorUserId: session.user.id,
      action: "QUESTION_CREATED",
      entityType: "TicketQuestion",
      entityId: question.id,
    },
  });
  await logAudit({
    action: "create",
    entity: "ticketQuestion",
    entityId: eventId,
    target: `${await ticketEventTitle(eventId)}: ${labelNl}`,
  });
  refreshTicketEvent(locale, eventId);
}

export async function reorderTicketQuestionsAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  await requireTicketEventCapability(eventId, "MANAGE_EVENT");
  const ids = formData.getAll("ids").map(String);
  await prisma.$transaction(
    ids.map((id, index) =>
      prisma.ticketQuestion.update({
        where: { id },
        data: { sortOrder: index },
      })
    )
  );
  await logAudit({
    action: "reorder",
    entity: "ticketQuestion",
    entityId: eventId,
    target: `${await ticketEventTitle(eventId)}`,
    summary: "volgorde van deelnemersvragen gewijzigd",
  });
  refreshTicketEvent(locale, eventId);
}

export async function archiveTicketQuestionAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const questionId = value(formData, "questionId") || value(formData, "id");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  await requireTicketEventCapability(eventId, "MANAGE_EVENT");
  const question = await prisma.ticketQuestion.findFirst({ where: { id: questionId, eventId } });
  if (!question) throw new Error("QUESTION_NOT_FOUND");
  await prisma.ticketQuestion.update({ where: { id: question.id }, data: { active: false } });
  await logAudit({
    action: "delete",
    entity: "ticketQuestion",
    entityId: eventId,
    target: `${await ticketEventTitle(eventId)}: ${question.labelNl}`,
    summary: "vraag gearchiveerd; gegeven antwoorden blijven bewaard",
  });
  refreshTicketEvent(locale, eventId);
}

/**
 * Een vraag die nog niemand beantwoord heeft, echt weggooien.
 *
 * Archiveren houdt de vraag in leven omdat een antwoord ernaar wijst
 * (`Restrict`) en de deelnemerslijst anders een kolom zonder kop overhoudt.
 * Zonder antwoorden bestaat dat bezwaar niet, en dan is een vraag die je per
 * ongeluk aanmaakte gewoon een vergissing die weg mag.
 */
export async function deleteTicketQuestionAction(
  formData: FormData,
): Promise<TicketDeleteResult> {
  const eventId = value(formData, "eventId");
  const questionId = value(formData, "questionId") || value(formData, "id");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  try {
    await requireTicketEventCapability(eventId, "MANAGE_EVENT");
    const question = await prisma.ticketQuestion.findFirst({ where: { id: questionId, eventId } });
    if (!question) return { ok: false, error: "QUESTION_NOT_FOUND" };

    const deleted = await prisma.$transaction(async (tx) => {
      const answered = await tx.ticketOrderItemAnswer.count({
        where: { eventId, questionId: question.id },
      });
      if (answered > 0) return false;
      await tx.ticketQuestion.delete({ where: { id: question.id } });
      return true;
    });
    if (!deleted) return { ok: false, error: "QUESTION_HAS_ANSWERS" };

    await logAudit({
      action: "delete",
      entity: "ticketQuestion",
      entityId: eventId,
      target: `${await ticketEventTitle(eventId)}: ${question.labelNl}`,
      summary: "vraag verwijderd; ze was nog niet beantwoord",
    });
    refreshTicketEvent(locale, eventId);
    return { ok: true };
  } catch (error) {
    unstable_rethrow(error);
    const code = error instanceof Error ? error.message : "";
    if (code === "FORBIDDEN" || code === "TICKET_EVENT_NOT_FOUND") return { ok: false, error: code };
    console.error("Deleting ticket question failed", error);
    throw error;
  }
}

export async function addTicketUserGrantAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_ACCESS");
  const role = roleSchema.parse(value(formData, "role"));
  const groupId = optionalValue(formData, "groupId");
  if (groupId) {
    const scope = value(formData, "scope") === "LEADS_ONLY" ? "LEADS_ONLY" : "ALL_MEMBERS";
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "TicketEvent" WHERE "id" = ${eventId} FOR UPDATE`;
      await tx.ticketEventGroupGrant.upsert({
        where: { eventId_groupId: { eventId, groupId } },
        update: { role, scope, grantedById: session.user.id },
        create: { eventId, groupId, role, scope, grantedById: session.user.id },
      });
      await tx.ticketAuditLog.create({
        data: {
          eventId,
          actorUserId: session.user.id,
          action: "ACCESS_GRANTED",
          entityType: "TicketEventGroupGrant",
          metadata: { role, groupId, scope },
        },
      });
    });
    const group = await prisma.group.findUnique({
      where: { id: groupId },
      select: { nameNl: true },
    });
    await logAudit({
      action: "grant",
      entity: "ticketAccess",
      entityId: eventId,
      target: await ticketEventTitle(eventId),
      summary: `post ${group?.nameNl ?? groupId} kreeg de rol ${role} (${
        scope === "LEADS_ONLY" ? "enkel de verantwoordelijke" : "elk lid"
      })`,
    });
  } else {
    const userId = optionalValue(formData, "userId");
    const email = optionalValue(formData, "email")?.toLowerCase();
    const user = userId
      ? await prisma.user.findUnique({ where: { id: userId } })
      : email
        ? await prisma.user.findUnique({ where: { email } })
        : null;
    if (!user || !user.active) throw new Error("USER_NOT_FOUND");
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "TicketEvent" WHERE "id" = ${eventId} FOR UPDATE`;
      const existingGrant = await tx.ticketEventUserGrant.findUnique({
        where: { eventId_userId: { eventId, userId: user.id } },
        select: { role: true },
      });
      if (existingGrant?.role === "OWNER" && role !== "OWNER") {
        const ownerCount = await tx.ticketEventUserGrant.count({ where: { eventId, role: "OWNER" } });
        if (ownerCount <= 1) throw new Error("LAST_OWNER_CANNOT_BE_DEMOTED");
      }
      await tx.ticketEventUserGrant.upsert({
        where: { eventId_userId: { eventId, userId: user.id } },
        update: { role, grantedById: session.user.id },
        create: { eventId, userId: user.id, role, grantedById: session.user.id },
      });
      await tx.ticketAuditLog.create({
        data: {
          eventId,
          actorUserId: session.user.id,
          action: "ACCESS_GRANTED",
          entityType: "TicketEventUserGrant",
          metadata: { role, userId: user.id },
        },
      });
    });
    await logAudit({
      action: "grant",
      entity: "ticketAccess",
      entityId: eventId,
      target: await ticketEventTitle(eventId),
      summary: `${user.name} kreeg de rol ${role}`,
    });
  }
  refreshTicketEvent(locale, eventId);
}

/**
 * De standaardregel per event aan- of uitzetten.
 *
 * Staat ze aan, dan kan elke praesidiumpost dit event scannen (en bij een event
 * van een werkgroep ook die werkgroep zelf), zonder dat er een grant voor hen
 * staat. Uit zetten doe je voor een gastenlijst die niet bij iedereen hoort te
 * liggen: wie kan scannen, krijgt met het offline-manifest de namen van alle
 * deelnemers op zijn toestel.
 */
export async function setTicketOpenScanningAction(
  _previousState: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const open = value(formData, "openScanning") === "1";
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_ACCESS");

  await prisma.ticketEvent.update({ where: { id: eventId }, data: { openScanning: open } });
  await prisma.ticketAuditLog.create({
    data: {
      eventId,
      actorUserId: session.user.id,
      action: open ? "ACCESS_GRANTED" : "ACCESS_REVOKED",
      entityType: "TicketEvent",
      entityId: eventId,
      metadata: { openScanning: open },
    },
  });
  await logAudit({
    action: "update",
    entity: "ticketAccess",
    entityId: eventId,
    target: await ticketEventTitle(eventId),
    summary: open
      ? "elke post mag dit event scannen"
      : "enkel wie een toekenning heeft, mag dit event scannen",
  });

  refreshTicketEvent(locale, eventId);
  return saveOk();
}

export async function removeTicketUserGrantAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const grantId = value(formData, "grantId") || value(formData, "id");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_ACCESS");
  const isGroup = value(formData, "kind") === "group";
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "TicketEvent" WHERE "id" = ${eventId} FOR UPDATE`;
    if (isGroup) {
      const grant = await tx.ticketEventGroupGrant.findFirst({ where: { id: grantId, eventId } });
      if (!grant) throw new Error("GRANT_NOT_FOUND");
      await tx.ticketEventGroupGrant.delete({ where: { id: grant.id } });
    } else {
      const grant = await tx.ticketEventUserGrant.findFirst({ where: { id: grantId, eventId } });
      if (!grant) throw new Error("GRANT_NOT_FOUND");
      if (grant.role === "OWNER") {
        const owners = await tx.ticketEventUserGrant.count({ where: { eventId, role: "OWNER" } });
        if (owners <= 1) throw new Error("LAST_OWNER_CANNOT_BE_REMOVED");
      }
      await tx.ticketEventUserGrant.delete({ where: { id: grant.id } });
    }
    await tx.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "ACCESS_REVOKED",
        entityType: isGroup ? "TicketEventGroupGrant" : "TicketEventUserGrant",
        entityId: grantId,
      },
    });
  });
  await logAudit({
    action: "revoke",
    entity: "ticketAccess",
    entityId: eventId,
    target: await ticketEventTitle(eventId),
    summary: isGroup ? "toegang van een post ingetrokken" : "toegang van een persoon ingetrokken",
  });
  refreshTicketEvent(locale, eventId);
}

export async function createTicketGateAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_ACCESS");
  const name = limitedValue(formData, "name", 160);
  if (!name) throw new Error("NAME_REQUIRED");
  const gate = await prisma.ticketGate.create({
    data: {
      eventId,
      code: `${codeFrom(value(formData, "code") || name)}_${randomBytes(2).toString("hex").toUpperCase()}`,
      name,
    },
  });
  await prisma.ticketAuditLog.create({
    data: {
      eventId,
      actorUserId: session.user.id,
      action: "GATE_CREATED",
      entityType: "TicketGate",
      entityId: gate.id,
    },
  });
  await logAudit({
    action: "create",
    entity: "ticketGate",
    entityId: eventId,
    target: `${await ticketEventTitle(eventId)}: ${name}`,
  });
  refreshTicketEvent(locale, eventId);
}

export async function setTicketGateActiveAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const gateId = value(formData, "gateId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_ACCESS");
  const active = value(formData, "active") === "true";
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "TicketEvent" WHERE "id" = ${eventId} FOR UPDATE`;
    const gate = await tx.ticketGate.findFirst({ where: { id: gateId, eventId } });
    if (!gate) throw new Error("GATE_NOT_FOUND");
    if (!active && gate.active) {
      const activeGates = await tx.ticketGate.count({ where: { eventId, active: true } });
      if (activeGates <= 1) throw new Error("LAST_GATE_CANNOT_BE_DISABLED");
    }
    await tx.ticketGate.update({ where: { id: gate.id }, data: { active } });
    await tx.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: active ? "GATE_ENABLED" : "GATE_DISABLED",
        entityType: "TicketGate",
        entityId: gate.id,
      },
    });
  });
  await logAudit({
    action: "update",
    entity: "ticketGate",
    entityId: eventId,
    target: await ticketEventTitle(eventId),
    summary: active ? "scanpoort aangezet" : "scanpoort uitgezet",
  });
  refreshTicketEvent(locale, eventId);
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/toegang`));
}

export async function revokeTicketScanDeviceAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const deviceId = value(formData, "deviceId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_ACCESS");
  const device = await prisma.ticketScanDevice.findFirst({ where: { id: deviceId, eventId } });
  if (!device) throw new Error("DEVICE_NOT_FOUND");
  if (!device.revokedAt) {
    await prisma.$transaction([
      prisma.ticketScanDevice.update({ where: { id: device.id }, data: { revokedAt: new Date() } }),
      prisma.ticketAuditLog.create({
        data: {
          eventId,
          actorUserId: session.user.id,
          action: "SCAN_DEVICE_REVOKED",
          entityType: "TicketScanDevice",
          entityId: device.id,
        },
      }),
    ]);
    await logAudit({
      action: "revoke",
      entity: "ticketScanDevice",
      entityId: eventId,
      target: `${await ticketEventTitle(eventId)}: ${device.label}`,
      summary: "scantoestel ingetrokken",
    });
  }
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/toegang`));
}

/**
 * Zet de bevestigingsmail opnieuw klaar, hoogstens één tegelijk en niet binnen
 * twee minuten na de vorige (`queueConfirmationResend`). Een klik die niets
 * doet, zegt waarom: zonder melding bleef een beheerder klikken, en kreeg een
 * koper dezelfde mail 132 keer.
 */
export async function resendTicketOrderConfirmationAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const orderId = value(formData, "orderId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_ORDERS");
  const order = await prisma.ticketOrder.findFirst({ where: { id: orderId, eventId } });
  if (!order || !["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(order.status)) {
    return saveError("ORDER_NOT_DELIVERABLE");
  }
  const decision = await queueConfirmationResend({
    eventId,
    orderId,
    recipient: order.buyerEmail,
    actorUserId: session.user.id,
  });
  if (decision.kind === "alreadyQueued") return saveError("CONFIRMATION_ALREADY_QUEUED");
  if (decision.kind === "recentlySent") return saveError("CONFIRMATION_RECENTLY_SENT");
  await logAudit({
    action: "send",
    entity: "ticketOrder",
    entityId: orderId,
    target: order.buyerEmail,
    summary: `bevestigingsmail opnieuw verstuurd voor ${await ticketEventTitle(eventId)}`,
  });
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/bestellingen`));
  return saveOk();
}

export async function refundTicketsAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const orderId = value(formData, "orderId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "REFUND");
  const orderItemIds = formData.getAll("orderItemId").map(String).filter(Boolean);
  await requestTicketRefund({
    eventId,
    orderId,
    orderItemIds,
    requestedById: session.user.id,
    reason: limitedOptionalValue(formData, "reason", 1_000),
  });
  await logAudit({
    action: "refund",
    entity: "ticketOrder",
    entityId: orderId,
    target: await ticketEventTitle(eventId),
    summary: `${orderItemIds.length} ticket(s) terugbetaald`,
  });
  refreshTicketEvent(locale, eventId);
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/bestellingen`));
}

/** Wat `requestTicketRefund` gooit en het beheer zelf kan uitleggen. */
const EXPECTED_REFUND_ERRORS = new Set([
  "INVALID_REFUND_ITEMS",
  "TICKET_NOT_REFUNDABLE",
  "TICKET_ALREADY_CHECKED_IN",
  "REFUND_ALREADY_REQUESTED",
  "REFUND_NOT_MANUAL",
  "PAYMENT_NOT_FOUND",
]);

/**
 * Tickets van een Bancontact-bestelling als terugbetaald boeken, nadat de
 * penning het geld met de hand teruggestort heeft. Er gaat niets naar de
 * provider: Bancontact betaalt voor ons niet terug via de API. De tickets
 * vervallen en hun plaatsen komen vrij, net als bij een terugbetaling via
 * Mollie.
 */
export async function refundTicketsManuallyAction(
  _previous: SaveState,
  formData: FormData
): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const orderId = value(formData, "orderId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "REFUND");
  const orderItemIds = formData.getAll("orderItemId").map(String).filter(Boolean);
  if (orderItemIds.length === 0) return saveError("INVALID_REFUND_ITEMS");
  const reason = limitedOptionalValue(formData, "reason", 1_000);
  if (!reason) return saveError("REASON_REQUIRED");
  try {
    await requestTicketRefund({
      eventId,
      orderId,
      orderItemIds,
      requestedById: session.user.id,
      reason,
      manual: true,
    });
  } catch (error) {
    if (error instanceof Error && EXPECTED_REFUND_ERRORS.has(error.message)) {
      return saveError(error.message);
    }
    throw error;
  }
  await logAudit({
    action: "refund",
    entity: "ticketOrder",
    entityId: orderId,
    target: await ticketEventTitle(eventId),
    summary: `${orderItemIds.length} ticket(s) met de hand terugbetaald (Bancontact)`,
  });
  refreshTicketEvent(locale, eventId);
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/bestellingen`));
  return saveOk();
}

/** Wat het verwijderen van een deelnemer verwacht kan zien en zelf uitlegt. */
const EXPECTED_REMOVE_ERRORS = new Set([
  ...EXPECTED_REFUND_ERRORS,
  "ATTENDEE_NOT_FOUND",
  "TICKET_NOT_VALID",
  "REFUND_MANUAL_ONLY",
  "PAYMENT_REFERENCE_MISSING",
]);

/**
 * Eén deelnemer (één ticket) uit een bestelling halen, vanaf het tabblad
 * Deelnemers. Met `refund=on` loopt het langs de gewone terugbetaling via
 * Mollie (recht `REFUND`); zonder wordt het ticket enkel ingetrokken en blijft
 * het geld staan (recht `MANAGE_ORDERS`). In beide gevallen werkt het ticket
 * niet meer aan de ingang, komt de plaats vrij en blijven de andere tickets van
 * de bestelling geldig.
 *
 * Met `notify=on` krijgt de koper een mail met de `reason` (verplicht dan),
 * via de ticket-outbox. Zie docs/design-decisions.md, "Een deelnemer
 * verwijderen".
 */
export async function removeTicketAttendeeAction(formData: FormData): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const orderItemId = value(formData, "orderItemId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const refund = checkboxValue(formData, "refund");
  const notify = checkboxValue(formData, "notify");
  const reason = limitedOptionalValue(formData, "reason", 2_000);
  const { session } = await requireTicketEventCapability(
    eventId,
    refund ? "REFUND" : "MANAGE_ORDERS"
  );
  if (notify && !reason) return saveError("REASON_REQUIRED");
  const item = await prisma.ticketOrderItem.findFirst({
    where: { id: orderItemId, eventId },
    select: { orderId: true, attendeeName: true, totalCents: true, order: { select: { buyerEmail: true } } },
  });
  if (!item) return saveError("ATTENDEE_NOT_FOUND");

  try {
    if (refund) {
      const result = await requestTicketRefund({
        eventId,
        orderId: item.orderId,
        orderItemIds: [orderItemId],
        requestedById: session.user.id,
        reason: reason ?? "Deelnemer verwijderd",
      });
      // Een terugbetaling die Mollie meteen weigert, zet het ticket terug op
      // geldig (`failTicketRefund`): dan is er niets verwijderd.
      if (result.status === "FAILED") return saveError("REFUND_FAILED");
    } else {
      await voidTicketWithoutRefund({ eventId, orderItemId, actorUserId: session.user.id });
    }
  } catch (error) {
    if (error instanceof Error && EXPECTED_REMOVE_ERRORS.has(error.message)) {
      return saveError(error.message);
    }
    throw error;
  }
  if (notify && reason) {
    const payload: TicketCancelledPayload = {
      orderItemId,
      reason,
      refundCents: refund ? item.totalCents : null,
    };
    await prisma.ticketOutboxMessage.create({
      data: {
        eventId,
        // Met de bestelling erbij: het wissen van een account ruimt zo ook
        // deze mail (en de reden erin) op.
        orderId: item.orderId,
        type: TICKET_CANCELLED,
        dedupeKey: `ticket-cancelled:${orderItemId}`,
        recipient: item.order.buyerEmail,
        payload,
      },
    });
  }
  await logAudit({
    action: refund ? "refund" : "delete",
    entity: "ticketOrder",
    entityId: item.orderId,
    target: await ticketEventTitle(eventId),
    summary: `ticket van ${item.attendeeName} verwijderd, ${refund ? "terugbetaald" : "zonder terugbetaling"}${notify ? ", koper gemaild" : ""}`,
  });
  refreshTicketEvent(locale, eventId);
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/deelnemers`));
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/bestellingen`));
  return saveOk();
}

/**
 * Haalt bij Bancontact de rekening op waarop een koper betaalde, voor een
 * betaling waar ze nog niet bij staat (van voor deze kolom bestond, of omdat de
 * eerste poging na de betaling mislukte).
 */
export async function fetchTicketRefundAccountAction(formData: FormData): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const paymentId = value(formData, "paymentId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  await requireTicketEventCapability(eventId, "REFUND");
  const payment = await prisma.ticketPayment.findFirst({
    where: { id: paymentId, order: { eventId } },
    select: { id: true },
  });
  if (!payment) return saveError("REFUND_IBAN_UNAVAILABLE");
  const result = await fetchBancontactRefundAccount(payment.id);
  if (result.status === "error") return saveError(result.code);
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/bestellingen`));
  return saveOk();
}

/**
 * Een betaling die apart stond om terug te betalen (`NEEDS_REFUND`), afvinken
 * nadat iemand het geld met de hand teruggaf. Zelf betaalt dit niets terug.
 */
export async function markTicketPaymentRefundedAction(formData: FormData): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const paymentId = value(formData, "paymentId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "REFUND");
  const marked = await markPaymentRefundedManually({
    eventId,
    paymentId,
    actorUserId: session.user.id,
  });
  if (!marked) return saveError("PAYMENT_NOT_AWAITING_REFUND");
  // Op de bestelling, net als de andere regels over bestellingen: de betaling
  // zelf staat in het auditlog van het ticketsysteem (`PAYMENT_REFUNDED_MANUALLY`).
  await logAudit({
    action: "refund",
    entity: "ticketOrder",
    entityId: marked.orderId,
    target: await ticketEventTitle(eventId),
    summary: "betaling zonder ticket met de hand terugbetaald",
  });
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/bestellingen`));
  return saveOk();
}

/**
 * Maakt (of vernieuwt) de private voorverkooplink van een event.
 *
 * Vernieuwen maakt de vorige link meteen waardeloos; dat is de bedoeling, want
 * het is de enige manier om een link terug te nemen die te breed gedeeld werd.
 * De cookies die met de oude link gezet werden, vallen daardoor ook door de
 * mand: de vergelijking gebeurt telkens opnieuw tegen wat hier staat.
 */
export async function createPresaleLinkAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");

  const presaleToken = newPresaleToken();
  await prisma.$transaction([
    prisma.ticketEvent.update({ where: { id: eventId }, data: { presaleToken } }),
    prisma.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "EVENT_UPDATED",
        entityType: "TicketEvent",
        entityId: eventId,
        metadata: { presaleLink: "regenerated" },
      },
    }),
  ]);
  await logAudit({
    action: "update",
    entity: "ticketEvent",
    entityId: eventId,
    target: await ticketEventTitle(eventId),
    summary: "private voorverkooplink aangemaakt of vernieuwd",
  });
  refreshTicketEvent(locale, eventId);
}

/** Trekt de private voorverkooplink in; bestaande links werken meteen niet meer. */
export async function revokePresaleLinkAction(formData: FormData): Promise<void> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");

  await prisma.$transaction([
    prisma.ticketEvent.update({ where: { id: eventId }, data: { presaleToken: null } }),
    prisma.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "EVENT_UPDATED",
        entityType: "TicketEvent",
        entityId: eventId,
        metadata: { presaleLink: "revoked" },
      },
    }),
  ]);
  await logAudit({
    action: "update",
    entity: "ticketEvent",
    entityId: eventId,
    target: await ticketEventTitle(eventId),
    summary: "private voorverkooplink ingetrokken",
  });
  refreshTicketEvent(locale, eventId);
}

/**
 * Na een wissel tussen openbaar en privé: de lijsten waar het event in hoort te
 * verschijnen of te verdwijnen. Het nieuws leest uit een eigen cache
 * (`lib/news/load.ts`) die `revalidatePath` niet raakt; zonder `updateTag` bleef
 * een net privé gezet event nog een minuut in het nieuws staan.
 */
function refreshTicketVisibility(locale: "nl" | "en", eventId: string, slug: string) {
  refreshTicketEvent(locale, eventId);
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/instellingen`));
  revalidatePath(localePath(locale, `/tickets/${slug}`));
  updateTag(NEWS_TAG);
}

/**
 * Zet een ticketevent privé: het verdwijnt uit /tickets, de kalender, het
 * nieuws, de homepage en de app, en is enkel nog te openen en te kopen via de
 * privélink. Zie lib/ticketing/privateLink.ts.
 *
 * Een token dat er al stond, blijft: wie het event per ongeluk openbaar zette
 * en terug privé zet, krijgt dezelfde link terug die al gedeeld was. Enkel
 * {@link renewPrivateLinkAction} maakt een nieuwe.
 */
export async function makeTicketEventPrivateAction(formData: FormData): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session, event } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");

  const privateToken = event.privateToken ?? newPrivateToken();
  await prisma.$transaction([
    prisma.ticketEvent.update({ where: { id: eventId }, data: { isPrivate: true, privateToken } }),
    prisma.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "EVENT_UPDATED",
        entityType: "TicketEvent",
        entityId: eventId,
        metadata: { visibility: "private" },
      },
    }),
  ]);
  await logAudit({
    action: "update",
    entity: "ticketEvent",
    entityId: eventId,
    target: event.titleNl,
    summary: "privé gezet: enkel via de privélink",
  });
  refreshTicketVisibility(locale, eventId, event.slug);
  return saveOk();
}

/**
 * Zet een privé-event terug openbaar. Het token blijft bewaard (zie
 * {@link makeTicketEventPrivateAction}); de link leidt zolang gewoon naar de
 * openbare pagina.
 */
export async function makeTicketEventPublicAction(formData: FormData): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session, event } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");

  await prisma.$transaction([
    prisma.ticketEvent.update({ where: { id: eventId }, data: { isPrivate: false } }),
    prisma.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "EVENT_UPDATED",
        entityType: "TicketEvent",
        entityId: eventId,
        metadata: { visibility: "public" },
      },
    }),
  ]);
  await logAudit({
    action: "update",
    entity: "ticketEvent",
    entityId: eventId,
    target: event.titleNl,
    summary: "terug openbaar gezet",
  });
  refreshTicketVisibility(locale, eventId, event.slug);
  return saveOk();
}

/**
 * Vervangt de privélink door een nieuwe. De oude werkt meteen niet meer, ook
 * niet voor wie hem al volgde: de cookie wordt telkens tegen het huidige token
 * vergeleken. Wie al besteld heeft, houdt zijn tickets en vindt ze in "Mijn
 * tickets" en in zijn bevestigingsmail.
 */
export async function renewPrivateLinkAction(formData: FormData): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session, event } = await requireTicketEventCapability(eventId, "MANAGE_EVENT");

  await prisma.$transaction([
    prisma.ticketEvent.update({
      where: { id: eventId },
      data: { privateToken: newPrivateToken() },
    }),
    prisma.ticketAuditLog.create({
      data: {
        eventId,
        actorUserId: session.user.id,
        action: "EVENT_UPDATED",
        entityType: "TicketEvent",
        entityId: eventId,
        metadata: { privateLink: "regenerated" },
      },
    }),
  ]);
  await logAudit({
    action: "update",
    entity: "ticketEvent",
    entityId: eventId,
    target: event.titleNl,
    summary: "privélink vernieuwd",
  });
  refreshTicketVisibility(locale, eventId, event.slug);
  return saveOk();
}


/** Een eenvoudige vorm voor een e-mailadres; de mailserver beslist de rest. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Bovengrens op een manueel bedrag: een typfout van een nul mag geen €5000 worden. */
const MAX_MANUAL_TICKET_CENTS = 100_000;

/**
 * Een ticket met de hand uitgeven, zonder dat de deelnemer door de shop gaat
 * (tabblad Deelnemers). Zie `issueManualTicket` voor wat het doet; hier enkel
 * de invoer en de melding.
 */
export async function issueManualTicketAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_ORDERS");
  const attendeeName = value(formData, "attendeeName").trim().slice(0, 200);
  const attendeeEmail = value(formData, "attendeeEmail").trim().toLowerCase();
  const ticketTypeId = value(formData, "ticketTypeId");
  const notify = checkboxValue(formData, "notify");
  if (!attendeeName) return saveError("NAME_REQUIRED");
  if (!EMAIL_PATTERN.test(attendeeEmail) || attendeeEmail.length > 320) return saveError("INVALID_EMAIL");
  let amountCents: number;
  try {
    amountCents = parseEuroAmount(formData.get("amount") || "0");
  } catch {
    return saveError("INVALID_AMOUNT");
  }
  if (amountCents > MAX_MANUAL_TICKET_CENTS) return saveError("INVALID_AMOUNT");

  let reference: string;
  try {
    ({ reference } = await issueManualTicket({
      eventId,
      ticketTypeId,
      attendeeName,
      attendeeEmail,
      amountCents,
      actorUserId: session.user.id,
      notify,
      locale,
    }));
  } catch (error) {
    if (error instanceof ManualTicketError) return saveError(error.code);
    throw error;
  }
  await logAudit({
    action: "create",
    entity: "ticketOrder",
    target: await ticketEventTitle(eventId),
    summary: `ticket met de hand uitgegeven aan ${attendeeName} (${reference}), ${(amountCents / 100).toFixed(2)} euro${notify ? ", gemaild" : ""}`,
  });
  refreshTicketEvent(locale, eventId);
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/deelnemers`));
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/bestellingen`));
  return saveOk();
}

const CHANGE_TYPE_ERROR_SET = new Set<string>(CHANGE_TYPE_ERRORS);

/**
 * Een ticket van type wisselen (upgrade of downgrade), met desgewenst een mail
 * aan de koper. Het geld verandert niet mee; zie `changeTicketType`.
 */
export async function changeTicketTypeAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const orderItemId = value(formData, "orderItemId");
  const ticketTypeId = value(formData, "ticketTypeId");
  const locale = localeSchema.parse(value(formData, "locale") || "nl");
  const notify = checkboxValue(formData, "notify");
  const message = limitedOptionalValue(formData, "message", 2_000);
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_ORDERS");

  let result: Awaited<ReturnType<typeof changeTicketType>>;
  try {
    result = await changeTicketType({ eventId, orderItemId, ticketTypeId, actorUserId: session.user.id });
  } catch (error) {
    if (error instanceof Error && CHANGE_TYPE_ERROR_SET.has(error.message)) return saveError(error.message);
    throw error;
  }
  if (notify) {
    const order = await prisma.ticketOrder.findUnique({
      where: { id: result.orderId },
      select: { buyerEmail: true },
    });
    if (order) {
      const payload: TicketChangedPayload = {
        orderItemId,
        fromName: result.fromName,
        toName: result.toName,
        message,
      };
      await prisma.ticketOutboxMessage.create({
        data: {
          eventId,
          orderId: result.orderId,
          type: TICKET_CHANGED,
          dedupeKey: `ticket-changed:${orderItemId}:${randomBytes(8).toString("hex")}`,
          recipient: order.buyerEmail,
          payload,
        },
      });
    }
  }
  await logAudit({
    action: "update",
    entity: "ticketOrder",
    entityId: result.orderId,
    target: await ticketEventTitle(eventId),
    summary: `ticket van ${result.attendeeName} omgezet van ${result.fromName} naar ${result.toName}${notify ? ", koper gemaild" : ""}`,
  });
  refreshTicketEvent(locale, eventId);
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/deelnemers`));
  revalidatePath(localePath(locale, `/admin/tickets/${eventId}/bestellingen`));
  return saveOk();
}

/**
 * Een bericht aan de deelnemers van een event: allemaal, of die van een of
 * meer tickettypes en/of groepen (praesidium, erelid, lid, niet-lid). Eén mail
 * per adres, enkel aan geldige tickets (`pickRecipients`). De mails gaan langs
 * de ticket-outbox, achter de bevestigingen van wie net kocht; bij honderden
 * deelnemers duurt het dus enkele minuten voor iedereen ze heeft.
 */
export async function sendAttendeeMessageAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const eventId = value(formData, "eventId");
  const mailLocale = value(formData, "mailLocale") === "en" ? "en" : "nl";
  const { session } = await requireTicketEventCapability(eventId, "MANAGE_ORDERS");
  const subject = value(formData, "subject").trim().slice(0, 200);
  const message = value(formData, "message").trim().slice(0, 5_000);
  if (!subject) return saveError("SUBJECT_REQUIRED");
  if (!message) return saveError("MESSAGE_REQUIRED");
  const ticketTypeIds = formData.getAll("ticketTypeId").map(String).filter(Boolean);
  const groups = formData
    .getAll("group")
    .map((entry) => parseAttendeeGroup(String(entry)))
    .filter((group): group is AttendeeGroup => group !== null);

  const recipients = pickRecipients(await recipientCandidates(eventId), { ticketTypeIds, groups });
  if (recipients.length === 0) return saveError("NO_RECIPIENTS");

  const batch = randomBytes(8).toString("hex");
  const senderName = session.user.name?.trim() || null;
  await prisma.ticketOutboxMessage.createMany({
    data: recipients.map((recipient) => {
      const payload: AttendeeMessagePayload = {
        name: recipient.name || null,
        subject,
        message,
        senderName,
        locale: mailLocale,
      };
      return {
        eventId,
        orderId: recipient.orderId,
        type: ATTENDEE_MESSAGE,
        dedupeKey: `attendee-message:${batch}:${recipient.email}`,
        recipient: recipient.email,
        payload,
      };
    }),
    skipDuplicates: true,
  });
  await prisma.ticketAuditLog.create({
    data: {
      eventId,
      actorUserId: session.user.id,
      action: "ATTENDEE_MESSAGE_QUEUED",
      entityType: "TicketEvent",
      entityId: eventId,
      // Zonder de tekst: dit logboek overleeft het archiveren van het event.
      metadata: { batch, recipients: recipients.length, ticketTypeIds, groups },
    },
  });
  await logAudit({
    action: "send",
    entity: "ticketOrder",
    target: await ticketEventTitle(eventId),
    summary: `bericht "${subject}" aan ${recipients.length} deelnemers`,
  });
  return saveOk();
}
