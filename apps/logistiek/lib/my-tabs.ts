import 'server-only';
import { cache } from 'react';
import { copy, getLocale } from './i18n';
import { getSession } from './session';
import { driverStatus, isVanDriver, showsMyTrips } from './uitleen-server';

export type MyTab = { href: string; label: string };

/**
 * De tabbladen onder "Mijn" in de kop (M13 uit de meeting van december 2026),
 * voor wie nu kijkt, in de volgorde van de tabbalk.
 *
 * Enkel wat je mag openen, met dezelfde regels als de links die er vroeger los
 * in de kop stonden:
 *
 * - **Aanvragen**: iedereen die ingelogd is.
 * - **Evenementen**: wie bij een groep hoort; een externe heeft er geen en zou
 *   een leeg scherm openen (N5, E3).
 * - **Ritten**: wie chauffeur is of een komende rit op zijn post heeft
 *   (`showsMyTrips`).
 * - **Beschikbaarheid**: enkel karchauffeurs geven die door.
 *
 * In `cache()`: de layout van elk van de drie mappen vraagt het, en per
 * request hoort dat één keer naar de database te gaan.
 */
export const myTabs = cache(async (): Promise<MyTab[]> => {
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  if (!session) return [];
  const t = copy[locale];
  const [status, vanDriver] = await Promise.all([
    driverStatus(
      session.user.id,
      session.groups.map((group) => group.id)
    ),
    isVanDriver(session.user.id),
  ]);
  return [
    { href: '/reservaties', label: t.tabRequests },
    ...(session.groups.length > 0 ? [{ href: '/evenementen', label: t.tabEvents }] : []),
    ...(showsMyTrips(status) ? [{ href: '/ritten', label: t.tabTrips }] : []),
    ...(vanDriver ? [{ href: '/ritten/beschikbaarheid', label: t.tabAvailability }] : []),
  ];
});
