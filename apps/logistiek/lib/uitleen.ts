import type {
  CollectEnGoOrderStatus,
  UitleenPricingMode,
  UitleenRequesterType,
  UitleenReservationStatus,
  UitleenTransportBookingStatus,
  UitleenTransportNoteVisibility,
} from '@prisma/client';
import type { LogistiekLocale } from './i18n-shared';
import { memberFlesserkeLines, type GrantedLine } from './flesserke-decision';

/**
 * De soorten aanvragen die elk hun eigen meldingsadres(sen) hebben (M1).
 *
 * Hier en niet in `lib/uitleen-server.ts`: het instellingenscherm is een
 * client-component, en dat bestand draagt `import 'server-only'`. Een constante
 * daaruit importeren laat de hele pagina omvallen met "You're importing a module
 * that depends on server-only". Zie dezelfde comment bij `kalender-kinds.ts`.
 */
export const NOTIFY_KINDS = ['materiaal', 'flesserke', 'transport'] as const;

export type NotifyKind = (typeof NOTIFY_KINDS)[number];

export type LogistiekNotifyEmails = Record<NotifyKind, string[]>;

/**
 * Wie er verwittigd wordt wanneer Logistiek een rit aan een post doorgeeft
 * (F4.8b).
 *
 * Tot september 2026 mailde dat onvoorwaardelijk de verantwoordelijken van die
 * post. Sinds /ritten de doorgegeven ritten toont, is die mail voor Logistiek
 * een dubbel bericht geworden, en veertien posten met elk twee verantwoordelijken
 * maken van een gewone planningsdag een mailstorm. Vandaar een keuze, met
 * **niemand** als standaard: de postlijst op /ritten is de melding geworden.
 *
 * Hier en niet in `lib/uitleen-server.ts`: het instellingenscherm is een
 * client-component. Zie de comment bij `NOTIFY_KINDS`.
 */
export const TRIP_HANDOVER_MODES = ['NIEMAND', 'LEADS', 'POSTADRES', 'ADRES'] as const;

export type TripHandoverMode = (typeof TRIP_HANDOVER_MODES)[number];

export type TripHandoverNotify = {
  mode: TripHandoverMode;
  /** Enkel bij `ADRES`: het vaste adres. Leeg bij de rest. */
  email: string;
};

export function isTripHandoverMode(value: unknown): value is TripHandoverMode {
  return TRIP_HANDOVER_MODES.includes(value as TripHandoverMode);
}


/**
 * Wat er gebeurd is met de melding over een doorgegeven rit (F4.8b).
 *
 * Geeft terug wat er **echt** gebeurd is en niet enkel een aantal: "0 verstuurd"
 * kan drie dingen betekenen die elk iets anders van het team vragen. Een post
 * zonder verantwoordelijke of zonder postadres verwittig je zelf; een mail die
 * niet vertrok, is meestal de mailserver; en bij `NIEMAND` is er niets
 * misgegaan. Ze allemaal als "geen verantwoordelijke" melden, stuurde het team
 * achter de verkeerde oorzaak aan.
 *
 * Hier en niet in `lib/uitleen-mail.ts`: `handoverNote` hieronder is de tekst
 * die het team te zien krijgt, en die hoort in een test te staan en niet in een
 * server-only module. Zie de comment bij `NOTIFY_KINDS`.
 */
export type TripHandoverOutcome =
  /** De instelling staat op "niemand"; de postlijst op /ritten is de melding. */
  | { mode: 'NIEMAND' }
  /** `leads: null`: het liep mis en we weten niet hoeveel er waren. */
  | { mode: 'LEADS'; leads: number | null; sent: number }
  /** `address: null`: deze post heeft geen eigen adres in de mailinglijsten. */
  | { mode: 'POSTADRES'; address: string | null; sent: number }
  | { mode: 'ADRES'; address: string; sent: number }
  /** Er liep iets mis en we weten niet of er iets vertrok. */
  | { mode: 'MISLUKT' };

/**
 * De zin achter "ingepland" of "doorgegeven", over de melding naar de post.
 *
 * Elk van de uitkomsten hierboven krijgt zijn eigen zin, en enkel wat nog iets
 * van het team vraagt is een waarschuwing (die blijft staan tot ze weggeklikt
 * wordt). "Niemand" is dus géén waarschuwing: dat is de bedoeling, en de zin
 * zegt in de plaats waar de post de rit dan wél ziet.
 */
export function handoverNote(
  groupName: string,
  outcome: TripHandoverOutcome
): { message: string; warning: boolean } {
  const given = `Doorgegeven aan ${groupName}`;
  switch (outcome.mode) {
    case 'NIEMAND':
      // Geen mail is hier de bedoeling en geen storing (F4.8b), dus ook geen
      // waarschuwing. De melding zegt wel wáár de post het dan ziet, anders
      // leest "doorgegeven" als "en nu?".
      return {
        warning: false,
        message: `${given}; de rit staat bij hen onder "Ritten van mijn post". Er vertrok geen mail (zie instellingen).`,
      };
    case 'LEADS':
      if (outcome.leads === 0) {
        return {
          warning: true,
          message: `${given}, maar die post heeft dit werkingsjaar geen verantwoordelijke; er vertrok geen mail. Verwittig hen zelf.`,
        };
      }
      if (outcome.leads === null || outcome.sent === 0) {
        return {
          warning: true,
          message: `${given}, maar de mail naar de verantwoordelijken vertrok niet. Verwittig hen zelf, en kijk de mailinstellingen na.`,
        };
      }
      // "kregen" en niet "kreegen": dat stond er, en een melding die het team
      // elke planningsdag leest, is de verkeerde plek voor een tikfout.
      return {
        warning: false,
        message:
          outcome.sent === 1
            ? `${given}; de verantwoordelijke kreeg een mail om een chauffeur aan te duiden.`
            : `${given}; de verantwoordelijken kregen een mail om een chauffeur aan te duiden.`,
      };
    case 'POSTADRES':
      if (outcome.address === null) {
        return {
          warning: true,
          message: `${given}, maar die post heeft geen eigen adres in de mailinglijsten; er vertrok geen mail. Verwittig hen zelf, of kies een andere melding in de instellingen.`,
        };
      }
      if (outcome.sent === 0) {
        return {
          warning: true,
          message: `${given}, maar de mail naar ${outcome.address} vertrok niet. Verwittig hen zelf, en kijk de mailinstellingen na.`,
        };
      }
      return {
        warning: false,
        message: `${given}; ${outcome.address} kreeg een mail om een chauffeur aan te duiden.`,
      };
    case 'ADRES':
      if (outcome.sent === 0) {
        return {
          warning: true,
          message: `${given}, maar de mail naar ${outcome.address} vertrok niet. Verwittig hen zelf, en kijk de mailinstellingen na.`,
        };
      }
      return {
        warning: false,
        message: `${given}; ${outcome.address} kreeg een mail om een chauffeur aan te duiden.`,
      };
    case 'MISLUKT':
      return {
        warning: true,
        message: `${given}, maar we weten niet of de melding vertrok. Verwittig hen zelf, en kijk de mailinstellingen na.`,
      };
  }
}

/**
 * Meerdere ritten in één keer doorgegeven (heen en terug, of twee voertuigen):
 * één melding in plaats van vier.
 *
 * Ze gaan naar dezelfde post met dezelfde instelling, dus de manier is overal
 * dezelfde; wat verschilt is of het gelukt is. Het slechtste geval wint, want
 * dat is het geval waar het team iets mee moet.
 */
