import type { ComponentProps, ReactNode } from 'react';
import Link from '@vtk/ui/link';
import { LogisticsIcon, type IconName } from '@/components/logistics-icon';
import { Count } from './marks';

/**
 * De balk boven een lijst: links welke rijen je ziet, rechts zoeken.
 *
 * `SegLinks` voor een lijst die de server rendert (de keuze staat in de URL),
 * `SegButtons` voor een lijst die de browser al volledig heeft.
 */

export function Toolbar({ children }: { children: ReactNode }) {
  return (
    <div className="kit-toolbar">
      <div className="kit-bar">{children}</div>
    </div>
  );
}

/** Een paar bedieningen die bij elkaar blijven staan, links of rechts in de balk. */
export function ToolbarGroup({ children }: { children: ReactNode }) {
  return <div className="kit-bar-group">{children}</div>;
}

type SegItem<K extends string> = { key: K; label: ReactNode; count?: number; icon?: IconName };

function SegBody({ item }: { item: SegItem<string> }) {
  return (
    <>
      {item.icon ? <LogisticsIcon name={item.icon} className="h-4 w-4 shrink-0" /> : null}
      {item.label}
      {item.count === undefined ? null : <Count>{item.count}</Count>}
    </>
  );
}

export function SegLinks<K extends string>({
  label,
  items,
  active,
  size,
}: {
  /** Waarover de keuze gaat, voor een schermlezer: "Welke aanvragen". */
  label: string;
  items: ReadonlyArray<SegItem<K> & { href: string }>;
  active: K | null;
  size?: 'small';
}) {
  return (
    <nav className="kit-seg" data-size={size} aria-label={label}>
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          className="kit-seg-button"
          aria-current={item.key === active ? 'true' : undefined}
        >
          <SegBody item={item} />
        </Link>
      ))}
    </nav>
  );
}

export function SegButtons<K extends string>({
  label,
  items,
  active,
  onChange,
  size,
}: {
  label: string;
  items: ReadonlyArray<SegItem<K>>;
  active: K | null;
  onChange: (key: K) => void;
  size?: 'small';
}) {
  return (
    <div className="kit-seg" data-size={size} role="group" aria-label={label}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          className="kit-seg-button"
          aria-pressed={item.key === active}
          onClick={() => onChange(item.key)}
        >
          <SegBody item={item} />
        </button>
      ))}
    </div>
  );
}

/** Zoeken als pil. `label` is voor een schermlezer; de placeholder zegt waarop. */
export function SearchField({
  label,
  wide = false,
  ...input
}: { label: string; wide?: boolean } & Omit<ComponentProps<'input'>, 'type' | 'className'>) {
  return (
    <label className="kit-search" data-wide={wide ? 'true' : undefined}>
      <LogisticsIcon name="search" className="h-4 w-4 shrink-0" />
      <span className="sr-only">{label}</span>
      <input type="search" {...input} />
    </label>
  );
}

/** Een keuzelijst in dezelfde balk; `label` hoort enkel een schermlezer. */
export function SelectPill({
  label,
  children,
  ...select
}: { label: string } & Omit<ComponentProps<'select'>, 'className'>) {
  return (
    <select aria-label={label} className="kit-select" {...select}>
      {children}
    </select>
  );
}

/** Een week of maand terug of verder, met in het midden de weg naar vandaag. */
export function PeriodNav({
  label,
  previous,
  current,
  next,
}: {
  /** Waarover het gaat: "Week kiezen". */
  label: string;
  previous: { href: string; label: string };
  /** `active` wanneer je er al staat. */
  current: { href: string; label: string; active: boolean };
  next: { href: string; label: string };
}) {
  return (
    <nav className="kit-period" aria-label={label}>
      <Link href={previous.href} className="kit-period-step" title={previous.label} aria-label={previous.label}>
        <LogisticsIcon name="back" className="h-4 w-4" strokeWidth={2} />
      </Link>
      <Link href={current.href} className="kit-period-now" aria-current={current.active ? 'true' : undefined}>
        {current.label}
      </Link>
      <Link href={next.href} className="kit-period-step" title={next.label} aria-label={next.label}>
        <LogisticsIcon name="forward" className="h-4 w-4" strokeWidth={2} />
      </Link>
    </nav>
  );
}

/**
 * Een vakje als pil, voor een filter waarvan er meer tegelijk aan mogen staan:
 * soorten en voertuigen in de kalender. Aan is een vinkje met een inktrand. Mag er
 * maar één aan, dan is het `SegButtons`.
 */
export function ToggleChip({
  icon,
  children,
  ...input
}: { icon?: IconName; children: ReactNode } & Omit<ComponentProps<'input'>, 'type' | 'className'>) {
  return (
    <label className="kit-chip" data-on={input.checked ? 'true' : undefined} data-disabled={input.disabled ? '' : undefined}>
      <input type="checkbox" {...input} className="sr-only" />
      <ChipFace icon={icon} on={Boolean(input.checked)}>
        {children}
      </ChipFace>
    </label>
  );
}

/** Dezelfde pillen als links, wanneer de keuze in de URL staat. */
export function ChipLinks({
  options,
}: {
  options: ReadonlyArray<{ id: string; name: string; href: string; active: boolean; icon?: IconName }>;
}) {
  return (
    <ul className="kit-chips">
      {options.map((option) => (
        <li key={option.id}>
          <Link
            href={option.href}
            className="kit-chip"
            data-on={option.active ? 'true' : undefined}
            aria-current={option.active ? 'true' : undefined}
          >
            <ChipFace icon={option.icon} on={option.active}>
              {option.name}
            </ChipFace>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ChipFace({ icon, on, children }: { icon?: IconName; on: boolean; children: ReactNode }) {
  return (
    <>
      {on ? <LogisticsIcon name="check" className="h-3.5 w-3.5" strokeWidth={2.4} /> : null}
      {icon ? <LogisticsIcon name={icon} className="h-4 w-4" /> : null}
      {children}
    </>
  );
}
