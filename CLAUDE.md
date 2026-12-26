@AGENTS.md

# Schrijfconventies

- **Gebruik geen em-dashes (—)** in code, comments, UI-copy, commits of andere
  output. Gebruik in plaats daarvan een puntkomma, dubbele punt, komma, of een
  losse zin.
- Vertaal technische / IT-termen niet krampachtig naar het Nederlands. Interne,
  technische surfaces (bv. de admin/IT-tab) mogen gewoon Engelse vakterminologie
  gebruiken (bv. "Throw uncaught error" i.p.v. "Onafgevangen fout gooien").
- **De mobiele app staat in een eigen repo, `vtk-app`** (naast deze, `../vtk-app`).
  Raak je het app-contract aan (`apps/web/lib/app-api/contract.ts`), zet het dan
  ook daar met `npm run contract:sync`, push die repo en publiceer een EAS Update
  vanuit vtk-app:
  `npx eas update --branch preview --environment preview --message "<korte beschrijving>"`.

# Wat je niet kan zien, zet je in /admin/it/flows

Sommige schermen en berichten krijg je met de site alleen nooit te zien: een mail
vertrekt wanneer iemand anders iets doet (soms dagen later, soms enkel op een
server met een mailserver erachter), en de onboarding zie je precies één keer.
Wie wil weten of zoiets nog klopt, moest een bestelling naspelen of een kolom in
de database leegzetten.

**Voeg je zo'n mail of scherm toe, dan zet je er meteen een voorvertoning bij op
/admin/it/flows.** Dat is geen apart verzoek: het hoort bij de feature, net als
een toast bij een opslaan-knop.

- Een mail komt in het register in `apps/web/lib/mailPreviews.ts`, met wanneer ze
  vertrekt, naar wie, uit welk bestand en wat er verder over te weten valt.
- **Het register roept de echte template aan, nooit een kopie van de tekst.**
  Staat de tekst nog binnen de verzendfunctie, haal ze er dan eerst uit als een
  pure functie die `{ subject, text }` (of `html`) teruggeeft en laat de
  verzender die gebruiken. Een voorvertoning die de mail naschrijft, wijkt na de
  eerste wijziging af en is dan erger dan geen voorvertoning.
- Opgemaakte mails bouwen op `apps/web/lib/mailDesign.ts` (kaart, kleuren, kop
  met de gele streep, pilknop); zet er geen tweede huisstijl naast.
- Hetzelfde geldt voor een scherm dat enkel onder bepaalde omstandigheden
  verschijnt (een gate, een modal na een eenmalige gebeurtenis): toon het echte
  formulier met een actie die niets bewaart, zoals `previewNoopAction` daar al
  doet.

# UX-conventies

Deze drie regels horen bij elkaar: elke actie zegt vooraf wat ze gaat doen
(bevestiging), is compact waar ze in een lijst staat (icoon), en zegt achteraf of
het gelukt is (toast).

- **Destructieve acties krijgen altijd een bevestigingsdialoog.** Wanneer een
  actie iets verwijdert (of anderszins onomkeerbaar data weggooit), toon eerst
  een bevestigings-modal voor je doorgaat; gebruik geen kale knop die meteen
  verwijdert, en ook niet de native `confirm()`. De modal moet duidelijk maken
  wat verwijderd wordt en een expliciete bevestig- en annuleer-knop hebben.
  - Zeg in de beschrijving **wat er precies weg is en wat blijft**, niet enkel
    "weet je het zeker?". Bijvoorbeeld: hoeveel pagina's losgekoppeld worden, of
    dat de historiek van andere jaren behouden blijft.
  - `DeleteIconButton` / `DeleteButton` (`apps/web/components/ui/DeleteIconButton.tsx`)
    bundelen bevestiging, icoon en toast; gebruik die in plaats van het patroon
    opnieuw te bouwen. Ze werken ook vanuit server components: je geeft de server
    action-referentie en de `fields` mee.

- **Rij-acties in tabellen en lijsten zijn icoonknoppen, geen tekst.** Gebruik
  `IconButton` / `IconLink` uit `apps/web/components/ui/IconButton.tsx` met een
  icoon uit `apps/web/components/ui/icons.tsx`.
  - **Een icoon zonder uitleg is geen knop maar een raadsel.** `label` is
    verplicht en wordt de `title` (tooltip bij hoveren) én de `aria-label`. Geef
    `srLabel` mee met context ("Verwijderen: Career Fair"), anders hoort een
    screenreader twintig keer hetzelfde "Verwijderen" zonder te weten waarvan.
  - **Dit geldt niet voor primaire en formulierknoppen.** "Opslaan", "Nieuw
    evenement", "Toevoegen", en de knoppen in een bevestigingsdialoog blijven
    tekst. Een icoon is voor de compacte, herhaalde actie per rij; niet voor de
    ene belangrijke actie op een scherm.
  - Behoud betekenisvolle toestand in het icoon zelf (bv. een vinkje na
    kopiëren), niet enkel in de tooltip.
- **Opslaan meldt altijd zijn uitkomst, overal (ook in admin).** Een opslaan-knop
  die niets zichtbaars doet, is een bug: de gebruiker weet dan niet of het gelukt
  is. Gebruik `SaveForm` (`apps/web/components/ui/SaveForm.tsx`), dat het `<form>`
  en de submitknop bezit en de uitkomst als toast toont; bouw geen kaal
  `<form action={...}>` zonder feedback.
  - De server action geeft `SaveState` terug (`apps/web/lib/saveState.ts`) via de
    helpers `saveOk()` / `saveError(code)`, in plaats van `void`.
  - **Verwachte invoerfouten geef je terug, je gooit ze niet.** Een dubbel
    r-nummer of een te groot bestand is geen serverfout en hoort een rode toast te
    geven, geen error boundary. Onverwachte fouten mogen wel gewoon gooien: die
    horen in de error boundary en in de monitoring.
  - Foutcodes uit de action map je clientside op vertaalde meldingen
    (`errorMessages`), met `common.saveError` als fallback. Zeg in de melding wat
    er misging, niet enkel dat er iets misging.
  - Succes-toasts verdwijnen vanzelf; fout-toasts blijven staan tot de gebruiker
    ze wegklikt (`duration: 0`).
  - Redirect de action na het opslaan (zoals de onboarding doet), dan is die
    navigatie zelf de bevestiging en is een toast niet nodig. Let op dat
    `redirect()` via een throw werkt: hou ze buiten elke try/catch.
  - **Elke aanroep van een server action loopt langs het vangnet**
    (`components/ui/unsentGuard.tsx`, een doorgeefluik naar
    `@vtk/ui/unsent-guard`; de uitleendienst gebruikt hetzelfde vangnet): een opslag die de server nooit bereikt
    (een pagina van vóór de laatste deploy, of geen verbinding) wordt een rode
    toast, en wat er ingevuld stond, blijft staan. `SaveForm`,
    `DeleteIconButton` en `ActionForm` doen het al; anders `unsentGuard.form`
    voor `<form action>`, `unsentGuard.state` voor `useActionState`, en
    `unsentGuard.run` met daarna `if (result === UNSENT) return;` voor een
    aanroep in code. Zet bij een optimistische wijziging de vorige stand terug
    op `UNSENT`. Een kale `<form action={serverAction}>` in een servercomponent
    wordt `<ActionForm>`. Zonder vangnet vervangt de error boundary het hele
    scherm, met alles wat er ingevuld was, en dat is precies wat een collega
    tien keer overkwam.
  - **Een `redirect()` naar de pagina waar je al staat is geen feedback.** Dat
    patroon (`saveXAction` → `redirect("/admin/x")` terwijl het formulier op
    `/admin/x` staat) ziet eruit als feedback maar doet niets zichtbaars; gebruik
    daar `revalidatePath` plus een toast. Redirect enkel wanneer je echt naar een
    ander scherm gaat, bv. omdat het huidige na de actie niet meer bestaat.
  - `revalidatePath` moet ook de **beheerpagina** raken, niet enkel de publieke
    route: anders blijft de lijst waar je net iets wijzigde ongewijzigd staan.
  - Sluit een modal of inspector zelf via `onSuccess` wanneer de action niet meer
    redirect, en zet een net aangemaakt item niet in "nieuw"-modus terug: een
    tweede klik op opslaan maakt anders een duplicaat of botst op een unieke slug.

# Kringwerking & design decisions

`docs/design-decisions.md` legt niet-vanzelfsprekende **product-/werkingskeuzes** van
VTK vast (hoe de kring concreet werkt): dingen die je niet uit de code of git-historiek
kan afleiden. Lees dit voor context bij features met kringspecifiek gedrag (bv. Theokot).

**Wanneer je een feature bouwt waarvan de gewenste werking een kringkeuze is (niet puur
technisch, niet vanzelfsprekend), voeg een sectie toe aan `docs/design-decisions.md`.**

# Toegang tot de studentendiscord

`docs/discord-toegang.md` is de referentie: koppelen op `/discord`, de banlijst op
`/admin/discord`, en de taken voor de VTK bot. Lees dit voor je iets aan
`apps/web/lib/discord/{access,bans,link,botQueue,roleCatalog}.ts` wijzigt.

# Rollen, posten & rechten

`docs/permissions.md` is de referentie voor de toegangscontrole: het rollen + posten +
permissies-model, hoe rechten resolven (werkingsjaar-gescoped, 15-juli-reset), hoe je een
permissie toevoegt (registry in `packages/db/src/permissions.ts` + seed) en hoe je in code
checkt (`requirePermission` / `hasPermission`, getypeerd op de `Permission`-union). Lees dit
voor je iets aan auth, admin-schermen of permissie-checks wijzigt.

