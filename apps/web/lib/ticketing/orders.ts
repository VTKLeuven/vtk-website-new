import "server-only";

import { randomUUID } from "node:crypto";
import type { Prisma, TicketQuestion as TicketQuestionModel } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { headers } from "next/headers";
import { getSession } from "@vtk/auth/server";
import { prisma } from "@vtk/db";
import { z } from "zod";
import {
  enabledPaymentMethods,
  reservationMinutes,
  ticketingBaseUrl,
  type PaymentProviderName,
} from "./config";
import {
  createOrderAccessToken,
  createOrderNumber,
  createPublicTicketId,
  createTicketCredential,
  secureTokenHash,
} from "./crypto";
import {
  commitReservedInventory,
  quantitiesByPool,
  releaseReservedInventory,
  reserveInventory,
  TicketInventoryError,
} from "./inventory";
import { isMemberSeat } from "./seats";
import {
  paymentGatewayFor,
  type CheckoutLine,
  type CheckoutResult,
  type CheckoutStatusResult,
} from "./payments";
import { orderAccessExpiry } from "./access";
import {
  isTransientDatabaseError,
  withOrderLock,
  withReservationTransaction,
} from "./transactions";
import { awaitingManualRefund, isPaymentSetAside } from "./paymentFlags";
import { publishedTicketDesign } from "./design";
import { getTicketTerms } from "./terms";
import {
  ticketTypeIsHidden,
  ticketTypeMemberPrice,
  ticketTypeNeedsMembership,
  ticketTypeRequiresLogin,
} from "./audience";
import { isInPresaleNow, nonMemberTypeSalesStart, viewerSalesStart, viewerTypeSalesStart } from "./presale";
import { presaleViewerFor } from "./presaleViewer";
import { hasPrivateTicketAccess } from "./privateLink";
import { userIsMember } from "@/lib/membership";
import { ticketViewerProfile } from "./viewerProfile";
import { getTicketViewerContact } from "./viewerContact";
import { accountHeldTicketsWhere, honoraryHeldTicketsWhere } from "./honorary";
import { sanitizeSourceKey } from "./source";

const answerValueSchema = z.union([
  z.string().max(2_000),
  z.boolean(),
  z.array(z.string().max(300)).max(30),
]);

export const checkoutRequestSchema = z.object({
  eventId: z.string().min(1),
  buyerName: z.string().trim().min(2).max(160),
  buyerEmail: z.string().trim().email().max(320).transform((value) => value.toLowerCase()),
  locale: z.enum(["nl", "en"]).default("nl"),
  termsAccepted: z.literal(true),
  paymentProvider: z.enum(["bancontact", "mollie", "mock"]).optional(),
  // Langs waar de koper kwam (`lib/ticketing/source.ts`). Optioneel en nooit
  // een reden om te weigeren: een rare waarde wordt opgeschoond of valt weg.
  source: z.string().max(200).optional().catch(undefined),
  sourceCampaign: z.string().max(200).optional().catch(undefined),
  items: z
    .array(
      z.object({
        ticketTypeId: z.string().min(1),
        // Aan de ledenprijs van dit type. Enkel voor een lid; zie hieronder.
        memberPrice: z.boolean().default(false),
        // Het ticket van een erelid aan de ereledenprijs
        // (`TicketType.honoraryPriceCents`).
        honoraryPrice: z.boolean().default(false),
        // Dezelfde vlag onder haar oude naam, van een shop die nog openstond
        // toen de ereledenprijs het vinkje "Gratis voor ereleden" verving.
        // Zonder deze regel viel ze weg en betaalde dat erelid de gewone prijs.
        honoraryFree: z.boolean().default(false),
        attendeeName: z.string().trim().min(2).max(160),
        attendeeEmail: z
          .union([z.string().trim().email().max(320), z.literal("")])
          .optional()
          .transform((value) => value || null),
        answers: z.record(z.string(), answerValueSchema).default({}),
      })
    )
    .min(1)
    .max(50),
});

export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;

export class TicketCheckoutError extends Error {
  constructor(
    public readonly code:
      | "EVENT_NOT_ON_SALE"
      | "INVALID_TICKET_TYPE"
      | "LOGIN_REQUIRED"
      | "MEMBERSHIP_REQUIRED"
      | "INVALID_QUANTITY"
      | "INVALID_ANSWER"
      | "TOO_MANY_RESERVATIONS"
      | "FREE_TICKET_LIMIT"
      | "SOLD_OUT"
      | "HONORARY_PRICE_USED"
      | "HONORARY_TICKET_LIMIT"
      | "ACCOUNT_TICKET_LIMIT"
      | "PRESALE_SELF_ONLY"
      | "PAYMENT_UNAVAILABLE",
    public readonly field?: string
  ) {
    super(code);
    this.name = "TicketCheckoutError";
  }
}

function isWithinWindow(now: Date, start: Date | null, end: Date | null): boolean {
  return (!start || start <= now) && (!end || end > now);
}

function validateAnswer(
  question: Pick<TicketQuestionModel, "required" | "type" | "options">,
  value: unknown
): boolean {
  if (value == null || value === "" || (Array.isArray(value) && value.length === 0)) {
    return !question.required;
  }
  if (question.type === "BOOLEAN") return typeof value === "boolean";
  if (question.type === "MULTIPLE_CHOICE") {
    if (!Array.isArray(value)) return false;
    const options = Array.isArray(question.options) ? question.options : [];
    return value.every((entry) => typeof entry === "string" && options.includes(entry));
  }
  if (question.type === "SINGLE_CHOICE") {
    const options = Array.isArray(question.options) ? question.options : [];
    return typeof value === "string" && options.includes(value);
  }
  return typeof value === "string" && value.trim().length > 0;
}

function localOrderUrl(locale: "nl" | "en", orderId: string): string {
  const prefix = locale === "en" ? "/en" : "";
  return `${ticketingBaseUrl()}${prefix}/tickets/bestelling/${orderId}`;
}

/**
 * Het r-nummer dat aan dit ticket mag hangen, of null.
 *
 * Enkel voor een event met `cardCheckIn`, en enkel het nummer van de **ingelogde
 * koper**: dat is wat we zeker weten. Wie voor vier man bestelt, krijgt dus één
 * ticket met kaartcheck-in; de andere drie gaan met hun QR of via de naamlijst
 * binnen, of een beheerder vult hun nummer achteraf aan op de deelnemerspagina.
 *
 * Heeft de koper al een ticket voor dit event, dan blijft het nieuwe leeg in
 * plaats van te botsen op de unieke index: een tweede bestelling is er per
 * definitie voor iemand anders, en een aankoop mag daar nooit op afspringen.
 */
async function buyerRNumberForCheckout(
  eventId: string,
  cardCheckIn: boolean,
  userId: string | undefined,
): Promise<string | null> {
  if (!cardCheckIn || !userId) return null;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { rNumber: true } });
  const rNumber = user?.rNumber?.trim().toLowerCase();
  if (!rNumber) return null;
  const taken = await prisma.ticketOrderItem.count({ where: { eventId, rNumber } });
  return taken > 0 ? null : rNumber;
}

/**
 * De naam van een bestelregel bij een soort met ledenprijs: met "lid" of
 * "niet-lid" erbij. Die regel draagt haar naam zelf mee naar de mail, de pdf,
 * de wallet en de scanner, dus zo staat het overal zonder dat elk van die
 * plaatsen de vlag moet kennen. Een soort zonder ledenprijs houdt haar naam.
 */
function ticketLineName(
  name: string,
  hasMemberPrice: boolean,
  memberPrice: boolean,
  locale: "nl" | "en",
  honoraryPrice = false,
): string {
  if (honoraryPrice) return `${name} (${locale === "en" ? "honorary member" : "erelid"})`;
  if (!hasMemberPrice) return name;
  if (memberPrice) return `${name} (${locale === "en" ? "member" : "lid"})`;
  return `${name} (${locale === "en" ? "non-member" : "niet-lid"})`;
}

