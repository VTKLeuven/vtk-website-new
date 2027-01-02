"use client";

import { useState } from "react";
import { Input, Label } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { allLeuvenActive, type AllLeuvenConfig } from "@/lib/app-api/studyAllLeuvenRules";
import { saveAllLeuvenAction } from "../actions";

/** Heel Leuven aan of uit, met een laatste dag zodat niemand het uitzetten moet onthouden. */
export function AllLeuvenForm({ initial, today, locale }: { initial: AllLeuvenConfig; today: string; locale: "nl" | "en" }) {
  const nl = locale === "nl";
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  const [on, setOn] = useState(initial.on);
  const [until, setUntil] = useState(initial.until ?? "");
  const active = allLeuvenActive({ on, until: until || null }, today);

  return (
    <SaveForm
      action={saveAllLeuvenAction}
      submitLabel={t("Opslaan", "Save")}
      savingLabel={t("Bezig met opslaan", "Saving")}
      savedMessage={t("Opgeslagen. De app volgt bij de volgende keer verversen.", "Saved. The app follows on its next refresh.")}
      errorMessages={{
        INVALID_DATE: t("Kies een geldige laatste dag, of laat ze leeg.", "Choose a valid last day, or leave it empty."),
        PAST_DATE: t("Die laatste dag is al voorbij.", "That last day has already passed."),
      }}
      fallbackErrorMessage={t("Opslaan lukte niet.", "Saving failed.")}
      resetOnSuccess={false}
      disableAutoTranslate
      className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5"
    >
      <div>
        <h2 className="text-base font-semibold" id="all-leuven-title">
          {t("Heel Leuven", "All of Leuven")}
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-zinc-500">
          {t(
            "Eén eiland in Blokken met wat alle leden vandaag bouwen, elke dag opnieuw. Wie iets bouwde, staat er enkel met zijn initialen. Uit: de app toont er niets van.",
            "One island in Blokken with everything members build today, starting over every day. Builders are shown by their initials only. Off: the app shows nothing of it.",
          )}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
        <span
          className="inline-flex overflow-hidden rounded-full border border-zinc-300 text-xs focus-within:ring-2 focus-within:ring-vtk-navy focus-within:ring-offset-2"
          role="radiogroup"
          aria-labelledby="all-leuven-title"
        >
          {[false, true].map((value) => (
            <label
              key={String(value)}
              className={`cursor-pointer px-4 py-1.5 ${on === value ? "bg-vtk-navy text-white" : "text-zinc-600 hover:bg-zinc-50"}`}
            >
              <input type="radio" className="sr-only" name="on" value={value ? "1" : "0"} checked={on === value} onChange={() => setOn(value)} />
              {value ? t("Aan", "On") : t("Uit", "Off")}
            </label>
          ))}
        </span>
        <div>
          <Label htmlFor="all-leuven-until">{t("Laatste dag (mag leeg blijven)", "Last day (optional)")}</Label>
          <Input id="all-leuven-until" name="until" type="date" value={until} onChange={(event) => setUntil(event.target.value)} />
        </div>
      </div>
      <p className="text-sm text-zinc-500" aria-live="polite">
        {active
          ? until
            ? t("Staat in de app tot en met die dag en gaat dan vanzelf uit.", "Shown in the app up to and including that day, then turns itself off.")
            : t("Staat in de app tot je het hier uitzet.", "Shown in the app until you turn it off here.")
          : t("Staat nu niet in de app.", "Not shown in the app now.")}
      </p>
    </SaveForm>
  );
}
