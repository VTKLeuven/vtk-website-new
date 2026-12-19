'use client';

import { saveWeekDownloadFormatAction } from '@/app/actions/beheer';
import { SaveForm } from '@/components/ui/save-form';
import { Disclosure } from '@/components/disclosure';
import {
  WEEK_DOWNLOAD_FORMATS,
  WEEK_DOWNLOAD_LABELS,
  type WeekDownloadFormat,
} from '@/lib/material-list';

const ERRORS = {
  FORMAT_INVALID: 'Kies hoe de week downloadt: één PDF, een zip, of beide.',
};

/**
 * "Week downloaden als" (M15, D3): wat de knop "Materiaallijsten van deze week"
 * in de kalender en bij de aanvragen geeft. Eén keuze voor het hele team.
 */
export function WeekDownloadSetting({ format }: { format: WeekDownloadFormat }) {
  return (
    <Disclosure title="Materiaallijsten van de week" summary={WEEK_DOWNLOAD_LABELS[format].title}>
      <SaveForm
        action={saveWeekDownloadFormatAction}
        submitLabel="Opslaan"
        savingLabel="Opslaan..."
        savedMessage="Opgeslagen."
        errorMessages={ERRORS}
        className="grid gap-3"
      >
        <fieldset className="grid gap-2">
          <legend className="text-sm font-semibold text-vtk-ink">Week downloaden als</legend>
          <p className="text-xs text-vtk-muted">
            Voor de knop &quot;Materiaallijsten van deze week&quot; in de kalender en bij de aanvragen:
            alle goedgekeurde en afgehaalde aanvragen met afhaling in die week, op afhaalmoment, met de
            vakjes Klaar, Mee en Terug.
          </p>
          {WEEK_DOWNLOAD_FORMATS.map((value) => (
            <label key={value} className="flex items-start gap-2 text-sm text-vtk-ink">
              <input
                type="radio"
                name="format"
                value={value}
                defaultChecked={value === format}
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <span className="font-medium">{WEEK_DOWNLOAD_LABELS[value].title}</span>
                <span className="block text-xs text-vtk-muted">{WEEK_DOWNLOAD_LABELS[value].hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </SaveForm>
    </Disclosure>
  );
}
