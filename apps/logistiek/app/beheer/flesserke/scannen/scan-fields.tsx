'use client';

import type { MouseEvent, RefObject } from 'react';
import {
  expiryDigitsFromIso,
  formatExpiryDigits,
  formatExpiryLong,
  formatExpiryShort,
  nextExpiryDigits,
  parseExpiryDigits,
  stepScanQuantity,
} from '@/lib/flesserke-scan-entry';

/**
 * Een knop die de focus laat waar ze staat. Wie in het datumveld typt en op +
 * of "Zelfde als vorige" tikt, kan daarna meteen Enter drukken (en op een
 * telefoon blijft het toetsenbord open). Met Tab bereik je de knop gewoon.
 */
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

const chipClass =
  'inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vtk-ink';

/**
 * Het aantal: grote min- en plusknoppen rond een veld. Standaard 1; dezelfde
 * code nog eens scannen telt er één bij (in de scanner zelf), dus voor een
 * bak blikjes hoef je hier meestal niets te doen.
 */
export function QuantityStepper({
  value,
  onChange,
  inputRef,
  bumped,
}: {
  value: string;
  onChange: (next: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  /** Kort oplichten na een scan die er één bijtelde. */
  bumped: boolean;
}) {
  const stepButton =
    'grid h-12 w-12 shrink-0 place-items-center rounded-full border border-vtk-navy/20 bg-vtk-surface text-2xl font-semibold leading-none text-vtk-ink transition hover:border-vtk-navy/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vtk-ink';
  return (
    <div className="grid gap-1 text-sm">
      <span id="scan-quantity-label" className="font-medium text-vtk-ink">
        Aantal
      </span>
      <div role="group" aria-labelledby="scan-quantity-label" className="flex items-center gap-2">
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => onChange(String(stepScanQuantity(value, -1)))}
          aria-label="Eén minder"
          className={stepButton}
        >
          <span aria-hidden="true">−</span>
        </button>
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          aria-labelledby="scan-quantity-label"
          value={value}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 5))}
          onFocus={(event) => event.currentTarget.select()}
          className={`h-12 w-20 rounded-[12px] border border-vtk-navy/20 px-2 text-center text-xl font-semibold tabular-nums text-vtk-ink transition-colors duration-500 ${
            bumped ? 'bg-vtk-yellow text-vtk-on-yellow' : 'bg-vtk-field'
          }`}
        />
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => onChange(String(stepScanQuantity(value, 1)))}
          aria-label="Eén meer"
          className={stepButton}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
    </div>
  );
}

/**
 * De vervaldatum als cijfers: 150327 wordt 15/03/2027, 1503 de eerstvolgende
 * 15 maart. Het veld zet zelf de schuine strepen en toont eronder welke dag het
 * begreep. "Zelfde als vorige" neemt de laatste datum van deze sessie over, en
 * "Vervalt niet" is er voor borden en kuisgerief. Enter voegt toe.
 */
export function ExpiryField({
  digits,
  noExpiry,
  lastIso,
  today,
  onDigits,
  onNoExpiry,
  inputRef,
}: {
  digits: string;
  noExpiry: boolean;
  /** De laatste datum die in deze sessie toegevoegd werd. */
  lastIso: string | null;
  /** Vandaag in Brussel, `YYYY-MM-DD`. */
  today: string;
  onDigits: (next: string) => void;
  onNoExpiry: (next: boolean) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const parsed = parseExpiryDigits(digits, today);
  const invalid = !noExpiry && parsed.status === 'invalid';
  const past = !noExpiry && parsed.status === 'valid' && parsed.iso < today;

  // Wat de server krijgt: de dag die het veld begreep, of de ruwe cijfers zodat
  // hij "ongeldig" kan zeggen in plaats van "leeg".
  const submitted = parsed.status === 'valid' ? parsed.iso : digits;

  const hint = noExpiry
    ? 'Vervalt niet: deze lading gaat als laatste op.'
    : parsed.status === 'valid'
      ? `Vervalt op ${formatExpiryLong(parsed.iso)}${parsed.yearGuessed ? ' (jaar zelf gekozen)' : ''}.${past ? ' Die dag is al voorbij.' : ''}`
      : invalid
        ? 'Die dag bestaat niet. Typ dag, maand en jaar, bv. 150327.'
        : 'Typ 150327 voor 15/03/2027. Zonder jaar (1503) wordt het de eerstvolgende 15 maart.';

  return (
    <div className="grid gap-2 text-sm">
      <label htmlFor="scan-expiry" className="font-medium text-vtk-ink">
        Vervaldatum
      </label>
      <input
        ref={inputRef}
        id="scan-expiry"
        type="text"
        inputMode="numeric"
        enterKeyHint="done"
        autoComplete="off"
        spellCheck={false}
        placeholder={noExpiry ? 'vervalt niet' : 'dd/mm/jj'}
        value={noExpiry ? '' : formatExpiryDigits(digits)}
        onChange={(event) => {
          const next = nextExpiryDigits(noExpiry ? '' : digits, event.target.value);
          // Een datum typen betekent dat het wel vervalt.
          if (noExpiry && next) onNoExpiry(false);
          onDigits(next);
        }}
        aria-invalid={invalid ? true : undefined}
        aria-describedby="scan-expiry-hint"
        className={`h-12 w-full max-w-[12rem] rounded-[12px] border bg-vtk-field px-3 text-xl font-semibold tabular-nums tracking-wide text-vtk-ink placeholder:font-normal placeholder:text-vtk-muted ${
          invalid ? 'border-vtk-danger-line' : 'border-vtk-navy/20'
        }`}
      />
      <input type="hidden" name="expiryDate" value={noExpiry ? '' : submitted} />
      {noExpiry ? <input type="hidden" name="noExpiry" value="on" /> : null}
      <p
        id="scan-expiry-hint"
        className={`text-sm ${invalid || past ? 'text-vtk-danger' : parsed.status === 'valid' ? 'text-vtk-ink' : 'text-vtk-muted'}`}
      >
        {hint}
      </p>
      <div className="flex flex-wrap gap-2">
        {lastIso ? (
          <button
            type="button"
            onMouseDown={keepFocus}
            onClick={() => {
              onNoExpiry(false);
              onDigits(expiryDigitsFromIso(lastIso));
            }}
            className={`${chipClass} border-vtk-navy/20 bg-vtk-surface text-vtk-ink hover:border-vtk-navy/50`}
          >
            Zelfde als vorige ({formatExpiryShort(lastIso)})
          </button>
        ) : null}
        <button
          type="button"
          onMouseDown={keepFocus}
          aria-pressed={noExpiry}
          onClick={() => onNoExpiry(!noExpiry)}
          className={`${chipClass} ${
            noExpiry
              ? 'border-vtk-ink bg-vtk-navy text-vtk-on-emphasis'
              : 'border-vtk-navy/20 bg-vtk-surface text-vtk-ink hover:border-vtk-navy/50'
          }`}
        >
          Vervalt niet
        </button>
      </div>
    </div>
  );
}
