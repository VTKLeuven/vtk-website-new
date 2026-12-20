'use client';

import { useId, useState, useTransition } from 'react';
import { Button } from '@vtk/ui';
import { saveDepotLineAction, setDepotOrderedAction, setDepotWarehouseAction } from '@/app/actions/beheer';
import type { ActionResult } from '@/app/actions/uitleen';
import { useToast } from '@vtk/ui/toast';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { LineGrantBadge } from '@/components/grant-badge';
import { DepotLineStatus, depotLineState } from '@/components/depot-line-status';
import { LogisticsIcon } from '@/components/logistics-icon';
import { QuantityInput } from '@/components/quantity-input';

/**
 * De artikels uit het depot van de provincie op een aanvraag (D14), voor het
 * team. Per lijn: het aantal, toekennen of niet, een nota, de balie en het
 * vinkje "Besteld bij de provincie". Zelfde bediening als de materiaallijnen
 * (`line-decisions.tsx`), plus wat enkel bij de provincie hoort.
 *
 * De site bestelt niets bij de provincie: Logistiek doet dat op hun site, met
 * het account van VTK, en zet hier daarna het vinkje.
 */
export type DepotDecisionLine = {
  id: string;
  itemName: string;
  rentMagicId: string;
  model: string;
  itemUrl: string;
  quantity: number;
  requestedQuantity: number | null;
  maxPerCustomer: number | null;
  note: string | null;
  adminNote: string | null;
  lineStatus: 'REQUESTED' | 'APPROVED' | 'REJECTED';
  warehouse: string | null;
  warehouses: string[];
  orderedAt: Date | null;
  orderedLabel: string | null;
  /** Staat het artikel niet meer in de catalogus van de provincie? */
  missing: boolean;
};

export function DepotLines({
  lines,
  editable,
  approved,
}: {
  lines: DepotDecisionLine[];
  /** Zolang de aanvraag aangevraagd of goedgekeurd is. */
  editable: boolean;
  /** Bestellen kan pas na het goedkeuren. */
  approved: boolean;
}) {
  return (
    <ul className="mt-2 divide-y divide-vtk-navy/10">
      {lines.map((line) => (
        <DepotRow key={line.id} line={line} editable={editable} approved={approved} />
      ))}
    </ul>
  );
}

const STEPPER_MAX = 999;

