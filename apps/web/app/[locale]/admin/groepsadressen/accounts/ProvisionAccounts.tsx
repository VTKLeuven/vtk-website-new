"use client";

import { useUnsentGuard } from "@/components/ui/unsentGuard";
import { useActionState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@vtk/ui";
import { SearchPicker } from "@/components/admin/SearchPicker";
import { useToast } from "@/components/ui/toast";
import { createGoogleAccountsAction } from "./actions";
import { PROVISION_IDLE } from "./state";

export type ProvisionRow = {
  userId: string;
  name: string;
  email: string;
  mode: "create" | "existing";
  blocked: string | null;
  /** Enkel bij een kiesploeg: het privéadres waar de mail naartoe gaat. */
  forwardTo: string | null;
};

/**
 * Het voorbeeld en de uitvoering in één scherm.
 *
 * Geen `SaveForm`: die meldt enkel of het gelukt is, en hier komt er meer uit.
 * De wachtwoorden zijn eenmalig; ze staan nergens in de database en zijn na een
 * herlaadbeurt weg. Dat staat er ook zo bij, want anders sluit iemand het scherm
 * en is de ploeg buitengesloten.
 */
export function ProvisionAccounts({
  nl,
  sources,
  selectedSource,
  basePath,
  planLabel,
  isKiesploeg,
  kiesploegOrgUnit,
  rows,
  disabled,
}: {
  nl: boolean;
  sources: { value: string; label: string }[];
  selectedSource: string;
  basePath: string;
  planLabel: string | null;
  isKiesploeg: boolean;
  /** De OU zonder Gmail van de ploeg, of `null` bij een ploeg zonder eigen OU. */
  kiesploegOrgUnit: string | null;
  rows: ProvisionRow[];
  disabled: boolean;
}) {
  const router = useRouter();
  const unsent = useUnsentGuard();
  const [state, formAction, pending] = useActionState(unsent.state(createGoogleAccountsAction), PROVISION_IDLE);
  const showToast = useToast();
  const lastNonce = useRef(0);

  const t = nl
    ? {
        source: "Voor wie",
        choose: "Kies een post of kiesploeg",
        plan: (label: string) => `Voorstel voor ${label}`,
        member: "Lid",
        address: "Adres",
        forwardTo: "Doorsturen naar",
        noForward: "nog geen privéadres: mail naar dit account bouncet tot het ingevuld is",
        create: "Geselecteerde accounts aanmaken",
        creating: "Bezig met aanmaken...",
        nothing: "Niemand die een account nodig heeft.",
        results: "Aangemaakt",
        password: "Wachtwoord",
        passwordHelp:
          "Het eerste wachtwoord is het r-nummer van het lid, in kleine letters (r0123456); bij de eerste aanmelding moet het lid zelf een nieuw wachtwoord kiezen. Wie geen r-nummer heeft, kreeg een willekeurig wachtwoord: dat staat nergens bewaard en is na het verlaten van dit scherm weg, geef het door.",
        error: "Fout",
        kiesploegNote: (ou: string | null) =>
          ou
            ? `Nieuwe accounts komen in ${ou}, waar Gmail uit staat: ze dienen voor Chat en Drive, en de mail gaat naar het privéadres (de CSV voor de Admin console staat op het kiesploegscherm). Wie al een account heeft (bv. een praesidiumlid), krijgt geen tweede account en komt met zijn eigen adres in de lijst van de ploeg.`
            : "Deze ploeg heeft nog geen eigen organisatie-eenheid (in te vullen op het kiesploegscherm): nieuwe accounts komen dan in de beperkte OU uit de instellingen. Wie al een account heeft, krijgt geen tweede account en komt met zijn eigen adres in de lijst van de ploeg.",
        noPassword: "geen nieuw wachtwoord: bestaand account",
        rNumberPassword: "r-nummer",
      }
    : {
        source: "For whom",
        choose: "Pick a post or kiesploeg",
        plan: (label: string) => `Proposal for ${label}`,
        member: "Member",
        address: "Address",
        forwardTo: "Forward to",
        noForward: "no private address yet: mail to this account bounces until it is filled in",
        create: "Create selected accounts",
        creating: "Creating...",
        nothing: "Nobody needs an account.",
        results: "Created",
        password: "Password",
        passwordHelp:
          "The first password is the member's r-number in lower case (r0123456); the member has to pick a new one at first sign-in. Anyone without an r-number got a random password: it is stored nowhere and is gone once you leave this screen, so pass it on.",
        error: "Error",
        kiesploegNote: (ou: string | null) =>
          ou
            ? `New accounts go into ${ou}, where Gmail is off: they are for Chat and Drive, and mail goes to the private address (the CSV for the Admin console is on the kiesploeg screen). Someone who already has an account (a praesidium member, say) gets no second account and joins the team list with their own address.`
            : "This team has no organisational unit of its own yet (set it on the kiesploeg screen): new accounts then go into the restricted OU from the settings. Someone who already has an account gets no second account and joins the team list with their own address.",
        noPassword: "no new password: existing account",
        rNumberPassword: "r-number",
      };

  useEffect(() => {
    if (state.status === "idle" || state.nonce === lastNonce.current) return;
    lastNonce.current = state.nonce;
    if (state.status === "error") {
      showToast({
        message: errorMessage(state.code, nl),
        variant: "error",
        duration: 0,
      });
      return;
    }
    const failed = state.created.filter((c) => c.error).length;
    showToast({
      message: nl
        ? `${state.created.length - failed} accounts aangemaakt${failed ? `, ${failed} mislukt` : ""}.`
        : `${state.created.length - failed} accounts created${failed ? `, ${failed} failed` : ""}.`,
      variant: failed ? "error" : "success",
      ...(failed ? { duration: 0 } : {}),
    });
  }, [state, nl, showToast]);

  const creatable = rows.filter((row) => row.blocked === null);

  return (
    <div className="space-y-6">
      <div className="w-80 max-w-full">
        <label className="mb-1 block text-sm font-medium text-vtk-ink" htmlFor="provision-source">
          {t.source}
        </label>
        <SearchPicker
          id="provision-source"
          options={sources}
          value={selectedSource}
          onChange={(value) => router.push(value ? `${basePath}?bron=${encodeURIComponent(value)}` : basePath)}
          placeholder={t.choose}
          searchPlaceholder={nl ? "Zoek, bv. Cultuur" : "Search, e.g. Cultuur"}
          ariaLabel={t.source}
          emptyText={(q) => (nl ? `Geen post of kiesploeg "${q}".` : `No post or kiesploeg "${q}".`)}
        />
      </div>

      {planLabel && (
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="bron" value={selectedSource} />
          <h2 className="text-base font-semibold text-vtk-ink">{t.plan(planLabel)}</h2>
          {isKiesploeg && <p className="max-w-3xl text-xs text-zinc-500">{t.kiesploegNote(kiesploegOrgUnit)}</p>}

          {rows.length === 0 ? (
            <p className="text-sm text-zinc-500">{t.nothing}</p>
          ) : (
            <div className="relative overflow-x-auto rounded-2xl border border-vtk-blue/15 bg-white">
              <table className="w-full min-w-[40rem] text-sm">
                <thead className="border-b border-vtk-blue/10 text-left text-xs uppercase tracking-wide text-zinc-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">
                      <span className="sr-only">{t.create}</span>
                    </th>
                    <th className="px-4 py-3 font-medium">{t.member}</th>
                    <th className="px-4 py-3 font-medium">{t.address}</th>
                    {isKiesploeg && <th className="px-4 py-3 font-medium">{t.forwardTo}</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.userId} className="border-b border-vtk-blue/5 last:border-0">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          name="userId"
                          value={row.userId}
                          defaultChecked={row.blocked === null}
                          disabled={row.blocked !== null}
                          aria-label={row.name}
                        />
                      </td>
                      <td className="px-4 py-3 font-medium text-vtk-ink">{row.name}</td>
                      <td className="px-4 py-3 text-zinc-600">
                        {row.email || "-"}
                        {row.blocked && (
                          <span className={`block text-xs ${row.mode === "existing" ? "text-zinc-500" : "text-amber-700"}`}>
                            {row.blocked}
                          </span>
                        )}
                      </td>
                      {isKiesploeg && (
                        <td className="px-4 py-3 text-zinc-600">
                          {row.mode === "existing" ? (
                            "-"
                          ) : row.forwardTo ? (
                            row.forwardTo
                          ) : (
                            <span className="text-xs text-amber-700">{t.noForward}</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <Button type="submit" disabled={pending || disabled || creatable.length === 0}>
            {pending ? t.creating : t.create}
          </Button>
        </form>
      )}

      {state.status === "done" && (
        <section className="space-y-2">
          <h2 className="text-base font-semibold text-vtk-ink">{t.results}</h2>
          <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {t.passwordHelp}
          </p>
          <div className="relative overflow-x-auto rounded-2xl border border-vtk-blue/15 bg-white">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="border-b border-vtk-blue/10 text-left text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-4 py-3 font-medium">{t.member}</th>
                  <th className="px-4 py-3 font-medium">{t.address}</th>
                  <th className="px-4 py-3 font-medium">{t.password}</th>
                </tr>
              </thead>
              <tbody>
                {state.created.map((account) => (
                  <tr key={account.userId} className="border-b border-vtk-blue/5 last:border-0">
                    <td className="px-4 py-3 font-medium text-vtk-ink">{account.name}</td>
                    <td className="px-4 py-3 text-zinc-600">{account.email}</td>
                    <td className="px-4 py-3">
                      {account.password ? (
                        <>
                          <code className="rounded bg-vtk-blue-soft/60 px-2 py-1">
                            {account.password}
                          </code>
                          {account.passwordIsRNumber ? (
                            <span className="ml-2 text-xs text-zinc-500">{t.rNumberPassword}</span>
                          ) : null}
                        </>
                      ) : !account.error ? (
                        <span className="text-xs text-zinc-500">{t.noPassword}</span>
                      ) : (
                        <span className="text-xs text-red-700">
                          {t.error}: {account.error}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

/** Foutcode uit de action naar een vertaalde melding. */
function errorMessage(code: string, nl: boolean): string {
  const messages: Record<string, { nl: string; en: string }> = {
    NOT_CONFIGURED: {
      nl: "Google Workspace is nog niet ingesteld.",
      en: "Google Workspace is not set up yet.",
    },
    GOOGLE_UNREACHABLE: {
      nl: "Google is niet bereikbaar; probeer het straks opnieuw.",
      en: "Google is unreachable; try again later.",
    },
    NOTHING_SELECTED: { nl: "Niets aangevinkt.", en: "Nothing selected." },
    INVALID_INPUT: { nl: "Onbekende bron.", en: "Unknown source." },
  };
  const entry = messages[code];
  if (!entry) return nl ? "Aanmaken is mislukt." : "Creating failed.";
  return nl ? entry.nl : entry.en;
}
