'use client';

import { useState, type ReactNode, type Ref } from 'react';
import {
  ActionButton,
  Count,
  fieldClass,
  IconButton,
  Meta,
  MetaLine,
  Notice,
  RoundGroup,
  Tag,
} from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { formatDateTime } from '@/lib/uitleen';
import { catalogCopy } from './catalog-copy';

/**
 * Wat de aanvraagformulieren (materiaal, flesserke, transport) delen: de twee
 * kolommen, het concept bovenaan, "Jouw aanvraag" ernaast en de fout bij de
 * indienknop. De velden zelf zijn van elk formulier.
 */

/**
 * Het formulier links, wat je koos rechts. Twee kolommen op de breedte van dit
 * blok en niet van het venster: hetzelfde formulier staat ook in de smallere
 * beheerkolom en op de pagina van een aanvraag.
 */
export function RequestColumns({ children }: { children: ReactNode }) {
  return (
    <div className="@container/form">
      <div className="grid gap-[22px] @4xl/form:grid-cols-[minmax(0,1fr)_350px]">{children}</div>
    </div>
  );
}

/**
 * De linkerkolom. De scrollmarge houdt een veld waar je met Tab op landt, weg van
 * onder de kleverige kop en de balk van `SummaryBar`.
 *
 * `onEdit` krijgt de naam (`data-field`) van het veld waar iemand iets wijzigt,
 * zodat de melding "vul dit in" verdwijnt zodra dat gebeurt.
 */
export function RequestMain({ onEdit, children }: { onEdit?: (name: string) => void; children: ReactNode }) {
  return (
    <div
      className="grid min-w-0 content-start gap-[22px] [&_:is(a,button,input,select,textarea)]:scroll-my-24"
      onChange={(event) => {
        const target = event.target as HTMLElement;
        const field =
          target.closest<HTMLElement>('[data-field]') ??
          target.closest('.kit-field')?.querySelector<HTMLElement>('[data-field]');
        if (field?.dataset.field) onEdit?.(field.dataset.field);
      }}
    >
      {children}
    </div>
  );
}

/**
 * Er staat nog een half ingevulde aanvraag in deze browser. Bewust een keuze en
 * geen automatisch herstel: een formulier dat zichzelf invult met iets van vorige
 * week is verwarrender dan een leeg formulier.
 */
export function DraftNotice({
  title,
  savedAt,
  onRestore,
  onDiscard,
  locale,
}: {
  title: string;
  savedAt: Date | null;
  onRestore: () => void;
  onDiscard: () => void;
  locale: 'nl' | 'en';
}) {
  const en = locale === 'en';
  return (
    <Notice
      tone="info"
      icon="edit"
      title={title}
      action={
        <RoundGroup>
          <ActionButton size="small" onClick={onRestore}>
            {en ? 'Continue' : 'Verder werken'}
          </ActionButton>
          <ActionButton size="small" variant="light" onClick={onDiscard}>
            {en ? 'Discard' : 'Weggooien'}
          </ActionButton>
        </RoundGroup>
      }
    >
      {savedAt ? `${en ? 'Saved' : 'Bewaard op'} ${formatDateTime(savedAt, locale)}` : null}
    </Notice>
  );
}

/** De melding bij de indienknop; het veld dat ontbreekt, wijst naar deze `id` (U5). */
export function FormError({ id, children }: { id: string; children: ReactNode }) {
  if (!children) return null;
  return (
    <div id={id}>
      <Notice size="small" tone="danger" role="alert">
        {children}
      </Notice>
    </div>
  );
}

/**
 * "Jouw aanvraag": wat je koos, wanneer, en de indienknop.
 *
 * Het paneel past binnen het scherm en scrollt vanbinnen, met `footer` vast
 * onderaan. Kleverig alleen volstond niet: bij een aanvraag met veel
 * verschillende items wordt het paneel zelf hoger dan het venster, en dan blijft
 * "Wijzigingen opslaan" onder de onderrand hangen. Je moest dan de hele catalogus
 * doorscrollen om bij je eigen opslaanknop te raken.
 */
export function RequestSummary({
  ref,
  count,
  period,
  footer,
  locale,
  children,
}: {
  ref?: Ref<HTMLElement>;
  count: number;
  period: string | null;
  footer: ReactNode;
  locale: 'nl' | 'en';
  children: ReactNode;
}) {
  return (
    <aside
      ref={ref}
      className="kit-card flex scroll-mt-24 flex-col self-start outline-none @4xl/form:sticky @4xl/form:top-[calc(var(--vtk-header-height)+16px)] @4xl/form:max-h-[calc(100dvh-var(--vtk-header-height)-32px)]"
      data-field="items"
      tabIndex={-1}
    >
      <div className="grid shrink-0 gap-1.5 border-b border-vtk-navy/10 pb-3.5">
        <h2 className="kit-card-title">
          {locale === 'en' ? 'Your request' : 'Jouw aanvraag'}
          {count > 0 ? <Count>{count}</Count> : null}
        </h2>
        {period ? (
          <MetaLine>
            <Meta icon="event" strong>
              {period}
            </Meta>
          </MetaLine>
        ) : null}
      </div>
      {/* `min-h-0` hoort erbij: zonder dat weigert een flex-item kleiner te worden
          dan zijn inhoud en scrollt hier niets. */}
      <div className="grid min-h-0 flex-1 content-start gap-4 pt-3.5 @4xl/form:-mr-3 @4xl/form:overflow-y-auto @4xl/form:pr-3">
        {children}
      </div>
      <div className="grid shrink-0 gap-3 pt-4">{footer}</div>
    </aside>
  );
}