export function mergeHandover(outcomes: TripHandoverOutcome[]): TripHandoverOutcome {
  if (outcomes.length === 0) return { mode: 'NIEMAND' };
  if (outcomes.some((outcome) => outcome.mode === 'MISLUKT')) return { mode: 'MISLUKT' };
  const first = outcomes[0];
  const sent = outcomes.reduce(
    (total, outcome) => total + ('sent' in outcome ? outcome.sent : 0),
    0
  );
  switch (first.mode) {
    // Hierboven al afgevangen; TypeScript weet dat niet van een `.some()`.
    case 'MISLUKT':
    case 'NIEMAND':
      return { mode: first.mode };
    case 'LEADS': {
      // Het onbekende geval wint: weten we het van één rit niet, dan weten we
      // het van deze post niet.
      const leads = outcomes.reduce<number | null>(
        (worst, outcome) =>
          worst === null || outcome.mode !== 'LEADS' || outcome.leads === null
            ? null
            : Math.min(worst, outcome.leads),
        first.leads
      );
      return { mode: 'LEADS', leads, sent };
    }
    case 'POSTADRES': {
      // Eén rit zonder adres betekent geen adres: het is dezelfde post.
      const missing = outcomes.some(
        (outcome) => outcome.mode === 'POSTADRES' && outcome.address === null
      );
      return { mode: 'POSTADRES', address: missing ? null : first.address, sent };
    }
    case 'ADRES':
      return { mode: 'ADRES', address: first.address, sent };
  }
}

/**
 * Hoeveel bijrijders er op een rit passen (V2). Een grens tegen tikfouten en
 * tegen een formulier dat oneindig groeit, geen beleid: in de kar passen er twee
 * naast de chauffeur, en wie er meer meeneemt, schrijft dat in de nota.
 *
 * Hier en niet in `lib/transport-form.ts`: dat bestand is `server-only`, en het
 * aanvraagformulier is een client-component. Zie de comment bij `NOTIFY_KINDS`.
 */
export const MAX_HELPERS = 4;

export function formatEuro(cents: number): string {
  const euros = Math.floor(Math.abs(cents) / 100);
  const rest = Math.abs(cents) % 100;
  const sign = cents < 0 ? '-' : '';
  return `${sign}€ ${euros},${rest.toString().padStart(2, '0')}`;
}

/** Prijs die nog niet gekend kan zijn (per-km voor de rit): toon een placeholder. */
export function formatPriceCents(
  cents: number | null | undefined,
  locale: LogistiekLocale = 'nl'
): string {
  if (cents != null) return formatEuro(cents);
  return locale === 'en' ? 'To be determined' : 'Nog te bepalen';
}

/**
 * Waar een item in de loods ligt, als één regel ("2R · A1"). Enkel voor het team:
 * schap en rek zijn achter `logistiek.manage` verborgen (zie M6 en
 * docs/design-decisions.md).
 */
export function itemLocation(item: {
  locationShelf: string | null;
  locationRack: string | null;
}): string | null {
  const parts = [item.locationShelf, item.locationRack]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Ziet dit eruit als een e-mailadres? Bewust minimaal: het adres wordt enkel in
 * kopie gezet, en een strengere regex weigert vroeg of laat een geldig adres.
 * Of het bestaat, weten we pas als de mailserver het aanneemt.
 */
export function isEmailish(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/**
 * De adressen uit het veld "extra adres dat op de hoogte blijft", gesplitst op
 * komma of puntkomma.
 *
 * Eén werkgroep heeft vaak meer dan één mailbox die moet meelezen (de
 * werkgroepmailbox én de verantwoordelijke), en dat paste niet in één veld.
 * Geeft `null` zodra er één adres tussen staat dat geen adres is: half
 * verzenden en de rest stil laten vallen, is erger dan een foutmelding, want
 * dan denkt de aanvrager dat iedereen meeleest.
 *
 * Dubbels vallen weg (hoofdletterongevoelig), zodat niemand twee keer dezelfde
 * mail krijgt.
 */
export function parseNotifyEmails(value: string): string[] | null {
  const parts = value
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.some((part) => !isEmailish(part))) return null;
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(part);
  }
  return unique;
}

/**
 * "YYYY-MM-DD" uit een date-input naar een Date op UTC-middernacht, zoals
 * Prisma `@db.Date`-kolommen ze bewaart. Ongeldige input geeft null.
 */
export function parseDateOnly(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) return null;
  return date;
}

/** Vandaag als date-only (UTC-middernacht), voor vergelijkingen met @db.Date. */
export function todayDateOnly(now: Date = new Date()): Date {
  // Belgische wall-clock datum, onafhankelijk van de server-timezone.
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return new Date(`${formatter.format(now)}T00:00:00.000Z`);
}

/**
 * De maandag van de week waarin dit moment valt, als date-only (UTC-middernacht,
 * zoals `todayDateOnly`). Belgische wall-clock, dus een rit van zondagavond
 * 23:00 hoort nog bij die week en niet bij de volgende.
 */
export function startOfWeek(date: Date = new Date()): Date {
  const day = todayDateOnly(date);
  const weekday = (day.getUTCDay() + 6) % 7; // maandag = 0
  return new Date(day.getTime() - weekday * 24 * 60 * 60 * 1000);
}

/**
 * De week die "Wanneer kan ik rijden" opent zonder `?week=`. Tot en met
 * donderdag is dat deze week; vanaf vrijdag (Belgische dag) de volgende, want
 * dan geven de karchauffeurs hun beschikbaarheid voor die week door.
 */
export function availabilityDefaultWeek(now: Date = new Date()): Date {
  const monday = startOfWeek(now);
  const weekday = (todayDateOnly(now).getUTCDay() + 6) % 7; // maandag = 0
  return weekday >= 4 ? new Date(monday.getTime() + 7 * 24 * 60 * 60 * 1000) : monday;
}

/**
 * ISO-weeknummer (maandag als eerste dag, week 1 bevat 4 januari). Voor de titel
 * van het weekoverzicht: "week 38" zegt Logistiek meer dan een datumbereik.
 */
export function isoWeekNumber(date: Date): number {
  const thursday = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
  // Naar de donderdag van deze week: die bepaalt in welk jaar de week valt.
  thursday.setUTCDate(thursday.getUTCDate() - ((thursday.getUTCDay() + 6) % 7) + 3);
  const firstThursday = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3);
  return 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * 24 * 60 * 60 * 1000));
}

