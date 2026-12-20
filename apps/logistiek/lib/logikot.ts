/**
 * Logikot (M28): de regels achter de week per dag en per evenement, en achter
 * Klaar en Mee per lijn. Puur en zonder databank, getest in
 * `test/logikot.test.ts`; de queries staan in `lib/uitleen-server/logikot.ts`.
 *
 * Drie soorten lijnen, zoals op het blad aan het rek: uit de loods, uit het
 * depot van de provincie, en flesserke. Elk met twee vinkjes:
 *
 * - **Klaar**: staat klaar in de loods (`preparedAt`).
 * - **Mee**: ging mee met wie het kwam halen (`takenAt`).
 *
 * Mee houdt Klaar in: wat meeging, stond klaar. De acties houden dat zo in de
 * databank (Mee aantikken zet ook Klaar, Klaar weghalen haalt ook Mee weg), en
 * het scherm leidt het af voor wat van vroeger is.
 */

import { DAY_PARTS, todayDateOnly, toDateInputValue } from '@/lib/uitleen';

export const LOGIKOT_KINDS = ['loods', 'depot', 'flesserke'] as const;
export type LogikotKind = (typeof LOGIKOT_KINDS)[number];

export const LOGIKOT_CHECKS = ['klaar', 'mee'] as const;
export type LogikotCheck = (typeof LOGIKOT_CHECKS)[number];

export const LOGIKOT_KIND_LABELS: Record<LogikotKind, string> = {
  loods: 'Loods',
  depot: 'Depot (provincie)',
  flesserke: 'Flesserke',
};

export const LOGIKOT_CHECK_LABELS: Record<LogikotCheck, string> = {
  klaar: 'Klaar',
  mee: 'Mee',
};

export function isLogikotKind(value: unknown): value is LogikotKind {
  return typeof value === 'string' && (LOGIKOT_KINDS as readonly string[]).includes(value);
}

export function isLogikotCheck(value: unknown): value is LogikotCheck {
  return typeof value === 'string' && (LOGIKOT_CHECKS as readonly string[]).includes(value);
}

// ---------------------------------------------------------------------------
// Welke lijnen meegaan, en hoeveel
// ---------------------------------------------------------------------------

type LineStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED';

/** Een lijn uit de loods of het depot gaat mee tenzij ze niet toegekend is (M3), zoals op het blad. */
export function decidedLineGoes(line: { lineStatus: LineStatus }): boolean {
  return line.lineStatus !== 'REJECTED';
}

/**
 * Gaat deze flesserkelijn mee? Sinds M26 wordt flesserke per lijn beslist: een
 * geweigerde lijn gaat niet mee, net als bij de loods en het depot. Hoort bij
 * `FLESSERKE_GOING_WHERE` in `lib/uitleen-server/logikot.ts` en bij
 * `HOLDING_FLESSERKE_LINE` in `lib/flesserke-decision.ts`.
 */
export function flesserkeLineGoes(line: { lineStatus: LineStatus }): boolean {
  return line.lineStatus !== 'REJECTED';
}

/** Hoeveel er van een flesserkelijn meegaat: `quantity`, het toegekende aantal (M26). */
export function flesserkeLineQuantity(line: { quantity: number }): number {
  return line.quantity;
}

// ---------------------------------------------------------------------------
// Klaar en Mee, zoals het scherm ze toont
// ---------------------------------------------------------------------------

/** Wat een lijn in de databank heeft staan. */
export type StoredChecks = {
  preparedAt: Date | null;
  preparedBy: string | null;
  takenAt: Date | null;
  takenBy: string | null;
};

/** De aanvraag eromheen: na het afhalen is alles mee. */
export type ReservationCheckContext = {
  status: string;
  pickedUpAt: Date | null;
  pickedUpBy: string | null;
};

export type CheckState = {
  done: boolean;
  at: Date | null;
  by: string | null;
  /**
   * Niet aangetikt maar afgeleid: uit de afhaling (Mee, en dus ook Klaar) of
   * uit Mee (Klaar). Zo'n vinkje is niet per lijn weg te halen.
   */
  derived: boolean;
};

