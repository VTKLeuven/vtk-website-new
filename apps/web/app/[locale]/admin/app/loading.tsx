/**
 * Wat je ziet terwijl een tabblad van Admin › App laadt. De kop met de tabbladen
 * staat in de layout en blijft dus staan; zonder dit bleef na een klik de vorige
 * pagina staan tot de statistieken berekend waren, en leek de klik niets te doen.
 * Een prefetch bij aanwijzen haalt dit vooraf, zodat het meteen verschijnt.
 */
export default function AdminAppLoading() {
  return (
    <div className="space-y-5" aria-busy="true">
      <div className="h-4 max-w-2xl animate-pulse motion-reduce:animate-none rounded bg-vtk-blue-soft/60" />
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="h-8 w-28 animate-pulse motion-reduce:animate-none rounded-full bg-vtk-blue-soft/70" />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-24 animate-pulse motion-reduce:animate-none rounded-2xl border border-vtk-blue/12 bg-vtk-surface-elevated" />
        ))}
      </div>
      <div className="h-56 animate-pulse motion-reduce:animate-none rounded-2xl border border-vtk-blue/12 bg-vtk-surface-elevated" />
      <div className="h-72 animate-pulse motion-reduce:animate-none rounded-2xl border border-vtk-blue/12 bg-vtk-surface-elevated" />
      <span className="sr-only" role="status">
        Laden...
      </span>
    </div>
  );
}
