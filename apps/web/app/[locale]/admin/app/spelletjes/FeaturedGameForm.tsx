"use client";

import { useState } from "react";
import { Gamepad2 } from "lucide-react";
import { Input, Label } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { StorageImageField } from "@/components/admin/StorageImageField";
import { MAX_FEATURED_TEXT, MAX_FEATURED_TITLE, featuredCard, ownCover, type FeaturedGameConfig } from "@/lib/spel/featured";
import { storageKeyPath } from "@/lib/storageKeyPath";
import { saveFeaturedGameAction } from "../actions";

/**
 * Het uitgelichte spel: aan of uit, en wat er op de kaart staat. Uitzetten bewaart
 * alles, zodat dezelfde kaart later met één klik terug staat.
 */
export function FeaturedGameForm({ initial, locale }: { initial: FeaturedGameConfig; locale: "nl" | "en" }) {
  const nl = locale === "nl";
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  const [config, setConfig] = useState(initial);
  const set = <K extends keyof FeaturedGameConfig>(key: K, value: FeaturedGameConfig[K]) =>
    setConfig((current) => ({ ...current, [key]: value }));
  const own = ownCover(config.url);
  const cover = config.imageKey ? `/api/media/${storageKeyPath(config.imageKey)}` : own;
  const card = featuredCard(config, locale);

  return (
    <SaveForm
      action={saveFeaturedGameAction}
      submitLabel={t("Opslaan", "Save")}
      savingLabel={t("Bezig met opslaan", "Saving")}
      savedMessage={t("Opgeslagen. De app toont het bij de volgende keer verversen.", "Saved. The app shows it on its next refresh.")}
      errorMessages={{
        MISSING_TITLE: t("Geef het spel een naam.", "Give the game a name."),
        INVALID_LINK: t("De link moet een volledig adres zijn dat met https:// begint.", "The link has to be a full address starting with https://."),
        INVALID_IMAGE: t("Die afbeelding kan hier niet. Upload ze opnieuw.", "That image cannot be used here. Upload it again."),
      }}
      fallbackErrorMessage={t("Opslaan lukte niet.", "Saving failed.")}
      resetOnSuccess={false}
      disableAutoTranslate
      className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium" id="featured-enabled">
          {t("Toon de kaart in de app", "Show the card in the app")}
        </span>
        <span
          className="inline-flex overflow-hidden rounded-full border border-zinc-300 text-xs focus-within:ring-2 focus-within:ring-vtk-navy focus-within:ring-offset-2"
          role="radiogroup"
          aria-labelledby="featured-enabled"
        >
          {[false, true].map((value) => (
            <label
              key={String(value)}
              className={`cursor-pointer px-4 py-1.5 ${config.enabled === value ? "bg-vtk-navy text-white" : "text-zinc-600 hover:bg-zinc-50"}`}
            >
              <input
                type="radio"
                className="sr-only"
                name="enabled"
                value={value ? "1" : "0"}
                checked={config.enabled === value}
                onChange={() => set("enabled", value)}
              />
              {value ? t("Aan", "On") : t("Uit", "Off")}
            </label>
          ))}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="featured-title">{t("Naam", "Name")}</Label>
          <Input
            id="featured-title"
            name="title"
            maxLength={MAX_FEATURED_TITLE}
            value={config.title}
            onChange={(event) => set("title", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="featured-url">Link</Label>
          <Input
            id="featured-url"
            name="url"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={config.url}
            onChange={(event) => set("url", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="featured-text-nl">{t("Korte uitleg (Nederlands)", "Short text (Dutch)")}</Label>
          <Input
            id="featured-text-nl"
            name="textNl"
            maxLength={MAX_FEATURED_TEXT}
            value={config.textNl}
            onChange={(event) => set("textNl", event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="featured-text-en">{t("Korte uitleg (Engels)", "Short text (English)")}</Label>
          <Input
            id="featured-text-en"
            name="textEn"
            maxLength={MAX_FEATURED_TEXT}
            value={config.textEn}
            onChange={(event) => set("textEn", event.target.value)}
          />
          <p className="mt-1 text-xs text-zinc-500">{t("Leeg: de Nederlandse uitleg.", "Empty: the Dutch text.")}</p>
        </div>
      </div>

      <StorageImageField
        defaultKey={initial.imageKey}
        locale={locale}
        label={t("Omslag", "Cover")}
        fallbackUrl={own ?? undefined}
        emptyHint={own ? t("Standaardomslag", "Default cover") : undefined}
        helpText={t(
          "Ongeveer vierkant, met het onderwerp in het midden. Zonder omslag toont de app een icoon.",
          "Roughly square, with the subject in the middle. Without a cover the app shows an icon.",
        )}
        srContext={t("omslag van het uitgelichte spel", "cover of the featured game")}
        minWidth={320}
        onChange={(key) => set("imageKey", key || null)}
      />

      <section aria-labelledby="featured-preview" className="rounded-xl bg-zinc-50 p-4">
        <h3 id="featured-preview" className="text-sm font-semibold">
          {t("Zo ziet het eruit", "What it looks like")}
        </h3>
        {card ? (
          <div className="mt-3 flex max-w-sm items-stretch gap-3 overflow-hidden rounded-[20px] bg-white pr-3 shadow-sm">
            <span className="grid min-h-[104px] w-[104px] shrink-0 place-items-center bg-vtk-yellow bg-cover bg-center" style={cover ? { backgroundImage: `url("${cover}")` } : undefined}>
              {cover ? null : <Gamepad2 aria-hidden size={36} className="text-vtk-navy" />}
            </span>
            <span className="flex min-w-0 flex-1 flex-col justify-center py-3">
              <span className="font-bold text-vtk-navy">{card.title}</span>
              <span className="text-sm text-zinc-600">{card.text}</span>
            </span>
            <span className="self-center rounded-full bg-vtk-navy px-3.5 py-2 text-sm font-semibold text-vtk-yellow">{t("Spelen", "Play")}</span>
          </div>
        ) : (
          <p className="mt-2 text-sm text-zinc-500">
            {config.enabled
              ? t("Vul een naam en een link in.", "Fill in a name and a link.")
              : t("De kaart staat uit: de app toont ze niet.", "The card is off: the app does not show it.")}
          </p>
        )}
      </section>
    </SaveForm>
  );
}
