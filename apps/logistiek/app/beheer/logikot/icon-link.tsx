import Link from '@vtk/ui/link';
import { LogisticsIcon, type IconName } from '@/components/logistics-icon';

/**
 * Een rij-actie als icoon (CLAUDE.md): `label` is de tooltip, `srLabel` zegt
 * voor een screenreader van welke rij ("Afdrukken: Kerstfeest, Sport"). 40px,
 * ruim boven de 24px van WCAG 2.5.8, want dit wordt ook op een telefoon getikt.
 */
export function IconLink({
  href,
  label,
  srLabel,
  icon,
}: {
  href: string;
  label: string;
  srLabel?: string;
  icon: IconName;
}) {
  return (
    <Link
      href={href}
      title={label}
      aria-label={srLabel ?? label}
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-vtk-navy/15 bg-vtk-surface text-vtk-ink transition hover:border-vtk-navy/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vtk-ink"
    >
      <LogisticsIcon name={icon} className="h-[18px] w-[18px]" />
    </Link>
  );
}
