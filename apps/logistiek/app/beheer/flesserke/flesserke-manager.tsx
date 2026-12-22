'use client';

import { useMemo, useState } from 'react';
import Link from '@vtk/ui/link';
import type { UitleenFlesserkeCategory } from '@prisma/client';
import {
  deactivateFlesserkeCategoryAction,
  deleteFlesserkeBatchAction,
  saveFlesserkeBatchAction,
  saveFlesserkeCategoryAction,
  saveFlesserkeItemAction,
  setFlesserkeItemActiveAction,
} from '@/app/actions/beheer';
import { FlesserkeItemName } from '@/components/flesserke-item-name';
import {
  ActionButton,
  AddButton,
  AdminHead,
  ButtonLink,
  Empty,
  Field,
  FieldGrid,
  Group,
  IconButton,
  Meta,
  MetaLine,
  SearchField,
  Section,
  SegButtons,
  Stack,
  Toolbar,
  ToolbarGroup,
  fieldClass,
} from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { SaveForm } from '@/components/ui/save-form';
import { InfoTip } from '@vtk/ui/info-tip';
import { CategoryManager } from '@/app/beheer/category-manager';
import { useSort } from '@/app/beheer/sortable-header';
import { compareText } from '@/app/beheer/sort';
import { CategoryFilter, FormPart, StockPanel, StockRow } from '@/app/beheer/stock-list';
import { expiresWithinMonth } from '@/lib/flesserke-expiry';
import {
  CONTENT_UNITS,
  RESERVATION_STATUS_LABELS,
  formatContentAmount,
  formatDateOnly,
} from '@/lib/uitleen';
import type { AdminFlesserkeItem } from '@/lib/uitleen-server';
// Een aanvraag die flesserke vasthoudt, opent onder Flesserke › Aanvragen (M26);
// een oude gemengde aanvraag stuurt die pagina door naar het materiaal.
import { flesserkeRequestHref } from '@/lib/request-href';

type FlesserkeSortKey = 'name' | 'category' | 'expiry';
type FlesserkePanel = 'item' | 'categories' | null;

const STALE_MESSAGE = 'Iemand anders paste dit net aan. Herlaad de pagina en probeer opnieuw.';
const ITEM_ERRORS = {
  NAME_REQUIRED: 'Geef het item een naam.',
  QUANTITY_INVALID: 'Het aantal moet 0 of meer zijn.',
  DATE_INVALID: 'De vervaldatum is ongeldig.',
  STALE: STALE_MESSAGE,
};
const CATEGORY_ERRORS = { NAME_REQUIRED: 'Geef de categorie een naam.', STALE: STALE_MESSAGE };
const BATCH_ERRORS = {
  NOT_FOUND: 'Dit item bestaat niet meer.',
  QUANTITY_INVALID: 'Het aantal moet 0 of meer zijn.',
  DATE_INVALID: 'De vervaldatum is ongeldig.',
};

