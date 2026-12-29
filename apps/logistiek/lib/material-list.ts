import type { Owner } from './owner';
import type { UitleenRequesterType } from '@prisma/client';
import { collectGoQuantityLabel, latestCollectGoOrders } from '@/lib/collectgo-order';
import {
  DAY_PARTS,
  formatDateTime,
  formatDateWithPart,
  itemLocation,
  REQUESTER_TYPE_LABELS,
  startOfWeek,
  toDateInputValue,
} from '@/lib/uitleen';
import { HOLDING_FLESSERKE_LINE } from '@/lib/flesserke-decision';
import { isPickedUp } from '@/lib/logikot';

/**
 * Wat er op een materiaallijst staat, één keer (M15 uit de meeting van december
 * 2026).
 *
 * Dezelfde lijst bestaat twee keer: als afdruk in de browser (`print-sheet.tsx`)
 * en als PDF voor de hele week (`material-list-pdf.ts`). Beide lezen hun rijen
 * uit `materialListSheet`, zodat een regel die op het ene blad verschijnt, ook
 * op het andere staat; dat geldt ook voor de producten van Collect&Go (M10).
 * Puur en zonder databank: ook bruikbaar in een test.
 */

export type MaterialListReservation = {
  id: string;
  /** Van wie het materiaal is; staat als naam op het blad. Optioneel voor de tests. */
  owner?: Owner;
  /** Afgehaald of terug: dan staat alles op Klaar en Mee, zoals in Logikot. Optioneel voor de tests. */
  status?: string;
  eventName: string;
  eventLocation: string | null;
  eventStart: Date | null;
  requesterType: UitleenRequesterType;
  requesterName: string | null;
  group: { nameNl: string } | null;
  user: { name: string; email: string };
  contactName: string | null;
  contactPhone: string | null;
  pickupDate: Date;
  returnDate: Date;
  pickupPart: string | null;
  returnPart: string | null;
  memberNote: string | null;
  adminNote: string | null;
  delivery: boolean;
  deliveryNote: string | null;
  lines: Array<{
    id: string;
    itemName: string;
    quantity: number;
    note: string | null;
    adminNote: string | null;
    lineStatus: 'REQUESTED' | 'APPROVED' | 'REJECTED';
    preparedAt: Date | null;
    /** Mee in Logikot (M28); optioneel voor de tests. */
    takenAt?: Date | null;
    item: { locationShelf: string | null; locationRack: string | null };
  }>;
  /**
   * `adminNote`: de nota van Logistiek per lijn (M26); `preparedAt` en
   * `takenAt`: Klaar en Mee in Logikot (M28). Optioneel voor wie een lijst
   * zonder opbouwt (de tests).
   */
  flesserkeLines: Array<
    LineChecks & { id: string; itemName: string; quantity: number; adminNote?: string | null }
  >;
  /**
   * Artikels uit het depot van de provincie (D14). Ze staan bij het materiaal,
   * met de balie als plaats: Logistiek haalt ze op en zet ze in de loods klaar.
   * Optioneel voor wie een lijst zonder depot opbouwt (de tests).
   */
  depotLines?: Array<LineChecks & {
    id: string;
    itemName: string;
    quantity: number;
    note: string | null;
    adminNote: string | null;
    lineStatus: 'REQUESTED' | 'APPROVED' | 'REJECTED';
    warehouse: string | null;
  }>;
  /**
   * De Collect&Go-bestellingen die aan deze aanvraag hangen (M10), van nieuw
   * naar oud. Enkel wat gekoppeld is: een ordernummer waarvan de mail nog niet
   * binnen is, staat niet op het blad.
   */
  collectEnGoOrders: Array<{
    id: string;
    reservationNumber: string;
    pickupFrom: Date | null;
    lines: Array<{
      id: string;
      category: string | null;
      productName: string;
      quantity: number;
      quantityText: string | null;
      unit: 'PIECE' | 'WEIGHT';
    }>;
  }>;
};

/** Klaar en Mee van één lijn in de databank (Logikot, M28). */
export type LineChecks = { preparedAt?: Date | null; takenAt?: Date | null };

/**
 * Welke vakjes op het blad al aangevinkt staan: dezelfde regel als Logikot op
 * het scherm (`effectiveChecks` in `lib/logikot.ts`). Mee is aangetikt, of de
 * aanvraag is al afgehaald; Klaar is aangetikt, of de lijn is al Mee. Voor de
 * loods, het depot en het flesserke; Collect&Go heeft geen vinkjes per lijn.
 */
