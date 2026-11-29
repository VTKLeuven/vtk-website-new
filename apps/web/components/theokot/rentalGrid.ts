import { shiftYMD, ymdKey } from "@/lib/brussels";
import { isMultiDaySpan } from "@/lib/theokotVerhuur";

/**
 * De rekenkunde achter de verhuurkalenders, zonder React.
 *
 * Twee kalenders tekenen dezelfde verhuren: die van het beheer
 * (`/admin/theokot/verhuur`, maand, week en dag) en de publieke
 * beschikbaarheidskalender op `/theokot/verhuur` (maand). Alles wat ze delen
 * staat hier, want een tweede kopie van "een einduur voor het startuur is de
 * volgende ochtend" loopt uiteen en dan staat dezelfde avond publiek op een
 * andere dag dan in het beheer.
 *
 * Er wordt bewust op jaar/maand/dag gerekend en niet op instants: de verhuren
 * komen als `day` plus minuten sinds middernacht binnen, al omgezet naar
 * Brussel-wandklok op de server (zie `rentalGridSlot` in `lib/theokotVerhuur.ts`),
 * zodat een laptop die per ongeluk op UTC staat niets anders toont dan de rest.
 */

/** Het minimum dat een blokje nodig heeft om in een raster te belanden. */
export type GridItem = {
  id: string;
  /** "YYYY-MM-DD" in Brussel, de dag waarop de verhuur begint. */
  day: string;
  minutes: number;
  /** Boven de 1440 wanneer de verhuur na middernacht doorloopt. */
  endMinutes: number;
};

