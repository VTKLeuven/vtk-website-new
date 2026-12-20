import Link from '@vtk/ui/link';
import { notFound, redirect } from 'next/navigation';
import { prisma } from '@vtk/db';
import { requireManage } from '@/lib/session';
import { PrintSheet, printSheetSelect } from '@/app/beheer/aanvragen/print-sheet';
import { PrintButton } from '@/app/beheer/aanvragen/print-button';
import { manageTitle } from '@/lib/page-title';
import { flesserkeRequestHref, isFlesserkeOnly, materialRequestHref } from '@/lib/request-href';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return manageTitle('Afdruk van een flesserke-aanvraag', async () => {
    const reservation = await prisma.uitleenReservation.findUnique({ where: { id }, select: { eventName: true } });
    return reservation ? `Afdruk: ${reservation.eventName}` : null;
  });
}

/**
 * Het printblad van een flesserke-aanvraag (M26): hetzelfde blad als bij
 * materiaal (`PrintSheet`), met enkel wat meegaat, maar met de weg terug naar de
 * flesserke-pagina, zodat de zijbalk op Flesserke blijft staan.
 */
export default async function FlesserkeAanvraagPrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requireManage();
  const { id } = await params;
  const [reservation, counts] = await Promise.all([
    prisma.uitleenReservation.findUnique({ where: { id }, select: printSheetSelect }),
    prisma.uitleenReservation.findUnique({
      where: { id },
      select: { _count: { select: { lines: true, flesserkeLines: true, depotLines: true } } },
    }),
  ]);
  if (!reservation || !counts) notFound();
  if (
    !isFlesserkeOnly({
      lines: counts._count.lines,
      flesserkeLines: counts._count.flesserkeLines,
      depotLines: counts._count.depotLines,
    })
  ) {
    redirect(`${materialRequestHref(id)}/print`);
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={flesserkeRequestHref(id)} className="text-sm text-vtk-muted hover:underline">
          ← Terug naar de aanvraag
        </Link>
        <PrintButton />
      </div>
      <PrintSheet reservation={reservation} />
    </div>
  );
}
