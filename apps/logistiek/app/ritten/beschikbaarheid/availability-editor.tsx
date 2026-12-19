'use client';

import type { AvailabilityKind } from '@/lib/availability-day';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import { AvailabilityCopyProvider } from './copy';
import { AvailabilityPaint, type TimeSpan } from './availability-paint';

/**
 * Wanneer kan je rijden (V1).
 *
 * Eén editor voor elke schermbreedte: het intekenraster van uurvakjes
 * (`availability-paint.tsx`). Op een computer stond hier tot december 2026 het
 * tijdrooster van de transportplanning, met balken om te slepen, een menuutje
 * per balk, twee tijdvelden en een lijst van vensters (M14). Logistiek vond het
 * raster van de telefoon het fijnst, en drie manieren om hetzelfde te doen
 * maakten het op een computer net moeilijker.
 */

export type AvailabilityWindow = {
  id: string;
  startAt: string;
  endAt: string;
  kind: AvailabilityKind;
  note: string | null;
};

export function AvailabilityEditor({
  locale,
  ...props
}: Parameters<typeof AvailabilityPaint>[0] & {
  locale: LogistiekLocale;
}) {
  return (
    <AvailabilityCopyProvider locale={locale}>
      <AvailabilityPaint {...props} />
    </AvailabilityCopyProvider>
  );
}

export type { TimeSpan };
