import type { ReactNode } from 'react';
import { LogisticsIcon, type IconName } from '@/components/logistics-icon';
import type { TileDay } from '@/lib/kit-dates';

/**
 * De kleine tekens op een rij: datumtegel, icoontegel, label, status, teller.
 * Zonder `'use client'`, dus bruikbaar in een server- en een clientcomponent.
 */

/** De dag vooraan een rij. `today` is geel, `late` rood, `past` ingetogen. */
export function DateTile({
  day,
  today = false,
  past = false,
  late = false,
}: {
  /** Uit `tileDay` in `lib/kit-dates.ts`. */
  day: TileDay;
  today?: boolean;
  past?: boolean;
  late?: boolean;
}) {
  return (
    <span
      className="kit-date"
      data-today={today && !late ? 'true' : undefined}
      data-past={past ? 'true' : undefined}
      data-late={late ? 'true' : undefined}
    >
      <span className="kit-date-day" aria-hidden>
        {day.top}
      </span>
      <span className="kit-date-number" aria-hidden>
        {day.number}
      </span>
      <span className="sr-only">{day.long}</span>
    </span>
  );
}

/** Een vierkant met een icoon, een getal of een foto, voor een rij zonder dag. */
export function Tile({
  icon,
  tone,
  size,
  children,
}: {
  icon?: IconName;
  tone?: 'yellow' | 'danger' | 'quiet';
  size?: 'small';
  children?: ReactNode;
}) {
  return (
    <span className="kit-tile" data-tone={tone} data-size={size} aria-hidden={icon && !children ? true : undefined}>
      {icon ? <LogisticsIcon name={icon} className={size === 'small' ? 'h-4 w-4' : 'h-[22px] w-[22px]'} /> : null}
      {children}
    </span>
  );
}

export type TagTone = 'yellow' | 'warn' | 'danger' | 'success';

/** Een kort label naast een titel: de post, "Last minute", "Conflict". */
export function Tag({
  tone,
  icon,
  title,
  srPrefix,
  children,
}: {
  tone?: TagTone;
  icon?: IconName;
  title?: string;
  /** Wat een schermlezer ervoor hoort: "voor " bij een post. */
  srPrefix?: string;
  children: ReactNode;
}) {
  return (
    <span className="kit-tag" data-tone={tone} title={title}>
      {icon ? <LogisticsIcon name={inLine(icon)} className="h-3 w-3" strokeWidth={2.2} /> : null}
      <span>
        {srPrefix ? <span className="sr-only">{srPrefix}</span> : null}
        {children}
      </span>
    </span>
  );
}

/** Een aantal in een pil. `yellow` enkel wanneer het om werk vraagt. */
export function Count({ tone, children }: { tone?: 'yellow'; children: ReactNode }) {
  return (
    <span className="kit-count" data-tone={tone}>
      {children}
    </span>
  );
}

/**
 * wait: wacht op iemand. ok: goedgekeurd. busy: loopt, het is weg.
 * done: afgelopen. no: geweigerd. off: geannuleerd of niet van toepassing.
 */
export type StatusTone = 'wait' | 'ok' | 'busy' | 'done' | 'no' | 'off';

const STATUS_ICONS: Record<StatusTone, IconName> = {
  wait: 'clock',
  ok: 'check',
  busy: 'forward',
  done: 'check',
  no: 'close',
  off: 'minus',
};

/** Een rondje met een teken en het woord ernaast. Nooit enkel de kleur. */
export function Status({ tone, icon, children }: { tone: StatusTone; icon?: IconName; children: ReactNode }) {
  return (
    <span className="kit-status" data-tone={tone}>
      <span className="kit-status-mark" aria-hidden>
        <LogisticsIcon name={icon ?? STATUS_ICONS[tone]} className="h-3.5 w-3.5" strokeWidth={2.4} />
      </span>
      <span>{children}</span>
    </span>
  );
}

/** Los in een regel krijgt het uitroepteken zijn driehoek; kaal is het een streepje. */
function inLine(icon: IconName): IconName {
  return icon === 'alert' ? 'warning' : icon;
}

/** Eén stuk van de regel onder een titel. `label` hoort enkel een schermlezer: "Plaats". */
export function Meta({
  icon,
  strong = false,
  tone,
  label,
  title,
  children,
}: {
  icon?: IconName;
  /** Het uur of de periode: wat je als eerste zoekt. */
  strong?: boolean;
  tone?: 'warn' | 'danger';
  label?: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <span className="kit-meta-item" data-strong={strong ? 'true' : undefined} data-tone={tone} title={title}>
      {icon ? <LogisticsIcon name={inLine(icon)} className="h-3.5 w-3.5" /> : null}
      <span>
        {label ? <span className="sr-only">{label}: </span> : null}
        {children}
      </span>
    </span>
  );
}

/** De regel zelf, voor buiten een `Row` (die zet ze al). */
export function MetaLine({ children }: { children: ReactNode }) {
  return <span className="kit-meta">{children}</span>;
}

/** Een klein rond merkteken met een getal: nota's, bijrijders. */
export function Flag({
  icon,
  label,
  tone,
  children,
}: {
  icon: IconName;
  label: string;
  tone?: 'yellow' | 'danger';
  children?: ReactNode;
}) {
  return (
    <span className="kit-flag" data-tone={tone} title={label}>
      <LogisticsIcon name={icon} className="h-3.5 w-3.5" strokeWidth={2.2} />
      {children}
      <span className="sr-only"> {label}</span>
    </span>
  );
}

/** "3/4 klaar" met een balkje; groen zodra alles er is. */
export function Progress({ value, total, label }: { value: number; total: number; label: string }) {
  const part = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <span className="kit-progress" data-done={total > 0 && value >= total ? 'true' : undefined}>
      <span className="kit-progress-track" aria-hidden>
        <span style={{ width: `${part}%` }} />
      </span>
      <span>
        {value}/{total} {label}
      </span>
    </span>
  );
}
