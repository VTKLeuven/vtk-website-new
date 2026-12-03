/**
 * Welk e-mailadres de ticketshop invult voor een ingelogd lid, en welke adressen
 * van dat lid zijn eigen adressen zijn. Puur, zodat het testbaar is zonder
 * database; `viewerContact.ts` haalt de velden op.
 *
 * Een lid kiest in zijn account tussen de universiteitsmail (de login) en een
 * persoonlijke mail. De shop vult het gekozen adres in, en daar gaan de tickets
 * dan ook heen (de bevestiging gaat naar `buyerEmail`).
 */
import { preferredEmail } from "@/lib/brevo/contacts";

export type ContactEmailFields = {
  email: string;
  personalEmail: string | null;
  emailPreference: "UNIVERSITY" | "PERSONAL";
};

export type TicketViewerContact = {
  /** Het adres dat de shop invult. */
  email: string;
  /** Elk adres dat van dit account is, in kleine letters. */
  ownEmails: string[];
};

/**
 * @param user de velden uit de database, of `null` als die niet te lezen
 *   waren; dan blijft het de login-mail uit de sessie.
 */
export function ticketViewerContact(
  sessionEmail: string,
  user: ContactEmailFields | null,
): TicketViewerContact {
  if (!user) return { email: sessionEmail, ownEmails: [sessionEmail.trim().toLowerCase()] };
  const own = [user.email, sessionEmail, user.personalEmail]
    .filter((value): value is string => Boolean(value?.trim()))
    .map((value) => value.trim().toLowerCase());
  return { email: preferredEmail(user), ownEmails: [...new Set(own)] };
}
