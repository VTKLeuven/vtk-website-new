"use client";

import { useState } from "react";
import { Input, Label, Select, Textarea } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { startAppReleaseAction } from "../actions";

/**
 * Een build starten van één app: welke platformen, welke versie, en of ze daarna
 * naar TestFlight en de Play Console gaat. De bevestiging herhaalt precies wat er
 * vertrekt, want indienen bij Google op productie is niet terug te draaien.
 */
export function ReleaseForm({
  appKey,
  appName,
  version,
  nl,
  disabled,
}: {
  appKey: string;
  appName: string;
  version: string;
  nl: boolean;
  disabled: boolean;
}) {
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  const [ios, setIos] = useState(true);
  const [android, setAndroid] = useState(true);
  const [submit, setSubmit] = useState(true);
  const [ver, setVer] = useState(version);
  const [track, setTrack] = useState("internal");
  const [status, setStatus] = useState("draft");
  const [changesNotSentForReview, setChangesNotSentForReview] = useState(false);

  const targets = [
    ios ? (submit ? t("iOS naar TestFlight", "iOS to TestFlight") : "iOS") : null,
    android
      ? submit
        ? t(
            `Android naar de track ${track} (${status === "draft" ? "als concept" : "meteen uitgerold"}${changesNotSentForReview ? ", handmatige review" : ""})`,
            `Android to the ${track} track (${status === "draft" ? "as a draft" : "rolled out right away"}${changesNotSentForReview ? ", manual review" : ""})`,
          )
        : "Android"
      : null,
  ].filter(Boolean);

  return (
    <SaveForm
      action={startAppReleaseAction}
      submitLabel={t("Build starten", "Start build")}
      savingLabel={t("Bezig met starten", "Starting")}
      savedMessage={t("De build is gestart. Hij verschijnt zo in de lijst.", "The build has started. It shows up in the list shortly.")}
      errorMessages={{
        NO_PLATFORM: t("Kies minstens één platform.", "Choose at least one platform."),
        INVALID_VERSION: t("Een versie ziet eruit als 1.6.1.", "A version looks like 1.6.1."),
        INVALID_TRACK: t("Kies een track en een status uit de lijst.", "Choose a track and a status from the list."),
        UNKNOWN_APP: t("Die app kennen we niet.", "Unknown app."),
        NO_TOKEN: t(
          "Er is nog geen GitHub-token ingesteld. Een superadmin zet ze onderaan deze pagina.",
          "No GitHub token is set yet. A superadmin sets it at the bottom of this page.",
        ),
        GITHUB_UNAUTHORIZED: t(
          "GitHub weigerde de token. Kijk na of de token nog geldig is en schrijfrechten heeft op de repo.",
          "GitHub rejected the token. Check that it is still valid and has write access to the repo.",
        ),
        GITHUB_INVALID_INPUTS: t(
          "De workflow op GitHub weigerde de opgegeven inputs of branch. Kijk of android-release.yml en ios-release.yml op main up-to-date zijn.",
          "The GitHub workflow rejected the inputs or branch. Check that android-release.yml and ios-release.yml on main are up to date.",
        ),
        GITHUB_FAILED: t(
          "GitHub weigerde de build te starten. Kijk na of de token nog geldig is en schrijfrechten heeft op de repo.",
          "GitHub refused to start the build. Check that the token is still valid and can write to the repo.",
        ),
        PARTIAL: t(
          "Eén platform is gestart, het andere niet. Kijk in de lijst welke loopt en probeer het andere opnieuw.",
          "One platform started, the other did not. Check the list for which one runs and retry the other.",
        ),
      }}
      fallbackErrorMessage={t("De build starten lukte niet.", "Starting the build failed.")}
      resetOnSuccess={false}
      submitDisabled={disabled || (!ios && !android)}
      confirmSubmit={{
        title: t(`${appName} ${ver} bouwen?`, `Build ${appName} ${ver}?`),
        description: (
          <>
            {t("Dit start op GitHub Actions: ", "This starts on GitHub Actions: ")}
            {targets.join(t(" en ", " and "))}.{" "}
            {submit
              ? t(
                  "Na de build staat ze bij Apple of Google; voor de App Store moet je ze daarna nog zelf aan de versie koppelen en indienen.",
                  "After the build it is with Apple or Google; for the App Store you still attach it to the version and submit it yourself.",
                )
              : t("De build blijft als bestand bij de run staan.", "The build stays as a file on the run.")}
          </>
        ),
        confirmLabel: t("Starten", "Start"),
        cancelLabel: t("Annuleren", "Cancel"),
        destructive: false,
      }}
      className="space-y-4"
    >
      <input type="hidden" name="app" value={appKey} />

      <fieldset className="flex flex-wrap gap-4">
        <legend className="sr-only">{t("Platformen", "Platforms")}</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="platform:ios" checked={ios} onChange={(e) => setIos(e.target.checked)} />
          iOS
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="platform:android" checked={android} onChange={(e) => setAndroid(e.target.checked)} />
          Android
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="submit" checked={submit} onChange={(e) => setSubmit(e.target.checked)} />
          {t("Na de build indienen bij Apple en Google", "Submit to Apple and Google after the build")}
        </label>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor={`version-${appKey}`}>{t("Versie", "Version")}</Label>
          <Input
            id={`version-${appKey}`}
            name="version"
            value={ver}
            onChange={(e) => setVer(e.target.value)}
            inputMode="decimal"
            pattern="\d+\.\d+\.\d+"
            required
            autoComplete="off"
          />
        </div>
        {android && submit ? (
          <>
            <div>
              <Label htmlFor={`track-${appKey}`}>{t("Track op Google Play", "Google Play track")}</Label>
              <Select id={`track-${appKey}`} name="track" value={track} onChange={(e) => setTrack(e.target.value)}>
                <option value="internal">{t("Interne test", "Internal testing")}</option>
                <option value="production">{t("Productie", "Production")}</option>
              </Select>
            </div>
            <div>
              <Label htmlFor={`status-${appKey}`}>{t("Status", "Status")}</Label>
              <Select id={`status-${appKey}`} name="status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="draft">{t("Concept", "Draft")}</option>
                <option value="completed">{t("Meteen uitrollen", "Roll out right away")}</option>
              </Select>
            </div>
          </>
        ) : null}
      </div>
      {android && submit ? (
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="changesNotSentForReview"
              checked={changesNotSentForReview}
              onChange={(e) => setChangesNotSentForReview(e.target.checked)}
            />
            {t(
              "Niet automatisch indienen voor review (nodig bij een afgekeurde of concept-app in Play Console)",
              "Do not send for review automatically (needed when the app is rejected or still in draft in Play Console)",
            )}
          </label>
          <div>
            <Label htmlFor={`notes-${appKey}`}>{t("Wat is er nieuw (Google Play, Nederlands)", "What's new (Google Play, Dutch)")}</Label>
            <Textarea id={`notes-${appKey}`} name="notes" maxLength={500} rows={3} />
            <p className="mt-1 text-xs text-zinc-500">
              {t(
                "Leeg laten neemt de tekst uit de repo, of anders het laatste commitbericht.",
                "Leave empty to use the text in the repo, or else the last commit message.",
              )}
            </p>
          </div>
        </div>
      ) : null}
      <p className="text-xs text-zinc-500">
        {t(
          "De versie staat vooraf op die in app.json op main. Een versie die Apple al goedkeurde, neemt geen build meer aan: kies dan een hogere.",
          "The version defaults to the one in app.json on main. A version Apple already approved takes no more builds: pick a higher one.",
        )}
      </p>
    </SaveForm>
  );
}
