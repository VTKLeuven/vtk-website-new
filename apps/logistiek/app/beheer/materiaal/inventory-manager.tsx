'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { UitleenCategory } from '@prisma/client';
import {
  activateItemAction,
  deactivateCategoryAction,
  deactivateItemAction,
  saveCategoryAction,
  saveItemAction,
  setItemQuantityAction,
} from '@/app/actions/beheer';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { SetContents } from '@/components/set-contents';
import { AlternativesEditor } from '@/components/alternatives-editor';
import { DownloadsEditor, PhotosEditor, PropertiesEditor } from '@/components/catalogue-editors';
import {
  ActionButton,
  AddButton,
  AdminHead,
  CheckRow,
  Empty,
  Field,
  fieldClass,
  FieldGrid,
  FoldGroup,
  Group,
  IconButton,
  Meta,
  SearchField,
  Section,
  Stack,
  Status,
  type StatusTone,
  Tag,
  Toolbar,
  ToolbarGroup,
} from '@/components/kit';
import { TheokotDrawing } from '@/components/theokot-drawing';
import { LogisticsIcon } from '@/components/logistics-icon';
import { SaveForm } from '@/components/ui/save-form';
import { InfoTip } from '@vtk/ui/info-tip';
import { useToast } from '@vtk/ui/toast';
import { CategoryManager } from '@/app/beheer/category-manager';
import { useSort } from '@/app/beheer/sortable-header';
import { compareText } from '@/app/beheer/sort';
import { CategoryFilter, FormPart, StockPanel, StockRow } from '@/app/beheer/stock-list';
import { UnitsEditor } from './units-editor';
import type { Owner } from '@/lib/owner';
import { thumbUrl } from '@/lib/photo-url';
import { ITEM_CONDITION_LABELS } from '@/lib/uitleen';
import type { AdminInventoryItem } from '@/lib/uitleen-server';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

type InventorySortKey = 'name' | 'category' | 'condition';
type InventoryPanel = 'item' | 'categories' | null;

const STALE_MESSAGE = 'Iemand anders paste dit net aan. Herlaad de pagina en probeer opnieuw.';
const CATEGORY_ERRORS = { NAME_REQUIRED: 'Geef de categorie een naam.', STALE: STALE_MESSAGE };
const ITEM_ERRORS = {
  NAME_REQUIRED: 'Geef het item een naam.',
  QUANTITY_INVALID: 'Het aantal moet minstens 1 zijn.',
  VOLUME_INVALID: 'Het volume moet een heel getal in liter zijn.',
  AMOUNT_INVALID: 'Prijs en waarborg moeten bedragen zijn, bv. 2,50.',
  UNIT_LABEL_REQUIRED: 'Geef elk exemplaar een naam, bv. "Box 3".',
  UNIT_LABEL_TOO_LONG: 'De naam van een exemplaar is te lang.',
  CATEGORY_GONE: 'Die categorie staat niet meer in de catalogus. Kies een andere.',
  STALE: STALE_MESSAGE,
};

const CONDITIONS = Object.entries(ITEM_CONDITION_LABELS).map(([value, label]) => ({ value, label }));

const CONDITION_LABEL = ITEM_CONDITION_LABELS;

function centsToEuroInput(cents: number): string {
  return cents === 0 ? '' : (cents / 100).toFixed(2).replace('.', ',');
}

type SetRow = { label: string; quantity: number };

function SetContentsEditor({ initial }: { initial: SetRow[] }) {
  const [rows, setRows] = useState<SetRow[]>(initial.length > 0 ? initial : [{ label: '', quantity: 1 }]);
  const update = (index: number, patch: Partial<SetRow>) =>
    setRows((cur) => cur.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div className="grid gap-2">
      <input type="hidden" name="setContents" value={JSON.stringify(rows.filter((r) => r.label.trim()))} />
      {rows.map((row, index) => (
        <div key={index} className="flex items-center gap-2">
          <input
            type="text"
            value={row.label}
            onChange={(e) => update(index, { label: e.target.value })}
            placeholder="Bv. XLR-kabel 5m"
            aria-label={`Onderdeel ${index + 1}`}
            className={`${fieldClass} flex-1`}
          />
          <input
            type="number"
            min={1}
            value={row.quantity}
            onChange={(e) => update(index, { quantity: Number.parseInt(e.target.value, 10) || 1 })}
            aria-label={`Aantal van onderdeel ${index + 1}`}
            className={`${fieldClass} !w-20`}
          />
          <IconButton
            icon="close"
            size="small"
            label="Rij verwijderen"
            srLabel={`Rij verwijderen: ${row.label || `onderdeel ${index + 1}`}`}
            onClick={() => setRows((cur) => cur.filter((_, i) => i !== index))}
          />
        </div>
      ))}
      <div>
        <AddButton onClick={() => setRows((cur) => [...cur, { label: '', quantity: 1 }])}>Onderdeel</AddButton>
      </div>
    </div>
  );
}

