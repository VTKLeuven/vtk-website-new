import type { ReactNode } from 'react';
import Link from '@vtk/ui/link';

const SIZES = {
  // 40px, ruim boven de 24px van WCAG 2.5.8, want dit wordt ook op een telefoon getikt.
  md: 'h-10 w-10 border-vtk-navy/15 bg-vtk-surface hover:border-vtk-navy/40',
  // Even groot als een icoonknop van `ConfirmActionButton` (32px), voor naast elkaar in een tabelrij.
  sm: 'h-8 w-8 border-vtk-muted/80 hover:border-vtk-ink hover:bg-vtk-blue-soft/70',
} as const;

/**
 * Een rij-actie als icoon (CLAUDE.md): `label` is de tooltip, `srLabel` zegt
 * voor een screenreader van welke rij ("Afdrukken: Kerstfeest, Sport"). Het
 * icoon is het kind, zoals bij `IconLink` in `apps/web`.
 */
export function IconLink({
  href,
  label,
  srLabel,
  size = 'md',
  children,
}: {
  href: string;
  label: string;
  srLabel?: string;
  size?: keyof typeof SIZES;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      title={label}
      aria-label={srLabel ?? label}
      className={`inline-flex shrink-0 items-center justify-center rounded-full border text-vtk-ink transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vtk-ink ${SIZES[size]}`}
    >
      {children}
    </Link>
  );
}
