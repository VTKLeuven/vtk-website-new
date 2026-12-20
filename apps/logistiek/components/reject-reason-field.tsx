'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { SaveState } from '@vtk/ui/save-state';

/**
 * Het redenveld bij Afwijzen, voor een aanvraag en voor een rit (U4, U5).
 *
 * Verplicht, maar met `aria-required` en niet met `required`: de browser zou
 * dan zelf een ballon tonen in plaats van de melding hieronder, en die ballon
 * verdwijnt bij de eerste klik. De server weigert een lege reden
 * (`NOTE_REQUIRED`); dan krijgt het veld `aria-invalid`, wijst de melding naar
 * het veld en springt de cursor erin. De rode toast van `SaveForm` blijft:
 * die zegt dat het niet gelukt is, dit zegt waar.
 *
 * Wie daarna begint te typen, ziet de rode rand verdwijnen.
 */
export function RejectReasonField({
  state,
  message,
  placeholder,
}: {
  state: SaveState;
  /** Wat er onder het veld staat wanneer de reden ontbrak. */
  message: string;
  placeholder?: string;
}) {
  const id = useId();
  const errorId = `${id}-fout`;
  const inputRef = useRef<HTMLInputElement>(null);
  const missing = state.status === 'error' && state.code === 'NOTE_REQUIRED';
  // Per weigering één keer: na typen is de fout voorbij, ook al is de state
  // van het formulier nog dezelfde.
  const [dismissed, setDismissed] = useState<SaveState | null>(null);
  const invalid = missing && dismissed !== state;

  useEffect(() => {
    if (missing) inputRef.current?.focus();
  }, [missing, state]);

  return (
    <div className="grid gap-1 text-sm">
      <label htmlFor={id} className="text-vtk-muted">
        Reden (verplicht, zichtbaar voor het lid)
      </label>
      <input
        ref={inputRef}
        id={id}
        type="text"
        name="adminNote"
        aria-required="true"
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined}
        onChange={() => {
          if (invalid) setDismissed(state);
        }}
        placeholder={placeholder}
        className={`h-10 rounded-lg border bg-vtk-field px-3 text-vtk-ink ${
          invalid ? 'border-vtk-danger ring-1 ring-vtk-danger' : 'border-vtk-navy/15'
        }`}
      />
      {invalid ? (
        <p id={errorId} className="text-xs font-medium text-vtk-danger">
          {message}
        </p>
      ) : null}
    </div>
  );
}
