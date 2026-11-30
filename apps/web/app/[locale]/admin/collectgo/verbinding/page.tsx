import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import { Card, Input, Label } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { DeleteButton } from "@/components/ui/DeleteIconButton";
import { hasLocale } from "@/lib/locale";
import { collectGoPageAccess } from "@/lib/collectgo/access";
import { getCollectGoConfig, getConnectionState } from "@/lib/collectgo/connection";
import { codeMailSource } from "@/lib/collectgo/mailCode";
import { describeRoute, xtraRoute } from "@/lib/collectgo/transport";
import {
  forgetCollectGoSessionAction,
  saveCollectGoConfigAction,
  submitCollectGoCodeAction,
  syncCollectGoNowAction,
} from "@/app/actions/collectgo";
import { collectGoErrorMessages } from "../messages";

/**
 * Verbinding met Xtra (Beheer): het account, de toestand van de sessie, en de
 * aanmelding met een beheerder erbij. De achtergrondtaak haalt om de zes uur
 * nieuwe kastickets; hier start je een ronde met de hand, of meld je opnieuw
 * aan als Xtra het wachtwoord vraagt. Een sms laat de site nooit vertrekken.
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
  const configured = Boolean(config.email && config.password);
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
            submitLabel={state.status === "CONNECTED" ? (nl ? "Nu synchroniseren" : "Sync now") : nl ? "Aanmelden en synchroniseren" : "Sign in and sync"}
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
                  ? "De site gooit de cookies van Xtra weg. De binnengehaalde kastickets en de gemelde bestellingen blijven. Daarna moet een beheerder opnieuw aanmelden met het wachtwoord, en kan Xtra een sms willen sturen: dan stopt de aanmelding."
                  : "The site discards the Xtra cookies. Imported receipts and registered orders stay. Afterwards an administrator has to sign in again with the password, and Xtra may want to send an SMS: the sign-in then stops."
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
            {nl ? "Vul eerst hieronder het Xtra-account in; daarna kan je aanmelden." : "Fill in the Xtra account below first; then you can sign in."}
          </p>
        ) : !route ? (
          <p className="mt-3 text-sm font-medium">
            {nl ? "Zet eerst de relay in de omgeving van de server; zonder relay blijft deze knop uit." : "Set the relay in the server environment first; without a relay this button stays off."}
          </p>
        ) : null}
        <p className="mt-3 max-w-3xl text-sm text-vtk-muted">
          {nl
            ? "De site laat nooit een sms vertrekken. Wil Xtra er een sturen, dan stopt de aanmelding en staat hierboven waarom; er gaat dan niets naar de telefoon van het account. De site haalt om de zes uur zelf nieuwe kastickets. Xtra vraagt daarbij telkens een bevestiging per mail; die mail (\"XTRA: Je verificatiecode\") leest de site zelf, en mag je negeren."
            : "The site never lets an SMS go out. If Xtra wants to send one, the sign-in stops and the reason shows above; nothing goes to the account's phone. The site fetches new receipts every six hours. Each time Xtra asks for a confirmation by email; the site reads that email (\"XTRA: Je verificatiecode\") itself, and you can ignore it."}
        </p>
      </Card>

      <Card className="p-5">
        <h2 className="text-lg font-semibold">{nl ? "Xtra-account" : "Xtra account"}</h2>
        <p className="mb-4 mt-1 max-w-3xl text-sm text-vtk-muted">
          {nl
            ? "Het account waarmee de kring bij Collect&Go bestelt. Het wachtwoord staat versleuteld in de database en wordt nergens getoond; laat het veld leeg om het te behouden."
            : "The account the organisation orders with at Collect&Go. The password is stored encrypted and never shown; leave the field empty to keep it."}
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
            <Label htmlFor="cg-password">{nl ? "Wachtwoord" : "Password"}</Label>
            <Input
              id="cg-password"
              name="password"
              type="password"
              autoComplete="new-password"
              placeholder={config.password ? (nl ? "Ongewijzigd" : "Unchanged") : ""}
              required={!config.password}
            />
          </div>
        </SaveForm>
      </Card>
    </div>
  );
}