# VTK als SSO-provider

`docs/sso.md` is de referentie voor OAuth2/OIDC: welke scopes en claims we uitgeven,
hoe de toegangspoort per applicatie werkt (open vs. beperkt, `<namespace>.access`),
hoe per-client permissies toegekend worden, en wat er bewust níét gebouwd is. Lees
zeker de sectie "Vallen waar we in gelopen zijn" voor je aan `packages/auth`, het
toestemmingsscherm of de plugin-config komt; die punten hebben allemaal ooit tijd
gekost en een paar ervan falen stil.

# Wachtwoordkluis

`docs/wachtwoorden.md` is de referentie voor de gedeelde wachtwoorden per post
(Vaultwarden): het crypto-formaat dat we in `node:crypto` schrijven, hoe de sync
het lidmaatschap volgt, en hoe je de koppeling opzet. Lees zeker "Vallen waar we
in gelopen zijn" voor je aan `apps/web/lib/vault` komt; die punten falen
grotendeels stil. De kringkeuzes staan in `docs/design-decisions.md`.

# Google Workspace

`docs/google-workspace.md` is de referentie voor de groepsadressen
(`activiteiten@vtk.be`), de `@vtk.be`-accounts en de kiesploeg: hoe je de
koppeling opzet (service-account, delegatie, organisatie-eenheden, OAuth-client),
hoe de kiesploeg door het jaar loopt, en wat er handmatig in de Admin console
blijft omdat er geen API voor is. Lees dit voor je aan `apps/web/lib/google`
komt, en zeker de sectie "Vallen waar we in gelopen zijn": die punten falen
grotendeels stil. De kringkeuzes staan in `docs/design-decisions.md`.

**Dit is iets anders dan de mailinglijsten in `lib/brevo`.** Dat zijn opt-in
nieuwsbrieven naar studenten; dit zijn de ontvangende adressen van de kring
zelf, met de posten van het werkingsjaar als bron. Geen gedeelde regels, enkel
een gedeeld sync-stramien.

# Online inkomsten

`docs/inkomsten.md` is de referentie voor `/admin/inkomsten`: de exports van
Payconiq, Mollie, SumUp en Europabank opladen en per boekhoudcode tonen, de
opvolger van het rekenblad "Oriëntatie Online Inkomsten" van Beheer. Lees zeker
de sectie "Vallen"; de kringkeuzes staan in `docs/design-decisions.md`.

- **Niets over VTK zelf in de code.** Stickers, terminals, rekeningen,
  standaardcodes, de kostencode en onthouden teksten vult Beheer in de site in;
  in `lib/inkomsten` staat enkel kennis over de bestanden. Zet er geen
  terminalnummer, rekeningnummer of code in, ook niet als standaard, in een
  seed of in een hint bij een veld.
- **Alles op de maand van de betaling**, ook Mollie, elk uur op de Brusselse
  klok. Bij Mollie maakt de berekende wijziging van de dynamische reserve
  (`lib/inkomsten/reserve.ts`) de kolom gelijk aan wat Mollie overschreef; ze
  wordt nooit bewaard, en de site kent ze enkel wanneer de betalingenexport en
  het balansrapport dezelfde betalingen noemen. Een wijziging daaraan toets je
  opnieuw aan een kwartaal van Beheer (`test/inkomstenQ3Beheer.test.ts`).
- **Het blad voor de boekhouder en het controlebestand delen één sleutel**
  (`quarterLineKey` in `lib/inkomsten/lines.ts`), en het overzicht op het
  scherm telt ermee. Verander je in welke regel
  een transactie valt, doe het daar; anders tellen de formules van het
  controlebestand iets anders op dan het blad dat naar de boekhouder gaat.
- **Een uitlening van een toestel is een koppelregel** (regel 6,
  `IncomeChannelLending`), geen eenmalige update: wat later opgeladen wordt,
  krijgt ze ook. Ze verandert enkel de code, nooit de maand, en wat met de hand
  gezet werd, blijft. Een nieuwe regel komt in `matchTransaction` én in de drie
  plaatsen die een context bouwen (opladen, `matchContextsFor`,
  `listUnassignedGroups`), anders koppelen import en opnieuw koppelen anders.
- **Overschrijvingen zijn een bron zonder export** (`TRANSFER`, met de hand op
  /admin/inkomsten/overschrijvingen): één `IncomeImport` met formaat `manual`
  per stuk en één kanaal per rekening. Een lijst van imports filtert op dat
  formaat, en wat "elke maand een export" verwacht, loopt over `EXPORT_SOURCES`,
  niet over `INCOME_SOURCES`. Bewaar er geen naam of rekening van wie stortte.
- **Een bankafschrift bewaart enkel regels van providers**, herkend aan de naam
  van de tegenpartij en nooit aan de mededeling; nooit het bestand of een regel
  van een lid. De eigen rekening komt uit het bestand en wordt vergeleken met
  Instellingen, nooit met een rekeningnummer in de code. Wat de browser nodig
  heeft (de kolommen), staat in `columns.ts`: `parse.ts` en `bank.ts` mogen
  niet in een clientbundel belanden.

# Bestuursorgaan

`docs/bestuursorgaan.md` is de referentie voor `/admin/bestuursorgaan`: welke
budgetten en resultaten per post langs het BO passeerden, gelezen uit de
gedeelde drive Praesidium (`apps/web/lib/bo`). Lees het voor je aan de scan, de
herkenning van bestandsnamen of het uitlezen van de rekenbladen komt.

- **De site leest enkel.** Niets in `lib/bo` schrijft, hernoemt of verplaatst
  iets in Drive; wat daar fout staat, meldt het scherm bij "Na te kijken".
- **Het recht is enkel voor Groep 5, ook niet voor de rol admin.** Een recht
  dat admin niet mag krijgen, staat in `ADMIN_EXCLUDED_PERMISSIONS`; de seed én
  `prisma/sync.ts` (die bij elke start draait) volgen die lijst.
- **Een post ziet enkel haar eigen budgetten**, op "Mijn budgetten" en het
  dashboard (`lib/bo/own.ts`), op lidmaatschap en zonder recht. Filter op de
  server: geef zo'n pagina nooit het hele jaar mee zoals de verkenner.
- **Wat een bestand op een BO was, zegt de naam in die BO-map**
  (`BoDocument.linkName`, de naam van de snelkoppeling), niet de huidige naam
  van het blad: een post hernoemt haar budgetblad later tot resultaat.
- **De Drive-scope heeft een eigen tokenaanvraag** (`DRIVE_SCOPES`), net als
  Gmail. In `GOOGLE_SCOPES` zou een ontbrekende delegatie de groepssync stilleggen.
- **Twee weergaven, één URL**: de verkenner (`BoExplorer.tsx`) en de lijst
  zoals Odoo (`BoList.tsx`), met wat ze delen in `BoParts.tsx`. Beide lezen
  `?post=`, `?bo=` en `?activiteit=`, en een klik gaat niet langs de server: het
  hele jaar komt mee bij het laden. Wie welke verkiest, staat per account in
  `UserViewPreference`. Zie `docs/design-decisions.md`.
- **Een post is hier meer dan een `Group`**: ook de vier rollen van Groep 5,
  Jaarwerkingen en Overige (`BO_EXTRA_POSTS` in `lib/bo/posts.ts`), en een
  activiteit kan bij twee posten horen (`postKeys`). Tel over posten heen één
  keer per `dossier.key`, en zoek een dossier met `findDossier`: de sleutel
  bevat de posten en verandert na "Post wijzigen".
- **Alles rekent op de BO-datum (`Dossier.date`)**, niet op de datum uit het
  rekenblad (`eventDate`, enkel ter info): open sinds, komt nog, tot resultaat.
  Dat is een keuze van Groep 5; zet het niet terug op de activiteit. Eén
  uitzondering: de herinnering "Nog te brengen resultaten" op het dashboard
  wacht tot de activiteit voorbij is (`openResults` in `lib/bo/own.ts`). Breid
  die uitzondering niet uit naar de status of de tellingen.

# POC-peilingen

`docs/poc-peilingen.md` is de referentie: hoe de RiVers de studenten van hun
richting bevragen op de homepage en op Discord, en hoe je de Discord-applicatie
instelt. Lees het voor je aan `apps/web/lib/pocPolls` of de knoppen in
`apps/web/lib/discord/poll*` komt. De kringkeuzes staan in
`docs/design-decisions.md`.

- **`PocPollAnswer` blijft anoniem.** Geen `userId`, geen eigen id en geen
  tijdstempels: die laatste twee zijn aan de toegangslogs te koppelen.
- **De studenten zien geen tussenstand; de RiVers zien de cijfers live en per
  fase**, hoe klein die ook is. Dat laatste is een bewuste keuze van VTK
  Onderwijs (zie `docs/design-decisions.md`); zet er geen drempel of wachttijd
  terug zonder het te vragen.

# Opruiming van de bucket

Elke nacht zoekt `apps/web/lib/storage-cleanup*.ts` in elke tekst- en
JSON-kolom van de database naar de keys van de algemene uploader (`images/`,
`pdfs/`, `files/`, `logos/`, `tiles/`, `badges/`, `uploads/`). Een bestand dat
30 dagen nergens vermeld staat, gaat uit de bucket zodra een superadmin dat op
/admin/it/storage/cleanup aanzette. De kringkeuzes staan in
`docs/design-decisions.md`, "Opruiming van de bucket".

