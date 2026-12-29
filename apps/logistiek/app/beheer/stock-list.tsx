import type { CSSProperties, ReactNode } from 'react';
import { IconButton, Panel, Row, SelectPill, Tile } from '@/components/kit';
import type { IconName } from '@/components/logistics-icon';
import { SortChips, type useSort } from './sortable-header';

/**
 * De lijst van Inventaris en van Flesserke: hetzelfde scherm met andere cijfers.
 *
 * Eén opmaak voor elke breedte. Er stonden twee lijsten in de pagina (een tabel
 * en kaarten voor een telefoon), en wie een item opende, had dus twee keer
 * hetzelfde formulier open, waarvan één onzichtbaar.
 *
 * Breed staan de cijfers rechts onder elkaar onder hun kop; smal krijgt elk
 * cijfer een eigen regel met zijn naam ervoor, want dan is er geen kop meer.
 */

type Sort<K extends string> = ReturnType<typeof useSort<K>>;
type SortOption<K extends string> = { key: K; label: string };

/** Twee kleine icoonknoppen, de ruimte ertussen en de marge van het paneel. */
const ACTIONS_WIDTH = 84;
const FIGURE_WIDTH = 92;
const FIGURE_GAP = 12;

const headGrid =
  '@min-[721px]/kit:grid @min-[721px]/kit:grid-cols-[minmax(0,1.25fr)_var(--kit-mid-width)_var(--kit-side-width)] @min-[721px]/kit:gap-x-5 @min-[721px]/kit:pl-[90px] @min-[721px]/kit:pr-[var(--stock-head-right)]';

/** De categorie kiezen, met de knop om ze te beheren ernaast. */
export function CategoryFilter({
  categories,
  value,
  onChange,
  managing,
  controls,
  onManage,
}: {
  categories: ReadonlyArray<{ id: string; name: string }>;
  /** Een id, `all` of `overig`. */
  value: string;
  onChange: (value: string) => void;
  managing: boolean;
  /** De id van het paneel dat de knop opent. */
  controls: string;
  onManage: () => void;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <SelectPill label="Categorie" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="all">Alle categorieën</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
        <option value="overig">Overig</option>
      </SelectPill>
      <IconButton
        icon="settings"
        label="Categorieën beheren"
        aria-expanded={managing}
        aria-controls={controls}
        onClick={onManage}
      />
    </span>
  );
}

export function StockPanel<K extends string>({
  label,
  sort,
  main,
  middle,
  figures,
  children,
}: {
  label: string;
  sort: Sort<K>;
  /** Sorteerknoppen boven de naam. */
  main: ReadonlyArray<SortOption<K>>;
  /** Sorteerknop boven de tweede kolom. */
  middle: ReadonlyArray<SortOption<K>>;
  /** De namen van de cijfers, in de volgorde van `StockRow`. */
  figures: ReadonlyArray<string>;
  children: ReactNode;
}) {
  const widths = {
    '--kit-mid-width': '170px',
    '--kit-side-width': `${figures.length * FIGURE_WIDTH + (figures.length - 1) * FIGURE_GAP}px`,
    '--stock-head-right': `${ACTIONS_WIDTH + 18}px`,
  } as CSSProperties;
  return (
    <div style={widths}>
      <Panel label={label}>
        <li className={`flex flex-wrap items-center gap-x-1 bg-vtk-paper/60 px-3.5 py-1 ${headGrid}`}>
          <SortChips options={main} activeKey={sort.key} dir={sort.dir} onSort={sort.toggle} />
          <span className="@min-[721px]/kit:-ml-2.5">
            <SortChips options={middle} activeKey={sort.key} dir={sort.dir} onSort={sort.toggle} label={null} />
          </span>
          <span
            aria-hidden
            className="hidden auto-cols-fr grid-flow-col gap-3 text-right text-[13px] text-vtk-muted @min-[721px]/kit:grid"
          >
            {figures.map((name) => (
              <span key={name}>{name}</span>
            ))}
          </span>
        </li>
        {children}
      </Panel>
    </div>
  );
}

