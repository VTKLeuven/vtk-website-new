'use client';

import { FlesserkeForm, type FlesserkeInitial } from '@/app/flesserke/request-form';
import type { RequesterOption } from '@/app/materiaal/event-fields';
import type { FlesserkeCatalogCategory } from '@/lib/uitleen-server';
import { useEditing } from '@/app/beheer/aanvragen/[id]/editing-context';
import { Group, GroupTitle } from '@/components/kit';

/**
 * "Aanvraag bewerken" door het team: hetzelfde formulier als het lid gebruikt,
 * met de volledige postkeuze en de teamactie erachter. Zolang het openstaat,
 * liggen de knoppen per lijn stil (`editing-context.tsx`). De knop staat in de kop.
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
  const { editing, setEditing } = useEditing();
  if (!editing) return null;

  return (
    <Group labelledBy="aanvraag-bewerken">
      <GroupTitle id="aanvraag-bewerken" title="Aanvraag bewerken" />
      <FlesserkeForm
        catalog={catalog}
        groups={groups}
        locale="nl"
        initial={initial}
        lastMinuteDays={lastMinuteDays}
        mode={{ kind: 'admin-edit', reservationId }}
        onCancel={() => setEditing(false)}
      />
    </Group>
  );
}
