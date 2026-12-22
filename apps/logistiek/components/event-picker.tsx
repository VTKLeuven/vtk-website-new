'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActionButton,
  CheckRow,
  Field,
  fieldClass,
  FieldSet,
  IconButton,
  Meta,
  MetaLine,
  Panel,
  RoundGroup,
  Row,
  SearchField,
  Tag,
  Tile,
} from '@/components/kit';
import type { LogistiekLocale } from '@/lib/i18n-shared';

/**
 * "Hoort bij een bestaand evenement?"
 *
 * De koepel is optioneel: wie twee tafels leent, kiest hier niets en er verandert
 * niets. Wie een groot evenement doet, hangt zijn materiaal-, flesserke- en
 * vervoeraanvraag onder hetzelfde evenement, zodat Logistiek in één scherm ziet
 * wat er al aangevraagd is en wat ontbreekt.
 *
 * De derde optie ("maak er een aan") lost de kip-en-eiproblematiek op: de eerste
 * aanvraag van een evenement heeft nog niets om aan te hangen, en wachten tot het
 * team er een maakt, zou betekenen dat niemand het ooit gebruikt.
 *
 * Geen kaart: dit is één veld tussen de andere van "Waarvoor is het?". Het
 * gekozen evenement is één rij, en de lijst staat er enkel terwijl je kiest. Ze
 * stond er altijd, en dan opende elk formulier met veertig evenementen in
 * plaats van met de vraag wat je nodig hebt.
 */
export type SelectableEvent = {
  id: string;
  name: string;
  startAt: string | null;
  groupName: string | null;
  /** Van een post of werkgroep waar de aanvrager zelf bij hoort (N3). */
  own: boolean;
};

type EventChoice = { eventId: string; createEvent: boolean };