export async function createTicketCheckout(
  rawInput: unknown,
  requestFingerprint: string | null
): Promise<{
  orderId: string;
  orderNumber: string;
  access: string;
  accessExpiresAt: Date;
  checkoutUrl: string;
}> {
  const input = checkoutRequestSchema.parse(rawInput);
  const methods = enabledPaymentMethods();
  if (input.paymentProvider && !methods.includes(input.paymentProvider)) {
    // De knop komt van dezelfde `enabledPaymentMethods()`, dus dit betekent dat
    // de browser een oudere pagina toont dan de server draait. Zonder deze
    // regel is dat niet te onderscheiden van een provider die weigert: de koper
    // ziet in beide gevallen dezelfde melding.
    console.error("Ticket checkout asked for a payment method that is not enabled", {
      requested: input.paymentProvider,
      enabled: methods,
    });
    throw new TicketCheckoutError("PAYMENT_UNAVAILABLE");
  }
  const now = new Date();
  const [session, terms] = await Promise.all([getSession(await headers()), getTicketTerms()]);
  // Erelid- en doelgroeptickets staan bij niemand anders in de lijst (zie
  // ticketing/queries.ts); deze controle is het slot erachter.
  const viewerProfile = await ticketViewerProfile(session?.user.id);
  // Een ledenticket staat bij een niet-lid niet in de lijst; dit is het slot
  // erachter. "Lid" is meer dan "heeft een account", zie lib/membership.
  const isMember = await userIsMember(session?.user.id);

  const event = await prisma.ticketEvent.findUnique({
    where: { id: input.eventId },
    include: {
      ticketTypes: {
        include: { inventoryPool: true },
      },
      questions: { where: { active: true }, orderBy: { sortOrder: "asc" } },
      presaleGroups: { select: { groupId: true } },
      accountingCode: { select: { code: true, name: true } },
    },
  });

  if (!event || event.status !== "PUBLISHED") {
    throw new TicketCheckoutError("EVENT_NOT_ON_SALE");
  }
  // Een privéverkoop staat bij niemand zonder de privélink op het scherm (zie
  // ticketing/privateLink.ts); dit is het slot erachter. Hetzelfde antwoord als
  // een event dat niet te koop staat, zodat het niet verraadt dat het bestaat.
  if (!(await hasPrivateTicketAccess(event))) {
    throw new TicketCheckoutError("EVENT_NOT_ON_SALE");
  }
  // Wie deze koper is voor de voorverkoop: zijn posten én zijn shiften. Dezelfde
  // bron als de shop, zodat wat je daar mag kiezen hier niet alsnog afketst.
  //
  // De verkoopstart zoals deze koper ze heeft: wie in de voorverkoop mag, begint
  // vroeger. Een tickettype met een eigen, latere start houdt die wel (zie
  // `lib/ticketing/presale.ts`); dat wordt hieronder per type getoetst.
  const presaleBuyer = await presaleViewerFor(session, [event]);
  if (!isWithinWindow(now, viewerSalesStart(event, presaleBuyer), event.salesEndAt)) {
    throw new TicketCheckoutError("EVENT_NOT_ON_SALE");
  }
  if (event.requireLogin && !session) {
    throw new TicketCheckoutError("LOGIN_REQUIRED");
  }
  if (input.items.length > event.maxTicketsPerAccount) {
    throw new TicketCheckoutError("INVALID_QUANTITY", "items");
  }
  // Tijdens de voorverkoop koopt een ingelogd account hoogstens één ticket,
  // en enkel op zijn eigen naam en e-mailadres. Wie met een privélink zonder
  // account koopt (bv. de band of sponsors), heeft geen account om op te sluiten.
  const presaleSelfOnly = isInPresaleNow(event, presaleBuyer, now) && session !== null;
  if (presaleSelfOnly) {
    if (input.items.length > 1) {
      throw new TicketCheckoutError("PRESALE_SELF_ONLY", "items");
    }
    // Hoofdletters en dubbele spaties tellen niet: de shop stuurt de naam en het
    // adres van het account zoals ze opgeslagen staan, en enkel `buyerEmail`
    // komt al in kleine letters uit het schema.
    const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
    const accountName = normalize(session.user.name);
    // De shop vult het voorkeursadres in (eventueel de persoonlijke mail);
    // elk adres van het account zelf is goed.
    const ownEmails = (await getTicketViewerContact(session)).ownEmails;
    const isOwnEmail = (value: string) => ownEmails.includes(normalize(value));
    const singleItem = input.items[0];
    if (
      normalize(input.buyerName) !== accountName ||
      !isOwnEmail(input.buyerEmail) ||
      normalize(singleItem.attendeeName) !== accountName ||
      (singleItem.attendeeEmail !== null && !isOwnEmail(singleItem.attendeeEmail))
    ) {
      throw new TicketCheckoutError("PRESALE_SELF_ONLY");
    }
  }
  if (event.oneTicketPerOrder && input.items.length > 1) {
    throw new TicketCheckoutError("INVALID_QUANTITY", "items");
  }

  const typeById = new Map(event.ticketTypes.map((type) => [type.id, type]));
  const countByType = new Map<string, number>();
  const normalizedItems = input.items.map((item) => {
    const type = typeById.get(item.ticketTypeId);
    if (
      !type ||
      !type.active ||
      !isWithinWindow(now, viewerTypeSalesStart(event, type, presaleBuyer), type.salesEndAt)
    ) {
      throw new TicketCheckoutError("INVALID_TICKET_TYPE", item.ticketTypeId);
    }
    // Een erelid- of doelgroepticket staat bij niemand anders in de lijst; wie het toch
    // meestuurt, krijgt hetzelfde antwoord als bij een onbestaand type. Deze
    // controle staat bewust voor die op de login: anders verraadt een
    // LOGIN_REQUIRED aan een uitgelogde bezoeker dat het type bestaat.
    if (ticketTypeIsHidden(type, viewerProfile)) {
      throw new TicketCheckoutError("INVALID_TICKET_TYPE", item.ticketTypeId);
    }
    if (
      !session &&
      ticketTypeRequiresLogin({ audience: type.audience, priceCents: type.unitPriceCents })
    ) {
      throw new TicketCheckoutError("LOGIN_REQUIRED", item.ticketTypeId);
    }
    if (ticketTypeNeedsMembership(type, isMember)) {
      throw new TicketCheckoutError("MEMBERSHIP_REQUIRED", item.ticketTypeId);
    }
    // De ledenprijs staat bij een niet-lid niet in de shop; dit is het slot
    // erachter. Een type zonder ledenprijs krijgt hetzelfde antwoord als een
    // onbestaand type: dan is de pagina ouder dan de instellingen.
    const memberPriceCents = ticketTypeMemberPrice(type);
    if (item.memberPrice && memberPriceCents === null) {
      throw new TicketCheckoutError("INVALID_TICKET_TYPE", item.ticketTypeId);
    }
    if (item.memberPrice && !session) {
      throw new TicketCheckoutError("LOGIN_REQUIRED", item.ticketTypeId);
    }
    if (item.memberPrice && !isMember) {
      throw new TicketCheckoutError("MEMBERSHIP_REQUIRED", item.ticketTypeId);
    }
    // Het erelidticket staat bij niemand anders in de shop; wie het toch
    // meestuurt, krijgt hetzelfde antwoord als bij een onbestaand type, zodat
    // het niet verraadt dat de optie bestaat.
    const honorary = item.honoraryPrice || item.honoraryFree;
    if (honorary && (type.honoraryPriceCents === null || item.memberPrice)) {
      throw new TicketCheckoutError("INVALID_TICKET_TYPE", item.ticketTypeId);
    }
    if (honorary && !session) {
      throw new TicketCheckoutError("LOGIN_REQUIRED", item.ticketTypeId);
    }
    if (honorary && !viewerProfile.honorary) {
      throw new TicketCheckoutError("INVALID_TICKET_TYPE", item.ticketTypeId);
    }
    const unitPriceCents = honorary
      ? type.honoraryPriceCents!
      : item.memberPrice
        ? memberPriceCents!
        : type.unitPriceCents;
    // Vastgelegd bij het bestellen: wie de plaats teruggeeft of terugbetaalt,
    // raakt zo dezelfde teller, ook als de koper intussen geen lid meer is.
    // Een erelid hoort bij de kring: zijn erelidticket neemt een ledenplaats.
    const memberSeat =
      honorary ||
      isMemberSeat({
        buyerIsMember: isMember,
        memberPrice: item.memberPrice,
        typeHasMemberPrice: memberPriceCents !== null,
      });
    // Een niet-ledenplaats kan later te koop gaan dan de rest van het type
    // (`nonMemberDelayMinutes`); de shop toont die regel dan nog dicht, en dit
    // is het slot erachter.
    if (
      !memberSeat &&
      !isWithinWindow(now, nonMemberTypeSalesStart(event, type, presaleBuyer), type.salesEndAt)
    ) {
      throw new TicketCheckoutError("INVALID_TICKET_TYPE", item.ticketTypeId);
    }
    countByType.set(type.id, (countByType.get(type.id) ?? 0) + 1);

    const questions = event.questions.filter(
      (question) => question.ticketTypeId == null || question.ticketTypeId === type.id
    );
    const answers = questions.flatMap((question) => {
      const value = item.answers[question.code] ?? item.answers[question.id];
      if (!validateAnswer(question, value)) {
        throw new TicketCheckoutError("INVALID_ANSWER", question.code);
      }
      if (value == null || value === "" || (Array.isArray(value) && value.length === 0)) {
        return [];
      }
      return [{
          questionId: question.id,
          questionCode: question.code,
          questionLabel: question.labelNl,
          value: value as Prisma.InputJsonValue,
        }];
    });

    return {
      eventId: event.id,
      ticketTypeId: type.id,
      inventoryPoolId: type.inventoryPoolId,
      memberSeat,
      honoraryPrice: honorary,
      ticketTypeCode: type.code,
      ticketTypeName: ticketLineName(
        input.locale === "en" && type.nameEn ? type.nameEn : type.nameNl,
        memberPriceCents !== null,
        item.memberPrice,
        input.locale,
        honorary,
      ),
      memberPrice: item.memberPrice,
      unitPriceCents,
      discountCents: 0,
      totalCents: unitPriceCents,
      attendeeName: item.attendeeName,
      attendeeEmail: item.attendeeEmail?.toLowerCase() ?? null,
      answers,
    };
  });

  for (const [typeId, count] of countByType) {
    const type = typeById.get(typeId)!;
    if (count < type.minPerOrder || count > type.maxPerOrder) {
      throw new TicketCheckoutError("INVALID_QUANTITY", typeId);
    }
  }
  // Hoogstens één erelidticket per event, ook binnen één bestelling.
  const honoraryCount = normalizedItems.filter((item) => item.honoraryPrice).length;
  if (honoraryCount > 1) throw new TicketCheckoutError("HONORARY_PRICE_USED");
  // Staat `honoraryOneTicket` aan, dan koopt een erelid hoogstens één ticket
  // voor dit event, aan welke prijs ook. Hangt aan het account, net als de
  // ereledenprijs: uitgelogd is een erelid voor de shop iedereen.
  const honoraryOneTicket = event.honoraryOneTicket && viewerProfile.honorary && session !== null;
  if (honoraryOneTicket && normalizedItems.length > 1) {
    throw new TicketCheckoutError("HONORARY_TICKET_LIMIT");
  }

  // Enkel de eerste bestelregel draagt het r-nummer: het is dat van de koper, en
  // een r-nummer kan per event maar aan één ticket hangen.
  const buyerRNumber = await buyerRNumberForCheckout(event.id, event.cardCheckIn, session?.user.id);

  const pendingSince = new Date(now.getTime() - 60 * 60 * 1000);
  const abuseFilters: Prisma.TicketOrderWhereInput[] = [
    { buyerEmail: input.buyerEmail },
    ...(requestFingerprint ? [{ requestFingerprint }] : []),
  ];
  const orderId = randomUUID();
  const accessExpiresAt = orderAccessExpiry(event.endsAt, now);
  const access = createOrderAccessToken(orderId, accessExpiresAt);
  const orderNumber = createOrderNumber(now);
  const expiresAt = new Date(now.getTime() + reservationMinutes() * 60_000);
  const totalCents = normalizedItems.reduce((sum, item) => sum + item.totalCents, 0);
  if (totalCents === 0 && !session) {
    throw new TicketCheckoutError("LOGIN_REQUIRED");
  }
  const poolQuantities = quantitiesByPool(normalizedItems);

  try {
    await withReservationTransaction(
      async (tx) => {
        const lockKeys = [
          `ticket-checkout:email:${event.id}:${input.buyerEmail}`,
          ...(requestFingerprint
            ? [`ticket-checkout:fingerprint:${event.id}:${requestFingerprint}`]
            : []),
          ...(session
            ? [`ticket-checkout:user:${event.id}:${session.user.id}`]
            : []),
        ].sort();
        for (const lockKey of lockKeys) {
          await tx.$queryRaw<Array<{ locked: number }>>`
            SELECT 1::integer AS "locked"
            FROM (
              SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0)) AS value
            ) AS acquired
          `;
        }
        const recentPending = await tx.ticketOrder.count({
          where: {
            eventId: event.id,
            createdAt: { gte: pendingSince },
            status: "PENDING_PAYMENT",
            reservationExpiresAt: { gt: now },
            OR: abuseFilters,
          },
        });
        if (recentPending >= 3) {
          throw new TicketCheckoutError("TOO_MANY_RESERVATIONS");
        }
        // En over de bestellingen heen: binnen het slot op deze koper, zodat
        // twee gelijktijdige bestellingen er samen niet twee krijgen. Een
        // terugbetaald of vervallen erelidticket telt niet meer.
        if (honoraryCount > 0 && session) {
          const used = await tx.ticketOrderItem.count({
            where: { ...honoraryHeldTicketsWhere(event.id, session.user.id), honoraryPrice: true },
          });
          if (used > 0) throw new TicketCheckoutError("HONORARY_PRICE_USED");
        }
        // Dezelfde telling voor de per-accountgrens: over alle bestellingen heen
        // binnen het slot op deze koper, zodat gelijktijdige bestellingen samen
        // nooit over het maximum gaan.
        if (session) {
          const held = await tx.ticketOrderItem.count({
            where: accountHeldTicketsWhere(event.id, session.user.id),
          });
          if (honoraryOneTicket && held > 0) {
            throw new TicketCheckoutError("HONORARY_TICKET_LIMIT");
          }
          if (presaleSelfOnly && held > 0) {
            throw new TicketCheckoutError("ACCOUNT_TICKET_LIMIT");
          }
          if (totalCents === 0) {
            // Bestelregels en geen tickets: een gratis bestelling krijgt haar
            // tickets pas in een tweede transactie, na dit slot. Telden we
            // tickets, dan zag een tweede gelijktijdige bestelling van dezelfde
            // koper er nog geen en kwam ze over het maximum.
            const validFreeTickets = await tx.ticketOrderItem.count({
              where: {
                eventId: event.id,
                order: {
                  buyerUserId: session.user.id,
                  totalCents: 0,
                  status: { in: ["PENDING_PAYMENT", "PAID", "PARTIALLY_REFUNDED"] },
                },
                OR: [{ ticket: null }, { ticket: { status: "VALID" } }],
              },
            });
            if (validFreeTickets + normalizedItems.length > event.maxTicketsPerAccount) {
              throw new TicketCheckoutError("FREE_TICKET_LIMIT");
            }
          }
          if (held + normalizedItems.length > event.maxTicketsPerAccount) {
            throw new TicketCheckoutError("ACCOUNT_TICKET_LIMIT");
          }
        }

        await tx.ticketOrder.create({
          data: {
            id: orderId,
            eventId: event.id,
            reference: orderNumber,
            accessTokenHash: secureTokenHash(access),
            accessExpiresAt,
            requestFingerprint,
            buyerUserId: session?.user.id ?? null,
            buyerName: input.buyerName,
            buyerEmail: input.buyerEmail,
            locale: input.locale === "en" ? "EN" : "NL",
            currency: event.currency,
            subtotalCents: totalCents,
            totalCents,
            reservationExpiresAt: expiresAt,
            termsAcceptedAt: now,
            termsVersion: terms.version,
            // Geen `source` meegestuurd (een oude pagina in een open tabblad):
            // niet gemeten, en dat is iets anders dan "direct".
            source: input.source === undefined ? null : (sanitizeSourceKey(input.source) ?? "direct"),
            sourceCampaign: sanitizeSourceKey(input.sourceCampaign),
            // Een kopie, geen verwijzing: dit is de code die in de betaalinfo
            // meegaat, en die blijft staan wanneer het event later een andere
            // krijgt. Zie `TicketOrder.accountingCode`.
            accountingCode: event.accountingCode?.code ?? null,
            accountingCodeName: event.accountingCode?.name ?? null,
            items: {
              create: normalizedItems.map((item, index) => ({
                ticketTypeId: item.ticketTypeId,
                inventoryPoolId: item.inventoryPoolId,
                memberSeat: item.memberSeat,
                honoraryPrice: item.honoraryPrice,
                ticketTypeCode: item.ticketTypeCode,
                ticketTypeName: item.ticketTypeName,
                unitPriceCents: item.unitPriceCents,
                memberPrice: item.memberPrice,
                discountCents: item.discountCents,
                totalCents: item.totalCents,
                attendeeName: item.attendeeName,
                attendeeEmail: item.attendeeEmail,
                rNumber: index === 0 ? buyerRNumber : null,
                answers: { create: item.answers },
              })),
            },
          },
        });
        await tx.ticketAuditLog.create({
          data: {
            eventId: event.id,
            actorUserId: session?.user.id ?? null,
            action: "ORDER_CREATED",
            entityType: "TicketOrder",
            entityId: orderId,
            metadata: { orderNumber, ticketCount: normalizedItems.length },
          },
        });
        // Als laatste, vlak voor de commit: de rij van de pot is de enige die
        // elke koper van dit event raakt, en vanaf deze UPDATE wacht de
        // volgende koper op ons. Hoe korter dat duurt, hoe sneller de rij
        // doorschuift. Zit de pot vol, dan rolt de bestelling hierboven mee terug.
        await reserveInventory(tx, event.id, poolQuantities);
      }
    );
  } catch (error) {
    // `field` zegt of de pot vol zit of enkel de plaatsen voor leden of voor
    // niet-leden; de code blijft SOLD_OUT, zodat de app er niets voor moet kennen.
    if (error instanceof TicketInventoryError && error.code === "SOLD_OUT") {
      throw new TicketCheckoutError(
        "SOLD_OUT",
        error.shortage === "POOL" ? undefined : error.shortage
      );
    }
    if (error instanceof Error && "code" in error && error.code === "SOLD_OUT") {
      throw new TicketCheckoutError("SOLD_OUT");
    }
    throw error;
  }

  // Vanaf hier staat de reservatie vast. Een fout die enkel zegt dat het druk
  // was (`isTransientDatabaseError`), mag de koper dus nooit "je bestelling is
  // niet doorgegaan" laten lezen: dan houdt een bestelling die hij niet kan
  // bereiken zijn plaatsen een halfuur vast, en maakt elke nieuwe poging er nog
  // een. Zie de twee gevallen hieronder.
  const toOrderPage = {
    orderId,
    orderNumber,
    access,
    accessExpiresAt,
    checkoutUrl: localOrderUrl(input.locale, orderId),
  };

  const paymentId = randomUUID();
  if (totalCents === 0) {
    try {
      await withOrderLock(
        orderId,
        async (tx) => {
          await tx.ticketPayment.create({
            data: {
              id: paymentId,
              orderId,
              provider: "free",
              idempotencyKey: `${orderId}:1`,
              status: "CREATED",
              amountCents: 0,
              currency: event.currency,
              expiresAt,
            },
          });
          await fulfillPaidOrderWithTx(tx, {
            orderId,
            provider: "free",
            providerPaymentId: `free_${orderId}`,
            amountCents: 0,
            currency: event.currency,
          });
        }
      );
    } catch (error) {
      if (!isTransientDatabaseError(error)) throw error;
      // Een gratis bestelling heeft geen betaling om later af te ronden: de
      // bestelpagina kan er niets mee. Ze valt dus meteen, en dan klopt "probeer
      // meteen opnieuw" wél. Lukt ook dat niet, dan ruimt `releaseExpiredOrders`
      // ze op wanneer de reservatie afloopt.
      await failPendingOrder(orderId).catch((releaseError) => {
        console.error("Unable to release a free order after a busy database", {
          orderId,
          error: releaseError,
        });
      });
      throw error;
    }
    return toOrderPage;
  }

  // The shop sends its selected provider. Older clients without a choice can
  // still select one on the order page when multiple providers are enabled.
  if (!input.paymentProvider && methods.length > 1) {
    return toOrderPage;
  }

  const context: CheckoutContext = {
    orderId,
    orderNumber,
    buyerEmail: input.buyerEmail,
    eventName: input.locale === "en" && event.titleEn ? event.titleEn : event.titleNl,
    accountingCode: event.accountingCode?.code ?? null,
    currency: event.currency,
    // Per type én prijs: een lid dat een ledenticket en een gewoon ticket van
    // hetzelfde type koopt, heeft twee regels met elk hun eigen bedrag.
    lines: [
      ...normalizedItems
        .reduce((lines, item) => {
          const key = `${item.ticketTypeId}:${item.memberPrice}:${item.honoraryPrice}`;
          const existing = lines.get(key);
          if (existing) existing.quantity += 1;
          else {
            const type = typeById.get(item.ticketTypeId)!;
            lines.set(key, {
              name: item.ticketTypeName,
              description: input.locale === "en" ? type.descriptionEn : type.descriptionNl,
              quantity: 1,
              unitAmountCents: item.unitPriceCents,
            });
          }
          return lines;
        }, new Map<string, CheckoutLine>())
        .values(),
    ],
    expiresAt,
    locale: input.locale,
    totalCents,
  };

  let checkout: CheckoutResult;
  try {
    checkout = await createAndPersistCheckout(context, input.paymentProvider ?? methods[0]!, 1, paymentId);
  } catch (error) {
    if (error instanceof CheckoutCreationError) {
      if (error.definitive) {
        // Lukt het niet om de bestelling meteen te laten vallen (te druk), dan
        // ruimt `releaseExpiredOrders` ze op wanneer de reservatie afloopt. De
        // koper hoort hoe dan ook dat deze betaalwijze niet werkt.
        await failPendingOrder(orderId, paymentId).catch((releaseError) => {
          console.error("Unable to release an order after its checkout was refused", {
            orderId,
            error: releaseError,
          });
        });
      }
      throw new TicketCheckoutError("PAYMENT_UNAVAILABLE");
    }
    if (isTransientDatabaseError(error)) {
      // De bestelling staat er, maar er kwam geen betaling bij. Stuur de koper
      // naar zijn bestelling: daar start hij de betaling opnieuw, en hij krijgt
      // de cookie mee die hem er toegang toe geeft.
      console.warn("Ticket checkout too busy after the reservation; sending the buyer to the order", {
        orderId,
        error,
      });
      return toOrderPage;
    }
    throw error;
  }

  if (checkout.status === "SUCCEEDED") {
    try {
      await fulfillPaidOrder({
        orderId,
        provider: checkout.provider,
        providerPaymentId: checkout.paymentId ?? checkout.checkoutId,
        providerCheckoutId: checkout.checkoutId,
        amountCents: totalCents,
        currency: event.currency,
      });
    } catch (error) {
      console.error("Immediate ticket fulfillment failed; webhook will retry", { orderId, error });
    }
  }
  return { orderId, orderNumber, access, accessExpiresAt, checkoutUrl: checkout.url };
}

