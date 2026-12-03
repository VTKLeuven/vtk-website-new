"use client";

import Link from "@/components/ui/Link";
import { Input, Label } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { DeleteButton, DeleteIconButton } from "@/components/ui/DeleteIconButton";
import { InfoTip } from "@/components/ui/InfoTip";
import { DownloadIcon } from "@/components/ui/icons";
import { AddKiesploegMembers } from "./AddKiesploegMembers";
import { KiesploegMemberTable } from "./KiesploegMemberTable";
import {
  addKiesploegPostAction,
  createKiesploegListsAction,
  deleteKiesploegAction,
  removeKiesploegPostAction,
  saveKiesploegAction,
} from "./actions";

export type KiesploegFunctionCode = "PRAESES" | "VICE" | "SECRETARIS" | "BEHEER";

export type KiesploegRow = {
  id: string;
  code: string;
  workingYear: number;
  formalName: string;
  informalName: string | null;
  accountTemplate: string;
  listTemplate: string;
  teamTemplate: string;
  /** De OU zonder Gmail; `null` = de oude werkwijze met de beperkte OU uit de config. */
  orgUnitPath: string | null;
  /** Het adres van de hele ploeg, zoals `teamTemplate` het oplevert. */
  teamEmail: string;
  addressMap: {
    href: string;
    /** Accounts zonder Gmail met een privéadres: die staan in het bestand. */
    ready: number;
    /** Accounts zonder Gmail zonder privéadres: hun mail bouncet. */
    missing: string[];
  };
  active: boolean;
  current: boolean;
  /** Is 15 juli van het werkingsjaar voorbij? */
  tookOffice: boolean;
  /** Wanneer de sync de kiesploegadressen weghaalde, of `null`. */
  transitionedLabel: string | null;
  /** Staat de postverdeling van dat werkingsjaar al in de site? */
  postsEntered: boolean;
  posts: { id: string; code: string; name: string; isG5: boolean; listEmail: string }[];
  members: {
    id: string;
    userId: string;
    name: string;
    postId: string | null;
    role: "MEMBER" | "LEAD";
    function: KiesploegFunctionCode | null;
    forwardTo: string | null;
    googleEmail: string | null;
    accountState: "RESTRICTED" | "ALIAS_SENDER" | "FULL" | "SUSPENDED" | "NO_GMAIL" | null;
    /** Een kiesploegadres van voor december 2026 dat op het account staat, of `null`. */
    aliasEmail: string | null;
    aliasRemoved: boolean;
    /** Heeft dit lid een post in het werkingsjaar van de ploeg? */
    hasPostInYear: boolean;
    keepAccount: boolean;
  }[];
};

