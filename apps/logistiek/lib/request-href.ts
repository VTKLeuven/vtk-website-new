/**
 * Waar een aanvraag in het beheer woont (M26). Puur, zonder `server-only`: de
 * week in de kalender bouwt haar links in de browser.
 *
 * Een aanvraag met enkel flesserke heeft een eigen detailpagina onder
 * Flesserke › Aanvragen; al de rest (materiaal, het depot, en een oude
 * gemengde aanvraag met materiaal én flesserke) blijft onder Materiaal ›
 * Aanvragen. Beide pagina's sturen door naar de andere wanneer iemand met een
 * oude link op de verkeerde belandt, dus een link die het niet weet (een rit,
 * een Collect&Go-bestelling) mag gewoon `/beheer/aanvragen/<id>` geven.
 *
 * Een aanvraag bij het Theokot woont onder Theokot › Aanvragen, en ook daar
 * stuurt de verkeerde pagina door.
 */

import type { Owner } from './owner';

/** Het aantal lijnen per soort; een array met `length` volstaat ook. */
type LineCounts = {
  lines: { length: number } | number;
  flesserkeLines: { length: number } | number;
  depotLines?: { length: number } | number;
};

function count(value: { length: number } | number | undefined): number {
  if (value === undefined) return 0;
  return typeof value === 'number' ? value : value.length;
}

/** Enkel flesserke: geen materiaal uit de loods en niets uit het depot. */
export function isFlesserkeOnly(reservation: LineCounts): boolean {
  return count(reservation.flesserkeLines) > 0 && count(reservation.lines) === 0 && count(reservation.depotLines) === 0;
}

export const FLESSERKE_REQUESTS_PATH = '/beheer/flesserke/aanvragen';
export const MATERIAL_REQUESTS_PATH = '/beheer/aanvragen';
export const THEOKOT_REQUESTS_PATH = '/beheer/theokot/aanvragen';

export function flesserkeRequestHref(id: string): string {
  return `${FLESSERKE_REQUESTS_PATH}/${id}`;
}

export function materialRequestHref(id: string): string {
  return `${MATERIAL_REQUESTS_PATH}/${id}`;
}

export function theokotRequestHref(id: string): string {
  return `${THEOKOT_REQUESTS_PATH}/${id}`;
}

/** De detailpagina in het beheer voor deze aanvraag. */
export function beheerRequestHref(reservation: LineCounts & { id: string; owner?: Owner }): string {
  if (reservation.owner === 'THEOKOT') return theokotRequestHref(reservation.id);
  return isFlesserkeOnly(reservation) ? flesserkeRequestHref(reservation.id) : materialRequestHref(reservation.id);
}
