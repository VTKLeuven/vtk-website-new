# De provinciale uitleendienst (RentMagic)

De uitleendienst van de provincie Vlaams-Brabant
(`https://uitleendienst.vlaamsbrabant.be`) leent geluid, licht, podia,
walkietalkies en meer uit vanuit drie balies: Leuven, Bekkevoort en Asse. Hun
shop is een app in JavaScript op **RentMagic**, die een JSON-API aanspreekt op
`https://provincievlaamsbrabant.rentmagic.net`.

Wat de uitleendienst van VTK daarmee doet (M24 deel A, beslissing D8): de
publieke catalogus elke nacht lezen, in het beheer een artikel aan een item van
ons koppelen, en een lid op de pagina van dat item laten zien dat hij het ook
bij de provincie kan lenen. Sinds D14 vraagt een post materiaal uit die
catalogus aan, en bestelt Logistiek het daarna zelf bij de provincie; sinds
D15 gebeurt dat in `/materiaal`, bron Depot, in dezelfde aanvraag als
materiaal uit de loods. De kringkeuzes staan in `docs/design-decisions.md`, "De catalogus
van de provincie (uitleendienst)" en "Aanvragen uit het depot van de provincie".

**Niet gebouwd: een bestelling invullen (deel B).** VTK heeft een account bij de
provincie, maar dat blijft buiten de site (D6): geen wachtwoord in de code, een
env-var of een instelling, en de code spreekt geen enkel endpoint aan dat een
aanmelding, een mandje of een bestelling raakt. Ook de depotaanvragen (D14)
bestellen niets: Logistiek bestelt met de hand en zet daarna een vinkje.

## De API

Alles hieronder is een publieke `GET` zonder cookie of token, bekeken op 20
december 2026. Een lijst komt altijd verpakt als
`{ Collection: [...], Index, Size, Total }`.

| Endpoint | Wat | Wat we gebruiken |
| --- | --- | --- |
| `/api/v2/shop/warehouse` | De balies | `WarehouseID` (`Leuven`, `Bekkevoort`, `Asse`), `IsVisible` |
| `/api/v2/shop/categories` | Alle categorieën, hoofd en sub door elkaar (78) | `CategoryID`, `Description`, `ParentCategoryID`, `Ranking` |
| `/api/v3/shop/items?category=<id>&size=<n>&index=<pagina>` | Artikels van een categorie | zie hieronder |
| `/api/v2/shop/items/<id>/stock?DateTimeExpectedStart=<datum>&DateTimeExpectedEnd=<datum>` | Wat er in een periode vrij is, per balie | `Warehouses[].WarehouseID`, `HasStock`, `Stock` |

Velden van een artikel die in `ProvincieItem` komen:

