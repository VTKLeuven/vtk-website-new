'use client';

import { useState, useTransition } from 'react';
import { previewShiftAction, shiftReservationDatesAction } from '@/app/actions/beheer';
import { SaveForm } from '@/components/ui/save-form';
import { InfoTip } from '@vtk/ui/info-tip';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import {
  ActionButton,
  DateTile,
  Field,
  fieldClass,
  Group,
  GroupTitle,
  IconLink,
  Meta,
  Panel,
  Row,
} from '@/components/kit';
import { tileDay } from '@/lib/kit-dates';

/**
 * Twee aanvragen die om hetzelfde materiaal vechten, en de knoppen om ze uit
 * elkaar te schuiven.
 *
 * Afwijzen was tot nu toe het enige antwoord, terwijl twee aanvragen vaak samen
 * passen na een dag schuiven. Daarom staat hier van beide aanvragen de periode,
 * wie er eerst was, en per aanvraag een datumveld met een "past dit?"-knop.
 *
 * Schuiven mailt de aanvrager (A9), dus de twee partijen weten het zonder dat
 * iemand een mail moet typen.
 */
const SHIFT_ERRORS = {
  DATE_INVALID: 'Kies twee geldige datums.',
  DATE_ORDER: 'De terugbrengdatum ligt voor de afhaaldatum.',
  NOT_FOUND: 'Aanvraag niet gevonden.',
  LOCKED: 'Deze aanvraag kan niet meer verschoven worden.',
  UNCHANGED: 'Die datums staan er al.',
};

export type ConflictLine = {
  itemName: string;
  requested: number;
  available: number;
};

export type ConflictParty = {
  id: string;
  label: string;
  requester: string;
  pickupDate: string;
  returnDate: string;
  /** Wie het eerst indiende; dat is wat het team als argument gebruikt. */
  requestedAtLabel: string;
  /** Hoeveel stuks van de betwiste items deze aanvraag vasthoudt. */
  holding?: string;
  self?: boolean;
};

function ShiftForm({ party }: { party: ConflictParty }) {
  const [pickup, setPickup] = useState(party.pickupDate);
  const [ret, setRet] = useState(party.returnDate);
  const [preview, setPreview] = useState<{ fits: boolean; detail: string } | null>(null);
  const [checking, startChecking] = useTransition();

  function check() {
    startChecking(async () => {
      const result = await unsentGuard.run(() => previewShiftAction(party.id, pickup, ret));
      if (result === UNSENT) return;
      setPreview(result.ok ? { fits: result.fits, detail: result.detail } : { fits: false, detail: result.error });
    });
  }

  return (
    <SaveForm
      action={shiftReservationDatesAction}
      submitLabel="Verschuiven"
      savingLabel="Bezig..."
      savedMessage="Datums verschoven; de aanvrager kreeg een mail."
      errorMessages={SHIFT_ERRORS}
      submitVariant="ghost"
      className="grid gap-3"
      footer={({ submitButton }) => (
        <div className="flex flex-wrap items-end gap-2.5">
          <input type="hidden" name="reservationId" value={party.id} />
          <div className="min-w-0 flex-[1_1_150px] sm:max-w-[190px]">
            <Field label="Afhalen">
              <input
                type="date"
                name="pickupDate"
                value={pickup}
                onChange={(event) => {
                  setPickup(event.target.value);
                  setPreview(null);
                }}
                className={fieldClass}
                data-size="small"
              />
            </Field>
          </div>
          <div className="min-w-0 flex-[1_1_150px] sm:max-w-[190px]">
            <Field label="Terugbrengen">
              <input
                type="date"
                name="returnDate"
                value={ret}
                onChange={(event) => {
                  setRet(event.target.value);
                  setPreview(null);
                }}
                className={fieldClass}
                data-size="small"
              />
            </Field>
          </div>
          <ActionButton variant="light" onClick={check} disabled={checking}>
            {checking ? 'Nakijken...' : 'Past dit?'}
          </ActionButton>
          {submitButton}
        </div>
      )}
    >
      {/* Blijft staan voor de screenreader; leeg neemt ze geen plaats in. */}
      <div aria-live="polite" className="empty:hidden">
        {preview ? (
          <Meta icon={preview.fits ? 'check' : 'alert'} tone={preview.fits ? undefined : 'warn'} strong={preview.fits}>
            {preview.detail}
          </Meta>
        ) : null}
      </div>
    </SaveForm>
  );
}

export function ConflictPanel({
  lines,
  parties,
}: {
  lines: ConflictLine[];
  parties: ConflictParty[];
}) {
  return (
    <Group labelledBy="botsing">
      <GroupTitle
        id="botsing"
        title="Botst met een andere aanvraag"
        info={
          <InfoTip label="Wat je aan een botsing kan doen">
            <p>
              Goedkeuren kan pas wanneer het past. Verschuif de periode van een van beide aanvragen; de aanvrager krijgt
              daar automatisch bericht van.
            </p>
          </InfoTip>
        }
      />
      <Panel>
        {parties.map((party) => (
          <Row
            key={party.id}
            lead={
              <DateTile day={tileDay(new Date(`${party.pickupDate}T00:00:00Z`), 'nl', { dateOnly: true, top: 'month' })} />
            }
            title={party.self ? 'Deze aanvraag' : party.label}
            meta={
              <>
                {party.self ? (
                  lines.map((line) => (
                    <Meta key={line.itemName} icon="material" tone="danger">
                      {line.requested}× {line.itemName} gevraagd, {line.available} vrij
                    </Meta>
                  ))
                ) : (
                  <>
                    <Meta icon="person">{party.requester}</Meta>
                    {party.holding ? <Meta icon="material">{party.holding}</Meta> : null}
                  </>
                )}
                <Meta icon="clock">ingediend {party.requestedAtLabel}</Meta>
              </>
            }
            actions={
              party.self ? undefined : (
                <IconLink
                  icon="forward"
                  href={`/beheer/aanvragen/${party.id}`}
                  label="Aanvraag openen"
                  srLabel={`Aanvraag openen: ${party.label}`}
                />
              )
            }
            below={<ShiftForm party={party} />}
          />
        ))}
      </Panel>
    </Group>
  );
}