export function sheetLineChecks(line: LineChecks, status: string | undefined): { prepared: boolean; taken: boolean } {
  const taken = Boolean(line.takenAt) || (status !== undefined && isPickedUp(status));
  return { prepared: Boolean(line.preparedAt) || taken, taken };
}

/** Wat beide printroutes en de weekdownload per aanvraag nodig hebben. */
export const materialListSelect = {
  id: true,
  owner: true,
  status: true,
  eventName: true,
  eventLocation: true,
  eventStart: true,
  requesterType: true,
  requesterName: true,
  contactName: true,
  contactPhone: true,
  pickupDate: true,
  returnDate: true,
  pickupPart: true,
  returnPart: true,
  memberNote: true,
  adminNote: true,
  delivery: true,
  deliveryNote: true,
  group: { select: { nameNl: true } },
  user: { select: { name: true, email: true } },
  lines: {
    select: {
      id: true,
      itemName: true,
      quantity: true,
      note: true,
      adminNote: true,
      lineStatus: true,
      preparedAt: true,
      takenAt: true,
      item: { select: { locationShelf: true, locationRack: true } },
    },
    orderBy: { itemName: 'asc' as const },
  },
  // Wat meegaat (M26): een geweigerde lijn niet, en het toegekende aantal.
  flesserkeLines: {
    where: HOLDING_FLESSERKE_LINE,
    select: { id: true, itemName: true, quantity: true, adminNote: true, preparedAt: true, takenAt: true },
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
      preparedAt: true,
      takenAt: true,
    },
    orderBy: { itemName: 'asc' as const },
  },
  // Dezelfde bestellingen als `collectGoOrdersForReservation` op het scherm;
  // `collectGoSheetOrders` ontdubbelt ze op dezelfde manier.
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

/**
 * Een nota bij een regel, met wie ze schreef: het lid of het team (Logi). Het
 * blad zet dat er klein voor, in de kolom Notities (M27).
 */
export type SheetNote = { by: 'lid' | 'logi'; text: string };

/** De nota van het lid en die van het team bij één lijn, in die volgorde. */
export function lineNotes(note: string | null, adminNote: string | null): SheetNote[] {
  const notes: SheetNote[] = [];
  if (note) notes.push({ by: 'lid', text: note });
  if (adminNote) notes.push({ by: 'logi', text: adminNote });
  return notes;
}

export type MaterialRow = {
  id: string;
  /** Uit de loods, of uit het depot van de provincie (D14): elk een eigen kop op het blad. */
  source: 'loods' | 'depot';
  quantity: number;
  name: string;
  /** Nota van het lid en die van het team, in die volgorde. */
  notes: SheetNote[];
  /** Rek en plank, bij het depot de balie; null wanneer dat er niet is. */
  location: string | null;
  /** Al digitaal klaargezet: Klaar staat dan aangevinkt. */
  prepared: boolean;
  /** Al digitaal meegegeven (of afgehaald): Mee staat dan aangevinkt. */
  taken: boolean;
};

/** Een flesserke-lijn heeft geen nota van het lid, wel een van Logistiek (M26). */
export type FlesserkeRow = {
  id: string;
  quantity: number;
  name: string;
  notes: SheetNote[];
  prepared: boolean;
  taken: boolean;
};

/** Een product van Collect&Go: het aantal als tekst, want het kan ook "1,2 kg" zijn. */
export type CollectGoRow = { id: string; quantity: string; name: string; category: string | null };

export type CollectGoSheetOrder = {
  id: string;
  /** "Bestelling 40288042, afhalen ma 21/12 16:00" */
  label: string;
  rows: CollectGoRow[];
};

export type MaterialListSheet = {
  id: string;
  /** Kort kenmerk onderaan het blad: de laatste acht tekens van de id, in hoofdletters. */
  reference: string;
  /** Van wie het materiaal is; bepaalt de kop boven de tabel. */
  owner?: Owner;
  title: string;
  /** "di 22 december 2026 (namiddag)": het label (Afhalen, Terugbrengen) zet het blad erbij. */
  pickup: string;
  returns: string;
  facts: Array<{ label: string; value: string }>;
  material: MaterialRow[];
  flesserke: FlesserkeRow[];
  /** Onder een eigen kop: geen voorraad van Logistiek, dus ook geen flesserke (M10). */
  collectGo: CollectGoSheetOrder[];
  notes: Array<{ label: string; text: string }>;
};

