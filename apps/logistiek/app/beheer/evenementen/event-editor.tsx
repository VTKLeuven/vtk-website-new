'use client';

import { useState } from 'react';
import { InfoTip } from '@vtk/ui/info-tip';
import { deleteEventAction, saveEventAction } from '@/app/actions/beheer';
import { ActionButton, AdminHead, Field, FieldGrid, FormActions, Section, fieldClass } from '@/components/kit';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { LogisticsIcon } from '@/components/logistics-icon';
import { SaveForm } from '@/components/ui/save-form';

/** Een evenement aanmaken (in de kop) of aanpassen (in zijn rij), met hetzelfde formulier. */
const ERRORS = {
  NAME_REQUIRED: 'Geef het evenement een naam.',
  START_INVALID: 'Het startmoment is ongeldig.',
  END_INVALID: 'Het einde is ongeldig.',
  END_BEFORE_START: 'Het einde ligt voor het begin.',
};

type EventValues = {
  id: string;
  name: string;
  location: string;
  /** Dag en uur staan apart: het uur is optioneel (E2). */
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  note: string;
};

/** De kop van het scherm; "Nieuw evenement" opent het formulier eronder. */
export function EventsHead({ note }: { note: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <AdminHead
        title="Evenementen"
        note={note}
        info={
          <InfoTip label="Wat is een evenement hier?">
            <p>
              De koepel boven materiaal, flesserke en transport van hetzelfde evenement. Optioneel: een
              losse uitlening hoeft er niet onder.
            </p>
            <p>
              Leden hangen hun aanvraag er zelf aan; hier kan je er een aanmaken en aanvragen koppelen
              vanaf hun detailpagina.
            </p>
          </InfoTip>
        }
        actions={
          open ? null : (
            <ActionButton icon="plus" onClick={() => setOpen(true)}>
              Nieuw evenement
            </ActionButton>
          )
        }
      />
      {open ? (
        <Section title="Nieuw evenement">
          <EventForm onClose={() => setOpen(false)} />
        </Section>
      ) : null}
    </>
  );
}

/** Bewerken en verwijderen van één evenement, in zijn opengeklapte rij. */
export function EventEditor({
  event,
  attached,
}: {
  event: EventValues;
  /** Hoeveel aanvragen eraan hangen; staat in de bevestiging bij verwijderen. */
  attached: number;
}) {
  const [open, setOpen] = useState(false);

  if (open) {
    return (
      <div className="w-full pt-2">
        <EventForm event={event} onClose={() => setOpen(false)} />
      </div>
    );
  }

  return (
    <>
      <ActionButton variant="light" size="small" icon="edit" onClick={() => setOpen(true)}>
        Bewerken
      </ActionButton>
      <ConfirmActionButton
        label={`Verwijderen: ${event.name}`}
        confirmLabel="Evenement verwijderen"
        icon={<LogisticsIcon name="trash" className="h-4 w-4" />}
        action={deleteEventAction.bind(null, event.id)}
        successMessage="Evenement verwijderd."
        destructive
        dialogTitle="Evenement verwijderen?"
        dialogDescription={
          attached === 0
            ? 'Er hangt niets aan dit evenement; het verdwijnt gewoon.'
            : `De ${attached} aanvragen die eronder hangen blijven bestaan, met hun eigen datums en materiaal; ze staan daarna enkel niet meer gegroepeerd.`
        }
      />
    </>
  );
}

function EventForm({ event, onClose }: { event?: EventValues; onClose: () => void }) {
  return (
    <SaveForm
      action={saveEventAction}
      submitLabel={event ? 'Opslaan' : 'Evenement aanmaken'}
      savingLabel="Opslaan..."
      savedMessage={event ? 'Evenement bijgewerkt.' : 'Evenement aangemaakt.'}
      errorMessages={ERRORS}
      onSuccess={onClose}
      className="grid w-full gap-4"
      footer={({ submitButton, confirmDialog }) => (
        <FormActions>
          {submitButton}
          <button type="button" onClick={onClose} className="kit-text-button min-h-9 px-2 text-sm">
            Annuleren
          </button>
          {confirmDialog}
        </FormActions>
      )}
    >
      {event ? <input type="hidden" name="eventId" value={event.id} /> : null}
      <FieldGrid>
        <Field label="Naam">
          <input
            type="text"
            name="name"
            defaultValue={event?.name ?? ''}
            placeholder="Bv. 24 urenloop"
            className={fieldClass}
          />
        </Field>
        <Field label="Locatie">
          <input type="text" name="location" defaultValue={event?.location ?? ''} className={fieldClass} />
        </Field>
        {/* Dag en uur apart, en het uur mag leeg blijven (E2): bij het aanmaken
            weet je vaak enkel "die zaterdag", en een verplicht uur levert een
            verzonnen uur op dat later niemand meer durft te wijzigen. */}
        <Field label="Startdag">
          <input type="date" name="startDate" defaultValue={event?.startDate ?? ''} className={fieldClass} />
        </Field>
        <Field label="Startuur" optional="optioneel">
          <input type="time" name="startTime" defaultValue={event?.startTime ?? ''} className={fieldClass} />
        </Field>
        <Field label="Einddag" optional="optioneel">
          <input type="date" name="endDate" defaultValue={event?.endDate ?? ''} className={fieldClass} />
        </Field>
        <Field label="Einduur" optional="optioneel">
          <input type="time" name="endTime" defaultValue={event?.endTime ?? ''} className={fieldClass} />
        </Field>
        <Field label="Nota van het team" span="full">
          <input
            type="text"
            name="note"
            defaultValue={event?.note ?? ''}
            placeholder="Bv. materiaal blijft staan tot maandag"
            className={fieldClass}
          />
        </Field>
      </FieldGrid>
    </SaveForm>
  );
}
