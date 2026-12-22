'use client';

import { useId, useState, useTransition } from 'react';
import { saveDepotLineAction, setDepotOrderedAction, setDepotWarehouseAction } from '@/app/actions/beheer';
import type { ActionResult } from '@/app/actions/uitleen';
import { useToast } from '@vtk/ui/toast';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { ActionButton, IconAnchor, IconButton, Meta, QuantityStepper } from '@/components/kit';
import { LineGrantBadge } from '@/components/grant-badge';
import { DepotLineStatus, depotLineState } from '@/components/depot-line-status';
import { LineList, LineNote, LineRow } from './line-row';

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
  photo?: string | null;
  categoryName?: string | null;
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
    <LineList label="Uit het depot (provincie)">
      {lines.map((line) => (
        <DepotRow key={line.id} line={line} editable={editable} approved={approved} />
      ))}
    </LineList>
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
    <LineRow
      photo={line.photo}
      categoryName={line.categoryName}
      title={changeable && !rejected ? line.itemName : `${line.quantity}× ${line.itemName}`}
      struck={rejected}
      tint={rejected ? 'danger' : undefined}
      tags={
        rejected ? null : (
          <LineGrantBadge
            line={{ lineStatus: line.lineStatus, quantity: line.quantity, requestedQuantity: line.requestedQuantity }}
          />
        )
      }
      meta={
        <>
          {line.missing ? (
            <Meta icon="alert" tone="danger">
              Niet meer in hun catalogus
            </Meta>
          ) : null}
          {line.model ? <Meta icon="material">{line.model}</Meta> : null}
          <Meta icon="hash">Nr. {line.rentMagicId}</Meta>
          {line.maxPerCustomer ? <Meta>Hoogstens {line.maxPerCustomer} per keer</Meta> : null}
          {line.note ? (
            <Meta icon="person" label="Nota van het lid">
              {line.note}
            </Meta>
          ) : null}
        </>
      }
      amount={
        <>
          {changeable && !rejected ? (
            <QuantityStepper
              value={quantity}
              min={1}
              max={max}
              onChange={setQuantity}
              name={line.itemName}
              disabled={pending}
            />
          ) : null}
          <DepotLineStatus state={depotLineState(line)} />
        </>
      }
      note={
        changeable ? (
          <LineNote
            after={
              dirty ? (
                <ActionButton
                  size="small"
                  variant="yellow"
                  disabled={pending}
                  onClick={() => save(line.lineStatus)}
                >
                  Bewaren
                </ActionButton>
              ) : null
            }
          >
            <input
              type="text"
              aria-label={`Logi-nota: ${line.itemName}`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={rejected ? 'Waarom niet toegekend?' : 'Nota bij deze lijn'}
              className="kit-input"
              data-size="small"
            />
          </LineNote>
        ) : line.adminNote ? (
          <Meta icon="note" label="Nota van Logistiek">
            {line.adminNote}
          </Meta>
        ) : null
      }
      actions={
        <>
          <IconAnchor
            icon="external"
            href={line.itemUrl}
            target="_blank"
            rel="noreferrer"
            label="Op de site van de provincie"
            srLabel={`Op de site van de provincie: ${line.itemName} (opent in een nieuw tabblad)`}
          />
          {changeable ? (
            <IconButton
              icon={rejected ? 'undo' : 'close'}
              tone={rejected ? undefined : 'danger'}
              label={rejected ? 'Toch toekennen' : 'Niet toekennen'}
              srLabel={`${rejected ? 'Toch toekennen' : 'Niet toekennen'}: ${line.itemName}`}
              disabled={pending}
              onClick={() => save(rejected ? 'APPROVED' : 'REJECTED')}
            />
          ) : null}
        </>
      }
      below={
        (editable && !rejected) || line.orderedLabel ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13.5px]">
            {editable && !rejected ? (
              <span className="flex items-center gap-2">
                <label htmlFor={warehouseId} className="font-medium text-vtk-muted">
                  Balie
                </label>
                <select
                  id={warehouseId}
                  value={line.warehouse ?? ''}
                  disabled={pending || ordered}
                  onChange={(event) => run(() => setDepotWarehouseAction(line.id, event.target.value))}
                  className="kit-input !w-auto"
                  data-size="small"
                >
                  <option value="">Kies een balie</option>
                  {line.warehouses.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </span>
            ) : null}
            {editable && approved && !rejected ? (
              <ActionButton
                size="small"
                variant={ordered ? 'light' : 'yellow'}
                icon={ordered ? 'undo' : 'check'}
                disabled={pending}
                onClick={() => run(() => setDepotOrderedAction(line.id, !ordered))}
              >
                {ordered ? 'Niet besteld' : 'Besteld bij de provincie'}
              </ActionButton>
            ) : null}
            {line.orderedLabel ? <span className="text-vtk-muted">{line.orderedLabel}</span> : null}
          </div>
        ) : null
      }
    />
  );
}