/** Wat een gateway nodig heeft om een checkout te maken voor een bestaande bestelling. */
type CheckoutContext = {
  orderId: string;
  orderNumber: string;
  buyerEmail: string;
  eventName: string;
  /** De code van de bestelling zelf, niet die van het event: zie `TicketOrder.accountingCode`. */
  accountingCode: string | null;
  currency: string;
  lines: CheckoutLine[];
  expiresAt: Date;
  locale: "nl" | "en";
  totalCents: number;
};

/**
 * Een mislukte checkoutaanmaak. `definitive` betekent: opnieuw proberen met
 * dezelfde gegevens heeft geen zin. Wat er dan met de bestelling moet gebeuren,
 * verschilt per aanroeper, en staat daarom niet hier: bij een eerste aankoop
 * valt de bestelling af, bij een tweede poging blijft ze staan zodat de koper
 * de andere betaalwijze nog kan kiezen.
 */
class CheckoutCreationError extends Error {
  constructor(
    readonly definitive: boolean,
    readonly paymentId: string,
    readonly cause?: unknown
  ) {
    super("CHECKOUT_CREATION_FAILED");
    this.name = "CheckoutCreationError";
  }
}

/**
 * Maakt de payment-rij, vraagt de provider een checkout en legt het resultaat
 * vast. Gedeeld door de eerste aankoop en door elke volgende poging met een
 * andere betaalwijze.
 */
