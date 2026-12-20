'use client';

import { useId, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@vtk/ui';
import { createDepotReservationAction, type ActionResult } from '@/app/actions/uitleen';
import { DateWithDayPart } from '@/components/day-part-select';
import { EventPicker, type SelectableEvent } from '@/components/event-picker';
import { LogisticsIcon } from '@/components/logistics-icon';
import { QuantityInput } from '@/components/quantity-input';
import { useFormDraft } from '@/lib/use-form-draft';
import { firstMissing, focusField, type MissingField } from '@/lib/required-fields';
import { formatDateTime, parseDateOnly } from '@/lib/uitleen';
import { depotDaysAhead, depotShortNotice } from '@/lib/depot';
import type { ReservationFormInput } from '@/lib/reservation-form';
import {
  EventRequesterFields,
  type EventReservationValues,
  type RequesterOption,
} from '@/app/materiaal/event-fields';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { depotCopy } from './copy';

/** Een artikel zoals het formulier het nodig heeft; geen prijzen (D14). */
export type DepotFormItem = {
  id: string;
  rentMagicId: string;
  name: string;
  model: string;
  categoryName: string | null;
  warehouses: string[];
  maxPerCustomer: number | null;
  imageUrl: string | null;
  itemUrl: string;
};

/** Zonder maximum bij de provincie: een bovengrens tegen tikfouten. */
const NO_MAX = 999;

const fieldClass = 'h-10 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm text-vtk-ink';

/**
 * Het formulier op /depot: de catalogus van de provincie met een aantal per
 * artikel, en ernaast de aanvraag zelf. Zelfde opbouw als flesserke
 * (`app/flesserke/request-form.tsx`), met de activiteit bovenaan zodat de
 * aanvraag aan een evenement kan hangen zoals materiaal van VTK.
 */
export function DepotForm({
  items,
  groups,
  locale,
  events,
  draftKey,
  initial,
  preselectedName,
}: {
  items: DepotFormItem[];
  groups: RequesterOption[];
  locale: 'nl' | 'en';
  events: SelectableEvent[];
  draftKey: string;
  initial: { event: EventReservationValues; quantities: Record<string, number> };
  /** Het artikel dat via "Aanvragen via het depot" op een itempagina meekwam. */
  preselectedName: string | null;
}) {
  const t = depotCopy[locale];
  const en = locale === 'en';
  const errorId = useId();
  const router = useRouter();
  const [event, setEvent] = useState<EventReservationValues>(initial.event);
  const [pickupDate, setPickupDate] = useState('');
  const [pickupPart, setPickupPart] = useState('');
  const [returnDate, setReturnDate] = useState('');
  const [returnPart, setReturnPart] = useState('');
  const [note, setNote] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>(initial.quantities);
  const [eventLink, setEventLink] = useState({ eventId: '', createEvent: false });
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<MissingField | null>(null);
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [warehouse, setWarehouse] = useState('all');

  const linkedEvent = events.find((entry) => entry.id === eventLink.eventId) ?? null;
  function chooseEvent(next: { eventId: string; createEvent: boolean }) {
    setEventLink(next);
    const picked = events.find((entry) => entry.id === next.eventId);
    if (picked) setEvent((current) => ({ ...current, eventName: picked.name }));
  }

  const draftValue = useMemo(
    () => ({ event, pickupDate, pickupPart, returnDate, returnPart, note, quantities }),
    [event, pickupDate, pickupPart, returnDate, returnPart, note, quantities]
  );
  const draft = useFormDraft<typeof draftValue>(
    draftKey,
    draftValue,
    true,
    (value) =>
      value.event.eventName.trim() === '' && value.pickupDate === '' && Object.keys(value.quantities).length === 0
  );
  function restoreDraft() {
    const saved = draft.restore();
    if (!saved) return;
    setEvent(saved.event);
    setPickupDate(saved.pickupDate);
    setPickupPart(saved.pickupPart ?? '');
    setReturnDate(saved.returnDate);
    setReturnPart(saved.returnPart ?? '');
    setNote(saved.note);
    setQuantities(saved.quantities);
  }

  const categories = useMemo(
    () => [...new Set(items.map((item) => item.categoryName).filter((name): name is string => Boolean(name)))],
    [items]
  );
  const warehouses = useMemo(() => [...new Set(items.flatMap((item) => item.warehouses))], [items]);

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter(
      (item) =>
        (category === 'all' || item.categoryName === category) &&
        (warehouse === 'all' || item.warehouses.includes(warehouse)) &&
        (!needle ||
          item.name.toLowerCase().includes(needle) ||
          item.model.toLowerCase().includes(needle) ||
          item.rentMagicId.toLowerCase().includes(needle))
    );
  }, [items, search, category, warehouse]);

  // Per categorie, in de volgorde van de catalogus.
  const grouped = useMemo(() => {
    const map = new Map<string, DepotFormItem[]>();
    for (const item of shown) {
      const key = item.categoryName ?? (en ? 'Other' : 'Overig');
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map.entries()];
  }, [shown, en]);

  const chosen = useMemo(() => {
    const byId = new Map(items.map((item) => [item.id, item]));
    return Object.entries(quantities)
      .filter(([, quantity]) => quantity > 0)
      .map(([id, quantity]) => ({ id, quantity, item: byId.get(id) ?? null }))
      .sort((a, b) => (a.item?.name ?? '').localeCompare(b.item?.name ?? '', 'nl'));
  }, [items, quantities]);

  const setQty = (id: string, qty: number) =>
    setQuantities((prev) => {
      const next = { ...prev };
      if (qty <= 0) delete next[id];
      else next[id] = qty;
      return next;
    });

  // Kort dag (D14): enkel een waarschuwing, dezelfde berekening als de badge bij
  // het team (`depotShortNotice`).
  const pickup = pickupDate ? parseDateOnly(pickupDate) : null;
  const shortNoticeDays = pickup && depotShortNotice(pickup) ? depotDaysAhead(pickup, new Date()) : null;

  function submit() {
    setError(null);
    const missingField = firstMissing([
      { name: 'eventName', ok: Boolean(event.eventName.trim()), message: t.missingName },
      { name: 'pickupDate', ok: Boolean(pickupDate), message: t.missingPickup },
      { name: 'returnDate', ok: Boolean(returnDate), message: t.missingReturn },
      { name: 'items', ok: chosen.length > 0, message: t.missingItems },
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
        pickupPart,
        returnDate,
        returnPart,
        eventId: eventLink.eventId || null,
        createEvent: eventLink.createEvent,
        note,
        lines: [],
        depotLines: chosen.map((line) => ({ itemId: line.id, quantity: line.quantity })),
      };
      const result: ActionResult | typeof UNSENT = await unsentGuard.run(() => createDepotReservationAction(payload));
      if (result === UNSENT) return;
      if (result.ok) {
        draft.clear();
        router.push(result.eventCreated ? '/reservaties?aangevraagd=1&evenement=1' : '/reservaties?aangevraagd=1');
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="space-y-6">
      {draft.found ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-vtk-navy/15 bg-vtk-paper px-4 py-3 text-sm">
          <p className="text-vtk-body">
            <span className="font-semibold text-vtk-ink">{t.draftFound}</span>
            {draft.savedAt ? (
              <span className="text-vtk-muted">
                {' '}
                · {t.saved} {formatDateTime(draft.savedAt, locale)}
              </span>
            ) : null}
          </p>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" onClick={restoreDraft}>
              {t.continueDraft}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={draft.discard}>
              {t.discardDraft}
            </Button>
          </div>
        </div>
      ) : null}

      <EventRequesterFields
        value={event}
        onChange={setEvent}
        groups={groups}
        locale={locale}
        mode="member"
        linkedEventName={linkedEvent?.name ?? null}
        missing={missing}
        errorId={errorId}
        showCollectGo={false}
      />

      {events.length > 0 ? (
        <EventPicker
          events={events}
          eventId={eventLink.eventId}
          createEvent={eventLink.createEvent}
          onChange={chooseEvent}
          locale={locale}
          newEventName={event.eventName}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.search}
              aria-label={t.search}
              className={`${fieldClass} min-w-[200px] flex-1`}
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label={t.category}
              className={fieldClass}
            >
              <option value="all">{t.allCategories}</option>
              {categories.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <select
              value={warehouse}
              onChange={(e) => setWarehouse(e.target.value)}
              aria-label={t.warehouse}
              className={fieldClass}
            >
              <option value="all">{t.allWarehouses}</option>
              {warehouses.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            {search.trim() !== '' || category !== 'all' || warehouse !== 'all' ? (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategory('all');
                  setWarehouse('all');
                }}
                className="h-10 rounded-lg border border-vtk-navy/15 px-3 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/40"
              >
                {t.clearFilters}
              </button>
            ) : null}
          </div>

          {grouped.length === 0 ? (
            <p className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6 text-sm text-vtk-muted">{t.noMatch}</p>
          ) : null}

          {grouped.map(([name, list]) => (
            <section key={name} className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-5 sm:p-6">
              {/* De namen komen Nederlandstalig uit de catalogus van de provincie. */}
              <h2 lang={en ? 'nl-BE' : undefined} className="text-lg font-semibold tracking-tight text-vtk-ink">
                {name}
              </h2>
              <ul className="mt-3 divide-y divide-vtk-navy/10">
                {list.map((item) => {
                  const qty = quantities[item.id] ?? 0;
                  const max = item.maxPerCustomer ?? NO_MAX;
                  return (
                    <li
                      key={item.id}
                      className="grid grid-cols-[56px_minmax(0,1fr)] gap-x-4 gap-y-3 py-3 sm:grid-cols-[56px_minmax(0,1fr)_auto] sm:items-center"
                    >
                      {item.imageUrl ? (
                        // De foto blijft bij de provincie: een link zonder referrer,
                        // zoals op het tabblad "Bij de provincie". De naam staat
                        // ernaast, dus de foto is versiering.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.imageUrl}
                          alt=""
                          width={56}
                          height={56}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="h-14 w-14 rounded-[10px] border border-vtk-navy/10 bg-vtk-paper-2 object-contain"
                        />
                      ) : (
                        <span aria-hidden="true" className="h-14 w-14 rounded-[10px] border border-vtk-navy/10 bg-vtk-paper-2" />
                      )}
                      <div className="min-w-0">
                        <p lang={en ? 'nl-BE' : undefined} className="text-sm font-semibold text-vtk-ink">
                          {item.name}
                        </p>
                        {item.model ? (
                          <p lang={en ? 'nl-BE' : undefined} className="text-sm text-vtk-muted">
                            {item.model}
                          </p>
                        ) : null}
                        {/* Elk feit met zijn eigen label, geen rij met middots. */}
                        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-vtk-muted">
                          <span>
                            {t.number} {item.rentMagicId}
                          </span>
                          {item.warehouses.length > 0 ? (
                            <span>
                              {t.counters}: {item.warehouses.join(', ')}
                            </span>
                          ) : null}
                          {item.maxPerCustomer ? <span>{t.maxPerCustomer(item.maxPerCustomer)}</span> : null}
                        </p>
                        <a
                          href={item.itemUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex min-h-6 items-center gap-1 text-xs font-medium text-vtk-ink underline underline-offset-2 hover:no-underline"
                        >
                          {t.viewOnSite}
                          <LogisticsIcon name="external" className="h-3 w-3 shrink-0" />
                          <span className="sr-only"> {t.opensElsewhere}</span>
                        </a>
                      </div>
                      <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
                        <span className="text-xs font-medium text-vtk-muted sm:sr-only">{t.quantity}</span>
                        <button
                          type="button"
                          onClick={() => setQty(item.id, qty - 1)}
                          disabled={qty <= 0}
                          aria-label={`${t.fewer}: ${item.name}`}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-vtk-navy/15 text-vtk-ink transition hover:border-vtk-navy/40 disabled:opacity-30"
                        >
                          −
                        </button>
                        <QuantityInput
                          value={qty}
                          max={max}
                          onChange={(next) => setQty(item.id, next)}
                          label={`${t.quantity}: ${item.name}`}
                        />
                        <button
                          type="button"
                          onClick={() => setQty(item.id, qty + 1)}
                          disabled={qty >= max}
                          aria-label={`${t.more}: ${item.name}`}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-vtk-navy/15 text-vtk-ink transition hover:border-vtk-navy/40 disabled:opacity-30"
                        >
                          +
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>

        <aside
          className="h-fit rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6 lg:sticky lg:top-6"
          data-field="items"
          tabIndex={-1}
        >
          <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">{t.yourRequest}</h2>
          <div className="mt-4 grid gap-3">
            <DateWithDayPart
              label={t.pickup}
              date={pickupDate}
              onDateChange={setPickupDate}
              dayPart={pickupPart}
              onDayPartChange={setPickupPart}
              dayPartLabel={t.pickupPart}
              locale={locale}
              dataField="pickupDate"
              invalid={missing?.name === 'pickupDate'}
              required
              errorId={errorId}
            />
            <DateWithDayPart
              label={t.return}
              date={returnDate}
              min={pickupDate}
              onDateChange={setReturnDate}
              dayPart={returnPart}
              onDayPartChange={setReturnPart}
              dayPartLabel={t.returnPart}
              locale={locale}
              dataField="returnDate"
              invalid={missing?.name === 'returnDate'}
              required
              errorId={errorId}
            />
            {shortNoticeDays !== null ? (
              <p
                role="status"
                className="rounded-lg border border-vtk-yellow bg-vtk-yellow/20 px-3 py-2 text-xs leading-5 text-vtk-ink"
              >
                {t.shortNotice(shortNoticeDays)}
              </p>
            ) : null}
            <label className="grid gap-1 text-sm">
              <span className="font-medium text-vtk-ink">{t.note}</span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                className="rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 py-2 text-vtk-ink"
              />
            </label>
          </div>

          <div className="mt-4 border-t border-vtk-navy/10 pt-3">
            {preselectedName && chosen.length === 1 && chosen[0].item?.name === preselectedName ? (
              <p className="mb-2 text-sm text-vtk-muted">{t.preselected(preselectedName)}</p>
            ) : null}
            {chosen.length === 0 ? (
              <p className="text-sm text-vtk-muted">{t.nothingChosen}</p>
            ) : (
              <ul className="grid gap-1 text-sm">
                {chosen.map((line) => (
                  <li key={line.id} className="flex items-baseline justify-between gap-3">
                    <span lang={en ? 'nl-BE' : undefined} className="min-w-0 text-vtk-body">
                      {line.item?.name ?? t.unknownItem}
                    </span>
                    <span className="shrink-0 font-medium tabular-nums text-vtk-ink">{line.quantity}×</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {error ? (
            <p
              id={errorId}
              role="alert"
              className="mt-4 rounded-lg border border-vtk-danger-line bg-vtk-danger-soft px-3 py-2 text-sm text-vtk-danger"
            >
              {error}
            </p>
          ) : null}

          <Button type="button" size="lg" className="mt-5 w-full" onClick={submit} disabled={pending}>
            {pending ? t.submitting : t.submit}
          </Button>
        </aside>
      </div>
    </div>
  );
}