const NOT_DONE: CheckState = { done: false, at: null, by: null, derived: false };

/** Afgehaald of al terug: dan ging alles mee. */
export function isPickedUp(status: string): boolean {
  return status === 'PICKED_UP' || status === 'RETURNED';
}

/**
 * Klaar en Mee van één lijn op het scherm.
 *
 * Een aanvraag die afgehaald is, toont elke lijn als Mee, ook zonder vinkje:
 * de afhaling is het moment dat alles meeging, en zo staat ook een aanvraag
 * van voor Logikot er goed. Een vinkje dat wel gezet werd, houdt zijn eigen
 * tijdstip en naam. Mee zonder Klaar (van vroeger, of afgeleid) toont Klaar
 * als afgeleid.
 */
export function effectiveChecks(
  line: StoredChecks,
  reservation: ReservationCheckContext
): Record<LogikotCheck, CheckState> {
  const mee: CheckState = line.takenAt
    ? { done: true, at: line.takenAt, by: line.takenBy, derived: false }
    : isPickedUp(reservation.status)
      ? { done: true, at: reservation.pickedUpAt, by: reservation.pickedUpBy, derived: true }
      : NOT_DONE;
  const klaar: CheckState = line.preparedAt
    ? { done: true, at: line.preparedAt, by: line.preparedBy, derived: false }
    : mee.done
      ? { ...mee, derived: true }
      : NOT_DONE;
  return { klaar, mee };
}

export type Progress = { done: number; total: number };
export type CheckProgress = Record<LogikotCheck, Progress>;

/** "7/12 klaar, 3/12 mee": geteld over de lijnen die meegaan, alle soorten samen. */
export function checkProgress(lines: Array<Record<LogikotCheck, { done: boolean }>>): CheckProgress {
  return {
    klaar: { done: lines.filter((line) => line.klaar.done).length, total: lines.length },
    mee: { done: lines.filter((line) => line.mee.done).length, total: lines.length },
  };
}

export function sumProgress(parts: CheckProgress[]): CheckProgress {
  const sum = (check: LogikotCheck) =>
    parts.reduce(
      (acc, part) => ({ done: acc.done + part[check].done, total: acc.total + part[check].total }),
      { done: 0, total: 0 }
    );
  return { klaar: sum('klaar'), mee: sum('mee') };
}

export function isComplete(progress: Progress): boolean {
  return progress.total > 0 && progress.done === progress.total;
}

// ---------------------------------------------------------------------------
// Aantikken: mag het, en wat verandert er
// ---------------------------------------------------------------------------

export type TickRefusal = 'NOT_DECIDED' | 'RETURNED' | 'PICKED_UP' | 'LINE_NOT_GOING' | 'NOT_FOUND';

export const TICK_REFUSAL_MESSAGES: Record<TickRefusal, string> = {
  NOT_DECIDED: 'Klaarzetten kan enkel bij een goedgekeurde aanvraag.',
  RETURNED: 'Deze aanvraag is al teruggebracht: de lijst ligt vast.',
  PICKED_UP:
    'Deze aanvraag is al afgehaald: alles staat op Mee. Draai de afhaling terug op de aanvraag om iets te wijzigen.',
  LINE_NOT_GOING: 'Deze lijn is niet toegekend en gaat niet mee.',
  NOT_FOUND: 'Deze lijn bestaat niet meer: de aanvraag is intussen gewijzigd. De lijst is ververst.',
};

/**
 * Mag je bij een aanvraag met deze status Klaar of Mee aantikken?
 *
 * Enkel bij een goedgekeurde aanvraag die nog moet vertrekken. Na het afhalen ligt
 * Mee vast (alles ging mee, zie `effectiveChecks`); Klaar mag dan nog, zoals
 * het altijd kon op de aanvraag. Na het terugbrengen is alles geschiedenis.
 */
