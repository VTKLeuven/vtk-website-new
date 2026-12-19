import type { ReactNode } from 'react';
import { copy, getLocale } from '@/lib/i18n';
import { myTabs } from '@/lib/my-tabs';
import { MyTabsProvider } from './my-tabs';

/**
 * De gedeelde layout van de tabbladen onder "Mijn" (M13): `app/reservaties`,
 * `app/evenementen` en `app/ritten` exporteren elk deze layout.
 *
 * Geen route-groep `(mijn)`: die zou de drie mappen verplaatsen, met elk
 * bestand en elk importpad erin, terwijl de adressen net hetzelfde moeten
 * blijven. Drie layouts van één regel delen dezelfde tabbladen zonder dat er
 * iets verhuist. Zie "De Mijn-tabbladen onder één ingang" in
 * docs/design-decisions.md.
 */
export async function MyTabsLayout({ children }: { children: ReactNode }) {
  const [tabs, locale] = await Promise.all([myTabs(), getLocale()]);
  return (
    <MyTabsProvider tabs={tabs} label={copy[locale].navMine}>
      {children}
    </MyTabsProvider>
  );
}
