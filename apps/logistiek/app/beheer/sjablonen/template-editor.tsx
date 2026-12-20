'use client';

import { useCallback, useMemo, useState } from 'react';
import { saveTemplateAction } from '@/app/actions/beheer';
import { SaveForm } from '@/components/ui/save-form';
import { CatalogEntryCard, DepotMarker } from '@/app/materiaal/catalog-entry-card';
import { SourceSwitch } from '@/app/materiaal/source-switch';
import { catalogCopy } from '@/app/materiaal/catalog-copy';
import {
  DEFAULT_SOURCE,
  entryMax,
  type CatalogEntry,
  type CatalogSource,
  type CatalogSourceKey,
} from '@/lib/catalog-entry';
import { quotedList } from '@/lib/request-template';

/**
 * Een sjabloon met de hand samenstellen: dezelfde catalogus als /materiaal,
 * met de keuze tussen de loods en het depot van de provincie (D15) en dezelfde
 * kaarten, zonder de datums, het evenement en de contactvelden. Die horen bij
 * een aanvraag en niet bij een sjabloon; een sjabloon is enkel een
 * materiaallijst.
 *
 * Wat er wel bij hoort: de bron, de drill-down per categorie, het zoekveld en
 * de plus/min-teller. Wie een sjabloon opstelt zoekt op precies dezelfde manier
 * als wie een aanvraag indient, en een tweede, kalere itemkiezer leren kennen
 * is werk zonder opbrengst.
 *
 * De bron staat in de staat van de editor en niet in de URL: de editor zelf
 * staat er ook niet in (een herlaadbeurt sluit hem). Een detailvenster opent in
 * een nieuw tabblad, zodat wat je al koos niet verdwijnt.
 */
const ERRORS = {
  NAME_REQUIRED: 'Geef het sjabloon een naam, bv. "Cantus".',
  NO_LINES: 'Kies minstens één item uit de loods of het depot; een leeg sjabloon vult niets in.',
  // DEPOT_GONE heeft geen vaste tekst: de server noemt het artikel.
};

/** De zin onder de keuze van de bron, voor wie een sjabloon opstelt in plaats van aanvraagt. */
const SOURCE_LEAD: Record<CatalogSourceKey, string> = {
  loods: 'Materiaal van VTK, uit onze loods.',
  depot:
    'Artikels uit het depot van de provincie. Wie het sjabloon toepast, krijgt ze in de groep "Uit het depot (provincie)" van zijn aanvraag, hoogstens het maximum per aanvraag; een externe niet, want het depot is enkel voor posten, werkgroepen en jaarwerkingen.',
};

const inputClass =
  'h-10 min-w-0 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm text-vtk-ink';

export type TemplateDraft = {
  id: string;
  name: string;
  description: string;
  /** Aantal per item uit de loods (`UitleenItem.id`). */
  quantities: Record<string, number>;
  /** Aantal per artikel uit het depot (`ProvincieItem.id`). */
  depotQuantities: Record<string, number>;
  /**
   * Lijnen die de editor niet kan tonen omdat ze niet meer in de catalogus
   * staan; ze vallen weg bij het opslaan, en de editor zegt dat.
   */
  dropped: { loods: string[]; depot: string[] };
};

type Chosen = { entry: CatalogEntry; quantity: number };

