'use client';

import { useId } from 'react';
import { fieldClass } from '@/components/kit';
import { DAY_PARTS, dayPartLabel } from '@/lib/uitleen';
import type { LogistiekLocale } from '@/lib/i18n-shared';

/**
 * Voormiddag, namiddag of avond naast een datum.
 *
 * Bewust optioneel en bewust geen uur: het uur spreekt het team af, en een
 * uurveld zou doen alsof de app openingsuren kent die ze niet kent. "Afhalen
 * dinsdagnamiddag" stond tot nu toe in een mail; nu staat het in de aanvraag.
 */
export function DayPartSelect({
  value,
  onChange,
  locale,
  label,
  name,
}: {
  value: string;
  onChange: (next: string) => void;
  locale: LogistiekLocale;
  /** Toegankelijke naam; het veld staat naast een datum zonder eigen opschrift. */
  label: string;
  name?: string;
}) {
  const en = locale === 'en';
  return (
    <select
      name={name}
      value={value}
      aria-label={label}
      onChange={(event) => onChange(event.target.value)}
      className={`${fieldClass} w-auto! pl-3!`}
    >
      <option value="">{en ? 'Time of day?' : 'Dagdeel?'}</option>
      {DAY_PARTS.map((part) => (
        <option key={part} value={part}>
          {dayPartLabel(part, locale)}
        </option>
      ))}
    </select>
  );
}

/**
 * Een datum met het dagdeel ernaast, zoals "Afhalen op" en "Klaarzetten tegen".
 *
 * Het opschrift is een `<label for>` op de datum alleen (U1). Het omvatte eerst
 * de datum én de keuzelijst, en dan las een screenreader de datum voor als
 * "Afhalen op Dagdeel?": de waarde van de keuzelijst lekte in de naam. De
 * keuzelijst heeft haar eigen naam via `dayPartLabel`.
 */
export function DateWithDayPart({
  label,
  date,
  onDateChange,
  min,
  dayPart,
  onDayPartChange,
  dayPartLabel: partLabel,
  locale,
  dataField,
  error = null,
  required = false,
  errorId,
}: {
  label: string;
  date: string;
  onDateChange: (next: string) => void;
  min?: string;
  dayPart: string;
  onDayPartChange: (next: string) => void;
  /** Toegankelijke naam van de keuzelijst ("Dagdeel afhalen"). */
  dayPartLabel: string;
  locale: LogistiekLocale;
  /** Waar `focusField` naartoe springt wanneer de datum ontbreekt. */
  dataField?: string;
  /** Wat er aan de datum ontbreekt; staat onder het veld, met een rode rand. */
  error?: string | null;
  /** Verplicht (U4). Als `aria-required` en niet als `required`: de browser
   *  zou anders zijn eigen ballon tonen in plaats van de melding van het formulier. */
  required?: boolean;
  /** Id van de foutmelding; het datumveld wijst ernaar zolang het ontbreekt (U5). */
  errorId?: string;
}) {
  const id = useId();
  const invalid = Boolean(error);
  return (
    <div className="kit-field">
      <label htmlFor={id} className="kit-field-label">
        {label}
      </label>
      {/* Onder elkaar zodra de datum anders afgekapt wordt (een scherm van 320px). */}
      <div className="flex flex-wrap gap-2">
        <input
          id={id}
          type="date"
          value={date}
          min={min || undefined}
          onChange={(e) => onDateChange(e.target.value)}
          data-field={dataField}
          aria-invalid={invalid || undefined}
          aria-required={required || undefined}
          aria-describedby={invalid ? errorId : undefined}
          className={`${fieldClass} w-auto! min-w-[9.5rem]! flex-1 ${invalid ? 'border-vtk-danger! ring-1 ring-vtk-danger' : ''}`}
        />
        <DayPartSelect value={dayPart} onChange={onDayPartChange} locale={locale} label={partLabel} />
      </div>
      {/* Een schermlezer hoort dit al via `errorId`, de melding bij de knop. */}
      {error ? (
        <p className="kit-field-error" aria-hidden>
          {error}
        </p>
      ) : null}
    </div>
  );
}
