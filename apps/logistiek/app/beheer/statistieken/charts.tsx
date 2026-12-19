'use client';

import Link from '@vtk/ui/link';
import { createContext, useContext, useMemo, useState } from 'react';
import type { DriverStat, GroupStat, StatsRow, TransportStats } from '@/lib/uitleen-stats';
import {
  driverHourChart,
  driverProfiles,
  driverWeekdayChart,
  heatmapFor,
  HOUR_BUCKETS,
  HOUR_BUCKET_LABELS,
  REST_KEY,
  type DriverProfiles,
  type HourBucket,
} from '@/lib/driver-hours';

/**
 * De grafieken van het statistiekenscherm, als gewone SVG en HTML.
 *
 * Geen grafiekbibliotheek: deze vormen zijn rechthoeken met een schaal ervoor,
 * en een bibliotheek brengt een halve megabyte en een eigen kleurenthema mee dat
 * naast dit palet zou staan. Hetzelfde stramien als het statistiekenscherm van
 * de fakbar.
 *
 * **De reekskleuren zijn niet met de hand gekozen.** Ze komen uit de
 * gedocumenteerde reeks en zijn tegen het witte kaartvlak van deze app door de
 * validator gehaald: lichtheidsband, chroma, kleurenblindheidsafstand en
 * contrast. Drie ervan halen de 3:1 tegen wit niet, en daarom draagt élke
 * grafiek hier een tabelweergave: kleur is nooit de enige uitleg.
 *
 * **Het geel van de huisstijl zit er niet in.** Het is het accent van de site
 * (een actieve knop, een lijn onder een titel) en op een wit vlak nauwelijks te
 * lezen als vulling; het zou bovendien "dit is de belangrijkste reeks" zeggen
 * over een voertuig dat toevallig derde in de lijst staat.
 */
const SERIES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)'] as const;
const SERIES_REST = 'var(--chart-rest)';

/**
 * Eén tint, licht naar donker: de schaal van de drukteweergave. De eerste is
 * "niets"; daarna negen stappen. Het waren er vijf, en dan las een week als
 * drie kleuren: leeg, lichtblauw en het ene drukste uur.
 */
const RAMP = Array.from({ length: 10 }, (_, index) => `var(--chart-ramp-${index + 1})`);

const MUTED = 'var(--muted)';
const GRID = 'var(--chart-grid)';

const WEEKDAYS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
const WEEKDAYS_LONG = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];

function hours(value: number): string {
  return `${value.toLocaleString('nl-BE', { maximumFractionDigits: 1 })} u`;
}

/**
 * Waarin de grafieken tellen: uren (het geboekte venster) of ritten.
 *
 * Eén keuze voor alle grafieken samen, bovenaan: per grafiek een eigen knop gaf
 * een scherm waarin de ene balk uren en de andere ritten telt zonder dat je het
 * merkt. De tegels bovenaan tonen allebei al; de lijst onderaan blijft per rit
 * de duur tonen.
 */
type Measure = 'hours' | 'trips';

function trips(value: number): string {
  const count = value.toLocaleString('nl-BE', { maximumFractionDigits: 1 });
  return `${count} ${value === 1 ? 'rit' : 'ritten'}`;
}

/** Hoe een getal in de grafieken leest: "4,5 u" of "3 ritten". */
const FormatContext = createContext<(value: number) => string>(hours);
const useFormat = () => useContext(FormatContext);
/** De gekozen maat zelf, voor de zinnen die anders lezen ("Uren per weekdag"). */
const MeasureContext = createContext<Measure>('hours');

/**
 * Een chauffeur zoals de grafieken hem lezen, in de gekozen maat. De grafieken
 * en `lib/driver-hours.ts` lezen `hours`, `perVehicle`, `perHour` en `heat`; in
 * de stand "Ritten" staan daar de ritten in, zodat er niets dubbel moet bestaan.
 */
/** Eén cijfer na de komma, op zijn Belgisch: 2,5. Een heel getal zonder komma. */
function formatTenth(value: number): string {
  return value.toLocaleString('nl-BE', { maximumFractionDigits: 1 });
}

function inMeasure(driver: DriverStat, measure: Measure): DriverStat {
  if (measure === 'hours') return driver;
  return {
    ...driver,
    hours: driver.trips,
    perVehicle: driver.perVehicleTrips,
    perHour: driver.perHourTrips,
    heat: driver.heatTrips,
  };
}

/**
 * De top van een as in de gekozen maat. Ritten zijn hele getallen, en de as
 * toont ook de helft: dan geen 7,5 rit, maar een even getal.
 */
function axisCeiling(value: number, measure: Measure): number {
  const ceiling = niceCeiling(value);
  return measure === 'trips' ? Math.max(2, 2 * Math.ceil(ceiling / 2)) : ceiling;
}

function niceCeiling(value: number): number {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10]) {
    if (value <= step * magnitude) return step * magnitude;
  }
  return 10 * magnitude;
}

/**
 * Een tabel onder elke grafiek; kleur alleen is nooit de enige uitleg.
 *
 * Getallen staan rechts, de eerste kolom links. `align` is er voor een kolom die
 * tekst draagt in plaats van een getal (wie er reed, in de uren van de dag):
 * rechts uitgelijnd wordt een opsomming van namen een rafelrand.
 */