async function createAndPersistCheckout(
  context: CheckoutContext,
  provider: PaymentProviderName,
  attempt: number,
  paymentId: string = randomUUID()
): Promise<CheckoutResult> {
  await prisma.ticketPayment.create({
    data: {
      id: paymentId,
      orderId: context.orderId,
      provider,
      idempotencyKey: `${context.orderId}:${attempt}`,
      status: "CREATED",
      amountCents: context.totalCents,
      currency: context.currency,
      expiresAt: context.expiresAt,
    },
  });

  const returnUrl = localOrderUrl(context.locale, context.orderId);
  const gateway = paymentGatewayFor(provider);
  const checkoutInput = {
    orderId: context.orderId,
    orderNumber: context.orderNumber,
    buyerEmail: context.buyerEmail,
    eventName: context.eventName,
    accountingCode: context.accountingCode,
    currency: context.currency,
    lines: context.lines,
    expiresAt: context.expiresAt,
    successUrl: `${returnUrl}?payment=return`,
    cancelUrl: `${returnUrl}?payment=cancelled`,
    attempt,
  };

  let checkout: CheckoutResult | null = null;
  let checkoutError: unknown;
  for (let retry = 0; retry < 3 && !checkout; retry += 1) {
    try {
      checkout = await gateway.createCheckout(checkoutInput);
    } catch (error) {
      checkoutError = error;
      if (gateway.isDefinitiveCheckoutError(error)) {
        // Dit is de enige weg waarlangs een koper "de betaalpagina is tijdelijk
        // niet bereikbaar" te zien kreeg zonder dat er iets in de logs stond:
        // een definitieve fout wordt niet opnieuw geprobeerd, en werd dus ook
        // niet gelogd zoals de onzekere fout hieronder wel. Wat de provider
        // precies weigert (foutcode, veld, traceId) staat in `error`.
        console.error("Ticket checkout refused by the payment provider", {
          orderId: context.orderId,
          provider,
          attempt,
          error,
        });
        throw new CheckoutCreationError(true, paymentId, error);
      }
      if (retry < 2) {
        await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** retry));
      }
    }
  }
  if (!checkout) {
    await prisma.ticketPayment.updateMany({
      where: { id: paymentId, status: "CREATED" },
      data: { providerStatus: "checkout_creation_uncertain" },
    });
    console.error("Ticket checkout creation remained uncertain after retries", {
      orderId: context.orderId,
      provider,
      error: checkoutError,
    });
    throw new CheckoutCreationError(false, paymentId, checkoutError);
  }

  let checkoutPersisted = false;
  let checkoutPersistenceError: unknown;
  for (let retry = 1; retry <= 3 && !checkoutPersisted; retry += 1) {
    try {
      await prisma.ticketPayment.update({
        where: { id: paymentId },
        data: {
          status: "PENDING",
          providerCheckoutId: checkout.checkoutId,
          providerPaymentId: checkout.paymentId,
          checkoutUrl: checkout.url,
          providerDeeplink: checkout.deeplinkUrl ?? null,
          providerQrCodeUrl: checkout.qrCodeUrl ?? null,
          // Zegt de provider wanneer zijn checkout vervalt, dan wint dat van de
          // reservatie: dit veld gaat over deze betaalpoging en niet over hoe
          // lang de tickets vasthangen. De betaalpagina leest het.
          ...(checkout.expiresAt ? { expiresAt: checkout.expiresAt } : {}),
        },
      });
      checkoutPersisted = true;
    } catch (error) {
      checkoutPersistenceError = error;
      if (retry < 3) {
        await new Promise((resolve) => setTimeout(resolve, 100 * retry));
      }
    }
  }
  if (!checkoutPersisted) {
    // Never expose a provider URL that cannot be reconciled locally. Keep the
    // reservation pending so a concurrent provider webhook can still fulfill it.
    try {
      await gateway.expireCheckout(checkout.checkoutId);
    } catch (expiryError) {
      console.error("Unable to expire unpersisted ticket checkout", {
        orderId: context.orderId,
        expiryError,
      });
    }
    console.error("Ticket checkout created but local payment update failed", {
      orderId: context.orderId,
      error: checkoutPersistenceError,
    });
    throw new CheckoutCreationError(false, paymentId, checkoutPersistenceError);
  }
  return checkout;
}

type FulfillPaidOrderInput = {
  orderId: string;
  provider: string;
  providerPaymentId: string;
  providerCheckoutId?: string | null;
  amountCents: number;
  currency: string;
};

