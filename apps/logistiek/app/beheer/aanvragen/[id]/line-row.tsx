import type { CSSProperties, ReactNode } from 'react';
import { Meta, Panel, Tile } from '@/components/kit';
import { CategoryIcon } from '@/components/category-thumb';
import { LogisticsIcon, type IconName } from '@/components/logistics-icon';

/**
 * Eén artikel op een aanvraag, met de beslissing erbij. Materiaal, het depot van
 * de provincie en flesserke gebruiken dezelfde rij: wat het is, het aantal met
 * de voorraad ernaast, de nota van Logistiek, en de knoppen om te beslissen.
 *
 * Opgebouwd uit de klassen van `Row` uit de kit en niet uit `Row` zelf: de e2e
 * van flesserke zoekt de rij op `.flk-row`, en `Row` neemt geen klasse aan.
 */

/** Vaste kolommen, zodat aantallen en nota's onder elkaar staan. */
const COLUMNS = {
  '--kit-mid-width': '290px',
  '--kit-side-width': 'minmax(200px, 1.1fr)',
} as CSSProperties;

export function LineList({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div style={COLUMNS}>
      <Panel label={label}>{children}</Panel>
    </div>
  );
}

export function LineRow({
  photo,
  drawing,
  categoryName,
  icon = 'material',
  title,
  struck = false,
  tags,
  meta,
  amount,
  note,
  actions,
  below,
  tint,
}: {
  /** De miniatuur uit de catalogus; zonder foto het icoon van de categorie. */
  photo?: string | null;
  /** Een eigen tekening in de plaats van dat icoon (het Theokot). */
  drawing?: ReactNode;
  categoryName?: string | null;
  /** Zonder foto en zonder categorie. */
  icon?: IconName;
  title: ReactNode;
  /** Niet toegekend: de naam staat doorstreept. */
  struck?: boolean;
  tags?: ReactNode;
  meta?: ReactNode;
  /** Het aantal en de voorraad. */
  amount?: ReactNode;
  /** De nota van Logistiek. */
  note?: ReactNode;
  actions?: ReactNode;
  /** Over de volle breedte onder de rij: de balie en de bestelling bij het depot. */
  below?: ReactNode;
  tint?: 'success' | 'danger';
}) {
  return (
    <li
      className={`kit-item flk-row ${
        tint === 'success' ? 'bg-vtk-success-soft' : tint === 'danger' ? 'bg-vtk-danger-soft' : ''
      }`}
      data-tools=""
      data-lead=""
      data-actions={actions ? '' : undefined}
    >
      <div className="kit-row" data-lead="" data-mid="" data-side="">
        <div className="kit-lead">
          <Tile>
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt="" loading="lazy" decoding="async" />
            ) : drawing ? (
              drawing
            ) : categoryName ? (
              <CategoryIcon categoryName={categoryName} />
            ) : (
              <LogisticsIcon name={icon} className="h-5 w-5" />
            )}
          </Tile>
        </div>
        <div className="kit-main">
          <div className="kit-title-line">
            <span className={`kit-title ${struck ? '!text-vtk-muted line-through' : ''}`}>{title}</span>
            {tags}
          </div>
          {meta ? <div className="kit-meta">{meta}</div> : null}
        </div>
        <div className="kit-mid">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">{amount}</div>
        </div>
        <div className="kit-side">{note}</div>
      </div>
      {actions ? <div className="kit-item-actions max-md:self-start max-md:pt-3">{actions}</div> : null}
      {below ? <div className="kit-item-below">{below}</div> : null}
    </li>
  );
}

/** Hoeveel er vrij is voor deze aanvraag, en hoeveel er te weinig is. */
export function LineStock({
  available,
  quantity,
  counts = true,
  period = false,
}: {
  available: number;
  quantity: number;
  /** Een geweigerde lijn neemt niets in, dus daar is niets te weinig. */
  counts?: boolean;
  /** Materiaal is vrij in een periode; flesserke is op of niet. */
  period?: boolean;
}) {
  const free = Math.max(0, available);
  const short = counts && quantity > available;
  return (
    <Meta icon={short ? 'alert' : undefined} tone={short ? 'danger' : undefined}>
      {free} beschikbaar
      {period ? <span className="sr-only"> in deze periode</span> : null}
      {short ? `, ${quantity - free} te weinig` : ''}
    </Meta>
  );
}

/** Het notaveld van Logistiek in een rij, met wat er te bewaren valt erachter. */
export function LineNote({ children, after }: { children: ReactNode; after?: ReactNode }) {
  return (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
      <div className="min-w-0 flex-[1_1_170px]">{children}</div>
      {after}
    </div>
  );
}

const PRESSED = {
  success:
    'aria-pressed:!border-vtk-success aria-pressed:!bg-vtk-success aria-pressed:!text-vtk-surface hover:enabled:!border-vtk-success',
  danger:
    'aria-pressed:!border-vtk-danger aria-pressed:!bg-vtk-danger aria-pressed:!text-vtk-surface hover:enabled:!border-vtk-danger',
} as const;

/**
 * Goedkeuren of weigeren als icoonknop die ingedrukt blijft. `title` zegt wat een
 * klik doet, `ariaLabel` noemt het artikel, `aria-pressed` zegt hoe de lijn staat.
 */
export function DecisionButton({
  icon,
  pressed,
  tone,
  title,
  ariaLabel,
  onClick,
  disabled,
}: {
  icon: IconName;
  pressed?: boolean;
  tone: 'success' | 'danger';
  title: string;
  ariaLabel: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={ariaLabel}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`kit-round ${PRESSED[tone]}`}
    >
      <LogisticsIcon name={icon} className="h-4 w-4" strokeWidth={2.2} />
    </button>
  );
}
