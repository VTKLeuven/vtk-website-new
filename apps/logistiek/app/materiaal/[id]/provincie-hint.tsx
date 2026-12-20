'use client';

import { useId, useState, useTransition } from 'react';
import { provincieAvailabilityAction, type ProvincieAvailabilityResult } from '@/app/actions/provincie';
import { LogisticsIcon } from '@/components/logistics-icon';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { provincieCopy, type ProvincieCopy } from './provincie-copy';

export type ProvincieAlternative = { id: string; name: string; itemUrl: string; warehouses: string[] };

function ExternalLink({ href, children, t }: { href: string; children: React.ReactNode; t: ProvincieCopy }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-start gap-1 font-medium text-vtk-ink underline underline-offset-2 hover:no-underline"
    >
      <span>{children}</span>
      <LogisticsIcon name="external" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span className="sr-only"> {t.opensElsewhere}</span>
    </a>
  );
}

/**
 * "Beschikbaar van ... tot ...?": vraagt het live aan de provincie en bewaart
 * niets. Dicht tot iemand erop klikt, zodat een gewone bezoeker van de pagina
 * geen aanvraag naar de provincie veroorzaakt.
 */
function Availability({ item, today, t }: { item: ProvincieAlternative; today: string; t: ProvincieCopy }) {
  const panelId = useId();
  const fromId = useId();
  const toId = useId();
  const errorId = useId();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [result, setResult] = useState<ProvincieAvailabilityResult | null>(null);
  const [pending, startTransition] = useTransition();

  function check() {
    startTransition(async () => {
      const outcome = await unsentGuard.run(() => provincieAvailabilityAction(item.id, from, to));
      if (outcome === UNSENT) return;
      setResult(outcome);
    });
  }

  const error = result && !result.ok ? t.errors[result.code] : null;

  return (
    <div className="mt-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex min-h-6 items-center gap-1 text-sm text-vtk-body underline underline-offset-2 hover:no-underline"
      >
        {t.askToggle}
        <LogisticsIcon name="chevron" className={`h-3.5 w-3.5 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      <div id={panelId} hidden={!open} className="mt-2">
        <form
          className="grid grid-cols-2 gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            check();
          }}
        >
          <label htmlFor={fromId} className="grid gap-1 text-xs font-medium text-vtk-muted">
            {t.from}
            <input
              id={fromId}
              type="date"
              required
              min={today}
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
                if (!to || event.target.value > to) setTo(event.target.value);
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="h-10 rounded-lg border border-vtk-navy/15 bg-vtk-field px-2 text-sm text-vtk-ink"
            />
          </label>
          <label htmlFor={toId} className="grid gap-1 text-xs font-medium text-vtk-muted">
            {t.to}
            <input
              id={toId}
              type="date"
              required
              min={from || today}
              value={to}
              onChange={(event) => setTo(event.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="h-10 rounded-lg border border-vtk-navy/15 bg-vtk-field px-2 text-sm text-vtk-ink"
            />
          </label>
          <button
            type="submit"
            disabled={pending}
            className="col-span-2 inline-flex h-10 items-center justify-center rounded-full border border-vtk-navy/20 px-4 text-sm font-semibold text-vtk-ink transition hover:border-vtk-navy/45 disabled:opacity-60"
          >
            {pending ? t.checking : t.check}
          </button>
        </form>
        <div aria-live="polite" className="mt-2 text-sm">
          {error ? (
            <p id={errorId} className="text-vtk-danger">
              {error}
            </p>
          ) : null}
          {result && result.ok ? (
            <>
              <p className="text-xs font-semibold text-vtk-muted">{t.resultTitle}</p>
              {result.rows.length > 0 ? (
                <dl className="mt-1 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1">
                  {result.rows.map((row) => (
                    <div key={row.warehouse} className="contents">
                      <dt className="text-vtk-muted">{row.warehouse}</dt>
                      <dd className={row.available ? 'font-medium text-vtk-ink' : 'text-vtk-body'}>
                        {row.available ? (row.amount ? t.upTo(row.amount) : t.available) : t.unavailable}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-1 text-vtk-body">{t.noWarehouses}</p>
              )}
              <p className="mt-1.5 text-xs text-vtk-muted">{t.source}</p>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Op de pagina van een item dat het team aan een artikel van de provincie
 * koppelde (M24): de balies die het hebben, met een link naar hun pagina.
 * Geen voorraad tenzij een lid er zelf naar vraagt, en dan live.
 */
export function ProvincieHint({
  alternatives,
  locale,
  today,
}: {
  alternatives: ProvincieAlternative[];
  locale: 'nl' | 'en';
  today: string;
}) {
  const t = provincieCopy[locale];
  if (alternatives.length === 0) return null;

  if (alternatives.length === 1) {
    const [item] = alternatives;
    return (
      <div className="mt-4 border-t border-vtk-navy/10 pt-4 text-sm">
        <ExternalLink href={item.itemUrl} t={t}>
          {item.warehouses.length > 0 ? t.alsoAt(item.warehouses.join(', ')) : t.alsoAtMany}
        </ExternalLink>
        <Availability item={item} today={today} t={t} />
      </div>
    );
  }

  return (
    <div className="mt-4 border-t border-vtk-navy/10 pt-4 text-sm">
      <p className="font-medium text-vtk-ink">{t.alsoAtMany}</p>
      <ul className="mt-2 grid gap-3">
        {alternatives.map((item) => (
          <li key={item.id}>
            <ExternalLink href={item.itemUrl} t={t}>
              {item.name}
            </ExternalLink>
            <span className="block text-xs text-vtk-muted">{item.warehouses.join(', ')}</span>
            <Availability item={item} today={today} t={t} />
          </li>
        ))}
      </ul>
    </div>
  );
}
