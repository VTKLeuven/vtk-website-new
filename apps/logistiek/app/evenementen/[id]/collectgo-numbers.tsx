import { InfoTip } from '@vtk/ui/info-tip';
import { CollectGoNumberForm } from '@/components/collectgo-number-form';
import { Meta, MetaLine, Section } from '@/components/kit';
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
    <Section
      title="Collect&Go"
      note={en ? 'Ordered groceries? Pass on the order number.' : 'Boodschappen besteld? Geef het ordernummer door.'}
      info={
        <InfoTip label={en ? 'Where to find the number' : 'Waar je het nummer vindt'}>
          <p>
            {en
              ? 'The order number is in the Collect&Go confirmation mail. You can still pass it on after pickup.'
              : 'Het ordernummer staat in de bevestigingsmail van Collect&Go. Je kan het ook na het afhalen nog doorgeven.'}
          </p>
          <p>
            {en
              ? 'As soon as that mail is in, the products are with the request and on its equipment list.'
              : 'Zodra die mail binnen is, staan de producten bij de aanvraag en op haar materiaallijst.'}
          </p>
        </InfoTip>
      }
    >
      {single ? (
        <div className="grid gap-3">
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
        <ul className="divide-y divide-vtk-navy/10 border-t border-vtk-navy/10">
          {requests.map((request) => {
            const kind = kindLabel(request, locale);
            const pickup = formatDateWithPart(request.pickupDate, request.pickupPart, locale);
            return (
              <li key={request.id} className="grid gap-3 py-4 last:pb-0">
                <div className="grid gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="kit-title">{kind}</h3>
                    <ReservationStatusBadge status={request.status} locale={locale} />
                  </div>
                  <MetaLine>
                    <Meta icon="reservation" strong label={en ? 'Collect' : 'Afhalen'}>
                      {pickup}
                    </Meta>
                    <Meta icon="person" label={en ? 'Requested by' : 'Aangevraagd door'}>
                      {request.userName}
                    </Meta>
                  </MetaLine>
                </div>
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
    </Section>
  );
}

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
    <MetaLine>
      <Meta icon={request.orders.length > 0 ? 'check' : 'mail'} strong label={en ? 'Order mail' : 'Bestelmail'}>
        {request.orders.length > 0
          ? `${
              en
                ? `In: ${products} ${products === 1 ? 'product' : 'products'}`
                : `Binnen: ${products} ${products === 1 ? 'product' : 'producten'}`
            }${pickupFrom ? `, ${en ? 'collect' : 'afhalen'} ${formatDateTime(pickupFrom, locale)}` : ''}`
          : en
            ? 'Order mail not in yet; the products appear as soon as it is.'
            : 'De bestelmail is nog niet binnen; de producten verschijnen zodra ze er is.'}
      </Meta>
    </MetaLine>
  );
}
