'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { importCollectEnGoOrderAction } from '@/app/actions/collectengo';
import {
  ActionButton,
  AdminHead,
  CheckRow,
  Facts,
  Field,
  fieldClass,
  Group,
  GroupTitle,
  Meta,
  MetaLine,
  Notice,
  Panel,
  Section,
  Status,
  type StatusTone,
  Tag,
  TextLink,
  Toolbar,
  ToolbarGroup,
} from '@/components/kit';
import { SaveForm } from '@/components/ui/save-form';
import { splitProductName, type MatchSuggestion } from '@/lib/collectengo/match';
import { CONTENT_UNITS, GROCERY_STATUS_LABELS, formatContentAmount, formatEuro } from '@/lib/uitleen';

type OrderView = {
  id: string;
  reservationNumber: string;
  status: 'NEW' | 'IMPORTED' | 'IGNORED';
  customerName: string | null;
  pickupPoint: string | null;
  pickupFrom: Date | null;
  pickupUntil: Date | null;
  orderedAt: Date | null;
  subtotalCents: number | null;
  discountCents: number | null;
  serviceCostCents: number | null;
  totalCents: number | null;
  importedAt: Date | null;
  importedByName: string | null;
};

type LineView = {
  id: string;
  category: string | null;
  productName: string;
  note: string | null;
  unit: 'PIECE' | 'WEIGHT';
  quantity: number;
  quantityText: string | null;
  unitPriceCents: number | null;
  unitPriceBasis: string | null;
  totalPriceCents: number | null;
  depositCents: number | null;
  lineDiscountCents: number | null;
  flesserkeItemId: string | null;
  importedQuantity: number | null;
};

type ItemView = {
  id: string;
  name: string;
  brand: string | null;
  contentAmount: string | null;
  contentUnit: string | null;
  categoryId: string | null;
  quantity: number;
};

type LineState = {
  destination: string; // SKIP, NEW of een itemId
  quantity: string;
  expiry: string;
  name: string;
  brand: string;
  contentAmount: string;
  contentUnit: string;
  categoryId: string;
};

const SKIP = '__skip__';
const NEW = '__new__';

const IMPORT_ERRORS = {
  NOT_FOUND: 'Deze bestelling bestaat niet meer.',
  ALREADY_IMPORTED: 'Deze bestelling is al geïmporteerd; herlaad de pagina.',
  NOTHING_SELECTED: 'Er staat geen enkele lijn aangeduid om te importeren.',
  QUANTITY_INVALID: 'Elk aantal moet minstens 1 zijn.',
  DATE_INVALID: 'Een van de vervaldatums is ongeldig.',
  ITEM_REQUIRED: 'Kies voor elke lijn een bestemming, of zet ze op "niet importeren".',
  NAME_REQUIRED: 'Geef elk nieuw item een naam.',
};

const STATUS_TONES: Record<OrderView['status'], StatusTone> = { NEW: 'wait', IMPORTED: 'ok', IGNORED: 'off' };

const euro = (cents: number | null) => (cents !== null ? formatEuro(cents) : '-');

function dateTimeLabel(date: Date | null): string {
  if (!date) return '-';
  return new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'Europe/Brussels',
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

function pickupLabel(order: OrderView): string {
  if (!order.pickupFrom) return 'onbekend';
  const day = new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'Europe/Brussels', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric',
  }).format(order.pickupFrom);
  const time = (date: Date) =>
    new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' }).format(date);
  return order.pickupUntil
    ? `${day}, ${time(order.pickupFrom)} - ${time(order.pickupUntil)}`
    : `${day}, ${time(order.pickupFrom)}`;
}

function itemLabel(item: ItemView): string {
  const content = formatContentAmount(item.contentAmount, item.contentUnit);
  return [item.brand, item.name, content ? `(${content})` : ''].filter(Boolean).join(' ');
}

function needsAttention(line: LineView, suggestion: MatchSuggestion | null): boolean {
  return suggestion === null || suggestion.confidence === 'FUZZY' || line.unit === 'WEIGHT' || line.note !== null;
}