export function tickRefusal(status: string, check: LogikotCheck): TickRefusal | null {
  if (status === 'APPROVED') return null;
  if (status === 'PICKED_UP') return check === 'mee' ? 'PICKED_UP' : null;
  if (status === 'RETURNED') return 'RETURNED';
  return 'NOT_DECIDED';
}

export type CheckFields = {
  preparedAt?: Date | null;
  preparedById?: string | null;
  takenAt?: Date | null;
  takenById?: string | null;
};

/**
 * Wat er op één lijn verandert. Een vinkje dat er al stond, houdt zijn tijdstip
 * en wie het zette: tikken twee mensen dezelfde lijn aan, dan wint de eerste.
 *
 * - Klaar aan: Klaar.
 * - Klaar uit: Klaar en Mee weg (niet klaar kan niet mee zijn).
 * - Mee aan: Mee, en Klaar als dat er nog niet stond.
 * - Mee uit: enkel Mee weg; het blijft klaarstaan.
 */
export function lineCheckUpdate(
  current: { preparedAt: Date | null; takenAt: Date | null },
  check: LogikotCheck,
  on: boolean,
  actorId: string,
  now: Date
): CheckFields {
  if (check === 'klaar') {
    if (on) return current.preparedAt ? {} : { preparedAt: now, preparedById: actorId };
    return { preparedAt: null, preparedById: null, takenAt: null, takenById: null };
  }
  if (on) {
    return {
      ...(current.takenAt ? {} : { takenAt: now, takenById: actorId }),
      ...(current.preparedAt ? {} : { preparedAt: now, preparedById: actorId }),
    };
  }
  return { takenAt: null, takenById: null };
}

/** Welke lijnen "Alles klaar" of "Alles mee" (of het omgekeerde) echt verandert. */
export function bulkTargets<T extends { preparedAt: Date | null; takenAt: Date | null; goes: boolean }>(
  lines: T[],
  check: LogikotCheck,
  on: boolean
): T[] {
  if (on) {
    return lines.filter((line) => line.goes && (check === 'klaar' ? !line.preparedAt : !line.takenAt));
  }
  return lines.filter((line) => (check === 'klaar' ? line.preparedAt || line.takenAt : line.takenAt));
}

export function linesWord(count: number): string {
  return `${count} ${count === 1 ? 'lijn' : 'lijnen'}`;
}

/** De melding na "Alles klaar" of "Alles mee"; gelijk aan wat "Alles klaargezet" al zei (M8). */
export function bulkMessage(check: LogikotCheck, on: boolean, count: number): string {
  if (on) {
    if (count === 0) return check === 'klaar' ? 'Alles stond al klaar.' : 'Alles stond al op mee.';
    return check === 'klaar' ? `Alles klaargezet (${linesWord(count)}).` : `Alles mee (${linesWord(count)}).`;
  }
  if (count === 0) return check === 'klaar' ? 'Er stond niets klaar.' : 'Er stond niets op mee.';
  return check === 'klaar'
    ? `Klaar weggehaald bij ${linesWord(count)}.`
    : `Mee weggehaald bij ${linesWord(count)}.`;
}

// ---------------------------------------------------------------------------
// De week: per dag, per evenement
// ---------------------------------------------------------------------------

export type WeekReservationBase = {
  id: string;
  pickupDate: Date;
  pickupPart: string | null;
  eventName: string;
  eventId: string | null;
  event: { id: string; name: string; location: string | null } | null;
  eventLocation: string | null;
};

export type EventGroup<R extends WeekReservationBase> = {
  /** Het id van het evenement, of `aanvraag:<id>` voor een aanvraag zonder evenement. */
  key: string;
  eventId: string | null;
  name: string;
  location: string | null;
  reservations: R[];
};

