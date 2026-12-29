import { DEPOT_LEAD_DAYS } from '@/lib/depot';
import type { CatalogSourceKey } from '@/lib/catalog-entry';
import { quotedList } from '@/lib/request-template';

const WEEKS = DEPOT_LEAD_DAYS / 7;

/**
 * De teksten van de catalogus die over de bronnen gaan (D15): de keuze boven de
 * zoekbalk, het merkteken "Depot", de twee groepen in "Jouw aanvraag" en het
 * detailvenster van een artikel uit het depot. In beide talen.
 */
export const catalogCopy = {
  nl: {
    sourcesLabel: 'Waar komt het vandaan?',
    sources: { loods: 'Loods', depot: 'Depot', theokot: 'Theokot' } satisfies Record<CatalogSourceKey, string>,
    sourceLead: {
      loods: 'Materiaal van VTK, uit onze loods.',
      depot: `Van de provincie. Vraag het minstens ${WEEKS} weken op voorhand aan.`,
      theokot: 'Materiaal van het Theokot. Zij beslissen erover, los van Logistiek.',
    } satisfies Record<CatalogSourceKey, string>,
    sourceInfoLabel: 'Hoe werkt het depot?',
    sourceInfo: {
      loods: null,
      depot:
        'Dit is de uitleendienst van de provincie Vlaams-Brabant. Logistiek bestelt het daar en haalt het op; jij haalt het af in de loods op je afhaaldag, zoals ander materiaal.',
      theokot: null,
    } satisfies Record<CatalogSourceKey, string | null>,
    searchPlaceholder: {
      loods: 'Zoek materiaal...',
      depot: 'Zoek op naam, merk of nummer...',
      theokot: 'Zoek bij het Theokot...',
    } satisfies Record<CatalogSourceKey, string>,
    emptySource: {
      loods: 'De catalogus is nog leeg.',
      depot: 'De catalogus van de provincie is nog niet ingelezen. Vraag het na bij logistiek@vtk.be.',
      theokot: 'Het Theokot leent nu niets uit. Vraag het na bij theokot@vtk.be.',
    } satisfies Record<CatalogSourceKey, string>,
    depotMarker: 'Depot',
    depotMarkerLong: 'Uit het depot van de provincie',
    maximum: 'Maximum',
    perTime: (max: number) => `${max} per aanvraag`,
    noMaximum: 'Geen maximum',
    number: 'Nummer',
    counters: 'Balies',
    noCounter: 'Geen balie vermeld',
    viewOnSite: 'Dit artikel op de site van de provincie',
    opensElsewhere: '(opent de site van de provincie in een nieuw tabblad)',
    cartLoods: 'Uit de loods',
    cartDepot: 'Uit het depot (provincie)',
    cartTheokot: 'Van het Theokot',
    theokotSeparate: 'Dit wordt een aparte aanvraag: het Theokot beslist erover.',
    theokotOnly: 'Het Theokot beslist over deze aanvraag.',
    theokotNoDelivery: 'Een levering door Logistiek geldt niet voor wat je bij het Theokot vraagt.',
    theokotAndMore: 'Je dient twee aanvragen in: een bij Logistiek en een bij het Theokot.',
    leadTime: `Vraag depotmateriaal minstens ${WEEKS} weken op voorhand aan: Logistiek moet het nog bij de provincie bestellen.`,
    shortNotice: (days: number) =>
      `Dit is kort dag voor het depot: je haalt af over ${days} ${days === 1 ? 'dag' : 'dagen'}, minder dan ${WEEKS} weken. Je kan het toch aanvragen; Logistiek kijkt of de provincie het nog heeft.`,
    lockedOrdered: 'Al besteld bij de provincie; dit pas je niet meer aan. Moet het anders, laat dan een opmerking voor Logistiek achter.',
    lockedTeam: 'Het aantal, de beslissing en de balie pas je aan in het blok "Uit het depot (provincie)".',
    lockedExtern:
      'Het depot is enkel voor posten, werkgroepen en jaarwerkingen, en je hoort er dit werkingsjaar bij geen. Deze lijnen blijven zoals ze zijn; laat een opmerking voor Logistiek achter als het anders moet.',
    lockedLabel: 'vast',
    preselected: (name: string) => `"${name}" staat al in je aanvraag.`,
    notInCatalogue: 'Staat niet meer in de catalogus van de provincie',
    externDepot:
      'Het depot van de provincie vraag je via VTK aan voor een post, werkgroep of jaarwerking. Je ziet hieronder het materiaal uit onze loods.',
    externTheokot:
      'Materiaal van het Theokot is enkel voor posten, werkgroepen en jaarwerkingen. Je ziet hieronder het materiaal uit onze loods.',
    // Het detailvenster van een artikel uit het depot.
    backToDepot: 'Terug naar het depot',
    detailIntro:
      'Dit is de uitleendienst van de provincie Vlaams-Brabant, niet die van VTK. Je vraagt het aan zoals ander materiaal: Logistiek bestelt het daar en haalt het op.',
    requestCta: 'In mijn aanvraag zetten',
    requestHint: `Vraag minstens ${WEEKS} weken op voorhand aan. Je haalt het af in de loods op je afhaaldag.`,
    noDescription: 'Nog geen beschrijving.',
    properties: 'Eigenschappen',
    downloads: 'Downloads',
    opensNewTab: '(opent in een nieuw tabblad)',
    // Een sjabloon toepassen (M17): wat erbij kwam, en wat niet en waarom.
    templateAdded: (name: string, count: number) => `${name} is toegevoegd. Jouw aanvraag bevat nu ${count} items.`,
    templateNothingAdded: (name: string) => `Uit ${name} kwam er niets bij.`,
    templateSkippedLoods: (names: string[]) =>
      `Niet toegevoegd: ${quotedList(names)}. ${names.length === 1 ? 'Het staat' : 'Ze staan'} niet meer in onze catalogus.`,
    templateSkippedDepot: (names: string[]) =>
      `Niet toegevoegd: ${quotedList(names)}. ${names.length === 1 ? 'Het staat' : 'Ze staan'} niet meer in de catalogus van de provincie.`,
    templateCappedLoods: (lines: Array<{ name: string; max: number }>) =>
      `Afgetopt op de voorraad van de loods: ${lines.map((line) => `"${line.name}" op ${line.max}`).join(', ')}.`,
    templateCappedDepot: (lines: Array<{ name: string; max: number }>) =>
      `Afgetopt op het maximum van de provincie per aanvraag: ${lines.map((line) => `"${line.name}" op ${line.max}`).join(', ')}.`,
    templateDepotLeftOut: (count: number) =>
      `${count === 1 ? '1 artikel' : `${count} artikels`} uit het depot niet toegevoegd: het depot is enkel voor posten, werkgroepen en jaarwerkingen.`,
  },
  en: {
    sourcesLabel: 'Where does it come from?',
    sources: { loods: 'Warehouse', depot: 'Depot', theokot: 'Theokot' } satisfies Record<CatalogSourceKey, string>,
    sourceLead: {
      loods: 'VTK equipment, from our warehouse.',
      depot: `From the province. Request it at least ${WEEKS} weeks ahead.`,
      theokot: 'Equipment from Theokot. They decide on it, separately from Logistics.',
    } satisfies Record<CatalogSourceKey, string>,
    sourceInfoLabel: 'How does the depot work?',
    sourceInfo: {
      loods: null,
      depot:
        'This is the lending service of the province of Flemish Brabant. Logistics orders it there and fetches it; you collect it at the warehouse on your pickup day, like other equipment.',
      theokot: null,
    } satisfies Record<CatalogSourceKey, string | null>,
    searchPlaceholder: {
      loods: 'Search equipment...',
      depot: 'Search by name, brand or number...',
      theokot: 'Search at Theokot...',
    } satisfies Record<CatalogSourceKey, string>,
    emptySource: {
      loods: 'The catalogue is still empty.',
      depot: 'The province catalogue has not been read yet. Ask logistiek@vtk.be.',
      theokot: 'Theokot has nothing to lend right now. Ask theokot@vtk.be.',
    } satisfies Record<CatalogSourceKey, string>,
    depotMarker: 'Depot',
    depotMarkerLong: 'From the province depot',
    maximum: 'Maximum',
    perTime: (max: number) => `${max} per request`,
    noMaximum: 'No maximum',
    number: 'Number',
    counters: 'Counters',
    noCounter: 'No counter listed',
    viewOnSite: 'This item on the province website',
    opensElsewhere: '(opens the province website in a new tab)',
    cartLoods: 'From the warehouse',
    cartDepot: 'From the depot (province)',
    cartTheokot: 'From Theokot',
    theokotSeparate: 'This becomes a separate request: Theokot decides on it.',
    theokotOnly: 'Theokot decides on this request.',
    theokotNoDelivery: 'A delivery by Logistics does not apply to what you request from Theokot.',
    theokotAndMore: 'You are submitting two requests: one to Logistics and one to Theokot.',
    leadTime: `Request depot equipment at least ${WEEKS} weeks ahead: Logistics still has to order it from the province.`,
    shortNotice: (days: number) =>
      `This is short notice for the depot: you collect in ${days} ${days === 1 ? 'day' : 'days'}, less than ${WEEKS} weeks. You can still request it; Logistics checks whether the province still has it.`,
    lockedOrdered: 'Already ordered from the province; you can no longer change this. If it has to change, leave a comment for Logistics.',
    lockedTeam: 'Change the quantity, decision and counter in the block "From the depot (province)".',
    lockedExtern:
      'The depot is only for posts, work groups and year committees, and you are not part of one this working year. These lines stay as they are; leave a comment for Logistics if they need to change.',
    lockedLabel: 'fixed',
    preselected: (name: string) => `"${name}" is already in your request.`,
    notInCatalogue: 'No longer in the province catalogue',
    externDepot:
      'You request the province depot through VTK for a post, work group or year committee. Below is the equipment from our warehouse.',
    externTheokot:
      'Equipment from Theokot is only for posts, work groups and year committees. Below is the equipment from our warehouse.',
    backToDepot: 'Back to the depot',
    detailIntro:
      'This is the lending service of the province of Flemish Brabant, not VTK’s. You request it like other equipment: Logistics orders it there and fetches it.',
    requestCta: 'Add to my request',
    requestHint: `Request at least ${WEEKS} weeks ahead. You collect it at the warehouse on your pickup day.`,
    noDescription: 'No description yet.',
    properties: 'Properties',
    downloads: 'Downloads',
    opensNewTab: '(opens in a new tab)',
    templateAdded: (name: string, count: number) => `${name} was added. Your request now contains ${count} items.`,
    templateNothingAdded: (name: string) => `${name} added nothing.`,
    templateSkippedLoods: (names: string[]) =>
      `Not added: ${quotedList(names, 'and')}. ${names.length === 1 ? 'It is' : 'They are'} no longer in our catalogue.`,
    templateSkippedDepot: (names: string[]) =>
      `Not added: ${quotedList(names, 'and')}. ${names.length === 1 ? 'It is' : 'They are'} no longer in the province catalogue.`,
    templateCappedLoods: (lines: Array<{ name: string; max: number }>) =>
      `Capped at the warehouse stock: ${lines.map((line) => `"${line.name}" at ${line.max}`).join(', ')}.`,
    templateCappedDepot: (lines: Array<{ name: string; max: number }>) =>
      `Capped at the province maximum per request: ${lines.map((line) => `"${line.name}" at ${line.max}`).join(', ')}.`,
    templateDepotLeftOut: (count: number) =>
      `${count === 1 ? '1 depot item' : `${count} depot items`} not added: the depot is only for posts, work groups and year committees.`,
  },
};

export type CatalogCopy = (typeof catalogCopy)['nl'];