export type Figure = { label: string; value: ReactNode; tone?: 'danger' | 'quiet' };

function Figures({ items }: { items: ReadonlyArray<Figure> }) {
  return (
    <span className="grid w-full gap-1 @min-[721px]/kit:auto-cols-fr @min-[721px]/kit:grid-flow-col @min-[721px]/kit:items-center @min-[721px]/kit:gap-3">
      {items.map((item) => (
        <span
          key={item.label}
          className="flex items-center gap-2 @min-[721px]/kit:grid @min-[721px]/kit:gap-0 @min-[721px]/kit:justify-items-end"
        >
          <span
            className={`shrink-0 text-[13px] text-vtk-muted @min-[721px]/kit:sr-only ${items.length > 1 ? 'w-[88px]' : ''}`}
          >
            {item.label}
          </span>
          <span
            className={`text-[15px] tabular-nums ${
              item.tone === 'quiet'
                ? 'text-vtk-muted'
                : item.tone === 'danger'
                  ? 'font-semibold text-vtk-danger'
                  : 'font-semibold text-vtk-ink'
            }`}
          >
            {item.value}
          </span>
        </span>
      ))}
    </span>
  );
}

export function StockRow({
  name,
  title,
  icon,
  drawing,
  photo,
  tone,
  tags,
  meta,
  middle,
  figures,
  actions,
  editing,
  onToggleEdit,
  dim,
  below,
}: {
  /** De naam als tekst, voor de knoppen ("Bewerken: Statafel"). */
  name: string;
  /** Standaard de naam; Flesserke hangt er de link naar Colruyt aan. */
  title?: ReactNode;
  icon: IconName;
  /** Een eigen tekening in de plaats van het icoon (het Theokot). */
  drawing?: ReactNode;
  /** De thumbnail; zonder foto staat de tekening of het icoon er. */
  photo?: string | null;
  tone?: 'danger';
  tags?: ReactNode;
  meta?: ReactNode;
  middle: ReactNode;
  figures: ReadonlyArray<Figure>;
  /** De tweede knop: uit de lijst halen of terugzetten. */
  actions: ReactNode;
  editing: boolean;
  onToggleEdit: () => void;
  dim?: boolean;
  /** Wat er openstaat onder de rij: het formulier, de aanvragen. */
  below?: ReactNode;
}) {
  return (
    <Row
      dim={dim}
      lead={
        photo ? (
          <Tile>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="" loading="lazy" decoding="async" />
          </Tile>
        ) : drawing ? (
          <Tile>{drawing}</Tile>
        ) : (
          <Tile icon={icon} tone={tone} />
        )
      }
      title={title ?? name}
      tags={tags}
      meta={meta}
      middle={middle}
      side={<Figures items={figures} />}
      actions={
        <>
          <IconButton
            icon={editing ? 'close' : 'edit'}
            size="small"
            label={editing ? 'Sluiten' : 'Bewerken'}
            srLabel={`${editing ? 'Sluiten' : 'Bewerken'}: ${name}`}
            aria-expanded={editing}
            onClick={onToggleEdit}
          />
          {actions}
        </>
      }
      below={below}
    />
  );
}

/** Een deel van een lang formulier in een kaart: een haarlijn, geen kaart in de kaart. */
export function FormPart({
  title,
  info,
  side,
  children,
}: {
  title?: ReactNode;
  /** Een `InfoTip` naast de titel. */
  info?: ReactNode;
  side?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-3 border-t border-vtk-navy/10 pt-4">
      {title ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="flex items-center gap-1">
            <p className="text-[13.5px] font-semibold text-vtk-ink">{title}</p>
            {info}
          </div>
          {side}
        </div>
      ) : null}
      {children}
    </div>
  );
}
