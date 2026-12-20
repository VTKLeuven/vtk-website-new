'use client';

import { useDeferredValue, useMemo, useState } from 'react';
import Link from '@vtk/ui/link';
import { linkProvincieItemAction, unlinkProvincieItemAction } from '@/app/actions/provincie';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { LogisticsIcon } from '@/components/logistics-icon';
import { Input, Select } from '@vtk/ui';
import { formatEuro } from '@/lib/uitleen';
import type { ProvincieCatalogueRow } from '@/lib/provincie/server';
import { LinkDialog, type MatchableItem } from './link-dialog';

type Linked = 'all' | 'linked' | 'unlinked';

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
  if (row.periodPrices.length === 0) return <span className="text-vtk-muted">Niet vermeld</span>;
  return (
    <ul className="grid gap-0.5">
      {row.periodPrices.map((price) => (
        <li key={price.period} className="whitespace-nowrap tabular-nums">
          <span className="text-vtk-muted">{price.label}</span> {formatEuro(price.cents)}
        </li>
      ))}
    </ul>
  );
}

function Thumb({ row }: { row: ProvincieCatalogueRow }) {
  if (!row.imageUrl) {
    return <div aria-hidden className="h-12 w-12 rounded-lg border border-vtk-navy/10 bg-vtk-paper-2" />;
  }
  return (
    // De foto blijft bij de provincie: een link, geen kopie in onze bucket.
    // Geen referrer, zodat hun server niet ziet vanop welke beheerpagina het komt.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={row.imageUrl}
      alt=""
      width={48}
      height={48}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className="h-12 w-12 rounded-lg border border-vtk-navy/10 bg-vtk-paper-2 object-cover"
    />
  );
}

/** Merk en model; "Kenwood, Kenwood KMC45" wordt "Kenwood KMC45". */
function subline(row: ProvincieCatalogueRow): string {
  if (row.brand && row.subtitle && normalize(row.subtitle).includes(normalize(row.brand))) return row.subtitle;
  return [row.brand, row.subtitle].filter(Boolean).join(', ');
}

function ArticleCell({ row }: { row: ProvincieCatalogueRow }) {
  return (
    <div className="min-w-0">
      <a
        href={row.itemUrl}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-start gap-1 font-medium text-vtk-ink underline-offset-2 hover:underline"
      >
        <span>{row.name}</span>
        <LogisticsIcon name="external" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-vtk-muted" />
        <span className="sr-only"> (opent de site van de provincie in een nieuw tabblad)</span>
      </a>
      <span className="block text-xs text-vtk-muted">
        {subline(row) || 'Geen merk vermeld'}
      </span>
      <span className="block text-xs text-vtk-muted">
        Artikel {row.rentMagicId}
        {row.maxPerCustomer ? `, hoogstens ${row.maxPerCustomer} per klant` : ''}
      </span>
      {row.missingSince ? (
        <span className="mt-1 block text-xs font-medium text-vtk-danger">
          Niet meer in de catalogus sinds {DATE.format(new Date(row.missingSince))}
        </span>
      ) : null}
    </div>
  );
}

