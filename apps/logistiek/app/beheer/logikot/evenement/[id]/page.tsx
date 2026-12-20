import Link from '@vtk/ui/link';
import { notFound } from 'next/navigation';
import { prisma } from '@vtk/db';
import { requireManage } from '@/lib/session';
import { manageTitle } from '@/lib/page-title';
import { formatDateOnly, parseDateOnly, startOfWeek, toDateInputValue, todayDateOnly } from '@/lib/uitleen';
import { logikotEventReservations } from '@/lib/uitleen-server/logikot';
import { LogikotChecklist } from '../../checklist';
import { initialMode, toChecklistRequest } from '../../view';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return manageTitle('Logikot', async () => {
    const event = await prisma.uitleenEvent.findUnique({ where: { id }, select: { name: true } });
    return event ? `Logikot: ${event.name}` : null;
  });
}

/**
 * Alle aanvragen van één evenement die op dezelfde dag afgehaald worden, onder
 * elkaar in één lijst (M28). Een fuif met tafels van de ene post en drank van
 * een andere is voor wie aan het rek staat één vertrek, en hoort dan niet in
 * twee schermen te zitten. Elke aanvraag houdt haar eigen "Alles mee" en haar
 * eigen afhaling.
 */
export default async function LogikotEventPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ dag?: string; modus?: string }>;
}) {
  await requireManage();
  const [{ id }, { dag, modus }] = await Promise.all([params, searchParams]);
  const day = (dag && parseDateOnly(dag)) || todayDateOnly();
  const data = await logikotEventReservations(id, day);
  if (!data) notFound();
  const week = toDateInputValue(startOfWeek(day));
  const requests = data.requests.map(toChecklistRequest);

  return (
    <div className="grid gap-2">
      <Link href={`/beheer/logikot?week=${week}`} className="w-fit text-sm text-vtk-muted hover:underline">
        ← Logikot
      </Link>
      {requests.length === 0 ? (
        <section className="grid gap-2">
          <h2 className="text-lg font-semibold text-vtk-ink">{data.event.name}</h2>
          <p className="text-sm text-vtk-muted">
            Geen goedgekeurde aanvraag van dit evenement met afhaling op {formatDateOnly(day)}.
          </p>
        </section>
      ) : (
        <LogikotChecklist
          title={data.event.name}
          subtitle={`${requests.length} ${requests.length === 1 ? 'aanvraag' : 'aanvragen'} · afhalen ${formatDateOnly(day)}`}
          printHref={`/beheer/logikot/print?evenement=${id}&dag=${toDateInputValue(day)}`}
          printLabel={`Afdrukken: alle aanvragen van ${data.event.name}`}
          requests={requests}
          initialMode={initialMode(modus, data.requests)}
        />
      )}
    </div>
  );
}