export function ImportOrderForm({
  order,
  lines,
  items,
  categories,
  suggestions,
  siblings,
  back,
  eventLink,
  reservationNotice,
}: {
  order: OrderView;
  lines: LineView[];
  items: ItemView[];
  categories: Array<{ id: string; name: string }>;
  suggestions: Record<string, MatchSuggestion | null>;
  siblings: Array<{ id: string; receivedAt: Date; status: string }>;
  back: ReactNode;
  eventLink: ReactNode;
  reservationNotice: ReactNode;
}) {
  const router = useRouter();
  const imported = order.status === 'IMPORTED';

  const [state, setState] = useState<Record<string, LineState>>(() =>
    Object.fromEntries(
      lines.map((line) => {
        const suggestion = suggestions[line.id] ?? null;
        const parts = splitProductName(line.productName);
        return [
          line.id,
          {
            destination: suggestion ? suggestion.itemId : NEW,
            quantity: String(line.quantity),
            expiry: '',
            name: parts.name,
            brand: parts.brand ?? '',
            contentAmount: parts.contentAmount ?? '',
            contentUnit: parts.contentUnit ?? '',
            categoryId: '',
          } satisfies LineState,
        ];
      })
    )
  );
  const [bulkExpiry, setBulkExpiry] = useState('');
  const [onlyAttention, setOnlyAttention] = useState(false);

  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const itemsByCategory = useMemo(() => {
    const groups = new Map<string, ItemView[]>();
    for (const item of items) {
      const label = categories.find((category) => category.id === item.categoryId)?.name ?? 'Overig';
      const list = groups.get(label);
      if (list) list.push(item);
      else groups.set(label, [item]);
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], 'nl'));
  }, [items, categories]);

  const groups = useMemo(() => {
    const byCategory = new Map<string, LineView[]>();
    for (const line of lines) {
      const label = line.category ?? 'Zonder categorie';
      const list = byCategory.get(label);
      if (list) list.push(line);
      else byCategory.set(label, [line]);
    }
    return [...byCategory.entries()];
  }, [lines]);

  const selectedCount = lines.filter((line) => state[line.id]?.destination !== SKIP).length;
  const newCount = lines.filter((line) => state[line.id]?.destination === NEW).length;
  const attentionCount = lines.filter((line) => needsAttention(line, suggestions[line.id] ?? null)).length;

  // Colruyt telt het subtotaal vóór promo's, terwijl de prijs per lijn er al af
  // is. Klopt de som niet, dan is er iets misgelezen en zeggen we dat.
  const lineSum = lines.reduce(
    (total, line) => total + (line.totalPriceCents ?? 0) - (line.lineDiscountCents ?? 0),
    0
  );
  const sumMismatch = order.subtotalCents !== null && Math.abs(lineSum - order.subtotalCents) > 1;

  function update(lineId: string, patch: Partial<LineState>) {
    setState((current) => ({ ...current, [lineId]: { ...current[lineId], ...patch } }));
  }

  function applyBulkExpiry() {
    if (!bulkExpiry) return;
    setState((current) => {
      const next = { ...current };
      for (const line of lines) {
        if (next[line.id].destination !== SKIP) next[line.id] = { ...next[line.id], expiry: bulkExpiry };
      }
      return next;
    });
  }

  function setGroup(groupLines: LineView[], skip: boolean) {
    setState((current) => {
      const next = { ...current };
      for (const line of groupLines) {
        if (skip) {
          next[line.id] = { ...next[line.id], destination: SKIP };
        } else if (next[line.id].destination === SKIP) {
          const suggestion = suggestions[line.id] ?? null;
          next[line.id] = { ...next[line.id], destination: suggestion ? suggestion.itemId : NEW };
        }
      }
      return next;
    });
  }

  return (
    <>
      <AdminHead
        back={back}
        title={`Bestelling ${order.reservationNumber}`}
        tags={<Status tone={STATUS_TONES[order.status]}>{GROCERY_STATUS_LABELS[order.status]}</Status>}
      />

      {reservationNotice}

      {sumMismatch ? (
        <Notice tone="danger" size="small">
          De som van de lijnen ({formatEuro(lineSum)}) verschilt van het subtotaal in de mail (
          {formatEuro(order.subtotalCents ?? 0)}). Kijk de lijst na voor je importeert: er is mogelijk een lijn
          verkeerd gelezen.
        </Notice>
      ) : null}

      {siblings.length > 0 ? (
        <Notice size="small">
          <p>
            Er {siblings.length === 1 ? 'is nog een mail' : `zijn nog ${siblings.length} mails`} met reservatienummer{' '}
            {order.reservationNumber} (Collect&amp;Go stuurt een nieuwe mail bij een wijziging).{' '}
            {siblings.map((sibling, index) => (
              <span key={sibling.id}>
                {index > 0 ? ', ' : ''}
                <TextLink href={`/beheer/collectengo/${sibling.id}`}>{dateTimeLabel(sibling.receivedAt)}</TextLink>
              </span>
            ))}
            .
          </p>
        </Notice>
      ) : null}

      <Section>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem] lg:gap-10">
          <Facts
            items={[
              { icon: 'clock', label: 'Afhaalmoment', value: pickupLabel(order) },
              { icon: 'pin', label: 'Afhaalpunt', value: order.pickupPoint ?? '-' },
              { icon: 'person', label: 'Besteld door', value: order.customerName ?? '-', note: dateTimeLabel(order.orderedAt) },
              { icon: 'event', label: 'Evenement', value: eventLink },
            ]}
          />
          <dl className="grid content-start gap-1.5 text-sm [&_dd]:tabular-nums [&_dd]:text-vtk-ink [&_dt]:text-vtk-muted">
            <div className="flex justify-between gap-6">
              <dt>Subtotaal</dt>
              <dd>{euro(order.subtotalCents)}</dd>
            </div>
            <div className="flex justify-between gap-6">
              <dt>Kortingen</dt>
              <dd>{euro(order.discountCents)}</dd>
            </div>
            <div className="flex justify-between gap-6">
              <dt>Servicekost</dt>
              <dd>{euro(order.serviceCostCents)}</dd>
            </div>
            <div className="flex justify-between gap-6 border-t border-vtk-navy/10 pt-2 font-semibold">
              <dt className="text-vtk-ink!">Totaal</dt>
              <dd>{euro(order.totalCents)}</dd>
            </div>
          </dl>
        </div>
      </Section>

      {imported ? (
        <ImportedSummary order={order} lines={lines} itemsById={itemsById} />
      ) : (
        <SaveForm
          action={importCollectEnGoOrderAction}
          submitLabel={`Importeer ${selectedCount} lijn(en)`}
          savingLabel="Importeren..."
          savedMessage="Bestelling geïmporteerd."
          errorMessages={IMPORT_ERRORS}
          submitDisabled={selectedCount === 0}
          onSuccess={() => router.refresh()}
          className="kit"
        >
          <input type="hidden" name="orderId" value={order.id} />

          <div className="grid gap-3">
            <Toolbar>
              <ToolbarGroup>
                <label className="flex flex-wrap items-center gap-2 text-sm text-vtk-body">
                  Vervaldatum voor alle lijnen
                  <input
                    type="date"
                    value={bulkExpiry}
                    onChange={(event) => setBulkExpiry(event.target.value)}
                    data-size="small"
                    className={`${fieldClass} w-40!`}
                  />
                </label>
                <ActionButton variant="light" size="small" onClick={applyBulkExpiry} disabled={!bulkExpiry}>
                  Zet op alle lijnen
                </ActionButton>
              </ToolbarGroup>
              <CheckRow
                checked={onlyAttention}
                onChange={(event) => setOnlyAttention(event.target.checked)}
                label={`Enkel lijnen die aandacht vragen (${attentionCount})`}
              />
            </Toolbar>
            <p className="max-w-2xl text-[13.5px] leading-5 text-vtk-muted">
              {selectedCount} van {lines.length} lijnen gaan naar de voorraad, waarvan {newCount} als nieuw item. De
              prijzen blijven bij de bestelling staan; een lading krijgt enkel het aantal, de vervaldatum en een
              verwijzing naar dit reservatienummer.
            </p>
          </div>

          {groups.map(([label, groupLines]) => {
            const visible = onlyAttention
              ? groupLines.filter((line) => needsAttention(line, suggestions[line.id] ?? null))
              : groupLines;
            if (visible.length === 0) return null;
            const allSkipped = groupLines.every((line) => state[line.id]?.destination === SKIP);
            return (
              <Group key={label}>
                <GroupTitle
                  title={label}
                  count={groupLines.length}
                  action={
                    <ActionButton variant="light" size="small" onClick={() => setGroup(groupLines, !allSkipped)}>
                      {allSkipped ? 'Categorie toch importeren' : 'Hele categorie niet importeren'}
                    </ActionButton>
                  }
                />
                <Panel label={label}>
                  {visible.map((line) => (
                    <LineRow
                      key={line.id}
                      line={line}
                      state={state[line.id]}
                      suggestion={suggestions[line.id] ?? null}
                      itemsByCategory={itemsByCategory}
                      categories={categories}
                      onChange={(patch) => update(line.id, patch)}
                    />
                  ))}
                </Panel>
              </Group>
            );
          })}
        </SaveForm>
      )}
    </>
  );
}

