'use client';

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import Link from '@vtk/ui/link';
import { setAvailabilityDayAction } from '@/app/actions/uitleen';
import { LogisticsIcon } from '@/components/logistics-icon';
import { useToast } from '@vtk/ui/toast';
import {
  AVAILABILITY_KINDS,
  availabilityDayBounds,
  cellsForDay,
  clockHourOfCell,
  DAG_START_UUR,
  rangeToHours,
  type AvailabilityKind,
} from '@/lib/availability-day';
import {
  applyPaint,
  dayColumn,
  hourRow,
  hoursOfDay,
  isCell,
  lineCells,
  moveFocus,
  paintKey,
  rectangle,
  restoreDay,
  strokePaint,
  wholePaint,
  type CellPos,
  type GridPos,
  type Paint,
  type PaintMap,
} from '@/lib/availability-paint';
import { availabilityFillClass } from '@/lib/availability-kinds';
import { AvailabilityNote } from './availability-note';
import { CopyPreviousWeek } from './copy-previous-week';
import { TripsWanted } from './trips-wanted';
import type { AvailabilitySnapshot } from './availability-undo';
import type { AvailabilityWindow } from './availability-editor';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';
import { useAvailabilityCopy } from './copy';

/**
 * Beschikbaarheid intekenen, op een telefoon én op een computer (V1, M14).
 *
 * **Eén raster voor beide.** Op een computer stond hier eerst het tijdrooster
 * van de transportplanning, met vensters als balken die je met de muis trok en
 * versleepte, een menuutje per balk, twee tijdvelden en een lijst van vensters.
 * Drie manieren om hetzelfde te doen, op een rooster dat voor ritten gemaakt is.
 * Logistiek vond het raster van de telefoon het fijnste; dat is nu het enige.
 *
 * De week is een raster van vakjes van een uur: zeven kolommen en vierentwintig
 * rijen. Je kiest een penseel (beschikbaar, liever niet, in noodgeval, wissen)
 * en veegt; alles waar je over gaat krijgt dat penseel. Begon je op een vakje
 * dat je penseel al droeg, dan wist de veeg. Dat is het gebaar van een Let's
 * Meet, en het is wat iedereen hier probeert.
 *
 * Wat daarbij vastligt:
 *
 * - **Muis en vinger zijn hetzelfde gebaar.** Pointer events, met het vakje
 *   onder de cursor via `elementFromPoint`: bij een veeg op een touchscreen
 *   blijven alle `pointermove`-gebeurtenissen bij het vakje waar je begon, dus
 *   `event.target` zegt niets. Een snelle veeg slaat vakjes over; `lineCells`
 *   vult die op.
 * - **Extra op een computer.** Shift-klik vult het blok van het vorige
 *   aangeklikte vakje tot hier (`rectangle`), met wat dat vorige vakje kreeg.
 *   Een klik op een dagkop of een uurkop vult de hele kolom of rij, of wist ze
 *   als ze al helemaal je penseel droeg.
 * - **Het toetsenbord kan alles** (WCAG 2.1.1 en 2.5.7). Het raster is één
 *   tabstop; de pijltjes lopen over de vakjes en de koppen, Spatie of Enter zet
 *   het penseel, Shift+pijl breidt het blok uit, zoals in een rekenblad.
 * - **Per uur en niet per kwartier.** Met een vinger mik je geen kwartier, en
 *   het tijdrooster dat het wel kon, is weg. Een venster dat niet op een uur
 *   valt, toont het raster als de uren die het raakt, en het blijft ongewijzigd
 *   tot iemand die dag opnieuw inkleurt. Zie `docs/design-decisions.md`.
 * - **`touch-action: none` op het raster.** Anders scrolt de pagina mee met je
 *   veeg en wordt er niets aangeduid.
 * - **Een dag loopt van 05:00 tot 05:00** (F4.2). De kolom van zaterdag eindigt
 *   op de uren 00 tot 04 van zondagochtend, met een streepje op de
 *   middernachtgrens.
 * - **Op een telefoon een eigen volledig scherm, op een computer in de pagina.**
 *   Op een telefoon nemen de sitekop en de paginakop samen ruim driehonderd
 *   pixels, en dan blijft er voor vierentwintig rijen te weinig over. Op een
 *   computer staat het raster onder de gewone paginakop en vult het de rest van
 *   het venster, zonder dat het zelf scrolt. Welke van de twee is CSS
 *   (`planner.css`), niet `matchMedia`: dan rendert de server meteen het juiste
 *   en springt er niets na het laden.
 * - **Opslaan gebeurt per dag, bij het loslaten.** Niet per vakje: dan stuur je
 *   twintig verzoeken voor één veeg. En niet met een aparte opslaanknop: dan
 *   staat er op het scherm iets anders dan in de databank. Mislukt een opslag,
 *   dan komt die dag terug zoals ze stond, met een rode melding.
 */