function Matches({ row, onLink }: { row: ProvincieCatalogueRow; onLink: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {row.matches.map((item) => (
        <span
          key={item.id}
          className="inline-flex items-center gap-1 rounded-full border border-vtk-navy/15 bg-vtk-paper-2 py-0.5 pl-2.5 pr-0.5 text-xs text-vtk-ink"
        >
          <Link href={`/materiaal/${item.id}`} className="underline-offset-2 hover:underline">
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
        </span>
      ))}
      {row.matches.length === 0 ? <span className="text-xs text-vtk-muted">Niet gekoppeld</span> : null}
      <button
        type="button"
        onClick={onLink}
        title={`Koppel aan ons item: ${row.name}`}
        aria-label={`Koppel aan ons item: ${row.name}`}
        className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-vtk-navy/15 text-vtk-ink transition hover:border-vtk-navy/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vtk-ink"
      >
        <LogisticsIcon name="link" className="h-4 w-4" />
      </button>
    </div>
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
      <p className="rounded-[14px] border border-dashed border-vtk-navy/25 bg-vtk-paper/55 px-4 py-3 text-sm text-vtk-body">
        De catalogus is nog leeg. Hij vult zich bij de eerste nachtronde, of met &quot;Nu bijwerken&quot; hierboven.
      </p>
    );
  }

  return (
    <section aria-labelledby="provincie-catalogus">
      <h3 id="provincie-catalogus" className="text-lg font-semibold tracking-tight text-vtk-ink">
        Catalogus ({shown.length})
      </h3>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(14rem,2fr)_repeat(3,minmax(9rem,1fr))]">
        <label className="grid gap-1 text-xs font-medium text-vtk-muted">
          Zoeken
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Naam, merk of artikelnummer"
          />
        </label>
        <label className="grid gap-1 text-xs font-medium text-vtk-muted">
          Balie
          <Select value={warehouse} onChange={(event) => setWarehouse(event.target.value)}>
            <option value="">Alle balies</option>
            {warehouses.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium text-vtk-muted">
          Categorie
          <Select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Alle categorieën</option>
            {categories.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium text-vtk-muted">
          Koppeling
          <Select value={linked} onChange={(event) => setLinked(event.target.value as Linked)}>
            <option value="all">Alles</option>
            <option value="linked">Gekoppeld aan ons item</option>
            <option value="unlinked">Niet gekoppeld</option>
          </Select>
        </label>
      </div>
      {missingCount > 0 ? (
        <label className="mt-3 inline-flex items-center gap-2 text-sm text-vtk-body">
          <input
            type="checkbox"
            checked={showMissing}
            onChange={(event) => setShowMissing(event.target.checked)}
            className="h-4 w-4 accent-vtk-ink"
          />
          Ook de {missingCount} artikels tonen die niet meer in hun catalogus staan
        </label>
      ) : null}

      {shown.length === 0 ? (
        <p className="mt-4 text-sm text-vtk-muted" role="status">
          Geen artikel dat bij deze filters past.
        </p>
      ) : null}

      <ul className="mt-4 grid gap-3 md:hidden">
        {shown.map((row) => (
          <li key={row.id} className="rounded-[14px] border border-vtk-navy/10 bg-vtk-surface p-4">
            <div className="flex items-start gap-3">
              <Thumb row={row} />
              <ArticleCell row={row} />
            </div>
            <dl className="mt-3 grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
              <dt className="text-vtk-muted">Categorie</dt>
              <dd className="text-vtk-ink">
                {[row.categoryName, row.subcategoryName].filter(Boolean).join(' › ') || 'Niet vermeld'}
              </dd>
              <dt className="text-vtk-muted">Balies</dt>
              <dd className="text-vtk-ink">{row.warehouses.join(', ') || 'Geen balie vermeld'}</dd>
              <dt className="text-vtk-muted">Prijs</dt>
              <dd className="text-vtk-ink">
                <Prices row={row} />
              </dd>
              <dt className="text-vtk-muted">Ons item</dt>
              <dd>
                <Matches row={row} onLink={() => setLinking(row)} />
              </dd>
            </dl>
          </li>
        ))}
      </ul>

      {/* `relative`: sr-only tekst in een scroller anders op de pagina (CLAUDE.md). */}
      <div className="relative mt-4 hidden overflow-x-auto md:block">
        <table className="w-full min-w-[56rem] border-collapse text-sm">
          <thead>
            <tr className="border-b border-vtk-navy/10 text-left text-xs uppercase tracking-wide text-vtk-muted">
              <th scope="col" className="py-2 pr-3 font-medium">
                Foto
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Artikel
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Categorie
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Balies
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Prijs
              </th>
              <th scope="col" className="py-2 font-medium">
                Ons item
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.id} className="border-b border-vtk-navy/10 align-top last:border-0">
                <td className="py-2.5 pr-3">
                  <Thumb row={row} />
                </td>
                <td className="max-w-[24rem] py-2.5 pr-3">
                  <ArticleCell row={row} />
                </td>
                <td className="py-2.5 pr-3 text-vtk-body">
                  {row.categoryName ?? 'Niet vermeld'}
                  {row.subcategoryName ? <span className="block text-xs text-vtk-muted">{row.subcategoryName}</span> : null}
                </td>
                <td className="py-2.5 pr-3 text-vtk-body">
                  {row.warehouses.length > 0 ? (
                    <ul>
                      {row.warehouses.map((id) => (
                        <li key={id}>{id}</li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-vtk-muted">Geen balie vermeld</span>
                  )}
                </td>
                <td className="py-2.5 pr-3 text-vtk-body">
                  <Prices row={row} />
                </td>
                <td className="min-w-[13rem] py-2.5">
                  <Matches row={row} onLink={() => setLinking(row)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <LinkDialog
        row={linking}
        items={items}
        onClose={() => setLinking(null)}
        onLink={(itemId) => linkProvincieItemAction(linking!.id, itemId)}
      />
    </section>
  );
}
