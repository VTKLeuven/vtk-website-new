import type { AvailabilityQueryError } from '@/lib/provincie/availability';

/** De teksten van het tabblad "Bij de provincie" op de pagina van een item (M24, D11). */
export const provincieCopy = {
  nl: {
    tabsLabel: 'Waar te lenen',
    tabVtk: 'Bij VTK',
    tabProvincie: 'Bij de provincie',
    intro:
      'Hetzelfde materiaal bij de uitleendienst van de provincie Vlaams-Brabant. Dat is hun uitleendienst, niet die van VTK, maar je kan het via het depot aan Logistiek vragen.',
    warehouses: 'Balies',
    noWarehouse: 'Geen balie vermeld',
    requestViaDepot: 'Aanvragen via het depot',
    requestViaDepotHint:
      'Logistiek bestelt het bij de provincie en haalt het op; jij haalt het af in de loods, zoals ander materiaal.',
    viewOnSite: 'Dit artikel op de site van de provincie',
    opensElsewhere: '(opent de site van de provincie in een nieuw tabblad)',
    askTitle: 'Beschikbaar van ... tot ...?',
    askHint: 'We vragen het aan de provincie wanneer je op Nakijken drukt.',
    from: 'Van',
    to: 'Tot',
    check: 'Nakijken',
    checking: 'Bezig...',
    resultTitle: 'Bij de provincie, nu opgevraagd',
    available: 'beschikbaar',
    upTo: (amount: number) => `beschikbaar, tot ${amount} stuks`,
    unavailable: 'niet in die periode',
    noWarehouses: 'De provincie gaf geen balie terug voor dit artikel.',
    source: 'Zo staat het nu op de site van de provincie. Er wordt niets gereserveerd.',
    errors: {
      DATE_INVALID: 'Kies twee geldige datums.',
      DATE_PAST: 'Die periode is al begonnen; kies een datum vanaf vandaag.',
      END_BEFORE_START: 'De einddatum ligt voor de begindatum.',
      RANGE_TOO_LONG: 'De provincie leent hoogstens 90 dagen na elkaar uit.',
      TOO_FAR: 'Zo ver vooruit kan je het nog niet nakijken.',
      NOT_FOUND: 'Dit artikel staat niet meer in de catalogus van de provincie.',
      UNREACHABLE: 'De site van de provincie antwoordt nu niet. Probeer het later opnieuw.',
      BUSY: 'Er werd net veel gevraagd aan de provincie. Probeer het over tien minuten opnieuw.',
    } satisfies Record<AvailabilityQueryError | 'NOT_FOUND' | 'UNREACHABLE' | 'BUSY', string>,
  },
  en: {
    tabsLabel: 'Where to borrow',
    tabVtk: 'At VTK',
    tabProvincie: 'At the province',
    intro:
      'The same equipment at the lending service of the province of Flemish Brabant. That is their lending service, not VTK’s, but you can ask Logistics for it through the depot.',
    warehouses: 'Counters',
    noWarehouse: 'No counter listed',
    requestViaDepot: 'Request through the depot',
    requestViaDepotHint:
      'Logistics orders it from the province and fetches it; you collect it at the warehouse, like other equipment.',
    viewOnSite: 'This item on the province website',
    opensElsewhere: '(opens the province website in a new tab)',
    askTitle: 'Available from ... to ...?',
    askHint: 'We ask the province when you press Check.',
    from: 'From',
    to: 'To',
    check: 'Check',
    checking: 'Checking...',
    resultTitle: 'At the province, checked just now',
    available: 'available',
    upTo: (amount: number) => `available, up to ${amount}`,
    unavailable: 'not in that period',
    noWarehouses: 'The province returned no counter for this item.',
    source: 'This is what the province website says right now. Nothing is reserved.',
    errors: {
      DATE_INVALID: 'Pick two valid dates.',
      DATE_PAST: 'That period has already started; pick a date from today.',
      END_BEFORE_START: 'The end date is before the start date.',
      RANGE_TOO_LONG: 'The province lends for at most 90 days in a row.',
      TOO_FAR: 'You cannot check that far ahead yet.',
      NOT_FOUND: 'This item is no longer in the province catalogue.',
      UNREACHABLE: 'The province website is not responding. Try again later.',
      BUSY: 'Many questions were just sent to the province. Try again in ten minutes.',
    } satisfies Record<AvailabilityQueryError | 'NOT_FOUND' | 'UNREACHABLE' | 'BUSY', string>,
  },
};

export type ProvincieCopy = (typeof provincieCopy)['nl'];