| RentMagic | Bij ons | Opmerking |
| --- | --- | --- |
| `ID` | `rentMagicId` | Uniek. Meestal een nummer als tekst ("201001", soms met een voorloopnul), maar ook "SET Intercom". |
| `Slug` | `slug` | 46 van de 322 artikels hebben er geen. |
| `Description` | `name` | |
| `MediumDescription` | `subtitle` | Meestal het model, soms met het merk er nog eens in. |
| `Brand` | `brand` | |
| `CategoryIDs` | `categoryId` + `subcategoryId` (en hun namen) | Zie "Vallen". |
| `WarehouseIDs` | `warehouses` | Enkel de zichtbare balies. |
| `PeriodPrices[]` | `periodPrices` | `[{ period, label, cents }]`, `PriceNettIncVAT` (inclusief btw). |
| `MaxPerCustomer` | `maxPerCustomer` | 0 = geen maximum, bij ons `NULL`. |
| `MaxReservationDays` | `maxReservationDays` | Meestal leeg in de lijst; `/stock` zegt 90. |
| `Images[0]` | `imageUrl` | Een pad, absoluut gemaakt op het domein van RentMagic. Enkel nog de terugval zolang er geen kopie is. |
| (afgeleid) | `itemUrl` | `https://uitleendienst.vlaamsbrabant.be/product/details/<slug of ID>` |
| `Images` | `imageSources` | Alle foto's, absolute URL's in hun volgorde, zonder dubbels (hoogstens 24). De kopie staat in `ProvincieImage`, zie "Foto's in onze bucket". |
| `LongDescription` | `description` | HTML naar platte tekst (`lib/provincie/html.ts`): `<br>` een nieuwe regel, `<p>` een witregel, `<li>` een regel `- ...` (twee spaties dieper per geneste lijst), entiteiten gedecodeerd, opmaak, links en de inhoud van `script`/`style` weg. Zoals `UitleenItem.description`: tekst, geen Markdown en nooit HTML. |
| `Properties` | `properties` | JSON `[{ group, name, value }]` op volgorde van `Ranking` (zonder ranking achteraan). `value` blijft tekst, getal of boolean; pas het scherm maakt er "Ja"/"Yes" of "2,5"/"2.5" van. Een set geeft één eigenschap zonder naam met een HTML-tabel; elke rij wordt een `group` (het onderdeel), elke kolom een eigenschap. |
| `ItemAttachments` | `attachments` | JSON `[{ id, label, fileName, sizeBytes, url }]` op volgorde van `Ranking`. `url` is `AttachmentUri` (al gecodeerd) op het domein van RentMagic; enkel http(s) daar, al de rest valt weg. We kopiëren geen pdf's: de link opent hun bestand in een nieuw tabblad. |

Niet bewaard: `EANCode`, `Stock` (zie hieronder), `CustomFields`, `Conditions`
en de btw-velden.

Bestaande artikels kregen bij de migratie `20261220160000_uitleen_provincie_inhoud`
een lege beschrijving en lege lijsten; de eerste sync daarna vult ze.

## Wat de site doet

- **De sync** (`apps/logistiek/lib/provincie/`): `fetch.ts` haalt na elkaar de
  balies, de categorieën en per hoofdcategorie de artikels op, pagina per
  pagina van 100, met anderhalve seconde tussen twee aanvragen, een time-out van
  20 seconden per aanvraag en de `User-Agent` `VTK-uitleendienst-catalogus/1.0`.
  `parse.ts` zet de JSON om (puur, getest in `test/provincie.test.ts` op kleine
  fixtures in `test/fixtures/provincie/`). `sync.ts` schrijft weg en houdt het
  slot en de status bij. Op 20 december 2026: 322 artikels in 14
  hoofdcategorieën, 16 aanvragen, 29 seconden, zonder de foto's.
- **Wat dat bij de provincie vraagt**: de catalogus blijft een zestiental
  aanvragen per ronde. De foto's komen erbij: de eerste nacht één aanvraag per
  foto die we nog niet hebben, naar schatting een duizendtal (een foto was bij
  het bouwen 500 px en 40 kB, samen een veertigtal MB, uit hun CDN-cache), na
  elkaar met anderhalve seconde ertussen, dus ongeveer een halfuur. Daarna
  enkel wat er nieuw bijkomt, meestal niets. De knop vraagt hoogstens 30 foto's
  per keer, en een keer per uur.
- **Wanneer**: de maintenance-route (`app/api/uitleen/maintenance/route.ts`,
  elke minuut aangeroepen door `logistiek-worker`) start de sync na haar
  antwoord met `after()`. `schedule.ts` beslist: enkel tussen 2 en 6 uur
  Brusselse tijd, niet binnen 20 uur na een geslaagde ronde, niet binnen een uur
  na een mislukte. De knop "Nu bijwerken" (D10) mag op elk uur van de dag,
  zodra de laatste ronde (geslaagd of mislukt, nacht of knop) minstens een uur
  geleden is; het scherm zegt vanaf wanneer. Een geslaagde ronde met de knop
  telt voor de nacht mee: die wacht daarna haar 20 uur.
