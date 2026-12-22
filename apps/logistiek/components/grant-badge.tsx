import { Tag, type TagTone } from '@/components/kit';
import { GRANT_LABELS, lineGrant, lineGrantText, type GrantLine, type LineGrant } from '@/lib/line-grant';
import type { LogistiekLocale } from '@/lib/i18n-shared';

/**
 * Volledig, deels of niet toegekend (M5). Kleur alleen zegt niets (WCAG 1.4.1):
 * het woord staat er altijd in, de kleur komt uit de tokens zodat ze in de
 * donkere modus meedraait.
 */
const TONES: Record<Exclude<LineGrant, 'open'>, TagTone> = {
  full: 'success',
  partial: 'warn',
  none: 'danger',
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
  return <Tag tone={TONES[grant]}>{GRANT_LABELS[locale][grant]}</Tag>;
}

/**
 * Eén lijn: "deels: 8 van 12". Een open lijn zonder aangepast aantal toont
 * niets; een open lijn die het team al aanpaste, toont "8 van 12 gevraagd".
 */
export function LineGrantBadge({ line, locale = 'nl' }: { line: GrantLine; locale?: LogistiekLocale }) {
  const text = lineGrantText(line, locale);
  if (!text) return null;
  const grant = lineGrant(line);
  return <Tag tone={grant === 'open' ? undefined : TONES[grant]}>{text}</Tag>;
}
