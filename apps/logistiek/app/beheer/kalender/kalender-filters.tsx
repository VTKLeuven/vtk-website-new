'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { ActionButton, SegButtons, ToggleChip, Toolbar, ToolbarGroup, fieldClass } from '@/components/kit';
import type { IconName } from '@/components/logistics-icon';
import { CALENDAR_KINDS, KIND_LABELS, type CalendarKind } from './kalender-kinds';

/** Onthoudt welke soorten en voertuigen je laatst aanvinkte. */
const STORAGE_KEY = 'logistiek.kalender.filters';

type Stored = { kinds: CalendarKind[]; vehicleIds: string[] };

function isStored(value: unknown): value is Stored {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<Stored>;
  return Array.isArray(candidate.kinds) && Array.isArray(candidate.vehicleIds);
}

export function KalenderFilters({
  vehicles,
  kinds,
  vehicleIds,
  from,
  to,
  presetDays,
}: {
  vehicles: Array<{ id: string; name: string; icon: IconName }>;
  kinds: CalendarKind[];
  /** Leeg = alle voertuigen. */
  vehicleIds: string[];
  /** "YYYY-MM-DD". */
  from: string;
  to: string;
  /** Aantal dagen als het bereik exact een snelkeuze is, anders null. */
  presetDays: number | null;
}) {
  const router = useRouter();

  const allKinds = kinds.length === CALENDAR_KINDS.length;
  const filtersActive = !allKinds || vehicleIds.length > 0;

  function apply(next: {
    kinds?: CalendarKind[];
    vehicleIds?: string[];
    from?: string;
    to?: string;
  }) {
    const nextKinds = next.kinds ?? kinds;
    const nextVehicles = next.vehicleIds ?? vehicleIds;
    const params = new URLSearchParams();
    // Alles aangevinkt is de standaard en hoeft niet in de URL te staan.
    if (nextKinds.length !== CALENDAR_KINDS.length) params.set('soort', nextKinds.join(','));
    if (nextVehicles.length > 0) params.set('voertuig', nextVehicles.join(','));
    params.set('van', next.from ?? from);
    params.set('tot', next.to ?? to);
    router.push(`/beheer/kalender?${params.toString()}`);
  }

  function toggleKind(kind: CalendarKind) {
    const next = kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind];
    apply({ kinds: next });
  }

  // Geen selectie betekent "alle voertuigen"; de vinkjes staan dan allemaal aan.
  const shownVehicleIds = vehicleIds.length === 0 ? vehicles.map((v) => v.id) : vehicleIds;

  function toggleVehicle(id: string) {
    const next = shownVehicleIds.includes(id)
      ? shownVehicleIds.filter((v) => v !== id)
      : [...shownVehicleIds, id];
    if (next.length === 0) {
      // Het laatste voertuig uitvinken betekent: helemaal geen ritten tonen.
      apply({ kinds: kinds.filter((k) => k !== 'vervoer'), vehicleIds: [] });
      return;
    }
    apply({ vehicleIds: next.length === vehicles.length ? [] : next });
  }

  function shiftDays(days: number) {
    const start = new Date(`${from}T00:00:00.000Z`);
    const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
    apply({ to: end.toISOString().slice(0, 10) });
  }

  // Bewaren wat je aanvinkte. Bewust niet de datums: een bereik dat je drie
  // weken geleden koos, is bij je volgende bezoek geen zinvolle standaard meer.
  useEffect(() => {
    const value: Stored = { kinds, vehicleIds };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  }, [kinds, vehicleIds]);

  // Herstellen zodra je zonder parameters binnenkomt (via de navigatie).
  useEffect(() => {
    if (window.location.search !== '') return;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (!isStored(parsed)) return;
    const storedKinds = parsed.kinds.filter((k): k is CalendarKind =>
      (CALENDAR_KINDS as readonly string[]).includes(k)
    );
    const storedVehicles = parsed.vehicleIds.filter((id) => vehicles.some((v) => v.id === id));
    if (storedKinds.length === CALENDAR_KINDS.length && storedVehicles.length === 0) return;
    const params = new URLSearchParams();
    if (storedKinds.length !== CALENDAR_KINDS.length) params.set('soort', storedKinds.join(','));
    if (storedVehicles.length > 0) params.set('voertuig', storedVehicles.join(','));
    router.replace(`/beheer/kalender?${params.toString()}`);
    // Enkel bij het openen van de pagina; daarna stuurt de URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Toolbar>
      <ToolbarGroup>
        <fieldset className="flex min-w-0 flex-wrap items-center gap-1.5">
          <legend className="sr-only">Welke soorten</legend>
          {CALENDAR_KINDS.map((kind) => (
            <ToggleChip key={kind} checked={kinds.includes(kind)} onChange={() => toggleKind(kind)}>
              {KIND_LABELS[kind]}
            </ToggleChip>
          ))}
        </fieldset>
        {vehicles.length > 0 ? (
          <fieldset className="flex min-w-0 flex-wrap items-center gap-1.5 sm:border-l sm:border-vtk-navy/15 sm:pl-3">
            <legend className="sr-only">Welke voertuigen</legend>
            {vehicles.map((vehicle) => (
              <ToggleChip
                key={vehicle.id}
                checked={shownVehicleIds.includes(vehicle.id)}
                disabled={!kinds.includes('vervoer')}
                icon={vehicle.icon}
                onChange={() => toggleVehicle(vehicle.id)}
              >
                {vehicle.name}
              </ToggleChip>
            ))}
          </fieldset>
        ) : null}
        {filtersActive ? (
          <ActionButton size="small" variant="light" icon="close" onClick={() => router.push('/beheer/kalender')}>
            Filters wissen
          </ActionButton>
        ) : null}
      </ToolbarGroup>

      <ToolbarGroup>
        <SegButtons
          size="small"
          label="Hoe ver vooruit"
          active={presetDays === null ? null : String(presetDays)}
          items={[7, 30, 90].map((days) => ({ key: String(days), label: `${days} dagen` }))}
          onChange={(key) => shiftDays(Number(key))}
        />
        <div className="flex flex-wrap items-center gap-2 text-sm text-vtk-muted">
          <label className="flex items-center gap-2">
            van
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => e.target.value && apply({ from: e.target.value })}
              className={fieldClass}
              data-size="small"
            />
          </label>
          <label className="flex items-center gap-2">
            tot
            <input
              type="date"
              value={to}
              min={from}
              onChange={(e) => e.target.value && apply({ to: e.target.value })}
              className={fieldClass}
              data-size="small"
            />
          </label>
        </div>
      </ToolbarGroup>
    </Toolbar>
  );
}
