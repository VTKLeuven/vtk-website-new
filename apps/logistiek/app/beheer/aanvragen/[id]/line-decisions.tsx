'use client';

import { useState, useTransition } from 'react';
import { Button } from '@vtk/ui';
import { saveLineDecisionAction, saveLineQuantityAction } from '@/app/actions/beheer';
import { useToast } from '@vtk/ui/toast';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { LineGrantBadge } from '@/components/grant-badge';
import { QuantityInput } from '@/components/quantity-input';
import { useEditing } from './editing-context';

/**
 * De materiaallijnen van een aanvraag, met per lijn een beslissing en een nota
 * van het team (M1, M3).
 *
 * Waarom per lijn en niet enkel per aanvraag: vijf items waarvan er één niet
 * vrij is, betekende voordien de hele aanvraag afwijzen of ze stilzwijgend
 * uitkleden bij het bewerken. Wie dat laatste deed, liet de aanvrager achter met
 * een lijst waarin iets ontbrak zonder dat ergens stond wat, of waarom.
 *
 * De nota van het team staat naast die van het lid en niet in de plaats ervan;
 * bij het item moet zichtbaar zijn wie wat schreef.
 *
 * Het aantal stel je hier ook bij (M5), met min, plus of door te typen, zonder
 * het hele formulier van de aanvraag te openen. Wat het lid vroeg, blijft
 * staan: de lijn toont dan "8 van 12 gevraagd", en na het goedkeuren "deels".
 */
export type DecisionLine = {
  id: string;
  itemName: string;
  quantity: number;
  /** Wat het lid vroeg; `null` bij een lijn van voor M5 (gelijk aan `quantity`). */
  requestedQuantity: number | null;
  /** Nota van het lid, niet bewerkbaar door het team. */
  note: string | null;
  adminNote: string | null;
  lineStatus: 'REQUESTED' | 'APPROVED' | 'REJECTED';
  inCatalogue: boolean;
  /** Vrij in deze periode, of null wanneer dat hier niet berekend wordt. */
  available: number | null;
};

export function LineDecisions({
  lines,
  quantityEditable = false,
}: {
  lines: DecisionLine[];
  /** Enkel zolang de aanvraag open of goedgekeurd is en er nog niet betaald is. */
  quantityEditable?: boolean;
}) {
  return (
    <ul className="mt-2 divide-y divide-vtk-navy/10">
      {lines.map((line) => (
        <LineRow key={line.id} line={line} quantityEditable={quantityEditable} />
      ))}
    </ul>
  );
}

/** Een aantal moet een tikfout overleven, geen voorraad: die controle doet de server. */
const STEPPER_MAX = 9999;

