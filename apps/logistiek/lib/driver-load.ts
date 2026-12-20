/**
 * Hoeveel ritten een chauffeur een week wil, en hoeveel hij er al heeft (M17,
 * M20).
 *
 * Puur en zonder Prisma, zodat de planning, de keuzelijsten, de statistieken en
 * de test hetzelfde antwoord geven.
 *
 * **Een voorkeur, geen limiet.** Wie zijn aantal bereikt heeft, zakt in de
 * rangschikking onder wie op hetzelfde beschikbaarheidsniveau nog ruimte heeft
 * (`rankDriversForTrip`), maar het team kan hem altijd kiezen. Zie
 * docs/design-decisions.md, "Hoeveel ritten een chauffeur wil".
 *
 * Een week is de Belgische kalenderweek waarin de rit vertrekt, van maandag tot
 * zondag, met dezelfde sleutel als de weeknota (`UitleenDriverAvailabilityNote.weekStart`).
 * Een heen- en terugrit zijn twee ritten: de chauffeur rijdt twee keer.
 */

import { startOfWeek, toDateInputValue } from './uitleen';

/** Het grootste aantal dat een chauffeur kan opgeven; meer is een tikfout. */
export const MAX_TRIPS_PER_WEEK = 20;

export type DriverWeekLoad = {
  /** Ritten (goedgekeurd of gereden) die deze week vertrekken. */
  done: number;
  /** Wat hij deze week wil: de weekwaarde, anders zijn gewoonte, anders `null`. */
  wanted: number | null;
};

/** Per week (`YYYY-MM-DD` van de maandag), per chauffeur-id. */
export type DriverLoads = Record<string, Record<string, DriverWeekLoad>>;

/** De sleutel van de week waarin dit moment valt: de maandag, als `YYYY-MM-DD`. */
export function weekKeyOf(at: Date | string | number): string {
  return toDateInputValue(startOfWeek(new Date(at)));
}

/** De weekwaarde wint van de gewoonte; geen van beide is "niet ingevuld". */
export function wantedForWeek(perWeekDefault: number | null, weekOverride: number | null): number | null {
  return weekOverride ?? perWeekDefault;
}

/** Heeft hij zijn aantal deze week bereikt? Zonder opgegeven aantal nooit. */
export function isFull(load: DriverWeekLoad | undefined): boolean {
  return !!load && load.wanted !== null && load.done >= load.wanted;
}

/**
 * Kort, voor achter een naam: "2 van 3 deze week". Zonder opgegeven aantal
 * enkel het aantal ritten, en niets wanneer dat nul is: "0 deze week" achter
 * elke naam die nooit iets invulde, maakt de lijst enkel langer.
 */
export function loadLabel(load: DriverWeekLoad | undefined): string {
  if (!load) return '';
  if (load.wanted === null) return load.done > 0 ? `${load.done} deze week` : '';
  return `${load.done} van ${load.wanted} deze week`;
}

/** De belasting van één chauffeur in de week van deze rit. */
export function loadFor(loads: DriverLoads | undefined, at: Date | string | number, driverId: string) {
  return loads?.[weekKeyOf(at)]?.[driverId];
}

/**
 * Een getal uit een formulierveld: leeg is `null` (niet ingevuld), anders een
 * geheel getal van 0 tot {@link MAX_TRIPS_PER_WEEK}. `undefined` voor iets dat
 * geen geldig aantal is, zodat de actie het kan weigeren in plaats van het stil
 * leeg te maken.
 */
export function parseTripsWanted(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (text === '') return null;
  if (!/^\d+$/.test(text)) return undefined;
  const number = Number(text);
  return number <= MAX_TRIPS_PER_WEEK ? number : undefined;
}

/** De maandagen (`YYYY-MM-DD`) van elke week die `[from, to)` raakt. */
export function weekKeysBetween(from: Date, to: Date): string[] {
  const keys: string[] = [];
  if (to <= from) return keys;
  const last = weekKeyOf(new Date(to.getTime() - 1));
  for (let key = weekKeyOf(from); key <= last; ) {
    keys.push(key);
    const next = new Date(`${key}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 7);
    key = next.toISOString().slice(0, 10);
  }
  return keys;
}

/**
 * De weken van een periode die al voorbij zijn, om gewild naast gereden te
 * zetten (M17).
 *
 * Niet "tot vandaag": de lopende week telt dan haar volle gewilde aantal, maar
 * enkel de ritten die al gereden zijn, en elke chauffeur lijkt op maandag ver
 * onder zijn aantal te zitten. De week van `now` valt daarom weg, ook als `to`
 * verder ligt. Op de Belgische week (`weekKeyOf`), niet op UTC-middernacht van
 * maandag: dat is zondagavond 23:00 of 22:00 in België.
 */
export function finishedWeekKeys(from: Date, to: Date, now: Date): string[] {
  const current = weekKeyOf(now);
  return weekKeysBetween(from, new Date(Math.min(to.getTime(), now.getTime()))).filter((key) => key < current);
}

/**
 * Gewild naast gereden, per week gemiddeld, voor de statistieken (M17, M20).
 *
 * Enkel over de weken waarvoor er een gewild aantal gekend is: de weekwaarde,
 * anders de gewoonte zoals ze **nu** staat. Van de gewoonte bestaat geen
 * historiek; wie in oktober "3" opgaf en het nu op "1" zette, wordt over heel
 * de periode met 1 vergeleken. `null` wanneer er geen enkele week een aantal
 * heeft: dan valt er niets te vergelijken.
 */
export function wantedVsDriven(
  weeks: readonly string[],
  perWeekDefault: number | null,
  overrides: ReadonlyMap<string, number>,
  driven: ReadonlyMap<string, number>
): { weeks: number; wanted: number; driven: number } | null {
  let count = 0;
  let wantedSum = 0;
  let drivenSum = 0;
  for (const week of weeks) {
    const wanted = wantedForWeek(perWeekDefault, overrides.get(week) ?? null);
    if (wanted === null) continue;
    count += 1;
    wantedSum += wanted;
    drivenSum += driven.get(week) ?? 0;
  }
  if (count === 0) return null;
  const round = (value: number) => Math.round(value * 10) / 10;
  return { weeks: count, wanted: round(wantedSum / count), driven: round(drivenSum / count) };
}
