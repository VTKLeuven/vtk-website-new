import type { LogistiekLocale } from '@/lib/i18n-shared';

/**
 * Waar een artikel uit het depot van de provincie (D14) staat: aangevraagd,
 * toegekend, niet toegekend of besteld bij de provincie. Het woord staat er
 * altijd bij (WCAG 1.4.1); de kleur komt uit de tokens.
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

const STYLES: Record<DepotLineState, string> = {
  REQUESTED: 'border-vtk-navy/15 bg-vtk-paper-2 text-vtk-ink',
  APPROVED: 'border-vtk-warn-line bg-vtk-warn-soft text-vtk-warn',
  REJECTED: 'border-vtk-danger-line bg-vtk-danger-soft text-vtk-danger',
  ORDERED: 'border-vtk-success-line bg-vtk-success-soft text-vtk-success',
};

export function DepotLineStatus({ state, locale = 'nl' }: { state: DepotLineState; locale?: LogistiekLocale }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STYLES[state]}`}
    >
      {LABELS[locale][state]}
    </span>
  );
}
