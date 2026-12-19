import { GRANT_LABELS, lineGrant, lineGrantText, type GrantLine, type LineGrant } from '@/lib/line-grant';
import type { LogistiekLocale } from '@/lib/i18n-shared';

/**
 * Volledig, deels of niet toegekend (M5). Kleur alleen zegt niets (WCAG 1.4.1):
 * het woord staat er altijd in, de kleur komt uit de tokens zodat ze in de
 * donkere modus meedraait.
 */
const STYLES: Record<Exclude<LineGrant, 'open'>, string> = {
  full: 'border-vtk-success-line bg-vtk-success-soft text-vtk-success',
  partial: 'border-vtk-warn-line bg-vtk-warn-soft text-vtk-warn',
  none: 'border-vtk-danger-line bg-vtk-danger-soft text-vtk-danger',
};

/** De aanvraag als geheel; `grant` uit `reservationGrant`. */
export function GrantBadge({
  grant,
  locale = 'nl',
}: {
  grant: Exclude<LineGrant, 'open'> | null;
  locale?: LogistiekLocale;
}) {
  if (!grant) return null;
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${STYLES[grant]}`}>
      {GRANT_LABELS[locale][grant]}
    </span>
  );
}

/**
 * Eén lijn: "deels: 8 van 12". Een open lijn zonder aangepast aantal toont
 * niets; een open lijn die het team al aanpaste, toont "8 van 12 gevraagd".
 */
export function LineGrantBadge({ line, locale = 'nl' }: { line: GrantLine; locale?: LogistiekLocale }) {
  const text = lineGrantText(line, locale);
  if (!text) return null;
  const grant = lineGrant(line);
  const style = grant === 'open' ? 'border-vtk-navy/15 bg-vtk-paper-2 text-vtk-ink' : STYLES[grant];
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${style}`}
    >
      {text}
    </span>
  );
}