- **Bewaar een key altijd volledig** (`pdfs/<24 hex>.pdf`) of als
  `/api/media/...`-URL, in een tekst-, JSON- of arraykolom. Een key die je uit
  stukken samenstelt (enkel de hex in de kolom en de map in de code), in een
  `Bytes`-kolom, of enkel buiten de database (een env-var, een constante in de
  code), ziet de scan niet, en die verwijdert dan een bestand dat nog gebruikt
  wordt. Dat faalt stil, en pas 30 dagen later.
- Een nieuwe uploadmap valt er standaard buiten; zet ze pas in
  `CLEANUP_PREFIXES` als haar bestanden geen eigenaar-rij en geen eigen
  opruiming hebben. `bonnetjes/` komt er nooit in.
- `StorageOrphan` draagt zelf keys en wordt dus niet doorzocht. Schrijf ook
  geen keys in `storage.cleanup.state`: de `Setting`-tabel wordt wel doorzocht.

# Back-ups van de site

`docs/backups.md` is de referentie: elke nacht gaan de databases, de
wachtwoordkluis, de bucket en de configuratie versleuteld naar Google Drive
(`scripts/site-backup.sh`), en hoe je iets terughaalt
(`scripts/site-restore.sh`). De fotoalbums hebben `scripts/immich-backup.sh`.

- **Komt er ergens anders data bij dan in Postgres of de bucket** (een volume, een
  bestand op de server), zet ze dan in `site-backup.sh`; anders zit ze nergens in.
- **Wijzig je `lib/secrets.ts` of de vorm van `s3.config`**, pas dan ook
  `scripts/s3-config.cjs` aan; `apps/web/test/siteBackup.test.ts` bewaakt dat.

# MCP-server voor agents

`docs/mcp.md` is de referentie voor het MCP-endpoint op `/api/mcp`, waarmee een
coding agent de site kan lezen en nieuwe records kan aanmaken. Lees dit voor je
aan `apps/web/lib/mcp` komt. De grens is bewust hard: **enkel reads en expliciete
create-kinds**, geen update, upsert, publish, delete, generieke Prisma-toegang of
operationele neveneffecten (mail, betalingen, reservaties, deuren). Nieuwe records
worden waar het model het toelaat geforceerd draft, verborgen, inactief, gesloten
of uitgeschakeld aangemaakt.

- Elke permissie uit `packages/db/src/permissions.ts` heeft een expliciete
  policy in `lib/mcp/policy.ts`; de typecheck faalt zodra iemand een permissie
  toevoegt zonder die MCP-beslissing te maken.
- Een leesresource geeft **nooit** een geheim terug. Bouw een `Setting`-filter op
  uit de allowlist in `lib/mcp/read.ts` in plaats van een `key` uit de request
  over te nemen: die tabel bevat naast redactionele blokken ook `s3.config`,
  `vault.config`, `door.config` en `brevo.lists`.

# Collect&Go-kastickets

`docs/collectgo.md` is de referentie voor `/admin/collectgo`: posten melden het
ordernummer van hun Collect&Go-bestelling, en de site haalt de kastickets zelf
uit het Xtra-profiel van de kring (`apps/web/lib/collectgo`). Lees zeker
"Vallen waar we in gelopen zijn". De kringkeuzes staan in
`docs/design-decisions.md`.

- **De site laat nooit een sms vertrekken**, ook niet met een beheerder erbij:
  komt de aanmelding op de sms-stap, dan stopt ze. Zet nooit de aanvraag die de
  sms verstuurt (`Phonefactor/verify`) in de code; `test/collectgo.test.ts`
  faalt dan. Het wachtwoord tikt enkel een beheerder in (`allowPassword`), en
  het staat versleuteld in `collectgo.config`, nooit in de code of een env-var.
- **Het wachtwoord gaat in de browser van een beheerder, niet op de server**:
  vanaf de server volgt er een sms op. Verbinding neemt de sessie over uit
  geplakte cURL-opdrachten (`lib/collectgo/browserSession.ts`).
- **Elke aanvraag naar Xtra loopt langs de relay** (`lib/collectgo/transport.ts`,
  `PRICE_BROWSER_PROXY` of `COLLECTGO_PROXY`). Gebruik er geen `fetch` voor:
  zonder relay hoort de site niet met Xtra te praten.
- **Niet vaker dan om de zes uur** (`SYNC_INTERVAL_MS`): elke ronde na een uur
  is een mail "XTRA: Je verificatiecode" aan de groep Logistiek.
- Probeer je het protocol uit, gebruik dan een bewaarde sessie en geen verse
  aanmelding per poging: elke nieuwe aanmelding is een sms naar de telefoon van
  het account.

# Planning van Burgieclan

`docs/burgieclan-planning.md` is de referentie: de app toont de planner van
Burgieclan (lessenrooster, deadlines, VTK-evenementen erin) onder Kalender ›
Planning, en vtk.be spreekt daarvoor namens het lid met de backend van Burgieclan
(`apps/web/lib/burgieclan`). Lees zeker "Vallen waar we in gelopen zijn".

- **De planner staat enkel bij Burgieclan.** Bewaar er hier niets van, ook geen
  cache in de database: twee kopieën lopen uit elkaar.
- **De handtekening heeft twee kanten** (`lib/burgieclan/signature.ts` en
  `VtkServiceSignature` bij Burgieclan) en een gedeelde testvector. Wijzig ze
  samen.

# Performance van vtk.be

`docs/performance.md` is de referentie: wat er gemeten is, wat er gedaan is en
wat er nog op de server moet gebeuren. Lees zeker "Vallen waar we in gelopen
zijn"; al die punten zetten stil tientallen kilobytes terug op elke pagina.

- **Links komen uit `@/components/ui/Link`, niet uit `next/link`.** Die
  prefetcht pas bij hover of aanraking; `next/link` prefetcht elke link in beeld,
  en elke prefetch is hier een volledige server-render.
- **Geen statische import van `@sentry/nextjs` in clientcode.** Gebruik
  `startSentry()` uit `lib/sentryClient.ts` of een dynamische import.
- **Geen `getDictionary` in een clientcomponent die in de layout of op veel
  pagina's staat**: dat zet beide woordenboeken op elke pagina. Geef de labels
  mee van de server.
- **Een zwaar clientcomponent dat zelden rendert, laad je met `next/dynamic`**
  (markdown, een dialoog achter een klik).
- **Een pagina die leeg rendert en zich in de browser vult, springt**: geef de
  eerste data mee van de server, zoals /kalender en /shift doen.

# Ritten van de uitleendienst

`docs/uitleendienst.md` is de referentie voor de uitleendienst
(`apps/logistiek`). Lees zeker "Een veld toevoegen aan een rit" voor je iets
toevoegt aan `UitleenTransportBooking`. De kringkeuzes staan in
`docs/design-decisions.md`.

- **Vraag het aan de gebruiker voor je de migratie schrijft.** Voeg je een veld
  toe aan een rit, stel dan expliciet de vraag: *wat moet hier staan bij ritten
  die er al zijn?* Kies die waarde nooit zelf, ook niet wanneer "leeg" voor de
  hand lijkt te liggen. Geef bij de vraag mee wat er zonder beslissing gebeurt
  (leeg, de default, geen rijen) en wat dat op het scherm betekent, want dat is
  precies wat de gebruiker nodig heeft om te antwoorden. Pas daarna schema,
  migratie en backfill.
- **Een bestaande rit verandert nooit mee met een nieuwe feature.** Schrijf het
  antwoord op die vraag in de comment van de migratie. Is de default voor oude
  rijen fout, dan hoort er een `UPDATE` in diezelfde migratie (zoals
  `plannedByTeam` doet vanuit de auditlog). Kan de oude waarde niet geweten
  zijn, dan blijft de kolom nullable en moet het scherm "niet ingevuld"
  aankunnen (zoals `assignedGroupId`).
- **Wat werkt er direct, en wat niet.** Nullable kolom: ja, oude ritten krijgen
  `NULL`, mits het scherm leeg aankan. `NOT NULL` met een default: ze krijgen de
  default, en die is voor hen meestal onwaar, dus backfill. `NOT NULL` zonder
  default: de migratie faalt op een niet-lege tabel. Nieuwe tabel: nul rijen, en
  de oude velden blijven staan. Afgeleide waarde: enkel met een backfill. De
  zes gevallen staan uitgeschreven in `docs/uitleendienst.md`.
- **`apps/logistiek/test/rit-kolommen.test.ts` faalt zodra er een kolom
  bijkomt** die niet in zijn lijst staat, net zoals de typecheck faalt bij een
  permissie zonder MCP-policy. Zet de kolom erbij mét de beslissing; zet de test
  niet stil. Ze leest de Prisma-DMMF en heeft dus geen database nodig, dus dit
  faalt al in de pre-push hook.
- **Een leeg veld op een oude rit betekent "niet gevraagd", niet "nee".** Toon
  het verschil, of laat de regel weg zoals de agendafeed doet (`.filter(Boolean)`
  in `lib/calendar/transport-feed.ts`); zet er nooit een lege waarde of een
  standaardtekst voor in de plaats.
- **Snapshots (`pricingMode`, `rateCents`) worden nooit herrekend.** Een
  tariefwijziging raakt geen enkele bestaande rit, en dat is de bedoeling.
- Raak je het gedrag van een rit aan, draai dan
  `npm run test:integration -w @vtk/logistiek` (vraagt een database, zie
  `make up`). `test/integration/oude-rit.integration.ts` haalt een rit zonder
  de nieuwe velden door `tripsForDriver`, `tripsForGroups` en
  `buildTransportFeed`.

