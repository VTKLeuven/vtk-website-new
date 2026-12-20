import Link from '@vtk/ui/link';
import { unlinkCollectGoOrderAction } from '@/app/actions/collectengo';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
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
}: {
  orderNumber: string | null;
  orders: ReservationCollectGoOrder[];
  locale: 'nl' | 'en';
  /**
   * In het beheer: link naar de bestelling in de Collect&Go-inbox, waar de
   * koppeling vandaan komt, wat erop wijst dat ze niet klopt, en "Ontkoppelen".
   */
  team?: CollectGoTeamContext;
}) {
  if (!orderNumber && orders.length === 0) return null;
  const en = locale === 'en';

  return (
    <>
      <h3 className="mt-6 text-sm font-semibold text-vtk-ink">Collect&amp;Go</h3>
      {orders.length === 0 ? (
        <p className="mt-2 text-sm text-vtk-body">
          {en ? 'Order number' : 'Ordernummer'}{' '}
          <span className="font-medium tabular-nums text-vtk-ink">{orderNumber}</span>.{' '}
          <span className="text-vtk-muted">
            {en
              ? 'The confirmation mail has not come in yet; the products appear here as soon as it does.'
              : 'De bevestigingsmail is nog niet binnen; de producten verschijnen hier zodra ze er is.'}
          </span>
        </p>
      ) : (
        orders.map((order) => (
          <div key={order.id} className="mt-2">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm text-vtk-muted">
                {en ? 'Order' : 'Bestelling'}{' '}
                {team ? (
                  <Link
                    href={`/beheer/collectengo/${order.id}`}
                    className="font-medium tabular-nums text-vtk-navy underline underline-offset-4"
                  >
                    {order.reservationNumber}
                  </Link>
                ) : (
                  <span className="font-medium tabular-nums text-vtk-ink">{order.reservationNumber}</span>
                )}
                {order.pickupFrom ? (
                  <>
                    {', '}
                    {en ? 'pickup' : 'afhalen'} {formatDateTime(order.pickupFrom, locale)}
                  </>
                ) : null}
              </p>
              {team ? <UnlinkButton order={order} orderNumber={orderNumber} team={team} /> : null}
            </div>
            {team ? <LinkOrigin order={order} team={team} /> : null}
            {order.lines.length > 0 ? (
              <ul className="mt-1 divide-y divide-vtk-navy/10">
                {order.lines.map((line) => (
                  <li key={line.id} className="flex items-baseline justify-between gap-4 py-2 text-vtk-ink">
                    <span className="min-w-0">
                      <span className="tabular-nums">{collectGoQuantityLabel(line)}</span>{' '}
                      {line.productName}
                    </span>
                    {line.category ? <span className="shrink-0 text-xs text-vtk-muted">{line.category}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-vtk-muted">
                {en ? 'No products found in the mail.' : 'Geen producten gevonden in de mail.'}
              </p>
            )}
          </div>
        ))
      )}
    </>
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
    <dl className="mt-1 grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[7rem_minmax(0,1fr)]">
      <dt className="text-vtk-muted">Koppeling</dt>
      <dd className="text-vtk-body">Gekoppeld op het ordernummer dat de aanvrager opgaf</dd>
      {warnings.length > 0 ? (
        <>
          <dt className="font-medium text-vtk-warn">Na te kijken</dt>
          <dd>
            <ul className="grid gap-0.5 text-vtk-warn">
              {warnings.map((warning) => (
                <li key={warning.kind}>{warningText(warning, team)}</li>
              ))}
            </ul>
          </dd>
        </>
      ) : null}
    </dl>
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
