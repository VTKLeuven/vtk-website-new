'use client';

import { useRouter } from 'next/navigation';
import { adminEditReservationAction } from '@/app/actions/beheer';
import { useToast } from '@vtk/ui/toast';
import type { RequesterOption } from '@/app/materiaal/event-fields';
import { ReservationForm, type LockedDepotLine, type ReservationFormInitial } from '@/app/materiaal/reservation-form';
import { catalogCopy } from '@/app/materiaal/catalog-copy';
import { loodsCatalogToEntries } from '@/lib/catalog-entry';
import type { Owner } from '@/lib/owner';
import type { CatalogCategory } from '@/lib/uitleen-server';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { Group, GroupTitle } from '@/components/kit';
import { useEditing } from './editing-context';

/**
 * Team-bewerking van een materiaalaanvraag; opent het gedeelde formulier met
 * alle posten. Enkel de loods: depotlijnen (D14) staan erin, maar vast, want
 * het team stuurt ze per lijn bij in het blok "Uit het depot (provincie)".
 */
export function AdminReservationEditor({
  reservationId,
  owner,
  catalog,
  depotLines,
  groups,
  initial,
  showRentPrices,
}: {
  reservationId: string;
  /** Van wie de aanvraag is; de catalogus bevat enkel items van die eigenaar. */
  owner: Owner;
  catalog: CatalogCategory[];
  depotLines: LockedDepotLine[];
  groups: RequesterOption[];
  initial: ReservationFormInitial;
  showRentPrices: boolean;
}) {
  const router = useRouter();
  const showToast = useToast();
  // Gedeeld met de lijnen eronder: zolang dit formulier openstaat, is het
  // aantal enkel hier te wijzigen (U7, `editing-context.tsx`).
  const { editing: open, setEditing: setOpen } = useEditing();

  const source = owner === 'THEOKOT' ? 'theokot' : 'loods';

  // De knop staat in de kop (`EditRequestButton`).
  if (!open) return null;

  return (
    <Group labelledBy="aanvraag-bewerken">
      <GroupTitle id="aanvraag-bewerken" title="Aanvraag bewerken" />
      <ReservationForm
        sources={[{ key: source, categories: loodsCatalogToEntries(catalog, source) }]}
        lockedDepotLines={depotLines}
        lockedDepotNote={catalogCopy.nl.lockedTeam}
        groups={groups}
        locale="nl"
        initial={initial}
        mode="team"
        showRentPrices={showRentPrices}
        submitLabel="Wijzigingen opslaan"
        submittingLabel="Opslaan..."
        cancelLabel="Annuleren"
        onCancel={() => setOpen(false)}
        onSubmit={async (payload) => {
          const result = await unsentGuard.run(() => adminEditReservationAction(reservationId, payload));
          if (result === UNSENT) return UNSENT;
          if (result.ok) {
            showToast({ message: result.message ?? 'Bijgewerkt.', variant: 'success' });
            setOpen(false);
            router.refresh();
          }
          return result;
        }}
      />
    </Group>
  );
}