# Accessibility (WCAG 2.2 AA)

Public and member-facing routes of `vtk.be` (`apps/web` excluding `/admin` and
`(scanner)`, plus shared primitives in `packages/ui` excluding `AdminNav*`)
target **WCAG 2.2 Level AA** conformance across both Dutch (`/`) and English
(`/en`). `docs/wcag-plan.md` holds the audit methodology, codebase watchpoints,
and subagent workstreams. Every UI change in scope must uphold these rules:

- **Semantics, headings & language (1.3.1, 2.4.1, 2.4.6, 3.1.1, 3.1.2)**:
  keep one `<h1>` per page with an unbroken heading hierarchy (`h1` -> `h2` ->
  `h3`), expose a skip-to-content link targeting `<main id="main">`, label
  multiple `<nav>` landmarks with `aria-label`, and mark inline language
  switches (such as Dutch CMS fallback content rendered on `/en/...`) with
  `lang="nl-BE"`.
- **Contrast on every surface (1.4.1, 1.4.3, 1.4.11)**: maintain at least
  `4.5:1` for normal text, `3:1` for large text (`>= 18pt` or `>= 14pt` bold),
  and `3:1` for interactive boundaries, focus indicators, and meaningful icons
  across `--paper`, `--paper-2`, `--surface`, `--navy`, `--yellow`, and photo
  scrims. Never use `--yellow` as text or as a sole `3:1` indicator on light
  grounds, and never convey state by colour alone.
- **Keyboard, focus & overlays (2.1.1, 2.1.2, 2.4.3, 2.4.7, 2.4.11)**: every
  interactive control must use a native interactive element (`<button>`, `<a>`,
  form input) or complete ARIA keyboard semantics, show a visible
  `:focus-visible` ring (`>= 3:1` on both light and `--navy` bands), never hide
  focused elements behind the sticky header or banners (`2.4.11`), and trap and
  restore focus cleanly in modal dialogs.
- **Pointer gestures & target size (2.5.7, 2.5.8)**: interactive pointer targets
  must measure at least `24x24` CSS px (or have equivalent spacing), accounting
  for the laptop `:root { zoom: 0.9 }` media query in `vtk-base.css` where a
  nominal `24px` box renders at `21.6px` visual px. Any drag interaction (such
  as avatar cropping or file drops) must include a single-pointer and keyboard
  alternative.
- **Forms, status updates & authentication (1.3.5, 3.3.1-3.3.4, 3.3.7, 3.3.8,
  4.1.3)**: associate every input with a programmatic `<label>`, set
  `autocomplete` tokens on personal and auth fields, link validation messages
  via `aria-describedby` + `aria-invalid`, announce `SaveForm` toasts and async
  status changes through ARIA live regions, avoid redundant re-entry across
  steps, and never block paste or password managers on authentication screens.
- **Reflow, text zoom & motion (1.4.4, 1.4.10, 2.2.2)**: pages must reflow at
  `320` CSS px width and scale to `200%` zoom without horizontal scrolling or
  clipped copy, auto-rotating UI must provide a keyboard-accessible pause
  control, and animations must honour `prefers-reduced-motion: reduce`.

# Styling Guidelines

Use `design/new-design.html` as the visual source of truth for VTK surfaces.
Preserve live data, routes, permissions, and existing product behavior; translate
the design language into the application instead of copying mockup content.

## Visual System

- Fonts: use Inter for UI and body text. Use Instrument Serif only as a sparing
  italic accent, never for dense interface copy; homepage section headings are
  plain sans (the serif accent there was reviewed and removed), and
  the footer serif tagline accent was reviewed and removed too.
- Palette: cool paper, light mode. Every colour is a CSS custom property defined
  **once** in `apps/web/app/design/vtk-base.css`; components reference the tokens,
  never raw hexes. Retune the palette there and the whole site follows. Key
  tokens: `--paper #EFF2F8` (page ground), `--paper-2 #E6ECF5` (band/inset tint),
  `--surface #FFFFFF` (cards & panels), `--ink #0A0F1F` + `--navy #0E1A36`
  (text/ink and dark accents), `--yellow #FFD23F` (the single accent),
  `--muted #5C667F` / `--body #34405E` (text tones), `--on-dark-muted #B7C0DC`
  (muted text on a dark band). Do not reintroduce the old warm off-white
  (`#FAFAF7`/`#F2F0E9`). The Tailwind `@theme` neutrals in
  `apps/web/app/globals.css` (`--color-vtk-surface`, `--color-vtk-blue-soft`,
  `--color-vtk-blue-muted`) mirror these neutrals for `bg-vtk-*` utilities; keep
  them in sync when you retune.
- Layout: use generous max-width containers around 1240px (`--max`), the cool `--paper`
  page ground, thin navy-tinted `--line` borders, and clear horizontal rhythm.
  - **De uitleendienst (`apps/logistiek`) is de uitzondering en heeft geen
    `--max`.** Daar loopt elke pagina tot tegen de zijmarge
    (`clamp(20px, 3vw, 36px)`, de klasse `.logistics-gutter`), omdat dat geen
    leestekst is maar een werkblad: een week met zeven dagkolommen en een
    beheertabel met zeven kolommen worden in een kolom van 1240px smaller tot je
    moet inzoomen. Ook formulieren en detailkaarten lopen tot die marge; enkel
    een alinea uitleg houdt een eigen `max-w-2xl`. Een kort veld rekt daar niet
    uit tot een balk over het hele scherm: zet twee korte velden naast elkaar,
    en geef een `dl` een vaste labelkolom in plaats van `justify-between`. Zie
    `docs/design-decisions.md`.
- Shape: cards and panels should be softly rounded, usually 16-22px. Small
  controls can be pill-shaped when they are CTAs or filters.
- Tone: prefer dense editorial utility over marketing decoration. Do not add
  gradients, decorative blobs, nested cards, or oversized explanatory text.
- Hero (`components/editorial/BlueprintHero.tsx`, `vtk-hero.css`): G1 Wegwijzer, a
  technical blueprint drawing of the VTK logo on a full-width navy band with a 5px
  yellow bottom rule and `technisch-pattern.svg` background (opacity 0.16). Six
  leader lines point to site destinations (Kalender, Tickets, Broodjes on the
  left; Cursusdienst, Shiften, Career on the right). Pure CSS keyframe animations
  (outline draws with `stroke-dashoffset`, hatching wipes with `clip-path`,
  nodes/dimensions fade, labels rise). On mobile (<760px), leader lines hide and
  destinations appear as a hairline list below the drawing.
  - **Alles over de hero staat in /admin/home, en nergens anders**
    (`lib/home/heroDesign.ts`, de instelling `home.heroDesign`). Vijf keuzes: de
    bouwtekening hierboven (`classic`, de standaard zonder rij), het constructielogo
    uit `VTK technisch.ai` (`HeroConstruction.tsx`, met opstelling, vulling, lijnen,
    patroon, hoverkleur en snelheid), en de drie hero's met een foto: oude hero, 24
    urenloop en jobfair (`LegacyHero.tsx`). Die laatste drie hebben vaste teksten in
    de code; breng geen apart scherm voor hun teksten of voor slogans terug. Hun CSS
    staat bewust in `public/frontpage-legacy/` en niet achter een `import`: een
    CSS-import laadt Next ook mee wanneer een ander design gekozen is. Zie
    `docs/design-decisions.md`.
  - **Vier losse affiches hangen over de naad van de hero** bij de bouwtekening en het
    constructielogo (`HeroEventCards.tsx`,
    `.g-events`): enkel de foto en de datumpin, met titel en uur zonder kaart op
    de lichte band eronder. Zet er geen witte kaart rond: op navy tekent die een
    rand rond elke foto. Met kaarten is er geen gele streep: de navy loopt door
    in `.g-events` en gaat over in het lichtblauw, zonder geel achter de
    affiches (weggehaald in december 2026, op vraag; de titels houden hun gele
    lijn). Die band is een rij van het raster, zodat de naad meeschaalt met de
    foto. Welke vier: `lib/home/heroEvents.ts`, eerst wat uitgelicht is met
    de ster in `/admin/kalender` (`calendar.manageAll`), daarna de eerstvolgende.
    De band Aankomende evenementen begint na deze vier. Zie
    `docs/design-decisions.md`.
- Band rhythm: full-width navy bands return down the page and the site-wide dark
  footer closes the bookend. Header, bands and
  footer share the same `--navy` so the dark chrome reads as one system. The
  homepage alternates navy and light-blue (`--paper-2`) bands:
  **Hero** (navy) → **Nieuws** (`--paper-2`) → **Openingsuren** (navy) →
  **Aankomende evenementen** (`--paper-2`) → **POC's** (navy, when shown) → **Shiften** (`--paper-2`, when shown) →
  **Aftermovies** (navy) → **Wat we doen** (paper) → **VTK Career** (navy) →
  **Hoofdpartners** (paper). The events and the open shifts come before "Wat we
  doen" on purpose: what is coming up this week matters more than the standing
  offer. The navy bands (hero, openingsuren, aftermovies, career)
  carry the full-bleed `::before` navy fill plus the shared `::after` technical
  pattern, each with its own crop of `technisch-pattern.svg` so no two bands show
  the same wallpaper. The full-bleed bands
  (aftermovies, evenementen, career, POC's) share a `band` class: each carries a
  top margin to separate from the paper section above it, but two consecutive
  bands butt directly against each other with a crisp navy/light-blue seam
  (`.band + .band, .hours-strip + .band, .vtk-blueprint-hero + .band { margin-top: 0 }`)
  rather than a paper gap; the light-blue bands also keep tighter internal padding
  than the navy ones. Keep Evenementen between Openingsuren and POC's: with
  Evenementen right under Nieuws (tried end of October 2026) two `--paper-2`
  bands sat on top of each other and the navy opening hours touched the navy
  POC's with nothing in between. On a navy band,
  panels are dark glass
  (`rgba(255,255,255,.06)` fill, `.14` white border), headings go `--paper`,
  muted text uses `--on-dark-muted`, and the primary button inverts to a
  `--surface` fill with ink text. The **POC's** and **Shiften** bands can disappear (POC's hidden in
  /admin/pocs or no representatives for this visitor; no shifts this week), and
  then two bands of the same colour meet (events + shifts, POC's +
  aftermovies, or the opening hours + the next navy band when there are no
  events). Only those same-colour pairs get the paper gap back (the rule under
  `.band + .band` in `vtk-home.css`), because two equal bands without a gap
  read as one long field. See
  `docs/design-decisions.md` for the section ordering rationale.