export function formatDateOnly(date: Date, locale: LogistiekLocale = 'nl'): string {
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'nl-BE', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

/**
 * Evenementen klaarmaken voor de keuzelijst in het aanvraagformulier: de datum
 * wordt hier al tekst. De picker is een client component, en een `Date` die de
 * grens over gaat, komt daar als string aan; ze dan pas formatteren zou de
 * server-timezone gebruiken in plaats van de Belgische.
 */
export function eventOptions(
  events: Array<{
    id: string;
    name: string;
    startAt: Date | null;
    groupName: string | null;
    own?: boolean;
  }>,
  locale: LogistiekLocale = 'nl'
): Array<{
  id: string;
  name: string;
  startAt: string | null;
  groupName: string | null;
  own: boolean;
}> {
  return events.map((event) => ({
    id: event.id,
    name: event.name,
    groupName: event.groupName,
    startAt: event.startAt ? formatDateOnly(event.startAt, locale) : null,
    own: event.own ?? false,
  }));
}

export type ChangeSnapshot = {
  pickupDate: Date;
  returnDate: Date;
  /** Dagdeel, wanneer de aanvraag er een heeft; zie M12. */
  pickupPart?: string | null;
  returnPart?: string | null;
  lines: Array<{ itemName: string; quantity: number }>;
};

/**
 * Wat er precies veranderde aan een aanvraag, in mensentaal.
 *
 * "3 materiaallijnen na de wijziging" staat in de historiek maar zegt de
 * aanvrager niets: hij weet niet wat er stond. Deze regels gaan zowel naar de
 * historiek (A6) als naar de mail (A9), en zijn de reden dat die mail bruikbaar
 * is: "Tafel: 5 → 3" is een bericht, "aanvraag gewijzigd" is een raadsel.
 *
 * Bewust op naam en niet op item-id: de lijnen bewaren de naam op het moment van
 * aanvragen (`itemName`), en dat is ook wat de aanvrager gelezen heeft.
 */
export function describeReservationChanges(
  before: ChangeSnapshot,
  after: ChangeSnapshot,
  locale: LogistiekLocale = 'nl'
): string[] {
  const en = locale === 'en';
  const changes: string[] = [];

  // Datum en dagdeel samen: "za 12 september 2026 (namiddag) → zo 13 september
  // 2026 (voormiddag)". Enkel het dagdeel wijzigen is ook een wijziging, want
  // daar plant iemand zijn shift op.
  const sameMoment = (a: Date, b: Date, partA?: string | null, partB?: string | null) =>
    a.getTime() === b.getTime() && (partA ?? null) === (partB ?? null);
  if (!sameMoment(before.pickupDate, after.pickupDate, before.pickupPart, after.pickupPart)) {
    changes.push(
      `${en ? 'Pickup' : 'Afhalen'}: ${formatDateWithPart(before.pickupDate, before.pickupPart, locale)} → ${formatDateWithPart(after.pickupDate, after.pickupPart, locale)}`
    );
  }
  if (!sameMoment(before.returnDate, after.returnDate, before.returnPart, after.returnPart)) {
    changes.push(
      `${en ? 'Return' : 'Terugbrengen'}: ${formatDateWithPart(before.returnDate, before.returnPart, locale)} → ${formatDateWithPart(after.returnDate, after.returnPart, locale)}`
    );
  }

  const sum = (lines: ChangeSnapshot['lines']) => {
    const totals = new Map<string, number>();
    for (const line of lines) {
      totals.set(line.itemName, (totals.get(line.itemName) ?? 0) + line.quantity);
    }
    return totals;
  };
  const oldLines = sum(before.lines);
  const newLines = sum(after.lines);

  for (const [name, quantity] of newLines) {
    const previous = oldLines.get(name);
    if (previous === undefined) {
      changes.push(`${name}: ${en ? 'added' : 'toegevoegd'} (${quantity})`);
    } else if (previous !== quantity) {
      changes.push(`${name}: ${previous} → ${quantity}`);
    }
  }
  for (const [name] of oldLines) {
    if (!newLines.has(name)) changes.push(`${name}: ${en ? 'removed' : 'verwijderd'}`);
  }

  return changes;
}

/**
 * Compacte periode: "1 tot 30 augustus 2026", "1 augustus tot 3 september 2026"
 * of twee volledige datums wanneer het jaar verschilt. Voor koppen boven een
 * lijst, waar twee volledige datums naast elkaar te veel ruis geven.
 */
export function formatDateRange(from: Date, to: Date, locale: LogistiekLocale = 'nl'): string {
  const tag = locale === 'en' ? 'en-GB' : 'nl-BE';
  const part = (date: Date, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(tag, { timeZone: 'UTC', ...opts }).format(date);
  const joiner = locale === 'en' ? 'to' : 'tot';

  const sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  const sameMonth = sameYear && from.getUTCMonth() === to.getUTCMonth();

  if (sameMonth) {
    return `${part(from, { day: 'numeric' })} ${joiner} ${part(to, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  }
  if (sameYear) {
    return `${part(from, { day: 'numeric', month: 'long' })} ${joiner} ${part(to, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  }
  const full = { day: 'numeric', month: 'long', year: 'numeric' } as const;
  return `${part(from, full)} ${joiner} ${part(to, full)}`;
}

/** Date (@db.Date, UTC-middernacht) naar de "YYYY-MM-DD"-waarde van een date-input. */
export function toDateInputValue(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** Date naar de "YYYY-MM-DDTHH:mm"-waarde van een datetime-local-input (Brussel). */
export function toDatetimeLocalValue(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
}

/** De "YYYY-MM-DD" van een moment in Belgische tijd, voor een `type="date"`. */
export function toBrusselsDateValue(date: Date): string {
  return toDatetimeLocalValue(date).slice(0, 10);
}

/** Het "HH:mm" van een moment in Belgische tijd, voor een `type="time"`. */
export function toBrusselsTimeValue(date: Date): string {
  return toDatetimeLocalValue(date).slice(11);
}

/**
 * Het startmoment van een evenement in woorden, met of zonder uur (E2).
 *
 * Een evenement waarvan het uur nog niet gekend is, staat als middernacht in de
 * databank; "om 00:00" tonen zou een uur beweren dat niemand ingaf.
 */
export function formatEventMoment(
  event: { startAt: Date | null; startTimeKnown: boolean; endAt?: Date | null },
  locale: LogistiekLocale = 'nl'
): string | null {
  if (!event.startAt) return null;
  const start = event.startTimeKnown
    ? formatDateTime(event.startAt, locale)
    : formatBrusselsDay(event.startAt, locale);
  if (!event.endAt) return start;
  const sameDay = toBrusselsDateValue(event.startAt) === toBrusselsDateValue(event.endAt);
  const end = sameDay
    ? formatBrusselsTime(event.endAt, locale)
    : formatBrusselsDay(event.endAt, locale);
  return `${start} ${locale === 'en' ? 'to' : 'tot'} ${end}`;
}

/**
 * De dag van een echt tijdstip, in Belgische tijd.
 *
 * Niet `formatDateOnly`: die leest bewust in UTC, want ze dient voor
 * `@db.Date`-kolommen die als UTC-middernacht bewaard worden. Een evenement dat
 * op 15 oktober om 00:00 Brussel begint, staat als 14 oktober 22:00 UTC in de
 * kolom en zou daar een dag te vroeg uitkomen.
 */
export function formatBrusselsDay(date: Date, locale: LogistiekLocale = 'nl'): string {
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'nl-BE', {
    timeZone: 'Europe/Brussels',
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

/** Enkel het uur, in Belgische tijd: "14:00". */
export function formatBrusselsTime(date: Date, locale: LogistiekLocale = 'nl'): string {
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'nl-BE', {
    timeZone: 'Europe/Brussels',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDateTime(date: Date, locale: LogistiekLocale = 'nl'): string {
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'nl-BE', {
    timeZone: 'Europe/Brussels',
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * Het tijdvenster van een rit in woorden: "di 22 september 2026 om 17:00 tot 22:00".
 *
 * **De dag staat er één keer in** (F4.14). Bijna elke rit begint en eindigt op
 * dezelfde dag, en die dag twee keer voluit schrijven kostte op een telefoon twee
 * regels voor wat één zin is: "di 22 september 2026 om 17:00 tot di 22 september
 * 2026 om 22:00". Loopt de rit wél over middernacht, dan staat de tweede dag er
 * voluit, want dat is precies het geval waarin je hem moet zien.
 *
 * Hetzelfde stramien als {@link formatEventMoment}; de uitgeschreven vorm, en
 * niet die van {@link tripHoursLabel}, want daar staat de dag al in de kolom
 * ernaast.
 */
export function formatTripWindow(
  startAt: Date,
  endAt: Date,
  locale: LogistiekLocale = 'nl'
): string {
  const sameDay = toBrusselsDateValue(startAt) === toBrusselsDateValue(endAt);
  const end = sameDay ? formatBrusselsTime(endAt, locale) : formatDateTime(endAt, locale);
  return `${formatDateTime(startAt, locale)} ${locale === 'en' ? 'to' : 'tot'} ${end}`;
}

/**
 * De uren van een rit, met de einddag erbij wanneer ze over middernacht gaat.
 * Gedeeld door het ritoverzicht en de chauffeurspagina, zodat "22:12-00:12 (di
 * 28 jul)" er overal hetzelfde uitziet.
 */
export function tripHoursLabel(
  startAt: Date,
  endAt: Date,
  locale: LogistiekLocale = 'nl'
): string {
  const tag = locale === 'en' ? 'en-GB' : 'nl-BE';
  const time = new Intl.DateTimeFormat(tag, {
    timeZone: 'Europe/Brussels',
    hour: '2-digit',
    minute: '2-digit',
  });
  const day = new Intl.DateTimeFormat(tag, {
    timeZone: 'Europe/Brussels',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' });
  const hours = `${time.format(startAt)}-${time.format(endAt)}`;
  return dayKey.format(startAt) === dayKey.format(endAt) ? hours : `${hours} (${day.format(endAt)})`;
}

/**
 * Eindigt deze rit 's nachts?
 *
 * Voor de vraag achter "hoeveel ritten heeft deze chauffeur gereden": krijgt niet
 * altijd dezelfde persoon de late ritten? De grens ligt op 22:00 Belgische tijd,
 * en een rit die over middernacht gaat telt sowieso mee.
 */
export function isNightTrip(startAt: Date, endAt: Date): boolean {
  const hour = (moment: Date) =>
    Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Brussels',
        hour: '2-digit',
        hour12: false,
      }).format(moment)
    ) % 24;
  const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' });
  if (dayKey.format(startAt) !== dayKey.format(endAt)) return true;
  return hour(endAt) >= 22 || hour(startAt) >= 22;
}

/**
 * Twee tijdvensters overlappen echt, en raken elkaar niet enkel aan.
 *
 * Het einde is **open**: een rit die om 12:00 eindigt, laat de kar om 12:00 vrij,
 * dus een rit van 12:00 tot 14:00 botst daar niet mee. Dit stond op `<=` en
 * `>=`, en dan weigerde het beheer precies de rit die je erachter wil plakken:
 * "voertuig bezet" op een moment dat het net vrijkwam.
 *
 * Let op bij hergebruik: voor een reservatie die per **dag** loopt, is het einde
 * wél gesloten (materiaal dat tot en met woensdag uit is, is woensdag niet
 * beschikbaar). Die kant rekent met date-only velden en heeft haar eigen query;
 * deze functie is voor momenten. Vandaar de naam.
 */
export function momentsOverlap(aFrom: Date, aTo: Date, bFrom: Date, bTo: Date): boolean {
  return aFrom < bTo && aTo > bFrom;
}

/**
 * Ligt dit moment op een kwartier?
 *
 * Ritten worden op het kwartier gepland: zo plant Logistiek de kar in, en uren
 * als 14:07 maken het weekoverzicht onleesbaar. De server weigert een ander
 * tijdstip in plaats van stil af te ronden, want afronden verschuift een rit
 * zonder dat de aanvrager het ziet.
 *
 * In UTC gerekend zodat de server-timezone niet meespeelt; elke echte
 * tijdzone-offset is een veelvoud van een kwartier, dus het antwoord verandert
 * niet met de zone.
 */
export function isOnQuarterHour(date: Date): boolean {
  return (
    date.getUTCMinutes() % 15 === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0
  );
}

/** Aantal begonnen uren tussen twee momenten, met één uur als minimum. */
export function billedHours(startAt: Date, endAt: Date): number {
  const ms = endAt.getTime() - startAt.getTime();
  if (ms <= 0) return 1;
  return Math.max(1, Math.ceil(ms / (60 * 60 * 1000)));
}

/**
 * Prijs van een transportboeking volgens de tariefmodus van het voertuig.
 * Geeft null wanneer de prijs nog niet gekend is (PER_KM voor de rit, zonder
 * ingevoerde kilometers).
 */
export function transportPriceCents(params: {
  pricingMode: UitleenPricingMode;
  rateCents: number;
  startAt: Date;
  endAt: Date;
  kilometers?: number | null;
}): number | null {
  switch (params.pricingMode) {
    case 'FREE':
      return 0;
    case 'FLAT':
      return params.rateCents;
    case 'PER_HOUR':
      return billedHours(params.startAt, params.endAt) * params.rateCents;
    case 'PER_KM':
      return params.kilometers != null && params.kilometers >= 0
        ? params.kilometers * params.rateCents
        : null;
    default:
      return null;
  }
}

export const PRICING_MODE_LABELS: Record<UitleenPricingMode, string> = {
  FREE: 'Gratis',
  PER_HOUR: 'Per uur',
  PER_KM: 'Per kilometer',
  FLAT: 'Vast bedrag',
};

const PRICING_MODE_LABELS_EN: Record<UitleenPricingMode, string> = {
  FREE: 'Free',
  PER_HOUR: 'Per hour',
  PER_KM: 'Per kilometre',
  FLAT: 'Flat rate',
};

export function pricingModeLabel(mode: UitleenPricingMode, locale: LogistiekLocale): string {
  return (locale === 'en' ? PRICING_MODE_LABELS_EN : PRICING_MODE_LABELS)[mode];
}

export const REQUESTER_TYPE_LABELS: Record<UitleenRequesterType, string> = {
  INTERN: 'Interne post',
  WERKGROEP: 'Werkgroep',
  EXTERN: 'Extern',
};

const REQUESTER_TYPE_LABELS_EN: Record<UitleenRequesterType, string> = {
  INTERN: 'Internal post',
  WERKGROEP: 'Work group',
  EXTERN: 'External',
};

export function requesterTypeLabel(type: UitleenRequesterType, locale: LogistiekLocale): string {
  return (locale === 'en' ? REQUESTER_TYPE_LABELS_EN : REQUESTER_TYPE_LABELS)[type];
}

/**
 * De titel van een rit: waarvoor ze dient, niet het evenement.
 *
 * Tot september 2026 stond hier `eventName || purpose`, en dan heetten alle ritten
 * onder één evenement hetzelfde ("Galabal", "Galabal", "Galabal") terwijl de
 * vraag bij het plannen net is wélke rit de tafels brengt. Het evenement staat
 * ernaast, met {@link tripEventName}. Enkel de eerste regel: `purpose` is vrije
 * tekst tot 1000 tekens, en een titel staat in een blok, een mailonderwerp of
 * een agenda-app op één regel. Zie docs/design-decisions.md.
 */
export function tripTitle(trip: { purpose: string }): string {
  const firstLine = trip.purpose
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean);
  return firstLine ?? '';
}

/**
 * Bij welk evenement een rit hoort, of `null`.
 *
 * `eventName` en niet de naam van de relatie: het is de momentopname die blijft
 * staan wanneer het evenement verdwijnt, en bij een rit die een lid aanvroeg
 * zonder te koppelen de naam die hij zelf intikte.
 */
export function tripEventName(trip: { eventName: string | null }): string | null {
  return trip.eventName?.trim() || null;
}

/**
 * Welke helften van een rit veranderen wanneer ze aan `event` gehangen worden
 * (of losgemaakt, bij `null`), met de regel voor hun historiek.
 *
 * Koppeling en naam gaan altijd samen: koppelen zet de naam van het evenement,
 * loskoppelen wist hem. Dat laatste ook bij een naam zonder koppeling, want dat
 * is de "Wissen" voor wat een aanvrager zelf intikte. Een helft die al klopt,
 * valt weg, zodat een tweede klik geen lege historiekregel schrijft.
 */
export function transportEventChanges(
  legs: Array<{ id: string; eventId: string | null; eventName: string | null }>,
  event: { id: string; name: string } | null
): Array<{ id: string; note: string; hadLink: boolean }> {
  const eventId = event?.id ?? null;
  const eventName = event ? event.name.slice(0, 300) : null;
  return legs
    .filter((leg) => leg.eventId !== eventId || (leg.eventName ?? null) !== eventName)
    .map((leg) => {
      const name = leg.eventName?.trim();
      const before = name ? (leg.eventId ? name : `${name} (door de aanvrager ingevuld)`) : 'geen';
      return {
        id: leg.id,
        note: `Evenement: ${before} → ${event?.name ?? 'geen'}`,
        hadLink: leg.eventId !== null,
      };
    });
}

/**
 * Namens wie een aanvraag gebeurt, als één label: de post bij INTERN, anders de
 * bewaarde naam van de werkgroep of de externe. Gedeeld door de aanvragenlijst
 * en de kalender, zodat beide schermen dezelfde naam tonen.
 */
export function requesterLabel(request: {
  requesterType: UitleenRequesterType;
  requesterName: string | null;
  group: { nameNl: string } | null;
}): string {
  if (request.requesterType === 'INTERN') {
    // Intern zonder post is wat het team voor Logistiek zelf intekent. "Interne
    // post" zei daar niets: het is Logistiek (F6.20). Een post wordt gedeactiveerd
    // en niet verwijderd, dus "geen groep" betekent hier niet "post is weg".
    return request.group?.nameNl ?? LOGISTIEK_LABEL;
  }
  return request.requesterName ?? REQUESTER_TYPE_LABELS[request.requesterType];
}

/** Hoe een rit heet die Logistiek voor zichzelf plant. Eén woord, overal. */
export const LOGISTIEK_LABEL = 'Logistiek';

/**
 * "Andere...": een werkgroep met een vrije naam, in de twee formulieren waar het
 * team kiest voor wie een rit rijdt (intekenen en bewerken).
 *
 * Een sentinel in hetzelfde veld en geen tweede veld ernaast: het is één vraag
 * ("voor wie rijdt deze rit") met één antwoord, en twee velden waarvan er altijd
 * precies één gevuld hoort te zijn, lopen vroeg of laat allebei ingevuld. Botst
 * niet met een echte id: die zijn cuids.
 *
 * Géén externe: enkel een externe krijgt prijs, tarief en betaalstatus
 * (`chargesRequester`), en dat is niet wat "andere" hier betekent. Zie
 * docs/design-decisions.md.
 */
export const OTHER_REQUESTER = 'andere';

/**
 * Een externe. Staat enkel in de keuzelijst bij een rit die al extern is, zodat
 * die er eerlijk in staat; een rit wordt hier niet extern gemáákt. Dat is een
 * geldbeslissing, en die hoort niet in een keuzelijst tussen twintig posten.
 * `adminEditTransportAction` weigert het ook.
 */
export const EXTERN_REQUESTER = 'extern';

/** Welke keuze in die lijst hoort bij een rit zoals ze nu opgeslagen staat. */
export function requesterChoiceOf(booking: {
  requesterType: UitleenRequesterType;
  groupId: string | null;
}): string {
  if (booking.requesterType === 'EXTERN') return EXTERN_REQUESTER;
  if (booking.requesterType === 'WERKGROEP') return OTHER_REQUESTER;
  return booking.groupId ?? '';
}

/** En omgekeerd: wat de actie van de keuze en de vrije naam moet maken. */
export function requesterFromChoice(
  choice: string,
  other: string
): { type: UitleenRequesterType; groupId: string | null; name: string | null } {
  if (choice === EXTERN_REQUESTER) return { type: 'EXTERN', groupId: null, name: other.trim() };
  if (choice === OTHER_REQUESTER) return { type: 'WERKGROEP', groupId: null, name: other.trim() };
  return { type: 'INTERN', groupId: choice || null, name: null };
}

/**
 * Is deze rit van jou of van je post of werkgroep?
 *
 * Dezelfde regel als `vanBookingForMember` in lib/uitleen-server.ts, maar dan om
 * er een scherm mee te tekenen in plaats van er één rit mee op te halen: het
 * weekoverzicht moet ze per rij kennen, en zeventig keer een query per rij
 * stellen om te weten of er een knop bij mag, is dat niet.
 *
 * De schrijfkant staat er los van: `canEditHelpers` in app/actions/uitleen.ts
 * toetst dit nog eens op de server, want een knop verbergen is geen poort.
 */
export function ownsTransportBooking(
  booking: {
    userId: string;
    requesterType: UitleenRequesterType;
    groupId: string | null;
    /** De post waaraan Logistiek de rit doorgaf; zie `vanBookingForMember`. */
    assignedGroupId?: string | null;
  },
  viewer: { userId: string; groupIds: string[] }
): boolean {
  if (booking.userId === viewer.userId) return true;
  // Doorgegeven aan jouw post: dan zet die post er zelf de chauffeur en de
  // bijrijders op, ongeacht wie de rit vroeg (F4.8a).
  if (booking.assignedGroupId && viewer.groupIds.includes(booking.assignedGroupId)) return true;
  return (
    booking.requesterType === 'INTERN' &&
    booking.groupId !== null &&
    viewer.groupIds.includes(booking.groupId)
  );
}

/**
 * Mag deze persoon een bijrijder kiezen uit de leden van de post van deze rit
 * (M25)?
 *
 * Het team, de aanvrager en wie dit werkingsjaar zelf in die post zit: precies
 * wie de keuzelijst te zien krijgt (/vervoer/planning, /vervoer/[id], /ritten).
 * Smaller dan `canAddHelpersEverywhere`, waarmee elk praesidiumlid met de hand
 * een bijrijder bij elke rit zet: kiezen uit de leden zet de naam én het nummer
 * van iemand van die post op de rit, en dat beslist een andere post niet.
 */
export function mayPickPostMember(
  viewer: { userId: string; groupIds: string[]; manages: boolean },
  booking: { userId: string; groupId: string | null }
): boolean {
  if (viewer.manages) return true;
  if (booking.userId === viewer.userId) return true;
  return booking.groupId !== null && viewer.groupIds.includes(booking.groupId);
}

/**
 * Het nummer van een bijrijder zoals deze kijker het mag zien (M25).
 *
 * Een bijrijder die uit de post gekozen werd (`userId` staat er), kreeg zijn
 * nummer van de server uit `driverPhones`: zijn profiel, maar ook het
 * contactnummer van zijn eigen oude aanvragen, en dat gaf hij enkel aan
 * Logistiek. Tot Logistiek beslist of de post dat nummer mag zien, toont enkel
 * het team en de chauffeur van de rit het (zie "Te vragen aan Logistiek" in
 * docs/logistiek-meeting-december-2026.md). Het blijft wel bewaard.
 *
 * Een nummer dat iemand met de hand intikte (`userId` leeg), volgt de regel van
 * het scherm zelf: `typed` zegt of deze kijker die nummers daar ziet.
 *
 * Gebruik dit vóór de rit naar een clientcomponent gaat: wat die krijgt, staat
 * in de HTML, ook als het scherm het niet toont.
 */
export function helperPhoneFor(
  helper: { phone: string | null; userId?: string | null },
  viewer: { manages: boolean; driver: boolean; typed: boolean }
): string | null {
  if (viewer.manages || viewer.driver) return helper.phone;
  if (helper.userId) return null;
  return viewer.typed ? helper.phone : null;
}

/**
 * Rekent de uitleendienst deze aanvrager iets aan?
 *
 * Enkel externen betalen. Een post of een werkgroep is de kring zelf: die
 * factureert niet aan zichzelf, en een bedrag naast een interne aanvraag zet
 * mensen aan het rekenen over geld dat nooit van hand wisselt. Prijs, waarborg
 * en betaalstatus verdwijnen daarom volledig bij een interne aanvraag, aan
 * beide kanten van het scherm: wat de aanvrager niet ziet, mag het team ook
 * niet als openstaand bedrag voorgeschoteld krijgen.
 *
 * Dit staat los van de instelling `showRentPrices`, die over de catalogus gaat
 * (tonen we de dagprijs bij een item?) en niet over een concrete aanvraag.
 */
export function chargesRequester(requesterType: UitleenRequesterType): boolean {
  return requesterType === 'EXTERN';
}

/**
 * Hoort deze rit bij jou, voor de eigen nota's (F4.20)?
 *
 * Ruimer dan `ownsTransportBooking`: de toegewezen chauffeur telt hier wél mee.
 * Die zit niet noodzakelijk bij de aanvragende post en is toch degene die rijdt,
 * en een nota als "de poort achteraan zit op slot" is precies voor hem bedoeld.
 * Voor de bijrijders geldt dat niet, want daar gaat het over wie de gegevens van
 * de rit mag wijzigen.
 */
export function onTripForNotes(
  booking: {
    userId: string;
    requesterType: UitleenRequesterType;
    groupId: string | null;
    assignedGroupId?: string | null;
    driverId?: string | null;
  },
  viewer: { userId: string; groupIds: string[] }
): boolean {
  if (booking.driverId && booking.driverId === viewer.userId) return true;
  return ownsTransportBooking(booking, viewer);
}

/**
 * Mag deze kijker deze nota lezen (F4.20)?
 *
 * De drie waarden zijn geen hiërarchie van rollen maar van kringen rond de rit:
 * jezelf, iedereen die deze rit al ziet, en daarbovenop het team.
 *
 * - `PRIVE` is letterlijk privé. **Ook Logistiek leest ze niet**, ook niet met
 *   `logistiek.manage`. Een nota waarvan je dénkt dat het team ze leest, is
 *   erger dan geen nota, dus die belofte kent geen uitzondering. Het formulier
 *   zegt het er in zoveel woorden bij.
 * - `POST` is voor wie de rit al ziet: de aanvrager, de chauffeur en de post
 *   erachter. Iemand van Logistiek die daar zelf bij hoort, leest dus mee, en
 *   dat is juist: dan is het zijn post.
 * - `POST_EN_LOGISTIEK` is die kring plus het team.
 *
 * Je eigen nota lees je altijd, wat je ook koos. Dit is de leesregel; de
 * queries in lib/uitleen-server.ts halen andermans privénota's al niet eens uit
 * de databank, want een belofte die enkel in het scherm staat, is er geen.
 */
export function canReadTripNote(
  note: { authorId: string; visibility: UitleenTransportNoteVisibility },
  viewer: { userId: string; onTrip: boolean; logistiek: boolean }
): boolean {
  if (note.authorId === viewer.userId) return true;
  if (note.visibility === 'PRIVE') return false;
  if (note.visibility === 'POST') return viewer.onTrip;
  return viewer.onTrip || viewer.logistiek;
}

/** De drie keuzes in het formulier, in de volgorde waarin ze er staan. */
export const TRIP_NOTE_VISIBILITIES = ['PRIVE', 'POST', 'POST_EN_LOGISTIEK'] as const;

export function isTripNoteVisibility(value: unknown): value is UitleenTransportNoteVisibility {
  return (
    typeof value === 'string' &&
    (TRIP_NOTE_VISIBILITIES as readonly string[]).includes(value)
  );
}

/**
 * Mag deze rit verwijderd worden (R1)?
 *
 * Elke rit, zolang er geen betaling aan hangt: ook een gereden rit, en ook een
 * rit uit een aanvraag die iemand anders inplande of goedkeurde. Tot september
 * 2026 mocht enkel een rit weg die het team zelf intekende, maar dan bleven
 * zulke ritten op de planning staan zonder dat een beheerder er iets aan kon
 * doen. Wat er bij een rit op het spel staat, zegt nu de bevestiging
 * (`transportDeleteDescription`) in plaats van een ontbrekende knop.
 *
 * Dezelfde regel als `deleteTransportAction` in `app/actions/beheer.ts`, maar dan
 * voor de weergave: een knop die altijd weigert, leert mensen op knoppen te
 * klikken die niets doen. De actie hercontroleert het toch; dit is enkel om de
 * knop weg te laten. Daarom staat de regel hier en niet daar: een
 * `'use server'`-module mag enkel async functies exporteren.
 *
 * De betalingscheck is geen beleidskeuze maar een databankregel:
 * `UitleenPayment.transportBooking` staat op `onDelete: Restrict`.
 */
export function canDeleteTransport(booking: { payments: Array<unknown> }): boolean {
  return booking.payments.length === 0;
}

/**
 * Wat de bevestiging zegt voor een rit verdwijnt (R1).
 *
 * Bij een rit die het team zelf tekende, volstaat "de rit en haar historiek
 * verdwijnen". Bij een rit uit een aanvraag die nog moet plaatsvinden, hangt er
 * iemand aan die geen bericht krijgt, en soms een chauffeur die de rit zomaar
 * kwijt is. Dat hoort de beheerder te lezen vóór de klik, samen met de uitweg die
 * de aanvrager wél een reden laat zien: afwijzen.
 *
 * Een rit die voorbij, gereden, afgewezen of geannuleerd is, krijgt die
 * waarschuwingen niet: daar rekent niemand nog op.
 *
 * `legs` is de hele tripgroep, want heen en terug gaan samen weg.
 */
export function transportDeleteDescription(
  legs: Array<{
    plannedByTeam: boolean;
    status: UitleenTransportBookingStatus;
    endAt: Date;
    user: { name: string };
    driver: { name: string } | null;
  }>,
  now: Date = new Date()
): string {
  const upcoming = legs.filter(
    (leg) => (leg.status === 'REQUESTED' || leg.status === 'APPROVED') && leg.endAt >= now
  );
  const sentences: string[] = [];

  if (legs.length > 1) {
    sentences.push(`Heen- en terugrit gaan samen weg (${legs.length} ritten).`);
  }

  const request = upcoming.find((leg) => !leg.plannedByTeam);
  if (request) {
    sentences.push(
      `De rit komt uit een aanvraag van ${request.user.name}, die hier geen bericht over krijgt.`,
      // Afwijzen kan enkel bij een rit die nog op "aangevraagd" staat.
      request.status === 'APPROVED'
        ? 'Moet de aanvrager een reden zien, draai dan de goedkeuring terug en wijs de aanvraag af in plaats van ze te verwijderen.'
        : 'Moet de aanvrager een reden zien, wijs de aanvraag dan af in plaats van ze te verwijderen.'
    );
  }

  // "Mijn ritten" toont enkel goedgekeurde ritten; een chauffeur bij een
  // aanvraag ziet er nog niets van.
  const driver = upcoming.find((leg) => leg.status === 'APPROVED' && leg.driver)?.driver;
  if (driver) {
    sentences.push(
      `Chauffeur ${driver.name} krijgt geen bericht en ziet de rit niet meer bij "Mijn ritten".`
    );
  }

  sentences.push(
    upcoming.length > 0
      ? 'De rit en haar historiek verdwijnen helemaal; het voertuig komt op dat moment weer vrij.'
      : 'De rit en haar historiek verdwijnen helemaal.',
    'Dit kan niet ongedaan gemaakt worden.'
  );
  return sentences.join(' ');
}

/**
 * Termijn waarbinnen een aanvraag "last minute" heet. Zeven dagen: met veertien
 * kreeg bijna elke aanvraag de badge, en een signaal dat overal staat is geen
 * signaal meer. Het team past dit zelf aan op /beheer/instellingen.
 */
export const DEFAULT_LAST_MINUTE_DAYS = 7;

/**
 * Vanaf hoeveel uur een rit niet meer meetelt in de statistieken. Vijf uur: zo
 * lang rijdt niemand een rit voor de kring, dus een langer venster is een
 * voertuig dat een dag of een weekend weg was (een verhuurde bus, een kar die
 * bij een evenement blijft staan). Zulke ritten bliezen de uren per chauffeur
 * en de drukteweergave op. Het team past dit aan op /beheer/instellingen.
 */
export const DEFAULT_STATS_MAX_TRIP_HOURS = 5;

/** De grenzen van die instelling: minstens een uur, hoogstens een week. */
export const STATS_MAX_TRIP_HOURS_RANGE = { min: 1, max: 168 } as const;

/**
 * Telt deze rit mee in de statistieken?
 *
 * Precies op de grens telt nog mee: "langer dan vijf uur" valt weg, een rit van
 * 14:00 tot 19:00 niet. Het gaat over het geboekte venster, net als elk ander
 * getal op dat scherm.
 */
export function countsInStats(
  startAt: Date,
  endAt: Date,
  maxHours: number = DEFAULT_STATS_MAX_TRIP_HOURS
): boolean {
  return endAt.getTime() - startAt.getTime() <= maxHours * 60 * 60 * 1000;
}

/** Deadline-signaal: de afhaaldag valt binnen `days` na het moment van aanvragen. */
export function isLastMinute(
  pickupDate: Date,
  requestedAt: Date = new Date(),
  days: number = DEFAULT_LAST_MINUTE_DAYS
): boolean {
  const elapsed = (pickupDate.getTime() - requestedAt.getTime()) / (24 * 60 * 60 * 1000);
  return elapsed < days;
}

/**
 * Dagdelen, in de volgorde van de dag. Enkel voor de mensen: de
 * voorraadberekening blijft op hele dagen rekenen (zie docs/design-decisions.md),
 * dus dit label staat naast de datum en niet in een query.
 */
export const DAY_PART_LABELS: Record<string, string> = {
  VOORMIDDAG: 'voormiddag',
  NAMIDDAG: 'namiddag',
  AVOND: 'avond',
};

const DAY_PART_LABELS_EN: Record<string, string> = {
  VOORMIDDAG: 'morning',
  NAMIDDAG: 'afternoon',
  AVOND: 'evening',
};

export const DAY_PARTS = ['VOORMIDDAG', 'NAMIDDAG', 'AVOND'] as const;

export function dayPartLabel(
  part: string | null | undefined,
  locale: LogistiekLocale = 'nl'
): string | null {
  if (!part) return null;
  return (locale === 'en' ? DAY_PART_LABELS_EN : DAY_PART_LABELS)[part] ?? null;
}

/** "za 12 september 2026 (namiddag)", of gewoon de datum zonder dagdeel. */
export function formatDateWithPart(
  date: Date,
  part: string | null | undefined,
  locale: LogistiekLocale = 'nl'
): string {
  const label = dayPartLabel(part, locale);
  return label ? `${formatDateOnly(date, locale)} (${label})` : formatDateOnly(date, locale);
}

/**
 * Uren waarmee een dagdeel voorgevuld wordt wanneer er een rit van gemaakt
 * wordt. Een afspraak, geen boeking: het dagdeel zelf blijft grof (zie
 * docs/design-decisions.md), maar een rit heeft wel een begin- en einduur nodig,
 * en dan is het midden van dat dagdeel de minst verkeerde gok.
 */
const DAY_PART_HOURS: Record<string, { from: string; to: string }> = {
  VOORMIDDAG: { from: '09:00', to: '11:00' },
  NAMIDDAG: { from: '13:00', to: '15:00' },
  AVOND: { from: '18:00', to: '20:00' },
};

/**
 * Een afhaal- of terugbrengdag plus dagdeel omzetten naar de twee
 * `datetime-local`-waarden waarmee het ritformulier voorgevuld wordt.
 *
 * De dagkolommen zijn `@db.Date` en komen als middernacht UTC terug, terwijl de
 * uren Belgische wall-clock zijn. Daarom lezen we de dag in UTC en plakken we er
 * een lokaal uur aan in plaats van de `Date` om te rekenen: dat laatste zou in
 * de winter een dag terugvallen.
 */
export function tripWindowFor(
  date: Date,
  part: string | null | undefined
): { startAt: string; endAt: string } {
  const day = date.toISOString().slice(0, 10);
  const hours = DAY_PART_HOURS[part ?? ''] ?? DAY_PART_HOURS.VOORMIDDAG;
  return { startAt: `${day}T${hours.from}`, endAt: `${day}T${hours.to}` };
}

/**
 * De staat van een exemplaar, zoals het team ze noteert. Interne informatie: ze
 * staat in het beheer en op de detailpagina enkel voor `logistiek.manage`, want
 * ze zegt iets over onderhoud en niet over wat je kan aanvragen.
 */
export const ITEM_CONDITION_LABELS: Record<string, string> = {
  WERKT: 'Werkt',
  TESTEN: 'Nog testen',
  ONVOLLEDIG: 'Onvolledig',
  KAPOT: 'Kapot / vervangen',
};

export const RESERVATION_STATUS_LABELS: Record<UitleenReservationStatus, string> = {
  REQUESTED: 'Aangevraagd',
  APPROVED: 'Goedgekeurd',
  REJECTED: 'Afgewezen',
  CANCELLED: 'Geannuleerd',
  PICKED_UP: 'Afgehaald',
  RETURNED: 'Teruggebracht',
};

const RESERVATION_STATUS_LABELS_EN: Record<UitleenReservationStatus, string> = {
  REQUESTED: 'Requested',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
  PICKED_UP: 'Collected',
  RETURNED: 'Returned',
};

export function reservationStatusLabel(
  status: UitleenReservationStatus,
  locale: LogistiekLocale
): string {
  return (locale === 'en' ? RESERVATION_STATUS_LABELS_EN : RESERVATION_STATUS_LABELS)[status];
}

export const VAN_STATUS_LABELS: Record<UitleenTransportBookingStatus, string> = {
  REQUESTED: 'Aangevraagd',
  APPROVED: 'Goedgekeurd',
  REJECTED: 'Afgewezen',
  CANCELLED: 'Geannuleerd',
  COMPLETED: 'Uitgevoerd',
};

const VAN_STATUS_LABELS_EN: Record<UitleenTransportBookingStatus, string> = {
  REQUESTED: 'Requested',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
  COMPLETED: 'Completed',
};

export function vanStatusLabel(
  status: UitleenTransportBookingStatus,
  locale: LogistiekLocale
): string {
  return (locale === 'en' ? VAN_STATUS_LABELS_EN : VAN_STATUS_LABELS)[status];
}

/**
 * De status van een Collect&Go-bestelling.
 *
 * Geen Engelse tegenhanger zoals bij de reservatie- en ritstatussen: Collect&Go
 * bestaat enkel in het beheer, en dat is Nederlandstalig.
 */
export const GROCERY_STATUS_LABELS: Record<CollectEnGoOrderStatus, string> = {
  NEW: 'Klaar om te importeren',
  IMPORTED: 'Geïmporteerd',
  IGNORED: 'Terzijde',
};

/** Statussen die voorraad innemen bij de beschikbaarheidsberekening. */
export const STOCK_CONSUMING_STATUSES: UitleenReservationStatus[] = ['APPROVED', 'PICKED_UP'];

export type ReservationLineInput = {
  itemId: string;
  quantity: number;
  /** Opmerking bij deze lijn ("liefst de zwarte"); optioneel. */
  note?: string;
};

export class UitleenValidationError extends Error {
  readonly code: string;
  constructor(code: string, message?: string) {
    super(message ?? code);
    this.name = 'UitleenValidationError';
    this.code = code;
  }
}

/**
 * Eenheden die in de keuzelijst bij een flesserke-item staan.
 *
 * Bewust kort en bewust vrije tekst in de database: dit dekt alles wat er na de
 * Excel-import in stond (drank in liter, voeding in kilo, wegwerp per stuk), en
 * een item dat er niet in past mag gewoon niets hebben. Een enum zou een
 * migratie vragen voor elk product dat het team er anders bij zet.
 */
export const CONTENT_UNITS = ['L', 'cl', 'ml', 'kg', 'g', 'stuks', 'pak', 'rol', 'zakjes'] as const;

/**
 * "0,5 L" uit `contentAmount` en `contentUnit`.
 *
 * De getallen komen uit een Excel met een punt als decimaalteken; hier lezen we
 * Nederlands, dus wordt het een komma. Zonder eenheid blijft het getal alleen
 * staan: beter een kaal "0,5" dan een verzonnen eenheid.
 */
export function formatContentAmount(
  amount: string | null | undefined,
  unit: string | null | undefined
): string {
  const value = amount?.trim().replace('.', ',') ?? '';
  const suffix = unit?.trim() ?? '';
  if (!value) return suffix;
  return suffix ? `${value} ${suffix}` : value;
}

/**
 * De voertuigen die een planning moet kunnen tekenen (F4.22).
 *
 * Niet enkel de actieve, en dat is het hele punt. Een gehuurd busje gaat na het
 * gala terug naar Dockx en wordt dan op non-actief gezet, en tot nu verdween het
 * daarmee ook uit elke week waarin het gereden had: het blok verloor zijn naam,
 * zijn icoon en zijn arcering, en `needsDriver` viel terug op "wel", waardoor een
 * gedeactiveerde bakfiets achteraf alsnog in het rood "geen chauffeur" kreeg. De
 * prijs van zo'n rit klopte wel, want `rateCents` is een snapshot; wat eronder
 * stond, klopte niet meer.
 *
 * Wat er niet gebeurt, is dat een gedeactiveerd voertuig overal blijft staan:
 * het komt enkel mee in een venster waarin het effectief een rit heeft. Wie er
 * eentje kiest, kiest nog altijd uit de actieve; die lijst staat hier los van.
 */
export function vehiclesToDraw<Vehicle extends { id: string; active: boolean }>(
  vehicles: Vehicle[],
  bookings: Array<{ vehicleId: string }>
): Vehicle[] {
  const used = new Set(bookings.map((booking) => booking.vehicleId));
  return vehicles.filter((vehicle) => vehicle.active || used.has(vehicle.id));
}

/**
 * Wat het team aan een aanvraag veranderde, als losse regels (F6.11).
 *
 * De bron is de historiek, niet een vergelijking met "wat er gevraagd werd": die
 * oorspronkelijke waarden staan nergens, en de `EDITED`-regel van elke wijziging
 * zegt al wat er van wat naar wat ging ("Uren: ... werd ...", "Voertuig: Auto →
 * Kar"). Enkel wijzigingen van iemand anders dan de aanvrager tellen: wat het lid
 * zelf aanpaste, is geen nieuws voor hem.
 *
 * Eén `EDITED`-regel bundelt meerdere wijzigingen met "; ", dus die splitsen we
 * hier weer. Chronologisch, en hoogstens `MAX_TEAM_CHANGES`: wie elf keer
 * schoof, wil de laatste stand lezen en geen verhaal.
 */
export const MAX_TEAM_CHANGES = 6;

export function teamChangeLines(
  logs: ReadonlyArray<{ kind: string; note: string | null; actorId: string | null }>,
  requesterId: string
): string[] {
  const lines = logs
    .filter((log) => log.kind === 'EDITED' && log.actorId !== requesterId && log.note)
    .flatMap((log) => (log.note ?? '').split('; '))
    .map((line) => line.trim())
    .filter(Boolean);
  // Dezelfde regel twee keer (iemand drukte twee keer op opslaan) leest als twee
  // wijzigingen.
  const unique = lines.filter((line, index) => lines.indexOf(line) === index);
  return unique.slice(-MAX_TEAM_CHANGES);
}

/**
 * Wat er voor een evenement aangevraagd is, als één regel per aanvraag (F6.13).
 *
 * Op "Mijn evenementen" stond enkel "2× transport". Dat telt ritten, en een heen- en
 * terugrit is er twee voor één aanvraag; het zegt ook niet wanneer, met wat, of of
 * Logistiek het al goedkeurde. Dus per regel de soort, het moment of de omvang, en
 * de stand.
 */
export function eventRequestLines(
  event: {
    reservations: ReadonlyArray<{
      status: UitleenReservationStatus;
      lines: ReadonlyArray<{ quantity: number }>;
      flesserkeLines: ReadonlyArray<GrantedLine>;
    }>;
    transport: ReadonlyArray<{
      status: UitleenTransportBookingStatus;
      startAt: Date;
      endAt: Date;
      tripLeg: 'HEEN' | 'TERUG' | null;
      vehicle: { nameNl: string; nameEn?: string };
    }>;
  },
  locale: LogistiekLocale
): string[] {
  const en = locale === 'en';
  const pieces = (count: number) => (en ? `${count} ${count === 1 ? 'item' : 'items'}` : `${count} ${count === 1 ? 'stuk' : 'stuks'}`);
  const total = (lines: ReadonlyArray<{ quantity: number }>) =>
    lines.reduce((sum, line) => sum + line.quantity, 0);

  const material = event.reservations
    .filter((reservation) => reservation.lines.length > 0)
    .map(
      (reservation) =>
        `${en ? 'Equipment' : 'Materiaal'}: ${pieces(total(reservation.lines))}, ${reservationStatusLabel(reservation.status, locale)}`
    );
  // Wat het lid ziet (M26): zolang de aanvraag open staat wat het vroeg, daarna
  // wat toegekend is.
  const drinks = event.reservations
    .filter((reservation) => reservation.flesserkeLines.length > 0)
    .map((reservation) => {
      const { granted } = memberFlesserkeLines(reservation.status, reservation.flesserkeLines);
      const count = granted.reduce((sum, line) => sum + line.shown, 0);
      return `Flesserke: ${pieces(count)}, ${reservationStatusLabel(reservation.status, locale)}`;
    });
  const trips = event.transport.map((booking) => {
    const leg =
      booking.tripLeg === 'HEEN'
        ? en
          ? ' (outbound)'
          : ' (heen)'
        : booking.tripLeg === 'TERUG'
          ? en
            ? ' (return)'
            : ' (terug)'
          : '';
    return `${en ? 'Trip' : 'Rit'}${leg}: ${formatTripWindow(booking.startAt, booking.endAt, locale)}, ${(en && booking.vehicle.nameEn) || booking.vehicle.nameNl}, ${vanStatusLabel(booking.status, locale)}`;
  });
  return [...material, ...drinks, ...trips];
}
