# Roles, posts & permissions: developer guide

How access control works in this codebase, and how to work with it. This is the living
reference; the step-by-step build history lives in `docs/roles-and-permissions.md` (archived).
Product/working decisions are in `docs/design-decisions.md`; UX + writing house rules in
`CLAUDE.md` / `AGENTS.md`.

## The model in one paragraph

A **permission** is an atomic capability with a string code (`users.view`, `theokot.pickup`, ...).
Permissions are never assigned to people directly. A **role** bundles permissions and is
GUI-created. People get a role either **directly** (a `UserRole`) or **via a post** (a `Group` that
grants roles to its members). A user's **effective permissions** for the current working year are
the union of the permissions of all their roles, direct and post-granted, plus *everything* if
they are a super admin.

```text
permission <--many--> role <--many--> user            (direct: UserRole)
                       |
                       +--many--> post (Group) <--many--> user   (via GroupMembership + GroupRole)
```

Two words for the same thing: **"Post"** is the product word (the UI says "Posten"); **`Group`** is
the code/model word. They are the werkgroepen (IT, Cursusdienst, Theokot, ...).

## Data model

Prisma schema: `packages/db/prisma/schema.prisma`.

| Model | What it is |
| --- | --- |
| `Permission` | Atomic capability. `code` (unique), `labelNl/En`, `category`. Mirror of the code registry (see below). |
| `Role` | A GUI-created bundle. `code` (unique slug), `nameNl/En`, `descriptionNl/En?`, `color?`, `order`, `system` (GUI cannot delete a system role). |
| `RolePermission` | role <-> permission. `@@id([roleId, permissionId])`. |
| `UserRole` | **Direct** role assignment, **per working year**. `@@id([userId, roleId, year])`. |
| `GroupRole` | A post grants a role. `kind` is `DEFAULT` (every member) or `LEADER` (only the lead). `@@id([groupId, roleId, kind])`. |
| `Group` (post) | `code` (unique **String**), `slug`, names, `orderInPraesidium`, `active`. Grants roles via `roleGrants`. |
| `GroupMembership` | Membership of a post, **per working year**. `role` is `MEMBER` or `LEAD`. `@@unique([userId, groupId, year])`. |
| `User` | Holds `isSuperAdmin` (a boolean, never resets) plus direct `roles` and `memberships`. |
| `PageEditorRole` | page <-> role: which roles may edit a page's **content**. `@@id([pageId, roleId])`. See "Page editing" below. |

Notes:
- `Group.code` is a plain `String` (not an enum), so posts are fully GUI-managed
  (create/edit/deactivate). Deactivating a post (`active = false`) hides it from new-shift choices
  but keeps its per-year membership history. `Shift.post` is a `String?` holding a post code.
- There is **no** direct permission-on-post model. (`GroupPermission` and the old `GroupCode` enum
  were removed; posts only ever grant *roles*.)

## How permissions resolve

`packages/auth/src/server/session.ts` (`getSession`) builds the session for `year =
currentWorkingYear()`:

1. **Direct roles**: `user.roles` for this `year` -> add each role's permission codes.
2. **Post-granted roles**: for each `GroupMembership` this `year`, add the post's `GroupRole`s:
   `DEFAULT` for every member, `LEADER` only when `membership.role === 'LEAD'` -> add those roles'
   permission codes.
3. **Super admin**: `user.isSuperAdmin` short-circuits every check to "allowed".

`SessionPayload.permissions` is a `string[]`; the *type safety* is on the check functions' inputs
(below), not on this array. The session also carries `roleIds: string[]` (the ids of every role
the user holds this working year, direct + post-granted, same resolution as the permissions) for
checks that hang on a *specific* role, such as page editing.

Because `UserRole` and `GroupMembership` are keyed by working year and the resolver only counts the
current year, **assignments reset by themselves at the 15 July cutover** (there is no cron job). The
only thing that survives the cutover is `User.isSuperAdmin`.

### Working year

`packages/auth/src/workingYear.ts` owns `currentWorkingYear()` (Europe/Brussels, cutover **15
July**) and `FIRST_WORKING_YEAR` (2026, i.e. "26-27"). `apps/web/lib/workingYear.ts` re-exports
these and adds app helpers: `formatWorkingYear`, `workingYearTabs`, `parseWorkingYear`.

## Checking permissions in code

Everything below is typed to the `Permission` union, so a typo in a permission string is a
**compile error**.

**Server components / pages** (`apps/web/lib/session.ts`):
```ts
const session = await requirePermission("users.view");        // throws FORBIDDEN otherwise
await requireAnyPermission(["shift.edit", "shift.reward"]);    // any-of gate for bundled screens
const canEdit = session.user.isSuperAdmin || session.permissions.includes("users.edit");
```
`requirePermission`/`requireAnyPermission` return the session so you can do finer per-widget gating
(e.g. show a page with `users.view` but hide the edit button unless `users.edit`).

**Anywhere with a session in hand** (`@vtk/auth`):
```ts
import { hasPermission, isMemberOfGroup } from "@vtk/auth";
if (hasPermission(session, "roles.manage")) { ... }
if (isMemberOfGroup(session, "LOGISTIEK")) { ... }   // takes a group CODE, not a permission
```

**API routes**: guard explicitly and return `authErrorResponse(err)` on the thrown auth errors;
see `apps/web/app/api/users/search/route.ts` for the pattern (it requires `users.search`, or super
admin).

**Server actions** must re-check (`await requirePermission(...)`): never trust the client. Expected
input errors are *returned* as `saveError(code)`, not thrown (see `CLAUDE.md`).

### "...for own group" permissions (permission + membership)

