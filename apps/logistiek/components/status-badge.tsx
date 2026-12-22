import type {
  CollectEnGoOrderStatus,
  UitleenReservationStatus,
  UitleenTransportBookingStatus,
} from '@prisma/client';
import { Status, type StatusTone } from '@/components/kit';
import { GROCERY_STATUS_LABELS, reservationStatusLabel, vanStatusLabel } from '@/lib/uitleen';
import type { LogistiekLocale } from '@/lib/i18n-shared';

/**
 * De status van een aanvraag, een rit of een bestelling: een rondje met een
 * teken en het woord (`Status` uit de kit). Een kleur per betekenis en niet per
 * soort: geel wacht op een beslissing, groen is goedgekeurd, donker is onderweg.
 */
const TONES: Record<UitleenReservationStatus | UitleenTransportBookingStatus, StatusTone> = {
  REQUESTED: 'wait',
  APPROVED: 'ok',
  PICKED_UP: 'busy',
  RETURNED: 'done',
  COMPLETED: 'done',
  REJECTED: 'no',
  CANCELLED: 'off',
};

export function ReservationStatusBadge({
  status,
  locale = 'nl',
}: {
  status: UitleenReservationStatus;
  locale?: LogistiekLocale;
}) {
  return <Status tone={TONES[status]}>{reservationStatusLabel(status, locale)}</Status>;
}

export function VanStatusBadge({
  status,
  locale = 'nl',
}: {
  status: UitleenTransportBookingStatus;
  locale?: LogistiekLocale;
}) {
  return <Status tone={TONES[status]}>{vanStatusLabel(status, locale)}</Status>;
}

/** Collect&Go kent maar één status die om werk vraagt; de andere twee zijn afgehandeld. */
const GROCERY_TONES: Record<CollectEnGoOrderStatus, StatusTone> = {
  NEW: 'wait',
  IMPORTED: 'done',
  IGNORED: 'off',
};

export function GroceryStatusBadge({ status }: { status: CollectEnGoOrderStatus }) {
  return <Status tone={GROCERY_TONES[status]}>{GROCERY_STATUS_LABELS[status]}</Status>;
}