/**
 * Smal staat "Jouw aanvraag" onder de lijst. Deze balk houdt dan in beeld hoeveel
 * je al koos, en brengt je ernaartoe.
 */
export function SummaryBar({
  count,
  period,
  onOpen,
  locale,
}: {
  count: number;
  period: string | null;
  onOpen: () => void;
  locale: 'nl' | 'en';
}) {
  if (count === 0) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="sticky bottom-3 z-20 flex min-h-13 w-full items-center gap-3 rounded-full bg-vtk-navy py-2 pr-4 pl-5 text-left text-vtk-on-emphasis shadow-[0_12px_28px_rgb(10_15_31/0.28)] @4xl/form:hidden"
    >
      <LogisticsIcon name="basket" className="h-5 w-5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">
          {locale === 'en' ? 'View your request' : 'Bekijk je aanvraag'}
        </span>
        {period ? <span className="block text-xs opacity-80">{period}</span> : null}
      </span>
      <Count tone="yellow">{count}</Count>
    </button>
  );
}

/** Naar "Jouw aanvraag", met de focus erbij zodat het toetsenbord daar verdergaat. */
export function openSummary(summary: HTMLElement | null) {
  summary?.scrollIntoView({ block: 'start' });
  summary?.focus({ preventScroll: true });
}

/**
 * Eén lijn in "Jouw aanvraag": naam en aantal, weghalen, en een opmerking bij
 * dít item. "Liefst de zwarte" hoort bij het item en niet onderaan bij de
 * algemene info, waar het team het pas vindt als het al iets anders klaarzette.
 * Het veld klapt open met de notaknop: een leeg veld onder elke lijn maakte van
 * vijf gekozen dingen een muur van invoer. Een lijn die vastligt (al besteld bij
 * de provincie), heeft geen knoppen.
 */
export function CartLine({
  name,
  quantity,
  onRemove,
  note,
  onNote,
  locked = false,
  warning,
  locale,
  theirs = false,
}: {
  name: string;
  quantity: number;
  onRemove?: () => void;
  note?: string;
  onNote?: (value: string) => void;
  locked?: boolean;
  /** Iets wat niet klopt aan deze lijn, in woorden. */
  warning?: string | null;
  locale: 'nl' | 'en';
  /** Een naam uit de catalogus van de provincie, Nederlandstalig. */
  theirs?: boolean;
}) {
  const en = locale === 'en';
  const lang = theirs && en ? 'nl-BE' : undefined;
  const [writing, setWriting] = useState(false);
  const open = !locked && Boolean(onNote) && (writing || Boolean(note));
  return (
    <li className="grid gap-1.5 py-2">
      <div className="flex min-h-8 items-center gap-1.5">
        <span className="min-w-0 flex-1 text-sm leading-snug text-vtk-ink [overflow-wrap:anywhere]">
          <span lang={lang}>{name}</span> <strong className="font-semibold whitespace-nowrap">× {quantity}</strong>
        </span>
        {locked ? <Tag icon="check">{catalogCopy[locale].lockedLabel}</Tag> : null}
        {!locked && onNote && !open ? (
          <IconButton
            size="small"
            icon="note"
            label={en ? 'Add a note' : 'Opmerking toevoegen'}
            srLabel={`${en ? 'Add a note' : 'Opmerking toevoegen'}: ${name}`}
            onClick={() => setWriting(true)}
          />
        ) : null}
        {!locked && onRemove ? (
          <IconButton
            size="small"
            icon="close"
            label={en ? 'Remove' : 'Verwijderen'}
            srLabel={`${en ? 'Remove' : 'Verwijderen'}: ${name}`}
            onClick={onRemove}
          />
        ) : null}
      </div>
      {warning ? <p className="text-xs text-vtk-warn">{warning}</p> : null}
      {open && onNote ? (
        <input
          type="text"
          value={note ?? ''}
          autoFocus={writing}
          onChange={(e) => {
            setWriting(true);
            onNote(e.target.value);
          }}
          onBlur={() => setWriting(false)}
          placeholder={en ? 'Note (optional)' : 'Opmerking (optioneel)'}
          aria-label={`${en ? 'Note' : 'Opmerking'}: ${name}`}
          className={fieldClass}
          data-size="small"
        />
      ) : null}
    </li>
  );
}
