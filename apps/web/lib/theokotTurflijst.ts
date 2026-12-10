/**
 * Zuivere logica voor de turflijst van Theokot (`/admin/theokot/turflijst`):
 * welke dagen er in de kiezer staan, welke dag standaard opent, en hoe de
 * broodjes en drankjes per dag opgeteld worden — zowel op een gewone verkoopdag
 * als op een dag zonder verkoopdag waarop wel een grocomeet of VTK Bureau met
 * Theokot-broodjes (of drankjes) valt.
 */

import type { MeetingKind, Prisma } from "@prisma/client";
import { brusselsYMD, ymdKey } from "./brussels";
import { offeringNameKey } from "./meetings";

/**
 * Prisma-filter voor vergaderingen waarvoor Theokot effectief iets moet
 * klaarmaken: minstens één actieve broodjesreservatie uit Theokot (geen eigen
 * aanbod en geen extern big-bureaubroodje), of minstens één actief drankje.
 */
export const ACTIVE_THEOKOT_MEETING_WHERE: Prisma.MeetingWhereInput = {
  OR: [
    {
      useTheokot: true,
      reservations: {
        some: {
          status: "ACTIVE",
          external: false,
          itemNameNl: { not: null },
        },
      },
    },
    {
      reservations: {
        some: {
          status: "ACTIVE",
          drinkName: { not: null },
        },
      },
    },
  ],
};

export type TurfRow = {
  id: string;
  name: string;
  students: number;
  grocomeet: number;
  bureau: number;
};

export type TurfDrinkGroup = {
  kind: MeetingKind;
  label: string;
  drinks: Array<{ name: string; count: number }>;
};

export type TurfDayEntry = {
  /** Brusselse kalenderdag, `YYYY-MM-DD`. */
  ymd: string;
  /** Representatief tijdstip op die dag (voor datumformattering). */
  date: Date;
  /** Id van de `TheokotSession`, of null wanneer er geen verkoopdag is. */
  sessionId: string | null;
  /** Soorten vergaderingen op deze dag (zonder verkoopdag enkel die met actieve bestellingen). */
  meetingKinds: MeetingKind[];
};

const KIND_ORDER: Record<MeetingKind, number> = { GROCOMEET: 0, BUREAU: 1 };

function brusselsYmdOf(date: Date): string {
  return ymdKey(brusselsYMD(date));
}

function sortKinds(kinds: Iterable<MeetingKind>): MeetingKind[] {
  return [...new Set(kinds)].sort((a, b) => KIND_ORDER[a] - KIND_ORDER[b]);
}

/**
 * Voegt verkoopdagen en vergaderingsdagen (zonder verkoopdag) samen tot één
 * dalende lijst van unieke kalenderdagen (nieuwste eerst), zoals de dagkiezer
 * ze toont.
 *
 * Heeft een dag zowel een verkoopdag als een vergadering, dan verschijnt ze één
 * keer met haar `sessionId` (en haar `meetingKinds`).
 */
export function mergeTurfDays(
  sessions: ReadonlyArray<{ id: string; date: Date }>,
  meetings: ReadonlyArray<{ startsAt: Date; kind: MeetingKind }>,
): TurfDayEntry[] {
  const byDay = new Map<string, { date: Date; sessionId: string | null; kinds: Set<MeetingKind> }>();

  for (const session of sessions) {
    const key = brusselsYmdOf(session.date);
    byDay.set(key, { date: session.date, sessionId: session.id, kinds: new Set() });
  }

  for (const meeting of meetings) {
    const key = brusselsYmdOf(meeting.startsAt);
    const existing = byDay.get(key);
    if (existing) {
      existing.kinds.add(meeting.kind);
    } else {
      byDay.set(key, { date: meeting.startsAt, sessionId: null, kinds: new Set([meeting.kind]) });
    }
  }

  return [...byDay.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([ymd, entry]) => ({
      ymd,
      date: entry.date,
      sessionId: entry.sessionId,
      meetingKinds: sortKinds(entry.kinds),
    }));
}

/**
 * Kiest welke dag de turflijst toont: de gevraagde `?date=`, anders de
 * eerstvolgende dag vanaf vandaag (vandaag inbegrepen), anders de meest recente
 * voorbije dag. Verwacht `days` gesorteerd van nieuw naar oud.
 */
export function selectTurfDay(
  days: readonly TurfDayEntry[],
  requestedDate: string | undefined,
  todayYmd: string,
): TurfDayEntry | undefined {
  if (requestedDate) {
    const exact = days.find((day) => day.ymd === requestedDate);
    if (exact) return exact;
  }
  const upcoming = days.filter((day) => day.ymd >= todayYmd).at(-1);
  return upcoming ?? days[0];
}

