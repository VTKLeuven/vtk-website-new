import type { ReactNode } from 'react';
import Link from '@vtk/ui/link';

/**
 * Een rij-actie als icoon (CLAUDE.md): `label` is de tooltip, `srLabel` zegt
 * voor een screenreader van welke rij ("Afdrukken: Kerstfeest, Sport"). 40px,
 * ruim boven de 24px van WCAG 2.5.8, want dit wordt ook op een telefoon getikt.
 * Het icoon is het kind, zoals bij `IconLink` in `apps/web`.
 */
export function IconLink({
  href,
  label,
  srLabel,
  children,
}: {
  href: string;
  label: string;
  srLabel?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      title={label}
      aria-label={srLabel ?? label}
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-vtk-navy/15 bg-vtk-surface text-vtk-ink transition hover:border-vtk-navy/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vtk-ink"
    >
      {children}
    </Link>
  );
}
