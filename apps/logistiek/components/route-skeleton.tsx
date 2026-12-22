import { LoadingLabel } from '@/components/loading-label';

const PULSE = 'motion-safe:animate-pulse';

/**
 * Wat er staat terwijl de server een pagina rendert (R2).
 *
 * Elke pagina van de uitleendienst is dynamisch: zonder laadtoestand toonde een
 * klik niets tot de server klaar was, en dan klik je nog eens. Bewust zonder
 * tekst en zonder echte inhoud: een skelet dat op de pagina lijkt en meteen
 * plaatsmaakt, geen draaiend icoon dat zegt dat het lang gaat duren.
 *
 * Het paneel met rijen uit de kit, want zo opent bijna elke pagina.
 *
 * `page` met de donkere kop van elke ledenpagina; `admin` als kolom naast de
 * zijbalk van het beheer, die gewoon blijft staan.
 */
export function RouteSkeleton({ variant }: { variant: 'page' | 'admin' }) {
  const rows = (
    <div className="kit-panel" aria-hidden>
      {[0, 1, 2, 3, 4].map((index) => (
        <div key={index} className="kit-item">
          <div className={`kit-row ${PULSE}`} data-lead="" style={{ animationDelay: `${index * 120}ms` }}>
            <span className="kit-lead">
              <span className="block h-[52px] w-[52px] rounded-[14px] bg-vtk-navy/10" />
            </span>
            <span className="kit-main">
              <span className="block h-4 w-64 max-w-full rounded bg-vtk-navy/10" />
              <span className="mt-2.5 block h-3 w-40 max-w-full rounded bg-vtk-navy/10" />
            </span>
          </div>
        </div>
      ))}
    </div>
  );

  if (variant === 'admin') {
    return (
      <div className="kit" aria-busy="true">
        <div className={`h-8 w-56 max-w-full rounded-lg bg-vtk-navy/10 ${PULSE}`} />
        {rows}
        <LoadingLabel />
      </div>
    );
  }

  return (
    <main className="flex-1" aria-busy="true">
      <header className="logistics-page-head">
        <div className="logistics-page-head-inner">
          <span className={`block h-10 w-80 max-w-full rounded-lg bg-vtk-on-dark/15 ${PULSE}`} />
        </div>
      </header>
      <div className="logistics-page-content">{rows}</div>
      <LoadingLabel />
    </main>
  );
}
