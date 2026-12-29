import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from '@vtk/db';
import { PREPARED_ALL_NOTE, TAKEN_ALL_NOTE, writeAudit } from '@/lib/audit';
import { collectGoSheetOrders, type CollectGoSheetOrder } from '@/lib/material-list';
import {
  bulkMessage,
  checkProgress,
  comparePickupMoment,
  decidedLineGoes,
  effectiveChecks,
  flesserkeLineGoes,
  flesserkeLineQuantity,
  isPickedUp,
  lineCheckUpdate,
  LOGIKOT_KINDS,
  linesWord,
  TICK_REFUSAL_MESSAGES,
  tickRefusal,
  type CheckFields,
  type CheckProgress,
  type CheckState,
  type LogikotCheck,
  type LogikotKind,
  type TickRefusal,
} from '@/lib/logikot';
import {
  chargesRequester,
  dayPartLabel,
  formatEuro,
  itemLocation,
  requesterLabel,
  toDateInputValue,
} from '@/lib/uitleen';
import { hasSucceededPayment } from './aanvragen';

/**
 * Logikot (M28): de week per dag en per evenement, en Klaar en Mee per lijn.
 * De regels zelf staan puur in `lib/logikot.ts`.
 *
 * Een eigen query naast `materialListSelect` (`lib/material-list.ts`): het blad
 * heeft geen ids per soort, geen Mee en geen wie-en-wanneer nodig. Wat op de
 * lijst staat, volgt wel dezelfde regels: het toegekende aantal, en een niet
 * toegekende lijn gaat niet mee.
 */

// ---------------------------------------------------------------------------
// Lezen
// ---------------------------------------------------------------------------

const checkSelect = {
  preparedAt: true,
  preparedBy: { select: { name: true } },
  takenAt: true,
  takenBy: { select: { name: true } },
} as const;

const logikotSelect = {
  id: true,
  status: true,
  eventId: true,
  eventName: true,
  eventLocation: true,
  requesterType: true,
  requesterName: true,
  group: { select: { nameNl: true } },
  user: { select: { name: true } },
  contactName: true,
  contactPhone: true,
  pickupDate: true,
  pickupPart: true,
  returnDate: true,
  returnPart: true,
  memberNote: true,
  adminNote: true,
  delivery: true,
  deliveryNote: true,
  totalPriceCents: true,
  paymentMode: true,
  paidOfflineAt: true,
  payments: { select: { status: true } },
  pickedUpAt: true,
  pickedUpBy: { select: { name: true } },
  event: { select: { id: true, name: true, location: true } },
  lines: {
    select: {
      id: true,
      itemName: true,
      quantity: true,
      note: true,
      adminNote: true,
      lineStatus: true,
      item: { select: { locationShelf: true, locationRack: true } },
      ...checkSelect,
    },
    orderBy: { itemName: 'asc' as const },
  },
  depotLines: {
    select: {
      id: true,
      itemName: true,
      quantity: true,
      note: true,
      adminNote: true,
      lineStatus: true,
      warehouse: true,
      ...checkSelect,
    },
    orderBy: { itemName: 'asc' as const },
  },
  flesserkeLines: {
    select: { id: true, itemName: true, quantity: true, lineStatus: true, ...checkSelect },
    orderBy: { itemName: 'asc' as const },
  },
} as const;

/** Met de Collect&Go-producten erbij, enkel voor de lijst van één aanvraag. */
const logikotDetailSelect = {
  ...logikotSelect,
  collectEnGoOrders: {
    where: { status: { not: 'IGNORED' as const } },
    orderBy: { receivedAt: 'desc' as const },
    select: {
      id: true,
      reservationNumber: true,
      pickupFrom: true,
      lines: {
        orderBy: { sortIndex: 'asc' as const },
        select: { id: true, category: true, productName: true, quantity: true, quantityText: true, unit: true },
      },
    },
  },
} as const;

type LogikotRow = Prisma.UitleenReservationGetPayload<{ select: typeof logikotSelect }>;
type LogikotDetailRow = Prisma.UitleenReservationGetPayload<{ select: typeof logikotDetailSelect }>;

/** Wat Logikot toont: beslist, en dus klaar te zetten (zoals de afdruk per dag). */
export const LOGIKOT_STATUSES = ['APPROVED', 'PICKED_UP'] as const;