`calendar.create`, `tickets.create` and `forms.create` all mean the same thing: **you hold the
permission, and the post you are creating for is one you are a member of this working year.**
Nothing more. The live check pairs `hasLivePermission` with a `GroupMembership` lookup
(`canCreateFormForGroup`, `canCreateTicketEventForGroup`); the session variant that decides whether
a button renders pairs `hasPermission(session, ...)` with `session.groups`.

**Do not add a hard-coded "and you must be the LEAD of that post".** Whether a right belongs to the
responsible only is what the role grant's `kind` says (`DEFAULT` vs `LEADER`); `hasLivePermission`
already resolves that, and IT can change it per post in `/admin/groepen` without a deploy. Ticketing
did carry that extra check and it made `tickets.create` unusable: the seed grants `praesidium` as
`DEFAULT` to every post, so every praesidium member saw the Tickets tab, an empty list and no "New
event" button, with no setting in the admin that could fix it.

### Page editing (permission + page role)

Info pages are the one place where a plain permission is not enough: the **content** of a page may
only be edited by users holding one of the page's **editor roles** (`PageEditorRole`, assigned in
`/admin/inhoud` or in the settings card at the bottom of the editor). The check lives in
`apps/web/lib/pageAccess.ts`:

```ts
canEditPageContent(session, page /* with editorRoles */)
// superadmin or pages.editAll  -> always
// pages.edit                   -> only if page.editorRoles ∩ session.roleIds ≠ ∅
// page without editor roles    -> locked for plain pages.edit holders
```

The pages permission family: `pages.edit` (edit assigned pages), `pages.editAll` (bypass the role
match), `pages.manage` (structure: `/admin/inhoud`), `pages.publish`, `pages.delete`. `header.manage` still
exists and is accepted alongside `pages.manage` by the header-tab actions, but `/admin/inhoud`
itself is gated on `pages.manage` only. Product rationale in
`docs/design-decisions.md` ("Infopagina's").