function TableView({
  columns,
  rows,
  align,
}: {
  columns: string[];
  rows: Array<Array<string | number>>;
  align?: Array<'left' | 'right'>;
}) {
  const alignOf = (index: number) => align?.[index] ?? (index === 0 ? 'left' : 'right');
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-xs font-semibold text-vtk-navy">Toon als tabel</summary>
      <div className="relative mt-2 overflow-x-auto">
        <table className="w-full min-w-[20rem] text-left text-xs">
          <thead>
            <tr className="border-b border-vtk-navy/10 text-vtk-muted">
              {columns.map((column, index) => (
                <th key={column} className={`py-1 pr-3 font-medium ${alignOf(index) === 'right' ? 'text-right' : ''}`}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b border-vtk-navy/5">
                {row.map((cell, index) => (
                  <td
                    key={index}
                    className={`py-1 pr-3 ${
                      index === 0 ? 'text-vtk-ink' : 'tabular-nums text-vtk-body'
                    } ${alignOf(index) === 'right' ? 'text-right' : ''}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Legend({ entries }: { entries: Array<{ color: string; label: string }> }) {
  return (
    <ul className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-vtk-muted">
      {entries.map((entry) => (
        <li key={entry.label} className="flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: entry.color }} />
          {entry.label}
        </li>
      ))}
    </ul>
  );
}

function Panel({
  id,
  title,
  hint,
  children,
}: {
  id?: string;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    // `min-w-0`: zonder dat is de kleinste breedte van een raster-item zijn
    // inhoud, en dan groeit de kolom mee met de breedste tabel erin in plaats
    // van dat de schuifbalk zijn werk doet. Het hele scherm was daardoor op een
    // telefoon twee keer zo breed als het venster: de tabel met alle ritten
    // (46rem) en de drukteweergave (34rem) duwden de kolom naar 778px in een
    // venster van 390.
    <section
      id={id}
      tabIndex={id ? -1 : undefined}
      className="min-w-0 scroll-mt-4 rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-5 outline-none"
    >
      <h3 className="text-base font-semibold tracking-tight text-vtk-ink">{title}</h3>
      {hint ? <p className="mt-1 text-sm text-vtk-muted">{hint}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/**
 * Een kerncijfer met de vorige periode ernaast.
 *
 * De pijl staat er enkel wanneer er een vorige periode is om mee te vergelijken;
 * "+100%" tegenover een periode zonder ritten zegt niets, en een pijl die altijd
 * omhoog wijst omdat het vorige jaar leeg was, is misleidend.
 */
function StatTile({
  label,
  value,
  sub,
  previous,
}: {
  label: string;
  value: string;
  sub?: string;
  previous?: { value: number; now: number };
}) {
  const trend =
    previous && previous.value > 0 ? Math.round(((previous.now - previous.value) / previous.value) * 100) : null;
  return (
    <div className="min-w-0 rounded-[16px] border border-vtk-navy/10 bg-vtk-surface px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-[0.06em] text-vtk-muted">{label}</p>
      <p className="mt-1 break-words text-xl font-semibold tabular-nums tracking-tight text-vtk-ink sm:text-2xl">
        {value}
      </p>
      <p className="mt-0.5 text-xs text-vtk-muted">
        {sub}
        {trend !== null ? (
          <span>
            {sub ? ' · ' : ''}
            {trend >= 0 ? '▲' : '▼'} {Math.abs(trend)}% tegenover de vorige periode
          </span>
        ) : null}
      </p>
    </div>
  );
}

const PODIUM = ['🥇', '🥈', '🥉'];

/**
 * Wie er het meest reed, met per chauffeur de verdeling over de voertuigen.
 *
 * Gestapelde balken en geen taart: de vraag is "wie reed het meest" (een
 * rangorde), en daarbovenop "waarmee". Een taart beantwoordt geen van beide.
 * De namen staan links van de balk en de uren rechts ervan, dus de rangorde is
 * te lezen zonder de kleuren te kennen.
 */
function DriverLeaderboard({
  drivers,
  vehicles,
  selected,
  onPickDriver,
}: {
  drivers: DriverStat[];
  vehicles: Array<{ id: string; name: string }>;
  selected: string | null;
  onPickDriver: (driverId: string | null) => void;
}) {
  const fmt = useFormat();
  const measure = useContext(MeasureContext);
  const [shown, setShown] = useState(10);
  const top = drivers.slice(0, shown);
  const max = niceCeiling(drivers[0]?.hours ?? 1);
  const colorOf = (vehicleId: string) => {
    const index = vehicles.findIndex((vehicle) => vehicle.id === vehicleId);
    return index >= 0 && index < SERIES.length ? SERIES[index] : SERIES_REST;
  };

  if (drivers.length === 0) {
    return <p className="text-sm text-vtk-muted">Niemand reed in deze periode.</p>;
  }

  return (
    <div>
      <Legend
        entries={[
          ...vehicles.slice(0, SERIES.length).map((vehicle, index) => ({ color: SERIES[index], label: vehicle.name })),
          ...(vehicles.length > SERIES.length ? [{ color: SERIES_REST, label: 'Overige voertuigen' }] : []),
        ]}
      />
      <ul className="mt-3 grid gap-2">
        {top.map((driver, index) => (
          <li key={driver.id}>
            {/* Een tweede klik laat los. De filter werkt twee panelen lager; de
                markering hier is wat je ziet zonder te scrollen. */}
            <button
              type="button"
              onClick={() => onPickDriver(selected === driver.id ? null : driver.id)}
              aria-pressed={selected === driver.id}
              title={`Enkel de uren en de ritten van ${driver.name}`}
              className={`grid min-h-control-compact w-full grid-cols-[1.25rem_minmax(6rem,9rem)_1fr_4.5rem] items-center gap-2 rounded-lg px-1 py-0.5 text-left transition hover:bg-vtk-paper md:min-h-0 ${
                selected === driver.id ? 'bg-vtk-paper ring-1 ring-vtk-navy/20' : ''
              }`}
            >
              <span aria-hidden className="text-sm tabular-nums text-vtk-muted">
                {PODIUM[index] ?? index + 1}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-vtk-ink">{driver.name}</span>
                {/* Gewild naast gereden (M17, M20), per week. Enkel voor wie een
                    aantal opgaf; een voorkeur, dus geen rood bij "meer". */}
                {driver.wanted ? (
                  <span
                    className="block truncate text-xs tabular-nums text-vtk-muted"
                    title={`Gemiddeld per week, over ${driver.wanted.weeks} ${driver.wanted.weeks === 1 ? 'week' : 'weken'} met een opgegeven aantal`}
                  >
                    {formatTenth(driver.wanted.driven)} gereden, {formatTenth(driver.wanted.wanted)} gewild /week
                  </span>
                ) : null}
              </span>
              {/* De staaf. Een witte streep van 2px tussen de segmenten, zodat
                  twee voertuigen naast elkaar niet in elkaar overlopen. */}
              <span className="flex h-4 items-stretch overflow-hidden rounded-[4px] bg-vtk-paper">
                <span className="flex h-full" style={{ width: `${(driver.hours / max) * 100}%` }}>
                  {vehicles.map((vehicle) => {
                    const value = driver.perVehicle[vehicle.id] ?? 0;
                    if (value <= 0) return null;
                    return (
                      <span
                        key={vehicle.id}
                        title={`${driver.name} · ${vehicle.name}: ${fmt(value)}`}
                        className="h-full first:rounded-l-[4px] last:rounded-r-[4px]"
                        style={{
                          width: `${(value / driver.hours) * 100}%`,
                          backgroundColor: colorOf(vehicle.id),
                          boxShadow: 'inset -2px 0 0 var(--chart-seam)',
                        }}
                      />
                    );
                  })}
                </span>
              </span>
              <span className="text-right text-sm tabular-nums text-vtk-body">{fmt(driver.hours)}</span>
            </button>
          </li>
        ))}
      </ul>
      {drivers.length > shown ? (
        <button
          type="button"
          onClick={() => setShown(drivers.length)}
          className="mt-3 text-xs font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
        >
          Alle {drivers.length} chauffeurs tonen
        </button>
      ) : null}
      {/* In ritten staat het aantal ritten ook in `hours`: dan geen tweede kolom. */}
      <TableView
        columns={measure === 'hours' ? ['Chauffeur', 'Ritten', 'Uren'] : ['Chauffeur', 'Ritten']}
        rows={drivers.map((driver) =>
          measure === 'hours' ? [driver.name, driver.trips, driver.hours] : [driver.name, driver.trips]
        )}
      />
    </div>
  );
}

/**
 * Voor welke post er gereden werd, en wie er dan reed.
 *
 * De drilldown zit in de rij zelf: een post aanklikken klapt de chauffeurs
 * eronder open. Dat is de vraag die meteen na "Onthaal vroeg het meest vervoer"
 * komt, en ze beantwoorden op een ander scherm zou betekenen dat niemand ze
 * stelt.
 */
function GroupBars({ groups, onPickGroup }: { groups: GroupStat[]; onPickGroup: (groupKey: string | null) => void }) {
  const fmt = useFormat();
  const measure = useContext(MeasureContext);
  // In ritten is "10× · 10 ritten" twee keer hetzelfde; dan enkel het getal.
  const label = (count: number, value: number) => (measure === 'trips' ? fmt(value) : `${count}× · ${fmt(value)}`);
  const [open, setOpen] = useState<string | null>(null);
  const max = niceCeiling(groups[0]?.hours ?? 1);

  if (groups.length === 0) {
    return <p className="text-sm text-vtk-muted">Geen ritten in deze periode.</p>;
  }

  return (
    <div>
      <ul className="grid gap-1.5">
        {groups.map((group) => (
          <li key={group.key}>
            <button
              type="button"
              onClick={() => setOpen((current) => (current === group.key ? null : group.key))}
              aria-expanded={open === group.key}
              className="grid min-h-control-compact w-full grid-cols-[minmax(6rem,10rem)_1fr_6rem] items-center gap-2 rounded-lg px-1 py-0.5 text-left transition hover:bg-vtk-paper md:min-h-0"
            >
              <span className="truncate text-sm font-medium text-vtk-ink">{group.name}</span>
              <span className="h-4 rounded-[4px] bg-vtk-paper">
                <span
                  className="block h-full rounded-[4px]"
                  style={{ width: `${(group.hours / max) * 100}%`, backgroundColor: SERIES[0] }}
                />
              </span>
              <span className="text-right text-sm tabular-nums text-vtk-body">
                {label(group.trips, group.hours)}
              </span>
            </button>
            {open === group.key ? (
              <div className="mb-2 ml-2 mt-1 border-l-2 border-vtk-yellow pl-3">
                {group.drivers.length === 0 ? (
                  <p className="text-xs text-vtk-muted">Er stond nog geen chauffeur op deze ritten.</p>
                ) : (
                  <ul className="grid gap-0.5 text-xs text-vtk-body">
                    {group.drivers.map((driver) => (
                      <li key={driver.id} className="flex items-center justify-between gap-3">
                        <span className="truncate">{driver.name}</span>
                        <span className="shrink-0 tabular-nums">
                          {label(driver.trips, driver.hours)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  onClick={() => onPickGroup(group.key)}
                  className="mt-2 text-xs font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
                >
                  Deze ritten in de tabel onderaan
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <TableView
        columns={measure === 'hours' ? ['Post of werkgroep', 'Ritten', 'Uren'] : ['Post of werkgroep', 'Ritten']}
        rows={groups.map((group) =>
          measure === 'hours' ? [group.name, group.trips, group.hours] : [group.name, group.trips]
        )}
      />
    </div>
  );
}

/**
 * Wanneer de voertuigen op weg zijn: de week als raster van dag maal uur.
 *
 * Eén tint van licht naar donker en geen regenboog: dit is één grootheid
 * (bezette uren), en een verloop over meerdere tinten laat "veel" en "weinig"
 * van plaats wisselen naargelang je scherm.
 */
function Heatmap({
  heatmap,
  focusName,
  onClearFocus,
}: {
  heatmap: number[][];
  /** Enkel de uren van deze chauffeur (F6.6); leeg is het totaal. */
  focusName?: string | null;
  onClearFocus?: () => void;
}) {
  const fmt = useFormat();
  const max = Math.max(1, ...heatmap.flat());
  // Elke stap een even groot stuk van de schaal; de donkerste is het laatste
  // negende tot en met het drukste uur, en niet enkel het drukste uur zelf.
  const step = (value: number) => {
    if (value <= 0) return RAMP[0];
    const index = Math.min(RAMP.length - 1, Math.max(1, Math.ceil((value / max) * (RAMP.length - 1))));
    return RAMP[index];
  };

  // Op een telefoon de drukste uren in plaats van het rooster (M4): 24 kolommen
  // van 20 px passen er niet, en zijwaarts schuiven door een rooster van 168
  // vakjes leest niemand.
  const busiest = heatmap
    .flatMap((row, day) => row.map((value, hour) => ({ day, hour, value })))
    .filter((cell) => cell.value > 0)
    .sort((a, b) => b.value - a.value || a.day - b.day || a.hour - b.hour)
    .slice(0, 5);

  return (
    <div>
      <div className="md:hidden">
        {busiest.length === 0 ? (
          <p className="text-sm text-vtk-muted">Geen bezette uren in deze periode.</p>
        ) : (
          <>
            <p className="text-sm font-medium text-vtk-ink">De vijf drukste uren</p>
            <ol className="mt-2 grid gap-1 text-sm">
              {busiest.map((cell) => (
                <li
                  key={`${cell.day}-${cell.hour}`}
                  className="flex items-baseline justify-between gap-3 border-b border-vtk-navy/5 pb-1"
                >
                  <span className="text-vtk-body">
                    {WEEKDAYS_LONG[cell.day]} {String(cell.hour).padStart(2, '0')}:00-
                    {String(cell.hour + 1).padStart(2, '0')}:00
                  </span>
                  <span className="tabular-nums text-vtk-ink">{fmt(cell.value)}</span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-vtk-muted">Het volledige rooster staat op een breder scherm.</p>
          </>
        )}
      </div>
      <div className="relative hidden overflow-x-auto md:block">
        {/* `table-fixed`: zonder dat krijgen enkel de kolommen met een uurlabel
            (elk derde) breedte, en zijn de twee uren ertussen een streepje van
            nul pixels. Een rit van 10:30 tot 13:15 stond er dan voor een derde
            op. */}
        <table className="w-full min-w-[34rem] table-fixed border-separate border-spacing-[2px] text-xs">
          <caption className="sr-only">Bezette uren per weekdag en uur van de dag</caption>
          <thead>
            <tr>
              <th className="w-6" />
              {Array.from({ length: 24 }, (_, hour) => (
                <th key={hour} className="font-normal tabular-nums text-vtk-muted">
                  {/* Elk derde uur benoemd: vierentwintig getallen naast elkaar
                      worden een grijze streep. */}
                  {hour % 3 === 0 ? String(hour).padStart(2, '0') : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {heatmap.map((row, day) => (
              <tr key={day}>
                <th scope="row" className="pr-1 text-right font-medium text-vtk-muted">
                  {WEEKDAYS[day]}
                </th>
                {row.map((value, hour) => (
                  <td
                    key={hour}
                    title={`${WEEKDAYS[day]} ${String(hour).padStart(2, '0')}:00 · ${fmt(value)}`}
                    className="h-5 rounded-[3px]"
                    style={{ backgroundColor: step(value) }}
                  >
                    <span className="sr-only">
                      {WEEKDAYS[day]} {hour}u: {fmt(value)}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {focusName ? (
        <p className="mt-2 text-xs text-vtk-muted">
          Enkel de uren van {focusName}.{' '}
          <button
            type="button"
            onClick={onClearFocus}
            className="font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
          >
            Alle chauffeurs tonen
          </button>
        </p>
      ) : null}
      <div className="mt-2 hidden flex-wrap items-center gap-2 text-xs text-vtk-muted md:flex">
        <span>minder</span>
        {RAMP.map((color) => (
          <span
            key={color}
            aria-hidden
            className="h-3 w-5 rounded-[3px] border border-vtk-navy/10"
            style={{ backgroundColor: color }}
          />
        ))}
        <span>meer ({fmt(max)} op het drukste uur)</span>
      </div>
    </div>
  );
}

/**
 * Op welk uur er gereden wordt, en door wie (F4.23).
 *
 * De drukteweergave hierboven zegt wanneer de voertuigen weg zijn; deze balken
 * zeggen wie er dan reed. Dat is de vraag die erna komt zodra er een rit om zes
 * uur 's ochtends gepland moet worden.
 *
 * **Per 1, 2 of 4 uur.** Vierentwintig balken vragen breedte die een telefoon
 * niet heeft, en over een werkingsjaar is het verschil tussen 14u en 15u vaak
 * ruis. Per 4 uur past het scherm zonder te schuiven.
 *
 * **De kleuren zijn die van de kalender**, en de rest van het waarom staat in
 * `lib/driver-hours.ts`. Alleen de acht met de meeste uren krijgen hun eigen
 * kleur; daarboven wordt een gestapelde balk een streepjescode.
 */
const TOP_DRIVERS = 8;

/** Een rij knoppen waarvan er één aanstaat, met een label ervoor. */
function ToggleGroup<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string }>;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      <span className="text-xs font-medium text-vtk-muted">{label}</span>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
          className={`inline-flex min-h-control-compact items-center rounded-full border px-3 py-1 text-xs font-medium transition md:min-h-0 ${
            value === option.value
              ? 'border-vtk-navy bg-vtk-navy text-vtk-on-emphasis'
              : 'border-vtk-navy/15 text-vtk-ink hover:border-vtk-navy/40'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Per chauffeur een eigen kleine grafiek, allemaal op dezelfde schaal (F6.5).
 *
 * In een gestapelde balk heeft enkel het onderste segment een gedeelde
 * basislijn: wie bovenin staat, begint op een hoogte die van de anderen
 * afhangt, en dus lees je enkel de onderste chauffeur betrouwbaar af. Hier staat
 * iedereen op de eigen basislijn en tegen dezelfde maximumwaarde, zodat de
 * profielen naast elkaar te vergelijken zijn.
 */
function ProfileGrid({ profiles }: { profiles: DriverProfiles }) {
  const fmt = useFormat();
  const measure = useContext(MeasureContext);
  if (profiles.rows.length === 0) return null;
  const ceiling = axisCeiling(profiles.max, measure);
  return (
    <div className="mt-3">
      <p className="text-xs text-vtk-muted">
        Elke chauffeur op dezelfde schaal, tot {fmt(ceiling)} per kolom.
      </p>
      <ul className="mt-2 grid gap-3 sm:grid-cols-2">
        {profiles.rows.map((row) => (
          <li key={row.key} className="rounded-[12px] border border-vtk-navy/10 p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-vtk-ink">
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: row.color }} />
                <span className="truncate">{row.name}</span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-vtk-muted">{fmt(row.hours)}</span>
            </div>
            <div className="relative mt-2 h-14">
              <span aria-hidden className="absolute inset-x-0 bottom-0 border-t border-vtk-navy/20" />
              <div className="absolute inset-0 flex items-end gap-[2px]">
                {row.values.map((value, index) => (
                  <span
                    key={profiles.columns[index].key}
                    title={`${row.name} · ${profiles.columns[index].rangeLabel}: ${fmt(value)}`}
                    className="block flex-1 rounded-t-[2px]"
                    style={{
                      height: `${ceiling > 0 ? (value / ceiling) * 100 : 0}%`,
                      backgroundColor: row.color,
                      minHeight: value > 0 ? 2 : 0,
                      // De kleuren van de chauffeurs zijn pastels; zonder rand
                      // verdwijnt een bleke balk (geel, lichtgroen) op het witte vlak.
                      boxShadow: 'inset 0 0 0 1px var(--driver-edge)',
                    }}
                  >
                    <span className="sr-only">
                      {profiles.columns[index].rangeLabel}: {fmt(value)}
                    </span>
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-1 flex gap-[2px]">
              {profiles.columns.map((column, index) => (
                <span key={column.key} className="flex-1 text-center text-[9px] tabular-nums text-vtk-muted">
                  {profiles.columns.length > 12 && index % 3 !== 0 ? '' : column.label}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function HourOfDay({
  drivers,
  focus,
  hoursWithoutDriver,
  onClearFocus,
}: {
  drivers: DriverStat[];
  focus: DriverStat | null;
  hoursWithoutDriver: number;
  onClearFocus: () => void;
}) {
  const fmt = useFormat();
  const measure = useContext(MeasureContext);
  const [bucket, setBucket] = useState<HourBucket>(1);
  // Wat op de x-as staat (F6.4) en hoe de chauffeurs getekend worden (F6.5).
  const [by, setBy] = useState<'hour' | 'weekday'>('hour');
  const [layout, setLayout] = useState<'stack' | 'profiles'>('stack');
  const chart = useMemo(() => {
    const shown = focus ? [focus] : drivers;
    return by === 'weekday'
      ? driverWeekdayChart(shown, { top: TOP_DRIVERS })
      : driverHourChart(shown, { bucket, top: TOP_DRIVERS });
  }, [drivers, focus, bucket, by]);
  const profiles = useMemo(
    () => driverProfiles(focus ? [focus] : drivers, { by, bucket, top: TOP_DRIVERS }),
    [drivers, focus, bucket, by]
  );

  /**
   * Chauffeurs die in deze grafiek dezelfde kleur dragen.
   *
   * De kalender leidt een kleur af uit een hash over vierentwintig kleuren, dus
   * twee chauffeurs kunnen erop uitkomen. In de kalender vallen ze uit elkaar
   * (ze staan zelden in hetzelfde blok), in een gestapelde balk niet. Zeggen dat
   * het zo is, is hier het eerlijkste: het recht kunnen zetten bestaat al.
   */
  const clashing = useMemo(() => {
    const byColor = new Map<string, string[]>();
    for (const entry of chart.legend) {
      if (entry.key === REST_KEY) continue;
      byColor.set(entry.color, [...(byColor.get(entry.color) ?? []), entry.name]);
    }
    return [...byColor.values()].filter((names) => names.length > 1);
  }, [chart.legend]);

  if (drivers.length === 0) {
    return <p className="text-sm text-vtk-muted">Niemand reed in deze periode.</p>;
  }

  const max = axisCeiling(Math.max(...chart.columns.map((column) => column.hours)), measure);

  return (
    <div>
      {/* Drie keuzes die elkaar niet bijten: wat op de x-as staat, hoe de
          chauffeurs getekend worden, en (enkel per uur) hoeveel uur een balk is. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ToggleGroup
          label="Per"
          value={by}
          onChange={setBy}
          options={[
            { value: 'hour', label: 'Uur van de dag' },
            { value: 'weekday', label: 'Weekdag' },
          ]}
        />
        <ToggleGroup
          label="Weergave"
          value={layout}
          onChange={setLayout}
          options={[
            { value: 'stack', label: 'Gestapeld' },
            { value: 'profiles', label: 'Per chauffeur' },
          ]}
        />
        {by === 'hour' ? (
          <ToggleGroup
            label="Blok"
            value={String(bucket)}
            onChange={(value) => setBucket(Number(value) as HourBucket)}
            options={HOUR_BUCKETS.map((option) => ({ value: String(option), label: HOUR_BUCKET_LABELS[option] }))}
          />
        ) : null}
      </div>

      {layout === 'stack' ? (
        <Legend entries={chart.legend.map((entry) => ({ color: entry.color, label: entry.name }))} />
      ) : null}

      {layout === 'profiles' ? <ProfileGrid profiles={profiles} /> : null}

      {/* `position: relative` op de scroller, zoals bij elke tabel hier: de
          sr-only tekst per balk is absoluut gepositioneerd en ankert anders op
          de pagina in plaats van op de grafiek. */}
      {/* `pt-2`: het bovenste getal van de as hangt half boven de grafiek, en de
          scroller knipt anders zijn bovenkant af. */}
      <div className={`relative mt-1 overflow-x-auto pt-2 ${layout === 'stack' ? '' : 'hidden'}`}>
        <div
          className="grid grid-cols-[2.25rem_1fr] gap-x-1"
          style={{ minWidth: by === 'hour' && bucket === 1 ? '22rem' : undefined }}
        >
          <div className="relative h-40">
            {[0, 0.5, 1].map((fraction) => (
              <span
                key={fraction}
                className="absolute right-0 translate-y-1/2 text-[10px] tabular-nums text-vtk-muted"
                style={{ bottom: `${fraction * 100}%` }}
              >
                {Math.round(max * fraction)}
              </span>
            ))}
          </div>
          <div className="relative h-40">
            {[0, 0.5, 1].map((fraction) => (
              <span
                key={fraction}
                aria-hidden
                className="absolute inset-x-0 border-t border-vtk-navy/10"
                style={{ bottom: `${fraction * 100}%` }}
              />
            ))}
            <div className="absolute inset-0 flex items-end gap-[2px]">
              {chart.columns.map((column) => (
                <div
                  key={column.key}
                  title={`${column.rangeLabel}: ${fmt(column.hours)}`}
                  className="flex h-full flex-1 flex-col justify-end"
                >
                  <span className="sr-only">
                    {column.rangeLabel}: {fmt(column.hours)}
                  </span>
                  {/* Van boven naar onder tekenen: het eerste segment uit de
                      data hoort onderaan te staan, en een kolom vult van boven
                      af. De naad van 1px houdt twee chauffeurs uit elkaar. */}
                  {[...column.segments].reverse().map((segment) => (
                    <span
                      key={segment.key}
                      title={`${segment.name} · ${column.rangeLabel}: ${fmt(segment.hours)}`}
                      className="block w-full shrink-0 first:rounded-t-[3px]"
                      style={{
                        height: `${(segment.hours / max) * 100}%`,
                        backgroundColor: segment.color,
                        boxShadow: 'inset 0 -1px 0 var(--chart-seam)',
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
          <span aria-hidden />
          <div className="mt-1 flex gap-[2px]">
            {chart.columns.map((column, index) => (
              <span key={column.key} className="flex-1 text-center text-[10px] tabular-nums text-vtk-muted">
                {/* Bij balken van een uur elk derde getal: vierentwintig
                    getallen naast elkaar worden een grijze streep, net als in de
                    drukteweergave. */}
                {by === 'weekday' || bucket > 1 || index % 3 === 0 ? column.label : ''}
              </span>
            ))}
          </div>
        </div>
      </div>

      <p className="mt-2 text-xs text-vtk-muted">
        {by === 'hour'
          ? measure === 'trips'
            ? 'Het beginuur staat onder de balk; een rit telt op het uur waarop ze vertrekt, in Belgische tijd.'
            : 'Het beginuur staat onder de balk; uren in Belgische tijd.'
          : measure === 'trips'
            ? 'Ritten per weekdag waarop ze vertrekken, maandag eerst.'
            : 'Uren per weekdag, maandag eerst.'}
        {hoursWithoutDriver > 0 ? (
          <span>
            {' '}
            Niet meegeteld: {measure === 'trips' ? fmt(hoursWithoutDriver) : `${fmt(hoursWithoutDriver)} van ritten`}{' '}
            waar geen chauffeur op staat, bijvoorbeeld op een voertuig dat er geen nodig heeft.
          </span>
        ) : null}
      </p>

      {clashing.length > 0 ? (
        <p className="mt-1 text-xs text-vtk-muted">
          {clashing.map((names) => names.join(' en ')).join('; ')} hebben dezelfde kleur in de planning.{' '}
          <Link
            href="/beheer/chauffeurs"
            className="font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
          >
            Geef er een andere bij Chauffeurs
          </Link>
          .
        </p>
      ) : null}

      {focus ? (
        <p className="mt-1 text-xs text-vtk-muted">
          Enkel de uren van {focus.name}.{' '}
          <button
            type="button"
            onClick={onClearFocus}
            className="font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
          >
            Alle chauffeurs tonen
          </button>
        </p>
      ) : null}

      <TableView
        columns={[by === 'hour' ? 'Uur' : 'Weekdag', measure === 'hours' ? 'Uren' : 'Ritten', 'Wie']}
        align={['left', 'right', 'left']}
        rows={chart.columns
          .filter((column) => column.hours > 0)
          .map((column) => [
            column.rangeLabel,
            fmt(column.hours),
            column.segments.map((segment) => `${segment.name} ${fmt(segment.hours)}`).join(', '),
          ])}
      />
    </div>
  );
}

/**
 * De week-tot-week-curve van de periode.
 *
 * Twee grafieken naast elkaar en geen twee assen in één: ritten en uren hebben
 * een andere schaal, en twee y-assen in één beeld laten de lezer een verband
 * zien dat er niet hoeft te zijn.
 */
function WeekChart({
  weeks,
  field,
  color,
  label,
  format,
}: {
  weeks: TransportStats['weeks'];
  field: 'trips' | 'hours';
  color: string;
  label: string;
  format: (value: number) => string;
}) {
  if (weeks.length === 0) {
    return <p className="text-sm text-vtk-muted">Geen ritten in deze periode.</p>;
  }
  const max = niceCeiling(Math.max(...weeks.map((week) => week[field])));
  const width = Math.max(weeks.length * 18, 240);
  const height = 120;

  return (
    <div>
      <div className="relative overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height + 18}`}
          className="h-[9rem] w-full min-w-[20rem]"
          role="img"
          aria-label={`${label} per week`}
        >
          {[0, 0.5, 1].map((fraction) => (
            <g key={fraction}>
              <line
                x1={0}
                x2={width}
                y1={height - fraction * height}
                y2={height - fraction * height}
                style={{ stroke: GRID }}
                strokeWidth={1}
              />
              <text x={2} y={height - fraction * height - 3} style={{ fill: MUTED }} fontSize={9}>
                {format(max * fraction)}
              </text>
            </g>
          ))}
          {weeks.map((week, index) => {
            const value = week[field];
            const barHeight = (value / max) * height;
            return (
              <rect
                key={week.key}
                x={index * 18 + 3}
                y={height - barHeight}
                width={12}
                height={Math.max(barHeight, value > 0 ? 2 : 0)}
                rx={4}
                style={{ fill: color }}
              >
                {/* Eén expressie en niet drie stukken tekst naast elkaar: in een
                    SVG-<title> maakte dat drie tekstknopen, en daarop faalde de
                    hydratie van deze pagina. React tekende de boom dan opnieuw en
                    wiste onderweg `data-theme` van <html>, dus het scherm sprong
                    terug naar licht. */}
                <title>{`Week van ${week.label}: ${format(value)}`}</title>
              </rect>
            );
          })}
          {weeks.map((week, index) =>
            index % 4 === 0 ? (
              <text
                key={week.key}
                x={index * 18 + 9}
                y={height + 12}
                style={{ fill: MUTED }}
                fontSize={9}
                textAnchor="middle"
              >
                {week.label}
              </text>
            ) : null
          )}
        </svg>
      </div>
      <TableView columns={['Week van', label]} rows={weeks.map((week) => [week.label, week[field]])} />
    </div>
  );
}

const STATUS_LABELS: Record<string, string> = {
  REQUESTED: 'Te beslissen',
  APPROVED: 'Goedgekeurd',
  COMPLETED: 'Afgerond',
  REJECTED: 'Afgewezen',
  CANCELLED: 'Geannuleerd',
};

/**
 * De status zoals de lijst ze toont. Een gereden rit die langer duurde dan de
 * grens, zegt waarom ze in geen enkel getal hierboven zit; anders telt wie de
 * lijst nakijkt de uren op en komt hij op iets anders uit dan de tegel.
 */
function statusLabel(row: StatsRow, maxTripHours: number): string {
  // Een harde spatie tussen getal en eenheid: in de smalle kolom brak "u" anders
  // alleen naar de volgende regel.
  if (row.excluded) return `Telt niet mee: langer dan ${maxTripHours}\u00a0u`;
  return STATUS_LABELS[row.status] ?? row.status;
}

type SortKey = 'date' | 'hours' | 'driver' | 'group';

/**
 * Alle ritten van de periode, doorzoekbaar en te sorteren, met een export.
 *
 * De grafieken erboven beantwoorden de vragen die je vooraf kan bedenken; deze
 * tabel is voor de vraag erna ("welke ritten waren dat dan?"). De export is een
 * CSV met puntkomma's: dat is wat Excel op een Belgische taalinstelling zonder
 * importdialoog openslaat.
 */
/** Zoveel ritten toont de lijst op een telefoon voor "Toon alle". */
const PHONE_ROWS = 10;

function TripTable({
  rows,
  driverFilter,
  groupFilter,
  filterLabel,
  onClearFilters,
  periodLabel,
  maxTripHours,
}: {
  rows: StatsRow[];
  driverFilter: string | null;
  groupFilter: string | null;
  filterLabel: string | null;
  onClearFilters: () => void;
  periodLabel: string;
  /** De grens voor de statistieken; zie `statusLabel`. */
  maxTripHours: number;
}) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortKey>('date');
  const [descending, setDescending] = useState(true);
  // Op een telefoon de eerste tien als lijst (M4); de tabel van 46rem was daar
  // drie schermen hoog en schoof zijwaarts.
  const [allOnPhone, setAllOnPhone] = useState(false);

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const filtered = rows.filter((row) => {
      if (driverFilter && row.driverId !== driverFilter) return false;
      if (groupFilter && row.groupKey !== groupFilter) return false;
      if (!needle) return true;
      return [row.purpose, row.driverName, row.groupName, row.vehicleName, row.dateLabel]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
    const factor = descending ? -1 : 1;
    return [...filtered].sort((a, b) => {
      if (sort === 'hours') return (a.hours - b.hours) * factor;
      if (sort === 'driver') return a.driverName.localeCompare(b.driverName, 'nl') * factor;
      if (sort === 'group') return a.groupName.localeCompare(b.groupName, 'nl') * factor;
      return a.dayKey.localeCompare(b.dayKey) * factor;
    });
  }, [rows, search, sort, descending, driverFilter, groupFilter]);

  function toggle(key: SortKey) {
    if (key === sort) setDescending((value) => !value);
    else {
      setSort(key);
      setDescending(key === 'date' || key === 'hours');
    }
  }

  function exportCsv() {
    const header = ['Datum', 'Uren van-tot', 'Duur (u)', 'Voertuig', 'Chauffeur', 'Voor', 'Waarvoor', 'Status'];
    const escape = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
    const lines = [
      header.map(escape).join(';'),
      ...shown.map((row) =>
        [
          row.dateLabel,
          row.timeLabel,
          // Komma als decimaalteken: op een Belgische taalinstelling leest Excel
          // "1.5" als tekst en "1,5" als een getal.
          String(row.hours).replace('.', ','),
          row.vehicleName,
          row.driverName,
          row.groupName,
          row.purpose,
          statusLabel(row, maxTripHours),
        ]
          .map(escape)
          .join(';')
      ),
    ];
    // Met BOM, anders maakt Excel van "Wéér een cantus" iets onleesbaars.
    const blob = new Blob(['﻿', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vtk-ritten-${periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const header = (key: SortKey, label: string) => (
    <th scope="col" className="py-2 pr-3 font-medium">
      <button
        type="button"
        onClick={() => toggle(key)}
        className="inline-flex items-center gap-1 text-vtk-muted transition hover:text-vtk-ink"
      >
        {label}
        {sort === key ? <span aria-hidden>{descending ? '▾' : '▴'}</span> : null}
      </button>
    </th>
  );

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-medium text-vtk-muted">
          Zoeken
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="naam, post, evenement"
            className="h-9 w-56 rounded-lg border border-vtk-navy/15 bg-vtk-field px-3 text-sm text-vtk-ink"
          />
        </label>
        {driverFilter || groupFilter ? (
          <button
            type="button"
            onClick={onClearFilters}
            className="h-9 rounded-full border border-vtk-navy/15 px-3 text-sm font-medium text-vtk-ink transition hover:border-vtk-navy/40"
          >
            Selectie uit de grafiek loslaten
          </button>
        ) : null}
        <button
          type="button"
          onClick={exportCsv}
          className="ml-auto h-9 rounded-full border border-vtk-navy bg-vtk-navy px-3.5 text-sm font-semibold text-vtk-on-emphasis transition hover:bg-vtk-ink"
        >
          Exporteer naar CSV
        </button>
      </div>

      <p className="mt-2 text-xs text-vtk-muted">
        {shown.length} van {rows.length} ritten
        {filterLabel ? <span>, {filterLabel}</span> : null}
      </p>

      <ul className="mt-2 grid md:hidden">
        {(allOnPhone ? shown : shown.slice(0, PHONE_ROWS)).map((row) => (
          <li key={row.id} className="border-b border-vtk-navy/5 py-2">
            <p className="flex items-baseline justify-between gap-3">
              <span className="font-medium tabular-nums text-vtk-ink">
                {row.dateLabel}, {row.timeLabel}
              </span>
              <span className="shrink-0 tabular-nums text-vtk-muted">{hours(row.hours)}</span>
            </p>
            <p className="text-sm text-vtk-body">{row.purpose}</p>
            <p className="text-xs text-vtk-muted">
              {row.vehicleName}, chauffeur {row.driverName || 'nog geen'}, voor {row.groupName}
              {row.status === 'COMPLETED' && !row.excluded
                ? ''
                : `, ${statusLabel(row, maxTripHours).charAt(0).toLowerCase()}${statusLabel(row, maxTripHours).slice(1)}`}
            </p>
          </li>
        ))}
      </ul>
      {!allOnPhone && shown.length > PHONE_ROWS ? (
        <button
          type="button"
          onClick={() => setAllOnPhone(true)}
          className="mt-2 inline-flex min-h-control items-center rounded-pill border border-vtk-navy/15 px-4 text-sm font-medium text-vtk-ink md:hidden"
        >
          Toon alle {shown.length} ritten
        </button>
      ) : null}
      {shown.length === 0 ? (
        <p className="py-4 text-sm text-vtk-muted md:hidden">Geen ritten die hierop passen.</p>
      ) : null}

      {/* `position: relative` op de scroller: `sr-only` is absoluut
          gepositioneerd, en zonder gepositioneerde ouder ankert ze op de pagina
          in plaats van op de tabel. Zie de admin-conventies. */}
      <div className="relative mt-2 hidden overflow-x-auto md:block">
        <table className="w-full min-w-[46rem] text-left text-sm">
          <thead className="border-b border-vtk-navy/10 text-xs">
            <tr>
              {header('date', 'Datum')}
              <th scope="col" className="py-2 pr-3 font-medium text-vtk-muted">
                Uren
              </th>
              {header('hours', 'Duur')}
              <th scope="col" className="py-2 pr-3 font-medium text-vtk-muted">
                Voertuig
              </th>
              {header('driver', 'Chauffeur')}
              {header('group', 'Voor')}
              <th scope="col" className="py-2 pr-3 font-medium text-vtk-muted">
                Waarvoor
              </th>
              <th scope="col" className="py-2 font-medium text-vtk-muted">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.id} className="border-b border-vtk-navy/5">
                <td className="py-1.5 pr-3 tabular-nums text-vtk-body">{row.dateLabel}</td>
                <td className="py-1.5 pr-3 tabular-nums text-vtk-body">{row.timeLabel}</td>
                <td className="py-1.5 pr-3 tabular-nums text-vtk-body">{hours(row.hours)}</td>
                <td className="py-1.5 pr-3 text-vtk-body">{row.vehicleName}</td>
                <td className="py-1.5 pr-3 text-vtk-ink">{row.driverName || '—'}</td>
                <td className="py-1.5 pr-3 text-vtk-body">{row.groupName}</td>
                <td className="py-1.5 pr-3 text-vtk-body">{row.purpose}</td>
                <td className={`py-1.5 ${row.excluded ? 'font-medium text-vtk-warn' : 'text-vtk-muted'}`}>
                  {statusLabel(row, maxTripHours)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 ? <p className="py-4 text-sm text-vtk-muted">Geen ritten die hierop passen.</p> : null}
      </div>
    </div>
  );
}

export function TransportCharts({ stats, periodLabel }: { stats: TransportStats; periodLabel: string }) {
  const [driverFilter, setDriverFilter] = useState<string | null>(null);
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  const [measure, setMeasure] = useState<Measure>('hours');
  const format = measure === 'trips' ? trips : hours;

  // De chauffeurs en de posten in de gekozen maat, en daarop gerangschikt: wie
  // de meeste uren reed, is niet altijd wie het vaakst reed.
  const drivers = useMemo(
    () =>
      stats.perDriver
        .map((driver) => inMeasure(driver, measure))
        .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name, 'nl')),
    [stats.perDriver, measure]
  );
  const groups = useMemo(
    () =>
      measure === 'hours'
        ? stats.perGroup
        : stats.perGroup
            .map((group) => ({
              ...group,
              hours: group.trips,
              drivers: group.drivers
                .map((driver) => ({ ...driver, hours: driver.trips }))
                .sort((a, b) => b.hours - a.hours),
            }))
            .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name, 'nl')),
    [stats.perGroup, measure]
  );

  const busiest = stats.perGroup[0] ?? null;
  const focusedDriver = drivers.find((driver) => driver.id === driverFilter) ?? null;
  const focusedGroup = stats.perGroup.find((group) => group.key === groupFilter) ?? null;
  const filterLabel = focusedDriver
    ? `enkel die van ${focusedDriver.name}`
    : focusedGroup
      ? `enkel die voor ${focusedGroup.name}`
      : null;

  /**
   * Naar de tabel met alle ritten, die vier panelen lager staat.
   *
   * De knop "Deze ritten in de tabel onderaan" zette enkel de filter, en die
   * tabel staat ver buiten beeld: wie erop drukte, zag niets gebeuren en dacht
   * dat de knop stuk was. Focus erbij, zodat ook een toetsenbord daar verder
   * gaat.
   */
  const showTable = () => {
    const table = document.getElementById('alle-ritten');
    if (!table) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    table.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    table.focus({ preventScroll: true });
  };

  return (
    <div className="grid gap-5">
      {/* Twee per rij, ook op een telefoon (M4): onder elkaar waren de zes
          tegels samen al een scherm hoog. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile
          label="Ritten"
          value={String(stats.totals.trips)}
          sub={[
            `${stats.totals.cancelled + stats.totals.rejected} geannuleerd of afgewezen`,
            stats.totals.tooLong > 0
              ? `${stats.totals.tooLong} langer dan ${stats.maxTripHours}\u00a0u, telt niet mee`
              : null,
          ]
            .filter(Boolean)
            .join(', ')}
          previous={{ value: stats.previous.trips, now: stats.totals.trips }}
        />
        <StatTile
          label="Uren onderweg"
          value={hours(stats.totals.hours)}
          sub="het geboekte venster"
          previous={{ value: stats.previous.hours, now: stats.totals.hours }}
        />
        <StatTile
          label="Chauffeurs"
          value={String(stats.totals.drivers)}
          sub={`${stats.totals.withoutDriver} ritten zonder chauffeur`}
          previous={{ value: stats.previous.drivers, now: stats.totals.drivers }}
        />
        <StatTile
          label="Gemiddelde rit"
          value={hours(stats.totals.averageHours)}
          previous={{ value: stats.previous.averageHours, now: stats.totals.averageHours }}
        />
        <StatTile
          label="Vroeg het meest vervoer"
          value={busiest?.name ?? '—'}
          sub={busiest ? `${busiest.trips} ritten · ${hours(busiest.hours)}` : undefined}
        />
        <StatTile
          label="Ritten per week"
          value={
            stats.weeks.length > 0
              ? (stats.totals.trips / stats.weeks.length).toLocaleString('nl-BE', {
                  maximumFractionDigits: 1,
                })
              : '0'
          }
          sub={`over ${stats.weeks.length} ${stats.weeks.length === 1 ? 'week' : 'weken'} met ritten`}
        />
      </div>

      <MeasureContext.Provider value={measure}>
        <FormatContext.Provider value={format}>
          {/* Eén keuze voor alle grafieken hieronder. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <ToggleGroup
              label="Tellen in"
              value={measure}
              onChange={setMeasure}
              options={[
                { value: 'hours', label: 'Uren' },
                { value: 'trips', label: 'Ritten' },
              ]}
            />
            <span className="text-xs text-vtk-muted">
              {measure === 'hours'
                ? 'Het geboekte venster van elke rit.'
                : 'Elke rit één keer, op het uur en de dag waarop ze vertrekt.'}
            </span>
          </div>

          <Panel
            title="Wie reed het meest"
            hint={`${measure === 'hours' ? 'Uren' : 'Ritten'} per chauffeur, opgesplitst per voertuig. Klik iemand aan om enkel zijn uren en zijn ritten te zien, hieronder en in de tabel onderaan.`}
          >
            <DriverLeaderboard
              drivers={drivers}
              vehicles={stats.vehicles}
              selected={driverFilter}
              onPickDriver={(id) => {
                setDriverFilter(id);
                setGroupFilter(null);
              }}
            />
          </Panel>

          <Panel title="Voor wie er gereden werd" hint="Klik een post open om te zien wie er voor hen reed.">
            <GroupBars
              groups={groups}
              onPickGroup={(key) => {
                setGroupFilter(key);
                setDriverFilter(null);
                showTable();
              }}
            />
          </Panel>

          <Panel
            title={measure === 'hours' ? 'Wanneer de voertuigen weg zijn' : 'Wanneer de ritten vertrekken'}
            hint={`${
              measure === 'hours'
                ? 'Bezette uren per weekdag en uur van de dag'
                : 'Vertrekkende ritten per weekdag en uur van de dag'
            }, over de hele periode opgeteld. Klik bij Wie reed het meest iemand aan om enkel zijn weekdagen en uren te zien.`}
          >
            <Heatmap
              heatmap={heatmapFor(measure === 'hours' ? stats.heatmap : stats.heatmapTrips, focusedDriver)}
              focusName={focusedDriver?.name}
              onClearFocus={() => setDriverFilter(null)}
            />
          </Panel>

          <Panel
            title="Wanneer er gereden wordt"
            hint={`${measure === 'hours' ? 'Uren' : 'Ritten'} per uur van de dag of per weekdag. Gestapeld toont wie er samen reed; Per chauffeur zet elke chauffeur op dezelfde schaal, zodat je profielen kan vergelijken.`}
          >
            <HourOfDay
              drivers={drivers}
              focus={focusedDriver}
              hoursWithoutDriver={
                measure === 'hours' ? stats.totals.hoursWithoutDriver : stats.totals.tripsWithoutDriver
              }
              onClearFocus={() => setDriverFilter(null)}
            />
          </Panel>
        </FormatContext.Provider>
      </MeasureContext.Provider>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Ritten per week">
          <WeekChart
            weeks={stats.weeks}
            field="trips"
            color={SERIES[0]}
            label="Ritten"
            format={(value) => String(Math.round(value))}
          />
        </Panel>
        <Panel title="Uren per week">
          <WeekChart
            weeks={stats.weeks}
            field="hours"
            color={SERIES[1]}
            label="Uren"
            format={(value) => String(Math.round(value))}
          />
        </Panel>
      </div>

      <Panel id="alle-ritten" title="Alle ritten">
        <TripTable
          rows={stats.rows}
          driverFilter={driverFilter}
          groupFilter={groupFilter}
          filterLabel={filterLabel}
          onClearFilters={() => {
            setDriverFilter(null);
            setGroupFilter(null);
          }}
          periodLabel={periodLabel}
          maxTripHours={stats.maxTripHours}
        />
      </Panel>
    </div>
  );
}
