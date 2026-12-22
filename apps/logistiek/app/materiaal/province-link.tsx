import type { ReactNode } from 'react';
import { LogisticsIcon } from '@/components/logistics-icon';

/** Naar het artikel op de site van de provincie, in een nieuw tabblad. */
export function ProvinceLink({ href, note, children }: { href: string; note: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex min-h-6 items-start gap-1.5 justify-self-start">
      <span className="kit-link">{children}</span>
      <LogisticsIcon name="external" className="mt-1 h-3.5 w-3.5 shrink-0 text-vtk-muted" />
      <span className="sr-only"> {note}</span>
    </a>
  );
}