export async function logikotWeekReservations(monday: Date, nextMonday: Date): Promise<LogikotRequestView[]> {
  const rows = await prisma.uitleenReservation.findMany({
    where: { owner: 'LOGISTIEK', pickupDate: { gte: monday, lt: nextMonday }, status: { in: [...LOGIKOT_STATUSES] } },
    select: logikotSelect,
  });
  return rows.map((row) => toRequestView(row)).sort(comparePickupMoment);
}

/**
 * Wat nog beslist moet worden, per afhaaldag: een stille teller op de week, met
 * een link naar de lijst waar het beslist wordt. `flesserkeOnly` stuurt naar de
 * flesserke-aanvragen, de rest naar Materiaalaanvragen.
 */
export async function logikotUndecided(
  monday: Date,
  nextMonday: Date
): Promise<Map<string, { total: number; flesserkeOnly: number }>> {
  const rows = await prisma.uitleenReservation.findMany({
    where: { owner: 'LOGISTIEK', pickupDate: { gte: monday, lt: nextMonday }, status: 'REQUESTED' },
    select: {
      pickupDate: true,
      _count: { select: { lines: true, depotLines: true, flesserkeLines: true } },
    },
  });
  const byDay = new Map<string, { total: number; flesserkeOnly: number }>();
  for (const row of rows) {
    const key = toDateInputValue(row.pickupDate);
    const entry = byDay.get(key) ?? { total: 0, flesserkeOnly: 0 };
    entry.total += 1;
    if (row._count.lines === 0 && row._count.depotLines === 0 && row._count.flesserkeLines > 0) {
      entry.flesserkeOnly += 1;
    }
    byDay.set(key, entry);
  }
  return byDay;
}

/** Eén aanvraag, met de Collect&Go-producten; ook een aanvraag die (nog) niet beslist is. */
export async function logikotReservation(id: string): Promise<LogikotRequestView | null> {
  const row = await prisma.uitleenReservation.findUnique({
    where: { id, owner: 'LOGISTIEK' },
    select: logikotDetailSelect,
  });
  return row ? toRequestView(row) : null;
}

/** De beslist aanvragen van een evenement die op die dag afgehaald worden, op afhaalmoment. */
export async function logikotEventReservations(
  eventId: string,
  day: Date
): Promise<{ event: { id: string; name: string; location: string | null }; requests: LogikotRequestView[] } | null> {
  const event = await prisma.uitleenEvent.findUnique({
    where: { id: eventId },
    select: { id: true, name: true, location: true },
  });
  if (!event) return null;
  const rows = await prisma.uitleenReservation.findMany({
    where: { owner: 'LOGISTIEK', eventId, pickupDate: day, status: { in: [...LOGIKOT_STATUSES] } },
    select: logikotDetailSelect,
  });
  return { event, requests: rows.map((row) => toRequestView(row)).sort(comparePickupMoment) };
}

// ---------------------------------------------------------------------------
// Wat het scherm krijgt (geen Date: het gaat naar een clientcomponent)
// ---------------------------------------------------------------------------

export type CheckView = {
  done: boolean;
  /** Afgeleid uit de afhaling of uit Mee; niet per lijn weg te halen. */
  derived: boolean;
  /** "Alice, 14:02", of null wanneer het niet aangetikt is. */
  label: string | null;
};

export type LogikotLineView = {
  kind: LogikotKind;
  id: string;
  quantity: number;
  name: string;
  /** Rek en plank in de loods, of de balie van de provincie. */
  location: string | null;
  notes: string[];
  klaar: CheckView;
  mee: CheckView;
};

export type LogikotRequestView = {
  id: string;
  status: string;
  eventId: string | null;
  eventName: string;
  event: { id: string; name: string; location: string | null } | null;
  eventLocation: string | null;
  /** Namens wie: de post, de werkgroep of de externe. */
  requester: string;
  userName: string;
  pickupDate: Date;
  pickupPart: string | null;
  /** "afhalen namiddag" op de week, met de dag erbij in de lijst. */
  pickupPartLabel: string | null;
  contact: string | null;
  delivery: string | null;
  notes: Array<{ label: string; text: string }>;
  /** "Afgehaald op za 26 dec om 14:02 door Alice", of null zolang dat niet zo is. */
  pickedUpLabel: string | null;
  /** "Nog niet betaald (€ 12,00): reken af bij afhaling", of null. */
  paymentNote: string | null;
  sections: Array<{ kind: LogikotKind; lines: LogikotLineView[] }>;
  progress: CheckProgress;
  collectGo: CollectGoSheetOrder[];
};

