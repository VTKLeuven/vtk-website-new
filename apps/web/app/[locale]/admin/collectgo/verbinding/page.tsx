import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import { Card, Input, Label, Textarea } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { FileField } from "@/components/ui/FileField";
import { DeleteButton } from "@/components/ui/DeleteIconButton";
import { hasLocale } from "@/lib/locale";
import { collectGoPageAccess } from "@/lib/collectgo/access";
import { getCollectGoConfig, getConnectionState } from "@/lib/collectgo/connection";
import { codeMailSource } from "@/lib/collectgo/mailCode";
import { describeRoute, xtraRoute } from "@/lib/collectgo/transport";
import {
  adoptCollectGoSessionAction,
  forgetCollectGoSessionAction,
  saveCollectGoConfigAction,
  submitCollectGoCodeAction,
  syncCollectGoNowAction,
} from "@/app/actions/collectgo";
import { collectGoErrorMessages } from "../messages";

/**
 * Verbinding met Xtra (Beheer): het account, de toestand van de sessie, en de
 * aanmelding met een beheerder erbij. De achtergrondtaak haalt om de zes uur
 * nieuwe kastickets; hier start je een ronde met de hand, of neem je de sessie
 * over uit je eigen browser als Xtra opnieuw het wachtwoord vraagt (vanaf de
 * server volgt daarop een sms, en die laat de site nooit vertrekken).
 */