/** Aantal unieke oudere dagen (voor de knop "Toon ook de X oudere dag(en)"). */
export function countUniqueTurfDays(
  sessionDates: readonly Date[],
  meetingDates: readonly Date[],
): number {
  const days = new Set<string>();
  for (const date of sessionDates) days.add(brusselsYmdOf(date));
  for (const date of meetingDates) days.add(brusselsYmdOf(date));
  return days.size;
}

/** Leesbare naam van de vergadering(en) op een dag zonder verkoopdag. */
export function meetingKindsLabel(kinds: readonly MeetingKind[], nl: boolean): string {
  const labels = sortKinds(kinds).map((kind) =>
    kind === "GROCOMEET" ? "Grocomeet" : "VTK Bureau",
  );
  if (labels.length <= 1) return labels[0] ?? "";
  return labels.join(nl ? " & " : " & ");
}

/** Label voor in de dagkiezer: een dag zonder verkoopdag meldt dat erbij. */
export function turfDayOptionLabel(
  dayLabel: string,
  entry: Pick<TurfDayEntry, "sessionId" | "meetingKinds">,
  nl: boolean,
): string {
  if (entry.sessionId || entry.meetingKinds.length === 0) return dayLabel;
  const meetings = meetingKindsLabel(entry.meetingKinds, nl);
  return nl ? `${dayLabel} (enkel ${meetings})` : `${dayLabel} (${meetings} only)`;
}

export type TurfMeetingReservationInput = {
  sessionItemId: string | null;
  productId: string | null;
  itemNameNl: string | null;
  itemNameEn: string | null;
  external: boolean;
  drinkName: string | null;
  meeting: {
    kind: MeetingKind;
    useTheokot: boolean;
  };
};

export type TurfSessionItemInput = {
  id: string;
  nameNl: string;
  nameEn: string | null;
  order: number;
};

export type TurfProductOrderInput = {
  id: string;
  nameNl: string;
  order: number;
};

/**
 * Telt of een actieve vergaderingsreservatie een broodje oplevert dat Theokot
 * moet smeren. Eigen aanbod (`useTheokot = false`) en extern bestelde
 * big-bureaubroodjes (`external = true`) horen niet op de turflijst.
 */
export function isTheokotMeetingSandwich(
  reservation: Pick<TurfMeetingReservationInput, "itemNameNl" | "external" | "meeting">,
): boolean {
  return (
    reservation.meeting.useTheokot &&
    !reservation.external &&
    Boolean(reservation.itemNameNl)
  );
}

/**
 * Bouwt de rijen van de turflijst voor een dag mét verkoopdag.
 *
 * - Studenten: gewone bestellingen (`grocomeetId === null`) + na de deadline
 *   vrijgegeven broodjes.
 * - GM: bestellingen die grocos zelf bij Theokot plaatsten (`grocomeetId !== null`)
 *   + vergaderingsreservaties van een grocomeet.
 * - Bureau: vergaderingsreservaties van een VTK Bureau.
 *
 * Vergaderingsbroodjes worden op `sessionItemId` gekoppeld; hangt er uitzonderlijk
 * toch een ongekoppeld Theokot-broodje tussen, dan valt het terug op de naam zodat
 * er niets stil verdwijnt.
 */
