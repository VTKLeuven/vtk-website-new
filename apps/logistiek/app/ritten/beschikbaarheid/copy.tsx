'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { AvailabilityKind } from '@/lib/availability-day';
import { AVAILABILITY_KIND_COPY } from '@/lib/availability-kinds';
import type { LogistiekLocale } from '@/lib/i18n-shared';

/**
 * De teksten van het intekenscherm, in beide talen (N3).
 *
 * Dit scherm was het enige van de ledenkant dat enkel Nederlands kende: wie de
 * site in het Engels zette, kreeg hier een half vertaalde pagina. Eén
 * woordenboek naast de componenten, en de taal via een context, zodat ze niet
 * door elke component heen moet.
 */
const COPY = {
  nl: {
    saving: 'Opslaan...',
    saved: 'Bewaard',
    cancel: 'Annuleren',
    brushGroup: 'Wat duid je aan',
    gridLabel: 'Je beschikbaarheid deze week, per uur',
    gridHelp:
      'Sleep over de vakjes, of Shift-klik om een blok te vullen. Een klik op een dag of een uur vult de hele kolom of rij. Met het toetsenbord: pijltjes, Spatie, en Shift+pijl voor een blok.',
    hourColumn: 'Uur',
    fillDay: (day: string, kind: string) => `Hele ${day}: ${kind}`,
    eraseDay: (day: string) => `Hele ${day} wissen`,
    fillHour: (hour: string, kind: string) => `${hour} op elke dag: ${kind}`,
    eraseHour: (hour: string) => `${hour} op elke dag wissen`,
    tripThen: 'je rijdt dan al een rit',
    tripLegend: 'je rit',
    previous: 'Vorige',
    next: 'Volgende',
    back: 'Terug naar mijn ritten',
    swipe: 'Veeg over de uren.',
    previousWeek: 'Vorige week',
    nextWeek: 'Volgende week',
    erase: 'Wissen',
    at: 'om',
    nightNote: 'De nacht hoort bij de avond ervoor.',
    nothingMarked: 'Nog niets aangeduid',
    hours: (count: number) => `${count}u`,
    notePlaceholderShort: 'Nota voor deze week (optioneel)',
    noteLabel: 'Algemene nota voor deze week',
    copied: 'Vorige week overgenomen.',
    copying: 'Overnemen...',
    copyButton: 'Neem vorige week over',
    copyTitle: 'Vorige week overnemen?',
    copyConfirm: 'Vorige week overnemen',
    copyDescription: (current: number, previous: number) =>
      `${
        current === 1
          ? 'Het venster dat nu in deze week staat, verdwijnt'
          : `De ${current} vensters die nu in deze week staan, verdwijnen`
      }; in de plaats ${
        previous === 1 ? 'komt het venster' : `komen de ${previous} vensters`
      } van vorige week, op dezelfde uren. Je weeknota blijft staan.`,
    undo: 'Ongedaan maken',
    restored: 'Teruggezet zoals het stond.',
    tripsAsk: 'Hoeveel ritten?',
    tripsPill: (done: number, wanted: number) => `Ritten: ${done} van ${wanted}`,
    tripsPerWeekLabel: 'Hoeveel ritten wil je per week?',
    tripsPerWeekUnit: 'per week, gewoonlijk',
    tripsPerWeekUnitShort: 'ritten',
    tripsHint:
      'Een voorkeur, geen limiet: Logistiek ziet het achter je naam en vraagt eerst wie nog ruimte heeft, maar kan je altijd meer vragen. Leeg laten mag.',
    tripsUsual: 'Zoals gewoonlijk',
    tripsThisWeek: 'Deze week liever',
    tripsThisWeekField: 'Aantal ritten deze week',
    tripsDone: (count: number) =>
      count === 0 ? 'Je hebt deze week nog geen rit.' : count === 1 ? 'Je hebt deze week al 1 rit.' : `Je hebt deze week al ${count} ritten.`,
    tripsSave: 'Opslaan',
    tripsSaved: 'Aantal ritten opgeslagen.',
    tripsErrors: {
      NOT_VAN_DRIVER: 'Enkel karchauffeurs geven door hoeveel ze willen rijden.',
      INVALID_WEEK: 'Die week begrijp ik niet. Herlaad de pagina.',
      INVALID_NUMBER: `Vul een aantal van 0 tot 20 in, of laat het leeg.`,
    } as Record<string, string>,
  },
  en: {
    saving: 'Saving...',
    saved: 'Saved',
    cancel: 'Cancel',
    brushGroup: 'What are you marking',
    gridLabel: 'Your availability this week, per hour',
    gridHelp:
      'Drag over the cells, or Shift-click to fill a block. Clicking a day or an hour fills the whole column or row. With the keyboard: arrows, Space, and Shift+arrow for a block.',
    hourColumn: 'Hour',
    fillDay: (day: string, kind: string) => `All of ${day}: ${kind}`,
    eraseDay: (day: string) => `Erase all of ${day}`,
    fillHour: (hour: string, kind: string) => `${hour} on every day: ${kind}`,
    eraseHour: (hour: string) => `Erase ${hour} on every day`,
    tripThen: 'you already have a trip then',
    tripLegend: 'your trip',
    previous: 'Previous',
    next: 'Next',
    back: 'Back to my trips',
    swipe: 'Swipe over the hours.',
    previousWeek: 'Previous week',
    nextWeek: 'Next week',
    erase: 'Erase',
    at: 'at',
    nightNote: 'The night belongs to the evening before.',
    nothingMarked: 'Nothing marked yet',
    hours: (count: number) => `${count}h`,
    notePlaceholderShort: 'Note for this week (optional)',
    noteLabel: 'General note for this week',
    copied: 'Last week copied.',
    copying: 'Copying...',
    copyButton: 'Copy last week',
    copyTitle: 'Copy last week?',
    copyConfirm: 'Copy last week',
    copyDescription: (current: number, previous: number) =>
      `${
        current === 1
          ? 'The window that is in this week now disappears'
          : `The ${current} windows that are in this week now disappear`
      }; instead ${
        previous === 1 ? 'the window' : `the ${previous} windows`
      } from last week come in, at the same times. Your week note stays.`,
    undo: 'Undo',
    restored: 'Restored as it was.',
    tripsAsk: 'How many trips?',
    tripsPill: (done: number, wanted: number) => `Trips: ${done} of ${wanted}`,
    tripsPerWeekLabel: 'How many trips do you want per week?',
    tripsPerWeekUnit: 'per week, usually',
    tripsPerWeekUnitShort: 'trips',
    tripsHint:
      'A preference, not a limit: Logistics sees it next to your name and asks those with room first, but can always ask you for more. You can leave it empty.',
    tripsUsual: 'As usual',
    tripsThisWeek: 'This week rather',
    tripsThisWeekField: 'Number of trips this week',
    tripsDone: (count: number) =>
      count === 0 ? 'You have no trip this week yet.' : count === 1 ? 'You already have 1 trip this week.' : `You already have ${count} trips this week.`,
    tripsSave: 'Save',
    tripsSaved: 'Number of trips saved.',
    tripsErrors: {
      NOT_VAN_DRIVER: 'Only van drivers say how much they want to drive.',
      INVALID_WEEK: 'That week is not valid. Reload the page.',
      INVALID_NUMBER: 'Enter a number from 0 to 20, or leave it empty.',
    } as Record<string, string>,
  },
} satisfies Record<LogistiekLocale, Record<string, unknown>>;

