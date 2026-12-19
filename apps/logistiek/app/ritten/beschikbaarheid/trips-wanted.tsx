'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { saveTripsWantedAction } from '@/app/actions/ritten-per-week';
import { SaveForm } from '@/components/ui/save-form';
import { MAX_TRIPS_PER_WEEK, wantedForWeek } from '@/lib/driver-load';
import { useAvailabilityCopy } from './copy';

/**
 * Hoeveel ritten je wil rijden (M17, M20): je gewone aantal per week, en voor
 * de week die open staat eventueel een ander.
 *
 * Een voorkeur en geen limiet. "Je kan veel deadlines hebben, maar dat is
 * flexibel": de uren zeggen wanneer je kan, dit zegt hoeveel je wil. Het team
 * ziet "2 van 3 deze week" achter je naam, en wie zijn aantal heeft, zakt in
 * "Wie kan er rijden?" onder wie op hetzelfde niveau nog ruimte heeft.
 *
 * **Een pil naast de weeknota, die een paneel openklapt.** Op een telefoon is
 * dit scherm een eigen volledig scherm waarin elke pixel naar het raster gaat;
 * twee getallen die je één keer per semester aanraakt, horen daar niet altijd
 * open te staan. De pil zegt wel altijd waar je staat. Het paneel staat in de
 * pagina en niet in een modale dialoog: die ligt in de bovenste laag en dan
 * viel een rode melding bij het opslaan eronder weg.
 *
 * Opslaan met een knop, anders dan de veeg en de nota ernaast: hier wijzig je
 * twee dingen samen, en de keuze "zoals gewoonlijk" of "deze week anders" is
 * pas af wanneer je beide hebt gezet.
 */
export function TripsWanted({
  week,
  weekLabel,
  perWeek,
  thisWeek,
  done,
}: {
  /** De maandag als `YYYY-MM-DD`. */
  week: string;
  /** "Week 52", voor de keuze "deze week". */
  weekLabel: string;
  /** Je gewone aantal per week, of `null` (niet ingevuld). */
  perWeek: number | null;
  /** Een ander aantal voor deze week, of `null` (zoals gewoonlijk). */
  thisWeek: number | null;
  /** Hoeveel ritten je deze week al hebt. */
  done: number;
}) {
  const t = useAvailabilityCopy();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'usual' | 'custom'>(thisWeek === null ? 'usual' : 'custom');
  const panelId = useId();
  const firstField = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  // Een andere week, of een opslag die terugkomt: de keuze volgt wat er staat.
  useEffect(() => {
    setMode(thisWeek === null ? 'usual' : 'custom');
  }, [thisWeek, week]);

  useEffect(() => {
    if (open) firstField.current?.focus();
  }, [open]);

  function close() {
    setOpen(false);
    opener.current?.focus();
  }

  const wanted = wantedForWeek(perWeek, thisWeek);

  return (
    <>
      <button
        ref={opener}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => (open ? close() : setOpen(true))}
        className="paint-trips-pill"
      >
        {wanted === null ? t.tripsAsk : t.tripsPill(done, wanted)}
      </button>

      {open ? (
        <div
          id={panelId}
          className="paint-trips-panel"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              close();
            }
          }}
        >
          <SaveForm
            action={saveTripsWantedAction}
            submitLabel={t.tripsSave}
            submitSize="sm"
            savingLabel={t.saving}
            savedMessage={t.tripsSaved}
            errorMessages={t.tripsErrors}
            resetOnSuccess={false}
            onSuccess={close}
            className="grid gap-3 sm:grid-cols-2 sm:gap-x-10"
            footer={({ submitButton }) => (
              <div className="flex items-center gap-3 sm:col-span-2">
                {submitButton}
                <button
                  type="button"
                  onClick={close}
                  className="text-sm font-medium text-vtk-muted underline underline-offset-4"
                >
                  {t.cancel}
                </button>
              </div>
            )}
          >
            <input type="hidden" name="week" value={week} />
            <div className="grid content-start gap-2">
              <label className="grid gap-1 text-sm font-medium text-vtk-ink">
                {t.tripsPerWeekLabel}
                <span className="flex items-center gap-2">
                  <input
                    ref={firstField}
                    type="number"
                    name="perWeek"
                    min={0}
                    max={MAX_TRIPS_PER_WEEK}
                    inputMode="numeric"
                    defaultValue={perWeek ?? ''}
                    aria-describedby={`${panelId}-hint`}
                    className="h-9 w-20 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm tabular-nums text-vtk-ink"
                  />
                  <span className="text-sm font-normal text-vtk-muted">{t.tripsPerWeekUnit}</span>
                </span>
              </label>
              <p id={`${panelId}-hint`} className="text-xs leading-5 text-vtk-muted">
                {t.tripsHint}
              </p>
            </div>

            <div className="grid content-start gap-2">
              <fieldset className="grid gap-1.5">
                <legend className="mb-1 text-sm font-medium text-vtk-ink">{weekLabel}</legend>
                <label className="flex items-center gap-2 text-sm text-vtk-body">
                  <input
                    type="radio"
                    name="thisWeekMode"
                    value="usual"
                    checked={mode === 'usual'}
                    onChange={() => setMode('usual')}
                    className="h-4 w-4 accent-[var(--emphasis)]"
                  />
                  {t.tripsUsual}
                </label>
                <label className="flex flex-wrap items-center gap-2 text-sm text-vtk-body">
                  <input
                    type="radio"
                    name="thisWeekMode"
                    value="custom"
                    checked={mode === 'custom'}
                    onChange={() => setMode('custom')}
                    className="h-4 w-4 accent-[var(--emphasis)]"
                  />
                  {t.tripsThisWeek}
                  <input
                    type="number"
                    name="thisWeek"
                    min={0}
                    max={MAX_TRIPS_PER_WEEK}
                    inputMode="numeric"
                    defaultValue={thisWeek ?? ''}
                    aria-label={t.tripsThisWeekField}
                    onFocus={() => setMode('custom')}
                    className="h-8 w-16 rounded-lg border border-vtk-navy/15 bg-vtk-field px-2 text-sm tabular-nums text-vtk-ink"
                  />
                  {t.tripsPerWeekUnitShort}
                </label>
              </fieldset>

              <p className="text-xs text-vtk-muted">{t.tripsDone(done)}</p>
            </div>
          </SaveForm>
        </div>
      ) : null}
    </>
  );
}