export type LogikotDay<R extends WeekReservationBase> = {
  key: string;
  date: Date;
  isToday: boolean;
  isPast: boolean;
  groups: EventGroup<R>[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

function partIndex(part: string | null): number {
  return (DAY_PARTS as readonly string[]).indexOf(part ?? '');
}

/** Op afhaalmoment: een aanvraag zonder dagdeel eerst (die kan de hele dag), dan voormiddag, namiddag, avond. */
export function comparePickupMoment(
  a: Pick<WeekReservationBase, 'pickupDate' | 'pickupPart' | 'eventName'>,
  b: Pick<WeekReservationBase, 'pickupDate' | 'pickupPart' | 'eventName'>
): number {
  return (
    a.pickupDate.getTime() - b.pickupDate.getTime() ||
    partIndex(a.pickupPart) - partIndex(b.pickupPart) ||
    a.eventName.localeCompare(b.eventName, 'nl-BE')
  );
}

/**
 * Groepeert de aanvragen van één dag per evenement. Een aanvraag zonder
 * evenement staat op zichzelf, onder de naam die het lid intikte. Een groep
 * staat op het afhaalmoment van haar eerste aanvraag.
 */
export function groupByEvent<R extends WeekReservationBase>(reservations: R[]): EventGroup<R>[] {
  const groups = new Map<string, EventGroup<R>>();
  for (const reservation of reservations.slice().sort(comparePickupMoment)) {
    const key = reservation.event ? reservation.event.id : `aanvraag:${reservation.id}`;
    const group = groups.get(key);
    if (group) {
      group.reservations.push(reservation);
      continue;
    }
    groups.set(key, {
      key,
      eventId: reservation.event?.id ?? null,
      name: reservation.event?.name ?? reservation.eventName,
      location: reservation.event?.location ?? reservation.eventLocation,
      reservations: [reservation],
    });
  }
  return [...groups.values()];
}

/** De zeven dagen van de week die op `monday` begint, met wat er die dag afgehaald wordt. */
export function logikotWeek<R extends WeekReservationBase>(
  monday: Date,
  reservations: R[],
  now: Date = new Date()
): LogikotDay<R>[] {
  const today = todayDateOnly(now).getTime();
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday.getTime() + index * DAY_MS);
    const key = toDateInputValue(date);
    return {
      key,
      date,
      isToday: date.getTime() === today,
      isPast: date.getTime() < today,
      groups: groupByEvent(reservations.filter((reservation) => toDateInputValue(reservation.pickupDate) === key)),
    };
  });
}

/**
 * De volgorde op het scherm. In de week van vandaag: vandaag eerst, dan de
 * dagen die nog komen, en de voorbije dagen apart (ingeklapt). Een andere week
 * staat gewoon van maandag tot zondag.
 */
export function orderDays<D extends { isToday: boolean; isPast: boolean }>(days: D[]): { current: D[]; past: D[] } {
  if (!days.some((day) => day.isToday)) return { current: days, past: [] };
  return { current: days.filter((day) => !day.isPast), past: days.filter((day) => day.isPast) };
}

/** De kolommen van Klaar en Mee op een flesserkelijn, zoals een team-edit ze overneemt. */
export type FlesserkeCheckColumns = {
  preparedAt: Date | null;
  preparedById: string | null;
  takenAt: Date | null;
  takenById: string | null;
};

/**
 * Een bewerking door het team vervangt de flesserkelijnen van een aanvraag. Een
 * product waarvan het aantal niet verandert, houdt zijn Klaar en Mee, zoals een
 * materiaallijn bij een team-edit; een nieuw product of een ander aantal begint
 * zonder vinkjes, want wat klaarstond, klopt dan niet meer.
 */
export function carryFlesserkeChecks<T extends { flesserkeItemId: string; quantity: number }>(
  before: ReadonlyArray<FlesserkeCheckColumns & { flesserkeItemId: string; quantity: number }>,
  after: ReadonlyArray<T>
): Array<T & FlesserkeCheckColumns> {
  const byItem = new Map(before.map((line) => [line.flesserkeItemId, line]));
  return after.map((line) => {
    const previous = byItem.get(line.flesserkeItemId);
    const kept = previous && previous.quantity === line.quantity;
    return {
      ...line,
      preparedAt: kept ? previous.preparedAt : null,
      preparedById: kept ? previous.preparedById : null,
      takenAt: kept ? previous.takenAt : null,
      takenById: kept ? previous.takenById : null,
    };
  });
}
