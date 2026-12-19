/**
 * Rekenwerk achter het intekenraster van de beschikbaarheid (M14).
 *
 * Het raster is op een telefoon en op een computer hetzelfde: zeven dagkolommen
 * en vierentwintig uurvakjes, met een penseel erboven. Wat je ermee doet (een
 * veeg, een Shift-klik, een klik op een dag- of uurkop, de pijltjes), komt
 * hier neer op één vraag: welke vakjes krijgen welke soort, en welke dagen
 * moeten daarna opgeslagen worden. Puur en zonder React, zodat precies dat
 * getest kan worden zonder browser.
 *
 * Een vakje heet hier `{ day, hour }`: `day` is de kolom (0 is maandag) en
 * `hour` het vakje vanaf het begin van de intekendag (0 is 05:00, zie
 * `DAG_START_UUR`). Dat zijn dezelfde getallen die `setAvailabilityDayAction`
 * per dag krijgt.
 */

import type { AvailabilityKind, HourCell } from './availability-day';

export const HOURS_PER_DAY = 24;

/** Eén vakje in het raster. */
export type CellPos = { day: number; hour: number };

/**
 * Wat er aanstaat, per vakje. Een vakje dat er niet in staat, is leeg.
 * De sleutel komt uit `paintKey`.
 */
export type PaintMap = ReadonlyMap<string, AvailabilityKind>;

/** Wat een gebaar neerzet: een soort, of `null` om te wissen. */
export type Paint = AvailabilityKind | null;

export function paintKey(day: number, hour: number): string {
  return `${day}:${hour}`;
}

/**
 * Wat een gebaar doet dat op dit vakje begint.
 *
 * Droeg het vakje je penseel al, dan wist het gebaar; anders zet het je penseel.
 * Zonder die regel zou je bij het terugvegen over je eigen selectie afwisselend
 * aanduiden en wissen, en dan flikkert de week onder je vinger. Het is ook hoe
 * je iets weghaalt zonder eerst naar de wisknop te gaan. Met de wisknop als
 * penseel wist het altijd.
 */
export function strokePaint(current: AvailabilityKind | undefined, brush: Paint): Paint {
  return brush !== null && current === brush ? null : brush;
}

/**
 * Het blok tussen twee vakjes, hoeken inbegrepen: de dagen tussen beide en
 * daarin de uren tussen beide.
 *
 * Een blok en geen doorlopende tijd: Shift-klik van maandag 18:00 naar woensdag
 * 22:00 is "drie avonden van zes tot tien", niet "van maandagavond tot
 * woensdagavond zonder ophouden". Zo vult iedereen zo'n raster (een rekenblad,
 * een Let's Meet), en wie wel twee dagen aan een stuk wil, klikt de dagkop.
 */
export function rectangle(a: CellPos, b: CellPos): CellPos[] {
  const out: CellPos[] = [];
  const [fromDay, toDay] = a.day <= b.day ? [a.day, b.day] : [b.day, a.day];
  const [fromHour, toHour] = a.hour <= b.hour ? [a.hour, b.hour] : [b.hour, a.hour];
  for (let day = fromDay; day <= toDay; day += 1) {
    for (let hour = fromHour; hour <= toHour; hour += 1) out.push({ day, hour });
  }
  return out;
}

/**
 * De vakjes op een rechte lijn tussen twee vakjes, beide uiteinden inbegrepen.
 *
 * Een snelle muis springt tussen twee `pointermove`-gebeurtenissen over drie
 * vakjes heen, en een vinger evengoed. Zonder deze lijn bleven die vakjes leeg
 * en zag je veeg eruit als een stippellijn.
 */
export function lineCells(a: CellPos, b: CellPos): CellPos[] {
  const steps = Math.max(Math.abs(b.day - a.day), Math.abs(b.hour - a.hour));
  if (steps === 0) return [{ day: a.day, hour: a.hour }];
  const out: CellPos[] = [];
  const seen = new Set<string>();
  for (let step = 0; step <= steps; step += 1) {
    const day = Math.round(a.day + ((b.day - a.day) * step) / steps);
    const hour = Math.round(a.hour + ((b.hour - a.hour) * step) / steps);
    const key = paintKey(day, hour);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ day, hour });
  }
  return out;
}

/**
 * Een soort op een reeks vakjes zetten, of ze wissen.
 *
 * Geeft de nieuwe stand terug en de dagen die echt veranderden: enkel die
 * hoeven opgeslagen te worden. Een veeg over vakjes die al zo stonden, stuurt
 * dus niets naar de server.
 */
