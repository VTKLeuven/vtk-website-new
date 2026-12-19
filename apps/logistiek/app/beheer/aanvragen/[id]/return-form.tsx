'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@vtk/ui';
import { markReturnedAction } from '@/app/actions/beheer';
import { addReservationNoteAction } from '@/app/actions/opmerkingen';
import type { NoteItemOption } from '@/lib/reservation-notes';
import { useToast } from '@vtk/ui/toast';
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
}: {
  reservationId: string;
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
    <div className="grid gap-3 rounded-[14px] border border-vtk-navy/10 bg-vtk-surface p-4">
      <p className="text-sm font-semibold text-vtk-ink">Terugbrengen</p>
      {flesserkeLines.length > 0 ? (
        <div className="grid gap-2">
          <p className="text-xs text-vtk-muted">Hoeveel komt er (gesloten) terug per flesserke-item?</p>
          {flesserkeLines.map((line) => (
            <label key={line.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="text-vtk-ink">
                {line.itemName} <span className="text-vtk-muted">(uit: {line.quantity})</span>
              </span>
              <input
                type="number"
                min={0}
                max={line.quantity}
                value={returned[line.id] ?? '0'}
                onChange={(e) => setReturned((prev) => ({ ...prev, [line.id]: e.target.value }))}
                className="h-9 w-20 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm text-vtk-ink"
              />
            </label>
          ))}
        </div>
      ) : null}
      <label className="grid gap-1 text-xs font-medium text-vtk-muted">
        Schade of opmerking (optioneel)
        <textarea
          rows={2}
          value={damage}
          onChange={(event) => setDamage(event.target.value)}
          maxLength={1000}
          placeholder="bv. box 3 kwam kapot terug"
          className="w-full rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 py-2 text-sm text-vtk-ink placeholder:text-vtk-muted"
        />
      </label>
      {damage.trim() && noteItems.length > 0 ? (
        <label className="grid gap-1 text-xs font-medium text-vtk-muted">
          Gaat over
          <select
            value={damageItem}
            onChange={(event) => setDamageItem(event.target.value)}
            className="h-9 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm text-vtk-ink"
          >
            <option value="">De hele aanvraag</option>
            {noteItems.map((item) => (
              <option key={item.itemId} value={item.itemId}>
                {item.itemName}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {damage.trim() ? (
        <p className="text-xs text-vtk-muted">Komt bij de opmerkingen, enkel voor Logistiek.</p>
      ) : null}
      <Button type="button" size="sm" onClick={submit} disabled={pending}>
        Markeer als teruggebracht
      </Button>
    </div>
  );
}