export function TemplateEditor({
  sources,
  initial,
  onDone,
  onCancel,
}: {
  /** De loods en het depot van de provincie, zoals op /materiaal. */
  sources: CatalogSource[];
  /** Leeg voor een nieuw sjabloon. */
  initial?: TemplateDraft;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = catalogCopy.nl;
  const [quantities, setQuantities] = useState<Record<string, number>>(initial?.quantities ?? {});
  const [depotQuantities, setDepotQuantities] = useState<Record<string, number>>(initial?.depotQuantities ?? {});
  const sourceKeys = useMemo(() => sources.map((source) => source.key), [sources]);
  const [source, setSource] = useState<CatalogSourceKey>(sourceKeys[0] ?? DEFAULT_SOURCE);
  const [search, setSearch] = useState('');
  // Per bron de open categorie: die van de loods en die van de provincie hebben
  // niets met elkaar te maken.
  const [categoryBySource, setCategoryBySource] = useState<Partial<Record<CatalogSourceKey, string>>>({});
  const activeCategory = categoryBySource[source] ?? 'all';
  const setActiveCategory = useCallback(
    (category: string) => setCategoryBySource((current) => ({ ...current, [source]: category })),
    [source]
  );

  const catalog = useMemo(() => sources.find((entry) => entry.key === source)?.categories ?? [], [sources, source]);
  const entriesOf = useCallback(
    (key: CatalogSourceKey) =>
      new Map(
        (sources.find((entry) => entry.key === key)?.categories ?? [])
          .flatMap((category) => category.items)
          .map((entry) => [entry.id, entry])
      ),
    [sources]
  );
  const loodsById = useMemo(() => entriesOf('loods'), [entriesOf]);
  const depotById = useMemo(() => entriesOf('depot'), [entriesOf]);

  const chosenOf = (counts: Record<string, number>, byId: Map<string, CatalogEntry>): Chosen[] =>
    Object.entries(counts)
      .filter(([, quantity]) => quantity > 0)
      .map(([id, quantity]) => ({ entry: byId.get(id), quantity }))
      .filter((row): row is Chosen => Boolean(row.entry))
      .sort((a, b) => a.entry.name.localeCompare(b.entry.name, 'nl'));
  const chosenLoods = chosenOf(quantities, loodsById);
  const chosenDepot = chosenOf(depotQuantities, depotById);
  const chosenCount = chosenLoods.length + chosenDepot.length;

  /** Een aantal zetten, tussen 0 en de grens van de kaart (voorraad of het maximum van de provincie). */
  const setCount = (key: CatalogSourceKey, id: string, next: number) => {
    const entry = (key === 'depot' ? depotById : loodsById).get(id);
    const clamped = Math.min(Math.max(next, 0), entry ? entryMax(entry) : 0);
    (key === 'depot' ? setDepotQuantities : setQuantities)((current) => {
      if (clamped === 0) {
        const { [id]: _removed, ...rest } = current;
        return rest;
      }
      return { ...current, [id]: clamped };
    });
  };

  const needle = search.trim().toLowerCase();
  const shownCatalog = useMemo(() => {
    const matches = (item: CatalogEntry) =>
      item.name.toLowerCase().includes(needle) ||
      (item.description ?? '').toLowerCase().includes(needle) ||
      (item.subtitle ?? '').toLowerCase().includes(needle) ||
      (item.depot?.rentMagicId ?? '').toLowerCase().includes(needle);
    return catalog
      .filter((category) => activeCategory === 'all' || category.id === activeCategory)
      .map((category) => ({ ...category, items: needle ? category.items.filter(matches) : category.items }))
      .filter((category) => category.items.length > 0);
  }, [catalog, activeCategory, needle]);

  const browsing = Boolean(needle) || activeCategory !== 'all';
  const dropped = initial?.dropped ?? { loods: [], depot: [] };

  const chip = (key: CatalogSourceKey, row: Chosen) => (
    <li
      key={row.entry.id}
      className="flex items-center gap-2 rounded-full bg-vtk-surface px-3 py-1 text-sm text-vtk-ink shadow-sm"
    >
      <span className="font-semibold tabular-nums">{row.quantity}×</span>
      <span>{row.entry.name}</span>
      <button
        type="button"
        onClick={() => setCount(key, row.entry.id, 0)}
        title="Uit het sjabloon halen"
        className="grid h-6 w-6 place-items-center rounded-full text-vtk-muted transition hover:bg-vtk-paper hover:text-vtk-ink"
        aria-label={`${row.entry.name} uit het sjabloon halen`}
      >
        ×
      </button>
    </li>
  );
  const groupLabel = 'text-xs font-semibold uppercase tracking-wide text-vtk-muted';

  return (
    <SaveForm
      action={saveTemplateAction}
      submitLabel={initial ? 'Sjabloon opslaan' : 'Sjabloon aanmaken'}
      savingLabel="Opslaan..."
      savedMessage={initial ? 'Sjabloon bijgewerkt.' : 'Sjabloon aangemaakt; het staat nu in het aanvraagformulier.'}
      errorMessages={ERRORS}
      onSuccess={onDone}
      className="grid gap-4 rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-5 sm:p-6"
    >
      {initial ? <input type="hidden" name="templateId" value={initial.id} /> : null}
      <input
        type="hidden"
        name="lines"
        value={JSON.stringify(chosenLoods.map((row) => ({ itemId: row.entry.id, quantity: row.quantity })))}
      />
      <input
        type="hidden"
        name="depotLines"
        value={JSON.stringify(chosenDepot.map((row) => ({ provincieItemId: row.entry.id, quantity: row.quantity })))}
      />

      <div>
        <h3 className="text-lg font-semibold tracking-tight text-vtk-ink">
          {initial ? `Sjabloon aanpassen: ${initial.name}` : 'Nieuw sjabloon'}
        </h3>
        <p className="mt-1 text-sm text-vtk-muted">
          Enkel de materiaallijst, uit de loods en uit het depot van de provincie. Datums, evenement en
          contactgegevens vult het lid zelf in wanneer het het sjabloon gebruikt.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-xs font-medium text-vtk-muted">
          Naam
          <input
            type="text"
            name="name"
            defaultValue={initial?.name ?? ''}
            placeholder="Bv. Cantus"
            className={inputClass}
          />
        </label>
        <label className="grid gap-1 text-xs font-medium text-vtk-muted">
          Toelichting <span className="font-normal">(optioneel)</span>
          <input
            type="text"
            name="description"
            defaultValue={initial?.description ?? ''}
            placeholder="Bv. zonder de vaten"
            className={inputClass}
          />
        </label>
      </div>

      {/* Het gekozene bovenaan en niet onderaan: bij 405 items scroll je anders
          terug naar boven om te zien wat er al in zit. In de twee groepen van
          "Jouw aanvraag" zodra er iets uit het depot bij is. */}
      <div className="rounded-[14px] border border-vtk-navy/10 bg-vtk-paper/50 p-4">
        <p className="text-sm font-medium text-vtk-ink">
          In dit sjabloon{chosenCount > 0 ? ` (${chosenCount})` : ''}
        </p>
        {chosenCount === 0 ? (
          <p className="mt-1 text-xs text-vtk-muted">Nog niets gekozen. Zoek hieronder of open een categorie.</p>
        ) : chosenDepot.length === 0 ? (
          <ul className="mt-2 flex flex-wrap gap-2">{chosenLoods.map((row) => chip('loods', row))}</ul>
        ) : (
          <div className="mt-2 grid gap-3">
            {chosenLoods.length > 0 ? (
              <div>
                <h4 className={groupLabel}>{t.cartLoods}</h4>
                <ul className="mt-1.5 flex flex-wrap gap-2">{chosenLoods.map((row) => chip('loods', row))}</ul>
              </div>
            ) : null}
            <div>
              <h4 className="flex items-center gap-1.5">
                <span aria-hidden="true">
                  <DepotMarker locale="nl" />
                </span>
                <span className={groupLabel}>{t.cartDepot}</span>
              </h4>
              <ul className="mt-1.5 flex flex-wrap gap-2">{chosenDepot.map((row) => chip('depot', row))}</ul>
            </div>
          </div>
        )}
        {dropped.loods.length > 0 || dropped.depot.length > 0 ? (
          <p className="mt-2 text-xs text-vtk-warn">
            {[
              dropped.loods.length > 0
                ? `${quotedList(dropped.loods)} ${dropped.loods.length === 1 ? 'staat' : 'staan'} niet meer in onze catalogus.`
                : null,
              dropped.depot.length > 0
                ? `${quotedList(dropped.depot)} ${dropped.depot.length === 1 ? 'staat' : 'staan'} niet meer in de catalogus van de provincie.`
                : null,
            ]
              .filter(Boolean)
              .join(' ')}{' '}
            Wanneer je opslaat, {dropped.loods.length + dropped.depot.length === 1 ? 'verdwijnt het' : 'verdwijnen ze'} uit
            het sjabloon.
          </p>
        ) : null}
      </div>

      {/* Waar het vandaan komt (D15), boven de zoekbalk, zoals op /materiaal. */}
      <SourceSwitch
        sources={sourceKeys}
        active={source}
        onChoose={(next) => {
          setSource(next);
          setSearch('');
        }}
        locale="nl"
        lead={SOURCE_LEAD}
      />

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          // Enter zoekt, het slaat het sjabloon niet op.
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault();
          }}
          placeholder={t.searchPlaceholder[source]}
          aria-label={t.searchPlaceholder[source].replace(/\.\.\.$/, '')}
          className="h-10 min-w-[200px] flex-1 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm text-vtk-ink"
        />
        <select
          value={activeCategory}
          onChange={(event) => setActiveCategory(event.target.value)}
          aria-label="Filter op categorie"
          className={inputClass}
        >
          <option value="all">Alle categorieën</option>
          {catalog.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
      </div>

      {/* Zoals in het aanvraagformulier: eerst de categorietegels, en pas na een
          klik of een zoekterm de items zelf. */}
      {catalog.length === 0 ? (
        <p className="rounded-[14px] border border-dashed border-vtk-navy/20 bg-vtk-surface px-4 py-4 text-sm text-vtk-muted">
          {t.emptySource[source]}
        </p>
      ) : !browsing ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {catalog.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => setActiveCategory(category.id)}
              className="min-h-20 rounded-[16px] border border-vtk-navy/10 bg-vtk-surface p-4 text-left transition hover:border-vtk-navy/35"
            >
              <span className="block text-sm font-semibold text-vtk-ink">{category.name}</span>
              <span className="mt-1 block text-xs text-vtk-muted">{category.items.length} items</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="grid gap-4">
          {!needle ? (
            <button
              type="button"
              onClick={() => setActiveCategory('all')}
              className="justify-self-start text-sm font-semibold text-vtk-navy"
            >
              ← Alle categorieën
            </button>
          ) : null}

          {shownCatalog.length === 0 ? (
            <p className="rounded-[14px] border border-dashed border-vtk-navy/20 bg-vtk-surface px-4 py-4 text-sm text-vtk-muted">
              Niets gevonden.
            </p>
          ) : null}

          {shownCatalog.map((category) => (
            <section
              key={category.id}
              className="@container rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-5"
            >
              <h4 className="text-base font-semibold tracking-tight text-vtk-ink">{category.name}</h4>
              <ul className="mt-3 grid gap-3 @lg:grid-cols-2 @4xl:grid-cols-3">
                {category.items.map((item) => (
                  <CatalogEntryCard
                    key={item.id}
                    entry={item}
                    view="cards"
                    quantity={(item.source === 'depot' ? depotQuantities : quantities)[item.id] ?? 0}
                    onQuantity={(next) => setCount(item.source, item.id, next)}
                    locale="nl"
                    categoryName={category.name}
                    charged={false}
                    showSource
                    detailInNewTab
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={onCancel}
        className="justify-self-start text-sm text-vtk-muted underline underline-offset-2"
      >
        Annuleren
      </button>
    </SaveForm>
  );
}
