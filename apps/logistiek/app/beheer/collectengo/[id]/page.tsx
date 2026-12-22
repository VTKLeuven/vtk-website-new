import Link from '@vtk/ui/link';
import { notFound } from 'next/navigation';
import { prisma } from '@vtk/db';
import { requireManage } from '@/lib/session';
import { collectEnGoOrderView, type CollectEnGoOrderView } from '@/lib/collectengo/server';
import { collectGoQuantityLabel } from '@/lib/collectgo-order';
import { deleteCollectEnGoOrderAction } from '@/app/actions/collectengo';
import { EventLink } from '@/components/event-link';
import { LogisticsIcon } from '@/components/logistics-icon';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { eventOptions, formatDateOnly, formatEuro } from '@/lib/uitleen';
import { selectableEvents } from '@/lib/uitleen-server';
import { manageTitle } from '@/lib/page-title';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return manageTitle('Collect&Go-bestelling', async () => {
    const order = await prisma.collectEnGoOrder.findUnique({ where: { id }, select: { reservationNumber: true } });
    return order ? `Collect&Go ${order.reservationNumber}` : null;
  });
}

function dateTimeLabel(date: Date | null): string {
  if (!date) return '-';
  return new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'Europe/Brussels',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function pickupLabel(order: CollectEnGoOrderView): string {
  if (!order.pickupFrom) return 'onbekend';
  const day = new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'Europe/Brussels',
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(order.pickupFrom);
  const time = (date: Date) =>
    new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' }).format(date);
  return order.pickupUntil
    ? `${day}, ${time(order.pickupFrom)} tot ${time(order.pickupUntil)}`
    : `${day}, ${time(order.pickupFrom)}`;
}

function CodeState({ hasCode }: { hasCode: boolean }) {
  return hasCode ? (
    <span className="inline-flex items-center gap-1 text-vtk-ink">
      <LogisticsIcon name="check" className="h-4 w-4" />
      Gekoppeld
    </span>
  ) : (
    <span className="text-vtk-muted">Nog niet</span>
  );
}

/**
 * Eén Collect&Go-bestelling (M31): wat de mail zegt, bij welk evenement en welke
 * aanvraag ze hoort, en haar producten. Enkel om te lezen: Logistiek zet een
 * bestelling nooit in de flesserke-voorraad. Wat er na het evenement over is,
 * scan je met "Overschot scannen"; daar staan deze producten klaar bij een
 * onbekende streepjescode. Zie docs/design-decisions.md.
 */
export default async function BeheerCollectEnGoOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireManage();
  const { id } = await params;
  const [order, events] = await Promise.all([collectEnGoOrderView(id), selectableEvents()]);
  if (!order) notFound();

  const withCode = order.lines.filter((line) => line.hasCode).length;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/beheer/collectengo" className="text-sm text-vtk-muted underline-offset-2 hover:underline">
          ← Alle Collect&amp;Go-bestellingen
        </Link>
        {/* Bij welk evenement de boodschappen horen (E5), zodat ze mee op de
            materiaallijst van dat evenement staan. */}
        <EventLink
          target={{ kind: 'collectengo', id: order.id }}
          events={eventOptions(events)}
          current={order.event}
        />
      </div>

      <section className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h2 className="text-2xl font-semibold tracking-[-0.03em] text-vtk-ink">
            Bestelling <span className="tabular-nums">{order.reservationNumber}</span>
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/beheer/flesserke/scannen?bestelling=${order.id}`}
              className="inline-flex min-h-10 items-center gap-2 rounded-full bg-vtk-navy px-4 py-2 text-sm font-semibold text-vtk-on-emphasis transition hover:bg-vtk-navy/90"
            >
              <LogisticsIcon name="scan" className="h-4 w-4" />
              Overschot scannen
            </Link>
            <ConfirmActionButton
              label="Verwijderen"
              srLabel={`Verwijderen: bestelling ${order.reservationNumber}`}
              confirmLabel="Bestelling verwijderen"
              dialogTitle={`Bestelling ${order.reservationNumber} verwijderen?`}
              dialogDescription={
                <>
                  <p>
                    Weg: de ingelezen mail met haar {order.lines.length} producten
                    {order.event || order.reservation
                      ? ', en daarmee die producten op de materiaallijst van het evenement en de aanvraag'
                      : ''}
                    .
                  </p>
                  <p className="mt-2">
                    Blijft: wat je al als overschot scande, staat in de flesserke-voorraad, en de gekoppelde
                    streepjescodes blijven gekoppeld.
                  </p>
                </>
              }
              action={deleteCollectEnGoOrderAction.bind(null, order.id)}
              successMessage="Bestelling verwijderd."
              destructive
              variant="dangerOutline"
              redirectTo="/beheer/collectengo"
            />
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
          <dt className="text-vtk-muted">Afhaalmoment</dt>
          <dd className="text-vtk-ink">{pickupLabel(order)}</dd>
          <dt className="text-vtk-muted">Afhaalpunt</dt>
          <dd className="text-vtk-ink">{order.pickupPoint ?? '-'}</dd>
          <dt className="text-vtk-muted">Aanvraag</dt>
          <dd className="text-vtk-ink">
            {order.reservation ? (
              <>
                <Link
                  href={`/beheer/aanvragen/${order.reservation.id}`}
                  className="font-medium text-vtk-ink underline underline-offset-4"
                >
                  {order.reservation.eventName}
                </Link>{' '}
                <span className="text-vtk-muted">
                  (afhalen {formatDateOnly(order.reservation.pickupDate)}; de aanvrager gaf dit ordernummer mee)
                </span>
              </>
            ) : (
              <span className="text-vtk-muted">Geen: niemand gaf dit ordernummer mee in een aanvraag.</span>
            )}
          </dd>
          <dt className="text-vtk-muted">Besteld op</dt>
          <dd className="text-vtk-ink">{dateTimeLabel(order.orderedAt)}</dd>
          <dt className="text-vtk-muted">Totaal</dt>
          <dd className="tabular-nums text-vtk-ink">{order.totalCents !== null ? formatEuro(order.totalCents) : '-'}</dd>
          <dt className="text-vtk-muted">Binnengekomen</dt>
          <dd className="text-vtk-ink">
            {dateTimeLabel(order.receivedAt)}{' '}
            <span className="text-vtk-muted">({order.source === 'PASTE' ? 'geplakt' : 'uit de mailbox'})</span>
          </dd>
        </dl>

        <p className="mt-4 max-w-2xl text-sm leading-6 text-vtk-body">
          Deze boodschappen zijn voor het evenement en gaan niet in de flesserke-voorraad. Is er na het evenement
          iets over, scan het dan met &quot;Overschot scannen&quot;: een code die we nog niet kennen, koppel je daar
          aan een van de producten hieronder.
        </p>
      </section>

      {order.siblings.length > 0 ? (
        <p className="rounded-[14px] border border-vtk-navy/15 bg-vtk-paper/55 px-4 py-3 text-sm text-vtk-body">
          Er {order.siblings.length === 1 ? 'is nog een mail' : `zijn nog ${order.siblings.length} mails`} met
          reservatienummer {order.reservationNumber} (Collect&amp;Go stuurt een nieuwe mail bij een wijziging):{' '}
          {order.siblings.map((sibling, index) => (
            <span key={sibling.id}>
              {index > 0 ? ', ' : ''}
              <Link href={`/beheer/collectengo/${sibling.id}`} className="underline underline-offset-2">
                {dateTimeLabel(sibling.receivedAt)}
              </Link>
            </span>
          ))}
          .
        </p>
      ) : null}

      <section className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="text-lg font-semibold tracking-tight text-vtk-ink">Producten ({order.lines.length})</h3>
          <p className="text-sm text-vtk-muted">
            {withCode} van {order.lines.length} met een gekende streepjescode
          </p>
        </div>

        {order.lines.length === 0 ? (
          <p className="mt-3 text-sm text-vtk-muted">Er stonden geen producten in de mail.</p>
        ) : (
          <>
            <ul className="mt-3 divide-y divide-vtk-navy/10 md:hidden">
              {order.lines.map((line) => (
                <li key={line.id} className="py-3">
                  <p className="font-medium text-vtk-ink">{line.productName}</p>
                  <dl className="mt-1 grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm">
                    <dt className="text-vtk-muted">Aantal</dt>
                    <dd className="tabular-nums text-vtk-ink">{collectGoQuantityLabel(line)}</dd>
                    {line.note ? (
                      <>
                        <dt className="text-vtk-muted">Notitie</dt>
                        <dd className="text-vtk-body">{line.note}</dd>
                      </>
                    ) : null}
                    <dt className="text-vtk-muted">Streepjescode</dt>
                    <dd>
                      <CodeState hasCode={line.hasCode} />
                    </dd>
                  </dl>
                </li>
              ))}
            </ul>

            {/* `relative` is nodig: sr-only tekst in een scroller anders op de pagina (CLAUDE.md). */}
            <div className="relative mt-3 hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-vtk-navy/10 text-left text-xs uppercase tracking-wide text-vtk-muted">
                    <th scope="col" className="py-2 pr-3 font-medium">Product</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Aantal</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Notitie van de besteller</th>
                    <th scope="col" className="py-2 font-medium">Streepjescode</th>
                  </tr>
                </thead>
                <tbody>
                  {order.lines.map((line) => (
                    <tr key={line.id} className="border-b border-vtk-navy/10 last:border-0">
                      <td className="py-2.5 pr-3 text-vtk-ink">
                        {line.productName}
                        {line.category ? <span className="block text-xs text-vtk-muted">{line.category}</span> : null}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums text-vtk-body">{collectGoQuantityLabel(line)}</td>
                      <td className="py-2.5 pr-3 text-vtk-body">{line.note ?? <span className="text-vtk-muted">-</span>}</td>
                      <td className="py-2.5">
                        <CodeState hasCode={line.hasCode} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