- News (`components/editorial/NewsBand.tsx`, `lib/news`): the featured post on
  the left (usually the word from the praeses, as a letter) and the rest as the
  shared event tile (`vtk-eventcard.css`) in a carousel beside it, on
  `--paper-2`. Only the tiles move: one per click or every 10 seconds, with a
  pause button, no autoplay under `prefers-reduced-motion`, and every page scroll
  restarts the 10 seconds so no tile slides away while someone scrolls past it;
  do not let it rotate without that pause control. The kind of a post is a small-caps word, never a
  colour or an icon tile (those were reviewed and removed: they appeared nowhere
  else on the site). The word from the praeses is Bakske length: it stays
  clamped to nine lines in the featured card with "Lees de hele brief" to open
  it in place; do not make it a tile or let the card grow to its full length.
  /nieuws is an agenda per week with the /tickets filter chips and a rail; a
  word from the praeses opens with the author's square portrait. See
  `docs/design-decisions.md`.
- Opening hours (`components/editorial/OpeningHoursBand.tsx`,
  `lib/openingHoursWeek.ts`, `app/design/vtk-hours.css`): today on a time axis
  with a yellow now-line, and the week (Sunday first). Two layouts, chosen in
  /admin/home (`home.hoursLayout`): **week in strepen** (default, per service a
  column with the week as thin rows on one axis, today the thickest row) and
  **zonder kader** (per service a row, today as a thin line, the week as text,
  one now-line through all services). Neither has a glass panel, status dots,
  yellow caps or pill-shaped bars: together those read as a template. Do not
  go back to one card per service with a list of days: it hid what is open
  now and could not show a second window on a day. Read hours with
  `parseHoursWindows`, never with `parseHoursRange` (first window only), and
  compute "now" on the Brussels clock, not with `getHours()`. An evening without
  a closing time is hatched, never given an invented end. See
  `docs/design-decisions.md`.
- Photography: content cards open with a real photo, never a decorative
  illustration; a scrim only goes where text sits on the photo. Aanbod cards
  ("Wat we doen") carry a photo header (16:9, no scrim: the light 115deg one
  that was there read as a dark haze and was removed) and are uniform: every card in the grid gets the
  same photo-header + white-body treatment, no card is singled out as a
  featured/mini-hero (that was reviewed and removed). Below that header they
  follow the event card deliberately: same 16:9 crop, same title size with the
  yellow rule under it, "Ontdek" right of the title on the same baseline (where
  the event card's date pin sits), same border, radius and hover. The two grids sit on the same page, so a different photo height or
  title size there reads as two websites. Werkingen without a photo fall back
  to the striped placeholder pattern (`repeating-linear-gradient` of
  `--paper-2`/`--paper`) so missing images stay visible. Admins upload the photo
  per werking via /admin/home (`HeaderTab.imageKey`); the `AANBOD_PHOTOS` map
  in HomeEditorial is only the static fallback for tabs without an upload.
- Dark surfaces: `--navy`/`--ink` are for text, buttons, small accents, and
  intentional full-width bands only, never as a flat card fill in a light grid.
  In a light grid a featured or selected card stays a `--surface` card and gets
  an `--ink` border at most, not a navy block; a photo under a scrim is the only
  dark card fill that is allowed.
- **Geen gele rail op een afgeronde kaart.** Het gele streepje links
  (`inset 3px 0 0 var(--yellow)` of `border-left` in geel) op een kaart, paneel,
  melding of keuze met een `border-radius` buigt mee met de hoek, en dat is
  overal weggehaald (december 2026, op vraag). Zet het nergens terug, ook niet
  als markering van "uitgelicht", "gekozen" of "van jou": gebruik dan een
  inktrand (`border-color: var(--ink)`). Een rechte lijn op een tabelrij of naast
  een regel tekst zonder afronding mag blijven.

## Components

- Adresvelden in de admin: een veld waar een redacteur een bestemming intikt,
  valideer je met `isEditableDestination` uit `apps/web/lib/href.ts`, niet met
  `z.string().url()` of een eigen regex. Die helper aanvaardt een pad op deze
  site (`/praesidium`) naast een volledig http(s)-adres, en dat is precies wat de
  renderkant al verwacht: `isExternalUrl` bepaalt of er een taalprefix voor moet
  en of de link in een nieuw tabblad opent. Gebruik `type="url"` daar dus ook
  niet op de input; de browser weigert een pad voor je server het ziet.
  - Foutcode is `INVALID_URL`, met de melding in `lib/saveMessages.ts`.
  - Enkel een veld dat per definitie naar een andere site wijst
    (`HeaderTab.externalUrl`) blijft `.url()`. Machine-endpoints (SSO, deur,
    monitoring) staan hier los van.
  - Dit liep ooit uiteen: de menu-items en de aankondigingsknop eisten
    `https://` terwijl hun eigen renderer een intern pad al correct afhandelde,
    dus een werkende bestemming was niet op te slaan.

- Uitleg die te lang is voor onder een veld (wat een scherm aanneemt, welke
  kolommen een bestand moet hebben), staat achter een "i": `InfoTip` uit
  `apps/web/components/ui/InfoTip.tsx`. Hoveren opent, klikken zet vast (ook op
  een telefoon). Zet hem naast een `<p>` of kop en niet erin: de uitleg heeft
  zelf alinea's. Geen kale `title` voor zo'n uitleg: die toont geen opmaak en
  nooit op een telefoon. Komt de uitleg uit de code (de kolommen van een
  export), toon dan wat de code zelf gebruikt, zoals `FormatGuide` met
  `EXPORT_COLUMNS` doet.

- Uploadvelden nemen ook een gesleept bestand aan. Gebruik `useFileDrop` en
  `FileDropOverlay` uit `apps/web/components/ui/FileDrop.tsx`, zoals
  `StorageImageField`, `FileField`, `ReceiptField` en `AvatarCropField` doen;
  schrijf geen eigen `onDrop`. De hook past `accept` toe (een drop gaat niet
  langs het filter van het systeemdialoog), en zolang er een zone op de pagina
  staat, opent een bestand dat ernaast valt niet in het tabblad. Een eigen
  `window`-luisteraar per zone zou de drop op elke andere zone van dezelfde
  pagina weigeren, en /admin/home heeft er elf.

- Markdown editing: gebruik
  `apps/web/components/editor/MarkdownEditor.tsx` voor alle langere,
  opgemaakte tekst die als Markdown wordt opgeslagen. Gebruik
  `MarkdownEditorField` in een gewoon formulier; die beheert de waarde en voegt
  zelf de hidden input met `name` toe. Gebruik de controlled `MarkdownEditor`
  wanneer de parent de waarde nodig heeft, bijvoorbeeld bij taaltabs. Bouw voor
  nieuwe velden geen losse textarea met een eigen Markdown-werkbalk.
  - De standaardwerkbalk bevat H1, H2, H3, links, image-upload, bold, italics,
    inline of fenced code, unordered en ordered lists, blockquotes en een
    horizontal rule. Zet `allowImages={false}` wanneer uploads niet bij het
    inhoudstype passen.
  - Render opgeslagen inhoud met
    `apps/web/components/ui/Markdown.tsx` in een `prose-vtk` container. Gebruik
    `markdownToPlainText` uit `apps/web/lib/markdown.ts` voor compacte previews
    waarin rijke HTML niet past.
  - Ruwe HTML blijft uitgeschakeld. Voeg geen `rehype-raw` toe, want deze inhoud
    wordt door leden beheerd.
- Header: sticky, solid `--navy` bar with light nav links, compact brand mark,
  and subtle language/account controls; it pairs with the dark footer as the top
  bookend (the old translucent paper bar was reviewed and replaced).
  - A tab with pages under it (or extra `HeaderTabLink` items) shows a chevron
    and drops a white panel on hover and `:focus-within`; that is CSS only, so
    keep `.nav-links` free of `overflow` or the panel gets clipped.
  - Below 850px the tabs are replaced by one menu button that opens a navy
    panel under the header, with the pages per category behind a chevron. Do not
    reintroduce the horizontal scroller: eleven tabs in a scroll strip read as a
    mistake and hide most of the navigation.
- Buttons: primary is dark ink/navy with paper text; secondary/ghost is bordered
  on paper; yellow is reserved for accents and active states. On a dark band or
  head, the primary button inverts to a `--surface` fill with ink text.
- Cards: `--surface` (white) panels with thin `--line` borders on the cool
  `--paper` ground, small elevation at most, and restrained hover movement. No
  flat navy/dark card fills and no yellow rail (see Dark surfaces).
- Footer: a dark `--navy` band on every page (light text, the same `vtk-logo.png`
  brand mark as the header rather than a separate yellow badge), the same navy as
  the header; it bookends the dark header, so do not lighten it per page.
- Page head: every non-home page opens with the same dark band
  (`.vtk-page-head` in `apps/web/app/design/vtk-base.css`): full-bleed `--navy`,
  its own crop of the technical pattern, a yellow bottom rule, light title and
  `--on-dark-muted` subtitle. `/tickets`, the category pages and the content
  pages all use it, so do not build a second kind of page opener. The classes
  `.vtk-page-title`/`.vtk-page-subtitle`/`.vtk-page-kicker` keep dark text
  outside that band (they are also used on light backgrounds); only inside
  `.vtk-page-head` do they invert.
    There is no photo variant of this band: a content page's own photo sat under
    the navy scrim here and was invisible, and it now opens the text as
    `.vtk-page-plate` instead (see below). Every page therefore gets the same
    opener, pattern included.
- The yellow rule under a heading is one treatment with three homes: a section
  heading on a content page (`.vtk-page-content .prose-vtk h2::after`), the title
  of an event tile, and "Over dit event" on an event page. It is always exactly
  as wide as the heading itself, which is why those headings carry
  `width: fit-content`; a rule that spans the whole column reads as a divider
  between two parts of the page instead of a line under a title.
- Motion: the text of a content page animates on scroll, in pure CSS
  (`animation-timeline`, `apps/web/app/design/vtk-motion.css`), never with a
  scroll listener. Headings arrive word by word, a single photo slides in from
  alternating sides inside its own clipped frame, the yellow rule under a
  section heading draws itself, and bold text (navy, no underline: that is the
  link style) ripples letter by letter. Rules that hold without exception: any
  hiding start state lives **inside** the `@supports (animation-timeline:
  view())` guard, animate only `opacity` and `transform`, end every
  `animation-range` inside `entry` and never inside `cover` (a page that cannot
  scroll further leaves anything ranged past full visibility half-faded), and
  nest everything in `@media (prefers-reduced-motion: no-preference)`. Motion
  belongs to reading a text: not on buttons, tables, the rail, the photo plate,
  the gallery, or anywhere in admin. See `docs/design-decisions.md`.
- Content pages (`PageView`): dark head with a breadcrumb to the category, then
  the page's own photo as a wide unscrimmed plate (`.vtk-page-plate`, 2.45:1, the
  full content width so it runs over the rail too, 16/10 below 760px), then the
  text column with an optional rail beside it holding the page outline (H1, H2
  and H3, anchors from `lib/pageOutline.ts`) and the downloads.
  - The plate carries an optional caption (`Page.imageCaptionNl/En`) that doubles
    as the alt text, and crops around `Page.imageFocusX/Y` (`lib/imageFocus.ts`),
    the same point the category card uses. Do not put the photo back under the
    page head, and do not give the plate a scrim: it carries no text, so it needs
    none. See `docs/design-decisions.md`. The rail only
  appears when there are at least two headings, a download, a linked form, or a
  linked post; it sticks on desktop and moves above the text on narrow screens.
  - **A page can hang on a post** (`Page.groupId`, set in the page editor). Then
    the head carries the page's own photo under the navy scrim (no technical
    pattern over a photo), a line naming the post and its upcoming activities,
    and the page closes with full-width bands: the post's next events (navy,
    each with its own photo), its members this working year (light blue, the
    same portrait tiles as `/praesidium`), and the other pages in the category
    (paper, the same tiles as the category page). The rail widens to 320px and
    carries a small block about the post. Everything here is optional and falls
    away per block: a page without a post, without a category and without a
    photo is exactly the page it was. See `docs/design-decisions.md`.
  - The rail stays a register in the margin at both widths: hairlines, a small
    uppercase heading, no white cards. `vtk-page.css` holds these blocks; do not
    move them into `vtk-base.css`, which carries the shared page chrome.
  - A page can carry one form (`Form.pageId`), rendered as a `.vtk-page-form`
    panel in the text column: a `--surface` card with a thin border and a soft
    shadow. It sits where the editor put the
    `[[formulier]]` marker in the markdown, and at the bottom otherwise. Do not
    give it a navy band or a photo header; the panel belongs to the text, not
    beside it. See `docs/design-decisions.md` for the three directions that were
    reviewed and rejected.
  - In that rail the form is **not** another muted outline row but a yellow
    button (`.vtk-rail-form`) carrying the title and the deadline, breaking the
    hairline at the position the panel has in the text. It goes grey
    (`data-state="closed"`) once the form is closed, full or already submitted.
    Someone who opened the page to sign up should not have to hunt for it.
  - The rail is a register in the margin, not a card: a hairline guide down the
    left, muted links with air between them, an uppercase ink label leading the
    list, and a 2px yellow marker on the heading you are reading. `PageOutline`
    sets `aria-current` from a scroll-spy: a reading line just under the sticky
    header, measured in a rAF-throttled scroll listener. The white
    `--surface` card that was there was reviewed and removed: it weighed more
    than the handful of short lines inside it and left an empty white block
    beside the text. Downloads keep that treatment and are separated by a rule
    instead of by a second card.
