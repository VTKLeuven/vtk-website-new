'use client';

import { useCallback, useMemo, useState } from 'react';
import { saveTemplateAction } from '@/app/actions/beheer';
import { CategoryIcon } from '@/components/category-thumb';
import {
  ActionButton,
  Empty,
  Field,
  fieldClass,
  FieldGrid,
  FormActions,
  GroupTitle,
  Notice,
  RemovableChip,
  SearchField,
  SelectPill,
  Tile,
  Toolbar,
  ToolbarGroup,
} from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { SaveForm } from '@/components/ui/save-form';
import { FormPart } from '@/app/beheer/stock-list';
import { CatalogEntryCard } from '@/app/materiaal/catalog-entry-card';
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
 * regels, zonder de datums, het evenement en de contactvelden. Die horen bij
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
  // Sjablonen zijn van Logistiek: de editor krijgt het Theokot niet als bron.
  theokot: '',
  loods: 'Materiaal van VTK, uit onze loods.',
  depot: 'Van de provincie, hoogstens het maximum per aanvraag. Een externe krijgt ze niet: het depot is enkel voor posten, werkgroepen en jaarwerkingen.',
};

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

  const chips = (key: CatalogSourceKey, rows: Chosen[]) => (
    <ul className="flex flex-wrap gap-2">
      {rows.map((row) => (
        <RemovableChip
          key={row.entry.id}
          label="Uit het sjabloon halen"
          srLabel={`${row.entry.name} uit het sjabloon halen`}
          onRemove={() => setCount(key, row.entry.id, 0)}
        >
          <span>
            <span className="font-semibold tabular-nums">{row.quantity}×</span> {row.entry.name}
          </span>
        </RemovableChip>
      ))}
    </ul>
  );
  const group = (key: CatalogSourceKey, title: string, rows: Chosen[]) => (
    <div className="grid gap-1.5">
      <h4 className="flex items-center gap-1.5 text-[13px] font-medium text-vtk-muted">
        <LogisticsIcon name={key === 'depot' ? 'building' : 'material'} className="h-4 w-4" />
        {title}
      </h4>
      {chips(key, rows)}
    </div>
  );

  return (
    <SaveForm
      action={saveTemplateAction}
      submitLabel={initial ? 'Sjabloon opslaan' : 'Sjabloon aanmaken'}
      savingLabel="Opslaan..."
      savedMessage={initial ? 'Sjabloon bijgewerkt.' : 'Sjabloon aangemaakt; het staat nu in het aanvraagformulier.'}
      errorMessages={ERRORS}
      onSuccess={onDone}
      // Een nieuw sjabloon is een kaart; aanpassen gebeurt in de rij zelf.
      className={initial ? 'mt-1.5 grid gap-5 border-t border-vtk-navy/10 pt-4' : 'kit-card grid gap-5'}
      footer={({ submitButton }) => (
        <FormActions>
          {submitButton}
          <ActionButton variant="light" onClick={onCancel}>
            Annuleren
          </ActionButton>
        </FormActions>
      )}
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
        <h3 className="kit-card-title">{initial ? `Sjabloon aanpassen: ${initial.name}` : 'Nieuw sjabloon'}</h3>
        <p className="kit-card-note">
          Enkel de materiaallijst. Datums, evenement en contactgegevens vult het lid zelf in.
        </p>
      </div>

      <FieldGrid>
        <Field label="Naam">
          <input
            type="text"
            name="name"
            defaultValue={initial?.name ?? ''}
            placeholder="Bv. Cantus"
            className={fieldClass}
          />
        </Field>
        <Field label="Toelichting" optional="optioneel">
          <input
            type="text"
            name="description"
            defaultValue={initial?.description ?? ''}
            placeholder="Bv. zonder de vaten"
            className={fieldClass}
          />
        </Field>
      </FieldGrid>

      {/* Het gekozene bovenaan en niet onderaan: bij 405 items scroll je anders
          terug naar boven om te zien wat er al in zit. In de twee groepen van
          "Jouw aanvraag" zodra er iets uit het depot bij is. */}
      <FormPart title={`In dit sjabloon${chosenCount > 0 ? ` (${chosenCount})` : ''}`}>
        {chosenCount === 0 ? (
          <p className="text-[13.5px] text-vtk-muted">Nog niets gekozen. Zoek hieronder of open een categorie.</p>
        ) : chosenDepot.length === 0 ? (
          chips('loods', chosenLoods)
        ) : (
          <div className="grid gap-3">
            {chosenLoods.length > 0 ? group('loods', t.cartLoods, chosenLoods) : null}
            {group('depot', t.cartDepot, chosenDepot)}
          </div>
        )}
        {dropped.loods.length > 0 || dropped.depot.length > 0 ? (
          <Notice size="small">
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
          </Notice>
        ) : null}
      </FormPart>

      <FormPart title="Materiaal kiezen">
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

        <Toolbar>
          <ToolbarGroup>
            <SelectPill
              label="Filter op categorie"
              value={activeCategory}
              onChange={(event) => setActiveCategory(event.target.value)}
            >
              <option value="all">Alle categorieën</option>
              {catalog.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </SelectPill>
          </ToolbarGroup>
          <SearchField
            label={t.searchPlaceholder[source].replace(/\.\.\.$/, '')}
            placeholder={t.searchPlaceholder[source]}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            // Enter zoekt, het slaat het sjabloon niet op.
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
          />
        </Toolbar>

        {/* Zoals in het aanvraagformulier: eerst de categorietegels, en pas na een
            klik of een zoekterm de items zelf. */}
        {catalog.length === 0 ? (
          <Empty>{t.emptySource[source]}</Empty>
        ) : !browsing ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,230px),1fr))] gap-2.5">
            {catalog.map((category) => (
              <li key={category.id} className="grid">
                <button type="button" onClick={() => setActiveCategory(category.id)} className="kit-choice pr-3!">
                  <Tile>
                    <CategoryIcon categoryName={category.name} />
                  </Tile>
                  <span className="min-w-0 text-left">
                    <span className="kit-choice-title [overflow-wrap:anywhere]">{category.name}</span>
                    <span className="kit-choice-note">
                      {category.items.length} {category.items.length === 1 ? 'item' : 'items'}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="grid gap-5">
            {!needle ? (
              <button type="button" onClick={() => setActiveCategory('all')} className="kit-back">
                <LogisticsIcon name="back" className="h-4 w-4" strokeWidth={2} />
                Alle categorieën
              </button>
            ) : null}

            {shownCatalog.length === 0 ? <Empty>Niets gevonden.</Empty> : null}

            {shownCatalog.map((category) => (
              <section key={category.id} className="grid gap-2.5">
                <GroupTitle as="h3" title={category.name} count={category.items.length} />
                {/* Regels en geen fotokaarten: wie een sjabloon opstelt, zoekt op naam
                    in 405 items. Enkel haarlijnen, want dit staat al in een kaart. */}
                <ul className="kit-panel rounded-none! border-x-0! bg-transparent! text-[13.5px]">
                  {category.items.map((item) => (
                    <CatalogEntryCard
                      key={item.id}
                      entry={item}
                      view="list"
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
      </FormPart>
    </SaveForm>
  );
}
