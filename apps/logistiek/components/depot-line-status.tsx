import { Status, type StatusTone } from '@/components/kit';
import type { IconName } from '@/components/logistics-icon';
import type { LogistiekLocale } from '@/lib/i18n-shared';

/**
 * Waar een artikel uit het depot van de provincie (D14) staat: aangevraagd,
 * toegekend, niet toegekend of besteld bij de provincie. Het woord staat er
 * altijd bij (WCAG 1.4.1).
 */
export type DepotLineState = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'ORDERED';

export function depotLineState(line: {
  lineStatus: 'REQUESTED' | 'APPROVED' | 'REJECTED';
  orderedAt: Date | null;
}): DepotLineState {
  if (line.lineStatus === 'REJECTED') return 'REJECTED';
  return line.orderedAt ? 'ORDERED' : line.lineStatus;
}

const LABELS: Record<LogistiekLocale, Record<DepotLineState, string>> = {
  nl: {
    REQUESTED: 'Aangevraagd',
    APPROVED: 'Toegekend, nog te bestellen',
    REJECTED: 'Niet toegekend',
    ORDERED: 'Besteld bij de provincie',
  },
  en: {
    REQUESTED: 'Requested',
    APPROVED: 'Granted, still to order',
    REJECTED: 'Not granted',
    ORDERED: 'Ordered from the province',
  },
};

/** Toegekend is nog geen besteld: daar moet iemand iets voor doen, dus geel. */
const MARKS: Record<DepotLineState, { tone: StatusTone; icon?: IconName }> = {
  REQUESTED: { tone: 'off', icon: 'clock' },
  APPROVED: { tone: 'wait', icon: 'basket' },
  REJECTED: { tone: 'no' },
  ORDERED: { tone: 'ok' },
};

export function DepotLineStatus({ state, locale = 'nl' }: { state: DepotLineState; locale?: LogistiekLocale }) {
  return <Status {...MARKS[state]}>{LABELS[locale][state]}</Status>;
}
