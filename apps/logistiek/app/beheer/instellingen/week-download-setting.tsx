'use client';

import { saveWeekDownloadFormatAction } from '@/app/actions/beheer';
import { SaveForm } from '@/components/ui/save-form';
import { Disclosure } from '@/components/disclosure';
import { Choice, Choices, FieldSet } from '@/components/kit';
import type { IconName } from '@/components/logistics-icon';
import {
  WEEK_DOWNLOAD_FORMATS,
  WEEK_DOWNLOAD_LABELS,
  type WeekDownloadFormat,
} from '@/lib/material-list';

const ERRORS = {
  FORMAT_INVALID: 'Kies hoe de week downloadt: één PDF, een zip, of beide.',
};

const ICONS: Record<WeekDownloadFormat, IconName> = { PDF: 'print', ZIP: 'box', BOTH: 'download' };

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
        className="grid gap-5"
      >
        <FieldSet
          legend="Week downloaden als"
          hint={
            <>
              Voor de knop &quot;Materiaallijsten van deze week&quot;: alle goedgekeurde en afgehaalde aanvragen met
              afhaling in die week, op afhaalmoment, met de vakjes Klaar, Mee en Terug.
            </>
          }
        >
          <Choices>
            {WEEK_DOWNLOAD_FORMATS.map((value) => (
              <Choice
                key={value}
                icon={ICONS[value]}
                name="format"
                value={value}
                defaultChecked={value === format}
                title={WEEK_DOWNLOAD_LABELS[value].title}
                note={WEEK_DOWNLOAD_LABELS[value].hint}
              />
            ))}
          </Choices>
        </FieldSet>
      </SaveForm>
    </Disclosure>
  );
}
