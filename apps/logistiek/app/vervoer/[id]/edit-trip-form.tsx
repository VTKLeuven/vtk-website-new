'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@vtk/ui';
import { editVanBookingAction } from '@/app/actions/uitleen';
import { Field, FieldGrid, fieldClass, FormActions, Notice, Section } from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { QuarterDateTime } from '@/components/quarter-datetime';
import type { LogistiekLocale } from '@/lib/i18n-shared';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

/**
 * Je eigen rit aanpassen (T5, T13).
 *
 * Enkel de uren en waar de rit heen gaat: het voertuig en de chauffeur hangen
 * aan de planning van de hele week en blijven van het team. Was de rit al
 * goedgekeurd, dan zegt de waarschuwing vooraf dat die goedkeuring wegvalt;
 * achteraf ontdekken dat je aanvraag terug in de wachtrij staat, is erger dan
 * ze niet te kunnen aanpassen.
 */
export function EditTripForm({
  bookingId,
  initial,
  approved,
  locale,
}: {
  bookingId: string;
  initial: {
    startAt: string;
    endAt: string;
    purpose: string;
    destination: string;
    pickupAddress: string;
  };
  approved: boolean;
  locale: LogistiekLocale;
}) {
  const en = locale === 'en';
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(initial);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <Button type="button" variant="ghost" size="sm" className="gap-2" onClick={() => setOpen(true)}>
        <LogisticsIcon name="edit" className="h-3.5 w-3.5" strokeWidth={2.2} />
        {en ? 'Edit trip' : 'Rit aanpassen'}
      </Button>
    );
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await unsentGuard.run(() => editVanBookingAction(bookingId, values));
      if (result === UNSENT) return;
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <div>
      <Section title={en ? 'Edit trip' : 'Rit aanpassen'}>
        <div className="grid gap-4">
          {approved ? (
            <Notice size="small">
              {en
                ? 'This trip is already approved. If you change it, Logistics has to approve it again and the driver may change.'
                : 'Deze rit is al goedgekeurd. Pas je ze aan, dan moet Logistiek ze opnieuw goedkeuren en kan de chauffeur veranderen.'}
            </Notice>
          ) : null}

          <FieldGrid>
            {/* Geen Field: de twee keuzelijsten hebben elk hun eigen label, en een
                label eromheen zou enkel de eerste benoemen. */}
            <div className="grid content-start gap-1.5">
              <span className="kit-field-label">{en ? 'From' : 'Van'}</span>
              <QuarterDateTime
                dateLabel={en ? 'From' : 'Van'}
                value={values.startAt}
                onChange={(next) => setValues({ ...values, startAt: next })}
                timeLabel={en ? 'Start time' : 'Startuur'}
                className={fieldClass}
              />
            </div>
            <div className="grid content-start gap-1.5">
              <span className="kit-field-label">{en ? 'To' : 'Tot'}</span>
              <QuarterDateTime
                dateLabel={en ? 'To' : 'Tot'}
                value={values.endAt}
                min={values.startAt || undefined}
                onChange={(next) => setValues({ ...values, endAt: next })}
                timeLabel={en ? 'End time' : 'Einduur'}
                className={fieldClass}
              />
            </div>
            <Field label={en ? 'What is the trip for?' : 'Waarvoor dient de rit?'} span="full">
              <input
                type="text"
                value={values.purpose}
                onChange={(field) => setValues({ ...values, purpose: field.target.value })}
                className={fieldClass}
              />
            </Field>
            <Field label={en ? 'Loading address' : 'Laadadres'}>
              <input
                type="text"
                value={values.pickupAddress}
                onChange={(field) => setValues({ ...values, pickupAddress: field.target.value })}
                className={fieldClass}
              />
            </Field>
            <Field label={en ? 'Destination' : 'Bestemming'}>
              <input
                type="text"
                value={values.destination}
                onChange={(field) => setValues({ ...values, destination: field.target.value })}
                className={fieldClass}
              />
            </Field>
          </FieldGrid>

          {error ? (
            <p role="alert" className="kit-field-error">
              {error}
            </p>
          ) : null}

          <FormActions>
            <Button type="button" onClick={save} disabled={pending}>
              {pending ? (en ? 'Saving...' : 'Opslaan...') : en ? 'Save changes' : 'Wijzigingen opslaan'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              {en ? 'Cancel' : 'Annuleren'}
            </Button>
          </FormActions>
        </div>
      </Section>
    </div>
  );
}
