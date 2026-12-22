import type { ReactNode } from 'react';
import Link from '@vtk/ui/link';
import { LogisticsIcon } from '@/components/logistics-icon';
import { Count } from './marks';

/**
 * Lijsten: een groep met een kop, één paneel eronder, en rijen die een haarlijn
 * delen. Nooit een kaart per rij: twintig randen lezen als twintig dingen.
 *
 * Zonder `'use client'`: een rij die openklapt is een native `<details>`, dus
 * ze werkt ook in een servercomponent en zonder JavaScript.
 */

/** Alles op de pagina onder elkaar, met de vaste ruimte ertussen. */
export function Stack({ children }: { children: ReactNode }) {
  return <div className="kit">{children}</div>;
}

/** De kop boven een paneel: "Deze week 21–27 dec", "Te beslissen 11". */
export function GroupTitle({
  id,
  title,
  note,
  count,
  countTone,
  info,
  action,
  as: Heading = 'h2',
}: {
  id?: string;
  title: ReactNode;
  /** Grijs ernaast: de datums van de week. */
  note?: ReactNode;
  count?: number;
  countTone?: 'yellow';
  /** Een `InfoTip` naast de titel: ze heeft zelf alinea's en hoort dus niet in de kop. */
  info?: ReactNode;
  /** Een link of knop rechts op dezelfde regel. */
  action?: ReactNode;
  as?: 'h2' | 'h3';
}) {
  return (
    <div className="kit-group-head">
      <div className="kit-group-text">
        <Heading id={id} className="kit-group-title">
          {title}
          {count === undefined ? null : <Count tone={countTone}>{count}</Count>}
          {note ? <span className="kit-group-note">{note}</span> : null}
        </Heading>
        {info}
      </div>
      {action}
    </div>
  );
}

export function Group({
  id,
  labelledBy,
  children,
}: {
  id?: string;
  labelledBy?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="kit-group" aria-labelledby={labelledBy}>
      {children}
    </section>
  );
}

/** Het paneel zelf. Zet er `Row`, `FoldRow` of een eigen `<li>` in. */
export function Panel({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <ul className="kit-panel" aria-label={label}>
      {children}
    </ul>
  );
}

type RowParts = {
  /** Vooraan: `DateTile`, `Tile` of `Avatar`. Overal in de lijst, of nergens. */
  lead?: ReactNode;
  title: ReactNode;
  /** `Tag`s naast de titel. */
  tags?: ReactNode;
  /** `Meta`s onder de titel; de regel eromheen staat er al. */
  meta?: ReactNode;
  /** De tweede kolom: de route, wat er gevraagd is. `null` houdt de kolom leeg open. */
  middle?: ReactNode;
  /** De laatste kolom: een status of een persoon. `null` houdt de kolom leeg open. */
  side?: ReactNode;
  /** Wat voorbij of leeg is. */
  dim?: boolean;
};

function RowBody({ lead, title, tags, meta, middle, side }: RowParts) {
  return (
    <>
      {lead ? <span className="kit-lead">{lead}</span> : null}
      <span className="kit-main">
        <span className="kit-title-line">
          <span className="kit-title">{title}</span>
          {tags}
        </span>
        {meta ? <span className="kit-meta">{meta}</span> : null}
      </span>
      {middle === undefined ? null : <span className="kit-mid">{middle}</span>}
      {side === undefined ? null : <span className="kit-side">{side}</span>}
    </>
  );
}

function rowData({ lead, middle, side, dim }: RowParts, end: boolean) {
  return {
    'data-lead': lead ? '' : undefined,
    'data-mid': middle === undefined ? undefined : '',
    'data-side': side === undefined ? undefined : '',
    'data-end': end ? '' : undefined,
    'data-dim': dim ? 'true' : undefined,
  };
}

export function Chevron({ direction = 'down' }: { direction?: 'down' | 'right' }) {
  return (
    <span className="kit-chevron" data-direction={direction === 'right' ? 'right' : undefined} aria-hidden>
      <LogisticsIcon name="chevron" className="h-5 w-5" />
    </span>
  );
}

/**
 * Eén regel. Met `href` is de hele rij de link; `select` (een vakje) en
 * `actions` (icoonknoppen) staan ernaast en niet erin, want een knop in een link
 * is ongeldig. `below` loopt onder de rij over de volle breedte.
 */
export function Row({
  id,
  href,
  select,
  actions,
  below,
  open = false,
  ...parts
}: RowParts & {
  id?: string;
  href?: string;
  select?: ReactNode;
  actions?: ReactNode;
  below?: ReactNode;
  /** Het deel in `below` staat open (een formulier): de rij krijgt dezelfde tint als een `FoldRow`. */
  open?: boolean;
}) {
  const tools = Boolean(select || actions || below);
  const data = rowData(parts, Boolean(href));
  const row = href ? (
    <Link href={href} className="kit-row" {...data}>
      <RowBody {...parts} />
      <Chevron direction="right" />
    </Link>
  ) : (
    <div className="kit-row" {...data}>
      <RowBody {...parts} />
    </div>
  );
  return (
    <li
      id={id}
      className="kit-item"
      data-tools={tools ? '' : undefined}
      data-select={select ? '' : undefined}
      data-actions={actions ? '' : undefined}
      data-lead={parts.lead ? '' : undefined}
      data-open={open ? 'true' : undefined}
    >
      {select ? <span className="kit-item-select">{select}</span> : null}
      {row}
      {actions ? <span className="kit-item-actions">{actions}</span> : null}
      {below ? <div className="kit-item-below">{below}</div> : null}
    </li>
  );
}

/**
 * Een regel die openklapt: de rij zegt genoeg om te kiezen, de rest staat een
 * klik verder. Zet er een `DetailGrid` met `Block`s in, of een formulier.
 */
export function FoldRow({
  id,
  open = false,
  children,
  ...parts
}: RowParts & { id?: string; open?: boolean; children: ReactNode }) {
  return (
    <li id={id}>
      <details className="kit-item" open={open}>
        <summary className="kit-row" {...rowData(parts, true)}>
          <RowBody {...parts} />
          <Chevron />
        </summary>
        <div className="kit-detail">{children}</div>
      </details>
    </li>
  );
}

/** Een groep die dicht staat: het archief, wat afgelopen is. */
export function FoldGroup({
  title,
  count,
  note,
  open = false,
  children,
}: {
  title: ReactNode;
  count?: number;
  note?: ReactNode;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="kit-fold" open={open}>
      <summary className="kit-fold-toggle">
        <span>{title}</span>
        {count === undefined ? null : <Count>{count}</Count>}
        {note ? <span className="kit-group-note">{note}</span> : null}
        <Chevron />
      </summary>
      <div className="kit-fold-body">{children}</div>
    </details>
  );
}

/** Kolommen in het opengeklapte deel: "Route", "Mensen", "Nota's". */
export function DetailGrid({ children }: { children: ReactNode }) {
  return <div className="kit-detail-grid">{children}</div>;
}

export function Block({
  title,
  as: Heading = 'h3',
  children,
}: {
  title?: ReactNode;
  as?: 'h3' | 'h4';
  children: ReactNode;
}) {
  return (
    <section className="kit-block">
      {title ? <Heading className="kit-block-title">{title}</Heading> : null}
      {children}
    </section>
  );
}
