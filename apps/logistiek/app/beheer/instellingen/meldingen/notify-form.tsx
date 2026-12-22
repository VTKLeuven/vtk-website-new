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
import { fieldClass } from '@/components/kit';
import { SaveForm } from '@/components/ui/save-form';

const ERRORS = {
  CHOICE_INVALID: 'Kies voor elke soort en elke gebeurtenis meteen, per uur of nooit.',
  NOT_IN_TEAM: 'Deze persoon staat niet (meer) in het team van Logistiek.',
};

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
      className="@container grid content-start gap-3"
    >
      <input type="hidden" name="userId" value={userId} />
      <div
        aria-hidden="true"
        className="hidden gap-3 text-[13px] text-vtk-muted @lg:grid @lg:grid-cols-[8rem_repeat(3,minmax(0,1fr))]"
      >
        <span />
        {NOTIFY_EVENTS.map((event) => (
          <span key={event}>{NOTIFY_EVENT_LABELS[event]}</span>
        ))}
      </div>
      {NOTIFY_KINDS.map((kind) => (
        <fieldset
          key={kind}
          className="grid gap-2.5 border-t border-vtk-navy/10 pt-3 first-of-type:border-t-0 first-of-type:pt-0 last-of-type:mb-2 @lg:first-of-type:border-t @lg:first-of-type:pt-3 @lg:grid-cols-[8rem_repeat(3,minmax(0,1fr))] @lg:items-center @lg:gap-3"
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
            <label key={event} className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-2 text-[13px] text-vtk-muted @lg:block">
              <span className="@lg:sr-only">
                {NOTIFY_EVENT_LABELS[event]}
                <span className="sr-only">
                  {' '}
                  ({NOTIFY_KIND_LABELS[kind].toLowerCase()}){suffix}
                </span>
              </span>
              <select name={`${kind}-${event}`} defaultValue={choices[kind][event]} data-size="small" className={fieldClass}>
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