export function buildSessionTurfRows(input: {
  sessionItems: readonly TurfSessionItemInput[];
  studentCounts: ReadonlyMap<string, number>;
  grocoOrderCounts: ReadonlyMap<string, number>;
  reservations: readonly TurfMeetingReservationInput[];
  nl: boolean;
}): TurfRow[] {
  const { sessionItems, studentCounts, grocoOrderCounts, reservations, nl } = input;
  const sessionItemByNameKey = new Map<string, string>();
  for (const item of sessionItems) {
    sessionItemByNameKey.set(offeringNameKey(item.nameNl), item.id);
  }

  const meetingCounts = new Map<string, { grocomeet: number; bureau: number }>();
  for (const [itemId, qty] of grocoOrderCounts) {
    meetingCounts.set(itemId, { grocomeet: qty, bureau: 0 });
  }

  const extraUnlinked = new Map<string, TurfRow>();

  for (const reservation of reservations) {
    if (!isTheokotMeetingSandwich(reservation)) continue;
    const targetId =
      reservation.sessionItemId ??
      (reservation.itemNameNl
        ? sessionItemByNameKey.get(offeringNameKey(reservation.itemNameNl)) ?? null
        : null);

    if (targetId) {
      const row = meetingCounts.get(targetId) ?? { grocomeet: 0, bureau: 0 };
      if (reservation.meeting.kind === "GROCOMEET") row.grocomeet += 1;
      else row.bureau += 1;
      meetingCounts.set(targetId, row);
      continue;
    }

    if (!reservation.itemNameNl) continue;
    const key = offeringNameKey(reservation.itemNameNl);
    const existing = extraUnlinked.get(key) ?? {
      id: `meeting:${key}`,
      name: nl ? reservation.itemNameNl : reservation.itemNameEn ?? reservation.itemNameNl,
      students: 0,
      grocomeet: 0,
      bureau: 0,
    };
    if (reservation.meeting.kind === "GROCOMEET") existing.grocomeet += 1;
    else existing.bureau += 1;
    extraUnlinked.set(key, existing);
  }

  const rows: TurfRow[] = sessionItems
    .map((item) => ({
      id: item.id,
      name: nl ? item.nameNl : item.nameEn ?? item.nameNl,
      students: studentCounts.get(item.id) ?? 0,
      grocomeet: meetingCounts.get(item.id)?.grocomeet ?? 0,
      bureau: meetingCounts.get(item.id)?.bureau ?? 0,
    }))
    .filter((row) => row.students + row.grocomeet + row.bureau > 0);

  if (extraUnlinked.size > 0) {
    const extra = [...extraUnlinked.values()].sort((a, b) =>
      a.name.localeCompare(b.name, nl ? "nl" : "en"),
    );
    rows.push(...extra);
  }

  return rows;
}

/**
 * Bouwt de rijen van de turflijst voor een dag zonder verkoopdag (enkel
 * grocomeet- en/of bureaubroodjes uit het standaardaanbod).
 *
 * Groepeert op canonieke broodjesnaam (`offeringNameKey`) en sorteert volgens
 * de catalogusvolgorde van Theokot, daarna alfabetisch.
 */
export function buildMeetingOnlyTurfRows(input: {
  reservations: readonly TurfMeetingReservationInput[];
  products: readonly TurfProductOrderInput[];
  nl: boolean;
}): TurfRow[] {
  const { reservations, products, nl } = input;
  const orderByProductId = new Map<string, number>();
  const orderByNameKey = new Map<string, number>();
  for (const product of products) {
    orderByProductId.set(product.id, product.order);
    orderByNameKey.set(offeringNameKey(product.nameNl), product.order);
  }

  const grouped = new Map<string, { row: TurfRow; order: number }>();

  for (const reservation of reservations) {
    if (!isTheokotMeetingSandwich(reservation) || !reservation.itemNameNl) continue;
    const key = offeringNameKey(reservation.itemNameNl);
    let entry = grouped.get(key);
    if (!entry) {
      const catalogOrder =
        (reservation.productId ? orderByProductId.get(reservation.productId) : undefined) ??
        orderByNameKey.get(key) ??
        Number.POSITIVE_INFINITY;
      entry = {
        row: {
          id: `meeting:${key}`,
          name: nl ? reservation.itemNameNl : reservation.itemNameEn ?? reservation.itemNameNl,
          students: 0,
          grocomeet: 0,
          bureau: 0,
        },
        order: catalogOrder,
      };
      grouped.set(key, entry);
    }
    if (reservation.meeting.kind === "GROCOMEET") entry.row.grocomeet += 1;
    else entry.row.bureau += 1;
  }

  return [...grouped.values()]
    .sort((a, b) => a.order - b.order || a.row.name.localeCompare(b.row.name, nl ? "nl" : "en"))
    .map((entry) => entry.row);
}

/**
 * Groepeert de bestelde drankjes per vergadering (Grocomeet, VTK Bureau),
 * aflopend op aantal en daarna alfabetisch.
 */
export function buildTurfDrinks(
  reservations: ReadonlyArray<Pick<TurfMeetingReservationInput, "drinkName" | "meeting">>,
): TurfDrinkGroup[] {
  const groups: TurfDrinkGroup[] = [];
  for (const kind of ["GROCOMEET", "BUREAU"] as const) {
    const counts = new Map<string, number>();
    for (const reservation of reservations) {
      if (reservation.meeting.kind !== kind || !reservation.drinkName) continue;
      counts.set(reservation.drinkName, (counts.get(reservation.drinkName) ?? 0) + 1);
    }
    if (counts.size === 0) continue;
    groups.push({
      kind,
      label: kind === "GROCOMEET" ? "Grocomeet" : "VTK Bureau",
      drinks: [...counts.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    });
  }
  return groups;
}
