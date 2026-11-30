import type { Locale } from "@vtk/i18n";
import { saveErrorMessages } from "@/lib/saveMessages";

/**
 * Foutcodes uit `app/actions/collectgo.ts` naar een melding die zegt wat er
 * misging. `DUPLICATE_ORDER`, `XTRA_FAILED` en `WRONG_CODE` staan er bewust
 * niet bij: die dragen een `detail` van de server (op welke post het nummer al
 * staat, wat Xtra antwoordde), en een vertaling hier zou die verdringen.
 */
export function collectGoErrorMessages(locale: Locale): Record<string, string> {
  const shared = saveErrorMessages(locale);
  if (locale === "nl") {
    return {
      ...shared,
      INVALID_ORDER_NUMBER: "Niet opgeslagen: een ordernummer bestaat uit cijfers, bv. 42233036. Je vindt het in de bevestigingsmail van Collect&Go.",
      MISSING_GROUP: "Niet opgeslagen: kies de post waarvoor je bestelde.",
      NOT_YOUR_GROUP: "Niet opgeslagen: je kan enkel een bestelling zetten op een post waar je zelf in zit.",
      MISSING_EVENT: "Niet opgeslagen: dat evenement bestaat niet meer; ververs de pagina.",
      MISSING_PURPOSE: "Niet opgeslagen: kies een evenement of zeg in een paar woorden waarvoor de bestelling was.",
      NOT_FOUND: "Die bestelling of dat kasticket bestaat niet meer; ververs de pagina.",
      INVALID_EMAIL: "Niet opgeslagen: dat mailadres klopt niet.",
      MISSING_PASSWORD: "Niet opgeslagen: vul het wachtwoord van het Xtra-account in.",
      BUSY: "Er loopt al een gesprek met Xtra (de achtergrondtaak of een collega). Probeer het over een minuut opnieuw.",
      INVALID_CODE: "Een code bestaat uit cijfers, meestal zes.",
      CODE_EXPIRED: "Die aanmelding is verlopen. Klik opnieuw op Aanmelden; Xtra stuurt dan een nieuwe code.",
      MISSING_EMAIL: "Vul eerst hieronder het mailadres van het Xtra-account in en sla het op: Xtra mailt de bevestigingscode daarheen.",
      NO_XTRA_COOKIES: "Daar stonden geen cookies van Xtra in. Open de ontwikkelaarstools vóór je aanmeldt (anders kent de browser de aanvragen niet), en kopieer daarna de aanvragen naar profiel.mijnxtra.be en login.myxtra.be als cURL, of exporteer ze als HAR. Een opgeslagen pagina (\"Save File\") bevat geen cookies.",
      SESSION_NOT_ACCEPTED: "Xtra aanvaardde die sessie niet: ze vroeg opnieuw het wachtwoord. Meld opnieuw aan in je browser, open Kastickets, en kopieer de aanvragen daarna.",
      NO_ROUTE: "Niet verstuurd: er is geen relay ingesteld (PRICE_BROWSER_PROXY of COLLECTGO_PROXY), en rechtstreeks vanaf de server praat de site niet met Xtra.",
    };
  }
  return {
    ...shared,
    INVALID_ORDER_NUMBER: "Not saved: an order number is digits only, e.g. 42233036. You find it in the Collect&Go confirmation email.",
    MISSING_GROUP: "Not saved: choose the post you ordered for.",
    NOT_YOUR_GROUP: "Not saved: you can only put an order on a post you belong to.",
    MISSING_EVENT: "Not saved: that event no longer exists; refresh the page.",
    MISSING_PURPOSE: "Not saved: pick an event or say in a few words what the order was for.",
    NOT_FOUND: "That order or receipt no longer exists; refresh the page.",
    INVALID_EMAIL: "Not saved: that email address is not valid.",
    MISSING_PASSWORD: "Not saved: enter the password of the Xtra account.",
    BUSY: "Xtra is already being contacted (the background task or a colleague). Try again in a minute.",
    INVALID_CODE: "A code is digits only, usually six.",
    CODE_EXPIRED: "That sign-in expired. Click Sign in again; Xtra then sends a new code.",
    MISSING_EMAIL: "Fill in and save the email address of the Xtra account below first: Xtra mails the confirmation code there.",
    NO_XTRA_COOKIES: "That contained no Xtra cookies. Open the developer tools before signing in (otherwise the browser does not keep the requests), then copy the requests to profiel.mijnxtra.be and login.myxtra.be as cURL, or export them as HAR. A saved page (\"Save File\") contains no cookies.",
    SESSION_NOT_ACCEPTED: "Xtra did not accept that session: it asked for the password again. Sign in again in your browser, open Kastickets, and copy the requests afterwards.",
    NO_ROUTE: "Not sent: no relay is configured (PRICE_BROWSER_PROXY or COLLECTGO_PROXY), and the site never talks to Xtra directly from the server.",
  };
}
