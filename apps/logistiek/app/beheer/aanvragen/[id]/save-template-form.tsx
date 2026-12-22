'use client';

import { useState } from 'react';
import { saveTemplateFromReservationAction } from '@/app/actions/beheer';
import { ActionButton, Field, FieldGrid, fieldClass, FormActions } from '@/components/kit';
import { SaveForm } from '@/components/ui/save-form';

/**
 * Deze aanvraag bewaren als sjabloon: de lijnen uit de loods en die uit het
 * depot van de provincie (D15).
 *
 * De gewone manier om er een te maken: een cantus bestaat al voor iemand er een
 * sjabloon van wil, en de lijst opnieuw intikken in een leeg scherm is precies
 * het werk dat een sjabloon moet uitsparen. Wat de server weglaat of aftopt (een
 * verdwenen artikel, het maximum van de provincie), staat in de melding.
 */
const ERRORS = {
  NAME_REQUIRED: 'Geef het sjabloon een naam, bv. "Cantus".',
  NOT_FOUND: 'Aanvraag niet gevonden.',
  NO_LINES: 'Deze aanvraag heeft geen materiaal om te bewaren.',
  DEPOT_GONE:
    'De artikels uit het depot op deze aanvraag staan niet meer in de catalogus van de provincie; er blijft niets over om als sjabloon te bewaren.',
};

export function SaveTemplateForm({ reservationId }: { reservationId: string }) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <div>
        <ActionButton variant="light" size="small" icon="template" onClick={() => setOpen(true)}>
          Bewaar als sjabloon
        </ActionButton>
      </div>
    );
  }

  return (
    <SaveForm
      action={saveTemplateFromReservationAction}
      submitLabel="Sjabloon bewaren"
      savingLabel="Bewaren..."
      savedMessage="Sjabloon bewaard; het staat nu in het aanvraagformulier."
      errorMessages={ERRORS}
      onSuccess={() => setOpen(false)}
      className="kit-card grid gap-4"
      footer={({ submitButton }) => (
        <FormActions>
          {submitButton}
          <ActionButton variant="light" onClick={() => setOpen(false)}>
            Annuleren
          </ActionButton>
        </FormActions>
      )}
    >
      <input type="hidden" name="reservationId" value={reservationId} />
      <div>
        <h3 className="kit-card-title">Bewaren als sjabloon</h3>
        <p className="kit-card-note">
          Neemt de materiaallijst over, uit de loods en uit het depot van de provincie, niet de datums of het
          evenement. Leden kiezen het sjabloon bovenaan het aanvraagformulier.
        </p>
      </div>
      <FieldGrid>
        <Field label="Naam">
          <input type="text" name="name" placeholder="Bv. Cantus" className={fieldClass} />
        </Field>
        <Field label="Toelichting" optional="optioneel">
          <input type="text" name="description" placeholder="Bv. zonder de vaten" className={fieldClass} />
        </Field>
      </FieldGrid>
    </SaveForm>
  );
}
