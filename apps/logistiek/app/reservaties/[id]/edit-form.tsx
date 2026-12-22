'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@vtk/ui';
import { editReservationAction } from '@/app/actions/uitleen';
import type { RequesterOption } from '@/app/materiaal/event-fields';
import { ReservationForm, type LockedDepotLine, type ReservationFormInitial } from '@/app/materiaal/reservation-form';
import { LogisticsIcon } from '@/components/logistics-icon';
import type { CatalogSource } from '@/lib/catalog-entry';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

export function ReservationEditor({
  reservationId,
  sources,
  groups,
  locale,
  initial,
  lockedDepotLines,
  lockedDepotNote,
  lastMinuteDays,
}: {
  reservationId: string;
  /** De loods, en het depot voor wie bij een post hoort (D15). */
  sources: CatalogSource[];
  groups: RequesterOption[];
  locale: 'nl' | 'en';
  initial: ReservationFormInitial;
  /** Depotlijnen die vastliggen (al besteld bij de provincie), met waarom. */
  lockedDepotLines: LockedDepotLine[];
  lockedDepotNote: string;
  lastMinuteDays: number;
}) {
  const en = locale === 'en';
  const router = useRouter();
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <Button type="button" variant="ghost" size="sm" className="gap-2" onClick={() => setOpen(true)}>
        <LogisticsIcon name="edit" className="h-3.5 w-3.5" strokeWidth={2.2} />
        {en ? 'Edit request' : 'Aanvraag bewerken'}
      </Button>
    );
  }

  return (
    <div>
      <ReservationForm
        sources={sources}
        groups={groups}
        locale={locale}
        initial={initial}
        lockedDepotLines={lockedDepotLines}
        lockedDepotNote={lockedDepotNote}
        lastMinuteDays={lastMinuteDays}
        mode="member"
        submitLabel={en ? 'Save changes' : 'Wijzigingen opslaan'}
        submittingLabel={en ? 'Saving...' : 'Opslaan...'}
        cancelLabel={en ? 'Cancel' : 'Annuleren'}
        onCancel={() => setOpen(false)}
        onSubmit={async (payload) => {
          const result = await unsentGuard.run(() => editReservationAction(reservationId, payload));
          if (result === UNSENT) return UNSENT;
          if (result.ok) {
            setOpen(false);
            router.refresh();
          }
          return result;
        }}
      />
    </div>
  );
}
