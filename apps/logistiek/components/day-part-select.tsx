'use client';

import { useId } from 'react';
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
      className="h-10 rounded-lg border border-vtk-navy/15 bg-vtk-field px-2 text-sm text-vtk-ink"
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

const DATE_CLASS = 'h-10 min-w-0 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-vtk-ink';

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
  invalid = false,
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
  invalid?: boolean;
  /** Verplicht (U4). Als `aria-required` en niet als `required`: de browser
   *  zou anders zijn eigen ballon tonen in plaats van de melding van het formulier. */
  required?: boolean;
  /** Id van de foutmelding; het datumveld wijst ernaar zolang het ontbreekt (U5). */
  errorId?: string;
}) {
  const id = useId();
  return (
    <div className="grid gap-1 text-sm">
      <label htmlFor={id} className="font-medium text-vtk-ink">
        {label}
      </label>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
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
          className={invalid ? `${DATE_CLASS} border-vtk-danger! ring-1 ring-vtk-danger` : DATE_CLASS}
        />
        <DayPartSelect value={dayPart} onChange={onDayPartChange} locale={locale} label={partLabel} />
      </div>
    </div>
  );
}
