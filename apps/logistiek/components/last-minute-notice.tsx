'use client';

import { Notice } from '@/components/kit';
import { isLastMinute } from '@/lib/uitleen';

/**
 * Waarschuwing bij een afhaaldag die te dicht bij vandaag ligt. Het team zag de
 * badge "last minute" pas in de aanvragenlijst, dus na het indienen; de
 * aanvrager wist tot dan niet dat zijn aanvraag laat was. Dezelfde termijn en
 * dezelfde berekening als die badge (`isLastMinute`), zodat het lid geen
 * geruststelling krijgt die de beheerkant meteen tegenspreekt.
 *
 * `pickupDate` is de waarde van een date-input ("YYYY-MM-DD").
 */
export function LastMinuteNotice({
  pickupDate,
  days,
  locale,
}: {
  pickupDate: string;
  days: number;
  locale: 'nl' | 'en';
}) {
  if (!pickupDate || days <= 0) return null;
  const pickup = new Date(`${pickupDate}T00:00:00.000Z`);
  if (Number.isNaN(pickup.getTime())) return null;
  if (!isLastMinute(pickup, new Date(), days)) return null;

  const en = locale === 'en';
  return (
    <Notice
      size="small"
      icon="clock"
      title={
        en
          ? `Last minute: you are collecting within ${days} days`
          : `Last minute: je haalt binnen de ${days} dagen af`
      }
    >
      {en
        ? 'Logistics handles your request as a priority case and may refuse it if the equipment is already promised.'
        : 'Logistiek behandelt je aanvraag als voorrangsgeval en mag ze weigeren wanneer het materiaal al beloofd is.'}
    </Notice>
  );
}
