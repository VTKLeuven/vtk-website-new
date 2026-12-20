import type { ReactNode } from 'react';
import Link from '@vtk/ui/link';
import { MyTabsBar } from './my-tabs';

/** Tabbladen van één pagina, elk een eigen URL (bv. `?tab=provincie`). */
export type PageTabs = { label: string; items: Array<{ href: string; label: string; current: boolean }> };

/* Gedeeld pagina-skelet. Functionele pagina's gebruiken dezelfde vaste donkere
   paginakop als vtk.be, zonder een eigen fotohero of afwijkende typografie. */
export function PageShell({
  kicker = 'VTK Logistiek',
  title,
  intro,
  action,
  compact = false,
  tabs,
  children,
}: {
  kicker?: ReactNode;
  title: ReactNode;
  intro?: ReactNode;
  /**
   * Eén knop rechts in de donkere kop, voor de tweede plek waar deze pagina
   * naartoe leidt.
   *
   * Bewust hier en niet als paneeltje in de inhoud: zo'n paneel leest als een
   * mededeling tussen de rest en scrolt weg, terwijl dit een bestemming is. In
   * de kop staat ze naast de titel, waar je ze verwacht.
   */
  action?: ReactNode;
  /**
   * Op een telefoon een kleinere kop, zonder de inleiding.
   *
   * Voor een scherm dat op één scherm moet passen (het intekenraster van de
   * beschikbaarheid). Daar is de inleiding drie regels die het raster naar
   * beneden duwen tot je moet scrollen, en scrollen is precies wat daar niet
   * kan: je vinger tekent er.
   */
  compact?: boolean;
  /**
   * Tabbladen onder de titel, met dezelfde pillen als die van "Mijn". Elk
   * tabblad is een link, zodat de server het juiste rendert en de URL te delen
   * is; geen tabs in de browser. Eén tabblad toont geen balk.
   */
  tabs?: PageTabs;
  children: ReactNode;
}) {
  return (
    <main className="flex-1">
      <header className={`logistics-page-head${compact ? ' is-compact' : ''}`}>
        <div className="logistics-page-head-inner">
          <div className="logistics-page-head-row">
            <div className="min-w-0">
              {/* Zonder het gele bolletje (C2): op elke pagina hetzelfde
                  ornament, dat niets zei wat de kop zelf niet zegt. */}
              <p className="logistics-eyebrow">{kicker}</p>
              <h1>{title}</h1>
              {intro ? <p className="logistics-page-intro">{intro}</p> : null}
            </div>
            {action ? <div className="logistics-page-head-action">{action}</div> : null}
          </div>
          {/* De tabbladen onder "Mijn" (M13), enkel binnen hun layout. */}
          <MyTabsBar />
          {tabs && tabs.items.length > 1 ? (
            <nav className="logistics-my-tabs" aria-label={tabs.label}>
              {tabs.items.map((tab) => (
                <Link key={tab.href} href={tab.href} aria-current={tab.current ? 'page' : undefined}>
                  {tab.label}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
      </header>
      <div className={`logistics-page-content${compact ? ' is-compact' : ''}`}>{children}</div>
    </main>
  );
}
