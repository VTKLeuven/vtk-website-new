import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import { Card, Input, Label } from "@vtk/ui";
import { hasLocale } from "@/lib/locale";
import { staticMetadata } from "@/lib/pageMetadata";
import { currentCounterDevice, getCounterActor } from "@/lib/theokotCounter-server";
import { COUNTER_LABEL_DEFAULT, COUNTER_LABEL_MAX } from "@/lib/theokotCounter";
import { SaveForm } from "@/components/ui/SaveForm";
import { pairCounterDeviceAction } from "@/app/actions/theokot-counter";
import { CounterAccessGate } from "../CounterAccessGate";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(locale)) return {};
  return staticMetadata("theokotCounter", "/theokot/balie/koppelen", locale, { noIndex: true });
}

/**
 * Maakt van deze browser de balie-pc. Dit moet op de pc zelf gebeuren: de
 * koppeling is een cookie in deze browser, niets dat je van op afstand zet.
 * Enkel voor wie Theokot beheert.
 */
export default async function TheokotCounterPairPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";

  const [actor, device] = await Promise.all([getCounterActor(), currentCounterDevice()]);
  if (!actor) return <CounterAccessGate locale={locale} path="/theokot/balie/koppelen" />;
  if (actor.kind !== "user" || !actor.manage) {
    return (
      <p className="text-sm text-vtk-muted">
        {nl
          ? "Een pc als balie koppelen kan enkel wie Theokot beheert."
          : "Only someone who manages Theokot can link a PC as the counter."}
      </p>
    );
  }

  return (
    <Card className="max-w-2xl p-5">
      <h2 className="mb-1 text-lg font-semibold">{nl ? "Deze pc koppelen als balie" : "Link this PC as the counter"}</h2>
      <div className="mb-4 space-y-2 text-sm text-vtk-muted">
        <p>
          {nl
            ? "Daarna opent deze browser de afhaalbalie, het overzicht per dag en de lijst bestelde broodjes zonder dat iemand ingelogd is. Op de rest van de site is de pc een bezoeker zonder account: geen admin, geen profiel."
            : "From then on this browser opens the pickup counter, the daily overview and the ordered sandwiches list without anyone logged in. On the rest of the site the PC is a visitor without an account: no admin, no profile."}
        </p>
        <p>
          {nl
            ? "Je wordt hier meteen uitgelogd. Wat aan de balie gebeurt, staat voortaan op naam van deze pc. Ontkoppelen doe je bij Theokot › Instellingen."
            : "You are logged out here straight away. What happens at the counter is recorded under this PC from now on. Unlink it under Theokot › Settings."}
        </p>
        {device ? (
          <p className="text-vtk-ink">
            {nl
              ? `Deze browser is al gekoppeld als "${device.label}". Opnieuw koppelen vervangt die koppeling.`
              : `This browser is already linked as "${device.label}". Linking again replaces that link.`}
          </p>
        ) : null}
      </div>
      <SaveForm
        action={pairCounterDeviceAction}
        submitLabel={nl ? "Koppel deze pc" : "Link this PC"}
        savingLabel={nl ? "Bezig met koppelen..." : "Linking..."}
        savedMessage={nl ? "Deze pc is nu de balie." : "This PC is now the counter."}
        fallbackErrorMessage={nl ? "Koppelen mislukt." : "Linking failed."}
        disableAutoTranslate
      >
        <input type="hidden" name="locale" value={locale} />
        <div>
          <Label htmlFor="counter-label">{nl ? "Naam van de pc" : "Name of the PC"}</Label>
          <Input
            id="counter-label"
            name="label"
            defaultValue={COUNTER_LABEL_DEFAULT}
            maxLength={COUNTER_LABEL_MAX}
            autoComplete="off"
            aria-describedby="counter-label-hint"
          />
          <p id="counter-label-hint" className="mt-1 text-xs text-vtk-muted">
            {nl
              ? "Zo staat ze in de lijst van balie-pc's en bij elke afhaling van deze pc."
              : "This is how it appears in the list of counter PCs and on every pickup from this PC."}
          </p>
        </div>
      </SaveForm>
    </Card>
  );
}
