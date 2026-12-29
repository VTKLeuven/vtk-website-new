/**
 * Van wie het materiaal is: Logistiek (de loods) of het Theokot.
 *
 * Zelfde tabellen, zelfde formulier en zelfde flow, maar twee teams die elk over
 * hun eigen aanvragen beslissen, met elk hun eigen recht. Een aanvraag heeft één
 * eigenaar en enkel items van die eigenaar; kiest een lid van allebei iets, dan
 * maakt `createReservationAction` er twee aanvragen van.
 *
 * Puur, zonder `server-only`: de formulieren en de navigatie lezen het ook. Wie
 * wat mag, wordt op de server nagekeken in `lib/session.ts` en
 * `lib/owner-access.ts`.
 */

import type { Permission } from '@vtk/auth';

export const OWNERS = ['LOGISTIEK', 'THEOKOT'] as const;
export type Owner = (typeof OWNERS)[number];

/** Het recht dat bij een eigenaar hoort. Het ene geeft het andere niet. */
export const OWNER_PERMISSION: Record<Owner, Permission> = {
  LOGISTIEK: 'logistiek.manage',
  THEOKOT: 'logistiek.theokot',
};

type OwnerCopy = {
  /** Hoe het team heet in een zin: "Logistiek bekijkt het." */
  name: { nl: string; en: string };
  mail: string;
};

export const OWNER_COPY: Record<Owner, OwnerCopy> = {
  LOGISTIEK: { name: { nl: 'Logistiek', en: 'Logistics' }, mail: 'logistiek@vtk.be' },
  THEOKOT: { name: { nl: 'Theokot', en: 'Theokot' }, mail: 'theokot@vtk.be' },
};

export function parseOwner(value: unknown): Owner {
  return value === 'THEOKOT' ? 'THEOKOT' : 'LOGISTIEK';
}

/** De inventaris van een eigenaar in het beheer. */
export const INVENTORY_PATH: Record<Owner, string> = {
  LOGISTIEK: '/beheer/materiaal',
  THEOKOT: '/beheer/theokot/inventaris',
};

/**
 * Bij wie een net ingediende aanvraag terechtkwam, als `?aangevraagd=` op Mijn
 * aanvragen: `1` (Logistiek), `theokot`, of `beide` wanneer het er twee werden.
 */
export const SUBMITTED = ['1', 'theokot', 'beide'] as const;
export type Submitted = (typeof SUBMITTED)[number];

export function submittedParam(owners: readonly Owner[] = []): Submitted {
  if (!owners.includes('THEOKOT')) return '1';
  return owners.includes('LOGISTIEK') ? 'beide' : 'theokot';
}

export function parseSubmitted(value: unknown): Submitted | null {
  return (SUBMITTED as readonly unknown[]).includes(value) ? (value as Submitted) : null;
}
