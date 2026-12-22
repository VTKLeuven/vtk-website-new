'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Empty, Group, GroupTitle, Panel, SearchField, SelectPill } from '@/components/kit';
import { BulkActionBar, BulkSelectionProvider, SelectAllCheckbox } from './bulk-request-actions';

/**
 * Zoeken in de lijst van aanvragen.
 *
 * In de browser: de open aanvragen staan allemaal al op de pagina, dus een
 * zoekterm hoeft niet langs de server. Het archief komt per bladzijde binnen en
 * doet daarom niet mee; de melding zonder treffers zegt dat.
 */
const SearchContext = createContext<{ query: string; setQuery: (query: string) => void }>({
  query: '',
  setQuery: () => {},
});

/** Een rij die de server al maakte, met de tekst waarop ze gevonden wordt (kleine letters). */
export type RequestItem = { id: string; text: string; row: ReactNode };

export function RequestSearch({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState('');
  const value = useMemo(() => ({ query, setQuery }), [query]);
  return <SearchContext.Provider value={value}>{children}</SearchContext.Provider>;
}

export function RequestSearchField() {
  const { query, setQuery } = useContext(SearchContext);
  return (
    <SearchField
      label="Zoek in de open aanvragen"
      placeholder="Zoek op naam, post of inhoud"
      value={query}
      onChange={(event) => setQuery(event.target.value)}
    />
  );
}

/** De keuze staat in de URL, zoals de andere filters; `options` draagt de links. */
export function RequesterFilter({
  active,
  options,
}: {
  active: string;
  options: Array<{ value: string; label: string; href: string }>;
}) {
  const router = useRouter();
  return (
    <SelectPill
      label="Filter op aanvrager"
      value={active}
      onChange={(event) => {
        const target = options.find((option) => option.value === event.target.value);
        if (target) router.push(target.href, { scroll: false });
      }}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </SelectPill>
  );
}

function useShown(items: RequestItem[]): { shown: RequestItem[]; searching: boolean } {
  const { query } = useContext(SearchContext);
  const needle = query.trim().toLowerCase();
  return {
    shown: needle ? items.filter((item) => item.text.includes(needle)) : items,
    searching: needle.length > 0,
  };
}

/** Eén groep van de lijst. Tijdens het zoeken verdwijnt een groep zonder treffers. */
export function RequestGroup({
  id,
  title,
  note,
  urgent = false,
  empty,
  items,
  bulk,
}: {
  id: string;
  title: string;
  note?: string;
  /** Een gele teller: deze groep vraagt om een beslissing. */
  urgent?: boolean;
  empty: string;
  items: RequestItem[];
  /** Met vakjes en een actiebalk (N4); de rijen dragen dan zelf een `RowSelectCheckbox`. */
  bulk?: { action: 'pickedUp' | 'returned'; flesserkeIds: string[] };
}) {
  const { shown, searching } = useShown(items);
  if (searching && shown.length === 0) return null;

  const ids = shown.map((item) => item.id);
  const group = (
    <Group labelledBy={id}>
      <GroupTitle
        id={id}
        title={title}
        note={note}
        count={shown.length}
        countTone={urgent && shown.length > 0 ? 'yellow' : undefined}
        action={bulk ? <SelectAllCheckbox ids={ids} /> : undefined}
      />
      {/* Enkel wat in beeld staat: een aangevinkte rij die door het zoeken
          verdwijnt, mag niet ongezien meegaan. */}
      {bulk ? <BulkActionBar ids={ids} action={bulk.action} /> : null}
      {shown.length === 0 ? <Empty>{empty}</Empty> : <Panel>{shown.map((item) => item.row)}</Panel>}
    </Group>
  );
  return bulk ? <BulkSelectionProvider flesserkeIds={bulk.flesserkeIds}>{group}</BulkSelectionProvider> : group;
}

/** Wat er staat wanneer geen enkele groep iets vindt. */
export function RequestSearchEmpty({ items, archive }: { items: RequestItem[]; archive: boolean }) {
  const { query } = useContext(SearchContext);
  const { shown, searching } = useShown(items);
  if (!searching || shown.length > 0) return null;
  return (
    <Empty>
      Geen open aanvraag met &quot;{query.trim()}&quot;.
      {archive ? ' Wat afgelopen is, staat hieronder per werkingsjaar.' : ''}
    </Empty>
  );
}
