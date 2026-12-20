'use client';

import { useId, useState, useTransition } from 'react';
import { provincieAvailabilityAction, type ProvincieAvailabilityResult } from '@/app/actions/provincie';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { provincieCopy } from './provincie-copy';

/**
 * "Beschikbaar van ... tot ...?" in het tabblad "Bij de provincie": vraagt het
 * live aan de provincie en bewaart niets. Pas wanneer een lid op "Nakijken"
 * drukt; het tabblad openen vraagt de provincie niets.
 */
export function ProvincieAvailability({
  provincieItemId,
  headingId,
  locale,
  today,
}: {
  provincieItemId: string;
  headingId: string;
  locale: 'nl' | 'en';
  today: string;
}) {
  const t = provincieCopy[locale];
  const fromId = useId();
  const toId = useId();
  const errorId = useId();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [result, setResult] = useState<ProvincieAvailabilityResult | null>(null);
  const [pending, startTransition] = useTransition();

  function check() {
    startTransition(async () => {
      const outcome = await unsentGuard.run(() => provincieAvailabilityAction(provincieItemId, from, to));
      if (outcome === UNSENT) return;
      setResult(outcome);
    });
  }

  const error = result && !result.ok ? t.errors[result.code] : null;

  return (
    <div>
      <h3 id={headingId} className="text-base font-semibold tracking-tight text-vtk-ink">
        {t.askTitle}
      </h3>
      <p className="mt-1 text-sm text-vtk-muted">{t.askHint}</p>
      <form
        aria-labelledby={headingId}
        className="mt-3 grid grid-cols-2 gap-2"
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
            className="h-10 min-w-0 rounded-lg border border-vtk-navy/15 bg-vtk-field px-2 text-sm text-vtk-ink"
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
            className="h-10 min-w-0 rounded-lg border border-vtk-navy/15 bg-vtk-field px-2 text-sm text-vtk-ink"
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
      <div aria-live="polite" className="mt-3 text-sm">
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
  );
}
