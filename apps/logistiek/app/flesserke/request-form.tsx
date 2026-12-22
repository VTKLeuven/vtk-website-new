'use client';

import { useId, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@vtk/ui';
import {
  createFlesserkeReservationAction,
  editFlesserkeReservationAction,
  type ActionResult,
} from '@/app/actions/uitleen';
import { adminEditFlesserkeReservationAction } from '@/app/actions/beheer';
import { FlesserkeItemName } from '@/components/flesserke-item-name';
import { DateWithDayPart } from '@/components/day-part-select';
import { EventPicker, type SelectableEvent } from '@/components/event-picker';
import {
  Empty,
  Field,
  FieldGrid,
  fieldClass,
  Group,
  GroupTitle,
  Meta,
  Panel,
  QuantityStepper,
  Quiet,
  Row,
  SearchField,
  Section,
  SelectPill,
  Toolbar,
} from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { useFormDraft } from '@/lib/use-form-draft';
import { firstMissing, focusField, type MissingField } from '@/lib/required-fields';
import { shortDay, shortPeriod } from '@/lib/kit-dates';
import { formatContentAmount, parseDateOnly } from '@/lib/uitleen';
import { LastMinuteNotice } from '@/components/last-minute-notice';
import type { ReservationFormInput } from '@/lib/reservation-form';
import type { FlesserkeCatalogCategory } from '@/lib/uitleen-server';
import {
  DeliveryFields,
  EventRequesterFields,
  type EventReservationValues,
  type RequesterOption,
} from '@/app/materiaal/event-fields';
import {
  CartLine,
  DraftNotice,
  FormError,
  openSummary,
  RequestColumns,
  RequestMain,
  RequestSummary,
  SummaryBar,
} from '@/app/materiaal/form-parts';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

export type FlesserkeInitial = {
  event: EventReservationValues;
  pickupDate: string;
  pickupPart?: string;
  returnDate: string;
  note: string;
  quantities: Record<string, number>;
};

export function FlesserkeForm({
  catalog,
  groups,
  locale,
  initial,
  mode,
  onCancel,
  lastMinuteDays,
  draftKey,
  events,
}: {
  catalog: FlesserkeCatalogCategory[];
  groups: RequesterOption[];
  locale: 'nl' | 'en';
  initial: FlesserkeInitial;
  /** Termijn voor de last-minute-waarschuwing; zie /beheer/instellingen. */
  lastMinuteDays: number;
  /**
   * 'create' of een reservatie-id om te bewerken. 'admin-edit' is dezelfde
   * bewerking door het team: die mag elke post kiezen en ook een goedgekeurde
   * aanvraag nog aanpassen.
   */
  mode:
    | { kind: 'create' }
    | { kind: 'edit'; reservationId: string }
    | { kind: 'admin-edit'; reservationId: string };
  onCancel?: () => void;
  /** Zie ReservationForm: lokaal concept, enkel bij een nieuwe aanvraag. */
  draftKey?: string;
  /** Evenementen om deze aanvraag onder te hangen (A8). */
  events?: SelectableEvent[];
}) {
  const en = locale === 'en';
  const errorId = useId();
  const router = useRouter();
  const [event, setEvent] = useState<EventReservationValues>(initial.event);
  const [pickupDate, setPickupDate] = useState(initial.pickupDate);
  const [pickupPart, setPickupPart] = useState(initial.pickupPart ?? '');
  const [returnDate, setReturnDate] = useState(initial.returnDate);
  const [note, setNote] = useState(initial.note);
  const [quantities, setQuantities] = useState<Record<string, number>>(initial.quantities);
  const [eventLink, setEventLink] = useState({ eventId: '', createEvent: false });

  /**
   * Een gekozen evenement vult de naam in plaats van dat je ze opnieuw typt: ze
   * staat dan twee keer in het formulier en gaat scheef zodra er één van de twee
   * aangepast wordt. Loskoppelen geeft het veld weer vrij, met de naam die er
   * stond als vertrekpunt.
   */
  const linkedEvent = events?.find((entry) => entry.id === eventLink.eventId) ?? null;
  function chooseEvent(next: { eventId: string; createEvent: boolean }) {
    setEventLink(next);
    const picked = events?.find((entry) => entry.id === next.eventId);
    if (picked) setEvent((current) => ({ ...current, eventName: picked.name }));
  }

  const [error, setError] = useState<string | null>(null);
  /** Het eerste verplichte veld dat nog leeg is (R7). */
  const [missing, setMissing] = useState<MissingField | null>(null);
  const [pending, startTransition] = useTransition();

  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');

  const draftValue = useMemo(
    () => ({ event, pickupDate, pickupPart, returnDate, note, quantities }),
    [event, pickupDate, pickupPart, returnDate, note, quantities]
  );
  const draft = useFormDraft<typeof draftValue>(
    draftKey ?? null,
    draftValue,
    Boolean(draftKey),
    (value) =>
      value.event.eventName.trim() === '' &&
      value.pickupDate === '' &&
      Object.keys(value.quantities).length === 0
  );

  function restoreDraft() {
    const saved = draft.restore();
    if (!saved) return;
    setEvent(saved.event);
    setPickupDate(saved.pickupDate);
    setPickupPart(saved.pickupPart ?? '');
    setReturnDate(saved.returnDate);
    setNote(saved.note);
    setQuantities(saved.quantities);
  }

  const count = useMemo(() => Object.values(quantities).reduce((s, q) => s + q, 0), [quantities]);

  // Wat je gekozen hebt, op één plek (F1). Bij materiaal stond dat er al; hier
  // moest je terugscrollen door de hele catalogus om te zien of die vier bakken
  // er nu in zaten of niet.
  const chosenLines = useMemo(() => {
    const byId = new Map(catalog.flatMap((category) => category.items).map((item) => [item.id, item]));
    return Object.entries(quantities)
      .filter(([, quantity]) => quantity > 0)
      .map(([itemId, quantity]) => ({ id: itemId, quantity, item: byId.get(itemId) ?? null }))
      .sort((a, b) => (a.item?.name ?? '').localeCompare(b.item?.name ?? '', 'nl'));
  }, [catalog, quantities]);

  const shownCatalog = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return catalog
      .filter((category) => activeCategory === 'all' || (category.id ?? 'overig') === activeCategory)
      .map((category) => ({
        ...category,
        items: needle
          ? category.items.filter(
              (item) =>
                item.name.toLowerCase().includes(needle) ||
                (item.brand ?? '').toLowerCase().includes(needle)
            )
          : category.items,
      }))
      .filter((category) => category.items.length > 0);
  }, [catalog, search, activeCategory]);

  const setQty = (itemId: string, qty: number) =>
    setQuantities((prev) => {
      const next = { ...prev };
      if (qty <= 0) delete next[itemId];
      else next[itemId] = qty;
      return next;
    });

  /** Wie het aangewezen veld invult, hoeft de rode rand niet tot de volgende poging te zien. */
  function clearMissing(name: string) {
    if (missing?.name !== name) return;
    setMissing(null);
    setError(null);
  }

  function submit() {
    setError(null);
    // Eerst zeggen wat er ontbreekt (R7).
    const missingField = firstMissing([
      {
        name: 'eventName',
        ok: Boolean(event.eventName.trim()),
        message: en ? 'Name the activity.' : 'Geef je activiteit een naam.',
      },
      {
        name: 'pickupDate',
        ok: Boolean(pickupDate),
        message: en ? 'Pick a date.' : 'Kies wanneer het klaar moet staan.',
      },
      {
        name: 'items',
        ok: count > 0,
        message: en ? 'Pick at least one item.' : 'Kies minstens één item.',
      },
    ]);
    setMissing(missingField);
    if (missingField) {
      setError(missingField.message);
      focusField(missingField.name);
      return;
    }
    startTransition(async () => {
      const payload: ReservationFormInput = {
        ...event,
        pickupDate,
        returnDate: returnDate || pickupDate,
        pickupPart,
        eventId: eventLink.eventId || null,
        createEvent: eventLink.createEvent,
        note,
        lines: [],
        flesserkeLines: Object.entries(quantities).map(([itemId, quantity]) => ({ itemId, quantity })),
      };
      const result: ActionResult | typeof UNSENT = await unsentGuard.run(() =>
        mode.kind === 'create'
          ? createFlesserkeReservationAction(payload)
          : mode.kind === 'admin-edit'
            ? adminEditFlesserkeReservationAction(mode.reservationId, payload)
            : editFlesserkeReservationAction(mode.reservationId, payload)
      );
      if (result === UNSENT) return;
      if (result.ok) {
        draft.clear();
        if (mode.kind === 'create') {
          router.push(result.eventCreated ? '/reservaties?aangevraagd=1&evenement=1' : '/reservaties?aangevraagd=1');
        }
        else {
          onCancel?.();
          router.refresh();
        }
      } else {
        setError(result.error);
      }
    });
  }

  const pickupDay = pickupDate ? parseDateOnly(pickupDate) : null;
  const returnDay = returnDate ? parseDateOnly(returnDate) : null;
  const period = pickupDay
    ? returnDay
      ? shortPeriod(pickupDay, returnDay, locale, { dateOnly: true })
      : shortDay(pickupDay, locale, { dateOnly: true })
    : null;
  const filtered = search.trim() !== '' || activeCategory !== 'all';
  const whatId = useId();
  const summaryRef = useRef<HTMLElement>(null);

  return (
    <RequestColumns>
      <RequestMain onEdit={clearMissing}>
        {draft.found ? (
          <DraftNotice
            title={en ? 'You had a request in progress' : 'Je had een aanvraag in opbouw'}
            savedAt={draft.savedAt}
            onRestore={restoreDraft}
            onDiscard={draft.discard}
            locale={locale}
          />
        ) : null}

        <EventRequesterFields
          value={event}
          onChange={setEvent}
          groups={groups}
          locale={locale}
          mode={mode.kind === 'admin-edit' ? 'team' : 'member'}
          linkedEventName={linkedEvent?.name ?? null}
          missing={missing}
          errorId={errorId}
          eventPicker={
            events ? (
              <EventPicker
                events={events}
                eventId={eventLink.eventId}
                createEvent={eventLink.createEvent}
                onChange={chooseEvent}
                locale={locale}
                newEventName={event.eventName}
              />
            ) : null
          }
        />

        <Section title={en ? 'When?' : 'Wanneer?'}>
          <div className="grid gap-4">
            <FieldGrid>
              <DateWithDayPart
                label={en ? 'Ready by' : 'Klaarzetten tegen'}
                date={pickupDate}
                onDateChange={setPickupDate}
                dayPart={pickupPart}
                onDayPartChange={setPickupPart}
                dayPartLabel={en ? 'Part of day' : 'Dagdeel'}
                locale={locale}
                dataField="pickupDate"
                error={missing?.name === 'pickupDate' ? missing.message : null}
                required
                errorId={errorId}
              />
              {/* Flesserke is verbruiksgoed: wat geopend is, komt niet terug. Enkel
                  het gesloten deel gaat terug naar de kelder, en meestal dezelfde
                  dag; vandaar de default en het optionele karakter. */}
              <Field
                label={en ? 'Rest back by' : 'Rest terug tegen'}
                optional={en ? 'optional' : 'optioneel'}
                hint={
                  en
                    ? 'Leave as is for the same day. Closed items come back, opened ones are consumed.'
                    : 'Laat staan voor dezelfde dag. Gesloten komt terug, geopend is verbruik.'
                }
              >
                <input
                  type="date"
                  value={returnDate || pickupDate}
                  min={pickupDate || undefined}
                  onChange={(e) => setReturnDate(e.target.value)}
                  className={fieldClass}
                />
              </Field>
            </FieldGrid>
            <LastMinuteNotice pickupDate={pickupDate} days={lastMinuteDays} locale={locale} />
            <DeliveryFields value={event} onChange={setEvent} locale={locale} />
          </div>
        </Section>

        <section aria-labelledby={whatId} className="grid min-w-0 gap-3.5">
          <GroupTitle id={whatId} title={<span className="text-[17px]">{en ? 'What do you need?' : 'Wat heb je nodig?'}</span>} />
          <Toolbar>
            <SearchField
              label={en ? 'Search flesserke' : 'Zoek flesserke'}
              placeholder={en ? 'Search flesserke...' : 'Zoek flesserke...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <SelectPill
              label={en ? 'Filter by category' : 'Filter op categorie'}
              value={activeCategory}
              onChange={(e) => setActiveCategory(e.target.value)}
            >
              <option value="all">{en ? 'All categories' : 'Alle categorieën'}</option>
              {catalog.map((category) => (
                <option key={category.id ?? 'overig'} value={category.id ?? 'overig'}>
                  {category.name}
                </option>
              ))}
            </SelectPill>
          </Toolbar>

          <div className="grid min-w-0 gap-[22px] [--kit-side-width:minmax(260px,320px)]">
            {filtered ? (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setActiveCategory('all');
                }}
                className="kit-back"
              >
                <LogisticsIcon name="close" className="h-4 w-4" strokeWidth={2} />
                {en ? 'Clear filters' : 'Filters wissen'}
              </button>
            ) : null}

            {shownCatalog.length === 0 ? (
              <Empty>{en ? 'Nothing matches your search.' : 'Niets gevonden voor je zoekopdracht.'}</Empty>
            ) : null}

            {shownCatalog.map((category) => (
              <Group key={category.id ?? 'overig'}>
                <GroupTitle as="h3" title={category.name} count={category.items.length} />
                <Panel>
                  {category.items.map((item) => {
                    const volume = formatContentAmount(item.contentAmount, item.contentUnit);
                    // Wat je kan vragen, is wat vrij is (M7). Bij een bewerking
                    // houdt deze aanvraag zelf al een deel vast; dat komt erbij,
                    // net zoals de server haar eigen aanvraag niet meetelt (M3).
                    const max = item.available + (mode.kind === 'create' ? 0 : (initial.quantities[item.id] ?? 0));
                    return (
                      <Row
                        key={item.id}
                        title={<FlesserkeItemName name={item.name} colruytUrl={item.colruytUrl} />}
                        meta={
                          item.brand || volume ? (
                            <>
                              {volume ? (
                                <Meta icon="bottle" label="Volume">
                                  {volume}
                                </Meta>
                              ) : null}
                              {item.brand ? <Meta label={en ? 'Brand' : 'Merk'}>{item.brand}</Meta> : null}
                            </>
                          ) : null
                        }
                        side={
                          <>
                            {/* Totaal, gereserveerd en vrij (M7), met wat je kan vragen voorop. */}
                            <span className="grid text-[12.5px] leading-snug text-vtk-muted tabular-nums">
                              <strong
                                className={`text-[13.5px] font-semibold ${item.available > 0 ? 'text-vtk-ink' : 'text-vtk-danger'}`}
                              >
                                {item.available} {en ? 'free' : 'vrij'}
                              </strong>
                              <span>
                                {en
                                  ? `of ${item.quantity}${item.reserved > 0 ? `, ${item.reserved} reserved` : ''}`
                                  : `van ${item.quantity}${item.reserved > 0 ? `, ${item.reserved} gereserveerd` : ''}`}
                              </span>
                            </span>
                            <QuantityStepper
                              value={quantities[item.id] ?? 0}
                              max={max}
                              onChange={(next) => setQty(item.id, next)}
                              name={item.name}
                              en={en}
                            />
                          </>
                        }
                      />
                    );
                  })}
                </Panel>
              </Group>
            ))}
          </div>
        </section>

        <SummaryBar count={count} period={period} onOpen={() => openSummary(summaryRef.current)} locale={locale} />
      </RequestMain>

      <RequestSummary
        ref={summaryRef}
        count={count}
        period={period}
        locale={locale}
        footer={
          <>
            <FormError id={errorId}>{error}</FormError>
            <Button type="button" size="lg" className="w-full" onClick={submit} disabled={pending}>
              {pending
                ? en
                  ? 'Submitting...'
                  : 'Indienen...'
                : mode.kind === 'create'
                  ? en
                    ? 'Submit request'
                    : 'Aanvraag indienen'
                  : en
                    ? 'Save changes'
                    : 'Wijzigingen opslaan'}
            </Button>
            {onCancel ? (
              <Button type="button" variant="ghost" size="lg" className="w-full" onClick={onCancel} disabled={pending}>
                {en ? 'Cancel' : 'Annuleren'}
              </Button>
            ) : null}
          </>
        }
      >
        {/* De gekozen items zelf, niet enkel het aantal (F1). */}
        {chosenLines.length === 0 ? (
          <Quiet>{en ? 'Nothing yet. What you add appears here.' : 'Nog niets. Wat je toevoegt, staat meteen hier.'}</Quiet>
        ) : (
          <ul className="divide-y divide-vtk-navy/10">
            {chosenLines.map((line) => (
              <CartLine
                key={line.id}
                name={line.item?.name ?? (en ? 'Unknown item' : 'Onbekend item')}
                quantity={line.quantity}
                onRemove={() => setQty(line.id, 0)}
                locale={locale}
              />
            ))}
          </ul>
        )}
        <Field label="Extra info" optional={en ? 'optional' : 'optioneel'}>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={fieldClass} />
        </Field>
      </RequestSummary>
    </RequestColumns>
  );
}
