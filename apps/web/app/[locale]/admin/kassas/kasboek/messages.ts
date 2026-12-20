import type { Locale } from "@vtk/i18n";
import { saveErrorMessages } from "@/lib/saveMessages";

/** Foutcodes uit `app/actions/cashBook.ts` naar een melding die zegt wat er misging. */
export function cashBookErrorMessages(locale: Locale): Record<string, string> {
  const shared = saveErrorMessages(locale);
  if (locale === "nl") {
    return {
      ...shared,
      BAD_DATE: "Niet opgeslagen: die datum bestaat niet.",
      FUTURE_DATE: "Niet opgeslagen: die datum ligt in de toekomst.",
      BAD_AMOUNT: "Niet opgeslagen: het bedrag moet een getal boven nul zijn, bv. 125,50.",
      MISSING_DESCRIPTION: "Niet opgeslagen: vul een omschrijving in.",
      MISSING_INVOICE: "Niet opgeslagen: een aankoop met cash heeft altijd een factuur. Voeg ze toe.",
      MISSING_PROOF: "Niet opgeslagen: een ontvangst heeft altijd een bewijs, bv. het ticket van het leeggoed. Voeg het toe.",
      NOT_FOUND: "Die regel bestaat niet meer; ververs de pagina.",
      CODE_NOT_FOUND: "Niet opgeslagen: die boekhoudcode bestaat niet meer. Kies een andere.",
      MISSING_CODE: "Niet opgeslagen: een aankoop of ontvangst heeft altijd een boekhoudcode. Kies ze bij Boekhoudcode.",
      COST_CODE_REQUIRED: "Niet opgeslagen: een aankoop krijgt een kostencode, een code die met 6 begint. Kies ze bij Boekhoudcode.",
      REVENUE_CODE_REQUIRED: "Niet opgeslagen: een vaste kassa krijgt een opbrengstcode, geen kostencode (een code die met 6 begint).",
      BAD_OPENING: "Niet opgeslagen: het beginsaldo moet een bedrag van nul of meer zijn, bv. 1250,40.",
      OPENING_WITHOUT_START: "Niet opgeslagen: een beginsaldo hoort bij een startdag. Vul de dag in waarop dat saldo in de kas zat.",
      FUTURE_START: "Niet opgeslagen: de startdag ligt in de toekomst. Kies vandaag of een dag die al voorbij is.",
      BAD_FIRST_PIECE: "Niet opgeslagen: het eerste stuknummer moet een geheel getal van 1 tot 99999 zijn.",
      FIRST_PIECE_WITHOUT_START: "Niet opgeslagen: een eerste stuknummer hoort bij het boekjaar van de startdag. Vul eerst een startdag in.",
      FIRST_PIECE_TOO_LOW: "Niet opgeslagen: dat stuknummer is in het boekjaar van de startdag al uitgegeven. Het volgende nummer staat onder het veld; kies een hoger of laat het veld leeg.",
      FORBIDDEN: "Daar heb je geen rechten voor.",
    };
  }
  return {
    ...shared,
    BAD_DATE: "Not saved: that date does not exist.",
    FUTURE_DATE: "Not saved: that date lies in the future.",
    BAD_AMOUNT: "Not saved: the amount must be a number above zero, e.g. 125.50.",
    MISSING_DESCRIPTION: "Not saved: enter a description.",
    MISSING_INVOICE: "Not saved: a cash purchase always has an invoice. Add it.",
    MISSING_PROOF: "Not saved: a receipt always has proof, e.g. the ticket for the empties. Add it.",
    NOT_FOUND: "That line no longer exists; refresh the page.",
    CODE_NOT_FOUND: "Not saved: that accounting code no longer exists. Choose another.",
    MISSING_CODE: "Not saved: a purchase or receipt always has an accounting code. Choose it under Accounting code.",
    COST_CODE_REQUIRED: "Not saved: a purchase gets a cost code, one that starts with 6. Choose it under Accounting code.",
    REVENUE_CODE_REQUIRED: "Not saved: a permanent register gets a revenue code, not a cost code (one that starts with 6).",
    BAD_OPENING: "Not saved: the opening balance must be an amount of zero or more, e.g. 1250.40.",
    OPENING_WITHOUT_START: "Not saved: an opening balance needs a start date. Enter the day that balance was in the cash.",
    FUTURE_START: "Not saved: the start date lies in the future. Choose today or a day that has passed.",
    BAD_FIRST_PIECE: "Not saved: the first piece number must be a whole number from 1 to 99999.",
    FIRST_PIECE_WITHOUT_START: "Not saved: a first piece number belongs to the financial year of the start date. Enter a start date first.",
    FIRST_PIECE_TOO_LOW: "Not saved: that piece number was already given out in the start date's financial year. The next number is shown under the field; choose a higher one or leave the field empty.",
    FORBIDDEN: "You do not have the rights for that.",
  };
}
