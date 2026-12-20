import Link from '@vtk/ui/link';
import { LogisticsIcon } from '@/components/logistics-icon';
import { depotToOrderText, type DepotOrderGroup, type DepotOrderLine } from '@/lib/depot';
import { formatDateOnly } from '@/lib/uitleen';
import { CopyTextButton } from './copy-text-button';

/**
 * "Te bestellen bij de provincie" (D14): elk artikel uit het depot dat
 * toegekend is op een goedgekeurde aanvraag en nog niet besteld, per balie.
 * Logistiek bestelt het daarna zelf op de site van de provincie, met het account
 * van VTK; de site bestelt niets. Met een knop om de lijst als platte tekst te
 * kopiëren.
 */
export function DepotToOrder({ groups }: { groups: DepotOrderGroup<DepotOrderLine & { itemUrl: string }>[] }) {
  const count = groups.reduce((sum, group) => sum + group.lines.length, 0);
  return (
    <section
      aria-labelledby="depot-te-bestellen"
      className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="depot-te-bestellen" className="text-lg font-semibold tracking-tight text-vtk-ink">
            Te bestellen bij de provincie ({count})
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-vtk-muted">
            Goedgekeurd uit het depot, nog niet besteld. Bestel op de site van de provincie met het account van VTK en
            vink daarna &quot;Besteld&quot; aan bij de aanvraag.
          </p>
        </div>
        <CopyTextButton text={depotToOrderText(groups)} label="Kopieer als tekst" />
      </div>
      <div className="mt-4 grid gap-5">
        {groups.map((group) => (
          <div key={group.warehouse ?? 'geen'}>
            <h3 className="text-sm font-semibold text-vtk-ink">
              {group.warehouse ? `Balie ${group.warehouse}` : 'Nog geen balie gekozen'}
            </h3>
            <ul className="mt-2 divide-y divide-vtk-navy/10 border-y border-vtk-navy/10">
              {group.lines.map((line) => (
                <li
                  key={line.id}
                  className="grid gap-x-4 gap-y-1 py-2 text-sm sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.2fr)] sm:items-baseline"
                >
                  <span className="min-w-0 text-vtk-ink">
                    <span className="font-semibold tabular-nums">{line.quantity}×</span> {line.itemName}{' '}
                    <a
                      href={line.itemUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-xs text-vtk-muted underline underline-offset-2 hover:no-underline"
                    >
                      nr. {line.rentMagicId}
                      <LogisticsIcon name="external" className="h-3 w-3" />
                      <span className="sr-only"> (opent de site van de provincie in een nieuw tabblad)</span>
                    </a>
                  </span>
                  <span className="tabular-nums text-vtk-body">
                    {formatDateOnly(line.reservation.pickupDate)} tot {formatDateOnly(line.reservation.returnDate)}
                  </span>
                  <Link
                    href={`/beheer/aanvragen/${line.reservationId}`}
                    className="min-w-0 text-vtk-body underline decoration-vtk-navy/30 underline-offset-2 hover:decoration-vtk-navy"
                  >
                    {line.reservation.requester}: {line.reservation.eventName}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