- **Eén tegelijk**: een lease in `Setting` (`logistiek.provincieSync.lock`), net
  als `withConnectionLock` voor Collect&Go op vtk.be, en geen advisory lock
  (Prisma neemt per query een andere verbinding uit de pool). Ze vervalt na 15
  minuten; elke foto verlengt ze.
- **Status**: `Setting` `logistiek.provincieSync` (tijdstip van de laatste
  poging en de laatste geslaagde, aantallen, fout, en onder `images` wat de
  ronde met de foto's deed: nieuw, gehouden, weggehaald, overgeslagen, nog te
  doen, en waarom ze vroeger stopte). `/beheer/provincie` toont ze, samen met
  hoeveel van de foto's al in onze bucket staan (`provincieImageStats`). Een
  fout bij de foto's maakt de ronde niet mislukt: de catalogus staat erin. Geen geheim en geen URL; ze staat niet in de MCP-allowlist en hoort er ook
  niet in.
- **Foto's in onze bucket** (`images.ts`, `image-sync.ts`, `image-file.ts`):
  na de catalogus, in hetzelfde slot en met dezelfde client, dus met dezelfde
  anderhalve seconde voor elke foto en dezelfde `User-Agent`.
  - Per bron, niet per artikel: een set noemt haar eigen foto en die van haar
    onderdelen, onder het ID van het onderdeel (`SET LS ACCU-1` toont
    `/api/v2/shop/items/011020/image/i62925`). `ProvincieImage` heeft één rij
    per bron met de volledige key; `ProvincieItem.imageSources` zegt welke
    artikels ze tonen, in welke volgorde.
  - De key volgt uit de bron (`imageKeyFor`):
    `provincie/items/<artikel>/<foto>.jpg` en
    `provincie/compositions/<set>/<foto>.jpg`. Een ID met andere tekens dan
    letters, cijfers, `-` en `_` ("SET LS ACCU-1") wordt opgeschoond en krijgt
    acht tekens van een hash van het origineel (`SET-LS-ACCU-1-1a2b3c4d`); een
    pad dat we niet herkennen, wordt `provincie/andere/<hash>.jpg`.
  - Enkel wat nog geen rij heeft, wordt opgehaald: eerst de eerste foto van
    elk artikel, dan de tweede, enzovoort, zodat elke kaart haar foto heeft
    ook als een ronde niet alles haalt. Enkel een `image/*` (geen svg), hoogstens
    10 MB, en sharp moet het kunnen lezen; het wordt een JPEG van hoogstens
    1200 px op een witte achtergrond (zoals een upload van ons). Wat niet lukt,
    telt als overgeslagen en wordt de volgende ronde opnieuw geprobeerd.
  - Geen verbinding, een time-out, een 429 of een 5xx: de ronde vraagt geen
    enkele foto meer tot de volgende ronde. Een 404 of een HTML-pagina is enkel
    die foto.
  - Plafond per ronde (`IMAGE_LIMITS`): de nacht hoogstens 1500 foto's en 50
    minuten; de knop hoogstens 30 foto's en stopt met beginnen na 45 seconden,
    de catalogus meegeteld, want de knop wacht op het antwoord. Wat overblijft,
    volgt de volgende ronde, zonder iets opnieuw op te halen.
  - Elke foto verlengt het slot (15 minuten) en schrijft de voortgang erin;
    `/beheer/provincie` toont "Bezig met de foto's: 120 van 900".
  - Opruimen: een foto die geen aanwezig artikel (zonder `missingSince`) nog
    noemt, krijgt `unreferencedSince`; een week later gaat ze uit de bucket en
    uit de tabel. Een artikel dat verdwijnt, verliest zo na een week zijn
    foto's; een foto die weer genoemd wordt, verliest de markering.
  - Nakijken: elke ronde lijst de sync `provincie/` in de bucket (bij ons, niet
    bij de provincie). Een rij waarvan het object weg is, valt weg, en de bron
    wordt opnieuw opgehaald. Een object zonder rij laat ze staan.
  - `provincie/` staat bewust niet in `CLEANUP_PREFIXES` van vtk.be: deze sync
    ruimt zelf op. De nachtelijke back-up spiegelt de hele bucket
    (`scripts/site-backup.sh`), dus ook deze map.
  - Weergave: `provincieContentFor(ids, locale)` in `server.ts` geeft per
    artikel een `ProvincieItemContent` (`content.ts`): `photoKeys` (keys in de
    bucket, zoals `UitleenItemPhoto.key`, voor `mediaUrl`/`thumbUrl`),
    `fallbackImageUrl` (enkel zolang er geen enkele kopie is),
    `description` en `descriptionBlocks`, `propertyGroups` en `downloads`.
    `provincieCoversFor(ids)` geeft enkel de foto's, voor een lijst van kaarten;
    `provincieAlternativesFor` geeft het tabblad "Bij de provincie" `content` mee.
    Het depot op /materiaal leest zijn rijen zelf (`lib/uitleen-server/depot.ts`)
    en haalt de keys op met `storedImageKeys`: de lijst krijgt de foto's en de
    eerste 200 tekens van de beschrijving op één regel (`descriptionExcerpt`),
    zonder eigenschappen of bijlagen; enkel het detailvenster laadt de rest
    (`PROVINCIE_DETAIL_SELECT`). Zo draagt /materiaal niet de volledige tekst
    van 322 artikels mee.
