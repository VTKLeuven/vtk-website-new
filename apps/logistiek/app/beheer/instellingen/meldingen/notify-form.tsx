'use client';

import { NOTIFY_KINDS } from '@/lib/uitleen';
import {
  NOTIFY_EVENTS,
  NOTIFY_EVENT_LABELS,
  NOTIFY_KIND_LABELS,
  NOTIFY_TIMINGS,
  NOTIFY_TIMING_LABELS,
  type NotifyChoices,
} from '@/lib/uitleen-notify';
import type { NotifyKind } from '@/lib/uitleen';
import { saveNotifyPreferencesAction } from '@/app/actions/beheer/meldingen';
import { SaveForm } from '@/components/ui/save-form';

const ERRORS = {
  CHOICE_INVALID: 'Kies voor elke soort en elke gebeurtenis meteen, per uur of nooit.',
  NOT_IN_TEAM: 'Deze persoon staat niet (meer) in het team van Logistiek.',
};

const selectClass =
  'h-10 w-full rounded-lg border border-vtk-navy/15 bg-vtk-field px-2 text-sm text-vtk-ink';

/**
 * De negen keuzes van één teamlid: per soort een rij, per gebeurtenis een
 * keuzelijst. Breed staan de gebeurtenissen één keer als kolomkop; smal krijgt
 * elke keuzelijst haar eigen label, want dan staan ze onder elkaar.
 */
export function NotifyForm({
  userId,
  name,
  choices,
  inList,
  own,
}: {
  userId: string;
  /** Voor de labels van een screenreader, in het raster van het team. */
  name?: string;
  choices: NotifyChoices;
  inList: Record<NotifyKind, boolean>;
  own: Record<NotifyKind, boolean>;
}) {
  const suffix = name ? ` (${name})` : '';
  return (
    <SaveForm
      action={saveNotifyPreferencesAction}
      submitLabel="Opslaan"
      savingLabel="Opslaan..."
      savedMessage={name ? `Meldingen van ${name} opgeslagen.` : 'Je meldingen zijn opgeslagen.'}
      errorMessages={ERRORS}
      // Na het opslaan blijft staan wat je koos; leegmaken zou de keuzelijsten
      // terugzetten op wat er vóór het opslaan stond.
      resetOnSuccess={false}
      className="grid gap-3"
    >
      <input type="hidden" name="userId" value={userId} />
      <div
        aria-hidden="true"
        className="hidden gap-3 text-xs font-medium text-vtk-muted sm:grid sm:grid-cols-[8rem_repeat(3,minmax(0,11rem))]"
      >
        <span />
        {NOTIFY_EVENTS.map((event) => (
          <span key={event}>{NOTIFY_EVENT_LABELS[event]}</span>
        ))}
      </div>
      {NOTIFY_KINDS.map((kind) => (
        <fieldset
          key={kind}
          className="grid gap-2 border-t border-vtk-navy/10 pt-3 sm:grid-cols-[8rem_repeat(3,minmax(0,11rem))] sm:items-center sm:gap-3"
        >
          <legend className="sr-only">
            {NOTIFY_KIND_LABELS[kind]}
            {!own[kind] && inList[kind] ? ', volgt nu de gedeelde lijst' : ''}
          </legend>
          <div aria-hidden="true">
            <span className="text-sm font-semibold text-vtk-ink">{NOTIFY_KIND_LABELS[kind]}</span>
            {!own[kind] && inList[kind] ? (
              <span className="block text-xs text-vtk-muted">volgt nu de gedeelde lijst</span>
            ) : null}
          </div>
          {NOTIFY_EVENTS.map((event) => (
            <label key={event} className="grid gap-1 text-xs font-medium text-vtk-muted sm:block">
              <span className="sm:sr-only">
                {NOTIFY_EVENT_LABELS[event]}
                <span className="sr-only">
                  {' '}
                  ({NOTIFY_KIND_LABELS[kind].toLowerCase()}){suffix}
                </span>
              </span>
              <select name={`${kind}-${event}`} defaultValue={choices[kind][event]} className={selectClass}>
                {NOTIFY_TIMINGS.map((timing) => (
                  <option key={timing} value={timing}>
                    {NOTIFY_TIMING_LABELS[timing]}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </fieldset>
      ))}
    </SaveForm>
  );
}
