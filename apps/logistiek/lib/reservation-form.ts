import { OWNER_COPY, type Owner } from './owner';
import 'server-only';

import { prisma } from '@vtk/db';
import {
  DAY_PARTS,
  formatDateOnly,
  parseDateOnly,
  parseNotifyEmails,
  todayDateOnly,
  type ReservationLineInput,
} from './uitleen';
import { FORM_MESSAGES } from './form-messages';
import type { LogistiekLocale } from './i18n-shared';
import { isQuantityLine, list, str } from './action-input';
import { depotQuantityProblem } from './depot';

type DayPart = (typeof DAY_PARTS)[number];

/** Een dagdeel uit het formulier, of null wanneer het leeg of onzin is. */
function parseDayPart(value: string | undefined): DayPart | null {
  const trimmed = str(value).trim();
  return DAY_PARTS.includes(trimmed as DayPart) ? (trimmed as DayPart) : null;
}

/** Max lengte van een uitleenperiode; langere aanvragen verlopen via e-mail. */
export const MAX_RESERVATION_DAYS = 14;
export const MAX_NOTE_LENGTH = 1000;
const FIELD_MAX = 300;

export type ReservationFormInput = {
  requesterType: string;
  groupId?: string | null;
  requesterName?: string;
  eventName: string;
  eventLocation?: string;
  eventStart?: string; // datetime-local
  expectedAttendance?: string;
  contactName?: string;
  contactPhone?: string;
  delivery?: boolean;
  deliveryNote?: string;
  pickupDate: string;
  returnDate: string;
  pickupPart?: string;
  returnPart?: string;
  /** Koepel-evenement (A8); `createEvent` maakt er een van de eventvelden. */
  eventId?: string | null;
  createEvent?: boolean;
  notifyEmail?: string;
  /**
   * Collect&Go-ordernummer (M10). Leest `buildReservationData` niet: enkel de
   * acties van het lid zetten het (`parseCollectGoOrderField`), zodat een
   * teambewerking het nooit wist.
   */
  collectGoOrderNumber?: string;
  note?: string;
  lines: ReservationLineInput[];
  flesserkeLines?: ReservationLineInput[];
  /**
   * Artikels uit het depot van de provincie (D14, D15); `itemId` is de id van
   * `ProvincieItem`. In dezelfde aanvraag als het materiaal van de loods.
   */
  depotLines?: ReservationLineInput[];
};

export type ReservationLineCreate = {
  itemId: string;
  itemName: string;
  quantity: number;
  /** Wat het lid vroeg (M5); bij indienen en bij een bewerking door het lid gelijk aan `quantity`. */
  requestedQuantity: number;
  unitPriceCents: number;
  unitDepositCents: number;
  note: string | null;
};

export type FlesserkeLineCreate = {
  flesserkeItemId: string;
  itemName: string;
  quantity: number;
  /** Wat het lid vroeg (M26); bij indienen en bij een bewerking door het lid gelijk aan `quantity`. */
  requestedQuantity: number;
};

export type DepotLineCreate = {
  provincieItemId: string;
  itemName: string;
  rentMagicId: string;
  quantity: number;
  requestedQuantity: number;
  note: string | null;
};

export type ReservationScalars = {
  requesterType: 'INTERN' | 'WERKGROEP' | 'EXTERN';
  groupId: string | null;
  requesterName: string | null;
  eventName: string;
  eventLocation: string | null;
  eventStart: Date | null;
  expectedAttendance: number | null;
  contactName: string | null;
  contactPhone: string | null;
  delivery: boolean;
  deliveryNote: string | null;
  pickupDate: Date;
  returnDate: Date;
  pickupPart: DayPart | null;
  returnPart: DayPart | null;
  notifyEmail: string | null;
  memberNote: string | null;
  totalPriceCents: number;
  totalDepositCents: number;
};

/**
 * "YYYY-MM-DDTHH:mm" uit een datetime-local-input, gelezen als Belgische
 * wall-clock tijd en omgezet naar een absoluut tijdstip.
 */