export default async function CollectGoConnectionPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";
  const base = `${nl ? "" : "/en"}/admin/collectgo`;
  const access = await collectGoPageAccess(`${nl ? "" : "/en"}/inloggen?next=${base}/verbinding`);
  if (!access.canManage) {
    return <p className="text-sm text-vtk-muted">{nl ? "Enkel voor Beheer." : "Administration only."}</p>;
  }
  const [state, config, mailSource] = await Promise.all([getConnectionState(), getCollectGoConfig(), codeMailSource()]);
  const errorMessages = collectGoErrorMessages(locale);
  const when = (epoch: number | null) =>
    epoch
      ? new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", { timeZone: "Europe/Brussels", dateStyle: "medium", timeStyle: "short" }).format(new Date(epoch))
      : nl
        ? "nog nooit"
        : "never";
  const statusText: Record<typeof state.status, string> = nl
    ? {
        NOT_CONNECTED: "Niet verbonden",
        CONNECTED: "Verbonden",
        NEEDS_LOGIN: "Aanmelden nodig",
        WAITING_FOR_CODE: "Wacht op een code",
      }
    : { NOT_CONNECTED: "Not connected", CONNECTED: "Connected", NEEDS_LOGIN: "Sign-in needed", WAITING_FOR_CODE: "Waiting for a code" };
  const hasSession = state.jar.length > 0;
  const configured = Boolean(config.email && (config.password || hasSession));
  const route = describeRoute(xtraRoute());
  const common = {
    savingLabel: nl ? "Bezig met Xtra..." : "Talking to Xtra...",
    fallbackErrorMessage: nl ? "Het gesprek met Xtra liep mis." : "Talking to Xtra failed.",
    errorMessages,
    disableAutoTranslate: true,
  };

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <h2 className="text-lg font-semibold">{nl ? "Toestand" : "Status"}</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[13rem_1fr]">
          <dt className="text-vtk-muted">{nl ? "Verbinding" : "Connection"}</dt>
          <dd className="font-medium">{statusText[state.status]}</dd>
          <dt className="text-vtk-muted">{nl ? "Laatste aanmelding" : "Last sign-in"}</dt>
          <dd>{when(state.lastLoginAt)}</dd>
          <dt className="text-vtk-muted">{nl ? "Laatste geslaagde ronde" : "Last successful sync"}</dt>
          <dd>
            {when(state.lastSyncOkAt)}
            {state.lastSyncOkAt ? (nl ? ` (${state.lastImported} nieuw)` : ` (${state.lastImported} new)`) : ""}
          </dd>
          <dt className="text-vtk-muted">{nl ? "Langs" : "Route"}</dt>
          <dd>
            {route
              ? nl
                ? `De relay ${route}; de site praat nooit rechtstreeks vanaf de server met Xtra.`
                : `The relay ${route}; the site never talks to Xtra directly from the server.`
              : nl
                ? "Geen relay ingesteld (PRICE_BROWSER_PROXY of COLLECTGO_PROXY). Zonder relay praat de site niet met Xtra."
                : "No relay configured (PRICE_BROWSER_PROXY or COLLECTGO_PROXY). Without a relay the site does not talk to Xtra."}
          </dd>
          <dt className="text-vtk-muted">{nl ? "Code uit de mailbox" : "Code from the mailbox"}</dt>
          <dd>
            {mailSource
              ? nl
                ? `Ja: de site leest de mailcode zelf uit ${mailSource.mailbox} (${mailSource.kind === "gmail" ? "Gmail, via de Google-koppeling" : "IMAP"}).`
                : `Yes: the site reads the email code itself from ${mailSource.mailbox} (${mailSource.kind === "gmail" ? "Gmail, via the Google connection" : "IMAP"}).`
              : nl
                ? "Nee: zonder Google-koppeling of COLLECTENGO_IMAP_* typ je de mailcode zelf in, en meldt de site niet vanzelf opnieuw aan."
                : "No: without the Google connection or COLLECTENGO_IMAP_* you type the email code yourself, and the site does not sign in again on its own."}
          </dd>
        </dl>
        {state.lastError ? (
          <p className="mt-3 rounded-xl border border-vtk-blue/15 p-3 text-sm" style={{ boxShadow: "inset 3px 0 0 var(--yellow)" }}>
            {state.lastError}
          </p>
        ) : null}

        {state.status === "WAITING_FOR_CODE" && state.pending ? (
          <div className="mt-5">
            <h3 className="font-semibold">
              {nl ? `Code uit de mail aan ${config.email}` : `Code from the email to ${config.email}`}
            </h3>
            <p className="mb-3 mt-1 text-sm text-vtk-muted">
              {nl
                ? 'De site kon de mailbox niet zelf lezen. De mail heet "XTRA: Je verificatiecode" en komt via de groep Logistiek binnen.'
                : 'The site could not read the mailbox itself. The email is called "XTRA: Je verificatiecode" and arrives via the Logistiek group.'}
            </p>
            <SaveForm
              {...common}
              action={submitCollectGoCodeAction}
              className="flex flex-wrap items-end gap-3"
              submitLabel={nl ? "Code insturen" : "Submit code"}
              savedMessage={nl ? "Aangemeld bij Xtra" : "Signed in to Xtra"}
            >
              <div>
                <Label htmlFor="cg-code">{nl ? "Code" : "Code"}</Label>
                <Input id="cg-code" name="code" inputMode="numeric" autoComplete="one-time-code" required className="w-36" />
              </div>
            </SaveForm>
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap items-start gap-3">
          <SaveForm
            {...common}
            action={syncCollectGoNowAction}
            submitLabel={
              state.status === "CONNECTED" || hasSession
                ? nl
                  ? "Nu synchroniseren"
                  : "Sync now"
                : nl
                  ? "Aanmelden met wachtwoord"
                  : "Sign in with password"
            }
            savedMessage={nl ? "Klaar" : "Done"}
            submitDisabled={!configured || !route}
          />
          {state.jar.length > 0 ? (
            <DeleteButton
              action={forgetCollectGoSessionAction}
              fields={{}}
              title={nl ? "Sessie bij Xtra vergeten?" : "Forget the Xtra session?"}
              description={
                nl
                  ? "De site gooit de cookies van Xtra weg. De binnengehaalde kastickets en de gemelde bestellingen blijven. Daarna haalt de site niets meer op tot iemand de sessie opnieuw overneemt uit zijn browser."
                  : "The site discards the Xtra cookies. Imported receipts and registered orders stay. Afterwards the site fetches nothing until someone takes over the session from their browser again."
              }
              confirmLabel={nl ? "Vergeten" : "Forget"}
              cancelLabel={nl ? "Annuleren" : "Cancel"}
              successMessage={nl ? "Sessie vergeten" : "Session forgotten"}
            >
              {nl ? "Sessie vergeten" : "Forget session"}
            </DeleteButton>
          ) : null}
        </div>
        {!configured ? (
          <p className="mt-3 text-sm font-medium">
            {nl
              ? "Vul eerst onderaan het mailadres van het Xtra-account in, en neem dan de sessie over uit je browser."
              : "Fill in the email address of the Xtra account at the bottom first, then take over the session from your browser."}
          </p>
        ) : !route ? (
          <p className="mt-3 text-sm font-medium">
            {nl ? "Zet eerst de relay in de omgeving van de server; zonder relay blijft deze knop uit." : "Set the relay in the server environment first; without a relay this button stays off."}
          </p>
        ) : null}
        <p className="mt-3 max-w-3xl text-sm text-vtk-muted">
          {nl
            ? "De site haalt om de zes uur zelf nieuwe kastickets. Xtra vraagt daarbij telkens een bevestiging per mail; die mail (\"XTRA: Je verificatiecode\") leest de site zelf, en mag je negeren. Een sms laat de site nooit vertrekken: wil Xtra er een sturen, dan stopt de aanmelding en staat hierboven waarom."
            : "The site fetches new receipts every six hours. Each time Xtra asks for a confirmation by email; the site reads that email (\"XTRA: Je verificatiecode\") itself, and you can ignore it. The site never lets an SMS go out: if Xtra wants to send one, the sign-in stops and the reason shows above."}
        </p>
      </Card>

      <Card className="p-5" style={hasSession && state.status === "CONNECTED" ? undefined : { boxShadow: "inset 3px 0 0 var(--yellow)" }}>
        <h2 className="text-lg font-semibold">{nl ? "Sessie uit je browser" : "Session from your browser"}</h2>
        <p className="mt-1 max-w-3xl text-sm text-vtk-muted">
          {nl
            ? "Vanaf de server vraagt Xtra na het wachtwoord een sms; in je eigen browser niet. Meld daarom aan in je browser en geef de site die sessie. Daarna gaat de server zelf verder, met de code uit de mail. Doe dit opnieuw wanneer de toestand hierboven \"Aanmelden nodig\" zegt."
            : "From the server, Xtra asks for an SMS after the password; in your own browser it does not. So sign in in your browser and hand that session to the site. The server then carries on by itself, with the code from the email. Do this again when the status above says \"Sign-in needed\"."}
        </p>
        <div className="mt-4 grid gap-5 text-sm lg:grid-cols-3">
          {browserSteps(nl, config.email).map((browser) => (
            <section key={browser.name} aria-labelledby={`cg-steps-${browser.id}`}>
              <h3 id={`cg-steps-${browser.id}`} className="font-semibold">
                {browser.name}
              </h3>
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                {browser.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </section>
          ))}
        </div>
        <SaveForm
          {...common}
          action={adoptCollectGoSessionAction}
          className="mt-4 space-y-3"
          submitLabel={nl ? "Sessie overnemen" : "Take over session"}
          savedMessage={nl ? "Sessie overgenomen" : "Session taken over"}
          submitDisabled={!config.email || !route}
          resetOnSuccess
        >
          <div>
            <Label htmlFor="cg-curl">{nl ? "Aanvragen als cURL" : "Requests as cURL"}</Label>
            <Textarea
              id="cg-curl"
              name="curl"
              rows={6}
              spellCheck={false}
              autoComplete="off"
              aria-describedby="cg-curl-hint"
              className="font-mono text-xs"
              placeholder="curl 'https://profiel.mijnxtra.be/receipts' -b '__session=...'"
            />
          </div>
          <div>
            <p className="mb-1 text-sm font-medium">{nl ? "Of een HAR-bestand (Safari, Firefox)" : "Or a HAR file (Safari, Firefox)"}</p>
            <FileField
              name="har"
              accept=".har,application/json"
              locale={locale}
              chooseLabel={nl ? "HAR-bestand kiezen" : "Choose HAR file"}
              hint={nl ? "Kies je een bestand, dan telt dat en niet wat hierboven staat." : "If you choose a file, it counts and the text above does not."}
            />
            <p id="cg-curl-hint" className="mt-2 text-xs text-vtk-muted">
              {nl
                ? "De site bewaart enkel de cookies van login.myxtra.be en profiel.mijnxtra.be, versleuteld; de rest van wat je plakt, niet. Met die cookies kan je de kastickets van de kring lezen: plak ze nergens anders."
                : "The site only keeps the cookies of login.myxtra.be and profiel.mijnxtra.be, encrypted; nothing else you paste. Those cookies read the organisation's receipts: do not paste them anywhere else."}
            </p>
          </div>
        </SaveForm>
      </Card>

      <Card className="p-5">
        <h2 className="text-lg font-semibold">{nl ? "Xtra-account" : "Xtra account"}</h2>
        <p className="mb-4 mt-1 max-w-3xl text-sm text-vtk-muted">
          {nl
            ? "Het account waarmee de kring bij Collect&Go bestelt. Het mailadres is nodig: Xtra mailt de bevestigingscode daarheen. Het wachtwoord is optioneel; vanaf de server volgt er meestal een sms op, dus de sessie uit je browser is de gewone weg. Het staat versleuteld in de database en wordt nergens getoond; laat het veld leeg om het te behouden."
            : "The account the organisation orders with at Collect&Go. The email address is required: Xtra mails the confirmation code there. The password is optional; from the server an SMS usually follows, so the session from your browser is the normal route. It is stored encrypted and never shown; leave the field empty to keep it."}
        </p>
        <SaveForm
          action={saveCollectGoConfigAction}
          className="grid gap-4 sm:grid-cols-2"
          submitLabel={nl ? "Account opslaan" : "Save account"}
          savingLabel={nl ? "Bezig met opslaan..." : "Saving..."}
          savedMessage={nl ? "Account opgeslagen" : "Account saved"}
          fallbackErrorMessage={nl ? "Het account kon niet opgeslagen worden." : "The account could not be saved."}
          errorMessages={errorMessages}
          disableAutoTranslate
        >
          <div>
            <Label htmlFor="cg-email">{nl ? "Mailadres" : "Email"}</Label>
            <Input id="cg-email" name="email" type="email" autoComplete="off" required defaultValue={config.email} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="cg-mailbox">{nl ? "Mailbox met de verificatiecode" : "Mailbox with the verification code"}</Label>
            <Input
              id="cg-mailbox"
              name="codeMailbox"
              type="email"
              autoComplete="off"
              defaultValue={config.codeMailbox}
              placeholder={nl ? "Leeg: het beheerdersaccount van de Google-koppeling" : "Empty: the admin account of the Google connection"}
              aria-describedby="cg-mailbox-hint"
              className="sm:max-w-md"
            />
            <p id="cg-mailbox-hint" className="mt-1 text-xs text-vtk-muted">
              {nl
                ? "Een @vtk.be-mailbox waar de mail van Xtra (aan het mailadres hierboven) ook in belandt. De site leest ze via Gmail; het service-account heeft daarvoor gmail.readonly in de delegatie nodig."
                : "A @vtk.be mailbox that also receives the Xtra email (sent to the address above). The site reads it via Gmail; the service account needs gmail.readonly in its delegation."}
            </p>
          </div>
          <div>
            <Label htmlFor="cg-password">{nl ? "Wachtwoord (optioneel)" : "Password (optional)"}</Label>
            <Input
              id="cg-password"
              name="password"
              type="password"
              autoComplete="new-password"
              placeholder={config.password ? (nl ? "Ongewijzigd" : "Unchanged") : ""}
            />
          </div>
        </SaveForm>
      </Card>
    </div>
  );
}

/**
 * Hoe je in elke browser de sessie bij Xtra meeneemt. Twee dingen gelden overal:
 * de ontwikkelaarstools staan open vóór de aanmelding (een aanvraag van daarvoor
 * kent de browser niet, zonder cookies), en ze bewaren de aanvragen over een
 * navigatie heen, want de blijvende sessie komt binnen op login.myxtra.be,
 * vlak voor de browser naar het profiel springt. Chrome krijgt cURL en geen HAR:
 * zijn HAR-export laat de cookies standaard weg.
 */
function browserSteps(nl: boolean, email: string): Array<{ id: string; name: string; steps: string[] }> {
  const account = email || (nl ? "het Xtra-account" : "the Xtra account");
  const signIn = nl
    ? `Ga in datzelfde tabblad naar profiel.mijnxtra.be, meld aan als ${account} en open Kastickets tot je de lijst ziet. Vraagt Xtra een bevestiging, kies dan "Via e-mail".`
    : `In that same tab, go to profiel.mijnxtra.be, sign in as ${account} and open Kastickets until you see the list. If Xtra asks for a confirmation, choose "Via e-mail".`;
  if (nl) {
    return [
      {
        id: "chrome",
        name: "Chrome of Edge",
        steps: [
          'Open een nieuw tabblad, dan de ontwikkelaarstools (Cmd+Option+I, of F12) en het tabblad Network. Vink "Keep log" aan (in oudere versies "Preserve log").',
          signIn,
          'Typ xtra in het filterveld van Network. Klik rechts op de bovenste rij van de lijst (welke rij maakt niet uit: je kopieert ze allemaal), kies Copy en dan "Copy all listed as cURL (bash)" (in oudere versies "Copy all as cURL (bash)").',
          "Plak alles in het tekstvak hieronder en klik op Sessie overnemen. Geen HAR: Chrome laat daar de cookies uit weg.",
        ],
      },
      {
        id: "safari",
        name: "Safari",
        steps: [
          'Zet in Safari > Instellingen > Geavanceerd "Toon ontwikkelfuncties" aan, als dat nog niet zo is.',
          'Open een nieuw tabblad, dan de Web Inspector (Cmd+Option+I) en het tabblad Network. Klik op de knop met de streepjes naast "All" ("Other filter options") en vink "Preserve Requests" aan.',
          signIn,
          'Klik rechtsboven in Network op Export (of rechts op een naam, "Export HAR"), bewaar het bestand en kies het hieronder bij HAR-bestand.',
          'Staat Export grijs, kopieer dan twee aanvragen: klik rechts op de naam van een aanvraag naar login.myxtra.be die na de aanmelding kwam (bv. perftrace, met als initiator confirmed), kies "Copy as cURL" en plak in het tekstvak. Doe hetzelfde voor een aanvraag naar profiel.mijnxtra.be (bv. personal-data), op een nieuwe regel.',
          "Klik op Sessie overnemen.",
        ],
      },
      {
        id: "firefox",
        name: "Firefox",
        steps: [
          'Open een nieuw tabblad, dan de ontwikkelaarstools (Cmd+Option+I, of F12) en het tabblad Netwerk. Zet bij het tandwiel rechtsboven "Logboeken behouden" (Persist Logs) aan.',
          signIn,
          'Klik rechts op de bovenste rij van de lijst (welke rij maakt niet uit: je bewaart ze allemaal) en kies "Alles opslaan als HAR" (Save All As HAR).',
          "Kies dat bestand hieronder bij HAR-bestand en klik op Sessie overnemen.",
        ],
      },
    ];
  }
  return [
    {
      id: "chrome",
      name: "Chrome or Edge",
      steps: [
        'Open a new tab, then the developer tools (Cmd+Option+I, or F12) and the Network tab. Tick "Keep log" (in older versions "Preserve log").',
        signIn,
        'Type xtra in the Network filter. Right-click the top row of the list (any row will do: you copy them all), choose Copy, then "Copy all listed as cURL (bash)" (in older versions "Copy all as cURL (bash)").',
        "Paste everything into the text box below and click Take over session. No HAR: Chrome leaves the cookies out of it.",
      ],
    },
    {
      id: "safari",
      name: "Safari",
      steps: [
        'Turn on "Show features for web developers" in Safari > Settings > Advanced, if it is not on yet.',
        'Open a new tab, then the Web Inspector (Cmd+Option+I) and the Network tab. Click the button with the lines next to "All" ("Other filter options") and tick "Preserve Requests".',
        signIn,
        'Click Export at the top right of Network (or right-click a name, "Export HAR"), save the file and choose it below under HAR file.',
        'If Export is greyed out, copy two requests instead: right-click the name of a request to login.myxtra.be made after signing in (e.g. perftrace, initiated by confirmed), choose "Copy as cURL" and paste it into the text box. Do the same for a request to profiel.mijnxtra.be (e.g. personal-data), on a new line.',
        "Click Take over session.",
      ],
    },
    {
      id: "firefox",
      name: "Firefox",
      steps: [
        'Open a new tab, then the developer tools (Cmd+Option+I, or F12) and the Network tab. Turn on "Persist Logs" under the gear at the top right.',
        signIn,
        'Right-click the top row of the list (any row will do: you save them all) and choose "Save All As HAR".',
        "Choose that file below under HAR file and click Take over session.",
      ],
    },
  ];
}