function ItemFields({
  owner,
  item,
  categories,
  items,
}: {
  /** Van wie een nieuw item wordt; bij een bestaand item leest de server de rij zelf. */
  owner: Owner;
  item?: AdminInventoryItem;
  categories: UitleenCategory[];
  /** Alle items, om alternatieven uit te kiezen. */
  items: AdminInventoryItem[];
}) {
  const [isSet, setIsSet] = useState(item?.isSet ?? false);
  const hasUnits = (item?.units.length ?? 0) > 0;
  return (
    <>
      <input type="hidden" name="owner" value={owner} />
      {item ? <input type="hidden" name="id" value={item.id} /> : null}
      {item ? <input type="hidden" name="expectedUpdatedAt" value={item.updatedAt.toISOString()} /> : null}
      <PhotosEditor
        initial={[
          ...(item?.photoKey ? [{ key: item.photoKey }] : []),
          ...(item?.photos ?? []).map((photo) => ({ key: photo.key })),
        ]}
      />

      <FieldGrid>
        <Field label="Naam">
          <input type="text" name="name" defaultValue={item?.name ?? ''} className={fieldClass} />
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
        <Field label="Staat">
          <select name="condition" defaultValue={item?.condition ?? 'WERKT'} className={fieldClass}>
            {CONDITIONS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Notitie bij de staat" optional="optioneel">
          <input type="text" name="conditionNote" defaultValue={item?.conditionNote ?? ''} className={fieldClass} />
        </Field>
        <Field label="Beschrijving" optional="optioneel" span="full">
          <textarea
            name="description"
            defaultValue={item?.description ?? ''}
            placeholder="Bv. inclusief statief en kabel"
            rows={3}
            className={fieldClass}
          />
        </Field>
      </FieldGrid>

      {/* Zes korte getallen op één lijn, in plaats van zes brede balken. */}
      <div className="@container">
        <div className="grid grid-cols-2 items-start gap-4 @lg:grid-cols-3 @4xl:grid-cols-6">
          {/* Houdt dit item exemplaren bij, dan is dit hun telling en niet iets
              om in te typen; de actie zet het toch terug. */}
          <Field label="Aantal" hint={hasUnits ? 'Volgt uit de exemplaren onderaan.' : undefined}>
            <input
              type="number"
              name="quantity"
              min={1}
              defaultValue={item?.quantity ?? 1}
              readOnly={hasUnits}
              className={`${fieldClass} ${hasUnits ? '!cursor-not-allowed !border-dashed !bg-vtk-paper !text-vtk-muted' : ''}`}
            />
          </Field>
          <Field label="Huurprijs (€)">
            <input
              type="text"
              name="price"
              inputMode="decimal"
              placeholder="0,00"
              defaultValue={item ? centsToEuroInput(item.priceCents) : ''}
              className={fieldClass}
            />
          </Field>
          <Field label="Waarborg (€)">
            <input
              type="text"
              name="deposit"
              inputMode="decimal"
              placeholder="0,00"
              defaultValue={item ? centsToEuroInput(item.depositCents) : ''}
              className={fieldClass}
            />
          </Field>
          {/* Optioneel: enkel om per evenement de lading in te schatten (A8). Geen
              inventarisplicht; wat niet ingevuld is, telt daar als onbekend. */}
          <Field label="Volume (liter)">
            <input
              type="number"
              name="volumeLiters"
              min={0}
              defaultValue={item?.volumeLiters ?? ''}
              placeholder="Optioneel"
              className={fieldClass}
            />
          </Field>
          <Field label="Schap">
            <input
              type="text"
              name="locationShelf"
              defaultValue={item?.locationShelf ?? ''}
              placeholder="Bv. 2R"
              className={fieldClass}
            />
          </Field>
          <Field label="Rek">
            <input
              type="text"
              name="locationRack"
              defaultValue={item?.locationRack ?? ''}
              placeholder="Bv. A1"
              className={fieldClass}
            />
          </Field>
        </div>
      </div>

      <div className="@container border-t border-vtk-navy/10 pt-4">
        <div className="grid gap-x-10 gap-y-5 @3xl:grid-cols-2">
          <FormBlock title="Eigenschappen" note="Technische kenmerken op de detailpagina.">
            <PropertiesEditor initial={item?.properties ?? []} />
          </FormBlock>
          <div className="grid content-start gap-5">
            <FormBlock
              title="Alternatieven"
              note="Wat even goed kan wanneer dit item op is."
              info={
                <InfoTip label="Hoe alternatieven werken">
                  <p>
                    Staat dit item op nul beschikbaar in de gevraagde periode, dan krijgt het lid deze items te zien als
                    suggestie; het blijft zijn keuze.
                  </p>
                  <p>De koppeling geldt in twee richtingen.</p>
                </InfoTip>
              }
            >
              <AlternativesEditor
                initial={(item?.alternatives ?? []).map((a) => a.alternativeId)}
                options={items
                  .filter((other) => other.id !== item?.id)
                  .map((other) => ({ id: other.id, name: other.name }))}
              />
            </FormBlock>
            <FormBlock title="Downloads" note="Handleidingen of fiches in pdf-formaat.">
              <DownloadsEditor initial={item?.downloads ?? []} />
            </FormBlock>
          </div>
        </div>
      </div>

      <FormPart>
        <CheckRow
          name="isSet"
          checked={isSet}
          onChange={(e) => setIsSet(e.target.checked)}
          label="Dit is een set (fysiek samengesteld pakket)"
        />
        {isSet ? (
          <div className="grid gap-2">
            <p className="text-[13px] text-vtk-muted">
              Wat zit er in de set? De inhoud is beschrijvend en telt niet apart mee voor de voorraad.
            </p>
            <SetContentsEditor
              initial={(item?.setContents ?? []).map((c) => ({ label: c.label, quantity: c.quantity }))}
            />
          </div>
        ) : null}
      </FormPart>

      {/* Als laatste blok, zodat de opslaan-knop van SaveForm er meteen onder
          staat: dat is de enige knop die de exemplaren bewaart. Enkel bij een
          bestaand item; iets opsplitsen dat nog niet bestaat, heeft geen zin. */}
      {item ? <UnitsEditor item={item} /> : null}
    </>
  );
}

function FormBlock({
  title,
  note,
  info,
  children,
}: {
  title: string;
  note: string;
  info?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid content-start gap-2">
      <div>
        <div className="flex min-h-7 items-center gap-1">
          <p className="text-[13.5px] font-semibold text-vtk-ink">{title}</p>
          {info}
        </div>
        <p className="text-[13px] text-vtk-muted">{note}</p>
      </div>
      {children}
    </div>
  );
}

function QuantityQuickEdit({
  itemId,
  name,
  quantity,
  locked = false,
}: {
  itemId: string;
  name: string;
  quantity: number;
  /** Item met exemplaren: de voorraad is hun telling, niet iets om in te typen. */
  locked?: boolean;
}) {
  const router = useRouter();
  const showToast = useToast();
  const [value, setValue] = useState(String(quantity));
  const [pending, setPending] = useState(false);

  async function save() {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isInteger(parsed) || parsed < 0) {
      showToast({ message: 'Ongeldig aantal.', variant: 'error', duration: 0 });
      return;
    }
    if (parsed === quantity) return;
    setPending(true);
    const result = await unsentGuard.run(() => setItemQuantityAction(itemId, parsed));
    // Eerst weer vrijgeven: ook na een opslag die de server nooit bereikte, moet
    // het veld opnieuw te gebruiken zijn.
    setPending(false);
    if (result === UNSENT) return;
    if (result.ok) {
      showToast({ message: 'Voorraad bijgewerkt.', variant: 'success' });
      router.refresh();
    } else {
      showToast({ message: result.error ?? 'Er ging iets mis.', variant: 'error', duration: 0 });
    }
  }

  if (locked) {
    return <span title="Volgt uit de exemplaren; pas ze aan onder Bewerken.">{quantity}</span>;
  }

  return (
    <input
      type="number"
      min={0}
      value={value}
      disabled={pending}
      onChange={(e) => setValue(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      data-size="small"
      className={`${fieldClass} !w-20 !font-semibold tabular-nums @min-[721px]/kit:text-right`}
      aria-label={`Voorraad: ${name}`}
    />
  );
}

const CONDITION_TONE: Record<string, StatusTone> = {
  WERKT: 'ok',
  TESTEN: 'wait',
  ONVOLLEDIG: 'wait',
  KAPOT: 'no',
};

function Condition({ item }: { item: AdminInventoryItem }) {
  if (item.units.length === 0) {
    return (
      <Status tone={CONDITION_TONE[item.condition] ?? 'off'}>{CONDITION_LABEL[item.condition] ?? item.condition}</Status>
    );
  }
  const broken = item.units.filter((unit) => unit.condition === 'KAPOT').length;
  return broken > 0 ? (
    <Status tone="no">
      {broken} kapot van {item.units.length}
    </Status>
  ) : (
    <Status tone="ok">Per exemplaar</Status>
  );
}

/**
 * De itemlijst, voor zowel de catalogus als het archief. Eén component omdat een
 * gearchiveerd item dezelfde velden heeft en even goed fout kan staan: je wil het
 * kunnen corrigeren vóór je het terugzet, niet erna.
 */
function ItemList({
  owner,
  label,
  items,
  allItems,
  categories,
  categoryName,
  sort,
  editingId,
  onToggleEdit,
  archived = false,
}: {
  owner: Owner;
  label: string;
  items: AdminInventoryItem[];
  /** De volledige inventaris, om alternatieven uit te kiezen. */
  allItems: AdminInventoryItem[];
  categories: UitleenCategory[];
  categoryName: (id: string | null) => string;
  sort: ReturnType<typeof useSort<InventorySortKey>>;
  editingId: string | null;
  onToggleEdit: (id: string | null) => void;
  archived?: boolean;
}) {
  return (
    <StockPanel
      label={label}
      sort={sort}
      main={[
        { key: 'name', label: 'Naam' },
        { key: 'category', label: 'Categorie' },
      ]}
      middle={[{ key: 'condition', label: 'Staat' }]}
      figures={['Voorraad']}
    >
      {items.map((item) => {
        const editing = editingId === item.id;
        const location = [item.locationShelf, item.locationRack].filter(Boolean).join(', ');
        return (
          <StockRow
            key={item.id}
            name={item.name}
            icon="material"
            drawing={
              owner === 'THEOKOT' ? (
                <TheokotDrawing name={item.name} categoryName={categoryName(item.categoryId)} />
              ) : undefined
            }
            photo={item.photoKey ? thumbUrl(item.photoKey) : null}
            dim={archived}
            tags={
              <>
                {item.isSet ? <Tag>Set</Tag> : null}
                {archived ? <Tag>Uit de catalogus</Tag> : null}
              </>
            }
            meta={
              <>
                <Meta label="Categorie">{categoryName(item.categoryId)}</Meta>
                <Meta icon="pin" label="Locatie">
                  {location || 'Geen plaats ingesteld'}
                </Meta>
                {item.description ? <Meta>{item.description}</Meta> : null}
              </>
            }
            middle={<Condition item={item} />}
            figures={[
              {
                label: 'Voorraad',
                value: (
                  <QuantityQuickEdit
                    itemId={item.id}
                    name={item.name}
                    quantity={item.quantity}
                    locked={item.units.length > 0}
                  />
                ),
              },
            ]}
            editing={editing}
            onToggleEdit={() => onToggleEdit(editing ? null : item.id)}
            actions={
              archived ? (
                <ConfirmActionButton
                  label="Terugzetten"
                  srLabel={`Terugzetten: ${item.name}`}
                  successMessage="Item terug in de catalogus gezet."
                  action={activateItemAction.bind(null, item.id)}
                  confirm={false}
                  icon={<LogisticsIcon name="undo" className="h-4 w-4" />}
                />
              ) : (
                <ConfirmActionButton
                  label="Uit catalogus"
                  srLabel={`Uit catalogus: ${item.name}`}
                  successMessage="Item uit de catalogus gehaald."
                  action={deactivateItemAction.bind(null, item.id)}
                  destructive
                  dialogTitle="Item uit de catalogus halen?"
                  dialogDescription={`Leden kunnen ${item.name} niet meer aanvragen. Bestaande reservaties en de historiek blijven bewaard; je kan het item later terugzetten.`}
                  icon={<LogisticsIcon name="hide" className="h-4 w-4" />}
                />
              )
            }
            below={
              editing || item.setContents.length > 0 ? (
                <>
                  <SetContents contents={item.setContents} locale="nl" />
                  {editing ? (
                    <SaveForm
                      action={saveItemAction}
                      submitLabel="Wijzigingen opslaan"
                      savingLabel="Opslaan..."
                      savedMessage="Item opgeslagen."
                      errorMessages={ITEM_ERRORS}
                      onSuccess={() => onToggleEdit(null)}
                      className="grid gap-5 border-t border-vtk-navy/10 pt-4"
                    >
                      <ItemFields owner={owner} item={item} categories={categories} items={allItems} />
                    </SaveForm>
                  ) : null}
                </>
              ) : null
            }
          />
        );
      })}
    </StockPanel>
  );
}

/**
 * De inventaris van Logistiek (de loods) of van het Theokot: dezelfde velden en
 * dezelfde acties. Een nieuw item of een nieuwe categorie krijgt de eigenaar van
 * de pagina; alternatieven en categorieën komen enkel uit de eigen inventaris.
 */
export function InventoryManager({
  owner,
  categories,
  items,
}: {
  owner: Owner;
  categories: UitleenCategory[];
  items: AdminInventoryItem[];
}) {
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [openPanel, setOpenPanel] = useState<InventoryPanel>(null);
  const sort = useSort<InventorySortKey>('name');

  const activeCategories = categories.filter((c) => c.active);
  const inactiveCategories = categories.filter((c) => !c.active);
  const activeItems = items.filter((item) => item.active);
  const inactiveItems = items.filter((item) => !item.active);
  const stockCount = activeItems.reduce((total, item) => total + item.quantity, 0);
  const categoryName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? 'Overig';

  // Dezelfde filter en sortering voor de catalogus en het archief: een item dat
  // je zoekt, is soms net het item dat iemand uit de catalogus haalde, en dan
  // moet de zoekbalk daar ook iets doen.
  const { shown, shownInactive } = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const nameOf = (id: string | null) => categories.find((c) => c.id === id)?.name ?? 'Overig';
    const apply = (list: AdminInventoryItem[]) =>
      list
        .filter((item) => activeCategory === 'all' || (item.categoryId ?? 'overig') === activeCategory)
        .filter(
          (item) =>
            !needle ||
            item.name.toLowerCase().includes(needle) ||
            (item.description ?? '').toLowerCase().includes(needle)
        )
        .sort((a, b) => {
          if (sort.key === 'category') return compareText(nameOf(a.categoryId), nameOf(b.categoryId), sort.dir);
          if (sort.key === 'condition') {
            return compareText(
              CONDITION_LABEL[a.condition] ?? a.condition,
              CONDITION_LABEL[b.condition] ?? b.condition,
              sort.dir
            );
          }
          return compareText(a.name, b.name, sort.dir);
        });
    return {
      shown: apply(items.filter((item) => item.active)),
      shownInactive: apply(items.filter((item) => !item.active)),
    };
  }, [items, categories, search, activeCategory, sort.key, sort.dir]);

  const filtersActive = search.trim() !== '' || activeCategory !== 'all';

  const togglePanel = (panel: Exclude<InventoryPanel, null>) =>
    setOpenPanel((current) => (current === panel ? null : panel));
  const clearFilters = () => {
    setSearch('');
    setActiveCategory('all');
  };

  return (
    <Stack>
      <AdminHead
        title={owner === 'THEOKOT' ? 'Inventaris Theokot' : 'Inventaris'}
        info={
          <InfoTip label="Hoe de inventaris werkt">
            <p>
              {owner === 'THEOKOT'
                ? 'Dit is wat posten en werkgroepen bij het Theokot kunnen aanvragen, op het tabblad Theokot van de catalogus.'
                : 'Dit is wat leden kunnen aanvragen.'}{' '}
              Het aantal pas je in de lijst zelf aan; het potlood opent alle velden.
            </p>
            {owner === 'THEOKOT' ? <p>Zonder foto toont de site een tekening die bij de naam past.</p> : null}
            <p>Wat je uit de catalogus haalt, blijft onderaan staan en kan je terugzetten.</p>
          </InfoTip>
        }
        note={`${activeItems.length} ${activeItems.length === 1 ? 'item' : 'items'}, samen ${stockCount} ${stockCount === 1 ? 'stuk' : 'stuks'}`}
        actions={
          <ActionButton
            icon="plus"
            aria-expanded={openPanel === 'item'}
            aria-controls="inventory-new-item-panel"
            onClick={() => togglePanel('item')}
          >
            Nieuw item
          </ActionButton>
        }
      />

      {/* Eén bewerktaak tegelijk. Zo krijgt een lang itemformulier de volledige
          werkbreedte en blijft de catalogus eronder scanbaar. */}
      {openPanel === 'item' ? (
        <Section
          id="inventory-new-item-panel"
          title="Nieuw item"
          note="Een naam en een aantal volstaan; de rest kan later nog."
          action={<IconButton icon="close" size="small" label="Formulier sluiten" onClick={() => setOpenPanel(null)} />}
        >
          <SaveForm
            action={saveItemAction}
            submitLabel="Item toevoegen"
            savingLabel="Toevoegen..."
            savedMessage="Item toegevoegd."
            errorMessages={ITEM_ERRORS}
            onSuccess={() => setOpenPanel(null)}
            className="grid gap-5"
          >
            <ItemFields owner={owner} categories={categories} items={items} />
          </SaveForm>
        </Section>
      ) : null}

      {openPanel === 'categories' ? (
        <CategoryManager
          id="inventory-categories-panel"
          categories={activeCategories}
          itemCount={(id) => activeItems.filter((item) => item.categoryId === id).length}
          retired={
            inactiveCategories.length > 0
              ? `${inactiveCategories.length} categorie(ën) niet meer in de catalogus.`
              : undefined
          }
          owner={owner}
          placeholder={owner === 'THEOKOT' ? 'Bv. Glazen' : 'Bv. Gereedschap'}
          saveAction={saveCategoryAction}
          errorMessages={CATEGORY_ERRORS}
          remove={{
            label: 'Uit catalogus halen',
            done: 'Categorie uit de catalogus gehaald.',
            dialogTitle: 'Categorie uit de catalogus halen?',
            action: deactivateCategoryAction,
          }}
          onClose={() => setOpenPanel(null)}
        />
      ) : null}

      <Toolbar>
        <ToolbarGroup>
          <CategoryFilter
            categories={activeCategories}
            value={activeCategory}
            onChange={setActiveCategory}
            managing={openPanel === 'categories'}
            controls="inventory-categories-panel"
            onManage={() => togglePanel('categories')}
          />
          {filtersActive ? (
            <ActionButton variant="light" size="small" icon="close" onClick={clearFilters}>
              Filters wissen
            </ActionButton>
          ) : null}
        </ToolbarGroup>
        <SearchField
          label="Zoek een item"
          placeholder="Zoek een item"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </Toolbar>

      <Group>
        {shown.length === 0 ? (
          activeItems.length === 0 && !filtersActive ? (
            <Empty
              action={
                <ActionButton size="small" icon="plus" onClick={() => setOpenPanel('item')}>
                  Eerste item toevoegen
                </ActionButton>
              }
            >
              De catalogus is nog leeg. Een categorie is optioneel en kan ook later.
            </Empty>
          ) : (
            <Empty>Geen item voldoet aan je filters.</Empty>
          )
        ) : (
          <ItemList
            owner={owner}
            label="Items in de catalogus"
            items={shown}
            allItems={items}
            categories={categories}
            categoryName={categoryName}
            sort={sort}
            editingId={editingId}
            onToggleEdit={setEditingId}
          />
        )}
      </Group>

      {inactiveItems.length > 0 ? (
        <FoldGroup
          title="Uit de catalogus"
          count={filtersActive ? shownInactive.length : inactiveItems.length}
          // Het aantal treffers erbij, anders lijkt een zoekterm die enkel in het
          // archief iets raakt op "niets gevonden".
          note={filtersActive ? `van ${inactiveItems.length}` : undefined}
        >
          {shownInactive.length === 0 ? (
            <Empty>Geen gearchiveerd item voldoet aan je filters.</Empty>
          ) : (
            <ItemList
              owner={owner}
              label="Items uit de catalogus"
              items={shownInactive}
              allItems={items}
              categories={categories}
              categoryName={categoryName}
              sort={sort}
              editingId={editingId}
              onToggleEdit={setEditingId}
              archived
            />
          )}
        </FoldGroup>
      ) : null}
    </Stack>
  );
}
