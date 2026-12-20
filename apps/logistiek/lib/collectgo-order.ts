// Puur, zonder server-only: het formulier en de tests gebruiken dit ook.

import type { LogistiekLocale } from './i18n-shared';

/**
 * Het Collect&Go-ordernummer van een aanvraag (M10).
 *
 * De aanvrager tikt het nummer over uit de app of de bestelmail van Collect&Go,
 * met of zonder spaties ("40 288 042", "#40288042"). Bewaard wordt enkel de
 * cijferreeks; koppelen met een bestelmail gebeurt op de sleutel zonder
 * voorloopnullen (`orderNumberKey`), zodat "040288042" en "40288042" dezelfde
 * bestelling zijn.
 *
 * Een ordernummer van Collect&Go telt acht cijfers. We laten zes tot twaalf toe,
 * zoals vtk.be/admin/collectgo (`apps/web/lib/collectgo/receipts.ts`), zodat een
 * langer nummer later niet stilletjes geweigerd wordt.
 */
export function normalizeCollectGoOrderNumber(input: string): string | null {
  const digits = input.trim().replace(/[\s.#\-/]/g, '');
  return /^\d{6,12}$/.test(digits) ? digits : null;
}

/** De sleutel waarop een aanvraag en een bestelmail samenkomen: zonder voorloopnullen. */
export function orderNumberKey(digits: string): string {
  return digits.replace(/^0+(?=\d)/, '');
}

/** Hetzelfde ordernummer, ongeacht spaties en voorloopnullen? */
export function sameOrderNumber(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const left = normalizeCollectGoOrderNumber(a);
  const right = normalizeCollectGoOrderNumber(b);
  return left !== null && right !== null && orderNumberKey(left) === orderNumberKey(right);
}

const MESSAGES = {
  nl: 'Een Collect&Go-ordernummer bestaat uit cijfers, bv. 40288042. Laat het veld leeg als je (nog) niet besteld hebt.',
  en: 'A Collect&Go order number consists of digits, e.g. 40288042. Leave the field empty if you have not ordered (yet).',
} as const;

export type OrderNumberField =
  /** `undefined`: het veld kwam niet mee (een oudere pagina); niets aan veranderen. */
  | { ok: true; value: string | null | undefined }
  | { ok: false; error: string };

/**
 * Het veld uit het aanvraagformulier. Leeg is toegelaten (niet besteld, of nog
 * niet); iets dat geen ordernummer is, is een verwachte invoerfout.
 */
export function parseCollectGoOrderField(raw: unknown, locale: LogistiekLocale = 'nl'): OrderNumberField {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (typeof raw !== 'string') return { ok: false, error: MESSAGES[locale] };
  if (raw.trim() === '') return { ok: true, value: null };
  const value = normalizeCollectGoOrderNumber(raw);
  return value ? { ok: true, value } : { ok: false, error: MESSAGES[locale] };
}

/**
 * Eén bestelling per ordernummer: bij een tweede mail voor hetzelfde nummer
 * (een wijziging) telt enkel de nieuwste, want de vorige lijst klopt niet meer.
 * Verwacht de bestellingen van nieuw naar oud, zoals de queries ze ophalen.
 */
export function latestCollectGoOrders<T extends { reservationNumber: string }>(newestFirst: T[]): T[] {
  const seen = new Set<string>();
  return newestFirst.filter((order) => {
    const key = orderNumberKey(order.reservationNumber);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** "3×", of bij een product op gewicht wat de mail zegt ("1,2 kg"). */
export function collectGoQuantityLabel(line: {
  quantity: number;
  quantityText: string | null;
  unit: 'PIECE' | 'WEIGHT';
}): string {
  return line.unit === 'WEIGHT' && line.quantityText ? line.quantityText : `${line.quantity}×`;
}

/**
 * Hoeveel dagen het afhaalmoment bij Collect&Go mag afliggen van de afhaaldag
 * van de aanvraag voor het beheer er een vraagteken bij zet (D12).
 */
export const COLLECTGO_PICKUP_GAP_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;
const BRUSSELS_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Brussels',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Kalenderdagen van de afhaaldag van de aanvraag (`@db.Date`, UTC-middernacht)
 * tot het afhaalmoment bij Collect&Go (op de Brusselse klok). Positief wanneer
 * Collect&Go later valt.
 */
export function collectGoPickupGapDays(pickupFrom: Date, pickupDate: Date): number {
  const collectGoDay = Date.parse(`${BRUSSELS_DAY.format(pickupFrom)}T00:00:00Z`);
  const requestDay = Date.UTC(pickupDate.getUTCFullYear(), pickupDate.getUTCMonth(), pickupDate.getUTCDate());
  return Math.round((collectGoDay - requestDay) / DAY_MS);
}

export type CollectGoLinkWarning =
  /** De bestelling hangt aan een ander evenement dan de aanvraag. */
  | { kind: 'OTHER_EVENT'; eventName: string }
  /** Afhalen bij Collect&Go valt meer dan drie dagen van de afhaaldag van de aanvraag. */
  | { kind: 'PICKUP_FAR'; days: number };

/**
 * Wat erop wijst dat een bestelling bij de verkeerde aanvraag hangt (D12): een
 * ordernummer met een tikfout, of het nummer van een andere post. Het koppelen
 * zelf gebeurt enkel op het nummer; dit zegt het team waar het moet kijken.
 */
export function collectGoLinkWarnings(
  order: { event: { id: string; name: string } | null; pickupFrom: Date | null },
  reservation: { eventId: string | null; pickupDate: Date }
): CollectGoLinkWarning[] {
  const warnings: CollectGoLinkWarning[] = [];
  if (order.event && order.event.id !== reservation.eventId) {
    warnings.push({ kind: 'OTHER_EVENT', eventName: order.event.name });
  }
  if (order.pickupFrom) {
    const days = collectGoPickupGapDays(order.pickupFrom, reservation.pickupDate);
    if (Math.abs(days) > COLLECTGO_PICKUP_GAP_DAYS) warnings.push({ kind: 'PICKUP_FAR', days });
  }
  return warnings;
}