const HOUR_MS = 60 * 60 * 1000;

/** De vakjes van één dag: vierentwintig, vanaf `DAG_START_UUR`. */
const CELLS = Array.from({ length: 24 }, (_, index) => index);

const ROW_GAP_PX = 2;

const WEEKDAY_FORMATTERS = {
  nl: new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', weekday: 'short' }),
  en: new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', weekday: 'short' }),
};
const LONG_DAY_FORMATTERS = {
  nl: new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'Europe/Brussels',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }),
  en: new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Brussels',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }),
};
const dayNumberFormatter = new Intl.DateTimeFormat('nl-BE', {
  timeZone: 'Europe/Brussels',
  day: 'numeric',
});
const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Brussels',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Een tijdvak als ISO-strings, zoals de server het doorgeeft. */
export type TimeSpan = { startAt: string; endAt: string };

/** De vakjes die uit vensters volgen, per dagkolom. */
function cellsFromWindows(
  windows: ReadonlyArray<{ startAt: string; endAt: string; kind: AvailabilityKind }>,
  days: readonly Date[]
): Map<string, AvailabilityKind> {
  const map = new Map<string, AvailabilityKind>();
  const parsed = windows.map((window) => ({
    startAt: new Date(window.startAt),
    endAt: new Date(window.endAt),
    kind: window.kind,
  }));
  days.forEach((day, index) => {
    const { dayStart, dayEnd } = availabilityDayBounds(day);
    for (const [hour, kind] of cellsForDay(parsed, dayStart, dayEnd)) {
      map.set(paintKey(index, hour), kind);
    }
  });
  return map;
}

/** Waar een toets of klik op het raster op viel: `data-x` en `data-y`. */
function posOf(node: EventTarget | null): GridPos | null {
  if (!(node instanceof Element)) return null;
  const element = node.closest<HTMLElement>('[data-x][data-y]');
  if (!element) return null;
  return { day: Number(element.dataset.x), hour: Number(element.dataset.y) };
}

