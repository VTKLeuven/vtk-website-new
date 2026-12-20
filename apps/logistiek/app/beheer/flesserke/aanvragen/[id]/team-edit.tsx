'use client';

import { Button } from '@vtk/ui';
import { FlesserkeForm, type FlesserkeInitial } from '@/app/flesserke/request-form';
import type { RequesterOption } from '@/app/materiaal/event-fields';
import type { FlesserkeCatalogCategory } from '@/lib/uitleen-server';
import { useEditLock } from './edit-lock';

/**
 * "Aanvraag bewerken" door het team: hetzelfde formulier als het lid gebruikt,
 * met de volledige postkeuze en de teamactie erachter. Zolang het openstaat,
 * liggen de knoppen per lijn stil (`edit-lock.tsx`).
 */
export function TeamEdit({
  reservationId,
  catalog,
  groups,
  initial,
  lastMinuteDays,
}: {
  reservationId: string;
  catalog: FlesserkeCatalogCategory[];
  groups: RequesterOption[];
  initial: FlesserkeInitial;
  lastMinuteDays: number;
}) {
  const { editing, setEditing } = useEditLock();

  if (!editing) {
    return (
      <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
        Aanvraag bewerken
      </Button>
    );
  }

  return (
    <div className="order-last w-full border-t border-vtk-navy/10 pt-4">
      <FlesserkeForm
        catalog={catalog}
        groups={groups}
        locale="nl"
        initial={initial}
        lastMinuteDays={lastMinuteDays}
        mode={{ kind: 'admin-edit', reservationId }}
        onCancel={() => setEditing(false)}
      />
    </div>
  );
}
