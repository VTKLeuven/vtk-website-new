import { dayPartLabel } from '@/lib/uitleen';
import type { LogikotCheck } from '@/lib/logikot';
import type { LogikotRequestView } from '@/lib/uitleen-server/logikot';
import type { ChecklistRequest } from './checklist';

/**
 * Van wat de query geeft naar wat de digitale lijst krijgt: een kort
 * afhaalmoment voor de kop, en of er nog iets aan te tikken valt.
 */

const shortDay = new Intl.DateTimeFormat('nl-BE', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

/** "za 26 dec., namiddag" (de afhaaldag is een `@db.Date`, dus in UTC gelezen). */
export function shortPickup(date: Date, part: string | null): string {
  const label = dayPartLabel(part);
  return label ? `${shortDay.format(date)}, ${label}` : shortDay.format(date);
}

const LOCKED: Record<string, string | null> = {
  APPROVED: null,
  PICKED_UP: 'De lijst ligt vast; terugdraaien kan op de aanvraag.',
  RETURNED: 'Teruggebracht: de lijst ligt vast.',
  REQUESTED: 'Nog niet goedgekeurd: klaarzetten en meegeven kan pas na het goedkeuren.',
  REJECTED: 'Deze aanvraag is afgewezen: er gaat niets mee.',
  CANCELLED: 'Deze aanvraag is geannuleerd: er gaat niets mee.',
};

export function toChecklistRequest(view: LogikotRequestView): ChecklistRequest {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { pickupDate, ...rest } = view;
  return {
    ...rest,
    pickupLabel: shortPickup(view.pickupDate, view.pickupPart),
    lockedReason: view.status in LOCKED ? LOCKED[view.status] : 'Deze lijst ligt vast.',
  };
}

/**
 * Met welke keuze de lijst opent: wat in het adres staat, anders Meegeven zodra
 * alles klaarstaat (of al mee is), en anders Klaarzetten.
 */
export function initialMode(modus: string | undefined, requests: LogikotRequestView[]): LogikotCheck {
  if (modus === 'klaar' || modus === 'mee') return modus;
  const lines = requests.flatMap((request) => request.sections.flatMap((section) => section.lines));
  return lines.length > 0 && lines.every((line) => line.klaar.done) ? 'mee' : 'klaar';
}
