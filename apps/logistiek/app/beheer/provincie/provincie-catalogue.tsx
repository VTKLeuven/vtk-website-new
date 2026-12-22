'use client';

import { useDeferredValue, useMemo, useState, type CSSProperties } from 'react';
import Link from '@vtk/ui/link';
import { linkProvincieItemAction, unlinkProvincieItemAction } from '@/app/actions/provincie';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import {
  CheckRow,
  Empty,
  Group,
  GroupTitle,
  IconButton,
  Meta,
  Panel,
  Row,
  SearchField,
  SegButtons,
  SelectPill,
  Tile,
  Toolbar,
  ToolbarGroup,
} from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { formatEuro } from '@/lib/uitleen';
import type { ProvincieCatalogueRow } from '@/lib/provincie/server';
import { brandAndModel } from '@/lib/provincie/parse';
import { mediaUrl } from '@/lib/photo-url';
import { LinkDialog, type MatchableItem } from './link-dialog';

type Linked = 'all' | 'linked' | 'unlinked';

const COLUMNS = { '--kit-mid-width': '210px', '--kit-side-width': '170px' } as CSSProperties;

const DATE = new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', day: 'numeric', month: 'short', year: 'numeric' });

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

function matchesSearch(row: ProvincieCatalogueRow, needle: string): boolean {
  if (!needle) return true;
  const haystack = normalize(
    [row.name, row.subtitle, row.brand, row.rentMagicId, row.subcategoryName, ...row.matches.map((item) => item.name)]
      .filter(Boolean)
      .join(' ')
  );
  return needle.split(/\s+/).every((word) => haystack.includes(word));
}

/** De prijzen per periode, zoals de shop ze noemt. */
function Prices({ row }: { row: ProvincieCatalogueRow }) {
  if (row.periodPrices.length === 0) return <span className="text-[13px] text-vtk-muted">Geen prijs vermeld</span>;
  return (
    <span className="grid w-full max-w-44 gap-0.5 text-[13px]">
      {row.periodPrices.map((price) => (
        <span key={price.period} className="flex justify-between gap-3 whitespace-nowrap tabular-nums">
          <span className="text-vtk-muted">{price.label}</span>
          <span className="font-medium text-vtk-ink">{formatEuro(price.cents)}</span>
        </span>
      ))}
    </span>
  );
}

