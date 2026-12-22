import type { ReactNode } from 'react';
import Link from '@vtk/ui/link';
import { LogisticsIcon } from '@/components/logistics-icon';

/** Terug naar de lijst. In het beheer boven de titel, bij een lid in de donkere kop. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="kit-back">
      <LogisticsIcon name="back" className="h-4 w-4" strokeWidth={2} />
      {children}
    </Link>
  );
}

/**
 * De kop van een beheerscherm: overal dezelfde, en op elk scherm één.
 *
 * Eén korte regel eronder mag (`note`): een stand ("11 te beslissen"), geen
 * handleiding. Uitleg die langer is, gaat achter een `InfoTip` in `info`.
 */
export function AdminHead({
  id,
  title,
  note,
  info,
  back,
  tags,
  actions,
}: {
  id?: string;
  title: ReactNode;
  note?: ReactNode;
  /** Een `InfoTip` naast de titel. */
  info?: ReactNode;
  /** Een `BackLink`, of meer dan één. */
  back?: ReactNode;
  /** Een `Status` of `Tag` naast de titel. */
  tags?: ReactNode;
  /** Rechts: hoogstens één volle knop, de rest `light` of een icoon. */
  actions?: ReactNode;
}) {
  return (
    <header className="kit-head">
      <div className="kit-head-text">
        {back}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 id={id} className="kit-head-title">
            {title}
          </h2>
          {info}
          {tags}
        </div>
        {note ? <p className="kit-head-note">{note}</p> : null}
      </div>
      {actions ? <div className="kit-head-actions">{actions}</div> : null}
    </header>
  );
}

/**
 * Een kaart met een kop, voor een formulier of de feiten van één ding. Niet voor
 * een lijst (dat is een `Panel`) en nooit in een andere kaart.
 */
export function Section({
  id,
  title,
  note,
  info,
  action,
  as: Heading = 'h2',
  children,
}: {
  id?: string;
  title?: ReactNode;
  note?: ReactNode;
  info?: ReactNode;
  action?: ReactNode;
  as?: 'h2' | 'h3';
  children: ReactNode;
}) {
  return (
    <section className="kit-card" id={id}>
      {title ? (
        <div className="kit-card-head">
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <Heading className="kit-card-title">{title}</Heading>
              {info}
            </div>
            {note ? <p className="kit-card-note">{note}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}