- Category pages (`/[headerSlug]`): the pages under a header tab are a list of
  wide cards, two per row (`.vtk-tile-grid`), each opening with its own photo as
  a square on the left and the title, excerpt and "Lees meer" on the right. The
  photo is uploaded per page in the page editor (`Page.imageKey`); a page without
  one keeps the striped placeholder pattern, and the menu items on that page
  (`HeaderTabLink`) never have a photo. Do not turn these back into the plain
  `.vtk-card` grid: most pages have no excerpt, so a title-only card grid says
  almost nothing. See `docs/design-decisions.md` for why the list won over a
  photo header and a full photo card.
- Praesidium (`/praesidium`): a wall of faces, not a contact sheet. One
  full-bleed `--paper-2` band (`.vtk-wall`) carries every post below one another;
  per post the name sits in the left margin and sticks there while you scroll
  its members (`.vtk-wall-label-inner`), and the portraits carry themselves on
  the band with a soft shadow instead of a hairline card. Above the band the
  posts are jump chips (`.vtk-wall-jump`) with the "Posten" label on its own line
  above them, which is what buys the fourteen chips a single row on a laptop; the
  margin is thin, so a year with more or longer post names wraps, and it wraps
  greedily on purpose. Do not put `text-wrap: balance` on that row: two half-full
  lines were reviewed and read as messier than one full line with a remainder.
  The sticky rail beside the roster that was there was reviewed and removed. Do
  not reintroduce a card or border around a portrait: only the tile without a
  photo gets an outline, or the initial floats loose on the band.
- Werkgroepen (`/werkgroepen`): per werkgroep the info text on the left and the
  team in the right margin as a hairline register (`vtk-werkgroepen.css`), not a
  grid of big tiles under the text. The leads (named by `Group.leadLabel`,
  free text, usually G3 or G4) get a portrait with the yellow ring; the members
  start on a new line below them as names with a small portrait in two columns.
  The tile grid turned a werkgroep of seventeen into a wall of initials. See
  `docs/design-decisions.md`.