function Thumb({ row }: { row: ProvincieCatalogueRow }) {
  // De kopie in onze bucket; zolang die er niet is, de foto bij de provincie.
  const src = row.coverKey ? mediaUrl(row.coverKey) : row.imageUrl;
  if (!src) return <Tile icon="image" tone="quiet" />;
  return (
    <Tile>
      {/* Geen referrer, zodat hun server niet ziet vanop welke beheerpagina het
          komt (enkel van belang voor de terugval naar RentMagic). */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" width={48} height={48} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    </Tile>
  );
}

function ArticleRow({ row, onLink }: { row: ProvincieCatalogueRow; onLink: () => void }) {
  const brand = brandAndModel(row);
  return (
    <Row
      dim={Boolean(row.missingSince)}
      lead={<Thumb row={row} />}
      title={
        <a
          href={row.itemUrl}
          target="_blank"
          rel="noreferrer"
          className="hover:underline hover:decoration-vtk-yellow hover:decoration-2 hover:underline-offset-4"
        >
          {row.name}
          <LogisticsIcon name="external" className="mb-0.5 ml-1 inline h-3.5 w-3.5 text-vtk-muted" />
          <span className="sr-only"> (opent de site van de provincie in een nieuw tabblad)</span>
        </a>
      }
      meta={
        <>
          {brand ? <Meta label="Merk">{brand}</Meta> : null}
          <Meta icon="hash" label="Artikel">
            {row.rentMagicId}
          </Meta>
          <Meta label="Categorie">{[row.categoryName, row.subcategoryName].filter(Boolean).join(', ') || 'Geen categorie'}</Meta>
          {row.missingSince ? (
            <Meta icon="alert" tone="danger">
              Niet meer in de catalogus sinds {DATE.format(new Date(row.missingSince))}
            </Meta>
          ) : null}
        </>
      }
      middle={
        <span className="grid justify-items-start gap-0.5 text-[13.5px]">
          <Meta icon="pin" label="Balies" strong>
            {row.warehouses.join(', ') || 'Geen balie vermeld'}
          </Meta>
          {row.maxPerCustomer ? <Meta icon="person">Hoogstens {row.maxPerCustomer} per klant</Meta> : null}
        </span>
      }
      side={<Prices row={row} />}
      actions={
        <IconButton
          icon="link"
          size="small"
          label="Koppel aan ons item"
          srLabel={`Koppel aan ons item: ${row.name}`}
          onClick={onLink}
        />
      }
      below={
        row.matches.length > 0 ? (
          <ul className="flex flex-wrap items-center gap-2" aria-label="Gekoppeld aan ons item">
            {row.matches.map((item) => (
              <li
                key={item.id}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-vtk-paper-2 pl-3 pr-0.5 text-[13px] text-vtk-ink"
              >
                <LogisticsIcon name="material" className="h-4 w-4 text-vtk-muted" />
                <Link
                  href={`/materiaal/${item.id}`}
                  className="font-semibold hover:underline hover:decoration-vtk-yellow hover:decoration-2 hover:underline-offset-4"
                >
                  {item.name}
                </Link>
                {item.active ? null : <span className="text-vtk-muted">(niet actief)</span>}
                <ConfirmActionButton
                  label={`Koppeling weghalen: ${item.name}`}
                  action={() => unlinkProvincieItemAction(row.id, item.id)}
                  successMessage="Koppeling weggehaald."
                  confirm={false}
                  icon={<LogisticsIcon name="unlink" className="h-3.5 w-3.5" />}
                />
              </li>
            ))}
          </ul>
        ) : null
      }
    />
  );
}

export function ProvincieCatalogue({
  rows,
  items,
  warehouses,
  categories,
}: {
  rows: ProvincieCatalogueRow[];
  items: MatchableItem[];
  warehouses: string[];
  categories: string[];
}) {
  const [search, setSearch] = useState('');
  const [warehouse, setWarehouse] = useState('');
  const [category, setCategory] = useState('');
  const [linked, setLinked] = useState<Linked>('all');
  const [showMissing, setShowMissing] = useState(false);
  const [linking, setLinking] = useState<ProvincieCatalogueRow | null>(null);

  const needle = normalize(useDeferredValue(search).trim());
  const missingCount = rows.filter((row) => row.missingSince).length;
  const shown = useMemo(
    () =>
      rows.filter(
        (row) =>
          (showMissing || !row.missingSince) &&
          (!warehouse || row.warehouses.includes(warehouse)) &&
          (!category || row.categoryName === category) &&
          (linked === 'all' || (linked === 'linked') === row.matches.length > 0) &&
          matchesSearch(row, needle)
      ),
    [rows, showMissing, warehouse, category, linked, needle]
  );

  if (rows.length === 0) {
    return (
      <Empty>
        De catalogus is nog leeg. Hij vult zich bij de eerste nachtronde, of met &quot;Nu bijwerken&quot; hierboven.
      </Empty>
    );
  }

  return (
    <Group labelledBy="provincie-catalogus">
      <GroupTitle id="provincie-catalogus" title="Catalogus" count={shown.length} />

      <Toolbar>
        <ToolbarGroup>
          <SegButtons
            label="Koppeling"
            active={linked}
            onChange={setLinked}
            items={[
              { key: 'all', label: 'Alles' },
              { key: 'linked', label: 'Gekoppeld' },
              { key: 'unlinked', label: 'Niet gekoppeld' },
            ]}
          />
          <SelectPill label="Balie" value={warehouse} onChange={(event) => setWarehouse(event.target.value)}>
            <option value="">Alle balies</option>
            {warehouses.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </SelectPill>
          <SelectPill label="Categorie" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Alle categorieën</option>
            {categories.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </SelectPill>
        </ToolbarGroup>
        <SearchField
          label="Zoeken"
          placeholder="Naam, merk of artikelnummer"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </Toolbar>
      {missingCount > 0 ? (
        <CheckRow
          checked={showMissing}
          onChange={(event) => setShowMissing(event.target.checked)}
          label={`Ook de ${missingCount} artikels tonen die niet meer in hun catalogus staan`}
        />
      ) : null}

      {shown.length === 0 ? (
        <div role="status">
          <Empty>Geen artikel dat bij deze filters past.</Empty>
        </div>
      ) : (
        <div style={COLUMNS}>
          <Panel label="Catalogus van de provincie">
            {shown.map((row) => (
              <ArticleRow key={row.id} row={row} onLink={() => setLinking(row)} />
            ))}
          </Panel>
        </div>
      )}

      <LinkDialog
        row={linking}
        items={items}
        onClose={() => setLinking(null)}
        onLink={(itemId) => linkProvincieItemAction(linking!.id, itemId)}
      />
    </Group>
  );
}