- **Opslaan**: upsert op `rentMagicId`. Wat terugkomt, krijgt `lastSeenAt` en
  verliest `missingSince`; wat een volledige ronde niet terugbracht, krijgt
  `missingSince`. Niets wordt gewist, zodat `ProvincieItemMatch` blijft staan.
- **Beheer** (`/beheer/provincie`, `logistiek.manage`): de catalogus als tabel
  (filter op balie, categorie en koppeling, zoeken op naam, merk of nummer), met
  per artikel een link naar hun pagina en "Koppel aan ons item" (één dialoog met
  een zoekveld over onze actieve items). Koppelingen zijn veel-op-veel.
- **Leden** (`/materiaal/<id>`, D11): bij een item met een gekoppeld artikel
  dat nog in hun catalogus staat, twee tabbladen in de paginakop, "Bij VTK" en
  "Bij de provincie" (`?tab=provincie`, `provincie-tab.tsx`). Het zijn twee
  links die de server rendert, met dezelfde pillen als "Mijn" (`PageShell`,
  prop `tabs`), zodat de URL te delen is; zonder koppeling geen tabbalk, en
  `?tab=provincie` toont dan gewoon ons item. Het tweede tabblad toont per
  artikel de naam, merk en model, de foto (de kopie in onze bucket, of hun foto
  zonder referrer zolang die er niet is), de balies, een
  link naar hun pagina, de knop "Aanvragen via het depot" (naar
  `/materiaal?bron=depot&artikel=<rentMagicId>`, niet voor een externe) en "Beschikbaar van
  ... tot ...?": dat vraagt `/stock` live aan de provincie via
  `provincieAvailabilityAction`, bewaart niets, en houdt een antwoord tien
  minuten in het geheugen van het proces vast. Geen prijzen (D14): de query
  (`provincieAlternativesFor`) selecteert `periodPrices` niet eens, zodat ze ook
  niet in de HTML staan.