function requesterLabel(reservation: MaterialListReservation): string {
  if (reservation.requesterType === 'INTERN') {
    return reservation.group?.nameNl ?? REQUESTER_TYPE_LABELS.INTERN;
  }
  return reservation.requesterName ?? REQUESTER_TYPE_LABELS[reservation.requesterType];
}

/**
 * De regels van één lijst. Wat niet toegekend is, staat er niet op: het gaat
 * niet mee (M3). Het staat wel op het scherm bij de aanvraag, met de reden.
 */
export function materialListRows(reservation: MaterialListReservation): {
  material: MaterialRow[];
  flesserke: FlesserkeRow[];
} {
  return {
    material: reservation.lines
      .filter((line) => line.lineStatus !== 'REJECTED')
      .map((line): MaterialRow => ({
        id: line.id,
        source: 'loods',
        quantity: line.quantity,
        name: line.itemName,
        notes: lineNotes(line.note, line.adminNote),
        location: itemLocation(line.item),
        ...sheetLineChecks(line, reservation.status),
      }))
      .concat(
        (reservation.depotLines ?? [])
          .filter((line) => line.lineStatus !== 'REJECTED')
          .map((line): MaterialRow => ({
            id: line.id,
            source: 'depot',
            quantity: line.quantity,
            name: line.itemName,
            notes: lineNotes(line.note, line.adminNote),
            location: line.warehouse ? `Balie ${line.warehouse}` : null,
            ...sheetLineChecks(line, reservation.status),
          }))
      ),
    flesserke: reservation.flesserkeLines.map((line) => ({
      id: line.id,
      quantity: line.quantity,
      name: line.itemName,
      notes: lineNotes(null, line.adminNote ?? null),
      ...sheetLineChecks(line, reservation.status),
    })),
  };
}

/**
 * De Collect&Go-producten van een aanvraag (M10), per bestelling. Bij een
 * tweede mail voor hetzelfde nummer enkel de nieuwste (`latestCollectGoOrders`),
 * zoals op het scherm. Geen gekoppelde bestelling: een lege lijst, en dan staat
 * er ook geen kop.
 */
export function collectGoSheetOrders(
  orders: MaterialListReservation['collectEnGoOrders']
): CollectGoSheetOrder[] {
  // Een mail zonder producten (de parser vond niets) geeft niets om klaar te
  // zetten; het scherm meldt dat wel, het blad aan het rek niet.
  return latestCollectGoOrders(orders)
    .filter((order) => order.lines.length > 0)
    .map((order) => ({
      id: order.id,
      label: [
        `Bestelling ${order.reservationNumber}`,
        order.pickupFrom ? `afhalen ${formatDateTime(order.pickupFrom)}` : null,
      ]
        .filter(Boolean)
        .join(', '),
      rows: order.lines.map((line) => ({
        id: line.id,
        quantity: collectGoQuantityLabel(line),
        name: line.productName,
        category: line.category,
      })),
    }));
}

/** Het hele blad: kop, gegevens, regels en nota's. */
export function materialListSheet(reservation: MaterialListReservation): MaterialListSheet {
  const facts: Array<{ label: string; value: string }> = [
    { label: 'Namens', value: requesterLabel(reservation) },
    { label: 'Aanvrager', value: reservation.user.name },
  ];
  if (reservation.eventLocation) facts.push({ label: 'Locatie', value: reservation.eventLocation });
  if (reservation.eventStart) facts.push({ label: 'Startuur', value: formatDateTime(reservation.eventStart) });
  if (reservation.contactName || reservation.contactPhone) {
    facts.push({
      label: 'Contact',
      value: [reservation.contactName, reservation.contactPhone].filter(Boolean).join(' · '),
    });
  }
  if (reservation.delivery) facts.push({ label: 'Levering', value: reservation.deliveryNote || 'Ja' });

  const notes: Array<{ label: string; text: string }> = [];
  if (reservation.memberNote) notes.push({ label: 'Nota van het lid', text: reservation.memberNote });
  if (reservation.adminNote) notes.push({ label: 'Nota van het team', text: reservation.adminNote });

  return {
    id: reservation.id,
    reference: reservation.id.slice(-8).toUpperCase(),
    owner: reservation.owner,
    title: reservation.eventName,
    pickup: formatDateWithPart(reservation.pickupDate, reservation.pickupPart),
    returns: formatDateWithPart(reservation.returnDate, reservation.returnPart),
    facts,
    ...materialListRows(reservation),
    collectGo: collectGoSheetOrders(reservation.collectEnGoOrders),
    notes,
  };
}

