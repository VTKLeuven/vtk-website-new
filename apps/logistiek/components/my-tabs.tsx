'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import Link from '@vtk/ui/link';

type MyTabsValue = { tabs: Array<{ href: string; label: string }>; label: string };

const MyTabsContext = createContext<MyTabsValue | null>(null);

/**
 * Geeft de tabbladen van "Mijn" door aan de paginakop (M13).
 *
 * De layout van `/reservaties`, `/evenementen` en `/ritten` zet dit rond de
 * pagina; `PageShell` toont ze met {@link MyTabsBar} onder de titel. Zo staan
 * ze in de donkere kop, zoals de tabbladen van een beheermodule onder haar
 * titel, zonder dat elke pagina ze zelf moet doorgeven. Buiten die drie mappen
 * is er geen context en toont de kop niets.
 */
export function MyTabsProvider({
  tabs,
  label,
  children,
}: MyTabsValue & { children: ReactNode }) {
  return <MyTabsContext.Provider value={{ tabs, label }}>{children}</MyTabsContext.Provider>;
}

/**
 * De tabbalk zelf. Enkel op de vier pagina's die een tabblad zijn, niet op een
 * detailpagina eronder (`/reservaties/<id>`): daar is de terugknop de weg. Eén
 * zichtbaar tabblad toont geen balk; een tab zonder buur is geen keuze.
 */
export function MyTabsBar() {
  const value = useContext(MyTabsContext);
  const pathname = usePathname();
  if (!value || value.tabs.length < 2) return null;
  if (!value.tabs.some((tab) => tab.href === pathname)) return null;
  return (
    <nav className="logistics-my-tabs" aria-label={value.label}>
      {value.tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.href === pathname ? 'page' : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
