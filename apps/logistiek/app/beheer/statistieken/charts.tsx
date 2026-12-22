'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  ActionButton,
  Facts,
  Group,
  GroupTitle,
  SearchField,
  Section,
  SegButtons,
  TextLink,
  Toolbar,
  ToolbarGroup,
  type Fact,
} from '@/components/kit';
import { LogisticsIcon } from '@/components/logistics-icon';
import { SortIndicator } from '@/app/beheer/sort';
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
    <details className="group mt-4">
      <summary className="inline-flex min-h-7 cursor-pointer list-none items-center gap-1 rounded text-[13px] font-semibold text-vtk-muted hover:text-vtk-ink [&::-webkit-details-marker]:hidden">
        <LogisticsIcon name="chevron" className="h-4 w-4 -rotate-90 group-open:rotate-0" strokeWidth={2} />
        Toon als tabel
      </summary>
      <div className="relative mt-1 overflow-x-auto">
        <table className="kit-table min-w-[20rem]">
          <thead>
            <tr>
              {columns.map((column, index) => (
                <th key={column} scope="col" data-num={alignOf(index) === 'right' ? '' : undefined}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, index) => (
                  <td
                    key={index}
                    data-num={alignOf(index) === 'right' ? '' : undefined}
                    className={index === 0 ? 'text-vtk-ink' : undefined}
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
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-vtk-muted">
      {entries.map((entry) => (
        <li key={entry.label} className="flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: entry.color }} />
          {entry.label}
        </li>
      ))}
    </ul>
  );
}

function ChartCard({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    // `min-w-0`: zonder dat is de kleinste breedte van een raster-item zijn
    // inhoud, en dan groeit de kolom mee met de breedste tabel erin in plaats
    // van dat de schuifbalk zijn werk doet. Het hele scherm was daardoor op een
    // telefoon twee keer zo breed als het venster: de tabel met alle ritten
    // (46rem) en de drukteweergave (34rem) duwden de kolom naar 778px in een
    // venster van 390.
    <div className="grid min-w-0">
      <Section as="h3" title={title} note={note}>
        {children}
      </Section>
    </div>
  );
}

/**
 * Eén rij van een rangorde: nummer of pijltje, naam, balk en getal. Op een
 * telefoon staat de balk op een eigen regel, want naast de naam bleef er zes
 * pixels van over.
 */
const BAR_ROW =
  'grid min-h-control-compact w-full grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-vtk-paper sm:grid-cols-[1.25rem_minmax(6rem,11rem)_1fr_4.5rem] sm:py-1 md:min-h-0';
const BAR_TRACK =
  'order-last col-span-2 col-start-2 h-2.5 rounded-[4px] bg-vtk-paper-2 sm:order-none sm:col-span-1 sm:col-start-auto sm:h-4';

/**
 * Het verschil met de vorige periode, als zin.
 *
 * Enkel wanneer er een vorige periode is om mee te vergelijken: "100% meer"
 * tegenover een periode zonder ritten zegt niets.
 */
function trendLabel(now: number, previous: number): string | null {
  if (previous <= 0) return null;
  const trend = Math.round(((now - previous) / previous) * 100);
  if (trend === 0) return 'evenveel als de vorige periode';
  return `${Math.abs(trend)}% ${trend > 0 ? 'meer' : 'minder'} dan de vorige periode`;
}

const joined = (parts: Array<string | null>) => parts.filter(Boolean).join(', ') || undefined;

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
      <ul className="mt-3 grid gap-1.5">
        {top.map((driver, index) => (
          <li key={driver.id}>
            {/* Een tweede klik laat los. De filter werkt twee panelen lager; de
                markering hier is wat je ziet zonder te scrollen. */}
            <button
              type="button"
              onClick={() => onPickDriver(selected === driver.id ? null : driver.id)}
              aria-pressed={selected === driver.id}
              title={`Enkel de uren en de ritten van ${driver.name}`}
              className={`${BAR_ROW} ${
                selected === driver.id ? 'bg-vtk-paper ring-1 ring-vtk-navy/20' : ''
              }`}
            >
              <span aria-hidden className="text-sm tabular-nums text-vtk-muted">
                {index + 1}
              </span>
              <span className="min-w-0">
                <span className="block break-words text-sm font-medium text-vtk-ink">{driver.name}</span>
                {/* Gewild naast gereden (M17, M20), per week. Enkel voor wie een
                    aantal opgaf; een voorkeur, dus geen rood bij "meer". */}
                {driver.wanted ? (
                  <span
                    className="block text-xs tabular-nums text-vtk-muted"
                    title={`Gemiddeld per week, over ${driver.wanted.weeks} ${driver.wanted.weeks === 1 ? 'week' : 'weken'} met een opgegeven aantal`}
                  >
                    {formatTenth(driver.wanted.driven)} gereden, {formatTenth(driver.wanted.wanted)} gewild /week
                  </span>
                ) : null}
              </span>
              {/* De staaf. Een witte streep van 2px tussen de segmenten, zodat
                  twee voertuigen naast elkaar niet in elkaar overlopen. */}
              <span className={`flex items-stretch overflow-hidden ${BAR_TRACK}`}>
                <span className="flex h-full" style={{ width: `${(driver.hours / max) * 100}%` }}>
                  {vehicles.map((vehicle) => {
                    const value = driver.perVehicle[vehicle.id] ?? 0;
                    if (value <= 0) return null;
                    return (
                      <span
                        key={vehicle.id}
                        title={`${driver.name}, ${vehicle.name}: ${fmt(value)}`}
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
              <span className="text-right text-sm font-semibold tabular-nums text-vtk-ink">{fmt(driver.hours)}</span>
            </button>
          </li>
        ))}
      </ul>
      {drivers.length > shown ? (
        <div className="mt-3">
          <ActionButton variant="light" size="small" onClick={() => setShown(drivers.length)}>
            Alle {drivers.length} chauffeurs tonen
          </ActionButton>
        </div>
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
              className={BAR_ROW}
            >
              <LogisticsIcon
                name="chevron"
                className={`h-4 w-4 text-vtk-muted ${open === group.key ? '' : '-rotate-90'}`}
                strokeWidth={2}
              />
              <span className="min-w-0">
                <span className="block break-words text-sm font-medium text-vtk-ink">{group.name}</span>
                {/* In ritten staat het aantal al rechts; dan geen tweede keer. */}
                {measure === 'hours' ? (
                  <span className="block text-xs tabular-nums text-vtk-muted">{trips(group.trips)}</span>
                ) : null}
              </span>
              <span className={BAR_TRACK}>
                <span
                  className="block h-full rounded-[4px]"
                  style={{ width: `${(group.hours / max) * 100}%`, backgroundColor: SERIES[0] }}
                />
              </span>
              <span className="text-right text-sm font-semibold tabular-nums text-vtk-ink">{fmt(group.hours)}</span>
            </button>
            {open === group.key ? (
              <div className="mb-3 ml-[2.15rem] mt-1">
                {group.drivers.length === 0 ? (
                  <p className="text-[13px] text-vtk-muted">Er stond nog geen chauffeur op deze ritten.</p>
                ) : (
                  <ul className="grid divide-y divide-vtk-navy/10 border-y border-vtk-navy/10 text-[13px] text-vtk-body">
                    {group.drivers.map((driver) => (
                      <li key={driver.id} className="flex items-center justify-between gap-3 py-1.5">
                        <span className="min-w-0 break-words">{driver.name}</span>
                        <span className="flex shrink-0 gap-4 tabular-nums">
                          {measure === 'hours' ? (
                            <span className="text-vtk-muted">{trips(driver.trips)}</span>
                          ) : null}
                          <span className="min-w-16 text-right font-medium text-vtk-ink">{fmt(driver.hours)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-2.5">
                  <ActionButton variant="light" size="small" onClick={() => onPickGroup(group.key)}>
                    Deze ritten in de tabel onderaan
                  </ActionButton>
                </div>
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
            <p className="mt-2 text-[12.5px] leading-5 text-vtk-muted">Het volledige rooster staat op een breder scherm.</p>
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
                    title={`${WEEKDAYS[day]} ${String(hour).padStart(2, '0')}:00: ${fmt(value)}`}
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
        <p className="mt-2 text-[12.5px] leading-5 text-vtk-muted">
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
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span aria-hidden className="text-[13px] text-vtk-muted">
        {label}
      </span>
      <SegButtons
        size="small"
        label={label}
        active={value}
        onChange={onChange}
        items={options.map((option) => ({ key: option.value, label: option.label }))}
      />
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
      <ul className="mt-3 grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {profiles.rows.map((row) => (
          <li key={row.key}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-vtk-ink">
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: row.color }} />
                <span className="min-w-0 break-words">{row.name}</span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-vtk-muted">{fmt(row.hours)}</span>
            </div>
            <div className="relative mt-2 h-14">
              <span aria-hidden className="absolute inset-x-0 bottom-0 border-t border-vtk-navy/20" />
              <div className="absolute inset-0 flex items-end gap-[2px]">
                {row.values.map((value, index) => (
                  <span
                    key={profiles.columns[index].key}
                    title={`${row.name}, ${profiles.columns[index].rangeLabel}: ${fmt(value)}`}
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
      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2">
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
                      title={`${segment.name}, ${column.rangeLabel}: ${fmt(segment.hours)}`}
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

      <p className="mt-2 text-[12.5px] leading-5 text-vtk-muted">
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
        <p className="mt-1 text-[12.5px] leading-5 text-vtk-muted">
          {clashing.map((names) => names.join(' en ')).join('; ')} hebben dezelfde kleur in de planning.{' '}
          <TextLink href="/beheer/chauffeurs">Geef er een andere bij Chauffeurs</TextLink>.
        </p>
      ) : null}

      {focus ? (
        <p className="mt-1 text-[12.5px] leading-5 text-vtk-muted">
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
  // Hoogstens een zestal data onder de as, ook met een heel werkingsjaar.
  const every = Math.max(1, Math.ceil(weeks.length / 6));

  return (
    <div>
      {/* Balken in HTML zoals de uurgrafiek erboven, geen svg: die schaalde haar
          letters mee en vulde haar kaart niet. */}
      <div role="img" aria-label={`${label} per week`} className="grid grid-cols-[2.25rem_1fr] gap-x-1 pt-2">
        <div className="relative h-32">
          {[0, 0.5, 1].map((fraction) => (
            <span
              key={fraction}
              className="absolute right-0 translate-y-1/2 text-[10px] tabular-nums text-vtk-muted"
              style={{ bottom: `${fraction * 100}%` }}
            >
              {format(max * fraction)}
            </span>
          ))}
        </div>
        <div className="relative h-32">
          {[0, 0.5, 1].map((fraction) => (
            <span
              key={fraction}
              className="absolute inset-x-0 border-t border-vtk-navy/10"
              style={{ bottom: `${fraction * 100}%` }}
            />
          ))}
          <div className="absolute inset-0 flex items-end gap-px sm:gap-1">
            {weeks.map((week) => {
              const value = week[field];
              return (
                <span
                  key={week.key}
                  title={`Week van ${week.label}: ${format(value)}`}
                  className="flex h-full min-w-0 flex-1 items-end justify-center"
                >
                  <span
                    className="block w-full max-w-7 rounded-t-[3px]"
                    style={{
                      height: `${(value / max) * 100}%`,
                      minHeight: value > 0 ? 2 : 0,
                      backgroundColor: color,
                    }}
                  />
                </span>
              );
            })}
          </div>
        </div>
        <span />
        <div className="mt-1 flex gap-px sm:gap-1">
          {weeks.map((week, index) => (
            <span
              key={week.key}
              className="flex min-w-0 flex-1 justify-center whitespace-nowrap text-[10px] tabular-nums text-vtk-muted"
            >
              {index % every === 0 ? <span>{week.label}</span> : null}
            </span>
          ))}
        </div>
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

  const header = (key: SortKey, label: string, numeric = false) => (
    <th
      scope="col"
      data-num={numeric ? '' : undefined}
      aria-sort={sort === key ? (descending ? 'descending' : 'ascending') : undefined}
    >
      <button
        type="button"
        onClick={() => toggle(key)}
        className={`inline-flex min-h-6 items-center gap-1 transition hover:text-vtk-ink ${sort === key ? 'text-vtk-ink' : ''}`}
      >
        {label}
        <SortIndicator active={sort === key} dir={descending ? 'desc' : 'asc'} />
      </button>
    </th>
  );

  return (
    <>
      <Toolbar>
        <SearchField
          label="Zoeken"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Naam, post of evenement"
        />
        <ToolbarGroup>
          {driverFilter || groupFilter ? (
            <ActionButton variant="light" size="small" icon="close" onClick={onClearFilters}>
              Selectie uit de grafiek loslaten
            </ActionButton>
          ) : null}
          <ActionButton variant="light" icon="download" onClick={exportCsv}>
            Exporteer naar CSV
          </ActionButton>
        </ToolbarGroup>
      </Toolbar>

      <p className="text-[13px] text-vtk-muted">
        {shown.length} van {rows.length} ritten
        {filterLabel ? <span>, {filterLabel}</span> : null}
      </p>

      <ul className="kit-panel md:hidden">
        {(allOnPhone ? shown : shown.slice(0, PHONE_ROWS)).map((row) => (
          <li key={row.id} className="grid gap-0.5 px-4 py-3">
            <p className="flex items-baseline justify-between gap-3">
              <span className="font-semibold text-vtk-ink">{row.purpose}</span>
              <span className="shrink-0 text-sm font-medium tabular-nums text-vtk-ink">{hours(row.hours)}</span>
            </p>
            <p className="text-[13.5px] tabular-nums text-vtk-body">
              {row.dateLabel}, {row.timeLabel}
            </p>
            <p className="text-[13px] text-vtk-muted">
              {row.vehicleName}, chauffeur {row.driverName || 'nog geen'}, voor {row.groupName}
              {row.status === 'COMPLETED' && !row.excluded
                ? ''
                : `, ${statusLabel(row, maxTripHours).charAt(0).toLowerCase()}${statusLabel(row, maxTripHours).slice(1)}`}
            </p>
          </li>
        ))}
        {shown.length === 0 ? (
          <li className="px-4 py-4 text-sm text-vtk-muted">Geen ritten die hierop passen.</li>
        ) : null}
      </ul>
      {!allOnPhone && shown.length > PHONE_ROWS ? (
        <div className="md:hidden">
          <ActionButton variant="light" onClick={() => setAllOnPhone(true)}>
            Toon alle {shown.length} ritten
          </ActionButton>
        </div>
      ) : null}

      <div className="kit-table-wrap hidden md:block">
        <table className="kit-table min-w-[52rem]">
          <thead>
            <tr>
              {header('date', 'Datum')}
              <th scope="col">Uren</th>
              {header('hours', 'Duur', true)}
              <th scope="col">Voertuig</th>
              {header('driver', 'Chauffeur')}
              {header('group', 'Voor')}
              <th scope="col">Waarvoor</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.id}>
                <td className="whitespace-nowrap tabular-nums">{row.dateLabel}</td>
                <td className="whitespace-nowrap tabular-nums">{row.timeLabel}</td>
                <td data-num className="whitespace-nowrap">
                  {hours(row.hours)}
                </td>
                <td>{row.vehicleName}</td>
                <td>
                  {row.driverName ? (
                    <span className="font-medium text-vtk-ink">{row.driverName}</span>
                  ) : (
                    <span className="text-vtk-muted">nog geen</span>
                  )}
                </td>
                <td>{row.groupName}</td>
                <td>{row.purpose}</td>
                <td className={row.excluded ? 'font-medium text-vtk-warn' : 'text-vtk-muted'}>
                  {statusLabel(row, maxTripHours)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 ? (
          <p className="px-[18px] py-4 text-sm text-vtk-muted">Geen ritten die hierop passen.</p>
        ) : null}
      </div>
    </>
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

  const facts: Fact[] = [
    {
      icon: 'van',
      label: 'Ritten',
      value: stats.totals.trips,
      note: joined([
        trendLabel(stats.totals.trips, stats.previous.trips),
        `${stats.totals.cancelled + stats.totals.rejected} geannuleerd of afgewezen`,
        stats.totals.tooLong > 0
          ? `${stats.totals.tooLong} langer dan ${stats.maxTripHours}\u00a0u, telt niet mee`
          : null,
      ]),
    },
    {
      icon: 'clock',
      label: 'Uren onderweg',
      value: hours(stats.totals.hours),
      note: joined([trendLabel(stats.totals.hours, stats.previous.hours), 'het geboekte venster']),
    },
    {
      icon: 'driver',
      label: 'Chauffeurs',
      value: stats.totals.drivers,
      note: joined([
        trendLabel(stats.totals.drivers, stats.previous.drivers),
        `${stats.totals.withoutDriver} ritten zonder chauffeur`,
      ]),
    },
    {
      icon: 'swap',
      label: 'Gemiddelde rit',
      value: hours(stats.totals.averageHours),
      note: joined([trendLabel(stats.totals.averageHours, stats.previous.averageHours)]),
    },
    {
      icon: 'people',
      label: 'Vroeg het meest vervoer',
      value: busiest?.name ?? 'Niemand',
      note: busiest ? `${trips(busiest.trips)}, ${hours(busiest.hours)}` : undefined,
    },
    {
      icon: 'event',
      label: 'Ritten per week',
      value: stats.weeks.length > 0 ? formatTenth(stats.totals.trips / stats.weeks.length) : '0',
      note: `over ${stats.weeks.length} ${stats.weeks.length === 1 ? 'week' : 'weken'} met ritten`,
    },
  ];

  return (
    <>
      <Section>
        <Facts items={facts} />
      </Section>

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
            <span className="text-[13px] text-vtk-muted">
              {measure === 'hours'
                ? 'Het geboekte venster van elke rit.'
                : 'Elke rit één keer, op het uur en de dag waarop ze vertrekt.'}
            </span>
          </div>

          <ChartCard
            title="Wie reed het meest"
            note={`${measure === 'hours' ? 'Uren' : 'Ritten'} per chauffeur, opgesplitst per voertuig. Klik iemand aan om enkel die uren en ritten te zien, hieronder en in de tabel onderaan.`}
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
          </ChartCard>

          <ChartCard title="Voor wie er gereden werd" note="Klik een post open om te zien wie er voor hen reed.">
            <GroupBars
              groups={groups}
              onPickGroup={(key) => {
                setGroupFilter(key);
                setDriverFilter(null);
                showTable();
              }}
            />
          </ChartCard>

          <ChartCard
            title={measure === 'hours' ? 'Wanneer de voertuigen weg zijn' : 'Wanneer de ritten vertrekken'}
            note={`${
              measure === 'hours'
                ? 'Bezette uren per weekdag en uur van de dag'
                : 'Vertrekkende ritten per weekdag en uur van de dag'
            }, over de hele periode opgeteld. Klik bij Wie reed het meest iemand aan om enkel die weekdagen en uren te zien.`}
          >
            <Heatmap
              heatmap={heatmapFor(measure === 'hours' ? stats.heatmap : stats.heatmapTrips, focusedDriver)}
              focusName={focusedDriver?.name}
              onClearFocus={() => setDriverFilter(null)}
            />
          </ChartCard>

          <ChartCard
            title="Wanneer er gereden wordt"
            note={`${measure === 'hours' ? 'Uren' : 'Ritten'} per uur van de dag of per weekdag. Gestapeld toont wie er samen reed; Per chauffeur zet elke chauffeur op dezelfde schaal, zodat je profielen kan vergelijken.`}
          >
            <HourOfDay
              drivers={drivers}
              focus={focusedDriver}
              hoursWithoutDriver={
                measure === 'hours' ? stats.totals.hoursWithoutDriver : stats.totals.tripsWithoutDriver
              }
              onClearFocus={() => setDriverFilter(null)}
            />
          </ChartCard>
        </FormatContext.Provider>
      </MeasureContext.Provider>

      <div className="grid gap-[18px] lg:grid-cols-2">
        <ChartCard title="Ritten per week">
          <WeekChart
            weeks={stats.weeks}
            field="trips"
            color={SERIES[0]}
            label="Ritten"
            format={(value) => String(Math.round(value))}
          />
        </ChartCard>
        <ChartCard title="Uren per week">
          <WeekChart
            weeks={stats.weeks}
            field="hours"
            color={SERIES[1]}
            label="Uren"
            format={(value) => String(Math.round(value))}
          />
        </ChartCard>
      </div>

      {/* De focus komt hier terecht vanuit "Deze ritten in de tabel onderaan". */}
      <div id="alle-ritten" tabIndex={-1} className="min-w-0 scroll-mt-20 outline-none">
        <Group labelledBy="alle-ritten-kop">
          <GroupTitle as="h3" id="alle-ritten-kop" title="Alle ritten" />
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
        </Group>
      </div>
    </>
  );
}
