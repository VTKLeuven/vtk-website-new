import {
  ticketLineRemaining,
  ticketLineSalesStart,
  ticketLinesForType,
  type PublicTicketType,
} from "@/components/ticketing/public/types";
import type { AppTicketPrice } from "./contract";

/**
 * De prijzen van een tickettype voor deze koper, uit dezelfde regels als de
 * webshop. `getPublishedTicketEventBySlug` haalde de leden- en ereledenprijs al
 * weg bij wie er geen recht op heeft; hier wordt niets opnieuw beslist.
 *
 * @param eventSalesStart de verkoopstart van het event voor deze koper (na een
 * eventuele voorverkoop). Een regel gaat nooit vroeger open dan het event.
 */
export function appTicketPrices(
  type: PublicTicketType,
  eventSalesStart: Date | string | null = null,
  now: Date = new Date(),
): AppTicketPrice[] {
  return ticketLinesForType(type).map((line) => {
    const starts = [eventSalesStart, ticketLineSalesStart(line)].flatMap((start) =>
      start ? [new Date(start).getTime()] : [],
    );
    const opensAt = starts.length > 0 ? new Date(Math.max(...starts)) : null;
    return {
      kind: line.honorary ? "HONORARY" : line.memberPrice ? "MEMBER" : "REGULAR",
      priceCents: line.priceCents,
      available: Math.max(0, ticketLineRemaining(line)),
      opensAt: opensAt && opensAt > now ? opensAt.toISOString() : null,
    };
  });
}

/** De laagste prijs voor deze koper over alle types, of `null` zonder types. */
export function appFromPriceCents(types: PublicTicketType[]): number | null {
  const prices = types.flatMap((type) => ticketLinesForType(type).map((line) => line.priceCents));
  return prices.length > 0 ? Math.min(...prices) : null;
}