/**
 * Waarom een geslaagde betaling geen tickets opleverde:
 *
 * - `SOLD_OUT`: de bestelling was al vervallen, en haar plaatsen zijn intussen
 *   aan iemand anders gegaan.
 * - `EVENT_CLOSED`: de bestelling was vervallen en het event is afgelopen of
 *   geannuleerd; een ticket heeft dan geen zin meer.
 * - `ORDER_CLOSED`: de bestelling is op een andere manier afgesloten
 *   (geannuleerd door het beheer).
 * - `ALREADY_PAID`: de bestelling was al betaald met een andere poging; dit is
 *   een tweede betaling voor dezelfde tickets.
 */
export type PaymentNeedsRefundReason = "SOLD_OUT" | "EVENT_CLOSED" | "ORDER_CLOSED" | "ALREADY_PAID";

class PaymentNeedsRefundError extends Error {
  constructor(
    readonly reason: PaymentNeedsRefundReason,
    readonly paymentId: string
  ) {
    super(`PAYMENT_NEEDS_REFUND_${reason}`);
    this.name = "PaymentNeedsRefundError";
  }
}

const PAID_ORDER_STATUSES = new Set(["PAID", "PARTIALLY_REFUNDED", "REFUNDED"]);

/**
 * De poging waar een gemelde betaling bij hoort.
 *
 * Eerst de poging met precies deze checkout. Pas zonder die poging een rij
 * zonder checkout-id (een gratis bestelling, of een checkout die de provider
 * aanmaakte maar die wij niet konden bewaren). Andersom nam dit een eerdere,
 * mislukte poging zonder checkout-id: die kreeg dan de betaal-ID van de
 * geslaagde poging, de unieke index weigerde dat bij elke herpoging, en de
 * koper betaalde zonder ticket.
 */
function paymentAttemptFor<T extends { provider: string; providerCheckoutId: string | null }>(
  payments: T[],
  input: FulfillPaidOrderInput
): T | undefined {
  return (
    (input.providerCheckoutId
      ? payments.find(
          (candidate) =>
            candidate.provider === input.provider &&
            candidate.providerCheckoutId === input.providerCheckoutId
        )
      : undefined) ??
    payments.find(
      (candidate) =>
        candidate.provider === input.provider &&
        (candidate.providerCheckoutId == null || !input.providerCheckoutId)
    )
  );
}

/**
 * Vervult een bestelling waarvoor de provider een geslaagde betaling meldt.
 *
 * Een betaling kan ook binnenkomen voor een bestelling die al vervallen is: de
 * koper bevestigt in zijn app net nadat de reservatie afliep. Dan geven we de
 * tickets alsnog uit zolang er plaats is. Is die er niet meer, dan gooien we
 * `PaymentNeedsRefundError`: de hele transactie rolt terug (ook een half
 * gelukte reservatie over meerdere potten) en `fulfillPaidOrder` legt de
 * betaling apart vast om terug te betalen.
 *
 * Voorheen weigerde deze functie zo'n betaling met `ORDER_NOT_PAYABLE`, en dat
 * was het einde: de koper had betaald, kreeg geen ticket, en niemand wist het
 * (bestelling VTK-26-DCE77A9579, 8 oktober 2026).
 */
async function fulfillPaidOrderWithTx(
  tx: Prisma.TransactionClient,
  input: FulfillPaidOrderInput
) {
  const order = await tx.ticketOrder.findUnique({
    where: { id: input.orderId },
    include: {
      items: { include: { ticket: true } },
      // Jongste eerst: valt de betaling hieronder terug op een rij zonder
      // checkout-id, dan is de laatste poging degene die de koper betaalde.
      payments: { orderBy: { createdAt: "desc" } },
      event: { select: { status: true, endsAt: true } },
    },
  });
  if (!order) throw new Error("ORDER_NOT_FOUND");

  // Een betaling die al apart staat om terug te betalen, blijft daar, ook als
  // de provider ze opnieuw meldt. Mollie meldt een terugbetaling met dezelfde
  // status `paid`; zonder deze regel gaf die melding alsnog tickets uit zodra
  // er intussen een plaats vrijkwam, aan een koper die zijn geld al terugkreeg.
  const setAside = order.payments.some(
    (candidate) =>
      candidate.provider === input.provider &&
      candidate.providerPaymentId === input.providerPaymentId &&
      isPaymentSetAside(candidate)
  );
  if (setAside) return order;

  if (PAID_ORDER_STATUSES.has(order.status)) {
    // Dezelfde betaling die opnieuw gemeld wordt (een herhaalde webhook, of
    // Mollie die een terugbetaling meldt) is geen nieuws.
    const recorded = order.payments.some(
      (candidate) =>
        candidate.status === "SUCCEEDED" &&
        candidate.provider === input.provider &&
        candidate.providerPaymentId === input.providerPaymentId
    );
    if (recorded) return order;

    // Een ándere poging die óók slaagde, is een tweede betaling voor dezelfde
    // tickets. Ze zoekt haar poging zoals een gewone betaling dat doet, ook
    // via een rij zonder checkout-id: anders verdween net de betaling op een
    // checkout die we niet konden bewaren, zonder markering en zonder alarm.
    const attempt = paymentAttemptFor(order.payments, input);
    if (!attempt) throw new Error("PAYMENT_NOT_FOUND");
    if (attempt.status !== "SUCCEEDED") {
      throw new PaymentNeedsRefundError("ALREADY_PAID", attempt.id);
    }
    // Die poging draagt al een andere geslaagde betaling. Deze erbovenop
    // schrijven zou de betaling die de tickets betaalde uitwissen; ze blijft dus
    // waar ze is, maar niet ongemerkt.
    const details = {
      orderId: order.id,
      orderNumber: order.reference,
      provider: input.provider,
      providerPaymentId: input.providerPaymentId,
      amountCents: input.amountCents,
    };
    console.error("Second ticket payment could not be attached to an attempt", details);
    Sentry.captureMessage("Tweede ticketbetaling zonder eigen poging: terugbetalen", {
      level: "error",
      tags: { area: "ticketing", reason: "ALREADY_PAID", provider: input.provider },
      extra: details,
    });
    return order;
  }

  if (order.totalCents !== input.amountCents || order.currency !== input.currency.toUpperCase()) {
    throw new Error("PAYMENT_AMOUNT_MISMATCH");
  }

  const payment = paymentAttemptFor(order.payments, input);
  if (!payment) throw new Error("PAYMENT_NOT_FOUND");

  const quantities = quantitiesByPool(order.items);
  const late = order.status === "EXPIRED" || order.status === "PAYMENT_FAILED";
  if (late) {
    // Haar plaatsen zijn bij het vervallen teruggegaan naar de pot; ze moeten
    // er dus opnieuw uit. Dezelfde voorwaardelijke UPDATE als bij een
    // checkout: zit de pot intussen vol, dan krijgt deze koper zijn geld terug
    // en niet een plaats die er niet is.
    //
    // De grenzen per koper (één erelidticket, het maximum gratis tickets)
    // worden hier niet opnieuw getoetst: ze golden bij het bestellen, en wie
    // intussen opnieuw bestelde én deze oude poging toch nog betaalde, heeft
    // twee keer betaald. Dat is zeldzaam genoeg om te aanvaarden.
    const eventClosed =
      order.event.status === "CANCELLED" ||
      order.event.status === "ARCHIVED" ||
      order.event.endsAt <= new Date();
    if (eventClosed) throw new PaymentNeedsRefundError("EVENT_CLOSED", payment.id);
    try {
      await reserveInventory(tx, order.eventId, quantities);
    } catch (error) {
      if (error instanceof TicketInventoryError && error.code === "SOLD_OUT") {
        throw new PaymentNeedsRefundError("SOLD_OUT", payment.id);
      }
      throw error;
    }
  } else if (order.status !== "PENDING_PAYMENT") {
    throw new PaymentNeedsRefundError("ORDER_CLOSED", payment.id);
  }

  await commitReservedInventory(tx, order.eventId, quantities);
  // Resolve once inside the fulfilment transaction. Every ticket in this
  // order gets the same immutable published layout, even if an admin edits
  // the next draft while payment is being processed.
  const eventDesign = await tx.ticketEvent.findUnique({
    where: { id: order.eventId },
    select: { settings: true },
  });
  if (!eventDesign) throw new Error("EVENT_NOT_FOUND");
  const designSnapshot = publishedTicketDesign(eventDesign.settings, order.eventId);
  for (const item of order.items) {
    if (item.ticket) continue;
    const publicCode = createPublicTicketId();
    const credential = createTicketCredential(publicCode, 1);
    await tx.ticket.create({
      data: {
        eventId: order.eventId,
        orderItemId: item.id,
        publicCode,
        credentialHash: secureTokenHash(credential),
        credentialVersion: 1,
        designSnapshot,
      },
    });
  }
  await tx.ticketPayment.update({
    where: { id: payment.id },
    data: {
      providerPaymentId: input.providerPaymentId,
      providerCheckoutId: input.providerCheckoutId ?? payment.providerCheckoutId,
      status: "SUCCEEDED",
      succeededAt: new Date(),
      providerStatus: "paid",
    },
  });
  const updated = await tx.ticketOrder.update({
    where: { id: order.id },
    data: {
      status: "PAID",
      paidAt: new Date(),
      reservationExpiresAt: null,
      // Een laattijdige betaling haalt de bestelling terug: dat ze ooit
      // vervallen was, staat in het auditlog en niet meer op de bestelling.
      ...(late ? { expiredAt: null, failedAt: null } : {}),
    },
  });
  await tx.ticketOutboxMessage.upsert({
    where: { dedupeKey: `order-confirmation:${order.id}` },
    update: {},
    create: {
      eventId: order.eventId,
      orderId: order.id,
      type: "ORDER_CONFIRMATION",
      dedupeKey: `order-confirmation:${order.id}`,
      recipient: order.buyerEmail,
      payload: { orderId: order.id },
    },
  });
  await tx.ticketAuditLog.create({
    data: {
      eventId: order.eventId,
      action: "ORDER_PAID",
      entityType: "TicketOrder",
      entityId: order.id,
      metadata: {
        provider: input.provider,
        amountCents: input.amountCents,
        ...(late ? { late: true, previousStatus: order.status } : {}),
      },
    },
  });
  return updated;
}