function LineRow({
  line,
  state,
  suggestion,
  itemsByCategory,
  categories,
  onChange,
}: {
  line: LineView;
  state: LineState;
  suggestion: MatchSuggestion | null;
  itemsByCategory: Array<[string, ItemView[]]>;
  categories: Array<{ id: string; name: string }>;
  onChange: (patch: Partial<LineState>) => void;
}) {
  const skipped = state.destination === SKIP;
  const isNew = state.destination === NEW;
  const mode = skipped ? 'skip' : isNew ? 'new' : 'existing';

  return (
    <li
      className={`kit-item grid! gap-x-4 gap-y-3 px-4 py-3.5 @min-[721px]/kit:grid-cols-[minmax(0,1.4fr)_5.5rem_minmax(0,1.6fr)_10rem] @min-[721px]/kit:items-start ${skipped ? 'opacity-60' : ''}`}
    >
      <input type="hidden" name={`mode-${line.id}`} value={mode} />
      <input type="hidden" name={`item-${line.id}`} value={isNew || skipped ? '' : state.destination} />

      <div className="grid min-w-0 gap-1">
        <p className="text-[15px] font-semibold text-vtk-ink">{line.productName}</p>
        <MetaLine>
          {line.unit === 'WEIGHT' ? (
            <Meta icon="alert" tone="warn">
              {line.quantityText ?? 'per gewicht'}, controleer het aantal
            </Meta>
          ) : (
            <Meta strong>{line.quantity === 1 ? '1 stuk' : `${line.quantity} stuks`}</Meta>
          )}
          {line.unitPriceCents !== null ? (
            <Meta>
              {formatEuro(line.unitPriceCents)} per {line.unitPriceBasis ?? 'st'}
            </Meta>
          ) : null}
          {line.totalPriceCents !== null ? <Meta>Totaal {formatEuro(line.totalPriceCents)}</Meta> : null}
          {line.depositCents ? <Meta>Leeggoed {formatEuro(line.depositCents)}</Meta> : null}
        </MetaLine>
        {line.note ? (
          <span>
            <Tag tone="yellow">{line.note}</Tag>
          </span>
        ) : null}
      </div>

      <Field label="Aantal">
        <input
          type="number"
          min={1}
          name={`quantity-${line.id}`}
          value={state.quantity}
          onChange={(event) => onChange({ quantity: event.target.value })}
          disabled={skipped}
          data-size="small"
          className={fieldClass}
        />
      </Field>

      <div className="@container grid min-w-0 gap-3">
        <Field
          label="Bestemming"
          hint={
            suggestion && !skipped
              ? suggestion.confidence === 'REMEMBERED'
                ? 'Zo ging deze vorige keer.'
                : suggestion.confidence === 'EXACT'
                  ? 'Naam en inhoud komen overeen.'
                  : 'Lijkt hierop; kijk zeker na.'
              : undefined
          }
        >
          <select
            value={state.destination}
            onChange={(event) => onChange({ destination: event.target.value })}
            data-size="small"
            className={fieldClass}
          >
            <option value={SKIP}>Niet importeren</option>
            <option value={NEW}>Nieuw item aanmaken</option>
            {itemsByCategory.map(([label, group]) => (
              <optgroup key={label} label={label}>
                {group.map((item) => (
                  <option key={item.id} value={item.id}>
                    {itemLabel(item)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Field>
        {isNew ? (
          <div className="grid grid-cols-2 gap-3 @xs:grid-cols-4">
            <div className="col-span-2">
              <Field label="Naam">
                <input
                  type="text"
                  name={`name-${line.id}`}
                  value={state.name}
                  onChange={(e) => onChange({ name: e.target.value })}
                  data-size="small"
                  className={fieldClass}
                />
              </Field>
            </div>
            <div className="col-span-2">
              <Field label="Merk">
                <input
                  type="text"
                  name={`brand-${line.id}`}
                  value={state.brand}
                  onChange={(e) => onChange({ brand: e.target.value })}
                  data-size="small"
                  className={fieldClass}
                />
              </Field>
            </div>
            <Field label="Inhoud">
              <input
                type="text"
                name={`contentAmount-${line.id}`}
                value={state.contentAmount}
                onChange={(e) => onChange({ contentAmount: e.target.value })}
                data-size="small"
                className={fieldClass}
              />
            </Field>
            <Field label="Eenheid">
              <select
                name={`contentUnit-${line.id}`}
                value={state.contentUnit}
                onChange={(e) => onChange({ contentUnit: e.target.value })}
                data-size="small"
                className={fieldClass}
              >
                <option value="">-</option>
                {CONTENT_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
            </Field>
            <div className="col-span-2">
              <Field label="Categorie">
                <select
                  name={`category-${line.id}`}
                  value={state.categoryId}
                  onChange={(e) => onChange({ categoryId: e.target.value })}
                  data-size="small"
                  className={fieldClass}
                >
                  <option value="">Overig</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </div>
        ) : null}
      </div>

      <Field label="Vervaldatum">
        <input
          type="date"
          name={`expiry-${line.id}`}
          value={state.expiry}
          onChange={(event) => onChange({ expiry: event.target.value })}
          disabled={skipped}
          data-size="small"
          className={fieldClass}
        />
      </Field>
    </li>
  );
}

/** Wat er met deze bestelling gebeurd is; een geïmporteerde mail is enkel nog historiek. */
function ImportedSummary({
  order,
  lines,
  itemsById,
}: {
  order: OrderView;
  lines: LineView[];
  itemsById: Map<string, ItemView>;
}) {
  const importedLines = lines.filter((line) => line.importedQuantity !== null);
  return (
    <Group labelledBy="geimporteerd">
      <GroupTitle
        id="geimporteerd"
        title={`Geïmporteerd op ${dateTimeLabel(order.importedAt)}${order.importedByName ? ` door ${order.importedByName}` : ''}`}
        note={`${importedLines.length} van ${lines.length} lijnen kregen een lading in de flesserke-voorraad.`}
      />
      <div className="kit-table-wrap">
        <table className="kit-table">
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col">In voorraad als</th>
              <th scope="col" data-num>
                Aantal
              </th>
              <th scope="col" data-num>
                Prijs
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => {
              const item = line.flesserkeItemId ? itemsById.get(line.flesserkeItemId) : null;
              return (
                <tr key={line.id}>
                  <td>
                    <span className="font-medium text-vtk-ink">{line.productName}</span>
                    {line.note ? <span className="block text-xs text-vtk-muted">{line.note}</span> : null}
                  </td>
                  <td>
                    {item
                      ? itemLabel(item)
                      : line.importedQuantity !== null
                        ? 'item niet meer in de lijst'
                        : 'niet geïmporteerd'}
                  </td>
                  <td data-num>{line.importedQuantity ?? '-'}</td>
                  <td data-num>{euro(line.totalPriceCents)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Group>
  );
}
