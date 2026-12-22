'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setBezettingOpensPlanningAction } from '@/app/actions/beheer';
import { Meta, Row, Switch, Tile } from '@/components/kit';
import { InfoTip } from '@vtk/ui/info-tip';
import { useToast } from '@vtk/ui/toast';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

/**
 * "Transportplanning opent de planning in het beheer", voor jezelf.
 *
 * Een schakelaar die meteen bewaart, zoals Beschikbaarheid in de planning: één
 * keuze heeft geen "Opslaan" nodig. De stand gaat meteen om en terug bij een
 * fout; de melding zegt wat er nu gebeurt.
 */
export function PlanningShortcut({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, startTransition] = useTransition();
  const showToast = useToast();
  const router = useRouter();

  const toggle = () => {
    const next = !on;
    setOn(next);
    startTransition(async () => {
      const result = await unsentGuard.run(() => setBezettingOpensPlanningAction(next));
      if (result === UNSENT) {
        setOn(!next);
        return;
      }
      if (result.ok) {
        showToast({ message: result.message ?? 'Opgeslagen.', variant: 'success' });
        router.refresh();
      } else {
        setOn(!next);
        showToast({ message: result.error, variant: 'error', duration: 0 });
      }
    });
  };

  return (
    <Row
      lead={<Tile icon="planning" />}
      title={<span id="planning-shortcut">Transportplanning opent de planning in het beheer</span>}
      tags={
        <InfoTip label="Wat deze schakelaar doet">
          <p>
            &quot;Transportplanning&quot; in de kop brengt je dan meteen naar de planning in het beheer, met de
            beheeracties, in plaats van naar de ledenweergave.
          </p>
          <p>Enkel voor jou; de ledenweergave blijft bereikbaar via de link in de planning.</p>
        </InfoTip>
      }
      meta={<Meta>{on ? 'Aan' : 'Uit'}</Meta>}
      actions={<Switch checked={on} labelledBy="planning-shortcut" disabled={pending} onClick={toggle} />}
    />
  );
}
