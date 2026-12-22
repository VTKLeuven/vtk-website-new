'use client';

import type { RefObject } from 'react';
import { LogisticsIcon } from '@/components/logistics-icon';
import type { LeftoverTarget, NewLeftoverProduct } from '@/lib/collectengo/leftover';
import { collectGoQuantityLabel } from '@/lib/collectgo-order';
import { searchScanItems, type ScanItem } from '@/lib/flesserke-barcode';
import { CONTENT_UNITS, formatContentAmount } from '@/lib/uitleen';

export type ScanItemView = ScanItem & { quantity: number };

/** Een lijn van de gekozen bestelling, zoals de server ze voorbereidt. */
export type OrderLineView = {
  id: string;
  productName: string;
  note: string | null;
  unit: 'PIECE' | 'WEIGHT';
  quantity: number;
  quantityText: string | null;
  target: LeftoverTarget;
  hasCode: boolean;
};

/** Waar een onbekende code aan gekoppeld wordt: een bestaand product of een nieuw. */
export type ScanTarget = { kind: 'existing'; itemId: string } | ({ kind: 'new' } & NewLeftoverProduct);

export function itemLabel(item: ScanItem): string {
  return [item.brand, item.name, item.content].filter(Boolean).join(' ');
}

export function newProductLabel(product: NewLeftoverProduct): string {
  return [product.brand, product.name, formatContentAmount(product.contentAmount, product.contentUnit)]
    .filter(Boolean)
    .join(' ');
}

export function targetLabel(target: ScanTarget, itemsById: Map<string, ScanItemView>): string {
  if (target.kind === 'new') return newProductLabel(target) || 'nieuw product';
  const item = itemsById.get(target.itemId);
  return item ? itemLabel(item) : 'een product dat niet meer in de lijst staat';
}

function confidenceText(target: LeftoverTarget): string {
  if (target.kind === 'new') return 'nieuw product';
  if (target.confidence === 'LINKED' || target.confidence === 'REMEMBERED') return 'zoals vorige keer';
  if (target.confidence === 'EXACT') return 'zelfde naam en inhoud';
  return 'voorstel, kijk na';
}

/**
 * De producten van de bestelling als grote knoppen (M31): bij een onbekende
 * code kies je uit de vijf tot twintig producten van die bestelling in plaats
 * van uit de hele catalogus. Elke knop zegt waar het product in het flesserke
 * landt, en welke al een code hebben.
 */