/**
 * Volgorde van de stapel: op afhaalmoment. Eerst de dag, dan het dagdeel (een
 * aanvraag zonder dagdeel eerst: die kan de hele dag), dan de naam.
 */
export function compareByPickup(
  a: Pick<MaterialListReservation, 'pickupDate' | 'pickupPart' | 'eventName'>,
  b: Pick<MaterialListReservation, 'pickupDate' | 'pickupPart' | 'eventName'>
): number {
  const part = (value: string | null) => (DAY_PARTS as readonly string[]).indexOf(value ?? '');
  return (
    a.pickupDate.getTime() - b.pickupDate.getTime() ||
    part(a.pickupPart) - part(b.pickupPart) ||
    a.eventName.localeCompare(b.eventName, 'nl-BE')
  );
}

// ---------------------------------------------------------------------------
// De week downloaden (D3)
// ---------------------------------------------------------------------------

/**
 * Hoe "Materiaallijsten van de week" downloadt, ingesteld in
 * `/beheer/instellingen`: één PDF met alle lijsten na elkaar, een zip met een
 * PDF per aanvraag, of beide (een zip met de samengevoegde PDF en de losse).
 */
export const WEEK_DOWNLOAD_FORMATS = ['PDF', 'ZIP', 'BOTH'] as const;
export type WeekDownloadFormat = (typeof WEEK_DOWNLOAD_FORMATS)[number];

/** Standaard één PDF: de browser opent hem, en printen is dan één klik. */
export const DEFAULT_WEEK_DOWNLOAD_FORMAT: WeekDownloadFormat = 'PDF';

export const WEEK_DOWNLOAD_LABELS: Record<
  WeekDownloadFormat,
  { title: string; hint: string; inSentence: string }
> = {
  PDF: {
    title: 'Eén PDF',
    inSentence: 'één PDF',
    hint: 'Alle lijsten na elkaar, elke aanvraag op een nieuw blad. Opent in de browser.',
  },
  ZIP: {
    title: 'Zip met een PDF per aanvraag',
    inSentence: 'een zip met een PDF per aanvraag',
    hint: 'Handig om één lijst door te sturen of apart af te drukken.',
  },
  BOTH: {
    title: 'Beide',
    inSentence: 'een zip met beide',
    hint: 'Een zip met de samengevoegde PDF en de losse lijsten erin.',
  },
};

export function isWeekDownloadFormat(value: unknown): value is WeekDownloadFormat {
  return typeof value === 'string' && (WEEK_DOWNLOAD_FORMATS as readonly string[]).includes(value);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * De week van een "YYYY-MM-DD" (gelijk welke dag erin), als maandag tot en met
 * zondag op UTC-middernacht, zoals `@db.Date`. Ongeldig of leeg: deze week.
 */
export function weekOf(value: string | null | undefined, now: Date = new Date()): {
  monday: Date;
  sunday: Date;
  nextMonday: Date;
} {
  const match = value ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  const parsed = match ? new Date(`${match[1]}-${match[2]}-${match[3]}T12:00:00.000Z`) : null;
  const anchor = parsed && !Number.isNaN(parsed.getTime()) ? parsed : now;
  const monday = startOfWeek(anchor);
  return {
    monday,
    sunday: new Date(monday.getTime() + 6 * DAY_MS),
    nextMonday: new Date(monday.getTime() + 7 * DAY_MS),
  };
}

/**
 * Een bestandsnaam zonder tekens die een besturingssysteem weigert. Accenten
 * blijven: de zip bewaart namen in UTF-8.
 */
export function safeFileName(value: string): string {
  const cleaned = value
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .trim();
  return cleaned || 'lijst';
}

/** "materiaallijsten-2026-12-21" voor de week die op die maandag begint. */
export function weekFileStem(monday: Date): string {
  return `materiaallijsten-${toDateInputValue(monday)}`;
}
