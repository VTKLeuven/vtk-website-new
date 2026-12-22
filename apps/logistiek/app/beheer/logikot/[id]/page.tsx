import { notFound } from 'next/navigation';
import { prisma } from '@vtk/db';
import { BackLink, Meta } from '@/components/kit';
import { requireManage } from '@/lib/session';
import { manageTitle } from '@/lib/page-title';
import { startOfWeek, toDateInputValue } from '@/lib/uitleen';
import { logikotReservation } from '@/lib/uitleen-server/logikot';
import { LogikotChecklist } from '../checklist';
import { initialMode, toChecklistRequest } from '../view';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return manageTitle('Logikot', async () => {
    const reservation = await prisma.uitleenReservation.findUnique({ where: { id }, select: { eventName: true } });
    return reservation ? `Logikot: ${reservation.eventName}` : null;
  });
}

/**
 * De digitale lijst van één aanvraag (M28): hetzelfde als het blad aan het rek
 * (`/beheer/aanvragen/<id>/print`), om aan te tikken. Zie `checklist.tsx`.
 */
export default async function LogikotRequestPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ modus?: string }>;
}) {
  await requireManage();
  const [{ id }, { modus }] = await Promise.all([params, searchParams]);
  const view = await logikotReservation(id);
  if (!view) notFound();
  const request = toChecklistRequest(view);
  const week = toDateInputValue(startOfWeek(view.pickupDate));

  return (
    <div className="grid gap-1">
      <BackLink href={`/beheer/logikot?week=${week}`}>Logikot</BackLink>
      <LogikotChecklist
        title={view.event?.name ?? view.eventName}
        subtitle={
          <>
            <Meta strong icon="clock" label="Afhalen">
              {request.pickupLabel}
            </Meta>
            <Meta icon="people" label="Voor">
              {request.requester}
            </Meta>
            <Meta icon="person" label="Aanvrager">
              {request.userName}
            </Meta>
          </>
        }
        printHref={`/beheer/aanvragen/${id}/print`}
        printLabel={`Afdrukken: ${view.eventName}`}
        requests={[request]}
        initialMode={initialMode(modus, [view])}
      />
    </div>
  );
}