function DepotRow({ line, editable, approved }: { line: DepotDecisionLine; editable: boolean; approved: boolean }) {
  const showToast = useToast();
  const warehouseId = useId();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState(line.adminNote ?? '');
  const [quantity, setQuantity] = useState(line.quantity);
  const [seen, setSeen] = useState(line.quantity);
  if (seen !== line.quantity) {
    setSeen(line.quantity);
    setQuantity(line.quantity);
  }
  const rejected = line.lineStatus === 'REJECTED';
  const ordered = line.orderedAt !== null;
  // Een besteld artikel ligt vast: eerst bij de provincie wijzigen, dan het
  // vinkje uit.
  const changeable = editable && !ordered;
  const max = line.maxPerCustomer ?? STEPPER_MAX;
  const dirty = note.trim() !== (line.adminNote ?? '').trim() || quantity !== line.quantity;

  function run(action: () => Promise<ActionResult>) {
    startTransition(async () => {
      const result = await unsentGuard.run(action);
      if (result === UNSENT) return;
      if (!result.ok) {
        showToast({ message: result.error, variant: 'error', duration: 0 });
        return;
      }
      showToast({ message: result.message ?? 'Opgeslagen.', variant: 'success' });
    });
  }

  const save = (lineStatus: DepotDecisionLine['lineStatus']) =>
    run(() => saveDepotLineAction(line.id, { quantity, lineStatus, adminNote: note }));

  return (
    <li className="py-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={rejected ? 'text-vtk-muted line-through' : 'font-medium text-vtk-ink'}>
              {line.quantity}× {line.itemName}
            </span>
            {!rejected ? (
              <LineGrantBadge
                line={{ lineStatus: line.lineStatus, quantity: line.quantity, requestedQuantity: line.requestedQuantity }}
              />
            ) : null}
            <DepotLineStatus state={depotLineState(line)} />
          </p>
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-vtk-muted">
            {line.model ? <span>{line.model}</span> : null}
            <span>Nr. {line.rentMagicId}</span>
            {line.maxPerCustomer ? <span>Hoogstens {line.maxPerCustomer} per keer</span> : null}
            {line.missing ? <span className="font-semibold text-vtk-danger">Niet meer in hun catalogus</span> : null}
          </p>
          <a
            href={line.itemUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-0.5 inline-flex min-h-6 items-center gap-1 text-xs font-medium text-vtk-ink underline underline-offset-2 hover:no-underline"
          >
            Op de site van de provincie
            <LogisticsIcon name="external" className="h-3 w-3 shrink-0" />
            <span className="sr-only"> (opent in een nieuw tabblad)</span>
          </a>
          {line.orderedLabel ? <p className="mt-0.5 text-xs text-vtk-muted">{line.orderedLabel}</p> : null}
        </div>

        {editable ? (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={warehouseId} className="text-xs font-medium text-vtk-muted">
              Balie
            </label>
            <select
              id={warehouseId}
              value={line.warehouse ?? ''}
              disabled={pending || ordered || rejected}
              onChange={(event) => run(() => setDepotWarehouseAction(line.id, event.target.value))}
              className="h-9 rounded-lg border border-vtk-navy/15 bg-vtk-field px-2 text-sm text-vtk-ink disabled:opacity-60"
            >
              <option value="">Kies een balie</option>
              {line.warehouses.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            {approved && !rejected ? (
              <Button
                type="button"
                size="sm"
                variant={ordered ? 'ghost' : 'primary'}
                disabled={pending}
                onClick={() => run(() => setDepotOrderedAction(line.id, !ordered))}
              >
                {ordered ? 'Niet besteld' : 'Besteld bij de provincie'}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {line.note ? (
        <p className="mt-1 text-xs italic text-vtk-body">
          <span className="font-semibold not-italic">Lid:</span> {line.note}
        </p>
      ) : null}

      {changeable ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {!rejected ? (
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
              <QuantityInput value={quantity} max={max} onChange={setQuantity} label={`Aantal: ${line.itemName}`} />
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.min(max, q + 1))}
                disabled={pending || quantity >= max}
                aria-label={`Meer: ${line.itemName}`}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-vtk-navy/25 text-lg font-medium text-vtk-navy transition hover:bg-vtk-navy/5 disabled:opacity-30"
              >
                +
              </button>
            </span>
          ) : null}
          <label className="flex min-w-[12rem] flex-1 items-center gap-2 text-xs text-vtk-muted">
            <span className="shrink-0 font-semibold text-vtk-ink">Logi:</span>
            <input
              type="text"
              aria-label={`Logi-nota: ${line.itemName}`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={rejected ? 'Waarom niet toegekend?' : 'Bv. Leuven had er geen, het wordt Asse'}
              className="h-8 min-w-0 flex-1 rounded-lg border border-vtk-navy/15 bg-vtk-field px-2.5 text-xs text-vtk-ink"
            />
          </label>
          {dirty ? (
            <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => save(line.lineStatus)}>
              Bewaren
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant={rejected ? 'secondary' : 'ghost'}
            disabled={pending}
            onClick={() => save(rejected ? 'APPROVED' : 'REJECTED')}
          >
            {rejected ? 'Toch toekennen' : 'Niet toekennen'}
          </Button>
        </div>
      ) : line.adminNote ? (
        <p className="mt-1 text-xs italic text-vtk-body">
          <span className="font-semibold not-italic">Logi:</span> {line.adminNote}
        </p>
      ) : null}
    </li>
  );
}
