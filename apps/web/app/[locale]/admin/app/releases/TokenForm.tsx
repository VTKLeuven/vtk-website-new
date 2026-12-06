"use client";

import { Input, Label } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { saveAppReleaseTokenAction } from "../actions";

/**
 * De GitHub-token waarmee de site de workflows start, enkel voor een superadmin.
 * Na opslaan staat ze versleuteld en wordt ze niet meer getoond.
 */
export function TokenForm({ source, nl }: { source: "database" | "environment" | null; nl: boolean }) {
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  return (
    <SaveForm
      action={saveAppReleaseTokenAction}
      submitLabel={t("Token opslaan", "Save token")}
      savingLabel={t("Bezig met opslaan", "Saving")}
      savedMessage={t("De token is opgeslagen.", "The token is saved.")}
      errorMessages={{
        EMPTY_TOKEN: t("Vul een token in.", "Enter a token."),
        INVALID_TOKEN: t(
          "Dat is geen GitHub-token: die begint met ghp_ of github_pat_.",
          "That is not a GitHub token: it starts with ghp_ or github_pat_.",
        ),
        TOKEN_REJECTED: t(
          "GitHub weigert deze token. Kijk na of ze niet verlopen of ingetrokken is.",
          "GitHub rejected this token. Check that it has not expired or been revoked.",
        ),
        TOKEN_VERIFY_FAILED: t(
          "Kon de token niet controleren bij GitHub. Probeer het zo opnieuw.",
          "Could not verify the token with GitHub. Please try again.",
        ),
      }}
      fallbackErrorMessage={t("Opslaan lukte niet.", "Saving failed.")}
      secondarySubmit={
        source === "database"
          ? {
              name: "intent",
              value: "clear",
              label: t("Token wissen", "Clear token"),
              confirm: {
                title: t("Token wissen?", "Clear token?"),
                description: t(
                  "De token in de database is dan weg. Staat APP_RELEASES_GITHUB_TOKEN op de server, dan geldt die; anders kan niemand nog een build starten tot er een nieuwe staat.",
                  "The token in the database is removed. If APP_RELEASES_GITHUB_TOKEN is set on the server, that one applies; otherwise nobody can start a build until a new one is set.",
                ),
                confirmLabel: t("Wissen", "Clear"),
                cancelLabel: t("Annuleren", "Cancel"),
              },
            }
          : undefined
      }
      className="space-y-3"
    >
      <p className="text-sm text-zinc-500">
        {source === "database"
          ? t("Er staat een token in de database.", "A token is stored in the database.")
          : source === "environment"
            ? t("De token komt uit APP_RELEASES_GITHUB_TOKEN op de server.", "The token comes from APP_RELEASES_GITHUB_TOKEN on the server.")
            : t("Er is nog geen token.", "No token yet.")}
      </p>
      <div>
        <Label htmlFor="release-token">GitHub-token</Label>
        <Input
          id="release-token"
          name="token"
          type="password"
          autoComplete="off"
          placeholder={source ? t("leeg laten om te behouden", "leave empty to keep") : "ghp_..."}
        />
        <p className="mt-1 text-xs text-zinc-500">
          {t(
            "Een classic token met de scope repo, van iemand met schrijfrechten op VTKLeuven/vtk-app en d1ff1cult0/schuss-elo. Een fine-grained token kan maar bij één eigenaar.",
            "A classic token with the repo scope, from someone with write access to VTKLeuven/vtk-app and d1ff1cult0/schuss-elo. A fine-grained token is limited to one owner.",
          )}
        </p>
      </div>
    </SaveForm>
  );
}
