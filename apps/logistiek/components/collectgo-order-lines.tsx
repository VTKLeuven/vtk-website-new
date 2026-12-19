import Link from '@vtk/ui/link';
import type { ReservationCollectGoOrder } from '@/lib/collectgo-link';
import { formatDateTime } from '@/lib/uitleen';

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
  manageLinks = false,
}: {
  orderNumber: string | null;
  orders: ReservationCollectGoOrder[];
  locale: 'nl' | 'en';
  /** In het beheer: link naar de bestelling in de Collect&Go-inbox. */
  manageLinks?: boolean;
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
            <p className="text-sm text-vtk-muted">
              {en ? 'Order' : 'Bestelling'}{' '}
              {manageLinks ? (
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
            {order.lines.length > 0 ? (
              <ul className="mt-1 divide-y divide-vtk-navy/10">
                {order.lines.map((line) => (
                  <li key={line.id} className="flex items-baseline justify-between gap-4 py-2 text-vtk-ink">
                    <span className="min-w-0">
                      <span className="tabular-nums">
                        {line.unit === 'WEIGHT' && line.quantityText ? line.quantityText : `${line.quantity}×`}
                      </span>{' '}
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
