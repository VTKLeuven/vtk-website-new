'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { createReservationAction } from '@/app/actions/uitleen';
import type { RequestTemplate } from '@/lib/uitleen-server';
import type { CatalogSource, CatalogSourceKey } from '@/lib/catalog-entry';
import type { SelectableEvent } from '@/components/event-picker';
import { emptyEventValues, type RequesterOption } from './event-fields';
import { ReservationForm } from './reservation-form';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

export function MaterialRequestForm({
  sources,
  groups,
  locale,
  showRentPrices = false,
  paymentNote,
  lastMinuteDays,
  userId,
  templates,
  events,
  blocked,
  preselected,
  initialCategory,
}: {
  /** De loods, en voor wie bij een post hoort ook het depot van de provincie (D15). */
  sources: CatalogSource[];
  groups: RequesterOption[];
  locale: 'nl' | 'en';
  showRentPrices?: boolean;
  /** Beheerbare waarborg-/betaalnota uit /beheer/teksten (getPublicCopy). */
  paymentNote?: string;
  lastMinuteDays: number;
  /** Voor het lokale concept: per lid, want de logikot-pc is gedeeld. */
  userId: string;
  templates: RequestTemplate[];
  /** Weggelaten voor een externe aanvrager; zie `requestsAsExternal` (E3). */
  events?: SelectableEvent[];
  /** Uitleg in de plaats van de indienknop zolang externen niets mogen (S1). */
  blocked?: ReactNode;
  /**
   * Een artikel uit het depot dat al in de aanvraag staat: `?artikel=` uit de
   * knop "Aanvragen via het depot" op de pagina van een item.
   */
  preselected?: { id: string; name: string } | null;
  initialCategory?: Partial<Record<CatalogSourceKey, string>>;
}) {
  const en = locale === 'en';
  const router = useRouter();

  return (
    <ReservationForm
      sources={sources}
      groups={groups}
      locale={locale}
      showRentPrices={showRentPrices}
      paymentNote={paymentNote}
      lastMinuteDays={lastMinuteDays}
      draftKey={`materiaal:${userId}`}
      templates={templates}
      events={events}
      blocked={blocked}
      preselected={preselected}
      initialCategory={initialCategory}
      initial={{
        event: emptyEventValues(groups),
        pickupDate: '',
        returnDate: '',
        note: '',
        quantities: {},
        depotQuantities: preselected ? { [preselected.id]: 1 } : {},
      }}
      submitLabel={en ? 'Submit request' : 'Aanvraag indienen'}
      submittingLabel={en ? 'Submitting...' : 'Indienen...'}
      onSubmit={async (payload) => {
        const result = await unsentGuard.run(() => createReservationAction(payload));
        if (result === UNSENT) return UNSENT;
        if (result.ok) {
          router.push(result.eventCreated ? '/reservaties?aangevraagd=1&evenement=1' : '/reservaties?aangevraagd=1');
        }
        return result;
      }}
    />
  );
}