/**
 * Legt een geslaagde betaling vast die geen tickets kon opleveren: de betaling
 * staat op `SUCCEEDED` (het geld is binnen) met `setAside` `NEEDS_REFUND`, en
 * Sentry slaat alarm. De bestellingen van het event tonen dan bovenaan een
 * melding en bij de bestelling een badge, met een filter "Terug te betalen".
 * Terugbetalen gebeurt met de hand (Bancontact heeft standaard geen
 * refund-API); daarna zet het beheer de betaling op `REFUNDED_MANUALLY` met
 * `markPaymentRefundedManually`.
 */
async function recordPaymentNeedingRefund(
  input: FulfillPaidOrderInput,
  error: PaymentNeedsRefundError
) {
  const result = await withOrderLock(input.orderId, async (tx) => {
    const payment = await tx.ticketPayment.findUnique({ where: { id: error.paymentId } });
    if (!payment || payment.orderId !== input.orderId) throw new Error("PAYMENT_NOT_FOUND");
    const order = await tx.ticketOrder.findUniqueOrThrow({ where: { id: input.orderId } });
    // Dit loopt in een eigen transactie, na de rollback. Is de betaling
    // intussen geslaagd, dan deed iemand anders al wat nodig was: ze staat al
    // apart, of een tweede, gelijktijdige melding van dezelfde betaling gaf de
    // tickets uit omdat er net een plaats vrijkwam. Die laatste markeren als
    // terug te betalen zou iemand met geldige tickets zijn geld teruggeven.
    if (payment.status === "SUCCEEDED") return { order, newlyFlagged: false };
    await tx.ticketPayment.update({
      where: { id: payment.id },
      data: {
        status: "SUCCEEDED",
        succeededAt: payment.succeededAt ?? new Date(),
        providerPaymentId: input.providerPaymentId,
        providerCheckoutId: input.providerCheckoutId ?? payment.providerCheckoutId,
        // Wat de provider meldde: geslaagd. Dat de betaling apart staat, is
        // onze beslissing en staat in een eigen kolom.
        providerStatus: "paid",
        setAside: "NEEDS_REFUND",
      },
    });
    await tx.ticketAuditLog.create({
      data: {
        eventId: order.eventId,
        action: "PAYMENT_NEEDS_REFUND",
        entityType: "TicketPayment",
        entityId: payment.id,
        metadata: {
          orderId: order.id,
          orderNumber: order.reference,
          reason: error.reason,
          provider: input.provider,
          providerPaymentId: input.providerPaymentId,
          amountCents: input.amountCents,
        },
      },
    });
    return { order, newlyFlagged: true };
  });

  if (result.newlyFlagged) {
    const details = {
      orderId: result.order.id,
      orderNumber: result.order.reference,
      reason: error.reason,
      provider: input.provider,
      providerPaymentId: input.providerPaymentId,
      amountCents: input.amountCents,
    };
    console.error("Ticket payment succeeded without tickets; refund needed", details);
    Sentry.captureMessage("Ticketbetaling zonder ticket: terugbetalen", {
      level: "error",
      tags: { area: "ticketing", reason: error.reason, provider: input.provider },
      extra: details,
    });
  }
  return result.order;
}

export async function fulfillPaidOrder(input: FulfillPaidOrderInput) {
  try {
    return await withOrderLock(input.orderId, (tx) => fulfillPaidOrderWithTx(tx, input));
  } catch (error) {
    if (error instanceof PaymentNeedsRefundError) return recordPaymentNeedingRefund(input, error);
    throw error;
  }
}

/**
 * Zet een betaling die op een terugbetaling wachtte op "met de hand
 * terugbetaald", nadat iemand het geld bij de provider of via de bank
 * teruggaf. Er verandert niets aan de bestelling of de tickets; enkel de
 * markering, zodat de melding in het beheer verdwijnt en het auditlog zegt wie
 * het afhandelde.
 *
 * Geeft de bestelling van die betaling terug, of `null` wanneer de betaling
 * niet (meer) op een terugbetaling wacht, bijvoorbeeld omdat een collega ze net
 * afvinkte.
 */
export async function markPaymentRefundedManually(input: {
  eventId: string;
  paymentId: string;
  actorUserId: string;
}): Promise<{ orderId: string } | null> {
  const payment = await prisma.ticketPayment.findFirst({
    where: { id: input.paymentId, order: { eventId: input.eventId }, ...awaitingManualRefund },
    select: { id: true, orderId: true, amountCents: true },
  });
  if (!payment) return null;

  return withOrderLock(payment.orderId, async (tx) => {
    const changed = await tx.ticketPayment.updateMany({
      where: { id: payment.id, ...awaitingManualRefund },
      data: { setAside: "REFUNDED_MANUALLY" },
    });
    if (changed.count !== 1) return null;
    await tx.ticketAuditLog.create({
      data: {
        eventId: input.eventId,
        actorUserId: input.actorUserId,
        action: "PAYMENT_REFUNDED_MANUALLY",
        entityType: "TicketPayment",
        entityId: payment.id,
        metadata: { orderId: payment.orderId, amountCents: payment.amountCents },
      },
    });
    return { orderId: payment.orderId };
  });
}

/**
 * Een betaalpoging die bij de provider afliep zonder te slagen: vervallen,
 * geweigerd door de bank, of geannuleerd.
 *
 * **Enkel deze poging valt af, nooit de bestelling.** De reservatie loopt door
 * tot `reservationExpiresAt`, en `releaseExpiredOrders` ruimt ze daarna op. Een
 * Bancontact-QR leeft twee minuten, de reservatie een half uur: wie zijn
 * telefoon niet snel genoeg vond, vraagt een nieuwe QR en betaalt alsnog. Dat
 * beloofde de betaalpagina altijd al ("Je tickets staan nog voor je klaar"),
 * maar de webhooks lieten de bestelling vallen zodra de QR verliep: 146 keer in
 * september en oktober 2026.
 *
 * En een melding over een óude poging kon een bestelling laten vallen terwijl
 * de koper net een nieuwe begon. Die nieuwe QR bleef bij de provider gewoon
 * betaalbaar, en zo betaalde iemand voor een bestelling die er niet meer was.
 */
export async function closeFailedPaymentAttempt(input: {
  provider: string;
  providerCheckoutId: string;
  status: "EXPIRED" | "FAILED";
}) {
  await prisma.ticketPayment.updateMany({
    where: {
      provider: input.provider,
      providerCheckoutId: input.providerCheckoutId,
      status: { in: ["CREATED", "PENDING"] },
    },
    data: { status: input.status, failedAt: new Date() },
  });
}

/**
 * Laat een bestelling vallen die nog geen betaling kan krijgen. `paymentId` is
 * de poging die daarbij mislukte; ze kan ontbreken (een gratis bestelling
 * waarvan de transactie terugrolde), en dan is er geen rij om af te sluiten.
 */
async function failPendingOrder(orderId: string, paymentId?: string) {
  await withOrderLock(orderId, async (tx) => {
    const order = await tx.ticketOrder.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order || order.status !== "PENDING_PAYMENT") return;
    await releaseReservedInventory(tx, order.eventId, quantitiesByPool(order.items));
    await tx.ticketOrder.update({
      where: { id: order.id },
      data: { status: "PAYMENT_FAILED", failedAt: new Date(), reservationExpiresAt: null },
    });
    if (paymentId) {
      await tx.ticketPayment.updateMany({
        where: { id: paymentId, orderId: order.id },
        data: { status: "FAILED", failedAt: new Date() },
      });
    }
  });
}

/**
 * Laat een bestelling vervallen en geeft haar plaatsen terug.
 *
 * Dit sluit enkel onze eigen rijen; een checkout die bij de provider nog leeft,
 * blijft daar betaalbaar. Roep dit daarom pas aan nadat `closeLivePayments`
 * elke lopende betaling bij de provider afsloot, zoals `releaseExpiredOrders`
 * doet. Komt er toch nog een betaling binnen, dan vangt `fulfillPaidOrder` ze op.
 */
export async function expirePendingOrder(orderId: string): Promise<boolean> {
  return withOrderLock(orderId, async (tx) => {
    const order = await tx.ticketOrder.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order || order.status !== "PENDING_PAYMENT") return false;
    await releaseReservedInventory(tx, order.eventId, quantitiesByPool(order.items));
    await tx.ticketOrder.update({
      where: { id: order.id },
      data: { status: "EXPIRED", expiredAt: new Date(), reservationExpiresAt: null },
    });
    await tx.ticketPayment.updateMany({
      where: { orderId: order.id, status: { in: ["CREATED", "PENDING"] } },
      data: { status: "EXPIRED" },
    });
    await tx.ticketAuditLog.create({
      data: {
        eventId: order.eventId,
        action: "ORDER_EXPIRED",
        entityType: "TicketOrder",
        entityId: order.id,
      },
    });
    return true;
  });
}