export function AvailabilityPaint({
  days,
  windows,
  trips,
  weekLabel,
  weekRange,
  weekValue,
  note,
  previousHref,
  nextHref,
  backHref,
  previousWeekCount,
  tripsWanted,
}: {
  /** De week, als ISO-strings van UTC-middernacht. */
  days: string[];
  windows: AvailabilityWindow[];
  /** De ritten die je deze week al rijdt: een stip in de vakjes die ze raken. */
  trips: TimeSpan[];
  /** Hoeveel vensters er vorige week stonden, voor "Neem vorige week over". */
  previousWeekCount: number;
  /** "Week 36": wat er in de balk bovenaan staat. */
  weekLabel: string;
  /** "14 - 20 december 2026", naast de week op een breed scherm. */
  weekRange: string;
  /** De maandag als `YYYY-MM-DD`, voor de weeknota. */
  weekValue: string;
  /** De algemene nota van deze week (F4.5), of een lege string. */
  note: string;
  previousHref: string;
  nextHref: string;
  backHref: string;
  /** Hoeveel ritten je wil (M17, M20); zie `TripsWanted`. */
  tripsWanted?: { perWeek: number | null; thisWeek: number | null; done: number };
}) {
  const t = useAvailabilityCopy();
  const weekdayFormatter = WEEKDAY_FORMATTERS[t.locale];
  const longDayFormatter = LONG_DAY_FORMATTERS[t.locale];
  const showToast = useToast();
  const [, startTransition] = useTransition();
  const helpId = useId();
  /**
   * Wat een gebaar neerzet. `null` wist.
   *
   * Standaard "beschikbaar": dat is het antwoord dat het vaakst gegeven wordt,
   * en wie enkel dat doet, hoeft van dit penseel niets te weten.
   */
  const [brush, setBrush] = useState<Paint>('JA');
  const brushRef = useRef(brush);
  brushRef.current = brush;

  const parsedDays = useMemo(() => days.map((day) => new Date(day)), [days]);
  const dayCount = parsedDays.length;

  /**
   * Het begin van elke dagkolom: 05:00 en niet middernacht (`DAG_START_UUR`).
   * Ook het moment waaruit een vakje zijn echte datum en uur krijgt, en dat is
   * voor de vakjes na middernacht de dag erna.
   */
  const dayStarts = useMemo(
    () => parsedDays.map((day) => availabilityDayBounds(day).dayStart),
    [parsedDays]
  );

  /** De vakjes zoals ze uit de opgeslagen vensters volgen, met hun soort. */
  const saved = useMemo(() => cellsFromWindows(windows, parsedDays), [parsedDays, windows]);

  /** Welke vakjes een rit van jou raken. */
  const tripCells = useMemo(() => {
    const set = new Set<string>();
    const parsed = trips.map((trip) => ({ startAt: new Date(trip.startAt), endAt: new Date(trip.endAt) }));
    parsedDays.forEach((day, index) => {
      const { dayStart, dayEnd } = availabilityDayBounds(day);
      for (const trip of parsed) {
        for (const hour of rangeToHours(trip, dayStart, dayEnd)) set.add(paintKey(index, hour));
      }
    });
    return set;
  }, [parsedDays, trips]);

  /**
   * Wat er nú aanstaat, inclusief wat nog aan het opslaan is.
   *
   * Eigen state en geen `useOptimistic`: je veegt hier over tien vakjes na
   * elkaar, en die mogen niet één voor één terugspringen terwijl de server nog
   * bezig is. De ref is de waarheid voor de gebaren (die luisteraars hangen er
   * één keer aan), de state is er voor het tekenen.
   */
  const [cells, setCells] = useState<Map<string, AvailabilityKind>>(saved);
  const cellsRef = useRef<PaintMap>(cells);
  const commit = useCallback((next: Map<string, AvailabilityKind>) => {
    cellsRef.current = next;
    setCells(next);
  }, []);

  /** De veeg die bezig is: wat ze neerzet, en het laatste vakje waar ze was. */
  const stroke = useRef<{ paint: Paint; last: CellPos } | null>(null);
  /**
   * Waar Shift-klik en Shift+pijl van vertrekken: het vakje dat je het laatst
   * aanklikte of met Spatie zette, en wat het toen kreeg.
   */
  const anchor = useRef<{ pos: CellPos; paint: Paint } | null>(null);
  /**
   * Wat er nog opgeslagen moet worden: de dagen die veranderden, en hoe het
   * raster eruitzag voor het gebaar begon (om terug te zetten bij een fout).
   */
  const batch = useRef<{ before: PaintMap; days: Set<number> } | null>(null);

  // Nieuwe gegevens van de server overnemen, maar niet midden in een gebaar:
  // dan verdwijnt wat je net aan het vegen bent onder je vinger.
  const savedKey = useMemo(
    () => [...saved].map(([key, kind]) => `${key}=${kind}`).sort().join('|'),
    [saved]
  );
  const lastSavedKey = useRef(savedKey);
  useEffect(() => {
    if (lastSavedKey.current === savedKey) return;
    if (stroke.current || batch.current) return;
    lastSavedKey.current = savedKey;
    commit(new Map(saved));
  }, [commit, saved, savedKey]);

  const save = useCallback(
    (day: number, before: PaintMap) => {
      const hours = hoursOfDay(cellsRef.current, day);
      const date = dayKeyFormatter.format(parsedDays[day]);
      startTransition(async () => {
        const result = await unsentGuard.run(() => setAvailabilityDayAction({ day: date, hours }));
        if (result !== UNSENT && result.ok) return;
        // De dag terug zoals ze stond; de andere dagen blijven. Het vangnet
        // toont zelf een melding wanneer de opslag de server nooit bereikte.
        commit(restoreDay(cellsRef.current, before, day));
        if (result !== UNSENT) showToast({ message: result.error, variant: 'error', duration: 0 });
      });
    },
    [commit, parsedDays, showToast]
  );

  /** Vakjes een soort geven (of wissen) en hun dagen klaarzetten om op te slaan. */
  const paint = useCallback(
    (targets: readonly CellPos[], value: Paint) => {
      const { next, changedDays } = applyPaint(cellsRef.current, targets, value);
      if (changedDays.size === 0) return;
      if (!batch.current) batch.current = { before: cellsRef.current, days: new Set() };
      for (const day of changedDays) batch.current.days.add(day);
      commit(next);
    },
    [commit]
  );

  /** Per veranderde dag één keer opslaan, met de vakjes van ná het gebaar. */
  const flush = useCallback(() => {
    const current = batch.current;
    batch.current = null;
    if (!current) return;
    for (const day of current.days) save(day, current.before);
  }, [save]);

  const grid = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLElement>(null);

  /** Waar de focus in het raster staat: de enige knop met `tabIndex={0}`. */
  const [focusPos, setFocusPos] = useState<GridPos>({ day: 0, hour: 0 });
  const focusAt = useCallback((pos: GridPos) => {
    setFocusPos(pos);
    grid.current
      ?.querySelector<HTMLElement>(`[data-x="${pos.day}"][data-y="${pos.hour}"]`)
      ?.focus();
  }, []);

  /** Het vakje onder een punt op het scherm, of `null` (een kop, of ernaast). */
  function cellAt(x: number, y: number): CellPos | null {
    const node = document.elementFromPoint(x, y);
    if (!node || !grid.current?.contains(node)) return null;
    const pos = posOf(node);
    return pos && isCell(pos) ? pos : null;
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const pos = cellAt(event.clientX, event.clientY);
    // Een kop is een gewone knop; die doet haar werk bij de klik.
    if (!pos) return;
    // Geen tekstselectie en geen muisgebeurtenissen erna; de focus zetten we
    // dan zelf, anders blijft ze op het vorige vakje staan.
    event.preventDefault();
    focusAt(pos);
    if (event.shiftKey && anchor.current) {
      paint(rectangle(anchor.current.pos, pos), anchor.current.paint);
      flush();
      return;
    }
    const value = strokePaint(cellsRef.current.get(paintKey(pos.day, pos.hour)), brushRef.current);
    anchor.current = { pos, paint: value };
    stroke.current = { paint: value, last: pos };
    paint([pos], value);
  }

  useEffect(() => {
    function onMove(event: PointerEvent) {
      const current = stroke.current;
      if (!current) return;
      event.preventDefault();
      const pos = cellAt(event.clientX, event.clientY);
      if (!pos || (pos.day === current.last.day && pos.hour === current.last.hour)) return;
      paint(lineCells(current.last, pos), current.paint);
      current.last = pos;
    }

    function onUp() {
      if (!stroke.current) return;
      stroke.current = null;
      flush();
    }

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    // `cellAt` leest enkel refs en het document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flush, paint]);

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const pos = posOf(event.target);
    if (!pos) return;
    const next = moveFocus(pos, event.key, dayCount);
    if (next) {
      event.preventDefault();
      const arrow = event.key.startsWith('Arrow');
      if (event.shiftKey && arrow && isCell(pos) && isCell(next)) {
        // Shift+pijl: het blok van het anker tot hier, zoals in een rekenblad.
        // Zonder anker begint het hier, met wat Spatie hier zou doen.
        if (!anchor.current) {
          anchor.current = {
            pos,
            paint: strokePaint(cellsRef.current.get(paintKey(pos.day, pos.hour)), brushRef.current),
          };
        }
        paint(rectangle(anchor.current.pos, next), anchor.current.paint);
      } else if (!event.shiftKey) {
        anchor.current = null;
      }
      focusAt(next);
      return;
    }
    if ((event.key === ' ' || event.key === 'Enter') && isCell(pos)) {
      event.preventDefault();
      if (event.repeat) return;
      if (event.shiftKey && anchor.current) {
        paint(rectangle(anchor.current.pos, pos), anchor.current.paint);
      } else {
        const value = strokePaint(cellsRef.current.get(paintKey(pos.day, pos.hour)), brushRef.current);
        anchor.current = { pos, paint: value };
        paint([pos], value);
      }
      flush();
    }
  }

  function onKeyUp(event: ReactKeyboardEvent<HTMLDivElement>) {
    // Een reeks Shift+pijlen is één gebaar: opslaan bij het loslaten van Shift.
    if (event.key === 'Shift') flush();
  }

  function fill(targets: readonly CellPos[]) {
    anchor.current = null;
    paint(targets, wholePaint(cellsRef.current, targets, brushRef.current));
    flush();
  }

  /** "Ongedaan maken" na "Neem vorige week over": de week meteen terugzetten. */
  const restore = useCallback(
    (snapshot: AvailabilitySnapshot) => commit(cellsFromWindows(snapshot.windows, parsedDays)),
    [commit, parsedDays]
  );

  /**
   * Op een computer vult het raster de rest van het venster onder de paginakop,
   * en de pagina scrolt niet om het te zien. Hoe hoog die kop is, hangt af van
   * de breedte (de titel kan wrappen), dus meten we waar het raster begint.
   * Gedeeld door de verhouding tussen zichtbare en lay-outpixels, voor het geval
   * er ooit een `zoom` op de root komt zoals op vtk.be.
   */
  useLayoutEffect(() => {
    const node = shell.current;
    if (!node) return;
    function measure() {
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const scale = node.offsetHeight > 0 ? rect.height / node.offsetHeight : 1;
      const top = (rect.top + window.scrollY) / (scale || 1);
      node.style.setProperty('--paint-top', `${Math.round(top)}px`);
    }
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Welke kolom "vandaag" is, volgt de verschoven dagrand: om 02:00 sta je nog
  // in de kolom van gisteren, want daar staat het vakje dat je dan aanduidt.
  const todayKey = dayKeyFormatter.format(new Date(Date.now() - DAG_START_UUR * HOUR_MS));
  /** Hoeveel uur je van elke soort aanduidde; nul soorten laten we weg. */
  const totals = AVAILABILITY_KINDS.map((kind) => ({
    kind,
    count: [...cells.values()].filter((value) => value === kind).length,
  })).filter((entry) => entry.count > 0);
  const brushName = brush ? t.kindLabel(brush).toLowerCase() : null;
  const columns = `var(--paint-hours-col, 2.25rem) repeat(${dayCount}, minmax(0, 1fr))`;
  const tab = (day: number, hour: number) => (focusPos.day === day && focusPos.hour === hour ? 0 : -1);

  return (
    <section ref={shell} className="paint-screen">
      <header className="paint-bar">
        <Link href={backHref} className="paint-icon-button paint-phone-only" aria-label={t.back}>
          <LogisticsIcon name="close" className="h-4 w-4" />
        </Link>
        <div className="paint-week">
          <p className="truncate text-sm font-semibold text-vtk-ink">
            {weekLabel}
            <span className="paint-wide-only ml-2 font-normal text-vtk-muted">{weekRange}</span>
          </p>
          {/* Kort genoeg om niet af te kappen in de smalle middenkolom; wát je
              neerzet staat in de penseelrij eronder. */}
          <p className="paint-phone-only truncate text-[11px] text-vtk-muted">{t.swipe}</p>
        </div>
        <Link href={previousHref} className="paint-icon-button paint-step paint-step-previous" aria-label={t.previousWeek}>
          <LogisticsIcon name="chevron" className="h-4 w-4 rotate-90" />
          <span aria-hidden className="paint-wide-only">{t.previous}</span>
        </Link>
        <Link href={nextHref} className="paint-icon-button paint-step paint-step-next" aria-label={t.nextWeek}>
          <span aria-hidden className="paint-wide-only">{t.next}</span>
          <LogisticsIcon name="chevron" className="h-4 w-4 -rotate-90" />
        </Link>
        {/* Op een computer staat de knop er altijd; op een telefoon enkel in
            een lege week, in de voetregel. */}
        <CopyPreviousWeek
          week={weekValue}
          previousCount={previousWeekCount}
          windows={windows}
          onRestore={restore}
          className="paint-copy paint-wide-only"
        />
      </header>

      <div className="paint-tools">
        {/* Kiezen wát je neerzet. De volgorde is die van het antwoord: eerst het
            gulste, dan het karigste, en wissen apart achteraan. */}
        <div className="paint-brush" role="group" aria-label={t.brushGroup}>
          {AVAILABILITY_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={brush === kind}
              title={t.kindHint(kind)}
              onClick={() => setBrush(kind)}
              className="paint-brush-option"
            >
              <span aria-hidden className={`paint-brush-swatch ${availabilityFillClass(kind)}`} />
              <span className="paint-phone-only">{t.kindShort(kind)}</span>
              <span className="paint-wide-only">{t.kindLabel(kind)}</span>
            </button>
          ))}
          <button
            type="button"
            aria-pressed={brush === null}
            onClick={() => setBrush(null)}
            className="paint-brush-option"
          >
            <span aria-hidden className="paint-brush-swatch paint-brush-swatch-off" />
            {t.erase}
          </button>
        </div>

        {/* Eén regel voor wat over de hele week gaat (F4.5), en hoeveel ritten
            je wil (M17): allebei over de week en niet over een uur. */}
        <div className="paint-note-row">
          <AvailabilityNote week={weekValue} initial={note} />
          {tripsWanted ? <TripsWanted week={weekValue} weekLabel={weekLabel} {...tripsWanted} /> : null}
        </div>
      </div>

      <div className="paint-body">
        {/* Een ARIA-grid: één tabstop, en een schermlezer noemt bij elk vakje
            de dag en het uur uit de koppen. `touch-action: none`, anders scrolt
            de pagina mee met je veeg. De rijen delen wat er overblijft, en de
            doos snijdt af: liever een rij van achttien pixels dan een scherm
            dat lekt. */}
        <div
          ref={grid}
          role="grid"
          aria-label={t.gridLabel}
          aria-describedby={helpId}
          className="paint-grid grid min-h-0 flex-1 touch-none select-none overflow-hidden"
          style={{
            gap: ROW_GAP_PX,
            gridTemplateRows: `auto repeat(${CELLS.length}, minmax(0, 1fr))`,
          }}
          onPointerDown={onPointerDown}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onFocus={(event) => {
            const pos = posOf(event.target);
            if (pos) setFocusPos(pos);
          }}
          onBlur={(event) => {
            if (!grid.current?.contains(event.relatedTarget as Node | null)) flush();
          }}
        >
          <div role="row" className="grid" style={{ gap: ROW_GAP_PX, gridTemplateColumns: columns }}>
            {/* Een eigen cel en niet zelf `sr-only`: dat is `position:
                absolute`, en dan schuift elke dagkop een kolom naar links. */}
            <div role="columnheader">
              <span className="sr-only">{t.hourColumn}</span>
            </div>
            {parsedDays.map((day, dayIndex) => {
              const isToday = dayKeyFormatter.format(day) === todayKey;
              const name = longDayFormatter.format(day);
              const label = brushName ? t.fillDay(name, brushName) : t.eraseDay(name);
              return (
                <div role="columnheader" key={day.toISOString()} className="min-w-0">
                  <button
                    type="button"
                    data-x={dayIndex}
                    data-y={-1}
                    tabIndex={tab(dayIndex, -1)}
                    aria-label={label}
                    title={label}
                    onClick={() => fill(dayColumn(dayIndex))}
                    className={`paint-head w-full truncate text-center capitalize ${
                      isToday ? 'text-vtk-navy' : 'text-vtk-muted'
                    }`}
                    aria-current={isToday ? 'date' : undefined}
                  >
                    {weekdayFormatter.format(day)}{' '}
                    <span className="font-normal tabular-nums">{dayNumberFormatter.format(day)}</span>
                  </button>
                </div>
              );
            })}
          </div>

          {CELLS.map((cell) => {
            const clock = clockHourOfCell(cell);
            const hourText = `${String(clock).padStart(2, '0')}:00`;
            const rowLabel = brushName ? t.fillHour(hourText, brushName) : t.eraseHour(hourText);
            return (
              <div
                role="row"
                key={cell}
                // Eén streepje op de middernachtgrens. Zonder dat springt de
                // urenkolom van 23 naar 00 zonder te zeggen dat je daar een dag
                // verder bent.
                className={`grid min-h-0 items-stretch ${
                  clock === 0 ? 'border-t border-dashed border-vtk-navy/30 pt-[2px]' : ''
                }`}
                style={{ gap: ROW_GAP_PX, gridTemplateColumns: columns }}
              >
                <div role="rowheader" className="flex min-h-0">
                  <button
                    type="button"
                    data-x={-1}
                    data-y={cell}
                    tabIndex={tab(-1, cell)}
                    aria-label={rowLabel}
                    title={rowLabel}
                    onClick={() => fill(hourRow(cell, dayCount))}
                    className="paint-hour w-full text-right tabular-nums"
                  >
                    {String(clock).padStart(2, '0')}
                  </button>
                </div>
                {parsedDays.map((day, dayIndex) => {
                  const key = paintKey(dayIndex, cell);
                  const kind = cells.get(key);
                  const trip = tripCells.has(key);
                  // Het echte moment van dit vakje, en dus de echte datum: een
                  // vakje na middernacht ligt op de dag ná de kolomkop.
                  const moment = new Date(dayStarts[dayIndex].getTime() + cell * HOUR_MS);
                  return (
                    <div role="gridcell" key={day.toISOString()} className="flex min-h-0">
                      <button
                        type="button"
                        data-x={dayIndex}
                        data-y={cell}
                        tabIndex={tab(dayIndex, cell)}
                        aria-pressed={Boolean(kind)}
                        className={`paint-cell relative h-full w-full rounded-[6px] border transition-colors ${
                          kind
                            ? `border-vtk-navy/25 bg-vtk-yellow ${availabilityFillClass(kind)}`
                            : 'border-vtk-navy/10 bg-vtk-paper/70'
                        }`}
                      >
                        {trip ? <span aria-hidden className="paint-trip-mark" /> : null}
                        <span className="sr-only">
                          {weekdayFormatter.format(moment)} {dayNumberFormatter.format(moment)} {t.at}{' '}
                          {hourText}
                          {kind ? `, ${t.kindLabel(kind).toLowerCase()}` : ''}
                          {trip ? `, ${t.tripThen}` : ''}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <div className="paint-foot">
        <div className="min-w-0">
          {/* Waarom er onder zaterdag uren van zondagochtend staan. */}
          <p className="text-xs text-vtk-muted">{t.nightNote}</p>
          <p id={helpId} className="paint-wide-only text-xs text-vtk-muted">
            {t.gridHelp}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
          {tripCells.size > 0 ? (
            <span className="inline-flex items-center gap-1 text-xs text-vtk-muted">
              <span aria-hidden className="paint-trip-mark paint-trip-mark-legend" />
              {t.tripLegend}
            </span>
          ) : null}
          {/* Een lege week is het moment om vorige week over te nemen; op een
              telefoon heeft deze voetregel daarna geen plaats voor twee dingen. */}
          {totals.length === 0 && previousWeekCount > 0 ? (
            <CopyPreviousWeek
              week={weekValue}
              previousCount={previousWeekCount}
              windows={windows}
              onRestore={restore}
              className="paint-phone-only text-xs font-semibold text-vtk-navy underline underline-offset-2 disabled:opacity-60"
            />
          ) : null}
          {totals.length === 0 ? (
            <p className={`text-xs text-vtk-muted ${previousWeekCount > 0 ? 'paint-wide-only' : ''}`}>
              {t.nothingMarked}
            </p>
          ) : (
            <p className="flex items-center gap-2.5 text-xs tabular-nums text-vtk-muted">
              {totals.map((entry) => (
                <span key={entry.kind} className="inline-flex items-center gap-1">
                  <span
                    aria-hidden
                    className={`h-3 w-3 rounded-[3px] border border-vtk-navy/25 bg-vtk-yellow ${availabilityFillClass(entry.kind)}`}
                  />
                  {t.hours(entry.count)}
                  <span className="sr-only"> {t.kindLabel(entry.kind).toLowerCase()}</span>
                  <span aria-hidden className="paint-wide-only">{t.kindLabel(entry.kind).toLowerCase()}</span>
                </span>
              ))}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
