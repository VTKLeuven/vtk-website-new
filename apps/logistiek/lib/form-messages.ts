import type { LogistiekLocale } from './i18n-shared';

/**
 * De foutmeldingen van het aanvraagformulier (materiaal, flesserke en
 * transport), in beide talen (N3).
 *
 * `buildReservationData` en `buildTransportBookings` valideren de aanvraag op de
 * server; hun melding komt in de rode foutzone van het formulier. Die stond
 * enkel in het Nederlands, ook voor wie de site in het Engels zette. Het beheer
 * roept dezelfde functies aan en blijft Nederlands (de standaard).
 */
export const FORM_MESSAGES = {
  nl: {
    tripLegOutbound: ' van de heenrit',
    tripLegReturn: ' van de terugrit',
    chooseStartEnd: (leg: string) => `Kies een start- en eindmoment${leg}.`,
    startInPast: (leg: string) => `Het startmoment${leg} ligt in het verleden.`,
    endBeforeStart: (leg: string) => `Het eindmoment${leg} ligt voor het startmoment.`,
    quarterHour: (leg: string) => `Kies een begin- en einduur op het kwartier (bv. 14:00, 14:15)${leg}.`,
    tripTooLong: (days: number, leg: string) =>
      `Een rit kan maximaal ${days} dagen duren; controleer de datums${leg}.`,
    returnBeforeOutbound: 'De terugrit start voor de heenrit gedaan is.',
    describePurpose: 'Beschrijf waarvoor je het voertuig nodig hebt.',
    chooseVehicle: 'Kies een voertuig.',
    nameActivity: 'Geef je activiteit een naam.',
    chooseRequester: 'Kies namens wie je aanvraagt.',
    choosePost: 'Kies de post waarvoor je aanvraagt.',
    notYourPost: 'Je kan enkel aanvragen voor een post waar je lid van bent.',
    chooseDates: 'Kies een afhaal- en terugbrengdatum.',
    pickupInPast: 'De afhaaldatum ligt in het verleden.',
    returnBeforePickup: 'De terugbrengdatum ligt voor de afhaaldatum.',
    reservationTooLong: (days: number, mail: string) =>
      `Een reservatie kan maximaal ${days} dagen duren; mail ${mail} voor langere periodes.`,
    attendancePositive: 'De verwachte opkomst moet een positief getal zijn.',
    eventStartInvalid: 'Het startmoment van het evenement is ongeldig.',
    /** B4: afhalen na de start van het evenement is bijna altijd een tikfout. */
    pickupAfterEvent: (pickup: string, start: string) =>
      `De afhaaldatum (${pickup}) ligt na de start van het evenement (${start}). Kies een afhaaldatum op of voor ${start}.`,
    itemTwice: 'Elk item mag maar één keer in de aanvraag staan.',
    itemGone: 'Een van de gekozen items bestaat niet meer; herlaad de catalogus.',
    itemAvailable: (name: string, quantity: number) => `Van "${name}" zijn er maar ${quantity} beschikbaar.`,
    flesserkeInternal: 'Flesserke is enkel voor interne werking beschikbaar.',
    flesserkeTwice: 'Elk flesserke-item mag maar één keer in de aanvraag staan.',
    flesserkeGone: 'Een van de flesserke-items bestaat niet meer; herlaad de lijst.',
    flesserkeStock: (name: string, quantity: number) => `Van "${name}" zijn er maar ${quantity} in stock.`,
    /** M3: wat er nog vrij is na de aanvragen die er al liggen. */
    flesserkeAvailable: (name: string, available: number) =>
      available === 0
        ? `Van "${name}" is niets meer vrij: alles is al gereserveerd door andere aanvragen.`
        : `Van "${name}" zijn er nog maar ${available} vrij; de rest is al gereserveerd door andere aanvragen.`,
    chooseOneItem: 'Kies minstens één item.',
    theokotInternal: 'Materiaal van het Theokot is enkel voor posten, werkgroepen en jaarwerkingen.',
    depotInternal: 'Het depot van de provincie is enkel voor posten, werkgroepen en jaarwerkingen.',
    depotTwice: 'Elk artikel van het depot mag maar één keer in de aanvraag staan.',
    depotGone: 'Een van de artikels staat niet meer in de catalogus van de provincie; herlaad de lijst.',
    depotMax: (name: string, max: number) => `Van "${name}" leent de provincie hoogstens ${max} stuks per keer uit.`,
  },
  en: {
    tripLegOutbound: ' of the outbound trip',
    tripLegReturn: ' of the return trip',
    chooseStartEnd: (leg: string) => `Choose a start and end time${leg}.`,
    startInPast: (leg: string) => `The start time${leg} is in the past.`,
    endBeforeStart: (leg: string) => `The end time${leg} is before the start time.`,
    quarterHour: (leg: string) => `Choose start and end times on the quarter hour (e.g. 14:00, 14:15)${leg}.`,
    tripTooLong: (days: number, leg: string) => `A trip can last at most ${days} days; check the dates${leg}.`,
    returnBeforeOutbound: 'The return trip starts before the outbound trip ends.',
    describePurpose: 'Describe what you need the vehicle for.',
    chooseVehicle: 'Choose a vehicle.',
    nameActivity: 'Give your activity a name.',
    chooseRequester: 'Choose who you are requesting for.',
    choosePost: 'Choose the post you are requesting for.',
    notYourPost: 'You can only request for a post you are a member of.',
    chooseDates: 'Choose a pickup and return date.',
    pickupInPast: 'The pickup date is in the past.',
    returnBeforePickup: 'The return date is before the pickup date.',
    reservationTooLong: (days: number, mail: string) =>
      `A reservation can last at most ${days} days; mail ${mail} for longer periods.`,
    attendancePositive: 'The expected attendance must be a positive number.',
    eventStartInvalid: 'The start time of the event is not valid.',
    pickupAfterEvent: (pickup: string, start: string) =>
      `The pickup date (${pickup}) is after the start of the event (${start}). Choose a pickup date on or before ${start}.`,
    itemTwice: 'Each item can only appear once in the request.',
    itemGone: 'One of the chosen items no longer exists; reload the catalogue.',
    itemAvailable: (name: string, quantity: number) => `Only ${quantity} of "${name}" are available.`,
    flesserkeInternal: 'Flesserke is only available for internal use.',
    flesserkeTwice: 'Each flesserke item can only appear once in the request.',
    flesserkeGone: 'One of the flesserke items no longer exists; reload the list.',
    flesserkeStock: (name: string, quantity: number) => `Only ${quantity} of "${name}" are in stock.`,
    flesserkeAvailable: (name: string, available: number) =>
      available === 0
        ? `Nothing of "${name}" is left: everything is reserved by other requests.`
        : `Only ${available} of "${name}" are still free; the rest is reserved by other requests.`,
    chooseOneItem: 'Choose at least one item.',
    theokotInternal: 'Equipment from the Theokot is only for posts, work groups and year committees.',
    depotInternal: 'The province depot is only for posts, work groups and year committees.',
    depotTwice: 'Each depot item can only appear once in the request.',
    depotGone: 'One of the items is no longer in the province catalogue; reload the list.',
    depotMax: (name: string, max: number) => `The province lends at most ${max} of "${name}" at a time.`,
  },
} satisfies Record<LogistiekLocale, Record<string, unknown>>;

export type FormMessages = (typeof FORM_MESSAGES)['nl'];