const clock = new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' });
const dayAndClock = new Intl.DateTimeFormat('nl-BE', {
  timeZone: 'Europe/Brussels',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const brusselsDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' });

/** "14:02" vandaag, anders "za 19 dec. 14:02". */
function momentLabel(at: Date, now: Date): string {
  return brusselsDay.format(at) === brusselsDay.format(now) ? clock.format(at) : dayAndClock.format(at);
}

function checkView(state: CheckState, now: Date): CheckView {
  if (!state.done) return { done: false, derived: false, label: null };
  const parts = [state.by, state.at ? momentLabel(state.at, now) : null].filter(Boolean);
  return { done: true, derived: state.derived, label: parts.length > 0 ? parts.join(', ') : null };
}

type LineChecks = {
  preparedAt: Date | null;
  preparedBy: { name: string } | null;
  takenAt: Date | null;
  takenBy: { name: string } | null;
};

function lineNotes(line: { note: string | null; adminNote: string | null }): string[] {
  return [line.note, line.adminNote ? `Logi: ${line.adminNote}` : null].filter((note): note is string => Boolean(note));
}

export function toRequestView(row: LogikotRow | LogikotDetailRow, now: Date = new Date()): LogikotRequestView {
  const context = { status: row.status, pickedUpAt: row.pickedUpAt, pickedUpBy: row.pickedUpBy?.name ?? null };
  const checks = (line: LineChecks) => {
    const state = effectiveChecks(
      {
        preparedAt: line.preparedAt,
        preparedBy: line.preparedBy?.name ?? null,
        takenAt: line.takenAt,
        takenBy: line.takenBy?.name ?? null,
      },
      context
    );
    return { klaar: checkView(state.klaar, now), mee: checkView(state.mee, now) };
  };

  const loods: LogikotLineView[] = row.lines.filter(decidedLineGoes).map((line) => ({
    kind: 'loods',
    id: line.id,
    quantity: line.quantity,
    name: line.itemName,
    location: itemLocation(line.item),
    notes: lineNotes(line),
    ...checks(line),
  }));
  const depot: LogikotLineView[] = row.depotLines.filter(decidedLineGoes).map((line) => ({
    kind: 'depot',
    id: line.id,
    quantity: line.quantity,
    name: line.itemName,
    location: line.warehouse ? `Provincie, balie ${line.warehouse}` : 'Provincie, balie nog te kiezen',
    notes: lineNotes(line),
    ...checks(line),
  }));
  const flesserke: LogikotLineView[] = row.flesserkeLines.filter(flesserkeLineGoes).map((line) => ({
    kind: 'flesserke',
    id: line.id,
    quantity: flesserkeLineQuantity(line),
    name: line.itemName,
    location: null,
    notes: [],
    ...checks(line),
  }));

  const sections = (
    [
      { kind: 'loods', lines: loods },
      { kind: 'depot', lines: depot },
      { kind: 'flesserke', lines: flesserke },
    ] as Array<{ kind: LogikotKind; lines: LogikotLineView[] }>
  ).filter((section) => section.lines.length > 0);

  const notes: Array<{ label: string; text: string }> = [];
  if (row.memberNote) notes.push({ label: 'Nota van het lid', text: row.memberNote });
  if (row.adminNote) notes.push({ label: 'Nota van het team', text: row.adminNote });

  const owesMoney = chargesRequester(row.requesterType) && row.totalPriceCents > 0;
  const paid = hasSucceededPayment(row.payments) || row.paidOfflineAt !== null;

  return {
    id: row.id,
    status: row.status,
    eventId: row.eventId,
    eventName: row.eventName,
    event: row.event,
    eventLocation: row.eventLocation,
    requester: requesterLabel(row),
    userName: row.user.name,
    pickupDate: row.pickupDate,
    pickupPart: row.pickupPart,
    pickupPartLabel: dayPartLabel(row.pickupPart),
    contact: [row.contactName, row.contactPhone].filter(Boolean).join(', ') || null,
    delivery: row.delivery ? row.deliveryNote || 'Levering gevraagd' : null,
    notes,
    pickedUpLabel:
      isPickedUp(row.status) && row.pickedUpAt
        ? `Afgehaald ${momentLabel(row.pickedUpAt, now)}${row.pickedUpBy ? ` door ${row.pickedUpBy.name}` : ''}`
        : isPickedUp(row.status)
          ? 'Afgehaald'
          : null,
    paymentNote:
      owesMoney && !paid
        ? `Nog niet betaald (${formatEuro(row.totalPriceCents)})${
            row.paymentMode === 'OFFLINE' ? ': reken af bij afhaling' : ': online'
          }`
        : null,
    sections,
    progress: checkProgress([...loods, ...depot, ...flesserke]),
    collectGo: 'collectEnGoOrders' in row ? collectGoSheetOrders(row.collectEnGoOrders) : [],
  };
}

// ---------------------------------------------------------------------------
// Aantikken
// ---------------------------------------------------------------------------

/**
 * Welke flesserkelijnen meegaan, als `where`: alles behalve een geweigerde lijn
 * (M26). Hoort bij `flesserkeLineGoes` in `lib/logikot.ts`.
 */
export const FLESSERKE_GOING_WHERE: Prisma.UitleenFlesserkeLineWhereInput = { lineStatus: { not: 'REJECTED' } };
const DECIDED_GOING_WHERE = { lineStatus: { not: 'REJECTED' as const } };

export type CheckOutcome =
  | { ok: true; reservationId: string; message?: string }
  | { ok: false; code: TickRefusal; error: string; reservationId: string | null };

function refused(code: TickRefusal, reservationId: string | null): CheckOutcome {
  return { ok: false, code, error: TICK_REFUSAL_MESSAGES[code], reservationId };
}

type FoundLine = {
  reservationId: string;
  status: string;
  goes: boolean;
  preparedAt: Date | null;
  takenAt: Date | null;
};

async function findLine(kind: LogikotKind, lineId: string): Promise<FoundLine | null> {
  const reservation = { select: { id: true, status: true } } as const;
  if (kind === 'loods') {
    const line = await prisma.uitleenReservationLine.findUnique({
      where: { id: lineId },
      select: { lineStatus: true, preparedAt: true, takenAt: true, reservation },
    });
    return line
      ? { reservationId: line.reservation.id, status: line.reservation.status, goes: decidedLineGoes(line), ...line }
      : null;
  }
  if (kind === 'depot') {
    const line = await prisma.uitleenDepotLine.findUnique({
      where: { id: lineId },
      select: { lineStatus: true, preparedAt: true, takenAt: true, reservation },
    });
    return line
      ? { reservationId: line.reservation.id, status: line.reservation.status, goes: decidedLineGoes(line), ...line }
      : null;
  }
  const line = await prisma.uitleenFlesserkeLine.findUnique({
    where: { id: lineId },
    select: { quantity: true, lineStatus: true, preparedAt: true, takenAt: true, reservation },
  });
  return line
    ? { reservationId: line.reservation.id, status: line.reservation.status, goes: flesserkeLineGoes(line), ...line }
    : null;
}

async function writeLine(kind: LogikotKind, lineId: string, data: CheckFields): Promise<void> {
  if (Object.keys(data).length === 0) return;
  if (kind === 'loods') await prisma.uitleenReservationLine.update({ where: { id: lineId }, data });
  else if (kind === 'depot') await prisma.uitleenDepotLine.update({ where: { id: lineId }, data });
  else await prisma.uitleenFlesserkeLine.update({ where: { id: lineId }, data });
}

/**
 * Eén lijn Klaar of Mee aan- of uittikken. Schrijft geen historiekregel, zoals
 * het klaarzetten nooit deed: twaalf regels "lijn aangetikt" maken de historiek
 * onleesbaar, en wie wat aantikte, staat op de lijn zelf.
 */
export async function applyLineCheck(
  actorId: string,
  kind: LogikotKind,
  lineId: string,
  check: LogikotCheck,
  on: boolean
): Promise<CheckOutcome> {
  const line = await findLine(kind, lineId);
  if (!line) return refused('NOT_FOUND', null);
  const refusal = tickRefusal(line.status, check);
  if (refusal) return refused(refusal, line.reservationId);
  if (on && !line.goes) return refused('LINE_NOT_GOING', line.reservationId);

  await writeLine(kind, lineId, lineCheckUpdate(line, check, on, actorId, new Date()));
  return { ok: true, reservationId: line.reservationId };
}

type Tx = Prisma.TransactionClient;

async function updateMany(
  tx: Tx,
  kind: LogikotKind,
  where: Record<string, unknown>,
  data: CheckFields
): Promise<number> {
  if (kind === 'loods') {
    return (await tx.uitleenReservationLine.updateMany({ where: where as Prisma.UitleenReservationLineWhereInput, data })).count;
  }
  if (kind === 'depot') {
    return (await tx.uitleenDepotLine.updateMany({ where: where as Prisma.UitleenDepotLineWhereInput, data })).count;
  }
  return (await tx.uitleenFlesserkeLine.updateMany({ where: where as Prisma.UitleenFlesserkeLineWhereInput, data })).count;
}

/**
 * "Alles klaar" of "Alles mee" (of het omgekeerde) voor een hele aanvraag, met
 * dezelfde regels als per lijn (`lineCheckUpdate`): Mee zet ook Klaar, Klaar
 * weghalen haalt ook Mee weg, en wat al aangetikt was, houdt zijn tijdstip.
 *
 * Eén regel in de historiek bij aantikken ("Alles klaargezet", "Alles
 * meegegeven"), als `NOTE`: de aanvrager krijgt er geen merkteken "gewijzigd"
 * voor (`unseenChanges`). `kinds` beperkt het tot een soort: de klaarzetlijst
 * op de aanvraag zelf toont enkel de loods.
 */
export async function applyAllChecks(
  actorId: string,
  reservationId: string,
  check: LogikotCheck,
  on: boolean,
  kinds: readonly LogikotKind[] = LOGIKOT_KINDS
): Promise<CheckOutcome & { count?: number }> {
  const reservation = await prisma.uitleenReservation.findUnique({
    where: { id: reservationId },
    select: { id: true, status: true },
  });
  if (!reservation) return { ok: false, code: 'NOT_FOUND', error: 'Aanvraag niet gevonden.', reservationId: null };
  const refusal = tickRefusal(reservation.status, check);
  if (refusal) return refused(refusal, reservationId);

  const now = new Date();
  const count = await prisma.$transaction(async (tx) => {
    let changed = 0;
    for (const kind of kinds) {
      const going = kind === 'flesserke' ? FLESSERKE_GOING_WHERE : DECIDED_GOING_WHERE;
      if (check === 'klaar' && on) {
        changed += await updateMany(tx, kind, { reservationId, ...going, preparedAt: null }, {
          preparedAt: now,
          preparedById: actorId,
        });
      } else if (check === 'mee' && on) {
        changed += await updateMany(tx, kind, { reservationId, ...going, takenAt: null }, {
          takenAt: now,
          takenById: actorId,
        });
        // Wat meegaat, stond klaar.
        await updateMany(tx, kind, { reservationId, ...going, preparedAt: null }, {
          preparedAt: now,
          preparedById: actorId,
        });
      } else if (check === 'klaar') {
        changed += await updateMany(
          tx,
          kind,
          { reservationId, OR: [{ preparedAt: { not: null } }, { takenAt: { not: null } }] },
          { preparedAt: null, preparedById: null, takenAt: null, takenById: null }
        );
      } else {
        changed += await updateMany(tx, kind, { reservationId, takenAt: { not: null } }, {
          takenAt: null,
          takenById: null,
        });
      }
    }
    if (on && changed > 0) {
      await writeAudit(tx, { reservationId }, {
        kind: 'NOTE',
        note: `${check === 'klaar' ? PREPARED_ALL_NOTE : TAKEN_ALL_NOTE} (${linesWord(changed)} aangevinkt)`,
        actorId,
      });
    }
    return changed;
  });

  return { ok: true, reservationId, count, message: bulkMessage(check, on, count) };
}