function LineRow({ line, quantityEditable }: { line: DecisionLine; quantityEditable: boolean }) {
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState(line.adminNote ?? '');
  const [quantity, setQuantity] = useState(line.quantity);
  const rejected = line.lineStatus === 'REJECTED';
  const dirty = note.trim() !== (line.adminNote ?? '').trim();
  const quantityDirty = quantity !== line.quantity;
  const short = line.available !== null && !rejected && quantity > line.available;
  // Staat "Aanvraag bewerken" open, dan is het aantal daar te wijzigen en niet
  // ook nog hier (U7): twee velden voor hetzelfde aantal, en wie het laatst
  // opslaat wint.
  const { editing } = useEditing();
  const canStep = quantityEditable && !rejected && !editing;
  // Na het formulier kan het aantal op de server veranderd zijn; een stepper
  // die nog op de oude waarde staat, zou dan "Aantal bewaren" tonen voor een
  // wijziging die niemand hier deed.
  const [seen, setSeen] = useState({ quantity: line.quantity, editing });
  if (seen.quantity !== line.quantity || seen.editing !== editing) {
    setSeen({ quantity: line.quantity, editing });
    setQuantity(line.quantity);
  }

  function saveQuantity() {
    if (quantity < 1) {
      showToast({
        message: 'Kies een aantal van minstens 1. Wil je niets toekennen, kies dan "Niet toekennen".',
        variant: 'error',
        duration: 0,
      });
      return;
    }
    startTransition(async () => {
      const result = await unsentGuard.run(() => saveLineQuantityAction(line.id, quantity));
      if (result === UNSENT) return;
      if (!result.ok) {
        showToast({ message: result.error, variant: 'error', duration: 0 });
        return;
      }
      showToast({ message: result.message ?? 'Aantal opgeslagen.', variant: 'success' });
    });
  }

  function save(next: { lineStatus: DecisionLine['lineStatus'] }) {
    startTransition(async () => {
      const result = await unsentGuard.run(() => saveLineDecisionAction(line.id, {
        lineStatus: next.lineStatus,
        adminNote: note,
      }));
      if (result === UNSENT) return;
      if (!result.ok) {
        showToast({ message: result.error, variant: 'error', duration: 0 });
        return;
      }
      showToast({ message: result.message ?? 'Opgeslagen.', variant: 'success' });
    });
  }

  return (
    <li className="py-2.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {canStep ? (
            <span className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                disabled={pending || quantity <= 1}
                aria-label={`Minder: ${line.itemName}`}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-vtk-navy/25 text-lg font-medium text-vtk-navy transition hover:bg-vtk-navy/5 disabled:opacity-30"
              >
                −
              </button>
              <QuantityInput
                value={quantity}
                max={STEPPER_MAX}
                onChange={setQuantity}
                label={`Aantal: ${line.itemName}`}
              />
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.min(STEPPER_MAX, q + 1))}
                disabled={pending}
                aria-label={`Meer: ${line.itemName}`}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-vtk-navy text-lg font-medium text-vtk-on-emphasis transition hover:bg-vtk-ink disabled:opacity-30"
              >
                +
              </button>
              <span className={rejected ? 'text-vtk-muted line-through' : 'text-vtk-ink'}>{line.itemName}</span>
            </span>
          ) : (
            <span className={rejected ? 'text-vtk-muted line-through' : 'text-vtk-ink'}>
              {line.quantity}× {line.itemName}
            </span>
          )}
          {!line.inCatalogue ? (
            <span className="text-xs text-vtk-muted">(niet meer in catalogus)</span>
          ) : null}
          {/* Afgewezen staat al als pil rechts; hier enkel wat het team aan het
              aantal veranderde. */}
          {!rejected ? (
            <LineGrantBadge
              line={{ lineStatus: line.lineStatus, quantity: line.quantity, requestedQuantity: line.requestedQuantity }}
            />
          ) : null}
          {/* Dezelfde knop als "Nota bewaren": hij verschijnt pas zodra het
              aantal anders is dan wat er staat. */}
          {canStep && quantityDirty ? (
            <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={saveQuantity}>
              Aantal bewaren
            </Button>
          ) : null}
        </span>
        <span className="flex flex-wrap items-center gap-3">
          {rejected ? (
            <span className="rounded-full bg-vtk-paper-2 px-2 py-0.5 text-[11px] font-semibold text-vtk-navy">
              Niet toegekend
            </span>
          ) : line.available !== null ? (
            <span className={short ? 'font-semibold text-vtk-danger' : 'text-vtk-muted'}>
              {line.available} beschikbaar in deze periode
            </span>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant={rejected ? 'secondary' : 'ghost'}
            disabled={pending}
            onClick={() => save({ lineStatus: rejected ? 'APPROVED' : 'REJECTED' })}
          >
            {rejected ? 'Toch toekennen' : 'Niet toekennen'}
          </Button>
        </span>
      </div>

      {line.note ? (
        <p className="mt-0.5 text-xs italic text-vtk-body">
          <span className="font-semibold not-italic">Lid:</span> {line.note}
        </p>
      ) : null}

      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-vtk-muted">
          <span className="shrink-0 font-semibold text-vtk-ink">Logi:</span>
          {/* Zichtbaar kort, maar de naam draagt het item (U6): anders heet
              elk notaveld "Logi:" en weet een screenreader niet bij welke lijn. */}
          <input
            type="text"
            aria-label={`Logi-nota: ${line.itemName}`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={
              rejected ? 'Waarom niet toegekend?' : 'Bv. staat al klaar bij het rek'
            }
            className="h-8 min-w-0 flex-1 rounded-lg border border-vtk-navy/15 bg-vtk-field px-2.5 text-xs text-vtk-ink"
          />
        </label>
        {/* De knop verschijnt pas zodra er iets veranderd is: een knop die altijd
            staat te wachten, laat je twijfelen of je nog moet opslaan. */}
        {dirty ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() => save({ lineStatus: line.lineStatus })}
          >
            Nota bewaren
          </Button>
        ) : null}
      </div>
    </li>
  );
}