/**
 * Ruimt bestellingen op waarvan de reservatie verlopen is.
 *
 * Eerst gaat elke lopende betaling bij de provider dicht (`closeLivePayments`),
 * pas daarna vervalt de bestelling. Andersom blijft er een QR of een
 * Mollie-checkout betaalbaar voor een bestelling die er niet meer is. Staat er
 * iemand op dat moment te bevestigen in zijn app, dan wacht de bestelling een
 * ronde: de provider laat die betaling zelf slagen of vervallen. Bij Bancontact
 * duurt dat hoogstens enkele minuten; een Mollie-betaling op `pending` kan langer
 * blijven staan, en zolang wacht de bestelling mee, want het geld kan nog komen.
 */
export async function releaseExpiredOrders(limit = 100): Promise<number> {
  const orders = await prisma.ticketOrder.findMany({
    where: { status: "PENDING_PAYMENT", reservationExpiresAt: { lte: new Date() } },
    select: { id: true, totalCents: true, currency: true },
    take: limit,
    orderBy: { reservationExpiresAt: "asc" },
  });

  let released = 0;
  for (const order of orders) {
    // De betalingen vers per bestelling, niet uit de lijst hierboven: die is
    // na honderd bestellingen met elk een paar providercalls al seconden oud,
    // en een koper die vlak voor het einde van zijn reservatie nog een
    // betaling startte, zou er dan niet in staan.
    // Enkel de pogingen die nog leven; `closeLivePayments` slaat de rest toch over.
    const payments = await prisma.ticketPayment.findMany({
      where: { orderId: order.id, status: { in: ["CREATED", "PENDING"] } },
      select: { id: true, provider: true, providerCheckoutId: true, status: true },
      orderBy: { createdAt: "asc" },
    });
    const closed = await closeLivePayments({ ...order, payments });
    if (closed !== "CLOSED") continue;
    if (await expirePendingOrder(order.id)) released += 1;
  }
  return released;
}

export type StartPaymentCode =
  | "ORDER_NOT_FOUND"
  | "ORDER_NOT_PAYABLE"
  | "ALREADY_PAID"
  | "RESERVATION_EXPIRED"
  | "METHOD_UNAVAILABLE"
  | "PAYMENT_PENDING_ELSEWHERE"
  | "PAYMENT_IN_PROGRESS"
  | "PAYMENT_UNAVAILABLE";

export type StartPaymentResult =
  | { ok: true; provider: PaymentProviderName; checkoutUrl: string }
  | { ok: false; code: StartPaymentCode };

/**
 * Of een checkout die de provider geslaagd noemt, echt deze betaling is:
 * hetzelfde bedrag in dezelfde munt, met een betaal-ID, en dezelfde bestelling
 * wanneer de provider die meedraagt.
 *
 * Bedrag en munt zijn verplicht. Wie ze laat ontbreken, geeft tickets uit voor
 * een bedrag dat niemand gezien heeft: `fulfillPaidOrder` krijgt dan het totaal
 * van de bestelling mee en vergelijkt dat met zichzelf. `orderId` komt niet bij
 * elke provider terug (Bancontact draagt enkel een referentie), dus die telt
 * enkel wanneer hij er is.
 */
export function succeededCheckoutMatches(
  status: CheckoutStatusResult,
  expected: { orderId: string; amountCents: number; currency: string }
): status is CheckoutStatusResult & { paymentId: string; amountCents: number; currency: string } {
  return (
    (status.orderId == null || status.orderId === expected.orderId) &&
    status.amountCents != null &&
    status.amountCents === expected.amountCents &&
    status.currency != null &&
    status.currency.toUpperCase() === expected.currency.toUpperCase() &&
    Boolean(status.paymentId)
  );
}

/**
 * Sluit elke nog levende checkout van deze bestelling af.
 *
 * Dit is de kern van "kiezen tussen twee betaalwijzen": zonder dit kan een
 * koper Bancontact openen, terugkeren, Mollie kiezen, en twee keer betalen. Er
 * mag er dus altijd hoogstens één openstaan.
 *
 * De provider heeft hier het laatste woord, niet onze eigen rij: blijkt er net
 * betaald te zijn, dan wordt de bestelling alsnog vervuld en start er geen
 * tweede betaling. Blijft ze na een annuleerpoging toch "pending", dan geven we
 * op in plaats van te gokken; een tweede checkout ernaast is precies wat we
 * proberen te vermijden.
 *
 * **Een betaling die de koper al geopend heeft, annuleren we nooit**
 * (`IN_PROGRESS`): hij heeft de QR gescand en staat in zijn app te bevestigen.
 * Annuleren gaf hem daar "betaling mislukt" (61 keer in september en oktober
 * 2026). Wie dan een andere betaalwijze kiest, krijgt de vraag om die betaling
 * eerst af te ronden of te laten vervallen; bij Bancontact is dat hoogstens
 * twee minuten.
 */
async function closeLivePayments(order: {
  id: string;
  totalCents: number;
  currency: string;
  payments: { id: string; provider: string; providerCheckoutId: string | null; status: string }[];
}): Promise<"CLOSED" | "PAID" | "IN_PROGRESS" | "UNSAFE"> {
  for (const payment of order.payments) {
    if (payment.status !== "CREATED" && payment.status !== "PENDING") continue;

    if (!payment.providerCheckoutId) {
      await prisma.ticketPayment.updateMany({
        where: { id: payment.id, status: { in: ["CREATED", "PENDING"] } },
        data: { status: "CANCELLED", failedAt: new Date() },
      });
      continue;
    }

    try {
      const gateway = paymentGatewayFor(payment.provider);
      let status = await gateway.getCheckoutStatus(payment.providerCheckoutId);
      if (status.status === "PENDING" && status.inProgress) return "IN_PROGRESS";
      if (status.status === "PENDING") {
        await gateway.expireCheckout(payment.providerCheckoutId);
        status = await gateway.getCheckoutStatus(payment.providerCheckoutId);
      }

      if (status.status === "SUCCEEDED") {
        // Dezelfde controle als de verzoening, en de bedragen die we doorgeven
        // zijn die van de provider: `fulfillPaidOrder` toetst ze dan nog eens
        // tegen de bestelling, in plaats van het totaal met zichzelf.
        const expected = { orderId: order.id, amountCents: order.totalCents, currency: order.currency };
        if (!succeededCheckoutMatches(status, expected)) {
          console.error("Live checkout succeeded but did not match the order", {
            orderId: order.id,
            paymentId: payment.id,
          });
          return "UNSAFE";
        }
        await fulfillPaidOrder({
          orderId: order.id,
          provider: payment.provider,
          providerPaymentId: status.paymentId,
          providerCheckoutId: status.checkoutId,
          amountCents: status.amountCents,
          currency: status.currency,
        });
        return "PAID";
      }

      if (status.status === "PENDING") return status.inProgress ? "IN_PROGRESS" : "UNSAFE";

      await prisma.ticketPayment.updateMany({
        where: { id: payment.id, status: { in: ["CREATED", "PENDING"] } },
        data: {
          status: status.status === "EXPIRED" ? "EXPIRED" : "CANCELLED",
          failedAt: new Date(),
        },
      });
    } catch (error) {
      console.error("Unable to safely close a live checkout", {
        orderId: order.id,
        paymentId: payment.id,
        error,
      });
      return "UNSAFE";
    }
  }
  return "CLOSED";
}

/**
 * Start een betaling voor een bestelling die al bestaat, met de betaalwijze die
 * de koper koos. Elke poging krijgt een eigen volgnummer, en dus een eigen
 * idempotency-sleutel: zonder dat botst een tweede poging op de unieke index en
 * zou de provider stilzwijgend de eerste checkout teruggeven.
 */
