'use client';

import { useState, useTransition } from 'react';
import { saveLineDecisionAction, saveLineQuantityAction } from '@/app/actions/beheer';
import { useToast } from '@vtk/ui/toast';
import { TheokotDrawing } from '@/components/theokot-drawing';
import type { Owner } from '@/lib/owner';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { ActionButton, IconButton, Meta, QuantityStepper, Tag } from '@/components/kit';
import { LineGrantBadge } from '@/components/grant-badge';
import { useEditing } from './editing-context';
import { LineList, LineNote, LineRow, LineStock } from './line-row';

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
  /** Wie dit artikel in die periode vasthoudt, zodra het te weinig is. */
  holders?: Array<{ id: string; label: string; quantity: number }>;
  photo?: string | null;
  categoryName?: string | null;
};

export function LineDecisions({
  owner = 'LOGISTIEK',
  lines,
  label,
  quantityEditable = false,
  settled = false,
}: {
  /** Van wie het materiaal is: een item van het Theokot heeft een eigen tekening. */
  owner?: Owner;
  lines: DecisionLine[];
  label: string;
  /** Afgehandeld: de server neemt geen beslissing of nota meer aan. */
  settled?: boolean;
  /** Enkel zolang de aanvraag open of goedgekeurd is en er nog niet betaald is. */
  quantityEditable?: boolean;
}) {
  return (
    <LineList label={label}>
      {lines.map((line) => (
        <DecisionRow key={line.id} owner={owner} line={line} quantityEditable={quantityEditable} settled={settled} />
      ))}
    </LineList>
  );
}

/** Een aantal moet een tikfout overleven, geen voorraad: die controle doet de server. */
const STEPPER_MAX = 9999;

function DecisionRow({
  owner,
  line,
  quantityEditable,
  settled,
}: {
  owner: Owner;
  line: DecisionLine;
  quantityEditable: boolean;
  settled: boolean;
}) {
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState(line.adminNote ?? '');
  const [quantity, setQuantity] = useState(line.quantity);
  const rejected = line.lineStatus === 'REJECTED';
  const dirty = note.trim() !== (line.adminNote ?? '').trim();
  const quantityDirty = quantity !== line.quantity;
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
    <LineRow
      photo={line.photo}
      drawing={
        owner === 'THEOKOT' ? <TheokotDrawing name={line.itemName} categoryName={line.categoryName} /> : undefined
      }
      categoryName={line.categoryName}
      title={canStep ? line.itemName : `${line.quantity}× ${line.itemName}`}
      struck={rejected}
      tint={rejected ? 'danger' : undefined}
      tags={
        rejected ? (
          <Tag tone="danger">Niet toegekend</Tag>
        ) : (
          <LineGrantBadge
            line={{ lineStatus: line.lineStatus, quantity: line.quantity, requestedQuantity: line.requestedQuantity }}
          />
        )
      }
      meta={
        line.note || !line.inCatalogue || (!rejected && line.holders?.length) ? (
          <>
            {!line.inCatalogue ? <Meta icon="hide">Niet meer in de catalogus</Meta> : null}
            {rejected
              ? null
              : line.holders?.map((holder) => (
                  <Meta key={holder.id} icon="reservation" tone="danger">
                    {holder.label} houdt er {holder.quantity} vast
                  </Meta>
                ))}
            {line.note ? (
              <Meta icon="person" label="Nota van het lid">
                {line.note}
              </Meta>
            ) : null}
          </>
        ) : null
      }
      amount={
        <>
          {canStep ? (
            <QuantityStepper
              value={quantity}
              min={1}
              max={STEPPER_MAX}
              onChange={setQuantity}
              name={line.itemName}
              disabled={pending}
            />
          ) : null}
          {line.available !== null ? (
            <LineStock available={line.available} quantity={quantity} counts={!rejected} period />
          ) : null}
          {/* Pas zichtbaar zodra het aantal anders is dan wat er staat. */}
          {canStep && quantityDirty ? (
            <ActionButton size="small" variant="yellow" disabled={pending} onClick={saveQuantity}>
              Aantal bewaren
            </ActionButton>
          ) : null}
        </>
      }
      note={
        settled ? (
          line.adminNote ? (
            <Meta icon="note" label={`Nota van ${owner === 'THEOKOT' ? 'het Theokot' : 'Logistiek'}`}>
              {line.adminNote}
            </Meta>
          ) : null
        ) : (
          <LineNote
            // De knop verschijnt pas zodra er iets veranderd is: een knop die altijd
            // staat te wachten, laat je twijfelen of je nog moet opslaan.
            after={
              dirty ? (
                <ActionButton
                  size="small"
                  variant="yellow"
                  disabled={pending}
                  onClick={() => save({ lineStatus: line.lineStatus })}
                >
                  Nota bewaren
                </ActionButton>
              ) : null
            }
          >
            {/* De naam draagt het item (U6): anders weet een screenreader niet bij
                welke lijn het notaveld hoort. */}
            <input
              type="text"
              aria-label={`${owner === 'THEOKOT' ? 'Nota van het Theokot' : 'Logi-nota'}: ${line.itemName}`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={rejected ? 'Waarom niet toegekend?' : 'Nota bij deze lijn'}
              className="kit-input"
              data-size="small"
            />
          </LineNote>
        )
      }
      actions={
        settled ? null : (
          <IconButton
            icon={rejected ? 'undo' : 'close'}
            tone={rejected ? undefined : 'danger'}
            label={rejected ? 'Toch toekennen' : 'Niet toekennen'}
            srLabel={`${rejected ? 'Toch toekennen' : 'Niet toekennen'}: ${line.itemName}`}
            disabled={pending}
            onClick={() => save({ lineStatus: rejected ? 'APPROVED' : 'REJECTED' })}
          />
        )
      }
    />
  );
}