export function KiesploegAdmin({
  nl,
  rows,
  domain,
  configured,
  nextWorkingYear,
  accountsHref,
}: {
  nl: boolean;
  rows: KiesploegRow[];
  domain: string;
  configured: boolean;
  nextWorkingYear: number;
  accountsHref: string;
}) {
  const t = nl
    ? {
        title: "Kiesploeg",
        intro:
          "De opkomende ploeg met haar eigen posten en adressen. De ploeg mailt vanaf haar privéadressen. Wie al een @vtk.be-account heeft (bv. een praesidiumlid), komt daarmee in de lijst van de ploeg (epsilon@vtk.be), voor chatruimtes en de drive. Wie er nog geen heeft, krijgt voornaam.naam@vtk.be in de organisatie-eenheid van de ploeg, waar Gmail uit staat; mail naar dat adres gaat naar het privéadres. Op 15 juli van het werkingsjaar wordt wie een post heeft volwaardig, en wordt wie geen post kreeg geschorst.",
        notConfigured:
          "Google Workspace is nog niet ingesteld (Admin > IT). Je kan de ploeg hier al klaarzetten; accounts aanmaken kan pas daarna.",
        settings: "Instellingen",
        code: "Code",
        codeHelp: "Komt in elk adres terug, bv. epsilon (epsilon.g5@vtk.be).",
        workingYear: "Werkingsjaar",
        workingYearHelp: "Het jaar waarin ze aantreedt; 2027 is 27-28.",
        formalName: "Formele naam",
        informalName: "Informele naam",
        informalHelp: "Mag leeg blijven tot de ploeg ze kiest; de adressen hangen aan de code.",
        active: "Actief",
        activeHelp:
          "Zet uit wanneer de ploeg afgehandeld is. Haar lijsten blijven bestaan, maar de accountstaat van haar leden wordt niet meer uit deze ploeg afgeleid.",
        templates: "Adressjablonen",
        templatesHelp:
          "Met {code}, {voornaam}, {achternaam} en {post}. Accenten en spaties worden weggelaten.",
        accountTemplate: "Account",
        teamTemplate: "Hele ploeg",
        listTemplate: "Lijst per post",
        orgUnit: "Organisatie-eenheid",
        orgUnitHelp:
          "Waar de nieuwe accounts van de ploeg in komen, bv. /Kiesploeg Epsilon. Maak ze eerst aan in de Admin console en zet er Gmail uit. Leeg = de beperkte OU uit Admin > IT, zoals vroeger.",
        orgUnitNewHelp: "Leeg = /<formele naam>, bv. /Kiesploeg Epsilon.",
        save: "Opslaan",
        saving: "Bezig met opslaan...",
        saved: "Opgeslagen.",
        posts: "Posten van de ploeg",
        postsHelp:
          "Dit zijn niet de praesidiumposten. De post die je als g5 aanduidt, wordt aan elke lijst van deze ploeg toegevoegd.",
        postCode: "Code",
        postName: "Naam",
        isG5: "Dit is de g5",
        add: "Toevoegen",
        adding: "Bezig met toevoegen...",
        added: "Toegevoegd.",
        members: "Leden",
        membersHelp:
          "In het begin ken je enkel de g5; laat de post dan leeg. Vul hem in zodra de verdeling er is. De functie (praeses, vice, secretaris, beheer) staat los van de post: wie Beheer is, ziet en beheert de rekeningen op de post Ploeg.",
        function: "Functie",
        noFunction: "Geen functie",
        functions: {
          PRAESES: "Praeses",
          VICE: "Vice",
          SECRETARIS: "Secretaris",
          BEHEER: "Beheer",
        },
        post: "Post",
        noPost: "(nog geen post)",
        role: "Rol",
        member: "Lid",
        lead: "Verantwoordelijke",
        forwardTo: "Privéadres",
        account: "Account",
        noAccount: "nog geen account",
        states: {
          RESTRICTED: "ontvangt enkel",
          ALIAS_SENDER: "mailt vanaf kiesploegadres",
          FULL: "volwaardig",
          SUSPENDED: "geschorst",
          NO_GMAIL: "zonder Gmail",
        },
        alias: "Oud kiesploegadres",
        aliasRemoved: "weggehaald",
        noForward: "geen privéadres: mail naar dit account bouncet",
        forwarding: "Mail naar het privéadres",
        forwardingHelp: (ready: number) =>
          `Google heeft geen API voor het doorsturen van een account zonder Gmail; dat doet een recipient address map op de organisatie-eenheid van de ploeg. Download de lijst en plak ze daar telkens wanneer er accounts bijkomen of een privéadres verandert. Nu ${ready === 1 ? "staat er 1 account" : `staan er ${ready} accounts`} in.`,
        forwardingNoOu:
          "Deze ploeg heeft nog geen eigen organisatie-eenheid (zie Instellingen). Zolang die leeg is, stuurt de sync door via Gmail, zoals vroeger.",
        download: "Lijst downloaden (CSV)",
        missingForward: (names: string[]) =>
          `Zonder privéadres, dus niet in de lijst: ${names.join(", ")}. Vul het in bij het lid.`,
        howTo: "Zo stel je het in, in de Admin console",
        restore: "Account terug openzetten",
        restoring: "Bezig...",
        restored: "Account terug opengezet.",
        restoreTitle: "Account terug openzetten?",
        restoreDescription: (name: string) =>
          `${name} kreeg geen post en werd daarom geschorst. Openzetten maakt het account volwaardig (mailen vanaf het eigen adres) en de sync schorst het daarna niet opnieuw. De mailbox en de mail van tijdens de schorsing blijven zoals ze waren.`,
        transitionTitle: "Op 15 juli",
        transitionPending: (year: number, full: number, suspended: number) =>
          `Op 15 juli ${year} treedt de ploeg aan. ${full} ${full === 1 ? "lid heeft" : "leden hebben"} dan een post en ${full === 1 ? "wordt" : "worden"} volwaardig (eigen mailbox, uit de OU van de ploeg); ${suspended} ${suspended === 1 ? "lid wordt" : "leden worden"} geschorst omdat ze geen post hebben in ${year}-${year + 1}.`,
        transitionNoPosts: (year: number) =>
          `De postverdeling van ${year}-${year + 1} staat nog niet in de site (Admin > Posten). Zolang die ontbreekt, schorst de sync niemand.`,
        transitionDone: (when: string) => `Aangetreden op ${when}.`,
        transitionBusy: "Aangetreden: de sync rondt de overgang af.",
        noPostThen: (year: number) => `geen post in ${year}-${year + 1}`,
        remove: "Verwijderen",
        cancel: "Annuleren",
        removeMemberTitle: "Lid uit de kiesploeg halen?",
        removeMemberDescription: (name: string) =>
          `${name} valt bij de volgende synchronisatie uit de lijsten van deze ploeg. Het Google-account zelf blijft bestaan en wordt niet afgesloten.`,
        removePostTitle: "Post verwijderen?",
        removePostDescription: (name: string) =>
          `De post ${name} verdwijnt, en de leden die erin zaten houden geen post meer. De lijst die erbij hoort blijft bestaan; die verwijder je zelf bij Groepsadressen.`,
        removed: "Verwijderd.",
        lists: "Standaardlijsten aanmaken",
        listsHelp: (team: string) =>
          `Maakt ${team} met de hele ploeg erin, en per post een groepsadres met die post en de g5 als bron, in de categorie Kiesploegen bij Groepsadressen. Bestaande adressen worden overgeslagen, dus je kan dit gerust twee keer doen.`,
        creatingLists: "Bezig met aanmaken...",
        listsCreated: "Lijsten aangemaakt.",
        accounts: "Accounts aanmaken",
        deleteTitle: "Kiesploeg verwijderen?",
        deleteDescription: (name: string) =>
          `${name} verdwijnt met haar posten en ledenlijst. De Google-accounts van die mensen en de groepsadressen blijven bestaan.`,
        deleteConfirm: "Verwijderen",
        newTitle: "Nieuwe kiesploeg",
        create: "Aanmaken",
        creating: "Bezig met aanmaken...",
        created: "Kiesploeg aangemaakt.",
        empty: "Nog geen kiesploeg.",
        takesOffice: (year: number) => `treedt aan op 15 juli ${year}`,
      }
    : {
        title: "Kiesploeg",
        intro:
          "The incoming team with its own posts and addresses. The team mails from its private addresses. Whoever already has an @vtk.be account (a praesidium member, say) joins the team list (epsilon@vtk.be) with it, for chat spaces and the drive. Whoever has none gets firstname.lastname@vtk.be in the team's organisational unit, where Gmail is off; mail to that address goes to the private address. On 15 July of the working year whoever holds a post becomes a full member, and whoever got no post is suspended.",
        notConfigured:
          "Google Workspace is not set up yet (Admin > IT). You can prepare the team here; creating accounts needs that first.",
        settings: "Settings",
        code: "Code",
        codeHelp: "Appears in every address, e.g. epsilon (epsilon.g5@vtk.be).",
        workingYear: "Working year",
        workingYearHelp: "The year they take office; 2027 is 27-28.",
        formalName: "Formal name",
        informalName: "Informal name",
        informalHelp: "May stay empty until they pick one; addresses hang on the code.",
        active: "Active",
        activeHelp:
          "Turn off once the team is done. Its lists keep existing, but the account state of its members is no longer derived from this team.",
        templates: "Address templates",
        templatesHelp:
          "With {code}, {voornaam}, {achternaam} and {post}. Accents and spaces are dropped.",
        accountTemplate: "Account",
        teamTemplate: "Whole team",
        listTemplate: "List per post",
        orgUnit: "Organisational unit",
        orgUnitHelp:
          "Where the team's new accounts go, e.g. /Kiesploeg Epsilon. Create it in the Admin console first and turn Gmail off for it. Empty = the restricted OU from Admin > IT, as before.",
        orgUnitNewHelp: "Empty = /<formal name>, e.g. /Kiesploeg Epsilon.",
        save: "Save",
        saving: "Saving...",
        saved: "Saved.",
        posts: "Posts of the team",
        postsHelp:
          "These are not the praesidium posts. The post you mark as g5 is added to every list of this team.",
        postCode: "Code",
        postName: "Name",
        isG5: "This is the g5",
        add: "Add",
        adding: "Adding...",
        added: "Added.",
        members: "Members",
        membersHelp:
          "At first only the g5 is known; leave the post empty then. Fill it in once the division exists. The function (president, vice, secretary, finance) is separate from the post: whoever is Finance sees and manages the expenses on the post Ploeg.",
        function: "Function",
        noFunction: "No function",
        functions: {
          PRAESES: "President",
          VICE: "Vice",
          SECRETARIS: "Secretary",
          BEHEER: "Finance",
        },
        post: "Post",
        noPost: "(no post yet)",
        role: "Role",
        member: "Member",
        lead: "Lead",
        forwardTo: "Private address",
        account: "Account",
        noAccount: "no account yet",
        states: {
          RESTRICTED: "receives only",
          ALIAS_SENDER: "sends from kiesploeg address",
          FULL: "full",
          SUSPENDED: "suspended",
          NO_GMAIL: "no Gmail",
        },
        alias: "Old kiesploeg address",
        aliasRemoved: "removed",
        noForward: "no private address: mail to this account bounces",
        forwarding: "Mail to the private address",
        forwardingHelp: (ready: number) =>
          `Google has no API to forward an account without Gmail; a recipient address map on the team's organisational unit does that. Download the list and paste it there whenever accounts are added or a private address changes. It now holds ${ready} ${ready === 1 ? "account" : "accounts"}.`,
        forwardingNoOu:
          "This team has no organisational unit of its own yet (see Settings). As long as it is empty, the sync forwards through Gmail, as before.",
        download: "Download list (CSV)",
        missingForward: (names: string[]) =>
          `No private address, so not in the list: ${names.join(", ")}. Fill it in on the member.`,
        howTo: "How to set it up in the Admin console",
        restore: "Reopen account",
        restoring: "Working...",
        restored: "Account reopened.",
        restoreTitle: "Reopen account?",
        restoreDescription: (name: string) =>
          `${name} got no post and was suspended for that. Reopening makes the account a full one (sending from their own address) and the sync will not suspend it again. The mailbox and mail from during the suspension stay as they were.`,
        transitionTitle: "On 15 July",
        transitionPending: (year: number, full: number, suspended: number) =>
          `On 15 July ${year} the team takes office. ${full} ${full === 1 ? "member holds" : "members hold"} a post by then and become full (own mailbox, out of the team's OU); ${suspended} ${suspended === 1 ? "member is" : "members are"} suspended for holding no post in ${year}-${year + 1}.`,
        transitionNoPosts: (year: number) =>
          `The post division for ${year}-${year + 1} is not in the site yet (Admin > Posts). As long as it is missing, the sync suspends nobody.`,
        transitionDone: (when: string) => `Took office on ${when}.`,
        transitionBusy: "Took office: the sync is finishing the transition.",
        noPostThen: (year: number) => `no post in ${year}-${year + 1}`,
        remove: "Remove",
        cancel: "Cancel",
        removeMemberTitle: "Remove member from the team?",
        removeMemberDescription: (name: string) =>
          `${name} drops out of this team's lists on the next synchronisation. The Google account itself keeps existing and is not suspended.`,
        removePostTitle: "Remove post?",
        removePostDescription: (name: string) =>
          `The post ${name} disappears and its members hold no post any more. The matching list keeps existing; remove it yourself under Group addresses.`,
        removed: "Removed.",
        lists: "Create standard lists",
        listsHelp: (team: string) =>
          `Creates ${team} with the whole team in it, and one group address per post with that post and the g5 as sources, in the category Kiesploegen under Group addresses. Existing addresses are skipped, so running this twice is safe.`,
        creatingLists: "Creating...",
        listsCreated: "Lists created.",
        accounts: "Create accounts",
        deleteTitle: "Delete kiesploeg?",
        deleteDescription: (name: string) =>
          `${name} disappears with its posts and member list. The Google accounts of those people and the group addresses keep existing.`,
        deleteConfirm: "Delete",
        newTitle: "New kiesploeg",
        create: "Create",
        creating: "Creating...",
        created: "Kiesploeg created.",
        empty: "No kiesploeg yet.",
        takesOffice: (year: number) => `takes office on 15 July ${year}`,
      };

  const errorMessages = nl
    ? {
        INVALID_INPUT: "Niet opgeslagen: controleer de velden.",
        DUPLICATE_CODE: "Niet opgeslagen: die code bestaat al.",
        INVALID_EMAIL: "Niet opgeslagen: dat is geen geldig mailadres.",
        INVALID_ORG_UNIT: "Niet opgeslagen: een organisatie-eenheid is een pad zoals /Kiesploeg Epsilon, en niet / zelf.",
        FORWARD_OWN_DOMAIN: "Niet opgeslagen: het privéadres staat op het eigen domein, en daar zou de mail in een kring rondgaan.",
        NOT_CONFIGURED: "Google Workspace is nog niet ingesteld (Admin > IT).",
        NO_ACCOUNT: "Dit lid heeft geen gekoppeld account.",
        GOOGLE_UNREACHABLE: "Google weigerde of was niet bereikbaar; probeer het opnieuw.",
      }
    : {
        INVALID_INPUT: "Not saved: check the fields.",
        DUPLICATE_CODE: "Not saved: that code already exists.",
        INVALID_EMAIL: "Not saved: that is not a valid email address.",
        INVALID_ORG_UNIT: "Not saved: an organisational unit is a path like /Kiesploeg Epsilon, and not / itself.",
        FORWARD_OWN_DOMAIN: "Not saved: the private address is on our own domain, where mail would go round in circles.",
        NOT_CONFIGURED: "Google Workspace is not set up yet (Admin > IT).",
        NO_ACCOUNT: "This member has no linked account.",
        GOOGLE_UNREACHABLE: "Google refused or was unreachable; try again.",
      };

  return (
    <div className="space-y-6">
      <div>
        <p className="max-w-3xl text-sm text-zinc-500">{t.intro}</p>
        {!configured && (
          <p className="mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {t.notConfigured}
          </p>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-zinc-500">{t.empty}</p>
      ) : (
        rows.map((row) => (
          <details
            key={row.id}
            open={row.current}
            className="rounded-2xl border border-vtk-blue/15 bg-white px-4 py-3"
          >
            <summary className="cursor-pointer list-none">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="font-medium text-vtk-ink">
                  {row.formalName}
                  {row.informalName && (
                    <span className="ml-2 text-sm text-zinc-500">{row.informalName}</span>
                  )}
                </span>
                <span className="text-sm text-zinc-500">
                  {row.code} · {row.members.length} {t.members.toLowerCase()} ·{" "}
                  {t.takesOffice(row.workingYear)}
                </span>
              </div>
            </summary>

            <div className="mt-4 space-y-6 border-t border-vtk-blue/10 pt-4">
              <section className="space-y-3">
                <h3 className="text-sm font-semibold text-vtk-ink">{t.settings}</h3>
                <SaveForm
                  action={saveKiesploegAction}
                  submitLabel={t.save}
                  savingLabel={t.saving}
                  savedMessage={t.saved}
                  errorMessages={errorMessages}
                  fallbackErrorMessage={nl ? "Opslaan is mislukt." : "Saving failed."}
                  resetOnSuccess={false}
                  className="space-y-3"
                >
                  <input type="hidden" name="id" value={row.id} />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <Label>{t.code}</Label>
                      <Input name="code" defaultValue={row.code} required />
                      <p className="mt-1 text-xs text-zinc-500">{t.codeHelp}</p>
                    </div>
                    <div>
                      <Label>{t.workingYear}</Label>
                      <Input
                        name="workingYear"
                        type="number"
                        defaultValue={row.workingYear}
                        required
                      />
                      <p className="mt-1 text-xs text-zinc-500">{t.workingYearHelp}</p>
                    </div>
                    <div>
                      <Label>{t.formalName}</Label>
                      <Input name="formalName" defaultValue={row.formalName} required />
                    </div>
                    <div>
                      <Label>{t.informalName}</Label>
                      <Input name="informalName" defaultValue={row.informalName ?? ""} />
                      <p className="mt-1 text-xs text-zinc-500">{t.informalHelp}</p>
                    </div>
                    <label className="flex items-start gap-2 text-sm text-zinc-700 sm:col-span-2">
                      <input
                        type="checkbox"
                        name="active"
                        defaultChecked={row.active}
                        className="mt-1"
                      />
                      <span>
                        {t.active}
                        <span className="block text-xs text-zinc-500">{t.activeHelp}</span>
                      </span>
                    </label>
                    <div className="sm:col-span-2">
                      <Label htmlFor={`ou-${row.id}`}>{t.orgUnit}</Label>
                      <Input
                        id={`ou-${row.id}`}
                        name="orgUnitPath"
                        defaultValue={row.orgUnitPath ?? ""}
                        placeholder={`/${row.formalName}`}
                        aria-describedby={`ou-${row.id}-help`}
                      />
                      <p id={`ou-${row.id}-help`} className="mt-1 text-xs text-zinc-500">
                        {t.orgUnitHelp}
                      </p>
                    </div>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                      {t.templates}
                    </h4>
                    <p className="mb-2 text-xs text-zinc-500">{t.templatesHelp}</p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <Label>{t.accountTemplate}</Label>
                        <Input name="accountTemplate" defaultValue={row.accountTemplate} required />
                      </div>
                      <div>
                        <Label>{t.teamTemplate}</Label>
                        <Input name="teamTemplate" defaultValue={row.teamTemplate} required />
                      </div>
                      <div>
                        <Label>{t.listTemplate}</Label>
                        <Input name="listTemplate" defaultValue={row.listTemplate} required />
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-zinc-500">@{domain}</p>
                  </div>
                </SaveForm>
              </section>

              <section className="space-y-3">
                <h3 className="text-sm font-semibold text-vtk-ink">{t.posts}</h3>
                <p className="text-xs text-zinc-500">{t.postsHelp}</p>
                {row.posts.length > 0 && (
                  <ul className="divide-y divide-vtk-blue/10 rounded-xl border border-vtk-blue/15">
                    {row.posts.map((post) => (
                      <li
                        key={post.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm"
                      >
                        <span>
                          {post.name}
                          {post.isG5 && (
                            <span className="ml-2 rounded-full bg-vtk-yellow/30 px-2 py-0.5 text-xs">
                              g5
                            </span>
                          )}
                          <span className="block text-xs text-zinc-500">{post.listEmail}</span>
                        </span>
                        <DeleteIconButton
                          action={removeKiesploegPostAction}
                          fields={{ id: post.id }}
                          label={t.remove}
                          srLabel={`${t.remove}: ${post.name}`}
                          title={t.removePostTitle}
                          description={t.removePostDescription(post.name)}
                          confirmLabel={t.remove}
                          cancelLabel={t.cancel}
                          successMessage={t.removed}
                        />
                      </li>
                    ))}
                  </ul>
                )}
                <SaveForm
                  action={addKiesploegPostAction}
                  submitLabel={t.add}
                  savingLabel={t.adding}
                  savedMessage={t.added}
                  errorMessages={errorMessages}
                  fallbackErrorMessage={nl ? "Toevoegen is mislukt." : "Adding failed."}
                  className="flex flex-wrap items-end gap-3"
                >
                  <input type="hidden" name="kiesploegId" value={row.id} />
                  <div className="w-40">
                    <Label>{t.postCode}</Label>
                    <Input name="code" placeholder="marketing" required />
                  </div>
                  <div className="w-52">
                    <Label>{t.postName}</Label>
                    <Input name="name" placeholder="Marketing" required />
                  </div>
                  <label className="flex items-center gap-2 pb-2 text-sm text-zinc-700">
                    <input type="checkbox" name="isG5" />
                    {t.isG5}
                  </label>
                </SaveForm>
              </section>

              <TransitionNote row={row} t={t} />

              <section className="space-y-3">
                <h3 className="text-sm font-semibold text-vtk-ink">{t.members}</h3>
                <p className="text-xs text-zinc-500">{t.membersHelp}</p>

                <KiesploegMemberTable nl={nl} row={row} t={t} errorMessages={errorMessages} />

                <AddKiesploegMembers
                  nl={nl}
                  kiesploegId={row.id}
                  posts={row.posts.map((p) => ({ id: p.id, name: p.name }))}
                  memberIds={row.members.map((m) => m.userId)}
                />
              </section>

              <ForwardingSection nl={nl} row={row} t={t} domain={domain} />

              <section className="flex flex-wrap items-center gap-4 border-t border-vtk-blue/10 pt-4">
                <SaveForm
                  action={createKiesploegListsAction}
                  submitLabel={t.lists}
                  savingLabel={t.creatingLists}
                  savedMessage={t.listsCreated}
                  errorMessages={errorMessages}
                  fallbackErrorMessage={nl ? "Aanmaken is mislukt." : "Creating failed."}
                >
                  <input type="hidden" name="kiesploegId" value={row.id} />
                </SaveForm>
                <p className="max-w-md text-xs text-zinc-500">{t.listsHelp(row.teamEmail)}</p>
                <Link href={`${accountsHref}?bron=kiesploeg:${row.id}`} className="vtk-link text-sm">
                  {t.accounts}
                </Link>
              </section>

              <div className="border-t border-vtk-blue/10 pt-3">
                <DeleteButton
                  action={deleteKiesploegAction}
                  fields={{ id: row.id }}
                  title={t.deleteTitle}
                  description={t.deleteDescription(row.formalName)}
                  confirmLabel={t.deleteConfirm}
                  cancelLabel={t.cancel}
                  successMessage={t.removed}
                >
                  {t.deleteConfirm}
                </DeleteButton>
              </div>
            </div>
          </details>
        ))
      )}

      <section className="space-y-3 rounded-2xl border border-vtk-blue/15 bg-white px-4 py-4">
        <h2 className="text-base font-semibold text-vtk-ink">{t.newTitle}</h2>
        <SaveForm
          action={saveKiesploegAction}
          submitLabel={t.create}
          savingLabel={t.creating}
          savedMessage={t.created}
          errorMessages={errorMessages}
          fallbackErrorMessage={nl ? "Aanmaken is mislukt." : "Creating failed."}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <div>
            <Label>{t.code}</Label>
            <Input name="code" placeholder="epsilon" required />
          </div>
          <div>
            <Label>{t.workingYear}</Label>
            <Input name="workingYear" type="number" defaultValue={nextWorkingYear} required />
          </div>
          <div>
            <Label>{t.formalName}</Label>
            <Input name="formalName" placeholder="Kiesploeg Delta" required />
          </div>
          <div>
            <Label>{t.informalName}</Label>
            <Input name="informalName" />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="ou-new">{t.orgUnit}</Label>
            <Input id="ou-new" name="orgUnitPath" placeholder="/Kiesploeg Delta" aria-describedby="ou-new-help" />
            <p id="ou-new-help" className="mt-1 text-xs text-zinc-500">
              {t.orgUnitNewHelp}
            </p>
          </div>
          <input type="hidden" name="accountTemplate" value="{voornaam}.{achternaam}" />
          <input type="hidden" name="teamTemplate" value="{code}" />
          <input type="hidden" name="listTemplate" value="{code}.{post}" />
          <input type="hidden" name="active" value="on" />
        </SaveForm>
      </section>
    </div>
  );
}

/**
 * Wat er op 15 juli met deze ploeg gebeurt, vooraf berekend uit dezelfde
 * gegevens als de sync. Zo ziet de vice een week op voorhand wie geschorst zou
 * worden omdat zijn post nog niet ingevuld is, en niet pas op 16 juli.
 */
function TransitionNote({
  row,
  t,
}: {
  row: KiesploegRow;
  t: {
    transitionTitle: string;
    transitionPending: (year: number, full: number, suspended: number) => string;
    transitionNoPosts: (year: number) => string;
    transitionDone: (when: string) => string;
    transitionBusy: string;
  };
}) {
  if (!row.current && !row.tookOffice) return null;
  if (row.transitionedLabel) {
    return <p className="text-sm text-zinc-600">{t.transitionDone(row.transitionedLabel)}</p>;
  }
  if (row.tookOffice) return <p className="text-sm text-zinc-600">{t.transitionBusy}</p>;

  const withAccount = row.members.filter((m) => m.googleEmail);
  const full = withAccount.filter((m) => m.hasPostInYear).length;
  const suspended = withAccount.filter(
    (m) => !m.hasPostInYear && !m.keepAccount && m.accountState !== "FULL",
  ).length;
  return (
    <section className="space-y-1 rounded-xl border border-vtk-blue/15 bg-vtk-blue-soft/30 px-3 py-2 text-sm">
      <h3 className="font-semibold text-vtk-ink">{t.transitionTitle}</h3>
      <p>{t.transitionPending(row.workingYear, full, suspended)}</p>
      {!row.postsEntered && <p className="text-amber-800">{t.transitionNoPosts(row.workingYear)}</p>}
    </section>
  );
}

/**
 * Het doorsturen naar het privéadres: een account zonder Gmail kan dat niet
 * zelf, en Google heeft er geen API voor. De recipient address map van de OU
 * doet het; dit blok geeft het bestand om daar te plakken, en zegt wie er niet
 * in kan omdat zijn privéadres ontbreekt. Zie docs/google-workspace.md,
 * "Doorsturen naar het privéadres".
 */
function ForwardingSection({
  nl,
  row,
  t,
  domain,
}: {
  nl: boolean;
  row: KiesploegRow;
  t: {
    forwarding: string;
    forwardingHelp: (ready: number) => string;
    forwardingNoOu: string;
    download: string;
    missingForward: (names: string[]) => string;
    howTo: string;
  };
  domain: string;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-vtk-ink">{t.forwarding}</h3>
        <InfoTip label={t.howTo}>
          {nl ? (
            <ol className="list-decimal space-y-2 pl-4">
              <li>
                <strong>Directory › Organisatie-eenheden</strong>: maak{" "}
                <code>{row.orgUnitPath ?? `/${row.formalName}`}</code> aan en vul hetzelfde pad in bij Instellingen hierboven.
              </li>
              <li>
                <strong>Apps › Google Workspace › Gmail › Servicestatus</strong>: kies die OU links en zet Gmail{" "}
                <strong>uit</strong>. Chat en Drive blijven aan.
              </li>
              <li>
                <strong>Apps › Google Workspace › Gmail › Routering</strong>, met links de hoogste organisatie-eenheid gekozen (de map kan enkel daar, en geldt per adres):{" "}
                <strong>Recipient address map</strong> (Adreskaart van ontvangers) › Configureren. Kies &quot;Toepassen op
                alle inkomende berichten&quot;, en plak de inhoud van het bestand in het vak met de toewijzingen: één
                regel <code>voornaam.naam@{domain}, privé@adres</code> per account.
              </li>
              <li>
                Vervang bij elke nieuwe download de hele lijst: het bestand bevat altijd iedereen.
              </li>
              <li>
                Test eerst met één account: stuur een mail naar zijn @{domain}-adres en kijk of ze op het privéadres
                aankomt en niet bouncet.
              </li>
            </ol>
          ) : (
            <ol className="list-decimal space-y-2 pl-4">
              <li>
                <strong>Directory › Organisational units</strong>: create{" "}
                <code>{row.orgUnitPath ?? `/${row.formalName}`}</code> and fill in the same path under Settings above.
              </li>
              <li>
                <strong>Apps › Google Workspace › Gmail › Service status</strong>: pick that OU on the left and turn
                Gmail <strong>off</strong>. Chat and Drive stay on.
              </li>
              <li>
                <strong>Apps › Google Workspace › Gmail › Routing</strong>, with the top-level organizational unit picked on the left (the map only exists there and works per address):{" "}
                <strong>Recipient address map</strong> › Configure. Choose &quot;Apply to all incoming messages&quot;
                and paste the file into the mappings box: one line <code>firstname.lastname@{domain}, private@address</code>{" "}
                per account.
              </li>
              <li>Replace the whole list with every new download: the file always holds everyone.</li>
              <li>
                Test with one account first: mail its @{domain} address and check that it reaches the private address
                instead of bouncing.
              </li>
            </ol>
          )}
        </InfoTip>
      </div>
      {row.orgUnitPath ? (
        <>
          <p className="max-w-3xl text-xs text-zinc-500">{t.forwardingHelp(row.addressMap.ready)}</p>
          <a
            href={row.addressMap.href}
            download
            className="inline-flex items-center gap-2 rounded-full border border-vtk-blue/20 bg-white px-4 py-1.5 text-sm font-medium text-vtk-ink hover:bg-vtk-blue-soft/50"
          >
            <DownloadIcon />
            {t.download}
          </a>
          {row.addressMap.missing.length > 0 && (
            <p className="text-sm text-amber-800">{t.missingForward(row.addressMap.missing)}</p>
          )}
        </>
      ) : (
        <p className="max-w-3xl text-xs text-zinc-500">{t.forwardingNoOu}</p>
      )}
    </section>
  );
}