export async function startOrderPayment(input: {
  orderId: string;
  provider: PaymentProviderName;
  locale: "nl" | "en";
}): Promise<StartPaymentResult> {
  const methods = enabledPaymentMethods();
  if (!methods.includes(input.provider)) {
    console.error("Ticket payment asked for a payment method that is not enabled", {
      orderId: input.orderId,
      requested: input.provider,
      enabled: methods,
    });
    return { ok: false, code: "METHOD_UNAVAILABLE" };
  }

  const order = await prisma.ticketOrder.findUnique({
    where: { id: input.orderId },
    include: {
      event: { select: { titleNl: true, titleEn: true } },
      items: { select: { ticketTypeName: true, unitPriceCents: true } },
      payments: {
        select: { id: true, provider: true, providerCheckoutId: true, status: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!order) return { ok: false, code: "ORDER_NOT_FOUND" };
  if (order.status === "PAID" || order.status === "PARTIALLY_REFUNDED") {
    return { ok: false, code: "ALREADY_PAID" };
  }
  if (order.status !== "PENDING_PAYMENT") return { ok: false, code: "ORDER_NOT_PAYABLE" };
  if (order.totalCents <= 0) return { ok: false, code: "ORDER_NOT_PAYABLE" };
  if (!order.reservationExpiresAt || order.reservationExpiresAt <= new Date()) {
    return { ok: false, code: "RESERVATION_EXPIRED" };
  }

  const closed = await closeLivePayments(order);
  if (closed === "PAID") return { ok: false, code: "ALREADY_PAID" };
  if (closed === "IN_PROGRESS") return { ok: false, code: "PAYMENT_IN_PROGRESS" };
  if (closed === "UNSAFE") return { ok: false, code: "PAYMENT_PENDING_ELSEWHERE" };

  // De regels van de checkout komen uit de bestelling zelf, niet uit het
  // tickettype: de naam en de prijs staan daar vastgelegd zoals ze golden op het
  // moment van bestellen, en een latere prijswijziging mag dit bedrag niet meer
  // veranderen.
  const lineByKey = new Map<string, CheckoutLine>();
  for (const item of order.items) {
    const key = `${item.ticketTypeName}:${item.unitPriceCents}`;
    const existing = lineByKey.get(key);
    if (existing) existing.quantity += 1;
    else {
      lineByKey.set(key, {
        name: item.ticketTypeName,
        quantity: 1,
        unitAmountCents: item.unitPriceCents,
      });
    }
  }

  const context: CheckoutContext = {
    orderId: order.id,
    orderNumber: order.reference,
    buyerEmail: order.buyerEmail,
    eventName:
      input.locale === "en" && order.event.titleEn ? order.event.titleEn : order.event.titleNl,
    // Die van de bestelling, ook als het event intussen een andere code kreeg:
    // de statistieken tellen deze bestelling onder haar eigen code.
    accountingCode: order.accountingCode,
    currency: order.currency,
    lines: [...lineByKey.values()],
    expiresAt: order.reservationExpiresAt,
    locale: input.locale,
    totalCents: order.totalCents,
  };

  let checkout: CheckoutResult;
  try {
    checkout = await createAndPersistCheckout(context, input.provider, order.payments.length + 1);
  } catch (error) {
    if (error instanceof CheckoutCreationError) {
      // De bestelling blijft staan: de koper mag de andere betaalwijze proberen.
      await prisma.ticketPayment.updateMany({
        where: { id: error.paymentId, status: { in: ["CREATED", "PENDING"] } },
        data: { status: "FAILED", failedAt: new Date() },
      });
      return { ok: false, code: "PAYMENT_UNAVAILABLE" };
    }
    throw error;
  }

  if (checkout.status === "SUCCEEDED") {
    try {
      await fulfillPaidOrder({
        orderId: order.id,
        provider: checkout.provider,
        providerPaymentId: checkout.paymentId ?? checkout.checkoutId,
        providerCheckoutId: checkout.checkoutId,
        amountCents: order.totalCents,
        currency: order.currency,
      });
    } catch (error) {
      console.error("Immediate ticket fulfillment failed; webhook will retry", {
        orderId: order.id,
        error,
      });
    }
  }

  return { ok: true, provider: input.provider, checkoutUrl: checkout.url };
}

/** Waarom een manueel ticket niet uitgegeven kon worden; het beheer vertaalt dit. */
export type ManualTicketErrorCode =
  | "EVENT_CLOSED"
  | "TICKET_TYPE_NOT_FOUND"
  | "SOLD_OUT"
  | "MEMBER_SEATS"
  | "NON_MEMBER_SEATS";

export class ManualTicketError extends Error {
  constructor(readonly code: ManualTicketErrorCode) {
    super(code);
    this.name = "ManualTicketError";
  }
}

/**
 * Een ticket dat de organisator zelf uitgeeft, zonder dat de deelnemer door de
 * shop gaat: een gast, een medewerker, iemand die cash betaalde.
 *
 * Het is een gewone bestelling van één ticket, met de deelnemer als koper en
 * een betaling van provider `manual`: zo werkt alles erna zoals bij elke andere
 * bestelling (de mail met het ticket, de bestelpagina, de scanner, verwijderen,
 * de statistieken). Het bedrag is wat de organisator invult, standaard 0; wat
 * er buiten de site betaald werd, telt zo mee in de ontvangsten van het event,
 * onder de betaalwijze "Manueel". Terugbetalen gaat dan ook met de hand
 * (`refundsManually`).
 *
 * Het ticket neemt een plaats in de pot van zijn type, en een ledenplaats
 * wanneer het e-mailadres bij een account hoort dat lid is. Zit de pot vol, dan
 * weigert het, net als in de shop: verhoog dan eerst de capaciteit. Een
 * organisator die het plafond stil overschrijdt, verkoopt anders een plaats die
 * er niet is.
 *
 * De grenzen per koper uit de shop (maximum per bestelling, één erelidticket)
 * gelden hier niet: het is een beslissing van de organisator, niet van de koper.
 */
export async function issueManualTicket(input: {
  eventId: string;
  ticketTypeId: string;
  attendeeName: string;
  attendeeEmail: string;
  amountCents: number;
  actorUserId: string;
  /** Stuur de deelnemer de gewone mail met het ticket. */
  notify: boolean;
  locale: "nl" | "en";
}): Promise<{ orderId: string; reference: string }> {
  const now = new Date();
  const event = await prisma.ticketEvent.findUnique({
    where: { id: input.eventId },
    select: {
      id: true,
      status: true,
      endsAt: true,
      currency: true,
      accountingCode: { select: { code: true, name: true } },
    },
  });
  if (!event || event.status === "CANCELLED" || event.status === "ARCHIVED" || event.endsAt <= now) {
    throw new ManualTicketError("EVENT_CLOSED");
  }
  const type = await prisma.ticketType.findFirst({
    where: { id: input.ticketTypeId, eventId: input.eventId, active: true },
    select: { id: true, code: true, nameNl: true, nameEn: true, inventoryPoolId: true },
  });
  if (!type) throw new ManualTicketError("TICKET_TYPE_NOT_FOUND");

  const email = input.attendeeEmail.trim().toLowerCase();
  const account = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, deletedAt: null },
    select: { id: true },
  });
  const memberSeat = account ? await userIsMember(account.id) : false;

  const orderId = randomUUID();
  const accessExpiresAt = orderAccessExpiry(event.endsAt, now);
  const access = createOrderAccessToken(orderId, accessExpiresAt);
  const orderNumber = createOrderNumber(now);
  const typeName = input.locale === "en" && type.nameEn ? type.nameEn : type.nameNl;
  const item = { inventoryPoolId: type.inventoryPoolId, memberSeat };

  try {
    await withOrderLock(orderId, async (tx) => {
      await tx.ticketOrder.create({
        data: {
          id: orderId,
          eventId: event.id,
          reference: orderNumber,
          accessTokenHash: secureTokenHash(access),
          accessExpiresAt,
          buyerUserId: account?.id ?? null,
          buyerName: input.attendeeName,
          buyerEmail: email,
          locale: input.locale === "en" ? "EN" : "NL",
          currency: event.currency,
          subtotalCents: input.amountCents,
          totalCents: input.amountCents,
          // Een openstaande bestelling moet een vervaldatum hebben (een check
          // in de databank); ze is betaald voor deze transactie sluit.
          reservationExpiresAt: new Date(now.getTime() + reservationMinutes() * 60_000),
          // Geen verkoopkanaal: dit kwam niet via een link binnen.
          source: null,
          accountingCode: event.accountingCode?.code ?? null,
          accountingCodeName: event.accountingCode?.name ?? null,
          items: {
            create: [
              {
                ticketTypeId: type.id,
                inventoryPoolId: type.inventoryPoolId,
                memberSeat,
                ticketTypeCode: type.code,
                ticketTypeName: typeName,
                unitPriceCents: input.amountCents,
                totalCents: input.amountCents,
                attendeeName: input.attendeeName,
                attendeeEmail: email,
              },
            ],
          },
        },
      });
      await tx.ticketPayment.create({
        data: {
          orderId,
          provider: "manual",
          idempotencyKey: `${orderId}:1`,
          status: "CREATED",
          amountCents: input.amountCents,
          currency: event.currency,
        },
      });
      await reserveInventory(tx, event.id, quantitiesByPool([item]));
      await fulfillPaidOrderWithTx(tx, {
        orderId,
        provider: "manual",
        providerPaymentId: `manual_${orderId}`,
        amountCents: input.amountCents,
        currency: event.currency,
      });
      // De gewone mail met het ticket staat nu in de outbox; wie ze niet wil
      // (het ticket wordt op papier afgegeven), haalt ze er hier weer uit.
      if (!input.notify) {
        await tx.ticketOutboxMessage.deleteMany({
          where: { dedupeKey: `order-confirmation:${orderId}`, status: "PENDING" },
        });
      }
      await tx.ticketAuditLog.create({
        data: {
          eventId: event.id,
          actorUserId: input.actorUserId,
          action: "ORDER_CREATED_MANUALLY",
          entityType: "TicketOrder",
          entityId: orderId,
          metadata: {
            orderNumber,
            ticketTypeId: type.id,
            amountCents: input.amountCents,
            notified: input.notify,
          },
        },
      });
    });
  } catch (error) {
    if (error instanceof TicketInventoryError && error.code === "SOLD_OUT") {
      throw new ManualTicketError(
        error.shortage === "MEMBER_SEATS"
          ? "MEMBER_SEATS"
          : error.shortage === "NON_MEMBER_SEATS"
            ? "NON_MEMBER_SEATS"
            : "SOLD_OUT",
      );
    }
    throw error;
  }
  return { orderId, reference: orderNumber };
}