- **Aanvragen uit het depot** (D14, sinds D15 in `/materiaal`): boven de
  zoekbalk kies je de bron, Loods of Depot (`source-switch.tsx`, in de URL als
  `?bron=depot`; de loods is de standaard en heeft geen parameter). Het depot
  is de hele catalogus zonder `missingSince`, met dezelfde kaarten, lijstrijen,
  categorietegels en zoekbalk als de loods (zoeken op naam, merk en model of
  nummer). Een artikel is een `CatalogEntry` (`lib/catalog-entry.ts`); de
  omzetting van een `ProvincieItem` gebeurt op één plek,
  `provincieItemToCatalogEntry` in `lib/depot-entry.ts`. Per artikel de foto's
  (onze kopie in de bucket; zolang de sync die nog niet heeft, de ene foto bij
  RentMagic, zonder referrer), naam, merk en model, het begin van de
  beschrijving, het maximum per aanvraag en het merkteken "Depot"; het
  detailvenster (`/materiaal/depot/<nummer>`, hetzelfde als dat van een item)
  toont daarnaast alle foto's, de volledige beschrijving, de eigenschappen (bij
  een set per onderdeel, met een kop per onderdeel), de handleidingen als link
  naar hun bestand, de balies, het nummer en de link naar hun pagina. Het
  tabblad "Bij de provincie" toont onze kopie van de eerste foto en linkt naar
  dat detailvenster. Geen prijzen (`PROVINCIE_ENTRY_SELECT` selecteert ze niet) en
  geen voorraad of live beschikbaarheid: die rem geldt enkel voor gekoppelde
  artikels, en een vraag per artikel over 322 artikels is precies wat we de
  provincie niet willen aandoen. Een filter op balie is er niet meer: de loods
  heeft er geen, en de balie kiest Logistiek. Enkel voor wie bij een post,
  werkgroep of jaarwerking hoort; een externe ziet geen keuze en enkel de
  loods, en wie een link naar het depot volgt, krijgt een zin waarom.
  `/depot` stuurt door naar `/materiaal?bron=depot`, met `?artikel=` erbij.
  - `?artikel=<rentMagicId>` zet dat artikel bij het laden in "Jouw aanvraag".
    Daar staan de lijnen in twee groepen, "Uit de loods" en "Uit het depot
    (provincie)". Het indienen is het gewone `createReservationAction`: één
    `UitleenReservation` met `lines` en `depotLines`, in één transactie langs
    `buildReservationData` (de loods met de gewone voorraadcontrole; het depot:
    aantal tussen 1 en `maxPerCustomer`, geen dubbel artikel, geen verdwenen
    artikel, geen externe, ook niet wanneer die de lijnen zelf meestuurt).
    Minder dan drie weken voor het afhalen is een waarschuwing bij de datums
    zodra er een depotlijn in de aanvraag staat, en "Kort dag" in het beheer
    (`depotShortNotice` in `lib/depot.ts`, op de Brusselse kalender), geen
    blokkade. Meldingen en mails zijn die van materiaal; de depotlijnen staan
    erin met "(depot provincie)" achter hun naam.
  - Het lid ziet de aanvraag in "Mijn aanvragen" onder Materiaal, met
    "(depot)" achter die artikels, en op `/reservaties/<id>` onder "Uit de
    loods" en "Uit het depot (provincie)", met per lijn aangevraagd, toegekend
    en nog te bestellen, niet toegekend of besteld bij de provincie.
  - Het lid bewerkt de aanvraag in hetzelfde formulier, met dezelfde regels
    als een lijn uit de loods: een ongewijzigd gevraagd aantal houdt de
    beslissing, de nota en de balie van het team, een ander aantal of een nieuw
    artikel is weer aangevraagd (`planDepotMemberEdit` in `lib/depot.ts`, op
    `carryMemberEdit`). Een lijn die al besteld is bij de provincie
    (`orderedAt`), ligt vast: het formulier toont ze zonder knoppen en zegt
    waarom, en de actie laat ze staan, ook als iemand ze toch meestuurt. Wie
    intussen bij geen post meer hoort, ziet al zijn depotlijnen zo.
  - Het teamformulier "Aanvraag bewerken" toont de depotlijnen vast en laat ze
    staan; het team stuurt ze per lijn bij in het blok "Uit het depot
    (provincie)". Een aanvraag met enkel depotlijnen heeft dat formulier ook,
    voor de datums en het evenement.
  - Het team ziet ze in `/beheer/aanvragen` met het label "Depot provincie",
    "Kort dag" en "x te bestellen". Op de detailpagina per lijn het aantal,
    toekennen of niet, een nota, de balie (een van de balies van het artikel)
    en "Besteld bij de provincie" (`app/actions/beheer/depot.ts`). Bestellen kan
    pas na het goedkeuren en met een gekozen balie; een bestelde lijn ligt vast
    tot het vinkje uit is. Goedkeuren is het gewone goedkeuren en neemt geen
    voorraad van VTK in. Bovenaan de lijst staat "Te bestellen bij de
    provincie", per balie, met "Kopieer als tekst" (`depotToOrderText`).
  - Op de materiaallijst en het printblad staan de depotlijnen bij het
    materiaal, met de balie als plaats. Klaarzetten per lijn (en "Nog klaar te
    zetten") telt ze niet: wat Logistiek ophaalt, zet ze niet uit het rek
    klaar.
  - **Sjablonen met materiaal uit het depot**: een sjabloon bewaart naast de
    lijnen uit de loods ook `UitleenRequestTemplateDepotLine`s (naar
    `ProvincieItem`, `Restrict`). Drie plekken schrijven ze, en elk kijkt ze
    na op de server (`checkTemplateDepotLines` in `lib/request-template.ts`,
    met `templateDepotArticles`, dat enkel naam, maximum en `missingSince`
    leest en dus geen prijzen):
    - Beheer › Sjablonen: de editor heeft dezelfde keuze Loods of Depot als
      `/materiaal`, als knoppen (de editor staat open in de pagina en een
      herladen sluit hem, dus geen `?bron=`), met dezelfde kaarten; het
      detailvenster van een artikel opent in een nieuw tabblad, zodat het
      sjabloon niet verloren gaat. Een verdwenen artikel weigert de server
      met zijn naam (de editor toont enkel wat er is, dus dat is een oud
      tabblad). Een sjabloon dat er een bevat, zegt dat in de lijst en in de
      editor, en verliest het bij het opslaan.
    - "Bewaar als sjabloon" op een aanvraag: de depotlijnen met het aantal dat
      er nu staat, zoals de loods. Een verdwenen artikel valt weg en de melding
      noemt het; enkel als er dan niets overblijft, bewaart ze niets.
    - "Sjabloon maken" uit het mandje op `/materiaal`: de depotlijnen uit
      "Jouw aanvraag". Een verdwenen artikel weigert de server met zijn naam
      (het mandje zet er al een knop bij om het weg te halen). Een externe
      maakt geen sjabloon, ook niet met enkel depotlijnen.
    Overal wordt een aantal boven `maxPerCustomer` afgetopt en niet geweigerd:
    het maximum van de provincie verandert met de nachtelijke sync, en
    toepassen en indienen kijken het opnieuw na. Dubbele artikels worden
    samengeteld, zoals in de loods.
  - **Een sjabloon toepassen** (`applyTemplateToCart`): de depotlijnen gaan
    in de groep "Uit het depot (provincie)", opgeteld bij wat er al stond en
    afgetopt op het maximum. Een verdwenen of onbekend artikel valt weg, en de
    melding onder de kiezer zegt welk en waarom. Wie als externe aanvraagt,
    krijgt de depotlijnen niet, met een zin waarom (D14). "Toch niet" haalt
    precies weg wat dat sjabloon toevoegde, ook in het depot, en niets anders
    (`undoAppliedTemplate`). De waarschuwing van drie weken volgt vanzelf, zoals
    bij elke aanvraag met een depotlijn. De inhoud van een sjabloon staat
    overal (kiezer, melding, beheer) in de twee groepen van "Jouw aanvraag",
    met het merkteken "Depot" en zonder prijzen (`template-contents.tsx`).
- **Een rem op die live vraag** (`lib/provincie/live-limit.ts`): enkel voor een
  artikel dat aan een van onze items hangt, niet voor een externe zolang
  indienen voor externen dicht staat, hoogstens 10 vragen per lid en 60 voor de
  hele server per 10 minuten, en één vraag tegelijk met 1,5 s ertussen. Zonder
  die rem kon één script de API van de provincie in een lus aanspreken, en dan
  blokkeren zij ons adres, ook voor de nachtelijke ronde.
- **Een halve catalogus schrijft niets weg.** Komt een categorie korter terug
  dan het totaal dat ze zelf opgeeft, dan faalt de ronde. Komt een categorie die
  artikels had leeg terug, dan blijven haar artikels staan en heet de ronde
  verdacht (`missingPlan`).

## Vallen waar we in gelopen zijn

- **Een hoofdcategorie geeft ook de artikels van haar subcategorieën.**
  Categorie 20 gaf 63 artikels uit 2010, 2020, 2030 en 2040. Vraag dus per
  hoofdcategorie (`ParentCategoryID` leeg), niet per subcategorie: dat is
  volledig en een stuk minder aanvragen.
- **Een artikel staat in meer dan één hoofdcategorie**, onder meer in "Laatste
  nieuwe artikelen" (9085). De sync gaat in de volgorde van de shop (`Ranking`),
  en de eerste hoofdcategorie wint; 9085 komt achteraan en neemt dus niets over.
  Een subcategorie van een andere boom (`9099 NIEUW`) telt dan niet mee.
- **`index` is een paginanummer en begint bij 1**, niet de rij. Zonder `index`
  zegt het antwoord `Index: 0` en geeft het de eerste pagina.
- **`WarehouseIDs` noemt ook interne magazijnen** ("Reserve magazijn"). Filter op
  wat `/warehouse` als zichtbaar teruggeeft.
- **`Stock` in de lijst staat op 0** zonder gekozen balie en periode. Gebruik
  het nooit als voorraad.
- **`/stock` geeft geen voorraad maar wat je mag nemen.** `Stock` is het
  beschikbare aantal afgetopt op `MaxPerCustomer` (12 walkietalkiesets, terwijl
  `WarehouseStock` 28 zegt). We tonen het als "beschikbaar, tot 12 stuks" en
  nooit als hun voorraad. Zonder `warehouse`-parameter komen alle balies in één
  antwoord.
- **De link naar een artikel**: de shop bouwt ze zelf als
  `/product/details/<Slug>` en valt terug op het `ID` wanneer er geen slug is
  (`Yi(item, preferSlug)` in hun bundel). Beide vormen openen het artikel. Een
  ID met een spatie ("SET LS ACCU-1") staat URL-gecodeerd in de link.
- **Een foto is een pad** (`/api/v2/shop/items/201001/image/i63388`), relatief
  aan RentMagic. Een absolute URL naar een ander domein nemen we niet over: we
  halen enkel daar op, en de CSP (`lib/csp.ts`) laat voor de terugval enkel
  RentMagic toe.
- **Een foto hoort niet bij één artikel.** Een set noemt ook de foto's van haar
  onderdelen, onder het ID van dat onderdeel, en twee sets met hetzelfde
  onderdeel noemen dezelfde URL. Werk per bron: haal ze één keer op en haal
  ze pas weg wanneer geen enkel aanwezig artikel ze nog noemt.
- **Het type in de header liegt.** Hun CDN (Cloudflare Polish, `vary: accept`)
  gaf een JPEG van 500 bij 500 px met `content-type: image/png`. Een
  `image/*`-header is enkel de eerste zeef; sharp beslist wat het is.
- **Een set-ID heeft spaties** ("SET LS ACCU-1") en staat zo in het pad van
  haar foto. `new URL()` codeert ze als `%20`; die gecodeerde URL is de bron.
  In de key komt nooit een spatie, `%` of `.`: zie `imageKeyFor`.
- **Een deploy breekt een lange ronde af.** De foto's lopen in `after()` van de
  maintenance-route; bij het stoppen wacht Next op die callback, maar Docker
  niet lang. Er gaat niets verloren: wat al in de bucket staat, heeft zijn rij,
  het slot vervalt na 15 minuten, en omdat de status pas op het einde
  geschreven wordt, start de nacht daarna (of de volgende) een nieuwe ronde
  die enkel ophaalt wat nog ontbreekt.
- **Een omleiding is een storing.** Elke aanvraag gaat met `redirect: 'error'`:
  we praten enkel met RentMagic. Een foto die ergens anders heen stuurt, stopt
  dus de ronde, en de volgende ronde probeert het opnieuw.
- **De eigenschappen van een set zijn een HTML-tabel** in één eigenschap zonder
  naam, met "Nee" als tekst. Die wordt een boolean, zodat het Engels "No" toont.
- **`FileName` heeft niet altijd een extensie** ("Bose S1 Pro + Handleiding",
  terwijl `FullFileName` op `.pdf` eindigt), en `Ranking` is soms `null`.
- **De bucket is gedeeld tussen dev en productie, en beide lopen deze sync**
  met een eigen database. De regel die dat veilig houdt:
  - de key volgt uit de bron, dus beide schrijven dezelfde foto op dezelfde
    plaats, en een put is idempotent;
  - een omgeving haalt enkel weg wat in haar eigen tabel staat, nooit wat ze
    toevallig in de bucket vindt;
  - ze haalt een foto pas weg na een week zonder vermelding: tegen dan heeft de
    andere omgeving (die dezelfde catalogus leest) ze ook al losgelaten;
  - en verdween een kopie toch onder een omgeving uit (de andere was sneller,
    of een terugzetting van de database noemt een oude key), dan ziet de
    volgende ronde dat in de lijst van `provincie/` en haalt ze opnieuw op.
  Het ergste geval is dus een kapotte foto tot de volgende nacht, en enkel bij
  een foto die de provincie zelf al weghaalde of net terugzette.
- **`MaxPerCustomer: 0` betekent "geen maximum"**, niet "nul".
- **Een halve ronde schrijft niets weg.** `fetchCatalogue` gooit bij de eerste
  aanvraag die faalt; anders zou de sync de rest als verdwenen markeren. Een
  volledige ronde die meer dan de helft mist, markeert ook niets (`missingPlan`).
- **Hun shop laadt soms traag.** Een artikelpagina die je meteen na het laden
  uitleest, zegt soms "De shop kon niet worden geladen" tot de app klaar is; dat
  is geen kapotte link.

## Lokaal testen

1. `make up && make db`, dan `npm run dev -w @vtk/logistiek` (met
   `LOGISTIEK_TEST_LOGIN=open`) en een testlogin met `logistiek.manage`.
2. `/beheer/provincie` en "Nu bijwerken": dat leest de echte catalogus (een
   halve minuut). Daarna kan het een uur niet opnieuw; wis lokaal de rij
   `logistiek.provincieSync` in `Setting` om het toch te doen, en doe dat niet
   vaker dan nodig.
3. Koppel een artikel aan een item en open `/materiaal/<id>?tab=provincie` van
   dat item. Een foto die er nog niet als kopie staat, laadt rechtstreeks van
   RentMagic.
4. De knop haalt hoogstens 30 foto's per keer op (in MinIO, zie `make up`); de
   rest volgt pas bij een volgende ronde. Laat lokaal geen volledige ronde met
   alle foto's lopen: dat is het werk van de nacht op de server.

De tests raken de API nooit: `test/provincie.test.ts` en
`test/provincie-inhoud.test.ts` gebruiken fixtures (`items-content.json` is een
ingekorte kopie van drie echte artikels) en een nagebootste `fetch`, en
`test/integration/provincie.integration.ts` en `provincie-fotos.integration.ts`
schrijven met een eigen voorvoegsel in de database; de tweede met een bucket
in het geheugen en een echte PNG die sharp omzet.
