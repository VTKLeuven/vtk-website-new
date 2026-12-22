/**
 * Overschot van een Collect&Go-bestelling scannen (M31).
 *
 * Logistiek zet een bestelling nooit in de flesserke-voorraad: de boodschappen
 * zijn van de post en gaan naar haar evenement. Wat er na het evenement over
 * is, wordt gescand en komt dan wel in het flesserke. De bestelling helpt daar
 * enkel bij: bij een onbekende streepjescode kies je uit haar vijf tot twintig
 * producten in plaats van uit de hele catalogus, en de keuze wordt onthouden
 * (`CollectEnGoProductMatch`), zodat de volgende bestelling ze herkent.
 *
 * Puur en zonder database: de scanner in de browser en de tests gebruiken dit.
 */

import { CONTENT_UNITS } from '../uitleen';
import { orderNumberKey } from '../collectgo-order';
import { splitProductName, suggestFlesserkeItem, type MatchCandidate, type MatchConfidence } from './match';

/** Een nieuw flesserke-product, voorgevuld met de naam uit de mail. */
export type NewLeftoverProduct = {
  name: string;
  brand: string;
  contentAmount: string;
  contentUnit: string;
};

/**
 * Waar een product uit de bestelling in het flesserke landt.
 *
 * `LINKED`: deze lijn kreeg al eerder een code (of werd vroeger geïmporteerd);
 * de andere zekerheden zijn die van `suggestFlesserkeItem`.
 */
export type LeftoverTarget =
  | { kind: 'existing'; itemId: string; confidence: MatchConfidence | 'LINKED' }
  | ({ kind: 'new' } & NewLeftoverProduct);

/** De eenheid uit de mail als een keuze van de eenheidslijst ("st" wordt "stuks"). */
export function contentUnitOption(unit: string | null): string {
  if (!unit) return '';
  const lower = unit.toLowerCase();
  if (lower === 'st') return 'stuks';
  return CONTENT_UNITS.find((option) => option.toLowerCase() === lower) ?? '';
}

/** "BONI Choco Bubbles 750g" als nieuw product: merk BONI, naam Choco Bubbles, 750 g. */
export function newProductFromName(productName: string): NewLeftoverProduct {
  const parts = splitProductName(productName);
  const contentUnit = contentUnitOption(parts.contentUnit);
  return {
    name: parts.name,
    brand: parts.brand ?? '',
    // Zonder eenheid die we kennen geen losse hoeveelheid: "6x1,5" zonder L zegt niets.
    contentAmount: contentUnit ? (parts.contentAmount ?? '') : '',
    contentUnit,
  };
}

/**
 * De bestemming die de scanner voorstelt voor één lijn van de bestelling: waar
 * ze al eens heen ging, anders wat de catalogus het best benadert, anders een
 * nieuw product met de naam uit de mail. Het team kan ze altijd wijzigen.
 */
export function leftoverTarget(
  line: { productName: string; flesserkeItemId: string | null },
  items: MatchCandidate[],
  remembered: Map<string, string>
): LeftoverTarget {
  if (line.flesserkeItemId && items.some((item) => item.id === line.flesserkeItemId)) {
    return { kind: 'existing', itemId: line.flesserkeItemId, confidence: 'LINKED' };
  }
  const suggestion = suggestFlesserkeItem(line.productName, items, remembered);
  if (suggestion) return { kind: 'existing', itemId: suggestion.itemId, confidence: suggestion.confidence };
  return { kind: 'new', ...newProductFromName(line.productName) };
}

/**
 * Heeft deze lijn al een streepjescode? Ja wanneer ze met zekerheid op een
 * product landt dat er een heeft. Een voorstel op gelijkenis telt niet: "Cola
 * Zero" dat op het item "Cola" lijkt, heeft daarom nog geen code.
 */
export function leftoverHasCode(target: LeftoverTarget, itemsWithCode: ReadonlySet<string>): boolean {
  return target.kind === 'existing' && target.confidence !== 'FUZZY' && itemsWithCode.has(target.itemId);
}

/** Bij welke activiteit de boodschappen hoorden: het evenement, anders de aanvraag. */
export function leftoverOrderName(order: { eventName: string | null; reservationName: string | null }): string | null {
  const name = (order.eventName ?? order.reservationName ?? '').trim();
  return name || null;
}

/**
 * De notitie van de lading: waar het overschot vandaan komt. Zo zie je later in
 * het flesserke waarom er ineens zes blikken bijkwamen.
 */
export function leftoverBatchNote(order: {
  reservationNumber: string;
  eventName: string | null;
  reservationName: string | null;
}): string {
  const name = leftoverOrderName(order)?.slice(0, 120);
  return name ? `Overschot ${name}, C&G ${order.reservationNumber}` : `Overschot C&G ${order.reservationNumber}`;
}

/** Het moment waarop een bestelling "was": het afhaalmoment, anders wanneer de mail binnenkwam. */
export function leftoverOrderMoment(order: { pickupFrom: Date | null; receivedAt: Date }): Date {
  return order.pickupFrom ?? order.receivedAt;
}

/** Hoe ver de keuzelijst van de scanner terugkijkt. */
export const LEFTOVER_ORDER_DAYS = 60;

/**
 * De bestellingen voor de keuzelijst van de scanner: van de laatste zestig
 * dagen, de recentste eerst, en per reservatienummer enkel de nieuwste mail
 * (een wijziging stuurt een nieuwe; de oude lijst klopt dan niet meer).
 */
export function recentLeftoverOrders<
  T extends { reservationNumber: string; pickupFrom: Date | null; receivedAt: Date },
>(orders: T[], now: Date, days = LEFTOVER_ORDER_DAYS): T[] {
  const since = now.getTime() - days * 24 * 60 * 60 * 1000;
  const newestMailFirst = [...orders].sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime());
  const seen = new Set<string>();
  const latest = newestMailFirst.filter((order) => {
    const key = orderNumberKey(order.reservationNumber);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return latest
    .filter((order) => leftoverOrderMoment(order).getTime() >= since)
    .sort((a, b) => leftoverOrderMoment(b).getTime() - leftoverOrderMoment(a).getTime());
}

/** "Livecantus, afhalen di 16 dec., 40288042": wat de keuzelijst van een bestelling toont. */
export function leftoverOrderLabel(order: {
  reservationNumber: string;
  eventName: string | null;
  reservationName: string | null;
  pickupFrom: Date | null;
  receivedAt: Date;
}): string {
  const name = leftoverOrderName(order) ?? 'Zonder evenement';
  const day = new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'Europe/Brussels',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(leftoverOrderMoment(order));
  const when = order.pickupFrom ? `afhalen ${day}` : `mail van ${day}`;
  return `${name}, ${when}, ${order.reservationNumber}`;
}