export function parseBrusselsDateTime(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const asUtc = new Date(`${value}:00.000Z`);
  if (Number.isNaN(asUtc.getTime())) return null;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(formatter.formatToParts(asUtc).map((part) => [part.type, part.value]));
  const brusselsAsUtc = new Date(
    `${parts.year}-${parts.month}-${parts.day}T${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}:00.000Z`
  );
  const offsetMs = brusselsAsUtc.getTime() - asUtc.getTime();
  return new Date(asUtc.getTime() - offsetMs);
}

/**
 * B4: een afhaaldatum na de start van het evenement, bij een aanvraag van een lid.
 *
 * Dat is bijna altijd een tikfout (de maand van het evenement in plaats van de
 * dag ervoor), en het team vond hem pas bij het afwijzen. Het startmoment komt
 * uit het formulier; staat dat leeg en hangt de aanvraag aan een bestaand
 * evenement, dan uit dat evenement. Afhalen op de dag zelf mag. Een
 * terugbrengdatum voor het einde houden we bewust niet tegen: wie enkel de
 * opbouw nodig heeft, brengt eerder terug.
 */
async function pickupAfterEventError(
  pickupDate: Date,
  eventStart: Date | null,
  input: Pick<ReservationFormInput, 'eventId' | 'createEvent'>,
  locale: LogistiekLocale
): Promise<string | null> {
  let start = eventStart;
  const chosenEvent = str(input.eventId).trim();
  if (!start && chosenEvent && input.createEvent !== true) {
    const event = await prisma.uitleenEvent.findUnique({
      where: { id: chosenEvent },
      select: { startAt: true },
    });
    start = event?.startAt ?? null;
  }
  if (!start) return null;
  // De Belgische kalenderdag van het startmoment, als datum zonder uur.
  const startDay = todayDateOnly(start);
  if (pickupDate <= startDay) return null;
  return FORM_MESSAGES[locale].pickupAfterEvent(
    formatDateOnly(pickupDate, locale),
    formatDateOnly(startDay, locale)
  );
}

/**
 * Valideert het aanvraagformulier en normaliseert het naar de scalaire
 * reservatievelden + lijnen. Gedeeld door lid-aanmaken/bewerken en team-bewerken.
 * `allowedGroupIds` beperkt de INTERN-postkeuze; geef `null` om elke post toe te
 * laten (team-context).
 */
export async function buildReservationData(
  input: ReservationFormInput,
  allowedGroupIds: string[] | null,
  /** De taal van de foutmeldingen; het beheer geeft niets mee en blijft Nederlands. */
  locale: LogistiekLocale = 'nl',
  options: {
    /**
     * Lijnen die op de aanvraag blijven staan zonder dat ze in `input` zitten:
     * depotlijnen die al besteld zijn (een bewerking door het lid), of alle
     * depotlijnen (een teambewerking, die ze niet aanraakt). Met zulke lijnen
     * mag de rest leeg zijn.
     */
    keptLineCount?: number;
    /**
     * Van wie het materiaal is. Bij het Theokot bestaat de aanvraag enkel uit
     * eigen items: geen depot, geen flesserke en geen levering, ook niet wanneer
     * iemand ze meestuurt.
     */
    owner?: Owner;
  } = {}
): Promise<
  | { ok: false; error: string }
  | {
      ok: true;
      scalars: ReservationScalars;
      lineCreates: ReservationLineCreate[];
      flesserkeLineCreates: FlesserkeLineCreate[];
      depotLineCreates: DepotLineCreate[];
    }
