export default function AdminIncomeLoading() {
  return (
    <div className="space-y-5" aria-busy="true">
      <div className="space-y-2">
        <div className="h-5 w-44 animate-pulse rounded bg-vtk-blue-soft/80" />
        <div className="h-4 max-w-xl animate-pulse rounded bg-vtk-blue-soft/60" />
      </div>
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="h-8 w-20 animate-pulse rounded-full bg-vtk-blue-soft/70" />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-2xl border border-vtk-blue/12 bg-white" />
      <div className="h-40 animate-pulse rounded-2xl border border-vtk-blue/12 bg-white" />
      <span className="sr-only">Laden...</span>
    </div>
  );
}
