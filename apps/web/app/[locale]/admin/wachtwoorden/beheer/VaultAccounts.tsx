"use client";

import { useState } from "react";
import { Input, Label } from "@vtk/ui";
import { DeleteIconButton } from "@/components/ui/DeleteIconButton";
import { deleteVaultAccountAction } from "../actions";

export type AccountRow = {
  id: string;
  email: string;
  name: string;
  /** Naam van het VTK-lid met dit adres, wanneer er een is. */
  memberName: string | null;
  /** Zit dit jaar in een gekoppelde post: na verwijderen komt er een nieuwe uitnodiging. */
  inLinkedPost: boolean;
  invitedOnly: boolean;
  lastActive: string | null;
  isBot: boolean;
};

/**
 * De accounts in de kluis, met een verwijderknop voor wie zijn master password
 * vergeten is. Enkel zichtbaar wanneer het admin-token ingevuld is; zonder kan
 * de site de accounts niet lezen.
 */
export function VaultAccounts({
  nl,
  accounts,
  error,
}: {
  nl: boolean;
  accounts: AccountRow[] | null;
  error: string | null;
}) {
  const [query, setQuery] = useState("");

  const t = nl
    ? {
        title: "Accounts",
        intro:
          "Iemand die zijn master password vergeten is, raakt niet meer in zijn kluis, en niemand kan dat wachtwoord resetten. Verwijder dan hier het account: zit die persoon nog in een gekoppelde post, dan krijgt die meteen een nieuwe uitnodiging en kiest bij de volgende aanmelding met VTK een nieuw master password.",
        noToken:
          "Om accounts te zien en te verwijderen, vul je bij Admin -> IT het admin-token van Vaultwarden in. Zie docs/wachtwoorden.md.",
        filter: "Zoeken",
        filterPlaceholder: "Naam of e-mailadres",
        account: "Account",
        status: "Status",
        lastActive: "Laatst actief",
        never: "nooit",
        bot: "botaccount van de site",
        invited: "nog nooit aangemeld",
        linked: "in een gekoppelde post",
        notLinked: "geen gekoppelde post",
        none: "Geen accounts gevonden.",
        delete: "Account verwijderen",
      }
    : {
        title: "Accounts",
        intro:
          "Someone who forgot their master password can no longer open their vault, and nobody can reset that password. Delete the account here: if the person is still in a linked post, they are invited again right away and choose a new master password at their next VTK sign-in.",
        noToken:
          "To see and delete accounts, fill in the Vaultwarden admin token at Admin -> IT. See docs/wachtwoorden.md.",
        filter: "Search",
        filterPlaceholder: "Name or email address",
        account: "Account",
        status: "Status",
        lastActive: "Last active",
        never: "never",
        bot: "the site's bot account",
        invited: "never signed in",
        linked: "in a linked post",
        notLinked: "no linked post",
        none: "No accounts found.",
        delete: "Delete account",
      };

  const errorMessages = nl
    ? {
        NO_ADMIN_TOKEN: "Niet verwijderd: het admin-token van de kluis is niet ingevuld.",
        BOT_ACCOUNT: "Niet verwijderd: dit is het botaccount waar de hele koppeling op draait.",
        ACCOUNT_GONE: "Dit account bestaat niet meer in de kluis.",
        LAST_OWNER: "Niet verwijderd: dit account is de laatste eigenaar van een organisatie.",
        VAULT_UNREACHABLE: "Niet verwijderd: de kluis antwoordde niet of weigerde het admin-token.",
      }
    : {
        NO_ADMIN_TOKEN: "Not deleted: the vault admin token is not filled in.",
        BOT_ACCOUNT: "Not deleted: this is the bot account the whole integration runs on.",
        ACCOUNT_GONE: "This account no longer exists in the vault.",
        LAST_OWNER: "Not deleted: this account is the last owner of an organisation.",
        VAULT_UNREACHABLE: "Not deleted: the vault did not answer or refused the admin token.",
      };

  const q = query.trim().toLowerCase();
  const shown = (accounts ?? []).filter(
    (a) =>
      !q ||
      a.email.includes(q) ||
      a.name.toLowerCase().includes(q) ||
      (a.memberName ?? "").toLowerCase().includes(q),
  );

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">{t.title}</h2>
        <p className="mt-1 text-sm text-zinc-500">{t.intro}</p>
      </div>

      {accounts === null ? (
        <p className="rounded-2xl border border-vtk-blue/15 bg-white p-5 text-sm text-zinc-600">
          {error ?? t.noToken}
        </p>
      ) : (
        <>
          <div className="max-w-sm">
            <Label htmlFor="vault-account-filter">{t.filter}</Label>
            <Input
              id="vault-account-filter"
              type="search"
              value={query}
              placeholder={t.filterPlaceholder}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {/* `relative`: zie CLAUDE.md over sr-only in een horizontale scroller. */}
          <div className="relative overflow-x-auto rounded-2xl border border-vtk-blue/15 bg-white">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="border-b border-vtk-blue/10 text-left text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-4 py-3 font-medium">{t.account}</th>
                  <th className="px-4 py-3 font-medium">{t.status}</th>
                  <th className="px-4 py-3 font-medium">{t.lastActive}</th>
                  <th className="px-4 py-3 text-right font-medium">
                    <span className="sr-only">{t.delete}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-zinc-500">
                      {t.none}
                    </td>
                  </tr>
                )}
                {shown.map((a) => {
                  const display = a.memberName ?? (a.name || a.email);
                  return (
                    <tr key={a.id} className="border-b border-vtk-blue/5 last:border-0">
                      <td className="px-4 py-3">
                        <span className="block font-medium text-vtk-ink">{display}</span>
                        <span className="block text-xs text-zinc-500">{a.email}</span>
                      </td>
                      <td className="px-4 py-3 text-zinc-600">
                        {a.isBot
                          ? t.bot
                          : [a.invitedOnly ? t.invited : null, a.inLinkedPost ? t.linked : t.notLinked]
                              .filter(Boolean)
                              .join(", ")}
                      </td>
                      <td className="px-4 py-3 text-zinc-500">{a.lastActive ?? t.never}</td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end">
                          {!a.isBot && (
                            <DeleteIconButton
                              action={deleteVaultAccountAction}
                              fields={{ accountId: a.id }}
                              label={t.delete}
                              srLabel={`${t.delete}: ${a.email}`}
                              title={nl ? "Kluisaccount verwijderen?" : "Delete vault account?"}
                              description={describe(nl, a, display)}
                              confirmLabel={t.delete}
                              cancelLabel={nl ? "Annuleren" : "Cancel"}
                              successMessage={
                                a.inLinkedPost
                                  ? nl
                                    ? "Account verwijderd. Er is een nieuwe uitnodiging verstuurd."
                                    : "Account deleted. A new invitation has been sent."
                                  : nl
                                    ? "Account verwijderd."
                                    : "Account deleted."
                              }
                              errorMessages={errorMessages}
                              errorFallback={nl ? "Niet verwijderd." : "Not deleted."}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/** Wat er weg is en wat blijft (zie CLAUDE.md over destructieve acties). */
function describe(nl: boolean, a: AccountRow, display: string): string {
  if (nl) {
    const gone = `Het kluisaccount van ${display} (${a.email}) verdwijnt, met alles in de persoonlijke kluis: die wachtwoorden zijn met het master password versleuteld en komen niet terug.`;
    const kept = a.inLinkedPost
      ? " De wachtwoorden van de post blijven in de kluis staan. Omdat deze persoon nog in een gekoppelde post zit, komt er meteen een nieuwe uitnodiging: bij de volgende aanmelding met VTK kiest die een nieuw master password en ziet die de wachtwoorden van de post opnieuw."
      : " De wachtwoorden van de posten blijven in de kluis staan. Deze persoon zit in geen gekoppelde post, dus er komt geen nieuwe uitnodiging.";
    return gone + kept;
  }
  const gone = `The vault account of ${display} (${a.email}) is removed, with everything in the personal vault: those passwords are encrypted with the master password and cannot be recovered.`;
  const kept = a.inLinkedPost
    ? " The post's passwords stay in the vault. Because this person is still in a linked post, a new invitation follows right away: at their next VTK sign-in they choose a new master password and see the post's passwords again."
    : " The posts' passwords stay in the vault. This person is in no linked post, so no new invitation follows.";
  return gone + kept;
}