**Editor roles, the yearly flag and the slug are not gated on `pages.manage`.**
`savePageSettingsAction` (the editor's settings card) authorises with the same `canEditPageContent`
check as the content itself, evaluated against the page **as it is now**. So whoever may edit a page
may also hand that page to another role, and may rename its slug (globally unique; a taken slug
comes back as `SLUG_TAKEN`, not a 500). This is deliberate (a werkgroep adds a colleague or fixes an
address without going through IT) and is not a self-escalation: you cannot open a page you could not
already edit. What it does allow is removing your own access, which the UI confirms with an extra
dialog and which only `pages.editAll`/superadmin can undo.

**Creating pages is `pages.edit`/`pages.editAll`, not `pages.manage`.** `createPageAction` takes only
a title and slug, and stamps the **creator's own roles** as the page's editor roles (otherwise the
page would be locked the moment it exists). The new page is an unpublished draft with no category:
publishing and hanging it under a header category remain `pages.manage`, so this does not let a
content editor put anything on the public site or in the navigation. It is the **only** create path;
`savePageAction` updates existing pages only, so no page can be born without editor roles.

**Deleting needs `pages.delete` AND `canEditPageContent`.** The button moved to the editor, which
plain `pages.edit` users reach, so the permission alone is no longer a sufficient gate:
`deletePageAction` checks page access too. Otherwise anyone holding `pages.delete` could wipe any
werkgroep's page by posting its id.

**Publishing is its own permission: `pages.publish` (or `pages.manage`)**: see `canPublishPages` in
`apps/web/lib/pageAccess.ts`. Writing a page is not the same right as putting it on the site, so
plain `pages.edit`/`pages.editAll` cannot publish. The checkbox lives in the editor's settings card
and only renders for holders.

The subtle part is the **absent** field. HTML checkboxes post nothing when unticked, so reading
"absent" as "unpublish" would mean a plain editor silently takes a live page offline just by saving
their roles. `savePageSettingsAction` therefore treats the field as tri-state: `on` / `off` /
**absent = do not touch** (`publishedAt: undefined`), and it ignores a posted value entirely from
anyone without the right. `/admin/inhoud` needs no such care: it is gated on `pages.manage`, which
grants publishing by definition.

## Adding a permission (code) vs. a role (GUI)

**A new permission is a code change** (permissions are the fixed vocabulary of the app):
1. Add one line to the registry `packages/db/src/permissions.ts`
   (`{ code, labelNl, labelEn, category }`).
2. Run `npm run sync -w @vtk/db` to mirror it into the `Permission` table (safe while the dev
   server runs). On a deployed environment you do **not** need to do this by hand: the config sync
   runs on every container start (see below).
3. Use it: `requirePermission("your.code")` / `hasPermission(session, "your.code")` now type-check
   against it. Tick it onto roles in `/admin/roles`.

### Config sync (`packages/db/prisma/sync.ts`)

The seed deliberately does not run on a deploy (it would push admin-managed content back to its
defaults), which used to mean a new permission never reached the DB on dev.vtk.be: the code shipped,
the `Permission` row did not, and the screen stayed shut. `sync.ts` closes that gap. It runs on every
container start, right after `prisma migrate deploy`, and touches **only** data that code owns:

- `Permission`: creates missing codes, updates labels/category when they drift from the registry.
- the `admin` system role's grants: a new permission is linked immediately, since that role bundles
  everything by definition. It does not create the role if it is absent.

It creates **no users, roles or groups**; those are GUI actions on a live environment. Posts,
werkgroepen and header tabs that exist in the seed but not in the DB are only *reported*, never
written back, because deleting one via the GUI is a legitimate choice.

- `npm run sync -w @vtk/db`: apply.
- `npm run sync:check -w @vtk/db`: dry run; prints what would change and writes nothing.
- `npx tsx packages/db/prisma/sync.ts --prune`: also delete `Permission` rows no longer in the
  registry (cascades to their role grants). Not part of the automatic run: dropping a permission is
  destructive, so a removed code is reported as a warning and cleaned up deliberately.

The registry is the **single source of truth**; the DB table is a mirror (so permissions are
queryable in SQL). It is exposed to client bundles without pulling in Prisma via the
`@vtk/db/permissions` subpath export. `@vtk/auth` re-exports `type Permission` (the union),
`PERMISSIONS`, `isPermission()`, and `permissionCodes()`.

**A new role is a GUI action**: create it in `/admin/roles`, tick its permissions, and assign it to
people or have a post grant it. No code change. (System roles like `admin` are seeded and cannot be
deleted from the GUI.)

## Admin surfaces

Left-nav config is a single declarative tree in `apps/web/app/[locale]/admin/layout.tsx` using
`item(...)` / `group(...)` helpers: **source order = display order**, and each entry carries its own
permission guard. The people screens sit in a collapsible **"Ledenbeheer"** group (client
`AdminNav.tsx`, with active-link highlighting).

The four Ledenbeheer screens share one pattern built on
`apps/web/app/[locale]/admin/admin-table.tsx` (`useTableControls` for search/sort/expand, plus
`SearchBar`, `SortHeader`, `Panel`, `Avatar`, `Modal`, `ToggleDot`): a compact, searchable, sortable
table whose rows expand into per-category editors, with create/import in modals.

| Screen | Gate | Notes |
| --- | --- | --- |
| `/admin/roles` (`RolesTable`) | `roles.manage` | Row = role + effective holder count. Expands to: direct holders, posts that grant it (edit needs `groups.manage`), permissions. |
| `/admin/groepen` (`PostsTable`) | `groups.manage` | Per working-year tabs. Row = post + member count. Expands to: members, roles this post grants (DEFAULT/LEADER), post settings (incl. `active`). Posts are deactivated, never hard-deleted. Filtered to `Group.type = PRAESIDIUM`. |
| `/admin/werkgroepen` (`WerkingenTable`) | `werkgroepen.manage` **or** `werkgroepen.editOwnInfo` / `werkgroepen.manageOwnMembers` through the werkgroep | Werkgroepen = `Group` with `type = WERKGROEP`. Managers see all and manage members/roles/settings like posts. Without that, you see only the werkgroep(s) whose grant gives you one of the two own-rights (in production the G3/G4, via the LEADER grant): `werkgroepen.editOwnInfo` for the info text + website (`saveWerkgroepInfoAction`), `werkgroepen.manageOwnMembers` for the plain members of this working year (see "Werkgroepleden door de G3/G4"). A plain member has neither and does not see the tab. Public page: `/werkgroepen`. |
| `/admin/peilingen` | `pocs.manage` **of** RiVer dit werkingsjaar | POC-peilingen opstellen en de resultaten bekijken. Een RiVer (`PocRepresentative` van het huidige werkingsjaar) ziet enkel de eigen POC, zonder apart recht; `pocs.manage` ziet alles. Scope in `lib/pocPolls/access.ts`; vraag RiVer-zijn altijd aan `representedPocIds`, die in het authorisatievoorbeeld de daar aangevinkte POC's teruggeeft. Een RiVer zonder post, werkgroep of jaarwerking (`isPocOnly`) ziet in de zijbalk enkel de peilingen: geen dashboard en geen uitleendienst (`notForPocOnly` in `lib/admin-nav.ts`), en `/admin` stuurt hem door naar `/admin/peilingen`. |
| `/admin/jaarwerkingen` (`WerkingenTable`) | `jaarwerkingen.manage` **or** `jaarwerkingen.manageOwnMembers` through the jaarwerking | Jaarwerkingen = `Group` with `type = JAARWERKING` (Kanweek, Halftime, ...). Same screen and rules as werkgroepen (`WerkingenAdmin`, `lib/groupKinds.ts`), with its own permissions that do not carry over to werkgroepen or back. No info text and no public page, so a plain member does not see the tab; the lead with `jaarwerkingen.manageOwnMembers` manages the plain members of this working year. |
| `/admin/gebruikers` | `users.view` (edit needs `users.edit`) | **Server-driven** table (URL `?q&sort&dir&page`, `count` + `findMany` with `take`/`skip`, no memberships join), built to scale to tens of thousands of users. Editing opens `/admin/gebruikers/[id]`. |
| `/admin/leden` | `leden.manage` | Wie dit **academiejaar** lid is van de kring (`Membership`, cutover 14 september), niet te verwarren met `/admin/gebruikers` (elk account) of `/admin/groepen` (posten per werkingsjaar). Ledenaantal + omzet bovenaan, jaartabs, instellingen (prijs, welke wegen openstaan), iemand handmatig lid maken, en een xlsx-export (`/api/admin/leden/export`). Los van `users.view`: die tab toont elk account, deze toont persoonsgegevens mét betaalstatus. |
| `/admin/pocs` (`PocsTable`) | `pocs.manage` | Row = POC + representative count. Expands to representatives (added via the `/api/users/search` typeahead) and POC settings. |
| `/admin/paginas` (server-rendered table) | `pages.edit` or `pages.editAll` | Lists only the pages the user may edit (role match; editAll/superadmin sees all). Search + sort + pagination run in the DB (25/page); search spans every page the user may edit. Yearly-review pages not yet edited this working year float to the top with a yellow cue. Row -> full-page markdown editor (`/admin/paginas/[id]`). "Nieuwe pagina" (title + slug) creates a draft and redirects to its editor. |
| `/admin/paginas/[id]` (`PageContentEditor`) | `canEditPageContent` | Markdown content (NL/EN) + attachments, plus a settings card for the page's slug, editor roles and yearly flag (same check, not `pages.manage`), and Delete (`pages.delete` **and** `canEditPageContent`). |
| `/admin/inhoud` (`ContentManager`) | `pages.manage` | Structure only: header categories, which page hangs where, titles, slug, publish, excerpts, editor roles + yearly flag. The tree lists only pages that hang under a category. "Pagina toevoegen" links an **existing** page (search via `/api/admin/pages/search`, `pages.manage`); creating, content, attachments and delete all live in `/admin/paginas`. |
| `/admin/lesbezoeken` | `lesbezoeken.view` (beheren vraagt `lesbezoeken.manage`) | Werklijst, kalender (maand/week/dag) en de vaste gegevens (organisaties, bijzonderheden per docent, mailsjablonen). Aanvragen komen binnen via het publieke `/lesbezoeken`, dat geen login vraagt. Alleen `.view` betekent meekijken zonder knoppen. Zie `docs/design-decisions.md` ("Lesbezoeken"). |
| `/admin/pal-plus` | `pal.manage` | PAL+ (peer assisted learning op aanvraag) voor VTK Onderwijs: het werkbakje (aanvragen nakijken en online zetten, verwerkt), de sessies (plannen, lokaal, tutors, aanwezigheid, annuleren), de tutorlijst per werkingsjaar (bonnetjes corrigeren) en de lijsten (vakken, snelle tags, dagdelen van het rooster). Uitbetalen gebeurt niet hier maar onder /admin/shiften (Bonnetjes, `shift.reward`), waar de PAL+-sessies naast de shiften staan. Aanwezigheid aanduiden mag ook een tutor van die sessie, zonder `pal.manage`, op het publieke `/pal-plus`. Tutors zoeken gaat via een eigen zoekactie achter `pal.manage`, niet via `users.search`. Aanvragen komen binnen via het publieke `/pal-plus`, waar elke ingelogde gebruiker mag aanbieden, hulp vragen en steunen. Eén recht voor het hele beheer: wie beoordeelt, plant ook en corrigeert de bonnetjes. Geen MCP-toegang (namen van wie hulp vraagt, bonnetjes). Zie `docs/design-decisions.md` ("PAL+"). |
| `/admin/deur` (door access) | `door.manage` | Usage stats (1/7/30 d), temporary access grants (`DoorAccessGrant`, user typeahead + window), and the full access log (`DoorAccessLog`, incl. denied/unknown scans). |
| `/admin/it/logboek` (admin audit log) | `audit.view` | Every changing admin action in one table (`AdminAuditLog`, written by `logAudit` in `apps/web/lib/audit.ts`), with filters on person, section, kind of action and date, plus a search over subject and detail. Kept for 30 days. Sits under the IT group but is a plain permission, not superadmin-only, so it can be handed to a role. Rationale and what is *not* logged: `docs/design-decisions.md` ("Adminlogboek"). |
| `/admin/rekeningen` (rekeningen / het oude billsheet) | `expenses.submit` (indienen + eigen lijst), `expenses.managePost` (eigen post), `expenses.reimbursePost` (eigen post op terugbetaald zetten), `expenses.manage` (alles) | Werkbank per werkingsjaar: statustabs (terug te betalen / door te sturen / in te boeken / afgehandeld) als afgeleide van `paidAt`/`sentAt`/`bookedAt`, filters in de URL, en de geopende rekening in `?sel=` met het bonnetje ernaast. Inboeken, doorsturen en de instellingen zitten enkel in `expenses.manage`; terugbetalen ook, behalve voor de eigen post met `expenses.reimbursePost`. Toegang wordt per rekening getoetst in `lib/rekeningen/server.ts`, niet per scherm. Zonder recht: een lid van een actieve kiesploeg dient in op de post "Ploeg", en wie in de kiesploeg de functie Beheer heeft, beheert die rekeningen zoals `managePost` plus `reimbursePost` (`KiesploegMember.function`, geen permissie). Zie `docs/design-decisions.md` ("Rekeningen", "De kiesploeg bij de rekeningen"). |
| `/admin/bestuursorgaan` (budgetten en resultaten per post) | `bestuursorgaan.manage` | Welke budgetten en resultaten per post langs het BO passeerden, met de bedragen, gelezen uit de gedeelde drive (`lib/bo`). Het recht hangt via de rol `bestuursorgaan` enkel aan Groep 5; de rol `admin` draagt het bewust níét (`ADMIN_EXCLUDED_PERMISSIONS` in `packages/db/src/permissions.ts`, gevolgd door de seed én door `prisma/sync.ts`), zodat IT de koppeling kan opzetten zonder de cijfers te zien. Een superadmin ziet het wel. Zie `docs/bestuursorgaan.md`. |
| `/admin/fakscanner` (bar check-ins) | `fakscanner.manage` | Per working year (`?jaar=`): the points ranking (`FakTally`, 30 per page via `?rang=`), the settings (double-count window, points per free beer, bar-day rollover) and the log of **failed** scans only (`FakScanLog`). Rows are keyed on r-number, so people without a VTK account appear too, by r-number rather than name. |
| `logistiek.vtk.be/beheer/theokot` (materiaal van het Theokot) | `logistiek.theokot` | Aanvragen en inventaris van wat het Theokot zelf uitleent. Los van `logistiek.manage`: het ene geeft het andere niet. Rol `theokot-materiaal`, voor de groco van Theokot (LEADER) en wie ze los krijgt. Wie het recht heeft, krijgt ook de mail bij een nieuwe aanvraag; de rol admin niet. Zie `docs/uitleendienst.md` ("Materiaal van het Theokot"). |
| `/admin/shiftenoverzicht` (shiftenoverzicht praesidium) | `shift.praesidium` | Shiftenlijsten van de grote evenementen en het rooster van de praesidiumshiften opladen (xlsx), de namen erop koppelen aan de praesidiumleden van dat werkingsjaar (met onthouden bijnamen, `/bijnamen`), en per lid de stand tegen het gemiddelde zien, mét gsm-nummer. Ook: iemand of een hele post op een lijst overslaan of voor een deel laten meetellen (logistiek op 24UL), en shiften op /shift van praesidiumleden aanduiden als noodzakelijk (`/siteshiften`). Eén recht voor bekijken en beheren; los van `shift.ranking`, want dit toont telefoonnummers. Geen MCP-toegang. Zie `docs/design-decisions.md` ("Shiftenoverzicht praesidium"). |

User pickers everywhere use the server-side typeahead `GET /api/users/search` (capped results), not
a full user load, so they scale. That endpoint is gated on its own permission, **`users.search`**,
rather than on the permission of whichever screen embeds the picker: the seeded `praesidium` role
carries it, so every praesidium member can resolve a name. A role that needs a picker but is not
praesidium (a werkgroep- or medewerker-role, say) must be given `users.search` explicitly in
`/admin/roles`; holding `shift.edit` or `pocs.manage` alone is no longer enough.

The **door** family is separate from the admin screens above: `door.open` (open the door with a
student card, assigned to roles), `door.remoteOpen` (adds the open-door button to the `/admin`
dashboard: deliberately *not* implied by `door.open`), and `door.manage` (the tab above). The
device endpoints `POST /api/door/scan` + `/api/door/logs` are for the Raspberry Pi and authenticate
on a shared Bearer secret (`getDoorConfig`), not a session; see `docs/design-decisions.md`
("Deurtoegang") and `infra/door/`.

**`fakscanner.manage`** is one permission for both viewing and changing: the people who read
the ranking at the bar are the same people who set the double-count window, and splitting that
would only mean handing out two roles to the same person. Its device endpoint
`POST /api/fakscanner/scan` authenticates on `FAKSCANNER_TOKEN` from the environment (never from
the DB, unlike the door secret); see `docs/design-decisions.md` ("Fakscanner") and
`scripts/fakscanner.py`.

**Photo albums** (`/admin/media`, Foto's) have three tiers, each including the
previous one (`apps/web/lib/media-album-access.ts`): `photos.upload` adds photos
to an existing album, `photos.createAlbums` also creates albums (always hidden)
and edits an album while it is still hidden, `photos.manageAlbums` (and
`media.manage`) publishes, hides, shares, downloads and deletes. Publishing means
choosing between public, private (`[gallery-private]`, only on its own address)
and hidden; see `docs/immich-gallery.md`, "Wie wat mag".

## Seeded baseline

`packages/db/prisma/seed.ts` seeds the role set and wires posts to them (all grants `DEFAULT`, so
every member of the post gets the role):

| Role | Permissions | Granted to (post -> DEFAULT) |
| --- | --- | --- |
| `admin` (system) | all | IT, Groep 5 |
| `praesidium` | `calendar.create`, `photos.upload`, `tickets.create`, `forms.create`, `users.search`, `shift.rewardRedeem`, `expenses.submit`, `signature.generate`, `shift.templates`, `tickets.templates` | every post |
| `werkgroep` | none (fill in the GUI) | - |
| `medewerker` | none (fill in the GUI) | - |
| `theokot` | `theokot.manage`, `theokot.pickup` | Theokot |
| `grocomeet-deelnemer` | `grocomeet.reserve` | **LEADER** of every post, plus Groep 5 (DEFAULT) |
| `grocomeet-beheer` | `grocomeet.manage`, `grocomeet.reserve` | **LEADER** of Theokot (Groep 5 and IT have it through `admin`) |
| `bureau` | `bureau.manage` | Onderwijs |
| `pal-plus` | `pal.manage` | Onderwijs |
| `post-<code>` (one per post) | none, except: `post-fakbar` also carries `openingHours.manageOwn`, `fakbar.manage` | its own post |

`grocomeet-deelnemer` and `grocomeet-beheer` are the seeded roles granted with **`LEADER`** instead of `DEFAULT`: the
grocomeet is a meeting of the people responsible for a post, not of every post member. Group 5 gets
it as `DEFAULT` because all five of them attend. Whoever holds it sees the "Broodje grocomeet" entry
in the profile menu; that entry is gated on the permission, not on a hard-coded "is lead of a
praesidium post" check, so the board can add someone (a co-responsible) without a code change.

`grocomeet.manage` (planning, who owes what, the overview for the budget) is for `admin` and the lead
of Theokot only, who supplies the sandwiches. It must not sit in a role every post lead gets: on the
production site it once did (a GUI role `groco` carried it), and then every post lead could see the
debts of every other groco. A role that every groco gets carries `grocomeet.reserve`, not `.manage`.

`grocomeet.reserve` does one more thing: a Theokot order placed by a holder on a day with a
grocomeet goes into the GM box instead of the counter (`TheokotOrder.grocomeetId`, see "Een groco
die zelf bij Theokot bestelt" in `docs/design-decisions.md`). It is checked live with
`hasLivePermission`, so the `admin` role counts (every member of IT and Groep 5) and a bare super
admin does not.

The per-post roles (`post-it`, `post-cursusdienst`, ...) are empty containers so you can hang
post-specific permissions off each werkgroep over time. `werkgroep`/`medewerker` are seeded as
available roles but not auto-assigned to any post. Your seeded admin account is a member of IT
(which grants `admin`), so it can see every admin screen.

## Operational notes

- **Windows dev + Prisma:** a running dev server locks `query_engine-windows.dll.node`, so
  `prisma generate` / `prisma migrate dev` fail with `EPERM` while it runs. Stop the dev server
  before migrating and restart it after (the node process caches the old generated client).
- **Migrate:** `npm run migrate -w @vtk/db -- --name <name>`. Check
  `npx dotenv -e ../../.env -- npx prisma migrate status` first (read-only). An enum->string column
  change needs a hand-written `USING ::text` cast (Prisma won't generate it).
- **Seed:** `npm run seed -w @vtk/db`: idempotent upserts; safe while the dev server is up.
- **Config sync:** `npm run sync -w @vtk/db` (or `sync:check` for a dry run): mirrors the
  permission registry into the DB without touching admin-managed content. Runs automatically on
  every deploy.
- **Typecheck (no server needed):** `cd apps/web && npx tsc --noEmit`;
  `cd packages/auth && npx tsc --noEmit -p tsconfig.json`.
- **Route health without auth:**
  `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/nl/admin/roles` -> `307` (login
  redirect). A `500` is a runtime error; the first hit may compile on demand, so allow a long
  timeout.
- Do **not** switch dev off `next dev --webpack`, and do **not** re-export Prisma client types from
  `@vtk/db` (import model types from `@prisma/client` at the call site). See `AGENTS.md`.

## Ticketsjablonen

**De sjablonen bewerken is een eigen recht: `tickets.templates`**
(/admin/tickets/sjablonen). Los van `tickets.create` om dezelfde reden als bij de
shiften: `tickets.create` gaat over één event, `tickets.templates` over het
vertrekpunt van elk event dat iemand daarna aanmaakt (prijzen, doelgroepen,
verkoopvenster). Een sjabloon **kiezen** bij het aanmaken kan iedereen met
`tickets.create`; een bestaand event bewaren als sjabloon vraagt
`tickets.templates` én `MANAGE_EVENT` op dat event.

Het recht zit in de geseede rol `praesidium`, met dezelfde afweging als
`shift.templates` hieronder: ruim gezet, per rol af te nemen. Meegeleverde
sjablonen (`TicketEventTemplate.builtIn`) zijn bewerkbaar maar niet
verwijderbaar. **Let op:** een deploy draait de seed niet, dus op een bestaande
databank zet je dit vinkje één keer zelf.

## Shiften en shiftsjablonen

`shift.edit` zet shiften neer, bewerkt en verwijdert ze, en mag daarmee ook het
scherm /admin/shiften/sjablonen gebruiken: dat is een sneltoets op hetzelfde
formulier, die per shift `POST /api/shift` aanroept.

**`shift.edit` geldt enkel voor de shiften van je eigen praesidiumposten.** Een
shift van een andere post, of een zonder post, kan je in /admin/shiften niet
openen. **`shift.editAll`** haalt die grens weg en houdt `shift.edit` zelf in,
zoals `pages.editAll` bij de pagina's. De checks staan in
`apps/web/lib/shift/authorization.ts`: `canEditShifts` (mag je het scherm en
`/api/shift` gebruiken), `canManageAllShifts` (elke post, ook geen) en
`canManageShift` (deze ene shift).

Die permissie bestaat omdat enkel `User.isSuperAdmin` de grens vroeger ophief,
en die vlag hangt aan geen rol. De rol `admin` (IT, Groep 5) draagt elke
permissie, maar wie geen superadmin was, kon in Groep 5 enkel de shiften van
Groep 5 openen. In het authorisatievoorbeeld zag zelfs IT hetzelfde, omdat het
voorbeeld `isSuperAdmin` op `false` zet. De config-sync koppelt `shift.editAll`
bij de volgende start vanzelf aan `admin`; wil je het een andere rol geven,
dan vink je het aan in /admin/roles.

**De sjablonen zelf bewerken is een eigen recht: `shift.templates`**
(/admin/shiften/sjablonen/beheer). Los van `shift.edit` omdat het een andere
orde is: `shift.edit` gaat over één avond, `shift.templates` over de reeks die
iederéén daarna neerzet, en aan het sjabloon `theokot` hangt code (elke
verkoopdag van een nieuwe verkoopweek wordt ermee bemand). Meegeleverde
sjablonen (`ShiftTemplate.builtIn`) zijn daarom wel bewerkbaar maar niet
verwijderbaar. De keuzes erachter staan in `docs/design-decisions.md`.

`shift.templates` zit in de geseede rol `praesidium`, en dus bij elk praesidiumlid.
Dat is een bewuste, ruime keuze: elke post zet zijn eigen avonden op, en de reeks
aan IT moeten vragen is precies waarom die sjablonen vroeger in de code stonden en
niemand ze aanpaste. Het is een vertrekpunt, geen wet: afnemen doe je per rol in
/admin/roles. **Let op:** een deploy draait de seed niet (enkel `migrate deploy` +
`sync.ts`, en die raakt rol-grants bewust niet aan), dus op een bestaande databank
moet je dit vinkje één keer zelf zetten.

Geen van beide rechten is werkingsjaar- of postgebonden, maar de **keuzelijst met
posten** is dat wel: wie geen superadmin is en geen `shift.editAll` heeft,
ziet zijn eigen posten, plus de posten die de sjablonen nu al gebruiken. Dat laatste is nodig omdat wie de
cantusreeks komt bijstellen anders de post ACTIVITEITEN stilletjes zou leegmaken.

## Groepsadressen (Google Workspace)

De koppeling met Google Workspace (opzet in `docs/google-workspace.md`, keuzes
in `docs/design-decisions.md`) voegt één permissie toe: `mailgroups.manage`,
voor wie de lijsten opbouwt en de accounts koppelt.

Bewust los van `mailinglists.export`. Dat recht gaat over de opt-in
nieuwsbrieven naar studenten (Brevo); dit gaat over de eigen adressen van de
posten. Wie het ene mag, mag daarom niet vanzelf het andere: de export toont
studentengegevens, dit scherm schrijft rechtstreeks in Google.

Er staan er twee naast: `googleAccounts.manage` (accounts aanmaken en tussen
organisatie-eenheden verplaatsen) en `kiesploeg.manage` (de kiesploeg, haar
posten en haar leden). Accounts aanmaken is bewust een ander recht dan lijsten
beheren: het maakt echte Workspace-accounts aan en verplaatst mensen tussen OU's
waar het verzendbeleid aan hangt.

De configuratie zelf (het service-account en de OAuth-client voor de
zelfbedieningskoppeling) staat niet achter deze permissies maar achter de
superadmin-gate van Admin -> IT, net als de kluis en de deur.

## Wachtwoordkluis

De kluis (`docs/wachtwoorden.md`) voegt twee permissies toe aan deze registry:
`vault.editOwn` (de wachtwoorden van je eigen post beheren) en `vault.manage`
(het IT-beheer).

Wie de kluis mag **binnenlogen** staat hier bewust niet. Dat is `vault.access`,
een **SSO-clientpermissie** uit het andere systeem (`SsoClientPermission`, zie
`docs/sso.md`), toegekend aan een rol in `/admin/sso/[clientId]`. Beide
in de registry zetten zou twee dingen met dezelfde naam geven die elkaar niets
aangaan; dan lijkt de toegang geregeld terwijl niemand binnen raakt.

## Rekeningen

De rekeningen (`docs/design-decisions.md`, "Rekeningen") voegen vier permissies
toe:

- `expenses.submit` — een rekening indienen en je eigen lijst zien. Zit in de
  geseede rol `praesidium`, dus elk praesidiumlid kan een bonnetje kwijt zonder
  dat IT er eerst iets voor moet uitdelen. Bewust wél een recht en niet "iedereen
  die inlogt": aan een rekening hangt een terugbetaling.
- `expenses.managePost` — de rekeningen van de eigen post(en) opvolgen,
  corrigeren en verwijderen zolang er niets verwerkt is. De post-scope komt uit
  `session.groups` van het huidige werkingsjaar; er is dus geen `allowed_posts`
  meer zoals in billsheet.
- `expenses.reimbursePost`: het vinkje "terugbetaald" zetten en weghalen bij
  de rekeningen van de eigen post(en) of werkgroep(en), voor een werkgroep die
  haar leden zelf terugbetaalt. Bekijken hoort erbij (het overzicht met de tabs
  terug te betalen / terugbetaald), bewerken en verwijderen niet. Enkel bij een
  rekening met eigen kaart, en enkel zolang Beheer ze niet doorstuurde of
  inboekte (`canReimburse` in `lib/rekeningen/server.ts`). Zit in geen geseede
  rol.
- `expenses.manage` — alles: alle posten, terugbetalen, inboeken, doorsturen naar
  de boekhouder en de instellingen. Zit in de systeemrol `admin`, en die wordt
  toegekend aan IT en Groep 5.

Terugbetalen en inboeken zitten bewust **niet** in `expenses.managePost`: dat is
geld en boekhouding, en een postverantwoordelijke die zijn eigen uitgaven op
"betaald" kan zetten is precies het gat dat billsheet had. Terugbetalen is
daarom een eigen recht dat je bewust uitdeelt, niet iets wat elke postbeheerder
erbij krijgt.

**Een werkgroepverantwoordelijke laten terugbetalen:** maak in `/admin/roles` een
rol (bv. "Werkgroep terugbetalen") met `expenses.reimbursePost`, en hang die in
`/admin/werkgroepen` aan de werkgroep als **verantwoordelijke** (LEADER-grant),
niet aan elk lid. Wie geen praesidiumlid is, kan met dit recht ook zelf
indienen; anders staat hij met een bonnetje in de hand voor een gesloten
formulier. Zoals elke rol reset dit op 15 juli met het lidmaatschap.

## Werkgroepleden door de G3/G4

(Jaarwerkingen werken precies zo met `jaarwerkingen.manageOwnMembers` op
`/admin/jaarwerkingen`; lees hieronder "werkgroep" als "jaarwerking". De twee
rechten tellen elk enkel in hun eigen soort groep.)

`werkgroepen.manageOwnMembers` laat de verantwoordelijke van een werkgroep zelf
leden toevoegen en verwijderen op `/admin/werkgroepen`. Het is bewust smaller
dan `werkgroepen.manage`, dat voor elke werkgroep geldt en via
`setWerkgroepRoleAction` elke rol aan een werkgroep laat hangen, ook `admin`.
Geef de G3/G4 dus nooit `werkgroepen.manage`.

Wat het recht toelaat (`lib/werkgroepMembers.ts`, de grenzen in
`addMembershipAction` / `removeMembershipAction`):

- **Enkel de werkgroep die het verleent.** De rol moet aan díe werkgroep hangen
  en je lidmaatschap moet die grant halen (DEFAULT voor elk lid, LEADER enkel
  voor de verantwoordelijke). Wie G3 is van Chemix en gewoon lid van Revue,
  beheert enkel Chemix, ook al staat het recht in zijn sessie. Dat is strenger
  dan het "permission + membership"-patroon hierboven, omdat het hier gaat over
  wie de rollen van de werkgroep krijgt. Een directe toekenning telt niet.
- **Enkel gewone leden.** Iemand verantwoordelijke maken, een verantwoordelijke
  terugzetten naar lid of verwijderen blijft `werkgroepen.manage`. Een G3 die een
  bestaande G3 als lid toevoegt, krijgt een rode toast (`MEMBERSHIP_LEAD_LOCKED`)
  in plaats van een stille degradatie.
- **Enkel het huidige werkingsjaar.** De ploeg van volgend jaar zet IT klaar.

**De infotekst en website op `/werkgroepen`** volgen dezelfde regel met een eigen
recht, `werkgroepen.editOwnInfo` (`werkgroepenWithInfoRights`). Tot november 2026
mocht elk lid van de werkgroep ze aanpassen, zonder recht, en dus stond de tekst
op de site open voor iedere student in een werkgroep. De migratie
`20261118170000_werkgroep_info_permission` gaf het recht aan elke rol die al
`werkgroepen.manageOwnMembers` had, zodat de G3/G4 het niet verloor. Het is een
apart recht en niet een deel van `manageOwnMembers`, zodat een werkgroep de tekst
aan iemand kan geven die de leden niet beheert.

**Opzetten:** vink in `/admin/roles` `werkgroepen.manageOwnMembers` aan bij de rol
die als **verantwoordelijke** (LEADER-grant) aan de werkgroepen hangt (in
productie `werkgroepen-g3-g4`), plus `users.search`: zonder dat laatste geeft het
zoekveld een 403, en het formulier zegt dan welk recht ontbreekt.

**Bonnetjes van werkgroepleden** hebben geen eigen recht nodig: `expenses.submit`
is precies "indienen en enkel je eigen rekeningen zien", en de postkeuze bij het
indienen bevat de werkgroepen al. Vink het aan bij de rol die als DEFAULT aan elke
werkgroep hangt (in productie `werkgroepen`). Zet op die rol niets anders: alles
wat ze draagt, krijgt elk gewoon lid. `cashRegisters.request` (de tab Kassa's)
en `expenses.managePost` / `expenses.reimbursePost` (alle rekeningen van de
werkgroep) horen bij de G3/G4-rol op de LEADER-grant.

**Mijn budgetten en Bestuursorgaan** volgen voor een werkgroep geen recht maar
het lidmaatschap als verantwoordelijke: enkel de G3/G4 (`role = LEAD`) ziet de
budgetten van de werkgroep, een gewoon lid niet (`countsForBo` in
`lib/bo/own.ts`). Een praesidiumpost blijft voor elk lid.

## Boekhoudcodes

`accounting.manage` beheert de lijst in `/admin/boekhoudcodes`: codes toevoegen,
hernoemen, hernummeren en verwijderen. Een code **kiezen** vraagt geen recht: wie
een ticketevent mag maken of beheren, kiest de code in het eventformulier, en wie
`leden.manage` heeft, die van het lidgeld. Het recht zit in de systeemrol `admin`
(IT en Groep 5); geef het de penning via een rol in `/admin/roles`. MCP krijgt er
niets van, ook niet lezend.

## Online inkomsten

`income.manage` geeft alles op `/admin/inkomsten`: exports opladen en
verwijderen, toewijzen, teksten onthouden, de kanalen en de kostencode instellen,
periodes afsluiten en heropenen, en de CSV voor de boekhouder. Het zit in de
systeemrol `admin` (IT en Groep 5), zoals de rekeningen en de kassa's; de sync
geeft het bij de start aan admin. MCP krijgt er niets van, ook niet lezend: de
transacties zijn het geld van de kring. Zie `docs/inkomsten.md`.

## Wie doet wat

Het register van `/admin/wie-doet-wat` (keuzes in `docs/design-decisions.md`,
"Wie doet wat") voegt drie permissies toe:

- `tasks.view`: het register lezen. Zit in de geseede rol `praesidium`, want het
  bestaat om iemand te vinden.
- `tasks.manageOwn`: de taken van je eigen praesidiumpost(en) aanmaken, verdelen
  en verwijderen. De post-scope komt uit `session.groups` van het huidige
  werkingsjaar (`lib/tasks/access.ts`), net als `expenses.managePost`. Zit ook in
  `praesidium`; wil een post dat enkel de verantwoordelijke verdeelt, geef het
  dan via een rol met `LEADER`-grant in plaats van via de basisrol.
- `tasks.manage`: elke post. Enkel via de rol `admin` (IT en Groep 5).

De actions (`app/actions/tasks.ts`) toetsen per taak opnieuw of de post binnen
die scope valt, en aanvaarden enkel lidmaatschappen van die post in het huidige
werkingsjaar. **Let op:** een deploy draait de seed niet, dus op een bestaande
databank vink je `tasks.view` en `tasks.manageOwn` één keer zelf aan bij de rol
`praesidium` in `/admin/roles`. Tot dan zien enkel IT en Groep 5 de tab.

## E-mailhandtekening

De handtekeninggenerator op `/account` hangt aan `signature.generate`. Daarvoor
stond hij voor elk ingelogd lid open, en dat was te ruim: de handtekening draagt
het VTK-schild én een functietitel, en wie geen post heeft hoort geen briefhoofd
van de kring te kunnen plakken.

Bewust een recht en geen harde check op "zit in een praesidiumpost" — hetzelfde
patroon als `users.search`. De geseede rol `praesidium` draagt het, dus elk
praesidiumlid houdt de generator zonder dat IT iets moet uitdelen; het beheer zet
hem **per post** aan in `/admin/roles` door een rol met dit recht aan die post te
hangen. Een werkgroep of losse post die hem nodig heeft, krijgt hem er dus
expliciet bij. Zie `docs/design-decisions.md` ("De e-mailhandtekening is een
recht, geen ledenfunctie").