export type AvailabilityCopy = (typeof COPY)['nl'] & {
  locale: LogistiekLocale;
  kindLabel: (kind: AvailabilityKind) => string;
  kindShort: (kind: AvailabilityKind) => string;
  kindHint: (kind: AvailabilityKind) => string;
};

function build(locale: LogistiekLocale): AvailabilityCopy {
  const kinds = AVAILABILITY_KIND_COPY[locale];
  return {
    ...COPY[locale],
    locale,
    kindLabel: (kind) => kinds.label[kind],
    kindShort: (kind) => kinds.short[kind],
    kindHint: (kind) => kinds.hint[kind],
  };
}

const BUILT: Record<LogistiekLocale, AvailabilityCopy> = { nl: build('nl'), en: build('en') };

const AvailabilityCopyContext = createContext<AvailabilityCopy>(BUILT.nl);

export function AvailabilityCopyProvider({ locale, children }: { locale: LogistiekLocale; children: ReactNode }) {
  return <AvailabilityCopyContext.Provider value={BUILT[locale]}>{children}</AvailabilityCopyContext.Provider>;
}

/** De teksten van het intekenscherm, in de taal van de pagina. */
export function useAvailabilityCopy(): AvailabilityCopy {
  return useContext(AvailabilityCopyContext);
}
