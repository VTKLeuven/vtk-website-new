import { Tag } from '@/components/kit';

/**
 * "Gewijzigd t.o.v. aanvraag" (F6.11): het team paste de uren, het voertuig of
 * iets anders aan voor of bij het goedkeuren.
 *
 * Voor het team zelf: wie een week plant, wil zien welke ritten niet meer zijn
 * wat de aanvrager vroeg, want die persoon leest het ook in zijn mail. De
 * wijzigingen zelf staan in de tooltip; de aanvrager leest ze uitgeschreven op
 * zijn eigen scherm.
 */
export function ChangedByTeamBadge({ lines }: { lines?: string[] }) {
  if (!lines || lines.length === 0) return null;
  return (
    <Tag tone="yellow" title={lines.join('\n')}>
      Gewijzigd t.o.v. aanvraag
    </Tag>
  );
}