/** "YYYY-MM-DD" van een lokale `Date`, de sleutel waarop de rasters groeperen. */
export function dayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** De maandag van de week waar `date` in valt. */
export function mondayOf(date: Date): Date {
  const shift = (date.getDay() + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - shift);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/**
 * De weken van deze maand, maandag eerst.
 *
 * Zoveel rijen als de maand nodig heeft, en geen zes vaste. Een maand die op een
 * donderdag begint en 31 dagen telt (oktober 2026) past in vijf rijen; de zesde
 * stond dan volledig in de volgende maand en las als een lege rij onderaan de
 * kalender. Het worden er vier bij een februari die op een maandag begint, en zes
 * bij een lange maand die laat in de week start.
 */
export function monthCells(cursor: Date): Date[] {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const start = mondayOf(first);
  // Dag 0 van de volgende maand is de laatste van deze; zo hoeft er hier geen
  // schrikkeljaarregel te staan.
  const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const leading = (first.getDay() + 6) % 7;
  const weeks = Math.ceil((leading + daysInMonth) / 7);
  return Array.from(
    { length: weeks * 7 },
    (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i),
  );
}

export function weekdayLabels(nl: boolean): string[] {
  return nl
    ? ["ma", "di", "wo", "do", "vr", "za", "zo"]
    : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
}

/**
 * Welk deel van een verhuur op een dag valt.
 *
 * `whole` is een verhuur van één dag of één avond, ook wanneer die na middernacht
 * doorloopt: zo'n avond staat in een maandraster enkel op de dag waarop ze
 * begint. Een verhuur van meer dan 24 uur staat op elke dag die ze raakt, als
 * `first` (vanaf het startuur), `middle` (de hele dag) en `last` (tot het
 * einduur).
 */
export type DayPart = "whole" | "first" | "middle" | "last";

export type DayEntry<T extends GridItem> = { item: T; part: DayPart };

function dayAfter(day: string, offset: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return ymdKey(shiftYMD({ year: y!, month: m!, day: d! }, offset));
}

/**
 * De dagen waarop een verhuur in een maandraster staat, als "YYYY-MM-DD".
 * Een verhuur die precies om middernacht stopt, staat niet op de dag erna.
 */
export function coveredDays(item: GridItem): string[] {
  if (!isMultiDaySpan(item.minutes, item.endMinutes)) return [item.day];
  const count = Math.ceil(item.endMinutes / (24 * 60));
  return Array.from({ length: count }, (_, offset) => dayAfter(item.day, offset));
}

/**
 * De verhuren per dag zoals een maandraster ze toont: een avond op de dag waarop
 * ze begint, een verhuur over meerdere dagen op elke dag die ze raakt. Per dag
 * gesorteerd op het uur waarop ze die dag begint.
 */
export function groupByDay<T extends GridItem>(items: readonly T[]): Map<string, DayEntry<T>[]> {
  const map = new Map<string, DayEntry<T>[]>();
  for (const item of items) {
    const days = coveredDays(item);
    days.forEach((day, index) => {
      const part: DayPart =
        days.length === 1 ? "whole" : index === 0 ? "first" : index === days.length - 1 ? "last" : "middle";
      const bucket = map.get(day);
      if (bucket) bucket.push({ item, part });
      else map.set(day, [{ item, part }]);
    });
  }
  const startOnDay = (entry: DayEntry<T>) =>
    entry.part === "whole" || entry.part === "first" ? entry.item.minutes : 0;
  for (const bucket of map.values()) bucket.sort((a, b) => startOnDay(a) - startOnDay(b));
  return map;
}

/** "20:00" uit minuten sinds middernacht; boven de 1440 telt het door op de klok. */
export function clockLabel(minutes: number): string {
  const onDay = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(onDay / 60)).padStart(2, "0")}:${String(onDay % 60).padStart(2, "0")}`;
}

/**
 * Wat er op één dag van een verhuur in een blokje staat: "vanaf 09:00", "hele
 * dag" of "tot 18:00". `null` voor een verhuur van één dag of één avond; die
 * toont gewoon haar eigen uren.
 */
export function dayPartLabel(part: DayPart, item: GridItem, nl: boolean): string | null {
  switch (part) {
    case "whole":
      return null;
    case "first":
      return `${nl ? "vanaf" : "from"} ${clockLabel(item.minutes)}`;
    case "middle":
      return nl ? "hele dag" : "all day";
    case "last":
      return `${nl ? "tot" : "until"} ${clockLabel(item.endMinutes)}`;
  }
}

export type TimeGridSegment<T extends GridItem> = {
  key: string;
  day: string;
  minutes: number;
  endMinutes: number;
  isContinuation: boolean;
  /**
   * Wat het blokje als uur toont. Het ochtenddeel van een avond is `last` ("tot
   * 02:00"), het avonddeel zelf `whole`, zodat het de volledige uren draagt.
   */
  part: DayPart;
  item: T;
};

/**
 * Splitst verhuren op in één blok per dag voor het tijdrooster: een avond die
 * na middernacht doorloopt in een avond- en een ochtenddeel, een verhuur over
 * meerdere dagen in een eerste dag (vanaf het startuur), volle dagen ertussen en
 * een laatste dag (tot het einduur).
 */
export function buildRentalTimeSegments<T extends GridItem>(
  items: readonly T[],
): Map<string, TimeGridSegment<T>[]> {
  const DAY = 24 * 60;
  const map = new Map<string, TimeGridSegment<T>[]>();
  for (const item of items) {
    const multiDay = isMultiDaySpan(item.minutes, item.endMinutes);
    const count = Math.max(1, Math.ceil(item.endMinutes / DAY));
    for (let offset = 0; offset < count; offset++) {
      const day = offset === 0 ? item.day : dayAfter(item.day, offset);
      const last = offset === count - 1;
      const part: DayPart = multiDay
        ? offset === 0
          ? "first"
          : last
            ? "last"
            : "middle"
        : offset === 0
          ? "whole"
          : "last";
      const segment: TimeGridSegment<T> = {
        key:
          offset === 0
            ? `${item.id}-start`
            : offset === 1
              ? `${item.id}-cont`
              : `${item.id}-cont-${offset}`,
        day,
        minutes: offset === 0 ? item.minutes : 0,
        endMinutes: Math.min(item.endMinutes - offset * DAY, DAY),
        isContinuation: offset > 0,
        part,
        item,
      };
      const bucket = map.get(day);
      if (bucket) bucket.push(segment);
      else map.set(day, [segment]);
    }
  }
  for (const bucket of map.values()) {
    bucket.sort((a, b) => a.minutes - b.minutes || a.endMinutes - b.endMinutes);
  }
  return map;
}
