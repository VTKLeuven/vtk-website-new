'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@vtk/ui';
import { markReturnedAction } from '@/app/actions/beheer';
import { addReservationNoteAction } from '@/app/actions/opmerkingen';
import type { NoteItemOption } from '@/lib/reservation-notes';
import { useToast } from '@vtk/ui/toast';
import { Block, Field, fieldClass, Section } from '@/components/kit';
import type { Owner } from '@/lib/owner';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

type FlesserkeLine = { id: string; itemName: string; quantity: number };

/**
 * Terugbrengen. Bij flesserke-lijnen vul je per lijn in hoeveel er (gesloten)
 * terugkomt; het verschil is verbruik en wordt van de voorraad afgeboekt.
 *
 * Hier meldt het team schade (M18): wat je in het vak "Schade of opmerking"
 * zet, wordt een opmerking voor het team bij de aanvraag, eventueel over één
 * item. Eerst de opmerking en dan het terugbrengen: lukt het tweede niet, dan
 * staat de schade toch al genoteerd, en die is waar.
 */
export function ReturnForm({
  reservationId,
  flesserkeLines,
  noteItems = [],
  owner = 'LOGISTIEK',
}: {
  reservationId: string;
  owner?: Owner;
  flesserkeLines: FlesserkeLine[];
  noteItems?: NoteItemOption[];
}) {
  const router = useRouter();
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  // Standaard: alles verbruikt (0 terug), zoals de flesserke-regel.
  const [returned, setReturned] = useState<Record<string, string>>(
    Object.fromEntries(flesserkeLines.map((l) => [l.id, '0']))
  );

  const [damage, setDamage] = useState('');
  const [damageItem, setDamageItem] = useState('');

  function submit() {
    startTransition(async () => {
      if (damage.trim()) {
        const noted = await unsentGuard.run(() =>
          addReservationNoteAction(reservationId, { text: damage, itemId: damageItem, visibility: 'TEAM' })
        );
        if (noted === UNSENT) return;
        if (!noted.ok) {
          showToast({ message: noted.error, variant: 'error', duration: 0 });
          return;
        }
        setDamage('');
        setDamageItem('');
      }
      const map: Record<string, number> = {};
      for (const line of flesserkeLines) {
        const v = Number.parseInt(returned[line.id] ?? '0', 10);
        map[line.id] = Number.isInteger(v) ? v : 0;
      }
      const result = await unsentGuard.run(() => markReturnedAction(reservationId, map));
      if (result === UNSENT) return;
      if (result.ok) {
        showToast({ message: result.message ?? 'Teruggebracht.', variant: 'success' });
        router.refresh();
      } else {
        showToast({ message: result.error ?? 'Er ging iets mis.', variant: 'error', duration: 0 });
      }
    });
  }

  return (
    <Section title="Terugbrengen" note="Vul in wat er terug is en sluit de aanvraag af.">
      <div className={`grid gap-x-8 gap-y-6 ${flesserkeLines.length > 0 ? 'md:grid-cols-2' : ''}`}>
        {flesserkeLines.length > 0 ? (
          <Block title="Hoeveel komt er gesloten terug?">
            <div className="divide-y divide-vtk-navy/10">
              {flesserkeLines.map((line) => (
                <label key={line.id} className="flex items-center justify-between gap-4 py-2 text-sm">
                  <span className="min-w-0 font-semibold text-vtk-ink">
                    {line.itemName}{' '}
                    <span className="font-normal text-vtk-muted">{line.quantity} meegegeven</span>
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={line.quantity}
                    value={returned[line.id] ?? '0'}
                    onChange={(e) => setReturned((prev) => ({ ...prev, [line.id]: e.target.value }))}
                    className={`${fieldClass} !w-20 shrink-0 text-center tabular-nums`}
                    data-size="small"
                  />
                </label>
              ))}
            </div>
          </Block>
        ) : null}
        <div className="grid content-start gap-4">
          <Field
            label="Schade of opmerking"
            optional="optioneel"
            hint={damage.trim() ? `Komt bij de opmerkingen, enkel voor ${owner === 'THEOKOT' ? 'het Theokot' : 'Logistiek'}.` : undefined}
          >
            <textarea
              rows={2}
              value={damage}
              onChange={(event) => setDamage(event.target.value)}
              maxLength={1000}
              placeholder="bv. box 3 kwam kapot terug"
              className={fieldClass}
            />
          </Field>
          {damage.trim() && noteItems.length > 0 ? (
            <Field label="Gaat over">
              <select
                value={damageItem}
                onChange={(event) => setDamageItem(event.target.value)}
                className={fieldClass}
              >
                <option value="">De hele aanvraag</option>
                {noteItems.map((item) => (
                  <option key={item.itemId} value={item.itemId}>
                    {item.itemName}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          <Button type="button" onClick={submit} disabled={pending} className="justify-self-start">
            Markeer als teruggebracht
          </Button>
        </div>
      </div>
    </Section>
  );
}
