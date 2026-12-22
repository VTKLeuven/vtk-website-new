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
import {
  AdminHead,
  BackLink,
  ButtonLink,
  Empty,
  Facts,
  Group,
  GroupTitle,
  Notice,
  Section,
  Stack,
  Status,
  TextLink,
} from '@/components/kit';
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
  return hasCode ? <Status tone="ok">Gekoppeld</Status> : <span className="text-vtk-muted">Nog niet</span>;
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
    <Stack>
      <AdminHead
        back={<BackLink href="/beheer/collectengo">Alle Collect&amp;Go-bestellingen</BackLink>}
        title={
          <>
            Bestelling <span className="tabular-nums">{order.reservationNumber}</span>
          </>
        }
        actions={
          <>
            <ButtonLink href={`/beheer/flesserke/scannen?bestelling=${order.id}`} icon="scan">
              Overschot scannen
            </ButtonLink>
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
          </>
        }
      />

      <Section>
        {/* Bij welk evenement de boodschappen horen (E5), zodat ze mee op de
            materiaallijst van dat evenement staan. */}
        <div className="mb-4">
          <EventLink
            target={{ kind: 'collectengo', id: order.id }}
            events={eventOptions(events)}
            current={order.event}
          />
        </div>
        <Facts
          items={[
            { icon: 'clock', label: 'Afhaalmoment', value: pickupLabel(order) },
            { icon: 'pin', label: 'Afhaalpunt', value: order.pickupPoint ?? '-' },
            {
              icon: 'request',
              label: 'Aanvraag',
              value: order.reservation ? (
                <TextLink href={`/beheer/aanvragen/${order.reservation.id}`}>{order.reservation.eventName}</TextLink>
              ) : (
                'Geen'
              ),
              note: order.reservation
                ? `Afhalen ${formatDateOnly(order.reservation.pickupDate)}; de aanvrager gaf dit ordernummer mee.`
                : 'Niemand gaf dit ordernummer mee in een aanvraag.',
            },
            { icon: 'event', label: 'Besteld op', value: dateTimeLabel(order.orderedAt) },
            { icon: 'euro', label: 'Totaal', value: order.totalCents !== null ? formatEuro(order.totalCents) : '-' },
            {
              icon: 'mail',
              label: 'Binnengekomen',
              value: dateTimeLabel(order.receivedAt),
              note: order.source === 'PASTE' ? 'Geplakt' : 'Uit de mailbox',
            },
          ]}
        />
        <p className="mt-4 max-w-2xl text-sm leading-6 text-vtk-body">
          Deze boodschappen zijn voor het evenement en gaan niet in de flesserke-voorraad. Is er na het evenement
          iets over, scan het dan met &quot;Overschot scannen&quot;: een code die we nog niet kennen, koppel je daar
          aan een van de producten hieronder.
        </p>
      </Section>

      {order.siblings.length > 0 ? (
        <Notice tone="info" size="small">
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
        </Notice>
      ) : null}

      <Group>
        <GroupTitle
          title="Producten"
          count={order.lines.length}
          note={`${withCode} van ${order.lines.length} met een gekende streepjescode`}
        />
        {order.lines.length === 0 ? (
          <Empty>Er stonden geen producten in de mail.</Empty>
        ) : (
          <>
            <ul className="kit-panel md:!hidden">
              {order.lines.map((line) => (
                <li key={line.id} className="px-4 py-3">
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

            <div className="kit-table-wrap !hidden md:!block">
              <table className="kit-table">
                <thead>
                  <tr>
                    <th scope="col">Product</th>
                    <th scope="col">Aantal</th>
                    <th scope="col">Notitie van de besteller</th>
                    <th scope="col">Streepjescode</th>
                  </tr>
                </thead>
                <tbody>
                  {order.lines.map((line) => (
                    <tr key={line.id}>
                      <td>
                        <strong>{line.productName}</strong>
                        {line.category ? <span className="block text-xs text-vtk-muted">{line.category}</span> : null}
                      </td>
                      <td className="tabular-nums">{collectGoQuantityLabel(line)}</td>
                      <td>{line.note ?? <span className="text-vtk-muted">-</span>}</td>
                      <td>
                        <CodeState hasCode={line.hasCode} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Group>
    </Stack>
  );
}
