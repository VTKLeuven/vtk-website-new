// Puur, zonder server-only: de action, de pagina's, het veld en de tests delen dit.

import type { LogistiekLocale } from './i18n-shared';
import { sameOrderNumber } from './collectgo-order';

/**
 * Het Collect&Go-ordernummer achteraf doorgeven (M29).
 *
 * Tot nu kon het nummer enkel mee in het aanvraagformulier, en dat formulier
 * gaat dicht zodra de aanvraag afgehaald of betaald is. Boodschappen worden vaak
 * pas na de afhaling besteld, of het nummer was fout overgetypt; dan kon niemand
 * het nog doorgeven. Dit is het kleine veld daarvoor, op "Mijn evenementen" en
 * op de aanvraag zelf, voor elke status behalve geannuleerd en afgewezen.
 *
 * Het nummer verandert niets aan wat het team beloofde: geen status, geen lijnen,
 * geen voorraad. Het koppelt enkel de bestelmail (`linkOrdersToReservation`).
 */

/** Een geannuleerde of afgewezen aanvraag trekt geen bestelling meer naar zich toe (zie `collectgo-link.ts`). */
export const COLLECTGO_NUMBER_CLOSED_STATUSES = ['CANCELLED', 'REJECTED'] as const;

/** Kan deze aanvraag (nog) een Collect&Go-nummer krijgen? Ook na het afhalen en terugbrengen. */
export function acceptsCollectGoNumber(status: string): boolean {
  return !(COLLECTGO_NUMBER_CLOSED_STATUSES as readonly string[]).includes(status);
}

export type CollectGoNumberViewer = {
  userId: string;
  groups: ReadonlyArray<{ id: string; type: string }>;
};

export type CollectGoNumberTarget = {
  userId: string;
  requesterType: string;
  groupId: string | null;
  /** Het evenement waar de aanvraag aan hangt, met wie eraan mag. */
  event: { groupId: string | null; createdById: string | null } | null;
};

/**
 * Wie mag het nummer doorgeven? Precies wie de aanvraag vandaag al ziet, langs
 * een van de twee schermen die haar tonen:
 *
 * - de aanvraag zelf (`reservationForMember`): de aanvrager, of een interne
 *   aanvraag van een praesidiumpost waar je bij hoort;
 * - het evenement (`memberEvent`): een evenement van een van je groepen (post,
 *   werkgroep of jaarwerking), of een dat je zelf aanmaakte. Daar staan alle
 *   aanvragen onder dat evenement, ook die van een collega.
 *
 * Anders dan het aanvraagformulier niet enkel voor de aanvrager: het nummer
 * haalt niemand materiaal onder de voeten weg, en wie bij Collect&Go bestelde,
 * is vaak niet wie het materiaal aanvroeg. Een externe hoort bij geen groep en
 * komt er dus enkel in voor zijn eigen aanvraag.
 */
export function mayPassCollectGoNumber(viewer: CollectGoNumberViewer, reservation: CollectGoNumberTarget): boolean {
  if (reservation.userId === viewer.userId) return true;
  const groupIds = new Set(viewer.groups.map((group) => group.id));
  const postIds = new Set(viewer.groups.filter((group) => group.type === 'PRAESIDIUM').map((group) => group.id));
  if (reservation.requesterType === 'INTERN' && reservation.groupId !== null && postIds.has(reservation.groupId)) {
    return true;
  }
  const event = reservation.event;
  if (!event) return false;
  if (event.createdById !== null && event.createdById === viewer.userId) return true;
  return event.groupId !== null && groupIds.has(event.groupId);
}

/**
 * Wat de knop naast het veld doet, uit het nummer dat er staat en wat er nu
 * ingetikt is. `unchanged` zet de knop uit: er valt niets op te slaan.
 */
export type CollectGoNumberIntent = 'submit' | 'change' | 'clear' | 'unchanged';

export function collectGoNumberIntent(current: string | null, draft: string): CollectGoNumberIntent {
  const typed = draft.trim();
  if (!current) return typed === '' ? 'unchanged' : 'submit';
  if (typed === '') return 'clear';
  return sameOrderNumber(current, typed) ? 'unchanged' : 'change';
}

