'use client';

import Link from '@vtk/ui/link';
import { saveEventAction } from '@/app/actions/beheer';
import { Field, FieldGrid, Notice, Quiet, fieldClass } from '@/components/kit';
import { SaveForm } from '@/components/ui/save-form';

/**
 * Een evenement aanpassen vanuit de transportplanning (P5).
 *
 * Dezelfde velden en dezelfde actie als de editor op `/beheer/evenementen`: één
 * formulier met twee plekken zou na de eerste wijziging uit elkaar lopen, en de
 * regels (dag en uur apart, het uur mag leeg blijven) zijn hier niet anders.
 *
 * Wat er hier níét bij hoort: het evenement verwijderen. Dat is destructief en
 * hangt aanvragen los; dat doe je op het scherm waar je ziet wat eraan hangt.
 */

const ERRORS = {
  NAME_REQUIRED: 'Geef het evenement een naam.',
  START_INVALID: 'Het startmoment is ongeldig.',
  END_INVALID: 'Het einde is ongeldig.',
  END_BEFORE_START: 'Het einde ligt voor het begin.',
};

export type PlannerEvent = {
  id: string;
  name: string;
  location: string | null;
  /** ISO-strings voor de balk in de kalender. */
  startAt: string;
  endAt: string;
  timeKnown: boolean;
  groupName: string | null;
  requestCount: number;
  tripCount: number;
  /** De velden van het formulier, al gesplitst in dag en uur. */
  form: {
    startDate: string;
    startTime: string;
    endDate: string;
    endTime: string;
    note: string;
  };
};

export function EventEditForm({
  event,
  onSaved,
}: {
  event: PlannerEvent;
  onSaved?: () => void;
}) {
  return (
    <div className="grid gap-4">
      <Quiet>
        {event.requestCount} {event.requestCount === 1 ? 'aanvraag' : 'aanvragen'} en{' '}
        {event.tripCount} {event.tripCount === 1 ? 'rit' : 'ritten'} hangen hieronder.
      </Quiet>
      {event.tripCount === 0 ? <Notice size="small">Nog geen transport aangevraagd.</Notice> : null}

      <SaveForm
        action={saveEventAction}
        submitLabel="Opslaan"
        savingLabel="Opslaan..."
        savedMessage="Evenement bijgewerkt."
        errorMessages={ERRORS}
        onSuccess={onSaved}
        className="grid gap-4"
      >
        <input type="hidden" name="eventId" value={event.id} />

        <Field label="Naam">
          <input type="text" name="name" defaultValue={event.name} className={fieldClass} />
        </Field>

        <Field label="Locatie">
          <input
            type="text"
            name="location"
            defaultValue={event.location ?? ''}
            className={fieldClass}
          />
        </Field>

        {/* Dag en uur apart, en het uur mag leeg blijven (E2): bij het aanmaken
            weet je vaak enkel "die zaterdag", en een verplicht uur levert een
            verzonnen uur op dat later niemand meer durft te wijzigen. */}
        <FieldGrid>
          <Field label="Startdag">
            <input
              type="date"
              name="startDate"
              defaultValue={event.form.startDate}
              className={fieldClass}
            />
          </Field>
          <Field label="Startuur" optional="optioneel">
            <input
              type="time"
              name="startTime"
              defaultValue={event.form.startTime}
              className={fieldClass}
            />
          </Field>
          <Field label="Einddag" optional="optioneel">
            <input
              type="date"
              name="endDate"
              defaultValue={event.form.endDate}
              className={fieldClass}
            />
          </Field>
          <Field label="Einduur" optional="optioneel">
            <input
              type="time"
              name="endTime"
              defaultValue={event.form.endTime}
              className={fieldClass}
            />
          </Field>
        </FieldGrid>

        <Field label="Nota van het team">
          <input
            type="text"
            name="note"
            defaultValue={event.form.note}
            placeholder="Bv. materiaal blijft staan tot maandag"
            className={fieldClass}
          />
        </Field>
      </SaveForm>

      <Quiet>
        Een rit onder dit evenement hangen doe je bij{' '}
        <Link href="/beheer/vervoer" className="underline underline-offset-2">
          Ritten
        </Link>
        .
      </Quiet>
    </div>
  );
}