export function EventPicker({
  events,
  eventId,
  createEvent,
  onChange,
  locale,
  /** De naam die in het formulier staat; die wordt de naam van een nieuw evenement. */
  newEventName,
  /** Staat het naamveld onder de keuzelijst in plaats van erboven? Enkel voor de tekst. */
  nameFieldBelow = false,
  nameField,
}: {
  events: SelectableEvent[];
  eventId: string;
  createEvent: boolean;
  onChange: (next: EventChoice) => void;
  locale: LogistiekLocale;
  newEventName: string;
  nameFieldBelow?: boolean;
  /**
   * Het naamveld zelf, in dit blok in plaats van elders in het formulier (L5).
   *
   * Het transportformulier vroeg het evenement twee keer: bovenaan deze keuze
   * met een vinkje "maak hier een nieuw evenement van (gebruikt de naam die je
   * hieronder invult)", en verderop een los veld "Evenement (optioneel)". Welke
   * van de twee telde, zei niets. Met `nameField` kies je hier een bestaand
   * evenement óf typ je de naam van een nieuw, op dezelfde plek; het vinkje om er
   * een echt evenement van te maken, verschijnt pas wanneer er een naam staat.
   */
  nameField?: { value: string; onChange: (value: string) => void; invalid?: boolean };
}) {
  const en = locale === 'en';
  const [changing, setChanging] = useState(false);
  const chosen = events.find((event) => event.id === eventId) ?? null;

  // Na een keuze of Escape verdwijnt het zoekveld waar de focus in zat; ze gaat
  // dan naar "Wijzigen", anders begint het toetsenbord weer bovenaan de pagina.
  const changeRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (!returnFocus.current) return;
    returnFocus.current = false;
    changeRef.current?.focus();
  });

  const pick = (id: string) => {
    returnFocus.current = id !== '';
    setChanging(false);
    onChange({ eventId: id, createEvent: false });
  };

  const legend = (
    <>
      {en ? 'Part of an event?' : 'Hoort dit bij een evenement?'}{' '}
      <small>({en ? 'optional' : 'optioneel'})</small>
    </>
  );

  if (chosen && !changing) {
    return (
      <FieldSet span="full" legend={legend}>
        <Panel>
          <Row
            lead={<Tile icon="event" />}
            title={chosen.name}
            tags={chosen.groupName ? <Tag>{chosen.groupName}</Tag> : null}
            meta={chosen.startAt ? <Meta icon="clock">{chosen.startAt}</Meta> : null}
            actions={
              <RoundGroup>
                <ActionButton
                  ref={changeRef}
                  size="small"
                  variant="light"
                  onClick={() => setChanging(true)}
                  aria-label={en ? `Change event: ${chosen.name}` : `Wijzigen, evenement: ${chosen.name}`}
                >
                  {en ? 'Change' : 'Wijzigen'}
                </ActionButton>
                <IconButton
                  size="small"
                  icon="unlink"
                  label={en ? 'Unlink' : 'Loskoppelen'}
                  srLabel={en ? `Unlink: ${chosen.name}` : `Loskoppelen: ${chosen.name}`}
                  onClick={() => pick('')}
                />
              </RoundGroup>
            }
          />
        </Panel>
      </FieldSet>
    );
  }

  // Met een eigen naamveld pas zodra er een naam staat: een vinkje "maak hier
  // een evenement van" zonder naam erbij zegt niets.
  const offersNew = !chosen && (!nameField || nameField.value.trim() !== '');

  return (
    <FieldSet
      span="full"
      legend={legend}
      hint={
        events.length > 0 && !offersNew
          ? en
            ? 'Then Logistics sees your equipment, drinks and transport together.'
            : 'Dan ziet Logistiek je materiaal, flesserke en ritten samen.'
          : null
      }
    >
      <div className="grid gap-3">
        {events.length > 0 ? (
          <EventSearch
            events={events}
            locale={locale}
            autoFocus={changing}
            onPick={pick}
            onClose={(byKeyboard) => {
              returnFocus.current = changing && byKeyboard;
              setChanging(false);
            }}
          />
        ) : null}

        {nameField && !chosen ? (
          <Field
            label={
              events.length > 0
                ? en
                  ? 'Or the name of a new event'
                  : 'Of de naam van een nieuw evenement'
                : en
                  ? 'Name of the event'
                  : 'Naam van het evenement'
            }
          >
            <input
              type="text"
              value={nameField.value}
              onChange={(event) => nameField.onChange(event.target.value)}
              data-field="eventName"
              aria-invalid={nameField.invalid}
              placeholder={en ? 'E.g. Gala 2026' : 'Bv. Galabal 2026'}
              className={nameField.invalid ? `${fieldClass} border-vtk-danger!` : fieldClass}
            />
          </Field>
        ) : null}

        {offersNew ? (
          <CheckRow
            checked={createEvent}
            onChange={(event) => onChange({ eventId: '', createEvent: event.target.checked })}
            label={
              nameField
                ? en
                  ? 'Save it as an event'
                  : 'Bewaar het als evenement'
                : en
                  ? 'Create a new event for this'
                  : 'Maak hier een nieuw evenement van'
            }
            note={
              nameField
                ? en
                  ? 'Then your next request can hang under it. Without the tick, the name only stays on this request.'
                  : 'Dan kan je volgende aanvraag eronder hangen. Zonder vinkje staat de naam enkel bij deze aanvraag.'
                : newEventName.trim()
                  ? en
                    ? `Called "${newEventName.trim()}". Your next request can hang under it.`
                    : `Met de naam "${newEventName.trim()}". Je volgende aanvraag kan er dan onder hangen.`
                  : en
                    ? `Uses the event name you fill in ${nameFieldBelow ? 'below' : 'above'}.`
                    : `Gebruikt de naam die je ${nameFieldBelow ? 'hieronder' : 'hierboven'} invult.`
            }
          />
        ) : null}
      </div>
    </FieldSet>
  );
}

/** Ruimte tussen het zoekveld en de lijst, en tussen de lijst en de rand van het scherm. */
const GAP = 6;
const EDGE = 12;
const MAX_HEIGHT = 340;

/** Onder het veld, of erboven wanneer het toetsenbord van een telefoon de onderkant inneemt. */
function place(field: HTMLElement, list: HTMLElement) {
  const rect = field.getBoundingClientRect();
  const bottom = window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : window.innerHeight;
  const below = bottom - rect.bottom - GAP - EDGE;
  const above = rect.top - GAP - EDGE;
  const up = below < 180 && above > below;
  list.style.width = `${rect.width}px`;
  list.style.left = `${rect.left}px`;
  list.style.maxHeight = `${Math.max(120, Math.min(MAX_HEIGHT, up ? above : below))}px`;
  list.style.top = up ? 'auto' : `${rect.bottom + GAP}px`;
  list.style.bottom = up ? `${window.innerHeight - rect.top + GAP}px` : 'auto';
}

/**
 * Zoeken met de lijst eronder, open zolang je in het veld of de lijst zit.
 *
 * De lijst is een popover in de top layer: ze ligt over het formulier. Ze ertussen
 * schuiven zou alles eronder laten verspringen net wanneer je op het volgende
 * veld klikt, en dan klik je ernaast.
 */
