'use client';

import { useState } from 'react';
import { SortIndicator, sortBarClass, sortChipClass, type SortDir } from './sort';

/**
 * Sorteren in een beheerlijst die de client al volledig in handen heeft
 * (inventaris, flesserke, chauffeurs).
 *
 * De client-only helft van het sorteerpatroon; de knop, de pijl en `compareText`
 * staan in `sort.tsx`, dat ook de server-gerenderde lijsten gebruiken. Zie de
 * uitleg daar voor waarom dat gesplitst is.
 *
 * **Een tweede klik op dezelfde sleutel draait de richting om.** Een andere sleutel
 * begint bij oplopend: springen naar de laatste rij van een lijst waarop je nog
 * niet sorteerde, is nooit wat je bedoelde.
 */

export type { SortDir };

export function useSort<K extends string>(initialKey: K) {
  const [key, setKey] = useState<K>(initialKey);
  const [dir, setDir] = useState<SortDir>('asc');
  function toggle(next: K) {
    if (next === key) {
      setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setKey(next);
      setDir('asc');
    }
  }
  return { key, dir, toggle };
}

/**
 * Een rij sorteerknoppen. `label={null}` voor een knop die als kolomkop boven
 * haar kolom staat (`StockPanel`): daar zegt de plek al waarover het gaat.
 *
 * Dezelfde vorm als `SortChipLinks` in `sort.tsx`, maar met een callback in
 * plaats van een href: deze lijst sorteert in de browser en zet niets in de URL.
 */
export function SortChips<K extends string>({
  options,
  activeKey,
  dir,
  onSort,
  label = 'Sorteren op',
}: {
  options: ReadonlyArray<{ key: K; label: string }>;
  activeKey: K;
  dir: SortDir;
  onSort: (key: K) => void;
  label?: string | null;
}) {
  return (
    <div className={sortBarClass} role="group" aria-label="Sorteren">
      {label ? <span className="mr-1 text-vtk-muted">{label}</span> : null}
      {options.map((option) => {
        const active = activeKey === option.key;
        return (
          <button
            key={option.key}
            type="button"
            onClick={() => onSort(option.key)}
            aria-pressed={active}
            className={sortChipClass(active)}
          >
            {option.label}
            <SortIndicator active={active} dir={dir} />
          </button>
        );
      })}
    </div>
  );
}
