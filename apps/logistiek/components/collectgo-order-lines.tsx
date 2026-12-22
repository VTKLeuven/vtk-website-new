import Link from '@vtk/ui/link';
import { unlinkCollectGoOrderAction } from '@/app/actions/collectengo';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { Meta, MetaLine, Notice, Quiet } from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import type { ReservationCollectGoOrder } from '@/lib/collectgo-link';
import {
  collectGoLinkWarnings,
  collectGoQuantityLabel,
  sameOrderNumber,
  type CollectGoLinkWarning,
} from '@/lib/collectgo-order';
import { formatDateOnly, formatDateTime } from '@/lib/uitleen';

/** Wat het beheer over de aanvraag moet weten om een koppeling te beoordelen (D12). */
export type CollectGoTeamContext = {
  reservationId: string;
  eventId: string | null;
  pickupDate: Date;
};

/**
 * De Collect&Go-bestelling bij een aanvraag (M10): het ordernummer dat de
 * aanvrager meegaf, en de producten zodra de bestelmail binnen is. Een eigen
 * kop, los van Materiaal en Flesserke: dit is geen voorraad van Logistiek.
 *
 * Toont niets zonder ordernummer. Een aanvraag van voor M10 heeft er nooit een
 * gekregen ("niet gevraagd"); daar zetten we geen "geen bestelling" bij.
 */
export function CollectGoOrderLines({
  orderNumber,
  orders,
  locale,
  team,
  as: Heading = 'h3',
}: {
  orderNumber: string | null;
  orders: ReservationCollectGoOrder[];
  locale: 'nl' | 'en';
  /**
   * In het beheer: link naar de bestelling in de Collect&Go-inbox, waar de
   * koppeling vandaan komt, wat erop wijst dat ze niet klopt, en "Ontkoppelen".
   */
  team?: CollectGoTeamContext;
  as?: 'h2' | 'h3';
}) {
  if (!orderNumber && orders.length === 0) return null;
  const en = locale === 'en';

  return (
    <div className="grid gap-3">
      <Heading className="kit-card-title">Collect&amp;Go</Heading>
      {orders.length === 0 ? (
        <Quiet>
          {en ? 'Order number' : 'Ordernummer'}{' '}
          <span className="font-semibold tabular-nums text-vtk-ink">{orderNumber}</span>.{' '}
          {en
            ? 'The confirmation mail has not come in yet; the products appear here as soon as it does.'
            : 'De bevestigingsmail is nog niet binnen; de producten verschijnen hier zodra ze er is.'}
        </Quiet>
      ) : (
        orders.map((order) => (
          <div key={order.id} className="grid gap-2">
            <div className="flex items-center justify-between gap-3">
              <MetaLine>
                <Meta icon="hash" strong label={en ? 'Order' : 'Bestelling'}>
                  {team ? (
                    <Link href={`/beheer/collectengo/${order.id}`} className="underline underline-offset-4">
                      {order.reservationNumber}
                    </Link>
                  ) : (
                    order.reservationNumber
                  )}
                </Meta>
                {order.pickupFrom ? (
                  <Meta icon="clock" label={en ? 'Pickup' : 'Afhalen'}>
                    {en ? 'pickup' : 'afhalen'} {formatDateTime(order.pickupFrom, locale)}
                  </Meta>
                ) : null}
              </MetaLine>
              {team ? <UnlinkButton order={order} orderNumber={orderNumber} team={team} /> : null}
            </div>
            {team ? <LinkOrigin order={order} team={team} /> : null}
            {order.lines.length > 0 ? (
              <ul className="divide-y divide-vtk-navy/10 text-[13.5px]">
                {order.lines.map((line) => (
                  <li key={line.id} className="flex items-baseline justify-between gap-4 py-1.5 text-vtk-ink">
                    <span className="min-w-0">
                      <span className="tabular-nums">{collectGoQuantityLabel(line)}</span>{' '}
                      {line.productName}
                    </span>
                    {line.category ? <span className="shrink-0 text-xs text-vtk-muted">{line.category}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Quiet>{en ? 'No products found in the mail.' : 'Geen producten gevonden in de mail.'}</Quiet>
            )}
          </div>
        ))
      )}
    </div>
  );
}

/**
 * Waar de koppeling vandaan komt, en wat erop wijst dat ze niet klopt (D12):
 * een tikfout of het nummer van een andere post trekt andermans boodschappen
 * op deze aanvraag, en dat zie je aan het evenement of aan de afhaaldag.
 */
function LinkOrigin({ order, team }: { order: ReservationCollectGoOrder; team: CollectGoTeamContext }) {
  const warnings = collectGoLinkWarnings(order, team);
  return (
    <>
      <Quiet>Gekoppeld op het ordernummer dat de aanvrager opgaf.</Quiet>
      {warnings.length > 0 ? (
        <Notice size="small" title="Na te kijken">
          {warnings.map((warning) => (
            <span key={warning.kind}>{warningText(warning, team)}</span>
          ))}
        </Notice>
      ) : null}
    </>
  );
}

function warningText(warning: CollectGoLinkWarning, team: CollectGoTeamContext): string {
  if (warning.kind === 'OTHER_EVENT') {
    return `Hangt aan een ander evenement: ${warning.eventName}`;
  }
  const days = Math.abs(warning.days);
  return `Afhalen bij Collect&Go valt ${days} dagen ${warning.days > 0 ? 'na' : 'voor'} de afhaaldag van deze aanvraag (${formatDateOnly(team.pickupDate)})`;
}

function UnlinkButton({
  order,
  orderNumber,
  team,
}: {
  order: ReservationCollectGoOrder;
  orderNumber: string | null;
  team: CollectGoTeamContext;
}) {
  const number = order.reservationNumber;
  // Wat er precies weggaat: de koppeling, de producten op de materiaallijst, het
  // evenement dat de koppeling meegaf, en het nummer in de aanvraag (zie
  // `unlinkCollectGoOrderAction`).
  const eventGoes = order.event && order.event.id === team.eventId ? order.event.name : null;
  const numberGoes = sameOrderNumber(orderNumber, number);
  return (
    <ConfirmActionButton
      label="Ontkoppelen"
      srLabel={`Ontkoppelen: bestelling ${number}`}
      confirmLabel="Ontkoppelen"
      dialogTitle={`Bestelling ${number} ontkoppelen?`}
      dialogDescription={
        <>
          <p>
            Weg: de koppeling met deze aanvraag, en de producten van bestelling {number} op haar materiaallijst
            {eventGoes ? ` en op die van het evenement ${eventGoes}` : ''}.
            {numberGoes
              ? ` Ook het ordernummer ${number} gaat uit de aanvraag, zodat de bestelling niet opnieuw koppelt bij het volgende opslaan of de volgende mail. De aanvrager ziet dat het nummer weg is en kan het juiste intikken.`
              : ''}
          </p>
          <p className="mt-2">Blijft: de bestelling zelf, met haar producten, in Beheer › Collect&amp;Go.</p>
        </>
      }
      successMessage="Bestelling ontkoppeld."
      destructive
      icon={<LogisticsIcon name="unlink" className="h-4 w-4" />}
      action={unlinkCollectGoOrderAction.bind(null, team.reservationId, order.id)}
    />
  );
}
