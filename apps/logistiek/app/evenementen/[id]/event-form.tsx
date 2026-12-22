'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@vtk/ui';
import { useToast } from '@vtk/ui/toast';
import { saveMemberEventAction } from '@/app/actions/uitleen';
import { Field, FieldGrid, fieldClass, FormActions, Section } from '@/components/kit';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

/**
 * De basisgegevens van je eigen evenement bijwerken (E1).
 *
 * Enkel wat de aanvrager zelf het best weet. De naam staat er niet bij: daar
 * hangen de aanvragen met hun eigen momentopname aan, en die achteraf laten
 * verschuiven levert twee namen voor hetzelfde ding op.
 */
export function MemberEventForm({
  event,
  en,
}: {
  event: {
    id: string;
    location: string;
    startDate: string;
    startTime: string;
    endDate: string;
    endTime: string;
    expectedAttendance: string;
  };
  en: boolean;
}) {
  const router = useRouter();
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [values, setValues] = useState(event);
  const optional = en ? 'optional' : 'optioneel';

  function set<K extends keyof typeof values>(key: K, value: (typeof values)[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function save() {
    startTransition(async () => {
      const result = await unsentGuard.run(() => saveMemberEventAction({
        eventId: event.id,
        location: values.location,
        startDate: values.startDate,
        startTime: values.startTime,
        endDate: values.endDate,
        endTime: values.endTime,
        expectedAttendance: values.expectedAttendance,
      }));
      if (result === UNSENT) return;
      if (!result.ok) {
        showToast({ message: result.error, variant: 'error', duration: 0 });
        return;
      }
      showToast({ message: result.message ?? (en ? 'Saved.' : 'Opgeslagen.'), variant: 'success' });
      router.refresh();
    });
  }

  return (
    <Section
      title={en ? 'Details of the event' : 'Gegevens van het evenement'}
      note={
        en
          ? 'Logistics uses this to plan; every request can still have its own address and time.'
          : 'Logistiek plant hiermee; elke aanvraag mag nog altijd een eigen adres en uur hebben.'
      }
    >
      <div className="grid gap-4">
        <FieldGrid>
          <Field label={en ? 'Location' : 'Locatie'} span="full">
            <input
              type="text"
              value={values.location}
              onChange={(field) => set('location', field.target.value)}
              placeholder={en ? 'E.g. Alma 2' : 'Bv. Alma 2'}
              className={fieldClass}
            />
          </Field>
          <Field label={en ? 'Start day' : 'Startdag'}>
            <input
              type="date"
              value={values.startDate}
              onChange={(field) => set('startDate', field.target.value)}
              className={fieldClass}
            />
          </Field>
          <Field label={en ? 'Start time' : 'Startuur'} optional={optional}>
            <input
              type="time"
              value={values.startTime}
              onChange={(field) => set('startTime', field.target.value)}
              className={fieldClass}
            />
          </Field>
          <Field label={en ? 'End day' : 'Einddag'} optional={optional}>
            <input
              type="date"
              value={values.endDate}
              onChange={(field) => set('endDate', field.target.value)}
              className={fieldClass}
            />
          </Field>
          <Field label={en ? 'End time' : 'Einduur'} optional={optional}>
            <input
              type="time"
              value={values.endTime}
              onChange={(field) => set('endTime', field.target.value)}
              className={fieldClass}
            />
          </Field>
          <Field label={en ? 'Expected turnout' : 'Verwachte opkomst'}>
            <input
              type="number"
              min={0}
              value={values.expectedAttendance}
              onChange={(field) => set('expectedAttendance', field.target.value)}
              className={fieldClass}
            />
          </Field>
        </FieldGrid>
        <FormActions>
          <Button type="button" onClick={save} disabled={pending}>
            {pending ? (en ? 'Saving...' : 'Opslaan...') : en ? 'Save' : 'Opslaan'}
          </Button>
        </FormActions>
      </div>
    </Section>
  );
}