- Lists and calendars: favor agenda/list layouts, tabular times, compact day
  labels, and small yellow status pins.
  - **The shift page (`/shift`, `components/shift`) sets every digit in Inter
    with `tabular-nums`, never in `--mono`**: the slashed zero of Geist Mono read
    as a different font next to the rest of the site. A post is shown by its
    group name (`lib/shift/postNames.ts`), never as the raw `Shift.post` code in
    capitals. Consecutive days without shifts share one line, a full shift gets
    no disabled button, and below 640px the timeline and the pin column go away
    so the day card gets the full width (the pin moves beside the day name).
    Three directions were reviewed; this cleaned-up agenda won over a table and
    over event-style tiles.
  - **/shift has no week selector and no week grid.** The agenda runs from today
    to the last planned shift, and every week opens with its own heading ("Deze
    week", "Volgende week", "Week 43") under a hairline, with the day timeline
    stopping at the end of each week. The weeks also sit at the top of the rail
    as a one-line-per-week register with a scroll-spy. Do not bring back the
    arrows or the Week/Lijst switch; see `docs/design-decisions.md`.
  - **De verhuurkalender bestaat twee keer en het raster maar één keer.** Het
    beheer (`/admin/theokot/verhuur`) en de publieke beschikbaarheidskalender op
    `/theokot/verhuur` delen `components/theokot/RentalMonthGrid.tsx` en
    `rentalGrid.ts`; de component bezit de cellen, de beller de inhoud. Publiek
    staat enkel wat de zaal echt bezet houdt (`PUBLIC_BUSY_STATUSES`: goedgekeurd,
    afgelopen, afgerond), zonder naam of adres, en met de aard van de activiteit
    enkel wanneer `TheokotRental.purposePublic` aan staat. Zet er geen
    onbeantwoorde aanvraag bij en geef er geen velden aan mee die je niet toont:
    alles wat de client krijgt, staat in de HTML. Zie `docs/design-decisions.md`.
  - **De agenda op /kalender blijft een maandraster, de week is een tijdlijn.**
    Geen paneel naast het raster: de aangeklikte dag klapt onder zijn week open
    met de kaarten van het raster. In de week staat wat de hele dag of over dagen
    loopt één keer als balk bovenaan, en overlappende blokken staan naast
    elkaar. De laatst gekozen weergave zit in een cookie die de server leest
    (`lib/calendar/viewCookie.ts`). Zie `docs/design-decisions.md`.
  - **The event tile lives in `apps/web/app/design/vtk-eventcard.css` and is
    shared** by the `/kalender` grid and the homepage band "Aankomende
    evenementen"; both import that file, and `.ev-grid` belongs to it too. Do not
    build a second event card beside it: it existed twice (`.evcard` on the
    homepage) and drifted, while both stylesheets stay loaded after a
    client-side navigation.
  - That tile carries the date as a square yellow pin hanging top-right over the
    bottom edge of the poster (navy was tried first and vanished into every dark
    poster), theme and audience in the body (never as pills over the photo, where
    a poster carries its own title; the theme name is written normally, not in
    spaced caps), the yellow heading rule under the title (the same one as
    `.prose-vtk h2::after`), and one bottom row with the time, the place, the
    counter, the star and "Zet in mijn agenda". The poster is 16:9, like the
    event banner it usually already is. See `docs/design-decisions.md`.
  - **The pin hangs on the photo, not on the body, and `.ev-card-body` must stay
    unpositioned.** The title spans a click area over the whole card with
    `.ev-card-link::after`, and that area resolves against the nearest positioned
    ancestor; with the body positioned it stopped at the photo and clicking the
    poster did nothing.
- **An event with tickets on its page is one page, not two.** With
  `TicketEvent.onEventPage` the event page (`/kalender/<slug>`) carries the
  ticket shop in its right panel (`components/calendar/EventTicketsPage.tsx`),
  with interest and "Zet in mijn agenda" quietly below it. An event can have
  several ticket pages; they become tabs at the top of the panel, and **every
  tab links to that sale's own `/tickets/<slug>`**, which renders the same event
  page with that tab selected, so each sale stays shareable on its own. Do not
  switch tabs client-side without changing the URL, and do not add a second
  event head: both routes build on `components/calendar/EventPageParts.tsx`.
  The shop's `<form>` only wraps the details block, because the interest button
  below the panel carries its own forms. See `docs/design-decisions.md`.
- Functional pages and modules, including Media and Logistiek, use the same
  visual system as the main website. A separate subdomain or operational flow
  is not a reason to invent a hero, another type treatment, palette, container
  width, or card language. The one agreed exception is the container width of
  the uitleendienst, see Layout above; everything else there stays the shared
  system.
  - Every public or functional landing page starts with the canonical dark
    page head. Do not give Media, Logistiek, Tickets, or a similar module an
    opener of its own.
  - Do not use decorative step numbers, album counts, oversized statistics, or
    shortcut navigation as section ornaments. Show a count only where it helps
    someone make a decision, and keep it next to the control or result it
    describes.
  - Put the available tasks and primary choices above the fold. In a module
    landing page, state what someone can do before explaining the process. In
    an admin module, keep all capabilities visible in clearly named groups so a
    user does not need to discover them by opening unrelated tabs.
  - Related facts need labelled columns or a semantic `table`/`dl`. Never pack
    fields such as item, brand, volume and stock, or event, contents, period and
    status into one line separated by middots. On mobile, turn those column
    headings into labels per value instead of removing the distinction.
  - A control that changes a draft indirectly must provide immediate, local
    feedback. Applying a template must say what was added and update the visible
    request summary at once. Do not make the user navigate to another panel to
    discover whether an action had an effect.
  - Essential information may wrap but must not disappear behind truncation.
    Check dense overview rows at desktop and mobile widths before considering a
    redesign complete.
- Admin: keep pages operationally dense. Forms, tables, and upload/editor
  surfaces should use the same palette and rounded panels without becoming
  decorative.
  - **Een beheerscherm werkt in het thema van Tickets: een kop met tabbladen.**
    Elke module (en elk nieuw beheerscherm) zet zijn `layout.tsx` op
    `ModuleAdminShell` (`apps/web/components/admin/ModuleAdminShell.tsx`):
    titel, eventueel een korte uitleg en icoonknoppen rechts, daaronder de
    pillen met een icoon (`.ticket-admin-tabs`), en elk tabblad een eigen route.
    Dat geldt voor nieuwe schermen net zo goed als voor de bestaande; bouw geen
    eigen `<h1>` met een rij pillen eronder, geen `?tab=`-tabs en geen tabs in
    een clientcomponent.
    - Het werk van elke dag is het eerste tabblad; instellingen en lijsten die je
      een keer per semester aanraakt, staan achteraan. Een lange pagina met
      kaarten onder elkaar splits je in tabbladen per taak.
    - Elk tabblad volgt een recht: de layout toont enkel wat je mag openen, de
      pagina controleert het zelf nog eens. Eén zichtbaar tabblad toont geen
      tabbalk.
    - Een pagina onder zo'n kop heeft geen eigen `<h1>`: de module heeft de
      titel, een sectie heet een `<h2>`. Herhaalt een kop enkel de naam van het
      tabblad, laat hem dan weg.
    - `fallback` voor een detailroute (`[id]`), een pad als
      `"sjablonen/beheer"` wanneer twee tabbladen hetzelfde eerste segment
      delen, `preserveParams={["jaar"]}` wanneer een filter mee moet naar elk
      tabblad, en `variant="sub"` voor een tweede rij binnen een tabblad (IT ›
      Mails & schermen). Een route-groep geeft twee mappen één kop zonder hun
      adres te veranderen (`theokot/(broodjes)`, `(leden)` voor Leden en
      Alumni, `(posten)`). `isolated` op een tabblad wanneer dezelfde parameter
      daar iets anders betekent (`jaar` bij Alumni is een lichting).
    - **Een tabblad staat niet nog eens als item in de zijbalk.** Moet het
      vindbaar blijven met Ctrl/Cmd+K of als pin, zet het dan als `hidden` in
      `lib/admin-nav.ts` (zoals de tabbladen van IT).
    - Eén uitzondering op "elk tabblad een route": een formulier dat in één
      keer opslaat, zoals een evenement (`kalender/EventForm.tsx`). Daar zijn
      de tabbladen knoppen in het formulier, en een verplicht veld op een
      verborgen tabblad opent dat tabblad.
    - Een oude `?tab=`-link stuurt door naar het nieuwe tabblad.
    - De kop zet bewust niet `.ticket-admin` op de pagina: die maakt de kleur
      van elke link `inherit`, en dan staat de tekst van een donkere knop-link
      donker op donker.
    Zie `docs/design-decisions.md`, "Beheermodules in tabbladen".
  - Alle beheeromgevingen gebruiken `AdminNav` uit `@vtk/ui`: op desktop een
    compacte, gegroepeerde zijbalk en op smalle schermen één uitklapknop die het
    huidige onderdeel benoemt. Bouw voor Logistiek of een volgende module geen
    bijna-kopie en zet de beheermogelijkheden niet in losse kaarten of in één
    paginabrede linkstrip; beide varianten laten de navigatie meer aandacht
    opeisen dan het werk zelf.
  - Een operationeel dashboard groepeert statussen per workflow in compacte,
    gelabelde rijen. Gebruik geen extra summary hero en herhaal niet onder elk
    getal een zin wanneer de statusnaam de betekenis al duidelijk maakt.
  - Lange beheerformulieren krijgen de volledige inhoudsbreedte en er staat
    hoogstens één primaire bewerktaak tegelijk open. Open bij een lege dataset
    niet automatisch een lang formulier naast een leeg tweede paneel; toon een
    gerichte empty state met een duidelijke startactie.
  - **De zijbalk kan ingeklapt worden, maar staat standaard uit.** De knop naast
    ADMIN (enkel vanaf 860px) maakt er een rail van 60px van met enkel de
    iconen; een groep opent haar tabs in een kaart ernaast, de naam staat in een
    tooltip. De rail begint op de hoogte van de paginatitel, de `h1`
    (`headingTop` in `packages/ui/src/AdminNav.tsx`): haar bovenkant staat
    gelijk met het woord "Dashboard". Zonder `h1` begint ze bovenaan. Het
    eerste omkaderde element onder de titel is geprobeerd en teruggedraaid: dan
    leek de rail weggezakt en stond ze op elke pagina op een andere hoogte. De
    inhoud schuift tot 20px ervan. Onthouden in een cookie
    (`lib/adminNavCookie.ts`), zodat de server de juiste stand meteen rendert.
    Maak inklappen nooit de standaard: wie de admin zelden gebruikt, vindt een
    tab sneller aan zijn naam dan aan een icoon. Zie `docs/design-decisions.md`.
    Het beheer van de uitleendienst gebruikt dezelfde rail (eigen cookie in
    `apps/logistiek/lib/admin-nav-cookie.ts`); bouw daar geen eigen inklapknop
    of zwevende "Tabs"-knop meer naast. De sneltoets `[` of Ctrl/Cmd+B zit in
    `AdminNav` zelf.
  - **Er is een compacte stand, en ook die staat standaard uit.** De knop naast
    de inklapknop zet `data-density="compact"` op `.vtk-admin-surface`
    (`AdminSurface.tsx`, cookie `vtk-admin-density`), enkel vanaf 860px met een
    muis of trackpad. Ze haalt lucht weg en laat de letters staan; zoom de admin
    niet kleiner. Een vaste maat die je aan `vtk-admin.css` of `admin-nav.css`
    toevoegt, schrijf je als `var(--admin-..., <gewone maat>)` en krijgt een
    compacte waarde in het blok "Compacte stand"; zonder fallback valt ze op 0
    waar `.vtk-admin-main` zonder omslag staat. Geef een kaart `p-4`, `p-5` of
    `p-6` en gebruik `Button`, `IconButton` en `Input`, dan krimpt een nieuw
    scherm vanzelf mee. Zie `docs/design-decisions.md`.
  - **Tabs zoeken gaat met Ctrl/Cmd+K, in elke stand van de zijbalk.** Het veld
    bovenaan de zijbalk (in de rail een icoon, smal een knop naast het menu)
    opent een `<dialog>` in `packages/ui/src/AdminNavSearch.tsx`; de rangschikking
    staat apart in `admin-nav-match.ts`. Bouw er geen filter in de zijbalk zelf
    van: ingeklapt of dicht op een telefoon is er dan niets om in te typen, en de
    sneltoets moet ook dan werken. Optioneel via de prop `search`, zoals `pins` en
    `collapse`; de uitleendienst en de Fakbar geven die (nog) niet mee.
  - **Het mediabeheer (`/admin/media`) stuurt niemand naar Immich.** Tabbladen
    zoals bij Tickets, en Foto's in twee panelen (albumlijst links in de layout
    van de route-groep `(fotos)`, het album rechts). Verbergen en verwijderen
    gebeuren daar, met een prullenmand van 30 dagen; zet in die schermen geen
    "Open Immich"-link of het woord Immich. Het beheer leest Immich rechtstreeks
    (`listAdminAlbums`), niet de momentopname van de site. Zie
    `docs/immich-gallery.md` en `docs/design-decisions.md`.
  - Below 860px the left column collapses into one button naming the tab you are
    on, which opens the full grouped list as a panel underneath
    (`AdminNav` + `vtk-admin.css`). Do not reintroduce the horizontal scroller
    that was there: fifteen tabs in a scroll strip hide most of the navigation.
  - **A preview of a public screen inside the admin gets `.vtk-admin-preview`.**
    `vtk-admin.css` paints every `<p>` under `.vtk-admin-main` in `--muted` with
    `!important`, because each admin screen brings its own Tailwind colour. That
    beats any class a public component carries: the white title on the Career
    photo (`/admin/it/flows`) turned grey and became unreadable, which is why
    that block looked different in the admin than in its own design. The rule
    therefore skips `:not(.vtk-admin-preview *)`. Do not "fix" such a case with a
    second `!important`: that overrides the component too, only in another
    colour.
  - **A wide table inside a horizontal scroller must have a positioned wrapper.**
    `sr-only` is `position: absolute`; without a positioned ancestor it anchors
    on the page instead of on the table, lands at the x of its column, and a
    phone zooms the whole page out to show that one invisible pixel. This is why
    `.vtk-admin-main .overflow-x-auto` and `.ticket-admin-table-wrap` carry
    `position: relative`. It cost an afternoon on /admin/tickets and the
    bonnetjes tab.
  - **De inhoudskolom van de admin is 900 px en wordt nooit breder** (`--max`
    1240, min 2x36 padding, min 220 zijbalk, min 48 gap). Een beheertabel die
    daar niet in past, verstopt haar rij-acties achter een scrollbalk. Op
    /admin/rekeningen stonden terugbetaald, doorgestuurd en ingeboekt elk in een
    eigen kolom met een pil erin, samen 460 px, terwijl de statuskolom ernaast
    uit precies die drie datums wordt afgeleid (`expenseStatus()`): vier
    kolommen voor drie bits. Ze zijn nu één `.vtk-expense-track` van drie
    segmenten met het statuswoord erachter. Zoek bij een te brede tabel dus
    eerst naar kolommen die hetzelfde zeggen, voor je kolommen versmalt.
  - **Een lijst van blokken die samen meer dan één schermhoogte inneemt, klapt
    dicht.** Gebruik `AdminDisclosure` (`apps/web/components/admin/AdminDisclosure.tsx`):
    de kop met naam, status en een korte samenvatting blijft zichtbaar, de velden
    komen pas na een klik. Open is zo'n lijst een muur van formulieren waarin je
    het blok dat je zocht niet meer terugvindt.
    - Standaard dicht. Wat je net aanmaakt of wat nog leeg is, staat open: dat
      wil je net invullen.
    - Acties die ook dichtgeklapt nodig zijn (aan/uit, verplaatsen,
      verwijderen), gaan in `actions`, naast de uitklapknop en niet erin.
    - `variant="row"` voor een item binnen een kaart (geen kaart in een kaart).
    - Een korte lijst die in één scherm past, klapt niet dicht: elk blok een
      klik verder wegzetten, helpt daar niemand.
  - **Een rij in een beheertabel opent zijn detail met een klik op de rij zelf**,
    niet enkel via een `i`-knop ernaast. Leidt de rij naar een andere pagina,
    gebruik dan `LinkedRow` (`apps/web/components/ui/LinkedRow.tsx`) en geen
    `::after` over de rijlink: Safari ankerde dat vlak niet op de `<tr>`, zodat
    de laatste rij over alle andere lag en de eerste niet meer aan te klikken
    was. Zet `data-row-action` op een cel of bediening die de klik zelf houdt.
    De cel met de rij-acties stopt de propagatie, en de titelknop in de rij blijft bestaan omdat een toetsenbord
    en een screenreader een echt focusbaar element nodig hebben. Verwijderen
    hoort dan in de detailmodal en niet meer in de rij: het is de enige
    onomkeerbare actie en het scheelt een icoon per rij.
  - Below `sm` the admin CSS puts every field of a `flex flex-wrap items-end`
    filter row on its own full-width line: the fixed widths (`w-44`, `w-56`) and
    the `ml-auto` button are meant for a wide column. Rows of unlabelled inputs
    (the Theokot offering editor) need a per-field label on narrow screens; the
    column headings above the table are hidden there.

