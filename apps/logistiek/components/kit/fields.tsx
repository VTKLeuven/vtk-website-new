import type { ComponentProps, ReactNode } from 'react';
import { LogisticsIcon, type IconName } from '@/components/logistics-icon';
import { QuantityInput } from '@/components/quantity-input';

/**
 * Formuliervelden: één hoogte, één rand, het label erboven en hoogstens één
 * korte regel uitleg eronder.
 *
 * Voor een controlled veld is dit gewoon markup; gebruik het binnen een
 * clientcomponent. `QuantityStepper` heeft een callback en hoort daar altijd.
 */

/** De klasse van elk tekstveld, elke keuzelijst en elk tekstvak. */
export const fieldClass = 'kit-input';

/** Velden naast elkaar zolang er plaats is, anders onder elkaar. */
export function FieldGrid({ children }: { children: ReactNode }) {
  return <div className="kit-fields">{children}</div>;
}

/**
 * Een veld met zijn label. De bediening zit in het `<label>`, dus een `id` is
 * niet nodig. Voor een groep keuzes (radio's, voertuigen) gebruik je
 * `FieldSet`: een label hoort bij precies één bediening.
 */
export function Field({
  label,
  optional,
  hint,
  error,
  span,
  children,
}: {
  label: ReactNode;
  /** "optioneel", klein achter het label. */
  optional?: string;
  hint?: ReactNode;
  error?: ReactNode;
  span?: 'full';
  children: ReactNode;
}) {
  return (
    <div className="kit-field" data-span={span}>
      <label className="grid gap-1.5">
        <span className="kit-field-label">
          {label}
          {optional ? (
            <>
              {' '}
              <small>({optional})</small>
            </>
          ) : null}
        </span>
        {children}
      </label>
      {error ? <p className="kit-field-error">{error}</p> : null}
      {hint ? <p className="kit-field-hint">{hint}</p> : null}
    </div>
  );
}

export function FieldSet({
  legend,
  hint,
  span,
  children,
}: {
  legend: ReactNode;
  hint?: ReactNode;
  span?: 'full';
  children: ReactNode;
}) {
  return (
    <fieldset className="kit-field" data-span={span}>
      <legend className="kit-field-label mb-1.5">{legend}</legend>
      {children}
      {hint ? <p className="kit-field-hint">{hint}</p> : null}
    </fieldset>
  );
}

/** De knoppen onderaan een formulier. */
export function FormActions({ children }: { children: ReactNode }) {
  return <div className="kit-form-actions">{children}</div>;
}

export function Choices({ children }: { children: ReactNode }) {
  return <div className="kit-choices">{children}</div>;
}

/** Een keuze als tegel: een radio of een vakje, met een icoon en een regel uitleg. */
export function Choice({
  icon,
  title,
  note,
  ...input
}: { icon: IconName; title: ReactNode; note?: ReactNode } & Omit<ComponentProps<'input'>, 'title' | 'className'>) {
  return (
    <label className="kit-choice">
      <input type="radio" {...input} />
      <span className="kit-tile" aria-hidden>
        <LogisticsIcon name={icon} className="h-6 w-6" />
      </span>
      <span className="min-w-0">
        <span className="kit-choice-title">{title}</span>
        {note ? <span className="kit-choice-note">{note}</span> : null}
      </span>
      <span className="kit-choice-mark" aria-hidden>
        <LogisticsIcon name="check" className="h-3 w-3" strokeWidth={3} />
      </span>
    </label>
  );
}

/** Min, het aantal, plus. Het veld blijft de snelle weg voor dertig stuks. */
export function QuantityStepper({
  value,
  max,
  min = 0,
  onChange,
  name,
  en = false,
  disabled = false,
}: {
  value: number;
  max: number;
  min?: number;
  onChange: (next: number) => void;
  /** De naam van het artikel, voor de namen van de drie bedieningen. */
  name: string;
  en?: boolean;
  disabled?: boolean;
}) {
  return (
    <span className="kit-stepper" data-active={value > 0 ? 'true' : undefined}>
      <button
        type="button"
        className="kit-stepper-button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={disabled || value <= min}
        aria-label={`${en ? 'Fewer' : 'Minder'}: ${name}`}
      >
        <LogisticsIcon name="minus" className="h-4 w-4" strokeWidth={2.2} />
      </button>
      <QuantityInput
        value={value}
        max={max}
        onChange={onChange}
        label={`${en ? 'Number' : 'Aantal'}: ${name}`}
        disabled={disabled}
        className="!h-8 !w-12"
      />
      <button
        type="button"
        className="kit-stepper-button"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={disabled || value >= max}
        aria-label={`${en ? 'More' : 'Meer'}: ${name}`}
      >
        <LogisticsIcon name="plus" className="h-4 w-4" strokeWidth={2.2} />
      </button>
    </span>
  );
}

/** Aan of uit, meteen bewaard. Het label staat ernaast, met `labelledBy`. */
export function Switch({
  checked,
  labelledBy,
  ...button
}: { checked: boolean; labelledBy: string } & Omit<
  ComponentProps<'button'>,
  'className' | 'role' | 'aria-checked' | 'children'
>) {
  return (
    <button
      type="button"
      {...button}
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      className="kit-switch"
    />
  );
}

/**
 * Een vakje met zijn zin, en eventueel één regel uitleg eronder. Voor een
 * bijkomende vraag in een formulier ("Terugrit nodig"). Is het vakje de keuze
 * zelf (welk voertuig), gebruik dan `Choice`; bewaart het meteen, dan `Switch`.
 */
export function CheckRow({
  label,
  note,
  ...input
}: { label: ReactNode; note?: ReactNode } & Omit<ComponentProps<'input'>, 'type' | 'className'>) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 py-0.5 text-sm">
      <input type="checkbox" {...input} className="mt-px h-5 w-5 shrink-0 accent-vtk-navy" />
      <span className="grid gap-0.5">
        <span className="font-medium text-vtk-ink">{label}</span>
        {note ? <span className="text-[12.5px] leading-snug text-vtk-muted">{note}</span> : null}
      </span>
    </label>
  );
}

/** Iets dat je al koos, met een kruisje om het weer weg te halen. Hoort in een `<ul>`. */
export function RemovableChip({
  children,
  label,
  srLabel,
  onRemove,
}: {
  children: ReactNode;
  /** De tooltip van het kruisje. */
  label: string;
  /** Met de naam erbij, voor een screenreader. */
  srLabel: string;
  onRemove: () => void;
}) {
  return (
    <li className="flex min-h-8 items-center gap-1.5 rounded-full bg-vtk-paper-2 pl-3 pr-1 text-[13px] font-medium text-vtk-ink">
      {children}
      <button
        type="button"
        onClick={onRemove}
        title={label}
        aria-label={srLabel}
        className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-vtk-muted transition hover:bg-vtk-surface hover:text-vtk-danger"
      >
        <LogisticsIcon name="close" className="h-3 w-3" strokeWidth={2.4} />
      </button>
    </li>
  );
}