export function OrderProducts({
  lines,
  itemsById,
  chosenLineId,
  onChoose,
}: {
  lines: OrderLineView[];
  itemsById: Map<string, ScanItemView>;
  chosenLineId: string | null;
  onChoose: (line: OrderLineView) => void;
}) {
  if (lines.length === 0) {
    return <p className="text-sm text-vtk-muted">Er staan geen producten in deze bestelling.</p>;
  }
  return (
    <ul className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
      {lines.map((line) => {
        const chosen = chosenLineId === line.id;
        const destination =
          line.target.kind === 'new'
            ? newProductLabel(line.target)
            : targetLabel({ kind: 'existing', itemId: line.target.itemId }, itemsById);
        return (
          <li key={line.id}>
            <button
              type="button"
              aria-pressed={chosen}
              onClick={() => onChoose(line)}
              className={`grid min-h-16 w-full gap-1 rounded-[14px] border px-4 py-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vtk-ink ${
                chosen
                  ? 'border-vtk-ink bg-vtk-paper shadow-sm'
                  : 'border-vtk-navy/15 bg-vtk-surface hover:border-vtk-navy/45'
              }`}
            >
              <span className="flex items-start justify-between gap-3">
                <span className="text-[15px] font-semibold leading-snug text-vtk-ink">{line.productName}</span>
                <span className="shrink-0 text-sm tabular-nums text-vtk-muted">{collectGoQuantityLabel(line)}</span>
              </span>
              {line.note ? <span className="text-sm text-vtk-body">{line.note}</span> : null}
              <span className="text-xs text-vtk-muted">
                Wordt {destination}, {confidenceText(line.target)}
              </span>
              {line.hasCode ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-vtk-ink">
                  <LogisticsIcon name="check" className="h-3.5 w-3.5" />
                  Heeft al een code
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const fieldClass = 'h-10 min-w-0 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm text-vtk-ink';

/**
 * Een bestaand product zoeken of een nieuw aanmaken, voor een onbekende code.
 * Zonder bestelling is dit de enige weg; met een bestelling de terugval voor
 * wat er niet in staat, en de plek om een voorgestelde bestemming te wijzigen.
 */
export function TargetPicker({
  mode,
  onMode,
  items,
  query,
  onQuery,
  target,
  onTarget,
  prefill,
  searchRef,
}: {
  mode: 'search' | 'new';
  onMode: (mode: 'search' | 'new') => void;
  items: ScanItemView[];
  query: string;
  onQuery: (query: string) => void;
  target: ScanTarget | null;
  onTarget: (target: ScanTarget | null) => void;
  /** Voorgevuld bij "Nieuw product": de naam uit de mail, of leeg. */
  prefill: NewLeftoverProduct;
  searchRef: RefObject<HTMLInputElement | null>;
}) {
  const results = searchScanItems(items, query);
  const chosenId = target?.kind === 'existing' ? target.itemId : null;
  const draft: NewLeftoverProduct = target?.kind === 'new' ? target : prefill;
  const setDraft = (patch: Partial<NewLeftoverProduct>) => onTarget({ kind: 'new', ...draft, ...patch });

  const tab = (value: 'search' | 'new', label: string) => (
    <button
      type="button"
      aria-pressed={mode === value}
      onClick={() => {
        onMode(value);
        if (value === 'new') onTarget({ kind: 'new', ...draft });
        else if (target?.kind === 'new') onTarget(null);
      }}
      className={`min-h-10 rounded-full border px-4 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vtk-ink ${
        mode === value
          ? 'border-vtk-ink bg-vtk-navy text-vtk-on-emphasis'
          : 'border-vtk-navy/20 bg-vtk-surface text-vtk-ink hover:border-vtk-navy/50'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {tab('search', 'Bestaand product')}
        {tab('new', 'Nieuw product')}
      </div>
      {mode === 'search' ? (
        <>
          <label className="grid gap-1 text-sm sm:max-w-md">
            <span className="font-medium text-vtk-ink">Zoek een product</span>
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => {
                onQuery(event.target.value);
                if (chosenId) onTarget(null);
              }}
              onKeyDown={(event) => {
                // Enter met één resultaat kiest dat; zonder formulier hier doet Enter anders niets.
                if (event.key === 'Enter' && results.length === 1) {
                  event.preventDefault();
                  onTarget({ kind: 'existing', itemId: results[0].id });
                }
              }}
              placeholder="Bv. cola"
              className={fieldClass}
            />
          </label>
          {results.length > 0 ? (
            <fieldset>
              <legend className="sr-only">Kies het product</legend>
              <ul className="grid gap-1.5 sm:max-w-md">
                {results.map((item) => (
                  <li key={item.id}>
                    <label
                      className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${
                        chosenId === item.id
                          ? 'border-vtk-ink bg-vtk-paper text-vtk-ink'
                          : 'border-vtk-navy/15 text-vtk-body hover:border-vtk-navy/40'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="scan-product"
                          checked={chosenId === item.id}
                          onChange={() => onTarget({ kind: 'existing', itemId: item.id })}
                          className="h-4 w-4"
                        />
                        {itemLabel(item)}
                      </span>
                      <span className="shrink-0 tabular-nums text-vtk-muted">{item.quantity} st.</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ) : query.trim() ? (
            <p className="text-sm text-vtk-muted">Geen product gevonden met &quot;{query.trim()}&quot;.</p>
          ) : null}
        </>
      ) : (
        <div className="grid gap-3 sm:max-w-2xl sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            <span className="font-medium text-vtk-ink">Naam van het product</span>
            <input
              type="text"
              value={draft.name}
              onChange={(event) => setDraft({ name: event.target.value })}
              placeholder="Bv. Cola"
              className={fieldClass}
            />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium text-vtk-ink">Merk (optioneel)</span>
            <input
              type="text"
              value={draft.brand}
              onChange={(event) => setDraft({ brand: event.target.value })}
              placeholder="Bv. Coca-Cola"
              className={fieldClass}
            />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium text-vtk-ink">Inhoud (optioneel)</span>
            <input
              type="text"
              inputMode="decimal"
              value={draft.contentAmount}
              onChange={(event) => setDraft({ contentAmount: event.target.value })}
              placeholder="Bv. 1,5"
              className={fieldClass}
            />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium text-vtk-ink">Eenheid</span>
            <select
              value={draft.contentUnit}
              onChange={(event) => setDraft({ contentUnit: event.target.value })}
              className={fieldClass}
            >
              <option value="">Geen</option>
              {CONTENT_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}
