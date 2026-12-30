# De app-API (`/api/app/v1`)

De JSON-API waar de **VTK-app** (Expo, iOS + Android, de repo [vtk-app](https://github.com/VTKLeuven/vtk-app)) op draait.
Dit document beschrijft het contract en de regels errond. Voor een inventaris van
alles wat er voor de app aan deze site toegevoegd is (endpoints, migraties,
rechten, wat er nog moet gebeuren), zie [`app-toevoegingen.md`](./app-toevoegingen.md).
Het plan van de app zelf staat in `vtk-app/docs/plan.md`.

De scanner aan de deur zit sinds november 2026 in de app (`vtk-app/docs/scanner.md`),
maar praat voor het scannen zelf met `/api/tickets/...`, de routes van de
webscanner, en niet met deze boom. Enkel de lijst van events en het inwisselen van
een uitnodiging staan hier.

## Waarom een eigen boom

De bestaande API-routes zijn per stuk gegroeid voor één beller: `/api/shift` voor
de urenloop-app, `/api/tickets/events/[eventId]/scan/*` voor de scanner,
`/api/calendar/*` voor de agenda-feeds. Die mogen blijven zoals ze zijn.

`/api/app/v1` is iets anders: **een contract met een versie in het pad**, omdat de
beller een geïnstalleerde app is. Een gebruiker die zijn app een half jaar niet
bijwerkte, praat nog steeds met deze server. Breekt er iets aan een bestaande
vorm, dan komt er `/api/app/v2` naast en blijft v1 staan zolang er toestellen op
zitten.

## De vier regels

1. **Nooit een Prisma-vorm doorgeven.** Elke route bouwt een expliciete vorm uit
   `lib/app-api/contract.ts`. Dat is niet alleen de regel uit `AGENTS.md` dat
   `@vtk/db` zijn client-types niet exporteert; het is vooral dat een
   geïnstalleerde app maanden ouder kan zijn dan het schema.
2. **De teksten zijn al gekozen.** De app stuurt `?locale=nl|en` en krijgt
   `title`, niet `titleNl` + `titleEn`. Zonder die regel zou de app `pick()` uit
   `@vtk/i18n` moeten nabouwen en zou elke nieuwe vertaalde kolom een app-release
   vragen.
3. **Beeld-URL's zijn absoluut.** `publicUrl()` geeft een pad; een
   `<Image source={{ uri }}>` in React Native vult daar geen host bij aan.
   `absoluteMediaUrl()` in `lib/app-api/media.ts` doet dat, met de host **uit de
   aanvraag** en niet uit `VTK_MAIN_URL`: lokaal testen gaat via een
   cloudflared-tunnel en dan wijst die variabele naar een localhost waar de
   telefoon niet bij kan.
4. **Logica komt uit `lib/`, niet uit de route.** Waar de site een server-action
   heeft die hetzelfde doet, verhuist de kern naar een gewone functie in `lib/`
   die allebei roepen. De app mag nooit soepeler zijn dan de website; bij Theokot
   (bans, bestelvensters, voorraad) is dat het hele punt.

## Bestanden

| Bestand | Wat |
|---|---|
| `apps/web/lib/app-api/contract.ts` | Types en zod-schema's. **Geen server-imports**, want dit bestand wordt gekopieerd naar `vtk-app/src/api/contract.ts`. |
| `apps/web/lib/app-api/respond.ts` | `appJson`, `appError`, `appErrorResponse`, `readAppJson`. Eén plek voor de foutvorm en de CORS-headers. |
| `apps/web/lib/app-api/media.ts` | `requestOrigin`, `absoluteMediaUrl`, `absoluteUrl`. |
| `apps/web/lib/app-api/version.ts` | `minimumAppVersion()` en `compareVersions()`. |
| `apps/web/test/appApiContract.test.ts` | Bewaakt de vorm, en vergelijkt het contract met de kopie in de app-repo wanneer die naast deze staat. |

## Sessie en toegang

Dezelfde weg als de scanner: **het gedeelde better-auth sessiecookie**. De app
logt in met de gewone weblogin in een WebView; het cookie belandt in de
cookie-opslag van het besturingssysteem en `fetch` in React Native gebruikt
diezelfde opslag. Er wordt geen token bewaard, en KU Leuven-SSO werkt daardoor
vanzelf.

Routes gebruiken `requireSession()` of `getCurrentSession()` uit `lib/session.ts`
en laten fouten door `appErrorResponse` afhandelen. Foutcodes die de app kent:
`UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404),
`INVALID_REQUEST` (400 of 413) en `SERVER_ERROR` (500). De app beslist op de
code, niet op de tekst.

**De onboarding-gate is de app zijn eigen werk.** `proxy.ts` stuurt een lid zonder
afgewerkt profiel naar `/onboarding` en een lid dat zijn studie nog niet bevestigde
naar `/studie-bevestigen`, maar die gate staat op pagina's en niet op `/api`. De
app-API vertelt daarom in `bootstrap` of dat speelt (`needsOnboarding`,
`needsStudyConfirmation`), en de app toont dan het bijbehorende webscherm. Zonder
dat zit een nieuw lid in een app die overal leeg blijft zonder te zeggen waarom.

## Endpoints

### `GET /api/app/v1/bootstrap`

Wat de app bij elke start ophaalt, in één ronde: `viewer` (of `null`), de
headertabs uit het CMS, de aankondiging van dit moment, `minimumAppVersion`,
`webBaseUrl` en `abilities`. Werkt zonder sessie; de app is publiek bruikbaar.

`abilities` (`lib/app-api/abilities.ts`) zegt welke knoppen deze gebruiker mag
zien: scannen, bonnetjes aanvaarden, de afhaalbalie. Dat is **netheid en geen
beveiliging** (elke route controleert het daarna nog eens zelf); zonder dit zou de
app knoppen tonen die bij de helft "geen toegang" antwoorden, en dat is erger dan
een knop die er niet is.

`scanTickets` volgt precies `/scan/events`: is die lijst leeg, dan is het `false`
(`hasScannableTicketEvent` in `lib/ticketing/authorization.ts`, met hetzelfde
filter als de lijst). Een gewone student ziet de scanner aan de deur dus niet,
tot hij een uitnodiging inwisselt; de app haalt de bootstrap daarna opnieuw op.

### `GET /api/app/v1/vandaag`

Het beginscherm van de app. Bewust een eigen route naast `/home`: die laatste is
de voorpagina van de site in gegevensvorm (aftermovies, career, partners) en blijft staan zolang er toestellen op de oudere versie van de app
zitten. `/vandaag` beantwoordt de twee vragen waarmee iemand zijn telefoon
bovenhaalt: **wat is er open** en **wat wacht er op mij**.

- `services`: Theokot, cursusdienst en 't ElixIr, elk herleid tot `openNow` plus
  één regel `detail` ("tot 14:00", "opent 22:00", "do 12:00"). Het rekenwerk zit
  in `lib/app-api/serviceStatus.ts`, **op de Brusselse klok** en niet op die van
  de server: `isOpenAt` in `hoursUtils` gebruikt `Date#getHours()` en is dus stil
  fout zodra de container niet op Europe/Brussels staat.
- Een dag kan een bereik zijn (`12:00 - 14:00`), twee bereiken (de cursusdienst
  's middags en 's avonds) of één tijdstip (`22:00`, 't ElixIr: een fakbar opent
  om tien uur en sluit wanneer ze sluit). De dag gaat langs `parseHoursWindows`
  uit `lib/openingHoursWeek.ts`, dezelfde lezer als de band op de homepage.
  **Niet `parseHoursRange`**: die kent enkel het eerste venster, en daardoor
  stond eerst de bar de hele week en daarna de cursusdienst elke avond als
  gesloten op het beginscherm.
- `today` bij elke dienst: de vensters van vandaag in minuten sinds middernacht
  in Brussel, voor de tijdlijn met de nu-lijn in de app.
- `tasks`: wat er op deze gebruiker wacht, gesorteerd op dringendheid door de
  server. De app tekent enkel; zou ze zelf beslissen wat dringend is, dan stond
  die regel op twee plaatsen.
  Een peiling van je RiVers waarop je nog niet antwoordde, is ook een taak
  (`kind: "poll"`), maar enkel met `?peilingen=1`: een oudere app kent het scherm
  `/peilingen` niet en zou een kaart krijgen die nergens heen leidt.
  Wie als scanner toegevoegd is (een `SCANNER`-toekenning op zijn naam) op een
  event dat binnen 24 uur begint of al loopt, krijgt `kind: "scan"` met het pad
  `/scan/<id>`. Bewust niet voor de standaardregel: dan kreeg elk praesidiumlid
  elke avond een kaart voor een deur waar hij niet staat. Dat pad bestaat ook in
  een oudere app, en een onbekende `kind` krijgt daar het standaardicoon.
- `vouchers`: het openstaande bonnetjessaldo, of `null` zonder login.
- `upcomingEvents`: ook een reeks die al loopt (een loopweek die maandag begon),
  op de plaats van haar eerstvolgende moment.

### `POST /api/app/v1/push/register` en `/push/unregister`

Melden een Expo-pushtoken aan of af op de ingelogde gebruiker. De sleutel is het
**token** en niet de gebruiker: één lid heeft soms twee toestellen, en na een
herinstallatie geeft Expo een nieuw token voor hetzelfde toestel.

Er wordt vandaag **nog niets verstuurd.** De tabel `AppPushDevice` en deze twee
routes bestaan nu al omdat een pushtoken native code vraagt (`expo-notifications`)
en die niet via een OTA-update bijgezet kan worden. Kwam dit pas later, dan had
iedereen op dat moment een nieuwe build nodig. Opruimen gebeurt straks bij het
verzenden, wanneer Expo een token als `DeviceNotRegistered` afkeurt.

### `GET /api/app/v1/home`, `/kalender`, `/kalender/[id]`

De homepage-inhoud, de agenda en één evenement. Alle drie bovenop de helpers die
de site zelf gebruikt (`readOpeningHoursSetting`, `getCursusdienstHours`,
`readBarStatus`, `loadCalendarEvent`), zodat de openingsuren
en de doelgroepfilter niet twee keer berekend worden.

De kalender filtert op `end >= nu` en niet op `start`: anders verdwijnt een
festival op zijn tweede dag.

**Een evenement met losse momenten** (een loopweek, drie filmavonden) draagt ze
in `moments`. `start` en `end` blijven de envelop, zodat een oudere app niets
breekt; de locatie, de affiche en de omschrijving zijn al die van het
eerstvolgende moment (`eventAsOfNow`). De app zet de rij op dat eerstvolgende
moment en het stipje in het maandrooster op elke dag met een moment. Zonder categorie geldt de doelgroepfilter; met een
categorie niet, want wie om de eerstejaarskalender vraagt, wil ze zien.

### `POST`/`DELETE /api/app/v1/kalender/[id]/interesse`

De ster op een evenement: "ik ga hier waarschijnlijk naartoe". **Geen
inschrijving**: er hangt geen plaats aan, geen betaling en geen deelnemerslijst.
Wat ze wel doet is jouw eigen lijst maken (`?interesse=1` op de kalender) en de
herinnering van de dag ervoor eraan hangen.

Twee keer aanzetten is geen fout: een tik op een ster die al aan stond hoort niets
te doen en zeker niet te falen op een trage verbinding waar de eerste tik al
aankwam. Uitzetten controleert bewust niet of het evenement nog zichtbaar is; je
moet je eigen ster altijd weg kunnen halen.

`?interesse=1` negeert de doelgroepfilter, ook met opzet: wat jij ooit aanduidde
hoort in jouw lijst te blijven staan, ook wanneer je studiejaar intussen
verschoven is.

#### De teller en de aanwezigheidslijst

`interestedCount` staat sinds augustus 2026 op **elke** kalenderrij en niet enkel
op de detailpagina, want de site toont hem ook in het raster en op de homepage.
Drie regels erbij, alle drie aan de serverkant zodat app en website nooit een
ander antwoord geven op dezelfde vraag:

- Hij telt **leden én gasten** (`CalendarEventGuestInterest`, de weg waarlangs een
  alumnus zonder account kan aanduiden dat hij komt).
- Hij verschijnt pas vanaf `INTEREST_PUBLIC_THRESHOLD` uit
  `lib/calendar/interest.ts`; daaronder is de waarde `null`. Bewust `null` en
  geen `0`: een app-versie die het veld nog niet kent, valt daarmee vanzelf in de
  "toon niets"-tak, terwijl `0` een echt nulaantal zou suggereren.
- `attendees` op de detailrespons is de publieke aanwezigheidslijst, en staat
  **enkel** bij een alumni-evenement (`isAlumniEvent`). Er staat alleen in wie op
  de site zelf aanvinkte zichtbaar te willen zijn; wie dat niet deed, telt mee in
  het getal en verschijnt nergens.

`filteredByAudience` zegt of er effectief iets weggefilterd **wordt**, niet of we
het geprobeerd hebben. Sinds doelgroepevents standaard voor iedereen zichtbaar
zijn, is dat filter meestal leeg; zou de vlag toch true blijven, dan zet de app
een regel onder de lijst dat er activiteiten ontbreken terwijl er niets ontbreekt.

### `GET`/`PATCH /api/app/v1/mijn/meldingen`

Welke soorten bericht je wil, en welke kalendercategorieën je volgt. Die twee
staan in één endpoint omdat ze in één scherm horen: "waarvoor gaat mijn telefoon
af". Apart zetten zou betekenen dat je twee schermen moet bezoeken om te snappen
waarom je iets kreeg.

`PATCH` doet **één schakelaar per aanroep** en niet de hele set. Een scherm dat
telkens alles terugstuurt, overschrijft wat er intussen op een ander toestel
veranderde.

Enkel afwijkingen staan in `AppNotificationPreference`; geen rij betekent de
standaard uit `APP_NOTIFICATION_TOPICS` in het contract. Zo heeft een nieuw soort
bericht vanzelf de juiste standaard voor iedereen die al bestond.

### `GET /api/app/v1/mijn/bonnetjes` en `POST /api/app/v1/bonnetjes/{pas,inwisselen}`

Bonnetjes verdien je met shiften en geef je uit aan een toog.

**Het saldo is geen kolom.** Het is `Shift.reward` min `ShiftParticipant.rewardPaid`
over alle voorbije shiften. Er bestond al een beheerscherm dat bonnetjes in geld
uitbetaalt en een afhaalbalie die er twee afboekt voor een broodje; die schrijven
allemaal in diezelfde kolom. Een tweede saldo ernaast zou betekenen dat de twee
uit elkaar kunnen lopen, en dan is geen van beide nog te vertrouwen.
`lib/app-api/vouchers.ts` voegt enkel de derde weg toe om ze uit te geven.

- `/mijn/bonnetjes` geeft saldo, historiek en **de pas**: de QR die je aan een
  balie toont. Die zit in dezelfde aanvraag als het saldo omdat ze samen op één
  scherm staan; twee rondjes voel je aan een toog wel degelijk.
- `/bonnetjes/pas` is de leeskant voor wie aanvaardt: wie is dit, hoeveel staat er
  open, en (met `theokot.pickup`) de broodjesbestelling van vandaag.
- `/bonnetjes/inwisselen` boekt af. Allebei achter het recht `shift.rewardRedeem`.

**De pas gaat mee bij het afboeken, niet het `userId` uit de vorige stap.** Zonder
dat zou wie dit recht heeft bij eender wie kunnen afboeken zonder dat die persoon
erbij staat. De pas leeft twee minuten, dus hij dwingt af dat het echt om deze
scan gaat. En je kan **niet bij jezelf** afboeken: wie mag aanvaarden heeft zelf
ook bonnetjes, en zijn eigen pas scannen is de kortste weg naar een gratis pint
zonder dat er iemand meekijkt.

Opzoeken en afboeken zijn bewust twee stappen. Wie achter een toog scant, hoort
de naam en het saldo te zien voor er iets afgaat.

### `GET /api/app/v1/scan/events` en `POST /api/app/v1/scan/uitnodiging`

De evenementen waarvoor je tickets mag scannen, en het inwisselen van een
uitnodigings-QR.

De lijst komt uit `listScannableTicketEvents()`, dezelfde als het keuzescherm van
de webscanner: van twaalf uur na afloop tot een maand vooruit, met de
standaardregel plus je grants. Een lege lijst is een geldig antwoord en geen
fout.

De uitnodiging is hetzelfde token en dezelfde schrijfweg (`grantScannerRole`) als
`/scan/uitnodiging` op de site, waar diezelfde QR op uitkomt met de gewone camera
van een telefoon. Eén soort code die overal werkt is makkelijker uit te leggen aan
wie hem aan de deur moet tonen, en er is maar één plek waar een grant ontstaat.
De app mag ook de volledige URL doorsturen; dat is wat een camera leest.

**Scannen zelf loopt niet langs `/app/v1`.** De scanner in de app gebruikt de
routes van de webscanner (`scanner/bootstrap`, `scan`, `scan/batch`, `scan/card`,
`scan/reverse` en het scannerspaneel), want die dragen de hele beoordeling
(geldig, al gescand, verkeerd evenement, terugbetaald) plus het scanlogboek. Zie
`vtk-app/docs/scanner.md`.

### `POST /api/app/v1/fakbar/checkin`

Inchecken aan de bar met je telefoon in plaats van met je studentenkaart. Naast de
kaartlezer hangt een QR met een ondertekende code (te vinden in
/admin/fakscanner); de check-in zelf is dezelfde `registerCheckin` als de Pi
gebruikt.

**De eerlijke beperking**: die code hangt daar maanden en verloopt dus niet. Wie
er een foto van neemt, heeft hem voorgoed. De tegenmaatregel zit niet in het token
maar in de check-in: ze telt enkel wanneer 't ElixIr op dat moment ook **open
gemeten** wordt (`readBarStatus`, niet stale), en nog steeds maar één keer per
bardag. Zie `docs/design-decisions.md`.

Loopt er een periode voor een groot evenement (`FakPeriod`, beheerd in
/admin/fakscanner/periodes), dan gelden haar regels ook hier: één check-in per
tijdvak, enkel binnen het dagelijkse venster. Buiten dat venster komt er
`OUTSIDE_WINDOW` (409) met een leesbare `message` terug in plaats van
`counted: false`, zodat ook een oudere app zegt waarom de scan niet telde.
`period` (naam of null) en `freeBeers` vertellen de app dat `total` dan de stand
van die periode is, en of er pinten bij horen.

### `GET /api/app/v1/theokot`, `POST`/`PATCH`/`DELETE /theokot/order`, `POST /theokot/vrijgeven` en `/theokot/overnemen`

Broodjes bij het Theokot. **De logica staat in `lib/theokot-orders.ts` en wordt
gedeeld met de server-actions van de website**; deze routes vertalen alleen een
`TheokotOrderError` naar een code die de app kent. Zie de vierde regel hierboven:
de app mag hier niet soepeler zijn dan de site, en bans, bestelvensters en
voorraad zijn precies waar dat zou mislopen.

Annuleren is `DELETE` met het order-id in de **body** en niet in het pad: een id
in een URL komt in server- en proxylogs terecht. "Bestaat niet" en "niet van jou"
geven hetzelfde antwoord.

Sinds november 2026 kan de app ook wat /theokot kan:

- **Aanpassen** (`PATCH /theokot/order`, `updateOrder`) zolang het bestelvenster
  open is, met de eigen reservatie als vrije voorraad (`canEdit`).
- **Laat annuleren** (`POST /theokot/vrijgeven`, `releaseOrder`): na de deadline
  geeft annuleren de broodjes vrij voor overname. Niet voor de doos van een
  grocomeet (`canRelease`). Wat bij het einde van de afhaal niet overgenomen is,
  telt als no-show.
- **Overnemen** (`POST /theokot/overnemen`, `takeOverSandwich`): per broodje,
  in hetzelfde venster (`canTakeOver`, `released` per item).

Een bestelling die helemaal vrijgegeven is, stuurt de server nog steeds niet mee:
een oudere app zou er anders een lege afhaalkaart van maken.

### `GET /api/app/v1/tickets` en `/tickets/[slug]`

De ticketverkoop, uit dezelfde `listPublishedTicketEvents` /
`getPublishedTicketEventBySlug` als de webshop. De lijst draagt geen tickettypes;
die zijn pas op het detailscherm nodig. `imageUrl` is de banner zoals op /tickets
(`lib/ticketing/poster.ts`): een eigen foto, de themabanner of de affiche van
het gekoppelde evenement.

Een type draagt `prices`: de regels van de webshop voor deze koper
(`lib/app-api/ticketPrices.ts`), dus voor een lid de ledenprijs naast de gewone
en voor een erelid de ereledenprijs. De app stuurt bij het afrekenen
`memberPrice` of `honoraryPrice` mee; `priceCents` en `available` op het type
zelf blijven de gewone prijs, voor een oudere app.

**Afrekenen heeft geen eigen app-route.** De app post rechtstreeks naar het
bestaande `POST /api/tickets/checkout` en opent de `checkoutUrl` die daaruit komt
(Mollie, of de bestelpagina bij een gratis ticket) in een browser. Een wrapper
zou hier niets doen dan doorgeven, en de bestaande route zet bovendien het
order-toegangscookie dat de app daarna nodig heeft om
`/api/tickets/orders/[orderId]/status` te mogen lezen. Dat cookie deelt `fetch`
in React Native met de browser, dus dat werkt vanzelf.

### `GET /api/app/v1/mijn/tickets` en `/mijn/profiel`

Onder `/mijn/` en niet onder `/tickets/mijn`, zodat het nooit botst met een event
met de slug "mijn".

Een ticket draagt zijn `credential`: de **inhoud** van de QR-code, niet een
afbeelding. De app tekent de code zelf. Dat scheelt een rondje, en belangrijker:
een getekende QR werkt ook wanneer er net aan de ingang geen netwerk is.

**`pdfUrl` en de wallet-links zijn ondertekend** (`?t=`, `signedTicketPath` in
`lib/ticketing/ticketAccess.ts`). De app opent ze met `WebBrowser.openBrowserAsync`,
en die in-app browser draagt het login-token van de app niet mee: zonder het
token zag de downloadroute niemand en gaf "Download" een 404 (november 2026).
Het token geldt veertien dagen, enkel voor dat ticket en zijn
`credentialVersion`, dus een vernieuwde QR maakt ook de oude link ongeldig.
Wie het heeft, kan niets meer dan wie de QR heeft. Geef een nieuwe link naar
een ticketbestand dus altijd ondertekend mee, nooit als kaal pad.

### `GET /api/app/v1/categorie/[slug]` en `/paginas/[slug]`

De inhoud uit het CMS. De categorie toont dezelfde selectie als het uitklapmenu
in de header (zichtbaar én gepubliceerd), inclusief de menu-items die naar een
andere site wijzen.

Een pagina komt **altijd als Markdown**, ook wanneer ze in de database nog als
tiptap-JSON staat; `lib/app-api/pageContent.ts` zet dat om, met exact dezelfde
terugvalregels als `PageView`. Markdown is de bron van waarheid: zodra een taal
een markdown-waarde heeft, ook een lege, telt het tiptap-JSON van die taal niet
meer mee. Die lege-string-regel is de plek waar dit stil kan mislopen, en er
staat een test op.

De kop-index wordt uit diezelfde Markdown afgeleid en niet uit het JSON, zodat de
ankers per definitie bij de getoonde tekst horen.

### `GET /api/app/v1/zoeken`

Bovenop `searchSite`, met de twee dingen die daar uit de sessie komen expliciet
meegegeven: de doelgroepen van de kijker, en of hij ingelogd is. Dat tweede
bepaalt of het uitleenmateriaal meezoekt; die catalogus zit achter een login, en
materiaalnamen in een publieke resultatenlijst zetten zou die keuze langs de
achterdeur ongedaan maken.

Snippets gaan als platte tekst naar de app. De markeringstekens die Postgres rond
een treffer zet, zouden hier een eigen opmaakformaat worden, en dat is meer
machinerie dan een grijze regel onder een zoekresultaat waard is.

### `GET /api/app/v1/media` en `/media/[slug]`

Albums (uit Immich, en nergens anders), aftermovies en de magazines. Een foto
komt in twee maten: een thumbnail en een schermklare versie. Het **origineel**
zit er bewust niet bij; dat zijn bestanden van tien megabyte en meer, en op
mobiele data is dat een galerij die niet laadt.

Valt Immich weg, dan blijft de albumlijst leeg en gaan de aftermovies en
magazines gewoon door; die staan er los van.

- Een album draagt naast `coverUrl` (de thumbnail van 250 px) ook
  `coverPreviewUrl`, dezelfde cover in schermmaat. De app gebruikt die enkel
  voor de grote tegel bovenaan een lijst; over de volle breedte van een
  telefoon wordt de thumbnail wazig.
- De magazines komen **nieuwste eerst**, met hun kaft (`coverUrl`, bladzijde 1
  uit `coverKey`), het nummer apart (`issue`) en `publishedAt`. De app zet het
  eerste nummer van elk blad vooraan op de plank. `title` blijft de naam plus
  het nummer, voor een app van voor november 2026.
- `/media/[slug]` stuurt de delen van een album mee (`subAlbums`); vanaf twee
  delen toont de app ze als tabs, zoals de site.

### `GET /api/app/v1/praesidium`

Het praesidium per werkingsjaar. De jarenlijst komt uit de data zelf en niet uit
`workingYearTabs()`: die klemt op `FIRST_WORKING_YEAR`, en de historiek gaat
verder terug. Inactieve (afgestudeerde) leden horen erbij; tombstones van
verwijderde accounts (`deletedAt`) niet.

### `GET /api/app/v1/shiften`

Waar je voor ingeschreven staat en waar je nog op kan, in één aanvraag.

**In- en uitschrijven loopt hier niet langs.** Dat gaat naar het bestaande
`/api/shift/register?id=`, en dat is geen gemakzucht: die route bewaakt
overlappende shiften en de 24-uursgrens, en ze duwt een cursusdienst-shift door
naar cudi. Een tweede implementatie zou betekenen dat een uitschrijving in de app
op cudi kan blijven staan.

Een student ziet de plaats van een **vervangbaar praesidiumlid** als vrij
(`visibleParticipants`, zoals /shift), en de inschrijving neemt die plaats in.
Een praesidiumlid krijgt `replaceableOption` en kiest bij het inschrijven
(`&replaceable=1`) of achteraf (`PATCH /api/shift/register?id=`) of een student
zijn plaats mag innemen.

`canUnregister` is de uitkomst van de 24-uursgrens plus de bedenktijd, berekend
op de server zodat de app die twee regels niet nabouwt. De twee constanten staan
wel op twee plaatsen; het ergste dat een verschil oplevert is een knop die de
server weigert, en dat is een melding en geen fout in de data.

### `GET /api/app/v1/werkgroepen` en `/pocs`

De werkgroepen per werkingsjaar, en alle POC's. De jarenlijst van de werkgroepen
loopt wél via `workingYearTabs()`, anders dan bij het praesidium: werkgroepen
bestaan pas sinds `FIRST_WORKING_YEAR`, dus die klem doet daar geen kwaad.

### `GET`/`POST /api/app/v1/peilingen`

De peilingen van de RiVers voor de richting en fase van deze student, zoals de
POC-band op de homepage ze toont: dezelfde `getViewerPocPolls` en dezelfde
zinnen (`pollPanelData`). Insturen loopt langs `submitPollAnswers`
(`lib/pocPolls/submit.ts`), dezelfde functie als het formulier op de site.
Opnieuw insturen vervangt alles. **Geen tussenstand en geen telling** in het
antwoord; zie `docs/poc-peilingen.md` voor waarom de antwoorden anoniem zijn.

### `GET /api/app/v1/bib`

De tien bibliotheken van KU Leuven waar je in KURT een plaats reserveert, met
hoeveel mensen er nu binnen zijn, of ze open zijn en de link naar die bib in
KURT (`kurt3.ghum.kuleuven.be/locations/<nr>`). Zonder login. De bron is de
JSON-API achter de widget "Blokken in Leuven" van KU Leuven Bibliotheken
(`bib.kuleuven.be/apps/ub/blokkeninleuven/api/libraries/`), dezelfde die de
bezettingsbalk op bv. bib.kuleuven.be/agora tekent; ook de Quivr-app toont
die cijfers. `lib/bib/` leest ze een minuut in de cache, de uren van volgende
week (voor "morgen 08:30" op zondag) een uur. De open/dicht-regel is die van
de Alma's (`almaStatus`). Lukt het niet, dan krijgt elke bib `unavailable` en
toont de app de gewone kaart naar KURT.

### `GET /api/app/v1/bus/adressen` en `GET /api/app/v1/bus/ritten`

De bus naar en van het station bij "Naar huis" (december 2026). Zonder login.
`adressen?q=` zoekt een adres bij Geopunt (de geolocatiedienst van de Vlaamse
overheid, zonder sleutel; `lib/delijn/addresses.ts`) en geeft het met zijn
coördinaten. `ritten?van=&naar=&stappen=&datum=` geeft de bussen van een adres naar
een station of omgekeerd; een kant is `adres:<lat>,<lon>` (elke halte binnen
`stappen` minuten wandelen, standaard 10, hoogstens 20; een verre halte telt enkel met een lijn die geen dichtere heeft) of `station:<lat>,<lon>`.
Elke rit draagt in `walk` hoelang je tussen het adres en zijn halte stapt; per rit
kiest de server de halte die het best uitkomt. Tot 9 december 2026 koos je een
halte; rond een kot liggen er vaak zes, dus nu is het een adres. De bron van de
bussen is de open data van De Lijn (één sleutel in `DELIJN_API_KEY`); zonder
sleutel geeft `ritten` `unavailable` en toont de app enkel de treinen. Hoe een rit
gevonden wordt en wat hoelang in de cache zit, staat bovenaan `lib/delijn/index.ts`.
Welke bus bij welke trein hoort, beslist de app: dat is een voorkeur van de
gebruiker (de overstaptijd) en geen regel van de site.

Sinds december 2026 draagt elke rit ook de kleuren van de lijn (`color`: vlak,
nummer en rand, uit `lijnkleuren` en `kleuren` van De Lijn, een dag in de cache)
en waar zijn twee haltes liggen (`fromAt`, `toAt`), voor het speldje naar de kaart
in de app. Allebei optioneel voor een oudere server.

### `GET /api/app/v1/treinen`

De treinen van een station naar een ander, voor Naar huis en Treinen (december
2026). Zonder login. `van` en `naar` zijn id's van iRail (`BE.NMBS.008833001`),
met `datum` (`DDMMYY`), `tijd` (`HHMM`), `op=aankomst` en `aantal` (hoogstens 12)
erbij als je plant. `connection` is het antwoord van iRail, ongewijzigd; de app
leest het zoals ze iRail zelf leest. Een vraag voor nu blijft dertig seconden in
de cache, een met een uur een minuut. Antwoordt iRail niet, dan geeft de site het
laatste goede antwoord op die vraag (tot een half uur oud, `fetchedAt` zegt
hoe oud); is er geen, dan 502 en vraagt de app het iRail zelf. Zie `lib/irail.ts`.

## Pushberichten versturen

`lib/app-api/push.ts`, over Expo's push-dienst en niet rechtstreeks over APNs en
FCM. Rechtstreeks zou een Apple-certificaat en een Google-servicesleutel op onze
server betekenen, allebei met een vervaldatum en een eigen manier om stil te
breken.

- `sendPushToUsers(userIds, message)` **gooit niet.** Een pushbericht is nooit de
  kern van wat de beller aan het doen was; een bestelling mag niet mislukken
  omdat Expo even onbereikbaar is.
- Een token dat Expo als `DeviceNotRegistered` afkeurt, wordt meteen gewist. Dat
  is het enige moment waarop we horen dat de app van een toestel verdwenen is.
- `pruneStalePushDevices()` ruimt toestellen op die maanden niet meer opstartten.
De automatische berichten staan in `lib/app-api/notifications.ts`. **Wanneer een
bericht gerechtvaardigd is, is een kringkeuze**; ze staat in
`docs/design-decisions.md`, sectie "Wanneer de app een pushbericht stuurt".

Vier vertrekken uit `POST /api/app/v1/push/maintenance` (worker,
`APP_PUSH_MAINTENANCE_SECRET`):

| bericht | markering | wanneer |
|---|---|---|
| Je broodje ligt klaar | `TheokotOrder.pickupPushedAt` | de afhaal begint |
| De broodjes staan open | `TheokotSession.orderOpenPushedAt` | het bestelvenster opent |
| Nieuw in wat je volgt | `CalendarEvent.announcedPushAt` | een evenement bijkomt in een gevolgde categorie |
| Herinnering aan wat je aanduidde | `CalendarEventInterest.remindedAt` | een dag voor het evenement |

Daarnaast vertrekt **de shift-herinnering** uit `processDueShiftReminders`, binnen
dezelfde claim als de mail; twee wekkers voor één herinnering lopen vroeg of laat
uit elkaar. **Met de hand** kan het via Admin -> Pushberichten, achter het recht
`app.push`; elke verzending komt in het logboek met de tekst erbij.

Alle automatische berichten claimen eerst en versturen dan: de markering gaat om
in een voorwaardelijke `updateMany`, en enkel wie die wint verstuurt. Een mislukte
verzending zet de markering niet terug. Iemand twee keer wakker maken voor
hetzelfde broodje is erger dan het één keer missen.

Drie dingen die bij die vier horen en makkelijk vergeten worden:

- **De claim valt vóór de voorkeurscontrole.** Zou hij erna vallen, dan blijft de
  markering leeg voor wie dat soort bericht uitgezet heeft, en kondigt de volgende
  beurt hetzelfde broodje alsnog aan zodra hij het weer aanzet.
- **"Nieuw in wat je volgt" kijkt enkel naar wat de laatste 24 uur gepubliceerd
  is.** Zonder die grens zou de eerste beurt na het uitrollen de volledige
  kalendergeschiedenis aankondigen, want die evenementen dragen allemaal nog geen
  markering.
- **De doelgroepfilter geldt ook voor push.** Een eerstejaarsevent hoort niet op
  de telefoon van iemand uit de master, ook niet wanneer die de categorie volgt.
  Een pushbericht heeft geen `where` op een lezer, dus dat gebeurt expliciet.

### `GET /api/app/v1/piano` en `POST`/`DELETE /piano/reservatie`

De pianoagenda en het reserveren. De logica staat in
`lib/piano-reservations.ts`, gedeeld met de server-actions. De belangrijkste
regel daar: **de starttijd wordt niet vertrouwd** maar moet terugkomen uit
dezelfde slotberekening die het scherm tekende, anders zou een zelfgemaakte
aanvraag om het even welk uur kunnen boeken.

De agenda vraagt een login en draagt de namen van wie een slot heeft, net als op
de site: dat is er met opzet, zodat je weet met wie je kan ruilen.

## `APP_MINIMUM_VERSION`

Optionele omgevingsvariabele, `major.minor.patch`. Staat een geïnstalleerde app
eronder, dan toont ze een bijwerkscherm in plaats van schermen die stuk kunnen
zijn. Bewust geen `Setting` met een beheerscherm: dit hoort bij een release van de
server, en een verkeerd getikte waarde in een adminveld zet iedereen buiten.
Verhoog het enkel wanneer een oudere app echt niet meer werkt, niet bij elke
release. Niet gezet of onzinnig ingevuld betekent `1.0.0`, en dus niemand buiten.

### `GET /api/app/v1/studeren`

Het volledige studeerscherm in één antwoord: je lopende sessie, je dagtotaal, je
week, je reeks, de vakken die je eerder intikte, en al je blokgroepen met hun
leden. Bewust niet opgesplitst: het is één scherm, en twee aanvragen zouden
betekenen dat de helft ervan ververst terwijl de andere helft achterloopt.

De app haalt dit ook op terwijl er niets verandert, want de zaal moet leven. Bij
een lopende sessie gebeurt dat via het levensteken hieronder; anders elke drie
kwartier zolang het scherm openstaat.

### `POST`/`PATCH`/`DELETE /api/app/v1/studeren/sessie`

Gaan zitten, pauzeren of hervatten, opstaan. Alle drie geven het volledige
overzicht terug, zodat de app na een tik niets extra hoeft op te halen.

- `POST` met `{ subject?, subjectHidden?, locked?, mode?, building?, pomodoro?, tasks? }`
  start. `mode` is `timer`, `stopwatch` of `pomodoro`; zonder gebouw (een oudere app,
  Burgieclan) is het altijd een stopwatch. Loopt er al een sessie, dan
  gebeurt er niets en krijg je die terug: twee keer op de knop hoort geen tweede
  sessie te maken.
- `PATCH` met `{ action: "pause" | "resume" | "heartbeat" | "skipBreak" }`. `skipBreak`
  slaat de pauze van een pomodoro over en doet daarbuiten niets. De app pauzeert
  niet meer wanneer je haar verlaat (sinds november 2026): de teller loopt door
  met de telefoon weg. Het levensteken is geen beleefdheid maar meting: blijft
  het langer dan drie uur weg (`STUDY_AWAY_SECONDS`), dan telt de server de
  sessie tot drie uur na het laatste en sluit ze daar.
- `DELETE` sluit af en geeft `{ finishedSeconds, subject, overview }`, met daarbij
  `build` (wat je bouwde, `null` onder de vijf minuten), `tasks`, `reward` (de muntjes,
  regel per regel) en `achievements` (wat je er net mee haalde).

Het rekenwerk staat in `lib/app-api/study.ts`, en wat de databank optelt in
`lib/app-api/studyTallies.ts` (zie `docs/performance.md`); de regels erachter (pauzemarge,
maximumduur, aan welke dag een sessie toebehoort) staan in
`docs/design-decisions.md`.

**De apps op slot** (`locked`). De app meldt bij het starten of de andere apps op
slot staan, en daarna bij elke `PATCH` van het toestel dat het slot beheert.
Verandert het, dan knipt de server de sessie in twee; met `lockLostAt` zegt de app
wanneer het slot wegviel. Vanaf `STUDY_LOCK_REQUIRED_FROM` tellen `weekSeconds`,
`todaySeconds` en `periodSeconds` van een groepslid enkel sessies met slot die na
dat moment begonnen, plus alles van ervoor. `session.closesAt` zegt wanneer de
server sluit zonder levensteken; dan gaat ook het slot eraf. De server gelooft de
app op haar woord: dit houdt eerlijke mensen eerlijk en is geen bewijs.

### `POST /api/app/v1/studeren/groepen` en `/groepen/deelnemen`

Een groep maken (`{ name }`) of erbij komen met een code (`{ code }`). Allebei
geven ze `{ groupId, overview }`. Een onbekende of verkeerd overgetikte code geeft
`NOT_FOUND`; er wordt niet gegokt welk teken je bedoelde.

Foutcodes: `NOT_FOUND`, `GROUP_FULL`, `TOO_MANY_GROUPS`, `INVALID_NAME`.

### `PATCH`/`DELETE /api/app/v1/studeren/groepen/[id]`

Hernoemen of het groepsdoel zetten (enkel wie de groep maakte, anders
`NOT_OWNER`), en vertrekken. `DELETE` zonder parameters laat jezelf vertrekken;
`?lid=<userId>` zet iemand anders eruit en kan enkel de eigenaar.

### De groep met al je vrienden, `POST /api/app/v1/studeren/groepen/vrienden`

Wie vrienden heeft (`/vrienden`), krijgt in `groups` vanzelf een groep met `kind:
"allFriends"` en id `vrienden`. Ze is voor iedereen een andere, dus zonder code, eigenaar of
doel, en `{ kind: "pause" }` geeft er `NOT_FOUND`. De rest van `/studeren/groepen/vrienden/...`
(stand, eiland, examens, leden, bericht) werkt zoals bij elke groep. `DELETE
/studeren/groepen/vrienden` stapt eruit, in beide richtingen; deze `POST` brengt je terug.
`friendsGroup` in het overzicht zegt `member`, `left` of `null` (nog geen vrienden).

Een oudere app of burgieclan zou bij die groep "Vraag pauze" tonen. Het overzicht geeft ze dus
enkel aan wie ze kent: de app met `?locale=` erbij, of elke andere aanvraag met `?vrienden=1`.

### `POST /api/app/v1/studeren/groepen/[id]/bericht`

`{ kind: "pause" }` stelt de groep een pauze voor, `{ kind: "cheer" | "nudge", userId }`
moedigt iemand aan die bezig is of port iemand die dat niet is. Geeft `{ sent }`.
De melding van een por draagt `por=1` in haar pad: daarop toont de app bij de tik eerst de kat.
De grenzen staan in `lib/app-api/studyNudges.ts`. Foutcodes: `TOO_SOON`,
`NOT_STUDYING`, `IS_STUDYING`, `QUIET_HOURS`, `NOT_FOUND`.

### `POST /api/app/v1/studeren/groepen/[id]/leden/[userId]/vriend`

Een groepsgenoot een vriendschapsverzoek sturen, zonder hem op naam te zoeken (30 december
2026). Geeft `AppFriends`, zoals `POST /vrienden/verzoeken` en met dezelfde regels en
foutcodes: vroeg die jou al, dan zijn jullie meteen vrienden (`added`). Wie niet met jou in de
groep zit, geeft `NOT_FOUND`. `friendship` op elk lid in het overzicht zegt hoe je tot hem
staat; ontbreekt dat, dan kan hij geen verzoek krijgen.

### `PATCH /api/app/v1/studeren/doel`

`{ dailyGoalMinutes?, weeklyGoalMinutes? }`; wat ontbreekt, blijft staan. Het dagdoel
bepaalt wat de reeks telt en wanneer een dag "gehaald" is; het weekdoel is er enkel om
te zien hoever je staat, en mag `null`.

### Het eiland, de winkel en de verzameling

Het rekenwerk staat in `lib/app-api/study.ts` (`settleBuilds`), `studyRewards.ts` en
`studyCity.ts`; de lijst gebouwen, avatars, thema's, de stukken van je figuur
(`STUDY_LOOK_ITEMS`) en hun prijzen staat in het contract, zodat de app en de server
hetzelfde tonen en rekenen.

- `GET /studeren/stad?periode=dag|week|maand|jaar&terug=0`: de gebouwen, de tijd en de
  tijd per vak van een periode (`AppStudyCity`). Een jaar loopt van 1 september.
- `PATCH /studeren/gebouwen/:id` met `{ swapWith }` wisselt twee gebouwen van plaats;
  `DELETE` breekt een gebouw af dat af is, gratis (26 december 2026,
  `lib/app-api/studyPlots.ts`). Een gebouw vervangen door een ander kan bewust niet. Tijd, bakstenen en cijfers blijven gelijk.
- `GET /studeren/verzameling`: welke gebouwen je afwerkte en hoever je staat met de
  prestaties. Wat gehaald is, wordt hier meteen bewaard en nooit teruggenomen.
- `GET /studeren/winkel`, en `POST` met één van:
  - `{ buy }`: een sleutel (`avatar:raket`, `look:top.labojas`) of een lijst daarvan.
    Een lijst koopt alles of niets, voor de som; wat gratis is of wat je al hebt,
    slaat ze over.
  - `{ avatar }`: `null` = je profielfoto, `figuur` = je figuur (pas wanneer er een
    bewaard is, anders `NO_LOOK`), `tekening` met `slot` = een van je tekeningen (het
    tekenblad gekocht en op die plaats een tekening, anders `NOT_OWNED` of `NO_DRAWING`).
    Een andere stijl van een avatar (`panda.bamboe`, `STUDY_AVATAR_VARIANTS`) koop je sinds
    30 december 2026 apart (`{ buy: "avatar:panda.bamboe" }`, `STUDY_AVATAR_VARIANT_PRICE`), en
    pas wanneer je de gewone hebt of ze in dezelfde lijst koopt; anders `NOT_OWNED`. Ook een
    verdiende avatar heeft stijlen te koop (31 december 2026), voor wie hem verdiend heeft.
  - `{ theme }`.
  - `{ look }`: je figuur bewaren (`AppStudyLook`). Elk stuk erin dat iets kost, moet
    van jou zijn (`NOT_OWNED`); een stuk dat niet bestaat of in het verkeerde deel
    staat, geeft `BAD_LOOK`. Een stuk met prijs `"praesidium"` (het lint, de trui en
    het shirt) is niet te koop en van wie op een post staat of stond (`praesidium` in
    de winkel); de pet achterstevoren is dezelfde pet (`STUDY_LOOK_SAME`).
  - `{ drawing, slot }`: een tekening bewaren op plaats `slot` (0 tot
    `STUDY_DRAWING_SLOTS`, drie), of met `drawing: null` die plaats leegmaken; wie de
    tekening wist die hij draagt, krijgt zijn foto terug. Een tekening is 20 bij 20 pixels als 400 tekens, elk de plaats
    van zijn kleur in `STUDY_DRAWING_PALETTE` in base 36 (`isStudyDrawing`, anders
    `BAD_DRAWING`). Bewaren kan altijd, ook zonder tekenblad, zodat je al tekent terwijl
    je spaart; dragen kan pas na `{ buy: "avatar:tekening" }` (`STUDY_DRAWING_PRICE`,
    500). De winkel geeft ze terug als `drawings` (altijd drie, `null` voor een lege) met
    `drawingSlot`, en een groepslid dat er een draagt heeft die als `drawing`.
  - `{ gift, wear }`: het hoedje van oudejaarsnacht openen (`gift` in het overzicht), en met
    `wear` meteen opzetten. Wie het niet kreeg, krijgt `NOT_OWNED`.

  `owned` bevat de gekochte stukken van je figuur, maar niet de gratis: prijs 0 heeft
  iedereen. Een bewaarde figuur met een stuk dat intussen niet meer bestaat, komt
  terug met het stuk van `STUDY_LOOK_DEFAULT` op die plaats; een extra die niet meer
  bestaat, valt weg. Je figuur staat ook in het overzicht (`look`), en bij elk groepslid
  dat er een bewaarde, ook wanneer hij zijn foto draagt: de groepsfoto in de app toont
  iedereen met een figuur.
  Foutcodes: `UNKNOWN_ITEM`, `NOT_ENOUGH_COINS`, `NOT_OWNED`, `BAD_LOOK`, `NO_LOOK`,
  `BAD_DRAWING`, `NO_DRAWING`.
- `POST /studeren/vrije-dag` met `{ date }`, van gisteren tot veertien dagen vooruit.
  Foutcodes: `DAY_NOT_ALLOWED`, `ONE_PER_WEEK`, `NOT_ENOUGH_COINS`.
- `PUT /studeren/taken` met `{ buildId, tasks }`: hoogstens drie, de hele lijst.

### `GET`/`POST /api/app/v1/studeren/examens/vragen/[id]`: "Wat vroegen ze?"

Staat standaard uit; IT zet het aan onder Admin › IT. Zolang het uit staat, antwoordt deze route
`NOT_FOUND`, blijft `recall` hieronder leeg en ontbreekt `study.recall` bij `/mijn/meldingen`.

`[id]` is die van je eigen examen (`AppStudyExam.id`). `GET` zegt hoe het ermee staat
(`state`: `early`, `open`, `waiting`, `sent`, `refused`, `closed`), wat er al bij het vak staat (`others`,
`null` als Burgieclan niet antwoordt) en wat je ervoor krijgt; `?vak=<id>` kijkt bij een ander vak,
voor een examen met een zelf ingetypte naam. `POST { questions, courseId? }` stuurt ze door
en antwoordt `sent` of `waiting`: in het tweede geval houdt vtk.be ze bij en volgen er `coming`
bakstenen als het lukt. Opnieuw sturen is altijd veilig. `DELETE` is "ik weet niets meer": de vraag
komt nergens nog terug. Codes: `NOT_FOUND`, `EARLY`, `CLOSED`, `NO_COURSE`, `NO_QUESTION`,
`TOO_LONG`, `LOCKED`.

`GET /studeren/examens` geeft in `recall` de examens van de voorbije week waarover je nog niets
instuurde, voor de regel op Home, en met `refused` wat er na het wachten niet meer bij kon. De melding (`study.recall`) opent `/examenvragen/<id>`. Beide
en het opnieuw proberen lopen mee met `/api/app/v1/push/maintenance`.

### `PUT /api/app/v1/studeren/vakken`

`{ subjects: string[] }`. De vakken onder "Waaraan werk je?", de hele lijst in
één keer en in die volgorde; de server kuist ze op (ingekort, zonder dubbele, hoogstens 20).
Vanaf dan geeft `subjects` in het overzicht deze lijst, en komt een nieuw
ingetikt vak er vooraan bij. Wie dit nooit deed, krijgt de vakken van zijn
laatste sessies, zoals voordien.

## Planning

De planning van Burgieclan (lessenrooster, deadlines, VTK-evenementen erin),
onder Kalender › Planning in de app. **Niets hiervan staat in onze database**,
behalve je privé items en je vrienden (zie onder):
elke route geeft de aanvraag ondertekend door aan Burgieclan en zet het antwoord
om naar `AppPlanning` (`lib/burgieclan/planning.ts`). Het hele verhaal, met de
configuratie en de vallen, staat in [`burgieclan-planning.md`](./burgieclan-planning.md).

Het tabblad staat enkel in de app wanneer `bootstrap.abilities.planning` waar
is, dus wanneer deze server met Burgieclan gekoppeld is. Zonder koppeling geen
tabblad dat "niet beschikbaar" zegt.

### `GET`/`DELETE /api/app/v1/planning`

De planning, of ontkoppelen (wist de hele planning, ook op Burgieclan). Zonder
koppeling met Burgieclan op deze server: `available: false`, en de app toont de
planning niet. Zonder lessenrooster: `subscribed: false`.

### `POST /api/app/v1/planning/subscription`, `/sync`, `/feed-token`

Een lessenrooster koppelen (`{ icsUrl }`), nu synchroniseren, een nieuwe link
voor de geëxporteerde agenda. Burgieclan begrenst de eerste twee per lid; een 429
komt hier aan als `INVALID_REQUEST` met een Nederlandse melding.

### `POST /api/app/v1/planning/operations`

Eén `AppPlanningOperation`, dezelfde als op Burgieclan: `done`, `hide`,
`mandatory`, `keepOnly`, `addRule`, `removeRule`, `itemDone`, `deleteItem`,
`addItem`, en `addVtkEvent`/`removeVtkEvent` voor de knop "Zet in mijn planning"
op een evenement. Antwoordt met de hele planning.

De fouten van Burgieclan zijn Engels; `planningErrorResponse` maakt er voor de
bekende gevallen (onbekende link, te snel, onbekend evenement) een Nederlandse
melding van. Een 401 van Burgieclan is een configuratiefout (het geheim klopt
niet) en komt als 502 naar buiten, met de reden in de logs.

Privé items (`addPersonal`, ...) en lessen van vrienden (`addFriendLesson`,
`removeFriendLesson`) gaan niet naar Burgieclan; die bewaart vtk.be zelf.

### `GET`/`POST /api/app/v1/vrienden`, `/vrienden/code`, `DELETE /vrienden/[id]`

Wie elkaars lessenrooster ziet. `code` geeft de inhoud van je eigen QR (`vtkvr1.`,
ondertekend, vijf minuten geldig); een vriend post ze naar `/vrienden` en dan
geldt het in beide richtingen. Fouten zijn codes (`AppFriendError`), de app
vertaalt ze. Verwijderen stopt het voor allebei, met de lessen die jullie van
elkaar overnamen.

### `GET`/`POST /api/app/v1/vrienden/link`, `GET /vrienden/uitnodiging/[code]`

Een link voor in een groepschat, `vtk.be/vriend/<code>`, veertien dagen geldig. `GET`
geeft `{ link: null }` zolang je er geen maakte; `POST` maakt een nieuwe en zet de
vorige uit. `uitnodiging` zegt van wie een link is; bevestigen is `POST /vrienden` met
diezelfde code. **Openen alleen maakt geen vrienden**: je deelt er je eigen rooster
mee, en een chatapp opent elke link voor zijn voorvertoning.

### `GET /api/app/v1/vrienden/zoek?q=`, `POST /vrienden/verzoeken`, `POST`/`DELETE /vrienden/verzoeken/[id]`

Vrienden worden zonder dat je elkaar ziet (december 2026): zoek een lid op naam en
stuur een verzoek; **pas wie aanvaardt, wordt vriend** (`PlanningFriendRequest`). `zoek`
geeft hoogstens twintig leden (actief, onboard, elk woord in de naam, vanaf drie
letters) met hoe je tot hen staat (`friend`, `sent`, `received` met `requestId`, of
`none`) en een `ref` (`vtkvz1.`, ondertekend, een uur geldig): een account-id gaat nooit
naar de app. `POST /vrienden/verzoeken` met `{ ref }` stuurt het verzoek, met een
pushbericht (`friend.request`); vroeg die ander jou al, ook als je dat weigerde, dan
zijn jullie meteen vrienden (`added`). Hoogstens dertig verzoeken staan tegelijk open
(`TOO_MANY_REQUESTS`). `POST /vrienden/verzoeken/[id]` met `{ accept }` aanvaardt of
weigert een verzoek aan jou; weigeren zegt de afzender niets, voor hem blijft het
verstuurd, zodat hij niet opnieuw kan aandringen. `DELETE` trekt je eigen verzoek in.
Elke route onder `/vrienden` geeft je verzoeken mee in `AppFriends` (`incoming`,
`outgoing`). Vrienden worden langs een code of link ruimt de verzoeken tussen beiden op.

### `GET /api/app/v1/vrienden/[id]/rooster`

De lessen van een vriend (`AppFriendSession`), zonder wat hij verborg en zonder
wat hij ermee deed. `[id]` is de vriendschap, geen account: zonder vriendschap
een 404, voor er iets bij Burgieclan gevraagd wordt.

## Studies: Burgieclan en de cursusdienst

Onder Studies in de app staan, naast samen blokken, de documenten van je vakken
(Burgieclan) en de cursusdienst (cudi.vtk.be). Net als de planning bewaart deze
site er niets van: elke route geeft de aanvraag ondertekend door en zet het
antwoord om naar het contract. Zonder koppeling op deze server antwoorden de
lijstroutes met `available: false`, de andere met 404; de app zegt dan dat de
koppeling er niet is. `bootstrap.abilities.burgieclan` en `.cudi` zeggen het
vooraf.

### `GET /api/app/v1/burgieclan/vakken`, `/vakken/zoeken?q=`, `/vakken/[id]`

Je vakken op Burgieclan ("Mijn vakken" daar, `AppBurgieclanCourses`), zoeken op
naam of code (minstens twee tekens), en één vak met zijn documenten
(`AppBurgieclanCourseDetail`): goedgekeurde voor iedereen, een eigen document
dat nog op moderatie wacht enkel voor wie het oplaadde, zoals op Burgieclan.

### `PUT`/`DELETE /api/app/v1/burgieclan/vakken/[id]/favoriet` en `GET /burgieclan/documenten/[id]/bestand`

Een vak bij je vakken zetten of eruit halen, en een link naar het bestand van
een document, tien minuten geldig en zonder cookie te openen. Burgieclan beslist
wie wat mag zien (`DocumentFileVoter`). Zie `burgieclan-planning.md`, "Vakken en
documenten in de app".

### `GET /api/app/v1/cudi` en `/cudi/catalogus`

`AppCudiOverview`: je bestellingen bij de cursusdienst met dezelfde status als
"Mijn bestellingen" op cudi, of er nu besteld kan worden (en hoe er betaald
wordt), en de uren van deze week (`AppServiceStatus`, zoals op Home).
`AppCudiCatalog`: de cursussen van de vakken op je cudi-profiel plus het
algemene materiaal, met je prijs, de voorraad zoals cudi die toont, en wat je dit
jaar al met een artikel deed. `gate` zegt wanneer er eerst iets op cudi zelf moet
(de voorwaarden aanvaarden); de app opent die pagina dan.

### `POST /api/app/v1/cudi/bestellen`, `/cudi/annuleren`, `/cudi/betalen`

Reserveren (`AppCudiOrderInput`), één regel annuleren (`{ orderItemId }`) en een
bestelling alsnog online betalen (`{ orderId }`). Cudi doet het werk met
**dezelfde functies als zijn webshop** (`placeOrderForUser`,
`cancelStudentOrderItemForUser`, `createShopCheckoutForOrder`). Een verwachte
weigering (niet bij je vakken, uitverkocht, buiten het semester) komt terug als
`{ ok: false, code, message, articleIds }` met status 200; de app haalt die
artikels uit het mandje. Moet er online betaald worden, dan geeft `bestellen`
meteen `checkoutUrl` mee. Zie `cursusdienst-integratie.md`, "7. De VTK-app".

## Beheer en transport

### `GET /api/app/v1/beheer` en `POST /beheer/deur`

De admin voor de app (`AppAdminDashboard`), voor wie de link "Beheer" op de site
ook krijgt (een recht of superadmin, `abilities.admin`): de tegels van het
dashboard met hun pictogram als SVG-pad en hun chipkleur, of je de deur op
afstand mag openen, de resultaten die je post nog naar het BO moet brengen, en
de zijbalk van /admin als groepen met absolute links. De zijbalk komt uit
`visibleAdminNav` (`lib/admin-nav-visible.ts`), dezelfde functie als de layout
van /admin, dus de app toont nooit een onderdeel dat de site verbergt. Een
onderdeel opent de app als pagina in een WebView; die zet `data-vtk-app` op
`<html>`, en `vtk-site-chrome.css` en `vtk-admin.css` laten dan de kop, de voet
en de zijbalk weg.

`/beheer/deur` is `openDoorRemoteAction` als route: `door.remoteOpen`, een regel
in het deurlogboek, en bij een fout de code van de site (`not_configured`,
`unreachable`, `pi_error`) als `error`.

### `GET /api/app/v1/beheer/logistiek`

Het beheer van de uitleendienst voor de app (`AppLogisticsAdmin`), enkel met
`logistiek.manage` (`abilities.logisticsAdmin`): vier knoppen voor het werk in de
loods, de taken van het overzicht met hun aantal, wat er vandaag buitengaat,
terugkomt en rijdt, en de zijbalk van logistiek.vtk.be/beheer. Een onderdeel
opent de app als pagina van logistiek in een WebView; die zet `data-vtk-app` op
`<html>`, en `apps/logistiek/app/design/app.css` laat dan de kop, de voet en de
zijbalk weg. Downloaden, afdrukken en teruggaan regelt de app zelf
(`vtk-app/src/webBridge.ts`).

apps/web kan apps/logistiek niet importeren, dus de tellingen en de agenda staan
opnieuw in `lib/app-api/logisticsAdmin.ts` en de zijbalk in
`lib/app-api/logisticsNav.ts`. Verander je het overzicht op logistiek, verander
het dan ook daar; voor de zijbalk faalt `test/appLogisticsNav.test.ts` vanzelf.

### `GET /api/app/v1/vervoer?week=YYYY-MM-DD`

De transportplanning van Logistiek voor de week waarin die dag valt
(`AppTransportWeek`), standaard deze week. Enkel voor het praesidium,
werkgroepen, jaarwerkingen, `logistiek.manage` en `logistiek.helpers`
(`canSeeTransport`, dezelfde regel als `canSeeTripDetails` in apps/logistiek);
een gewone student krijgt 403 en `abilities.transport` is voor hem onwaar. De
projectie is die van `transportWeekForPraesidium`: geen telefoonnummers, geen
ophaaladres, geen nota's. apps/web kan de code van apps/logistiek niet
importeren, dus de query staat opnieuw in `lib/app-api/transport.ts`; houd ze
gelijk.


## Spelen

Het weetje van de dag, de dagelijkse quiz en dertig minispelletjes (december
2026; de kleurcode van weerstanden viel weg, er kwamen er vijftien bij). De code staat in `lib/spel/`; de spelletjes zelf draaien in de app, de
server bewaart enkel scores en beslist wat telt.

- **Weetjes** (`lib/spel/weetjes/`, een bestand per vakgebied): voor iedereen
  dezelfde per dag, in een vaste geschudde volgorde vanaf `QUIZ_EPOCH`
  (`factFor` in `daily.ts`). Er zijn er meer dan 730, dus twee jaar zonder
  herhaling. Een weetje krijgt zijn id van zijn plaats in het bestand: **voeg
  enkel achteraan toe**, anders verschuift de reeks.
- **Quizvragen** (`lib/spel/vragen/`): een deel met de hand geschreven
  (`quizvragen.ts`, ook enkel achteraan toevoegen), de rest gegenereerd per
  categorie (rekenwerk, eenheden, talstelsels, chemie, ...), samen meer dan 8000.
  Elke dag kiest `dagReeks` tien verschillende categorieën en neemt uit elk de
  volgende vraag van een geschudde reeks per **vriendengroep** (`quizGroupKey`:
  de kleinste userId van je groep vrienden). Jij en je vrienden krijgen dus
  dezelfde vragen, een ander groepje andere. `test/spelQuiz.test.ts` bewaakt dat
  geen groep binnen twee jaar een vraag terugziet.
- **Vrienden** (`lib/spel/friends.ts`) zijn die van de planning, plus, voor wie
  in de praesidiumgroep van samen blokken zit, de rest van die groep (december
  2026). Zo ziet het praesidium elkaars scores zonder te scannen; wie uit de
  groep stapt, valt ook hier weg. Het hele praesidium is daardoor één
  vriendengroep voor de quiz. Enkel Spelen telt hen mee: de vriendenlijst van de
  planning blijft wie je scande.
- Schrijf weetjes en vragen zoals een student ze in het Bakske zou zetten, niet
  als een schoolboek, en zet er niets in waarvan je niet zeker bent dat het klopt.

### `GET /api/app/v1/spel`

Alles voor de sectie op Home en het scherm Spelen (`AppSpel`): het weetje, de
quiz van vandaag (`null` zonder login), per spel je beste score en de vriend die
in deze periode van de ranglijst het best deed (zie onder), je uitdagingen van de laatste week, en hoeveel vrienden
je hebt. Zonder login enkel het weetje en `lineup`.

`lineup` zegt welke spelletjes de app vandaag toont, en wanneer dat wisselt. Dat
stelt wie `home.edit` heeft in onder Admin › Website › App › Spelletjes (`Setting`
`spel.lineup`, de regels in `lib/spel/lineup.ts`): alles tegelijk, of een rotatie
van zoveel spelletjes om de zoveel dagen, geteld vanaf maandag 30 november 2026.
In een beurt van de rotatie zit hoogstens een spel waarin je telt of rekent
(`CALCULATION_GAMES`, 29 december 2026); een nieuw rekenspel hoort in die lijst.
Op datzelfde scherm staan de volgende beurten, en kan je er per beurt zelf andere
spelletjes in zetten (`turns`, op de eerste dag van de beurt); de andere dagen
veranderen daar niet door. Klopt een keuze niet meer (een spel dat uit staat, een
ander aantal), dan kiest de rotatie weer.
Een nieuw spel in het contract schudt de volgorde meteen: zet de dag van de uitrol
dan in `FIXED_DAYS`, zodat wat mensen spelen pas om middernacht wisselt.
Per spel: uit, aan (in de rotatie), of altijd. Wat nooit ingesteld werd, staat
aan, dus een nieuw spel verschijnt vanzelf. Het bepaalt enkel wat er getoond
wordt: een score of uitdaging voor een spel dat net uit de rotatie viel, telt nog,
anders verliest wie om middernacht aan het spelen is zijn score.

`featured` (29 december 2026) is het uitgelichte spel onder Almadle: een kaart met naam,
uitleg, https-link en omslag voor een spel op een eigen adres, of `null`. Dezelfde pagina
in de admin zet het aan of uit en vervangt het (`Setting` `spel.featured`, `lib/spel/featured.ts`).
Zolang niemand iets instelde, staat Angela Unleashed er. Haar omslag is een bestand van de
site (`public/spel/`) en komt dus altijd met het adres van vtk.be zelf: app.vtk.be geeft
enkel `/api` door. Een oudere app negeert het veld.

### `GET`/`POST /api/app/v1/spel/quiz` en `POST /spel/quiz/antwoord`

Sinds 12 december 2026 speelt iedereen dezelfde tien vragen (`QUIZ_SERIES` in
`lib/spel/daily.ts`); tot dan had elke vriendengroep een eigen reeks. De volgorde
van de mogelijkheden hangt enkel af van de dag en de vraag, dus ook die is voor
iedereen gelijk.

`GET` zegt hoe je ervoor staat; `POST` start de quiz en geeft pas dan de vragen,
zonder antwoord. Per vraag `POST /antwoord` met `{ date, index, choice }`
(`choice: -1` wanneer de 20 seconden op zijn); het antwoord zegt of het juist was,
welke mogelijkheid juist was en waarom. Een uur na het starten sluit de quiz en
tellen open vragen als fout (`QUIZ_CLOSED`). De ranglijst sorteert op aantal
juist, dan op hoelang je erover deed.

### `GET`/`POST /api/app/v1/spel/almadle` en `POST /spel/almadle/start`

Een ranglijst voor Almadle (21 december 2026, `lib/spel/almadle.ts`, tabel
`SpelAlmadle`): wie van jou en je vrienden (dezelfde als bij de spelletjes) het
gerecht van vandaag het snelst raadde. Het spel zelf blijft op almadle.be; hier
staat enkel de tijd en het aantal beurten. De app meldt `POST /start` met `{ date }`
zodra je het spel van die dag opent (de klok loopt vanaf de eerste keer, op de
server), en `POST` met `{ date, guesses, won }` aan het einde; enkel het eerste
einde telt. De ranglijst toont wie het raadde, snelst eerst en bij gelijke tijd
minder beurten (`score` is het aantal beurten). Kwam de start niet aan, of eindigde
je meer dan een dag na het openen, dan heb je geen tijd en sta je achteraan. Enkel
vandaag en gisteren (rond middernacht) kunnen; de rest is `ALMADLE_CLOSED`.

### `POST /api/app/v1/spel/scores`, `GET /spel/scores/[spel]` en `POST /spel/scores/[spel]/start`

Een score van een spel uit `APP_GAMES`. Het contract zegt per spel of meer of
minder beter is en binnen welke grenzen een score valt; daarbuiten antwoordt de
server `SCORE_OUT_OF_RANGE`. Je beste ooit en je beste van de periode worden
bewaard; de ranglijst is die van de periode, met je vrienden.

**De periode volgt de rotatie** (december 2026, `boardPeriod` in
`lib/spel/lineup.ts`): een beurt van de spelletjes, zoals ingesteld onder Admin ›
Website › App › Spelletjes, en zonder rotatie een week van maandag tot en met
zondag. Ze staat als `period` (`from`, `until`) in het bord. In de databank heet
ze nog `week` (`SpelScore`); verandert de admin de lengte van een beurt, dan begint
een nieuwe periode.

**Iedereen speelt dezelfde reeks.** `POST /start` geeft de volgende poging:
`attempt` (de hoeveelste in deze periode) en `seed`, dat enkel uit het spel, de
periode en dat nummer volgt (`attemptSeed`). Je eerste poging is dus voor iedereen
dezelfde puzzel, je tweede ook, enzovoort. De teller (`SpelAttempt`) gaat bij het
starten op en niet bij de score: wie stopt en opnieuw begint, krijgt de volgende
puzzel en niet nog eens dezelfde. Een score van een uitdaging telt niet voor de
ranglijst: dat is de puzzel van je vriend, niet de volgende in je reeks. Een
oudere app die `/start` niet kent, speelt nog met een eigen zaadje; zijn scores
tellen nog tot hij bijgewerkt is.

### `GET` en `PUT /api/app/v1/spel/iedereen`

Het algemene klassement (26 december 2026, `lib/spel/everyone.ts`): `?bord=` is een spel
uit `APP_GAMES`, `quiz` of `almadle`. Je krijgt de beste dertig van alle leden
(`SPEL_EVERYONE_ROWS`) en je eigen plaats als je daar niet bij staat, in dezelfde periode
als de ranglijst met je vrienden. `PUT` met `{ hidden: true }` haalt je uit elk algemeen
klassement (`SpelProfile.hiddenFromEveryone`); bij je vrienden blijf je staan.

### `POST /api/app/v1/spel/duels` en `POST /spel/duels/[id]`

Een uitdaging: je speelt, en daagt een vriend uit met je score en het zaadje van
je spel (`seed`), zodat die exact dezelfde opgaven krijgt. Je vriend heeft zeven dagen
(`DUEL_DAYS`); je hebt er hooguit twintig tegelijk open (`MAX_OPEN_DUELS`). Beide
kanten krijgen een pushbericht (`spel.duel`, uit te zetten onder Meldingen).