function EventSearch({
  events,
  locale,
  autoFocus,
  onPick,
  onClose,
}: {
  events: SelectableEvent[];
  locale: LogistiekLocale;
  autoFocus: boolean;
  onPick: (id: string) => void;
  onClose: (byKeyboard: boolean) => void;
}) {
  const en = locale === 'en';
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(autoFocus);

  // Alle treffers, in een lijst die scrollt (N3): bij dertig evenementen viel het
  // gezochte anders buiten beeld zonder dat iets zei dat er meer waren. Die van
  // je eigen post staan bovenaan, want die zoek je in negen van de tien gevallen.
  const { own, other } = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const matching = needle ? events.filter((event) => event.name.toLowerCase().includes(needle)) : events;
    return { own: matching.filter((event) => event.own), other: matching.filter((event) => !event.own) };
  }, [events, search]);

  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useLayoutEffect(() => {
    const field = fieldRef.current;
    const list = listRef.current;
    if (!open || !field || !list) return;
    if (!list.matches(':popover-open')) list.showPopover();
    place(field, list);
    let frame = 0;
    const follow = (event?: Event) => {
      if (event && list.contains(event.target as Node)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => place(field, list));
    };
    const outside = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
      // Pas na de klik: het gekozen evenement komt dan terug in de plaats van het
      // zoekveld, en is hoger. Verspringt dat tijdens de klik, dan mist hij.
      window.addEventListener('pointerup', () => window.setTimeout(() => closeRef.current(false), 80), { once: true });
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    window.visualViewport?.addEventListener('resize', follow);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
      window.visualViewport?.removeEventListener('resize', follow);
    };
  }, [open]);

  const close = (byKeyboard: boolean) => {
    setOpen(false);
    onClose(byKeyboard);
  };

  /** Met de pijltjes van het veld naar de lijst en erdoor; Tab werkt ook. */
  const move = (step: 1 | -1) => {
    const options = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const at = options.indexOf(document.activeElement as HTMLButtonElement);
    if (at === 0 && step === -1) fieldRef.current?.querySelector('input')?.focus();
    else options[Math.min(options.length - 1, at + step)]?.focus();
  };

  const group = (title: string, items: SelectableEvent[]) =>
    items.length === 0 ? null : (
      <div className="grid gap-0.5 p-1.5">
        <p className="px-3 pt-1.5 pb-1 text-xs font-semibold text-vtk-muted">{title}</p>
        <ul className="grid gap-0.5">
          {items.map((event) => (
            <li key={event.id}>
              <button
                type="button"
                onClick={() => onPick(event.id)}
                className="grid w-full gap-0.5 rounded-[10px] px-3 py-2 text-left hover:bg-vtk-paper focus-visible:bg-vtk-paper focus-visible:-outline-offset-2"
              >
                <span className="text-sm font-semibold text-vtk-ink">{event.name}</span>
                {event.startAt || event.groupName ? (
                  <MetaLine>
                    {event.startAt ? <Meta icon="clock">{event.startAt}</Meta> : null}
                    {event.groupName ? <Meta icon="people">{event.groupName}</Meta> : null}
                  </MetaLine>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <div
      ref={rootRef}
      onBlur={(event) => {
        // Enkel wanneer de focus echt ergens anders landt. Safari geeft een knop
        // geen focus bij een klik, en dan is `relatedTarget` leeg.
        const next = event.relatedTarget as Node | null;
        if (open && next && !event.currentTarget.contains(next)) close(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          close(true);
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          if (open) move(event.key === 'ArrowDown' ? 1 : -1);
          else setOpen(true);
        }
      }}
    >
      <div ref={fieldRef} className="grid">
        <SearchField
          wide
          label={en ? 'Search an event' : 'Zoek een evenement'}
          placeholder={en ? 'Search an event...' : 'Zoek een evenement...'}
          value={search}
          autoFocus={autoFocus}
          autoComplete="off"
          aria-controls={open ? listId : undefined}
          onChange={(event) => {
            setSearch(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          // Enter kiest de enige treffer; het dient de aanvraag niet in.
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            const hits = [...own, ...other];
            if (search.trim() && hits.length === 1) onPick(hits[0].id);
          }}
        />
      </div>
      {open ? (
        <div
          ref={listRef}
          id={listId}
          popover="manual"
          role="group"
          aria-label={en ? 'Events' : 'Evenementen'}
          className="fixed inset-auto m-0 overflow-y-auto overscroll-contain rounded-[16px] border border-vtk-navy/15 bg-vtk-surface p-0 text-vtk-ink shadow-[0_18px_40px_rgb(10_15_31/0.18)]"
        >
          {group(en ? 'Of your group' : 'Van jouw post of werkgroep', own)}
          {group(own.length > 0 ? (en ? 'Other events' : 'Andere evenementen') : en ? 'Events' : 'Evenementen', other)}
          {own.length + other.length === 0 ? (
            <p className="px-4 py-3 text-sm text-vtk-muted">{en ? 'Nothing found.' : 'Niets gevonden.'}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