## Donkere modus (uitleendienst)

`apps/logistiek` heeft een lichte en een donkere modus; `apps/web` niet.

- **Het palet staat één keer, in `apps/logistiek/app/design/theme.css`**: twee
  blokken met dezelfde tokennamen (`:root` en `:root[data-theme='dark']`), plus
  een kleurloos printpalet. Zet daar een hex bij en hertune daar; zet er nooit
  een kleur buiten. Een losse hex of een Tailwind-palletklasse (`bg-white`,
  `text-red-700`, `bg-amber-50`) flipt niet mee en levert in de andere modus een
  onleesbaar of onzichtbaar vlak op. Gebruik `bg-vtk-surface`, `bg-vtk-field`,
  `text-vtk-danger`, `bg-vtk-warn-soft`, `border-vtk-danger-line` enzovoort; de
  volledige lijst staat in het `@theme inline`-blok van `app/globals.css`.
- **Drie tokens keren bewust niet om.** `--chrome` (kop, paginakop, voetnoot)
  blijft de donkerste laag, `--scrim` (waas over een foto, achtergrond van een
  modal) blijft donker en `--on-chrome` blijft licht: daar ligt in beide modi
  hetzelfde soort vlak onder. Tekst op geel gebruikt `text-vtk-on-yellow`, niet
  `text-vtk-ink`.
- **`--emphasis` (in Tailwind nog `vtk-navy`) is in het donker licht.** Dat token
  draagt de volle knop, nadrukkelijke tekst én met een alfa elke haarlijn, dus
  `border-vtk-navy/15` blijft in beide modi een haarlijn en `bg-vtk-navy` blijft
  een knop die opvalt. Tekst erop is `text-vtk-on-emphasis`.
- `packages/ui` wordt door drie apps gebruikt, waarvan er twee donker kunnen
  staan (logistiek en fakbar). Voeg daar geen `bg-white` of losse hex toe: hangt
  een kleur aan een token, geef die dan in álle drie de `@theme`-blokken een
  waarde, ook in `apps/fakbar`.
- Het waarom van de variant, van de tweede chauffeursreeks en van de knop staat
  in `docs/design-decisions.md`.

## Implementation Constraints

- **On a laptop up to 14 inch the whole site renders at 90%** (`zoom: 0.9` on
  `:root` between 1024 and 1600 CSS px with a fine pointer, in `vtk-base.css`),
  because it looked right after one Ctrl - and too large at 100%. `zoom` does not
  scale `vw`/`vh`, so **anything that must reach the screen edge or the full
  height uses the variables, never the bare unit**: `calc(50 * var(--vtk-vw, 1vw))`
  for a full-bleed band, `calc(100 * var(--vtk-dvh, 1dvh))` for a screen-high
  block. A bare `50vw` leaves a strip on each side under the zoom. Fluid padding
  (`clamp(20px, 3vw, 36px)`) may keep the bare unit.
  - JavaScript that mixes `getBoundingClientRect`/`clientX`/`innerHeight` (visual
    pixels) with `offsetWidth`/`offsetHeight`/a width from `ResizeObserver`
    (layout pixels) is off by 10% under the zoom. Compute a ratio of the visible
    size, or divide by `rect.height / element.offsetHeight`, as `DailyChart`,
    `AdminNav` and `CookieConsent` do.

- Keep Tailwind v4 source scanning explicit and do not switch to auto-detection.
- Keep `next dev --webpack` for both apps; do not re-enable Turbopack in dev.
- Keep `turbopack.root` and `outputFileTracingRoot` pinned in both Next configs.
- Do not re-export Prisma client types from `@vtk/db`.
- A `quality` on `next/image` only works when that value is listed in
  `images.qualities` in `apps/web/next.config.ts` (now `[75, 90]`). Next 16
  allows only 75 by default: a `quality={90}` was silently served at 75 and a
  URL with `q=90` returned a 400, so the large photos on event and content pages
  looked soft. Add a value there before using it in a component.
- Read relevant local Next.js 16 docs under `node_modules/next/dist/docs/`
  before changing app layout, fonts, CSS, or routing conventions.
