'use client';

import { shiftReservationDatesAction } from '@/app/actions/beheer';
import { SaveForm } from '@/components/ui/save-form';

const ERRORS = {
  DATE_INVALID: 'Kies twee geldige datums.',
  DATE_ORDER: 'De terugbrengdatum ligt voor de afhaaldatum.',
  NOT_FOUND: 'Aanvraag niet gevonden.',
  LOCKED: 'Deze aanvraag kan niet meer verzet worden.',
  UNCHANGED: 'Die datums staan er al.',
};

/**
 * De datums van een depotaanvraag (D14) verzetten. Het formulier van materiaal
 * kent geen depotlijnen, dus enkel dit: dezelfde actie als "Verschuiven" bij een
 * conflict, die de aanvrager mailt. Wat al besteld is bij de provincie, verzet je
 * daar zelf.
 */
export function DepotDateForm({
  reservationId,
  pickupDate,
  returnDate,
}: {
  reservationId: string;
  pickupDate: string;
  returnDate: string;
}) {
  return (
    <SaveForm
      action={shiftReservationDatesAction}
      submitLabel="Datums verzetten"
      savingLabel="Bezig..."
      savedMessage="Datums verzet; de aanvrager kreeg een mail."
      errorMessages={ERRORS}
      submitVariant="secondary"
      className="grid gap-2 sm:grid-cols-[auto_auto_auto] sm:items-end"
    >
      <input type="hidden" name="reservationId" value={reservationId} />
      <label className="grid gap-1 text-xs font-medium text-vtk-muted">
        Afhalen in de loods
        <input
          type="date"
          name="pickupDate"
          defaultValue={pickupDate}
          className="h-9 rounded-lg border border-vtk-navy/15 bg-vtk-field px-2 text-sm text-vtk-ink"
        />
      </label>
      <label className="grid gap-1 text-xs font-medium text-vtk-muted">
        Terugbrengen in de loods
        <input
          type="date"
          name="returnDate"
          defaultValue={returnDate}
          className="h-9 rounded-lg border border-vtk-navy/15 bg-vtk-field px-2 text-sm text-vtk-ink"
        />
      </label>
    </SaveForm>
  );
}