> {
  const m = FORM_MESSAGES[locale];
  const owner = options.owner ?? 'LOGISTIEK';
  const theokot = owner === 'THEOKOT';
  const eventName = str(input.eventName).trim();
  if (!eventName) return { ok: false, error: m.nameActivity };

  const requesterType = input.requesterType;
  if (requesterType !== 'INTERN' && requesterType !== 'WERKGROEP' && requesterType !== 'EXTERN') {
    return { ok: false, error: m.chooseRequester };
  }
  if (theokot && requesterType === 'EXTERN') return { ok: false, error: m.theokotInternal };
  let groupId: string | null = null;
  let requesterName: string | null = null;
  if (requesterType === 'INTERN') {
    const chosen = str(input.groupId).trim();
    if (!chosen) return { ok: false, error: m.choosePost };
    if (allowedGroupIds !== null && !allowedGroupIds.includes(chosen)) {
      return { ok: false, error: m.notYourPost };
    }
    groupId = chosen;
  } else {
    requesterName = str(input.requesterName).trim();
    if (!requesterName) {
      return {
        ok: false,
        error:
          requesterType === 'WERKGROEP'
            ? 'Geef de naam van de werkgroep of jaarwerking.'
            : 'Geef de naam van de aanvrager.',
      };
    }
  }

  const pickupDate = parseDateOnly(input.pickupDate);
  const returnDate = parseDateOnly(input.returnDate);
  if (!pickupDate || !returnDate) return { ok: false, error: m.chooseDates };
  if (pickupDate < todayDateOnly()) return { ok: false, error: m.pickupInPast };
  if (returnDate < pickupDate) {
    return { ok: false, error: m.returnBeforePickup };
  }
  const days = (returnDate.getTime() - pickupDate.getTime()) / (24 * 60 * 60 * 1000) + 1;
  if (days > MAX_RESERVATION_DAYS) {
    return {
      ok: false,
      error: m.reservationTooLong(MAX_RESERVATION_DAYS, OWNER_COPY[owner].mail),
    };
  }

  let expectedAttendance: number | null = null;
  if (input.expectedAttendance && str(input.expectedAttendance).trim() !== '') {
    const parsed = Number.parseInt(input.expectedAttendance, 10);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return { ok: false, error: m.attendancePositive };
    }
    expectedAttendance = parsed;
  }

  const eventStart = input.eventStart ? parseBrusselsDateTime(input.eventStart) : null;
  if (input.eventStart && !eventStart) {
    return { ok: false, error: m.eventStartInvalid };
  }
  // Enkel bij het lid (`allowedGroupIds` gezet). Het team zet een afhaling soms
  // bewust na de start ("een dag later afhalen, de walkietalkies komen pas
  // terug"), en een teambewerking die daarop strandt, kan dan niets meer aan
  // de aanvraag wijzigen.
  if (allowedGroupIds !== null) {
    const pickupAfterEvent = await pickupAfterEventError(pickupDate, eventStart, input, locale);
    if (pickupAfterEvent) return { ok: false, error: pickupAfterEvent };
  }

  // Meerdere adressen mogen, gescheiden door een komma: een werkgroep heeft
  // vaak zowel een gedeelde mailbox als een verantwoordelijke die meeleest.
  const notifyEmails = parseNotifyEmails(str(input.notifyEmail));
  if (notifyEmails === null) {
    return {
      ok: false,
      error:
        'Een van de extra e-mailadressen ziet er niet uit als een adres. Splits meerdere adressen met een komma.',
    };
  }
  const notifyEmail = notifyEmails.join(', ');

  const lines = list(input.lines).filter(isQuantityLine);
  const itemIds = lines.map((line) => line.itemId);
  if (new Set(itemIds).size !== itemIds.length) {
    return { ok: false, error: m.itemTwice };
  }

  const items = itemIds.length
    ? await prisma.uitleenItem.findMany({ where: { id: { in: itemIds }, active: true, owner } })
    : [];
  if (items.length !== itemIds.length) {
    return { ok: false, error: m.itemGone };
  }
  const byId = new Map(items.map((item) => [item.id, item]));

  for (const line of lines) {
    const item = byId.get(line.itemId)!;
    if (line.quantity > item.quantity) {
      return { ok: false, error: m.itemAvailable(item.name, item.quantity) };
    }
  }

  // Flesserke (verbruiksgoederen) enkel voor interne werking.
  const flesserkeInput = theokot ? [] : list(input.flesserkeLines).filter(isQuantityLine);
  if (flesserkeInput.length > 0 && requesterType === 'EXTERN') {
    return { ok: false, error: m.flesserkeInternal };
  }
  const flesserkeIds = flesserkeInput.map((l) => l.itemId);
  if (new Set(flesserkeIds).size !== flesserkeIds.length) {
    return { ok: false, error: m.flesserkeTwice };
  }
  const flesserkeItems = flesserkeIds.length
    ? await prisma.uitleenFlesserkeItem.findMany({ where: { id: { in: flesserkeIds }, active: true } })
    : [];
  if (flesserkeItems.length !== flesserkeIds.length) {
    return { ok: false, error: m.flesserkeGone };
  }
  const flesserkeById = new Map(flesserkeItems.map((i) => [i.id, i]));
  for (const line of flesserkeInput) {
    const item = flesserkeById.get(line.itemId)!;
    if (line.quantity > item.quantity) {
      return { ok: false, error: m.flesserkeStock(item.name, item.quantity) };
    }
  }

  // Het depot van de provincie (D14): de hele catalogus, zolang een artikel er
  // nog in staat, en net als flesserke niet voor externen. Ook wanneer een
  // externe ze rechtstreeks meestuurt: het formulier toont hem die bron niet,
  // maar dat houdt niemand tegen.
  const depotInput = theokot ? [] : list(input.depotLines).filter(isQuantityLine);
  if (depotInput.length > 0 && requesterType === 'EXTERN') {
    return { ok: false, error: m.depotInternal };
  }
  const depotIds = depotInput.map((line) => line.itemId);
  if (new Set(depotIds).size !== depotIds.length) {
    return { ok: false, error: m.depotTwice };
  }
  const depotItems = depotIds.length
    ? await prisma.provincieItem.findMany({
        where: { id: { in: depotIds }, missingSince: null },
        select: { id: true, name: true, rentMagicId: true, maxPerCustomer: true },
      })
    : [];
  if (depotItems.length !== depotIds.length) {
    return { ok: false, error: m.depotGone };
  }
  const depotById = new Map(depotItems.map((item) => [item.id, item]));
  for (const line of depotInput) {
    const item = depotById.get(line.itemId)!;
    if (depotQuantityProblem(line.quantity, item.maxPerCustomer) === 'MAX') {
      return { ok: false, error: m.depotMax(item.name, item.maxPerCustomer!) };
    }
  }

  if (
    lines.length === 0 &&
    flesserkeInput.length === 0 &&
    depotInput.length === 0 &&
    (options.keptLineCount ?? 0) === 0
  ) {
    return { ok: false, error: m.chooseOneItem };
  }

  let totalPriceCents = 0;
  let totalDepositCents = 0;
  const lineCreates: ReservationLineCreate[] = lines.map((line) => {
    const item = byId.get(line.itemId)!;
    totalPriceCents += item.priceCents * line.quantity;
    totalDepositCents += item.depositCents * line.quantity;
    return {
      itemId: item.id,
      itemName: item.name,
      quantity: line.quantity,
      requestedQuantity: line.quantity,
      unitPriceCents: item.priceCents,
      unitDepositCents: item.depositCents,
      note: str(line.note).trim().slice(0, FIELD_MAX) || null,
    };
  });

  const flesserkeLineCreates: FlesserkeLineCreate[] = flesserkeInput.map((line) => ({
    flesserkeItemId: line.itemId,
    itemName: flesserkeById.get(line.itemId)!.name,
    quantity: line.quantity,
    requestedQuantity: line.quantity,
  }));

  const depotLineCreates: DepotLineCreate[] = depotInput.map((line) => {
    const item = depotById.get(line.itemId)!;
    return {
      provincieItemId: item.id,
      itemName: item.name,
      rentMagicId: item.rentMagicId,
      quantity: line.quantity,
      requestedQuantity: line.quantity,
      note: str(line.note).trim().slice(0, FIELD_MAX) || null,
    };
  });

  const trim = (v?: string) => str(v).trim().slice(0, FIELD_MAX) || null;

  return {
    ok: true,
    scalars: {
      requesterType,
      groupId,
      requesterName,
      eventName: eventName.slice(0, FIELD_MAX),
      eventLocation: trim(input.eventLocation),
      eventStart,
      expectedAttendance,
      contactName: trim(input.contactName),
      contactPhone: trim(input.contactPhone),
      delivery: !theokot && Boolean(input.delivery),
      deliveryNote: !theokot && Boolean(input.delivery) ? trim(input.deliveryNote) : null,
      pickupDate,
      returnDate,
      pickupPart: parseDayPart(input.pickupPart),
      returnPart: parseDayPart(input.returnPart),
      notifyEmail: notifyEmail ? notifyEmail.slice(0, FIELD_MAX) : null,
      memberNote: input.note && str(input.note).trim() ? str(input.note).trim().slice(0, MAX_NOTE_LENGTH) : null,
      totalPriceCents,
      totalDepositCents,
    },
    lineCreates,
    flesserkeLineCreates,
    depotLineCreates,
  };
}
