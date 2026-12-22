import { ButtonAnchor, Quiet } from '@/components/kit';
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
    return <Quiet>{label}: geen goedgekeurde afhalingen</Quiet>;
  }

  const kind = format === 'PDF' ? 'PDF' : 'zip';
  return (
    <ButtonAnchor
      variant="light"
      icon="download"
      href={`/api/beheer/materiaallijsten?week=${toDateInputValue(monday)}`}
      {...(format === 'PDF' ? { target: '_blank', rel: 'noopener' } : { download: true })}
    >
      {/* Mag afbreken: een andere week staat er met twee volledige datums. */}
      <span className="min-w-0 whitespace-normal py-1 text-left leading-snug">{label}</span>
      {/* Op een telefoon past enkel het aantal nog naast het label. */}
      <span className="font-normal text-vtk-muted">
        {count}
        <span className="max-sm:sr-only">
          {' '}
          {count === 1 ? 'lijst' : 'lijsten'}, {kind}
        </span>
      </span>
    </ButtonAnchor>
  );
}
