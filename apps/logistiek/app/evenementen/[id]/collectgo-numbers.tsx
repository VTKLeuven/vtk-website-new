import { CollectGoNumberForm } from '@/components/collectgo-number-form';
import { LogisticsIcon } from '@/components/logistics-icon';
import { ReservationStatusBadge } from '@/components/status-badge';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import type { EventCollectGoRequest } from '@/lib/member-collectgo-server';
import { formatDateTime, formatDateWithPart } from '@/lib/uitleen';

/**
 * Het Collect&Go-ordernummer op "Mijn evenementen" (M29): per aanvraag van dit
 * evenement die nog een nummer kan krijgen (alles behalve geannuleerd en
 * afgewezen), ook na het afhalen.
 *
 * Met één aanvraag staat het veld op het niveau van het evenement, zonder dat
 * je eerst een aanvraag moet kiezen. Met meer staat elke aanvraag op een eigen
 * rij, met wie ze aanvroeg en wanneer ze afgehaald wordt, zodat je ziet bij
 * welke de boodschappen horen.
 */
export function EventCollectGoNumbers({
  requests,
  locale,
}: {
  requests: EventCollectGoRequest[];
  locale: LogistiekLocale;
}) {
  if (requests.length === 0) return null;
  const en = locale === 'en';
  const single = requests.length === 1 ? requests[0] : null;

  return (
    <section
      aria-labelledby="collectgo-heading"
      className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6"
    >
      <h2 id="collectgo-heading" className="text-lg font-semibold tracking-tight text-vtk-ink">
        Collect&amp;Go
      </h2>
      <p className="mt-1 max-w-3xl text-sm leading-6 text-vtk-muted">
        {single
          ? en
            ? 'Ordered groceries for this event? Pass on the order number from the Collect&Go confirmation mail, also after pickup. As soon as that mail is in, the products are with the request and on its equipment list.'
            : 'Boodschappen besteld voor dit evenement? Geef het ordernummer uit de bevestigingsmail van Collect&Go door, ook na het afhalen. Zodra die mail binnen is, staan de producten bij de aanvraag en op haar materiaallijst.'
          : en
            ? 'Ordered groceries for this event? Pass on the order number from the Collect&Go confirmation mail with the request they belong to, also after pickup. As soon as that mail is in, the products are with that request and on its equipment list.'
            : 'Boodschappen besteld voor dit evenement? Geef het ordernummer uit de bevestigingsmail van Collect&Go door bij de aanvraag waar ze bij horen, ook na het afhalen. Zodra die mail binnen is, staan de producten bij die aanvraag en op haar materiaallijst.'}
      </p>

      {single ? (
        <div className="mt-4">
          <NumberFacts request={single} locale={locale} />
          <CollectGoNumberForm
            reservationId={single.id}
            current={single.collectGoOrderNumber}
            linked={single.orders.length > 0}
            locale={locale}
            showHint={false}
          />
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-vtk-navy/10 border-t border-vtk-navy/10">
          {requests.map((request) => {
            const kind = kindLabel(request, locale);
            const pickup = formatDateWithPart(request.pickupDate, request.pickupPart, locale);
            return (
              <li key={request.id} className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-vtk-ink">{kind}</h3>
                  <ReservationStatusBadge status={request.status} locale={locale} />
                </div>
                <dl className={`mt-2 ${FACT_GRID}`}>
                  <dt className="text-vtk-muted">{en ? 'Requested by' : 'Aangevraagd door'}</dt>
                  <dd className="text-vtk-ink">{request.userName}</dd>
                  <dt className="text-vtk-muted">{en ? 'Collect' : 'Afhalen'}</dt>
                  <dd className="text-vtk-ink">{pickup}</dd>
                </dl>
                <NumberFacts request={request} locale={locale} />
                <CollectGoNumberForm
                  reservationId={request.id}
                  current={request.collectGoOrderNumber}
                  linked={request.orders.length > 0}
                  locale={locale}
                  showHint={false}
                  context={`${kind.toLowerCase()} ${en ? 'of' : 'van'} ${request.userName}, ${en ? 'collect' : 'afhalen'} ${pickup}`}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Een vaste labelkolom, zodat label en waarde ook smal naast elkaar blijven staan. */
const FACT_GRID = 'grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm';

function kindLabel(request: EventCollectGoRequest, locale: LogistiekLocale): string {
  const en = locale === 'en';
  if (request.hasMaterial && request.hasFlesserke) return en ? 'Equipment and flesserke' : 'Materiaal en flesserke';
  if (request.hasFlesserke) return 'Flesserke';
  return en ? 'Equipment' : 'Materiaal';
}

/**
 * Of de bestelmail met het bewaarde nummer al binnen en gekoppeld is. Het
 * nummer zelf staat in het veld eronder; zonder nummer valt er niets te melden.
 */
function NumberFacts({ request, locale }: { request: EventCollectGoRequest; locale: LogistiekLocale }) {
  const en = locale === 'en';
  if (!request.collectGoOrderNumber) return null;
  const products = request.orders.reduce((sum, order) => sum + order.productCount, 0);
  const pickupFrom = request.orders.find((order) => order.pickupFrom)?.pickupFrom ?? null;

  return (
    <dl className={`mt-1 ${FACT_GRID}`}>
      <dt className="text-vtk-muted">{en ? 'Order mail' : 'Bestelmail'}</dt>
      <dd className="text-vtk-ink">
        {request.orders.length > 0 ? (
          <span className="flex items-start gap-1.5">
            <LogisticsIcon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-vtk-ink" />
            <span className="min-w-0">
              {en
                ? `In: ${products} ${products === 1 ? 'product' : 'products'}`
                : `Binnen: ${products} ${products === 1 ? 'product' : 'producten'}`}
              {pickupFrom ? `, ${en ? 'collect' : 'afhalen'} ${formatDateTime(pickupFrom, locale)}` : ''}
            </span>
          </span>
        ) : (
          <span className="text-vtk-muted">
            {en
              ? 'Not in yet; the products appear as soon as it is.'
              : 'Nog niet binnen; de producten verschijnen zodra ze er is.'}
          </span>
        )}
      </dd>
    </dl>
  );
}
