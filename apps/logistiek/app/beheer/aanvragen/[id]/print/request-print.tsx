import Link from '@vtk/ui/link';
import { notFound } from 'next/navigation';
import { prisma } from '@vtk/db';
import type { Owner } from '@/lib/owner';
import { beheerRequestHref } from '@/lib/request-href';
import { requireOwnerManage } from '@/lib/session';
import { PrintSheet, printSheetSelect } from '../../print-sheet';
import { PrintButton } from '../../print-button';

/** Het blad van één aanvraag, van Logistiek of van het Theokot. */
export async function RequestPrint({ id, owner }: { id: string; owner: Owner }) {
  await requireOwnerManage(owner);

  const reservation = await prisma.uitleenReservation.findUnique({
    where: { id, owner },
    select: printSheetSelect,
  });
  if (!reservation) notFound();

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={beheerRequestHref({ id, owner, lines: reservation.lines, flesserkeLines: 0 })}
          className="text-sm text-vtk-muted hover:underline"
        >
          ← Terug naar de aanvraag
        </Link>
        <PrintButton />
      </div>
      <PrintSheet reservation={reservation} />
    </div>
  );
}
