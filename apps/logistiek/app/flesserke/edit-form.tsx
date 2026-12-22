'use client';

import { useState } from 'react';
import type { RequesterOption } from '@/app/materiaal/event-fields';
import { ActionButton } from '@/components/kit';
import type { FlesserkeCatalogCategory } from '@/lib/uitleen-server';
import { FlesserkeForm, type FlesserkeInitial } from './request-form';

/** Lid-bewerking van een nog niet besliste flesserke-aanvraag. */
export function FlesserkeEditor({
  reservationId,
  catalog,
  groups,
  locale,
  initial,
  lastMinuteDays,
}: {
  reservationId: string;
  catalog: FlesserkeCatalogCategory[];
  groups: RequesterOption[];
  locale: 'nl' | 'en';
  initial: FlesserkeInitial;
  lastMinuteDays: number;
}) {
  const en = locale === 'en';
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <ActionButton variant="light" icon="edit" onClick={() => setOpen(true)}>
        {en ? 'Edit request' : 'Aanvraag bewerken'}
      </ActionButton>
    );
  }

  return (
    <div className="mt-2">
      <FlesserkeForm
        catalog={catalog}
        groups={groups}
        locale={locale}
        initial={initial}
        lastMinuteDays={lastMinuteDays}
        mode={{ kind: 'edit', reservationId }}
        onCancel={() => setOpen(false)}
      />
    </div>
  );
}
