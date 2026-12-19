import { canManage, getSession } from '@/lib/session';
import { formatDateRange } from '@/lib/uitleen';
import { materialListSheet, weekFileStem, weekOf } from '@/lib/material-list';
import { buildWeekDownload } from '@/lib/material-list-pdf';
import { getWeekDownloadFormat, materialListsForWeek } from '@/lib/uitleen-server';

export const runtime = 'nodejs';

/**
 * De materiaallijsten van een week in één keer (M15): `?week=YYYY-MM-DD`, gelijk
 * welke dag van die week, zonder parameter deze week.
 *
 * Als één PDF, een zip of beide, zoals ingesteld in `/beheer/instellingen` (D3).
 * Een PDF opent in de browser (`inline`): daar is printen één klik. Naar de
 * printer sturen doet de site zelf niet.
 */
export async function GET(request: Request) {
  // 401 en geen foutpagina: een verlopen sessie is geen serverfout.
  const session = await getSession();
  if (!session) return text('Je bent niet meer aangemeld. Meld je opnieuw aan en probeer nog eens.', 401);
  if (!canManage(session)) return text('Enkel het Logistiek-team kan de materiaallijsten downloaden.', 403);

  const { monday, sunday, nextMonday } = weekOf(new URL(request.url).searchParams.get('week'));
  const period = formatDateRange(monday, sunday);
  const [reservations, format] = await Promise.all([
    materialListsForWeek(monday, nextMonday),
    getWeekDownloadFormat(),
  ]);
  if (reservations.length === 0) {
    return text(`Geen goedgekeurde afhalingen van ${period}.`, 404);
  }

  const download = await buildWeekDownload(
    reservations.map(materialListSheet),
    format,
    weekFileStem(monday),
    `Materiaallijsten ${period}`
  );
  const disposition = download.contentType === 'application/pdf' ? 'inline' : 'attachment';
  return new Response(Buffer.from(download.body), {
    headers: {
      'Content-Type': download.contentType,
      'Content-Disposition': `${disposition}; filename="${download.fileName}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}

function text(message: string, status: number) {
  return new Response(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
  });
}