export function applyPaint(
  cells: PaintMap,
  targets: readonly CellPos[],
  paint: Paint
): { next: Map<string, AvailabilityKind>; changedDays: Set<number> } {
  const next = new Map(cells);
  const changedDays = new Set<number>();
  for (const { day, hour } of targets) {
    const key = paintKey(day, hour);
    if ((next.get(key) ?? null) === paint) continue;
    if (paint) next.set(key, paint);
    else next.delete(key);
    changedDays.add(day);
  }
  return { next, changedDays };
}

/** De vierentwintig vakjes van één dagkolom. */
export function dayColumn(day: number): CellPos[] {
  return Array.from({ length: HOURS_PER_DAY }, (_, hour) => ({ day, hour }));
}

/** Hetzelfde uur op elke dag van de week. */
export function hourRow(hour: number, dayCount: number): CellPos[] {
  return Array.from({ length: dayCount }, (_, day) => ({ day, hour }));
}

/**
 * Wat een klik op een dag- of uurkop doet: de hele kolom of rij krijgt je
 * penseel, tenzij ze dat al helemaal had; dan wist de klik ze. Dezelfde regel
 * als bij een veeg (`strokePaint`), op de hele kolom of rij tegelijk.
 */
export function wholePaint(cells: PaintMap, targets: readonly CellPos[], brush: Paint): Paint {
  if (brush === null) return null;
  const full = targets.every(({ day, hour }) => cells.get(paintKey(day, hour)) === brush);
  return full ? null : brush;
}

/** De aangeduide uren van één dag, zoals `setAvailabilityDayAction` ze wil. */
export function hoursOfDay(cells: PaintMap, day: number): HourCell[] {
  const out: HourCell[] = [];
  for (let hour = 0; hour < HOURS_PER_DAY; hour += 1) {
    const kind = cells.get(paintKey(day, hour));
    if (kind) out.push({ hour, kind });
  }
  return out;
}

/**
 * Eén dag van een andere stand overnemen. Voor een opslag die mislukte: die dag
 * gaat terug naar hoe ze stond voor het gebaar, en de andere dagen blijven.
 */
export function restoreDay(cells: PaintMap, from: PaintMap, day: number): Map<string, AvailabilityKind> {
  const next = new Map(cells);
  for (let hour = 0; hour < HOURS_PER_DAY; hour += 1) {
    const key = paintKey(day, hour);
    const kind = from.get(key);
    if (kind) next.set(key, kind);
    else next.delete(key);
  }
  return next;
}

/**
 * Een plek waar de focus kan staan: een vakje, of een kop.
 *
 * `day === -1` is de urenkolom links (een uurkop), `hour === -1` de rij met de
 * dagkoppen bovenaan. De hoek linksboven (`-1, -1`) is leeg en geen plek.
 */
export type GridPos = { day: number; hour: number };

/**
 * Waar de focus heen gaat na een toets, of `null` als de toets hier niets doet.
 *
 * Het raster is één tabstop (WCAG 2.1.1): je tabt erin, en daarna lopen de
 * pijltjes over de vakjes én de koppen, zoals in een rekenblad. Boven het eerste
 * uur ligt de dagkop, links van maandag de uurkop. Home en End gaan naar de
 * eerste en laatste dag van de rij, Page Up en Page Down naar het eerste en
 * laatste uur van de kolom.
 */
export function moveFocus(pos: GridPos, key: string, dayCount: number): GridPos | null {
  const lastDay = dayCount - 1;
  const lastHour = HOURS_PER_DAY - 1;
  let { day, hour } = pos;
  switch (key) {
    case 'ArrowUp':
      hour = Math.max(day === -1 ? 0 : -1, hour - 1);
      break;
    case 'ArrowDown':
      hour = Math.min(lastHour, hour + 1);
      break;
    case 'ArrowLeft':
      day = Math.max(hour === -1 ? 0 : -1, day - 1);
      break;
    case 'ArrowRight':
      day = Math.min(lastDay, day + 1);
      break;
    case 'Home':
      day = hour === -1 ? 0 : day === -1 ? -1 : 0;
      break;
    case 'End':
      day = lastDay;
      break;
    case 'PageUp':
      hour = day === -1 ? 0 : hour === -1 ? -1 : 0;
      break;
    case 'PageDown':
      hour = lastHour;
      break;
    default:
      return null;
  }
  return { day, hour };
}

/** Is dit een vakje, en geen kop? */
export function isCell(pos: GridPos): boolean {
  return pos.day >= 0 && pos.hour >= 0;
}