/** Hetzelfde nummer, of allebei leeg? Dan is er niets te bewaren. */
export function sameStoredNumber(before: string | null, after: string | null): boolean {
  if (!before || !after) return !before && !after;
  return sameOrderNumber(before, after);
}

export type CollectGoNumberErrorCode = 'INVALID_NUMBER' | 'NO_ACCESS' | 'CLOSED' | 'EXTERNAL_CLOSED';

/**
 * De meldingen bij een geweigerde opslag. Het veld mapt de foutcode van de
 * action hierop, in de taal van het lid.
 */
export const COLLECTGO_NUMBER_ERRORS: Record<LogistiekLocale, Record<CollectGoNumberErrorCode, string>> = {
  nl: {
    INVALID_NUMBER:
      'Een Collect&Go-ordernummer bestaat uit cijfers, bv. 40288042. Laat het veld leeg om het nummer te wissen.',
    NO_ACCESS: 'Deze aanvraag is niet van jou of van je post of evenement; het nummer doorgeven kan je hier niet.',
    CLOSED: 'Deze aanvraag is geannuleerd of afgewezen; er hoort geen Collect&Go-nummer meer bij.',
    EXTERNAL_CLOSED:
      'Aanvragen van buiten VTK staan nog niet open. Mail logistiek@vtk.be, dan helpt Logistiek je verder.',
  },
  en: {
    INVALID_NUMBER:
      'A Collect&Go order number consists of digits, e.g. 40288042. Leave the field empty to clear the number.',
    NO_ACCESS: 'This request is not yours, nor of your post or event; you cannot pass on its number here.',
    CLOSED: 'This request is cancelled or rejected; it no longer takes a Collect&Go number.',
    EXTERNAL_CLOSED:
      'Requests from outside VTK are not open yet. Mail logistiek@vtk.be and Logistics will help you.',
  },
};

/** Wat er na het opslaan met de bestelmail gebeurde. */
export type CollectGoNumberOutcome =
  | { kind: 'CLEARED' }
  /** `linked`: zoveel bestelmails hangen nu aan de aanvraag; `elsewhere`: er is er een, maar bij een andere aanvraag. */
  | { kind: 'SET'; first: boolean; linked: number; elsewhere: boolean };

/** De groene melding na het opslaan: wat er met het nummer en de bestelmail gebeurde. */
export function collectGoNumberSavedMessage(outcome: CollectGoNumberOutcome, locale: LogistiekLocale): string {
  const en = locale === 'en';
  if (outcome.kind === 'CLEARED') {
    return en
      ? 'Collect&Go number cleared. The products of that order are no longer with this request.'
      : 'Collect&Go-nummer gewist. De producten van die bestelling staan niet meer bij deze aanvraag.';
  }
  const head = outcome.first
    ? en
      ? 'Collect&Go number passed on.'
      : 'Collect&Go-nummer doorgegeven.'
    : en
      ? 'Collect&Go number changed.'
      : 'Collect&Go-nummer gewijzigd.';
  if (outcome.linked > 0) {
    return `${head} ${
      en
        ? 'The order mail is already in; its products are now with this request.'
        : 'De bestelmail is al binnen; de producten staan nu bij deze aanvraag.'
    }`;
  }
  if (outcome.elsewhere) {
    return `${head} ${
      en
        ? 'An order mail with this number is already linked to another request. If the number is right, ask Logistics to move it.'
        : 'Een bestelmail met dit nummer hangt al aan een andere aanvraag. Klopt het nummer, vraag Logistiek dan om ze te verhangen.'
    }`;
  }
  return `${head} ${
    en
      ? 'The products appear as soon as the order mail comes in.'
      : 'De producten verschijnen zodra de bestelmail binnen is.'
  }`;
}

/** De notitie in de historiek van de aanvraag, zoals het team ze leest (altijd Nederlands). */
export function collectGoNumberAuditNote(before: string | null, after: string | null): string {
  if (!after) return `Collect&Go-ordernummer ${before} gewist`;
  if (!before) return `Collect&Go-ordernummer ${after} doorgegeven`;
  return `Collect&Go-ordernummer gewijzigd van ${before} naar ${after}`;
}
