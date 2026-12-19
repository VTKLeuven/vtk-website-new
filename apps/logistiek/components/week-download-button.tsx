import { formatDateRange, startOfWeek, toDateInputValue } from '@/lib/uitleen';
import { weekOf } from '@/lib/material-list';
import { countMaterialListsForWeek, getWeekDownloadFormat } from '@/lib/uitleen-server';

/**
 * "Materiaallijsten van deze week" (M15): alle klaarzetlijsten van een week in
 * één download, als PDF, zip of beide (D3, ingesteld in `/beheer/instellingen`).
 *
 * Een gewone link naar de downloadroute en geen knop met JavaScript: de browser
 * opent de PDF zelf, en daar is printen één klik. Een PDF opent in een nieuw
 * tabblad, zodat het scherm met de kalender blijft staan; een zip downloadt.
 *
 * `day` is gelijk welke dag van de week die je bekijkt.
 */
export async function WeekDownloadButton({ day }: { day: Date }) {
  const { monday, sunday, nextMonday } = weekOf(toDateInputValue(day));
  const [count, format] = await Promise.all([
    countMaterialListsForWeek(monday, nextMonday),
    getWeekDownloadFormat(),
  ]);
  const thisWeek = monday.getTime() === startOfWeek().getTime();
  const label = thisWeek
    ? 'Materiaallijsten van deze week'
    : `Materiaallijsten van ${formatDateRange(monday, sunday)}`;

  // Een lege week heeft geen download: zeggen dat er niets is, in plaats van een
  // knop die een leeg bestand geeft.
  if (count === 0) {
    return <span className="text-sm text-vtk-muted">{label}: geen goedgekeurde afhalingen</span>;
  }

  const kind = format === 'PDF' ? 'PDF' : 'zip';
  return (
    <a
      href={`/api/beheer/materiaallijsten?week=${toDateInputValue(monday)}`}
      {...(format === 'PDF' ? { target: '_blank', rel: 'noopener' } : { download: true })}
      className="inline-flex min-h-10 items-center gap-2 rounded-full border border-vtk-navy/15 bg-vtk-surface px-4 py-2 text-sm font-semibold text-vtk-ink transition hover:border-vtk-navy/40"
    >
      {label}
      <span className="font-normal text-vtk-muted">
        {count} {count === 1 ? 'lijst' : 'lijsten'}, {kind}
      </span>
    </a>
  );
}