/** "YYYY-MM-DD" voor een date-input; leeg wanneer er geen datum is. */
function dateInputValue(date: Date | null): string {
  return date
    ? new Intl.DateTimeFormat('en-CA', {
        timeZone: 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date)
    : '';
}

function dateLabel(date: Date | null): string {
  return date
    ? new Intl.DateTimeFormat('nl-BE', {
        timeZone: 'UTC',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(date)
    : 'geen datum';
}

/** Binnen een maand of al vervallen; dezelfde grens als het beheeroverzicht (M11). */
const isExpiringSoon = (date: Date | null) => expiresWithinMonth(date);

/**
 * Sorteren op vervaldatum. Een item zonder datum (borden, kuisgerief) staat in
 * beide richtingen achteraan: het vervalt niet, en vooraan zou het de items
 * verdringen waarvoor je deze kolom net opent.
 */
function compareExpiry(a: Date | null, b: Date | null, dir: 'asc' | 'desc'): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return dir === 'asc' ? a.getTime() - b.getTime() : b.getTime() - a.getTime();
}

/**
 * Welke aanvragen het gereserveerde aantal vormen (M7). Flesserke reserveert
 * vanaf het indienen (M3), dus een vergeten aanvraag houdt voorraad vast; hier
 * vindt het team ze terug.
 */
function HolderList({ item }: { item: AdminFlesserkeItem }) {
  return (
    <div className="border-t border-vtk-navy/10 pt-3">
      <p className="text-[13.5px] font-semibold text-vtk-ink">
        Gereserveerd door {item.holders.length === 1 ? '1 aanvraag' : `${item.holders.length} aanvragen`}
      </p>
      <ul className="mt-1 divide-y divide-vtk-navy/10">
        {item.holders.map((holder) => (
          <li key={holder.reservationId} className="flex items-center justify-between gap-4 py-2.5">
            <div className="grid min-w-0 gap-1">
              <Link
                href={flesserkeRequestHref(holder.reservationId)}
                className="justify-self-start text-sm font-semibold text-vtk-ink underline decoration-vtk-yellow decoration-2 underline-offset-4"
              >
                {holder.eventName}
              </Link>
              <MetaLine>
                <Meta icon="person" label="Aanvrager">
                  {holder.requester}
                </Meta>
                <Meta icon="clock">Klaar tegen {formatDateOnly(holder.pickupDate)}</Meta>
                <Meta label="Status">{RESERVATION_STATUS_LABELS[holder.status]}</Meta>
              </MetaLine>
            </div>
            <span className="text-[15px] font-semibold tabular-nums text-vtk-ink">
              <span className="sr-only">Aantal: </span>
              {holder.quantity}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** De knop op het getal "gereserveerd": opent de aanvragen erachter. */
function ReservedToggle({
  item,
  open,
  onToggle,
}: {
  item: AdminFlesserkeItem;
  open: boolean;
  onToggle: () => void;
}) {
  if (item.reserved === 0) return <>0</>;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      title="Toon welke aanvragen dit vasthouden"
      aria-label={`${item.reserved} gereserveerd: toon de aanvragen voor ${item.name}`}
      className="inline-flex min-h-7 items-center gap-1 rounded-full bg-vtk-paper-2 pl-2.5 pr-1.5 text-sm font-semibold tabular-nums text-vtk-ink transition hover:bg-vtk-navy hover:text-vtk-on-emphasis"
    >
      {item.reserved}
      <LogisticsIcon name="chevron" className={`h-3.5 w-3.5 ${open ? 'rotate-180' : ''}`} strokeWidth={2.4} />
    </button>
  );
}

/**
 * De velden van een flesserke-item. Aantal en vervaldatum horen bij een lading en
 * niet bij het item; bij het aanmaken vraagt het formulier ze wel, want dat wordt
 * meteen de eerste lading.
 */
function ItemFields({
  item,
  categories,
}: {
  item?: AdminFlesserkeItem;
  categories: UitleenFlesserkeCategory[];
}) {
  return (
    <>
      {item ? <input type="hidden" name="id" value={item.id} /> : null}
      {item ? <input type="hidden" name="expectedUpdatedAt" value={item.updatedAt.toISOString()} /> : null}
      <FieldGrid>
        <Field label="Naam">
          <input type="text" name="name" defaultValue={item?.name ?? ''} className={fieldClass} />
        </Field>
        <Field label="Merk">
          <input type="text" name="brand" defaultValue={item?.brand ?? ''} className={fieldClass} />
        </Field>
        <Field label="Categorie">
          <select name="categoryId" defaultValue={item?.categoryId ?? ''} className={fieldClass}>
            <option value="">Overig</option>
            {categories
              .filter((c) => c.active)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </Field>
      </FieldGrid>
      <div className="@container">
        <div
          className={`grid grid-cols-2 items-start gap-4 ${item ? '@2xl:grid-cols-4' : '@lg:grid-cols-3 @4xl:grid-cols-6'}`}
        >
          {item ? null : (
            <Field label="Aantal">
              <input type="number" name="quantity" min={0} defaultValue={0} className={fieldClass} />
            </Field>
          )}
          {item ? null : (
            <Field label="Vervaldatum">
              <input type="date" name="expiryDate" className={fieldClass} />
            </Field>
          )}
          {/* Getal en eenheid apart. De Excel-import gaf enkel het getal ("0.14"),
              en dan is een pot tomatenpuree van 140 g niet te onderscheiden van
              140 ml. De eenheid blijft optioneel: borden en dweilen hebben er geen. */}
          <Field label="Hoeveelheid">
            <input
              type="text"
              name="contentAmount"
              defaultValue={item?.contentAmount ?? ''}
              placeholder="Bv. 0,5"
              className={fieldClass}
            />
          </Field>
          <Field label="Eenheid">
            <select name="contentUnit" defaultValue={item?.contentUnit ?? ''} className={fieldClass}>
              <option value="">Geen</option>
              {CONTENT_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Schap">
            <input type="text" name="locationShelf" defaultValue={item?.locationShelf ?? ''} className={fieldClass} />
          </Field>
          <Field label="Rek">
            <input type="text" name="locationRack" defaultValue={item?.locationRack ?? ''} className={fieldClass} />
          </Field>
        </div>
      </div>
      <FieldGrid>
        <Field label="Colruyt-link">
          <input type="url" name="colruytUrl" defaultValue={item?.colruytUrl ?? ''} className={fieldClass} />
        </Field>
        <Field label="Notitie">
          <input type="text" name="note" defaultValue={item?.note ?? ''} className={fieldClass} />
        </Field>
      </FieldGrid>
    </>
  );
}

/** Aantal, vervaldatum en notitie van een lading, met de opslaan-knop op dezelfde lijn. */
const batchRowClass = 'grid grid-cols-2 items-end gap-3 @2xl:grid-cols-[6rem_10.5rem_minmax(0,1fr)_auto]';

function BatchEditor({ item }: { item: AdminFlesserkeItem }) {
  const [adding, setAdding] = useState(false);
  return (
    <FormPart
      title="Ladingen"
      info={
        <InfoTip label="Hoe ladingen werken">
          <p>
            Twee bakken van hetzelfde product die je apart kocht, vervallen apart. De voorraad van het item is de som;
            verbruik gaat van de lading die het eerst vervalt.
          </p>
          <p>Dit is ook de plek waar je de voorraad aanpast: in de lijst is het getal enkel om te lezen.</p>
          <p>
            Vervalt het niet (borden, bekers, kuisgerief), laat de vervaldatum dan leeg. Zo&apos;n lading gaat als
            laatste op, en één lading zonder datum volstaat voor zulke items.
          </p>
        </InfoTip>
      }
    >
      <div className="@container grid gap-3">
        <ul className="divide-y divide-vtk-navy/10">
          {item.batches.map((batch) => (
            <li key={batch.id} className="flex items-end gap-2 py-3 first:pt-0">
              <SaveForm
                action={saveFlesserkeBatchAction}
                submitLabel="Opslaan"
                savingLabel="Opslaan..."
                savedMessage="Lading opgeslagen."
                errorMessages={BATCH_ERRORS}
                className={`min-w-0 flex-1 ${batchRowClass}`}
                footer={({ submitButton }) => submitButton}
                submitVariant="ghost"
              >
                <input type="hidden" name="batchId" value={batch.id} />
                <input type="hidden" name="itemId" value={item.id} />
                <Field label="Aantal">
                  <input
                    type="number"
                    name="quantity"
                    min={0}
                    defaultValue={batch.quantity}
                    data-size="small"
                    className={fieldClass}
                  />
                </Field>
                <Field label="Vervaldatum">
                  <input
                    type="date"
                    name="expiryDate"
                    defaultValue={dateInputValue(batch.expiryDate)}
                    data-size="small"
                    className={fieldClass}
                  />
                </Field>
                <div className="col-span-2 @2xl:col-span-1">
                  <Field label="Notitie">
                    <input
                      type="text"
                      name="note"
                      defaultValue={batch.note ?? ''}
                      placeholder="Bv. gekocht bij Colruyt Heverlee"
                      data-size="small"
                      className={fieldClass}
                    />
                  </Field>
                </div>
              </SaveForm>
              <span className="grid h-10 place-items-center">
                <ConfirmActionButton
                  label="Lading verwijderen"
                  srLabel={`Lading verwijderen: ${item.name}, ${dateLabel(batch.expiryDate)}`}
                  successMessage="Lading verwijderd."
                  action={deleteFlesserkeBatchAction.bind(null, batch.id)}
                  destructive
                  dialogTitle="Deze lading verwijderen?"
                  dialogDescription={`De voorraad van ${item.name} zakt met ${batch.quantity}. De andere ladingen en de historiek blijven staan.`}
                  icon={<LogisticsIcon name="trash" className="h-4 w-4" />}
                />
              </span>
            </li>
          ))}
        </ul>

        {adding ? (
          <SaveForm
            action={saveFlesserkeBatchAction}
            submitLabel="Lading toevoegen"
            savingLabel="Toevoegen..."
            savedMessage="Lading toegevoegd."
            errorMessages={BATCH_ERRORS}
            onSuccess={() => setAdding(false)}
            className={batchRowClass}
            footer={({ submitButton }) => (
              <div className="col-span-2 flex items-center gap-2 @2xl:col-span-1">
                {submitButton}
                <IconButton icon="close" size="small" label="Annuleren" onClick={() => setAdding(false)} />
              </div>
            )}
          >
            <input type="hidden" name="itemId" value={item.id} />
            <Field label="Aantal">
              <input
                type="number"
                name="quantity"
                min={0}
                defaultValue={0}
                data-size="small"
                className={fieldClass}
              />
            </Field>
            <Field label="Vervaldatum">
              <input type="date" name="expiryDate" data-size="small" className={fieldClass} />
            </Field>
            <div className="col-span-2 @2xl:col-span-1">
              <Field label="Notitie">
                <input type="text" name="note" data-size="small" className={fieldClass} />
              </Field>
            </div>
          </SaveForm>
        ) : (
          <div>
            <AddButton onClick={() => setAdding(true)}>Lading</AddButton>
          </div>
        )}
      </div>
    </FormPart>
  );
}

export function FlesserkeManager({
  categories,
  items,
  initialExpiring = false,
}: {
  categories: UitleenFlesserkeCategory[];
  items: AdminFlesserkeItem[];
  /** `?vervalt=maand`: de link op het beheeroverzicht opent de lijst gefilterd. */
  initialExpiring?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [onlyExpiring, setOnlyExpiring] = useState(initialExpiring);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [holdersId, setHoldersId] = useState<string | null>(null);
  const [openPanel, setOpenPanel] = useState<FlesserkePanel>(items.some((item) => item.active) ? null : 'item');
  const sort = useSort<FlesserkeSortKey>('name');

  const active = items.filter((i) => i.active);
  const inactive = items.filter((i) => !i.active);
  const activeCategories = categories.filter((c) => c.active);
  const inactiveCategories = categories.filter((c) => !c.active);
  const stockCount = active.reduce((total, item) => total + item.quantity, 0);
  const categoryNameOf = (id: string | null) => categories.find((c) => c.id === id)?.name ?? 'Overig';
  const expiringCount = active.filter((item) => item.quantity > 0 && isExpiringSoon(item.expiryDate)).length;

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const nameOf = (id: string | null) => categories.find((c) => c.id === id)?.name ?? 'Overig';
    const filtered = active
      .filter((item) => activeCategory === 'all' || (item.categoryId ?? 'overig') === activeCategory)
      .filter((item) => !onlyExpiring || (item.quantity > 0 && isExpiringSoon(item.expiryDate)))
      .filter(
        (item) =>
          !needle ||
          item.name.toLowerCase().includes(needle) ||
          (item.brand ?? '').toLowerCase().includes(needle) ||
          formatContentAmount(item.contentAmount, item.contentUnit).toLowerCase().includes(needle)
      );
    return [...filtered].sort((a, b) => {
      if (sort.key === 'category') return compareText(nameOf(a.categoryId), nameOf(b.categoryId), sort.dir);
      if (sort.key === 'expiry') return compareExpiry(a.expiryDate, b.expiryDate, sort.dir);
      return compareText(a.name, b.name, sort.dir);
    });
  }, [active, categories, search, activeCategory, onlyExpiring, sort.key, sort.dir]);

  const togglePanel = (panel: Exclude<FlesserkePanel, null>) =>
    setOpenPanel((current) => (current === panel ? null : panel));

  return (
    <Stack>
      <AdminHead
        title="Flesserke"
        info={
          <InfoTip label="Hoe de voorraad van het flesserke werkt">
            <p>
              Beschikbaar is de voorraad min wat gereserveerd is. Een aanvraag reserveert vanaf het indienen; klik op
              het gereserveerde aantal om te zien welke.
            </p>
            <p>Rood vervalt binnen een maand of is al vervallen.</p>
            <p>Het aantal pas je aan bij de ladingen, achter het potlood.</p>
            <p>
              Iets over van de Collect&amp;Go-boodschappen van een evenement? Scan het, met de bestelling erbij: een
              code die we nog niet kennen, koppel je dan aan een van haar producten.
            </p>
          </InfoTip>
        }
        note={`${active.length} ${active.length === 1 ? 'item' : 'items'}, samen ${stockCount} ${stockCount === 1 ? 'stuk' : 'stuks'}`}
        actions={
          <>
            <ButtonLink href="/beheer/collectengo" variant="light" icon="basket">
              Collect&amp;Go
            </ButtonLink>
            {/* M2: voorraad toevoegen met een scanner (of de streepjescode intikken). */}
            <ButtonLink href="/beheer/flesserke/scannen" variant="light" icon="scan">
              Scannen
            </ButtonLink>
            <ActionButton
              icon="plus"
              aria-expanded={openPanel === 'item'}
              aria-controls="flesserke-new-item-panel"
              onClick={() => togglePanel('item')}
            >
              Nieuw item
            </ActionButton>
          </>
        }
      />

      {openPanel === 'item' ? (
        <Section
          id="flesserke-new-item-panel"
          title="Nieuw item"
          note="Het aantal en de vervaldatum worden de eerste lading."
          action={<IconButton icon="close" size="small" label="Formulier sluiten" onClick={() => setOpenPanel(null)} />}
        >
          <SaveForm
            action={saveFlesserkeItemAction}
            submitLabel="Item toevoegen"
            savingLabel="Toevoegen..."
            savedMessage="Item toegevoegd."
            errorMessages={ITEM_ERRORS}
            className="grid gap-5"
          >
            <ItemFields categories={categories} />
          </SaveForm>
        </Section>
      ) : null}

      {openPanel === 'categories' ? (
        <CategoryManager
          id="flesserke-categories-panel"
          categories={activeCategories}
          itemCount={(id) => active.filter((item) => item.categoryId === id).length}
          retired={
            inactiveCategories.length > 0
              ? `${inactiveCategories.length} categorie(ën) niet meer in de lijst.`
              : undefined
          }
          saveAction={saveFlesserkeCategoryAction}
          errorMessages={CATEGORY_ERRORS}
          remove={{
            label: 'Uit lijst halen',
            done: 'Categorie uit de lijst gehaald.',
            dialogTitle: 'Categorie uit de lijst halen?',
            action: deactivateFlesserkeCategoryAction,
          }}
          onClose={() => setOpenPanel(null)}
        />
      ) : null}

      <Toolbar>
        <ToolbarGroup>
          <SegButtons
            label="Welke items"
            active={onlyExpiring ? 'expiring' : 'all'}
            onChange={(key) => setOnlyExpiring(key === 'expiring')}
            items={[
              { key: 'all', label: 'Alles', count: active.length },
              { key: 'expiring', label: 'Vervalt binnen een maand', count: expiringCount },
            ]}
          />
          <CategoryFilter
            categories={activeCategories}
            value={activeCategory}
            onChange={setActiveCategory}
            managing={openPanel === 'categories'}
            controls="flesserke-categories-panel"
            onManage={() => togglePanel('categories')}
          />
        </ToolbarGroup>
        <SearchField
          label="Zoek een item"
          placeholder="Zoek een item of merk"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </Toolbar>

      <Group>
        {shown.length === 0 ? (
          <Empty>
            {active.length === 0
              ? 'Er staat nog niets in de lijst. Voeg een item toe, scan een product of lees een Collect&Go-bestelling in.'
              : onlyExpiring && expiringCount === 0
                ? 'Niets vervalt binnen een maand.'
                : 'Geen item voldoet aan je filters.'}
          </Empty>
        ) : (
          <StockPanel
            label="Voorraad van het flesserke"
            sort={sort}
            main={[
              { key: 'name', label: 'Naam' },
              { key: 'category', label: 'Categorie' },
            ]}
            middle={[{ key: 'expiry', label: 'Vervalt' }]}
            figures={['Gereserveerd', 'Beschikbaar', 'Voorraad']}
          >
            {shown.map((item) => {
              const available = item.quantity - item.reserved;
              const soon = isExpiringSoon(item.expiryDate);
              const editing = editingId === item.id;
              const holdersOpen = holdersId === item.id && item.holders.length > 0;
              const content = formatContentAmount(item.contentAmount, item.contentUnit);
              const location = [item.locationShelf, item.locationRack].filter(Boolean).join(', ');
              return (
                <StockRow
                  key={item.id}
                  name={item.name}
                  title={<FlesserkeItemName name={item.name} colruytUrl={item.colruytUrl} />}
                  icon="bottle"
                  tone={soon ? 'danger' : undefined}
                  meta={
                    <>
                      {item.brand ? <Meta label="Merk">{item.brand}</Meta> : null}
                      {content ? <Meta label="Inhoud">{content}</Meta> : null}
                      <Meta label="Categorie">{categoryNameOf(item.categoryId)}</Meta>
                      {location ? (
                        <Meta icon="pin" label="Locatie">
                          {location}
                        </Meta>
                      ) : null}
                    </>
                  }
                  middle={
                    <MetaLine>
                      {item.expiryDate ? (
                        <Meta icon="clock" label="Vervalt" tone={soon ? 'danger' : undefined}>
                          {dateLabel(item.expiryDate)}
                        </Meta>
                      ) : null}
                      {item.batches.length === 0 ? <Meta tone="warn">Geen lading</Meta> : null}
                      {item.batches.length > 1 ? <Meta>{item.batches.length} ladingen</Meta> : null}
                    </MetaLine>
                  }
                  figures={[
                    {
                      label: 'Gereserveerd',
                      tone: item.reserved === 0 ? 'quiet' : undefined,
                      value: (
                        <ReservedToggle
                          item={item}
                          open={holdersOpen}
                          onToggle={() => setHoldersId(holdersId === item.id ? null : item.id)}
                        />
                      ),
                    },
                    { label: 'Beschikbaar', value: available, tone: available <= 0 ? 'danger' : undefined },
                    { label: 'Voorraad', value: item.quantity },
                  ]}
                  editing={editing}
                  onToggleEdit={() => setEditingId(editing ? null : item.id)}
                  actions={
                    <ConfirmActionButton
                      label="Uit lijst"
                      srLabel={`Uit lijst: ${item.name}`}
                      successMessage="Uit de lijst gehaald."
                      action={setFlesserkeItemActiveAction.bind(null, item.id, false)}
                      destructive
                      dialogTitle="Uit de flesserke-lijst halen?"
                      dialogDescription={`Leden kunnen ${item.name} niet meer aanvragen; de historiek blijft bewaard.`}
                      icon={<LogisticsIcon name="hide" className="h-4 w-4" />}
                    />
                  }
                  below={
                    holdersOpen || editing ? (
                      <div className="grid gap-5">
                        {holdersOpen ? <HolderList item={item} /> : null}
                        {editing ? (
                          <>
                            <SaveForm
                              action={saveFlesserkeItemAction}
                              submitLabel="Wijzigingen opslaan"
                              savingLabel="Opslaan..."
                              savedMessage="Item opgeslagen."
                              errorMessages={ITEM_ERRORS}
                              className="grid gap-5 border-t border-vtk-navy/10 pt-4"
                            >
                              <ItemFields item={item} categories={categories} />
                            </SaveForm>
                            <BatchEditor item={item} />
                          </>
                        ) : null}
                      </div>
                    ) : null
                  }
                />
              );
            })}
          </StockPanel>
        )}
      </Group>

      {inactive.length > 0 ? (
        <p className="text-[13px] text-vtk-muted">{inactive.length} item(s) staan niet meer in de lijst.</p>
      ) : null}
    </Stack>
  );
}
