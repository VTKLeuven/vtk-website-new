/**
 * Een ticket overdragen naar een ander account: de regels, zonder database,
 * zodat ze te testen zijn. De overdracht zelf staat in `transfer.ts`.
 *
 * Wie het ticket "heeft", is `Ticket.holderUserId`, en zolang dat leeg is de
 * koper van de bestelling. Zie docs/design-decisions.md, "Een ticket
 * overdragen".
 */

/** Waarom dit ticket (nu) niet over te dragen is. */
export type TransferRefusal =
  | "NOT_YOURS"
  | "NOT_VALID"
  | "CHECKED_IN"
  | "EVENT_OVER"
  | "HONORARY"
  | "REFUND_PENDING";

/** Waarom de ontvanger niet kan. */
export type RecipientRefusal = "INVALID_R_NUMBER" | "RECIPIENT_NOT_FOUND" | "SELF";

export type TransferErrorCode =
  | TransferRefusal
  | RecipientRefusal
  | "RECIPIENT_HAS_CARD_TICKET"
  | "TOO_MANY_ATTEMPTS";

/**
 * Hoeveel mislukte pogingen (een r-nummer zonder account) iemand per uur mag
 * doen. Er is geen zoekfunctie, maar zonder grens zou je r-nummers kunnen
 * aflopen om te zien welke een account hebben.
 */
export const TRANSFER_MAX_FAILED_PER_HOUR = 10;

/** Wie het ticket nu heeft: de houder, of zonder houder de koper. */
export function currentHolderId(
  ticket: { holderUserId: string | null },
  order: { buyerUserId: string | null },
): string | null {
  return ticket.holderUserId ?? order.buyerUserId;
}

/**
 * Mag deze gebruiker dit ticket nu overdragen? Enkel wie het heeft, enkel een
 * geldig ticket dat nog niet gescand is, van een betaalde bestelling, voor een
 * event dat nog niet voorbij is. Een erelidticket is persoonlijk (het telt per
 * erelid, `honoraryHeldTicketsWhere`), en een ticket met een lopende
 * terugbetaling wacht op die terugbetaling.
 */
export function transferRefusal(input: {
  actorUserId: string;
  holderUserId: string | null;
  buyerUserId: string | null;
  ticketStatus: string;
  checkedInAt: Date | null;
  orderStatus: string;
  eventStatus: string;
  eventEndsAt: Date;
  honoraryPrice: boolean;
  refundPending: boolean;
  now: Date;
}): TransferRefusal | null {
  const holder = currentHolderId(input, input);
  if (!holder || holder !== input.actorUserId) return "NOT_YOURS";
  if (input.checkedInAt) return "CHECKED_IN";
  if (
    input.ticketStatus !== "VALID" ||
    !["PAID", "PARTIALLY_REFUNDED"].includes(input.orderStatus) ||
    input.eventStatus === "CANCELLED" ||
    input.eventStatus === "ARCHIVED"
  ) {
    return "NOT_VALID";
  }
  if (input.eventEndsAt.getTime() <= input.now.getTime()) return "EVENT_OVER";
  if (input.honoraryPrice) return "HONORARY";
  if (input.refundPending) return "REFUND_PENDING";
  return null;
}

/** Kan dit account het ticket krijgen? Bewust zonder naam: zie `transfer.ts`. */
export function recipientRefusal(actorUserId: string, recipientId: string | null): RecipientRefusal | null {
  if (!recipientId) return "RECIPIENT_NOT_FOUND";
  if (recipientId === actorUserId) return "SELF";
  return null;
}

/**
 * De houder na de overdracht. Gaat het ticket terug naar de koper, dan wordt
 * de kolom weer leeg: "de koper heeft het" staat zo maar op één manier in de
 * database.
 */
export function nextHolderId(recipientId: string, buyerUserId: string | null): string | null {
  return recipientId === buyerUserId ? null : recipientId;
}

/**
 * Welke tickets van een bestelling deze kijker ziet.
 *
 * - `all`: een superadmin, alles.
 * - `buyer`: de koper (sessie of de link uit de bevestigingsmail): wat niet aan
 *   iemand anders is overgedragen.
 * - `holder`: wie geen koper is maar er een of meer heeft gekregen: enkel die.
 */
export type OrderViewerScope =
  | { kind: "all" }
  | { kind: "buyer" }
  | { kind: "holder"; userId: string };

export function ticketVisibleTo(
  ticket: { holderUserId: string | null } | null,
  scope: OrderViewerScope,
): boolean {
  if (scope.kind === "all") return true;
  if (scope.kind === "buyer") return !ticket || ticket.holderUserId === null;
  return ticket !== null && ticket.holderUserId === scope.userId;
}
