import Link from '@vtk/ui/link';
import type { Prisma } from '@prisma/client';
import { prisma } from '@vtk/db';
import { requireManage } from '@/lib/session';
import { compareByPickup, weekOf } from '@/lib/material-list';
import {
  formatDateOnly,
  formatDateRange,
  isoWeekNumber,
  parseDateOnly,
  startOfWeek,
  toDateInputValue,
  todayDateOnly,
} from '@/lib/uitleen';
import { LOGIKOT_STATUSES } from '@/lib/uitleen-server/logikot';
import { PrintSheet, printSheetSelect } from '../../aanvragen/print-sheet';
import { PrintButton } from '../../aanvragen/print-button';
import { AutoPrint } from './auto-print';

export const metadata = { title: 'Logikot afdrukken' };

/**
 * Alles in één keer afdrukken vanuit Logikot (M28): de week (`?week=`), één
 * dag (`?dag=`) of de aanvragen van één evenement op één dag
 * (`?evenement=&dag=`). Elk blad is het gewone blad aan het rek
 * (`PrintSheet`), één A4 per aanvraag, op afhaalmoment.
 *
 * Dezelfde aanvragen als de afdruk per dag in de kalender en als de PDF van de
 * week (M15): goedgekeurd of al afgehaald. Die routes blijven werken; deze
 * hoort bij de week van Logikot en keert daarheen terug.
 */
export default async function LogikotPrintPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; dag?: string; evenement?: string; afdrukken?: string }>;
}) {
  await requireManage();
  const { week, dag, evenement, afdrukken } = await searchParams;
  const status = { in: [...LOGIKOT_STATUSES] };

  const day = dag ? parseDateOnly(dag) : null;
  let heading: string;
  let back: Date;
  let where: Prisma.UitleenReservationWhereInput;

  if (evenement) {
    const pickupDay = day ?? todayDateOnly();
    const event = await prisma.uitleenEvent.findUnique({ where: { id: evenement }, select: { name: true } });
    heading = `${event?.name ?? 'Evenement'}, afhalen ${formatDateOnly(pickupDay)}`;
    back = pickupDay;
    where = { eventId: evenement, pickupDate: pickupDay, status };
  } else if (day) {
    heading = `Afhalingen van ${formatDateOnly(day)}`;
    back = day;
    where = { pickupDate: day, status };
  } else {
    const { monday, sunday, nextMonday } = weekOf(week);
    heading = `Week ${isoWeekNumber(monday)}, ${formatDateRange(monday, sunday)}`;
    back = monday;
    where = { pickupDate: { gte: monday, lt: nextMonday }, status };
  }

  const reservations = (
    await prisma.uitleenReservation.findMany({
      where: { ...where, owner: 'LOGISTIEK' },
      select: printSheetSelect,
    })
  ).sort(compareByPickup);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <Link
            href={`/beheer/logikot?week=${toDateInputValue(startOfWeek(back))}`}
            className="text-sm text-vtk-muted hover:underline"
          >
            ← Logikot
          </Link>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-vtk-ink">{heading}</h2>
          <p className="text-sm text-vtk-muted">
            {reservations.length === 0
              ? 'Geen goedgekeurde afhalingen.'
              : `${reservations.length} ${reservations.length === 1 ? 'aanvraag' : 'aanvragen'}, elk op een eigen blad.`}
          </p>
        </div>
        {reservations.length > 0 ? <PrintButton label="Alles afdrukken" /> : null}
      </div>

      <div className="grid grid-cols-1 gap-6 print:gap-0">
        {reservations.map((reservation) => (
          <PrintSheet key={reservation.id} reservation={reservation} />
        ))}
      </div>
      {afdrukken === '1' && reservations.length > 0 ? <AutoPrint /> : null}
    </div>
  );
}
