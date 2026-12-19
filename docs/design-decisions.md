# Design decisions & kringwerking

Dit document legt niet-vanzelfsprekende **product- en werkingskeuzes** van VTK vast:
beslissingen die voortkomen uit hoe onze kring concreet werkt en die je niet uit de
code of git-historiek kan afleiden. Bedoeld zodat toekomstige (AI-)sessies de context
kennen en betere keuzes maken.

> **Voor toekomstige agents:** wanneer je een feature implementeert waarvan de
> gewenste werking een _kringkeuze_ is (niet puur technisch, niet vanzelfsprekend),
> voeg hier een sectie toe. `CLAUDE.md` verwijst naar dit bestand.

De inhoud beschrijft _waarom_ het zo werkt. De concrete implementatie staat in de code
(schema in `packages/db/prisma/schema.prisma`, logica in `apps/web/lib/theokot*.ts`,
acties in `apps/web/app/actions/theokot.ts`).

---

## Hoofdnavigatie: Info, Theokot en Shiften

De tabs in de header komen uit de `HeaderTab`-tabel; `HEADER_TABS` in
`packages/db/src/groups.ts` is de seed én de fallback wanneer die tabel leeg is.
De volgorde en labels zijn dus een kringkeuze, geen technische:

- De vroegere **"Aanbod"**-tab heet nu **"Info"** en leeft op `/info`. Het is nog
  steeds dezelfde hub-pagina die naar de diensten doorverwijst; enkel de naam dekt
  de lading beter.
- **Theokot** en **Shiften** kregen een eigen tab (`/theokot`, `/shift`) meteen na
  Info, omdat het de twee diensten zijn die studenten het vaakst nodig hebben. Ze
  staan nog steeds ook als kaart op de Info-pagina.
- De tab-**code blijft `AANBOD`** ondanks de hernoeming. Codes zijn de sleutel
  waarop de seed upsert en waar bestaande `Page`-rijen aan hangen; een code
  wijzigen zou een tweede tab aanmaken in plaats van de bestaande te hernoemen.
- **"Over het ledenportaal"** verhuisde van `/info` naar `/ledenportaal` om die
  slug vrij te maken. Let op: die pagina is de bij KU Leuven geregistreerde SSO
  info-URL (`apps/web/lib/sso.ts`), dus de registratie bij KU Leuven moet mee
  aangepast worden.
- **Tweedehands en tijdsloten draaien op Cudi**, niet op deze site. De footer linkt
  daarom extern naar `cudi.vtk.be`.
- De **uitleendienst** (`logistiek.vtk.be`) hangt als menu-item onder Info, naast
  Kalender en Piano, en niet als twaalfde tab: elf tabs is al de grens waarop de
  header naar een menuknop overschakelt. Ze staat ook in de footerkolom Service,
  want ze is een dienst en geen categoriepagina.
- **Een hernoeming van een tab bereikt een bestaande database enkel via een
  migratie.** De seed doet `headerTab.upsert(... update: {} ...)` en werkt een
  bestaande rij bewust niet bij (labels, slug en volgorde zijn admin-beheerd).
  Toen "Aanbod" naar "Info" ging, is dat blijven liggen: elke database van voor de
  hernoeming stond nog op slug `aanbod`, dus `/info` gaf daar 404 terwijl de
  footer en de redirects van de oude vtk.be-adressen er wel naartoe wezen. De
  migratie `20260808150000_header_tab_aanbod_to_info` zet dat recht. Doe dit
  voortaan meteen mee: verander je een default in `HEADER_TABS`, schrijf er dan de
  migratie bij.

---

## Fotoalbums leven in Immich, en nergens anders

De publieke mediapagina (`/media`, met `/fotos` als redirect) leest haar albums
uitsluitend uit **Immich**: albums met de markering `[gallery]` in hun
beschrijving verschijnen op de site. Beheer gebeurt op één plek, `/admin/media`:
daar maak je een album aan, upload je de foto's en zie je meteen welke albums
publiek staan.

Daarnaast bestond er lang een tweede, lokale albumopslag (`PhotoAlbum` +
`PhotoPhoto`, beheerd via een eigen `/admin/albums`-scherm met uploads naar onze
eigen S3). Die kwam op geen enkele publieke pagina nog terecht: twee plaatsen om
een album te maken, waarvan er één niets deed. Het adminscherm en de bijhorende
acties zijn daarom verwijderd.

- De **tabellen en de bestaande rijen blijven staan**, samen met de publieke
  download-route `/api/albums/[slug]/download`. Er gaat dus geen data verloren en
  oude links blijven werken; er is enkel geen scherm meer om ze te beheren.
- `photos.manageAlbums` blijft de permissie voor fotoalbums: ze geeft nu toegang
  tot het albumgedeelte van `/admin/media`. `media.manage` blijft over voor
  magazines en promovideo's, zodat Communicatie en de fotografen apart bediend
  kunnen worden. Sinds november 2026 zijn er twee lichtere rechten naast:
  `photos.upload` en `photos.createAlbums`; zie "Rechten op de fotoalbums" onder
  "Mediabeheer".
- De homepage-instelling **"Uitgelichte albums"** is mee verdwenen. Ze schreef
  `home.featuredAlbums` weg met vrij getypte slugs, maar de homepage toonde die
  albums nergens. Wil je later toch uitgelichte albums op de homepage, bouw dan
  eerst de sectie en kies de albums met een keuzelijst uit Immich.

### Een evenement met meerdere fotosets is één album met tabs

Een galabal levert een map "Zaal" en een map "Photobooth" op. Die staan als twee
Immich-albums naast elkaar, maar op de site horen ze één albumpagina met twee
tabs te zijn: bezoekers zoeken het evenement, niet de fotograafsmap.

- **De eerste tab is het album zelf**, de volgende hangen eraan met
  `[parent: <slug>]`. Daardoor houdt het evenement één slug, één cover en één
  overzichtskaart op `/media`, en blijft `album.photos` de foto's van alle tabs
  samen bevatten; de mobiele app leest precies dat.
- **Ook het hoofdalbum draagt een tabnaam** (`[tab: Zaal]`). Zonder die merker
  heet zijn tab op de site "Algemeen", en dat was jarenlang niet in te vullen:
  het veld stond enkel achter het vinkje "dit is een subalbum", dus het eerste
  album kon per definitie geen naam krijgen. Een tab die "Algemeen" heet naast
  een tab die "Photobooth" heet, ziet eruit als een fout, en dat was het ook.
- **Een tab opheffen verwijdert niets**: `[parent:]` en `[tab:]` gaan weg en dat
  album staat weer op zichzelf op `/media`. Er is geen aparte "tab verwijderen
  met foto's": daarvoor bestaat het verwijderen van een album.

### Archiveren bestaat hier niet; uit het album halen wel

Immich kent een archief, maar onze uploads staan **al** op `visibility: archive`
zodat ze niet in de tijdlijn van de API-sleutel hangen. Een foto archiveren zou
op de site dus niets doen. De twee acties die wel iets betekenen:

- **Uit het album halen.** De foto verdwijnt van de site en blijft in Immich
  staan. Omkeerbaar, want een rij in `GalleryDetachedPhoto` onthoudt uit welk
  album en welke tab ze kwam. Zonder die rij is ze nergens meer terug te vinden:
  de publieke foto-URL's hangen aan de gedeelde link van een album, en die heeft
  ze niet meer.
- **Naar de prullenmand.** `deleteImmichAssets(force: false)`, dezelfde keuze als
  bij de verwijderverzoeken: meteen van de site, en Immich ruimt na een maand
  zelf op, zodat een tikfout in het beheer geen onherstelbaar verlies is.
  Definitief verwijderen (`force: true`) zit bewust niet in het beheerscherm.

### Een album verwijderen laat de foto's staan

`DELETE /albums/{id}` haalt in Immich enkel de map weg; de assets blijven in de
bibliotheek en in elk ander album waar ze in zitten. Een knop "verwijderen" die
dat niet zegt, belooft iets anders dan ze doet, dus de bevestigingsdialoog heeft
een apart vinkje "ook de foto's naar de prullenmand" en noemt beide gevolgen.
Een hoofdalbum met tabs wordt altijd als geheel verwijderd: enkel het hoofdalbum
weggooien laat losse tabalbums achter die naar een parent wijzen die niet meer
bestaat, en die duiken dan één voor één als eigen album op `/media` op.

### Van de site halen is omkeerbaar, verwijderen niet

`[gallery]` wordt `[gallery-uit]`. De merker helemaal weghalen zou het album
onvindbaar maken voor het beheer (dat leest enkel albums met een merker), en dan
is "even offline halen" in de praktijk hetzelfde als kwijtspelen.

---

## Aankondigingen op de homepage

Een aankondiging is een bericht dat als kaart op de site verschijnt (rechtsonder,
op een telefoon bovenaan; zie "Aankondigingen: een kaart, geen venster"), beheerd
via **Admin → Website → Aankondigingen** (recht: `announcements.manage`).

- **Meerdere aankondigingen mogen naast elkaar bestaan**, elk met hun eigen
  venster (`startsAt`/`endsAt`, allebei optioneel) en een aan/uit-schakelaar. Zo
  kan je er een op voorhand klaarzetten zonder dat ze al verschijnt.
- **De homepage toont er hoogstens één**: twee berichten tegelijk over dezelfde
  pagina leest niemand. Staan er meerdere klaar, dan wint de meest recente.
- **Wie ze wegklikt, ziet ze niet opnieuw.** Dat onthoudt de browser per id in
  localStorage (de laatste tien), niet de server: het gaat om een kaart
  wegklikken, niet om iets dat we per lid willen bijhouden. Een nieuwe
  aankondiging verschijnt dus wel weer, ook bij wie de vorige wegklikte.
- **Oude aankondigingen blijven staan** als historiek in het beheerscherm. Uit
  zetten haalt ze van de site; verwijderen wist ze ook uit die historiek.

---

## Headertabs kunnen naar een externe site linken

`HeaderTab.externalUrl` maakt van een tab een gewone link naar buiten: staat er
een URL in, dan opent de headerknop die site in een nieuw tabblad in plaats van
de categoriepagina `/<slug>` te tonen. **Career** gebruikt dit en gaat
rechtstreeks naar `career.vtk.be`, omdat Career daar zijn eigen site heeft; de
categoriepagina `/career` blijft bestaan voor wie ze via een directe link opent.

Dit is bewust een veld en geen uitzondering in de code: Cursusdienst (cudi) en
toekomstige werkingen met een eigen site kunnen hetzelfde doen zonder release.
Je stelt het in bij Admin → Website → Inhoud, op de tab zelf.

Elke tab klapt in de header ook uit. Wat erin staat:

- **De pagina's onder die categorie**, dezelfde selectie als de categoriepagina
  toont (zichtbaar in de header en gepubliceerd). Daar hoef je niets voor te
  doen; een nieuwe pagina staat meteen in het menu.
- **Extra items uit `HeaderTabLink`**, voor bestemmingen op een andere site.
  Career heeft zo *Jobfair* en *Contact voor bedrijven* op career.vtk.be;
  Cursusdienst heeft *Bestel boeken*, *Tweedehands*, *Printer* en *Subsidies* op
  cudi.vtk.be. Ook die beheer je op de tab in Admin → Website → Inhoud.

De seed zet die items create-only per (tab, URL): een hernoemd label blijft dus
staan, en een item dat de admin verwijderde komt bij een reseed niet terug zolang
de URL dezelfde blijft.

---

## Theokot: broodjes-reservatiesysteem

Theokot is de cafetaria/broodjesbar van VTK. Studenten reserveren vooraf broodjes,
halen ze af aan de balie en betalen daar. Post **Theokot** beheert het systeem.

### Verkoopsessies & aanbod

- Eén **`TheokotSession`** = één open verkoopdag. Iemand van Theokot zet wekelijks
  (meestal vrijdag/zaterdag) de sessies van de **volgende week** online.
- Er is een **standaardaanbod** (`TheokotProduct`, geseed) met vaste broodjes,
  aantallen en prijzen. Bij het aanmaken van een week wordt dit als **snapshot**
  naar `TheokotSessionItem` gekopieerd. Reden: een wijziging in de catalogus mag
  verkoopdagen die al online staan niet met terugwerkende kracht veranderen.
- **Een prijs die je per dag aanpast, geldt ook voor wie al gereserveerd had**
  (september 2026). Aan de balie betaal je wat er die dag op het bord staat, niet
  wat er stond toen je klikte: anders zag een student 2,80 in zijn reservatie
  terwijl het broodje intussen 3,00 kostte, en rekende de afhaalpagina nog met het
  oude bedrag. "Aanbod bewerken" zet daarom elke openstaande reservatie van die
  dag op de nieuwe prijs (`repriceReservedOrders` in `lib/theokot-orders.ts`).
  Een opgehaalde bestelling is betaald en blijft staan. `unitPriceCents` op een
  bestellijn is dus geen vaste snapshot meer zolang de bestelling niet betaald
  is: `RESERVED`, en sinds eind september 2026 ook `NO_SHOW`, omdat die aan de
  balie nog uitgedeeld en dan aan de prijs van het bord betaald wordt. Een
  reservatie die van voor deze regel nog op de oude prijs stond (2,80 tegen 3,00
  op het bord), is in migratie `20260928100000_theokot_reprice_open_orders`
  rechtgezet.
- **Een verkoopdag aanmaken zet meteen de shiften van die dag neer.** Wie de week
  online zet, vinkt de dagen aan; elke dag krijgt ook de Theokot-shiften (smeren,
  middag, namiddag) op `/shift`. Dat was vroeger een tweede, losse handeling in het
  shiftscherm, en precies dát werd vergeten: een verkoopdag zonder shifters is een
  dag waarop niemand de balie doet terwijl de broodjes wel besteld zijn.
  - **De uren komen uit het sjabloon, niet uit het afhaaluur** (november 2026). De
    shiften staan op het startuur van het sjabloon "Theokot opening" plus de offset
    van elke shift; dezelfde rekensom die het sjabloonbeheer en de Theokot-tijdlijn
    maken. Vroeger rekende de verkoopweek vanaf het afhaaluur (12:00) terwijl die
    twee schermen vanaf het startuur (10:30) rekenden: elke automatische shift
    stond anderhalf uur te laat, en het startuur in het sjabloon aanpassen haalde
    niets uit, want de verkoopweek negeerde het. Wie de uren wil veranderen, doet
    dat dus in het sjabloon, en het formulier "Nieuwe verkoopweek" toont ze vooraf.
    Een week met een later afhaaluur verschuift de shiften bewust niet: één uur
    waar alles vanaf rekent, is belangrijker dan een week die zichzelf bijstuurt.
  - **Een shift weet bij welke verkoopdag ze hoort** (`Shift.theokotSessionId`).
    Vroeger raadde de code "een shift met post THEOKOT op die dag", waardoor één
    losse opkuisshift de drie gewone shiften tegenhield. De koppeling is `SetNull`:
    een voorbije dag wissen laat de shifthistoriek en de bonnetjes staan.
  - **Een dag met gekoppelde shiften krijgt nooit een tweede reeks.** Anders
    schrijven leden zich in op de verkeerde helft. Een bestaande dag **zonder**
    shiften kan wel aangevuld worden: opnieuw "Week aanmaken" voor die week.
  - **Een gewone nieuwe week vraagt niets; staat er al iets, dan wel.** Is er in de
    gekozen week al een verkoopdag of een Theokot-shift, dan vraagt een popup per
    dag wat er gebeurt: nieuw, aanvullen, of ongemoeid. Een dag met met de hand
    gezette Theokot-shiften staat daar standaard uitgevinkt, zodat er geen tweede
    reeks bovenop komt zonder dat iemand dat koos.
  - **Een verkoopdag verwijderen neemt haar shiften mee, na een vinkje.** De
    verwijderpopup zegt hoeveel shiften en inschrijvingen er zijn; het vinkje staat
    standaard aan. Wie ingeschreven was, krijgt geen mail, net zoals bij een shift
    verwijderen in /admin/shiften. Met de hand gezette Theokot-shiften blijven
    altijd staan; enkel de gekoppelde gaan mee.
  - **Wie de week aanmaakt heeft geen `shift.edit` nodig.** De shiften zijn hier een
    gevolg van het openzetten van een verkoopdag, geen aparte bevoegdheid; een extra
    recht eisen zou betekenen dat Theokot de week niet meer alleen online kan zetten.
- **Week aanmaken doe je met aanbod + uren voor de hele week**: bij het aanmaken van
  een verkoopweek stel je één keer het aanbod (broodjes/prijzen/aantallen) en de uren
  ('Afhalen vanaf/tot', 'Besteldeadline', 'Bestellen opent') in die voor álle gekozen
  dagen gelden. Dat scheelt werk in weken met een volledig ander aanbod. **Nadien** kan
  je nog steeds per dag bijsturen (uren, open/dicht, aanbod).
- **Het beheer toont de dagen per week, en het aanbod is per week aan te passen**
  (september 2026). Het formulier "Verkoopweek aanmaken" stond altijd volledig
  open bovenaan, met elf broodjesrijen, zodat de dagen die er al waren pas onder
  de vouw begonnen; en een prijs voor de hele week aanpassen was vijf keer
  "Aanbod bewerken" openen. Nu:
  - staat "Nieuwe verkoopweek" achter een knop, met ernaast een link naar het
    standaardaanbod;
  - staan de dagen per week in een compacte tabel (afhalen, bestelvenster,
    bestellingen, status); een klik op een dag klapt zijn uren, aanbod en
    bestellingen open, één dag tegelijk;
  - past **"Aanbod van de week"** het aanbod in één keer toe op de aangevinkte
    dagen van die week. De editor toont het aanbod van de eerste dag die nog komt
    als voorbeeld. Welk broodje op een andere dag bij welke rij hoort, gaat via
    het catalogusproduct en anders via de naam (`planDayOffering` in
    `lib/theokot.ts`). Per dag gebeurt hetzelfde als bij het aanbod van één dag:
    een broodje met bestellingen blijft staan en openstaande reservaties krijgen
    de nieuwe prijs. Een dag met een eigen afwijking wordt daarbij
    overschreven; wie dat niet wil, vinkt die dag uit.
- **Foto en ingrediënten per broodje zijn optioneel.** Beheer ze in dezelfde
  aanbod-editor (uitklap "Foto & ingrediënten" per rij), zowel op het standaardaanbod
  als per verkoopdag. Een broodje zonder foto toont het gestreepte placeholder-patroon
  van de site in plaats van een gat, want het aanbod raakt in de praktijk maar
  geleidelijk gefotografeerd. Ingrediënten verschijnen achter een **info-icoontje**
  naast het broodje; ze staan bewust niet altijd uitgeschreven, anders wordt een lijst
  van tien broodjes onleesbaar.
- **De weergave van het aanbod (lijst of raster) is een instelling**, geen vaste keuze
  in de code: een raster geeft de foto's ruimte, een lijst blijft compacter zolang er
  weinig foto's zijn. Ze staat bij de overige Theokot-instellingen en geldt voor de
  hele bestelpagina (`itemLayout`). De standaard is een lijst, zodat een aanbod zonder
  foto's er niet leger uitziet dan vroeger.
- **Sinds september 2026 zijn het twee echte ontwerpen, geen twee rijstijlen.** De
  pagina was een stapel kaarten, één per verkoopdag, met dagen die nog niet open
  waren als halflege kaarten tussen de rest, en na het bestellen een grijs vakje
  met een groene zin eronder. Uit drie richtingen (tweekoloms, dagen in de marge,
  één opgeruimde kolom) koos Theokot er twee, per weergave:
  - **Lijst**: de dagen als tabs bovenaan, links het aanbod als rijen, rechts een
    vast mandje met je keuze, het totaal en hoe ver je van de limiet zit. Na het
    bestellen wordt dat mandje je reservatie: wanneer je afhaalt, wat je aan de
    balie betaalt, Aanpassen en Annuleren.
  - **Raster met foto's**: de dagen in de linkermarge met een datumblokje, het
    aanbod als fotokaarten, en een balk met het totaal en de knop die onderaan
    blijft hangen. Na het bestellen staat de reservatie breed boven het aanbod.
  - Wat beide delen: **één dag tegelijk** (je kiest de dag, niet scrollt erlangs),
    het broodje van de week bovenaan met de gele rail, en voorraad enkel waar ze
    iets zegt ("nog 5" vanaf vijf of minder, "uitverkocht"; "10 beschikbaar" onder
    elk broodje was ruis). Een dag die nog niet open is, toont wanneer hij opent
    en het aanbod eronder zonder knoppen, zodat je al ziet wat er komt.
  - Op een gsm vallen de kolommen weg: de dagen worden een rij datumknoppen, de
    reservatie staat bovenaan, en het totaal met de knop hangt als balk onderaan
    het scherm.
  - Annuleren vraagt een bevestiging (`ConfirmDialog`), zoals elke actie die iets
    weggooit.
- **Een foto in de catalogus vervangen verwijdert het oude bestand niet.** De
  storage-key wordt mee gekopieerd naar de sessie-items van elke week die er al mee
  aangemaakt is; opruimen zou de foto weghalen bij verkoopdagen die ze nog tonen.
- **"Broodje van de week"** is gewoon het aanbod-item dat als _weekly special_
  gemarkeerd is (checkbox "V/d week" in de aanbod-editor). De **naam** van dat item is
  wat het die week concreet is (bv. hernoem "Broodje van de week" naar "Broodje kip
  curry"). Er is dus geen apart label-veld: je stelt het in bij "Aanbod bewerken", en
  de bestelpagina toont het item met een ★-markering. (De DB-kolommen
  `weeklySpecialLabel*` bestaan nog maar worden niet meer gebruikt.)

### Bestelvenster (tijden zijn Brussel-tijd, zomer én winter)

- Studenten bestellen **2 dagen op voorhand** (`orderLeadDays`), vanaf **12:00**
  (`orderOpenTime`). Dus om 12:00 komen de broodjes voor over 2 dagen online.
- Annuleren/wijzigen kan tot **10:30** op de verkoopdag (`cancelDeadline`); dan wordt
  de turf-lijst geprint.
- **Waarom expliciete Brussel-tijd:** "12:00" moet 12:00 lokale tijd zijn in zowel
  zomer- als winteruur. Daarom rekent `lib/theokot.ts` met `Europe/Brussels` via
  `Intl` (geen vaste UTC-offset).
- **Na de deadline toont `/theokot` geen voorraad meer**: geen "nog 3" en geen
  "uitverkocht" bij een broodje. Na de deadline is dat getal geen voorraad
  meer: wat niet besteld is, wordt niet gemaakt. Bleef het staan, dan kwam
  iemand aan de toog met "er zijn er nog 3" of "de site zei dat er nog waren",
  voor een broodje dat er niet is. Wie te laat is, is te laat. Het aanbod zelf
  blijft zichtbaar, de eigen reservatie ook. De app toont na de deadline het
  aanbod helemaal niet, dus daar speelt dit niet.

### Limieten

- Max **X** items per bestelling (`maxItemsPerOrder`) waarvan max **Y** broodje van
  de week (`maxWeeklySpecialPerOrder`), met **X > Y**. Instelbaar in het admin-paneel;
  hoeft niet wekelijks te wijzigen.
- **Een reservatie is aanpasbaar zolang het bestelvenster open is**: broodjes
  erbij, eraf of andere, binnen dezelfde limieten als een nieuwe bestelling. De
  eigen reservatie telt daarbij mee als vrije voorraad, zodat wie de laatste twee
  van een broodje heeft die kan houden terwijl hij er iets bij neemt. Aanpassen
  naar nul broodjes kan niet; dat is annuleren. Tot september 2026 kon je enkel
  annuleren en opnieuw bestellen, en dan was je je broodjes kwijt als iemand
  anders er intussen de laatste van nam. De VTK-app heeft die knop nog niet; de
  logica (`updateOrder`) staat al klaar voor een app-route.
- Eén bestelling per persoon per sessie (DB-uniek). **Annuleren = verwijderen** van de
  bestelling (geeft voorraad + het uniek-slot vrij, zodat opnieuw bestellen kan vóór
  de deadline). Er wordt dus geen annulatie-historiek bijgehouden: enkel no-shows.

### Laat annuleren: vrijgeven voor overname (oktober 2026)

- **Na de deadline wist annuleren niets meer, het geeft vrij.** Om 10:30 wordt de
  turflijst gemaakt en worden de broodjes gesmeerd; een broodje dat dan nog
  verdwijnt, ligt toch in de koelkast. Wie na de deadline op "Annuleren" drukt,
  krijgt daarom eerst de waarschuwing: *"De deadline is verstreken en je broodje
  wordt al gemaakt. Als je nu annuleert, wordt je broodje vrijgegeven voor
  overname. Neemt iemand anders je broodje over, dan vervalt je bestelling
  zonder gevolgen. Blijft het broodje aan het einde van de afhaal over, dan telt
  dit als een no-show."* (`releaseOrder`).
- **Vrijgeven gaat per broodje.** In die dialoog kies je hoeveel van elk broodje
  je vrijgeeft; standaard alles. Wie er een van twee niet meer wil, houdt het
  andere gewoon en haalt het op, in plaats van alles vrij te geven en er een
  terug te nemen.
- **Twee voorraden, zoals in de koelkast.** De lijnen van een bestelling zijn wat
  van de student is; vrijgegeven broodjes staan apart (`TheokotOrderRelease`) en
  zijn van niemand. Ze hangen enkel aan de bestelling van wie ze vrijgaf, om te
  weten bij wie de no-show hoort. Een aparte tabel en geen teller op de lijn,
  omdat de balie, de bonnetjes, de statistieken, de app en het account allemaal
  "de lijnen" lezen als "wat van deze persoon is"; zo hoeven enkel de voorraad
  (`usageForSessionItems`) en de turflijst te weten dat er nog vrijgegeven
  broodjes liggen.
- **Overnemen kan iedereen, ook wie vrijgaf, en enkel online, per broodje**, tot
  het einde van de afhaal (`inTakeoverWindow`). Op `/theokot` verschijnt een
  kaart "Vrijgekomen broodjes"; één klik neemt één stuk over
  (`takeOverSandwich`). Er is bewust **geen aparte knop "toch zelf ophalen"**:
  wie zijn broodje terug wil, neemt het over zoals iedereen, en dan eerst het
  zijne. Anders komt het stuk van de **oudste vrijgave** (wie het eerst
  annuleerde, is het eerst verlost). Het gaat bij de eigen reservatie van die
  dag of wordt er een, aan de prijs van nu en binnen dezelfde limieten. Een ban
  houdt overnemen tegen. Bewust geen losse verkoop van broodjes aan de balie:
  dat zou een tweede kassaweg naast de bestellingen vragen. (Een drankje of een
  ander los bedrag op de SumUp kan wel; zie "Afhaalbalie: betalen met SumUp".)
- **De balie geeft enkel mee wat op je naam staat.** Vrijgegeven broodjes staan
  aan de balie vermeld maar gaan niet mee en worden niet aangerekend; een
  bestelling die helemaal vrijgegeven is, kan niet als opgehaald gemarkeerd
  worden. Daardoor kan wat de balie toont niet meer veranderen terwijl de
  student er staat: een overname raakt enkel de vrijgegeven broodjes.
- **Terugnemen kan tot je ophaalt.** Na het ophalen kan er niets meer bij je
  bestelling, dus ook geen eigen vrijgegeven broodje. Wat dan nog vrij staat,
  blijft voor anderen beschikbaar en wordt anders een no-show. Bewust zo: een
  opgehaalde bestelling is betaald en verandert niet meer. Het scherm, de
  overnamemail en de balie zeggen dat ook, zodat niemand erin loopt.
- **Een overgenomen broodje gaat nooit in de doos van de grocomeet.** Die is na
  de deadline al ingepakt; het broodje ligt aan de balie. Een bestelling die
  na de deadline een broodje kreeg (`takenOverAt`) of iets vrijgaf, laat
  `linkGrocomeetOrders` daarom liggen.
- **De voorraad verandert nooit.** Een overname schuift één stuk van de
  vrijgave naar een bestelling. De turflijst en `usageForSessionItems` tellen
  vrijgegeven broodjes mee en tonen dus hetzelfde getal; de keuken merkt er
  niets van.
- **No-show of niet.** Is het laatste vrijgegeven stuk overgenomen en staat er
  niets anders meer op de bestelling, dan verdwijnt ze en is er niets meer om
  niet op te halen. Wat bij het sluiten van de afhaal nog vrij staat, is een
  no-show voor wie het vrijgaf (`settleLeftoverReleases`):
  - Haalde die niets op, dan gaan de broodjes terug op de lijnen en wordt de
    bestelling een gewone `NO_SHOW`, met mail en tellend voor een ban.
  - Haalde die zijn eigen deel wel op (bv. één broodje teruggenomen), dan blijft
    de bestelling opgehaald, want dat deel is betaald, en krijgt ze
    `releaseNoShowAt`. Dat telt overal mee als no-show (`NO_SHOW_WHERE`): de
    ban, de mail, de lijst bij Bans & no-shows en "er liep iets mis". Corrigeren
    naar opgehaald wist die markering.
  - **De no-showmail zegt waarom.** Wie alles vrijgaf, of zijn eigen deel wel
    ophaalde, krijgt "je vrijgegeven broodjes werden niet overgenomen" en niet
    "je bestelling werd niet opgehaald": die kwam wel of annuleerde, en de
    gewone mail zou betwist worden. Wie ook zijn eigen broodjes liet liggen,
    krijgt de gewone. Beide staan op /admin/it/flows.
  - Een vrijgegeven broodje dat bleef liggen bij een opgehaalde bestelling, kan
    na het sluiten niet meer als laattijdig opgehaald geboekt worden. Een
    no-show die helemaal uit vrijgegeven broodjes bestond, wel: dan telt ze
    niet meer, zoals elke laattijdige afhaling.
  - Het overzicht en de statistieken tellen beide soorten als no-show; een
    helemaal vrijgegeven bestelling staat niet bij "nog op te halen".
- Wie vrijgaf, krijgt per broodje dat een ander overnam een mail met wat er nog
  openstaat (`orderTakenOverMail`); niet wanneer hij er zelf een terugneemt.
- Niet voor een bestelling in de doos van de grocomeet: die ligt niet aan de
  balie en is al ingepakt. Ook niet wanneer er al bonnetjes op afgeboekt zijn.
- **De VTK-app kent dit nog niet.** Na de deadline toont de app geen
  annuleerknop (zoals voorheen) en geen vrijgekomen broodjes. Een bestelling
  die helemaal vrijgegeven is, toont de app niet meer, en er vertrekt geen
  pushbericht "je broodje ligt klaar" voor; de foutcodes staan niet in
  `AppTheokotErrorCode`.

### Afhalen

- **Afhaalpagina** (recht `theokot.pickup`): baliemedewerker geeft het **r-nummer** in of
  **scant de studentenkaart**, ziet de bestelling + totaal te betalen, en drukt op
  **"opgehaald"**. Daarna kan die bestelling geen tweede keer opgehaald worden. Bestaat in
  twee vormen die dezelfde component delen: in het admin-paneel
  (`/admin/theokot/afhalen`) én als **losstaande pagina buiten admin**
  (`/theokot/balie`) voor shifters die enkel de balie mogen bedienen (geen andere
  admin-toegang), en voor de gekoppelde balie-pc (zie "Afhaalbalie: de balie-pc").
- De **studenten-reservatiepagina** leeft op `/theokot` (aliassen `/shop` en
  `/info/theokot` sturen ernaartoe) en heeft een eigen tab in de hoofdnavigatie.
- **Openingsuren** (startpagina) staan samen onder Admin → Openingsuren. Theokot,
  Cursusdienst en Fakbar zien daar elk alleen hun eigen kaart.
- **Kaartscanner**: de scanner werkt als toetsenbord en tikt `serial;cardAppId` + Enter.
  Eén invoerveld verwerkt beide: bevat de invoer een `;` dan gaat ze naar de KU Leuven
  `idverification`-API (`lib/kul-card.ts`) die een r-nummer teruggeeft; anders wordt de
  invoer als r-nummer of naam behandeld. Credentials (`KUL_CARD_*`) staan los van de OIDC-login (zie README).
- **Zoeken op naam kan ook, maar enkel onder wie vandaag besteld heeft.** Wat geen
  kaart en geen pas is en niet op een r-nummer lijkt (`r0123456`, `R0123456` of de
  zeven cijfers), is een naam (`lib/theokotPickupQuery.ts`). Elk woord moet in de
  naam of het r-nummer voorkomen. Passen er meerdere mensen, dan kiest de shifter
  uit een lijst; past er één, dan volgt meteen de bestelling. De beperking tot de
  bestellingen van vandaag is bewust: aan de balie is dat de enige vraag, het houdt
  de lijst kort, en een shifter met enkel `theokot.pickup` kan zo niet door het
  hele ledenbestand bladeren.
- **De balie werkt zonder KU Leuven.** Naam en r-nummer raken de kaartcontrole
  niet aan en eindigen op dezelfde opzoeking (`pickupForUser`), met dezelfde
  prijzen, bonnetjes en "opgehaald"-knop. Ligt de kaartcontrole eruit, dan zegt de
  foutmelding dat ook, en wat de shifter intikt terwijl een scan nog loopt, blijft
  staan.
- **De kaartcontrole kan via de relay van de cursusdienst.** KU Leuven dropt
  verkeer van ons server-adres naar hun net (hetzelfde blok waarvoor de
  cursusdienst zijn relay bouwde). `KUL_CARD_RELAY_URL` en `KUL_CARD_RELAY_SECRET`
  zetten ze aan, met dezelfde waarden als daar: het is dezelfde relay en hetzelfde
  protocol (relay-secret in `Authorization`, onze KU Leuven-credentials in
  `X-Kul-Authorization`, dus de relay bewaart ze niet). Leeg is rechtstreeks. Dit
  geldt voor elke kaartlezer, want de deur, de fakscanner en de ticketscanner gaan
  langs dezelfde `lib/kul-card.ts`.
- **Scannen werkt overal op de balie, niet enkel in het veld.** Na een klik op
  "Opgehaald" stond de focus op die knop, en scande de volgende student in het
  niets. Elke gewone toets op de pagina zet nu eerst de focus in het scanveld
  (`lib/scannerFocus.ts`). Niet voor sneltoetsen, Tab, Enter, spatie en de
  pijltjes (die horen bij de knop met de focus), en niet terwijl er een
  bevestigingsvenster open staat.
- **Afhaaluren** (default **12:00–16:00**, per dag aanpasbaar) zijn NIET dezelfde als de
  **openingsuren van Theokot** op de startpagina (default ma–vr **10:30–18:00**). De
  r-nummerpagina werkt ook vóór 12:00.

### No-shows & bans

- Een bestelling telt pas als **no-show** vanaf **15 min na sluitingstijd**
  (`noShowGraceMinutes`). Verwerking gebeurt door de **`background-worker`** uit
  `infra/docker-compose.yml`, die elke vijf minuten
  `POST /api/background/maintenance` klopt en daar `processDueNoShows` draait.
  Idempotent via `TheokotSession.processedAt`.
- Bij een no-show krijgt de student een **waarschuwingsmail** (`lib/mail.ts`,
  nodemailer/SMTP; logt enkel wanneer SMTP niet geconfigureerd is).
- Na **X** no-shows (`noShowThreshold`) volgt een **ban** van **Y** dagen
  (`banDurationDays`): tijdens de ban kan de persoon niets bestellen, daarna weer wel.
  No-shows worden geteld **sinds het einde van de laatste ban**, zodat iemand na een
  ban met een schone lei begint en niet meteen opnieuw geband wordt.
- Bans en no-show-historiek zijn zichtbaar en **corrigeerbaar** in het admin-paneel
  (`/admin/theokot/bans`). Een correctie kan meteen de actieve ban opheffen.
- **De verwerking kan gepauzeerd worden** (`noShowPaused` in de instellingen), en
  een **verkoopdag kan als "er liep iets mis" aangeduid worden** (knop op
  `/admin/theokot/overzicht`, `TheokotSession.noShowsWaivedAt`). In beide gevallen:
  - **De bestelling blijft als niet opgehaald geboekt.** De cijfers (opbrengst,
    wat er overbleef) horen te kloppen, ook op een dag waar iets misliep.
  - **Geen mail, geen ban, en ook later niet meetellen.** Zo'n no-show krijgt
    `TheokotOrder.noShowWaivedAt`, en de ban-telling slaat die over. Bewust niet
    "de verwerking laten liggen tot de pauze voorbij is": dan vertrokken bij het
    hervatten alle mails van de hele pauze tegelijk, voor dagen die iedereen al
    vergeten is.
  - **Achteraf aanduiden kan, maar een mail haal je niet terug.** Was de dag al
    verwerkt, dan telt de knop elke lopende automatische ban opnieuw zonder die
    dag; zakt iemand onder de drempel, dan valt de ban weg (einddatum naar nu,
    zoals bij opheffen). Een ban die de beheerder zelf uitsprak, blijft staan: die
    had een eigen reden. De bevestiging zegt dat de mails al vertrokken zijn.
  - Lopende bans blijven lopen tijdens een pauze. Pauzeren is "geen nieuwe
    gevolgen", niet "vergeven".

### Afsluiten, verwijderen en te weinig broodjes

Vijf keuzes die in september 2026 gemaakt zijn, nadat een doorlichting ze als
open vragen opleverde (`docs/theokot-broodjes-audit-2026-09-21.md`).

- **Afsluiten en verwijderen zijn twee verschillende dingen.**
  - **"Afhaalronde afsluiten"** is voor de verkoper die klaar is. De afhaal is
    voorbij (`pickupEnd` op nu), er kan niets meer bijbesteld of geannuleerd
    worden, en de no-show-klok loopt vanaf daar: een kwartier later telt wat er
    niet opgehaald is als niet opgehaald, precies zoals bij een dag die uitloopt.
    Wat daarna toch nog uitgedeeld wordt, zet de balie op opgehaald.
  - **"Verkoopdag verwijderen"** is voor de dag die niet doorgaat. De dag gaat weg
    met haar aanbod en haar bestellingen, en iedereen die besteld had krijgt een
    mail. Dat kan enkel zolang er niets afgehaald is en er geen bonnetjes op
    afgeboekt zijn: die zijn echt gebeurd en komen niet terug.
  - **Afsluiten raakt `isOpen` bewust niet aan.** Dat vinkje betekent elders "die
    dag gaat door": `syncMeetingReservations` maakt elke grocomeet- en
    bureaureservatie van een dag die niet open staat ongeldig, met een mail. Zou
    afsluiten dat vinkje omzetten, dan werd de vergadering van die middag
    geannuleerd op het moment dat de balie afrondt. Het formulier zegt daarom nu
    ook uit wat het vinkje betekent en waar de knop voor dient.
- **Een broodje mag ook na sluitingstijd nog over de toog.** De balie toont een
  bestelling die als niet-opgehaald geboekt staat gewoon, met de melding dat ze
  laattijdig is en een knop "toch nog uitgedeeld". Ze krijgt dan de notitie
  "Laattijdig afgehaald aan de balie" en telt niet meer mee als no-show. De
  beheerder beslist dat zelf: er staat wel eens iemand een kwartier na sluiting,
  en wat overblijft wordt soms meteen uitgedeeld. Een ban die al uitgesproken
  was, blijft staan; die hef je op bij Bans & no-shows.
- **Medewerkersbonnetjes betalen exact één broodje**: het duurste uit de
  bestelling. Geen opleg, geen geld terug. De balie toont daardoor "nog te
  betalen" en moet zelf niets meer aftrekken. Bonnetjes kunnen ook nog bij een
  laattijdige afhaling.
  - **Wat dat broodje kost, volgt zijn prijs: een half bonnetje per 60 cent,**
    afgerond op het dichtste halve (`sandwichVoucherCost` in `lib/theokot.ts`).
    €2,30 en €2,60 zijn twee bonnetjes, €3,00 tweeënhalf; de grenzen liggen op
    €2,10 en €2,70. Tot oktober 2026 was het vast twee, wat een duur broodje
    goedkoper maakte dan een goedkoop. De 60 cent staat in de Theokot-instellingen
    (`voucherHalfCents`); een broodje met een prijs kost minstens een half.
  - **Het saldo kan daardoor op een half eindigen**, en `rewardPaid` en
    `TheokotVoucherRedemption.amount` zijn kommagetallen. Nooit fijner dan een
    half: dat is exact in een double, dus de optelling en de voorwaardelijke
    update op `rewardPaid` blijven kloppen. Afboekingen van voor de wijziging
    blijven op 2 staan; dat is wat ze toen kostten.
  - **Fysiek gaan er enkel hele bonnetjes mee.** Een half bestaat niet op
    papier. Uitbetalen bij de shiften (`/api/shift/reward`) en de toog in de app
    (`redeemVouchers`) aanvaarden daarom enkel gehele aantallen, tot het hele
    deel van het saldo; het half blijft openstaan voor de afhaalbalie.
  - **De server rekent de prijs opnieuw uit bij het afboeken.** De prijs van een
    gereserveerde bestelling kan nog wijzigen (`repriceReservedOrders`), en de
    instelling ook. Wijkt de prijs af van wat de balie de student gezegd heeft,
    dan boekt ze niets af en vraagt ze opnieuw op te zoeken, in plaats van stil
    een ander bedrag.
- **Praesidium verdient geen bonnetjes met zijn shiften** (september 2026).
  Een shift levert niets op wanneer je in het werkingsjaar van die shift in een
  post met `Group.type = PRAESIDIUM` zat; werkgroepen tellen niet mee. De shift
  telt wel gewoon mee: de ranglijst, het aantal gedane shiften en de
  inschrijving blijven zoals ze waren, enkel de bonnetjes vallen weg.
  - **Per shift, niet per persoon.** Het jaar komt van het begin van de shift
    (`workingYearOf`, kantelt op 15 juli). Wie in 26-27 praesidium is, houdt wat
    hij in 25-26 verdiende, en verdient in 27-28 gewoon weer. `currentWorkingYear`
    is daar niet bruikbaar: die klemt alles van voor 15 juli 2026 op 2026, en dan
    telt een shift van maart 2026 als praesidiumshift.
  - **Uitgeven mag.** Wat een praesidiumlid verdiende voor hij praesidium werd,
    mag hij aan de afhaalbalie en aan de toog uitgeven. De eerdere weigering
    ("Praesidium betaalt in Theokot niet met online bonnetjes", 28 september)
    is daarmee weg: het verdienen tegenhouden is wat de kring wou, en een
    blokkade op het uitgeven hield ook bonnetjes vast die hij eerlijk verdiend
    had.
  - **Uitgerekend, niet bewaard.** Er is geen kolom: `earnedShiftReward`
    (`lib/shift/rewards.ts`) rekent het telkens uit de lidmaatschappen
    (`praesidiumYears` in `lib/shift/voucherEligibility.ts`), overal waar een
    saldo, een openstaand bedrag of een verdiende beloning getoond of
    afgeboekt wordt: het saldo in de app, de afhaalbalie, de afboeking
    (`allocateUserShiftReward`), het beheerscherm Bonnetjes, de shiftlijsten en
    de herinneringsmail. Wie laat in een post gezet wordt, verliest dus meteen
    de openstaande bonnetjes van zijn shiften van dat jaar, en wie eruit
    gehaald wordt, krijgt ze terug. Dat gold bij de invoering ook voor de
    shiften die dit werkingsjaar al voorbij waren: die bonnetjes vielen weg.
  - **Wat al gebeurd is, blijft.** Een bonnetje dat al uitbetaald of uitgegeven
    werd, wordt niet teruggedraaid; in het beheerscherm telt het als toegekend.
  - Wat blijft tonen wat een shift "waard" is: de publieke shiftkaarten op de
    homepage. Dat is het aanbod voor iedereen, niet wat één kijker verdient.
  - **Op /shift staan ze grijs, niet weg** (oktober 2026). De agenda en het
    detailvenster tonen wat de shift de kijker oplevert. Voor een praesidiumlid
    verdwenen de bonnetjes daar gewoon en stond er "0 bonnetjes", terwijl
    /admin/shiften de beloning van de shift toont. De verantwoordelijke van
    Cursusdienst las dat als "cudi-shiften leveren niemand bonnetjes op". Nu
    staat de waarde er grijs bij, met "maar als praesidiumlid verdien je er
    geen" in de tooltip en het detailvenster (`withheldReward` uit
    `lib/shift/lists.ts`). De regel zelf verandert niet.
- **Het aanbod van een dag mag onder het aantal dat al besteld is, en er wordt
  niets automatisch geschrapt.** Er valt een plateau of de bakker levert minder,
  en dan moet dat in het systeem kunnen. Wat er dan gebeurt:
  - De aanbod-editor toont per broodje hoeveel er al besteld zijn en hoeveel er
    te veel zijn, en opslaan vraagt een bevestiging die dat zegt.
  - **Wie zijn broodje verliest, kiest een mens.** Automatisch de laatst
    geplaatste bestellingen schrappen is overwogen en afgewezen: het treft soms
    de verkeerde, en het gebeurt onomkeerbaar op het moment dat iemand een getal
    aanpast. Onder de verkoopdag staat daarom de lijst met bestellingen, met per
    bestelling een schrapknop.
  - **Schrappen is wissen**, net zoals wanneer de student zelf annuleert: de
    broodjes komen vrij en het bestelslot van die dag komt vrij, zodat er iemand
    anders kan reserveren. De student krijgt er een mail over.
- **De status "Geannuleerd" bestaat niet meer als correctie.** Ze stond in het
  keuzelijstje bij Bans & no-shows en zette enkel het woord om: de bestellijnen
  bleven staan, dus de broodjes bleven van de voorraad af en die student kon die
  dag niets nieuws bestellen. Twee knoppen die "annuleren" heten en iets anders
  doen, is er één te veel. Corrigeren gaat nu over opgehaald, niet opgehaald en
  gereserveerd; een bestelling echt weghalen doe je bij de verkoopdag zelf.

### Een voorbije dag wissen, en "Er liep iets mis" terugdraaien

Twee keuzes uit september 2026, toen testdagen van voor de lancering de
statistieken scheeftrokken en "Er liep iets mis" per ongeluk aangeduid werd.

- **Een voorbije verkoopdag kan gewist worden, ook met opgehaalde broodjes**
  ("Verkoopdag wissen" op Overzicht per dag, `purgeFinishedSession`). Dat is iets
  anders dan "Verkoopdag verwijderen" (een dag die niet doorgaat, met mail):
  - Enkel wanneer de afhaal voorbij is; een komende dag verwijder je nog altijd
    op de gewone manier.
  - Er vertrekt geen mail: niemand staat nog voor een gesloten deur.
  - Eerst tellen de no-shows van die dag niet meer mee, zoals bij "Er liep iets
    mis", zodat een automatische ban die op die dag steunde kan wegvallen.
  - Afgeboekte bonnetjes blijven uitgegeven. Het saldo komt uit de shiften
    (`rewardPaid`), niet uit `TheokotVoucherRedemption`; enkel de regel in de
    historiek van de app verdwijnt.
  - Een vlag "telt niet mee in de statistieken" is overwogen en afgewezen: een
    testdag hoort ook niet in de historiek, het overzicht en de no-show-telling,
    en een vlag die elke query moet onthouden, wordt ergens vergeten.
- **"Er liep iets mis" kan teruggedraaid worden**, alsof de dag nooit aangeduid
  was (`unwaiveSessionNoShows`):
  - Een automatische ban die de aanduiding ophief, gaat opnieuw in tot haar
    oorspronkelijke einddatum (start plus `banDurationDays`).
  - Wie door de aanduiding geen no-showmail kreeg, krijgt ze alsnog, en wie
    daardoor de drempel haalt, krijgt een ban. De bevestiging zegt hoeveel
    mails er vertrekken. Staat de verwerking gepauzeerd, dan blijven die
    no-shows net als tijdens elke pauze buiten beschouwing.
  - Een no-show die al vóór de aanduiding niet meetelde, blijft zo: enkel wat de
    aanduiding zelf wegnam, komt terug.

### Afhaalbalie: suggesties en automatisch op afgehaald

- **Tijdens het tikken verschijnen suggesties**: wie vandaag besteld heeft en op
  de naam of het r-nummer past, met erbij of die al opgehaald heeft. Dezelfde
  grens als de naamzoekopdracht (enkel wie vandaag een bestelling heeft), zodat
  een shifter met enkel `theokot.pickup` niet door het ledenbestand kan
  bladeren. Wat de kaartlezer of een QR-lezer tikt, krijgt geen suggesties: dat
  eindigt op een Enter en zoekt zelf.
- **"Automatisch op afgehaald zetten"** (`autoPickup`, standaard uit): zodra de
  student gevonden is, langs welke weg ook, staat een gewone reservatie meteen
  op opgehaald. Aan een drukke balie scheelt dat een klik per broodje.
  - **Geen automatische pop-up voor digitale bonnetjes** (december 2026). Een
    venster dat bij elke student met een digitaal saldo open sprong, werd door
    shifters geregeld verward met betalen met fysieke plastieken gele
    bonnetjes (muntjes), waardoor studenten twee keer betaalden. Digitale
    bonnetjes staan daarom achter een knop op de bestelling (ook wanneer ze al
    op opgehaald staat, zolang de dag niet afgesloten is en er geen
    kaartbetaling loopt), met een expliciete waarschuwing in het
    bevestigingsvenster.
  - **Een laattijdige bestelling blijft een klik.** Die kreeg al een no-show; ze
    alsnog uitdelen is een bewuste keuze.
  - **Een foute match is meteen te herstellen**: "Ongedaan maken" zet de
    bestelling terug op gereserveerd. Smal gehouden, want een shifter heeft geen
    `theokot.manage`: enkel een afhaling die hij zelf registreerde, binnen een
    kwartier, en niet meer eens de dag verwerkt is.

### Afhaalbalie: de balie-pc

De broodjes gaan over de toog aan een pc in de Theokot, bediend door shifters
die geen `theokot.pickup` hebben. Tot november 2026 logde een Theokotter daar in
met zijn eigen account (hij had de pc al eerder nodig om te zien hoeveel
broodjes er gesmeerd moesten worden), en daarna stond zijn hele account open
voor wie achter de balie stond: profiel, admin, en bij aanmelden via KU Leuven
mogelijk ook die sessie in de browser.

- **De pc wordt één keer gekoppeld, niet elke dag aangemeld**
  (`TheokotCounterDevice`, `lib/theokotCounter-server.ts`). Een Theokotter opent
  `/theokot/balie/koppelen` op de pc zelf; de browser krijgt een cookie en zijn
  account wordt daar meteen uitgelogd. Vanaf dan opent die pc de balie, het
  overzicht per dag en de lijst bestelde broodjes zonder dat er iemand
  ingelogd is. Voor de rest van de site is ze een bezoeker zonder account.
  Ontkoppelen staat bij Theokot › Instellingen.
- **Geen gedeeld theokotpc-account.** Dat kon (accounts met een wachtwoord
  bestaan), maar het is een nep-lid dat door de onboarding moet, het wachtwoord
  werkt van op elke computer en gaat rond, en het opent de hele admin van wie
  het recht heeft. De koppeling werkt enkel in die ene browser en opent enkel
  de balie.
- **Geen app om te installeren.** Een app moet zelf ook inloggen en lost dus
  niets op; het blijft de website in de browser van die pc.
- **Shifters melden zich niet aan.** Wat de pc doet, staat op naam van de pc
  (`pickedUpByDeviceId`, `processedByDeviceId`, en in de auditlog als
  "Balie-pc: ..."). "Ongedaan maken" werkt op de pc voor wat de pc registreerde,
  binnen hetzelfde kwartier; een afhaling van een ingelogde Theokotter draait de
  pc niet terug, en omgekeerd.
- **Een ingelogd account met `theokot.pickup` gaat voor.** Logt een Theokotter
  zich op de balie-pc toch in, dan staat wat hij afhaalt op zijn naam, en de
  balie zegt dat hij ingelogd is met een knop om uit te loggen zonder de balie
  te verlaten. Een account zonder dat recht (een shifter die zijn shiften
  bekeek) houdt de pc niet tegen.
- **Op de balie-pc nooit de cijfers van `theokot.manage`.** Het overzicht per
  dag toont er de lijsten, zoals voor een shifter, ook als er een Theokotter
  ingelogd is: het geld en de knoppen staan in de admin.

### Afhaalbalie: betalen met SumUp

Een Chrome-extensie las het bedrag uit de HTML van de balie en zette het met de
Cloud API van SumUp op een Solo, met de API-sleutel in de opslag van Chrome op
een gedeelde pc. Dat zit nu in de site zelf (`lib/sumup`,
`lib/theokotCardPayment-server.ts`).

- **De Solo hangt aan de balie-pc, niet aan een verkoopdag**
  (`TheokotCounterDevice.sumupReaderId`). Een verkoopdag duurt één dag; de Solo
  ligt elke dag naast dezelfde pc. Op een andere computer, ook met een
  ingelogde Theokotter, is er dus geen kaartknop.
- **Bij een bestelling komt op de Solo wat er nog te betalen is**: de
  bestelwaarde min het broodje van de bonnetjes, door de server uitgerekend.
  De shifter kiest dat bedrag niet.
- **De balie is het toetsenbord van de Solo** (november 2026). Het
  aanraakscherm van de Solo werkt niet, dus wat een shifter daar vroeger
  intikte, gebeurt nu in **de SumUp-kassa naast de balie** (`SumUpKassa`): één
  vast paneel rechts, met een ticket. Staat er links een student met iets te
  betalen, dan staat zijn bestelling op het ticket ("Voor Arthur Claes"), en
  wat erbij komt (een drankje) gaat samen met de bestelling op de Solo. Zonder
  student is het ticket een **los bedrag**. Eén paneel en één knop "Naar de
  SumUp sturen", geen betaalknop per bestelling plus een apart paneel: uit tien
  ontwerpen koos Theokot deze kassa met tegels.
  - Iets erbij gaat in één tik: een **knop met prijs** (worstenbroodje, 1,50)
    of een **bedragtegel** zet de regel meteen op het ticket. Een **knop zonder
    prijs** (snack) kiest eerst de naam; de bedragtegel daarna voegt die naam
    met dat bedrag toe. Twee keer worstenbroodje wordt één regel
    "2× worstenbroodje"; een regel gaat er met een kruisje weer af.
  - **Theokot zet de tegels zelf** in Instellingen (`theokot.cardTiles`,
    `lib/theokotCardTiles.ts`): de bedragen, en de knoppen voor waarvoor.
    **Een knop mag een prijs hebben, maar moet niet.** Zonder instelling staan
    er vijf bedragen en geen knoppen: wat Theokot verkoopt en wat het kost,
    staat niet in de code.
  - **Sneltoetsen op de kassa** (`lib/theokotCardShortcuts.ts`): `Alt+1` t.e.m.
    `Alt+9` klikt de eerste negen productknoppen en bedragtegels (op `event.code`
    zodat Belgisch AZERTY en macOS werken, en zonder `AltGr`), `Space` stuurt
    het ticket naar de SumUp (ook vanuit het lege scanveld, maar niet tijdens
    het tikken van een naam of op een gefocuste knop), en `Escape` breekt een
    lopende betaling af. Geen enkele sneltoets botst met de kaart- of QR-scanner.
  - "Ander…" en "anders…" openen een veld voor wat niet op een tegel staat.
  - Een betaling die op de Solo staat, blijft in de kassa staan tot ze
    afgelopen is, ook wanneer de shifter links al de volgende student zoekt.
    Onderaan staat **"Vandaag op de SumUp"**: de laatste zes betalingen op deze
    Solo, zodat de shifter ziet dat de vorige binnen is.

  De namen op het ticket gaan als notitie ("2× cola, koffie") mee naar de
  betaling, blijven bij ons en gaan niet naar SumUp. Nooit meer dan € 100
  (`CARD_PAYMENT_MAX_CENTS`): wie 250 tikt voor 2,50, krijgt een fout en geen
  betaalverzoek. Het overzicht per dag toont de bijbestelling bij de bestelling
  en de losse bedragen apart.
- **Broodjes blijven langs een bestelling gaan.** Het losse bedrag is voor wat
  er naast de broodjes over de toog gaat. Een vrijgegeven broodje neemt een
  student nog altijd online over (zie hierboven bij het overnemen).
- **De uitkomst komt enkel uit de Transactions-API van SumUp.** De melding die
  SumUp naar `/api/sumup/solo` stuurt, is niet ondertekend en zegt dus enkel
  "kijk eens"; de balie vraagt daarnaast zelf om de twee seconden. Een
  geslaagde betaling met een ander bedrag telt niet als betaald.
- **Betalen en ophalen blijven twee dingen.** Een kaartbetaling zet een
  bestelling niet op opgehaald, en opgehaald zegt niets over hoe er betaald
  werd. Het overzicht per dag toont "kaart" bij wie zo betaalde.
- **SumUp blijft de bron voor het geld.** `TheokotCardPayment` is er voor de
  balie; /admin/inkomsten leest de export van SumUp zoals voordien. Bij SumUp
  staat enkel "Theokot afhaalbalie" met de datum, geen naam of r-nummer; de
  bestelling zit in `foreign_transaction_id`.
- **De API-sleutel verlaat de server nooit.** Hij staat versleuteld in
  `theokot.sumup` en het scherm toont enkel hoe hij eindigt. Met die sleutel kan
  je op het SumUp-account terugbetalen; wie Theokot beheert (`theokot.manage`),
  stelt hem in, zoals de extensie dat ook aan Theokot liet. Een nieuwe sleutel
  wordt pas bewaard wanneer SumUp hem aanvaardt.

### Overzicht per dag en de historiek

`/admin/theokot/overzicht` toont per verkoopdag wie nog moet komen, wie al
opgehaald heeft (uur en door wie) en wie niet kwam. Aan de balie zie je enkel de
persoon voor je; hier de hele dag. Een shifter (`theokot.pickup`) ziet de lijsten;
wie Theokot beheert, ziet ook het geld en de historiek van alle verkoopdagen.

- **Opbrengst is wat opgehaald werd**, niet wat besteld werd: een no-show brengt
  niets op.
- **"Met bonnetjes" telt mensen**, niet bonnetjes: hoeveel studenten hun
  broodje met medewerkersbonnetjes betaalden. **"Aan de balie"** is de opbrengst min wat die
  bonnetjes dekten (het duurste broodje van elke zulke bestelling, zie hierboven).

### Statistieken van de broodjes

`/admin/theokot/statistieken` (`theokot.manage`) is er om het aanbod en de
werking bij te sturen: hoeveel van welke soort je bij de bakker bestelt, op welke
dag minder, en wanneer de balie de meeste handen nodig heeft. Dezelfde
bouwstenen als de ticketstatistieken (`DailyChart`, de kengetal-tegels, de
tabellen met een balkje), zodat de twee één familie zijn. De regels staan in
`lib/theokot-stats.ts`, puur en getest.

- **Verkocht is opgehaald**, zoals op het overzicht per dag. **Besteld** is
  alles wat nog een bestelling is; een annulatie wist de bestelling en bestaat
  dus niet in de cijfers.
- **Vergaderingen (GM, bureau) spreken het aanbod aan.** Ze tellen mee voor "hoeveel
  van het aanbod raakte besteld" en "uitverkocht", niet voor de opbrengst van de
  balie. Een bestelling van een groco in de doos van de GM telt als verkocht, maar
  ook niet als opbrengst en niet als afhaalmoment.
- **Uitverkocht na** is gemeten vanaf het openen van de bestelronde tot de
  bestelling die de voorraad van die dag bereikte, in de volgorde waarin ze
  binnenkwamen, en gemiddeld over de dagen waarop de soort uitverkocht raakte.
  Een voorraad die achteraf verlaagd werd, telt zoals ze nu staat.
- **Per weekdag is een gemiddelde per verkoopdag**, geen som: er zijn niet op elke
  weekdag evenveel verkoopdagen.
- **Het blok "Opvallend" vergelijkt enkel soorten die geregeld aangeboden werden**
  (minstens drie dagen en een kwart van de verkoopdagen). Een broodje van de week
  dat twee dagen bestond, is anders meteen "het traagste".
- Boven 45 verkoopdagen tekenen de grafieken per week; per dag worden het
  streepjes.

### Turf-lijst

- Voor elke verkoopdag kan een **turf-lijst** geprint worden (`/admin/theokot/turflijst`,
  print-geoptimaliseerde HTML → browser-PDF). Per broodjesoort: **aantal gereserveerd**,
  een **lege kolom om te turven** hoeveel er al gemaakt zijn, en een **checkmark-kolom**
  om af te vinken dat alle broodjes van die soort klaar zijn.

### Scheduler-caveat

- De trigger zat eerst **in het renderproces**: een `setInterval` in
  `apps/web/instrumentation.ts`. Dat werkte zolang er precies één container was, maar het
  is precies wat je tegenhoudt wanneer je er een tweede bij wil zetten: een timer in het
  renderproces draait in élke instance, dus vanaf dat moment vertrekt elke no-show-mail
  dubbel. Hij deelde bovendien het event loop met de paginaweergaven, terwijl de kring
  daar tijdens een piek net alles van nodig heeft.
- Hij staat nu in **`background-worker`** (`infra/docker-compose.yml`), hetzelfde
  curl-patroon als elke andere periodieke taak hier. De verwerking blijft idempotent via
  `processedAt`, dus een dubbele ronde is nog altijd onschadelijk; het verschil is dat er
  nu maar één wekker is, los van hoeveel webcontainers er draaien.

### Permissies

- `theokot.manage`: sessies/aanbod, config, bericht, bans, historiek.
- `openingHours.manageOwn`: openingsurenkaart van de eigen post; daarnaast wordt
  de exacte post (THEOKOT, CURSUSDIENST of FAKBAR) server-side gecontroleerd.
- `theokot.pickup`: afhaalbalie + turf-lijst.
- Beide worden in de seed toegekend aan groep **THEOKOT**.

---

## Grocomeet en VTK Bureau: broodjes voor een vergadering

Twee terugkerende vergaderingen waar vooraf een broodje en een drankje voor besteld
wordt. Ze staan in de code als één model (`Meeting`, met `kind`), want de werking is
identiek; enkel het publiek en de beheerder verschillen.

|  | Grocomeet (GM) | VTK Bureau |
|---|---|---|
| Wie | verantwoordelijken van de posten + Groep 5 | elke student |
| Ritme (default) | wekelijks, vrijdag 12:45 | tweewekelijks, donderdag 12:40 |
| Ingang | tabje in het profielmenu (`/grocomeet`) | gedeelde link per bureau (`/bureau/<slug>`) |
| Opent | meteen; grocos bestellen weken vooruit | instelbaar per bureau (`opensAt`) |
| Geld | per persoon bijgehouden en af te vinken | enkel totalen, Onderwijs betaalt |
| Beheer | Groep 5, IT en de verantwoordelijke van Theokot (`grocomeet.manage`) | Onderwijs (`bureau.manage`) |

**Eén bureau en één grocomeet per dag.** Een bureau en een grocomeet mogen
dezelfde dag vallen, twee bureaus niet: er is maar één bureau per donderdag, en
een tweede met dezelfde dag verdeelt de inschrijvingen over twee links. De
database dwingt het af (`@@unique([kind, day])`, met `day` door een trigger uit
`startsAt`), zodat ook een dubbele klik of twee tabbladen het niet omzeilen. In
november 2026 stond op productie elk bureau van het eerste semester dubbel. Op 6
september had de planning van semester 2 de zeven dagen van semester 1 er een
tweede keer in gezet: de planner (`MeetingPlanner`) bewaart zijn selectie in
state, en die bleef na het wisselen van semestertab staan, onzichtbaar omdat de
dagen buiten de getoonde maanden vielen. Waarschijnlijk wiste diezelfde opslag
ook de bureaus van februari tot juni die op 24 augustus ingepland waren. De
planner krijgt daarom een `key` per semester, en de action weigert een dag
buiten de maanden van het semester (`DAY_OUTSIDE_SEMESTER`). De migratie `20261117180000_meeting_one_per_day` voegde ze samen in de oudste (die
met de gewone link zonder `-2`); wie op beide stond, hield zijn laatste keuze met
de herkomst van zijn eerste inschrijving. Een tweede op dezelfde dag toevoegen
of een bestaande ernaar verplaatsen geeft nu `DAY_TAKEN`; de planning slaat een
dag die al bestaat stil over.

### Waarom dit geen formulier uit de formulierenmodule is

Het lijkt een form met twee keuzevragen, maar de bestelling moet dingen doen die een
generieke `FormEntry` niet kan: broodjes van de **Theokot-voorraad** afromen, de
**prijs op het moment van bestellen** vastklikken, in een **aparte kolom op de
turflijst** verschijnen (de doos voor de vergadering), en **ongeldig worden** wanneer
het aanbod van die dag wijzigt. Dat is domeinlogica, geen formulierveld.

### Een inschrijving is geen bestelling

Het formulier is een **inschrijving** voor de vergadering; het broodje, het drankje
en (bij een bureau) de opmerking zijn wat je er optioneel bij zet. Wie opslaat met
"geen broodje" en "geen drankje" is dus ingeschreven en staat op de
aanwezigheidslijst, met een streepje in de kolommen ernaast. Dat geldt voor de
grocomeet en het bureau hetzelfde.

- **Uitschrijven gebeurt enkel met "Inschrijving annuleren".** Alles op "geen"
  zetten en opslaan is geen manier om je terug te trekken: dat is niet te
  onderscheiden van "ik kom, ik eet niets mee".
- **Waarom dit een beslissing is.** Het stond er eerst omgekeerd in: niets gekozen
  wiste je reservatie en gaf tóch de groene toast "Je bestelling is opgeslagen".
  Omdat "Geen broodje" en "Geen drankje" de voorgeselecteerde keuzes zijn, was de
  **standaardtoestand van het formulier precies de toestand die niets bewaarde**.
  Studenten schreven zich in, kregen een bevestiging, en Onderwijs zag hen nergens;
  wie enkel onderwijsfeedback wou meegeven, zag die stil verdwijnen. Een halve
  inschrijving bewaren is beter dan een bevestiging die niet klopt.
- **Aanwezigheid en geld zijn twee kolommen.** Het beheerscherm toont "X ingeschreven
  · Y met bestelling"; de totalen van Onderwijs en de schuldenlijst van de GM tellen
  enkel wie echt iets bestelde, want een inschrijving zonder bestelling kost niets.
  `hasMeetingOrder` in `lib/meetings.ts` is het ene punt waar dat onderscheid staat.

### Aanbod en het uitlijnen met de verkoopdag

- Er kan **één broodje en één drankje** per persoon per vergadering besteld worden,
  allebei optioneel: enkel een drankje (of niets) kan ook, zie hierboven.
- Het **broodje van de week** staat er nooit bij: dat blijft voor de studenten.
  Een groco kan het wel gewoon bij Theokot bestellen, zie hieronder.
- Een reservatie wordt vaak **weken vooraf** gemaakt, terwijl Theokot het aanbod van
  die week pas een week op voorhand vastlegt. Zolang die verkoopdag niet bestaat,
  komen de keuzes uit de **catalogus** (`TheokotProduct`); bestaat ze wel, dan uit het
  **aanbod van die dag**, met de resterende voorraad erbij.
- Bij elke wijziging die dat aanbod raakt (week aanmaken, aanbod van een dag
  bewerken, dag sluiten, vergadering verzetten) lijnt `syncMeetingReservations` de
  reservaties opnieuw uit. Koppelen gebeurt **op naam** (`offeringNameKey`), want de
  catalogus en het aanbod van die dag hebben verschillende id's; de naam is wat ze
  gemeen hebben en waarop een mens ze ook vergelijkt.
- Wat niet meer kan, wordt **ongeldig**: die persoon krijgt een mail én ziet het op de
  reservatiepagina en op `/account`. Er wordt niets stil geschrapt en niets stil
  vervangen door een ander broodje.
- Blijft Theokot die dag helemaal weg (geen verkoopdag aangemaakt), dan blijft de
  reservatie staan en zegt het beheerscherm dat er geen verkoopdag is. Er draait
  bewust geen wachter op "de dag nadert en er is nog steeds niets": dat zou een tweede
  scheduler vragen voor iets wat het beheer sowieso op zijn scherm ziet.

### Een groco die zelf bij Theokot bestelt

De grocomeet telt 19 mensen en er zijn 20 broodjes van de week. Zet je dat broodje
in het aanbod van de GM, dan geeft de kring zichzelf voorrang en blijft er voor de
studenten bijna niets over. Daarom staat het er niet bij. Een groco kan het wel
bestellen **zoals elke student**: bij Theokot, vanaf hetzelfde moment, met dezelfde
limieten, en enkel zolang er nog zijn. Sinds september 2026 komt zo'n bestelling
dan toch mee in de doos van de GM, zodat niemand tussen de vergadering en de balie
moet kiezen.

- **Wie**: iedereen met `grocomeet.reserve`. Dat is bewust het recht en niet "is
  ingeschreven voor die GM", ook al zit het recht via de rol `admin` bij elk lid
  van IT en Groep 5. Die gaan dus ook in de doos wanneer ze op een GM-dag bij
  Theokot bestellen. Een superadmin enkel wanneer die het recht via een rol heeft.
- **Wanneer**: enkel op een dag met een grocomeet (`TheokotOrder.grocomeetId`). Op
  een andere dag is het een gewone bestelling. Het broodje gaat altijd helemaal in
  de doos: er is geen keuze per bestelling om het toch zelf af te halen.
- **Vastgelegd bij het bestellen**, en opnieuw bij aanpassen. Komt er een GM bij of
  verhuist ze naar een andere dag, dan lijnt `linkGrocomeetOrders` de openstaande
  bestellingen van die dag opnieuw uit. Wat al afgehandeld is, schuift niet meer.
- **Turflijst**: die broodjes staan in de kolom GM, niet bij de studenten.
- **Afhalen**: er is niets af te halen. De balie toont zo'n bestelling met de
  melding dat ze in de doos zit, zonder knop om ze mee te geven of af te rekenen
  en zonder bonnetjes (dat zou ze twee keer rekenen). Er vertrekt geen pushbericht
  "je broodje ligt klaar". Na de afhaal zet de no-show-verwerking ze op opgehaald,
  dus er komt geen no-show-mail en ze telt niet voor een ban.
- **Geld**: betaald wordt bij de grocomeet, niet aan de balie. Het beheerscherm van
  de GM toont ze per vergadering onder "Zelf bij Theokot besteld" met een eigen
  vinkje voor betaald (`grocomeetPaidAt`), en ze tellen mee in het overzicht
  "Openstaand". In het overzicht per dag van Theokot staan ze apart ("In de
  GM-doos") en buiten opbrengst en kassa; in de statistieken tellen ze als
  verkocht maar niet als opbrengst van de balie.
- Een GM verwijderen laat die bestellingen bestaan, maar haalt ze uit de doos: dan
  zijn het weer gewone bestellingen, af te halen en te betalen aan de balie. De
  bevestiging zegt dat.
- De VTK-app kent de melding nog niet: bestellen via de app legt het broodje wel in
  de doos, maar de app toont het nog als af te halen aan de balie.

### Eigen aanbod (bureau zonder Theokot)

Een bureau gaat altijd door, ook wanneer Theokot geen broodjes kan voorzien. Daarom kan
het aanbod per vergadering **losgekoppeld** worden van Theokot (`useTheokot = false`):
je zet dan zelf de keuzes met hun prijs (lasagne, broodjes van een bakker). Zo'n
vergadering raakt de Theokot-voorraad niet en krijgt geen kolom op de turflijst. Een GM
kan dat ook; het is dezelfde knop.

### Big bureau: Theokot levert enkel de eerste broodjes

Soms komt er naar een bureau veel meer volk dan verwacht. Dan kan het bureau niet de
hele Theokot-voorraad opeisen: de studenten bestellen daar ook. Per bureau staat
daarom een vinkje **Big bureau** met een aantal (`Meeting.theokotLimit`): Theokot
levert de eerste zoveel broodjes, **in volgorde van inschrijven**, en de rest wordt
bewaard en door Onderwijs zelf bij een externe zaak besteld
(`MeetingReservation.external`).

- **Het moet onverwacht aan kunnen, ook wanneer er al besteld is.** Een bureau wordt
  soms pas populair nadat de link rondging. Aanzetten verdeelt de bestaande
  inschrijvingen meteen opnieuw (`rebalanceMeetingSupply`): de eersten blijven bij
  Theokot, wat boven het aantal valt, wordt extern en komt in dezelfde beweging terug
  vrij voor studenten.
- **De volgorde is die van de inschrijving** (`createdAt`), niet die van het laatste
  aanpassen: je broodje wijzigen kost je plaats niet. Wie annuleert, maakt plaats voor
  de eerstvolgende die extern stond.
- **Bij een big bureau is er voor de student nooit iets uitverkocht.** Heeft Theokot
  een broodje niet meer, dan gaat het naar de externe bestelling, ook onder het
  aantal; die plaats bij Theokot gaat dan naar de volgende. De student ziet niet of
  zijn broodje van Theokot of extern komt: het belandt hoe dan ook op het bureau.
- **Het aanbod blijft dat van Theokot.** Extern betekent enkel wie het broodje maakt.
  Een broodje dat die dag niet op het aanbod van Theokot staat, wordt ongeldig zoals
  altijd, ook wanneer het extern besteld zou worden.
- **De turflijst kent enkel de Theokot-broodjes**; de extern bestelde staan er niet
  op. Het beheerscherm toont per bureau "Extern te bestellen" met een aantal per
  broodje, en bij "Wie komt" staat per persoon of het broodje extern is. De drankjes
  veranderen niet: die blijven allemaal op de turflijst.
- **Geld**: een extern broodje zit niet in het bedrag van het bureau, want die
  rekening komt van de externe zaak, aan een prijs die de site niet kent. De totalen
  tonen het aantal apart in een kolom "Extern".
- **Uitzetten kan enkel wanneer Theokot alles kan overnemen.** Anders zou het bureau
  stil meer van de voorraad nemen dan er is. Dan blijft big bureau aan en zegt de
  melding dat je het aantal hoger zet of Theokot eerst om meer broodjes vraagt.
- Na de deadline kan het nog, maar dan werkt Theokot misschien al met de turflijst:
  het beheerscherm zegt dat je Theokot dan zelf verwittigt.

### Bureauvoorraad: Theokot maakt voor elk bureau een paar broodjes extra

Een gewoon bureau put uit dezelfde voorraad als de studenten. Zijn die er sneller
bij, dan stond elk broodje voor het bureau op "uitverkocht", terwijl Theokot voor
het bureau gerust een paar extra kan maken. Daarom maakt Theokot voor **elk** bureau
een vast aantal broodjes bovenop het aanbod van die dag: de **bureauvoorraad**
(setting `theokot.bureauStock`, op /admin/theokot/instellingen onder het
standaardaanbod).

- **Theokot beslist het aantal, niet Onderwijs.** Theokot moet ze maken. Het is één
  getal voor elk bureau, geen veld per verkoopdag of per bureau: het bureau is om de
  twee weken en het aantal verandert zelden. Wie voor één bureau veel meer volk
  verwacht, gebruikt big bureau.
- **Eerst de gewone voorraad, dan de bureauvoorraad** (`chooseBureauSupply`). Zolang
  Theokot het broodje nog heeft, hoeft het niet extra gemaakt te worden. Wie een
  broodje uit de bureauvoorraad kreeg, staat als `MeetingReservation.extra`.
- **De bureauvoorraad is niet per broodje.** Theokot maakt het broodje dat gekozen
  werd, dus elk broodje van het aanbod kan eruit komen. Het broodje van de week blijft
  zoals altijd voor de studenten.
- **Studenten merken er niets van.** Een broodje uit de bureauvoorraad gaat niet van
  hun voorraad af (`usageForSessionItems` telt het niet), maar het hangt wel aan het
  aanbod-item, dus het staat in de kolom Bureau van de turflijst. Dat is de lijst waar
  Theokot mee maakt.
- **Een lager getal schrapt niemand.** Wie al een broodje uit de bureauvoorraad heeft,
  houdt het; enkel nieuwe inschrijvingen krijgen er geen meer.
- **Niet bij een big bureau.** Daar gaat wat Theokot niet heeft al naar de externe
  bestelling; de verdeling van big bureau zet `extra` terug op false.
- **Big bureau uitzetten gebruikt de bureauvoorraad wel** (`releaseBigBureau`). Eerst
  neemt de gewone voorraad terug wat ze kan, daarna komt wat nog extern staat uit de
  bureauvoorraad, in volgorde van inschrijven. Een gewoon bureau zou die broodjes ook
  daaruit krijgen. Pas wanneer ook de bureauvoorraad op is, weigert het opslaan.
- Komt er later een gewoon broodje vrij (een student annuleert), dan blijft een
  broodje uit de bureauvoorraad toch een extra broodje, en gaat het vrijgekomen
  broodje terug naar de studenten. Dat is bewust: het bureau kreeg zijn broodje al,
  en een student die nog wil bestellen, heeft er dan een.

### Vriendjesbureau: wie een vriendje meeneemt, duidt het zelf aan

Op een vriendjesbureau (eerst op 3 december 2026) krijgen wie een vriendje meeneemt
en dat vriendje allebei iets. Een vriendje is iemand die nog nooit of maar één keer
op bureau was. Onderwijs zet het per bureau aan met het vinkje **Vriendjesbureau**
(`Meeting.friendsBureau`), en wil vooraf weten hoeveel het er moet voorzien.

- **Eén vraag, drie keuzes** bij het inschrijven: "Ik kom gewoon", "Ik neem een
  vriendje mee" of "Ik ben een vriendje van iemand" (`MeetingReservation.friendRole`,
  leeg = komt gewoon). Bewust geen koppeling tussen wie meeneemt en wie meekomt, en
  geen naam van het vriendje: IT vroeg om een gewone vraag, en een vriendje schrijft
  zich toch zelf in.
- **Enkel voor de faculteit, aan beide kanten.** Wie volgens de KU Leuven-login niet
  aan de faculteit studeert (`User.firwStudent`, de faculteitsstatus van
  "Lidmaatschap van de kring"), ziet de vraag niet maar kan zich wel gewoon
  inschrijven, met één zin waarom. De server zet het antwoord dan leeg, ook als het
  verborgen veld toch werd meegestuurd (`friendRoleFromForm`). Niet `kulStudent`:
  dat zegt enkel dat het een studentenaccount is, niet van welke faculteit.
- **"Nooit of één keer" houdt de site niet tegen.** Inschrijvingen bestaan pas sinds
  augustus 2026, en ingeschreven is niet hetzelfde als gekomen, dus een harde grens
  zou mensen weren die er recht op hebben. Het beheer toont per vriendje op hoeveel
  eerdere bureaus die ingeschreven stond (alle jaren, elke status), en markeert het
  in woorden vanaf twee. Onderwijs beslist op de avond zelf.
- **Wat ze krijgen, staat in de toelichting van het bureau**, niet in de code: het
  kan elke keer iets anders zijn.
- **Het vinkje uitzetten wist geen antwoorden.** Zonder vraag laat de action
  `friendRole` staan, en het beheer toont ze niet zolang het vinkje uit staat. Gaat
  het weer aan, dan zijn ze er terug.
- **In het beheer**: een kaart "Vriendjes" met de twee aantallen en hun som (dat is
  wat Onderwijs moet voorzien) en de namen, en bij "Per persoon" en op het
  uitdeelscherm een regel onder de naam, zodat je aan de deur ziet wie iets krijgt.

### Deadline

Aanpassen of annuleren kan tot **dezelfde deadline als voor studenten**: het moment
waarop de turflijst geprint wordt (`TheokotSession.orderCloseAt` van die dag). Is er
geen verkoopdag, dan geldt het begin van de vergadering. Er is bewust geen aparte
deadline per vergadering: twee deadlines voor hetzelfde broodje is één te veel.

### Geld

- Prijzen zijn **snapshots** op het moment van bestellen (broodje + drankje), zodat een
  prijswijziging in de catalogus een openstaande schuld niet met terugwerkende kracht
  verandert.
- Het **drankje** kost standaard €1; de lijst en de prijs staan in één setting
  (`meetings.drinks`) en gelden voor allebei de vergaderingen, want het is dezelfde koelkast.
- Bij de **GM** kan per bestelling afgevinkt worden dat er betaald is; het beheerscherm
  toont per persoon het totaal, het betaalde en het openstaande bedrag over het werkingsjaar.
- Bij het **bureau** betaalt de student niets: daar staan enkel totalen per bureau, per
  werkingsjaar en over alle bureaus heen, voor de boekhouding van Onderwijs.

### Overzicht van de GM voor de herbegroting

Groep 5 heeft voor de herbegroting nodig wat er op de grocomeets al gegeten en gedronken
is. Daarvoor heeft `/admin/grocomeet` het tabblad Overzicht, met een Excel-download
(`/api/admin/grocomeet/export`). De optelling staat in `lib/grocomeetSummary.ts`.

- **Het totaal staat vooraan**, op het scherm en als eerste blad van de Excel: dat is het
  getal dat de herbegroting vraagt. De tabellen eronder verklaren het.
- **Het beheer is vier tabbladen** (Vergaderingen, Openstaand, Overzicht, Drankjes), elk
  met een eigen adres. Het was één lange pagina waarin het overzicht onder de kalender en
  alle vergaderingen verdween.

- **Het formulier en de GM-doos staan apart**, met een totaal erbij. Wat een groco die dag
  zelf bij Theokot bestelde, gaat wel mee in de doos, maar het is een andere post: wie
  begroot, moet kunnen kiezen welke van de twee erin hoort.
- **Enkel wat al geweest is**: een vergadering telt vanaf haar beginuur. De
  bestellingen voor een GM van volgende week staan er nog niet in. Het scherm zegt hoeveel
  er nog komen.
- **Een ongeldige inschrijving telt niet**, want daar stond geen broodje tegenover. Een
  inschrijving zonder bestelling telt wel als aanwezige, maar zonder bedrag. Uit de GM-doos
  telt hetzelfde als in het geldoverzicht: open of afgegeven, geen annulering en geen
  no-show.
- **Het lopende werkingsjaar**, per semester en samen. Vorige jaren zijn niet gevraagd.
- Een product wordt **op naam** samengeteld (`offeringNameKey`), net als bij het koppelen
  aan een verkoopdag: hetzelfde broodje heeft op elke dag een ander id.

### Plannen per semester

De kalender wordt **per semester** ingevuld: bij het begin van het academiejaar voor
semester 1 en vanaf januari voor semester 2 (`semesterToPlan`). Het beheerscherm toont
die kalender vanzelf zolang er voor dat semester nog geen plan is (`MeetingPlan`); daarna
blijft ze staan om aan te passen. Een dag met bestellingen kan **niet** via de kalender
verdwijnen; die verwijder je bewust bij de vergadering zelf, waar de bevestiging zegt
hoeveel bestellingen eraan hangen.

- **Uur en plaats staan per dag**, niet één keer bovenaan. Een vergadering verhuist
  geregeld naar een ander lokaal of een ander uur, en dan hoort de kalender dat te
  kunnen zeggen in plaats van je twintig keer naar het detailscherm te sturen. De twee
  velden bovenaan zijn enkel het startpunt voor de volgende dag die je aanduidt.
- **Het voorstel hangt aan de pariteit van het ISO-weeknummer** (`WeekParity`), niet aan
  "elke tweede vanaf de start van het semester". Zo blijft een tweewekelijkse vergadering
  kloppen over de kerstvakantie heen, en het is ook hoe een agenda erover praat. Met
  "Elke week / Even weken / Oneven weken" zet je het voorstel in één klik om wanneer het
  semester net verkeerd uitkomt; welke helft het juiste is, verschilt per jaar. Dagen
  waarvoor al besteld is, blijven bij zo'n omschakeling staan.

---

### Het uitdeelscherm: een werkblad, geen paginakop

Het uitdeelscherm van een bureau of GM (`MeetingHandoutScreen.tsx`, de knop
"Volledig scherm" op de pagina van een vergadering) toont iedereen met zijn
broodje op één scherm. Eerst had het de navy kop met de gele streep van een
publieke paginakop; in november 2026 vond IT dat te zwaar voor wat een lijst
op een tv is. Het is nu in de stijl van de admin: een witte vlakte, een
lichte kopregel boven een haarlijn met de soort, de datum en het aantal
mensen, en een omrande knop Sluiten. De naam blijft het nadrukkelijkst, het
broodje staat er rustiger onder. Zet er geen navy band of gele streep terug.

## Statistieken van het VTK Bureau

Onderwijs wil zien wat een mail, een story of een affiche doet voor de
inschrijvingen van een bureau. De tab Statistieken op `/admin/bureau`
(`app/[locale]/admin/bureau/statistieken`, rekenwerk in `lib/meetingStats.ts`)
toont drie blokken: één bureau (de inschrijvingen per dag, het totaal door de
tijd en het logboek van reclamemomenten), de herkomst van dat bureau, en het
jaar met een staaf per bureau en nieuw tegenover terugkerend. Bewust niet meer:
geen richting of studiejaar, geen Umami-cijfers, niets voor de grocomeet en
geen herkomst per persoon in "Wie komt".

- **De herkomst hangt aan de inschrijving en wordt maar één keer gezet.**
  `MeetingReservation.source` en `sourceCampaign` volgen het systeem van de
  tickets (`?via=` en `?c=`, `lib/ticketing/source.ts`). Ze gaan enkel in de
  `create` van de upsert: wie later zijn broodje wijzigt via een andere link,
  verandert niet langs waar hij eerst binnenkwam.
- **"Niet gemeten" is iets anders dan "rechtstreeks".** Een inschrijving van
  voor de meting heeft `source = null` en staat apart. Een nieuwe inschrijving
  zonder herkomst in het formulier (iemand die instuurt voor de browser de
  herkomst las) wordt `direct`, zodat `null` voorbehouden blijft voor wat er
  echt niet gemeten werd.
- **Er telt wie nu ingeschreven is.** Annuleren wist de rij, dus wie zich
  uitschreef, telt nergens mee, en wie annuleert en opnieuw inschrijft via een
  andere link, krijgt de nieuwe herkomst. Geen soft delete in deze versie. Enkel
  `ACTIVE` rijen tellen, zodat het aantal gelijk is aan "Ingeschreven" op de tab
  Beheer.
- **Het totaal loopt per uur**, niet per dag: het effect van een mail zit in de
  uren erna. Staat een bureau langer dan een week open, dan per drie uur, en
  na drie weken per zes uur, zodat de lijn en haar tabel leesbaar blijven
  (`cumulativeCurve`). De sleutels zijn UTC-tijdstippen, getoond op de
  Brusselse klok, want bij de overgang naar wintertijd komt 02:00 twee keer
  voor.
- **Reclamemomenten vult Onderwijs zelf in** (`MeetingPromotion`): wanneer een
  mail vertrok of een story online kwam, optioneel met het kanaal en de naam
  van de link. De site kan die momenten niet weten, want ze gebeuren buiten de
  site, en de eerste inschrijving via een link is maar een benadering: die
  komt altijd later, en een mail die niets opleverde, heeft er geen. Ze staan
  als genummerde gestippelde lijn op het totaal, met de nummers ook in de lijst
  eronder, in de tooltip en in de tabel (een label in de grafiek zelf schuift
  over de lijn). Een aankondiging van voor het openen rekt de as naar achter
  op; een moment na nu krijgt geen lijn en geen nummer. De staven per dag
  volgen dezelfde as, zodat beide grafieken op dezelfde dag beginnen. Een
  moment ligt ten vroegste 60 dagen voor het bureau (of voor het openen) en
  ten laatste op de dag zelf: een verkeerd jaartal zou de as anders maanden
  oprekken, dus de action weigert het (`DATE_OUT_OF_RANGE`). Het kanaal mag
  ook een eigen naam zijn ("Iets anders..."), zoals in de linkbouwer.
- **Eén kleur per kanaal over de hele tab.** De reeksen (de grootste drie
  kanalen, Andere, niet gemeten) komen uit het hele jaar en gelden ook voor
  de grafiek van één bureau. Per bureau gerangschikt kreeg mail daar een
  andere kleur dan in het jaaroverzicht.
- **Terugkerend** = stond dit werkingsjaar (vanaf 15 juli, `Meeting.year`) al
  ingeschreven op een eerder bureau. Het eerste bureau van het jaar heeft dus
  enkel nieuwe mensen.
- **Een vriendjesbureau krijgt een vierde blok** (`friendsOutcome`): hoeveel er
  een vriendje meebrachten, als vriendje kwamen en gewoon kwamen, en of de
  vriendjes daarna dit werkingsjaar nog op een bureau ingeschreven stonden. Naast
  hen staan de andere mensen die op dat bureau voor het eerst dit jaar kwamen,
  want zonder vergelijking zegt "4 van de 10 kwamen terug" niets over het
  vriendjesbureau. Zolang er na dat bureau geen bureau met inschrijvingen is,
  staat er een zin in plaats van een nul. In het jaaroverzicht en in de
  keuzelijst staat "vriendjesbureau" bij de datum. Verder blijft "Bewust niet
  meer" gelden: geen richting of studiejaar.
- **"Rechtstreeks" ligt te hoog, en dat is gekend.** Wie uitgelogd binnenkomt,
  gaat langs de login; `?via=` reist mee (`landingQuery`), maar de referrer
  niet, dus wie zonder link met kanaal kwam, komt terug als `direct`. Het
  antwoord daarop is de linkbouwer (het linkicoon bij een bureau op de tab
  Beheer, dezelfde sleutels als bij de tickets via `useSourceLink`), niet meer
  code. Ook de vaste link `/bureau-inschrijving` geeft `?via=` en `?c=` door.
  De linkbouwer van een bureau opent op "Geen kanaal (gewone link)": wie
  meteen kopieert, deelt geen kanaal dat hij niet koos (bij de tickets stond
  Facebook voorgeselecteerd, en dat bleef zo).
- **De herkomst staat al in de HTML.** De bureaupagina leest `?via=` en `?c=`
  op de server (`taggedLanding`) en zet ze in het formulier, want
  `useLandingSource` is in de eerste render nog leeg. Wie instuurt voor de
  pagina klaar is met laden, telt zo toch onder zijn link.

## Lesbezoeken

Een lesbezoek is een aankondiging van een paar minuten bij het begin (of einde) van een
les: een kring, een werkgroep of een externe organisatie stelt zich kort voor aan een
volle aula. Met de faculteit Ingenieurswetenschappen is afgesproken dat **VTK Onderwijs
dit coördineert**: aanvragers contacteren professoren niet zelf. Dat is de kern van de
hele werking, en de reden dat er een systeem voor bestaat in plaats van een adresboek.

### Wat dit vervangt

Vier losse dingen, die elk een stuk van hetzelfde proces droegen:

| Was | Nu |
|---|---|
| Google Form | `/lesbezoeken`, publiek en zonder login |
| Google Sheet met acht tabbladen | `Lesbezoek`, `LesbezoekOrganisation`, `LesbezoekPeculiarity` |
| Word-sjablonen + mailmerge-extensie | mailsjablonen in `Setting`, versturen vanuit het beheer |
| Aparte React-app met een eigen `users.json` | `/admin/lesbezoeken`, achter de gewone rollen |

De statussen van de aanvraag zijn de rijkleuren van de Sheet, maar dan met een naam:
groen was goedgekeurd, rood afgekeurd, wit nog te doen. Wat daar drie kleuren waren,
zijn hier zes statussen, want "afgekeurd" betekende twee verschillende dingen (VTK
stuurde het niet door, of de professor wilde niet) en dat verschil bepaalt wat de
aanvrager te horen krijgt.

### De weg van een aanvraag

```
publiek formulier (/lesbezoeken)
  -> PENDING    VTK Onderwijs kijkt na: duplicaat? bijzonderheid? organisatie te gulzig?
  -> REJECTED   niet doorgestuurd, met reden naar de aanvrager
  -> ASKED      mail naar de professor; eventueel later een herinnering
       -> APPROVED / DECLINED, telkens teruggekoppeld naar de aanvrager
```

### Waarom de aanvraag publiek is en niet achter een login

De helft van de aanvragers is geen VTK-lid: andere kringen, studentenverenigingen en
externe organisaties dienen hier evengoed in. Die een account laten aanmaken voor één
vraag vervangt het formulier door een drempel, en de Google Form die dit vervangt had er
ook geen. De bescherming is daarom dezelfde als bij het contactformulier: een honeypot en
een snelheidslimiet per IP (ruimer dan bij contact, want één organisatie dient vaak
meerdere doelgroepen na elkaar in). Elke aanvraag komt hoe dan ook als `PENDING` binnen
en gaat nergens naartoe voor een mens ernaar gekeken heeft.

Het formulier weigert wel een aanvraag die **minder dan twee weken** op voorhand komt.
Dat is de afspraak met de faculteit, en het is een grens en geen suggestie: korter dan
dat haalt het antwoord van de professor het moment niet meer, dus een aanvraag die toch
doorgaat kost alleen maar een mail.

### De professor krijgt geen account

Hij antwoordt per mail, zoals altijd. Een professor een login geven om één keer per jaar
op "ja" te klikken is een systeem bouwen voor iemand die het niet gevraagd heeft. Wie
beoordeelt zet zijn antwoord daarom zelf om in een status; dat is één handeling, en het
is exact wat er vroeger in het "Uitgevoerd"-tabblad met een kleurtje gebeurde.

### Er zit altijd een mens tussen de sjabloon en de verzendknop

Het scherm vult het sjabloon in, toont het in een bewerkbaar veld, en pas dan vertrekt
het. Dat is bewust één stap trager dan de mailmerge die dit vervangt. Die stuurde rij per
rij naar een professor zonder dat iemand de tekst nog zag, en een fout in het sjabloon
vertrok dan honderd keer. De sjablonen zelf staan in `Setting` en niet in code, want het
waren Word-documenten die elk jaar bijgeschaafd werden ("dit document is ook een work in
progress"); wie de lesbezoeken doet moet de aanhef kunnen wijzigen zonder een deploy.

De taalgok volgt de vuistregel uit de handleiding: bij een master is de professor
doorgaans Engelstalig, bij een bachelor niet. Het is een gok, dus het scherm laat ze
altijd overschrijven.

### Bijzonderheden staan in de database, niet in een tabblad

`LesbezoekPeculiarity` is het "Peculiarities"-tabblad: wat je van een professor, een vak
of een faculteit moet weten vóór je iets doorstuurt ("keurt alles af", "enkel op het
einde van de les", "spookvak", "enkel VTK"). Dat is precies de kennis die verdwijnt
wanneer de verantwoordelijke van vorig jaar vertrekt, en ze is alleen nuttig op het
moment van beslissen. Het beoordelingsscherm zoekt de regels dus zelf op en zet ze
bovenaan, in plaats van te hopen dat iemand een ander bestand opent.

Hetzelfde geldt voor de dubbelcheck (dezelfde professor, dezelfde dag) en voor de notitie
bij een organisatie: dat waren respectievelijk een formule met een kolom ernaast en het
"Shame"-tabblad, en ze staan nu allebei bij de aanvraag zelf.

### Organisaties zijn een tabel, geen tekstveld

Twee redenen. De kleur in de kalender moet bij dezelfde organisatie blijven horen; de app
die dit vervangt deelde kleuren uit in de volgorde waarin de rijen binnenkwamen, uit een
lijst van vijf, waardoor organisatie zes en verder allemaal hetzelfde rood werden en
dezelfde organisatie na een herlaadbeurt een andere kleur kon hebben. En "VTK - Onderwijs"
en "VTK Onderwijs" horen één lijn te zijn: een naam uit het publieke formulier wordt
hoofdletter- en leestekenongevoelig tegen de bestaande namen gelegd voor er een nieuwe rij
komt.

Een organisatie verdwijnt niet, ze gaat op niet-actief: verwijderen kan enkel zolang er
geen enkel bezoek aan hangt, want de kalender van vorig jaar mag niet halveren omdat
iemand opruimt.

### Een merge mag, maar niemand verstuurt ongelezen

"Alle aanvragen tegelijk insturen" is een echte vraag: een jobbeurs dient twintig
lesbezoeken na elkaar in en die één voor één openen is werk zonder inhoud. Het
bulkvenster (aanvinken in de werklijst, dan "Naar de docenten…") stelt daarom in één
beurt alle mails op, maar het stelt ze **op het scherm** op: elke mail staat er als een
eigen blok, met haar ontvanger, haar sjabloon en een uitklapbaar tekstveld, en met een
vinkje om ze uit de reeks te laten. Pas de knop onderaan verstuurt of plant.

Dat is precies één stap trager dan de mailmerge die dit vervangt, en dat is de bedoeling
(zie hierboven): die stuurde rij per rij zonder dat iemand de tekst nog zag, en een fout
in het sjabloon vertrok dan honderd keer. Wat de merge wél wegneemt is het opzoekwerk:
het juiste sjabloon per aanvraag (kort of lang, NL of EN), het invullen, en het
klikken tussen twintig panelen.

- **Ligt de vraag al bij de docent, dan wordt het de herinnering.** Dezelfde knop
  bedient dus het insturen van nieuwe aanvragen én het porren van de reeks die blijft
  liggen; per mail staat er in het venster of het een "Vraag" of een "Herinnering" is.
- **Inplannen is de standaard, ook hier.** Twintig mails die om elf uur 's avonds
  tegelijk bij professoren binnenvallen, zijn erger dan één.
- Een aangevinkt bezoek dat niet meer bij de docent ligt, valt uit de merge, met een
  regel bovenaan die zegt hoeveel en waarom. Stil weglaten zou betekenen dat je denkt
  dat er twintig mails vertrokken terwijl het er zeventien waren.

### Eén aanvrager krijgt één mail, geen twintig

Wie twintig lesbezoeken aanvraagt, kreeg twintig losse terugkoppelingen. Elk daarvan
klopte, maar samen vertelden ze niet wat een mens wil weten: wat gaat er door, wat ligt
er nog bij een professor, en wat niet. "Terugkoppeling bundelen…" maakt van de selectie
**één mail per aanvrager**, met het overzicht gegroepeerd per uitkomst
(`buildRequesterDigest`): goedgekeurd, nog in behandeling, niet doorgegaan, met de reden
onder het bezoek waar ze over gaat.

- **Gegroepeerd per organisatie én per aanvragersadres.** Enkel op het adres groeperen
  zou de lesbezoeken van twee organisaties door elkaar in dezelfde mail zetten wanneer
  dezelfde persoon voor allebei aanvraagt.
- De koppen in die mail zijn niet de statusnamen uit het beheer. "Afgewezen door ons" is
  een interne term; de aanvrager leest liever wat er met zijn aanvraag gebeurde dan wie
  het besliste.
- `{vak}`, `{datum}` en `{uur}` blijven leeg in een bundelsjabloon. Eén datum uit twintig
  in de onderwerpregel zetten is erger dan er geen zetten.
- In de database is dat één rij (`LesbezoekScheduledMail.bundledIds`), maar het versturen
  zet `requesterNotifiedAt` op **elk** bezoek van de bundel. Anders dook de rest morgen
  gewoon opnieuw in de bundel op.

### Een geplande mail naar de docent en een naar de aanvrager sluiten elkaar niet uit

Er staat hoogstens één openstaande geplande mail per bezoek **per kant**: een tweede
vraag aan dezelfde professor vervangt de eerste, maar een terugkoppeling naar de
aanvrager laat de vraag die morgenvroeg naar de professor moet gewoon staan. Zonder dat
onderscheid haalde het bundelen van een terugkoppeling stilletjes de merge weg die je
vijf minuten eerder had ingepland.

### De herinnering kondigt zichzelf aan

De vraag ligt bij de professor, hij antwoordde niet, en het bezoek nadert: dat is het
moment waarop de oude Sheet het liet afweten. Niemand ziet dat een rij al drie weken op
oranje staat tot het bezoek voorbij is. De werklijst zegt het nu zelf, vanaf drie dagen
voor het bezoek: een balk bovenaan ("tijd voor een herinnering"), een badge op de rij met
hoeveel dagen er nog zijn, een filter "Herinnering nodig", en in het paneel een knop die
meteen de herinneringsmail opstelt.

- **Afgeleid, geen kolom.** `needsNudgeReminder` rekent het per keer uit uit status,
  datum en of er al gepord of iets ingepland is. Er is dus geen tweede toestand die kan
  verlopen, en de drempel mag veranderen zonder dat er iets herberekend moet worden.
- **De drempel staat in de instellingen** (`nudgeLeadDays`, standaard 3): hoe lang je een
  professor laat zwijgen voor je nog eens port, is een afweging van wie de lesbezoeken
  doet, en die verschilt per jaar.
- **Enkel bij "Bij de prof".** Bij "Nieuw" is het probleem een ander (de vraag vertrok
  nog niet eens) en bij een verwerkte status valt er niets meer te porren. Een bezoek dat
  al bezig of voorbij is, valt weg: een herinnering is dan geen hulp meer maar ruis.
- **Het blijft in het scherm.** Geen mail naar de lesbezoekenmailbox: wie dit werk doet,
  opent dat scherm toch, en een dagelijkse herinneringsmail over herinneringen wordt
  weggeklikt.

### De werklijst is de standaard, niet de kalender

De app die dit vervangt had enkel een kalender. Daardoor was "welke aanvraag ligt hier al
een week te wachten?" net de vraag die je er niet aan kon stellen. De kalender blijft
(hij beantwoordt "wat staat er gepland" en levert de `.ics`-export), maar het scherm opent
op de openstaande aanvragen.

De export bevat **enkel goedgekeurde** bezoeken en is een download, geen abonneerbare
feed: de URL draagt geen geheim, en er staan namen van professoren in.

### Wie ingelogd is, ziet wat hij aanvroeg ("Jouw aanvragen")

Na het indienen kreeg een aanvrager een groene toast, en daarna niets tot de mail van
Onderwijs, die pas komt wanneer de docent antwoordde. Of een aanvraag goed aankwam en al
bekeken was, kon je enkel navragen; dat kwam in oktober 2026 binnen als feedback. Boven
het formulier staat daarom voor wie ingelogd is een tabel met zijn lesbezoeken en hun
stand, met de reden erbij wanneer het niet doorging.

- **Het formulier blijft zonder login.** Alles hierboven over externe aanvragers geldt
  nog; inloggen geeft er enkel het overzicht bij, en een ingevuld naam, adres en
  telefoonnummer. Wie niet ingelogd is, leest één zin dat dat kan.
- **Een aanvraag hangt aan het account (`Lesbezoek.requesterId`) én aan het adres.**
  Het account, omdat een postverantwoordelijke als contact vaak het adres van zijn post
  opgeeft en zijn aanvragen dan toch wil terugvinden. Het adres, omdat elke aanvraag van
  voor oktober 2026 zonder login binnenkwam. Dat adres mag vergeleken worden: een
  account heeft een bevestigd e-mailadres (KU Leuven, of de bevestigingsmail bij
  registratie), dus wie zo een aanvraag ziet, kreeg de mails erover sowieso.
- **De statussen heten er zoals de aanvrager ze leest**: "Ontvangen" en "Niet
  doorgestuurd", niet "Nieuw" en "Afgewezen door ons", om dezelfde reden als bij de
  gebundelde mail hierboven. De kleur van de pil is wel die van het beheer.
- **De toelichting (`reviewNote`) staat er meteen bij**, ook voor de mail vertrok. Ze is
  geschreven om naar de aanvrager te gaan (`{reden}` in de sjablonen); wat enkel voor
  Onderwijs is, staat bij de organisatie of de bijzonderheden, en die komen hier niet.
- Voorbije lesbezoeken staan dichtgeklapt onder de lijst: wie terugkomt, wil weten wat
  er nog komt.
- Intrekken staat er niet bij; dat loopt zoals voordien via VTK Onderwijs.

---

## PAL+

PAL+ is peer assisted learning op aanvraag, afgesproken met VTK Onderwijs in oktober
2026. **Het is iets anders dan PAL zelf**, dat een infopagina onder Studies is. Hoe de
twee pagina's zich tot elkaar verhouden, ligt nog open bij Onderwijs; de naam en het
adres zijn makkelijk te veranderen.

### Twee wegen naar een sessie

- **Een lid biedt aan een sessie te geven.** Het kiest een vak, beschrijft wat voor
  sessie (oefeningen, theorie, een hoofdstuk), en duidt in een rooster van de komende
  werkdagen aan wanneer die sessie kan (zie "Wanneer kan de sessie doorgaan?" hieronder).
  Wie met twee wil geven, vult het r-nummer van de tweede tutor in. Onderwijs screent
  de persoon zelf en aanvaardt het aanbod, plant er meteen een sessie van, of sluit het
  met een reden. Een volledige LettuceMeet-peiling, waarin ook wie hulp zoekt uren
  aanduidt, is gevraagd en **bewust niet gebouwd**: te ingewikkeld voor een eerste
  versie. Het rooster van de tutor lijkt er wel op.
- **Een lid vraagt hulp bij een vak.** **Onderwijs kijkt de vraag eerst na** en zet ze
  dan online: pas dan staat ze op de PAL+-pagina, zonder naam, zodat een mogelijke tutor
  ze ziet en kan zeggen "ik kan dit geven". Andere leden kunnen een vraag steunen ("ik
  zoek dit ook"); dat aantal staat publiek, de namen niet. Zo ziet Onderwijs welke
  vragen het waard zijn om een tutor voor te zoeken, en het werkt tegen dubbele vragen.
  Online betekent niet aanvaard: een vraag blijft een vraag tot Onderwijs er een sessie
  voor plant.
  - Eerst stond een vraag meteen publiek, met als argument dat nakijken net het steunen
    vertraagt. Onderwijs koos in oktober 2026 toch voor nakijken: de tekst is vrij, en
    wat op de pagina staat, staat er namens de kring.
  - Wat niet online mag, sluit Onderwijs met een reden; de indiener ziet die zin. Een
    sessie plannen voor een vraag die nog niet nagekeken is, mag ook: dat is een
    sterkere beslissing dan ze online zetten.
  - Online zetten bewaart wie nakeek en wanneer (`reviewedAt`, hetzelfde veld als bij
    sluiten). Daaraan ziet een annulering waar een geplande vraag naartoe gaat: terug
    online als ze er al stond, terug naar het werkbakje als ze meteen gepland werd.
    Anders zou annuleren een vraag ongezien publiek zetten.
  - Heropenen zet een gesloten vraag terug bij "na te kijken", ook als ze al eens online
    stond: of ze weer op de pagina mag, beslist Onderwijs opnieuw.
  - Ook een vraag die nog wacht, telt mee voor de tien open aanvragen per persoon en
    kan de indiener intrekken.

Beide vormen zijn één tabel (`PalPlusRequest` met een `kind`), want ze hebben dezelfde
vorm en komen in hetzelfde werkbakje terecht. **In het werkbakje staan ze wel elk in
een eigen kaart**, met een rail links (geel voor een aanbod, inkt voor een vraag) en
bovenaan een aanvraag de soort in een zin. Eerst stonden ze door elkaar in één tabel
met een kolom "Soort", en Onderwijs zag niet in een oogopslag wat wat was: ze vragen
iets anders (een sessie plannen tegenover nakijken en een tutor zoeken), dus lezen ze
ook beter apart.

### Aanvaard, moment volgt

Tussen "Wacht op Onderwijs" en "Sessie gepland" zit voor een aanbod een eigen stap:
**aanvaard, moment volgt** (`ACCEPTED`). Onderwijs weet vaak al dat een aanbod doorgaat
voor het lokaal bij de KU Leuven gereserveerd is; zonder die stap hoorde de tutor
dagen niets.

- Aanvaarden stuurt de tutor een mail (en de tweede tutor, als die al bevestigde):
  de sessie gaat door, Onderwijs kiest een van de momenten en reserveert een lokaal.
  Op /pal-plus staat het aanbod dan op "Aanvaard, moment volgt".
- Plannen kan vanuit beide toestanden; aanvaarden is geen verplichte tussenstap. Wie
  het moment al weet, plant meteen, en dan komt enkel de mail "je geeft een sessie".
- Een aanvaard aanbod telt nog als lopend: de tutor kan het intrekken, Onderwijs kan
  het sluiten, en de tweede tutor kan nog antwoorden. Er hangt immers nog geen sessie
  aan.
- Enkel bij een aanbod. Een hulpvraag heeft al haar eigen tussenstap (online, "zoekt
  een tutor").

### De pagina en het werkbakje

- **`/pal-plus` opent op de twee keuzes**, daaronder je eigen aanvragen en de open
  vragen. Het staat in `BUILTIN_ROUTES`, dus een redacteur hangt het onder Studies via
  /admin/inhoud; er staat bewust geen link in de code.
- **Het formulier staat in de URL** (`?formulier=hulp|geven`, met `&vraag=<id>` bij "ik
  kan dit geven"). Zo is antwoorden op een vraag een gewone link, en brengt een gedeelde
  link wie niet ingelogd is eerst naar de login en dan terug naar het formulier.
- **Het formulier neemt de volle breedte van de twee keuzekaarten in**, als een
  contentpagina: het paneel links, een rail in de marge rechts met de vraag waarop je
  antwoordt en "Hoe het werkt" (de uitleg van de kaart waarop je klikte, die anders
  met die kaart verdween). Op een smal scherm staat de rail boven het formulier. Een
  paneel van 760 pixels links liet rechts een leeg vlak staan; een gecentreerd paneel
  is afgewogen en niet gekozen, omdat het los zweefde van de titel en de secties
  eronder, die allebei op de linkerrand staan.
- **Kies je bij een hulpvraag een vak waar al een vraag voor openstaat, dan toont het
  formulier die vraag met de steunknop.** Eén vraag met vijf steunen zegt Onderwijs meer
  dan vijf losse vragen. Enkel een vraag die online staat: wat nog nagekeken moet worden,
  is niet publiek, dus twee gelijke vragen kunnen dan allebei in het werkbakje komen.
- **De open vragen staan op hoeveel mensen ze zoeken**, de meest gezochte eerst: daar is
  een tutor het meest waard.
- **Je eigen aanvragen staan met hun status en, als Onderwijs sloot, met de reden.**
  Zolang er geen sessie van kwam en Onderwijs ze niet sloot, kan je intrekken; daarna
  niet meer. Wat je introk, verdwijnt uit je lijst.
- **Hoogstens tien aanvragen tegelijk open per persoon**
  (`PAL_PLUS_MAX_ACTIVE_REQUESTS`): ruim voor wie bij vijf vakken hulp zoekt, maar één
  account vult de lijst van open vragen niet.
- **Sluiten vraagt altijd een reden**, want de indiener ziet die zin bij de aanvraag.
  Een gesloten aanvraag kan terug in het werkbakje; een vergissing hoeft geen nieuwe
  aanvraag te kosten.
- Onderwijs hangt een aanvraag aan een vak uit de lijst, ook om een verkeerd gekozen vak
  recht te zetten. Wat de indiener intikte, blijft als uitleg staan.

### Wie mag meedoen

**Iedereen die kan inloggen**, ook zonder lidmaatschap van de kring: aanbieden, hulp
vragen, steunen en inschrijven. Onderwijs screent de tutors zelf; daar is geen regel in
code voor.

### Lijsten die Onderwijs bijhoudt

In het beheer staan onder Lijsten twee korte lijsten: de vakken en de snelle tags. Geen
van beide zit vast in de code; de migratie zet enkel een vertrekpunt klaar, want de
seed draait niet bij een deploy.

### Vakken

Onderwijs houdt een korte lijst bij met de OPO-code (`PalPlusCourse`). Een lijst en geen
vrij veld, omdat "Analyse I", "analyse 1" en "Wiskundige analyse" anders drie vragen
worden. Wie het vak niet vindt, tikt het zelf in; een sessie hangt wel altijd aan een
vak uit de lijst, zodat "hoeveel sessies per vak" te tellen blijft. Onderwijs zet dat
vak dan in de lijst, of hangt de aanvraag aan een vak dat er al in staat (iemand tikte
"Analyse" terwijl "Analyse I" bestaat). Een vak zonder
OPO-code mag, voor iets wat geen vak is maar waar wel sessies over komen (Matlab). Een
vak waar iets aan hangt, wordt niet verwijderd maar uitgezet.

### Tags

Een aanvraag (en een sessie) krijgt hoogstens vijf korte tags: wat voor hulp, en welk
deel van de cursus. In de lijst van Onderwijs gevraagd als "welke delen van de cursus";
een apart veld daarvoor naast de omschrijving was het alternatief.

- **Snelle tags met één tik** (Theorie, Oefeningen, Examenvoorbereiding, Labo of
  project): een lijst die Onderwijs bijhoudt (`PalPlusTag`), dus niet in de code.
- **Eigen tags intikken kan altijd** ("Hoofdstuk 3"). Om te voorkomen dat dezelfde tag
  in vijf vormen rondgaat ("H3", "hfst 3"), stelt het formulier de tags voor die al bij
  hetzelfde vak gebruikt werden, de meest gebruikte eerst, en neemt een getikte tag de
  schrijfwijze over van een snelle tag die er al is. Op de publieke pagina komen die
  voorstellen enkel uit wat al publiek staat (open vragen en sessies): een tag uit een
  vraag die Onderwijs nog niet nakeek, hoort niet bij een ander als voorstel te staan.
- Een aanvraag bewaart de tekst van haar tags, geen verwijzing: een snelle tag
  hernoemen of weghalen verandert niets aan wat al ingediend werd. Bij het plannen gaan
  de tags mee naar de sessie, waar Onderwijs ze kan aanpassen.

### Wanneer kan de sessie doorgaan? Een rooster op echte datums

Een aanbod gaat over één sessie, dus de tutor duidt aan wanneer **die** sessie kan:
een rooster met de **komende zeven werkdagen** als kolommen (vandaag inbegrepen,
zaterdag en zondag overgeslagen) en de **halve uren van 8 tot 22 uur** als rijen
(`PAL_PLUS_GRID`). Slepen duidt een blok aan, zoals in When2meet; wie op een geel vakje
begint, haalt weg. Wat al voorbij is, staat uit. Daaronder een vrije opmerking
("liefst voor de tussentoets").

- **Hoe we hier kwamen.** Eerst één voorgesteld moment, toen een weekrooster
  ("wanneer kan je meestal?", maandag tot zondag met dagdelen), toen een lijstje
  momenten met elk een datum en twee uren. Het weekrooster zei iets over de tutor en
  niet over de sessie: Onderwijs moest er nog een datum bij zoeken en navragen. Het
  lijstje was concreet maar traag in te vullen. Dit rooster is allebei: één sleep per
  blok, en elk vakje is een echte datum.
- **Uren en geen dagdelen.** Een dagdeel ("avond") is te grof om een lokaal op te
  reserveren. Halve uren, omdat sessies vaak om half beginnen.
- **Dagen als kolommen, uren als rijen**: zeven kolommen passen op een telefoon,
  achtentwintig niet. Op een smal scherm valt de maand weg onder de dag. Slepen over
  de vakjes duidt aan in plaats van te scrollen (`touch-action: none`); scrollen gaat
  over de uren links of naast het rooster.
- **Zelf gebouwd, geen library.** De bekende When2meet-kloon voor React
  (`react-schedule-selector`) kreeg sinds 2023 geen release, vraagt styled-components
  en brengt Emotion mee: een tweede stijlsysteem naast de tokens. Het rooster is
  `components/palPlus/MomentGrid.tsx`, met de rekenregels puur in `lib/palPlus.ts`.
- **Wat bewaard wordt, zijn vensters, geen vakjes.** Aaneensluitende halve uren worden
  één blok ("dinsdag 13 oktober, 13:00-18:00") in `PalPlusRequest.proposedMoments`.
  Zo lezen het beheer, de mails en /pal-plus gewoon een lijst momenten. Een venster
  mag langer zijn dan een sessie; hoogstens twintig losse blokken.
- **Minstens één halfuur.** Een opmerking alleen volstaat niet: dat was de uitweg van
  het weekrooster, en net wat Onderwijs liet navragen.
- Bij het plannen staan de vensters die nog komen als knoppen boven het
  sessieformulier. Een klik vult het begin van het venster in, voor hoogstens twee uur;
  het uur verschuiven binnen het venster doet Onderwijs zelf. Het eerste venster staat
  al ingevuld. Een voorbij venster staat doorstreept bij de aanvraag.
- Een aanbod van voor deze wijziging (oktober 2026) heeft geen vensters; zijn
  weekrooster staat als tekst in de opmerking ("Kon meestal: di avond
  (18:00-22:00)"). De dagdelen zelf zijn weg, ook uit de lijsten van Onderwijs.
- Een peiling waarin ook de mensen die hulp zoeken hun uren aanduiden, is nog altijd
  **bewust niet gebouwd**: het rooster is enkel voor de tutor.

### Samen met een tweede tutor

- **Hoogstens twee tutors per sessie**, ook in het beheer (`PAL_PLUS_LIMITS.tutors`).
- Wie het formulier invult, geeft de tweede tutor op met een **r-nummer** (zoals in de
  lijst van Onderwijs gevraagd). Die moet een account hebben, want die **bevestigt
  zelf**: een mail met de vraag, en op /pal-plus een uitnodiging met "Ik geef mee" en
  "Nee, bedankt". Zo belandt niemand op een sessie zonder het te weten. Wie indiende,
  krijgt het antwoord per mail.
- Onderwijs ziet het aanbod meteen, met "wacht op bevestiging". Bij het plannen staat de
  tweede tutor enkel bij de tutors als die bevestigde. Zegt die nee, dan gaat het aanbod
  verder met één tutor.
- Antwoorden kan zolang het aanbod bij Onderwijs wacht. Is er al een sessie van gekomen,
  dan vervalt de uitnodiging; wie toch mee wil, regelt dat met Onderwijs.
- Een r-nummer intikken vertelt of er een account bij hoort. Dat is aanvaard: het is de
  vraag van Onderwijs, het formulier vraagt een login, en één account kan hoogstens tien
  aanvragen tegelijk open hebben.

### Zoeken

Op /pal-plus filtert één zoekveld de agenda en de open vragen terwijl je typt, op vak,
OPO-code, tags en omschrijving. Een **filter op hoofdrichting** stond in de lijst van
Onderwijs en is **bewust uitgesteld**: de vakken hebben nog geen richting, en zoeken
dekt het voorlopig. De richtingen bestaan al op de site (`StudyProgramme`, en de
richting van elk lid in het profiel), dus de vakken een richting geven is de volgende stap.

### Sessies

- Een sessie staat **niet in de gewone kalender**, maar in een eigen agenda op de
  PAL+-pagina en in het beheer. Wie ze in de eigen agenda wil, abonneert op
  `/api/pal-plus/agenda.ics` (publiek en zonder geheim: er staat niets in wat niet ook
  op de pagina staat) of zet één sessie erin met "Zet in mijn agenda". Een geannuleerde
  sessie blijft een maand in de feed met `STATUS:CANCELLED`, zodat een geabonneerde
  agenda ze schrapt.
- **In het beheer is de tab Sessies een maandagenda**, op het raster van de
  Theokot-verhuur (`RentalMonthGrid`): zonder lokaal een streepjesrand, geannuleerd
  doorstreept, voorbij grijs, op een telefoon stippen met de sessies van de aangetikte
  dag eronder. De lijst blijft beschikbaar.
- **Plannen vertrekt meestal uit een aanvraag.** Een aanbod brengt zijn tutor(s),
  omschrijving en tags mee, met zijn momenten als knoppen om er een te kiezen; een
  hulpvraag de mensen die erop aanboden, als voorstel. De aanvraag
  staat aangevinkt bij "deze sessie beantwoordt", samen met de vraag waarop het aanbod
  antwoordde en de andere open vragen over hetzelfde vak die erbij kunnen. Wat
  aangevinkt is, gaat naar "Sessie gepland". Een sessie kan ook zonder aanvraag.
- Een sessie in het verleden mag: Onderwijs kan een sessie die al doorging achteraf
  invoeren, zodat de tutor ze toch telt.
- Tutors kiest Onderwijs met een eigen zoekveld achter `pal.manage`, niet met
  `/api/users/search`: wie PAL+ beheert, hoeft daarvoor geen `users.search` te krijgen.
- Een tutor schrijft zich niet in voor de eigen sessie, maar ziet op de PAL+-pagina wel
  wie er komt.
- **Inschrijven en uitschrijven kan tot de sessie begint.** Het maximum wordt geteld,
  niet vergrendeld: twee mensen op dezelfde seconde kunnen er samen één over gaan. Bij
  PAL+ is het maximum een richtlijn voor de grootte van het lokaal, geen verkochte
  plaats. Onderwijs kan het maximum niet onder het aantal ingeschrevenen zetten; dat
  zou mensen stil uitschrijven.
- **Annuleren vraagt een reden en is niet ongedaan te maken**; een nieuwe sessie plannen
  kan altijd. De hulpvragen die de sessie beantwoordde, staan daarna weer open, want de
  vraag is er nog. Het aanbod van de tutor blijft aan de sessie hangen als historiek en
  toont "Sessie geannuleerd". Een geannuleerde sessie blijft op de pagina staan tot haar
  begin, met de reden, zodat wie ingeschreven was het ook daar ziet.
- Het lokaal komt met een kaartlink (de ligging van het gebouw uit de lokalenlijst),
  zodat wie het gebouw niet kent erheen kan.
- Iedereen mag zich inschrijven; een maximum kan, maar hoeft niet.
- Het lokaal komt uit de lokalenlijst (dan krijgt de sessie de kaart en de
  wegbeschrijving uit de app) of is vrije tekst. **"Lokaal volgt" is een gewone
  toestand**: Onderwijs reserveert het lokaal via de KU Leuven, en dat kan na de
  aanvaarding komen. De site reserveert zelf niets.
- Online sessies bestaan in deze eerste versie niet.
- Wie ingeschreven is, zien enkel Onderwijs en de tutors van die sessie. Publiek staan
  het aantal ingeschrevenen en de naam van de tutor.

### Bonnetjes, geen shift

- **Eén bonnetje per gepland uur, per tutor**, afgerond op het dichtste halve bonnetje
  (`palPlusReward`). Anderhalf uur is anderhalf bonnetje. Het geplande moment telt, niet
  hoe lang het echt duurde. Zijn er twee tutors, dan krijgen ze het allebei.
- **Automatisch zodra de sessie voorbij is**, net als een shift, ook wanneer er niemand
  kwam opdagen: de tutor was er en had voorbereid. Onderwijs kan achteraf corrigeren.
- **Praesidium verdient er niets mee**, dezelfde regel als bij shiften (zie hierboven).
- **Een sessie is geen shift.** Ze telt niet mee voor de ranglijst en niet voor de grens
  van vijftien shiften (medewerkersstatus, voorrang in de voorverkoop). Het saldo is wel
  één saldo: de bonnetjes van een sessie zijn op dezelfde plaatsen uit te geven.
- Een momentopname per tutor (`PalPlusSessionTutor.reward`), zodat een latere
  regelwijziging geen voorbije sessie herrekent. Verzet Onderwijs het moment, dan schuift
  de beloning mee, behalve bij een tutor wiens beloning met de hand gecorrigeerd werd.
  Het sessieformulier toont meteen wat elke tutor krijgt, zodat je het effect van een
  ander uur ziet op het moment dat je het verzet.

#### Een correctie gaat nooit onder nul

Omdat de bonnetjes automatisch komen, kan een tutor ze al uitgegeven hebben voor
Onderwijs merkt dat de sessie niet doorging. Een negatief saldo is overwogen en
afgewezen: het saldo wordt op een tiental plaatsen per shift uitgerekend en elke plek
gaat ervan uit dat het niet onder nul kan, dus een "schuld" zou overal een nieuw begrip
zijn. In de plaats daarvan:

- Zakt een correctie onder wat al uitgegeven is, dan komt het verschil uit de andere
  openstaande bonnetjes van de tutor, en wat daar niet in past, vervalt. Had de tutor
  nog één bonnetje en worden er twee teruggenomen, dan staat het saldo op nul en is dat
  tweede kwijtgescholden.
- Dat is strenger dan de praesidiumregel, die een uitgegeven bonnetje nooit aanraakt.
  Bewust: daar ging de shift wel echt door, hier zegt de correctie dat de sessie dat
  niet deed.
- Ging een sessie niet door, dan annuleert Onderwijs ze, ook achteraf. Dan telt ze niet
  mee en levert ze niets op. Een correctie van het bedrag is voor de gevallen ertussen
  (een tutor die er niet was, een sessie die veel korter duurde).
- Annuleren verrekent op dezelfde manier. Werd er al van de sessie uitgegeven, dan zegt
  de bevestiging dat vooraf, en de toast achteraf hoeveel er uit andere bonnetjes kwam en
  hoeveel verviel. Wat kwijtgescholden werd, staat in de auditlog; in het saldo zelf
  blijft er geen spoor van, want een geannuleerde sessie telt nergens meer mee.
- **Een correctie vraagt altijd een reden.** Die staat in de tutorlijst bij de sessie,
  met wie corrigeerde en wanneer: wie er later naar kijkt, moet niet raden waarom een
  tutor minder kreeg.
- Uitgeven gaat over shiften en sessies samen, **oudste eerst** (`loadVoucherSources` is
  de enige plek die het saldo samenstelt). Uitbetalen in het beheer gebeurt op het
  bestaande scherm Bonnetjes onder /admin/shiften, dat de PAL+-sessies naast de shiften
  toont; er is geen tweede uitbetaalscherm.

### Wat Onderwijs ziet

Per werkingsjaar een lijst van wie sessies gaf: hoeveel, hoeveel uur, hoeveel bonnetjes
en wie er kwam. **Vijf sessies is een volwaardig PAL-lid**; dat is voorlopig enkel een
markering in die lijst en ontgrendelt niets op de site. De aanwezigheid is informatie
voor Onderwijs om te beslissen of een correctie nodig is; ze raakt de bonnetjes niet
vanzelf.

- **Gegeven is voorbij en niet geannuleerd.** Wat nog komt, staat ernaast als "gepland";
  een geannuleerde sessie telt nergens. Het werkingsjaar begint op 15 juli, net als de
  posten.
- Een praesidiumlid staat in de lijst met sessies en uren, maar met "praesidium" in
  plaats van bonnetjes, ook in het detail van een sessie. Een beloning tonen die nooit in
  het saldo komt, zou Onderwijs doen denken dat er iets misliep.

De lijst staat in het beheer en is voor niemand anders zichtbaar. Het recht is
`pal.manage`, gedragen door de rol `pal-plus` die naar Onderwijs gaat.

### Aanwezigheid

- **Wie er kwam, duidt een tutor van de sessie aan, of Onderwijs**, zodra de sessie
  begonnen is. De tutor doet dat op de PAL+-pagina onder "Sessies die je gaf" (de
  voorbije maand), Onderwijs in het detail van de sessie. De tutor zit erbij en weet het;
  Onderwijs kan het rechtzetten.
- **Leeg betekent "niet aangeduid", niet "niet gekomen".** Daarom drie toestanden en een
  tweede klik die de keuze weer leegmaakt; een vinkje alleen kan dat verschil niet tonen.
- Een klik toont meteen zijn keuze en bewaart op de achtergrond, zonder de andere rijen
  te blokkeren: wie twintig namen afloopt, mag geen klik verliezen omdat de vorige nog
  onderweg was.

### Mails

Elke stap waar iemand op wacht, krijgt een mail; wat niemand iets vertelt, niet. De
teksten staan in `lib/palPlusMail.ts`, wie wat krijgt in `lib/palPlusNotify.ts`, en
alle twaalf staan als voorvertoning op /admin/it/flows.

| Wanneer | Naar wie |
| --- | --- |
| Aanvraag ingediend | De indiener (bevestiging), en Onderwijs (melding) |
| Aanbod met een tweede tutor | De tweede tutor (uitnodiging om te bevestigen) |
| Tweede tutor antwoordt | Wie het aanbod indiende |
| Hulpvraag online gezet | Wie ze stelde |
| Aanbod aanvaard, moment volgt | Wie het indiende, en de tweede tutor als die bevestigde |
| Aanvraag gesloten | De indiener, met de reden |
| Sessie gepland of tutor toegevoegd | De nieuwe tutor |
| Sessie gepland voor een hulpvraag | Wie de vraag stelde en wie ze steunde |
| Moment of lokaal veranderd | De tutors en de ingeschrevenen |
| Een dag voor de sessie | De tutors en de ingeschrevenen |
| Sessie geannuleerd | De tutors en de ingeschrevenen, met de reden |

- **De afzender is VTK Onderwijs en antwoorden gaat naar de post Onderwijs** (het
  lijstadres uit Mailinglijsten, anders `onderwijs@vtk.be`). "Kan je toch niet? Antwoord
  op deze mail" komt dus bij wie er iets aan kan doen. De melding van een nieuwe aanvraag
  is de omgekeerde richting: daar gaat antwoorden naar de indiener.
- **Onderwijs krijgt een mail per nieuwe aanvraag**, geen dagoverzicht. Bij de verwachte
  aantallen is één mail per aanvraag het snelste signaal; wordt dat te veel, dan is een
  overzicht de volgende stap.
- **Geen mail over een sessie die al begonnen is.** Een sessie die achteraf ingevoerd
  wordt, geeft geen "je geeft een sessie", en een die achteraf geannuleerd wordt omdat ze
  niet doorging, geen "deze sessie gaat niet door" aan wie gisteren ingeschreven was.
- Wie een vraag stelde of steunde, krijgt "er is een sessie" maar wordt niet vanzelf
  ingeschreven: de mail vraagt om in te schrijven, zodat het aantal op de pagina zegt wie
  echt komt. Wie al tutor of ingeschreven is, krijgt die mail niet, en wie twee
  gekoppelde vragen steunde, krijgt ze één keer.
- Het aanbod van een tutor die Onderwijs uiteindelijk niet koos, krijgt geen aparte mail;
  het staat op "Sessie gepland" bij de indiener. Een tutor die van een sessie gehaald
  wordt, krijgt evenmin een mail. Allebei bewust weggelaten in deze eerste versie.
- **De herinnering vertrekt per persoon één keer per moment** (`reminderSentAt` op de
  tutor en de ingeschrevene), via de background-worker. Wie zich pas binnen 24 uur voor
  de start inschrijft of tutor wordt, krijgt ze niet meer: een mail die met "morgen"
  begint voor iets van straks klopt niet, en een tutor kreeg net al een mail. Verschuift
  het moment, dan gaat de markering terug leeg en komt er een herinnering voor het nieuwe
  moment. Ze is, anders dan bij de shiften, niet uit te zetten: er is er maar één.
- Een andere omschrijving of een ander maximum geeft geen mail; enkel wat bepaalt waar en
  wanneer je moet zijn.
- De mails vertrekken na het antwoord van de actie (`after()`), zodat een annulering met
  dertig ingeschrevenen niet wacht op de mailserver. Een mislukte mail laat de actie dus
  niet mislukken; ze staat in het maillogboek met herkomst PAL+.

PAL+ zit voorlopig enkel op de website, niet in de app. Het saldo in de app komt van de
server, dus de bonnetjes van een sessie verschijnen daar wel.

---

## Piano (lokaal 01.52 in het kasteel)

VTK heeft een eigen piano in lokaal 01.52 van het kasteel, naast de promotiezaal.
Studenten mogen er gratis op spelen en reserveren daarvoor zelf een tijdslot op
`/piano`. Op de oude site stond dit op `/reservations/piano`; de afspraken
(gratis, wekelijks, bevestigingsmail als bewijs) zijn overgenomen, de manier waarop ze
afgedwongen worden niet helemaal. Zie hieronder.

### Slots bestaan niet als rijen

De uren volgen uit een handvol **terugkerende vensters** (`PianoWindow`, bv. "elke
ma/di/do 19u-22u van eind september tot eind mei") min de **sluitingsdagen**
(`PianoClosure`, in de praktijk de sluitingsdagen van de KU Leuven). De concrete
tijdsloten worden per keer berekend voor de week die op het scherm staat.

- Een academiejaar aan avondslots zou anders duizend rijen zijn die iemand elk
  jaar opnieuw moet aanmaken. Nu is dat één rij met een begin- en einddatum.
- De **slotlengte staat in de instellingen**, niet per venster: één piano, één
  ritme. Wijzig je ze, dan verschuiven de uren op de pagina; reeds gemaakte
  reservaties blijven op hun oorspronkelijke uur staan.
- Enkel een **geboekt** slot krijgt een rij (`PianoReservation`), met een unieke
  index op `startsAt`. De piano is er maar één, dus dubbel boeken hoort in de
  database te falen en niet enkel in de check vooraf.
- Annuleren **verwijdert** de rij. Er hangt geen geld en geen sanctie aan een
  pianoreservatie, dus historiek zou hier enkel ruis zijn (anders dan bij Theokot,
  waar no-shows tot een ban leiden).

### De weeklimiet is hard, de oude site was zachter

Op vtk.be stond: "One reservation each week will be assigned to you, if you want
to play more times a week, other students are given priority." Dat veronderstelt
iemand die de aanvragen manueel verdeelt. Hier is het een **harde limiet**
(`maxPerWeek`, standaard 1, per ISO-week van maandag tot zondag): een tweede slot
in dezelfde week wordt geweigerd met de uitleg dat je eerst moet annuleren.

- Bewuste keuze: automatisch toewijzen vraagt een aanvraag-en-verdeel-flow die
  niemand wil bedienen voor een piano. Wie er echt meer wil op, kan altijd de
  vice aanspreken; die kan een slot vrijmaken in het beheer.
- Enkel slots die **nog moeten komen** tellen mee. Een slot dat al gespeeld is
  blokkeert je week niet meer, want dan zou een annulering achteraf nooit meer
  helpen.
- Er is ook een **horizon** (`horizonDays`, standaard 28 dagen): zonder die grens
  zou één iemand het hele jaar kunnen volboeken.

### De bevestigingsmail als bewijs

De bevestigingsmail die je na reservatie ontvangt en aan de bewaking moet kunnen tonen,
staat vermeld in de tekst boven de agenda (`Setting` `piano.info`, Markdown, beheerd via
`/admin/piano`) en in het praktische luik. Bij elke reservatie wordt een bevestigingsmail
verstuurd naar het lid.

### Uren zichtbaar zonder account, reserveren niet

De agenda staat er ook voor wie niet aangemeld is, met een melding erboven; enkel
het effectief boeken vraagt een aanmelding. Zo kan je nakijken wanneer de piano
vrij is zonder eerst door de KUL-login te moeten. Dat volgt de oude site
("Gelieve aan te melden om een slot te reserveren").

### Een sluitingsdag schrapt de reservaties die erin vielen

Wie al geboekt had binnen een periode die achteraf gesloten wordt, houdt anders
een reservatie over voor een slot dat niet meer bestaat. Het beheerscherm zegt dat
vooraf; er vertrekt **geen mail**, dus de vice verwittigt die leden zelf.

### Permissies & navigatie

- `piano.manage`: vensters, sluitingsdagen, instellingen, infotekst en het
  schrappen van andermans reservatie. Hoort bij de vice.
- De pagina hangt als menu-item onder de **Info**-tab (`HeaderTabLink` naar
  `/piano`), zoals ze op de oude site onder "Aanbod" stond. Het is een eigen route
  en geen contentpagina, dus ze komt er niet vanzelf in.

---

## Deurtoegang (kaartscanner op de deur)

Aan de deur hangt dezelfde KU Leuven-kaartlezer als aan de Theokot-balie, maar dan
gekoppeld aan een Raspberry Pi die een elektrische lock bedient. De scan wordt
server-side geverifieerd (`verifyStudentCard` → r-nummer → `User`), net als bij de
balie; de Pi stuurt enkel de ruwe scan door. Website-kant: `apps/web/app/api/door/*`
en `apps/web/lib/door-*.ts`; Pi-kant: `infra/door/`.

### Drie aparte rechten (bewust gescheiden)

- **`door.open`**: mag de deur openen met zijn studentenkaart. Dit ken je toe aan
  rollen in `/admin/roles`, zodat "wie geraakt binnen" gewoon werkingsjaar-gescoped
  meeloopt met de rollen/posten (reset dus mee op 15 juli, zoals alle rechten).
- **`door.remoteOpen`**: toont de "deur openen"-knop op het admin-dashboard.
  **Bewust los van `door.open`:** wie met zijn kaart binnen mag, hoeft daarom nog
  niet de deur voor anderen te kunnen openen vanop afstand. Dit is de kleinere,
  bewustere groep (bv. praesidium/onthaal).
- **`door.manage`**: de `/admin/deur`-tab: tijdelijke toegang geven, de
  gebruiksstatistiek en de log bekijken.

### Tijdelijke toegang los van de rollen

Naast `door.open` kan een `door.manage`-houder iemand **tijdelijke** toegang geven met
een start/eind-venster (`DoorAccessGrant`). Bedoeld voor gasten, externen of
kortlopende uitzonderingen waarvoor je geen rol wil aanmaken. `userMayOpenDoor` =
`door.open` **OF** een lopende grant. Verlopen grants blijven staan als historiek maar
tellen niet meer mee, en verdwijnen uit de beheerlijst.

### Alles wordt gelogd, ook wat weigerde

Elke deurgebeurtenis is één `DoorAccessLog`-rij: toegelaten én geweigerde kaarten,
onbekende kaarten (geverifieerd maar niet aan een gebruiker gekoppeld), fouten, en
remote-opens. Zo zie je in `/admin/deur` niet enkel wie binnenging, maar ook of er
kaarten geweigerd werden (bv. iemand zonder toegang die het toch probeert).

### Offline blijft de deur werken

De deur mag niet vastlopen als het internet of de site wegvalt. De Pi houdt daarom een
**offline-cache** (per kaart, TTL) en beslist daarop wanneer de site onbereikbaar is;
geweigerde/onbekende scans tijdens een outage worden lokaal gebufferd en naar de site
geflusht zodra ze terug bereikbaar is (die rijen dragen `offline = true`).

### Remote-open gaat rechtstreeks over Tailscale

De server en de Pi zitten op hetzelfde tailnet. De dashboardknop laat de **server de Pi
rechtstreeks aanroepen** (`POST /open` op de listener van de Pi), niet omgekeerd: geen
polling, geen command-queue, near-instant. De vorige oplossing (een iPhone-shortcut die
naar de server ssh'te) had merkbare vertraging. Eén gedeeld device-secret authenticeert
beide richtingen (Pi → site en site → Pi); het staat versleuteld onder Admin → IT met
een env-fallback.

---

## Fakscanner (kaartlezer aan de bar)

Aan de bar hangt een SpringCard Prox'n'Roll-kaartlezer op een Raspberry Pi. Een lid
scant zijn studentenkaart, krijgt punten, en om de zoveel punten een gratis pint.
De Pi stuurt enkel de ruwe scan door (`POST /api/fakscanner/scan`); het opzoeken,
tellen en beslissen gebeurt server-side. Website-kant:
`apps/web/app/api/fakscanner/`, `apps/web/lib/fakscanner*.ts` en
`/admin/fakscanner`; Pi-kant: `scripts/fakscanner.py`.

### Eén stand per persoon, geen lijst van avonden

`FakTally` houdt **één rij per r-nummer per werkingsjaar** bij: punten, aantal
check-ins en het moment van de laatste. Bewust geen rij per scan. De kring heeft
de stand nodig; een reconstrueerbare lijst van wie op welke avond aan de bar stond
heeft ze niet nodig, en die zouden we met een rij per check-in wel bijhouden.
Hetzelfde geldt voor de log: daar gaan enkel de **mislukte** scans in (zie
onderaan). Wat je dus niet uit deze database haalt, is wie er donderdag was.

### Eén check-in per **bardag**, niet per kalenderdag

Een fakavond loopt over middernacht. Met een kalenderdag als grens zou wie om 23u50
en om 00u10 scant twee check-ins hebben, en dat is precies één avond. De teller
gebruikt daarom een bardag die om een instelbaar uur begint (standaard 6u): alles
daarvoor telt nog bij de avond ervoor.

Zonder rij per dag doet de voorwaarde in de `UPDATE` het werk: enkel een rij
waarvan `lastCheckinAt` vóór het begin van deze bardag ligt, wordt opgehoogd.
Postgres voert dat atomair uit, dus van twee gelijktijdige scans raakt er precies
één binnen. Bestaat de rij nog niet, dan maken we ze aan; botst dat op de primaire
sleutel, dan was een gelijktijdige scan ons voor en is het dus ook "al gescand".

### De bardag hangt aan de wandklok, niet aan een aantal uren

De bar is soms open wanneer de klok verspringt. `fakDayStart` rekent daarom via de
Brusselse wandklok (`brusselsWallClockMinutes`) en niet met een vast aantal uren:
de nacht van de wissel duurt 23 of 25 uur, maar de bardag begint even goed om 6u op
de klok, en 02:30 dat twee keer voorkomt hoort beide keren bij dezelfde bardag. Om
dezelfde reden is het dubbeltelvenster een wandklokvenster. Eén randgeval: zet de
rollover niet tussen 02:00 en 03:00, want bij de overgang naar zomertijd bestaat
dat uur niet. Met de standaard 06:00 speelt dat nooit.

### Punten, niet check-ins

De ranglijst telt **punten**. Buiten het dubbeltelvenster is dat hetzelfde als
check-ins, binnen dat venster telt een scan voor twee. Het venster (standaard 22u
tot 23u) staat in de instellingen en niet in de code, want het is een middel om
volk naar de bar te krijgen op een moment dat de praeses kiest; dat verschuift van
jaar tot jaar en soms van avond tot avond. Het mag over middernacht lopen.

De pint valt bij het **passeren** van een veelvoud en niet bij `totaal % 10 == 0`.
Een dubbeltelling kan van 9 naar 11 springen, en die pint hoort niet verloren te
gaan omdat de teller toevallig nooit exact op 10 stond.

### Een VTK-account is niet nodig

De stand hangt aan het **r-nummer** en niet aan een `User`. Wie geen account heeft
spaart gewoon mee en krijgt zijn pinten; aan de toog is dat ook niemands vraag. Het
account dient enkel om er een naam bij te kunnen zetten: in het beheerscherm staat
wie geen account heeft met zijn r-nummer in de lijst, niet met de naam die op de
kaart stond. Het schermpje aan de bar begroet die persoon wél gewoon met zijn
voornaam, want die staat daar voor hemzelf.

### De stand reset mee met het werkingsjaar

Het werkingsjaar staat in de sleutel van de rij, dus op 15 juli begint iedereen
weer op nul, net als de rollen en de posten. De oude standen blijven staan: in
`/admin/fakscanner` kies je een ouder werkingsjaar en zie je de ranglijst van toen.
Een avond die over de cutover loopt telt in haar geheel bij het jaar waarin ze
begon, om dezelfde reden als de bardag hierboven.

De ranglijst toont dertig mensen per pagina. Op een goed jaar staan daar honderden
namen in, en dan is de vraag "wie staat er bovenaan" nog steeds de eerste die
iemand stelt.

### We tellen verdiende pinten, we volgen ze niet op

De site zegt hoeveel pinten iemand verdiend heeft; ze houdt niet bij of die pint
effectief getapt is. Dat gebeurt aan de toog, tussen de tapper en het lid, op het
moment dat de lezer oplicht. Een afhaalsysteem bovenop zou betekenen dat de tapper
tijdens een drukke avond nog een scherm moet bedienen, en dat gaat mis op de enige
momenten waarop het ertoe doet.

### De kaart-naar-r-nummer-map is gedeeld met de andere lezers

Wat de lezer typt (`serial;cardAppId`) hoort bij precies één r-nummer, en dat
verandert niet meer zolang de kaart bestaat. Na de eerste geslaagde verificatie
bewaren we die koppeling in `StudentCard`, en elke lezer bij ons (bar, deur,
Theokot-balie) kijkt daar eerst. Dat scheelt niet enkel een KU Leuven-call per
scan: het houdt de lezers ook werkend wanneer `account.kuleuven.be` er even uit
ligt, zolang de kaart al eens gescand is. Zie `apps/web/lib/student-card.ts`; die
vervangt het rechtstreekse gebruik van `verifyStudentCard` overal.

### Het token van de scanner staat enkel in de omgeving

`FAKSCANNER_TOKEN` (32 hex-tekens, `openssl rand -hex 16`) is het enige dat tussen
"iemand aan de bar" en "iedereen met een browser" staat. Het staat daarom bewust
**niet** in de DB en niet in een beheerscherm, anders dan het deur-secret: er is
hier geen tweede richting die configuratie nodig heeft, en een gecompromitteerd
adminaccount hoort geen check-ins te kunnen vervalsen. Leeg = het endpoint weigert
alles.

### Enkel de mislukte scans gaan naar de log

`FakScanLog` bevat wat misging: een onleesbare kaart of een KU Leuven dat niet
antwoordt (`CARD_ERROR`), en onze eigen kant die stukging nadat de kaart wel gelezen
was (`SERVER_ERROR`). Geslaagde check-ins loggen we niet, want dat zou precies de
aanwezigheidslijst zijn die `FakTally` hierboven vermijdt. Wat de beheerder wél moet
kunnen zien is of de lezer of KU Leuven het laat afweten: zonder die rijen is een
stille storing aan de bar pas zichtbaar wanneer iemand komt klagen dat zijn punten
ontbreken.

### Periodes voor een groot evenement

Voor een groot evenement wil de fakbar dat wie er is, elk uur kan inchecken in
plaats van één keer per avond. Dat is een **periode** (`FakPeriod`), aangemaakt in
/admin/fakscanner/periodes met een begin, een einde en eigen regels. Website-kant:
`registerCheckin` in `apps/web/lib/fakscanner-server.ts` en `fakPeriodSlot` in
`apps/web/lib/fakscanner.ts`.

- **Een periode vervangt de gewone werking, ze loopt er niet naast.** Tussen begin
  en einde telt een scan enkel in `FakPeriodTally`; de jaarstand en het
  dubbeltelvenster staan stil. Na het einde telt alles weer per bardag. Zo blijven
  de check-ins van het evenement apart en loopt de jaarstand niet op met
  twaalf scans per nacht.
- **Een dagelijks venster** (standaard 22:00 tot 10:00) bepaalt wanneer een scan
  telt. Wie overdag in de bar werkt, bv. het praesidium dat opbouwt of
  opruimt, spaart zo geen check-ins bij. Buiten het venster zegt de lezer vanaf
  wanneer het weer kan ("Pas vanaf 22:00"). Zonder venster telt het de klok rond.
- **De tijdvakken liggen vast op de klok, niet op je vorige scan.** Met een uur per
  tijdvak en een venster vanaf 22:00 zijn dat 22:00, 23:00, 00:00 en zo verder.
  Wie om 22:50 scant, mag om 23:00 opnieuw. Een glijdend uur sinds je laatste scan
  zou iedereen elk uur een paar minuten later laten scannen, en de lezer kan dan
  geen eenvoudig "Terug om 23:00" tonen. De tijdvakken tellen in echte minuten
  vanaf de opening, dus de nacht van de uurwissel heeft er een meer of minder.
- **Pinten per periode.** Een periode kan gratis pinten uitzetten of een eigen
  aantal check-ins per pint hebben; dat telt op de stand van de periode.
- **Periodes overlappen niet.** Twee tegelijk zou betekenen dat de volgorde in de
  databank bepaalt welke regels gelden. De actie die opslaat weigert het.
- **Historiek zonder aanwezigheidslijst.** Een afgelopen periode blijft staan met
  haar stand, maar net als bij de jaarstand is dat per persoon één rij: het aantal
  check-ins en de laatste scan, niet welke uren iemand er was.
- **De Pi verandert niet.** De lezer aan de bar leest `total`, `counted`,
  `message`, `double` en `freeBeer`; tijdens een periode is `total` de stand van de
  periode en zegt `message` in zestien tekens waarom een scan niet telde. Er komen
  geen velden bij die de Pi zou moeten kennen.

---

## Ledenregistratie & onboarding (KUL SSO)

Studenten **registreren zichzelf** door voor het eerst in te loggen met KU Leuven
SSO. Concrete implementatie: hook in `packages/auth/src/auth.ts`, gate in
`apps/web/proxy.ts`, formulier in
`apps/web/components/profile/ProfileForm.tsx`, actie in
`apps/web/app/actions/onboarding.ts`, velden in het `User`-model.

### Wie mag registreren

- **Elke KU Leuven-account** mag zichzelf aanmaken via SSO. Dit is een **bewuste
  omkering** van de vroegere policy (self-provisioning was geblokkeerd; enkel
  vooraf door admins toegevoegde leden konden inloggen). Reden: VTK is een
  studentenkring en wil dat studenten zich zelf kunnen inschrijven.
- Praktisch: er is geen `user.create`-hook meer die nieuwe SSO-identiteiten
  weigert. E-mail/wachtwoord-signup blijft uit; admin-aangemaakte gebruikers
  gaan rechtstreeks via `prisma.user.create` en raken deze flow niet.
- Een nieuw lid start **zonder groepen/permissies** en met `onboardedAt = null`.

### Verplichte onboarding

- Zolang `onboardedAt` null is, stuurt de **onboarding-gate** het lid bij elke
  pagina naar `/onboarding`. Pas na het invullen (dan wordt `onboardedAt`
  gestempeld) valt die gate weg. De gate (samen met de studiebevestiging-gate)
  zit in `proxy.ts`, niet in de `[locale]`-layout: een `redirect()` vanuit een
  gedeelde layout tijdens een client-side (RSC) navigatie zet de App
  Router-cache in een oneindige refetch-lus. Op de netwerkgrens is het een
  gewone 307 die de router netjes volgt. Zie `gateRedirect` in `proxy.ts`.
- Gevraagde gegevens: **naam** (voor- en achternaam apart), **r-nummer**
  (_optioneel_), **kotadres** (straat, huisnummer, bus _optioneel_, postcode,
  stad), **geboortedatum**, **persoonlijke mail**, en welk adres (universiteits-
  of persoonlijke mail) de **voorkeur** krijgt voor communicatie. De
  universiteitsmail is de SSO-/login-mail (`User.email`) en wordt niet apart
  gevraagd, enkel getoond.
- Bij een zelfgemaakt **e-mail/wachtwoordaccount** is `User.email` al het
  persoonlijke loginadres. Daar blijft het r-nummer expliciet optioneel en toont
  het formulier geen veld met het misleidende label universiteitsmail, geen
  tweede persoonlijke mail en geen communicatiekeuze. Het loginadres wordt als
  persoonlijke voorkeur opgeslagen.
- **Voor- en achternaam staan apart** (`User.firstName`/`lastName`) omdat de
  mailinglijst-exports die als aparte kolommen nodig hebben. `User.name` blijft
  de weergavenaam en wordt eruit samengesteld; enkel bij leden die de onboarding
  nog niet deden (of die via een bulk-import binnenkwamen) wordt `name` gesplitst
  als startwaarde. Zie `splitFullName`/`nameParts` in `@vtk/auth`.
- Het **r-nummer** moet `rXXXXXXX` zijn (7 cijfers) en is uniek over alle leden;
  het is optioneel zodat de registratie niet blokkeert voor wie het niet bij de
  hand heeft, maar de Theokot-kaartscanner zoekt er wel op.
- **Profielfoto is optioneel.** Ze wordt opgeslagen als `avatarKey` en verschijnt
  op `/praesidium` en `/pocs` **enkel** als het lid daar effectief in staat.
- Alles blijft achteraf bewerkbaar op `/account` (zelfde formulier, zonder dat
  `onboardedAt` opnieuw gezet wordt).

### Studie (richtingen & studiejaren)

- Het blok begint met vier combineerbare profielstatussen: **Student**
  (`User.isStudent`), **Alumnus** (`User.alumni`), **Academisch Personeel**
  (`User.academicStaffRole != null`) en **Ik studeer niet**
  (`User.notStudying`). Student en "ik studeer niet" sluiten elkaar uit; andere
  combinaties zijn bewust mogelijk, bijvoorbeeld een alumnus die professor is.
- Alleen bij Student verschijnen studiejaar, richting, "niet aan de faculteit"
  en internationale/uitwisselingsstudent. Gaat Student uit, dan worden die
  studentvelden gewist. Bij Alumnus verschijnen afstudeerjaar, VTK-verleden en
  de alumni-mailopt-in. Bij Academisch Personeel is een subtype verplicht:
  professor, assistent, administratief medewerker of overig academisch personeel.
- Een lid kan **meerdere richtingen** aanduiden (`StudyProgramme`-enum,
  `User.studyProgrammes` array) en ook **meerdere studiejaren** (`StudyYear`-enum,
  `User.studyYears` array): 1ste/2de/3de bachelor of 1ste/2de master. Meerdere
  jaren zijn nodig omdat een lid met een gespreid programma bv. tegelijk vakken
  van 2de en 3de bachelor opneemt; daarom checkboxes en geen dropdown.
- De lijst richtingen is **KU Leuven-ingenieurswetenschappen-specifiek** en staat
  vast in de enum; NL/EN-labels leven in de i18n-dictionaries (`onboarding.programmes`
  / `onboarding.years`). Nieuwe richting = enum-waarde + label toevoegen +
  `STUDY_PROGRAMMES` in `apps/web/lib/profile.ts` bijwerken.
- Beide zijn **optioneel** (geen harde vereiste in de onboarding), zodat de
  registratie niet blokkeert; te wijzigen op `/account`.
- **"Ik studeer niet aan de faculteit"** (`User.notAtFaculty`) is er voor leden
  zonder ingenieursopleiding aan de faculteit. Het is bewust **geen
  `StudyProgramme`-waarde** maar een apart veld: het is geen richting, en als
  enum-waarde zou het opduiken als fantoom-richting overal waar richtingen
  opgelijst worden (o.a. de mappen in de career-ZIP). Wie dit aanduidt valt uit
  **alle** career-lijsten, ook de algemene; de andere categorieën blijven gewoon
  werken.
- **"Ik studeer niet"** (`User.notStudying`) is een profielstatus voor wie geen
  student, alumnus of academisch personeelslid is. Ze staat niet langer als
  pseudo-studiejaar tussen de jaren. Het lid blijft gewoon lid, maar krijgt geen
  studentvelden, jaarlijkse studiebevestiging of studiegerichte mailinglijsten.

### Jaarlijkse studiebevestiging ("wie is nog actief student?")

- **Het probleem:** vroeger zat de cursusdienst in dezelfde applicatie. Wie boeken
  wou bestellen moest een richting aanduiden, en die werd elk jaar gereset. Dat
  gaf ongewild een jaarlijks signaal over wie nog actief studeerde. Nu cudi een
  aparte site is (en we die bewust **niet** koppelen), viel dat signaal weg.
- **De oplossing:** niet de koppeling herbouwen, maar de _jaarlijkse herdeclaratie_.
  `User.isStudent` zegt expliciet wie student is; alleen voor die accounts houdt
  `User.studyConfirmedYear` bij in welk academiejaar het lid zijn studie laatst
  bevestigde. Loopt dat achter op de lopende bevestigingsronde
  (`studyConfirmationYear()`, zie `lib/workingYear.ts`), dan is het
  studentenprofiel verlopen. De gedeelde helper `needsStudyConfirmation()`
  bewaakt die regel in web en mobiele app.
- **Drie grenzen, en ze vallen bewust niet samen.** Ze staan samen in
  `packages/auth/src/lib/workingYear.ts`, zodat het verschil op één plek
  zichtbaar is:
  - **15 juli, het werkingsjaar** (`currentWorkingYear()`): het nieuwe
    praesidium treedt aan. Posten en rollen, niets van dit alles.
  - **14 september, het academiejaar** (`currentStudyYear()`): de herexamens
    zijn gedaan en het ligt vast wie wat gaat studeren, dus vanaf dan noemen we
    het nieuwe jaar bij naam. Dit is het jaar dat op het scherm staat ("lid voor
    26-27"), het jaar waaronder een lidmaatschap bewaard wordt, en het jaar dat
    een bevestiging stempelt. In juli kan dat niet: wie dan gevraagd wordt "wat
    studeer je?" antwoordt met het jaar dat net gedaan is, en dan staat het hele
    werkingsjaar lang het verkeerde studiejaar in de mailinglijsten en in de
    career-mappen.
  - **21 september, de bevestigingsronde** (`studyConfirmationYear()`): pas dan
    krijgt iedereen tegelijk de gate voor zijn neus. Een week na de jaarnaam,
    zodat niemand geblokkeerd wordt terwijl de eerste lesweek nog moet beginnen.
- **Die week ertussen is het punt, niet een detail.** Tussen 14 en 21 september
  heet het jaar al 26-27 en bevestigt wie uit zichzelf langskomt meteen voor
  26-27 (en wordt dus lid voor 26-27), terwijl de bevestiging van vorig jaar
  gewoon geldig blijft. Daarom hangt de geschiktheid voor de mailinglijsten aan
  de **ronde** en niet aan de jaarnaam, en vergelijkt ze met `>=` en niet met
  `=`: met een gelijkheid viel die week ofwel iedereen uit elke lijst, ofwel net
  wie al bevestigd had.
- Het academiejaar is bewust **niet geklemd** op `FIRST_WORKING_YEAR` zoals het
  werkingsjaar (die klem bestaat omdat er geen roldata is van vóór 26-27). Een
  lidmaatschap of een bevestiging van een ouder academiejaar bestaat wel
  degelijk, en die op 2026 klemmen zou ze op het verkeerde jaar zetten.
- **Eenmalige correctie bij de invoering (augustus 2026):** wie sinds 15 juli
  2026 al bevestigd had, stond op 2026 terwijl het antwoord in de praktijk over
  25-26 ging. De migratie `20260827160000_studiebevestiging_27_september` zet
  die stempels op 2025. Zo valt de eerste bevestiging onder de nieuwe regel in
  september 2026; tot dan is niemand gegate en blijven de mailinglijsten intact.
- Een verlopen studentenprofiel wordt **blokkerend** afgedwongen door een tweede gate in
  `apps/web/proxy.ts`, na de onboarding-gate: het lid gaat naar
  `/studie-bevestigen` voor het de site verder kan gebruiken.
- **Bewust geen reset van de data** (in tegenstelling tot het oude systeem): de
  vorige keuze blijft staan en wordt voorgevuld, zodat bevestigen één klik is.
  Dat verschil bepaalt of leden bevestigen of afhaken.
- De expliciete status voorkomt dat alumni, academisch personeel en andere
  niet-studenten door het ontbreken van een recente jaarstempel toch naar het
  bevestigingsscherm gestuurd worden.
- `saveProfileAction` (onboarding + `/account`) stempelt `studyConfirmedYear`
  alleen bij Student; voor elke andere status wordt die stempel leeggemaakt.

### Mailinglijsten (admin-export)

- De admin-tab **Mailinglijsten** (`mailinglists.export`) exporteert per categorie
  de leden die ze aangevinkt hebben. Kolommen zijn altijd `firstname`, `lastname`,
  `email`, waarbij `email` het **voorkeursadres** is (`emailPreference`), niet per
  se de login-mail. Zonder ingevulde persoonlijke mail valt dat terug op de
  universiteitsmail.
- Enkel **actieve** leden komen in een export: een gedeactiveerd account hoort
  geen mails meer te krijgen.
- Enkel leden met de status **Student** die hun studie **dit academiejaar bevestigd** hebben (zie de
  jaarlijkse studiebevestiging hierboven; de bevestigingsronde opent op
  21 september) zitten in een lijst; dat geldt voor **alle** lijsten, ook "Alle
  studenten". Andere statussen vallen er meteen uit, zonder op een verlopen
  jaarstempel te moeten wachten.
- **"Alle studenten"** is een synthetische lijst: iedereen, zonder opt-in. Ze is
  bewust **geen `MailCategory`** en heeft dus geen checkbox bij "Mijn account",
  want dit is de lijst om sowieso iedereen te kunnen bereiken.
- **Career werkt per richting** en exporteert daarom een ZIP i.p.v. één CSV:
  een algemene lijst, een opsplitsing per studiejaar (2de bachelor, 3de bachelor,
  alle bachelors, 1ste master, 2de master, alle masters) en per richting nog eens
  2de bachelor / 3de bachelor / masters. Alle lijsten zijn deelverzamelingen van
  de **Career-opt-ins**; wie Career niet aanvinkte zit in geen enkele.
- Eerste bachelors krijgen **geen eigen career-lijst** (enkel via "alle
  bachelors"), en per richting bestaan enkel 2de/3de bachelor en masters, want
  daar zijn de career-activiteiten op gericht.
- Omdat een lid meerdere studiejaren en richtingen kan aanduiden, **komt het in
  elke lijst waar het bij hoort**. Lege lijsten blijven in de ZIP zitten zodat de
  mappenstructuur voorspelbaar is.

### Mailinglijsten in Brevo (automatische sync)

De vroegere werkwijze was: begin van het jaar, nadat iedereen ingelogd en zijn
richting aangeduid had, de lijsten één keer downloaden en handmatig in Brevo
importeren. Dat had twee stille gebreken: leden die hun richting **later**
invulden werden gemist, en de voorkeuren die een lid op de site kon zetten (welke
mails, welke richting) **deden niets**, want de lijsten in Brevo werden nooit meer
bijgewerkt. De Brevo-sync (`apps/web/lib/brevo/`) haalt de tussenpersoon weg.

- **Optioneel, achter `BREVO_KEY`.** Geen key = integratie uit en alles gedraagt
  zich zoals vroeger; de CSV/ZIP-download blijft dan (en ook mét sync) bestaan als
  backup. Zelfde stramien als de cudi-koppeling.
- **Twee sporen, net als cudi.** Een **real-time** best-effort push bij elke
  profiel- of studiewijziging (via `after()` in de onboarding-/bevestig-actions,
  zodat een hapering bij Brevo het opslaan niet breekt), plus een **dagelijkse
  reconciliatie** (`POST /api/admin/mailinglijsten/sync`, bearer-secret
  `BREVO_SYNC_SECRET`) als vangnet. Er is ook een "Nu synchroniseren"-knop in de
  admin-tab.
- **De site is de enige bron van waarheid.** De reconciliatie doet upsert **én
  prune**: wie een categorie afvinkt, van richting verandert, afstudeert
  (`studyConfirmedYear` verloopt), de status Student uitzet of gedeactiveerd
  wordt, verdwijnt vanzelf uit de betrokken lijsten. Daarom zijn het **verse,
  door de site aangemaakte** Brevo-lijsten (folder "VTK Website"), niet bestaande
  lijsten waar ook handmatig toegevoegde contacten in kunnen zitten die een prune
  zou wissen.
- **Wie in welke lijst hoort, is exact dezelfde regel als de CSV-export.**
  `desiredListKeys()` in `lib/brevo/contacts.ts` is de JS-tegenhanger van
  `listWhere()` in `lib/mailinglists.ts`; `test/brevoSync.test.ts` bewaakt dat ze
  gelijk blijven. Lopen ze uiteen, dan verschilt de sync van de download.
- **Career splitst in Brevo in exact dezelfde lijsten als de ZIP.** Eerst stond
  hier het omgekeerde: één `VTK - Career`-lijst plus **boolean contactattributen**
  (`YEAR_BACHELOR_2`, `PROG_CIVIL`, ...), waarmee de Career-ploeg de opsplitsing
  zelf als **segment** in Brevo zou bouwen. Dat is minder te synchroniseren, maar
  het legt het werk elke keer opnieuw bij de ploeg, en een segment dat iemand
  verkeerd samenklikt lijkt op een lijst zonder er een te zijn. Sinds september
  2026 maakt de sync de delen zelf aan: naast `VTK - Career` (de algemene lijst,
  gelijk aan `career-algemeen.csv`) staat er één lijst per deel uit de ZIP,
  `VTK - Career - 2de bachelor` tot `VTK - Career - Bouwkunde - masters`. Dat zijn
  6 jaargroepen + 3 groepen × 16 richtingen = 54 deellijsten. De booleans blijven
  wel bestaan: ze zijn handig voor een ad-hoc segment.
  - **Eén definitie, twee afnemers.** `lib/careerLists.ts` beschrijft de
    opsplitsing; de ZIP-export en de Brevo-sync leiden er allebei uit af. Zou elke
    kant haar eigen lijstje hebben, dan zou de download vroeg of laat iets anders
    zeggen dan de sync.
  - **De sleutel van een deellijst is de enum-waarde, de ZIP-mapnaam het label.**
    `CAREER:richting:civil:2de-bachelor` blijft dezelfde wanneer iemand het label
    "Bouwkunde" ooit hernoemt; de mappen in de ZIP heten wél naar het (vertaalde)
    label, want die worden door mensen bekeken.
  - **Een uitschrijving voor één deel telt enkel voor dat deel.** De site heeft
    per deel geen vinkje, dus er valt in de DB niets af te vinken (dat gebeurt
    enkel voor de categorie `CAREER` zelf, en dan vallen alle delen mee weg). Die
    uitschrijving blijft dus een feit in Brevo: de sync voegt dat adres niet
    opnieuw aan die ene lijst toe, en verwijdert het er evenmin uit, want
    loskoppelen zou de uitschrijving net wissen. De andere delen en de algemene
    lijst blijven ongemoeid.
- **Consent blijft de website.** De site is de opt-in-plek; we importeren als
  reeds-opted-in (single opt-in via de API), geen dubbele-opt-in-mail vanuit Brevo.
- **Identiteit via het voorkeursadres, met `ext_id = user.id`.** Wisselt een lid
  tussen universiteits- en persoonlijke mail, dan haalt de real-time push het
  níét-gekozen adres uit alle lijsten, zodat er geen dubbele inschrijving op het
  oude adres achterblijft; de reconciliatie prunet zo'n restadres sowieso weg.
- **Lijst-ID's leven in de `Setting`-tabel** (`brevo.lists`), idempotent
  op naam aangemaakt: geen migratie, en een bestaande folder/lijst wordt
  hergebruikt in plaats van gedupliceerd.
- **Val om te kennen: Brevo's "Authorised IPs".** Staat die accountbeveiliging
  aan, dan geeft élke API-call een `401` met `code: "unauthorized"` en een
  IP-adres in de melding, ook al is de key geldig. Voeg het uitgaande IP van de
  productieserver toe in Brevo (Security, Authorised IPs) of zet de restrictie af;
  anders faalt de sync stil (real-time via `after()`) tot de reconciliatie ze
  opnieuw probeert en óók faalt. De folder/lijsten/attributen worden pas
  aangemaakt bij de eerste geslaagde sync (knop, cron of profielwijziging), niet
  bij het deployen; er wordt dus niets in Brevo gezet zolang de key/IP niet werkt.

### Uitschrijven komt uit Brevo terug (de koppeling is tweerichting)

De sync hierboven was aanvankelijk eenrichting: de site duwde, Brevo ontving. Wie
op de uitschrijflink onderaan een campagne klikte, kreeg van Brevo inderdaad geen
mail meer, maar de site wist dat niet. Die persoon bleef in het beheer als
ingeschreven staan, bleef meegeteld bij de aantallen en kwam nog altijd in de
CSV/ZIP-download. Wie die download ooit ergens anders importeerde, mailde iemand
die net "stop" gezegd had. Sinds augustus 2026 leest de sync uitschrijvingen
terug (`apps/web/lib/brevo/unsubscribe.ts`).

- **Enkel uitschrijvingen komen terug, geen inschrijvingen.** De site blijft de
  plek waar iemand zich abonneert; daar staat de opt-in en daar hangt de
  toestemming aan vast. Brevo is enkel de plek waar iemand kan afhaken. Een
  contact dat in Brevo van de blacklist gehaald wordt, verandert op de site dus
  niets.
- **Twee signalen, twee betekenissen.** Brevo geeft per contact `emailBlacklisted`
  (geen enkele campagne meer) en `listUnsubscribed` (de lijsten waarvoor het
  contact zich apart uitschreef). Een blacklist zet `User.mailUnsubscribedAt`;
  een uitschrijving voor één categorielijst vinkt precies die `MailCategory` af.
  Uitschrijven voor "Alle studenten" telt als een blacklist: daar is op de site
  geen vinkje voor, dus het kan niets anders betekenen.
- **Afwezigheid is géén signaal.** Dat een adres niet (meer) in een lijst zit,
  lezen we bewust niet als een uitschrijving. De bulk-import bij Brevo verloopt
  asynchroon, dus een contact dat we net toevoegden kan een tel later nog
  ontbreken; die afwezigheid meetellen zou iemand uitschrijven omdát we hem
  inschreven.
- **`mailUnsubscribedAt` blokkeert álles, ook de alumnilijst.** Brevo kent maar
  één blacklist per contact, en de student- en alumnilijsten delen dat contact.
  "Stop" tegen de ene is dus ook "stop" tegen de andere; alles anders doen zou
  betekenen dat we blijven mailen naar iemand die op de knop drukte. `listWhere()`,
  `desiredListKeys()` en `listAlumniRecipients()` filteren er alle drie op.
- **De opt-ins blijven staan.** Een uitschrijving wist `mailCategories` of
  `alumniMailOptIn` niet. Schrijft het lid zich later opnieuw in, dan krijgt het
  zijn eigen keuzes terug in plaats van een leeg formulier.
- **Alleen het lid zelf kan terug, en dan gaat het in één keer.** Op /account
  verschijnt in dat geval een vinkje "ik wil weer mails ontvangen"
  (`mailResubscribe`). Dat wist `mailUnsubscribedAt` én haalt de uitschrijving in
  Brevo weg voor we opnieuw inschrijven, want een adres opnieuw in een lijst
  zetten heft de blacklist niet op. Een beheerder heeft die knop niet: de
  alumnitabel toont zo'n account als "zelf uitgeschreven" met een zin erbij in
  plaats van een knop die niets doet.
- **Eerst lezen, dan schrijven.** Beide sporen halen de uitschrijvingen op voor ze
  iets duwen: de reconciliatie leest élke lijst uit voor ze berekent wie waar
  hoort, en de real-time push haalt eerst het contact op. Andersom zou een
  profielopslag ("ik pas mijn adres aan") iemand stil terugzetten in de lijsten
  die hij net verlaten had, en zou de nachtelijke import de uitschrijving van die
  ochtend overschrijven.
- **Val om te kennen: een lijst-uitschrijving is niet te wissen via een veld.**
  Brevo heeft geen `listUnsubscribed` in de update-API. Wat wel werkt, is het
  contact van de lijst **loskoppelen** (`unlinkListIds`): die uitschrijving hangt
  aan het lidmaatschap, niet aan het contact. Daarom doet `clearUnsubscribe` een
  unlink van alle beheerde lijsten plus `emailBlacklisted: false`, en zet de
  gewone sync het contact daarna opnieuw in de lijsten waar het in hoort.
- **Matchen gebeurt op `ext_id`, dan pas op adres.** De sync stuurt `user.id` als
  `ext_id` mee, en dat blijft kloppen wanneer een lid van adres wisselt. Het adres
  is de terugval voor contacten die ooit anders binnenkwamen, hoofdletterongevoelig
  vergeleken: Brevo bewaart alles lowercase, een zelf ingevulde persoonlijke mail
  niet per se.

### Posten (groepen) & werkingsjaren

- Een **post** = een `Group`. In de admin heet dit voortaan **"Posten"** (niet
  "Groepen"); intern blijven het `Group`/`GroupMembership`-modellen.
- **De praesidiumsamenstelling wisselt per jaar.** Elk lidmaatschap
  (`GroupMembership`) hoort bij een **werkingsjaar** (`year`, verplicht):
  het startjaar van het academiejaar, dus `2026` = "26-27". Uniek is
  `(userId, groupId, year)`, zodat iemand in meerdere jaren in dezelfde post kan
  zitten en de **historiek per jaar** bewaard blijft.
- Het **nieuwe werkingsjaar begint op 15 juli** (Brussel-tijd; zie
  `apps/web/lib/workingYear.ts`). Er is **geen cron of wisactie** nodig: omdat
  memberships per jaar staan, is de post in een nieuw werkingsjaar automatisch
  leeg tot ze ingevuld wordt, en blijven vorige jaren zichtbaar.
- **Tabjes per jaar** (zoals Theokot). De **admin-postenpagina** start bij
  **"26-27"** (`FIRST_WORKING_YEAR = 2026`) via `workingYearTabs()`; standaard
  staat het huidige werkingsjaar open. De gekozen jaar zit in de URL (`?jaar=`).
- **De publieke `/praesidium` toont bewust óók jaren van vóór 26-27.** Anders dan
  de admin en `/werkgroepen` bouwt die pagina haar jarenlijst uit de **distinct
  membership-jaren in de data** (plus het huidige werkingsjaar), niet uit
  `workingYearTabs()`/`parseWorkingYear()` (die klemmen op `FIRST_WORKING_YEAR` en
  zouden alle historiek droppen). Zo kan de **historiek van ~20 vorige
  praesidia** (zie hieronder) getoond worden zonder aparte historiek-tabel.
  Standaardjaar is het huidige werkingsjaar wanneer dat ingevuld is, anders het
  nieuwste jaar met data (zodat de pagina niet leeg opent).
- **Migratie-keuze:** bestaande memberships zonder jaar zijn bij de migratie op
  `2026` gezet, zodat de huidige samenstelling onder "26-27" verschijnt.
- **Admin-postenpagina** toont per post standaard enkel de **leden van het
  gekozen jaar + een "lid toevoegen"-balk**; beschrijving/instellingen en rechten
  staan **ingeklapt** (`<details>`). Een lid verwijderen gaat via een
  bevestigings-modal (verwijdert enkel dat jaar; andere jaren blijven).
- **Publieke `/praesidium`** toont per post de leden van het gekozen jaar met hun
  profielfoto (uit "Mijn account"), de **groepscoördinator** (`membership.role =
  LEAD`) eerst en daarna op `displayOrder` en alfabetisch. Een post zonder leden
  voor dat jaar verschijnt niet.
  - **Groepscoördinator én titel staan los van elkaar.** De `LEAD` van een post
    krijgt de gele pin "Groepscoördinator"; de optionele `titleNl/titleEn` (bv.
    "Praeses") is de subtitel. Iemand kan allebei zijn (de coördinator mét titel),
    dus ze worden apart getoond i.p.v. het één-of-het-ander dat er eerst stond.
  - **Inactieve leden blijven zichtbaar.** De pagina filtert bewust **niet** op
    `user.active`: afgestudeerde leden wiens account later gedeactiveerd wordt,
    horen in de historiek thuis (mét foto). Tombstones (`deletedAt` na een
    account-verwijdering) worden wél weggelaten.
  - **De pagina is een gezichtenmuur, geen contactblad.** Alle posten staan onder
    elkaar op één lichtblauwe band; de postnaam loopt in de linkermarge mee zolang
    je door haar leden scrolt, en de portretten staan zonder kader op de band.
    Daarvoor stond er een vaste rail links met alle posten en een raster kleinere
    foto's per post. Het onderwerp van deze pagina zijn de mensen, en negentig
    gezichten achter elkaar zeggen wat de kring is; de rail liet de indeling meer
    plaats innemen dan de mensen zelf. Wat dat kost, is bewust aanvaard: springen
    naar een post gaat via de chips bovenaan in plaats van via een kolom die altijd
    in beeld staat, en op een smal scherm valt de meelopende marge weg.
    - Twee alternatieven zijn afgewogen en niet gekozen: **panelen per post** (twee
      kolommen witte kaders, halveert de paginalengte maar verkleint de gezichten
      en breekt de alfabetische leesvolgorde in twee kolommen) en een
      **doorzoekbaar register** (tabel met naam, post en functie; het bruikbaarst
      voor twintig jaar historiek, maar dan toont de pagina een databank en geen
      kring meer). Het register blijft een zinnige aanvulling *naast* de muur, niet
      in plaats ervan.
    - Ook afgewogen: **het dagelijks bestuur als donkere band bovenaan**, zodat
      Groep 5 niet alfabetisch tussen Fakbar en IT staat. Niet gekozen bij de muur,
      maar het is een losse laag die er later bovenop kan; ze leunt wel op de
      aanname dat Groep 5 de post met de titels is (in de historiek is dat elk jaar
      sinds 06-07 zo).
- **Historiek-import zonder aparte tabel.** De ~20 vorige praesidia worden
  geïmporteerd als **inactieve `User`-rijen** (enkel naam + foto reëel, de rest
  dummy) met per lid `GroupMembership`-rijen (`groupId`, `year`, `role`,
  `titleNl/En`, `displayOrder`). `year` is het startjaar (2010 = "10-11"). Posten
  die intussen niet meer bestaan, maak je aan als **gedeactiveerde `Group`-rijen**
  (`active=false`, `type=PRAESIDIUM`) zodat hun historiek blijft renderen. Dit is
  een bewuste keuze: geen apart historiek-model, gewoon dezelfde memberships-
  machinerie met inactieve leden.
- **De post "Algemeen" is verwijderd** (hoorde niet in de praesidiumstructuur en
  was niet wisbaar in de admin). Verwijderd uit de seed en via de migratie uit de
  DB.
- **Posten zijn GUI-beheerd.** `Group.code` is geen `GroupCode`-enum meer
  maar een vrije, unieke string, zodat posten via `/admin/groepen` toegevoegd,
  bewerkt en gedeactiveerd kunnen worden. Een post uitzetten (`active=false`) haalt
  ze uit de nieuwe-shift-keuzes maar behoudt de historiek (memberships per jaar);
  posten worden dus gedeactiveerd, niet verwijderd.
- **Een post verleent rollen, geen losse rechten.** Het oude "recht per
  post"-raster is vervangen door rol-grants (`GroupRole`): een post kent rollen toe
  aan elk lid (`DEFAULT`) of enkel aan de verantwoordelijke (`LEADER`). De seed legt
  de rolset: **admin** op IT en Groep 5; **praesidium** (evenementen voor eigen groep +
  foto's uploaden) op elke post; **theokot** op de post Theokot; en **één rol per post**
  (met de postnaam, leeg) toegekend aan die post zelf. **werkgroep** en **medewerker**
  bestaan als toewijsbare rollen maar hangen nog aan geen enkele post. Alles als
  `DEFAULT` (elk lid). De lege rollen vul je met rechten via `/admin/roles`.

### Werkgroepen (BEST, Revue, ...)

- Een **werkgroep** is technisch **dezelfde `Group`** als een post, met een
  discriminator `Group.type` (`PRAESIDIUM` | `WERKGROEP`, default `PRAESIDIUM`).
  Ze deelt de volledige machinerie van de posten: leden per werkingsjaar
  (`GroupMembership`), rol-grants (`GroupRole`, DEFAULT/LEADER) en dezelfde
  add/remove-lid-flow. De seed maakt zeven werkgroepen (BEST, Biomedix, Chemix,
  Existenz, Mechanix, Revue, Statix), elk met een lege rol-container.
- **Waarom een `type`-discriminator en geen apart model?** Werkgroepen "werken
  zoals posten"; een tweede kopie van memberships + rollen + admin-UI zou pure
  duplicatie zijn. Het verschil zit enkel in *waar* ze verschijnen.
- **Niet op /praesidium, wel op /werkgroepen.** `/praesidium`, de admin-tab
  "Posten" en de shift-postkeuzes filteren op `type = PRAESIDIUM`; werkgroepen
  krijgen hun eigen publieke `/werkgroepen` (zelfde ledenraster + werkingsjaar-
  tabjes als praesidium) en een eigen admin-tab "Werkgroepen".
- **Hoe de verantwoordelijke heet, kiest de werkgroep zelf.** Een werkgroep
  wordt niet getrokken door een "verantwoordelijke" maar meestal door haar G3 of
  haar G4, en welke van de twee dat is, verschilt per werkgroep. Eerst was het
  een keuze tussen die twee; sinds oktober 2026 is het vrije tekst
  (`Group.leadLabel`, default `G3`, hoogstens 40 tekens, met G3 en G4 als
  voorstel in het veld), omdat sommige werkgroepen hun trekkers anders noemen.
  Het staat in de werkgroepinstellingen op `/admin/werkgroepen` en vervangt het
  woord "Verantwoordelijke" overal waar die lead benoemd wordt (de ledenlijst en
  het pilletje in het ledenbeheer, de rolkeuze bij lid toevoegen, de kolom
  "Enkel G3/G4" bij de rol-grants, en de ploeg op de publieke `/werkgroepen`).
  Eén veld en niet per taal: "G3" is in beide talen hetzelfde. Een
  **praesidiumpost** houdt wél "Verantwoordelijke": het veld hangt aan `Group`,
  maar enkel werkgroepen tonen het.
- **Op `/werkgroepen` staat de ploeg naast de tekst, niet eronder.** Per
  werkgroep de infotekst links op leesbreedte en de ploeg rechts in de marge,
  als register met een haarlijn, zoals de rail van een contentpagina
  (`vtk-werkgroepen.css`). Bovenaan de kern met een portret en de gele ring, met
  daaronder op een nieuwe regel de leden, als namen met een klein portret in
  twee kolommen. Eerst stond iedereen als grote tegel onder de tekst; een
  werkgroep van zeventien leden zonder profielfoto's werd zo een muur van
  initialen, met "Lid" zeventien keer herhaald, naast een tekst die maar de
  linkerhelft vulde. Vier richtingen werden naast elkaar bekeken (de muur van
  `/praesidium`, portretten met een namenlijst eronder, deze, en een groepsfoto
  met de namen als bijschrift); deze werd gekozen. Onder 900px schuift de ploeg
  onder de tekst.
- **Eigen infotekst + website.** De werkgroep-`description*` is de blurb op
  `/werkgroepen`; `Group.website` is een optionele link (mag zonder schema
  ingevuld worden, wordt genormaliseerd naar `https://`). Beide staan los van de
  naam en de rollen.
- **Wie mag wat.** Leden en rollen beheren vraagt het aparte recht
  `werkgroepen.manage` (los van `groups.manage`, zodat het delegeerbaar is). De
  **infotekst + website** past de G3/G4 van díe werkgroep aan, met
  `werkgroepen.editOwnInfo` via de LEADER-grant; enkel van de eigen werkgroep,
  en `saveWerkgroepInfoAction` toetst dat server-side. Beheerders (met het recht
  of superadmin) zien en beheren alles.
- **Een gewoon werkgroeplid heeft in het beheer bijna niets te doen** (november
  2026). Eerst mocht elk lid de infotekst aanpassen en zag het Mijn budgetten en
  de BO-mappen van zijn werkgroep, en de rol die als DEFAULT aan elke werkgroep
  hing, gaf ook Kassa's. Dat was te ruim: een werkgroep telt tientallen leden,
  en de tekst op de site, de budgetten en de kassa's zijn het werk van de
  G3/G4. Een gewoon lid dient enkel nog zijn eigen rekeningen in
  (`expenses.submit`); de rest gaat via de G3/G4. Zie `docs/permissions.md`.
- **De G3/G4 beheert zijn gewone leden zelf, de verantwoordelijken niet.**
  Met `werkgroepen.manageOwnMembers` voegt de verantwoordelijke van een
  werkgroep leden toe en verwijdert hij ze, enkel voor het huidige werkingsjaar
  en enkel gewone leden. Een andere G3/G4 aanduiden, terugzetten of verwijderen
  blijft bij IT: de verantwoordelijke krijgt extra rechten via de LEADER-grant
  (deur, tickets, rekeningen), en die horen niet door een collega uitgedeeld te
  worden. De ploeg van volgend jaar zet IT ook klaar; een G3 die op 14 juli de
  ploeg van na 15 juli invult, zou rechten uitdelen voor een jaar waarin hij zelf
  misschien geen G3 meer is. Zie `docs/permissions.md`.
- **Footer** linkt naar zowel `/praesidium` als `/werkgroepen`.

### Wie doet wat (taakverdeling binnen een post)

Binnen een post heeft iedereen zijn eigen stuk: bij Theokot een fixer, iemand
voor de verhuur en iemand voor de communicatie, bij Communicatie iemand voor
social media, foto's en het Bakske, bij IT een aanspreekpunt per post. Wie niet
op die post zit, wist niet bij wie hij moest zijn. `/admin/wie-doet-wat` is het
register daarvan.

- **Een taak hoort bij de post, wie ze doet bij het werkingsjaar.** "Verhuur van
  de zaal" is elk jaar een taak van Theokot; enkel de persoon verandert.
  `GroupTask` hangt daarom aan `Group` en blijft staan, en de toewijzing
  (`GroupTaskAssignment`) hangt aan een `GroupMembership`, dus aan één
  werkingsjaar. Op 15 juli begint elke post met dezelfde takenlijst en niemand
  erachter; wie de taak het jaar ervoor deed, staat erbij zolang niemand ze
  heeft. Wie van een post gehaald wordt, verliest zijn taken vanzelf.
- **Een register per post, niet een lijst met de post als kolom.** In het
  ontwerp stond de post als laatste kolom van één lange lijst; dat las als een
  detail van elke rij terwijl het de indeling is. Nu is elke post een eigen
  blok met haar naam en leden bovenaan, haar taken eronder, en onderaan wie nog
  geen taak heeft. De zoekbalk en de postfilters werken over alle blokken; een
  blok zonder treffer valt weg. Vier richtingen werden bekeken (in het
  postenbeheer, een matrix per post, een sleepbord en dit register); het
  register won omdat het de vraag beantwoordt waarmee iemand binnenkomt.
- **Eén of meer verantwoordelijken, en hoogstens één backup.** Het Galabal
  doen er twee; de backup is wie je aanspreekt als de verantwoordelijke niet
  antwoordt, en is nooit ook zelf verantwoordelijk voor dezelfde taak.
- **Een taak kan het aanspreekpunt van een andere post zijn** (`forGroupId`).
  "IT-contact voor Theokot" is een taak van IT, maar staat ook in het blok van
  Theokot, apart onder de eigen taken. Zo vindt Theokot zijn IT'er zonder de
  IT-ploeg te kennen.
- **Zoekwoorden per taak.** Wie een zaal wil huren, zoekt op "huren" en niet
  op "Verhuur van de zaal". De zoekwoorden staan nergens op het scherm; ze
  voeden enkel de zoekbalk.
- **Eéntalig.** Naam en omschrijving van een taak staan in één taal, zoals de
  omschrijving van een rekening: het is interne werking die de post zelf
  schrijft, geen publieke tekst.
- **Wie mag wat.** Kijken is `tasks.view`, de eigen post(en) verdelen
  `tasks.manageOwn`, elke post `tasks.manage`. De eerste twee zitten in de
  geseede rol `praesidium`: elk praesidiumlid moet iemand kunnen opzoeken, en
  elke post verdeelt haar eigen taken. Of dat bij elk lid of enkel bij de
  verantwoordelijke hoort, regel je met de rolgrant van de post, niet in code.
  Verdelen kan enkel in het werkingsjaar van nu; een vorig jaar is historiek.
- **Nog niet publiek.** Het register staat enkel in de admin. Taken tonen op
  `/praesidium` of een persoon vinden via de zoekbalk van de site werd
  voorgesteld, maar vraagt eerst een beslissing over wie dat mag zien.

### Mailinglijsten (opt-in)

- Acht categorieën: **Feest, Career, Sport, Evenementen, Onderwijs, VTK
  International, Eerstejaars, Bakske** (`MailCategory`-enum, opgeslagen als
  opt-in array op `User.mailCategories`).
- **Default staat alles uit (opt-in):** een lid vinkt bij registratie expliciet
  aan waarvoor het mails wil. Bewuste keuze i.p.v. opt-out, om te stroken met de
  verwachting dat je zelf kiest waarvoor je ingeschreven wordt.

## Google Workspace: postadressen, accounts en de kiesploeg

Dit gaat over de **eigen adressen van de kring** (`activiteiten@vtk.be`,
`it@vtk.be`, `2027.g5@vtk.be`) en over de `@vtk.be`-accounts van de leden. De
code staat in `apps/web/lib/google/`; hoe je het opzet en draaiende houdt staat
in `docs/google-workspace.md`.

**Verwar dit niet met de Brevo-sync hierboven.** Dat zijn uitgaande
nieuwsbrieven naar studenten, opt-in per `MailCategory`, met consent als
grondslag. Dit hier zijn ontvangende adressen van de vereniging zelf: je staat
erin omdat je in die post zit, niet omdat je iets aanvinkte. Er is geen enkele
gedeelde regel tussen de twee, enkel een gedeeld sync-stramien (push bij
wijziging plus een reconcile als vangnet). Modelleer nieuwe code hier dus naar
`lib/vault` en niet naar `lib/brevo`.

### Waarom dit bestaat

De samenstelling van de posten en de werkgroepen wisselt elk werkingsjaar, en
tot nu toe werd die wissel **twee keer** ingevoerd: één keer in de admin van de
site (waar ze sowieso moet staan, voor `/praesidium`, rollen en rechten) en één
keer met de hand in de Google Admin console. Daar kwam het aanmaken van
accounts voor de nieuwe kiesploeg bovenop, plus losse vragen ("mag ik van die
lijst af", "wij willen een nieuwe lijst"). Die tweede invoer is wat hier
verdwijnt.

### Een lijst is een regel, geen ledenlijst

Een `MailGroup` beschrijft **wie erin hoort**, niet wie erin zit:

- **bronnen** (`MailGroupSource`): een post, een werkgroep, een kiesploegpost of
  een hele kiesploeg. Optioneel enkel de verantwoordelijke (`membership.role =
  LEAD`), zodat `verantwoordelijken@vtk.be` dezelfde machinerie gebruikt.
- **extra's** (`MailGroupExtra`): losse adressen die er sowieso bij horen (een
  oud-lid, een externe partner, iemand zonder website-account).
- **uitsluitingen**: de uitzondering die je anders in Google zou moeten
  najagen.

`activiteiten@vtk.be` is dus de regel "post Activiteiten + post Groep 5". Dat
g5 in élke postenlijst zit, staat als een **zichtbare bronrij** en niet als
verstopte regel in de code: de volgende IT'er moet het kunnen zien en wijzigen
zonder de code te lezen. Het aanmaakscherm zet die rij vanzelf klaar wanneer je
een lijst uit een post maakt.

### Een wijziging in Google wordt overgenomen, niet teruggedraaid

Eerst was de site de enige bron: wie in de Admin console een lid toevoegde,
zag het binnen de vijf minuten weer verdwijnen ("die bot reverteert al mijn
changes", wgalumni@vtk.be, 17 november 2026). Mensen blijven de Admin console
gebruiken, dus nu werkt de sync in twee richtingen (`lib/google/twoWay.ts`):

- De site onthoudt na elke ronde wie ze in Google zette
  (`MailGroup.syncedMembers`). Een verschil met wat er nu staat, is een mens.
- **Toegevoegd in Google** wordt een los lid op de site, met de notitie
  "toegevoegd in Google". Een uitsluiting voor dat adres valt weg.
- **Verwijderd in Google**: een los lid verdwijnt ook op de site; wie er via
  een bron (een post) in zit, krijgt een uitsluiting "verwijderd in Google".
- Wat op de site veranderde, gaat zoals altijd naar Google.
- Zonder onthouden lijst (de eerste ronde na de migratie, een nieuwe groep)
  neemt de site over wat extra in Google staat en haalt ze niemand weg.
- Eigenaars en beheerders blijven buiten de sync, zoals voorheen.

Het blijft een regel: een in Google toegevoegd lid staat er als los lid, niet
als bron. Wie wil dat een lijst een post volgt, zet de post als bron op de site.

### De 15-juli-wissel kost geen cron

Precies zoals bij de wachtwoordkluis: omdat `GroupMembership` per werkingsjaar
staat en de sync enkel het huidige jaar telt, loopt elke postgebonden lijst op
15 juli vanzelf leeg en vult de eerste reconcile daarna hem met het nieuwe
praesidium. Er is geen jaarwisselactie, en er hoort er ook geen te komen.

Hetzelfde geldt voor "haal mij van die lijst": wie niet meer in een bronpost van
dit jaar zit, verdwijnt bij de eerstvolgende reconcile. Enkel een handmatige
extra vraagt een handeling, en dat is één rij verwijderen.

### Alle groepen vanuit de site, niet enkel de nieuwe

De Admin console is voor het dagelijkse werk onhandig: geen zicht op waarom
iemand in een lijst zit, geen manier om een werkgroep haar eigen lijsten te
laten beheren, en elk jaar dezelfde handelingen. Daarom beheert de site **elke**
groep van de kring, ook de bestaande (`statix.*`, de POC-lijsten, de
jaargroepen), en niet enkel de lijsten die ze zelf aanmaakte.

**Overnemen kopieert en verandert niets in Google.** Wie er als gewoon lid in
stond, komt mee als los lid (een lid van de site wanneer het adres zijn
gekoppelde account is, anders een vrij adres). De eerste sync vindt dus exact
wat er stond. Pas daarna zet iemand de bron (de post, de POC) en wist hij de
overgenomen adressen, met een bevestiging die zegt wie er blijft. Zo kan een
overname nooit in één klik een lijst leegmaken.

**De standaardinstellingen van VTK gelden voor elke beheerde groep**
(Toegangsinstellingen in de Admin console): iedereen mag de eigenaars
contacteren en posten, enkel leden zien de gesprekken en de ledenlijst, enkel
eigenaars en beheerders beheren de leden, externe leden mogen. De sync zet ze bij
elke ronde, niet enkel bij het aanmaken, zodat een groep die iemand met de hand
anders zette, terugkomt. Een groep die bewust anders moet, beheert de site niet
(het vinkje "de site beheert dit adres"). Enkel "wie mag posten" heeft een eigen
vinkje, omdat een interne lijst daar echt van afwijkt; bij het overnemen volgt
het de huidige instelling.

### Jaargroepen: activiteiten_2627 in activiteiten@vtk.be

VTK maakt elk jaar per post een jaargroep (`activiteiten_2627@vtk.be`) met de
leden van dat jaar, en hangt die in de hoofdgroep (`activiteiten@vtk.be`), naast
Groep 5 en de tablet. Die structuur blijft, en de site neemt het jaarlijkse werk
over: een hoofdgroep krijgt een sjabloon (`activiteiten_{jj}`) en een post, en
de sync maakt de jaargroep van het lopende jaar, die van volgend jaar zodra daar
iemand in de post staat, en wisselt op 15 juli de jaargroep in de hoofdgroep.

- **Behouden in plaats van platslaan** (de hoofdgroep rechtstreeks de post laten
  volgen was het alternatief): oude jaargroepen zijn het archief van die ploeg,
  er kan Drive-toegang aan hangen, en wie het adres van vorig jaar nog gebruikt,
  bereikt nog altijd die ploeg.
- **Een jaargroep van een voorbij jaar raakt de sync niet meer aan**
  (`isArchivedYear`). Zou ze de post van dat jaar blijven volgen, dan liep ze
  leeg of veranderde ze, want de site houdt oude jaren minder volledig bij dan
  wat er in Google staat.
- De jaargroep van volgend jaar hangt nog niet in de hoofdgroep: wie al voor
  volgend jaar ingevoerd is, krijgt de mail van de post pas op 15 juli.

### POC-lijsten volgen de verkiezing, niet de invoer

Een POC-lijst (`ene-poc@vtk.be`) hangt aan de POC zoals de site die al
bijhoudt, en bevat de vertegenwoordigers van **één werkingsjaar**
(`Poc.mailYear`). Dat jaar verschuift enkel met de knop "verkozen" op
`/admin/pocs`, per POC of voor alle POC's met vertegenwoordigers in dat jaar.

Niet op 15 juli zoals de posten: de vertegenwoordigers van een nieuw jaar worden
vaak vooraf ingevoerd, en de lijst mag pas wisselen wanneer ze effectief
verkozen zijn. Tot dan krijgt de vorige ploeg de mail.

Een vertegenwoordiger is meestal een student zonder `@vtk.be`-account. Voor een
POC-bron valt de lijst daarom terug op het adres waarmee hij op de site staat,
waar een postenlijst iemand zonder koppeling bewust weglaat. Dat is geen
privéadres dat iemand ongevraagd in een interne lijst zet: het is het adres
waarop een POC-vertegenwoordiger zijn POC-mail verwacht.

### Werkgroepen beheren hun eigen adressen

Statix (en elke werkgroep met een eigen domein aan lijsten) mailde elk jaar een
lijst namen naar IT om `statix.voornaam.naam@vtk.be`-accounts te maken en mensen
in `statix.pr` of `statix.info` te zetten. Dat doet de werkgroep nu zelf:

- **IT geeft de werkgroep een voorvoegsel** (`Group.mailPrefix`). Pas dan kan
  ze iets: lijsten maken die met dat voorvoegsel beginnen, haar eigen lijsten
  (`MailGroup.ownerGroupId`) beheren, en accounts aanvragen. Zonder voorvoegsel
  zou ze een adres kunnen kiezen dat op een post lijkt.
- **Wie dat binnen de werkgroep mag, is wie haar leden mag beheren**
  (`werkgroepen.manageOwnMembers`, met dezelfde regel als in
  `lib/werkgroepMembers.ts`). Geen nieuw recht: wie de ploeg samenstelt, beslist
  ook wie in welke lijst zit.
- **Een werkgroep zet enkel haar eigen leden van dit werkingsjaar in een lijst**,
  plus vrije adressen. Bronnen als posten, kiesploegen en POC's blijven IT.
- **Accounts worden aangevraagd, niet aangemaakt.** IT of de vice
  (`googleAccounts.manage`) keurt goed, en dan maakt de site het account meteen.
  Een account kost een licentie en is een adres van de kring; dat beslist niet
  de werkgroep alleen.
- **Een werkgroepaccount is een tweede account** (`WerkgroepAccount`), naast het
  persoonlijke op `User`. In een lijst van de werkgroep komt het werkgroepadres,
  elders het persoonlijke (`memberAddress`); wie enkel een werkgroepaccount
  heeft, krijgt dat overal.

### Wat de sync nooit doet

Drie grenzen, om dezelfde reden als bij de kluis: een bug in een sync die alles
mag, wist dingen die niemand kan terughalen.

- **Enkel gekoppelde groepen.** Een Google-groep zonder `MailGroup`-rij wordt
  niet aangeraakt; enkel het overnemenscherm leest de lijst van groepen. IT kan
  dus lijsten met de hand blijven beheren zonder dat wij ze leegmaken.
- **Enkel gewone leden.** `OWNER` en `MANAGER` van een groep blijven staan, ook
  als ze niet in onze berekening zitten. Daar zit het botaccount tussen, en een
  sync die zichzelf uit de groep gooit kan nadien niets meer rechtzetten.
- **Nooit zelf een groep verwijderen.** Verdwijnt de bron (post opgeheven), dan
  laten we de groep staan en beheren we ze niet meer. Aan een groepsadres hangt
  het archief van de conversaties, en het adres staat op affiches, in
  mailhandtekeningen en op de site van een bedrijf. Verwijderen gebeurt enkel
  door iemand met `mailgroups.manage`, op het overzicht; zie "Opruimen" hieronder.

### Opruimen: een mens verwijdert, met de leden ernaast

Na het overnemen stonden er ruim zevenhonderd groepen op de site, waarvan een
groot deel van lang geleden (`activiteiten_1112`, `cantus_1617`). Wie wil weten
of zo'n groep weg mag, wil weten of er nog iemand in zit die nu bij de kring
hoort. Daarom toonde het overzicht per groep **hoeveel leden nog actief zijn**, en
klikte dat cijfer open tot de lijst met per adres de status. Na het grote
nakijken is die kolom weg (zie "Google Admin: één item, tabbladen erin"); de
regel hieronder geldt nog voor de nakijkmodus en het venster met de leden.

- **Actief** is een post, werkgroep of jaarwerking dit werkingsjaar, een lopende
  kiesploeg, of een studie die dit academiejaar bevestigd is (dezelfde grens als
  de mailinglijsten). Een andere groep van de kring telt als actief wanneer er,
  **hoe diep ook**, iemand actief in zit: `24urenloop` bevat `sport`, dat
  `sport_2627` bevat, en daar zit de ploeg. Eén niveau diep (de eerste versie)
  toonde `24urenloop` als "niemand", en dat was misleidend.
- **Een groep die naar dit of volgend werkingsjaar heet** (`sport_2627`,
  `activiteiten_2728`) is per definitie van de huidige ploeg, ook wanneer haar
  leden nog geen gekoppeld account hebben. Ze valt nooit onder "Niemand meer
  actief"; het overzicht zegt "groep van dit jaar".
- In het venster met de leden klik je een geneste groep open, met het pad
  erboven: zo zie je waarom een groep actief telt. Bewust **niet** wanneer iemand laatst in
  Google aanmeldde: een oud-praesidiumlid dat zijn mailbox nog gebruikt, is geen
  reden om `cantus_1617` te houden. De regel staat in `lib/google/activity.ts`.
- Bij nul actief toont de rij **het jongste jaar** waarin nog iemand actief was
  ("laatst 17-18"), of "niemand gekend" wanneer de site geen enkel adres kent.
  Dat jaar zegt meer dan de naam van de groep.
- **Verwijderen haalt de groep in Google weg**, met haar aliassen en het archief
  van haar berichten, en daarna de regel op de site en het adres als los lid in
  andere lijsten (anders probeert de sync elke vijf minuten een groep toe te
  voegen die niet meer bestaat). Wie erin zat, staat per groep in het
  adminlogboek. Terugzetten kan niet vanuit de site, en dat zegt de bevestiging.
- **In bulk**, tot 200 per klik: zoeken (`activiteiten_`), alles in de filter
  aanvinken, verwijderen. De bevestiging noemt de adressen, telt de leden en
  waarschuwt wanneer er een groep met nog actieve leden tussen zit.
- **Eén uitzondering:** de jaargroep van dit of volgend werkingsjaar van een
  hoofdgroep met een sjabloon. Die maakt de sync bij de volgende ronde opnieuw
  aan, dus die slaat de verwijdering over en zegt waarom.
- "Loskoppelen" blijft bestaan naast verwijderen: dat haalt enkel de regel hier
  weg en laat de groep in Google staan.

### Nakijken, één voor één

Zevenhonderd groepen nakijken in een tabel is omslachtig: telkens openen,
terugkeren, de volgende zoeken. De nakijkmodus (`/admin/groepsadressen/nakijken`)
toont de groepen van de huidige filter één voor één, met wie erin zit en de
status per adres, en drie knoppen: **Houden** (H), **Weg ermee** (V) en
**Overslaan** (S); met de pijltjes ga je vooruit en terug.

- **Een beslissing wordt bewaard** (`MailGroup.reviewDecision`), zodat je kan
  stoppen en later verdergaan: de nakijkmodus begint bij de eerste groep die nog
  niet nagekeken is. Het overzicht toont "op weg" of "houden" bij de groep.
- **"Weg" verwijdert nog niets.** De groep komt op de lijst "Te verwijderen"
  (ook een filter op het overzicht), en die bevestig je in één keer, met
  dezelfde bevestiging als de bulkverwijdering. Een vergissing tijdens het
  doorklikken is zo nog terug te draaien met "Beslissing wissen".
- **De filter van het overzicht gaat mee**: wie "Niemand meer actief" of één
  categorie aanklikt en dan "Eén voor één nakijken", ziet precies die groepen,
  in dezelfde volgorde (`lib/google/overview.ts` is de gedeelde lijst).
- Tijdens het nakijken kan je de groep meteen in een categorie zetten; een
  geneste groep klik je open zoals in het venster op het overzicht.
- Geen regel in het adminlogboek per beslissing (zevenhonderd regels zeggen
  niets); de verwijdering zelf staat er wel in, met wie erin zat.

### Google Admin: één item, tabbladen erin

De groepsadressen hadden boven hun overzicht een rij links (Overnemen uit
Google, Accountaanvragen, Accounts aanmaken, Organisatie-eenheden, Accounts
koppelen), elk naar een losse pagina met "Terug naar groepsadressen", en een
grote knop "Nu synchroniseren" die bijna nooit nodig is. Op vraag van de
beheerder (november 2026) is het een eigen item in de zijbalk, **Google
Admin**, met tabbladen zoals Media en Tickets.

- **Wat zelden gebruikt wordt, is een icoon naast het zoekveld**: "Nu
  synchroniseren" (de sync draait toch elke vijf minuten) en "Eén voor één
  nakijken" (een keer per jaar). "Nieuw groepsadres" werd net prominenter,
  rechtsboven, want dat stond in een dichtgeklapt blok onderaan.
- **Een nieuw adres krijgt meteen zijn bronnen, losse leden en categorie**, in
  één formulier (`/nieuw`). Eerst een lege groep maken en dan op de detailpagina
  vullen, was twee keer hetzelfde werk. Een werkgroep krijgt enkel het adres;
  haar leden zet ze er op de volgende pagina in.
- **Geen categoriechips meer boven de lijst**: de lijst is onder "Alle" al per
  categorie gegroepeerd in blokken die dichtklappen, en twee manieren om
  hetzelfde te kiezen was er een te veel. `?categorie=` werkt nog (de
  nakijkmodus gebruikt het).
- **Zoeken gebeurt in de browser, met Cmd/Ctrl+F**, en de zoekterm en de open
  blokken staan in de URL (`?q=`, `?open=`, met `history.replaceState`). Wie een
  adres opende en terugkeerde, begon anders met alles dicht en een leeg
  zoekveld. De link "Groepsadressen" op een adres gaat naar dezelfde lijst
  (`overviewMemory.ts`). Een tweede Cmd+F in het veld opent de zoekbalk van de
  browser, zodat het gewone gedrag bereikbaar blijft.
- **Geen kolom "nog actief" en geen "x zonder actieve leden" meer.** Dat was
  het werktuig voor het grote nakijken; daarna bleven vooral alumnilijsten over
  waarin niemand "gekend" is, en die horen te blijven. Het venster met wie erin
  zit (een klik op "wie erin zit") toont de status per adres nog wel.
- **Organisatie-eenheden** kiest de OU in een zoekbare keuzelijst in plaats van
  een rij chips, leest enkel de velden die het scherm toont (`listUsersLite`)
  in een eigen `Suspense`, en toont 100 rijen per keer. Het terugzetten uit het
  logboek staat onderaan en dicht: dat was één keer nodig.

### Categorieën: ordening, geen regel

Zevenhonderd adressen in één alfabetische lijst zijn niet te overzien. Een
groepsadres kan in één categorie staan, met hoogstens één niveau
subcategorieën (Praesidium › Activiteiten). Dieper maakt van de filterrij een
boom die niemand overziet.

- De categorieën waren eerst chips boven de lijst; die zijn weg sinds de
  blokken hieronder er zijn (zie "Google Admin: één item, tabbladen erin").
- **Onder "Alle" is de lijst per categorie gegroepeerd**, in blokken die
  standaard dicht staan, met de subcategorieën als blokken erin en "Zonder
  categorie" als laatste. Het vinkje van een blok neemt alles erin. Bij een
  zoekterm of een filter staan de blokken open: dan wil je zien wat gevonden is.
- **Aanvinken werkt zoals in een bestandsbeheerder**: shift-klik neemt alles
  tussen de vorige klik en deze (op het vinkje of op de rij), Ctrl- of Cmd-klik
  op de rij vinkt aan in plaats van te openen.
- **Toewijzen gebeurt in bulk**: aanvinken (of alles in de filter) en "In
  categorie zetten". Per groep kan het ook bij Instellingen.
- Een categorie zegt niets over wie erin zit: de sync leest ze niet. Weghalen
  laat de adressen staan, zonder categorie; de subcategorieën gaan mee.
- **Een categorie kan bij een werkgroep horen** (Werkgroepen › Biomedix), in
  te stellen met het potlood bij "Categorieën". Werkgroepen › Biomedix had 28
  adressen, en "Beheerd door werkgroep" adres per adres invullen was voor 78
  adressen een middag werk. Het is **geen overerving** die de sync of de
  rechten lezen: opslaan zet de werkgroep als `MailGroup.ownerGroupId` op de
  adressen, zodat elke bestaande check op `ownerGroupId` blijft kloppen.
  - Ze komt op elk adres rechtstreeks in de categorie zonder werkgroep, of met
    nog de vorige werkgroep van de categorie. **Een adres met een andere
    werkgroep houdt die**: dat is een bewuste uitzondering, en de melding zegt
    hoeveel er zo zijn. Een werkgroep weghalen haalt ze dus ook enkel weg waar
    de categorie ze gezet had.
  - Een adres dat later in de categorie komt (in bulk, bij Instellingen of bij
    een nieuw adres) en nog geen werkgroep heeft, krijgt ze erbij. In bulk
    neemt verplaatsen niemand het beheer af: een adres met een werkgroep houdt
    de zijne. In een formulier wordt ze enkel voorgesteld, zodat "Geen" kiezen
    mogelijk blijft.
  - Een subcategorie kiest zelf; die van de hoofdcategorie loopt niet door.
  - **Omgekeerd volgt de categorie de werkgroep** (november 2026). Een lijst
    die een werkgroep zelf aanmaakt (`mechanix.g4@vtk.be`), of een adres dat
    een werkgroep als eigenaar krijgt, komt zonder gekozen categorie meteen in
    die van haar werkgroep. Eerst stond ze onderaan bij "Zonder categorie" en
    moest iemand van IT ze er met de hand in zetten. Heeft de werkgroep twee
    categorieën, dan wint de subcategorie (Werkgroepen › Mechanix), en bij twee
    de oudste. Een gekozen categorie blijft altijd staan.
- Alfabetisch, zonder handmatige volgorde, zoals de rollen.
- De automatische soorten (posten, jaargroepen, POC's) blijven als kleine chips
  naast de opruimfilters. "Met de hand" is weg: dat was elke overgenomen groep
  en zei dus niets.

### Eén groepsadres in tabbladen

De detailpagina was vijf secties onder elkaar, en bij een overgenomen lijst
stond elk adres twee keer (bij "Wie erin zit" en bij "Losse leden"). Vier
richtingen zijn op een bord vergeleken (tabbladen, één lijst met de regels
erboven, regel en resultaat naast elkaar, dichtgeklapte kaarten); gekozen zijn
de **tabbladen**: Leden, Bronnen, Jaargroepen en Instellingen.

- **Leden is één tabel**: elk adres één keer, met waarom het erin zit (via een
  bron, los, jaargroep, uitgesloten) en of het nog actief is, plus de knop om
  een los lid of een uitsluiting weg te halen. Toevoegen staat bovenaan die
  tabel, met een keuze tussen een lid van de site en een mailadres.
- Bovenaan de pagina een zin die de groep samenvat ("9 leden, waarvan 2 nog
  actief. Geen bronnen, enkel 9 losse adressen.").
- Het tabblad staat in de URL (`?tab=instellingen`). Loskoppelen en
  verwijderen staan onderaan Instellingen.
- Keuzes uit een lange lijst (bron, post, categorie) zijn een zoekbare
  keuzelijst (`SearchPicker`), geen keuzelijst van de browser.

### Accounts koppelen begint bij de mensen

Het koppelscherm toonde elk vrij `@vtk.be`-account (ruim zevenhonderd, meestal
oud-leden) met naast elk een keuzelijst van leden. Wat er toe doet, is de
andere richting: **wie een post heeft en nog niet gekoppeld is**, want die valt
uit elke lijst. Dat zijn er tientallen, en die staan nu bovenaan, elk met de
vrije accounts in een zoekbare lijst en een link naar "Accounts aanmaken" voor
wie er nog geen heeft. De accounts zonder lid en de al gekoppelde staan
dichtgeklapt eronder; die eerste lijst toont enkel wat bij de zoekterm past, en
hoogstens vijftig.

### Deze adressen ontvangen mail van buiten

Dat is het grote verschil met een nieuwsbrieflijst en het is de valkuil bij het
aanmaken: een groep met Google's defaults kan mail van externe afzenders
weigeren of naar moderatie sturen, en dat merk je pas wanneer een bedrijf klaagt
dat het nooit antwoord kreeg. "Wie mag posten" en "externe leden toegelaten"
zitten in de **Groups Settings API**, een aparte API van Directory, en worden
door de sync expliciet gezet in plaats van aan de default overgelaten.

### Gedeelde drives volgen de groepen, niet de mensen

Wie in het praesidium of in een kiesploeg komt, hoort ook bij de gedeelde drive
te kunnen (`Praesidium`, `Kiesploegen`). Daar is **geen Drive-koppeling** voor
gebouwd, en dat is een bewuste keuze: een gedeelde drive kan een **Google-groep**
als lid hebben, en die groepen beheren we al.

Zet de groep één keer met de hand op de drive, en de toegang volgt vanaf dan
precies dezelfde regel als het mailadres. Iemand toevoegen aan een post geeft
hem in één beweging de mailinglijst en de drive; iemand die de post verlaat,
verliest allebei. De drives van VTK staan trouwens al zo ingesteld (`Praesidium`
toont "3 groepen", `Kiesploegen` "1 groep").

- **Daarom bestaat het brontype "elke praesidiumpost".** `praesidium@vtk.be` is
  niet vijftien bronrijen die je moet aanvullen zodra er een post bijkomt, maar
  één regel. Hetzelfde voor "elke werkgroep".
- **We nemen de Drive-scope niet.** Die is breed, en wat ze zou opleveren is het
  automatiseren van een handeling die je per drive één keer doet. Dat is de
  verkeerde ruil.
- **Val: een los adres in zo'n groep krijgt óók drive-toegang.** Een oud-lid dat
  je met zijn privéadres aan `praesidium@vtk.be` toevoegt om mails te blijven
  krijgen, kan dan bij de bestanden. Wil je dat scheiden, gebruik dan een aparte
  groep voor de drive (zonder losse adressen) en hang de mailinglijst ergens
  anders aan.
- **De toegang volgt niet meteen.** Google cachet groepslidmaatschap voor Drive;
  reken op minuten tot soms langer. Wie net toegevoegd is en "ik zie niets"
  zegt, moet gewoon even wachten en opnieuw laden.
- **Een lid weghalen wist geen bestanden.** In een gedeelde drive is de drive de
  eigenaar, niet de persoon. Dat is precies waarom de kring gedeelde drives
  gebruikt en niet iemands "Mijn Drive".

### Identiteit: het `@vtk.be`-adres staat op de gebruiker

De site kent `jarne.plessers@student.kuleuven.be` (KU Leuven SSO), Google kent
`jarne.plessers@vtk.be`. Die twee bij elke sync op naam matchen is vragen om
ellende: naamgenoten, dubbele voornamen, tussenvoegsels. De koppeling staat
daarom **één keer opgeslagen op de `User`-rij** (`googleUserId`, het immutable
id van Google, plus `googleEmail`), en wordt op drie manieren gelegd:

1. **De site maakt het account zelf aan** (kiesploeg-flow hieronder). Dan klopt
   de koppeling per constructie.
2. **Zelfbediening met Google-login**, beperkt tot `hd=vtk.be`. Het lid logt één
   keer in met zijn VTK-account en de koppeling is geverifieerd.
3. **Een koppelscherm in de admin** met kandidaten op naam, om de bestaande
   accounts in te halen. Eenmalige kost.

**Voor praesidium- en werkgroepleden is (2) verplicht.** De gate staat naast de
onboarding en de studiebevestiging in `gateRedirect()` in `apps/web/proxy.ts`,
en niet in een layout: zie `docs/onboarding-study-gate.md` voor de oneindige
refetch-lus die dat oplevert.

Drie dingen die daar stil mislopen als je ze vergeet:

- `hd=vtk.be` op de autorisatie-URL is een **filter voor de gebruiker, geen
  beveiliging**. Controleer server-side dat het adres op `@vtk.be` eindigt en dat
  Google het als geverifieerd teruggeeft.
- Zet `prompt=select_account`. Zonder dat pakt Google het account dat toevallig
  in de browser ingelogd is, en dat is bij de helft van de leden hun privé-Gmail.
- Wie het tóch met een privéadres probeert, krijgt geen vage fout maar: "Dit is
  `jarne@gmail.com`. Log opnieuw in met je VTK-adres."

**De gate heeft een ontsnapping.** Wie nog geen `@vtk.be`-account heeft, kan
niets doen aan wat de gate vraagt, en een gate die zo iemand van de hele site
houdt is een storing en geen maatregel. De knop "ik heb nog geen VTK-account"
zet `User.googleLinkDeferredAt` en laat het lid een week door; daarna staat de
gate er weer. Dat veld is meteen ook de lijst voor IT van wie op een account
wacht.

**Een lid zonder koppeling wordt niet stil overgeslagen.** Het beheerscherm
toont "3 leden nog niet gekoppeld" bij de lijst. Zijn privéadres in een intern
postadres zetten kan, maar enkel met een bewuste klik: anders gaat interne mail
naar een gmail-adres zonder dat iemand die keuze maakte.

### De kiesploeg is een aparte structuur

Een kiesploeg heeft **eigen posten die niets met de praesidiumposten te maken
hebben** (marketing, ...), bestaat al vóór het werkingsjaar waarin ze aantreedt,
en verdwijnt daarna. Ze krijgt daarom een eigen model (`Kiesploeg` met jaar,
code, formele naam zoals "Kiesploeg Delta" en een informele naam die pas later
gekozen wordt) met eigen posten en leden, en **niet** een derde waarde in
`GroupType`. Gedeeld wordt enkel de mailinglijst-machinerie: een kiesploegpost
is gewoon een bron zoals een gewone post er een is.

De informele naam mag leeg blijven: de adressen hangen aan de code, niet aan de
naam.

#### De levensloop

1. **Enkel de g5 is bekend.** Zij krijgen `voornaam.achternaam@vtk.be` met een
   alias `kiesploeg<code>.voornaam.achternaam@vtk.be`, plus de groepen
   `<code>.g5@vtk.be` en `<code>.beheer@vtk.be` (de twee beheerders).
2. **De volledige ploeg komt erbij.** Zelfde adresvorm, maar: **geen
   verzendrecht** en **een mailbox die meteen doorstuurt** naar een adres dat ze
   zelf opgeven. Per persoon kan een beheerder dat opheffen (de marketingmensen
   moeten wel kunnen mailen).
3. **Mensen vallen af of komen erbij.** Lidmaatschap aanpassen in de admin, de
   reconcile zet Google recht.
4. **Verkozen: de postverdeling voor volgend werkingsjaar wordt ingevoerd.** Dat
   kan nu al: `workingYearTabs()` toont een vooruit aangemaakt jaar en
   `parseWorkingYear()` aanvaardt tot vijf jaar vooruit. Op 15 juli kantelt
   `currentWorkingYear()`, en de eerstvolgende reconcile zet de nieuwe mensen in
   de postenlijsten, maakt hun mailbox vrij en geeft hun verzendrecht.

#### Adressen zijn sjablonen, geen code

In de bestaande conventie staat de code op drie verschillende plaatsen
(`kiesploeg2027.voornaam.achternaam`, `2027.g5`, `marketing.2027`). Dat is
precies het soort afspraak dat volgend jaar anders is, dus de vormen staan als
**sjabloon op de kiesploeg-rij** met `{code}`, `{voornaam}`, `{achternaam}` en
`{post}`, met een voorbeeldregel eronder in de admin.

**Aanmaken gaat altijd via een voorbeeldscherm**
(`/admin/groepsadressen/accounts`, recht `googleAccounts.manage`). Je kiest een
post of een kiesploeg, ziet de volledige lijst voorgestelde adressen met een
vinkje per persoon, en pas dan gaat er iets naar Google. Het scherm herberekent
het voorstel server-side bij het uitvoeren: een adres dat de browser meestuurt,
is een adres dat de browser kan wijzigen.
Een mailadres is achteraf lastig te veranderen, en namen met accenten,
tussenvoegsels of naamgenoten (`jan.vandenbroeck` versus `jan.van.den.broeck`)
los je beter met ogen op dan met een regel. De normalisatie zelf is: kleine
letters, diacritics weg, niet-alfanumeriek weg, spaties in de achternaam
samengeplakt, en bij een botsing een cijfer erachter.

#### De standaardlijsten worden in één klik aangemaakt

De standaardvormen volgen sinds november 2026 wat VTK effectief gebruikt:
`epsilon.g5@vtk.be` (`{code}.{post}`) en
`voornaam.naam.kiesploegepsilon@vtk.be` (`{voornaam}.{achternaam}.kiesploeg{code}`),
met de naam van de ploeg als code. Bestaande ploegen houden hun eigen sjablonen.

De knop "standaardlijsten aanmaken" maakt per kiesploegpost een groepsadres uit
het lijstsjabloon, met **twee zichtbare bronrijen**: die post en de g5 van de
ploeg. Dat de g5 in elke lijst zit, staat dus in de bronnenlijst en niet als
regel in de sync, precies zoals bij Groep 5 en de praesidiumposten. Bestaande
adressen worden overgeslagen, zodat de knop twee keer indrukken niets breekt.

#### De accountstaat is afgeleid, met een override

Net als het groepslidmaatschap wordt de staat van een account **berekend** en
niet als losse knoppen bijgehouden (`desiredAccountState`):

- **enkel ontvangen** (`RESTRICTED`): zit enkel in een kiesploeg. Geen enkel
  uitgaand bericht; de mailbox mag doorsturen.
- **mailen vanaf het kiesploegadres** (`ALIAS_SENDER`): een kiesploeglid dat de
  ploeg aanduidt (het vinkje per lid). Vanaf het primaire adres mailt **geen
  enkel** kiesploeglid voor de ploeg aantreedt: dat adres wordt pas na 15 juli
  van hen, en enkel als ze een post krijgen.
- **volwaardig** (`FULL`): zit in een post of werkgroep van het huidige
  werkingsjaar.
- **geschorst** (`SUSPENDED`): zie "Na de verkiezing" hieronder.

Dat zijn er twee voor de kiesploeg en niet één met een override "mag mailen",
omdat VTK het zo vroeg: de paar mensen die voor de ploeg mailen, doen dat als
ploeg, vanaf `voornaam.naam.kiesploegepsilon@vtk.be`, en de rest leest enkel
mee. Elke staat heeft zijn eigen organisatie-eenheid met een eigen
routing-regel.

**Een afgeleide staat mag automatisch upgraden, nooit automatisch degraderen**
(`transitionAllowed`). Zonder die regel verliest op 15 juli het hele vertrekkende
praesidium in één reconcile zijn mailbox en zijn verzendrecht, want hun
memberships van vorig jaar tellen dan niet meer mee. Een volwaardig account
wordt dus nooit vanzelf beperkt of geschorst; een account waarvan de site de
staat nooit zette, ook niet.

#### Een praesidiumlid in de kiesploeg krijgt geen tweede account

Wie al `voornaam.naam@vtk.be` heeft (de huidige g5 die de nieuwe ploeg trekt),
krijgt bij "accounts aanmaken" enkel het kiesploegadres erbij als alias, en als
afzender wanneer hij mag mailen. Een tweede account zou zijn mail over twee
mailboxen verdelen, en op 15 juli zou het nieuwe precies het adres zijn dat hij
al had. Zijn staat blijft volwaardig: die degradeert de sync niet.

#### Na de verkiezing

Wie verkozen wordt, zit daarom nog niet in het praesidium: het gebeurt dat
iemand in de kiesploeg zat, verkozen werd, en toch geen post kreeg. Daarom
beslist niet de verkiezing maar **de postverdeling van het nieuwe werkingsjaar**,
en gebeurt alles op 15 juli, wanneer `currentWorkingYear()` kantelt:

- **Het kiesploegadres verdwijnt bij iedereen van de ploeg**
  (`transitionKiesploegen`). Op 15 juli en niet bij de verkiezing: tot dan is
  het het adres waarmee de ploeg als ploeg mailt. Mail naar dat adres bouncet
  daarna; dat is gekozen, het adres hoorde bij de campagne.
- **Wie een post heeft, wordt volwaardig**: eigen mailbox, mailen vanaf het eigen
  adres, doorsturen uit.
- **Wie geen post kreeg, wordt geschorst**, niet verwijderd. Een geschorst
  account kan niet aanmelden en kost op termijn geen licentie, maar het adres
  blijft gereserveerd en het account kan terug open. Verwijderen is onomkeerbaar
  en het adres komt dan niet meteen vrij.

Twee vangnetten, omdat dit het enige is wat de sync uit zichzelf afsluit:

- **Zonder postverdeling schorst de sync niemand** (`postsEnteredFor`). Anders
  schorst de eerste ronde na 15 juli de hele ploeg wanneer niemand de posten op
  tijd invulde. Het kiesploegscherm toont vooraf wie er geschorst zou worden.
- **Een schorsing opheffen is een knop**, en daarna schorst de sync dat account
  niet opnieuw (`KiesploegMember.keepAccount`). Krijgt iemand later toch een
  post, dan maakt de sync hem vanzelf volwaardig.

### Kiesploegaccounts zonder Gmail

Sinds december 2026 krijgt een kiesploeg geen kiesploegadres (alias) en geen
afzender meer. VTK vroeg het zo: alle mail van de ploeg loopt over de
privéadressen van de leden, en wat de ploeg aan Google heeft, zijn de chats,
agenda's en drives van `epsilon@vtk.be`.

- **Wie al een account heeft** (het praesidium dat in de ploeg stapt), krijgt
  niets nieuws: dat account komt in `epsilon@vtk.be` en in de lijst van zijn
  post. Een tweede account of een alias zou de mail over twee plaatsen
  verdelen.
- **Wie er nog geen heeft**, krijgt `voornaam.naam@vtk.be` in een OU per ploeg
  (`Kiesploeg.orgUnitPath`, standaard `/Kiesploeg Epsilon`) waar Gmail uit
  staat: de staat **zonder Gmail** (`NO_GMAIL`). Een OU per ploeg en niet één
  gedeelde, omdat twee ploegen tegelijk lopen en elk hun eigen regels en
  opruiming hebben.
- **Mail naar dat adres gaat naar het privéadres via de recipient address map**
  van het domein. Zonder Gmail kan de Gmail API niet doorsturen, en voor de map
  is er geen API, dus de site maakt het bestand en de beheerder plakt het. Een
  handeling per lichting nieuwe leden, tegen een mailbox die niemand leest.
- **De standaardlijsten staan in de categorie Kiesploegen › {naam}** op
  /admin/groepsadressen, aangemaakt wanneer ze ontbreekt. Een ploeg heeft ook
  een lijst voor de hele ploeg (`Kiesploeg.teamTemplate`, standaard
  `{code}@vtk.be`) met de hele ploeg als bron.
- **Leden komen in bulk binnen**: de ploeg komt als rekenblad of
  formulierantwoorden, dus "Leden toevoegen" leest een geplakte lijst
  (r-nummer, adres op de site of naam; een ander adres wordt het privéadres) en
  laat enkel de twijfelgevallen kiezen. Eén voor één toevoegen duurde bij
  zestig mensen een avond, en admin.google.com deed het sneller.
- Op 15 juli verandert er niets aan de regel "upgraden mag, degraderen niet":
  wie een post krijgt, wordt volwaardig en verlaat de OU van de ploeg.

Ploegen van daarvoor (zonder `orgUnitPath`) houden het oude verloop met
`RESTRICTED`/`ALIAS_SENDER` tot hun 15 juli; de migratie zet er geen OU op.

### Het eerste wachtwoord is het r-nummer

Sinds december 2026 is het eerste wachtwoord van een account dat de site maakt
het r-nummer van het lid, in kleine letters (`r0939342`), en niet meer een
willekeurig wachtwoord dat één keer op het scherm stond. VTK vroeg het zo: een
tabel van zestig wachtwoorden één voor één doorgeven was het traagste stuk van
het aanmaken, en een lid kent zijn eigen r-nummer.

De afweging: een r-nummer is geen geheim, dus tot de eerste aanmelding kan wie
het nummer en het adres kent, het account overnemen. Dat venster blijft klein
doordat Google bij de eerste aanmelding een nieuw wachtwoord eist
(`changePasswordAtNextLogin`), en een kiesploegaccount heeft geen Gmail. Wie
geen geldig r-nummer heeft, krijgt nog steeds een willekeurig wachtwoord.

### Wat handmatig in de Admin console blijft

**Verhinderen dat iemand mailt vanaf zijn primaire adres kan niet via een API.**
In Gmail staat het primaire adres altijd in "Verzenden als" en dat is niet weg te
nemen; de enige afdwinging is een routing-/compliance-regel (Apps > Gmail >
Routing, uitgaand, actie Reject), en daar is geen publieke API voor.

De oplossing is dat die regel **eenmalig** op een **organisatie-eenheid** staat
(bijvoorbeeld `/Kiesploeg/Beperkt`) en dat de sync mensen in en uit die OU
verplaatst: `orgUnitPath` staat wél gewoon op de user in de Directory API.
Diezelfde OU regelt meteen de Gmail-service en de licentie. Handwerk dat je één
keer doet, lidmaatschap dat volledig geautomatiseerd is.

Wat we wél programmatisch afdwingen, is dat de alias de **standaardafzender** is
(`users.settings.sendAs` in de Gmail API). In de praktijk stuurt zo iemand dus
vanzelf vanaf zijn kiesploegadres, en de OU-regel vangt op wie het omzeilt.

### Vallen waar we in gaan lopen

- **De Gmail API werkt per gebruiker.** `sendAs` en automatisch doorsturen
  vragen domain-wide delegation waarbij je die ene gebruiker impersonateert, met
  eigen scopes. Dat is iets anders dan de Directory API, die je als
  admin-subject aanroept.
- **Een doorstuuradres moet bevestigd worden.** Gmail stuurt daarvoor een mail
  naar het doeladres. Dat is hier geen probleem maar een kenmerk: die bevestiging
  is meteen het bewijs dat het adres van hen is.
- **Een licentie kost geld vanaf dag één.** Elk kiesploeglid krijgt een
  volwaardige licentie met mailbox (bewuste keuze: betrouwbaarder dan een
  constructie zonder mailbox, en de omschakeling op 15 juli is één call). Bij een
  ploeg van zestig mensen is dat een begrotingspost, geen detail.
- **Het adres van een verwijderde gebruiker komt niet meteen vrij.** Dus geen
  accounts verwijderen; suspenderen.
- **De service-account-sleutel is een zwaar geheim.** Met domain-wide delegation
  kan die in principe beheerders aanmaken. Ze staat versleuteld in `Setting`
  (`google.config`, via `lib/secrets.ts`) achter een superadmin-scherm, precies
  zoals de organisatiesleutel van de kluis, en krijgt enkel de scopes die ze
  nodig heeft. `admin.directory.user` komt er pas bij wanneer we effectief
  accounts aanmaken.

#### Het wachtwoord wordt één keer getoond, nooit bewaard

Het gegenereerde wachtwoord staat na het aanmaken in de resultatentabel en
verdwijnt bij het herladen; het account staat op `changePasswordAtNextLogin`.
Bewust niet gemaild vanuit de site: dan zou er een wachtwoord in een mailbox
blijven liggen, en het adres waar we het naartoe zouden sturen is precies het
adres dat we nog niet geverifieerd hebben. De g5 geeft het door.

Dat is ook waarom het scherm er expliciet bij zegt dat de lijst na het verlaten
weg is. Een ploeg die haar wachtwoorden kwijt is voor ze ze doorgaf, is een
avond werk voor niets.

### Nog te beslissen

- Wat er gebeurt met het account van iemand die de kring verlaat, en na hoeveel
  tijd (mail en Drive-bestanden hangen eraan). Tot dat beslist is, degradeert de
  sync niemand automatisch en suspendt ze niemand.
- (Beslist in november 2026: de kiesploegalias verdwijnt op 15 juli, zie "Na
  de verkiezing".)

## Kalender: de agenda en de week

De kalender heeft drie weergaven: het raster met affiches (de standaard), de
agenda en de week. De agenda en de week zijn in oktober 2026 herwerkt; vijf
richtingen werden in een canvas naast elkaar gelegd.

### Het raster toont altijd de komende twee weken

Het raster met affiches werkt per maand, en op het einde van een maand stond er
daardoor bijna niets: op 30 oktober één kaart, terwijl de evenementen van begin
november gewoon gepland waren. In de maand van vandaag loopt het raster daarom
door tot de komende veertien dagen erin staan, in hele weken zoals de rest van
het raster (`posterGridDays`). De kop zegt dat dan ook ("Oktober - november
2026"). Bladeren blijft per maand; een andere maand toont enkel haar eigen weken.

### De agenda blijft een maandraster

Een lijst per dag (zoals /shift) en twee weken naast elkaar als agendaboek
werden bekeken en afgewezen: de agenda moet
als een kalender blijven aanvoelen. Wat er wel veranderde:

- **Geen paneel naast het raster.** Een dagpaneel rechts nam net de breedte af
  waar het raster al tekort aan had. De dag die je aanklikt, klapt onder zijn
  week open, met dezelfde kaarten als in het raster (affiche, ster, agenda,
  tickets). Op een telefoon werkt het net zo.
- **Een dagcel is breder.** Het raster neemt de volle breedte, het weeknummer
  staat in de maandagcel in plaats van in een eigen kolom, en zaterdag en zondag
  zijn smaller, omdat daar bij de kring zelden iets staat.
- **Het uur staat in een eigen kolom, de titel loopt eronder door.** Uur en
  titel stonden op één regel, en een lang woord liep dan in de cel ernaast. Er
  is ook geen "+2" meer: een cel groeit mee, want de dag klapt toch open.
- **Geen lijst "Eerstvolgend" meer onder het raster.** Die herhaalde wat er in
  het raster al stond.

Het venster blijft vier weken (zie `AGENDA_WEEKS`), niet een kalendermaand.

### De week is een tijdlijn

De week zette elk evenement als kaart onder zijn dag. Een evenement van vijf
dagen stond er vijf keer, en je zag niet wanneer op de dag iets viel of wat met
elkaar botst. Nu is het een uuras, in de taal van de openingsuren op de
homepage (gele nu-lijn, arcering voor wat verder loopt dan het venster):

- **Wat de hele dag duurt of over dagen doorloopt, is één balk bovenaan.**
- **Het venster is 12:00 tot 02:00.** Bijna alles van de kring valt 's middags
  of 's avonds; een vroeger of later evenement rekt het venster op, tot
  hoogstens 06:00.
- **Wat voor 06:00 begint, staat bij de avond ervoor.** Een feestje dat om
  01:00 begint, hoort bij de avond waarop iedereen vertrok.
- **Overlappende blokken staan naast elkaar.** Trapsgewijs over elkaar heen
  (het eerste voorstel) liet van het onderste blok enkel losse letters zien.

De regels staan in `lib/calendar/weekTimeline.ts`, met tests.

### De laatste weergave wordt onthouden

Wie de week of de agenda kiest, krijgt die de volgende keer terug. Dat zit in
een cookie (`vtk-kalender-weergave`, zie `lib/calendar/viewCookie.ts`) en niet
in het account: de pagina leest hem op de server, zodat de kalender meteen in
de juiste weergave rendert en de juiste periode ophaalt, en het werkt ook
zonder aan te melden.

## Kalender: categorieën en agenda-feeds

### De site is de enige bron; geen koppeling met de Google-agenda

VTK had een gedeelde Google Workspace-agenda. Die wordt **niet** gekoppeld: niet
geïmporteerd, niet gespiegeld, niet gesynchroniseerd. De reden is dat
`CalendarEvent` dingen draagt waar een Google-agenda geen plaats voor heeft: een
Nederlandse én Engelse titel en beschrijving, `publishedAt` (concept vs. online),
`groupId` (dat bepaalt wie het event mag bewerken), een foto, en een 1:1-
koppeling met `TicketEvent`. Zou Google de bron zijn, dan verlies je dat allemaal
of moet je het in de eventbeschrijving proppen.

Daar komt bij dat enkel praesidium en posten een `@vtk.be`-account hebben. Een
agenda "gedeeld met alle VTK-leden" bereikt de gewone leden dus sowieso niet;
daarvoor dient de persoonlijke feed hieronder.

Two-way sync is bewust nooit overwogen: event-ids, verwijderingen, herhalingen en
conflictresolutie leveren permanent onderhoud op voor iets wat een kring niet
nodig heeft.

### Categorieën staan naast de post, niet erin

`CalendarEvent.groupId` zegt **wie** het evenement organiseert. `CalendarCategory`
zegt **waarover het gaat** of **voor wie het is**. Dat zijn twee assen: een
fakbar-cantus kan een eerstejaarsevent zijn, en een evenement van de post
Internationaal hoeft niet op de internationale kalender te staan.

Vóór deze feature stonden de filterchips en de legende hardgecodeerd in de client
en mapten ze op groepscodes (gala=CULTUUR, career=BEDRIJVENRELATIES,
cantus=FAKBAR). Dat klopte inhoudelijk niet en vereiste een release voor elke
wijziging. Categorieën zijn nu GUI-beheerd (`/admin/kalender/categorieen`,
`calendar.manageAll`), inclusief hun kleur: die komt als `--cat` op het element
terecht, zodat er geen lijst CSS-klassen meer per categorie hoeft te bestaan.

Een categorie verwijderen laat de evenementen zelf staan; enkel de koppeling en
dus haar pagina en feed verdwijnen.

### Doelgroepen filteren vanzelf, en zijn geen filterknop

Een categorie kan een **doelgroep** dragen (`CalendarCategory.audience`:
`FIRST_YEARS` of `INTERNATIONALS`). Zo'n categorie gedraagt zich anders dan een
gewoon thema:

- **Geen filterchip.** Een eerstejaars hoort niet op "Eerstejaars" te moeten
  klikken om zijn eigen programma te zien; dat is precies de stap die niemand
  zet. De kalender kijkt naar het profiel en toont die evenementen vanzelf.
- **Wie er niet bij hoort, ziet ze standaard niet.** Dat is een standaard en geen
  slot: één schakelaar ("ook andere doelgroepen") en alles staat er. Er wordt
  dus niets afgeschermd; de kalender is enkel meteen relevant. De categoriepagina
  `/kalender/eerstejaars` en haar feed blijven ook zonder die schakelaar gewoon
  bereikbaar.
- **Altijd zichtbaar gelabeld.** In het maandraster, in de agendalijst én op de
  eventpagina draagt zo'n evenement de naam van zijn doelgroep in de kleur van de
  categorie. Een evenement dat maar voor een deel van de leden bedoeld is, mag er
  nooit uitzien als een gewoon evenement.

De doelgroep is een enum en geen vrij veld, omdat er bij elke waarde code hoort
die bepaalt wie erbij hoort (`lib/calendar/audience.ts`): eerstejaars zijn leden
met `BACHELOR_1` in `studyYears`, internationals leden met
`User.internationalStudent`. Een doelgroep mét zo'n regel toevoegen is dus
bewust geen GUI-actie; een doelgroep zonder regel wel, zie "Zij-instromers, en
een doelgroep zonder profielregel" verderop.

**`internationalStudent` is een eigen profielveld**, gevraagd in de onboarding en
te wijzigen op `/account`. De sitetaal (`locale`) leek een gratis alternatief,
maar die zegt welke taal je leest, niet of je een uitwisselingsstudent bent: een
Vlaming die de site op Engels zet zou dan internationale events krijgen en een
Erasmusstudent die het in het Nederlands probeert niet. Vergelijk
`Shift.openToInternationals`, dat om dezelfde reden over de taal van de shift
gaat en niet over wie de persoon is.

De homepage ("Opkomende evenementen") past dezelfde filter toe. Anders zou een
eerstejaarsevent bij iedereen op de homepage staan terwijl het uit de kalender
gefilterd is.

### Elk thema heeft zijn eigen standaardbanner

Een evenement zonder eigen affiche kreeg overal dezelfde foto: één sitebrede
`Setting` uit /admin/home. In een rustige maand staat die dan zes keer naast
elkaar in het raster, en een career-avond ziet er op de homepage uit als een
cantus. Elk **thema** (Feest, Ontspanning, Career, Cantus, Cultuur, Sport,
Studie) draagt daarom een eigen `CalendarCategory.imageKey`, te uploaden op
/admin/kalender/categorieen. De sitebrede foto blijft bestaan als laatste
terugval, en een evenement met een eigen affiche verandert nergens.

De volgorde is dus: **eigen affiche → banner van het thema → sitebrede foto →
het meegeleverde `/default-event.jpg`**. Alle vier de lagen gelden overal
tegelijk: de kalender, de eventpagina, de homepage, de postpagina, de agenda- en
de app-API lezen dezelfde resolver (`lib/defaultEventImage.ts`), want een
evenement dat op de homepage een cantusfoto draagt en op de kalender een andere,
leest als twee evenementen.

**Enkel een thema draagt er een, geen doelgroep.** Een doelgroep zegt voor wie
het evenement is, niet hoe het eruitziet: "Eerstejaars" is een label op een
cantus, een career-avond en een sportdag tegelijk, en één foto voor die drie zou
precies het onderscheid wegvegen dat het thema maakt. Het veld staat daarom niet
op het doelgroepformulier.

**Draagt een evenement meerdere thema's, dan wint het hoogste uit het
categoriebeheer.** Een career-cantus moet één foto krijgen en er is geen
inhoudelijke regel die zegt welke; de volgorde in /admin/kalender/categorieen is
al een prioriteit die een redacteur zelf versleept, dus die doet hier dienst.
Wie liever de cantusfoto ziet, sleept Cantus boven Career; dat is een handeling
in het beheer en geen deploy. De code laat de aanroeper daarom bewust niet kiezen:
`defaultEventImageFor` zoekt zelf de laagste `order` op en negeert de volgorde
waarin de categorieën binnenkomen.

**Geen uitsnedepunt per banner.** Een eigen affiche heeft er wel een
(`imageFocusX/Y`), want die is per evenement anders. Een standaardbanner is één
foto die de post zelf kiest en die overal in drie verhoudingen terugkomt; wie ze
bijsnijdt, doet dat één keer goed vóór de upload. Een tweede uitsnedeveld per
categorie zou het beheerscherm zwaarder maken dan de keuze waard is.

**Het evenementformulier toont welke foto er komt.** De preview onder "Affiche"
volgt de aangevinkte thema's en zegt in haar label welke het is ("Standaardfoto
Cantus"); anders belooft het scherm een standaardfoto zonder te tonen welke, en
dat is precies waar de vorige versie al op vastliep.

### Eén dynamisch segment onder `/kalender`

`/kalender/<slug>` (categorie) en `/kalender/<slug>` (evenement) delen hetzelfde
routesegment `[slugOrId]`, dat eerst een categorieslug probeert en anders een
evenement. Twee dynamische segmenten naast elkaar kan Next.js niet, en de
alternatieven waren slechter: `/kalender/c/<slug>` geeft een lelijke URL voor iets
wat je aan een eerstejaars wil kunnen doorgeven, en de events verhuizen naar
`/kalender/event/<slug>` zou de bestaande links vanaf de homepage breken.

De categorie krijgt voorrang. Een botsing kan dus niet stil blijven bestaan, want
het evenement zou onbereikbaar zijn; `saveEventAction` en
`saveCalendarCategoryAction` controleren daarom allebei **beide** tabellen
(`lib/calendar/slug.ts`) en geven `SLUG_TAKEN` terug.

### Een evenement heeft een URL-naam, geen cuid

`/kalender/galabal-2026`, niet `/kalender/cmrmfoulf0001og07vs14m1x1`.

De cuid was nooit een keuze: `CalendarEvent` had gewoon geen slug, en de
routebeslissing hierboven leunde er daarna op om categorie van evenement te
onderscheiden. Het kostte twee dingen die er wel toe doen. Een adres zonder
trefwoorden zegt een zoekmachine niets over waar de pagina over gaat, en een lid
dat een link in een groepsgesprek plakt, deelt een reeks tekens waar niemand aan
ziet of het over het galabal of over een vergadering gaat.

Het **jaartal staat er altijd achter**, ook bij een eenmalig evenement. Galabal,
Beiaardcantus en Kick-off komen elk jaar terug; zonder jaartal zou de eerste
editie `galabal` voorgoed bezetten en zou net de volgende editie, die iemand
zoekt, de lelijke naam krijgen. Het scheelt meteen een botsing met een
categorieslug, want die eindigt nooit op een jaar. Twee evenementen met dezelfde
titel binnen één jaar krijgen een teller (`galabal-2026-2`).

Alternatieven die het niet werden: een kale titel (inconsistent zodra iets
terugkomt), een datum vooraan (`2026-03-12-galabal` liegt zodra het evenement
verschuift) en titel plus een stuk van de cuid (dan staat de ruis er nog steeds).

- De slug wordt bij het aanmaken uit de titel afgeleid en blijft in het formulier
  aanpasbaar; hij volgt de titel daarna **niet** vanzelf meer, want dan zou elke
  correctie aan een titel elke gedeelde link breken.
- **`/kalender/<cuid>` blijft werken** en stuurt permanent (308) door naar de
  URL-naam. Die oude vorm staat in gedeelde berichten en in de agenda's van
  iedereen die ooit een uitnodiging binnenkreeg; een 404 daarop is geen
  opruiming maar dataverlies. De pagina resolvet daarom op slug én id.
- De **UID in de ICS-feed blijft de cuid**. Dat is de sleutel waarop een
  agenda-client een bestaande afspraak herkent; hem vervangen zou bij iedereen
  een tweede kopie van elk evenement in de agenda zetten. Enkel het `URL`-veld
  van de afspraak wijst naar de nieuwe vorm.
- De **app** blijft intern op `/evenement/<id>` werken. Dat is geen publiek
  adres maar een route in de app zelf, met een eigen API erachter.

### Een evenement met losse momenten (een loopweek)

Een loopweek met elke dag een loopje had maar twee vormen, en geen van beide zei
wat het was:

- **Zeven losse evenementen** zijn zeven URL's, zeven affiches, zeven
  interessetellers, zeven sterrenlijsten en zeven pushberichten "er staat iets
  nieuws in een categorie die je volgt" (`announcedPushAt` staat per evenement),
  voor één ding.
- **Eén meerdaags evenement** zegt dat het van maandag 18u tot zondag 19u
  *doorloopt*, en dat is feitelijk onjuist. Het lekt ook verder dan de
  kalenderpagina: de ICS-feed maakte er één afspraak van die een week lang in
  ieders agenda staat, en het maandraster tekende er een balk over alle dagen van
  terwijl de kaartenweergave er één kaart van maakte met enkel het beginuur van
  de eerste dag.

Daarom is er een derde vorm: **één evenement met meerdere momenten**
(`CalendarEventMoment`). Het evenement blijft één record met één URL, één ster,
één ticketshop en één formulier; de momenten zeggen wannéér het doorgaat, en waar
nodig wat er die keer anders is (zie "Eigen locatie, tekst en affiche per moment"
hieronder).

- **`CalendarEvent.start` en `.end` blijven de envelop** eromheen: de start van
  het eerste moment en het einde van het laatste, door de save-action
  bijgehouden. Alles wat niets van momenten weet (zoek, tickets, logistiek, de
  vensters van de feeds, de app) blijft daardoor werken zoals voordien. Dat is
  ook waarom dit geen ingrijpende wijziging was: enkel de plaatsen die een
  evenement op dagen uitrekenen, kregen er weet van.
- **Een moment en een heledagevenement sluiten elkaar uit.** Iets dat een hele
  dag duurt, heeft geen uren om per dag te herhalen; de action zet `allDay` uit
  zodra er momenten zijn. Het beheerscherm laat daarom kiezen tussen "één
  doorlopende periode" en "meerdere momenten", en toont maar één van de twee: een
  formulier waarin de helft van wat je intikt stil genegeerd wordt, is erger dan
  een keuze.
- **Waar het verschil zit.** Het maandraster zet het op
  de dagen van zijn momenten (en dus niet op de dagen ertussen), telkens met het
  uur van díé dag; de balk over het rooster blijft voor wat echt doorloopt. De
  kaart en de lijstrij blijven één per evenement, met "telkens 18:00" in plaats
  van één uur en met de eerstvolgende keer als datum. De ICS-feed schrijft **één
  afspraak per moment**.
- **Eén kaart, maar wel de juiste dagen: de dagenstrip.** "telkens 20:00" zegt
  hoe laat en niet wanneer, en dat was precies de vraag die openbleef. Onder de
  titel staat daarom een strip met de dagen die de reeks **nog te gaan heeft**,
  de eerstvolgende in het geel: op de eventkaart (/kalender en de homepageband)
  en in de lijstrij op /kalender. Wat er niet op
  past, wordt "+3 tot wo 23 sep"; is alles voorbij, dan toont ze de laatste
  dagen zonder markering. De regels staan in `momentStrip`
  (apps/web/lib/calendar/moments.ts), de vorm in `.ev-days`.
  - **Enkel wat nog komt.** Een loopweek die woensdag halfweg is, moet zeggen dat
    er nog vier loopjes zijn, niet dat er twee voorbij zijn. Zo schuift de strip
    mee met de rij en met de datum op de kaart, die allebei al op het
    eerstvolgende moment staan.
- **Een kaart staat in de week van de datum die op haar pin staat.** Het raster
  op /kalender groepeerde per week op de start van de envelop, en dus bleef een
  loopweek die vrijdag begon in die week hangen; zodra die week voorbij was,
  verdween ze achter "toon voorbije weken" terwijl er nog vier loopjes kwamen.
  Zowel de groepering als de volgorde gaan nu over `eventLeadDate`
  (components/editorial/calendarGrid.ts), dezelfde datum als in de pin, zodat de
  kop van het weekblok en de kaart erin niet uit elkaar kunnen lopen. Om dezelfde
  reden sorteert de agendalijst op die datum en niet op de start.
- **Die afspraken dragen de dag in hun UID** (`<id>-20261013@vtk.be`), niet de id
  van de momentrij. Het formulier schrijft de momenten bij elk opslaan opnieuw
  weg, dus een id-gebaseerde UID zou bij elke kleine correctie elke afspraak in
  ieders agenda vervangen. Twee momenten op dezelfde dag krijgen een teller
  erachter, anders leest een agenda-client de tweede als een wijziging van de
  eerste.
- **Een einduur dat niet later is dan het beginuur is de nacht erna.** Zo blijft
  een rij twee uurvelden breed in plaats van twee datums, en volgt een nachtloop
  van 22u tot 2u dezelfde regel als elders in de kalender: hij hoort bij de avond
  waarop hij vertrekt.

**Wat hier bewust níét staat, is een herhalingsregel** (`RRULE`, "elke dinsdag
tot eind december"). Een regel moet uitgerekend worden op elke plaats die een
kalender leest, en levert momenten op zonder eigen rij, terwijl de ster, de
tellers, de tickets en de formulieren allemaal aan een id hangen. Een opsomming
van momenten is voor een kring die zoiets een paar keer per jaar doet het
eerlijkere model, en een editor kan een reeks dagen in één klik klaarzetten.

### Eigen locatie, tekst en affiche per moment

De wekelijkse loopjes van Sport draaiden op één evenement met een moment per week,
en dan botst "één affiche, één beschrijving": de startplaats verschilt per loopje,
het ene loopje is een Pinguino Run en het andere niet. Een moment kan daarom een
eigen locatie, tekst en affiche hebben. Alles is optioneel en leeg volgt het
evenement (`eventForMoment` in lib/calendar/moments.ts, de enige plek met die
regel).

- **De eigen tekst staat naast de beschrijving en vervangt ze niet.** Wat altijd
  geldt (WhatsApp-groep, wie welkom is) staat in de beschrijving van het
  evenement en hoeft zo niet per week overgetikt te worden. Op de eventpagina komt
  een blok "Volgende keer" boven "Over dit event".
- **De site toont de eerstvolgende keer, en wisselt vanzelf.** Zodra een moment
  afgelopen is, staan de affiche en de locatie van het volgende klaar
  (`upcomingMoment`), overal waar het evenement als één geheel staat: de
  eventpagina, de kaarten op /kalender en de homepage, de post-pagina's, het
  nieuws, het linkvoorbeeld en de app. Geen cron nodig; die pagina's renderen per
  request. Is de reeks voorbij, dan weer die van het evenement: de pagina gaat dan
  over de reeks en niet over haar laatste avond.
- **Wat over één keer gaat, neemt die keer** en niet de eerstvolgende: een afspraak
  in de agenda-feed, een blok in de week, de herinneringsmail en de push.
- **Een naam alleen maakt geen "Volgende keer".** Het blok verschijnt enkel met een
  eigen tekst of locatie; de naam staat al in de lijst ernaast, en een reeks zonder
  eigen tekst hoort eruit te zien zoals voordien.
- **De app kent geen momenten en hoeft dat niet.** De API vult locatie, affiche en
  omschrijving al voor de eerstvolgende keer in, dus dit vroeg geen app-update.
- **Discord krijgt wel de affiche van het evenement.** Die post vertrekt één keer
  bij het aankondigen en kan dus niet meewisselen.
- **Geen eigen URL, ster-teller of telefoonuitsnede per moment.** Een link naar het
  evenement toont vanzelf de eerstvolgende keer, en dat is wat iemand wil die hem
  in een groepsgesprek krijgt. Een telefoon volgt het focuspunt van de eigen affiche.
- **Een nieuw veld op een moment moet door het formulier.** De save-action gooit de
  momenten weg en maakt ze opnieuw aan, dus wat niet heen en terug gaat, is stil
  weg. `test/calendarMomentForm.test.ts` leest de DMMF en faalt zodra een kolom die
  weg niet aflegt.

### Twee weergaven: Agenda en Lijst

`/kalender` had drie knoppen (Agenda, Maand, Lijst), maar Agenda en Lijst toonden
allebei dezelfde lijst van de **komende 14 dagen**, ongeacht welke maand je
bekeek; ze verschilden enkel in of de legende ernaast stond en of de lijst op
acht items werd afgekapt. Bladeren met de maandpijlen deed er niets aan, en in een
rustige periode waren beide leeg. Dat las als een defect.

Nu zijn er twee: **Agenda** is het maandraster (de standaard; het raster *is* de
agenda, dus "Maand" was een rare naam ernaast), met daaronder het blok
"Eerstvolgend · komende 14 dagen". **Lijst** is dezelfde maand chronologisch, dus
de pijlen werken in beide weergaven. Alleen het "eerstvolgend"-blok negeert
bewust de gekozen maand: dat is precies waarvoor het dient.

Een lege lijst zegt nu ook dát ze leeg is ("Geen evenementen deze maand"), in
plaats van een leeg vlak te tonen.

### Wat er in welke feed zit

- Publieke feeds (`/api/calendar/feed`, `.../feed/c/<slug>`, `.../feed/g/<slug>`)
  bevatten elk gepubliceerd evenement. Er is geen ledenexclusief evenement meer
  (`EventVisibility.MEMBERS` is verdwenen; zie § Doelgroepen zijn een label, geen
  slot), dus er valt hier ook niets meer weg te laten om die reden.
- **De postfeed laat doelgroepevents niet weg.** Dat deed hij wel, met
  `audienceFilter([])`, en dat betekent "enkel evenementen zonder
  doelgroepcategorie": wie zich op de feed van Onthaal abonneerde, kreeg daardoor
  stil geen enkele eerstejaarsactiviteit van Onthaal, terwijl de hoofdfeed ze wel
  droeg. Twee feeds die iets anders bedoelen met hetzelfde woord, en de
  gebruiker merkt enkel dat er iets ontbreekt. Een doelgroep is een label en geen
  slot, dus een postfeed draagt alles wat die post organiseert.
- De persoonlijke feed (`/api/calendar/feed/me/<token>`) voegt de shiften toe
  waarvoor het lid is ingeschreven, en volgt de doelgroepvoorkeur van dat lid.
- **Een shift in die feed is geen privé-afspraak.** Ze stond op `CLASS:PRIVATE`,
  omdat de feed-URL een geheim draagt. Een agenda-client leest dat veld anders:
  Google toont een geabonneerd privé-event enkel als "Bezet", zonder titel en
  zonder plaats, en Outlook laat de details weg. De naam, de plaats en de uitleg
  stonden dus wél in het bestand, met de instructie aan de agenda om ze niet te
  tonen. Geheimhouding hangt aan het token, `no-store` en `noindex`; `CLASS` is
  een weergavehint. Dezelfde fout stond ooit op de ritten van Logistiek.
- Elke feed draagt een venster van 12 maanden terug tot 24 vooruit. Clients halen
  het bestand elk paar uur opnieuw op; de volledige historiek meesturen kost enkel
  bandbreedte.
- Feeds zijn abonnementen, geen downloads. Enkel op de detailpagina van één
  evenement staat een echte `.ics`-download: dat ene event verandert zelden nog.

### Feedtokens verlopen niet, deur-tokens wel

`CalendarFeedToken` heeft bewust géén `expiresAt`, anders dan
`DoorShortcutToken`. Een agenda-abonnement dat na 90 dagen stilletjes ophoudt met
verversen, is erger dan geen abonnement: de agenda blijft verouderde evenementen
tonen en niemand merkt dat er iets stuk is. Intrekken gebeurt expliciet vanuit
`/account`. Een ingetrokken token geeft dezelfde 404 als een verzonnen token, en
`lastUsedAt` wordt hoogstens één keer per uur weggeschreven; anders is elke poll
van elke client een database-write.

## Categoriepagina: een lijst met een foto per pagina

De categoriepagina (`/info`, `/eerstejaars`, ...) toont de pagina's onder een
headertab. Ze zag er lang uit als een raster van witte kaartjes met enkel een
titel: op `/info` stonden zes kaarten waarvan er vier niets meer toonden dan hun
naam, want lang niet elke pagina heeft een `excerpt`. De oude site had daar wel
een foto per item, en die herkenbaarheid is precies wat een lijst van diensten
nodig heeft.

- **Elke pagina kan een eigen foto hebben** (`Page.imageKey`, een storage-key net
  als `HeaderTab.imageKey`), uploadbaar in de pagina-editor
  (`/admin/paginas/<id>`) met dezelfde `StorageImageField` als elders.
- **De foto staat als vierkant links van de tekst, niet als kop erboven.** Een
  categorie telt makkelijk tien items; in een lijst van brede kaarten (twee per
  rij) scrol je minder, en er blijft plaats voor de volledige samenvatting naast
  het beeld. Een fotokop bovenaan de kaart (zoals de aanbod-kaarten op de
  homepage) en een volledige fotokaart onder een navy scrim zijn allebei
  overwogen; de eerste maakt de pagina lang, de tweede dwingt elke kaart zonder
  foto in het donker.
- **Geen foto is een geldige toestand, geen fout.** De thumbnail toont dan het
  gestreepte placeholder-patroon van de site: zichtbaar onaf, maar de kaart blijft
  leesbaar en de rij blijft kloppen. In een lijst is dat een klein vlakje in
  plaats van een gat, wat mee de reden was om voor de lijst te kiezen.
- **Menu-items hebben nooit een foto.** Een categoriepagina toont ook de
  `HeaderTabLink`-items (piano reserveren, de cudi-webshop): dat zijn geen
  pagina's en er is dus niets om een foto aan te hangen. Ze houden het gestreepte
  patroon. Een eigen `imageKey` op `HeaderTabLink` is bewust niet gebouwd zolang
  niemand ernaar vraagt; het zou een tweede uploadscherm vragen voor items die
  vooral doorverwijzen.
- **Rechten volgen de inhoud, niet de structuur.** `savePageImageAction` checkt
  `canEditPageContent`, dus wie de tekst van een pagina schrijft, kiest ook de
  foto erbij; daar is geen `pages.manage` voor nodig.

## De contentpagina van een werking

Een contentpagina toonde alleen haar eigen tekst. Op een pagina van 210 woorden
(International Team) is dat een tekstkolom van 660px links in een doek van
1168px, met niets ernaast, niets erboven op de donkere kop na, en niets eronder
tot de footer. Dat leest niet als rust maar als vergetelheid, terwijl de site
over diezelfde pagina meer weet dan ze toont: de post die erachter zit, wat die
post binnenkort doet, wie erin zit, en welke pagina's ernaast staan.

- **De pagina kan aan een post hangen** (`Page.groupId`, keuzelijst in de
  pagina-editor). Dat is de sleutel: uit die ene koppeling volgen de agenda, de
  ploeg en het blok in de kolom. Een pagina zonder post blijft geldig en
  verandert niet; een FAQ, een woordenlijst of een losse tekstpagina hoort bij
  niemand in het bijzonder. Elk blok verschijnt apart en alleen wanneer het iets
  te tonen heeft, dus er bestaat geen half ingevulde toestand.
- **De foto van de pagina draagt de kop.** `Page.imageKey` bestond al voor de
  kaart op de categoriepagina en stond op de meeste pagina's al ingevuld; ze was
  alleen nergens groter te zien dan 148px. De kop blijft dezelfde band met
  dezelfde hoogte en dezelfde gele onderlijn: enkel het technische patroon maakt
  plaats voor de foto onder de navy waas. Zonder foto verandert er niets.
  - **Het patroon gaat niet over de foto.** Twee tekeningen over elkaar maakten
    het beeld rommelig in plaats van herkenbaar; de waas alleen doet het werk.
  - Dit wijkt af van de regel in `CLAUDE.md` dat alleen de homepage beeld in
    haar kop heeft. Bewust, en beperkt tot contentpagina's: `/tickets`, de
    categoriepagina's en `/praesidium` houden het patroon, want daar hoort geen
    foto bij één pagina maar bij een lijst.
- **Onder de tekst komen banden, in het ritme van de homepage**: wat de werking
  binnenkort doet (navy, met de foto van elk evenement), haar ploeg van dit
  werkingsjaar (lichtblauw, dezelfde portrettegels als `/praesidium`), en de
  rest van dezelfde categorie (papier, exact de tegels van de categoriepagina).
  Zo eindigt de pagina ergens in plaats van op te houden.
  - **"Verder in <categorie>" is letterlijk dezelfde lijst als de
    categoriepagina** (`categoryTiles`), dus inclusief de vaste menu-items die
    geen `Page` zijn: Kalender en Tickets onder Evenementen, de piano-reservatie
    onder Info, de webshop onder Cursusdienst. Dit las eerst enkel `Page`,
    waardoor /evenementen vier kaarten toonde en de band onderaan Cantussen er
    nog één overhield: wie doorklikte zag de categorie kleiner worden dan ze is.
    Het afkappen op vier gebeurt daarom ná het samenvoegen, anders duwen vier
    pagina's de menu-items er weer uit.
  - **Verwante pagina's staan onderaan en niet in de kolom.** Twee lijsten met
    dezelfde vier links op één scherm lezen als een fout; de tegels met foto
    zeggen bovendien meer dan een rij tekstlinks.
- **De kolom naast de tekst wordt breder zodra er een post hangt** (320px in
  plaats van 244px, tot aan de rechterrand). Ze blijft een register in de marge
  en wordt geen kolom kaarten: haarlijnen, een klein bovenkopje, geen witte
  vlakken. Zonder post blijft het exact de smalle rail die er stond.
- **De datum van de laatste inhoudswijziging staat in die kolom**, maar zet ze
  nooit zelf aan: een kolom met enkel "laatst bijgewerkt" erin is een kolom om
  niets. Op een pagina met namen of jaarcijfers zegt die datum meer dan welke
  zin ook, en het is het enige dat elke pagina over zichzelf weet.
- **Contactgegevens blijven in de tekst.** Een contactblok in de kolom vraagt een
  adres per post, en dat bestaat niet als veld (de groepsadressen in Google zijn
  een ander systeem, zie `docs/google-workspace.md`). De knop naast de titel
  (`Page.ctaUrl`) dekt de belangrijkste actie al.

### H1 in de tekst telt mee voor de inhoudsopgave

De rail telde alleen H2 en H3. Een redacteur die `#` koos in plaats van `##`
verloor daarmee stil de hele rechterkolom: International Team had één H1 en één
H2, dus één item, en de rail verschijnt pas vanaf twee. De paginatitel is al de
echte H1 van het document, dus een `#` in de tekst is gewoon een sectiekop. H1
en H2 delen daarom hun niveau in de lijst; enkel H3 springt in.

## Beweging in de tekst van een contentpagina

Een contentpagina was tekst en verder niets: markdown in een kolom, op elke
pagina dezelfde. De blokken eromheen (de fotoplaat, de galerij, de werking) geven
haar een gezicht; dit gaat over de tekst zelf.

- **De markdown verandert niet.** De redacteur schrijft `## Kanweek` en de
  renderer splitst dat kopje in woorden die bij het scrollen na elkaar
  binnenkomen. Geen nieuwe markering, geen instelling per pagina, niets om te
  vergeten. Een kopje met opmaak erin (een link, een vetgedrukt woord) valt niet
  te splitsen zonder die opmaak te verliezen en komt als één blok binnen.
- **Eén foto in een alinea wordt een figuur met een bijschrift**, waar twee of
  meer foto's een galerij worden. Het bijschrift is de markdown-titel:
  `![alt](url "Cantus 2025")`. Beide lezen dezelfde alinea, dus `solePhoto` en
  `galleryPhotos` staan naast elkaar in `lib/gallery.ts` en horen samen te
  blijven. Een foto midden in een zin blijft een gewone inline afbeelding.
- **Wat er beweegt, en wat niet.** De paginatitel (woord na woord bij het
  laden), kopjes (woord na woord, met een lichte kanteling), tussentitels (als
  blok), een losstaande foto (van links of van rechts, om en om, en ondertussen
  langzaam uitzoomend), haar bijschrift, regels van een opsomming, de rail van
  een citaat, de gele lijn onder een sectiekopje en een golfje door de letters
  van vetgedrukte tekst. Niet: knoppen, tabellen, de rail naast de tekst, de
  fotoplaat, de galerij en alles in de admin. Beweging hoort bij het lezen van
  een tekst, niet bij het bedienen van een scherm.
- **De accentkleur wordt meer gebruikt, geen nieuwe kleuren.** Het palet is drie
  neutralen en één accent; levendigheid komt van verhouding en beweging. Het geel
  komt terug als een dikke lijn onder een sectiekopje (zo breed als de titel,
  niet als de kolom: over de hele kolom las het als een scheiding tussen twee
  stukken pagina), als ruit in een opsomming, als rail van een citaat en bij een
  bijschrift. De eerste alinea is groter en in navy: een pagina begint met een
  stem in plaats van met een muur.
- **Vetgedrukte tekst krijgt geen gele lijn eronder.** Dat is precies de opmaak
  van een link op deze site (`.prose-vtk a` is navy plus een gele onderlijn), en
  het las dan ook als een link die niet klikte. Een gele markeerstift erachter en
  een ruitje ervoor zijn ook bekeken; het is een golfje door de letters geworden,
  zodat het verschil met de lopende tekst van de kleur en van de beweging komt en
  niet van een tweede streep.
- **Geen leesvoortgangsbalk.** Er heeft er een gestaan, bovenaan onder de
  sitekop. Een balk die bij elke scroll meebeweegt, trekt de aandacht naar de
  rand van het scherm terwijl de beweging in de tekst zelf hoort te zitten.

### Vallen waar we in gelopen zijn

- **Een begintoestand die iets verbergt, staat altijd binnen de
  `@supports (animation-timeline: view())`-guard.** Lekt `opacity: 0` daarbuiten,
  dan toont een browser zonder scroll-driven animations lege kopjes en
  onzichtbare foto's; de pagina is dan stuk zonder één foutmelding.
- **Een bereik eindigt binnen `entry`, niet binnen `cover`.** `cover 34%` ligt
  voorbij het punt waarop een element volledig in beeld staat. Kan de pagina niet
  verder scrollen (een korte pagina, het laatste blok onderaan), dan komt de
  tijdlijn daar nooit en blijft dat blok halfdoorzichtig staan. Het uitzoomen van
  een foto stond op `cover 0% cover 100%` en viel in dezelfde put: een foto die
  een pagina afsluit, schuift er bovenaan nooit meer uit, dus ze bleef op een
  hoog scherm voorgoed op `scale: 1.013` staan.
- **Een foto in de tekst reserveert haar plaats.** De maten staan in de URL
  (`?w=&h=`) en horen op de `img`. Zonder die maten is ze nul pixels hoog tot ze
  geladen is, schuift de hele tekst eronder een fotohoogte naar beneden zodra ze
  binnenkomt, en valt daarmee terug in haar `entry`-bereik: regels die er net nog
  stonden, worden weer onzichtbaar. Na een refresh zit de foto in de cache en
  klopt de layout wel, dus de bug ziet er willekeurig uit. Elke layoutverschuiving
  is hier dus meer dan lelijk; ze draait de onthulling terug.
- **De paginatitel staat bij het laden al in beeld, dus een `view()`-tijdlijn is
  daar meteen voorbij haar bereik.** Hij komt daarom binnen op een gewone
  keyframe-animatie bij het laden, niet op een tijdlijn. Die animatie staat in
  vtk-base.css en niet in vtk-motion.css: `.vtk-page-head` staat op elke pagina,
  terwijl vtk-motion.css enkel door PageView geladen wordt. Stond ze daar, dan
  animeerde de kop van /tickets of /praesidium enkel wanneer je er via een
  contentpagina belandde, want een stylesheet blijft na een client-side
  navigatie staan. Alles in vtk-motion.css hoort dus binnen `.vtk-motion`.
- **De sticky sitekop bedekt de bovenkant van het scherm.** Zonder inset
  (`view(block var(--motion-inset) auto)`) is een kopje klaar met animeren
  terwijl het nog achter de header zit.
- **Enkel `opacity` en `transform`** (of de losse `translate`/`scale`/`rotate`).
  Die draaien op de compositor, naast de hoofdthread. Twee animaties op één
  element vragen die losse eigenschappen: schrijven ze allebei `transform`, dan
  wint de laatste en verdwijnt de andere stilzwijgend. Let ook op dat een
  `animation-name` met één waarde de tweede animatie weggooit.
- **Tekst per letter animeren vraagt twee dingen extra.** Een lengtegrens, want
  een hele vetgedrukte zin wordt anders honderden spans met evenveel animaties.
  En de letters gaan verborgen voor een screenreader met de volledige tekst
  ernaast in een `sr-only`-kopie: elementgrenzen midden in een woord laten sommige
  screenreaders de letters los uitspreken. Die kopie staat op `user-select: none`,
  anders staat het vetgedrukte stuk twee keer in een selectie die je kopieert. Ze
  staat ook in een `position: relative`-ouder, want `sr-only` is absoluut
  gepositioneerd (zie de val op /admin/tickets).
- **De ronding van een foto hoort op het kader, niet op de foto.** De foto zoomt
  binnen dat kader; stond de ronding op de foto zelf, dan viel ze tijdens het
  bewegen buiten het vierkante kader en zag je rechte hoeken. Het kader knipt met
  `clip` en niet met `hidden`: `hidden` maakt een scrollcontainer en dat breekt de
  sticky rail naast de tekst.
- **De animaties hangen aan `.vtk-motion` (PageView) en niet aan elke
  `.prose-vtk`.** Die klasse staat ook op een aankondiging, op de hulptekst bij
  een formulierveld en op het voorbeeldvenster van de editor. Dat laatste is een
  eigen scrollcontainer, waar een `view()`-tijdlijn een kopje halverwege zijn
  animatie kan laten staan.

## Homepage-secties & bandenritme

De homepage is opgebouwd uit volle-breedte banden die bewust van kleur
afwisselen (zie ook de styling-sectie in `CLAUDE.md`). De volgorde van de
homepage is een ontwerpkeuze, geen toeval:

- **Hero** (navy + technisch patroon + gele onderlijn) → **Nieuws** (lichtblauw, `--paper-2`) →
  **Openingsuren** (navy) → **Aankomende evenementen** (lichtblauw, `--paper-2`) →
  **POC's** (navy, wanneer getoond) → **Shiften** (lichtblauw, wanneer aan en er
  shiften zijn) → **Aftermovies** (navy + technisch patroon) → **Wat we doen**
  (paper) → **VTK Career** (navy) → **Hoofdpartners** (paper).
- **Waarom de evenementen tussen de openingsuren en de POC's?** Zo wisselen
  lichtblauw en navy af. Bij de nieuwe hero (eind oktober 2026) zijn de
  evenementen even direct onder het nieuws gezet; dan lagen twee lichtblauwe
  banden op elkaar en raakten de navy openingsuren de navy POC's zonder iets
  ertussen. Op vraag van de kring staat de volgorde weer zoals hierboven. De
  evenementen volgen op de navy openingsuren met een strakke naad
  (`.hours-strip + .band { margin-top: 0 }`), en de POC's op de evenementen met
  `.band + .band`. Zonder nieuws raakt de hero de openingsuren: de gele onderlijn
  van de hero (of de lichtblauwe strook onder de affiches) scheidt de twee.
- **Waarom de shiften vóór "Wat we doen"?** Sinds oktober 2026 op vraag van de
  kring, om dezelfde reden als de evenementen: de open shiften van deze week
  vragen iets van wie kijkt, en dat mag niet onder het vaste aanbod verdwijnen.
  "Wat we doen" en de shiften zijn daarvoor van plaats gewisseld.
- **Wat er gebeurt als de POC's of de shiften wegvallen.** Beide kunnen
  wegvallen: de POC's verborgen in /admin/pocs of zonder vertegenwoordigers
  voor wie kijkt, de shiften wanneer er deze week geen zijn. Zonder POC's raken
  de lichtblauwe evenementen de lichtblauwe shiften, zonder shiften raakt de
  navy POC-band de navy aftermovies, en zonder evenementen raken de navy
  openingsuren de volgende navy band. Twee banden van dezelfde kleur hebben geen
  naad en lezen als één lang vlak, dus krijgen enkel die paren het paper-gat
  terug (de regel onder `.band + .band` in `vtk-home.css`). Elke andere
  combinatie houdt de strakke naad.

### Hero: de bouwtekening (G1 Wegwijzer)

- **Waarom een technische bouwtekening en geen foto of slogan:** De oude hero
  met een foto van het Arenbergkasteel, slogans en marketingteksten voelde
  generiek en vroeg constant redactioneel onderhoud. De technische bouwtekening
  van het VTK-logo in de huisstijltaal (`technisch-pattern.svg`) ademt
  ingenieurskunde, is tijdloos, en dient als actieve wegwijzer naar zes
  belangrijke bestemmingen op de site (Kalender, Tickets, Broodjes links;
  Cursusdienst, Shiften, Career rechts).
- **Waarom links naar bestemmingen en niet naar live statussen:** Live statussen
  (openingsuren van Theokot/Cudi/Elixir, open shiften, ticketverkoop) hebben
  allemaal al hun eigen volwaardige banden direct onder de hero. De hero fungeert
  als een rustige, centrale inhoudsopgave en introductie.
- **Wat afgewezen is:** De fotokop, slogans, "De thuis voor ingenieurs in
  Leuven", knoppen "Ontdek wat we doen" en "Eerstejaars? Start hier", de weekagenda
  naast de tekst, open shiften in de hero, de aftelklok, gele accenten en
  icoontjes in de labels, statuslabels rond de tekening.
- **Animatie zonder client-JS:** Pure CSS-animaties met keyframes binnen
  `@media (prefers-reduced-motion: no-preference)`. De omtrek tekent zich met
  `stroke-dashoffset` vanuit de top van de K (`pathLength="1"`), de arcering veegt
  erachter binnen via een `clip-path` wipe, knooppunten en maatlijn faden in,
  de leiders tekenen zich en de labels komen omhoog met een subtiele translateY.
  Zonder bewegingsvoorkeur staat het beeld meteen volledig stil.
- **Mobiel (onder 760px):** De leiders en zwevende labels vallen weg. De
  tekening blijft compact bovenaan staan en daaronder verschijnt een strakke lijst
  van de zes bestemmingen met subtiele scheidingslijnen en pijltjes. Slechts een
  van beide linksets is tegelijk in de DOM zichtbaar (`display: none` op de
  andere), zodat een screenreader links niet dubbel voorleest.

### Evenementen in de hero: losse affiches, en wie ze kiest

Sinds 30 oktober 2026 hangen vier evenementen als losse affiches over de gele
streep van de hero. Dit was richting B op het bord
https://claude.ai/artifact/Xo3uPbxNUGSqPb9kKuGftr, uitgewerkt op
https://claude.ai/artifact/LcyfRnnKaK2fknXX2Kh3uN.

- **Geen witte kaart.** De eerste versie had de witte evenementkaart in klein, en
  op navy tekende dat wit een rand rond elke foto. Nu hangt enkel de foto over de
  streep; titel en uur staan zonder kaart op de lichte band eronder. Donker glas,
  tekst op de affiche, een doorlopende strook, leiders vanuit het logo en één
  grote plaat zijn bekeken en niet gekozen.
- **Wie kiest.** In `/admin/kalender` licht je met de ster in de rij een evenement
  uit, enkel met `calendar.manageAll`: de hero is de plek van de hele kring, en
  wie voor zijn post evenementen mag aanmaken, beslist niet mee wat bovenaan de
  site staat. Bovenaan die lijst staat welke vier er nu in staan.
- **Wat er getoond wordt.** Eerst wat uitgelicht is, en de overige plaatsen gaan
  vanzelf naar de eerstvolgende evenementen, zodat de hero nooit half leeg staat
  omdat niemand iets aanduidde. De kaarten staan altijd op datum, ook wanneer een
  uitgelicht evenement ver vooruit ligt: de datumpins lezen als een agenda.
- **Hoogstens vier uitgelicht, en de vijfde wordt geweigerd.** Stilletjes aanvaarden
  en dan niet tonen zou een ster opleveren die niets doet. Een concept of een
  evenement dat al begonnen is, kan om dezelfde reden niet uitgelicht worden. Na
  afloop telt een uitgelicht evenement niet meer mee, dus de plaats komt vanzelf vrij.
- **De kop zegt enkel wat klopt.** "Deze week" staat er enkel wanneer elke kaart
  binnen de zeven dagen valt, anders "Binnenkort". De kaarten volgen de doelgroepfilter
  van de bezoeker, net als de rest van de homepage: wie zijn kalender toespitste,
  kan dus een andere vier zien dan de lijst in het beheer.
- **Niets dubbel.** De band Aankomende evenementen begint na deze vier. De ster en
  "Zet in mijn agenda" staan enkel op de kaarten in die band; een affiche in de
  hero is als geheel één link.

### De hero kiezen in /admin/home

Sinds 31 oktober 2026 kiest een redacteur met `home.edit` de hero zelf, met het
voorbeeld meteen erboven. Bewaren geldt voor iedereen en meteen. Alles over de hero
staat op dat ene scherm: een eerste versie verspreidde het over Homepagina, Frontpage
en Slogans, en dat las niet als één keuze.

- **Bouwtekening** (de standaard). Zonder rij in `home.heroDesign` verandert er
  niets aan de site.
- **Constructielogo.** De lijnen en cirkels zijn de echte, uit `VTK technisch.ai`
  (`lib/home/heroConstruction.ts`), niet verzonnen zoals de hulplijnen van de
  bouwtekening. Drie opstellingen: op de lijnuiteinden, met leiders rond het logo,
  links groot met register rechts. De arcering loopt evenwijdig aan de lange schuine
  zijde van het logo (38,15 graden), niet op 45 graden zoals bij de bouwtekening.
- **Oude hero, 24 urenloop en jobfair.** De hero's met een foto uit de tijd voor
  b9ff2fcb. Hun teksten staan vast in de code: de slogans werden niet gebruikt, en een
  apart beheerscherm voor drie hero's die zelden wisselen was meer dan het waard was.
  De stijl "nieuw" kwam bewust niet mee, en een hero voor het galabal heeft nooit
  bestaan in de code. De 24 urenloop haalt haar uren en stand uit /admin/24urenloop, de
  jobfair haar logo's uit /admin/partners.
- **Hoverkleur en snelheid** gelden voor de bouwtekening en het constructielogo; wit
  is wat er altijd al stond, 100% de snelheid van voordien.
- **De tekstjes onder de zes bestemmingen** zijn sinds november 2026 aan te passen,
  in beide talen, voor de bouwtekening en het constructielogo samen. De namen zelf
  (Kalender, Tickets, ...) blijven in de code: die horen bij een vaste bestemming, en
  een andere naam op dezelfde link zou enkel verwarren. Een leeg veld zet de
  standaardtekst terug. Maximaal 60 tekens, zodat een tekstje op twee regels naast de
  tekening past.

Wat bij de hero's met een foto bewust niet terugkwam, omdat het los staat van hoe ze
eruitzien:

- **De kolom `heroWeek` en de permissie `calendar.heroWeek`.** Voorrang in het
  weekoverzicht volgt nu de ster in /admin/kalender (`homeFeaturedAt`). Een evenement
  uit het overzicht verbergen kan dus niet meer.
- **De mail aan de post** dat een evenement in het weekoverzicht komt. Die liep op de
  achtergrond, ook wanneer die hero niet gekozen is, en zou elke post opnieuw mailen
  omdat de kolom die dat bijhield weg is.

De oude code en uitleg staan nog in de geschiedenis
(`git show b9ff2fcb~1:docs/design-decisions.md`).

### Aftermovies op de homepage

- Dezelfde `media.aftermovies`-instelling als de /media-pagina, te beheren via
  **/admin/home**. De homepage toont er maximaal **zes** van in een 3-koloms
  rooster (2×3).
- **Enkel echte embeds** (YouTube/Vimeo) komen in het rooster; een losse mp4 of
  een niet-herkende link valt weg. De YouTube-herkenning is gedeeld met de
  /media-speler (`lib/videoEmbed.ts`).
- **Klik-om-te-laden:** de iframe wordt pas geplaatst na een klik op de poster.
  Zes YouTube-iframes meteen inladen zou trackers zetten en verkeer kosten op een
  pagina waar de meeste bezoekers voorbijscrollen; de poster is één afbeelding.

### Opkomende evenementen op de homepage

- Tot **zes** publieke, toekomstige evenementen in een 2×3 rooster, met de foto
  van het evenement (`CalendarEvent.imageKey`, met de standaardbanner van zijn
  thema en anders de sitebrede foto als fallback; zie "Elk thema heeft zijn eigen
  standaardbanner") op dezelfde manier als de "Wat we doen"-kaarten.
- **Minder dan zes vult geen lege plaatsen op:** het rooster krimpt mee (1, 2 of
  3 kaarten op een rij, links uitgelijnd) in plaats van gaten te tonen.
- Valt weg als er geen enkel toekomstig evenement is.

### POC's per richting (`Poc.studyProgrammes`)

- De homepage toont de POC's van **jouw eigen richtingen**: heb je bv.
  Elektrotechniek en Computerwetenschappen op je profiel, dan zie je de POC-leden
  van beide.
- Dit vereist een machineleesbare koppeling tussen een POC en een richting.
  `Poc.studyTrack` was vrije tekst ("Master Computer Science") en niet
  betrouwbaar te matchen op de `StudyProgramme`-enum van een profiel. Daarom
  heeft `Poc` nu een **`studyProgrammes`-array** (`StudyProgramme[]`), beheerd via
  een multi-select in **/admin/pocs**. `studyTrack` blijft de vrije tekst die op
  de POC-pagina zelf verschijnt.
- **Meerdere richtingen per POC** kan: één POC bedient soms verschillende
  opleidingen.
- **Eén mailadres per POC, geen persoonlijke adressen.** `Poc.email` (bv.
  `wtk-poc@vtk.be`) is het enige contactadres dat de site toont. Een student
  mailt de POC als geheel; wie er dit jaar in zit mag wisselen zonder dat een
  adres op de site verandert, en een vertegenwoordiger hoeft zijn persoonlijke
  adres niet publiek te zetten. `User.email` van een vertegenwoordiger
  verschijnt daarom nergens meer op `/pocs` of de homepage.
- **Geen beschrijvingen en geen rollen op de publieke POC-schermen.** De
  richtingsnaam en de gezichten zijn wat een student zoekt; een zin uitleg per
  POC en een functietitel per persoon werden als ruis ervaren. De kolommen
  `Poc.description*` en `PocRepresentative.role*` bestaan nog in de database
  (weggooien zou bestaande tekst vernietigen), maar worden nergens meer getoond
  of bewerkt.
- **`/pocs` gebruikt hetzelfde wall-roster design als `/praesidium`** (`.vtk-wall`,
  `.vtk-wall-row`, `.vtk-wall-faces` uit `vtk-base.css`), aangevuld met het e-mailadres
  van de POC in het zijlabel (`.vtk-wall-email`). Bovenaan staat een quick-jump navigatie
  naar de verschillende richtingen. POC's zonder vertegenwoordigers in het
  geselecteerde jaar worden verborgen. Wie zijn eigen POC op de homepage ziet en
  doorklikt, kan zo het volledige overzicht en eerdere jaargangen raadplegen.
- **Lege staat = sectie verbergen.** Zonder sessie, zonder richtingen, of zonder
  een matchende POC met vertegenwoordigers valt de hele sectie weg. Bewuste keuze
  boven "toon dan alle POC's" of een uitnodigingsbanner: de sectie is enkel
  zinvol als ze persoonlijk is, en zo blijft de homepage voor bezoekers exact
  zoals ze was.
- **Gevolg voor caching:** omdat de homepage nu de sessie leest, wordt ze per
  bezoeker gerenderd i.p.v. statisch gecachet. Dat was al zo qua DB-lezingen; het
  is één gerichte query extra (de richtingen van de ingelogde gebruiker), en enkel
  voor wie ingelogd is.

### Verkiezingsmodus loopt door tot op `/pocs`

De POC-band op de homepage heeft een verkiezingsweergave (`Setting` `home.poc`,
modus `elections`): in september zijn er nog geen vertegenwoordigers, en dan
roept de band op om je kandidaat te stellen in plaats van een lege rij gezichten
te tonen. Zie `apps/web/lib/home/pocBand.ts` voor waarom die modus een
redactionele keuze is en geen automatisme.

- **De secundaire knop van die band ("Kandidaten bekijken") gaat naar `/pocs`, en
  die pagina zag er het hele jaar hetzelfde uit.** Wie doorklikte tijdens de
  bezwarentermijn kreeg de kandidaten te zien als waren het de verkozen
  vertegenwoordigers. Daarom draagt `/pocs` in verkiezingsmodus een disclaimer
  boven de gezichten: deze mensen zijn kandidaat, nog niet verkozen, en je kan
  bezwaar indienen bij het neutraal comité.
- **De tekst is redactioneel** (`noticeNl`/`noticeEn` in dezelfde instelling,
  bewerkbaar in **Admin → Onderwijs → POC's**, Markdown). Hij moet dat zijn: de
  uiterste datum van de bezwarentermijn verschuift elk jaar, en die datum in de
  code zetten betekent een deploy per academiejaar. Beide velden leegmaken haalt
  de disclaimer weg zonder de band uit verkiezingsmodus te halen.
- **Eén instelling voor twee schermen, geen tweede schakelaar.** De vraag "loopt
  de procedure nog?" heeft één antwoord; twee plekken om dat te zetten lopen
  gegarandeerd uit elkaar, en dan staat er op de ene pagina een oproep om je
  kandidaat te stellen terwijl de andere de kandidaten al verkozen noemt.
- **Enkel bij het huidige werkingsjaar.** De jaarbalk op `/pocs` gaat terug tot
  2019; die jaargangen zijn al lang verkozen en mogen de disclaimer niet erven
  omdat er dit jaar toevallig verkiezingen lopen (`pocPageNotice`).
- **Uitgelichte kaart, geen alarmvlak.** `.vtk-wall-notice` is een witte kaart
  zoals elke andere op de site. Een
  rood of oranje vlak leest als een fout of een storing, terwijl dit gewoon zegt
  waar de procedure staat. Hij staat boven de springchips omdat hij over de hele
  pagina gaat en niet over één POC.

### De foto in het verkiezingspaneel

Het paneel van de verkiezingsweergave opent met een foto in een eigen kolom
links, tot tegen de kaartrand (`.poc-elect-photo`).

- **Waarom een foto.** De band vraagt iemand om zich kandidaat te stellen voor
  een orgaan waarvan hij het bestaan meestal net leert kennen. Een kaart met
  enkel tekst, een datum en twee knoppen zegt wat de procedure is, niet wat je
  komt doen; de foto van vertegenwoordigers rond een tafel zegt dat wel in één
  keer. Elders op de homepage opent elke inhoudskaart met een echte foto, dus
  dit paneel was de uitzondering.
- **Vier richtingen bekeken:** de foto in het paneel (deze), de foto als
  fotokop boven het paneel met de kop erop, de foto als grond van de hele band
  onder een navy waas, en de foto als staande kolom naast paneel én stappen. De
  fotokop maakt de band ~200 px hoger op een pagina die al lang is; de bandfoto
  vervangt het technisch patroon, dat nu net op elke navy band terugkeert als
  eigen uitsnede; de staande kolom knijpt de tekst en de deadline samen. De foto
  in het paneel voegt geen hoogte toe en houdt de bestaande breedteverhouding
  tussen uitleg en deadline intact.
- **Geen waas over deze foto.** Er staat geen tekst op, dus ze heeft er geen
  nodig; dezelfde regel als de fotoplaat op een inhoudspagina.
- **De foto raakt de kaartrand.** De padding staat op de tekstkolommen en niet
  op het paneel: een foto met een witte rand eromheen leest als een plaatje ín
  de kaart in plaats van als een kant ervan.
- **Redactioneel, met een meegeleverde standaardfoto.** De key staat in dezelfde
  `home.poc`-instelling en wordt geüpload in **Admin → Onderwijs → POC's**;
  zonder upload toont de band `public/pocs/riververkiezingen.jpg`. Een band
  zonder foto is geen optie: de kolom zou een leeg gestreept vlak zijn naast een
  kaart die verder niets mist. Wie de foto wist, krijgt dus de standaardfoto
  terug en niet een kaart in twee kolommen.
- **Onder 1080 px wordt de kolom een strook over de hele kaart** (21:9, en 16:9
  onder 768 px): drie kolommen naast elkaar lieten de uitleg in een koker van
  vijf woorden breed lopen.

### Cursusdienst-openingsuren komen live van cudi.vtk.be

- De **Theokot**-uren beheert VTK zelf in de admin (`Setting`
  `home.openingHours.theokot`). De **cursusdienst**-uren daarentegen worden
  ingevoerd op het aparte cursusdienst-platform (cudi.vtk.be), waar ze meteen ook
  shiften en tijdsloten genereren. Dat platform is dus de single source of truth;
  ze hier nog eens met de hand overtypen zou onvermijdelijk uit elkaar lopen.
- Daarom haalt de homepage (en `/aanbod`) ze **live** op via een publieke,
  read-only endpoint op cudi (`GET /api/opening-hours?association=vtk`), gemapt in
  `lib/cursusdienstHours.ts` naar dezelfde `entries`-vorm als Theokot. Het
  endpoint leest concrete weekinstanties: een week zonder instanties is dicht,
  niet het terugkerende sjabloon. Op zaterdag en zondag schuift het naar de
  volgende week; de kaart toont alleen maandag tot en met vrijdag. In de centrale
  Openingsuren-admin bewerkt Cursusdienst alleen de kaarttekst en linkt de kaart
  voor de concrete uren door naar Cudi.
- **Waarom pullen i.p.v. een gedeelde DB of een push-webhook:** de twee apps
  hebben elk hun eigen database en deployment. Een directe cross-DB-lezing koppelt
  hun schema's op rendertijd; een push zou een write-endpoint + secret vragen. Een
  gecachte pull (Next data-cache, ~1×/uur) houdt ze losgekoppeld en de bron enkelvoudig.
- **Fallback in drie trappen** (uren wijzigen zelden, dus resilience gaat voor
  versheid): live fetch → de laatst succesvol opgehaalde week uit een DB-cache
  (`Setting` `cursusdienst.weekHoursCache`, best-effort weggeschreven bij elke
  verse fetch) → en als zelfs dat er niet is, de melding "De cursusdienst
  openingsuren zijn momenteel niet beschikbaar". Zo breekt de homepage nooit,
  ook niet bij een koude cache terwijl cudi plat ligt.

### Openingsuren: vandaag als tijdlijn, de week als rooster

De band toonde drie kaarten (Theokot, cursusdienst, 't ElixIr), elk met een lijst
van vijf dagen en de zin "… is momenteel gesloten :(". Je zag er niet aan wanneer
iets opengaat, en een tweede venster op een dag (de cursusdienst van 12:30 tot
14:00 en van 18:00 tot 19:00) paste er niet in.

Nu staat per dienst vandaag als tijdlijn op een gedeelde tijdas met een gele
nu-lijn, en daaronder de week als rij met de uren in tekst
(`components/editorial/OpeningHoursBand.tsx`, uitgerekend in
`lib/openingHoursWeek.ts`).

- **Waarom deze vorm.** Bekeken zijn eerst drie richtingen: één weektabel, enkel
  vandaag als tijdlijn met dagknoppen, en kaarten met de status voorop. Daarna
  twee combinaties: elke dag als tijdlijn, en deze. De tabel duidde vandaag te
  zwak aan en kon geen twee vensters op een dag aan. De tijdlijn alleen verstopte
  de andere dagen achter een klik. Elke dag als tijdlijn maakte van de korte
  vensters van de cursusdienst smalle streepjes waarvan je het uur moest
  afschatten. Vandaag wil je zien, de rest van de week wil je exact lezen.
- **De status zegt wanneer het verandert**: "Open tot 18:00", "Opent maandag om
  10:30", "Vanavond weer open van 18:00 tot 19:00". Niet enkel open of dicht.
- **Zondag staat vooraan in de week.** 't ElixIr begint haar week op zondagavond,
  en op zaterdag leest de rij zo in volgorde: morgen, en dan volgende week.
  Zaterdag krijgt enkel een kolom wanneer er dan iets open is.
- **Een avond zonder sluitingsuur loopt gearceerd uit.** 't ElixIr opent om 22:00
  en sluit wanneer ze sluit. De balk heeft een vast stuk van twee uur en is daarna
  gearceerd tot het einde van de as (3:00), in de tekentaal van het technische
  patroon. Er komt geen verzonnen sluitingsuur.
- **Na middernacht hoort de nacht nog bij gisteravond.** Tot 3:00 toont de
  tijdlijn de vorige dag, met de nu-lijn in het gearceerde stuk.
- **Geen uren raden.** De cursusdienst geeft één week (in het weekend de
  volgende). Op vrijdagavond staat ze dus op "Gesloten", niet op "Opent maandag"
  met de uren van een week die cudi nog niet gaf.
- **De klok is die van Brussel.** De oude kaarten rekenden met `getHours()` van de
  server, en die draait op UTC.
- **De logo's** staan als lichte versies voor navy in `public/openingsuren/`. Het
  Theokot houdt zijn rood. Van de cursusdienst staat enkel het hoofd van de kat
  erin, want de volledige tekening wordt op deze grootte een vlek.

### Openingsuren: twee weergaven, week in strepen als standaard

De werking hierboven bleef, maar de vorm las als een sjabloon: een glazen paneel
met een kader, gele kapitalen boven de as, gekleurde bolletjes voor de status,
balken als pillen en de week in gevulde vakjes. Op een bord (november 2026) met de
band zoals hij was en drie richtingen die de werking houden (zonder kader,
wijzerplaat, week in strepen) koos de kring er twee, met een keuze in /admin/home
(`home.hoursLayout`, `lib/home/hoursLayout.ts`). De opmaak staat in
`app/design/vtk-hours.css`.

- **Week in strepen (`strips`, de standaard).** Per dienst een kolom met de week
  als dunne rijen op dezelfde tijdas; vandaag is de dikste rij en draagt de gele
  nu-lijn. De uren staan in de balk, of ernaast als die te smal is (een container
  query op de balk). Je ziet in één oogopslag dat Theokot vrijdag vroeger sluit en
  dat 't ElixIr enkel 's avonds draait, en de band is veel korter. De week staat
  voor een schermlezer ook als tekst. Smaller dan 980px staan de diensten onder
  elkaar.
- **Zonder kader (`plain`).** Dezelfde opbouw als voorheen (vandaag als tijdlijn,
  de week als tekst eronder), zonder paneel: elke dienst een rij op de band met
  een haarlijn ertussen, vandaag als dunne lijn met de vensters erop, één nu-lijn
  door alle diensten, "gesloten" in plaats van een streepje en vandaag geel
  onderlijnd.
- **In beide geen statusbolletje.** Open staat in het wit, dicht gedempt met enkel
  het uur in het wit ("Opent vandaag om **10:30**"), "Mogelijk nog open" in het
  geel. Een dag zonder uren heet "gesloten", zoals de statuszin, en niet "dicht".
- **De wijzerplaat** (een klok van 24 uur per dienst) viel af: een venster van een
  uur, zoals de cursusdienst, is op een ring een kort boogje.

---

## Uitleendienst (logistiek.vtk.be)

Het reservatiesysteem voor de uitleendienst leeft in `apps/logistiek`, niet op de
hoofdsite: het is de eerste echte invulling van de submodule-opzet
(`logistiek.vtk.be`, gedeelde sessie via het `.vtk.be`-cookie). De UX volgt de
filosofie van de Cudi-app: een login-gated takenhub met grote taakkaarten
(Materiaal lenen / Camionette / Mijn reservaties), eenvoudige verticale flows en
een eigen account-overzicht. Technische kaart: `docs/uitleendienst.md`.

### Aanvraag + goedkeuring, geen instantboeking

- Een reservatie is een **aanvraag** (`REQUESTED`) die het Logistiek-team
  goedkeurt of afwijst. Bewuste keuze tegen instantboeking: **VTK-evenementen
  hebben voorrang op het materiaal** en het team wil elke aanvraag zien.
- `REQUESTED` neemt daarom nog **geen voorraad** in; de harde
  beschikbaarheidscheck (voorraad min overlappende `APPROVED`/`PICKED_UP`)
  gebeurt pas bij goedkeuring, in een Serializable-transactie. Leden zien bij het
  aanvragen wel een zachte indicator per item.
- Afwijzen vraagt een verplichte reden die het lid te zien krijgt.

### Camionette is een eigen model, geen catalogus-item

- Uurprijs (7,50 EUR/u, elk begonnen uur, minimum één uur), een tijdvenster
  i.p.v. een dagbereik, en een **chauffeur van VTK** (leden rijden nooit zelf):
  dat past niet in het item/lijn-model, dus `UitleenVanBooking` staat apart.
- Het uurtarief wordt bij de aanvraag gesnapshot en de prijs bij goedkeuring
  herberekend; één camionette betekent: geen twee goedgekeurde ritten die
  overlappen.

### Betalen: online of aan de balie, per reservatie

- Bij goedkeuring kiest het **team** de betaalwijze: `ONLINE` (Mollie-checkout
  via de gedeelde `@vtk/payments`-gateways) of `OFFLINE` (cash/Bancontact bij
  afhaling, team drukt "betaald"). Niet het lid: het team weet wanneer online
  betalen zinvol is.
- **Enkel de huurprijs gaat online; de waarborg blijft cash bij afhaling.**
  Online waarborgen zouden een refund-flow vragen; de balie geeft ze gewoon
  terug. `depositReturnedAt` registreert dat.
- Een al betaalde reservatie kan het lid niet meer zelf annuleren (dat zou een
  refund impliceren); dat loopt via logistiek@vtk.be.

### Kleinere keuzes

- **Interface in NL/EN, catalogusinhoud vrij**: de taalkeuze in de header wordt
  onthouden via een cookie en vertaalt de interface. Catalogusvelden blijven
  bewust enkel `name`/`description`: die inhoud wordt door Logistiek beheerd en
  krijgt geen verplicht tweede vertaalveld.
- **Geen mails in v1**: de status staat altijd onder "Mijn reservaties"; de
  ticketing-outbox is event-gebonden en werd niet veralgemeend.
- `SaveForm`/`toast`/`ConfirmActionButton` in `apps/logistiek/components/ui`
  zijn bewuste minimale kopieën van `apps/web/components/ui`; **kandidaat om te
  hoisten naar `@vtk/ui`** zodra een derde afnemer opduikt.
- De vroegere groepscheck op logistiek.vtk.be (groep "Logistiek", met verkeerde
  casing zodat ze niemand doorliet) is vervangen: **elk ingelogd lid** mag
  aanvragen, beheer hangt aan de permissie `logistiek.manage` (rol "logistiek",
  toegekend aan de post LOGISTIEK).

### Uitleendienst v2 (events, vervoer, sets, flesserke)

De uitleendienst kreeg een grondige uitbreiding op basis van de "How to logi" en
feedback van de groepscoordinator. De onderliggende werking:

- **Aanvragen zijn event-centrisch en dragen een aanvragertype** (INTERN eigen
  post / WERKGROEP / EXTERN), de drie kanalen uit de Logi-werking met elk een
  eigen behandelaar. Het beheer filtert de wachtrij op dat type.
- **Het aanvragertype wordt automatisch uit de login afgeleid; het lid kiest het
  nooit zelf.** Een praesidiumlid (in een post) vraagt aan als INTERN namens die
  post; wie geen post heeft, is EXTERN met de eigen naam. De server dwingt dit af
  en negeert wat de client meestuurt (niet te vervalsen). Enkel wanneer een lid
  in meerdere posten zit, kiest het nog *welke* post (geen type). In het beheer
  kan het team het type wel manueel zetten (het is daar zichtbaar en duidelijk).
  *Achterhaald sinds augustus 2026:* werkgroepen zitten intussen wél in de DB
  (`GroupType.WERKGROEP`, `WERKGROEP_SEEDS` in `packages/db/src/groups.ts`) en
  `deriveMemberRequester` leidt ze automatisch af. Enkel de keuzelijst in de UI
  noemt ze nog "post"; dat is taak M4 in het feedbackplan.
- **Flesserke is een aparte tab**, enkel zichtbaar en bruikbaar voor het
  praesidium (leden met een post). Het is een eigen aanvraagflow (aparte
  reservatie met enkel flesserke-lijnen), los van materiaal. Materiaal- en
  flesserke-aanvragen hebben elk hun eigen create/edit-actie zodat een bewerking
  van de ene de lijnen van de andere nooit overschrijft.
- **Bewerken.** Een lid bewerkt zolang de aanvraag `REQUESTED` is; daarna
  annuleert het of contacteert het team. Het team mag ook een `APPROVED` aanvraag
  bewerken: die save loopt in dezelfde Serializable-transactie als het goedkeuren
  en hercheckt de voorraad, zodat een goedgekeurde aanvraag altijd door voorraad
  gedekt blijft.
- **Vervoer i.p.v. camionette.** Kar, auto en bakfiets zijn DB-rijen
  (`UitleenVehicle`), geen enum, want de tarieven zijn **team-configureerbaar**
  (gratis / per uur / per km / vast) via het instellingenscherm. De kar rekent
  standaard per kilometer; die prijs is pas gekend na de rit, dus `priceCents` is
  nullable en het team voert de kilometers in bij het afronden. De **chauffeur
  wordt pas het weekend voor de rit toegewezen**, dus is optioneel bij
  goedkeuring. Materiaal rekent standaard enkel waarborg aan; een instelling
  (`logistiek.showRentPrices`, default uit) toont huurprijzen wanneer nodig.
- **Sets** zijn gewone catalogusitems met een beschrijvende inhoudslijst
  (`UitleenSetContent`). De inhoud koppelt bewust niet aan andere items, zodat de
  voorraad niet dubbel geteld wordt; de set heeft zijn eigen fysieke voorraad.
- **Flesserke** (voeding/drank/huishoud) is verbruiksstock in een **aparte tab,
  enkel voor het praesidium** (server-side afgedwongen). Een flesserke-aanvraag is
  een eigen reservatie met enkel flesserke-lijnen. Beschikbaar wordt altijd
  berekend (voorraad min status-gebaseerd gereserveerd), nooit opgeslagen. Bij het
  terugbrengen voert het team per lijn in hoeveel er gesloten terugkomt; het
  verschil is verbruik en wordt afgeboekt. "Stock moet kloppen" is hier de harde
  eis, dus alle voorraadmutaties gebeuren in een transactie.
- **Foto-serving via een eigen `/api/media`-proxy** (same-origin), niet via
  directe bucket-URL's, net als op de hoofdsite. De S3-config wordt gedeeld met de
  web-admin via de `Setting`-tabel.
- **NL-only DB-inhoud**; de UI-chrome is NL/EN via een eigen cookie-copysysteem.
- De import van de bestaande "Inventaris Loods.xlsx" is eenmalig en idempotent;
  ze deletet nooit, zodat een herimport na een sheet-correctie veilig is.

### Chauffeurs: een eigen lijst naast de post Logistiek

Wie mag rijden was tot nu een afgeleide: iedereen met een lidmaatschap van de post
`LOGISTIEK` in het huidige werkingsjaar stond in de chauffeurskeuze. Dat koppelt
twee dingen die niet samenhoren: rijden vraagt een rijbewijs en goodwill, niet een
praesidiumfunctie. Logistiek beheert nu zelf een chauffeurslijst in
`/beheer/chauffeurs`.

- **Unie van twee bronnen, geen vervanging.** De keuzelijst is de post Logistiek
  (automatisch, per werkingsjaar) plus de handmatig toegevoegde chauffeurs
  (`UitleenDriver`). De post blijft er automatisch bij: die lijst onderhoudt
  zichzelf al op vtk.be en rolt op 15 juli vanzelf mee. Het beheerscherm toont
  beide groepen apart, zodat zichtbaar is wat je waar aanpast.
- **Chauffeur zijn geeft geen beheerrechten.** Een toegevoegde chauffeur krijgt
  geen `logistiek.manage` (die hangt aan de rol van de post, niet aan deze lijst).
  Die persoon ziet enkel "Mijn ritten" (`/ritten`): de ritten met zijn eigen
  `driverId`, met laadadres, bestemming, contactpersoon en bijrijders, en zonder
  prijs of betaalstatus. Dat laatste is bewust: de prijs is een zaak tussen de
  aanvrager en Logistiek, en een chauffeur die een openstaande betaling ziet, gaat
  zich daar ter plaatse mee moeien.
- **De chauffeur is altijd een echte vtk.be-gebruiker**, gekozen via een
  zoekpicker, nooit een vrije naam. Enkel zo kan de app die persoon zijn ritten
  tonen na het inloggen, en enkel zo blijft de historiek ("wie reed die rit")
  betrouwbaar. Wie geen account heeft, logt eerst één keer in op vtk.be.
- **De lijst is niet werkingsjaar-gescoped.** Anders zou de 15-juli-reset de
  chauffeurs midden in de zomer wegvegen, net wanneer er verhuisd en gesjouwd
  wordt. Het team haalt iemand er zelf uit.
- **Iemand uit de lijst halen laat toegewezen ritten staan.** De rit is gepland of
  gereden; de naam wissen zou de planning en de historiek stukmaken. Die persoon
  blijft die ritten dus ook zien tot ze voorbij zijn. Wil je dat niet, wijs de rit
  dan eerst aan een andere chauffeur toe. In het beheer blijft een verwijderde
  chauffeur zichtbaar in de keuzelijst van zijn eigen rit, onder "Niet meer in de
  chauffeurslijst".

### Terugdraaien: één stap terug, behalve bij een online betaling

Elke stap in de flow kan één stap terug: goedkeuren en afwijzen naar
"aangevraagd", afgehaald naar goedgekeurd, teruggebracht naar afgehaald, en de
markeringen "betaald aan de balie" en "waarborg terug" kunnen gewist worden.
Bij vervoer geldt hetzelfde, plus het terugdraaien van een afronding. Zonder dit
betekende één verkeerde klik een ingreep in de database, en dat is net wat deze
app kwam vervangen.

Wat daarbij vastligt:

- **Voorraad wordt hercheckt zodra terugdraaien ze opnieuw inneemt.**
  "Teruggebracht" terugdraaien zet het materiaal weer buiten en zet het
  flesserke-verbruik terug op de plank; dat loopt in dezelfde
  Serializable-transactie en met dezelfde check als het goedkeuren. Is de
  periode intussen aan iemand anders toegewezen, dan gaat er niets door.
  Voorraad *vrijgeven* (een goedkeuring terugdraaien) is altijd veilig.
- **Een geslaagde online betaling draai je hier niet terug.** Dat vraagt een
  terugbetaling bij de betaalprovider, en een knop die enkel de markering wist,
  zou doen alsof het geld terug is. De actie weigert en zegt waarom. "Betaling
  terugdraaien" wist enkel de markering *aan de balie*.
- **Een goedkeuring terugdraaien kan niet zolang er betaald is.** Eerst de
  betaling terugdraaien, dan de goedkeuring; anders zou een aanvraag zonder
  betaalwijze toch als betaald blijven staan.
- **Een afronding terugdraaien wist de kilometers** bij een voertuig dat per
  kilometer rekent. Wie een afronding terugdraait, doet dat meestal net omdat de
  kilometers fout stonden, en het afrondformulier vraagt ze dan opnieuw.
- **Terugdraaien staat apart in de interface**, onder een eigen kopje
  "Rechtzetten", en nooit in de rij knoppen waar je normaal op klikt.

De velden op de aanvraag (`decidedAt`, `pickedUpAt`, ...) bewaren enkel de
laatste toestand, dus ze zijn geen historiek meer zodra je kan terugdraaien.
Daarom schrijft elke beheeractie een regel in `UitleenAuditLog`, in dezelfde
transactie als de wijziging: zo staat er nooit een regel voor iets dat niet
gebeurd is, en zie je op de detailpagina wie wat wanneer deed.

### Een alternatief is een suggestie, geen automatische vervanging

Items kunnen elkaars alternatief zijn ("geen actieve box meer? de passieve kan
ook"). Staat een item op nul beschikbaar in de gevraagde periode, dan toont de
catalogus die alternatieven onder de kaart; klikken zet er één in de aanvraag.

Wat daarbij vastligt:

- **De aanvrager kiest.** De app vervangt nooit zelf een item, ook niet wanneer
  er precies één alternatief vrij is. Wie een aanvraag indient, moet weten wat er
  in staat; een stille omwisseling merk je pas aan de balie.
- **De koppeling is wederzijds.** De actieve en de passieve box zijn elkaars
  alternatief, dus schrijft `saveItemAction` per paar twee rijen weg en ruimt hij
  ook de tegenrichting op. Een eenrichtingsrelatie blijkt in de praktijk altijd
  te weinig: wie A instelt, verwacht dat B het ook weet.
- **Alternatieven verschijnen enkel wanneer het gevraagde niet kan.** Anders
  staat er bij elk item een suggestie die niemand nodig heeft, en wordt het ruis.

Los daarvan draagt elke materiaallijn een eigen opmerking (`note`), in te vullen
door het lid ("liefst de zwarte") én door het team ("zie vorig event"). Eén veld
voor beide: wie het schreef blijkt uit de tekst, en twee notitievelden per lijn
worden in de praktijk allebei half ingevuld. De opmerking staat bij de lijn en
niet bij de algemene info onderaan, want daar vindt het team ze pas nadat het al
iets anders klaarzette.

### Heen en terug zijn twee ritten in één aanvraag

Wie de kar 's ochtends nodig heeft om op te bouwen en 's avonds om af te breken,
vult één formulier in met een tweede tijdvenster. Dat wordt in de database
**twee** `UitleenTransportBooking`-rijen met dezelfde `tripGroupId` en een
`tripLeg` (HEEN/TERUG).

Waarom niet één boeking met twee tijdvensters: tussen opbouw en afbraak is het
voertuig gewoon vrij, en iemand anders mag het dan gebruiken. Eén rij met
`returnStartAt`/`returnEndAt` zou betekenen dat élke query over "wanneer is dit
voertuig bezet" twee vensters moet kennen: de conflictcheck bij het goedkeuren,
de kalender, het weekoverzicht en het publieke overzicht. Eén ervan vergeten
levert een dubbel geboekte kar op, en dat merk je pas op de dag zelf.

Wat daarbij vastligt:

- **Beslissen gebeurt op de hele aanvraag.** Goedkeuren en afwijzen doen beide
  helften tegelijk; de heenrit goedkeuren en de terugrit laten hangen, levert een
  aanvrager op die niet meer thuisgeraakt. Annuleren door het lid werkt ook op de
  groep.
- **De uren blijven per helft.** In het goedkeurformulier staan beide
  tijdvensters apart, dus Logistiek kan de terugrit een uur opschuiven zonder de
  heenrit te raken.
- **De prijs is de som van beide ritten.** Ze worden apart aangerekend, want het
  voertuig staat er tussenin niet op.

### Uren verschuiven hoort bij het goedkeuren

Twee aanvragen voor dezelfde kar op dezelfde dag passen vaak samen na een
halfuur schuiven. Voordien kon het team enkel goedkeuren of afwijzen, en werd
dat schuiven een mailtje plus een ingreep in de database. Het goedkeurformulier
draagt nu de uren zelf: wat je daar invult, wordt de rit.

- De conflictcheck loopt in dezelfde Serializable-transactie als het opslaan, dus
  twee beheerders die tegelijk schuiven kunnen elkaar niet overschrijven.
- Botst het toch, dan noemt de melding de rit waarmee het botst ("Botst met de
  rit van Feest op za 12 sep 14:00 tot 18:00"), en staan de andere ritten van dat
  voertuig die dag al boven het formulier. "Voertuig bezet" zegt niet waarheen je
  moet schuiven.
- Verschoven uren komen apart in de historiek (`UitleenAuditLog`), want de nieuwe
  uren staan daarna als "de" uren op de rit; zonder die regel is niet meer te
  zien dat er iets veranderd is aan wat het lid vroeg.

### De weekplanning is één kalender, geen raster per voertuig

De transportplanning (`/beheer/vervoer/week`) en het publieke bezettingsoverzicht
(`/vervoer/bezetting`) tonen de week zoals een agenda-app dat doet: zeven
dagkolommen naast elkaar, de uren verticaal, elke rit een blok op zijn moment.

Dat is de tweede vorm. De ronde-2-feedback (T7) vroeg "de Litus-lay-out: uren als
rijen, voertuigen als kolommen", en zo is het eerst gebouwd: één raster per dag,
met een kolom per voertuig, zeven rasters onder elkaar. In gebruik bleek dat geen
weekoverzicht: "wat gebeurt er donderdag" stond pas na drie keer scrollen in
beeld, en dezelfde uren stonden zeven keer opnieuw getekend.

Wat daarbij vastligt:

- **Het voertuig is een eigenschap van de rit, geen kolom.** Het staat met zijn
  icoon in het blok (bestelwagen, auto, bakfiets), met een legende onder de
  kalender. Zo blijft de kolombreedte voor de dag, en niet voor drie voertuigen
  waarvan er meestal twee leegstaan.
- **De kleur blijft van de chauffeur** (zie B4), niet van het voertuig. Wie rijdt
  is de vraag bij het plannen; wat er rijdt lees je aan het icoon **en sinds K1
  aan de arcering** (hieronder).
- **Overlappende ritten komen naast elkaar, ook over voertuigen heen.** Anders
  verbergt de auto de kar op precies het moment waarop je wil zien dat er twee
  dingen tegelijk rijden. De breedte wordt per groep elkaar rakende ritten
  gerekend en niet per dag: vier ritten die elkaar niet raken, staan alle vier
  volledig breed.
- **Staat een rit naast een andere, dan toont het blok enkel het beginuur.** Het
  einduur is af te lezen aan de onderrand en staat voluit in de tooltip; een
  afgekapt "08:0…" zegt niets.
- **De dagrand is Belgisch, niet UTC.** De dagen komen als UTC-middernacht binnen
  (zoals `todayDateOnly` ze maakt) terwijl de uren Belgisch zijn. Wie die twee
  door elkaar gebruikt, knipt de dag twee uur te laat: een rit van 23:00 tot 01:00
  kreeg dan een einduur vóór zijn beginuur (een blok met negatieve hoogte) en een
  rit van 00:30 belandde op de dag ervoor. `lib/week-lanes.ts` rekent de dagrand
  daarom om, en `test/week-lanes.test.ts` houdt dat vast.

### Een eigen bereik: "Aangepast"

Naast Dag, Week, Komende dagen en Maand kiest het team in de planning een eigen
bereik: `?weergave=aangepast&van=...&tot=...`, met `tot` inbegrepen, hetzelfde
woord en dezelfde parameters als de aangepaste periode op de statistieken.

- **Het segment schuift open, in de werkbalk zelf.** Een klik op Aangepast zet
  de planning meteen op een eigen bereik: wat je op dat moment ziet (een week
  blijft dezelfde week, een maand de dagen van die maand; vanuit één dag twee
  weken). Het segment kleurt blauw en schuift open met twee datums als knopje
  ("23 nov", zonder jaar en zonder icoon: het jaar staat in de titel). Een klik
  opent een kleine kalender van één maand onder het knopje; een datum kiezen laadt
  meteen, zonder knop.
- **Die kalender toont de hele periode, niet enkel de ene datum.** Eerst was het
  de kalender van de browser (`showPicker()` op een onzichtbaar datumveld), en die
  kent maar één datum: wie op "4 dec" klikte, zag niet dat de periode op 23
  november begon. Nu staat de periode als band in de maand, met het uiteinde van
  het aangeklikte knopje omcirkeld, en toont de band onder de muis al wat een
  klik zou geven, met het aantal dagen eronder. Een einde vóór het begin of
  voorbij 92 dagen is niet aan te klikken. Het is een `popover`, zodat het
  afgeronde segment hem niet afknipt (`range-picker.tsx`, de rekening in
  `lib/range-calendar.ts`).
- **Het segment schuift open tot de breedte van de datums.** Een CSS-animatie
  van `max-width: 0` naar `24rem` liet de datums in de eerste beelden onder
  elkaar afbreken, zodat de hele werkbalk even een regel hoger sprong, en was na
  een derde van haar tijd al op breedte. `RangeSlide` meet zijn eigen breedte en
  schuift precies zo ver; de datums staan op één regel (`w-max`).
- **Geen apart venster.** Een paneel met twee maanden om in te klikken,
  snelkeuzes en een icoontje, en daarna een venstertje met "Toon", zijn allebei
  gebouwd en op vraag vervangen door de velden in het segment. Bouw ze niet
  opnieuw.
- **Schuift het begin voorbij het einde, dan schuift het einde mee** met dezelfde
  lengte; anders draaide de server het om en werd een week vooruit een bereik van
  achteren naar voren.
- **Tot veertien dagen als tijdrooster, langer als raster van weken.** Veertien
  kolommen is ook de grens van "Komende dagen"; daarboven leest een rooster met
  uren niet meer, en een maandraster wel. In het raster vervagen de dagen van de
  eerste en de laatste week die buiten het bereik vallen, zoals de dagen van een
  andere maand.
- **Hoogstens 92 dagen.** Daarboven is het een muur van weken waarin je niets
  terugvindt. Een langer of omgekeerd bereik in de URL wordt ingekort of
  omgedraaid in plaats van geweigerd (`parseCustomRange`).
- **Vorige en volgende schuiven het hele bereik op**, zodat het volgende venster
  aansluit; "Vandaag" zet het bereik met dezelfde lengte op vandaag, en staat
  actief zolang vandaag erin ligt.
- **Op een telefoon** staan de weergaven in het menu "Meer" als losse pillen die
  mogen afbreken (vijf segmenten op één regel pasten niet meer), en daar breken
  de twee datums onder het woord Aangepast af.

### "Transportplanning" kan de planning in het beheer openen, per teamlid

Wie logistiek beheert, kan bij Beheer › Instellingen › Voor jezelf aanzetten dat
"Transportplanning" in de kop meteen de planning in het beheer opent in plaats
van de ledenweergave. Tot december 2026 heette dat "Bezetting opent de
weekplanning"; zie "Bezetting heet Transportplanning" hieronder.

- **Per persoon, niet voor het team.** Wie de hele dag plant, wil met die link in
  de planning landen; een collega die de bezetting opzoekt om iemand te
  antwoorden, niet. Bewaard in `UserViewPreference` (scherm
  `logistiek.bezetting`, weergave `planning`), dus per account en op elk toestel
  gelijk, zoals de weergavekeuze van het Bestuursorgaan op vtk.be. Geen rij
  betekent uit.
- **Enkel de link verandert, er is geen doorverwijzing naar het beheer.** De
  ledenweergave blijft bereikbaar, en de planning in het beheer linkt er zelf
  naartoe; een doorverwijzing op `/vervoer/planning` zou die link in een lus
  laten lopen. (De doorverwijzing van het oude adres `/vervoer/bezetting` naar
  `/vervoer/planning` is iets anders: die gaat voor iedereen naar dezelfde
  pagina.)
- **Een schakelaar die meteen bewaart**, met een melding, zoals Beschikbaarheid
  in de planning: één keuze heeft geen "Opslaan" nodig.

### Bezetting heet Transportplanning (december 2026)

Op de meeting van Logistiek in december 2026 (M12): "bezetting veranderen naar
transportplanning". Het team sprak al over "de transportplanning", ook wanneer
het de publieke pagina bedoelde, en een post die "Bezetting" las, zocht er geen
planning achter.

- **Eén naam voor beide kanten.** De publieke pagina (`/vervoer/planning`) en de
  planning van het team (`/beheer/vervoer/week`, tot dan "Weekplanning") heten
  allebei "Transportplanning", in de kop, de zijbalk en de titel van het
  tabblad. Het is één planning met meer of minder details naargelang wie kijkt.
- **"Ledenweergave" enkel waar het team beide naast elkaar ziet**: de knoppen
  bij Ritaanvragen en de link in de kop van de planning. Twee links met
  hetzelfde woord zouden daar niet zeggen welke wat opent.
- **Het oude adres blijft werken.** `/vervoer/bezetting` stuurt door met een
  308 (`redirects()` in `apps/logistiek/next.config.ts`), met `?week=` erbij:
  het staat in mails, bladwijzers en de app.
- **Wat niemand ziet, bleef staan**: de sleutel `logistiek.bezetting` in
  `UserViewPreference` en de filters in `localStorage`. Een nieuwe naam daar
  had iedereen zijn keuze laten verliezen.

### De Mijn-tabbladen onder één ingang (december 2026)

Op de meeting van Logistiek in december 2026 (M13): "'mijn' tabjes zetten onder
1 tab". In de kop stonden "Mijn aanvragen", "Mijn evenementen" en "Mijn ritten"
naast Materiaal, Transport, Transportplanning en Flesserke: zeven links, waarvan
drie met hetzelfde eerste woord, en Beschikbaarheid zat nog een klik dieper als
knop op "Mijn ritten".

- **Eén ingang "Mijn" in de kop, ook in het menu op een telefoon.** Ze opent
  Mijn aanvragen, want dat heeft elk ingelogd lid.
- **Tabbladen in de donkere paginakop, onder de titel**, zoals een beheermodule
  haar tabbladen onder haar naam heeft: Aanvragen, Evenementen, Ritten,
  Beschikbaarheid. Geen uitklappaneel in de kop zoals op vtk.be: daar staan
  pagina's onder een categorie, hier vier lijsten van jezelf waartussen je
  wisselt, en een tabbalk toont waar je bent.
- **Je ziet enkel wat je mag openen** (`lib/my-tabs.ts`), met dezelfde regels als
  de losse links ervoor: Evenementen voor wie bij een groep hoort, Ritten voor
  een chauffeur of een post met een komende rit, Beschikbaarheid voor een
  karchauffeur. Eén zichtbaar tabblad toont geen balk.
- **Enkel op de vier lijsten, niet op een detailpagina** (`/reservaties/<id>`):
  daar is de weg terug de terugknop.
- **De adressen bleven staan** (`/reservaties`, `/evenementen`, `/ritten`,
  `/ritten/beschikbaarheid`): ze staan in mails en in de app. De drie mappen
  exporteren elk dezelfde layout (`components/my-tabs-layout.tsx`) in plaats van
  samen in een route-groep `(mijn)` te verhuizen; dat laatste had elk bestand en
  elk importpad in die mappen verplaatst voor hetzelfde resultaat.
- **De knop Beschikbaarheid op Mijn ritten is weg**: het tabblad staat er net
  boven.

### Het filterpaneel: twee kolommen, de posten apart

Het paneel achter "Filters" (planning en bezetting, `components/transport-calendar/filters.tsx`)
was één kolom pillen onder elkaar, met de posten als een muur van vijfentwintig
pillen in het midden; je vond er niets in terug.

- **Een kop, twee kolommen, een voet.** Bovenaan hoeveel filters er aanstaan en
  "Alles wissen"; daaronder "Wat rijdt en wie" (voertuig met zijn icoon,
  chauffeur met zijn kleur) naast "Welke ritten" (status, aanvrager); onderaan de
  evenementenstrook als schakelaar en "Klaar". Op een telefoon onder elkaar.
- **De posten in een eigen blok**, met een zoekveld en vinkjes in drie kolommen,
  gesplitst in posten, werkgroepen en jaarwerkingen (`Group.type`). Wat gekozen
  is, staat erboven als pillen die je met één klik weghaalt. Op een breed scherm
  scrolt de lijst in haar vak; op een telefoon loopt ze door, want twee
  scrollvakken in elkaar zijn niet te bedienen.
- **Gekozen is gevuld, met een vinkje.** Het lichte randje van voordien las als
  "niet gekozen". De knop draagt het aantal in een geel bolletje.
- **De keuze staat meteen om.** Een filter leeft in de URL, en die komt pas na
  het herladen terug; tot dan toont het paneel wat je net koos, zodat twee
  snelle klikken allebei tellen.
- **Het paneel lijnt rechts uit wanneer het links niet past**: de knop staat vaak
  rechts in de werkbalk, en het paneel is breder dan de knop.

### De weekplanning staat stil (november 2026)

De transportplanning "trilde": de kalender sprong onder je muis, het kaartje van
een rit beefde naast zijn blok, en de strook "Wie kan er rijden" schudde bij het
zoomen. Uit drie voorstellen koos Logistiek de rustigste: dezelfde week, maar
opgepoetst en stilgezet. Wat er trilde, en wat er nu vastligt:

- **Elke knop heeft een vaste plek.** De werkbalk liep over twee rijen, en het
  zoomlabel ("Hele dag" tegen "125%") en de teller met botsingen (die verscheen en
  verdween) veranderden van breedte. Op een venster van 1536px (een 1080p-laptop
  op 125%) sprong de werkbalk bij één klik op + van twee rijen naar één en schoof
  de hele kalender 40px; bij ctrl+scrollen wipte ze op en neer. Nu heeft het
  zoomlabel een vaste breedte en staan de tellers als vaste vakjes naast de titel
  (`week-summary.tsx`): te beslissen, zonder chauffeur, botsingen. Ze tonen 0 in
  plaats van te verdwijnen, en een klik springt naar de volgende rit van die
  soort. Gemeten op 31 breedtes van 1280 tot 1760px: zoomen en de knop
  Beschikbaarheid verschuiven de kalender nergens meer.
- **Beschikbaarheid is een knop, geen filter.** Ze zat als vinkje achter
  "Filters", terwijl wie een rit wil verdelen geen filter zoekt maar wil zien wie
  kan, en er verdwijnt ook niets. Nu staat ze als schakelaar in de werkbalk
  (geel wanneer hij aanstaat) en tekent ze per dag een smal **spoor per
  chauffeur**, links in de kolom, in zijn kleur, met de arcering van "liever
  niet" en "nood" zoals overal. De band over de hele kolom die het was, toonde
  van vier mensen die kunnen één gearceerd blok.
  - De sporen staan op naam, in elke kolom op dezelfde plek, met de namen in een
    legende onder de kalender. Hoogstens tien pixels per spoor en samen
    hoogstens een derde van de kolom (`trackGeometry`, in CSS en niet gemeten),
    zodat tien chauffeurs de ritten niet wegduwen. Enkel een dag met sporen
    schuift haar ritten op.
  - Klik je een rit aan, dan vallen de sporen die haar niet dekken weg en staat
    er een kader over haar uren: wie daar een spoor heeft dat het kader vult, kan.
  - De kleur is die van de chauffeur op een vaste middentoon
    (`driverToneVar`, `--driver-tone-l`): een pastel van acht pixels breed zie je
    op wit niet. Mengen met `--ink` werd geprobeerd en trok elke warme pastel naar
    hetzelfde mauve.
  - Onthouden per persoon in de cookie (hieronder). Een oude link met
    `?beschikbaar=1` zet ze nog aan; omzetten haalt die parameter uit de URL,
    en de navigatie naar een andere week draagt hem niet mee, anders zette elke
    klik op "volgende week" de knop terug aan. In het filterpaneel en in de
    teller op "Filters" staat ze niet meer. Niet in de maandweergave, die geen
    uren tekent, en niet op het bezettingsoverzicht.
- **"Wie kan er rijden?" in het paneel van een rit.** De chauffeurs op volgorde
  van hoe hun opgegeven uren bij die rit passen (`lib/driver-fit.ts`): kan,
  liever niet, enkel in nood, deels, geen uren gekend, niet op dit uur, rijdt
  dan al. Aaneensluitende vensters tellen samen, en het zwakste stuk telt. Elk
  met een tijdlijntje van drie uur rond de rit. Enkel wie kan, deels kan of dan
  al rijdt, krijgt een rij. Van wie geen uren gekend zijn of wie op dat uur niet
  kan, staat niets: die stonden eerst als twee zinnen met namen onder de lijst
  ("Geen uren gekend: …", "Niet op dit uur: …"), en Logistiek vroeg ze weg te
  halen. Met twintig chauffeurs was dat een alinea namen die niemand las, en wie
  iemand anders wil vragen, vindt iedereen in de keuzelijst eronder.
  - Een knop "Kies" enkel bij een **goedgekeurde** rit. Bij een aanvraag kies je
    de chauffeur bij het goedkeuren, en dat formulier wist een chauffeur die je
    ernaast al toewees (het goedkeuren zet `driverId` uit zijn eigen
    keuzelijst). Daar staat de volgorde wel, en beide keuzelijsten zetten
    hetzelfde woord achter elke naam ("Arne (kan)").
- **De nacht staat ingeklapt.** 00:00 tot 06:00 is één strook boven het rooster,
  met de ritten van die uren als pil; de maan klapt ze open en dicht, en dat
  wordt onthouden. Een derde van "hele dag" was nacht. Met de nacht dicht is
  zoom 1 van 06:00 tot 24:00, en dan valt er bij het openen niets meer te
  scrollen, dus ook geen sprong naar de eerste rit. De grens ligt vast en beweegt
  niet met de ritten, om de reden van "Het rooster loopt altijd van 00:00 tot
  24:00" hierboven. Een rit in de nacht verslepen vraagt eerst openklappen: in de
  strook is er geen tijdas om op te slepen. Enkel in de planning van het team;
  het bezettingsoverzicht en het intekenscherm voor de beschikbaarheid tonen de
  hele dag.
- **Het kaartje van een rit woont in de kalender** en scrolt daardoor vanzelf mee
  (zie "Een rit opent als kaartje naast zijn blok").
- **Wat de eerste render moet weten, leest de server.** Zoom, de regels in een
  blok, de nacht, de beschikbaarheid en of het scherm de vorige keer smal was,
  staan in de cookie `logistiek-planning` (`prefs.ts`) en niet meer in
  `localStorage`. Daaruit lezen kon pas na de hydratie: de week verscheen op
  "hele dag" en sprong dan naar je zoom, en op een telefoon wisselde de week
  daarna nog eens naar een dag. Wat er nog in `localStorage` stond, wordt één
  keer overgenomen. Het meten van de pane en de scroll naar de eerste rit lopen
  in een layout-effect, vóór de browser schildert.
- **Hover verandert enkel een schaduw.** `hover:brightness-95` animeerde een
  filter op elk blok, en een filter zet het blok op een eigen laag en tekent de
  tekst opnieuw: die verspringt dan onder je muis.
- **Op een telefoon is de pane in `svh` en niet in `dvh`.** `dvh` verandert
  terwijl de adresbalk in- en uitschuift, de kalender meet dat, en dan rekte de
  dag op en neer onder je duim.
- **Een blok toont enkel regels die volledig passen**; past er maar één, dan komt
  de titel achter het uur. Een half afgesneden regel las als een fout. Rechts op
  de regel met het uur staan de initialen van wie rijdt in een bolletje (een plus
  zonder chauffeur): veertig pastels houd je op een drukke week niet uit elkaar,
  en in een blok van een kwartier past de naam niet.
- **De kop van een dag** draagt het nummer groot, vandaag in het geel, en het
  aantal ritten. De dagen staan tegen elkaar met een haarlijn in plaats van als
  grijze kolommen met een gat ertussen; het weekend krijgt een lichte tint.
- **De strook "Wie kan er rijden" schudt niet meer bij het zoomen.** De breedte
  animeerde terwijl een `requestAnimationFrame` de scroll al herberekende, die
  correctie zat in de updater van `setZoom`, en de zoom werd op tienden
  afgerond. Nu dezelfde aanpak als de kalender (anker in een layout-effect, geen
  animatie), knijpen via pointer-events zodat de pagina niet meezoomt, en de
  details van een balk onder de balken in plaats van erboven.

### Een rit leest op twee assen: kleur is wie, arcering is wat

Ronde 3 vroeg om "kleurcodering of arcering om voertuigen te onderscheiden",
terwijl de kleur al van de chauffeur was. Beide op de kleur zetten kan niet, dus
ze staan naast elkaar op twee assen die je tegelijk kan lezen.

- **De vulkleur is de chauffeur.** Dat blijft de eerste vraag bij het plannen, en
  het is de as die het langst bestaat (B4).
- **De arcering is het voertuig** (`UitleenVehicle.pattern`: schuine strepen,
  verticale strepen, stippen, ruitjes, of niets). Het icoon in het blok zegt
  hetzelfde, maar een icoon van twaalf pixels lees je pas van dichtbij; een
  patroon herken je over een hele week heen. De patronen zijn licht gehouden
  (alfa rond 0.13): het is een tweede laag informatie, geen tweede kleur, en de
  tekst in het blok moet leesbaar blijven.
- **Geen chauffeur is grijs, niet geel met rood.** Het was de gele accentkleur
  met een rode streepjesrand, omdat het de enige toestand op deze kalender is die
  nog werk is. In gebruik bleek dat verkeerd: bij het inplannen heeft de helft
  van de week nog geen chauffeur, en dan staat het hele scherm in alarmkleuren
  voor iets dat gewoon nog moet gebeuren. Rood betekent nu enkel nog een echte
  fout. Grijs met een **streepjes**rand zegt "nog niet af"; de tekst "geen
  chauffeur" in het blok zegt wat er moet gebeuren. Streepjes en niet vol, want
  een volle rode rand betekent al iets anders: twee goedgekeurde ritten met
  hetzelfde voertuig op hetzelfde moment.
- **De rit die je aan het aanmaken bent, draagt diezelfde grijze taal.** Ze heeft
  per definitie nog geen chauffeur, en het is dezelfde soort toestand: nog niet
  af. Ze blijft op het rooster staan zolang het formulier openstaat en volgt de
  uren die je erin aanpast. Voordien verdween je selectie op het moment dat je ze
  ging invullen (het sleepblok bestaat enkel tijdens het slepen), en dan stond je
  te typen zonder te zien waar de rit terechtkomt.
- **Behalve waar de aanvrager zelf rijdt.** Een bakfiets zonder chauffeur is geen
  openstaande taak (`needsDriver`, T13); daar staat "rijdt zelf" in grijs in
  plaats van "geen chauffeur" in het rood. Anders staat er elke week een taak op
  het scherm die niemand ooit kan afvinken.
- **Instelbaar, met de hash als standaard.** `driverColorIndex` leidt de kleur af
  uit de id van de chauffeur, en dat blijft de standaard: het doel is
  onderscheiden wie welke rit doet, niet dat Jonas geel wil. Maar twee chauffeurs
  die toevallig op bijna dezelfde tint uitkomen, moet het team kunnen
  rechtzetten, en dat hoort geen deploy te vragen. `UitleenDriver.colorIndex`
  overschrijft de hash; `null` is de hash. Een waarde die buiten het palet valt
  (een handmatige update, een ooit verkleind palet) valt terug op de hash in
  plaats van een token te vragen dat niet bestaat, want een blok zonder vulling
  ziet eruit als een blok zonder chauffeur.
- **Een palet van veertig, met daarnaast drie schuiven (zie "Eigen kleur met
  schuiven" hieronder).** Het waren er acht in
  een rijtje, en dat was te weinig zodra er meer dan acht mensen rijden: dan
  deelden twee chauffeurs een kleur op precies de week waarin het druk was. Nu
  staan ze als raster van zes bij vier in het kiesscherm, in de volgorde van het
  spectrum (blauw, groen, geel, oranje, rood, roze, paars, neutraal), elk met een
  naam als tooltip; "Kleur 17" zegt niets.

  Een **volledig vrije** kleurkiezer blijft er bewust niet: de tekst in een blok
  heeft één kleur en de arcering van het voertuig ligt eroverheen, dus een vulling
  moet binnen een bereik blijven. Met een kleurenwiel met vrije helderheid staat
  er binnen de maand een donkerblauw tussen waarop niemand het uur nog leest. Alle
  tinten van het palet in `apps/logistiek/app/design/theme.css` zijn daarop
  gekozen, en de schuiven hieronder houden dezelfde grens aan.

  **Ingeklapt tot één knop.** Vierentwintig bolletjes bij elke chauffeur maakten
  van een lijst van tien mensen een muur van tweehonderdveertig stippen, en je
  kijkt naar hoogstens één ervan. De knop toont de kleur die deze chauffeur nu
  heeft, met haar naam; het palet klapt eronder open en sluit met Escape of door
  ernaast te klikken.
- **Eigen kleur met schuiven (drie: tint, levendigheid, kracht).** Het palet van
  veertig was nog altijd te beperkt voor wie een kleur wil die er niet tussen
  staat, en "oneindig veel opties" is dan het antwoord op de vraag. Onder het
  palet staat een ingeklapte knop "Eigen kleur" met drie schuiven en een voorbeeld
  van een rit.
  - **Tint en levendigheid zijn vrij, de kracht niet.** De tint (0 tot 359 graden)
    en de levendigheid (grijs tot zo levendig als hier mag) lopen over het hele
    bereik. De kracht, de derde schuif, kiest enkel tussen "zacht" en "krachtig",
    en dat bereik is het stuk waarin de tekst in het blok 4.5:1 haalt. Een vrije
    helderheid was precies de val waar het palet van vierentwintig voor gekozen
    werd.
  - **Er staan drie getallen in de databank, geen kleur.** `UitleenDriver.customColor`
    bewaart `tint,levendigheid,kracht` (bv. `210,60,35`), en de echte helderheid
    komt uit `--driver-l0` en `--driver-l1` in `theme.css`, per modus (`customColorCss`
    in `lib/driver-colors.ts`). Zo wordt dezelfde keuze in het donker vanzelf een
    donkere vulling met lichte tekst, zonder dat iemand ze opnieuw opslaat. Een hex
    kon dat niet: dat is één vaste kleur.
  - **`oklch` en geen `hsl`.** Bij `hsl` is geel bij dezelfde "lightness" veel
    lichter dan blauw, dus de kracht-schuif zou bij elke tint iets anders doen en
    de leesbaarheid zou per tint anders uitvallen. Bij `oklch` is één grens genoeg.
  - **De grens wordt nagerekend.** `test/driver-colors.test.ts` leest de tokens uit
    `theme.css` en zoekt de slechtste combinatie van tint, levendigheid en kracht
    met de strengste arcering erover, in beide modi. Schuift iemand `--driver-l1`
    op, dan faalt die test; dat is de bedoeling.
  - **Een paletkleur en een eigen kleur sluiten elkaar uit.** Een nummer kiezen
    (of "Standaard") zet `customColor` op `null`, en een eigen kleur zet
    `colorIndex` op `null`. Anders bleef er na "Standaard" een eigen kleur staan
    die de hash bleef overschrijven. Een tekst in de databank die geen kleur is,
    valt terug op palet of hash (`parseCustomColor`), net als een onzinnige
    `colorIndex`.
  - **Bestaande chauffeurs veranderen niet.** De kolom is nullable en `NULL` is
    "geen eigen kleur"; er is geen backfill.
  - **De schuiven bewaren niets per pixel.** Een knop "Eigen kleur toepassen" slaat
    op; een schuif die bij elke beweging opslaat is honderd server actions voor
    één kleur.
- **Een postlid krijgt pas een `UitleenDriver`-rij zodra iemand er iets aan
  instelt**, net zoals bij `canDriveVan`. De rij is de plek voor wat het team
  handmatig bijhoudt; het lidmaatschap zelf blijft uit de post komen.

### Zoom is "hoeveel dag past er in beeld", geen pixels per uur

De kalender heeft één maat: **zoom 1 betekent dat de hele dag, 00:00 tot 24:00,
precies in het venster past.** Er is dan geen verticale scrollbalk. Boven 1 wordt
een uur hoger en scrolt de dag; onder 1 bestaat niet.

Dat is de tweede vorm. Eerst was zoom een vaste hoogte per uur (24 tot 96 pixels,
standaard 42), en dat was de reden dat "volledig scherm" niets leek te doen: het
venster werd twee keer zo groot, de uren bleven even hoog, en de kalender stond
nog altijd even klein in het scherm; enkel het wit eromheen groeide. Dezelfde
42px vulde bovendien een laptop half en een extern scherm voor een derde, dus
"ingezoomd" betekende iets anders naargelang waar je zat.

Wat daarbij vastligt:

- **De hoogte van een uur wordt gemeten, niet gekozen.** Een `ResizeObserver` op
  de scroller en op de dagkop geeft de bruikbare hoogte; die gedeeld door 24 is
  een uur op zoom 1. Daarom vult volledig scherm zich vanzelf: hetzelfde
  zoomniveau geeft in een groter venster een hoger uur.
- **Er is een ondergrens van 22 pixels per uur.** Op een korte pagina zou "de
  hele dag past" op tien pixels per uur uitkomen, en dan liggen de uurlijnen op
  elkaar. Daaronder scrolt de kalender dus toch, ook op zoom 1.
- **Het rooster loopt altijd van 00:00 tot 24:00**, en niet van de vroegste tot
  de laatste rit. Een venster dat met de data meebeweegt, verspringt zodra iemand
  een rit om 6:00 toevoegt, en dan staat de week er de volgende ochtend anders
  bij zonder dat je iets veranderd hebt. In de planning van het team staat de
  nacht (00:00 tot 06:00) sinds november 2026 ingeklapt tot één strook; de dag
  is er nog heel, met een vaste grens, en zoom 1 is daar 06:00 tot 24:00. Zie
  "De weekplanning staat stil".
- **Scrollen zoomt rond de muis**, zoals in een kaart: het uur onder de cursor
  blijft onder de cursor staan. Zonder dat anker springt de week weg op het
  moment dat je inzoomt om iets van dichtbij te bekijken. De kop wordt daarbij
  van de ankerpositie afgetrokken; die staat `sticky` boven de uren en hoort niet
  mee te schuiven.
- **De afstand telt, niet het aantal gebeurtenissen.** Eerst deed het wiel een
  vaste factor per `wheel`-event, en een trackpad vuurt er dertig per gebaar: één
  veeg sloeg meteen tegen het maximum aan. Nu schaalt de zoom met de gescrolde
  pixels (`zoomByWheel`), met een grens per gebeurtenis omdat een muis er soms
  240 in één keer meldt. `deltaMode` wordt omgerekend, anders zoomt Firefox
  honderd keer trager dan Chrome. De snelheid zelf is het midden tussen twee
  klachten (te wild, daarna te traag): één muisklik is ongeveer een vijfde erbij,
  één trackpadgebaar ongeveer een verdubbeling.
- **De scrollcorrectie staat in een layout-effect, niet in een
  `requestAnimationFrame`.** Dat laatste loopt niet gegarandeerd ná de commit,
  dus klemde de browser de nieuwe scrollpositie soms nog op de oude, kleinere
  inhoud; dat waren de sprongetjes bij het inzoomen. Daarvoor zijn er twee
  zoomwaarden nodig: waar we naartoe gaan (telt meteen mee, zodat een tweede tik
  verder telt) en wat er getekend staat (waarmee je `scrollTop` omrekent).
- **Knijpen met twee vingers zoomt op een telefoon**, op het midden tussen je
  vingers. Ronde 3 had dat bewust weggelaten omdat knijpen op een telefoon het
  gebaar van de paginazoom is, maar op het scherm waar zoom het hardst nodig is
  waren de twee knopjes daardoor de enige weg. `touch-action: pan-x pan-y` houdt
  vegen native en geeft enkel het knijpgebaar aan ons; wie de pagina zelf wil
  vergroten, knijpt naast de kalender. Het gebaar is absoluut (tegen de zoom bij
  het neerzetten van de tweede vinger) en niet optellend, anders kruipt de
  kalender weg terwijl je stilhoudt.
- **Op een telefoon klikt de week per dag vast** (`scroll-snap-type: x
  proximity`), met `scroll-padding` voor de vastgeplakte urenkolom. Zonder dat
  sta je na elke veeg half op twee dagen. `proximity` en niet `mandatory`, zodat
  een bewuste veeg over anderhalve dag mogelijk blijft.
- **De dagnamen plakken op een telefoon niet vast.** Ze schuiven mee met de
  inhoud. De pane is daar maar iets hoger dan de dag zelf, dus je zag een rij
  dagnamen boven een rooster hangen dat er nauwelijks onder wegschoof, en dat
  las als een fout. In volledig scherm is er op een telefoon toch de
  dagweergave, en die heeft haar eigen kop.
- **Bij het openen scrolt de kalender naar de vroegste rit**, minus een uur, of
  naar 08:00 als er niets staat. Bovenaan beginnen betekent vier uur nacht in
  beeld.
- **Het rooster verdwijnt niet op een lege dag.** Vroeger kwam er één zin in de
  plaats; dat was een kalender die weg was op precies de dag waarop je er een rit
  op wil tekenen. De zin staat nu in de kop, boven een leeg maar bruikbaar
  raster.
- **De maandweergave rekt haar weekrijen uit in volledig scherm**, in plaats van
  bovenaan samen te klitten met een half leeg scherm eronder.
- **Een volle week in de maand schuift open.** Een dagcel heeft vier banen;
  past een week er niet in, dan is de vierde baan "+n meer" onder elke dag waar
  iets wegvalt, en een klik daarop maakt die ene week zo hoog als nodig, met
  "Minder tonen" eronder. Geen venstertje met een lijst per dag: dan liep een rit
  van drie dagen niet meer als één balk, en die balk is waarom de maand er is.
  Ook niet de hele maand hoger: een drukke week mag de andere niet uitrekken. De
  tekst "+n meer" stond eerst onderaan de cel, over de vierde rit heen, en was
  geen knop; wie de rest wilde zien, moest naar de dagweergave.

Volledig scherm heeft twee vormen, want `requestFullscreen()` bestaat niet op een
`div` in Safari op iOS: lukt de echte API, dan zorgt `:fullscreen` voor de
achtergrond (zonder dat tekent de browser zwart); lukt ze niet, dan wordt het een
vast paneel over de pagina (`data-fullscreen="fallback"`). De filters en de
inspector staan bewust **binnen** die container: alles wat erbuiten gerenderd
wordt, is in echte fullscreen onzichtbaar.

### Wat er in een rit-blok staat, kiest de lezer zelf

Een blok toonde vier vaste regels: uur, evenement of doel, voertuig, chauffeur.
De **post of werkgroep** stond er niet in, terwijl de planning ze al kende; ze
kwam enkel in de tooltip terecht. Dat was de aanleiding, maar één veld bijzetten
loste het niet op: wie chauffeurs indeelt kijkt naar de naam, wie de week van
zijn post nakijkt wil de post zien, en wie een verhuis plant de bestemming. Alles
tegelijk kan niet, want een rit van een kwartier is 24 pixels hoog. Eén vaste
keuze maakt dus telkens iemand anders ongelijk.

- **Zeven vinkjes in een knop "Weergave"**, naast de filterknop en met dezelfde
  vorm. De twee beantwoorden een andere vraag over hetzelfde scherm: de filters
  bepalen wélke ritten er staan, dit bepaalt wat je van elke rit ziet. Dat
  verschil zit in de labels en in de teller, die hier telt wat er afwijkt van de
  standaard.
- **De standaard is de oude weergave.** Post, bestemming en lading staan uit. Wie
  niets instelt, hoort niets te merken.
- **Een voorkeur en niet in de URL**, anders dan de filters. Die staan er
  omdat een gefilterde week deelbaar hoort te zijn en de server enkel ophaalt wat
  je ziet; dit verandert niets aan de query, het is een voorkeur van één persoon,
  en zeven extra parameters maken een gedeelde link naar een bepaalde week
  onleesbaar. Het volgt dus de zoom en niet de filters. Het stond in
  `localStorage`; sinds november 2026 in de cookie `logistiek-planning`, die de
  server leest (zie "De weekplanning staat stil").
- **Een voorkeur per browser en geen teaminstelling.** Twee mensen kijken op
  hetzelfde moment naar dezelfde week met een andere vraag in hun hoofd; een
  instelling in /beheer/instellingen zou de ene laten kiezen voor de andere. Het
  is bovendien niets dat fout kan staan: er gaat geen data verloren, er wordt
  niets anders beslist, en je zet het in één klik terug.
- **De volgorde van de regels is vast.** Uur bovenaan, dan waarvoor, dan waarmee,
  dan wie. Een blok waarvan de regels per persoon in een andere volgorde staan,
  moet je elke keer opnieuw lezen in plaats van herkennen.
- **De tooltip en de screenreader blijven alles zeggen.** "Weergave" is een
  antwoord op "dit blok is 24 pixels hoog"; een tooltip heeft dat probleem niet
  en een screenreader al helemaal niet. Iets weglaten omdat het niet past, is een
  weergavekeuze en geen filter op de informatie.
- **De maandweergave doet niet mee.** Een balk daar is één regel van veertien
  pixels met beginuur, voertuig en titel; er past niets bij. Vinkjes aanbieden
  voor velden die er toch niet in passen, is een instelling die liegt.
- **De chauffeur op het publieke overzicht blijft een verbod en geen vinkje.**
  `showDriver` is een serverbeslissing (daar staan geen namen). Het vinkje wordt
  daar dus niet getoond in plaats van uitgevinkt: uitgevinkt zou betekenen dat je
  het terug kan zetten.

### Een rit-blok vult zijn dagkolom niet helemaal

Rechts van een rit blijft veertien pixels vrij (`BLOCK_GUTTER_PX`). Dat is geen
lucht om de lucht: een blok liep over de volle breedte van zijn baan, en bij één
rit is dat de hele dagkolom. Slepen om een nieuwe rit te tekenen start enkel op
de kolom zelf, dus over de hele hoogte van een bestaande rit viel er niets meer
in te tekenen; een tweede rit op datzelfde uur moest via de knop in de werkbalk.

Die strook staat één keer per dagkolom, rechts van de laatste baan, en niet
rechts van elk blok. Ze hing eerst aan elk blok, en bij twee ritten naast elkaar
stond er dan ook een gat van veertien pixels tussen de linker en de rechter. Dat
las als een vergeten plek en er viel niets in te tekenen dat niet al rechts kon.
Tussen twee banen zit nu een naad van twee pixels (`LANE_GAP_PX`), even smal als
die tussen twee ritten onder elkaar.

Om dezelfde reden zijn de uurlijnen en de nu-lijn `pointer-events: none`. Het
zijn absolute elementen met een rand van één pixel, en zonder die regel is zo'n
lijn het doelwit van een pointerdown die er toevallig op valt: één dode lijn per
uur, precies in het vlak waarin je moet kunnen tekenen.

### Een rit opent als kaartje naast zijn blok

Klik je een rit aan in de planning, dan verschijnt de detail als een kaartje van
352px tegen dat blok: rechts ernaast wanneer dat past, anders links, en tegen de
rand wanneer geen van beide past. Op een smal scherm blijft het een bottom
sheet; een kaartje naast een blok van 112px is daar geen kaartje meer maar een
scherm.

Twee vormen die het hiervóór was:

- **Een modal midden op het scherm.** Die dekte precies de week af waarin je aan
  het schuiven was, terwijl de vraag "past dit ergens anders?" juist die week
  nodig heeft.
- **Een volle zijbalk rechts.** Beter, maar hij stond even ver van de rit als van
  alle andere: je klikte links op dinsdag en het antwoord verscheen rechts, over
  zaterdag heen.

Wat daarbij vastligt:

- **Het kaartje zoekt zijn blok op via `data-trip`**, niet via een positie die de
  aanroeper meegeeft. Zo werkt het in dag-, week- én maandweergave zonder dat
  drie plaatsen dezelfde meetcode dragen. Loopt een rit over middernacht, dan
  staan er twee blokken met dezelfde id en wint het eerste; dat is de dag waarop
  de rit begint.
- **Het scrolt mee omdat het ín de kalender staat**, in de laag met
  `data-inspector-host="grid"`, en niet omdat JavaScript het verplaatst. Het was
  vast in het venster met een scroll-luisteraar in de capture-fase, en die liep
  altijd een beeld achter op de scroll van de browser: bij een trackpad beefde het
  kaartje naast zijn blok. Een kaartje bij een evenement of een nachtrit hangt in
  de pane (`data-inspector-host="pane"`), want die staan in de vastgeplakte kop.
  Zonder blok (een nieuwe rit) staat het nog vast rechts in het venster.
- **Het plaatsen gebeurt in een layout-effect**, zodat het niet één frame
  linksboven verschijnt en dan naar zijn plek springt.
- **De feitenrijen gaan van vier naar twee kolommen in het kaartje**
  (`.tg-popover .logistics-fact-grid`). Vier kolommen zijn daar zeventig pixels
  breed, en dan breekt een telefoonnummer middenin. Een media query helpt niet:
  het scherm is breed, het kaartje niet.

### De rit waar je vanuit de planning op klikt, wordt niet gemarkeerd

`/beheer/vervoer?rit=<id>` klapt die rij open en scrolt ernaartoe. Ze kreeg
daarbij ook een gele vulling met een omranding, en dat is weggehaald: opengeklapt
zijn en in beeld staan is de bevestiging al. De markering bleef daarna staan tot
je herlaadde, en de gele tint in die lijst betekent al iets anders, namelijk dat
er nog geen chauffeur is.

### Beschikbaarheid intekenen op een telefoon is een raster van uurvakjes

Op een breed scherm sleep je een venster in het tijdrooster. Dat werkt op een
touchscreen niet en kan daar ook niet werken: verticaal vegen ís scrollen. Op een
telefoon kon je dus enkel de twee velden invullen, één venster tegelijk, en dat
is het omgekeerde van "even snel je week doorgeven".

Onder 700px komt daarom een eigen weergave
(`app/ritten/beschikbaarheid/availability-paint.tsx`): de week als raster van
vakjes van een uur, zeven kolommen breed. Je legt je vinger op een vakje en
veegt; alles waar je over gaat krijgt wat je penseel draagt. Begon je op een
vakje dat je penseel al droeg, dan wis je.

- **Vier pillen boven het raster** (beschikbaar, liever niet, noodgeval, wissen),
  die wrappen naar een tweede regel in plaats van zijwaarts te scrollen: op 390px
  viel de vierde net buiten beeld, en een keuze die je enkel vindt door opzij te
  vegen, bestaat niet.
- **Per uur en niet per kwartier.** Met een vinger mik je geen kwartier. Gevolg
  om te kennen: een dag die je op een telefoon aanraakt, wordt op hele uren
  afgerond, dus een venster van 08:30 dat je daar herschrijft wordt 08:00. Wie
  het precies wil, gebruikt de velden eronder of een computer.
- **`touch-action: none` op het raster.** Anders scrolt de pagina mee met je veeg
  en wordt er niets aangeduid. Daarom staat de nacht (00:00-06:00) standaard
  ingeklapt: die zes rijen zijn precies wat het raster van het scherm duwt, en
  binnen het raster kan je niet scrollen.
- **De toestand van het eerste vakje bepaalt de hele veeg.** Zonder dat wissel je
  bij het terugvegen over je eigen selectie af tussen aanduiden en wissen, en
  flikkert de week onder je vinger.
- **Opslaan gebeurt per aangeraakte dag bij het loslaten**, met één actie die die
  dag herschrijft (`setAvailabilityDayAction`). Niet per vakje, want dan stuur je
  twintig verzoeken voor één veeg; en niet achter een opslaanknop, want dan staat
  er op het scherm iets anders dan in de databank.
- **Vensters die over middernacht lopen worden gesplitst.** Eén dag herschrijven
  mag de dagen ernaast niet stil wegvegen; dat rekenwerk staat puur en getest in
  `lib/availability-day.ts`.
- **Het vakje onder je vinger komt van `elementFromPoint`**, niet van de
  gebeurtenis: bij een veeg vangt de browser de pointer, dus `event.target`
  blijft de hele veeg lang het vakje waar je begon.
- **Op een telefoon is het een eigen volledig scherm.** De velden om een uur in
  te tikken en de lijst om een venster weg te halen stonden er eerst onder, maar
  allebei doen ze wat het raster al doet. En zelfs zonder die twee bleef het
  krap: de sitekop, de donkere paginakop en de weeknavigatie namen samen ruim
  driehonderd pixels, en dan blijft er voor achttien rijen te weinig over. Het
  raster puilde uit zijn kaart en de voetregel viel over de vakjes. Nu vult dit
  scherm de hele telefoon, met een smalle balk erboven waarin de week staat en
  waarmee je terug gaat. Op een breed scherm blijven het tijdrooster, de velden
  en de lijst gewoon staan.
- **De rijen delen wat er overblijft, zonder ondergrens, in een doos die
  afsnijdt.** Met een ondergrens puilde het raster eruit zodra het niet paste;
  liever een rij van twintig pixels dan een scherm dat lekt. Klap je de nacht
  open, dan worden de rijen kleiner in plaats van dat er iets buiten valt.

### Beschikbaarheid intekenen gaat op elk scherm met het raster, per heel uur (M14)

Sinds december 2026 is het raster van uurvakjes hierboven ook de weergave op een
computer. Logistiek vond het op een telefoon goed en op een laptop niet: daar
stond het tijdrooster van de transportplanning, met balken om te trekken en te
rekken, een menuutje per balk, twee tijdvelden en een lijst van vensters. Drie
manieren om hetzelfde te doen, op een rooster dat voor ritten gemaakt is
(beslissing D5 in `docs/logistiek-meeting-december-2026.md`). De twee secties
hieronder over het tijdrooster beschrijven dus wat er tot dan stond.

- **Eén component, twee vormen, gekozen in CSS** (`planner.css`, onder en boven
  700px) en niet met `matchMedia`: dan rendert de server meteen de juiste vorm.
  Op een telefoon blijft het een volledig scherm; op een computer staat het in
  de pagina onder een kleinere paginakop (`compact` op `PageShell` geldt nu op
  elke breedte).
- **Het raster scrolt nooit zelf.** Op een computer is het zo hoog als wat er
  onder de paginakop overblijft, maar niet lager dan vierentwintig rijen van
  achttien pixels en niet hoger dan een scherm onder de vaste sitekop. Op een
  laptop van 800 pixels scrolt de pagina dus één keer een stukje (tot de kop weg
  is); "altijd onder de kop passen" gaf daar rijen van twaalf pixels.
- **Extra voor muis en toetsenbord.** Shift-klik vult het blok (dagen maal uren)
  tussen het vorige aangeklikte vakje en dit, met wat dat vorige vakje kreeg. Een
  klik op een dagkop of een uurkop vult de hele kolom of rij, en wist ze als ze
  al helemaal je penseel droeg. Het raster is een ARIA-grid met één tabstop:
  pijltjes, Home, End, Page Up en Page Down lopen over vakjes en koppen, Spatie
  of Enter zet het penseel, Shift+pijl vult het blok zoals in een rekenblad.
  Dat is ook het alternatief zonder slepen (WCAG 2.5.7).
- **Hele uren, geen kwartieren meer.** Met het tijdrooster verdwijnen de
  kwartieren. Een bestaand venster dat niet op een uur valt (08:30), toont het
  raster als de uren die het raakt, en het blijft in de databank ongewijzigd tot
  iemand die dag opnieuw inkleurt; dan wordt die dag hele uren. Gemist? Dan komt
  er een uitzondering via een klik op een vakje, niet het tijdrooster terug.
- **Je ritten van die week staan als stip in de vakjes** die ze raken, met "je
  rit" in de legende. Op elke breedte: een stip kost geen plaats.
- **Een opslag die mislukt, zet die dag terug** zoals ze voor het gebaar stond,
  met een rode melding; ook wanneer de opslag de server nooit bereikte. De
  "Ongedaan maken" per gewiste balk en de bevestiging per weggehaald venster
  verdwijnen met het tijdrooster: wissen is hier dezelfde veeg nog eens, en die
  zie je onder je cursor gebeuren.

### Vanaf vrijdag opent de beschikbaarheid op de volgende week

De karchauffeurs geven hun beschikbaarheid op het einde van de week door voor de
week erna. Wie `/ritten/beschikbaarheid` opent zonder `?week=`, krijgt daarom van
maandag tot en met donderdag deze week en vanaf vrijdag de volgende
(`availabilityDefaultWeek` in `lib/uitleen.ts`). De dag telt in Belgische tijd,
zoals bij `startOfWeek`. Wie toch nog iets aan de lopende week wil aanpassen,
klikt één keer op "Vorige".

### De knop naar de beschikbaarheid staat in de donkere paginakop

Op "Mijn ritten" stond ze als paneeltje tussen de ritten, en zo leest ze als een
mededeling die je wegscrolt terwijl het de enige actie op dat scherm is. Ze staat
nu rechts in de donkere kop, geel zoals de primaire knop op een donkere band
elders op de site. `PageShell` heeft daarvoor een `action`-plek gekregen.

Vanuit het beheer gaat de knop op `/beheer/vervoer` rechtstreeks naar dat
invulscherm en niet naar "Mijn ritten" met een stap ertussen: wie daar klikt,
wil zijn uren doorgeven.

### "Wie kan er rijden" staat als eigen strook onder de planning

De beschikbaarheid van de chauffeurs ligt in het rooster als lichte band achter
de ritten, en dat blijft zo: daar is ze de achtergrond waarbinnen je plant. Maar
als achtergrond beantwoordt ze de vraag "wie kan er donderdagavond?" niet: alle
banden liggen door elkaar in dezelfde dagkolom, en van vier mensen die kunnen zie
je één gearceerd blok.

Onder de planning staat daarom een strook met **één rij per chauffeur**, in
dezelfde kleur als in het rooster erboven, met een filter per persoon.

- **Iedereen uit de chauffeurslijst krijgt een rij**, ook wie niets doorgaf. Wie
  niets doorgaf staat onderaan in één grijze zin: dat je het niet weet, is iets
  anders dan dat hij niet kan, en dat verschil hoort op het scherm te staan.
- **Niets aangevinkt betekent iedereen**, en de knop "Iedereen" zegt dat ook. Een
  filter waarin niets aanstaat en die daarom niets toont, is de klassieke manier
  om een scherm leeg te laten lijken.
- **De tijd is een positie, geen tekst.** Het uur staat in de balk zodra het
  past, en anders in de tooltip: op een week is een werkdag een balkje van
  vijfendertig pixels, en "09:0…" erin is minder leesbaar dan niets. Hoe verder
  je uitzoomt, hoe meer de kleur het werk doet.
- **De vensters worden altijd opgehaald**, ook wanneer de band in het rooster
  uitstaat. Die filter bepaalt enkel of ze ook áchter de ritten liggen.

### Chauffeur en voertuig staan bovenaan in het paneel van een rit

Ze stonden onderaan, onder de feiten en het bewerkformulier, en dat is omgekeerd
aan waarvoor je een rit openklikt: de eerste vraag bij het plannen is wie hem
doet. Bij een aanvraag die nog beslist moet worden staat op die plek de
beslissing zelf, want dat is dan de eerste vraag.

### Elk onderdeel in de beheernavigatie heeft zijn eigen icoon

Twee keer moeten rechtzetten, om dezelfde reden. Eerst droegen Overzicht,
Evenementen, Aanvragen, Chauffeurs en Kalender alle vijf hetzelfde blaadje;
daarna droegen Sjablonen, Teksten en Instellingen alle drie het potlood van de
groep "Overig" waarin ze staan, en Ritten, Transportplanning en Collect&Go alle
drie dezelfde bestelwagen. Een icoon dat naast zijn buur hetzelfde is, is geen
icoon meer maar een opvulling: je leest de zijbalk dan enkel nog op het woord, en
dan kan het icoon net zo goed weg.

Instellingen kreeg schuifregelaars en geen tandwiel: op zestien pixels met een
lijndikte van 1,7 leest een tandwiel als een vlek.

### "Mijn ritten" staat op de rittenpagina

De knop stond nergens in het beheer, terwijl `/beheer/vervoer` precies het scherm
is waar een chauffeur op belandt. Ze staat vooraan en is de enige gevulde knop
van de drie ernaast: het is het scherm waar je zélf iets invult (je kilometers,
je beschikbaarheid), en dat is iets anders dan de twee overzichten ernaast.

### Op een telefoon is volledig scherm een eigen weergave, geen kleinere week

Klik je op een telefoon op "volledig scherm", dan verschijnt er niet de
weekweergave in het klein, maar een **dagweergave over de volle breedte**
(`components/transport-calendar/mobile-calendar.tsx`).

De week kleiner zetten is geprobeerd en werkte niet: zeven kolommen in 340 pixels
werd tweeënhalve dag naast elkaar, met blokken van 112px waarin "Career Fair"
drie letters is, en je moest horizontaal scrollen om te weten of er zaterdag iets
stond. Elke agenda-app op een telefoon toont één dag, en om die reden.

Wat daarbij vastligt:

- **De keuze valt in JavaScript (`matchMedia`), niet in CSS.** Het gaat niet om
  hoe iets eruitziet maar om wélke component er rendert, en dat kan CSS niet. In
  een effect, want op de server bestaat `window` niet en een andere eerste render
  dan de server is een hydratiefout.
- **De week staat als zeven knoppen bovenaan**, met een stip op de dagen waar
  iets staat. Dat is de vraag waarmee je op een telefoon naar de planning gaat:
  waar zit het druk.
- **Vegen wisselt van dag, knijpen maakt de uren hoger.** `touch-action: pan-y`
  op het rooster houdt verticaal scrollen native (en dus vloeiend) en geeft enkel
  de horizontale beweging aan ons; een veeg telt pas als hij duidelijk
  horizontaal is, anders springt de dag weg bij elke schuine scroll.
- **Slepen om een rit te verplaatsen of aan te maken zit er niet in.** Op een
  touchscreen is elke sleep ook een scroll, en een rit die per ongeluk twee uur
  opschuift merk je pas als de chauffeur belt. Aantikken opent de rit; de
  plusknop maakt er een op het eerstvolgende hele uur.
- **De maandweergave houdt haar raster.** Eén dag is geen antwoord op "hoe ziet
  de maand eruit".
- **Ze rendert bínnen dezelfde container als de gewone kalender.** Bij echte
  fullscreen is alles wat daarbuiten staat onzichtbaar, en het detailpaneel hoort
  erbij; dat verschijnt hier als bottom sheet.

### De dagkop plakt, en dekt af wat eronder doorschuift

De rij met de dagnamen en de evenementenstrook is `sticky` binnen de scroller.
Twee dingen lieten dat er los uitzien, en allebei zijn ze weg:

- **De scroller had `padding-top`.** Een `sticky top-0`-kop plakt aan de
  bovenrand van het scrollvenster, niet onder de padding. Die acht pixels bleven
  dus onbedekt, en daar schoven de ritten doorheen bóven de dagnamen. De lucht
  bovenaan zit nu in de kop zelf, die meeschuift en alles eronder afdekt.
- **Er stond geen rand onder.** Wit vlak liep over in wit vlak, en dan lijkt de
  rij dagnamen boven het rooster te zweven in plaats van erop te staan. Een
  hairline onder de kop en rechts van de urenkolom maakt van allebei een
  zichtbare rand in plaats van een toevalligheid.

### Beschikbaarheid tekenen werkt als een Let's Meet

*Tot december 2026, op een computer; vervangen door het raster (M14, zie
"Beschikbaarheid intekenen gaat op elk scherm met het raster").*

Sleep een venster in de week en het staat er meteen; sleep er nog eens over en
het gaat weer weg. Geen tweede handeling, geen knop, geen nota.

Het was eerst slepen om twee velden in te vullen en dan op "Toevoegen" klikken.
Dat leek zorgvuldig (je kon er nog een nota bij zetten) maar het waren drie
handelingen voor één venster, en de nota bleef in de praktijk leeg.

- **Wat de toets bepaalt is het beginpunt van de sleep**, niet de hele overlap.
  Sleep je van halverwege je zaterdagvenster naar de avond, dan is dat "dit stuk
  mag weg" en niet "voeg er nog een uur aan toe". Het beginpunt is waar je de
  knop indrukte.
- **Wissen enkel bij dezelfde soort.** Stond er iets anders dan wat je penseel
  draagt, dan verander je het van soort in plaats van het weg te halen; anders
  moest je eerst wissen en dan opnieuw tekenen om van "liever niet" naar
  "beschikbaar" te gaan.
- **Optimistisch, via `useOptimistic`.** De acties doen `revalidatePath`, dus de
  echte lijst komt vanzelf terug en React draait de optimistische versie precies
  dan terug. Met eigen state moet je die twee zelf uit elkaar houden, en dan
  blijft er bij een fout een venster staan dat er niet is.
- **De velden en de lijst blijven staan.** Op een telefoon is verticaal vegen
  scrollen, en dan valt er niets in te tekenen; de lijst is waar je met een
  bevestiging wist voor wie liever niet met een gebaar werkt.
- **Op je eigen scherm staan de banden op de voorgrond**, met het uur erin. In de
  planning zijn ze bewust vaag, want daar zijn ze de achtergrond waarbinnen je
  plant. Op je eigen scherm staan er helemaal geen ritten en zijn ze het enige
  wat er te zien is; vaag betekende daar "ik zie niet goed wat ik net aangeduid
  heb".
- **Een venster dat er staat, rek je aan zijn randen.** Zie de sectie hieronder.
  Het midden van een band blijft doen wat hierboven staat: daar begint een sleep
  die tekent of wist. Een band verslepen naar een ander uur kan dus niet, en dat
  is bewust: het midden heeft al een betekenis, en twee gebaren op dezelfde plek
  laten je raden welk van de twee je krijgt.
- **Een klik op een venster (zonder te slepen) opent een menuutje** met de drie
  soorten en "Weghalen". Wissen door er nog eens over te slepen vond bijna
  niemand zelf, en van soort veranderen door eroverheen te tekenen evenmin. Beide
  gebaren blijven werken; dit is de weg die je ziet. Weghalen vraagt daar eerst
  bevestiging, zoals elke verwijderknop.
- **Wat een venster wist of verandert, zegt het met "Ongedaan maken"**: wissen,
  rekken, de soort, een week overnemen. Tekenen niet, want het nieuwe venster
  ís de melding. Een bevestiging per sleep zou het gebaar breken waar dit scherm
  om draait; een knop achteraf maakt een misgreep goed zonder dat. Het terugzetten
  gaat over het hele stuk dat de wijziging raakte (`restoreAvailabilityAction`,
  `replaceRange`): voegde de server je venster samen met dat ernaast, dan komen
  beide terug zoals ze stonden.
- **"Neem vorige week over"** zet je rooster van vorige week, op dezelfde uren
  op de klok, in deze week (`copyPreviousWeekAvailabilityAction`). De meeste
  chauffeurs rijden elke week ongeveer op dezelfde momenten, en dat telkens
  opnieuw intekenen is het werk waardoor mensen het laten. Het **vervangt** wat
  er al stond, want twee roosters over elkaar geven een week die geen van beide
  is; staat er al iets, dan vraagt het eerst bevestiging. De weeknota gaat niet
  mee: "ik ben er vrijdag niet" geldt volgende week niet vanzelf. De knop staat
  er enkel wanneer er vorige week iets stond, en op een telefoon enkel in een
  lege week, want de voetregel daar heeft geen plaats voor twee dingen.
- **Wat vandaag al voorbij is, blijft in de week staan.** Het scherm laadde enkel
  vensters die nog niet afgelopen waren, dus een venster van maandagochtend was
  maandagmiddag weg uit de week waarin het stond. De lijst onderaan toont wel
  enkel wat nog moet komen: die gaat over wat je nog belooft.

### Een rit of venster rek je aan beide randen, zoals in een agenda

Op de planning kon je een rit enkel aan de onderrand langer maken, en daar was
niets van te zien: de greep bestond, enkel de cursor verried haar. Een venster
op je eigen beschikbaarheid kon je helemaal niet aanpassen; een uur later
stoppen betekende het weghalen en opnieuw tekenen. Allebei gebruiken ze
hetzelfde tijdrooster (`TimeGrid`), en daar zit het gebaar nu één keer.

- **De bovenrand verzet het beginuur, de onderrand het einduur.** Bij het
  overgaan verschijnt er een streepje tegen elke rand. Een blok lager dan 32
  pixels (een rit van een kwartier) heeft enkel de onderrand: met twee grepen
  blijft er te weinig over om het blok zelf vast te pakken.
- **Een rit over middernacht rek je aan de rand die op die dag ligt.** Het
  begin van een nachtrit staat op vrijdag, het einde op zaterdag; elk stuk heeft
  zijn eigen greep, en de andere rand blijft liggen. Verplaatsen kan zo'n rit
  nog altijd niet vanuit één dag, want dan verspringt het andere stuk zonder
  dat je het ziet.
- **Tijdens het rekken is de schaduw het blok.** Het origineel verdwijnt in die
  kolom; met allebei zichtbaar stonden het oude en het nieuwe uur over elkaar.
  Bij verplaatsen blijft het origineel wel vaag staan, zodat je ziet waar het
  vandaan komt.
- **Na het loslaten blijft het staan** (`useOptimistic`). Het sprong eerst een
  seconde terug naar de oude plek tot de server antwoordde, en dan zie je je
  eigen sleep mislukken voor hij lukt. Weigert de server, dan staat het weer
  waar het stond, met de foutmelding erbij.
- **Escape breekt een sleep af**, en een sleep die eindigt waar hij begon,
  bewaart niets.
- **Een venster rekken volgt de regels van tekenen.** Raakt de nieuwe rand een
  venster van dezelfde soort, dan smelten ze samen; schuift ze over een andere
  soort, dan maakt die plaats (`editAvailabilityAction`, in één transactie met
  dezelfde code als toevoegen).
- **Een rit sleep je ook naar een andere dag.** Ze bleef in haar eigen kolom, en
  wie haar van maandag naar donderdag wou, moest de uren in het paneel gaan
  intikken. Rekken en tekenen blijven wel in hun kolom: een venster dat je aan
  zijn onderrand rekt, hoort niet ineens op woensdag te beginnen.
- **De schaduw wordt rood terwijl je sleept** wanneer hetzelfde voertuig daar al
  een goedgekeurde rit heeft, met "Botst met ..." erin. Dezelfde regel als de
  rode blokken erna (`clashingWith` naast `conflictPartners`), zodat de schaduw
  nooit iets anders zegt dan de kalender na het loslaten. Neerzetten mag nog
  altijd, zie hierboven over botsen; je weet het enkel vóór in plaats van na.
- **Na een sleep staat "Ongedaan maken" in de melding.** Een misgreep was enkel
  terug te draaien door terug te slepen, tot op het kwartier. Het terugzetten
  verzet enkel de uren en neemt de rest van de rit zoals ze nú is: met de velden
  van vóór de sleep zou een chauffeur die je intussen toewees, stil verdwijnen.
- **Het rooster scrollt mee aan de rand.** Ingezoomd staat maar een stuk van de
  dag in beeld, en je kon een rit niet verder rekken of verslepen dan wat je zag.
  Hoe dichter bij de rand, hoe sneller; horizontaal enkel bij verplaatsen.
- **Enkel met een muis**, zoals al het slepen in dit rooster: op een
  touchscreen is verticaal vegen scrollen.
- **Het rooster verspringt niet meer onder je muis.** "Nog niets ingetekend" was
  een regel in de kop, en die verdween bij je eerste venster: de hele week
  schoof dan 25 pixels omhoog, net wanneer je een tweede wou tekenen. De zin
  ligt nu over het rooster. Om dezelfde reden staat het eerste uur niet meer in
  de urenkolom: het plakte tegen het tweede, en het uur eronder zegt al waar je
  bent, zoals in elke agenda-app.

### Formulieren in een smalle kolom kijken niet naar de schermbreedte

Het bewerkformulier van een rit en het bijrijdersformulier stonden in twee of
drie kolommen "zodra het scherm breed genoeg is" (`sm:grid-cols-...`). Ze leven
allebei in een zijbalk van 340px en in een detailkaartje van 352px, en daar
werden dat stroken van honderdvijftig en van honderd pixels: de knop viel over
het telefoonveld, en van het datumveld bleef een strookje van dertig pixels over
waarin de browser niets meer kon tekenen.

De regel: een `sm:`-breekpunt gaat over de breedte van het **scherm**, en dat is
zelden waar het over gaat. Staat een formulier in een kolom, dan is de breedte
van die kolom de vraag. Ze staan nu onder elkaar; dat is in een smalle kolom
sowieso de betere indeling en het kan niet stukgaan.

`QuarterDateTime` breekt daarbij af in plaats van te pletten: het datumveld
krijgt een minimumbreedte (de browser tekent er `dd/mm/jjjj` in) en de urenlijst
zakt eronder wanneer het niet past. De maten staan op omhulsels en niet op de
velden zelf, want de `className` van de aanroeper draagt vaak al `w-full`, en
welke van twee breedtes dan wint hangt af van de volgorde in de stylesheet. Dat
gebeurde ook echt: de urenlijst werd 256px in plaats van 104px.

### Verwijderen mag bij elke rit, zolang er geen betaling aan hangt

De planning zei eerst: een rit gaat niet weg, ze wordt afgewezen of geannuleerd.
Daarna mocht een rit die het team zelf intekende wél weg, want sinds de planning
een agenda is, hoort een misklik van 03:00 niet als "geannuleerd" in de
historiek te blijven staan. Sinds september 2026 mag elke rit weg: met enkel de
eigen ritten van het team bleven gereden ritten en ritten uit een aanvraag die
iemand anders inplande of goedkeurde op de planning staan, en geen beheerder kon
er iets mee.

- **De enige weigering is een betaling.** Dat is geen beleid maar de databank:
  `UitleenPayment.transportBooking` staat op `onDelete: Restrict`, en een
  betaling wissen om een rit kwijt te raken maakt de boekhouding stuk. Zonder de
  controle vooraf faalt het verwijderen met een Prisma-fout in plaats van met een
  zin die zegt wat er in de weg staat. Enkel externen betalen, dus een interne
  rit is altijd te verwijderen.
- **Bij een rit uit een aanvraag waarschuwt de bevestiging, in plaats van dat de
  knop ontbreekt.** Het oude bezwaar blijft waar: wie een rit zonder woord ziet
  verdwijnen, belt in plaats van een beslissing te lezen, en verwijderen stuurt
  geen bericht. Daarom noemt de dialoog bij een rit die nog moet plaatsvinden de
  aanvrager en de toegewezen chauffeur bij naam, en wijst ze naar afwijzen
  wanneer de aanvrager een reden moet zien (`transportDeleteDescription` in
  `lib/uitleen.ts`). Bij een rit die voorbij, gereden, afgewezen of geannuleerd
  is, valt die waarschuwing weg: daar rekent niemand nog op.
- **`plannedByTeam` blijft bestaan**, gezet door de twee plekken waar het team
  zelf een rit aanmaakt (intekenen in de planning, en "Levering nodig" bij een
  materiaalaanvraag). Het veld beslist niet meer of de knop er staat, enkel of de
  bevestiging voor een aanvrager moet waarschuwen. Een eigen kolom en geen
  afleiding uit de historiek: een waarschuwing die op een stringvergelijking met
  "ingepland door Logistiek" staat, is één hernoemde melding van stuk.
- **De knop staat er niet wanneer het niet mag.** Een knop die altijd weigert,
  leert mensen op knoppen te klikken die niets doen. De actie hercontroleert het
  hoe dan ook.
- **Heen en terug gaan samen weg.** Ze zijn samen ingetekend, en één helft
  verwijderen laat een rit staan die niemand meer gaat rijden. Mag één helft niet
  weg, dan geen enkele. De bevestiging zegt hoeveel ritten er verdwijnen.
- **De historiek verdwijnt mee**, want `UitleenAuditLog` en
  `UitleenTransportHelper` cascaderen. Dat staat in de bevestigingstekst: zeggen
  wat er precies weg is, niet enkel "weet je het zeker".

### "Andere" bij de postkeuze is een werkgroep, geen externe

Logistiek rijdt niet enkel voor de posten in de lijst: soms voor de alumni, een
bevriende kring of de faculteit. Bij het intekenen kon dat nergens, en dan werd
het "Logistiek zelf" met de naam in het doel van de rit.

- **"Andere..." opent een vrij naamveld** en slaat op als `requesterType =
  WERKGROEP` met die naam in `requesterName`. `requesterLabel` toont bij elk
  niet-intern type al de naam, dus de planning, de lijst, het paneel en de
  agendafeed pikken het vanzelf op.
- **Niet `EXTERN`**, ook al voelt "iemand van buiten de kring" zo. `EXTERN` is de
  enige waarde waar `chargesRequester` true op geeft, en dan duiken prijs, tarief
  en betaalstatus op bij die rit, aan beide kanten van het scherm. "Andere" gaat
  over wie er in de planning staat en niet over wie er betaalt; wordt er echt
  gefactureerd, dan is het een externe aanvraag en die loopt langs het gewone
  aanvraagformulier.
- **De naam is verplicht zodra het type niet intern is**, aan beide kanten. Een
  interne rit wordt benoemd door haar post; zonder naam staat er bij elk ander
  type een kale "Werkgroep" in de planning, en dan is "voor wie is dit" precies
  de vraag die je niet meer beantwoord krijgt.
- **Eén keuzelijst en geen tweede veld ernaast.** Het is één vraag ("voor wie
  rijdt deze rit") met één antwoord; twee velden waarvan er altijd precies één
  gevuld hoort te zijn, lopen vroeg of laat allebei ingevuld.

### Voor wie een rit rijdt, blijft te wijzigen na het aanmaken

`groupId`, `requesterType` en `requesterName` lagen vast bij het aanmaken. Een
rit die op de verkeerde post staat, is nu net iets dat je pas later ziet: bij het
doornemen van de week, of wanneer die post haar eigen ritten niet terugvindt. Het
bewerkformulier in de planning heeft er daarom dezelfde keuzelijst bij als het
intekenformulier, en de wijziging komt in de historiek van de rit.

- **Wie de rit ziet, verandert mee.** "Ritten van mijn post" op `/ritten` kijkt
  naar `groupId` én `assignedGroupId`. Die tweede staat er los van en beweegt
  niet mee: de post die een chauffeur aanduidt, hoeft niet de post te zijn
  waarvoor gereden wordt. Het formulier zegt dat.
- **Een rit wordt hier niet extern.** De keuzelijst toont "Externe" enkel bij een
  rit die het al is, zodat die er eerlijk in staat, en de actie weigert de
  overgang ook wanneer de client omzeild wordt. Dezelfde reden als hierboven:
  `EXTERN` is de enige waarde waar `chargesRequester` op afgaat, en een prijs en
  een betaalstatus laten ontstaan met een keuzelijst, maakt van een
  geldbeslissing een tikfout. Wie echt factureert, laat de externe aanvragen.
- **Een externe rit met een betaling verhuist niet.** Bij een post verdwijnen
  prijs en betaalstatus van beide schermen; een betaald bedrag dat daarna nergens
  meer staat, is erger dan een rit op de verkeerde naam. Geldt zowel voor een
  `UitleenPayment` als voor een offline betaling (`paidOfflineAt`).
- **Het tarief blijft staan.** `pricingMode` en `rateCents` zijn momentopnames en
  worden nooit herrekend, ook niet bij deze verhuizing. Het formulier zegt dat op
  het moment dat het erop aankomt (een externe rit die naar een post gaat), in
  plaats van het stil te doen.
- **Slepen in de kalender raakt het niet.** Die actie stuurt de post niet mee, en
  `adminEditTransportAction` wijzigt ze enkel wanneer ze die expliciet krijgt. Een
  rit een half uur verschuiven mag nooit een rit van eigenaar veranderen.

### Een rit heet naar waarvoor ze dient, niet naar haar evenement

Overal waar een rit een naam kreeg (het blok in de planning, de titel van het
paneel, de lijst Ritten, de agendafeed, de mails) stond `eventName || purpose`.
Hangt een rit aan een evenement, dan heette ze dus naar dat evenement, en
heetten de vijf ritten voor een galabal allemaal "Galabal". Bij het plannen is
de vraag net wélke van de vijf de tafels brengt. Sinds september 2026 is de
titel `tripTitle`: de eerste regel van `purpose`.

- **Het evenement staat ernaast, niet erin.** Als eigen rij in het paneel, klein
  onder de titel in de lijst Ritten, als tag in de beheerkalender, als regel in
  de beschrijving van de agendafeed en in de mails. In het blok van de planning
  enkel als je "Evenement" aanvinkt onder Weergave: standaard uit, want een rit
  van een kwartier is 24 pixels hoog en de regels die er stonden, blijven staan.
- **De eerste regel, niet de hele tekst.** `purpose` is vrije tekst tot 1000
  tekens en een titel staat op één regel. Het kaartje en het detail tonen de
  volledige tekst wanneer er meer staat dan die eerste regel.

### Het evenement van een rit zet je op één manier, ook vanuit de planning

Een rit hangt aan een evenement met twee velden: `eventId` (de koppeling) en
`eventName` (de momentopname van de naam, of wat een lid vrij intikte zonder te
koppelen). Tot september 2026 schreven twee acties ze elk op hun manier, en
liepen ze uit elkaar:

- "Loskoppelen" op Ritten zette enkel `eventId` op null. De naam bleef staan, in
  een tweede rij "Evenement", in de titel en in de feed, dus de knop leek niets
  te doen. Koppelen daar zette omgekeerd geen naam.
- In de planning stond de keuzelijst onderaan in "Rit aanpassen", enkel voor
  deze helft van een heen- en terugrit, niet op een gereden rit, en ze verdween
  helemaal zodra er binnen twee weken van de getoonde periode geen evenement
  was.

Nu schrijft enkel `linkToEventAction` die twee velden, via
`transportEventChanges`, en beide schermen tonen dezelfde rij (`EventLink`):

- **Koppeling en naam gaan altijd samen.** Koppelen zet de naam van het
  evenement, loskoppelen wist ze. Ook een naam die de aanvrager zelf intikte:
  die staat in de rij als "door de aanvrager ingevuld, niet gekoppeld", met een
  knop "Wissen" achter een bevestiging. Daarmee ruim je ook de ritten op die
  vóór deze wijziging "losgekoppeld" werden en hun naam hielden; die zijn in de
  database niet te onderscheiden van een vrij ingetikte naam, want de oude actie
  schreef geen historiek.
- **Beide helften samen**, met een historiekregel per helft.
- **Ook op een gereden of geannuleerde rit.** De koppeling groepeert enkel en
  verandert niets aan de afspraak; de uren en de reden blijven wel op slot.
- **Dezelfde keuzes op beide schermen**: `selectableEvents()`, de evenementen
  van de voorbije maand en later. Het venster van ±14 dagen blijft enkel voor
  een nieuwe rit en voor de strook boven het rooster.
- **Slepen raakt het niet meer.** `adminEditTransportAction` kent het evenement
  niet meer; een sleep stuurde de koppeling vroeger ongemerkt mee.

### Een eigen nota bij een rit, en wie ze mag lezen

Een rit droeg al twee nota's: `memberNote` (wat de aanvrager bij het aanvragen
schreef) en `adminNote` (de boodschap van Logistiek, die meegaat in de mail naar
de aanvrager). Allebei horen ze bij de rit zelf en staan ze er één keer op.
Logistiek vroeg om er een derde soort naast: notities van de mensen eromheen, elk
met een auteur, en met de keuze wie ze leest. `UitleenTransportNote`.

- **`PRIVE` betekent letterlijk privé, ook voor Logistiek.** Geen uitzondering
  voor `logistiek.manage`, geen uitzondering voor de superadmin. Een nota
  waarvan je dénkt dat het team ze niet leest, is erger dan geen nota: dan
  schrijf je er iets in dat je nergens anders zou schrijven. Het staat ook in het
  formulier, onder die keuze, in zoveel woorden.
- **De belofte staat in de query, niet in het scherm.** `tripNotesFor` haalt
  andermans privénota niet uit de databank; `canReadTripNote` is dezelfde regel
  als pure functie, om de knoppen mee te tekenen. Een filter die enkel bij het
  renderen gebeurt, is er een die de volgende `include` stilzwijgend omzeilt.
- **De drie waarden zijn kringen rond de rit, geen rollen.** Jezelf, iedereen die
  de rit al ziet (aanvrager, chauffeur en de post erachter), en die kring plus
  het team. Iemand van Logistiek die zelf bij die post hoort, leest een
  `POST`-nota dus gewoon mee; dan ís het zijn post.
- **De chauffeur hoort erbij.** `onTripForNotes` is ruimer dan
  `ownsTransportBooking`: die laatste gaat over wie de gegevens van de rit mag
  wijzigen, deze over wie erbij hoort. De toegewezen chauffeur zit niet
  noodzakelijk bij de aanvragende post en is toch degene die rijdt, en "de poort
  achteraan zit op slot" is precies voor hem bedoeld.
- **De standaard is de meest gedeelde van de drie.** Een nota bij een rit is
  meestal iets dat de anderen moeten weten, en een standaard die niets deelt,
  levert nota's op die niemand leest. De drie keuzes staan daarom alle drie in
  beeld, elk met een regel wat ze betekent, in plaats van in een keuzelijst: wie
  iets persoonlijks typt, ziet op dat moment dat er "Mijn post en Logistiek"
  aanstaat.
- **Enkel de auteur wijzigt of wist zijn nota**, ook een beheerder niet. Het heet
  een eigen nota; een privénota die iemand anders kan bewerken is er geen. De
  acties doen dat met de auteur in de `where` van de `updateMany`/`deleteMany`,
  zodat er geen moment bestaat waarop andermans nota geladen is.
- **Schrijven mag op elke rit, ook een gereden.** Anders dan bij de bijrijders,
  waar een gereden rit geschiedenis is die niet meer mag veranderen: een nota
  verandert niets aan de rit, en "de kar stond bijna leeg" is net iets dat je
  achteraf opschrijft.
- **Bestaande ritten krijgen nul rijen, en `memberNote`/`adminNote` blijven waar
  ze staan.** Uitdrukkelijk zo beslist en niet de weg van de minste weerstand.
  `adminNote` hangt aan de mail naar de aanvrager (die logica leest de kolom),
  en een tekst die op twee plaatsen tegelijk staat, loopt bij de eerste
  wijziging uiteen.

### Een rit mag aansluiten op het einde van de vorige

Het einde van een rit is **open**: eindigt een rit om 12:00, dan is de kar om
12:00 weer vrij, en een rit van 12:00 tot 14:00 botst daar niet mee. De controle
bij goedkeuren, aanmaken, aanpassen en bij een voertuigwissel rekende met een
gesloten einde en weigerde dus precies de rit die je erachter wil plakken, met
"voertuig bezet" op een moment dat het net vrijkwam. Het rode conflictmerkje in
de kalender rekende al wél met een open einde; dat verschil was het bewijs dat de
validatie de vreemde eend was.

**Bij materiaal ligt het omgekeerd.** Dat loopt per dag: wat tot en met woensdag
uit is, is woensdag niet beschikbaar, dus daar is het einde gesloten. Die kant
rekent met date-only velden en heeft haar eigen query. De functie voor momenten
heet daarom `momentsOverlap` en niet `rangesOverlap`: bij de oude naam is het een
kwestie van tijd voor iemand ze aan de verkeerde kant hergebruikt.

### Karchauffeurs: één vlag, geen aparte soort

Een voertuig kan aangeduid staan als "vraagt een chauffeur die de kar mag
rijden" (`UitleenVehicle.needsVanDriver`), en een chauffeur als "rijdt met de
kar" (`UitleenDriver.canDriveVan`). Bij een rit met zo'n voertuig staan de
karchauffeurs bovenaan in de keuzelijst en de rest onder "Niet met de kar".

**"De kar" is bij VTK de bestelwagen (Angela), geen aanhangwagen; die heeft de
kring niet.** De velden heetten tot augustus 2026 `needsTrailerDriver` en
`canDriveTrailer`, het icoon bij een chauffeur was een auto met aanhangwagen, en
het voertuig "kar" had `nameEn: "Trailer"`. Dat was een leesfout van "met de kar
rijden" die tot in de Engelse UI doorliep. Hernoemd via een `RENAME COLUMN`, dus
de vlaggen die al gezet waren, staan er nog.

- **Eén vlag en geen enum AUTO/KAR:** elke karchauffeur rijdt ook gewoon met de
  auto, dus die twee sluiten elkaar niet uit.
- **De rest blijft kiesbaar,** uitgegrijsd noch geblokkeerd: het team beslist wie
  rijdt, de app zorgt er enkel voor dat je het niet per ongeluk doet.
- **Een vlag per voertuig en geen check op `code == "kar"`:** het team voert zelf
  voertuigen in, en een tweede bestelwagen zou anders stil buiten de regel
  vallen.
- **De knop is tekst en geen icoon,** anders dan de rij-acties ernaast: dit is
  een instelling met twee toestanden, niet een actie. Een icoon toont de
  uit-stand enkel als "hetzelfde, maar vager", en dat las niemand als een
  toestand. Nu staat er "Rijdt met de kar" (geel) of "Niet met de kar" (omrand).
- Leden van de post Logistiek hebben pas een `UitleenDriver`-rij zodra iemand die
  vlag bij hen zet. Gevolg om te kennen: verlaten ze later de post, dan blijven ze
  via die rij in de chauffeurslijst staan (onder "zelf toegevoegd", waar je ze kan
  weghalen).

### Flesserke: ladingen met een eigen vervaldatum

Een flesserke-item (`UitleenFlesserkeItem`) is het product; wat er ligt, staat in
**ladingen** (`UitleenFlesserkeBatch`), elk met een eigen aantal en vervaldatum.
Twee bakken cola die je op verschillende momenten kocht, vervallen op
verschillende dagen; met één datum per item sloeg de rode markering "vervalt
binnen 3 weken" op de hele stapel, ook op de bakken die nog maanden goed waren.

Wat daarbij vastligt:

- **De ladingen zijn de waarheid.** `item.quantity` en `item.expiryDate` zijn een
  bijgehouden samenvatting (de som en de eerstvolgende datum); de acties zetten
  ze bij elke wijziging opnieuw via `syncFlesserkeItemTotals`. Zo blijft de
  beschikbaarheidsberekening (`quantity` min gereserveerd), de zoekfilter en de
  sortering op één rij lezen, zonder join.
- **Verbruik gaat van de oudste lading eerst.** Dat is wat er in de kelder
  gebeurt: je neemt de bak die het eerst vervalt.
- **Een lege lading telt niet mee voor de vervaldatum.** Een leeggedronken bak van
  vorige maand mag het item niet rood houden.
- **Terugdraaien zet alles op de oudste lading.** Welke lading precies verbruikt
  werd, houden we niet bij; dat zou een koppeltabel per lijn vragen voor een
  correctie die zelden gebeurt. Het totaal klopt hoe dan ook, en bij één lading
  (het gewone geval) is het exact het spiegelbeeld.
- **De snelle voorraadbijstelling werkt enkel bij één lading.** Liggen er
  meerdere, dan is niet te weten van welke er twee bij of af moeten, en zou de app
  die keuze verzinnen; je past ze dan per lading aan in de bewerkrij.

### Collect&Go: de mail leest de bestelling, het team beslist waar ze landt

Boodschappen voor de kring worden bij Colruyt Collect&Go besteld. De
bevestigingsmail bevat alles wat de voorraad nodig heeft (product, aantal, prijs,
reservatienummer), en dat werd tot nu met de hand overgetypt in het
flesserke-scherm: bij zeventig lijnen een half uur werk, met dubbele items als
resultaat. De app leest die mails nu zelf en zet ze per **reservatienummer** klaar.

Wat daarbij vastligt:

- **Een bestelling wordt nooit blind geïmporteerd.** De app stelt per lijn een
  bestemming voor; het team bevestigt. Colruyt-namen ("BONI Choco Bubbles 750g")
  en onze catalogusnamen ("Choco Bubbles", merk BONI, 750 g) lopen genoeg uiteen
  dat automatisch inboeken vroeg of laat vijf bakken op het verkeerde item zet, en
  een verkeerde voorraad merk je pas wanneer je voor een cantus te weinig hebt.
  Wat het team kiest, wordt onthouden (`CollectEnGoProductMatch`), dus de tweede
  bestelling is grotendeels al ingevuld.
- **De vervaldatum wordt per lijn gevraagd.** Ze staat niet in de mail, en kebab
  en ijsbergsla vervallen niet op dezelfde dag. Eén datum voor de hele bestelling
  zou de rode "vervalt binnenkort"-markering weer waardeloos maken, precies het
  probleem dat de ladingen moesten oplossen. Leeg blijft toegelaten (kuisgerief).
  Er is één veld bovenaan om dezelfde datum snel op alle lijnen te zetten.
- **Prijzen blijven bij de bestelling, niet op de lading.** Een lading heeft geen
  prijs en krijgt er ook geen: wat een bak gekost heeft, is een vraag over een
  aankoop, niet over de plank. De mail bewaart subtotaal, kortingen, leeggoed en
  de prijs per lijn, dus de kost per acti is later te maken zonder migratie.
- **Een gekoppelde bestelling is te zien op het evenement zelf.** De koppeling
  (`CollectEnGoOrder.eventId`) zorgt ervoor dat de producten op de Materiaallijst
  van dat evenement belanden, en die lijst is het punt van de koppeling. Ze stond
  echter enkel daar: op `/beheer/evenementen` was niets te merken, dus je moest
  afdrukken om te weten of de koppeling gelukt was. De evenementkaart toont nu een
  vierde blok met reservatienummer, status, aantal producten en het afhaalmoment.
  Enkel wanneer er een bestelling aan hangt, anders dan materiaal, flesserke en
  transport: die drie zijn wat je voor een evenement aanvraagt en horen ook leeg
  vermeld te staan, terwijl boodschappen bij de meeste evenementen niet horen.
- **De notitie van de besteller gaat mee.** In Collect&Go typt de besteller er
  "Acti - livecantus" of "Ploeg - Cocktailworkshop - Theokot" bij. Dat is het enige
  spoor van waarvoor iets gekocht is; het staat in het importscherm en in de
  notitie van de lading.
- **Een lijn per gewicht ("1,0 Kg") vraagt een aantal.** Losse groenten worden per
  kilo verkocht en hebben geen stuksaantal. De app zet er een 1 en markeert de
  lijn; ze zelf een aantal laten verzinnen zou een fout zijn die niemand nog ziet.
- **Een tweede mail met hetzelfde reservatienummer vervangt de eerste, zolang die
  niet geïmporteerd is.** Wijzigt de bestelling, dan stuurt Collect&Go een nieuwe
  mail met datzelfde nummer; de oude lijst klopt dan niet meer. Is er al
  geïmporteerd, dan blijft die historiek staan en komt de nieuwe mail ernaast, met
  een waarschuwing in het scherm. Dedupe gebeurt op `Message-ID`, niet op het
  reservatienummer.
- **Lezen gebeurt met IMAP, en enkel voor mails van Collect&Go.** Er is nergens
  anders inkomende mail in deze apps; `@vtk/mail` stuurt enkel. Zonder config is de
  functie uit (zoals bij SMTP) en blijft het plakveld over. Mails van andere
  afzenders in dezelfde mailbox worden niet gelezen en niet als gelezen gemarkeerd:
  het is een mailbox van mensen, geen wachtrij van ons.

### Flesserke is voor de hele interne werking, niet enkel het praesidium

De toegangsregel was altijd "heeft een groep" (`session.groups.length > 0`), dus
werkgroepen en jaarwerkingen konden flesserke gewoon aanvragen. De teksten zeiden
"enkel voor het praesidium", en werkgroepen concludeerden daaruit dat het niets
voor hen was. Dat is rechtgezet in de app en in `docs/uitleendienst.md`.

Ziet een werkgrooplid de tab toch niet, dan hangt zijn account dit werkingsjaar
aan geen enkele groep. Dat is ledenbeheer op vtk.be (`/admin/werkgroepen`) en geen
zaak van de uitleendienst; de gate opzetten zou het verbergen in plaats van het
oplossen.

### Flesserke reserveert bij het aanvragen, materiaal pas bij het goedkeuren

Beslist door Maxime op 19 december 2026 (meeting Logistiek, M3). Een
flesserke-aanvraag houdt haar flessen vast vanaf het indienen
(`FLESSERKE_RESERVING_STATUSES`: aangevraagd, goedgekeurd, afgehaald), niet pas
vanaf het goedkeuren. Afgewezen en geannuleerd geven meteen vrij.

- **Waarom anders dan materiaal.** Materiaal heeft een datumvenster: twee
  aanvragen voor dezelfde tafels botsen enkel wanneer hun periodes overlappen, en
  het team lost dat op door te verzetten. Flesserke is verbruiksgoed zonder
  venster: wat vandaag gevraagd wordt, is volgende week niet terug. Twee posten
  die de laatste zeven flessen vragen, botsen dus altijd, en de tweede hoorde dat
  pas dagen later, bij de beslissing, als `NO_STOCK` voor het team. Nu hoort het
  lid het bij het indienen, met het product en hoeveel er nog vrij is.
- **De voorraad zakt nog altijd pas bij het terugbrengen.** Reserveren is geen
  verbruik: verbruikt is wat mee ging min wat ongeopend terugkwam, en dat is pas
  dan gekend. Gereserveerd en voorraad blijven dus twee getallen, en de leden zien
  ze allebei (totaal, gereserveerd, beschikbaar; M7).
- **De controle zit in dezelfde Serializable-transactie als de write**
  (`checkFlesserkeStock` in `runSerializable`), zodat twee leden die tegelijk
  de laatste flessen vragen niet allebei slagen. Bij een bewerking telt de eigen
  aanvraag niet mee.
- **De controle bij het goedkeuren blijft.** Het team kan hoeveelheden verhogen,
  en een aanvraag van vóór deze regel kan nog boven de vrije voorraad staan.
- **Gevolg: een vergeten aanvraag houdt voorraad vast.** Het beheer toont daarom
  bij elk product welke aanvragen het gereserveerde aantal vormen, zodat het team
  een vergeten aanvraag vindt en afwijst.

### Evenement: een koepel die je zelf opzet, niet een die vanzelf ontstaat

Materiaal, flesserke en vervoer van hetzelfde evenement kunnen onder één
`UitleenEvent` hangen. Het beantwoordt één vraag die nergens anders te stellen
was: "is voor dit evenement alles aangevraagd?".

- **Een evenement ontstaat niet vanzelf.** Het plan stelde voor "nieuw evenement"
  de default te maken in het aanvraagformulier. Dat is bewust niet gebeurd: dan
  krijgt elke uitlening van twee tafels een evenement, wordt het evenementscherm
  een tweede aanvraaglijst, en gaat de waarschuwing "nog geen vervoer
  aangevraagd" af op alles. Er ontstaat er een wanneer iemand er een maakt: het
  lid in het formulier ("maak hier een nieuw evenement van"), het team op
  /beheer/evenementen, of het groeperingsscript voor de historiek.
- **Het lid kan er zelf een maken**, en dat is nodig: de eerste aanvraag van een
  evenement heeft nog niets om aan te hangen. Wachten tot het team er een aanmaakt
  zou betekenen dat niemand het ooit gebruikt.
- **De koepel is geen eigenaar.** De aanvragen houden hun eigen `eventName`,
  datums en status; verwijder je het evenement, dan blijven ze bestaan
  (`onDelete: SetNull`). Ze zijn het werk, de koepel is een groepering.
- **Geen filter op post.** Elk evenement staat in de keuzelijst van elk lid: twee
  posten die samen een evenement doen, moeten er allebei aan kunnen hangen, en dat
  is precies waarvoor de koepel dient.
- **De ladingsinschatting zegt wat ze niet weet.** `volumeLiters` is optioneel per
  item, dus het scherm toont het gekende volume én hoeveel stuks er geen volume
  hebben. Een half volume als "het totaal" tonen zou de transportverantwoordelijke
  een te kleine kar laten kiezen.
- **De historiek groepeert enkel wat samenhoort.** Het script
  (`npm run group:events -w @vtk/logistiek`) clustert op genormaliseerde naam +
  post + week, en laat clusters van één aanvraag met rust. Het draait standaard
  als dry-run: een verkeerde groepering hangt aanvragen van twee posten onder één
  naam, en dat is vervelender dan geen groepering.
- **De losse overzichten blijven.** `/beheer/aanvragen` en `/beheer/vervoer` zijn
  waar je beslist; het evenementscherm komt erbij en vervangt niets.
- **Eén uitzondering: een aangevinkt kalenderevenement** (E1, ronde 3). Op
  `/admin/kalender` staat een vinkje "Logistiek nodig", standaard aan bij een
  nieuw evenement. Dat botst niet met de regel hierboven: die gaat over
  aanvragen, en een kalenderevenement is geen aanvraag maar een gecureerde
  activiteit van de kring. Het vinkje houdt de beslissing bovendien bij een mens;
  wie het uitlaat, krijgt aan de logistiekkant niets.
  - **Naam, locatie en uren volgen mee** bij elke wijziging op vtk.be, precies
    zoals het gekoppelde ticketevent dat al deed. Zonder die duw blijft hier de
    oude datum staan tot iemand er toevallig ook eens opslaat, en dat verschil
    merkt niemand tot het materiaal op de verkeerde dag klaarstaat.
  - **Het vinkje weghalen koppelt niets los.** Er kunnen al aanvragen aan hangen,
    en die losmaken zou werk weggooien dat op dat scherm niet zichtbaar is; het
    formulier zegt dat erbij.
  - **Mislukt de koppeling, dan mislukt het opslaan niet.** Het kalenderevenement
    is het echte werk; de koppeling is een gemak.

### Sjablonen maakt Logistiek, niet de posten

Een vaste set materiaal (een cantus, een BBQ) staat als sjabloon in het
aanvraagformulier en vult daar de aantallen in.

- **Enkel Logistiek maakt ze aan.** Lieten we elke post zijn eigen sjablonen
  maken, dan staan er na één werkingsjaar dertig varianten van "cantus" in de
  keuzelijst en weet niemand nog welke de juiste is. *Achterhaald sinds
  feedbackronde 2: iedereen mag er een maken, maar de knop staat onderaan de
  keuzelijst zelf. Zie § Feedbackronde 2 (augustus 2026): vier keuzes vooraf.*
- **Twee wegen om er een te maken, met opzet.** Vanaf een bestaande aanvraag
  ("Bewaar als sjabloon") is de gewone: een cantus bestaat al voor iemand er een
  sjabloon van wil, en de lijst opnieuw intikken is precies het werk dat een
  sjabloon moet uitsparen. Met de hand (/beheer/sjablonen) is voor het opzetten
  van nul: dan bestaat die aanvraag nog niet, en drie nepaanvragen indienen en
  weer opruimen om aan drie sjablonen te geraken is geen manier van werken.
- **De handmatige kiezer is dezelfde catalogusbrowser als het
  aanvraagformulier**, min de datums, het evenement en de contactvelden. Wie een
  sjabloon opstelt zoekt op precies dezelfde manier als wie een aanvraag indient;
  een tweede, kalere itemkiezer leren kennen is werk zonder opbrengst.
- **Een handgemaakt sjabloon krijgt geen post.** Dat label kwam van de aanvraag
  waaruit het gemaakt werd; verzinnen welke post erbij hoort maakt het een gok.
- **Een sjabloon telt op bij wat er al staat**, en vervangt niet. Wie eerst iets
  koos en dan een sjabloon neemt, is zijn keuze anders kwijt zonder waarschuwing.
- **De post op een sjabloon is een label, geen filter.** Een sjabloon van Cultuur
  kan even goed voor een andere post passen; verbergen zou het onvindbaar maken
  voor wie het net nodig heeft.
- **Een item dat uit de catalogus verdwijnt, valt uit het sjabloon** maar de lijn
  blijft staan: komt het item terug, dan is het sjabloon weer compleet. Het
  beheerscherm zegt hoeveel lijnen overgeslagen worden.

### Meerdere voertuigen: één aanvraag, N boekingen

Een verhuis met de kar én de auto is één vraag. Ze komt binnen als één aanvraag
en wordt N boekingen met hetzelfde `tripGroupId`, dezelfde groepering als heen en
terug (V12). Bij twee voertuigen én een terugrit zijn dat er vier.

- **Waarom niet één boeking met een lijst voertuigen:** elke query over "wanneer
  is dit voertuig bezet" (de conflictcheck, de kalender, het weekoverzicht, het
  publieke bezettingsraster) leest één rij per voertuig per tijdvenster. Een lijst
  zou al die queries moeten aanpassen.
- **Ze worden standaard samen beslist.** Eén voertuig goedkeuren en het andere
  laten hangen, levert een verhuis op die half kan doorgaan. Goedkeuren, afwijzen
  en annuleren werken dus op de hele groep. *Sinds feedbackronde 2 kan het team
  wel expliciet "enkel deze rit beslissen" aanvinken: soms kan de heenrit al
  vast en moet de terugrit nog verschuiven, en dan is de heenrit vastleggen
  beter dan allebei laten hangen. Het vinkje staat standaard uit en zegt erbij
  dat de aanvrager anders zonder terugrit valt.*
- **Tarief per voertuig gesnapshot.** De kar is gratis en de auto per kilometer;
  de prijsindicatie telt de vaste tarieven op en zegt van de per-km-voertuigen dat
  ze pas na de rit gekend zijn.

### Concept: lokaal in de browser, niet in de database

Een half ingevulde aanvraag overleeft nu een gesloten tabblad. Ze staat in
`localStorage` van de browser, niet als `DRAFT` op `UitleenReservation`.

- **Een concept in de database raakt alles.** Elke query die vandaag "alle
  reservaties" zegt zou `DRAFT` moeten uitsluiten: de voorraad, de kalender, de
  beheerlijsten, mijn reservaties, de conflictberekening. Eén vergeten query en
  een half ingevuld formulier reserveert materiaal.
- **Dit dekt het geval waar het om gaat**: de tab viel dicht, de laptop ging toe,
  de aanvrager ging eerst nog eens kijken wat er in de loods lag. Wie op een ander
  toestel wil verder werken, is de uitzondering; komt die vraag terug, dan pas is
  een echte `DRAFT`-status de moeite.
- **Terugzetten gebeurt op een klik, nooit vanzelf.** Een formulier dat zichzelf
  invult met iets van vorige week is verwarrender dan een leeg formulier. Er staat
  een balk met "verder werken" of "weggooien", en het tijdstip erbij.
- **Per lid gesleuteld** (`draftKey`), want de pc in het logikot is gedeeld. Een
  leeg formulier wordt niet bewaard, en na twee weken vervalt het concept: dan is
  het geen aanvraag in opbouw meer maar iets dat blijven hangen is.

### Dagdeel is een afspraak, geen boekingseenheid

Een aanvraag kan nu "dinsdagnamiddag" zeggen (`pickupPart`/`returnPart`,
optioneel). Dat stond tot nu toe in een mail naast het systeem.

- **De voorraadberekening blijft op hele dagen.** Halve dagen zouden élke
  overlapquery moeten herschrijven (de beschikbaarheid, de conflictcheck, de
  kalender), en niemand wint daarbij: twee posten die dezelfde dag dezelfde tafel
  willen, lossen dat op met een woord, niet met een halve boeking.
- **Geen uurveld.** Het uur spreekt het team af; een uurveld zou doen alsof de app
  openingsuren kent die ze niet kent.
- **Het dagdeel staat waar de datum staat**: in de kalender als tag (op een dag
  met acht afhalingen sorteer je daarop met je ogen), op het printblad, in de
  aanvraaglijst en in de wijzigingsmail. Enkel het dagdeel wijzigen telt als een
  wijziging: daar plant iemand zijn shift op.

### Conflicten: aanvragen mag, goedkeuren niet

Wie materiaal wil dat al volledig geboekt is, kon zijn vraag niet kwijt: de
knoppen stonden op nul en daarmee hield het op. Logistiek wist dan niet dat er
een tweede gegadigde was, en die tweede wist niet dat schuiven een optie was.

- **Indienen mag, met een expliciete bevestiging.** Het lid ziet per item wat er
  niet past en vinkt aan dat hij het tóch indient. Zonder die stap belandt het
  conflict bij Logistiek zonder dat de aanvrager het doorhad; met die stap is het
  een bewuste vraag om te bemiddelen.
- **Goedkeuren blijft hard geblokkeerd.** De voorraadcheck bij goedkeuring is
  ongewijzigd. Zo kan de voorraad nooit in de min gaan; het conflict leeft enkel
  in de wachtrij.
- **Het conflict wordt altijd opnieuw berekend, nooit opgeslagen.** Annuleert de
  eerste partij, dan is het conflict weg zonder dat iemand iets moet aanraken.
  Een opgeslagen vlag zou blijven staan tot ze toevallig herberekend werd.
- **Schuiven in plaats van afwijzen.** Vanaf de detailpagina kan het team de
  datums van beide aanvragen aanpassen, met een "past dit?"-knop die doorrekent
  zonder op te slaan. Twee aanvragen passen vaak samen na een dag schuiven, en
  dan is de tweede afwijzen te grof.
- **Schuiven mailt de aanvrager** (via A9). Er is dus geen aparte "voorstel
  mailen"-knop: een voorstel dat de app niet kan opvolgen, zou een onderhandeling
  starten die nergens bijgehouden wordt. Het team schuift, beide aanvragers
  krijgen bericht over hun eigen aanvraag, en wie niet akkoord is, antwoordt op
  de mail.
- **Een goedgekeurde aanvraag mag niet in een conflict geschoven worden.** Dan
  verplaats je het probleem naar een derde aanvraag. Een aanvraag die nog beslist
  moet worden, mag wel in een conflict blijven staan.

### Een voertuig mag tijdelijk dubbel staan

De regel hierboven ("goedkeuren blijft hard geblokkeerd") geldt voor materiaal,
niet voor een voertuig. Bij transport werkt Logistiek omgekeerd: eerst intekenen
wat mensen vragen, dan schuiven tot het past. Zolang een botsing hard geweigerd
werd, moest het probleem al opgelost zijn voor je het mocht invoeren, en dat is
precies de verkeerde volgorde.

- **Botsen mag, maar enkel bewust.** Goedkeuren, inplannen en de uren aanpassen
  weigeren nog altijd, mét de naam van de rit waarmee het botst. Pas dan
  verschijnt de tweede knop ("Toch inplannen", "Toch goedkeuren", "Toch
  verschuiven"). Dat vinkje staat er niet standaard: een knop die er altijd
  staat, wordt de knop waarop je klikt.
- **Slepen en een voertuig kiezen forceren wel meteen.** Slepen ís het schuiven
  waarvoor dit bestaat; een bevestigingsvraag per sleep zou het gebaar breken dat
  het probleem oplost. Een voertuig kies je bij naam uit een lijst, en dat is al
  de bewuste keuze waar de tweede knop elders om vraagt; een "Toch wisselen"
  daarna is in november 2026 gebouwd en als overbodig teruggedraaid. In beide
  gevallen blijft de melding staan tot je ze wegklikt, met "Ongedaan maken" voor
  een misgreep.
- **Waarom hier wel en bij materiaal niet.** Twee ritten op dezelfde kar zijn een
  agendaprobleem: er ís een oplossing, en die is een halfuur schuiven. Twee
  aanvragen voor dertig stoelen waarvan er twintig bestaan, zijn dat niet; daar
  zou doorduwen de voorraad in de min zetten en dus liegen over wat er is.
- **Stil botsen mag niet.** Beide blokken worden rood, de geforceerde botsing
  komt in de historiek ("bewust ingepland over ..."), het paneel noemt de andere
  rit met een klik erheen, en boven de kalender staat een teller die je van
  botsing naar botsing brengt. Toestaan is enkel verantwoord zolang je het niet
  kan vergeten; zonder die teller is een rood blok in een week waar je niet naar
  kijkt, onzichtbaar.
- **De eigen heen- en terugrit blijven hard uit elkaar.** Dat één aanvraag
  hetzelfde voertuig twee keer tegelijk claimt, is geen planningskeuze maar een
  fout in de aanvraag.
- **Het conflict wordt altijd opnieuw berekend, nooit opgeslagen**
  (`lib/transport-conflicts.ts`), zoals bij materiaal. Verschuif je er een, dan is
  het rood weg zonder dat iemand iets moet aanvinken.

### Staat per exemplaar: kapot telt niet meer mee

`UitleenItem.condition` geldt voor de hele rij: van vier frigo's kon er geen
enkele als kapot gemarkeerd worden zonder ze alle vier te markeren. Wie dat
onderscheid nodig heeft, splitst het item in exemplaren (`UitleenItemUnit`).

- **Optioneel, per item.** Zonder exemplaren blijft `quantity` het getal dat het
  team invulde en verandert er niets. De inventaris hoeft dus niet in één keer
  opgesplitst te worden; 405 items in exemplaren splitsen is werk dat niemand
  doet, en dan blijft de hele functie ongebruikt.
- **`quantity` wordt de bijgehouden telling** van de bruikbare exemplaren, net
  zoals bij de flesserke-ladingen. Zo blijft elke beschikbaarheidsberekening één
  kolom lezen in plaats van te moeten weten of dit item exemplaren heeft. De
  keerzijde: `quantity` betekent dan "bruikbaar", niet "hoeveel er staan"; de
  editor zegt daarom "3 bruikbaar van 4".
- **Dit is een gedragswijziging.** Tot nu toe was `condition` puur informatief:
  een kapotte rij bleef gewoon uitleenbaar. Bij een item met exemplaren telt
  KAPOT niet meer mee voor de beschikbaarheid.
- **Alleen KAPOT is hard.** TESTEN en ONVOLLEDIG tellen wel mee: een onvolledige
  set is nog altijd uitleenbaar, en wie ze niet wil uitlenen zet het vinkje
  "telt mee" van dat exemplaar uit. Dat vinkje (`active`) is voor een exemplaar
  dat bestaat maar er niet is: kwijt, in herstelling, of voor lang uitgeleend.
  Het heette "in roulatie", tot bleek dat niemand wist wat dat betekende.
- **Reserveren blijft op itemniveau.** Een lid vraagt "twee boxen", geen "box 3".
  Welk exemplaar iemand meekrijgt, blijkt bij het klaarzetten (A7); dat in het
  aanvraagformulier leggen zou elke aanvraag een inventarisoefening maken.
- **Staan ze allemaal weer op dezelfde staat, dan verdwijnen de exemplaren.** De
  opsplitsing bestaat om een verschil bij te houden; is dat verschil weg (de
  kapotte box is hersteld), dan zou de inventaris anders volblijven staan met
  opsplitsingen van vroeger, elk met hun eigen namenlijst. Het opslaan voegt ze
  weer samen tot één rij en zegt dat in de toast; de editor waarschuwt vooraf,
  want de namen van de exemplaren gaan daarbij verloren.
- **Behalve wanneer alles kapot staat.** Bij een item met exemplaren telt KAPOT
  niet mee voor de voorraad, bij een item zonder exemplaren wel. Vier kapotte
  frigo's samenvoegen zou de voorraad dus stil van 0 naar 4 tillen.
- **Eén opslaan-knop voor het hele item, exemplaren inbegrepen.** Elk exemplaar
  had een eigen "Bewaren", wat twee dingen brak: wie meerdere rijen aanpaste en
  één keer opsloeg, verloor de rest, en React 19 reset na een form action elk
  uncontrolled veld van dat formulier, dus de niet-bewaarde rijen sprongen terug
  naar de waarde waarmee de pagina geladen was. De exemplaren zijn nu een veld
  van het itemformulier (JSON in een hidden input) in plaats van formuliertjes
  in een formulier.

### Mijn reservaties: drie soorten, en materiaal is van de post

"Mijn reservaties" had twee kopjes: Materiaal en Vervoer. Een flesserke-aanvraag
bevat geen enkel materiaalitem maar stond wel onder Materiaal, met een lege
itemopsomming.

- **Drie secties: materiaal, flesserke, vervoer.** Een aanvraag met allebei hoort
  bij materiaal (daar zit het werk) en zegt in haar samenvatting dat er ook drank
  bij zit; ze twee keer tonen zou lijken op twee aanvragen.
- **Alle drie tonen de aanvragen van je hele post**, met eronder in het klein wie
  ze deed. Een post bestelt als post: wie op maandag materiaal aanvroeg en op
  woensdag ziek is, laat de rest anders in het ongewisse, en dan wordt hetzelfde
  twee keer aangevraagd. Dat geldt even hard voor een bak cola en voor de kar.
- **Zien is niet wijzigen.** Een aanvraag van een collega opent leesalleen: geen
  aanpassen, geen annuleren, geen betaalknop. Anders haalt iemand materiaal weg
  onder de aanvrager zonder dat die het merkt.
- **Enkel posten delen, geen werkgroepen.** Een werkgroepaanvraag bewaart geen
  `groupId` (zie `deriveMemberRequester`), enkel een vrije naam; er is dus niets
  om op te groeperen zonder daar eerst een echte koppeling van te maken.
- **Een rit hangt sinds dit ook aan zijn post.** `createVanBookingAction` zette
  `requesterType`/`groupId` niet, in tegenstelling tot de materiaal- en
  flesserke-aanvragen: elke rit van een lid stond in het beheer als "Interne
  post" zonder naam. Het vervoerformulier vraagt nu "Namens" wanneer het lid meer
  dan één post heeft, net als de andere twee. Ritten van voor deze wijziging
  hebben geen post en worden dus niet gedeeld.

### Een gekozen evenement vult de naam in

Het aanvraagformulier vroeg de naam van het evenement in een tekstveld, en
verderop kon je de aanvraag aan een bestaand evenement hangen. Wie dat deed,
had de naam twee keer ingevuld, en de twee liepen uit elkaar zodra er één
aangepast werd.

- **Koppel je aan een evenement, dan is de naam een gegeven.** Het veld toont ze
  met een onderbroken rand en je typt niets meer. Loskoppelen maakt er weer een
  gewoon veld van, met die naam als vertrekpunt.
- **Enkel de naam.** Locatie, startuur, opkomst, contact en de extra info blijven
  gewone velden: die verschillen per aanvraag, ook binnen hetzelfde evenement.
- Geldt in de drie formulieren (materiaal, flesserke, vervoer), want de
  dubbelinvoer zat in alle drie.

### "Levering nodig" wordt een echte rit

Het vinkje op de materiaalaanvraag zette enkel `delivery` en `deliveryNote` op de
aanvraag. Het maakte geen boeking aan, stond niet in de aanvragenlijst en niet in
de mail, en `/beheer/vervoer` toont enkel `UitleenTransportBooking`: een gevraagde
levering kwam daar dus nooit terecht. Wie die ene regel op de detailpagina niet
opmerkte, wist van niets.

- **Logistiek schuift ze door, het lid niet.** Een lid dat materiaal aanvraagt
  weet niet welk voertuig vrij is, en het laadadres is de loods. Het vinkje blijft
  dus een vraag; de knop "Rit aanmaken" op de aanvraag maakt er de rit van, met
  het evenement, de dagen, de bestemming en het telefoonnummer al ingevuld.
- **De rit komt op naam van de aanvrager**, niet van wie ze aanmaakt. Zo staat ze
  bij "Mijn aanvragen" van het lid en gaan de mails erover naar hem, net als bij
  een rit die hij zelf aanvroeg.
- **Ze wordt AANGEVRAAGD en niet meteen goedgekeurd.** De goedkeuring doet de
  botsingscontrole per voertuig, kiest de betaalwijze en wijst de chauffeur toe;
  die overslaan zou een tweede, zwakkere beslisweg maken. Eén klik extra, in ruil
  voor dezelfde controle als elke andere rit.
- **Heen én terug staat voorgevuld aan.** Wat geleverd wordt, moet ook weer
  opgehaald worden; de terugrit vertrekt van de terugbrengdag van de aanvraag.
- **`reservationId` is SET NULL, geen cascade.** Verdwijnt de aanvraag, dan blijft
  de rit bestaan: het voertuig is die dag nog altijd bezet, en een boeking laten
  verdampen omdat iemand een aanvraag opruimt slaat een gat in de planning.
- **De badge in de aanvragenlijst is geel tot de rit bestaat**, daarna "Levering
  gepland". Zonder die badge blijft de knop onvindbaar voor wie de lijst scant.

### De beheerbalk is een tabbalk, geen rij losse tegels

Twaalf beheerpagina's naast elkaar lezen als een opsomming waarin je
"Chauffeurs" alleen vindt als je al weet dat het bestaat. Ze groeperen hielp,
maar de kopjes stonden als losse woordjes ("UITLEEN", "VERVOER", "OVERIG")
tussen de knoppen en zagen eruit als kapotte knoppen.

- **Vier tabs, met de pagina's op een tweede rij eronder.** De tab waar je in
  zit staat open, dus elke pagina blijft op één klik.
- **Een tab openen navigeert niet.** Het wisselt enkel de onderste rij, zodat je
  kan rondkijken zonder de pagina te verlaten waar je aan bezig bent. Navigeer je
  wel, dan volgt de balk mee naar de afdeling waar je terechtkomt.
- Zet de groepslabels niet terug tussen de knoppen.

### Itemfoto's: de eerste is de thumbnail

Een item heeft een thumbnail (`photoKey`, de foto in de catalogus en in het
aanvraagformulier) en een galerij (`UitleenItemPhoto`, de rest van de
detailpagina). In het beheerscherm stonden daar twee aparte uploadknoppen voor,
en wie zijn eerste foto in het verkeerde vak zette, kreeg geen beeld in de
catalogus zonder te zien waarom.

- **Eén lijst in de editor.** De eerste foto is de thumbnail; de rest is de
  galerij. Wie een andere thumbnail wil, schuift die met "Thumbnail maken" naar
  voren. Het onderscheid bestaat dus nog in de database, maar het is geen keuze
  meer die je vooraf moet maken.
- **Geen apart "verwijderen" voor de thumbnail.** Ze weghalen promoveert gewoon
  de volgende foto, en een item zonder foto's heeft geen thumbnail.

### Klaarzetten: het scherm is de waarheid, het papier de werkkopie

Klaarzetten gebeurt per lijn (`preparedAt`/`preparedById` op
`UitleenReservationLine`), tussen de goedkeuring en de afhaling. Waarom niet één
knop "aanvraag klaargezet": een shift raakt zelden in één keer door een aanvraag,
en de volgende shift moet zien hoever de vorige geraakte.

- **Enkel materiaal, niet flesserke.** Een bak cola nemen is geen zoekwerk in de
  loods, en flesserke wordt bij het terugbrengen afgerekend in plaats van
  klaargezet. De teller ("7 van 12") telt dus de materiaallijnen.
- **Het vinkje schrijft geen historiekregel.** Twaalf regels "lijn afgevinkt"
  zouden de historiek van de aanvraag onleesbaar maken; wie wat klaarzette staat
  al op de lijn zelf.
- **Een team-edit behoudt het vinkje van een ongewijzigde lijn** (zelfde item,
  zelfde aantal). De lijnen worden bij een edit vervangen, dus zonder dit zou het
  team dat enkel de datum verschoof de halve loods opnieuw moeten afvinken.
  Wijzigt het aantal wel, dan klopt het vinkje niet meer en valt het weg.
- **Het printblad is een werkkopie.** Papier laat geen spoor na van wie wat
  klaarzette, dus het scherm blijft de waarheid; het blad is er voor aan het rek.
  Puur CSS `@media print`, geen PDF-generator: het is een afdruk van wat op het
  scherm staat en geen document dat bewaard moet worden.

### Mail: vier momenten, en een meelezend adres

De uitleendienst startte bewust zonder mails ("geen mails in v1"). Dat hield geen
stand zodra het team beslissingen kon terugdraaien, uren verschuiven en de inhoud
van een aanvraag aanpassen: de aanvrager merkte zo'n wijziging pas wanneer hij
toevallig opnieuw inlogde, meestal bij het afhalen.

Wat vastligt:

- **Vier momenten mailen: goedgekeurd, afgewezen, gewijzigd, teruggedraaid.** Niet
  "afgehaald", niet "betaald", niet elke statusstap in het beheer. Wie voor elke
  klik een mail krijgt, leest er geen enkele meer, en dan mist hij ook die ene
  die telde.
- **De mail zegt wát er veranderde.** "Tafel: 5 → 3", "Afhalen: za 12 → zo 13
  september", "Uren verschoven bij goedkeuring". Diezelfde regels staan in de
  historiek (A6): één beschrijving, twee bestemmingen. "Je aanvraag is gewijzigd"
  zonder meer stuurt de aanvrager terug naar het scherm om te gaan zoeken wat.
- **Een tweede adres leest mee** (`notifyEmail`, optioneel op een aanvraag en op
  een rit). Een aanvraag hoort bij een post of werkgroep, maar de mails komen bij
  één persoon toe; wie volgend jaar die post overneemt, vindt niets terug. Het
  adres van de werkgroep in kopie overleeft de wissel van aanvrager.
- **Een mislukte verzending draait de actie niet terug.** Een mailserver die er
  even niet is, mag geen goedkeuring ongedaan maken: er wordt gelogd en
  doorgegaan. Daarom vertrekt de mail ook ná de transactie en niet erin, anders
  gaat er een bericht de deur uit over een wijziging die door een rollback nooit
  gebeurd is.
- **Naar het voorkeursadres van het lid**, dezelfde regel als de hoofdsite: wie
  een persoonlijk adres instelde, leest zijn universiteitsmail niet.

### Feedbackronde augustus 2026: negen keuzes

Na een half werkingsjaar gaf het team Logistiek feedback op de app. Negen punten
daaruit waren geen bug maar een werkingskeuze; hieronder wat beslist is en
waarom. Het werkplan dat eruit volgt staat in `docs/logistiek-feedback-plan.md`.

- **Klaarzetten gebeurt online én op papier.** Per aanvraag vinkt het team elk
  item af (met een opmerking per lijn, bv. "zie vorig event"), en dezelfde
  aanvraag is afdrukbaar als A4 om aan het rek te hangen. Het papier alleen laat
  geen spoor na van wie wat klaarzette; het scherm alleen werkt niet aan een rek
  in de loods. Daarom beide, met het scherm als bron van waarheid.
- **Eén evenement wordt de koepel, maar blijft optioneel.** Materiaal,
  flesserke en transport van hetzelfde evenement komen onder één
  `UitleenEvent` te hangen, zodat je ziet dat er bijvoorbeeld nog geen transport
  aangevraagd is en de transportverantwoordelijke de lading kan inschatten. Het
  blijft optioneel: een losse aanvraag zonder evenement moet mogelijk blijven,
  anders wordt "snel twee tafels lenen" een formulier van drie schermen.
- **De catalogus blijft achter de login; schap en rek enkel voor Logistiek.**
  Wat we hebben mag elk lid zien, waar het ligt niet. Zo blijft de catalogus
  bruikbaar zonder dat een uitgelekte pagina een plattegrond van de loods is.
  Dit is de eerste keer dat een veld in deze module op permissie verborgen
  wordt; `logistiek.manage` is de grens.
- **Gas is een gewoon catalogusitem.** Geen aparte flow en geen verplichte
  waarschuwingstekst: het is materiaal zoals de rest, en een uitzonderingsflow
  voor één productgroep is onderhoud dat niemand later nog begrijpt. Moet er
  toch iets bij staan, dan hoort dat in de omschrijving van het item.
- **Last minute begint op 7 dagen, en het team stelt het zelf in.** De grens
  stond hardcoded op 14 dagen en dat bleek te ruim: bijna elke aanvraag kreeg de
  badge, en een badge die altijd oplicht leest niemand nog. Zeven dagen houdt ze
  betekenisvol. De waarde zit in de `logistiek.settings`-`Setting`, dus
  bijstellen vraagt geen deploy.
- **Een conflicterende aanvraag mag ingediend worden.** Wie materiaal vraagt dat
  in die periode al volledig geboekt is, kan dat voortaan tóch indienen, met
  zichtbaar wat er niet past. Anders heeft de tweede aanvrager geen enkel kanaal
  en verdwijnt het gesprek naar mail. **Goedkeuren blijft wel hard geblokkeerd
  zolang de voorraad niet klopt**: het conflict is een signaal, geen
  overboeking. Logistiek kan van daaruit beide aanvragers mailen en met de
  periodes schuiven, zodat de twee aanvragen samen wél passen; dat schuiven is
  de bedoeling van de functie, niet het afwijzen van de tweede.
- **Het publieke transportoverzicht toont bezet, niet wie.** Het weekraster mag
  zonder login te bekijken zijn, maar dan enkel voertuig, dag en tijdvenster:
  geen namen, doelen of adressen, en `noindex`. Zo kan iemand zien of de kar
  vrij is zonder dat de werking van de kring op straat ligt. Bouw dat op een
  eigen, geanonimiseerde projectie en niet op de beheerquery met een filter
  erover: dat laatste lekt vroeg of laat een veld mee.
- **Geen barcodes.** Het afvinken bij het klaarzetten levert dezelfde vraag
  ("wanneer is dit stuk laatst gezien") zonder labels, scanners of een extra
  model per exemplaar. De vraag komt terug als dat te weinig blijkt.
- **Dagdelen zijn een afspraak, geen boekingseenheid.** Afhalen en terugbrengen
  krijgen naast de dag een dagdeel (voormiddag / namiddag / avond), zodat
  "dinsdagnamiddag" in het systeem staat in plaats van in een mail. De
  **voorraadberekening blijft op hele dagen**. Halve dagen in de beschikbaarheid
  zouden élke overlapquery raken (aanvragen, goedkeuren, kalender, bewerken) en
  dubbele boekingen op dezelfde dag mogelijk maken; de winst daarvan weegt niet
  op tegen dat risico.

Twee dingen hierboven halen een eerdere keuze onderuit. **"Geen mails in v1"**
(zie § Kleinere keuzes) vervalt: wanneer Logistiek een aanvraag wijzigt, moet de
aanvrager dat weten zonder in te loggen, en een aanvraag kan een extra
mailadres meekrijgen (bv. logistiek.existenz@vtk.be) zodat een werkgroepmailbox
meeleest. En **`condition` is niet langer puur informatief** zodra de staat per
exemplaar bijgehouden wordt: een kapot exemplaar telt dan niet meer mee voor de
beschikbaarheid.


### Goedkeuren gebeurt per lijn, en afgewezen materiaal blijft staan

Logistiek kon een aanvraag enkel in haar geheel goedkeuren of afwijzen. Vijf
items waarvan er één niet vrij is, werd daardoor ofwel volledig afgewezen ofwel
stilzwijgend uitgekleed via het bewerkscherm. Elke lijn draagt nu een eigen
beslissing (`UitleenReservationLine.lineStatus`).

- **Geen "deels goedgekeurd"-status op de aanvraag zelf.** Dat is af te leiden
  uit de lijnen, en een extra waarde in `UitleenReservationStatus` zou elke
  query, elk filter en elke voorraadberekening die op status kijkt moeten
  bijwerken, met één vergeten plek als prijs.
- **Een niet toegekende lijn neemt geen voorraad in** maar blijft wel op de
  aanvraag staan. De beschikbaarheidsquery filtert daarom op de lijn en niet
  enkel op de aanvraag: anders zou één geweigerde tafel de rest van de week als
  geboekt tellen.
- **Ze verdwijnt nergens, ook niet voor de aanvrager.** Doorstreept, in een eigen
  blokje "Niet toegekend", met de reden erbij; ook in de mail staat ze apart
  onderaan en niet tussen de rest. Wat verdwijnt zonder spoor, wordt de dag zelf
  alsnog verwacht.
- **Wel op het scherm, niet op het printblad.** Het blad aan het rek is een
  werklijst: wat niet meegaat, hoort daar niet op. De klaarzetlijst telt alleen
  de toegekende lijnen.
- **Een lijn opnieuw toekennen doet dezelfde harde voorraadcheck als het
  goedkeuren zelf**, want intussen kan die tafel aan iemand anders toegewezen
  zijn.
- **Alles weigeren is geen goedkeuring.** Blijft er niets over, dan weigert de
  actie; dan hoort de aanvraag afgewezen te worden, met een reden, in plaats van
  goedgekeurd met een lege lijst.
- **De teamnota staat naast die van het lid** (`adminNote` naast `note`), met een
  label "Lid:" en "Logi:" ervoor. Zie ook § Feedbackronde 2, waar staat waarom
  het gedeelde veld niet volstond.

### Gevraagd en toegekend per lijn: volledig, deels of niet (december 2026)

Uit de meeting van december 2026 (M5): het team wil een aantal snel aanpassen
bij het beslissen, en zien wat volledig, deels of niet toegekend is.

- **`quantity` blijft wat toegekend is; wat het lid vroeg, staat ernaast**
  (`UitleenReservationLine.requestedQuantity`). Voorraad, prijs, printblad en
  klaarzetlijst rekenen al met `quantity` en veranderen dus nergens. Bij
  indienen en bij elke bewerking door het lid zijn beide gelijk; een
  teambewerking (het aantal per lijn of het hele formulier) laat `requestedQuantity`
  staan. Een lijn van voor deze kolom (`NULL`) telt als "gevraagd = toegekend":
  wat er toen gevraagd werd, weten we niet meer.
- **De aanvraag als geheel**: volledig als elke lijn kreeg wat ze vroeg (of
  meer), niet als niets toegekend is, en anders deels. Een afgewezen tap naast
  tien toegekende tafels is dus "deels", niet "niet": dat laatste zou lezen alsof
  de hele aanvraag weg is. Pas zichtbaar zodra er beslist is; een open aanvraag
  draagt geen toekenning, enkel "8 van 12 gevraagd" bij de lijn die het team al
  aanpaste. Nog altijd geen extra waarde in `UitleenReservationStatus` (zie
  hierboven): het is af te leiden uit de lijnen (`lib/line-grant.ts`).
- **Kleur nooit alleen**: de pil zegt het woord ("Deels toegekend") en bij de
  lijn de aantallen ("deels: 8 van 12"). Een lijn die kreeg wat ze vroeg, toont
  niets; tien keer "toegekend" onder elkaar is ruis.
- **Hoger dan gevraagd mag** (het team weet dat er bij twaalf tafels ook
  banken horen), met dezelfde harde voorraadcontrole als het goedkeuren zodra de
  aanvraag goedgekeurd is. Op een open aanvraag gebeurt die controle bij het
  goedkeuren; het scherm toont wel al hoeveel er vrij is.
- **0 bestaat niet als aantal**: niets toekennen is "Niet toekennen", met een
  reden. Zo blijft er altijd een spoor van waarom.
- **Een mail enkel na het goedkeuren.** Vóór het goedkeuren staat de aanpassing
  in de goedkeuringsmail ("8 x Tafel (12 gevraagd)"); drie kliks op min mogen geen
  drie mails worden. Na het goedkeuren krijgt het lid de mail "aangepast" met de
  historiekregel. Elke aanpassing komt in de historiek (`EDITED`).
- **Na een betaling ligt het aantal vast**, zoals bij het bewerken van de hele
  aanvraag: het aantal bepaalt de prijs.

### Een interne aanvraag toont geen bedragen

Prijs, waarborg en betaalstatus verdwijnen volledig zodra de aanvrager een post
of een werkgroep is (`chargesRequester` in `apps/logistiek/lib/uitleen.ts`);
enkel `EXTERN` betaalt.

- **De kring factureert niet aan zichzelf.** Een bedrag naast een interne
  aanvraag zet mensen aan het rekenen over geld dat nooit van hand wisselt, en
  een postverantwoordelijke die "45,00 EUR te betalen" ziet staan, mailt daarover.
- **Aan beide kanten van het scherm.** Ook het team ziet het bedrag niet, en een
  teller van openstaande betalingen telt interne aanvragen niet mee. Anders staat
  er in het beheer een openstaand bedrag dat niemand ooit gaat innen.
- **Verbergen, niet nullen.** "0,00 EUR" is een bewering over de prijs; een leeg
  vak is de afwezigheid van de vraag. Het onderliggende bedrag blijft wel
  berekend en opgeslagen: wordt een aanvraag alsnog naar extern omgezet, dan
  klopt de prijs nog.
- **Los van `showRentPrices`.** Die instelling gaat over de dagprijzen in de
  catalogus (mag een lid zien wat een beamer kost?) en niet over een concrete
  aanvraag. De twee combineren, de ene vervangt de andere niet.
- **Ook al vóór het indienen** (S2, ronde 3). De regel gold aanvankelijk enkel op
  een bestaande aanvraag; het aanvraagformulier zelf toonde de waarborg per item,
  in het totaal en in de betaalnota eronder, aan iedereen. Een post zag dus een
  bedrag terwijl hij koos, en pas erna nooit meer. Het formulier kent zijn
  aanvragertype (het leidt het af uit de gekozen groep, zoals de server dat bij
  het indienen opnieuw doet), dus het volgt nu dezelfde regel. Op de
  itemdetailpagina, waar er nog geen aanvraag is, geldt de regel van het
  formulier: wie bij geen enkele groep hoort, vraagt extern aan en ziet de
  waarborg wel.

### Bijrijders zijn rijen met een nummer, en mogen achteraf

Een rit droeg `helpersNote` (vrije tekst) plus één `helpersPhone`. Twee bijrijders
met elk hun gsm pasten daar niet in, en de chauffeur belde dan de aanvrager om het
tweede nummer te vragen. Sinds V2 is het een tabel: één rij per persoon, met een
naam en een optioneel nummer.

- **Achteraf toevoegen mag, en niet alleen door de aanvrager.** Dat is de hele
  reden dat dit bestaat: iemand van Sport vraagt de rit aan, en wie er effectief
  meerijdt is pas de dag voordien bekend, vaak bij iemand anders van dezelfde
  post. Wie de rit mag zien (`vanBookingForMember`: de aanvrager of een collega
  van dezelfde post of werkgroep), mag de bijrijders wijzigen. Het team ook,
  want de chauffeur belt hén wanneer er onderweg iets verandert.
- **Bijrijders regelen is een eigen recht (`logistiek.helpers`), los van het
  beheer.** Soms regelt één persoon de bijrijders voor alle posten, en die hoort
  daarvoor niet de inventaris, de aanvragen en de beslisknoppen te krijgen. Wie
  het recht heeft, klikt op de transportplanning (`/vervoer/bezetting`) een rit
  aan en past in het ritkaartje de bijrijders aan, bij elke rit en niet enkel
  bij die van de eigen post. Het kaartje is dat van een post
  (`transportWeekForPraesidium`, via `canSeeTripDetails`): geen ophaaladres,
  geen nummer van de aanvrager en geen nota's van het team, want het recht gaat
  over wie er meerijdt en niet over de rit zelf. Het nummer van de bijrijders
  blijft wel staan, ook bij de rit van een andere post: wie ze regelt, belt ze.
  De code levert enkel de permissie; de rol maak je in `/admin/roles`.
- **Het nummer mag leeg.** Soms weet je wel wie meegaat en nog niet zijn gsm.
  Half ingevuld is beter dan niets ingevuld: de chauffeur weet dan tenminste op
  wie hij staat te wachten.
- **Zonder bijrijder staan de leden van de post er.** Staat er geen bijrijder
  (en geen oude vrije tekst), dan toont het blok de leden van de post van de rit
  dit werkingsjaar, op dezelfde manier als een bijrijder, met het nummer uit
  dezelfde bronnen als dat van een chauffeur (`postMembersWithPhones`). Eerst wie
  een nummer heeft, dan de verantwoordelijken; drie, en "Meer" voor de rest,
  want een post telt er gauw vijftien. De aanvrager staat er niet bij: die staat
  al als contactpersoon bij de rit. **Enkel voor het team en de chauffeur van de
  rit** (het beheer en "Mijn ritten"), niet op de bezettingskaart en niet voor de
  post zelf: de nummers van een rit blijven bij haar post en bij wie ze rijdt, en
  een post kent haar eigen leden.
- **Ze hangen aan de boeking en niet aan de tripgroep.** Heen en terug kunnen
  andere bijrijders hebben, en dat is net het geval waarin je het wil weten. Bij
  het aanvragen krijgen beide helften dezelfde rijen; daarna leiden ze hun eigen
  leven.
- **De oude velden blijven staan.** De migratie maakt van wat er stond één
  bijrijder, ook wanneer die tekst "twee helpers van onze werkgroep" is: dat is
  informatie die de chauffeur onderweg gebruikt, en ze weggooien zou ze
  verliezen. De kolommen blijven leesbaar voor bestaande ritten; nieuwe
  bijrijders komen enkel nog in de tabel.
- **Een gereden of afgewezen rit staat op slot.** Wie er toen meereed, verandert
  achteraf niet meer.

### Beschikbaarheid is een hint, geen belofte en geen rooster

Chauffeurs geven op `/ritten/beschikbaarheid` in wanneer ze kunnen rijden; het
team ziet dat als lichte band achter de transportplanning.

- **Vensters en geen herhalend rooster.** Een chauffeur weet "die zaterdag kan
  ik" en niet "elke tweede week van 9 tot 12". Een rooster zou hem dwingen iets
  vast te leggen dat elke week anders is, en het team zou erop plannen.
- **Iemand toewijzen buiten zijn venster mag**, met een waarschuwing in de
  bevestiging. De app kent zijn agenda niet, hij wel, en een blokkade zou de
  planning stilleggen op het moment dat er nog snel iemand gebeld moet worden.
- **Niets ingeven betekent "niet gekend" en niet "kan niet".** Wie dit scherm
  nooit opende, krijgt geen waarschuwing; anders zou elke chauffeur er een
  krijgen en zou niemand ze nog lezen.
- **Aansluitende vensters van dezelfde soort vloeien samen.** 12:00-14:00 plus
  14:00-18:00 wordt één band van 12 tot 18: twee banden naast elkaar zien eruit
  als een gaatje dat er niet is. Van een andere soort niet; zie hieronder.
- **De band staat standaard uit** in de planning. Ze is nuttig op het moment dat
  je chauffeurs toewijst, en de rest van de tijd een extra laag kleur over de
  week. Sinds november 2026 is dat de knop Beschikbaarheid in de werkbalk, met een
  spoor per chauffeur in plaats van een band; zie "De weekplanning staat stil".
- **De chauffeur beheert ze zelf**, ook het team niet voor hem: de acties staan
  in `app/actions/uitleen.ts` en niet in `beheer.ts`, want een chauffeur heeft
  geen `logistiek.manage`.
- **Vensters in het verleden blijven staan.** Die zeggen achteraf wie er die dag
  kon, en dat is precies de vraag bij "waarom deed altijd dezelfde persoon de
  nachtritten".

### Drie antwoorden op "kan je rijden", niet twee

Het enige antwoord was "ik kan", en daarmee kruisten mensen ofwel te veel aan (en
werden ze gebeld voor ritten die slecht uitkwamen) ofwel te weinig (en stond de
kalender leeg terwijl er wel iemand kon). Er zijn nu drie: **beschikbaar**,
**liever niet** en **enkel in noodgeval** (`UitleenAvailabilityKind`).

- **Drie en niet vijf.** Elke extra tint is een keuze die de chauffeur moet maken
  en die het team moet interpreteren; dan wordt het een schaal in plaats van een
  antwoord. Deze drie zijn wat mensen al zeiden als je hen belde.
- **Geen vierde waarde voor "kan niet".** Niets aanduiden betekent al "we weten
  het niet", en dat is iets anders dan "kan niet". Wie het scherm nooit opende,
  krijgt nog altijd geen waarschuwing.
- **Kleur én patroon, nooit kleur alleen.** De vulkleur is al bezet: ze zegt wie
  het is (de chauffeurskleur uit de planning) of dát het aanstaat (geel op je
  eigen raster). Het verschil tussen de drie zit dus in het patroon: vol,
  schuine strepen, stippen. Drie tinten van dezelfde kleur houd je op een
  telefoon in de zon of bij kleurenblindheid niet uit elkaar. Eén plek voor de
  woorden en de patronen: `lib/availability-kinds.ts`.
- **Een penseel, geen doorklikvakje.** Je kiest eerst wát je aanduidt en veegt
  dan. Per vakje laten doorklikken naar de volgende soort was het alternatief,
  maar dan is een week doorgeven vier keer over hetzelfde vakje tikken; met een
  penseel blijft het één veeg per soort. Beginnen op een vakje dat je penseel al
  draagt, wist; dat is meteen de weg terug zonder naar de wisknop te gaan.
- **Twee soorten kunnen hetzelfde uur niet claimen.** Een nieuw venster snijdt
  het overlappende stuk uit de andere soorten (`subtractRange`). Anders zegt
  hetzelfde uur twee dingen tegelijk en is er geen antwoord meer. Bij oude rijen
  van voor deze kolom wint het gulste antwoord.
- **In de strook onder de planning staat wie het meest kan, boven.** De vraag
  daar is "wie vraag ik?", en dan hoort het antwoord niet alfabetisch onderaan te
  staan. Gesorteerd op de uren "beschikbaar" en pas daarna op de rest, zodat wie
  enkel "in noodgeval" aankruiste niet boven iemand komt die gewoon kan.
- **De waarschuwing bij het toewijzen noemt de soort.** "Gaf liever niet op voor
  dat moment" is iets anders dan "gaf niets op", en het verschil bepaalt of je
  die persoon nog belt.

### De transportplanning is abonneerbaar, en die link is een geheim

Het team plant in deze app, maar leeft in zijn eigen agenda. Zonder feed staat een
rit op twee plekken, of op één plek die niemand open heeft. `/api/kalender/<token>`
geeft de planning als `.ics`.

- **Het geheim zit in de URL**, want een agenda-client stuurt geen cookies mee.
  Dat is dezelfde afweging als bij de persoonlijke feed op vtk.be, met één
  verschil: die is een lijst publieke evenementen, en deze draagt namen, adressen
  en telefoonnummers. Vandaar 256 bits, `Cache-Control: private, no-store`,
  `X-Robots-Tag: noindex`, en een scherm dat zegt dat je de link niet doorgeeft.
- **De URL bestaat één keer.** Enkel de sha256 gaat de databank in; ook het team
  kan een bestaande link niet meer opvragen. Wie ze kwijt is, maakt een nieuwe en
  trekt de oude in.
- **Twee soorten**: `TEAM` (de hele planning, vraagt `logistiek.manage`) en
  `DRIVER` (enkel je eigen ritten, vraagt dat je in de chauffeurslijst staat).
  Die tweede is een eigen query en geen filter op de eerste: een filter achteraf
  laat vroeg of laat een rit door zodra iemand aan de select boven raakt.
- **De rechten van nu, bij elke poll.** Een token verandert nooit, de rechten van
  zijn eigenaar wel: ze resetten op 15 juli, en een chauffeur kan uit de lijst
  gehaald worden. Een teamfeed bleef zo na het werkingsjaar de aanvrager, de
  nummers, de bijrijders en de adressen van elke rit voor het komende jaar
  uitgeven. De route toetst daarom bij elke ophaling `logistiek.manage` (via
  `@vtk/auth/grants`, dezelfde regels als een sessie) of de poort van `/ritten`
  (`feedOwnerMayRead`). Zonder rechten antwoordt ze 404, maar ze trekt het token
  niet in: wie een dag later in de nieuwe ploeg zit, krijgt zijn feed vanzelf
  terug.
- **Wat 90 dagen niemand ophaalde, vervalt.** Dat is iets anders dan de regel op
  vtk.be dat feedtokens niet verlopen: een geabonneerde agenda haalt de feed om
  de paar uur op, dus een levend abonnement vervalt nooit. Wat 90 dagen stil
  bleef, hangt in geen agenda meer, maar wel nog in een back-up of op een
  vergeten toestel, met namen en nummers erachter. Het scherm toont het als
  "Verlopen" en het telt niet meer mee voor het maximum van vijf.
- **Intrekken, niet verwijderen.** Zo blijft zichtbaar dat er een abonnement was,
  en wordt een token nooit hergebruikt. Een ingetrokken of onbekend token geeft
  **404 en geen 403**: wie een token probeert, hoort niet te leren dat het ooit
  bestaan heeft.
- **Een eigen tabel naast `CalendarFeedToken`.** Twee soorten geheim in één tabel
  betekent dat één fout in één query beide lekt.
- **Het geheim zit in de URL en niet in `CLASS`.** De VEVENTs dragen bewust
  `CLASS:PUBLIC`. Een tijd lang stond er `PRIVATE` op, met de redenering "deze
  feed is vertrouwelijk, dus ook elk event erin"; het gevolg was dat Google
  Calendar in een geabonneerde agenda enkel **"Bezet"** toonde en Outlook de
  details wegliet. De rit stond er dus wel in (titel, chauffeur, lading,
  nummers), met de instructie aan de agenda om ze niet te tonen, en dat is
  precies het omgekeerde van waarvoor de feed bestaat. `CLASS` is een
  weergavehint aan de client en geen slot: wie de link heeft, haalt de feed toch
  op. De afscherming is en blijft het token, `no-store` en `noindex`.
- **De ics-generator is een kopie**, geen gedeeld pakket. Hoisten is netter, maar
  een nieuw workspace-pakket dwingt een volledige lockfile-regeneratie af
  (AGENTS.md) en die laat `better-auth` doorfloaten naar een versie waarop
  `packages/auth` niet meer typecheckt. De generator is klein,
  afhankelijkheidsvrij en getest; de kopie kost minder dan die val.
- **"Mijn ritten" in de feed is meer dan de ritten waar jouw naam op staat.**
  De chauffeursfeed draaide op `driverId` alleen. Sinds een autorit aan een post
  doorgegeven kan worden, staat op `/ritten` ook wat jouw post nog moet invullen,
  en die stonden hier niet: precies de verkeerde helft om weg te laten, want een
  rit met een chauffeur is geregeld en een rit die er nog een zoekt is werk. De
  feed volgt nu dezelfde drie bronnen als `tripsForGroups` (aan jou toegewezen,
  aan jouw post doorgegeven, of door jouw post aangevraagd en al toegewezen), en
  de posten zijn werkingsjaar-gescoped: wie vorig jaar bij Feest zat, krijgt de
  ritten van Feest niet meer in zijn agenda.
- **Een afgelaste rit verdwijnt niet, ze krijgt een grafsteen.** Een rit die
  afgewezen of geannuleerd wordt, viel gewoon uit de feed. Dat is niet hetzelfde
  als ze weghalen: een geabonneerde agenda hoort een verdwenen VEVENT op te
  ruimen, Apple doet dat ook, en Google laat hem geregeld gewoon staan. Wie zijn
  rit zag afgelast worden, hield er dan een afspraak aan over die nergens meer
  bestaat, en dat is erger dan geen feed hebben: hij rekent erop. Ze rijdt nu nog
  dertig dagen mee met `STATUS:CANCELLED`, de expliciete instructie om te
  schrappen, en met "Afgelast:" vooraan in de titel voor een client die dat veld
  negeert. Dertig dagen omdat elke client intussen minstens één keer opgehaald
  heeft, en omdat het bestand anders volloopt met de annulaties van het hele jaar.

### Een nieuwe aanvraag mailt het team, per soort een ander adres

Tot ronde 3 gingen alle mails van de uitleendienst naar de **aanvrager**, en enkel
bij een beslissing. Dat er iets binnengekomen was, moest het team zelf gaan
kijken; in de praktijk deed het dat om de paar dagen, en een last-minute aanvraag
lag dan al twee dagen stil.

- **Per soort een eigen lijst adressen** (materiaal, flesserke, transport), in te
  vullen op /beheer/instellingen. Materiaal, flesserke en transport hebben elk een
  andere verantwoordelijke; één gedeelde mailbox betekent dat iedereen alles
  leest tot niemand nog iets leest.
- **Enkel bij het indienen.** Elke wijziging melden zou dezelfde mailbox vullen
  tot ze even hard genegeerd wordt als voordien. De aanvrager krijgt wél bericht
  bij elke beslissing; dat is de andere richting en die regels staan hierboven.
- **Gebundeld: hoogstens één mail per uur per soort.** Ze vertrok eerst meteen
  bij het indienen, en wie vijf ritten na elkaar aanvroeg, stuurde vijf mails
  naar dezelfde mailbox. Vijf mails lezen als vijf aanvragen, en dat is precies
  de ruis waar deze melding tegen bedoeld was. Elke aanvraag houdt in de bundel
  haar eigen blok met haar eigen beslis-link; enkel de kop erboven telt ze.
  - **De wachtrij is een kolom op de aanvraag zelf** (`teamNotifiedAt`, `null` =
    nog te melden) en geen outbox-tabel zoals bij ticketing. Er valt niets te
    bewaren buiten "is dit al gemeld", en de wekker die het uitstuurt draait toch
    al: de logistiek-worker post elke minuut naar `/api/uitleen/maintenance`. Een
    tweede worker is een tweede ding dat stil kan uitvallen.
  - **Een aanvraag die binnen 24 uur begint, wacht niet.** Een rit die vanavond
    vertrekt een uur laten liggen is geen verbetering maar precies het probleem
    dat deze melding kwam oplossen. Bewust 24 uur en niet de
    "last minute"-instelling (standaard zeven dagen): met zeven dagen zou bijna
    alles de bundel omzeilen en verandert er niets.
  - **Een mislukte verzending stempelt niet.** Dan staat de aanvraag er bij de
    volgende tick nog, in plaats van stil verdwenen te zijn. Is er géén adres
    ingesteld, dan wordt er wél gestempeld: dat is een geldige keuze, en anders
    groeit een wachtrij aan die nergens heen gaat.
  - **Het instellingenscherm zegt dat er gewacht wordt.** Wie dat niet weet,
    denkt bij het testen dat de melding stuk is omdat er na het indienen niets
    komt.
- **Een lege lijst betekent geen mail, en het scherm zegt dat.** Dat is een
  legitieme keuze (niet elke soort hoeft een melding), maar stil niets versturen
  is precies de bug die deze instelling oplost, dus staat er een rode zin bij een
  soort waarvan het adres leeg is.
- **Dezelfde drie regels als de andere mails**: ná de write, nooit erin; falen
  mag de aanvraag niet doen falen (een lid dat "er ging iets mis" ziet omdat de
  mailserver plat ligt, dient opnieuw in en dan staan er twee); en één mail per
  aanvraag, ook wanneer die uit twee boekingen bestaat (heen en terug).
- **Naar één adres met de rest in kopie**, niet drie losse berichten: drie mails
  naar dezelfde mailbox lezen als drie aanvragen.

### Een blok op de transportplanning draagt drie dingen, elk in een eigen taal

De vulkleur is de **chauffeur**, de arcering is het **voertuig**, en de rand en
de streep zijn de **staat**. Die drie assen mogen elkaars taal niet lenen.

- **Een status is nooit een tweede arcering.** "Nog te beslissen" was een schuin
  streeppatroon, met de gedachte dat het naast de schuine arcering van een
  voertuig als een ruit zou lezen. Dat werkte niet, en erger: allebei zetten ze
  `background-image`, dus ze stapelden niet eens. De arcering van het voertuig
  won, en een aangevraagde rit met een gearceerd voertuig droeg helemaal geen
  markering meer. Het is nu een volle streep langs de bovenrand, die naast elk
  patroon leesbaar blijft.
- **De randen zijn op: rood vol is een conflict, grijs gestreept is "nog geen
  chauffeur", en geel links is "van jouw post".** Een vierde randkleur erbij
  maakt er ruis van; wat er nog bij komt, hoort dus op een andere as.
- **De legende tekent de echte blokken, met dezelfde klassen.** Ze bestond uit
  een zin, en die beloofde "geel met een rode streepjesrand" terwijl de CSS al
  een ronde lang grijs tekende. Een legende in woorden is een tweede waarheid
  over hetzelfde, en die twee lopen uit elkaar zodra iemand er één aanpast. Wat
  er in woorden onder blijft staan, is wat je aan een blok niet kan zien: waar je
  de kleuren en de arceringen instelt, en dat een botsing tijdelijk mag.
- **Wat een blok zegt, hangt af van wie kijkt.** Zonder login staan er geen
  chauffeurs op het rooster, dus zegt de vulkleur daar niets en staat ze niet in
  de legende. De gele rail voor "van jouw post" staat er enkel waar een post naar
  de planning van de hele kring kijkt; op de planning van het team zou ze niets
  onderscheiden, want daar is alles van jou.

### Een rit van je post staat op "Mijn ritten", ook als jij hem rijdt

`/ritten` beantwoordt twee vragen: *wat moet ik doen* en *wat staat er bij ons
open*. Een rit kan op allebei het antwoord zijn. Dat waren eerst twee lijsten
("Komende ritten" en "Ritten van mijn post"); sinds november 2026 is het één
agenda met een filter, zie "Mijn ritten als agenda" hieronder.

- **Kies je jezelf als chauffeur van een rit van je post, dan blijft hij bij de
  post staan.** Hij verdween eerst uit de postlijst, omdat dezelfde rit twee keer
  op één scherm als twee ritten leest. In de praktijk was het omgekeerde erger:
  de andere postleden zagen de rit verdwijnen zodra er iemand op stond, en
  wisten dus niet meer of er al iemand reed. In de ene lijst staat zo'n rit nu
  één keer, met "Jij rijdt" bij de chauffeur, en hij valt onder beide filters.
- **Een goedgekeurde rit die je post zelf aanvroeg, staat er ook zonder
  chauffeur.** Dat is net de rit waar een post iets mee moet. Hij verscheen pas
  zodra Logistiek er iemand op zette of hem uitdrukkelijk doorgaf, en dat is de
  bug waarmee ronde 4 opende.
- **Wie er van een post mag rijden, beslist Logistiek.** De keuzelijst "chauffeur
  van deze post" is de doorsnede van de post en de chauffeurslijst, niet de hele
  post: anders zet een post iemand zonder rijbewijs op een autorit. Staat er
  niemand van die post in de lijst, dan komt er géén lege keuzelijst maar een zin
  die zegt wat er ontbreekt en naar welk adres je daarvoor mailt.
- **De bijrijders zijn vanaf die kaart te bewerken.** De serverkant liet een
  collega van dezelfde post dat al toe; ze stonden er enkel te lezen, dus moest
  een post naar het bezettingsoverzicht voor iets wat op haar eigen ritlijst
  hoort.

### "Mijn ritten" als agenda

`/ritten` was een kaart per rit, met alles open: adressen met een kaartlink,
contactpersoon met mail en nummer, bijrijders, nota's. Op een telefoon was dat
een halve meter per rit, en met een drukke week vond een chauffeur de rit van
morgen niet meer terug. Het is nu een agenda per week, zoals `/shift` op de
website (`app/ritten/trips-agenda.tsx`).

- **Elke rit is één regel die openklapt.** De regel zegt wanneer, wat, voor wie,
  van waar naar waar en wie rijdt; adressen voluit, nummers en nota's staan één
  tik verder. Alles staat dicht bij het laden, ook op een groot scherm: een eerste
  rit die pas in de browser openspringt, doet de pagina verspringen. Een link met
  `?rit=<id>` opent die ene rit.
- **Minder woorden, niet minder informatie.** Het uur, het voertuig, de route en
  de chauffeur dragen een icoon, een bolletje of een kleur in plaats van een
  label ervoor (open bolletje is vertrek, geel is bestemming). Een nummer staat
  achter een belknop en een e-mailadres achter een mailknop, met het nummer in de
  tooltip: wie het nodig heeft, wil bellen en niet overtypen.
- **Eén knop naar de kaart.** "Route in Google Maps", in de kleur van Google Maps
  (`--maps` in `theme.css`), opent de route van laadadres naar bestemming. De
  "kaart"-link achter elk adres is weg: naast de route zei die niets meer.
- **Eigen ritten en die van je post in één lijst, met een filter** (Alles, Ik rij,
  de naam van je post). Twee lijsten zetten de rit die je zelf voor je post rijdt
  twee keer op het scherm. De rit die aan je post doorgegeven is en nog niemand
  heeft, is de enige taak hier; die staat daarom als gele melding bovenaan, met
  een knop die de rit opent, en kan dus niet achter een filter verdwijnen.
- **Gereden ritten staan dicht, per maand.** Ze zijn er om iets terug te vinden;
  een zoekopdracht opent ze wel, want dan zoek je net dat.
- **In de regel staat enkel de naam van een adres**, het stuk voor de eerste
  komma ("Brouwerij Haacht"). Het volledige adres staat in het opengeklapte deel.
- **Een link in de lading of een nota is een knopje met wat het is, nooit een
  lang adres.** In de lading staat bijna altijd een materiaallijst: een Google
  Sheet, een Doc, een pdf of iets anders, en die url voluit vulde op een telefoon
  drie regels. Nu staat er "Google Sheet" (met het groene raster van Sheets,
  `--sheets`), "Google Doc", een korte bestandsnaam of anders de soort ("PDF"),
  "OneDrive", of de naam van de site. Het adres zelf staat in de tooltip
  (`describeLink` in `lib/linkify.ts`). Dat geldt overal waar `LinkedText` staat,
  ook in het beheer.
- **De mensen dragen de kleur uit het chauffeurspalet.** Een chauffeur heeft er
  dezelfde kleur als in de planning; wie geen chauffeur is, krijgt er een uit zijn
  naam. Jij bent altijd geel.

### Een annulatie door de aanvrager meldt het team en de chauffeur

Tot november 2026 vertrok er niets wanneer een lid een goedgekeurde aanvraag of
rit annuleerde, en er kwam ook geen regel in de historiek. Een chauffeur die op
de rit stond, merkte het pas wanneer hij de planning opende; het team zette
materiaal klaar voor een activiteit die niet meer doorging.

- **De chauffeur krijgt meteen een mail**, niet in de bundel: hij leest de
  teammelding niet, en hij is degene die anders voor niets aan het logikot
  staat. Annuleert hij zijn eigen aanvraag, dan vertrekt er niets.
- **Het team hoort het via dezelfde wachtrij als een nieuwe aanvraag**
  (`teamNotifiedAt` terug op `null`): in de uurlijkse bundel, en meteen wanneer
  het binnen het etmaal begint. Geen aparte mailsoort en geen aparte kolom; de
  bundel herkent een annulatie aan de status plus de historiekregel die het
  annuleren schrijft. Dat laatste is nodig omdat oude annulaties (van voor deze
  regel) ook een lege `teamNotifiedAt` hebben; zonder de historiekregel kwamen
  ze allemaal in de eerstvolgende bundel.
- **Wat het team nooit zag, verdwijnt zonder melding.** Een aanvraag die nog in
  geen enkele bundel zat, wordt bij het annuleren meteen gestempeld: een mail
  "nieuw" gevolgd door "geannuleerd" over iets wat niemand vroeg te bekijken, is
  ruis. Wat het team al zag maar nog niet besliste, komt er wel in, met "ze was
  nog niet beslist".
- **Een doorgegeven rit zonder chauffeur mailt de post niet.** De bundel zegt
  wel dat de post nog niets weet; het team verwittigt hen zelf als het moet. De
  postmail volgt een eigen instelling ("Een rit doorgeven aan een post mailt
  standaard niemand"), en een annulatie daar ook nog aan hangen, was een tweede
  instelling voor iets wat zelden gebeurt.

### Mails van de uitleendienst: pure templates, platte tekst

De teksten staan sinds november 2026 in `@vtk/mail/logistiek` als pure functies
die `{ subject, text }` teruggeven; `lib/uitleen-mail.ts` haalt op, zet data om
naar tekst en verstuurt. In een pakket en niet in de app, omdat /admin/it/flows
de echte template moet aanroepen en apps/web niet in apps/logistiek kan
importeren. Data komen als tekst binnen: de uitleendienst formatteert ze zelf op
de Brusselse klok, en een tweede kopie van die helpers in het pakket zou
afwijken.

Ze blijven **platte tekst** en niet de opgemaakte mail van vtk.be
(`mailDesign.ts`). Het zijn werkberichten met lijsten (materiaal, uren,
bijrijders) die als tekst goed lezen, de huisstijl woont in apps/web, en een
team dat de meldingen doorstuurt of in een ticketsysteem plakt, heeft niets aan
HTML. Herbekijk dat per mail wanneer de huisstijl naar een pakket verhuist.

Ze staan **niet in het maillogboek** (/admin/it/email-logboek): dat schrijft
`deliverWebsiteMail` in apps/web, en de uitleendienst verstuurt rechtstreeks met
`sendMail`. In het register is `source` daarom leeg.

### Een rit doorgeven aan een post mailt standaard niemand

Geeft Logistiek een autorit door aan een post, dan duidt die post zelf de
chauffeur aan. Daar vertrok altijd een mail over naar de verantwoordelijken van
die post. Dat is nu een keuze op /beheer/instellingen, met **niemand** als
standaard.

- **De postlijst op `/ritten` is de melding geworden.** Toen die mail ontstond,
  was ze het enige spoor van een doorgegeven rit; sinds die ritten op het scherm
  van de post staan, is ze een tweede bericht over iets wat er al staat. Op een
  planningsdag met tien ritten leest niemand die nog, en een melding die niemand
  leest, maakt de melding die er wél toe doet ook onleesbaar.
- **Vier keuzes:** niemand, de verantwoordelijken van die post, het postadres, of
  een vast adres. Drie zijn er te weinig: een kring waar één iemand de ritten
  opvolgt, wil dat vaste adres, en een post met een eigen mailbox wil niet dat
  het van de verantwoordelijken van dit jaar afhangt.
- **Het postadres komt uit de mailinglijsten** (`MailGroup`), niet uit een nieuwe
  kolom op de post: die adressen staan daar al en lopen daar vanzelf mee met het
  werkingsjaar. Enkel een lijst die precies díé ene post als bron heeft telt;
  `praesidium@vtk.be` is "elke actieve post" en is niet het adres van deze post.
- **Het formulier belooft wat de instelling doet.** Onder "Post kiest zelf de
  chauffeur" stond hard dat de verantwoordelijken een mail krijgen. Staat de
  melding op niemand, dan beloofde dat scherm iets wat niet gebeurde, en dat merk
  je pas de dag van de rit.
- **De melding ná het doorgeven zegt wat er echt gebeurd is.** "Geen mail" is dan
  geen waarschuwing (het is de bedoeling), maar een post zonder verantwoordelijke
  of zonder eigen adres is dat wél: dan is er iemand die het niet weet.

### De uitleendienst gaat in fases open, en externen zijn de laatste

Vanaf het semester 2026-2027 werkt Logistiek écht met de app, maar niet met
iedereen tegelijk. De transportkant is het scherpst (het team plant er zijn week
mee); materiaal, flesserke en evenementen lopen bij de posten en de werkgroepen
naast hun bestaande Excels. Een externe student kan voorlopig niets indienen.

- **Eén schakelaar, geen deploy** (`externalRequestsOpen` in
  `logistiek.settings`, op /beheer/instellingen). Het team beslist wanneer het
  opengaat, en dat moment valt niet samen met een release.
- **Kijken mag, indienen niet, behalve bij het materiaal.** De tarieven en het
  bezettingsoverzicht blijven zichtbaar; in de plaats van de indienknop staat het
  mailadres van Logistiek. Een externe die een leeg scherm krijgt, mailt niet en
  komt ook niet terug wanneer het wél opengaat.
  **Uitzondering (november 2026, F6.23):** `/materiaal` en `/materiaal/[id]`
  tonen een externe enkel de melding, geen catalogus. De hele inventaris tonen
  aan wie er niets mee kan, is werking van de kring die niet bij een
  buitenstaander hoeft te belanden. De catalogus wordt voor hem niet eens
  opgehaald, zodat ze ook niet in de HTML staat, en een rechtstreekse link naar
  een item geeft dezelfde melding. Vervoer en het bezettingsoverzicht blijven
  zoals ze waren.
- **De poort staat in de server action** (`externalGate` in
  `app/actions/uitleen.ts`), niet enkel in het formulier. De knop verbergen houdt
  niemand tegen die de actie rechtstreeks aanroept, en het is precies deze poort
  die bepaalt of er een aanvraag binnenkomt waar niemand naar kijkt.
- **Posten en werkgroepen merken er niets van.** De regel hangt aan "hoort dit
  werkingsjaar bij geen enkele groep", dezelfde regel die het aanvragertype
  bepaalt (`requestsAsExternal`). Eén begrip, niet twee die uit elkaar groeien.

### Feedbackronde 2 (augustus 2026): vier keuzes vooraf

De tweede feedbackronde (werkplan: `docs/logistiek-feedback-ronde-2.md`) begon
met vier vragen die eerst moesten vallen, omdat er taken van afhingen.

- **Een Collect&Go-bestelling wordt gekoppeld aan een evenement, niet opnieuw
  gebouwd.** De mailimport bestaat al (zie § Collect&Go); wat ontbrak is dat de
  bestelling bij het evenement hoort, zodat ze op de materiaallijst van dat
  evenement staat. Een tweede, handmatig ingevoerde soort bestelling ernaast zou
  betekenen dat dezelfde boodschappenlijst op twee plekken kan leven.
- **Iedereen mag een sjabloon maken, maar pas nadat hij de bestaande gezien
  heeft.** Dit draait § Sjablonen maakt Logistiek, niet de posten terug: de
  posten vroegen er zelf om, en het argument daar (na één jaar dertig varianten
  van "cantus") is een argument over de keuzelijst, niet over wie mag aanmaken.
  Daarom zit "Nieuw sjabloon" **onderaan de keuzelijst zelf**, na de bestaande
  sjablonen, en niet als eigen knop ernaast: wie er een wil maken, is dan
  langsheen de lijst gepasseerd waar het antwoord misschien al stond. Dat is de
  hele rem; er komt geen tweede in de vorm van rechten.
- **Iedereen blijft elk sjabloon zien.** De post op een sjabloon blijft een
  label en wordt geen filter (zie § Sjablonen maakt Logistiek, niet de posten):
  een cantussjabloon van Feest past even goed voor Cultuur, en verbergen zou het
  onvindbaar maken voor wie het net nodig heeft. Dat maakt de lijst ook langer,
  en precies daarom staat de knop om er een bij te maken onderaan.
- **Externen zien geen evenementen en geen sjablonen.** De evenementkeuze en de
  sjabloonkeuze verdwijnen uit het formulier van een externe aanvrager, en de
  lijst van evenementen wordt hem nooit getoond. Ze zijn voor hem toch niet
  bruikbaar (hij hoort bij geen enkele groep), en de namen van de evenementen
  zijn werking van de kring die een externe niet hoeft te kennen.
- **De kleur van een chauffeur volgt uit zijn id, ze wordt niet ingesteld.** Het
  weekoverzicht kleurt elke rit naar de toegewezen chauffeur. Een vaste hash op
  een palet van tokens geeft dezelfde chauffeur altijd dezelfde kleur, zonder
  migratie en zonder een beheerscherm waar iemand kleuren moet gaan zitten
  kiezen. Het doel is onderscheiden wie wat rijdt, niet dat Jonas geel wil.

Eén ding hierboven vraagt nog een tweede terugdraaiing. **Een reservatielijn
krijgt toch een apart notitieveld voor het team** (`adminNote` naast `note`).
`UitleenReservationLine.note` was met opzet één veld, met als argument dat twee
notitievelden allebei half ingevuld raken. In de praktijk kwam het omgekeerde
naar boven: de aanvrager schrijft "liefst de zwarte" en het team schrijft "staat
al klaar bij het rek", en in één veld overschrijft de tweede de eerste zonder
dat iemand ziet dat er iets weg is. Wie wat schreef, moet zichtbaar zijn bij het
item; daarom twee velden met elk hun eigen label.

---

## Shiftpagina: alle shiften onder elkaar, per week een kop

`/shift` toont **alle shiften vanaf vandaag tot de laatste geplande**, per week
onder elkaar (oktober 2026). Er is geen weekkiezer meer en geen weekrooster.

- **Waarom geen weekkiezer.** Wie een shift zoekt, wil de komende weken overzien
  en kiezen wat in zijn agenda past. Met pijltjes per week zag je één week
  tegelijk, en een week zonder shiften was een doodlopende straat met een knop
  "Ga naar ...". Het weekrooster (zeven dagkolommen met een tijdsas) ging mee: een
  rooster kan niet zonder weekkiezer. Een botsing met je eigen shift staat nog
  altijd in de rij zelf ("Overlapt met je shift").
- **Elke week opent met een kop**: "Deze week", "Volgende week", daarna het
  weeknummer, met de datums eronder en rechts hoeveel shiften er zijn en bij
  hoeveel nog plaats is. Een haarlijn erboven scheidt de weken, en de haarlijn
  tussen de datumpins stopt aan het einde van elke week.
- **Deze week begint vandaag.** De dagen ervoor zijn voorbij; enkel een shift die
  gisteren begon en nog loopt, haalt haar dag terug (`groupShiftWeeks` in
  `components/shift/shiftWeeks.ts`).
- **Een week zonder shiften blijft staan** als stille regel ("Geen shiften in
  deze week."): een gat in de planning hoort zichtbaar te zijn. Met een
  postfilter valt ze weg, want daar zegt een lege week niets.
- **De weken staan als register bovenaan de rail**, met een gele markering op de
  week die je leest (dezelfde scroll-spy als de inhoudsopgave van een
  contentpagina) en één regel per week. Twee regels per week duwden in een druk
  semester "Mijn shiften" onder de rand van het scherm. Onder 980px, waar de rail
  boven de lijst staat, valt het register weg: de weekkoppen zeggen het al.
- Vier richtingen zijn naast elkaar bekeken (weekkop in de tijdlijn, de week in
  de marge zoals /praesidium, afwisselende weekbanden, een plakkende weekstrook
  met een stip per shift). De weekkop won: het kleinste verschil met de agenda die
  er al stond.

Verder vastgelegd:

- **De paginakop draagt enkel titel en ondertitel.** De weeknavigatie, de
  weergaveschakelaar (Week/Lijst) en de knop naar vandaag zijn weg.
- **Je eigen shiften staan in een rail náást het overzicht**, als een kantlijn-register.
  Bovenaan toont een gele attentiekaart de eerstvolgende geplande shift (of een
  rustige status wanneer er niets gepland staat). Een haarlijn met gele actieve
  indicator verbindt de komende shiften. Ze blijven zo in beeld terwijl je door de
  week scrolt, en een lege "Mijn shiften" kost geen halve pagina meer. Op smal
  scherm gaat de rail bóven het overzicht staan: wat jij vandaag moet doen, hoort
  niet onder andermans shiften te liggen.
- **Je eigen shiften staan óók in het overzicht zelf** (geel randje,
  "Ingeschreven"). De rail is je persoonlijke lijstje, het overzicht is de
  volledige planning; een week met een gat waar jouw shift hoort te staan, klopt
  niet.
- **De rail toont de stand van het academiejaar** (voltooide shiften + bonnetjes
  als 28px Geist Mono cijfers, zelfde telling als de admin-ranglijst: enkel shiften
  die al voorbij zijn, een lange shift per voltooid blok van twee uur; zie
  "Titels voor shiften"). Dat geeft de shiftranking een prominente plek op de
  publieke pagina en maakt van `/shift/history` een logische doorklik.
- **De postfilter zijn chips met tellers**, en enkel voor posten die in de lijst
  effectief voorkomen. De actieve filter kleurt VTK-geel. De oude `<select>` +
  datumveld + sorteerknop zijn weg: de weekkoppen vertellen al waar je zit, en
  chronologisch is de enige zinnige volgorde.
- **Plaatsen lezen als "Nog 1 plaats" of "Vol"**, niet als `5/6`. De exacte
  verhouding blijft in de tooltip en in het detailvenster staan.

### Klikken op een shift opent een detailvenster

Een klik op een rij in de lijst of op een shift in de rail opent hetzelfde
venster met alles over die shift, mét de knop Schrijf in / Uitschrijven erin. Inschrijven kost dus twee klikken. Dat is bewust: sinds een
shift een langere uitleg kan dragen (zie hieronder) valt er iets te lezen vóór je
intekent, en een blok dat je met één misklik inschrijft is daar te gevoelig voor.
Het venster sluit enkel wanneer de actie lukte; faalt ze (vol, overlap), dan blijft
het staan met de foutmelding als toast. In de lijst blijft de knop in de rij zelf
bestaan als snelle weg voor wie de shift al kent.

### `openToInternationals`: over de taal, niet over wie welkom is

De markering **"Internationals welcome!"** betekent: je kan deze shift doen
zónder Nederlands. Ze zegt niets over wie mag inschrijven, want dat mag iedereen.
Zo blijft ze bruikbaar voor de vraag die een international zich effectief stelt,
en leest een Nederlandstalige ze niet als "niet voor mij". De zin staat ook op de
Nederlandse site in het Engels: ze is gericht aan wie de rest van de pagina net
níét leest. Waarom het zonder Nederlands kan, staat in de tooltip en die is wel
vertaald.

De markering krijgt een eigen, blauwe pil, en die pil draagt haar tekst overal.
In de lijst stond er een tijd enkel een wereldbol met een screenreader-label
erachter: wie het icoon niet herkende, zag geen reden om zich in te schrijven, en
net die persoon is hier het publiek. Geel, groen en rood zijn op deze pagina
gereserveerd voor de vrije plaatsen; een taalmarkering in diezelfde kleuren zou
als een capaciteitsstatus lezen. Enkel in een roosterblok is er geen plaats voor
de pil; daar blijft het het wereldbol-icoon, met de tekst in de tooltip van het
blok en in het detailvenster.

### De beloning is een cijfer met muntjes, overal hetzelfde

Een bon is bij VTK fysiek een muntje, en dat muntje geldt ook voor een broodje;
een bier- of ticketsymbool zegt dus te weinig. De beloning staat daarom als
cijfer met twee muntjes ernaast, en niet als "3 drankbonnen". Het cijfer staat
náást de munt en niet erin, want een getal in een gevulde cirkel leest op het web
als een notificatiebadge. Het volledige label ("3 bonnetjes") blijft in de
tooltip en het aria-label staan.

Dat tekeningetje stond eerst enkel op de shiftkaartjes van de homepage, terwijl
de lijst op /shift een ticket-icoontje met tekst gebruikte: twee tekens voor
precies hetzelfde ding, op twee pagina's die naar elkaar linken. Het is nu één
component (`components/shift/RewardCoins.tsx`) met zijn CSS in
`shift-board.css`, dat de homepageband ook al laadt. Een shift zonder beloning
toont niets, ook in de lijst; "0 bonnetjes" is geen informatie.

### `instructions`: de lange uitleg, apart van `description`

Een shift heeft twee teksten met een verschillende rol:

- `description` blijft de **korte regel** ("Tapshift donderdagavond"), bovenaan het
  detailvenster.
- `instructions` is de **lange uitleg in Markdown**: wat je moet doen, waar je je
  meldt, wat je mag verwachten. Niet ingevuld betekent dat het blok gewoon niet
  verschijnt; er komt dus nooit een leeg kopje op de pagina.

Cudi-shiften krijgen deze twee velden niet mee uit de spiegeling: cudi kent ze
niet, en de mirror-update raakt enkel de velden die ze zelf stuurt. Een
verantwoordelijke die de uitleg op de main site invult, ziet die dus niet
overschreven worden bij de volgende sync.

### Wie er al ingeschreven is

Het detailvenster toont onder de gegevens **wie er al ingeschreven is**, in de
volgorde waarin ze zich inschreven, met "(jij)" achter je eigen naam. Een shift
doe je samen: wie een tapshift overweegt, wil weten met wie hij achter de toog
staat. Dat is bewust anders dan de ster bij een evenement, waarvan de teller geen
namen draagt: een ster belooft niets, een inschrijving voor een shift wel.

- **Enkel de naam, geen profielfoto.** "Mijn account" zegt bij de foto dat ze
  verschijnt als je op het praesidium of bij een POC zit; een lijst van shifters
  valt daar niet onder. Wie hier foto's wil, past eerst die belofte aan. In de
  plaats staat een cirkel met de initiaal, geel voor jezelf.
- **De lijst draagt niets anders dan de naam.** Ze komt als `roster` mee met
  `GET /api/shift` en `GET /api/shift/register` (`lib/shift/roster.ts`): geen
  e-mail, geen r-nummer, en in `/api/shift` ook geen user-id's.
- **Enkel in het venster, niet in de rij of het roosterblok.** Het overzicht dient
  om een moment te kiezen; namen in elke rij maken een week onleesbaar. Wie meer
  wil weten over één shift, opent ze.
- **Elk ingelogd lid ziet de lijst**, net zoals iedereen de shiften zelf ziet.
  Gewiste accounts staan er nooit in: `eraseUserData` verwijdert hun
  inschrijvingen, dus de namen en de teller van bezette plaatsen lopen gelijk.

---

## Cursusdienst-shiften op de main site (brug met cudi.vtk.be)

De cursusdienst-shiften worden **aangemaakt op cudi.vtk.be** (gegenereerd uit de
openingsuren-instances), maar leden schrijven zich **enkel op de main site** in.
De cudi-shiftpagina voor studenten gaat uit (`settings.useShifts`); cudi houdt
enkel nog de admin-authoring en zijn roster-/verantwoordelijke-views.

### Waarom een brug i.p.v. federatie

Er was een keuze: cursusdienst-shiften als een aparte, gefedereerde sectie tonen
(cudi blijft de enige eigenaar, main site is puur een client), óf ze **volwaardig
native** maken. VTK koos native: ze moeten meetellen voor de **shift-ranking** én
de **reward-payout**, en die draaien op de eigen tabellen van de main site
(`ranking` groepeert `ShiftParticipant` per `Shift.post`, `reward` sommeert
`Shift.reward`). Native meetellen kan dus enkel als elke cursusdienst-shift een
echte `Shift`-rij op de main site is en de inschrijving een echte
`ShiftParticipant`. Daarom een **twee-weg-brug**:

- **Definities cudi → main:** bij aanmaken/wijzigen/verwijderen van een
  cursusdienst-shift spiegelt cudi de shift naar een `Shift`-rij op de main site
  (gemarkeerd met zijn cudi-herkomst, zodat main-admins ze niet manueel bewerken
  en de spiegeling idempotent is). Zo verschijnt elke cudi-wijziging meteen op de
  main site.
- **Inschrijven native op main:** leden (de)registreren via de bestaande
  main-flow (`/shift` + `app/api/shift/register`), dus overlap-check,
  24u-uitschrijflock + bedenktijd, ranking, reward en history werken ongewijzigd.
- **Roster main → cudi:** elke (de)registratie wordt teruggeduwd naar cudi's
  `ShiftRegistration` zodat de cursusdienst-verantwoordelijken hun roster op cudi
  houden.

### Wat een sync achterlaat

De spiegeling schrijft naar het **adminlogboek** (`/admin/it/logboek`), op naam van
"Systeem" onder `Cursusdienst-shiften (cudi)`. Bewust niet naar de containerlog:
die is enkel via de server te bereiken en wordt nergens verzameld, dus wat daar in
staat leest niemand op het moment dat het nodig is.

- **Een afgekeurde payload zegt wát er scheelde**, tot op de shift:
  `shifts[7] (cudi-412): startTime is geen geldige ISO-datum`. Die reden gaat ook
  mee in het 400-antwoord, want cudi logt zijn eigen kant en heeft niets aan een
  reden die enkel wij kennen.
- **Bij een prune staat erbij wélke shiften verdwenen** (`sourceId@starttijd`,
  afgekapt na twaalf). "Er zijn er zeven weg" volstaat niet om ze terug te zetten
  wanneer cudi een halve set stuurde. Een lege set is geldig (er kunnen echt geen
  komende shiften meer zijn) maar prunet alles vanaf de cutoff, en dat is ook net
  hoe een half mislukte generatie aan de cudi-kant eruitziet; vandaar dat de regel
  de namen bevat.
- **Een geslaagde routine-sync komt er niet in.** Cudi stuurt de volledige set bij
  élke wijziging aan zijn kant, dus één reeks gegenereerde shiften levert al
  tientallen syncs op. Die zouden het logboek verzuipen, en na dertig dagen
  (`AUDIT_RETENTION_DAYS`) staan ze er toch niet meer.
- **Een geweigerd token evenmin.** Het endpoint is onbeschermd bereikbaar, dus wie
  het adres kent zou het logboek kunnen volspammen. De aanroeper krijgt zijn 401.
- Een **onverwachte fout** gaat naar Sentry met de stacktrace (`console.error` +
  `captureException`, zoals overal); het logboek krijgt de leesbare versie en de
  melding dat de transactie is teruggedraaid.
- Er gaan **geen persoonsgegevens** in: een payload bevat enkel shiftdefinities.
  Inschrijvingen lopen langs de gewone main-flow en staan hier los van.

### Reward: 1 bonnetje per begonnen uur

Een cursusdienst-shift is **1 bonnetje per begonnen uur** waard, dus
`reward = ⌈(eindtijd − starttijd) / 1u⌉`:

- 1u00 → 1, 1u30 → 2, 2u00 → 2, 2u01 → 3.

Deze regel wordt **berekend bij het spiegelen** (de producer zet `Shift.reward`);
centraliseer hem in één helper zodat hij op één plek aanpasbaar is. De reward
wordt **verbruikt** in `apps/web/app/api/shift/reward/route.ts`. Per deelname
houdt `ShiftParticipant.rewardPaid` exact bij hoeveel bonnetjes al toegekend of
digitaal gebruikt zijn; daardoor kan een beheerder bijvoorbeeld 10 van 12
openstaande bonnetjes uitbetalen, altijd in hele bonnetjes. De afhaalbalie kan
openstaande bonnetjes atomair afboeken voor een broodje, per half naar de prijs
(zie "Afsluiten, verwijderen en te weinig broodjes" bij Theokot), en schrijft
daarvoor een auditrij in `TheokotVoucherRedemption`. Wil je de waardering wijzigen, pas dan de
spiegel-helper aan; de saldo- en auditlogica blijft gelijk.

### Post: de groepscode `CURSUSDIENST`

Gemirrorde shiften krijgen `Shift.post = "CURSUSDIENST"`: dezelfde groepscode als
de cursusdienstshiften die op de main site zelf aangemaakt worden, zodat ze samen
onder één post vallen, op `/shift` en in de ranking. De post wordt **gezet bij het
spiegelen** (zelfde producer/helper als de reward, `CURSUSDIENST_SHIFT_POST`) en
**verbruikt** in `apps/web/app/api/shift/ranking/route.ts` (groepeert per
`shift.post`; leeg valt onder `GEEN`). De naam die je ziet, komt uit
`lib/shift/postNames.ts`.

Tot 2026-10-06 stond hier de naam `"Cursusdienst"` in plaats van de code. Sinds
`/shift` codes omzet naar namen, toonde de pagina daardoor twee posten
"Cursusdienst" naast elkaar (de code, vertaald, en de naam, onvertaald), en telde de
ranking ze apart. Migratie `20261006120000_cudi_shift_post_code` zet de voorbije
gespiegelde shiften om; de komende zet de eerstvolgende sync van cudi recht, omdat
de upsert `post` telkens opnieuw schrijft.

### Inschrijven blokkeert bij een cudi-storing (bewust)

Inschrijven/uitschrijven op de main site handelt de cudi-registratie **blokkerend**
af (`apps/web/lib/cudiRegistrationSync.ts` + de shift-register-route): een
inschrijving slaagt enkel als cudi ze ook registreert, anders wordt de native
`ShiftParticipant` teruggedraaid en krijgt het lid een foutmelding. Zo blijven de
main-roster en de cudi-roster strikt consistent. De capaciteit wordt op de main
site afgedwongen (`maxParticipants`); cudi is een tweede gate + de roster voor de
verantwoordelijken. Een vangnet-reconcile (`/api/integrations/cudi/sync-registrations`,
voor een cron) zet zeldzame randgevallen alsnog gelijk.

### Volledig opt-in (uit by default)

De hele shift-brug staat **uit** tot je het gedeelde secret zet (`CUDI_SYNC_SECRET`
op de main site, gelijk aan `MAIN_SITE_SHIFT_SYNC_SECRET` op cudi). Zonder secret:
cudi spiegelt niets, het spiegel-endpoint weigert alles (401), er bestaan dus geen
`sourceSystem = "cudi"`-shiften, en de inschrijfflow doet geen enkele cudi-call
(gedraagt zich exact zoals vroeger). De migratie voegt enkel twee nullable kolommen
toe en verandert op zich niets.

### Roster-autoriteit ligt op de main site

Zodra de brug aanstaat, is de main site de autoriteit voor de inschrijvingen: een
reconcile duwt de main-roster naar cudi en **pruned** cudi-registraties die de main
site niet kent. Cudi-side roster-bewerkingen voor cursusdienst-shiften (bv.
`adminAddShiftRegistration`) worden dus door de volgende reconcile overschreven;
roster-beheer hoort daarom op de main site te gebeuren. Daarom zet cudi ook zijn
student-shiftpagina uit (fase 4); de admin-authoring van de shiften zelf blijft.

---

## Toegang tot externe applicaties (SSO)

VTK is OAuth2-provider: applicaties laten leden aanmelden met hun VTK-account.
Wie waar binnen mag, is een kringkeuze en geen technisch detail.

### Twee soorten applicaties

- **Open** (bv. de cudi-tool): elk lid met een VTK-account kan aanmelden.
  Permissies bepalen enkel wat iemand er *méér* mag; wie in het praesidium zit of
  cudiwerker is, krijgt verhoogde rechten, de rest kan gewoon binnen.
- **Beperkt** (bv. de interne wiki): enkel wie er expliciet toegang toe kreeg,
  raakt binnen. Iedereen anders wordt geweigerd tijdens het aanmelden en landt op
  een pagina die uitlegt waarom.

De blokkade zit in de aanmeldflow bij VTK, niet in de applicatie zelf. Een app
die zelf moet controleren of je binnen mag, vergeet dat ooit; en dan staat de
deur open zonder dat iemand het merkt.

### Een applicatie kan een KU Leuven-login of een student vragen

Los van open of beperkt kan een applicatie vragen hoe iemand bij de KU Leuven
bekend is (`OauthClient.kulRequirement`, op /admin/sso onder "KU Leuven-login"):

- **Gekoppeld**: het VTK-account hangt aan een KU Leuven-login. Studenten en
  personeel allebei; een account met enkel een wachtwoord raakt niet binnen.
- **Enkel studenten**: de laatste KU Leuven-login was een **r-nummer met een
  adres op student.kuleuven.be**. Personeel en proffen hebben een u-nummer en
  een adres op kuleuven.be en vallen dus af. Dit is de stand voor Burgieclan:
  het cursusmateriaal is er voor studenten, niet voor wie aan de KU Leuven
  werkt.

Wat we bewust aanvaarden:

- **Een doctoraatsonderzoeker die met een r-nummer inlogt, raakt binnen.** Aan
  het account en het adres is die niet van een andere student te onderscheiden.
  Dat kan pas met de opleidingscode die KU Leuven meestuurt (`KULopl`), en
  welke codes doctoraatsopleidingen zijn, weten we (nog) niet.
- **De status geldt tot de volgende KU Leuven-login.** Wie afstudeert en daarna
  enkel nog met een wachtwoord aanmeldt, blijft student tot een volgende login
  via KU Leuven. Een vervaldatum zou elke student die met een
  wachtwoord werkt elk jaar opnieuw via KU Leuven laten aanmelden.
- **Wie koppelde vóór deze controle bestond, is "niet gecontroleerd" en niet
  "geen student".** Die krijgt bij de eerste poging een knop om eenmaal via
  KU Leuven aan te melden en gaat daarna meteen verder. Er is niets te
  backfillen: het adres van de KU Leuven-login stond nergens bewaard.

### Toegang is een permissie, geen rol

Een beperkte applicatie heeft één speciale permissie, `<namespace>.access`, die
niets anders doet dan toegang verlenen. Ze wordt automatisch aangemaakt zodra je
een applicatie beperkt zet.

Toekennen gebeurt via de gewone weg: aan een VTK-rol, aan een post, of
rechtstreeks aan één lid. Maar wat de applicatie te horen krijgt, is enkel de
lijst permissiecodes; **niet** onze rollen, posten of interne permissies. Zo
schrijft een externe app onze postenstructuur niet in zijn code, en breekt hij
niet wanneer wij een post hernoemen.

**Via een rol is de normale weg.** Dat is niet enkel een aanbeveling: een rol
wordt beheerd op het rollenscherm, volgt het werkingsjaar, en overleeft het
vertrek van één persoon. Daarom staat een beperkte applicatie waaraan geen
enkele rol toegang geeft in "Aandacht vereist", ook wanneer er wel losse
toekenningen aan personen bestaan; die app werkt vandaag, maar valt stil zodra
die ene persoon vertrekt.

### Wie mag toekennen

Het **vocabulaire** definiëren (welke codes bestaan er, en is de app beperkt)
hoort bij de SSO-beheerder: dat is een technische beslissing over de integratie.

Het **toekennen** van bestaande codes aan een rol kan iedereen die rollen
beheert, vanaf het rollenscherm onder "Externe apps". Wie een post of werkgroep
runt, moet toegang tot de tools van die post kunnen regelen zonder daarvoor
SSO-beheerder te worden. Dat is ook geen verruiming: wie rollen beheert, kan
sowieso al élk VTK-recht aan een rol hangen.

Let op: een andere permissie van dezelfde applicatie hebben (`wiki.read`) geeft
géén toegang. Dat onderscheid is de reden dat `access` apart bestaat: je kan
iemand alvast rechten geven zonder hem al binnen te laten.

### Wat op 15 juli reset en wat niet

- Toekenningen **via een rol of een post** volgen het werkingsjaar en resetten
  dus mee op 15 juli. Dat is het punt van via een rol toekennen: wie de post
  verlaat, verliest de toegang vanzelf.
- **Rechtstreekse** toekenningen aan één lid blijven staan tot ze ingetrokken
  worden. De persoon die een integratie onderhoudt, is geen werkingsjaar-begrip,
  en elke externe toepassing 's nachts leegmaken is een storing die niemand zag
  aankomen. Wat wél tijdelijk is, krijgt een vervaldatum mee.

### De faalwijze om te kennen

Een applicatie beperkt zetten en vergeten de toegangspermissie toe te kennen,
sluit iedereen buiten, inclusief degene die de knop omzette. Daarom drie
vangnetten: de permissie wordt automatisch aangemaakt, het scherm waarschuwt
vooraf wanneer nog niemand ze heeft, en zo'n applicatie komt in "Aandacht
vereist" op /admin/sso.

## Beheerschermen van een post in het accountmenu

Drie posten beheren hun werking op een site die niet deze site is: Logistiek de
uitleendienst, Bedrijvenrelaties de career-site, Cursusdienst de cudi-tool. Wie
daar moet zijn, vond die adressen tot nu toe enkel door ze te kennen. Ze hangen
daarom in het accountmenu onder de avatar, meteen na "Admin": dat is waar iemand
kijkt die "naar het beheer" wil, en het is ook de enige plaats op de site die al
per persoon verschilt.

- **Ze staan niet in de publieke navigatie.** Het zijn interne ingangen voor een
  handvol leden; een menu-item dat voor 99% van de bezoekers een 403 is, hoort
  niet in de hoofdnavigatie.
- **De namen blijven onvertaald**: "Logistiek Beheer", "Career Admin", "Cudi
  Admin". Dat zijn de namen van de tools zelf, niet een stuk sitecopy.
- **Alle drie hangen ze aan het lidmaatschap van de post**, niet aan een
  permissie. Voor career en cudi kan het niet anders: die apps kennen onze
  permissies niet en beslissen op hun eigen SSO-codes. Voor logistiek bestaat
  `logistiek.manage` wél, en dat is exact wat het beheer daarginds controleert,
  maar die permissie zit ook bij superadmins en bij rollen buiten de post. Die
  mensen openen het uitleenbeheer nooit, en dan is het menu-item enkel ruimte die
  iets nuttigers had kunnen tonen. Het accountmenu is kort: wat er staat, moet
  ergens over gaan.
- De prijs is dat het menu-item en de echte toegangscontrole uit elkaar kunnen
  lopen. Iemand met `logistiek.manage` buiten de post moet het adres kennen (of
  via /admin gaan), en een lid van Bedrijvenrelaties zonder beheerrechten op
  career.vtk.be ziet de link wel en botst daar op hun scherm. Dat is bewust: het
  alternatief is hun rechtenmodel bij ons dupliceren, en dat verloopt stil zodra
  zij iets wijzigen.
- **Enkel logistiek volgt de omgeving.** Die app is van ons en draait ook op
  `logistiek.dev.vtk.be`, dus het adres komt uit `LOGISTIEK_PUBLIC_URL`, dezelfde
  variabele die de zoekresultaten al gebruiken. Staat ze niet ingesteld, dan
  verschijnt het item niet. Career en cudi hebben geen testomgeving en staan als
  vast adres in de code.

**Waarom geen dashboardtegel per post?** Die bestaan (zie hieronder) en zouden
dit ook kunnen. Maar een dashboardtegel woont op /admin: je moet er al zijn om ze
te zien, en precies dat is de stap die deze drie posten wilden overslaan. De
tegels blijven voor wat een post zelf toevoegt; deze drie zijn vaste onderdelen
van onze eigen werking.

## Dashboardtegels (snelkoppelingen op /admin)

Het dashboard opent met een raster snelkoppelingen naar de externe tools die een
post dagelijks nodig heeft: de drive, de wiki, een repository, de printbestellingen.
Er zijn drie soorten, en dat onderscheid is de kern van de feature.

- **Voor iedereen (GLOBAL).** Beheerders met `dashboard.manage` zetten deze op
  /admin/dashboard-tiles; elk ingelogd lid ziet ze. Dit recht geeft geen beheer
  over posttegels.
- **Per post of werkgroep (GROUP).** Leden met `dashboard.manageOwn` beheren
  enkel de tegels van hun eigen post(en). Enkel leden van die groep zien ze. Wie
  in drie posten zit, krijgt dus drie extra reeksen.
- **Van jou (USER).** Elk lid mag eigen tegels maken. Die zijn persoonlijk en
  komen op niemand anders zijn dashboard.

Bij de opsplitsing kregen rollen die het vroegere gecombineerde
`dashboard.manage` hadden eenmalig ook `dashboard.manageOwn`. Zo behouden hun
leden bij de uitrol het beheer over de eigen post; daarna zijn beide rechten
onafhankelijk aan- en uitvinkbaar in het rollenbeheer.

Vastgelegde keuzes:

- **De tegels staan gegroepeerd onder een kop per herkomst**, niet in één plat
  raster. In één raster kon je niet zien welke snelkoppeling van welke post kwam,
  en dat is precies wat je wil weten voor je ze aan een collega doorgeeft ("die
  staat er alleen voor IT"). De kop noemt de post bij naam; een post zonder
  tegels krijgt geen lege sectie.
- **Slepen herschikt binnen één sectie.** Een volgorde tussen jouw tegel en die
  van IT bestaat niet: de secties worden toch opnieuw gegroepeerd, dus een tegel
  naar een andere sectie slepen zou terugspringen.
- **Een lid mag een gedeelde tegel voor zichzelf aanpassen of verbergen**, maar
  ze nooit voor anderen wijzigen. De aanpassing leeft in `UserDashboardTilePref`
  en is met één klik terug te zetten. Verbergen is geen verwijderen: zet een
  beheerder er later een andere URL op, dan krijg je die wel.
- **Een tegel toont een pictogram uit een gecureerde set, of een eigen logo.**
  Het logo is er voor tools met een sterk merk (een GitHub- of Notion-logo herken
  je sneller dan een generiek icoon). Het pictogram blijft bewaard zolang er een
  logo staat: haal je het logo weg, dan valt de tegel terug op het pictogram in
  plaats van leeg te worden.
- **Elk lid mag een tegellogo uploaden**, ook zonder uploadpermissie. Wie een
  persoonlijke tegel mag maken, moet ze ook kunnen afwerken. De upload is daarom
  apart gehouden (`kind=tile`): maximaal 2 MB, herschaald naar 128px, en onder een
  eigen `tiles/`-prefix zodat de tegel-actions een key van elders weigeren.

## Twee betaalwijzen, en welke bovenaan staat hangt aan de taal

Naast Mollie kan een koper rechtstreeks met Bancontact betalen (Bancontact Pro,
een eigen merchantcontract; dat heette tot 2026 Payconiq by Bancontact). Dat is
voor de kring goedkoper per transactie, dus we willen het zoveel mogelijk
gebruikt zien; het werkt alleen niet voor wie geen Belgische bankapp heeft.

- **De taal bepaalt de volgorde, niet de keuze.** Op de Nederlandse
  bestelpagina staat Bancontact groot bovenaan met Mollie als kleine regel
  eronder. Op de Engelse staat Mollie eerst, met Bancontact er even groot onder.
  De reden voor dat verschil: een internationale student kan niet met Bancontact
  betalen en moet niet eerst langs een knop die voor hem niet werkt, maar een
  Belgische student die de site in het Engels leest, moet Bancontact nog altijd
  even goed zien staan. Vandaar dat Bancontact daar zakt maar niet krimpt.
- **De taal is een aanwijzing, geen vaststelling.** We weten niet wie Belg is en
  vragen het ook niet. Elke betaalwijze blijft in beide talen volledig
  bruikbaar; de volgorde is het enige verschil.
- **Bij één geconfigureerde betaalwijze is er geen keuzescherm.** Dan gaat de
  koper meteen door naar de provider, precies zoals voordien. Een scherm met één
  knop is een klik zonder keuze.
- **Er staat nooit meer dan één betaling tegelijk open.** Kiest een koper na een
  afgebroken poging de andere betaalwijze, dan wordt de eerste checkout eerst bij
  de provider afgesloten en pas daarna een nieuwe gemaakt. Blijkt bij dat
  afsluiten dat er net betaald is, dan worden de tickets alsnog uitgegeven en
  start er geen tweede betaling. Zonder die regel kan iemand twee keer betalen
  voor dezelfde bestelling.
- **Een mislukte betaalwijze laat de bestelling staan.** De reservatie blijft
  lopen zodat de koper de andere kan proberen; enkel bij de allereerste aankoop
  valt de bestelling weg wanneer de provider ze definitief weigert.
- **De Bancontact-betaalpagina is van ons.** De provider levert geen gehoste
  checkout maar een deeplink, dus tonen we zelf een QR en een app-knop op
  `/tickets/bestelling/<id>/bancontact`. QR en knop staan er allebei, altijd:
  betalen op een laptop met de app op je telefoon is hier het normale geval.
- **Terugbetalen gebeurt met de hand, met een overschrijving.** Het refund-product
  zit niet in ons merchantcontract. Het beheer toont bij een Bancontact-bestelling
  daarom geen knop "Terugbetaling starten" (die bestaat enkel voor Mollie) maar
  "Met de hand terugbetalen": het rekeningnummer en de rekeninghouder van de
  koper, een kopieerknop, en daaronder "Markeer als terugbetaald". Dat laatste
  stort niets terug; het trekt de gekozen tickets in, geeft hun plaatsen vrij en
  boekt de terugbetaling als geslaagd (`requestTicketRefund` met `manual: true`).
  De server weigert het andersom ook: een API-terugbetaling op een
  Bancontact-betaling geeft `REFUND_MANUAL_ONLY`, ook als
  `BANCONTACT_REFUNDS_ENABLED` aan staat, en een manuele op een Mollie-betaling
  `REFUND_NOT_MANUAL`.
  - **Het rekeningnummer komt van Bancontact zelf**
    (`GET /v3/payments/{id}/debtor/refundIban`), niet van de koper: dat is de
    rekening waarvan echt betaald werd, en niemand moet het achteraf vragen. De
    webhook haalt het na elke geslaagde betaling op (na het antwoord, met
    `after()`) en bewaart het op `TicketPayment.refundIban`. Voor oudere
    betalingen, of wanneer dat mislukte, staat er een knop "Rekeningnummer
    ophalen".
  - **De API-sleutel moet de bevoegdheid `MERCHANT_REFUND` dragen.** Zonder die
    bevoegdheid antwoordt Bancontact 401/403 en zegt de toast precies dat. Er hoeft
    aan hun kant niets geactiveerd te worden: er gaat geen geld langs hen.
  - Wie zijn account wist, verliest ook dat rekeningnummer op zijn betalingen.
- **De mededeling zegt hoeveel tickets, en dan waarvoor.** Wat de koper in zijn
  app leest, is `PQ <betaalcode> <onze bestelreferentie> <onze omschrijving>`.
  De code en de referentie zijn ruis voor hem, dus de omschrijving is de enige
  plek waar staat wát hij koopt; die was de kale eventnaam en dus in de praktijk
  een los woord. Nu is het "2 tickets Galabal van de Ingenieur".
  - **Het aantal staat vooraan** omdat enkel de eerste 35 tekens de mededeling op
    het rekeninguittreksel halen. "2 tickets Galabal van de Ingenieur" past daar
    net volledig in en zegt maanden later nog iets; zet je de eventnaam eerst,
    dan valt bij een lange naam net het woord "tickets" weg, en dat is het enige
    dat een VTK-afschrijving van een andere onderscheidt.
  - Er staat bewust geen "VTK" in: de naam van de kring staat er al als
    begunstigde boven, en die tekens gaan af van de 35.
  - Tekens buiten de SEPA-set worden vervangen door een spatie. Een eventnaam
    wordt door een lid ingetikt, en een emoji of ampersand erin laat de provider
    de hele betaling weigeren. Liever een mededeling zonder dat teken dan een
    evenement waarvoor niemand kan betalen.
- **Een vervallen QR wordt vervangen op een klik, niet vanzelf.** De betaling bij
  de provider leeft twee minuten, de reservatie een half uur. Wie intussen zijn
  telefoon zoekt, komt dus terug bij een QR die niets meer doet. De pagina telt af
  op de vervaldatum die de provider zelf meegeeft (niet op een eigen getal, want
  die termijn hangt aan het contract) en zet er dan "deze QR-code is vervallen"
  met een knop voor een nieuwe.
  - **Waarom niet automatisch verversen?** Een nieuwe betaling annuleert de
    vorige. Wie op dat moment net aan het bevestigen is in zijn app, zou dat onder
    zijn handen zien wegvallen. `startOrderPayment` vraagt de vorige eerst op bij
    de provider, dus een betaling die toch doorging levert alsnog tickets; maar
    dat is een vangnet, geen reden om het risico elke twee minuten te nemen.
  - **Waarom geen tikkende klok?** Een aftelling van twee minuten naast een QR
    jaagt vooral op. De koper heeft aan "vervallen" genoeg om te weten wat hij
    moet doen, en de melding komt pas wanneer er echt iets te doen is.
  - De tekst zegt er expliciet bij dat de tickets nog klaarstaan. Zonder die zin
    leest een vervallen QR als een mislukte bestelling, en dat is ze niet.
  - **Die belofte klopt nu ook.** Tot oktober 2026 liet de webhook de hele
    bestelling vallen zodra de QR verliep, en was de plaats na twee minuten weg.
    Een mislukte of vervallen poging sluit nu enkel die poging; de bestelling
    houdt haar plaatsen tot de reservatie afloopt.
  - **Het gevolg: wie afhaakt, houdt zijn plaats tot het einde van de
    reservatie bezet**, niet twee minuten. Bij een verkoop die in minuten
    uitverkoopt, komen die plaatsen dus pas later terug in de verkoop. Dat is
    bewust: wie traag bevestigt, mag zijn plaats niet verliezen aan wie sneller
    klikt. Wil je dat voor een rush korter, verkort dan de reservatie
    (`TICKETING_RESERVATION_MINUTES`), niet de levensduur van een bestelling na
    één mislukte QR.
  - **Met maar één betaalwijze staat er dan een knop om opnieuw te betalen.**
    Zolang er een betaling loopt, wacht de bestelpagina op de provider; loopt
    er geen meer, dan staat die ene betaalwijze er als knop. Zonder die knop
    bleef wie op de betaalpagina van Mollie annuleerde een halfuur op "We
    verwerken je betaling" staan, met zijn plaatsen vast, en moest hij opnieuw
    bestellen; na drie open bestellingen mag dat niet meer.
- **Een betaling die de koper al geopend heeft, annuleren we nooit.** Heeft hij
  de QR gescand of staat zijn bank te bevestigen, en kiest hij intussen op de
  bestelpagina opnieuw een betaalwijze, dan krijgt hij de vraag om die betaling
  eerst af te ronden of te laten vervallen (bij Bancontact na twee minuten; een
  Mollie-betaling die bij de bank ligt, kan langer openstaan, en daar beloven we
  dus geen duur). Annuleren
  gaf hem in zijn app "betaling mislukt". De bestelpagina toont een lopende QR
  bovendien eerst ("Terug naar je QR-code"), met de keuze eronder: wie daar
  landt, zoekt meestal de betaling die hij al bezig was.

## Een betaling na het vervallen van de bestelling

Een koper kan bevestigen in zijn app net nadat zijn reservatie afliep. Dan
geven we de tickets **alsnog uit zolang er plaats is**: hij betaalde voor een
plaats die hem een halfuur beloofd was, en de enige reden om te weigeren is dat
die plaats intussen weg is.

- **Geen plaats meer, of het event is voorbij of geannuleerd: terugbetalen, met
  de hand.** De betaling wordt apart gezet (`setAside` `NEEDS_REFUND`), het
  auditlog krijgt `PAYMENT_NEEDS_REFUND`, en Sentry slaat alarm. Er wordt niets
  automatisch terugbetaald: Bancontact heeft standaard geen refund-API, en een
  organisator kan zo'n koper ook nog een plaats geven in plaats van zijn geld.
- **Het beheer ziet het, niet enkel Sentry.** De bestellingen van het event
  tonen bovenaan een melding zolang er zo'n betaling wacht, met een badge bij de
  bestelling en een filter "Terug te betalen". Wie terugbetaalde, vinkt het daar
  af ("Markeer als terugbetaald"); dat betaalt zelf niets terug. Een betaling
  die apart staat, levert daarna nooit meer tickets op, ook niet wanneer de
  provider ze opnieuw meldt.
- **Een tweede geslaagde betaling voor een bestelling die al betaald is**, gaat
  dezelfde weg: één set tickets, de tweede betaling gemarkeerd om terug te
  betalen.
- Voorheen werd zo'n betaling bij elke poging geweigerd en wist niemand het. Zo
  betaalde iemand op 8 oktober 2026 voor de Eersteplaatscantus zonder ticket.

## Eén centrale pagina met ticketvoorwaarden

De algemene verkoopvoorwaarden horen bij VTK als verkoper, niet bij één
ticketevent. Elk evenement naar een eigen URL laten verwijzen leverde verschillende
versies, dode links en vergeten velden op. Daarom gebruikt elke ticketshop dezelfde
vaste publieke pagina op `/tickets/voorwaarden`.

- **De inhoud staat in één `Setting` onder `tickets.terms`.** Een beheerder met
  `tickets.manageAll` bewerkt de Nederlandse en Engelse Markdown en de versie via
  Admin -> Tickets -> Voorwaarden. Eventbeheerders kunnen de pagina bekijken, maar
  wijzigen niet stil de voorwaarden voor alle andere organisatoren.
- **De fallback is de bestaande VTK-pagina.** Zolang niemand de nieuwe instelling
  heeft opgeslagen, toont de route de voorwaarden uit de vroegere pagina
  `algemene-voorwaarden-ticketverkoop`, inclusief de Engelse vertaling en
  versiedatum 23 november 2025. De verhuis begint daardoor nooit met een lege
  juridische pagina.
- **Een bestelling bewaart de aanvaarde versie.** De order verwijst niet naar de
  actuele tekst, want die kan later wijzigen. Bij checkout wordt de centrale
  versiewaarde op `TicketOrder.termsVersion` gekopieerd, naast het tijdstip van
  aanvaarding.
- **De koper is standaard de eerste aanwezige.** Bij een ingelogde bestelling
  worden naam en e-mail van het profiel in het eerste ticket ingevuld. Extra
  tickets blijven leeg, zodat de gegevens van vrienden niet per ongeluk die van
  de koper overnemen.

## Apple/Google Wallet-tickets

Naast de A4-PDF (`apps/web/lib/ticketing/pdf.ts`) kan een ticket ook als Apple- of
Google Wallet-pass gedownload worden, in hetzelfde ontwerp (kleuren, logo) als de
PDF. Code in `apps/web/lib/ticketing/wallet/`.

- **Twee providers naast elkaar: "direct" en walletwallet.dev.** Een geldige Apple
  Wallet-pass moet ondertekend zijn met een certificaat dat uiteindelijk naar Apple
  herleidt; daar is geen weg omheen. "Direct" betekent: VTK's eigen Apple Developer
  Program-account (99$/jaar) en Pass Type ID-certificaat, zelf ondertekend met
  `passkit-generator`. Zolang dat er niet is (of bewust niet de moeite waard wordt
  geacht), kan `WALLET_WALLETWALLET_API_KEY` gezet worden: een third-party API die
  zelf al zo'n certificaat heeft en passes namens hen uitgeeft. Dat kost geen eigen
  Apple-account, maar wel een terugkerend SaaS-abonnement (gratis tot 1000
  passes/maand, nadien betalend) en de pass wordt technisch uitgegeven via hún
  identiteit, niet die van VTK. Staat een direct-config voor een platform (Apple of
  Google) klaar, dan wint die per platform altijd van walletwallet.dev
  (`apps/web/lib/ticketing/wallet/index.ts`): vol eigenaarschap gaat voor wanneer het
  er is.
- **Sinds november 2026 heeft VTK dat eigen Apple-account**, en gaat Apple
  direct. walletwallet.dev blijft voor Google Wallet, tot er een eigen Google
  Wallet Issuer-account is. Hoe het certificaat jaarlijks vernieuwd wordt, staat
  in `docs/ticketing.md`, "Apple Wallet".
- **Op de bestelpagina staat het officiële badge van Apple, enkel op een iPhone,
  iPad of Mac.** Apple verbiedt een eigen versie van het badge, en ook een
  rand, schaduw of hover-effect erop; de bestanden komen uit Apple's
  badgepakket (`public/wallet/`, Nederlands en Engels, onder Apple's licentie
  voor dat badge). Op Android of Windows levert het badge enkel een bestand op
  waar niets mee te doen valt, dus daar staat het er niet. Apple stelt
  instructies voor om de pagina op een iPhone te openen, maar dat is tekst bij
  elk ticket voor een knop die je daar niet nodig hebt. De server beslist uit de
  user-agent (`canAddToAppleWallet`), zodat het badge niet na het laden
  verschijnt of verdwijnt. De knop voor Google Wallet blijft verborgen
  (`SHOW_GOOGLE_WALLET_BUTTON` in `TicketPass.tsx`) tot die weg getest is; in
  de bevestigingsmail staat ze wel.
- **Op het gratis plan van walletwallet.dev gaan enkel gratis velden mee.**
  Kleur, logo, strip en locatie zijn Pro, en het gratis plan negeert zo'n veld
  niet maar weigert de hele pas. In oktober 2026 ging zo elke wallet-pas
  verloren, omdat de kleur altijd meeging. Die velden gaan enkel mee met
  `WALLET_WALLETWALLET_PRO=true`. Let ook op het quotum van 1000 passes per
  maand: één uitverkochte cantus is er al 240.
- **Elke knop verschijnt pas als de bijhorende config compleet is** (zie
  `.env.example`). Geen halfwerkende "Voeg toe aan Wallet"-knop die daarna een
  foutmelding geeft: ontbreekt de configuratie, dan bestaat de knop gewoon niet, net
  als de ticketmail die in dev stil wegvalt zonder `SMTP_HOST`.
- **Een pas zonder eigen kleuren is navy, niet de lichte grond van de pdf.**
  Het ticketontwerp kiest kleuren voor papier, en de accentkleur werd op de pas
  de kleur van elk label (EVENT, DATUM, LOCATIE): geel op de lichte
  standaardgrond haalde 1,3:1, en de pas oogde als een vaal grijs vlak. Bijna
  geen enkel event kiest zelf kleuren, dus de standaard bepaalt hoe bijna elke
  pas eruitziet. Nu krijgt een event met de standaardgrond een navy pas met
  witte tekst, gele labels en het lichte VTK-logo, zoals de donkere banden van
  de site. Een event met een eigen grond houdt die, maar een tekst- of
  accentkleur die er geen 4,5:1 tegen haalt, wijkt voor wit of inkt
  (`lib/ticketing/wallet/colours.ts`). De pdf blijft licht: daar is papier
  wel juist. De QR tekent Wallet zelf, altijd zwart op wit.
- **Wat er van het ticketontwerp meegaat: kleuren, logo, footer en de hero-foto.**
  Het *sjabloon* (vroeger Classic / Poster / Gesplitst, nu kleur en print) gaat bewust niet mee: een walletpas
  heeft een vaste, door iOS/Android opgelegde indeling, dus "foto bovenaan" versus
  "foto ernaast" bestaat daar niet. De foto zelf heeft wel een vaste plek in beide
  formaten (Apple's strip-afbeelding, Google's `heroImage`) en wordt daar gebruikt.
  Op de directe Apple-weg snijden we de foto zelf bij naar 375x144pt (de
  strip-verhouding voor een eventticket met vierkante barcode) rond hetzelfde
  focuspunt dat de PDF gebruikt, zodat een staande foto niet blind gecentreerd
  wordt. walletwallet.dev neemt enkel een URL en stuurt de afbeelding ongesneden
  door; daar bepaalt het besturingssysteem de uitsnede. Wil je dat gelijktrekken,
  dan is daar een eigen publieke route nodig die een bijgesneden variant serveert.
- **Geen push-update-service.** Een pass wordt bij elke download vers opgebouwd uit
  de actuele ticket- en ontwerpgegevens (zoals de PDF), maar er is geen Apple
  Push/webservice-stuk dat een al toegevoegde pass op iemands telefoon achteraf
  bijwerkt als het event verandert. Dat is een apart, optioneel stuk Apple
  Wallet-infrastructuur (APNs + een update-webservice) dat bewust buiten deze eerste
  versie valt: het voegt reële complexiteit toe voor een randgeval (een gewijzigd
  event terwijl iemands pass al op hun telefoon staat) dat bij VTK's schaal zelden
  voorkomt.
- **Geen wallet-knoppen in de bevestigingsmail zelf.** De mail linkt (zoals
  voorheen) naar de ticketpagina, waar de wallet-knoppen naast de PDF-knop staan.
  Bij een bestelling met meerdere tickets zouden meerdere sets wallet-knoppen in de
  mail rommelig ogen en zijn ze bovendien pas na de eerste keer openen van de
  ticketpagina bruikbaar (dezelfde toegangscookie als de bestaande PDF-link vereist
  dat). "Ook via mail" is zo gelezen als: bereikbaar via de link die de mail al
  stuurt, niet letterlijk als knoppen in de mail-HTML.

---

## Vaste locaties voor tickets

Een walletpas komt vanzelf op het vergrendelscherm wanneer iemand ter plaatse
aankomt, maar enkel als het event coördinaten heeft. Die kwamen uit een apart,
optioneel adresveld dat bijna niemand invulde, terwijl de meeste events op
dezelfde handvol plekken doorgaan. Daarom is er een lijst vaste locaties op
/admin/tickets/locaties (instelling `tickets.venues`, recht `tickets.manageAll`,
net als de voorwaarden).

- **Herkend aan de naam die het event al draagt.** "De Waaiberg", "waaiberg" en
  "Waaiberg!" zijn dezelfde plek, "'t Elixir" en "Elixir" ook
  (`normalizeVenueName` in `lib/ticketing/venueMatch.ts`): hoofdletters,
  accenten, een lidwoord vooraan, spaties en leestekens tellen niet. Op vtk.be
  stond in november 2026 ook vaak het adres in de naam ("Waaiberg, Tervuursevest
  60, 3000 Leuven", "Tervuursevest 60, 3000 Leuven (Waaiberg)"); daarom telt ook
  één stuk tussen komma's, haakjes of een streepje met spaties. Meer raden we
  niet: "Alma 2" is geen "Alma 3", en "Waaiberg en daarna Doc's" herkennen we
  niet. Wie een plek anders noemt, zet die naam bij "Ook herkend als".
- **Een eigen adres bij een event gaat altijd voor**, ook zonder coördinaten:
  dan wist de beheerder iets dat de lijst niet weet.
- **Opgezocht wanneer het nodig is, niet bij het event bewaard.** De walletpas
  (`withVenueCoordinates` in `lib/ticketing/wallet/index.ts`) en het adres op
  de ticketpagina (`publicEventDto`) zoeken de vaste locatie op het moment zelf.
  Zo krijgen ook bestaande events het adres, en geldt een gecorrigeerd adres
  meteen overal. Een kopie per event zou bij elke correctie per event moeten
  worden nagelopen.
- **Een vaste locatie heeft altijd coördinaten**: zonder heeft ze geen zin. Een
  getypt adres zonder keuze uit de lijst zoeken we bij het opslaan op; vinden we
  het niet, dan bewaren we niets en zegt de melding dat je het uit de lijst moet
  kiezen.
- **In het eventformulier** staat de lijst als keuzes onder het locatieveld, en
  zegt de uitleg onder het adres welk adres het event krijgt wanneer je het leeg
  laat.

---

## Wat er in Google mag staan (canonicals, sitemap, robots)

De site draait op twee URL-vormen voor dezelfde pagina: Nederlands leeft op de root
(`/kalender`), maar `/nl/kalender` rendert exact dezelfde inhoud omdat `proxy.ts`
een pad met taalvoorvoegsel gewoon doorlaat. De keuze die daaruit volgt is
product- en niet puur technisch:

- **De voorvoegselloze NL-URL is de echte URL.** Elke canonical wijst daarheen, en
  `x-default` in de hreflang-tabel ook: wie zonder taalvoorkeur binnenkomt, hoort
  op het Nederlands te landen. Engels leeft onder `/en/...`. Alles hiervoor loopt
  via `buildMetadata()` in `apps/web/lib/seo.ts`; schrijf geen losse `metadata` met
  een handgeschreven titel, want dan lopen canonical en hreflang uiteen.
- **`/nl/...` staat bewust niet op disallow in robots.txt.** Een crawler die een
  URL niet mag ophalen ziet de canonical erop ook niet en kan hem alsnog kaal
  indexeren. Duplicate content los je op met de canonical, niet met robots.txt.
- **Hreflang gebruikt `nl` en `en`, het `<html lang>`-attribuut `nl-BE` en `en`.**
  Dat lijkt inconsistent maar is het niet: `hreflang="nl-BE"` betekent voor een
  zoekmachine "enkel Nederlandstaligen in België", waardoor een zoeker uit
  Nederland buiten de match valt. Voor de taal van het document is de Belgische
  variant wel de juiste (spelling, uitspraak in een screenreader).
- **Wat in de sitemap komt**: de vaste publieke routes (expliciete lijst in
  `apps/web/lib/sitemap.ts`, geen scan van de bestandsboom, want `app/[locale]`
  bevat ook account- en bestelschermen), de zichtbare categorieën die een eigen
  pagina hebben, elke gepubliceerde infopagina, en enkel `PUBLIC`-evenementen. Een
  concept en een ledenexclusief evenement horen er niet in, ook niet als losse
  titel: dat zou het bestaan ervan alsnog verklappen.
- **Een pagina onder een categorie is canoniek `/<categorie>/<slug>`**, niet
  `/p/<slug>`, hoewel beide werken. De categorievorm is de weg die de navigatie
  aanbiedt, dus dat is de URL die gedeeld hoort te worden.
- **Er is één standaard deelbeeld** (`apps/web/app/opengraph-image.jpg`) voor de
  hele site; een pagina met een echte eigen foto geeft die mee aan
  `buildMetadata()`.

---

## Zoeken: wat er in de resultaten mag staan

De zoekfunctie (`/zoeken`) doorzoekt **de pagina's van de site**, **de activiteiten
in de kalender**, **de fotoalbums** en **het materiaal van de uitleendienst**. Wat er
per soort in mag, is een zichtbaarheidskeuze en geen technische:

- **Enkel gepubliceerde pagina's.** Een concept (`publishedAt` leeg) staat niet in de
  resultaten, ook niet als losse titel: dat zou verklappen dat er iets in de maak is
  en waarover het gaat. Een gepubliceerde pagina die niet aan een headertab hangt,
  komt wél in de resultaten. Ze is niet via de navigatie bereikbaar, maar ze staat
  ook in de sitemap en is gewoon publiek; zoeken is dan vaak de enige manier om ze
  terug te vinden.
- **Enkel publieke evenementen, en enkel die van jouw doelgroep.** Een
  ledenexclusief of intern evenement hoort er niet in, en een evenement met een
  doelgroepcategorie (eerstejaars, internationals) verschijnt enkel bij wie erbij
  hoort; wie niet ingelogd is, ziet die dus niet. Dat is dezelfde regel als op de
  kalender zelf, waar een doelgroepevent ook pas opduikt bij het juiste profiel.
- **Die regels worden hergebruikt en niet nagebouwd.** De zoekopdracht haalt eerst
  kandidaten op met Postgres (rang en fragment), maar de rijen zelf komen via Prisma
  binnen met exact dezelfde `where` als de rest van de site: `publishedAt` voor een
  pagina, `visibility: "PUBLIC"` plus `audienceFilter()` uit
  `apps/web/lib/calendar/audience.ts` voor een evenement, precies zoals
  `/api/calendar/events` en de ics-feeds. Een tweede, met de hand geschreven
  zichtbaarheidsregel in SQL loopt vroeg of laat uiteen met de eerste, en dan lekt er
  een intern evenement in de zoekresultaten. Verandert de kalenderzichtbaarheid, dan
  verandert het zoekresultaat mee, zonder dat iemand daaraan hoeft te denken.
- **Uitleenmateriaal enkel voor wie ingelogd is.** "Hebben jullie een beamer" is
  precies het soort vraag waarmee iemand op de site landt, dus materiaal hoort
  vindbaar te zijn. Maar de catalogus zelf zit in de logistiek-app achter een login
  (zie `docs/uitleendienst.md`), en materiaalnamen in een publieke resultatenlijst
  zetten zou die keuze langs de achterdeur ongedaan maken. Een uitgelogde bezoeker
  zou bovendien op een loginscherm landen, wat een zoekresultaat is dat niets
  oplevert. Daarom draait die zoekpas enkel met een sessie, en het resultaat linkt
  naar `LOGISTIEK_PUBLIC_URL`; zonder die instelling toont de site geen materiaal,
  want dan valt er nergens naartoe te linken.
- **Fotoalbums volgen wat er op /media staat.** Ze komen niet uit de database maar
  uit Immich, en enkel albums met de `[gallery]`-markering zitten in die snapshot.
  Zichtbaarheid is dus gratis: wat niet publiek op /media staat, kan ook niet
  gevonden worden. Het matchen gebeurt in het geheugen (er valt niets te indexeren),
  en de aanroep zit in een try/catch: Immich is af en toe onbereikbaar, en dat mag
  een zoekopdracht hoogstens albums kosten, niet de hele resultatenlijst.
- **Wat er niet doorzocht wordt**: tickets, bestellingen, praesidiumleden en alles
  achter een login. Die schermen staan om dezelfde reden niet in de sitemap.
- **De resultatenpagina staat zelf op `noIndex`.** Elke zoekterm is een eigen URL, en
  die horen niet als duizenden dunne pagina's in Google te belanden.
- **In de sitekop staat op breed scherm een knop en geen invoerveld.** De elf tabs
  vullen de navigatiebalk tot op negen pixels na, en `.nav-inner` stopt met groeien
  op `--max` (1320px), dus een breder scherm levert geen ruimte op. Een zoekveld
  ernaast zou over de laatste tab vallen. De knop (vanaf 1280px, waar hij past)
  brengt je naar `/zoeken`, waar de cursor meteen in het veld staat. Onder 1211px
  zijn de tabs één menuknop en staat het echte veld bovenaan dat paneel. In de
  strook tussen 1211 en 1280px is er geen ingang in de balk; wil je die er wel,
  verklein dan eerst de navigatie zelf.
- **Zoeken is een gewoon GET-formulier.** De zoekterm staat in de URL, de pagina
  rendert op de server, en er is geen client-state. Zo is een zoekresultaat
  deelbaar en herlaadbaar en werkt de terugknop; een veld met eigen state en
  live-resultaten maakt die drie kapot en voegt bij tientallen pagina's weinig toe.

---

## De 404-pagina

- Er is er één, in de huisstijl: dezelfde donkere `.vtk-page-head`-band als elke
  andere pagina, en daaronder drie wegen terug (home, Info, kalender). Geen vierde
  of vijfde: dat zijn de drie plekken waar verdwaald verkeer op uitkomt.
- **Twee bestanden, één scherm.** `app/[locale]/not-found.tsx` vangt elke
  `notFound()` in een segment onder de taal (het gros: een onbekende
  `/[headerSlug]` valt gewoon binnen de routeboom); `app/not-found.tsx` vangt een
  adres dat op geen enkele route valt en staat buiten `[locale]/layout.tsx`, dus
  dat bestand haalt zelf de sitekop, de sitevoet en de ontwerp-CSS binnen. Beide
  renderen `components/site/NotFoundView.tsx`.
- Een not-found-component krijgt geen props, ook geen `params`. De taal komt daar
  uit de `x-pathname`-header die `proxy.ts` zet, net als in de root layout. De
  canonical wijst naar het adres dat niet bestond en de pagina staat op `noIndex`.

---

## Footer: welke socials, en de bevriende kringen

- **De socials in de footer zijn Instagram, Facebook, LinkedIn, YouTube en
  TikTok.** YouTube (`youtube.com/@VTKLeuven`) en TikTok
  (`tiktok.com/@vtkleuven`) stonden wel op de oude site en op de officiële
  linktree, maar niet in deze footer. De oude site linkte YouTube nog via de
  verouderde `youtube.com/user/...`-vorm; we gebruiken de handle-URL.
  Er bestaat ook een X/Twitter-account (`x.com/vtkleuven`), maar dat staat niet op
  de linktree die communicatie zelf onderhoudt en is van buitenaf niet te
  controleren op activiteit; het is dus niet toegevoegd. Wil VTK het er wel bij,
  voeg het dan toe zoals de andere vijf.
- **De bevriende kringen krijgen geen eigen lijst.** BEST, Biomedix, Chemix,
  Existenz, Mechanix, Revue en Statix staan al als `WERKGROEP` in de database
  (`WERKGROEP_SEEDS`) en dus op `/werkgroepen`, met hun ploeg per werkingsjaar en
  hun eigen website. De footerlink noemt ze daarom bij naam
  ("Werkgroepen & bevriende kringen") en wijst naar die ene pagina; een tweede,
  handgeschreven lijst zou binnen het jaar uit elkaar lopen met de eerste. De
  oude sleutel `footer.linkWerkgroepen` blijft ongebruikt achter in de
  i18n-bestanden: die mochten tijdens deze werkstroom enkel aangevuld worden.

---

## Contactformulier: één bestemming, geen bevestigingsmail

- **Alles gaat naar `info@vtk.be`.** Eén bestemming, geen keuzelijst met
  onderwerpen die elk naar een ander adres routeren en geen tabel met
  postadressen in de database. Beslist voor de uitvoering begon. De reden is
  onderhoud: zo'n tabel loopt binnen een werkingsjaar achter op de werkelijkheid,
  want posten wisselen elk jaar en een verkeerd gerouteerd bericht valt in een
  mailbox die niemand meer leest. Nu ziet altijd dezelfde mailbox alles binnenkomen
  en gaat het van daar intern verder; dat is één menselijke stap in ruil voor de
  garantie dat er niets verdwijnt. Het onderwerp dat de bezoeker zelf typt, komt in
  de titel van de mail met een `[Website]`-voorvoegsel ervoor, zodat er een filter
  of label op kan staan.
- **Er vertrekt geen automatische bevestigingsmail naar de verzender.** Iedereen
  kan om het even welk adres in het formulier typen, dus zo'n mail is te misbruiken
  als spamversterker: een bot vult het adres van zijn slachtoffer in en onze server
  levert de mail af, met onze reputatie eronder. De bevestiging staat daarom op het
  scherm (een groene toast plus een leeggelopen formulier). Wie wél een spoor wil,
  ziet ons antwoord vanzelf: `replyTo` staat op de bezoeker, dus "Beantwoorden"
  komt rechtstreeks bij hem terecht.
- **De afzender is een VTK-adres, niet dat van de bezoeker.** Mailen namens
  `@gmail.com` mag onze server niet ondertekenen; SPF en DKIM gooien zo'n bericht
  in de spam. De bezoeker zit in `replyTo`, en naam en adres staan ook in de tekst
  van de mail zelf, zodat doorsturen het antwoordadres niet verliest. De afzender
  staat los van `MAIL_FROM` (`MAIL_FROM_CONTACT`): die eerste is de ticket-
  afzender, en een contactvraag hoort niet als "VTK Tickets" binnen te komen.
- **Spam wordt tegengehouden met een honeypot en een limiet per IP, niet met een
  captcha.** Een captcha kost elke echte bezoeker moeite (en zet vaak een derde
  partij op de pagina) om een handvol scripts tegen te houden. Het verborgen veld
  levert bij invulling een **groene** toast op en er vertrekt niets: een bot die een
  foutmelding krijgt, weet dat hij ontdekt is en past zijn volgende poging aan. De
  limiet staat op drie berichten per kwartier per IP en telt in het geheugen van het
  proces; bij een herstart begint ze opnieuw. Dat is bewust: dit hoeft geen
  boekhouding te zijn, enkel een drempel, en het scheelt een tabel en een opkuistaak.
- **De inhoud van een bericht gaat nooit naar Sentry.** Mislukt het versturen, dan
  loggen we dát, niet wat er in stond. Het is de post van een bezoeker.
- **`/contact` is een eigen route en geen speciaal geval in het
  categorie-overzicht.** Contact is in de database een gewone `HeaderTab` (code
  `CONTACT`) met pagina's eronder, dus zonder eigen map zou `/contact` de generieke
  categorieweergave tonen. Een `if (slug === "contact")` daarin zou elke andere
  categorie meeslepen. Het statische segment `app/[locale]/contact` wint van
  `[headerSlug]` en neemt enkel `/contact` over; de pagina's eronder blijven op
  `/contact/<pagina>` bij de generieke weergave, en het formulierscherm herhaalt hun
  lijst onderaan zodat er niets onbereikbaar wordt. De titel en de intro komen nog
  altijd uit de categorie in `/admin/inhoud`; enkel het formulier is code. Wordt de
  slug van die categorie ooit hernoemd, dan blijft het formulier op `/contact` staan
  terwijl de navigatie naar de nieuwe slug wijst; die pagina laadt de categorie
  daarom op `code` en niet op slug.

---

## Bezoekersstatistieken: Umami op onze eigen server, enkel na toestemming

- **We meten zelf, of we meten niet.** De keuze was van bij het begin
  self-hosted: het verkeer van bezoekers van een studentenkring hoort niet bij een
  analytics-bedrijf terecht te komen, en zolang de meting op onze eigen server
  draait komt er geen verwerker bij in `docs/privacy-processors.md`. Een gehoste
  variant (Umami Cloud, Plausible Cloud) is dus geen terugvaloptie: dan meten we
  liever niets.
- **Umami, en niet Plausible.** De eerste keuze was Plausible Community Edition.
  Dat is afgevoerd tijdens de uitvoering, om één reden: Plausible slaat zijn
  events op in ClickHouse en sleept dus naast zijn eigen Postgres ook een
  ClickHouse-container mee. ClickHouse vraagt in de praktijk 1 tot 2 GB geheugen,
  en op deze server draaien al de website, de logistiekapp, drie workers en de
  volledige Immich-stack. Twee zware containers erbij voor het tellen van
  paginaweergaves staat niet in verhouding. Umami is een Node-app met enkel
  Postgres, en Postgres staat er al.
- **Umami deelt de bestaande Postgres.** Het krijgt daar een eigen database
  (`umami`), geen tweede Postgres-container zoals Immich die heeft. Dat scheelt een
  instantie om te back-uppen, te upgraden en in de gaten te houden, en de
  statistiekendata is klein. Gevolg: er is geen apart volume voor Umami; zijn
  gegevens zitten in `postgres-data`, dus in de bestaande back-up van die database.
  `POSTGRES_DB` maakt enkel bij een leeg volume een database aan en het volume op
  de productieserver bestaat al, dus maakt een eenmalige `umami-db-init`-stap in
  Compose de database aan wanneer ze ontbreekt.
- **Leeg `UMAMI_APP_SECRET` betekent uit.** Zelfde patroon als de workers: de
  container draait dan leeg in plaats van in een herstartlus te vallen, en de
  website laadt geen script zolang `UMAMI_PUBLIC_URL` of `UMAMI_WEBSITE_ID` leeg
  is. Zo blijft een omgeving zonder statistieken (lokaal, dev) gewoon werken.
- **Umami staat daarbovenop achter het compose-profiel `umami`**, en dat is geen
  dubbelop. Het "leeg secret = uit"-patroon schakelt een dienst uit *nadat* de
  container bestaat, en om die te maken haalt `docker compose up` eerst de image
  op. Voor de workers valt dat niet op (ze draaien op images die de server toch
  al heeft), maar Umami is een verse pull van ghcr.io, en die liet de deploy
  falen op `denied: denied` terwijl de dienst niet eens aan stond. Een profiel
  houdt de dienst helemaal buiten het project tot je hem bewust aanzet.
  - Aanzetten raakt daardoor **twee** bestanden: de sleutels in de root-`.env`
    (die gaat naar de containers) en `COMPOSE_PROFILES=umami` in `infra/.env`
    (dat leest compose zelf, voor zijn eigen interpolatie en profielen). Dat
    onderscheid kostte tijd: `${UMAMI_APP_SECRET}` in de compose-file resolveerde
    altijd naar leeg, want compose kijkt daarvoor niet in de root-`.env`. Het
    secret komt nu via `env_file`, precies zoals bij de workers.
  - Komt de pull daarna alsnog op `denied` terecht, kijk dan naar
    `~/.docker/config.json` op de server: een verlopen ghcr-login laat ghcr die
    credentials gebruiken en weigeren in plaats van anoniem door te laten. De
    image is publiek, dus `docker logout ghcr.io` volstaat.
- **Het script laadt pas na een expliciete keuze**, ook al plaatst Umami geen
  cookies. Dezelfde keuze als voor Sentry en dezelfde knop in de cookiebanner:
  er is geen tweede schakelaar bijgekomen. Omdat de beslissing server-side valt,
  herlaadt de banner de pagina na een wijziging; dat deed ze voor Sentry al.
  De banner en het cookiebeleid noemen nu allebei de statistieken, want een
  scherm dat enkel over monitoring spreekt terwijl er ook geteld wordt, liegt.
  De privacyverklaring hoefde niet aangepast: "met wie delen we je gegevens"
  blijft kloppen, er komt niemand bij.
- **Paginaweergaves, geen personen.** Geen custom events met persoonsgegevens,
  geen identificatie van aangemelde leden. Querystrings en fragmenten gaan er niet
  in mee (`data-exclude-search`, `data-exclude-hash`), want daar zitten tokens en
  zoektermen in. Umami zelf bewaart geen IP-adres, maar leidt er samen met de
  user-agent en een dagelijks wisselend zout een hash uit af om een herhaalde
  weergave binnen dezelfde dag te herkennen; dat staat zo in het cookiebeleid.
- **`/admin`, `/scan` en `/tickets/bestelling/...` worden niet gemeten.** De eerste
  twee zijn interne schermen waar bezoekersaantallen niets betekenen; het derde
  draagt een bestelnummer in het pad, en dat is een persoonsgegeven dat niet in een
  statistiekendatabase hoort. Dat gebeurt op twee plaatsen tegelijk, want één
  volstaat niet: de server rendert het script niet op zo'n pagina, en het script
  krijgt daarnaast een filter mee (`data-before-send`) voor de navigaties die
  daarna nog in de browser gebeuren. De App Router navigeert immers client-side,
  dus zonder die filter zou een klik van de homepage naar `/admin` alsnog een
  paginaweergave opleveren. Beide lagen lezen dezelfde lijst uit
  `apps/web/lib/analytics.ts`, zodat ze niet uiteen kunnen lopen.
- **Wat niet vanzelf een paginaweergave is, meten we apart.** Een deel van de
  site leeft binnen een pagina: de magazines openen in een leesvenster op
  `/media`, een aftermovie speelt daar af, en een klik naar career.vtk.be of de
  cudi-webshop verlaat de site zonder spoor. Zonder extra meting ziet een
  redactie enkel dat `/media` bezocht is, en dat is geen cijfer waar iemand iets
  aan heeft.
  - **Een geopend magazinenummer is een paginaweergave**, met een verzonnen adres
    per nummer (`/media/bakske/2025-2026-s2w6`), en geen los event. Zo staan de
    nummers gewoon naast elkaar in het Pages-overzicht; een redactie moet niet
    eerst leren waar de gebeurtenissenrapporten zitten om haar eigen cijfers te
    vinden. Downloaden en openen in een nieuw tabblad zijn wél events: dat zijn
    andere handelingen dan lezen en ze horen niet als weergave mee te tellen.
  - **Klikken naar buiten en downloads lopen via `data-umami-event`-attributen**
    en niet via klikafhandelaars. Umami vangt die zelf op met `closest()` en
    verstuurt met `keepalive`, dus het werkt op een link die meteen wegnavigeert,
    en het vraagt geen `use client` rond een server component. De helper
    `umamiEvent()` in `lib/analytics.ts` bouwt die attributen, want de sleutels
    moeten aan `[\w-_]+` voldoen: een sleutel met een accent wordt stil genegeerd
    en dan ontbreekt het cijfer zonder dat iets kapot lijkt.
  - **Bij een externe klik gaat enkel de hostnaam mee**, niet de volledige URL.
    Dat houdt het rapport leesbaar (`career.vtk.be` in plaats van twintig
    varianten) en voorkomt dat er per ongeluk een token in een querystring
    meegaat.
  - **De ticketmeting stopt bij "afrekenen gestart".** Dat getal zegt of de
    koopstroom werkt; het bestelnummer hoort bij een persoon en gaat dus niet
    mee, net zoals `/tickets/bestelling/...` niet gemeten wordt.
- **Eén uitzondering op "geen zoektermen": een zoekopdracht zonder resultaat.**
  De regel hierboven blijft staan; querystrings gaan nog altijd niet mee, dus
  een geslaagde zoekopdracht laat geen term achter. Maar een zoekopdracht die
  niets oplevert is het scherpste signaal dat er inhoud ontbreekt of anders heet
  dan mensen denken, en dat signaal is waardeloos zonder de term. Daarom stuurt
  enkel het lege resultaat een event `zoeken-zonder-resultaat` met de zoekterm.
  De afweging: de term kan een naam bevatten die niemand op de site kon vinden.
  Dat is bewust aanvaard omdat het om de mislukte gevallen gaat en het aantal
  klein is; wil je dat niet, dan haal je `zoekterm` uit `trackEmptySearch()` in
  `lib/analytics-client.ts` en blijft het aantal mislukte zoekopdrachten over.
- **De cijfers komen terug naar het beheer, niet naar de publieke site.** Bovenaan
  `/admin/media` staat per nummer hoe vaak het geopend is. Dat is waar de redactie
  toch al komt om een nummer te uploaden, en het spaart haar een Umami-login.
  Publiek zetten ("3.412 keer gelezen" op /media) is bewust niet gedaan: dat is een
  ander soort claim, en een tegenvallend cijfer naast een nummer is geen prettige
  plek om een jaargang mee af te sluiten.
  - **De toegang loopt via een share-token, niet via een wachtwoord.** In Umami zet
    je voor de website een Share URL aan; het id daaruit staat als `UMAMI_SHARE_ID`
    in de omgeving en geeft enkel leesrecht. Zo staat er geen beheerderswachtwoord
    in de `.env` van de website, en trek je de toegang met één klik in Umami weer
    in. Self-hosted Umami 3.x kent geen API-key (die is er enkel in Umami Cloud), en
    de andere weg (`/api/auth/login` met de beheerder) zou dat wachtwoord wél in de
    omgeving zetten.
  - **De koppeling nummer → adres gebeurt met dezelfde functie als bij het meten**
    (`magazineViewUrl` in `lib/analytics.ts`). Zou het beheer dat adres zelf
    opnieuw samenstellen, dan staat er bij de eerste wijziging aan het formaat
    overal nul terwijl er wel degelijk gemeten wordt.
  - **Geen cijfer is geen fout.** Ontbreekt de configuratie of antwoordt de
    statistiekserver niet, dan staat er één regel uitleg en werkt de rest van het
    mediabeheer gewoon. Downloads per nummer zijn best effort: lukt die tweede
    bevraging niet, dan tonen we de weergaven zonder downloads in plaats van
    helemaal niets.

---

## Herinnering voor een shift

Wie zich inschrijft voor een shift, krijgt standaard **twee** mails: een dag vooraf
en twee uur vooraf. Beide zijn per lid uitzetbaar in het profiel.

- **Waarom een dag vooraf.** Dat is exact het moment waarop je jezelf niet meer kan
  uitschrijven (`UNREGISTER_LOCK_MS` in `apps/web/lib/shift/index.ts`). De mail zegt dat er
  dus meteen bij: één bericht dat zowel herinnert als aankondigt dat het nu vastligt.
  Wie echt niet kan, weet dat op dat moment nog vroeg genoeg om iemand te zoeken.
- **Waarom twee uur vooraf erbovenop.** Een mail van gisteren is tegen vanavond weer
  vergeten. Deze tweede is het vangnet, en hij is kort: waar, hoe laat, en zeg het
  als je niet kan.
- **Waarom het uitzetbaar is.** Twee mails per shift is voor iemand die er vijftien
  per jaar doet veel post. De keuze staat in het profiel naast de mailvoorkeuren,
  maar bewust *niet* als `MailCategory`: die array is opt-in nieuwsbrieven, en dit is
  transactionele post over iets waarvoor je je zelf hebt ingeschreven. Daarom is er
  ook geen toestemming voor nodig en staat ze standaard aan.
- **Nooit twee mails vlak na elkaar.** Wie zich drie uur voor de start inschrijft,
  hoort geen bericht te krijgen dat begint met "morgen sta je ingepland". Bij het
  inschrijven worden de vensters die al voorbij zijn meteen als afgehandeld
  gemarkeerd (`handledLeadFields`), dus die persoon krijgt enkel de mail van twee uur
  vooraf. Hetzelfde geldt wanneer een admin iemand aan een shift toevoegt.
- **Een verplaatste shift waarschuwt opnieuw.** `Shift` heeft geen `updatedAt` en
  geen geannuleerd-status, dus de herinnering is het enige bericht dat een deelnemer
  over een nieuwe tijd te zien krijgt. Wijzigt `startTime` via de admin-PATCH, dan
  gaan beide markeringen leeg en beginnen de vensters opnieuw te lopen.
- **Bij twijfel geen mail in plaats van twee.** De markering wordt met een
  voorwaardelijke `updateMany` gezet *voor* er verstuurd wordt, en een mislukte
  verzending zet ze niet terug. Dezelfde afweging als bij de no-show-mails van
  Theokot: een dubbele herinnering is vervelender dan een gemiste.
- **Geen mailserver betekent niets versturen, niet alles afvinken.** `sendMail`
  logt zonder `SMTP_HOST` naar de console en meldt "gelukt"; dat is juist voor lokaal
  werk, maar hier staat de markering dan al. In productie zouden alle herinneringen
  dus als verstuurd afgevinkt worden zonder dat er ooit iets aankwam, en niemand zou
  dat merken. De verwerking stopt daarom meteen wanneer er in productie geen SMTP
  is, en de route antwoordt 503 zodat de healthcheck het ziet. Buiten productie
  blijft loggen wél de bedoeling; dezelfde grens als bij de ticketmailer, die enkel
  in productie gooit.
- **Eén SMTP-blok voor de hele site.** `.env.example` declareerde het ooit twee keer,
  met `SMTP_PASS` in het ene en `SMTP_PASSWORD` in het andere. In een plat `.env`
  wint de laatste, dus wie er één invulde kreeg stil een helft van de mails die niet
  authenticeerde. Er staat nu één blok; `lib/mail.ts` aanvaardt allebei de namen,
  zodat een omgeving die `SMTP_PASS` al gezet had blijft werken.
- **Een eigen worker.** `shift-worker` in `infra/docker-compose.yml` klopt elke vijf
  minuten aan bij `/api/shift/maintenance`. Bewust niet meeliftend op de
  `ticket-worker`: een klemgelopen mailserver mag de ticketbevestigingen niet
  meesleuren. Leeg `SHIFT_MAINTENANCE_SECRET` = geen herinneringen, de rest van de
  shiften werkt gewoon door.

---

## Een bijrijdshift kent haar rit

Een bijrijdshift (zoals C&G) is een shift op vtk.be waarvoor je meerijdt met een
rit van de uitleendienst. Wie zo'n shift opnam, wist niet wie er reed en moest
het nummer van de chauffeur navragen. Nu hangt de shift aan haar rit
(`Shift.transportBookingId`), en wie ingeschreven is, ziet de chauffeur met zijn
nummer in het detailvenster op /shift en in beide herinneringsmails.

- **Een koppeling, geen nummer op de shift.** De chauffeur staat op de rit en niet
  op de shift: zet Logistiek er iemand anders op, dan volgt de shift vanzelf, ook
  in een mail die pas daarna vertrekt. Een vrij veld "chauffeur en nummer" op de
  shift liep na de eerste wissel achter, en moest bij elke C&G-shift opnieuw.
- **Gekozen, niet geraden.** In /admin/shiften kies je de rit uit de ritten op de
  dag van de shift (`GET /api/shift/trips`). De site zoekt niet zelf een rit op
  hetzelfde uur: twee ritten tegelijk of een verschoven rit zou het verkeerde
  nummer geven, en een verkeerd nummer is erger dan geen. Om dezelfde reden is er
  geen backfill: welke oude shift bij welke rit hoorde, staat nergens.
- **Enkel voor wie op de shift staat.** Het nummer gaat mee in `registeredShifts`
  en enkel wanneer je je eigen shiften bekijkt; wie de shift nog kan opnemen, of
  een beheerder die de shiften van iemand anders opvraagt, krijgt het niet. De
  keuzelijst in het beheer toont wie er rijdt, maar geen nummers.
- **Hetzelfde nummer als in de uitleendienst.** Het komt uit `driverPhones` in
  `@vtk/db` (team, profiel, historiek, zie "Het nummer van een chauffeur"), dat
  daarvoor uit de uitleendienst naar het gedeelde pakket verhuisde.
- **Nog geen chauffeur is ook een antwoord.** Staat er nog niemand op de rit, dan
  zegt het venster "nog niet gekend" en de mail dat je het op vtk.be/shift vindt
  zodra Logistiek iemand kiest. Een afgewezen of geannuleerde rit noemt geen
  chauffeur.
- **Aan de rit verandert niets.** De kolom staat op `Shift`; een verwijderde rit
  laat de shift met haar inschrijvingen staan (`SetNull`).
- **De app volgt dezelfde regel.** `AppShift.ride` komt enkel mee op een shift
  waarop je zelf staat (`/api/app/v1/shiften`); de app toont de chauffeur met een
  belknop in de details van die shift. Een oudere app kent het veld niet en toont
  niets, een oudere server stuurt het niet.

### Een bijrijdshift aanmaken vanuit de rit

Wie een rit plant, weet het eerst dat er iemand mee moet. Daarom staat er onder
de bijrijders van een rit een blok **Bijrijdshift**, in de weekplanning en het
ritpaneel van Logistiek en op de ritpagina van de post (`/vervoer/<id>`). Zonder
shift is het een knop "+ Bijrijdshift" die openschuift met twee velden, plaatsen
en bonnetjes; met shift zegt het blok hoeveel plaatsen er ingenomen zijn en door
wie, met een link naar vtk.be/shift. De code staat in
`apps/logistiek/lib/bijrijdshift.ts` en `components/trip-shift.tsx`.

- **Wie mag: het team, de aanvrager en de leden van de aanvragende post.** Een
  shift telt voor een post (`Shift.post`), en een andere post zet die niet. Ook
  niet de post waaraan Logistiek de rit doorgaf (`assignedGroupId`): die rijdt
  ze, maar de shift telt voor wie ze aanvroeg. Dat is strenger dan bij de
  bijrijders, waar elk praesidiumlid iemand mag toevoegen. Het hangt niet aan
  `shift.edit`: dat recht maakt op vtk.be enkel shiften voor je eigen post, en
  Logistiek zet ze hier voor de post van de rit.
- **Enkel op een goedgekeurde rit die nog moet vertrekken.** Een aanvraag kan
  nog afgewezen worden of andere uren krijgen, en dan staan er leden ingeschreven
  voor een rit die niet doorgaat. Bij een aanvraag zegt het blok wel dat het kan
  zodra Logistiek goedkeurt.
- **Eén shift per rit.** Wie meer bijrijders zoekt, zet meer plaatsen; een dubbele
  klik maakt er geen twee. Een tweede shift koppelen kan nog in /admin/shiften.
- **Weghalen kan in hetzelfde blok**, met de vuilbak naast de shift, voor
  dezelfde mensen die haar mochten zetten. Eerst verwees het blok naar
  /admin/shiften, maar daar heeft Logistiek meestal geen recht: een shift op de
  verkeerde rit of met te veel plaatsen bleef dan staan. De bevestiging noemt wie
  ingeschreven stond, want die krijgen geen bericht (net als bij verwijderen in
  /admin/shiften). **Na vertrek blijft een shift met leden staan**
  (`mayRemoveTripShift`): ze is dan de enige plek waar staat wie meereed en
  bonnetjes verdiende. Een lege shift mag dan nog wel weg.
- **Alles behalve plaatsen en bonnetjes volgt uit de rit**: de uren (van vertrek
  tot terugkeer), de post, de vertrekplaats (laadadres, anders de bestemming),
  een naam "Bijrijden: <doel>" en een korte uitleg, ook in het Engels. Standaard
  één plaats en één bonnetje. Wie meer wil aanpassen, doet dat daarna in
  /admin/shiften: hier gaat het om een rit die morgen vertrekt.
- **De shift verschuift niet vanzelf mee.** Een rit verschuift op tien plaatsen
  (slepen, aanpassen, goedkeuren met andere uren), en wie al ingeschreven is,
  rekent op de uren waarvoor hij tekende. Ligt de shift niet meer op de uren van
  de rit, dan zegt het blok dat, met een knop "Shift meeverschuiven".
- **In het logboek van vtk.be**, zoals elke shift die daar ontstaat: de
  uitleendienst schrijft zelf een regel in `AdminAuditLog` ("vanuit de
  uitleendienst"), want `createShift` en `logAudit` van vtk.be kan een andere app
  niet importeren.

---

## Shiften uit een sjabloon (terugkerende evenementen)

Een cantus, een fakbaravond en een TD hebben elke editie dezelfde reeks shiften.
Enkel de datum, het uur en soms de locatie verschillen. Die reeks één voor één in
het gewone shiftformulier intikken is een half uur werk waarin je gegarandeerd één
shift vergeet. `/admin/shiften/sjablonen` doet het in drie stappen: sjabloon kiezen,
de globale velden zetten, de shiften nakijken en aanmaken.

- **De sjablonen staan in de code, in `apps/web/lib/shift/templates.ts`.** Bewust geen beheerscherm
  en geen tabel in de databank: de lijst verandert hooguit een paar keer per
  werkingsjaar, en dan is een blok JSON dat mee door review gaat makkelijker te
  lezen (en terug te draaien) dan een formulier met een formulier erin. Wie een
  nieuw terugkerend evenement heeft, zet er een blok bij.
- **Een sjabloon beschrijft tijden als offsets, niet als uren.** Elke shift heeft
  `startOffsetMinutes` t.o.v. het startmoment dat je bovenaan invult (0 = de eerste
  shift, negatief = opbouw ervoor) plus een `durationMinutes`. Zo blijft één veld
  bovenaan genoeg om de hele avond te verzetten, en klopt de opbouw automatisch mee.
  Het rekenwerk gebeurt op de **wandklok**: "twee uur later" is 20:00 → 22:00, ook in
  de nacht dat de klok verzet wordt. De server leest die tijden als Belgische tijd,
  net als het gewone shiftformulier.
- **De shiftnaam komt eerst, het evenement erachter:** "Inkom - Cantus", niet
  "Cantus - Inkom". In een lijst shiften is wát je gaat doen het onderscheidende
  deel; het evenement is de context erbij. Zet je de evenementnaam leeg, dan blijft
  enkel de shiftnaam over.
- **Het sjabloon is een startpunt, geen keurslijf.** Onderaan staat elke shift
  volledig open: tijden, aantal plaatsen, bonnetjes, locatie, post, beschrijving. Een
  shift die je deze keer niet nodig hebt, vink je uit in plaats van hem te
  verwijderen; hij staat er de volgende keer weer. Een shift die enkel bij een grote
  editie hoort, staat in het sjabloon al op `enabled: false`.
- **Sommige shiften hangen aan een vaste plek, niet aan het evenement.**
  "Bijrijden" vertrekt altijd aan de loods, waar de cantus zelf ook doorgaat.
  Zo'n shift krijgt in het sjabloon een eigen `location` (of `post`) en volgt het
  globale veld bovenaan dan niet meer. In het scherm blijft ze gewoon aanpasbaar,
  met een lijntje eronder dat zegt dat ze vastgezet is: anders lijkt het een bug
  dat die ene rij niet meeging toen je de locatie bovenaan wijzigde.
- **Wat je zelf aanpast, wordt niet meer overschreven.** Verzet je daarna nog het
  globale startmoment of de locatie, dan schuiven enkel de velden mee die je nog niet
  aangeraakt hebt. Anders zou het corrigeren van één tikfout bovenaan al je
  fijnafstelling wissen; dat is precies het werk dat deze pagina moest besparen.
- **Aanmaken is publiceren.** `/shift` toont gewoon alle toekomstige shiften, er is
  geen aparte publicatiestap en dus ook geen concept-toestand. Daarom staat álle
  nakijkwerk vóór de knop, en gaat de knop pas aan als elke aangevinkte shift
  volledig is.
- **Er blijft geen band met het sjabloon achter.** De aangemaakte shiften zijn gewone
  shiften: geen `templateId` in de databank, geen "bijwerken vanuit sjabloon". Een
  reeks aanpassen of verwijderen doe je in het gewone overzicht. Een tweede knop die
  achteraf een hele reeks kan herschrijven, is een knop die op een avond met
  ingeschreven leden veel schade doet.
- **De pagina is een sneltoets op het gewone shiftformulier, geen tweede manier om
  shiften te maken.** Ze doet per shift dezelfde `POST /api/shift` als
  `ShiftEditModal`, in plaats van via een eigen server action in één keer naar de
  databank te schrijven. Dat is trager (een request per shift), maar het houdt
  validatie, rechten en de regels in het adminlogboek op één plek: komt er ooit iets
  bij het aanmaken van een shift (een melding, een sync), dan krijgt het sjabloon dat
  vanzelf mee in plaats van er stilletjes van weg te groeien.
  - De prijs is dat een reeks geen transactie is. Valt de verbinding halverwege weg,
    dan staan de eerste shiften er wel en de rest niet. De pagina stopt daarom bij de
    eerste fout, zegt hoeveel er aangemaakt zijn, en maakt bij de volgende klik enkel
    de ontbrekende aan; wat er al staat, wordt nooit een tweede keer verstuurd.
- **Een geslaagde reeks stuurt je terug naar het shiftoverzicht**, met een groene
  toast die zegt hoeveel shiften er staan. Dat is meteen de bescherming tegen
  duplicaten: je blijft niet achter op een ingevuld formulier waar een tweede klik
  of een herlaadde pagina dezelfde avond nog eens neerzet. Duplicaten zijn hier duur,
  want leden schrijven zich in op de verkeerde helft. Bij een fout blijf je wél
  staan; daar heb je het formulier nog nodig om verder te kunnen.
- **Bonnetjes zijn per deelnemer.** De samenvatting bovenaan telt daarom
  `bonnetjes × plaatsen` en noemt dat expliciet "bij volle bezetting": dat getal is
  wat de avond in het slechtste geval aan de Theokot-kassa kost.
- **Het aantal bonnetjes staat per shift, niet per sjabloon.** Een inkomshift van
  een half uur is niet hetzelfde waard als vier uur aan de vaten, dus `reward` is
  een verplicht veld op elke shift in het sjabloon. Er is bewust geen sjabloonbrede
  standaard: die maakt van "vergeten in te vullen" stil "wat het sjabloon toevallig
  zei", en dat is net het getal waar leden achteraf op terugkomen.

---

## Aankondigingen: homepage of de hele site

Een aankondiging is de kaart die op de site verschijnt, beheerd op
`/admin/aankondigingen`. Er is één keuze per bericht: **enkel de homepage** of **elke
pagina**.

- **Waarom die keuze er is.** Het venster hing eerst alleen aan de homepage, en dat
  is de pagina waar het minst volk binnenkomt: wie via Google, een gedeelde link of
  een QR-code arriveert, landt op een infopagina of een activiteit en zag een
  afgelasting dus nooit. Altijd-overal was het alternatief, maar dan is er geen
  ontsnapping meer voor een bericht dat echt enkel bij de homepage hoort (een
  welkomstboodschap bij de start van het jaar). Standaard blijft `HOME`, zodat
  bestaande aankondigingen zich gedragen zoals ze bedoeld waren.
- **Nooit op `/admin`, `/scan` of tijdens het afrekenen.** Een reclamevenster over
  een lopende betaling is geen aankondiging maar een storing, en de ticketscanner
  draait op een gsm aan de deur. Die lijst staat los van de lijst met paden die niet
  gemeten worden, ook al is ze vandaag dezelfde: het ene gaat over wat we niet meten,
  het andere over waar we de bezoeker niet onderbreken.
- **Wegklikken geldt voor de hele site.** Dat zat al zo: de kaart onthoudt in
  `localStorage` welke id's weggeklikt zijn. Nu ze op elke pagina kan verschijnen, is
  dat het verschil tussen één kaart en een kaart bij elke klik.
- **De kaart hangt in de gedeelde layout.** Die is toch al dynamisch (de header
  leest de sessie), dus het kost één query per render en geen omslag in caching. Wel
  belangrijk: de save-action revalideert daarom `revalidatePath("/", "layout")` en
  niet enkel `"/"`, anders blijft een site-brede aankondiging overal onzichtbaar tot
  ze vanzelf verloopt.


---

## Aankondigingen: een kaart, geen venster

Tot september 2026 kwam een aankondiging als modal over de pagina: een witte
kaart op een navy waas, het enige venster op de site dat niet oogde als het
shiftvenster of de ticket-QR. Vier richtingen zijn naast elkaar bekeken, in hun
echte omgeving op de homepage en /kalender: hetzelfde venster als een shift
(navy kop, hangende pin), een liggend venster in de vorm van een ticket, een
kaart in de hoek, en een smalle band boven de sitekop. **De kaart in de hoek
won** (`AnnouncementCard`, stijl in `vtk-base.css`).

- **Geen venster, want de meeste bezoekers komen niet voor het bericht.** Het
  bereik "hele site" maakte dat pijnlijk: wie via Google of een QR-code op een
  infopagina landt, moest eerst een modal wegklikken voor die pagina leesbaar
  was. De kaart laat de pagina bruikbaar en valt toch op. De prijs is dat een
  afgelasting minder dwingend binnenkomt dan in een venster; dat is bewust
  aanvaard.
- **Wel dezelfde taal als de vensters.** Navy kop met het technisch patroon, een
  gele pin die over de onderrand in het tekstblok hangt, de titel met de gele
  streep, lijstjes met gele ruitjes. De band boven de kop viel af omdat de
  meeste mensen er enkel de eerste zin van lezen; het ticketvenster omdat het op
  een telefoon toch weer het shiftvenster werd.
- **Een megafoon in de pin, geen datum.** Op een evenement of shift zegt de pin
  wanneer het gebeurt; een aankondiging gaat niet over een dag, en een datum
  daar las als "dit gebeurt op maandag". Sinds wanneer het bericht er staat
  (`startsAt`, anders `createdAt`) staat als gewone regel in de kop.
- **Geen foto.** Er is bekeken met een foto onder een navy waas in de kop; dat
  vraagt een extra veld en upload, en in een kaart van 384 pixels breed voegt
  het weinig toe.
- **Rechtsonder op een groot scherm, bovenaan op een telefoon** (onder de
  sitekop, vanaf 640 pixels breed en smaller). Onderaan op een telefoon dekt de
  kaart precies de plek waar je met je duim naartoe wil, en daar hangt ook de
  cookiebanner.
- **Boven de cookiebanner, niet eronder.** Bij een eerste bezoek staan die twee
  precies samen open. `CookieConsent` zet de hoogte die de banner inneemt in
  `--vtk-cookie-consent-space` op `<html>`, en de kaart schuift daarmee omhoog
  (op een telefoon wordt ze er korter van). Zonder die regel viel de kaart onder
  de banner weg, net bij wie de site voor het eerst ziet.
- **Ingeklapt op drie regels.** Een lang bericht krijgt "Lees verder"; dat wordt
  gemeten en niet op tekens geteld, want hoeveel er op drie regels past hangt
  van de breedte af. Uitgeklapt scrolt de tekst binnen de kaart, zodat kop en
  knoppen blijven staan.
- **De kaart neemt de focus niet over.** Ze staat in de bron direct na de
  sitekop, dus wie met het toetsenbord werkt komt ze meteen tegen, en Escape
  sluit ze enkel wanneer de focus erin staat. Een Escape ergens anders op de
  pagina (bv. om een ander venster te sluiten) mag de aankondiging niet
  meenemen.
- **Onder de sitekop en de toasts in de stapel** (z-index 35): het uitklapmenu
  en een melding na een klik vallen erover, en elk venster ook.
---

## Praesidiumlijst (CSV-export op /admin/groepen)

De knop "Download praesidiumlijst" op Ledenbeheer → Posten levert één CSV met twee
kolommen: naam en r-nummer. Het is de lijst die je aan de universiteit of aan een
externe partij doorgeeft wanneer die wil weten wie dit jaar praesidium is, dus de
inhoud is bewust een lijst van *personen*, niet van posten.

- **De export volgt het werkingsjaar dat op het scherm geselecteerd staat**, niet
  altijd het huidige. Wie op het tabje 25-26 staat en downloadt, krijgt 25-26.
  Anders zou de knop iets anders exporteren dan wat eronder in de tabel staat.
- **Eén rij per persoon.** Wie twee posten heeft (bv. een werkgroep en het
  praesidium) staat één keer in de lijst; welke post iemand heeft, staat er niet
  in. De vraag die deze lijst beantwoordt is "wie hoort erbij", niet "wie doet wat".
- **Ook leden van een inactieve post tellen mee.** Een post op inactief zetten
  verbergt ze in de shift-keuzes, maar dat jaar hingen er wel degelijk mensen aan;
  de historiek van een werkingsjaar mag niet veranderen doordat een post later
  gearchiveerd wordt.
- **Ook leden met een gedeactiveerd account tellen mee.** Een account deactiveren
  is een login-kwestie; het haalt iemand niet uit de post waaraan die dat jaar hing.
  Gewiste accounts (de geanonimiseerde tombstones) vallen er wel uit.
- **Het r-nummer mag leeg zijn.** Niet elk lid heeft er een (bv. een alumnus of
  een extern bestuurslid); die persoon hoort wel in de lijst, met een lege cel,
  zodat wie de lijst nakijkt zelf ziet dat er iets ontbreekt.

---

## De ticket-PDF in twee versies (november 2026)

De oude ticket-PDF had een eigen huisstijl (het schild, warm papier, een ander
geel) en drie sjablonen (Classic, Poster, Gesplitst). Ze werd vervangen door twee
versies uit één ontwerp, gekozen uit acht richtingen op een ontwerpbord:

- **Kleur**: de evenementtegel van /kalender. De affiche bovenaan, de gele
  datumpin over de onderrand, de titel met de gele streep die precies zo breed is
  als de titel, en de QR in een witte kaart met de accentrand van een uitgelichte
  kaart. Zonder affiche: de banner van het ticketevent, dezelfde als in de shop
  en op /tickets (`ticketPosterImage`, dus ook de themabanner of de foto van het
  kalenderevent). De affiche in het ticketontwerp overschrijft die enkel wanneer
  er een is opgeladen. De banner zit niet in de momentopname van het ticket:
  wie ze op het event aanpast, ziet ze ook op een al uitgegeven ticket. Zonder
  banner: het navy vlak van de paginakop met het technische patroon en het
  logo, niet het gestreepte vak van de site (op papier leest dat als een fout).
- **Print**: wit papier, het technische patroon als dunne grijze lijnen in de kop,
  en verder enkel lijnen en tekst. De meeste tickets worden in zwart-wit
  afgedrukt; de kleurversie is daar inktverspilling. Het enige vlak inkt is de
  QR-code. Tekst in de kop krijgt een wit vlak achter zich, zodat geen lijn van
  het patroon door een letter loopt.

Wat erbij hoort:

- **Beide versies komen overal mee**: als twee bijlagen in de bevestigingsmail,
  en als "Download ticket" en "Printversie" op de ticketpagina
  (`/api/tickets/[id]/pdf?variant=print`). De app krijgt enkel de kleurversie:
  een tweede link vraagt een wijziging aan het app-contract.
- **Eén ontwerp, veel knoppen.** Per event kiest de organisator de kleuren, de
  affiche en haar focuspunt, de vorm van de affiche (16:9 zoals de kalender,
  3:2, 2:1 of een smalle band van 3:1), of de datumpin er staat, een eventlogo,
  een sponsorlogo, of locatie, prijs en bestelnummer op het ticket staan, een
  eigen tekst onder "Aan de ingang" (vervangt de standaardtekst over het
  scannen), een voettekst, en voor de printversie of het patroon en de
  accentstreep er staan. Het oude sjabloonveld blijft in het schema voor
  uitgegeven tickets, maar de renderer kijkt er niet meer naar.
- **Een uitgegeven ticket houdt zijn ontwerp, maar niet de oude
  standaardkleuren.** Wie de kleuren nooit koos, had `#F8F8F5` en `#F2B632` in
  zijn momentopname; die worden bij het tekenen de kleuren van de site
  (`withCurrentDefaultColours`). Een bewust gekozen kleur blijft staan.
- **De labels volgen de taal van de bestelling**, niet meer "TOEGANGSTICKET /
  ADMISSION" in beide talen tegelijk.
- **Helvetica, nog geen Inter.** Inter inbedden vraagt `@pdf-lib/fontkit` en dus
  een nieuwe afhankelijkheid met een volledig herberekende lockfile. Helvetica is
  het standaardlettertype van PDF dat er het dichtst bij ligt. Een naam met een
  teken buiten WinAnsi (ł, een emoji) liet pdf-lib vroeger gooien, waarna er geen
  enkel ticket kwam; zo'n teken verliest nu zijn accent of valt weg
  (`safeText`).

## De tickets zitten in de bevestigingsmail

De bevestigingsmail bevat naast de link naar de ticketpagina ook de tickets zelf:
één pdf met alle tickets van de bestelling (in kleur, en sinds november 2026 ook
als printversie, zie "De ticket-PDF in twee versies"), en per ticket een pas voor Apple
Wallet. Google Wallet kan geen bijlage zijn (een pas komt daar altijd via een
save-link binnen), dus die staat als knop in de mail.

- **De link blijft de hoofdweg, de bijlage is het vangnet.** De ticketpagina toont
  de laatste stand van zaken (ingetrokken, terugbetaald, een nieuwe qr na een
  reset); een bijlage is de toestand van het moment van versturen. De bijlage is er
  voor aan de deur: geen bereik, een lege batterij, of iemand die zijn ticket
  liever afdrukt. Daarom verdwijnt de knop "Bekijk je tickets" niet uit de mail.
- **Enkel geldige tickets gaan mee.** Bij een terugbetaalde of ingetrokken
  bestelling zit er geen pdf en geen pas in de mail. Een geweigerd ticket dat wel
  als bijlage in een mailbox staat, belooft iets dat aan de deur niet waar is.
- **De mail zegt enkel wat er echt bij zit.** Loopt de pdf-generator of de
  wallet-provider stuk, dan vertrekt de bevestiging toch, zonder die bijlage en
  zonder ze te noemen. De omgekeerde keuze (de mail laten mislukken) is al eens
  fout gelopen: dan blijft de outbox proberen, gaat de rij uiteindelijk op DEAD,
  en krijgt de koper helemaal niets.
- **Boven acht tickets vallen de wallet-passen weg.** Zo'n bestelling is er een
  voor een groep: die persoon deelt de tickets door via de link en heeft geen
  twintig passen in zijn eigen wallet nodig. De pdf gaat wel gewoon mee.
- **Er zit een grens van 8 MB op de bijlagen samen.** Mailservers weigeren een te
  grote boodschap in haar geheel; dan zou een bestelling met een zwaar
  ticketontwerp helemaal geen bevestiging opleveren. Boven de grens vallen de
  passen weg, de pdf eerst.
- **De Google Wallet-links staan enkel in de html-versie.** Zo'n save-link is een
  jwt van enkele kilobytes; in platte tekst is dat per ticket een onleesbaar blok
  dat mailclients afkappen, waarna de link stuk is. De tekstversie verwijst naar
  de ticketpagina, waar dezelfde knop staat.
- **Let op het verbruik bij walletwallet.dev.** Vroeger vertrok er pas een aanroep
  wanneer een koper op een wallet-knop klikte; nu gebeurt dat voor elk ticket van
  elke betaalde bestelling. Eén aanroep levert de Apple- en de Google-pas samen
  (de tweede komt uit de cache van tien minuten), dus reken op één aanroep per
  ticket. Op het gratis plan zijn dat er 1000 per maand.

### De mail is de ticketkaart van /tickets, niet een eigen ontwerp

De bevestigingsmail opent met de poster van het event, daaronder de post, de
titel met de gele streep eronder en de gele datumpin ernaast, de praktische
regels, en onderaan de bestellijnen met het totaal. Dat is bewust de taal van de
kaart op /tickets (`.tcat-card`): wie de mail opent, herkent het scherm waar hij
net besteld heeft.

Vier richtingen lagen naast elkaar: de donkere paginakop van de site, deze
poster-voorop-kaart, de mail als het toegangsbewijs zelf (met de qr erin), en
een kale bestelbon. De poster won omdat ze als enige het event zelf toont, en
omdat de mail vaak doorgestuurd wordt naar wie meekomt.

- **De oude mail stond nog op het warme papier** (`#f2f0e9`, randen `#d9dbe0`,
  hoeken van 4px) van voor de herstijling. Dat, en niets anders, was waarom ze
  niet meer bij de site paste. De kleuren staan nu als hex in `lib/ticketing/mail.ts`
  omdat een mailbox geen stylesheet en dus ook geen custom properties laadt; ze
  zijn wel letterlijk de tokens uit `app/design/vtk-base.css`.
- **Elk blok valt afzonderlijk weg.** Geen gekoppeld kalender-event betekent geen
  poster, geen locatie betekent geen lege regel, geen bestellijnen betekent geen
  lege tabel. Een ticketevent zonder foto hoort geen gebroken afbeelding in de
  mailbox te zetten.
- **De datumpin hangt hier niet over de poster, zoals op de kaart.** Dat is
  geprobeerd en het werkt niet: een mailbox kent geen `position`, en een pin die
  met een negatieve marge over de foto geschoven wordt, verdwijnt erachter. Een
  afbeelding tekent nu eenmaal over de achtergrond van elk blok eronder,
  ongeacht de volgorde in de broncode. De pin staat daarom naast de titel.
- **De kaart is vloeiend, behalve voor Outlook.** `width:100%` met
  `max-width:600px`, plus een tabel van 600 px die enkel Outlook ziet
  (`<!--[if mso]>`): de Word-engine rekent `max-width` niet mee en zou de kaart
  over de volle vensterbreedte trekken, terwijl een vaste 600 op de kaart zelf
  een telefoon in horizontaal scrollen duwt. Verder negeert Outlook
  `border-radius`, dus daar zijn de hoeken vierkant; dat is enkel decoratie.
- **De stukprijs verschijnt enkel vanaf twee stuks**, anders herhaalt ze het
  bedrag dat er rechts al staat. Is er al (deels) terugbetaald, dan komt er een
  regel "Terugbetaald" bij: de outbox levert ook bij `PARTIALLY_REFUNDED` af, en
  dan klopt "betaald" alleen nog met die regel erbij.
- **De tekstversie draagt hetzelfde**, in dezelfde volgorde: datum, plaats, link,
  bijlagen, lijnen, waarschuwing. Enkel de wallet-links blijven eruit (zie
  hierboven).

---

## Elke mail en elk eenmalig scherm heeft een voorvertoning in de admin

/admin/it/flows toont de twee gates (onboarding en de jaarlijkse
studiebevestiging) én elke mail die de site opstelt, met per stuk wanneer ze
vertrekt en naar wie.

**Waarom.** Deze dingen zie je met de site alleen nooit: een mail vertrekt
wanneer iemand anders iets doet, en de onboarding zie je precies één keer.
Nakijken of een tekst nog klopt, betekende een bestelling naspelen of
`onboardedAt` leegzetten, en dat laatste is precies hoe je je eigen profiel wist.

- **De voorvertoning roept de echte template aan** (`lib/mailPreviews.ts`), nooit
  een kopie van de tekst. Daarom zijn de teksten die nog binnen hun
  verzendfunctie stonden, eruit gehaald als pure functies. Een voorvertoning die
  de mail naschrijft, wijkt na de eerste wijziging af.
- **De gegevens zijn zichtbaar verzonnen** (Wannes Voorbeeld, VTK-26-VOORBEELD):
  niemand mag deze pagina voor een echte bestelling aanzien, en er staat geen
  ledengegeven op een scherm waar het niet hoort.
- Een opgemaakte mail staat in een `iframe` met `sandbox`: die mail brengt haar
  eigen html mee, en die hoort niet in de opmaak van de admin te lekken.
- De regel dat een nieuwe mail hier meteen bij hoort, staat in CLAUDE.md.

---

## De mailserver wil weten wie er belt (EHLO)

Beide mailers zetten expliciet de naam waarmee de site zich voorstelt bij de
mailserver (`smtpEhloName()`, standaard `vtk.be`, te overschrijven met
`SMTP_EHLO_NAME`). Laat dat niet weg.

Zonder die instelling vult nodemailer zelf iets in, en in een container werd dat
`EHLO [127.0.0.1]`. De relay van Google antwoordt daarop met
`421 4.7.0 Try again later, closing connection. (EHLO)` en verbreekt de
verbinding voor er ook maar een afzender genoemd is. Dezelfde container, dezelfde
verbinding, met `EHLO vtk.be` krijgt gewoon `250`.

Waarom dit een avond kostte: de foutmelding leest als een tijdelijke storing bij
Google, dus de outbox blijft braaf herproberen met een oplopende wachttijd en
niemand denkt aan een configuratiefout. Bovendien werkte een test met `curl`
vanaf dezelfde machine wel, want die stuurt een andere EHLO-naam. Het lijkt dan
alsof de mailserver het ene moment wel en het andere niet doet.

---

## Formulieren: wat de kring ermee wil, en wat we bewust niet doen

De formulierenmodule (`docs/forms.md` legt uit waar wat staat) heeft een paar
keuzes die niet uit de code volgen.

- **Anonieme inzenders kunnen hun antwoord niet bewerken.** Bewerken en concepten
  gelden enkel voor wie ingelogd is. De alternatieve weg is een bewerklink met een
  token in de bevestigingsmail, en die hebben we bewust niet gebouwd: zo'n link is
  een sleutel naar persoonsgegevens die per mail rondgaat en doorgestuurd wordt.
  Wie zijn inzending wil kunnen aanpassen, logt in; de rest dient één keer in.
- **Een formulier dat vol zit, blijft leesbaar.** Een keuzeoptie met een quotum
  verdwijnt niet wanneer ze vol is, maar staat er grijs bij met "volzet". Anders
  denkt iemand die de affiche zag dat hij op het verkeerde formulier zit. Wie de
  optie al koos vóór ze vollliep, houdt ze bij het bewerken.
- **Dubbels waarschuwen, ze blokkeren niet.** Twee inzendingen met hetzelfde
  e-mailadres kunnen legitiem zijn (iemand schrijft zijn kotgenoot mee in), en een
  harde blokkade op e-mail is toch te omzeilen met een plusadres. De tweede
  inzending komt binnen; de bevestigingspagina zegt dat er al een was.
- **Een formulier staat niet automatisch in het overzicht.** `listed` bepaalt of
  het op `/formulieren` verschijnt. Een sollicitatie- of evaluatieformulier deel
  je gericht; het blijft wel gewoon bereikbaar via zijn link, want een verborgen
  formulier is geen beveiligd formulier.
- **Formulieren horen niet in Google.** Alle formulierpagina's staan op
  `noindex`. Een formulier is een actie met een deadline, geen inhoud om te
  vinden; een verlopen inschrijving in de zoekresultaten helpt niemand.
- **De bewaartermijn staat standaard uit.** Een beheerder kan er een instellen
  (`retentionDays`), maar zonder die keuze verdwijnt er niets vanzelf. Stil
  verdwijnende inzendingen zijn erger dan een volle tabel; wie een formulier met
  gevoelige antwoorden maakt, zet de termijn zelf.
- **Bij een gewist account verdwijnen de inzendingen echt.** Bij een
  ticketbestelling volstaat het de identiteit te strippen, want die rij is een
  financieel record. Een formulierantwoord is dat niet: de persoonsgegevens zitten
  juist in de antwoorden, en een vrije tekst met een naam erin blijft anders
  gewoon staan. De quota die de inzending innam, komen weer vrij.
- **Half vertaald publiceren mag, maar niet ongemerkt.** Een beheerder mag een
  formulier bewust in één taal aanbieden; dan krijgt de andere taal een eigen
  bericht ("Sorry, dit formulier is enkel voor internationals") in plaats van een
  halfleeg formulier of een 404. Staat het formulier op beide talen terwijl er
  stukken ontbreken, dan somt het overzicht op wélke, want een waarschuwing zonder
  lijstje leidt enkel tot zoeken.
- **Voorinvullen gebeurt enkel waar de beheerder het vraagt.** Het veldtype "uit
  het profiel" vult naam, e-mail, r-nummer, studierichting of jaar in. Raden op
  basis van de veldnaam is geprobeerd en meteen fout gegaan: de vraag "Naam van je
  partner" kreeg de naam van de ingelogde bezoeker. Enkel het eerste e-mailveld
  vult zichzelf nog automatisch in.
- **Geen captcha.** Zoals bij het contactformulier: een honeypot, een limiet per
  IP en een minimale invultijd. Een captcha kost elke echte bezoeker moeite en zet
  vaak een derde partij op de pagina, voor een handvol scripts.
- **Een inzending namens iemand stuurt geen bevestiging.** Wanneer een beheerder
  een inschrijving intikt die per mail of telefoon binnenkwam, krijgt die persoon
  geen "bedankt voor je inzending"-mail: hij heeft niets ingevuld en zou zich
  afvragen wat er gebeurd is. Het formulier hoeft daarvoor ook niet open te staan.

### Een formulier op een contentpagina

Een formulier kan als paneel in een gewone CMS-pagina staan. Dat is de reden om
onze eigen formulieren te gebruiken in plaats van een Google Form: het hoort
eruit te zien alsof het bij de pagina hoort, niet alsof het eraan geplakt is.

- **Een uitgelicht paneel, geen band en geen kale sectie.** Het formulier staat
  in de tekstkolom als witte kaart met een dunne rand (de gele rail die er
  eerst op stond, is in december 2026 overal weggehaald). Vier richtingen zijn
  bekeken. Een kale inline-sectie zonder kader las te veel als een gewone alinea
  en werd bij het scrollen gemist. Een volle navy band viel op maar kan enkel
  ónder de tekst staan (een band van rand tot rand kan niet tussen twee
  alinea's) en overheerste een korte pagina. Een inzet onderaan met een
  actiepaneel in de rail zette het formulier te ver van de tekst waar het bij
  hoort. De kaart valt op zonder de pagina over te nemen, en past even goed op
  een korte als op een lange pagina.
- **De redacteur bepaalt waar het staat, in de tekst zelf.** De markering
  `[[formulier]]` op een eigen regel in de markdown zegt waar het paneel komt;
  staat ze er niet, dan komt het onderaan. Bewust geen keuzelijst met drie
  posities in een ander paneel: de tekst weet het beste waar de inschrijving
  hoort, en een markering die je ziet staan is duidelijker dan een instelling
  die je moet gaan zoeken.
- **De rail schreeuwt dat er iets in te vullen valt.** In "Op deze pagina" krijgt
  het formulier geen gewone regel tussen de tussentitels, maar een gele knop met
  de titel en de deadline, op de plaats waar het paneel in de tekst staat. Iemand
  die de pagina opent om in te schrijven, mag daar niet naar moeten zoeken. Staat
  het formulier dicht, vol of heb je al ingediend, dan wordt die knop grijs: een
  gele "schrijf je in"-knop op een gesloten formulier is een leugen.
- **Eén formulier per pagina.** Twee panelen in dezelfde tekstkolom lezen als een
  fout, en de markering zou niet meer weten welke van de twee ze aanwijst.
- **Een formulier verhuist niet, het staat er ook.** `/formulieren/<slug>` blijft
  gewoon werken. De affiche met de QR-code, de link in een mail en de lijst op
  `/formulieren` mogen niet breken omdat iemand het formulier ergens ook op een
  pagina zet.
- **Na het versturen blijf je op de pagina staan.** De bedanking komt in het
  paneel zelf. Doorsturen naar de bedanktpagina van het formulier haalt de
  bezoeker weg van de pagina waar hij naartoe kwam, en dat is precies het
  "aangeplakt"-gevoel dat we wilden vermijden.
- **Een concept laat het paneel weg, het weigert de pagina niet.** De tekst
  eromheen hoort er gewoon te staan. Wie het formulier beheert, ziet het concept
  wel, met de voorbeeldmelding erbij.
- **Koppelen is de pagina bewerken.** Vanaf beide kanten (bij de instellingen van
  het formulier, en op de pagina zelf) geldt dezelfde regel: je hebt de
  bewerkrechten van die pagina nodig én het beheer van dat formulier. Anders kan
  iemand met paginarechten het concept van een andere post online zetten, of kan
  een formulierbeheerder zijn inschrijving op een willekeurige pagina laten
  verschijnen.

### Springen en wachtlijsten (aanvulling op de formulierenmodule)

- **Springen kan enkel wanneer de secties stap voor stap komen.** Naar een
  sectie verderop springen heeft geen betekenis wanneer alles toch al op één
  pagina staat, dus `stepBySections` is een aparte instelling en geen automatisme.
  Zo blijft een kort formulier ook gewoon één pagina, want dat leest sneller.
- **Een sprong die het formulier beëindigt, is een volwaardige uitkomst.** "Kom
  je? Nee" hoort niet door te gaan naar de vragen over het menu. De bezoeker
  krijgt dan meteen de verzendknop, en de vragen die hij oversloeg zijn ook
  serverside niet verplicht.
- **Een wachtlijst claimt geen plaats.** Dat is het hele punt: de teller blijft
  kloppen met wie er echt binnen mag. Een beheerder haalt iemand er handmatig
  bij, en die actie probeert het quotum op dat moment alsnog te nemen; is het nog
  vol, dan blijft de inzending staan waar ze stond.
- **Automatisch opschuiven doen we niet.** Zodra een plaats vrijkomt de eerste
  van de wachtlijst binnenlaten klinkt logisch, maar dan hoort er ook een mail
  bij, een termijn om te bevestigen, en een regel voor wie niet reageert. Dat is
  een eigen systeem; handmatig opschuiven met een knop is voor een kring van deze
  grootte genoeg.
- **Zit één keuze vol, dan claimt de hele inzending niets.** Wie drie shiften
  aanduidt waarvan de tweede vol zit, komt volledig op de wachtlijst in plaats van
  twee plaatsen te bezetten en voor de derde te wachten. Half ingeschreven zijn is
  voor niemand bruikbaar.

## De onboarding en de jaarlijkse bevestiging zijn te bekijken onder Admin → IT

De twee gates uit `proxy.ts` zijn de enige schermen die een lid precies één keer
ziet. Daardoor is er geen manier om te controleren of ze nog kloppen: je eigen
account is al onboarded, en het werkingsjaar rolt maar één keer per jaar om. Wie
het toch wou zien, moest een testaccount aanmaken of `onboardedAt` in de database
op null zetten, en dat laatste is precies hoe je per ongeluk je eigen profiel
wist.

`/admin/it/flows` (superadmin) toont per gate wanneer hij afgaat, wat de eigen
staat van de kijker is (`onboardedAt`, `isStudent`, `studyConfirmedYear`, het huidige
academiejaar en de eerstvolgende omslag op 21 september), en het formulier zelf.

Dat is bewust **het echte formulier**, met een opslaan-actie die niets bewaart
(`previewNoopAction`). Een nagebouwde kopie zou vroeg of laat afwijken van wat een
nieuw lid werkelijk ziet, en dan is de voorvertoning erger dan geen
voorvertoning. `ProfileForm` heeft daarvoor een optionele `action`-prop; de
studiebevestiging hergebruikt hetzelfde `StudyFieldset` met dezelfde
`name`-attributen.

---

## Adminlogboek: wie deed wat in het beheer

Elke wijzigende beheerdersactie schrijft één regel in `AdminAuditLog`, te lezen op
`/admin/it/logboek`. De helper staat in `apps/web/lib/audit.ts`; de call sites zitten
in de server actions (`apps/web/app/actions/*`) en in de mutatie-endpoints van shiften
(`apps/web/app/api/shift/*`).

- **Het antwoord op "wie heeft dit gedaan" hoort op één plek te staan.** Er waren al
  logboeken per module (`TicketAuditLog`, `FormAuditLog`, `SsoAuditLog`,
  `UitleenAuditLog`, `DoorAccessLog`), maar die vertellen elk hun eigen verhaal en je
  moet vooraf weten waar je moet kijken. Het adminlogboek is de dwarsdoorsnede: elke
  tab, één tabel, één zoekbalk. De modulelogs blijven bestaan; ze staan dieper in
  detail en hangen aan het event of het formulier zelf.
- **Enkel wijzigende acties.** Aanmaken, wijzigen, verwijderen, publiceren, toegang
  geven of afnemen, en versturen. Lezen, exporteren, zoeken en de testknoppen in de
  IT-tab staan er niet in: die veranderen niets, en een logboek dat volloopt met
  paginabezoeken beantwoordt de vraag waarvoor het bestaat niet meer.
- **Zelfbediening van een lid staat er niet in.** Je eigen profiel, je eigen
  dashboardtegels, je eigen piano- of broodjesreservatie, je eigen deur-snelkoppeling:
  dat is geen beheer. Wat een beheerder mét dat lid doet (een reservatie schrappen, een
  ban zetten, een bestelling corrigeren) staat er wel in.
- **De balie van Theokot staat er bewust niet in.** Een broodje afvinken als opgehaald
  gebeurt tientallen keren per middag en staat al op de bestelling zelf
  (`pickedUpById`). In het logboek zou het al de rest wegdrukken. Correcties achteraf
  (status rechtzetten, ban opheffen) staan er wél in: dat is precies het geval waarin
  iemand achteraf vraagt wie dat deed.
- **Dertig dagen, daarna weg.** Het is een logboek, geen archief. Zolang wordt de vraag
  "wie heeft dat vorige week aangepast" gesteld; daarna is het vooral een verzameling
  namen naast handelingen. `logAudit` snoeit hoogstens één keer per uur per proces en de
  logboekpagina snoeit bij het openen, dus er is geen cron voor nodig.
- **Namen worden meegekopieerd, niet opgezocht.** De regel bewaart de naam van de
  handelende persoon én van het onderwerp zoals ze op dat moment waren. Een verwijderd
  evenement of een uitgetreden lid mag een regel niet onleesbaar maken, en een
  foreign key naar het onderwerp zou de regel mee weggooien.
- **De echte actor, niet de gespeelde.** Staat een superadmin in
  authorisatievoorbeeld-modus, dan noteert het logboek wie het écht deed. De vraag is
  wie handelde, niet in wiens rechten die persoon aan het kijken was.
- **Zichtbaar met `audit.view`, niet enkel voor superadmins.** Het staat onder de
  IT-tab omdat IT de vraag krijgt, maar het is een gewone permissie zodat ze aan een
  rol gehangen kan worden zonder iemand superadmin te maken. Het logboek toont geen
  inhoud, enkel wie wat wanneer aanraakte.
- **Een mislukte logregel breekt de actie niet.** `logAudit` vangt zijn eigen fouten op
  (en meldt ze aan Sentry). Een opslaan dat lukt maar een logregel die faalt, mag geen
  rode toast geven; andersom zou het logboek belangrijker worden dan het werk zelf.

## 24urenloop-app: gedeeld met kringen, niet met het internet

De 24urenloop-app (scorebord en wisselaars, `VTKLeuven/24urenloop-new`) is
gebouwd door VTK maar wordt gedeeld met andere kringen die aan de 24urenloop
meedoen. De repository staat sinds augustus 2026 op privé omdat we niet willen
dat concurrenten hem draaien, en daarmee waren de GitHub-downloadlinks meteen
een 404 voor precies de mensen voor wie ze bedoeld waren.

De keuze is dus: **wie de app krijgt, is een lijst die wij bijhouden**, en die
lijst staat op onze eigen website in Admin -> IT -> 24UL App Download.

- **Op e-mailadres, niet op `User`.** De gebruikers zijn andere kringen, geen
  VTK-leden. Ze een account op onze site laten maken om een installatiebestand te
  halen is een drempel voor iets wat ze één keer per jaar doen, en het zou ons
  ledenbestand vervuilen met mensen die geen lid zijn.
- **Een code per mail, geen wachtwoord.** Er is geen account om een wachtwoord bij
  te bewaren, en een gedeeld wachtwoord lekt: dat wordt doorgestuurd en staat
  binnen het jaar in een groepschat. Een code die één uur geldig is en één keer
  werkt, bewijst dat iemand op dat moment bij die mailbox kan.
- **De pagina zegt nooit of een adres op de lijst staat.** Zou ze dat wel doen,
  dan is het formulier een manier om uit te zoeken welke kringen de app hebben.
  Dat is precies de informatie die we niet publiek willen.
- **Na de code een dag toegang.** Een kring zet de app op de laptop van de
  wissel, van de tijdsopname en van de stand; drie keer een code aanvragen is
  gedoe zonder dat het iets veiliger maakt.
- **Iemand verwijderen werkt meteen.** Openstaande codes van dat adres worden mee
  verwijderd, en de downloadroute kijkt bij elke klik opnieuw of het adres nog op
  de lijst staat. Zonder dat zou een verwijderde kring nog een dag kunnen
  downloaden.

**Wat dit bewust niet oplost:** wie de app eenmaal heeft, kan het bestand
doorsturen. De poort bepaalt wie hem een eerste keer krijgt, niet wie hem draait.
Dat echt afdwingen zou betekenen dat de app zelf bij ons moet aankloppen voor hij
start, en dat is een app die tijdens een evenement zonder internet niet meer
opstart; precies het scenario waar de app juist voor gebouwd is (hij draait
volledig lokaal, inclusief zijn eigen database).

De **Windows-app haalt zijn updates op met een eigen token**, want een updater
kan geen mail lezen en geen code intikken. De app koppelt zich daarom één keer
per computer: hetzelfde adres, dezelfde code, en daarna een token dat bij elke
controle meegaat.

Waarom niet gewoon één geheim in de app bakken, wat veel minder werk was? Omdat
je dat niet per kring kan intrekken. Eén gedeeld geheim betekent dat een kring
uitzetten iedereen uitzet, en dan is de knop in de admin een knop die je nooit
durft te gebruiken. Een token per computer hangt aan één adres, dus intrekken
doet precies wat het belooft.

De prijs is een extra stap bij het installeren, en een computer die je vergeet te
koppelen ziet er hetzelfde uit als een die werkt. Daarom noemt het menu-item zijn
eigen toestand ("nog niet gekoppeld") en schrijft de app het bij elke start in
zijn log. Koppelen is nooit verplicht: zonder token werkt alles behalve het
automatisch bijwerken, en dat is bewust; een event-laptop mag niet afhangen van
onze website om op te starten.

Zie `DESKTOP_APP.md` in de app-repository voor de technische kant.

**Eén versie tegelijk in de opslag.** De CI schrijft naar vaste sleutels onder
`24ul-app/`, dus elke build overschrijft de vorige. Er is geen archief van oude
versies in de objectopslag: dat zou met elke push aangroeien met een halve
gigabyte, en wie echt terug moet kan bij de GitHub-release van die versie.

## Gedeelde wachtwoorden per post

Elke post heeft wachtwoorden die het hele jaar in Drive-documenten en
Messenger-berichten rondslingeren, en die bij de wissel op 15 juli niemand
systematisch intrekt. De kluis lost dat op met precies dezelfde regel als de rest
van de site: wie dit werkingsjaar in de post zit, ziet ze; wie eruit gaat, niet
meer. Er is geen aparte administratie en geen cron die "het jaar omzet";
`GroupMembership` staat per jaar en de synchronisatie leest enkel het huidige.

**We hosten Vaultwarden, niet Passbolt.** Passbolt was de eerste vraag, maar de
twee dingen die we nodig hadden, kosten daar samen het meest. SSO is er Pro-only
(~EUR 4,5/gebruiker/maand), en de automatische toegang die we willen, kan
Passbolt zelf niet: daar is elk wachtwoord apart versleuteld per gebruiker, dus
elke lidmaatschapswijziging vereist het herversleutelen van alle secrets van die
groep. Hun eigen LDAP- en SCIM-provisioning weigert dat expliciet ("group
managers must manually share credentials"). Bij Vaultwarden zijn items versleuteld
met één organisatiesleutel, is lidmaatschap dus gewone metadata, en zit OIDC-SSO
gratis in upstream sinds 1.35.0.

**De wachtwoorden worden in de VTK-admin beheerd én in de gewone
Bitwarden-clients gebruikt.** Dat is geen compromis tussen twee opties maar een
gevolg van dat crypto-model: de admin heeft de organisatiesleutel en schrijft
daarmee in hetzelfde formaat dat de browser-extensie en de mobiele apps al lezen.
Wij bouwen dus geen kluis en geen extensie; we schrijven items. Eén bron, twee
ingangen.

**De server kan elk gedeeld wachtwoord lezen.** Dat volgt onvermijdelijk uit de
vorige twee keuzes: een admin-tab die wachtwoorden toont en een sync die zelf
toegang uitdeelt, werkt alleen met de sleutel op de server. Persoonlijke kluizen
blijven wel buiten bereik; die hangen aan het master password van het lid.

Daarom hoort wat écht kritiek is (domeinregistrar, root-toegang, bankzaken) in
een **tweede Vaultwarden-organisatie waar het botaccount geen lid van is**. Die
sleutel staat dan nergens op onze server en die organisatie beheer je met de hand
in de client. Die splitsing is nu goedkoop en later duur om te forceren.

**Enkel gekoppelde posten.** Een post krijgt pas accounts wanneer IT hem koppelt
in `/admin/wachtwoorden/beheer`. Niet elk lid met een post heeft een kluis nodig,
en een uitnodiging naar iemand die nooit een wachtwoord zal zien is ruis.

**Uitstroom haalt het organisatielidmaatschap weg, niet het account.** "Toegang
verwijderen" en "account verwijderen" zijn hier niet hetzelfde: aan dat account
hangt ook de persoonlijke kluis van dat lid, en die is van hen, niet van VTK. Het
lidmaatschap verwijderen haalt élk VTK-wachtwoord bij hen weg, wat is wat we
bedoelen. Komen ze het jaar daarop in een andere gekoppelde post, dan hoeven ze
hun sleutelpaar niet opnieuw op te zetten.

**Een vergeten master password: IT verwijdert het account, op vraag.** Niemand
kan dat wachtwoord resetten, en de zelfbediening van Bitwarden loopt over een
mail die onze kluis niet verstuurt. In Kluisbeheer staat daarom per account een
verwijderknop. Dat neemt de persoonlijke kluis mee, en dat is aanvaardbaar: die
was zonder het wachtwoord toch al voor niemand meer te openen. De wachtwoorden
van de post komen terug na de nieuwe uitnodiging.

Account recovery van Bitwarden (een beheerder zet een nieuw master password en
de persoonlijke kluis blijft) is bewust niet gekozen: dan kan de organisatie,
en dus de server met de organisatiesleutel, elke persoonlijke kluis openen. Dat
breekt de regel hierboven dat die van het lid is en niet van VTK.

**Uitgenodigd is een wachtstand, geen fout.** Een lid dat nog nooit ingelogd
heeft, heeft geen publieke sleutel en kan dus niet bevestigd worden: er is niets
om de organisatiesleutel naartoe te versleutelen. De sync probeert het elke ronde
opnieuw en het beheerscherm noemt dat met zoveel woorden ("wacht op eerste
login"), zodat IT niet gaat zoeken naar een storing die er niet is.

**Er blijft naast SSO een master password nodig.** Dat is geen tekortkoming van
deze keuze: bij Passbolt is het net zo, en daar komt nog een sleutelpaar-setup
bij. Het alternatief (Bitwarden Key Connector) is Enterprise en werkt niet op
Vaultwarden.

Technische kant: `docs/wachtwoorden.md`.

## Kaartcheck-in aan een cantus

Aan een cantus wil de deurploeg tweehonderd man binnen krijgen zonder dat
iedereen zijn mail openzoekt op een telefoon met één streepje bereik. Daarom kan
per event de **studentenkaart** de QR vervangen: dezelfde lezer als aan de
Theokot-balie, dezelfde `resolveStudentCard`. Technische kant:
`docs/ticketing.md`.

**Het r-nummer komt enkel van de ingelogde koper.** Het alternatief was het per
deelnemer verplicht te maken in het bestelformulier. Dat is bewust niet gekozen:
het legt een extra verplicht veld op elke aankoop, ook bij de evenementen waar de
kaart nooit gebruikt wordt, en wie voor vrienden koopt kent hun r-nummer zelden
uit het hoofd. De prijs is bekend en aanvaard: wie vier tickets koopt, levert
één regel met een r-nummer en drie zonder. Die drie gaan met de QR binnen of
krijgen hun nummer bijgevuld op de deelnemerspagina. De kaart is dus een snelle
weg naast de QR, geen vervanging ervan; een cantus met veel groepsbestellingen
moet dat weten voor de deur opengaat.

**Het r-nummer verdwijnt bij het archiveren.** Na het event heeft het geen
functie meer, en een ticketdatabase is niet de plek voor een blijvende koppeling
tussen een naam en een KU Leuven-nummer. Het archiveren van een event wist ze
allemaal; bestellingen, tickets en het scanlogboek blijven staan. Om dezelfde
reden staat er nooit een r-nummer of kaartnummer in `TicketScanLog`: dat logboek
overleeft het archiveren en zou het wissen anders stilletjes ongedaan maken.

**Kleur zegt welk ticket, niet of het geldig is.** Een cantus heeft drie
standaardtypes (water, bier, eigen drank) en wie tapt moet dat van drie meter
zien. Daarom kleurt een aanvaarde scan het scherm in de kleur van het tickettype,
met de naam van het type als grootste woord. Maar de bestaande betekenis van
kleur in de scanner (groen/oranje/rood = de uitkomst) blijft de baas: bij een
dubbele of geweigerde scan overrulen oranje en rood de typekleur volledig. Een
geweigerd bierticket dat geel oplicht, gaat binnen. En omdat een op de twaalf
mannen rood en groen niet uit elkaar houdt, staat het oordeel er altijd ook als
tekst.

**De kleur is een keuze uit een palet, geen vrije kleurkiezer.** Dat vlak is een
halve telefoon groot in een donkere zaal; een zelfgekozen pastel of een tweede
tint groen naast het groen van "aanvaard" is daar vroeg of laat onleesbaar.

## Wie mag scannen aan de deur

Voorheen kon je een event enkel scannen wanneer er expliciet een toekenning voor
je stond. Aan een deur klopt dat niet: de ploeg van een fuif is zelden precies de
post die het event aanmaakte, en wie om tien uur komt bijspringen moest eerst
iemand met OWNER vinden die op een adminpagina een grant toevoegde. Dat gebeurt
niet; er scant dan gewoon iemand anders met zijn eigen account, en dan klopt het
scanlogboek niet meer.

**De regel nu.** Elke praesidiumpost kan elk event scannen. Een werkgroep is
smaller: die kan enkel de events van haar eigen werkgroep. Een post mag dus wel
de events van een werkgroep scannen, maar niet omgekeerd.

Dat asymmetrische zit er bewust in. Een post is deel van de dagelijkse werking van
de kring en staat sowieso al eens aan andermans deur; een werkgroep is een aparte
ploeg rond één ding en heeft geen reden om bij de deelnemerslijst van een cantus
te kunnen.

**Wat je hiermee aanvaardt: wie kan scannen, ziet de namen van alle deelnemers.**
Dat is geen slordigheid maar een gevolg van het offline scannen: het manifest met
die lijst gaat mee naar het toestel, anders werkt de scanner niet in een kelder of
een tent. Voor een gastenlijst die niet bij het hele praesidium hoort te liggen
(een gala met externen, iets van alumni) zet je de schakelaar **Standaard
scantoegang** op `/admin/tickets/<event>/toegang` uit; dan telt enkel wie een
expliciete toekenning heeft.

**Mensen van buiten het praesidium** voeg je toe met de knop *Scanners* in de
scanner zelf, op het web en in de native app, door te zoeken op naam, e-mail of
r-nummer. Dat r-nummer staat op hun studentenkaart, en dat is aan een deur het
enige wat je van iemand zeker weet. Die weg kan enkel de rol `SCANNER` geven en
weghalen; alle andere rollen blijven achter het toegangstabblad in het beheer.

Wie dat mag, is de capability `MANAGE_SCANNERS`: `OWNER` en `MANAGER`, dus ook de
leads van de post die het event organiseert, plus IT via `tickets.manageAll`. Ze
bestaat apart van `MANAGE_ACCESS` omdat een MANAGER wél een deurploeg moet kunnen
samenstellen maar niet het eigenaarschap of de financiële rollen van een event
moet kunnen verzetten.

### Scannen geeft niets in de admin

De rol `SCANNER` droeg aanvankelijk ook `VIEW_EVENT`, en dat is net de capability
die het event-dashboard in de admin bewaakt. Gevolg: iedereen die mocht scannen,
kon `/admin/tickets/<event>` openen, en met de regel hierboven gold dat voor élk
praesidiumlid op élk event. Dat is niet wat we bedoelden met "mag scannen".

`SCANNER` draagt daarom enkel `SCAN`. De scanner zelf heeft `VIEW_EVENT` nergens
nodig; enkel het beheer gebruikt ze. Om dezelfde reden telt kunnen scannen niet
mee in `canAccessAnyTicketEvent()`, want die bepaalt of de **Tickets-tab** in de
adminnavigatie verschijnt. Wie enkel scant, ziet `/scan` en verder niets.

### De uitnodigings-QR

Aan een deur is een naam intikken traag en een r-nummer vragen omslachtig. Wie
`MANAGE_SCANNERS` heeft, kan daarom een **QR tonen** in de scanner (web en app).
Wie ze scant, logt in met zijn eigen VTK-account en heeft daarna scanrechten op
dat ene event; heeft hij de app, dan staat het event er vanzelf in, want dat volgt
uit de toekenning.

**De code rolt.** Het token leeft dertig seconden en het paneel haalt om de twintig
seconden een nieuwe op. Dat maakt een screenshot of een foto in een groepschat
waardeloos: tegen dat iemand ze doorstuurt, is de code dood. Wees eerlijk over de
grens: wie de code *binnen* die seconden doorstuurt, geraakt er wel mee binnen.
Dat geldt voor elke code die je aan een zaal toont, en de uitkomst is hoe dan ook
niet erger dan wat de standaardregel al toelaat: scannen, en niets anders.

Er is bewust geen tabel voor die uitnodigingen. Een token dat dertig seconden
leeft, hoef je niet te kunnen intrekken; het formaat staat in
`lib/ticketing/crypto.ts` naast de andere ondertekende tokens.

### De QR van een deelnemer staat in het beheer

Onder **Deelnemers** toont het detailpaneel van een rij de QR-code van dat
ticket: dezelfde code als op het ticket van de deelnemer zelf.

Dat bestaat om de deur te kunnen proberen. Zonder die QR kan wie de scanner wil
testen enkel een bestelling naspelen met een eigen e-mailadres, of de code
handmatig intikken in de scanner; het eerste is omslachtig en het tweede toetst
net niet wat er aan de deur gebeurt, namelijk een camera op een scherm. Het is
hetzelfde argument als bij de voorvertoningen op `/admin/it/flows`: wat je met de
site alleen nooit te zien krijgt, zet je in het beheer.

**Er komt hier geen recht bij.** De capability is `VIEW_ATTENDEES`, en die toont
de deelnemerslijst al mét `publicCode`; de scanner aanvaardt zo'n code ook
handmatig ingetikt (versie 0 in `verifyOffline`). De QR maakt dat sneller, niet
mogelijk. De route staat wel op het event gescoped (`/api/tickets/events/<event>/
attendees/<ticket>/qr`), zodat een beheerder van het ene event geen ticket van
het andere kan laten tekenen; de publieke route ernaast blijft aan de ordercookie
of de koper hangen.

**Een scan telt echt mee.** Wie de code in het beheer scant, checkt die
deelnemer in, met zijn naam in het scanlogboek. Dat is geen testmodus en het
paneel zegt dat er ook bij; terugdraaien doe je in de scanner zelf.

### De scanner zit in de VTK-app, enkel voor wie iets te scannen heeft

Tot november 2026 was de native scanner een aparte app (vtk-scanner-app), naast
een lichte scanner in de VTK-app. Nu zit de volledige scanner in de VTK-app, met
het offline manifest, de wachtrij, de namenlijst, de kaartlezer en het
scannerspaneel. Eén app is makkelijker uit te leggen aan wie komt helpen: een
shifter die één avond aan de deur staat, installeert geen tweede app.

**Enkel wie iets te scannen heeft, ziet hem.** De scanknop in Tickets en de regel
Aan de deur onder Meer volgen `abilities.scanTickets`, en dat is precies "is
de lijst van events die je mag scannen niet leeg". Een gewone student ziet de
scanner dus niet. Daarvoor zijn geen nieuwe rechten nodig, want wie mag scannen
stond al vast (de standaardregel en de toekenningen hierboven).

**Een gewone student die komt shiften, komt erbij met de uitnodigings-QR.** Die
scant hij onder Meer, Code scannen; dat scherm staat voor iedereen open, want ook
de fakbar-QR wordt daar gescand. Vanaf dan ziet hij de scanner en dat ene event,
tot twaalf uur na afloop. Wie als scanner toegevoegd werd, krijgt op de dag zelf
ook een taak op Home ("Aan de deur: ..."); een praesidiumlid dat enkel door de
standaardregel kan scannen niet, anders kreeg het elke avond een kaart voor een
deur waar het niet staat.

**Bewust niet:** een shift koppelen aan een ticketevent, zodat wie zich voor die
shift inschrijft vanzelf scanrechten krijgt. Dat was een voorstel, maar inschrijven
op een shift staat open voor elke student, en scanrechten tonen de namen van alle
deelnemers. De uitnodigings-QR legt die beslissing bij wie aan de deur staat.

**Het manifest blijft niet liggen.** Het draagt de naam van elke deelnemer en
staat nu op veel meer telefoons dan de scanners van vroeger. De app wist het na
twee dagen en bij het uitloggen; de wachtrij met nog niet verstuurde scans blijft
wel staan. Zie `vtk-app/docs/scanner.md`.

---

## Wanneer de app een pushbericht stuurt

De VTK-app kan pushberichten sturen. Dat is een kanaal dat rechtstreeks op de
telefoon van een lid landt, ook 's avonds, en dat je niet kan terugnemen. De
keuze wanneer dat gerechtvaardigd is, is een kringkeuze en geen technische; ze
staat daarom hier en niet in de code. De implementatie zit in
`apps/web/lib/app-api/notifications.ts`.

**De regel: een pushbericht gaat over iets dat je moet dóén, en dat anders
misloopt.** Nieuws is geen pushbericht. Een nieuwe fotoalbum, een aankondiging op
de homepage of een nieuwe activiteit in de kalender halen die drempel niet: wie
dat wil weten, opent de app. Een bericht dat niets van je vraagt, leert mensen
alleen om berichten weg te swipen, en dan mist ook het bericht dat er wél toe
doet.

Wat er vandaag vanzelf vertrekt:

- **"Je broodje ligt klaar"**, op het moment dat de afhaal bij het Theokot
  opengaat. Dit is de duidelijkste: je hebt betaald noch opgehaald, de deadline
  voor no-shows loopt, en drie no-shows leveren een schorsing op. Bewust op het
  openen van de afhaal en niet 's ochtends: een bericht een uur te vroeg stuurt
  iemand naar een gesloten deur.
- **"De broodjes staan open"**, wanneer een nieuwe bestelronde begint. Dit is het
  enige bericht dat naar iedereen met de app gaat in plaats van naar een handvol
  mensen die iets openstaan hebben, en dat verdient uitleg. Het haalt de drempel
  omdat een gemiste ronde betekent dat je die dag geen lunch hebt, en omdat de
  besteldeadline uren voor het eten ligt: wie het pas 's middags leest, is te
  laat. De prijs is een bericht per verkoopdag; wie dat te veel vindt, zet het uit
  onder Meer → Meldingen.
- **Een herinnering aan een shift**, een dag en twee uur vooraf. Die vertrekt
  **samen met de bestaande herinneringsmail** en binnen dezelfde markering, niet
  als een tweede systeem. "De herinnering voor dit venster is afgehandeld" hoort
  één ding te betekenen; twee wekkers voor één herinnering lopen vroeg of laat
  uit elkaar.
- **Een herinnering aan een evenement waar je een ster bij zette**, een dag
  vooraf. Je hebt er zelf om gevraagd door het aan te duiden, en een dag vooraf is
  het moment waarop je er nog iets aan kan doen: een ticket kopen, je avond
  vrijhouden, met iemand afspreken. Een kwartier vooraf is een verwijt.
- **"De ticketverkoop is gestart"**, voor een evenement waar je een ster bij
  zette (sinds eind november 2026). Enkel naar wie het zelf aanduidde, enkel
  wanneer er een verkoopstart is, en op die start: bij een groot event is de
  verkoop soms binnen het uur op, en dan is dit wél iets wat je moet doen. Eén
  bericht per event, niet bij de voorverkoop, en niets meer wanneer de start al
  meer dan twee uur voorbij is.
- **"Nieuw in een categorie die je volgt."** Dit is de bewuste uitzondering op de
  regel hierboven, want dit ís nieuws. Het mag omdat een lid er zelf om vraagt,
  **per categorie**, en het met één tik weer uit kan. Iemand die "Cantus" volgt,
  heeft gezegd dat hij dat wil weten; dat is iets anders dan een kring die
  besluit dat iedereen het wil weten. Enkel wat de laatste 24 uur gepubliceerd is
  telt mee, en de doelgroepfilter geldt ook hier.

Wat er bewust **niet** vanzelf vertrekt, en waarom:

- **Tickets die in verkoop gaan, naar iedereen.** Verleidelijk, maar het is het
  duidelijkste voorbeeld van een bericht dat commercieel aanvoelt in plaats van
  behulpzaam. Wil een post dat toch voor één groot event, dan kan dat met de
  hand via Admin → Pushberichten. Wie het evenement zelf aanduidde, krijgt het
  wel (zie hierboven): daar vroeg je er zelf om.
- **Een nieuwe aankondiging.** Die staat al als venster over de homepage en in de
  app op het hoofdscherm; een push erbovenop is hetzelfde bericht een tweede keer.

**Elk soort bericht is per lid uit te zetten** (Meer → Meldingen). Enkel
afwijkingen worden bewaard, dus een nieuw soort bericht heeft vanzelf de juiste
standaard voor iedereen die al bestond. Dat scherm zegt er ook bij dat de
toestemming van de telefoon een laag erboven is: staat die uit, dan komt er niets
binnen, hoe de schakelaars ook staan.

**Met de hand sturen kan, achter het recht `app.push`.** Dat scherm is klein
gehouden met opzet: je kiest iedereen of één post, en de knop zegt naar hoeveel
toestellen het gaat. Er is geen vrije selectie en er zijn geen segmenten; hoe
fijner de knoppen, hoe makkelijker je de verkeerde indrukt. Elke verzending komt
in het logboek met de tekst erbij.

**Toestemming wordt in de app niet bij de eerste start gevraagd**, maar via een
knop onder Meer → Meldingen met een zin erbij die zegt waarover het gaat. Een
systeemvenster meteen na het installeren wordt weggeklikt, en op iOS is dat
definitief: wie één keer weigert, moet daarna naar de systeeminstellingen van zijn
telefoon.

---

## De ster op een evenement is geen inschrijving

In de app staat bij elk evenement een ster: "ik ga hier waarschijnlijk naartoe".
Ze doet drie dingen en niet meer: het evenement verschijnt in je eigen lijst
(Kalender → Mijn lijst), je krijgt een dag vooraf een bericht, en de teller op de
detailpagina gaat één omhoog.

**Wat ze uitdrukkelijk niet doet is een plaats reserveren.** Dat onderscheid is
geen semantiek: wie denkt dat hij ingeschreven is, koopt geen ticket en vult geen
formulier in, en staat dan voor een uitverkochte zaal met een sterretje in zijn
telefoon. Daarom staat de ster in de app naast de rij en niet als hoofdactie, en
staat er onder een aangeduid evenement letterlijk "Dit is geen inschrijving en
geen ticket".

De teller (`interestedCount`) draagt **geen namen**. Hij is er om te zien of er
volk komt, en dat is precies zoveel als een ster mag beloven; een deelnemerslijst
zou hem tot een belofte maken die hij niet is. De enige uitzondering staat
hieronder bij de alumniwerking, en die is expliciet opt-in per evenement.

Een aangeduid evenement blijft in je lijst staan ook wanneer het buiten je
doelgroep valt. Iemand die in september eerstejaarsactiviteiten aanduidde en in
oktober zijn studiejaar bijwerkt, hoort ze niet zonder uitleg te zien verdwijnen.

### Dezelfde ster staat sinds augustus 2026 ook op de website

`/kalender/<id>` heeft een knop "Ik kom naar dit evenement" die in dezelfde
`CalendarEventInterest`-tabel schrijft. Wie in de app op de ster tikt en op de
site kijkt, krijgt dus geen twee verschillende antwoorden.

**De teller verschijnt pas vanaf 30 geïnteresseerden** (`INTEREST_PUBLIC_THRESHOLD`
in `lib/calendar/interest.ts`). Dat getal is een kringkeuze en geen technische
grens: onder die drempel zegt een getal het verkeerde. "3 mensen komen" leest als
"hier komt niemand" en houdt precies de mensen weg die je wou overtuigen; boven de
drempel keert dat om en werkt het als aanmoediging. Een laag getal verlaat de
server daarom niet eens: `publicInterestCounts()` geeft die rijen gewoon niet
terug, zodat het ook niet per ongeluk ergens opduikt.

De teller staat op vier plekken en overal met dezelfde drempel: de kaarten op de
homepage, het kalenderraster, de voorvertoning bij een klik, en de eventpagina
zelf.

### De aanbod-kaart volgt de eventkaart

De kaarten onder "Wat we doen" dragen dezelfde vormtaal als de eventkaart: een
fotokop in 16:9, een witte body, en de titel op dezelfde grootte met de gele
streep eronder. Ze staan op dezelfde pagina, en met een fotokop van 118 pixels,
een titel van 24 en een andere voetregel lazen de twee roosters onder elkaar als
twee websites.

**"Ontdek" staat rechts op de titelregel**, op de plek waar een eventkaart haar
datumpin heeft. Onderaan was het een losse regel die de kaart hoger maakte
zonder iets toe te voegen; naast de titel sluit de kaart af met haar eigen tekst.
De gele streep hangt onder de titel alleen (`width: fit-content`), dus staat de
knoptekst ernaast en niet erin.

Het label boven de titel valt weg wanneer het de titel zelf is. Bij een
headertab is `titleNl` letterlijk `labelNl`, dus stond er "→ Info" boven "Info".
Enkel de terugvalkaarten (een lege database) hebben een label dat iets toevoegt,
en daar blijft het staan.

De foto draagt geen scrim. Er stond een lichte navy scrim van 115 graden over,
om een werking (een plek om te verkennen) te onderscheiden van een evenement
(iets op een datum), maar op de kaarten las die als een donkere waas over de
foto. Een scrim hoort enkel waar er tekst op de foto staat, en hier staat de
tekst in de witte body eronder. Hij is in oktober 2026 op vraag weggehaald.

### De homepagekaart en de kalenderkaart zijn dezelfde kaart

"Aankomende evenementen" op de homepage en het raster op `/kalender` tonen
dezelfde evenementen, dus tonen ze die ook in dezelfde kaart: de datumpin, de
themaregel, de titel met de gele streep, en onderaan het uur, de plaats, de
teller, de ster en "Zet in mijn agenda". Ze staat in `vtk-eventcard.css`, dat
allebei de pagina's importeren.

Daarvoor bestond ze twee keer: `.evcard` in `vtk-home.css` met een eigen
datumblok en een eigen voetregel, en `.ev-card` in `vtk-kalender.css`. Dat liep
uiteen zodra er aan één van de twee iets veranderde. Erger: `.ev-grid` stond in
allebei de stylesheets met een andere kolomregel, terwijl ze na een client-side
navigatie allebei in het document blijven staan; welke won hing dus af van de
volgorde in het document en niet van de pagina.

**Wat de homepage daarbij verloor:** de werkgroep achter de locatie. Het thema
staat nu bovenaan de kaart en zegt in de praktijk hetzelfde ("Career" in plaats
van "Bedrijvenrelaties"), en twee labels voor bijna dezelfde vraag maakten de
voetregel te vol.

### De ster en het agenda-icoon op de eventkaart

Sinds september 2026 draagt elke eventkaart twee icoonknoppen op de onderste
regel: de ster van "ik kom", en een agenda-icoon
dat het evenement in je agenda zet. Het zijn de twee dingen die iemand met een
evenement wil doen zonder eerst de detailpagina te openen, en ze staan er samen
omdat "ik kom" en "in mijn agenda" dezelfde beslissing zijn op twee manieren
opgeschreven. Past de regel niet, dan kapt de plaats af met ellipsis (`...`).

De kaart is daardoor geen link maar een `article` met de titel als link. Een
knop in een anker is ongeldige HTML en gedraagt zich op een telefoon ook zo: de
ster opende dan de eventpagina. De titel spant zich over de kaart
(`.ev-card-link::after`), en de twee acties liggen erboven.

**Het agenda-icoon downloadt niet, het opent.** De .ics wordt `inline` geserveerd
in plaats van als `attachment`. Op een desktopbrowser is dat hetzelfde: geen van
beide kan `text/calendar` tonen, dus het bestand belandt in de downloads en de
agenda-app opent het. Op iOS is het verschil groot: een `attachment` verdwijnt
naar de Bestanden-app en moet daar teruggevonden worden, terwijl Safari een
inline `text/calendar` meteen als evenement toont met een knop om het toe te
voegen. Daarom draagt de link ook geen `download`-attribuut; dat zou hetzelfde
effect hebben als `attachment`.

---

## Alumniwerking

Alles hieronder bestaat voor één doel: meer alumni op onze evenementen krijgen.
De rest volgt daaruit, en dat verklaart een paar keuzes die er los van elkaar
raar uitzien.

### Een tweede deur naast KU Leuven SSO

Studenten registreren zichzelf door voor het eerst met KU Leuven SSO in te loggen
(zie "Ledenregistratie & onboarding" hierboven). Een alumnus van 2004 kan dat
niet: zijn KU Leuven-account bestaat niet meer. Zolang SSO de enige deur was, kon
hij zich dus letterlijk nergens voor inschrijven.

- `/registreren` maakt een account met **e-mail en wachtwoord**. De implementatie
  staat in `packages/auth/src/server/selfSignup.ts`, bewust **niet** via
  better-auths `signUpEmail`: die staat uit (`disableSignUp: true`) en aanzetten
  zou `/api/auth/better/sign-up/email` openzetten voor iedereen, buiten elke
  controle die wij doen.
- **Het adres moet bevestigd worden.** `AccountEmailToken` draagt de eenmalige
  link (enkel de hash bewaard, zoals bij `CalendarFeedToken`). `selfRegisteredAt`
  is het veld dat zegt dat `emailVerified` hier iets betekent: voor een account
  dat een beheerder aanmaakte of dat via SSO binnenkwam, betekent het niets, en
  daarop gaan gaten zou elke bestaande admin buitensluiten.
- **De inlogfout verklapt niets.** `checkLoginBlocked` geeft enkel `UNVERIFIED`
  wanneer het wachtwoord klópte; anders is het gewoon `INVALID`. Hetzelfde geldt
  voor het registratieformulier en voor "wachtwoord vergeten": een adres dat al
  bezet is, levert exact hetzelfde scherm op als een geslaagde registratie.
  Anders is dat formulier een manier om onze ledenlijst af te tasten.
- **Zo'n account is een gewoon lid.** Geen aparte status, geen beperkte rechten.
  Wat aan de faculteit hangt (ledenkorting) volgt uit de KU Leuven-attributen
  (`firwStudent`, uit `eduPersonOrgUnitDN`), en die heeft dit account nu eenmaal
  niet; dat is de bestaande regel en niet iets nieuws.
- Er is ook een **wachtwoord-vergeten**-flow (`/wachtwoord-vergeten`), want zonder
  SSO is er anders geen enkele weg terug. Enkel voor accounts die een wachtwoord
  hébben: wie via KU Leuven binnenkomt, wordt daar expliciet naar het inlogscherm
  teruggestuurd in plaats van een mail te krijgen die zijn probleem niet oplost.

### Van KU Leuven naar een wachtwoord: het migratiepad

Wie via KU Leuven binnenkomt heeft hier geen wachtwoord, en dat is prima zolang
die login werkt. Maar een KU Leuven-account verdwijnt een tijd na het afstuderen,
en op dat moment is er geen enkele manier meer om binnen te geraken: geen
wachtwoord om mee in te loggen, en een herstelmail zou naar een mailbox gaan die
niet meer bestaat. Dat is precies de groep die we op onze evenementen willen.

Drie stukken, samen het pad:

- **`/account` heeft een paneel "Inloggen zonder KU Leuven"** waar een lid zelf
  een wachtwoord zet (`setOwnPassword`). Het toont ook waarmee je inlogt en waar
  een herstelmail heen zou gaan. Bewust géén huidig wachtwoord vereist: verreweg
  de meesten hebben er nog geen, en wie er wel een heeft zit achter een geldige
  sessie.
- **Het paneel dringt aan wanneer het nodig wordt.** Wie zichzelf als alumnus of
  als niet-meer-studerend aanduidde en nog geen wachtwoord heeft, krijgt het met
  een inktrand en opengeklapt; de rest ziet een gewone kaart.
- **De herstelmail gaat naar het persoonlijke adres** wanneer dat ingevuld is, en
  je kan **met dat adres ook inloggen** (`resolveLoginEmail`). Zonder dat laatste
  is het een val: je herstelt een wachtwoord via je persoonlijke adres en geraakt
  er vervolgens niet mee binnen, want `User.email` blijft het KU Leuven-adres.
  Enkel wanneer het persoonlijke adres precies één account aanwijst; botst het,
  dan faalt de login als een gewone foute login. Raden doen we hier niet.

### Een persoon, een account, ook met een r- en een u-nummer

Een doctoraatsstudent (en een student die bij de KU Leuven werkt) heeft twee
KU Leuven-logins: een r-nummer op `student.kuleuven.be` en een u-nummer op
`kuleuven.be`. Voor de site waren dat twee mensen. Wie met het andere nummer
inlogde, kwam op een tweede, leeg account, zonder zijn lidmaatschap, tickets of
erelidmaatschap (dat is een vlag op één account). En wie daarna een account op
zijn persoonlijke adres maakte, botste in de onboarding op zijn eigen r-nummer.

- **Het lid koppelt zelf, vanaf `/account#kul`.** Een knop start de
  KU Leuven-login opnieuw (`prompt=login`, anders geeft de IdP meteen dezelfde
  sessie terug) en hangt de tweede login aan het account waarmee hij nu
  ingelogd is (`linkSocial`). Daarvoor staat `allowDifferentEmails` aan; dat
  geldt enkel voor deze expliciete koppeling, niet voor gewoon inloggen.
- **Automatisch samenvoegen doen we niet.** Een u-nummer draagt geen r-nummer,
  en op naam koppelen is raden. Het lid weet welke twee nummers van hem zijn.
- **Hangt het tweede nummer al aan een ander account**, dan weigert better-auth
  de koppeling. IT koppelt het dan los op `/admin/gebruikers/<id>` (dat account
  blijft staan, met zijn historiek) en het lid probeert opnieuw.
- **De studentenlogin is de bron voor de status.** Een u-login op een account
  met nog een andere KU Leuven-login zet `firwStudent` en `kulStudent` niet
  (`kulStatusFromThisLogin`). Anders verloor een doctoraatsstudent bij elke
  personeelslogin zijn FirW-status, en daarmee zijn ledenprijs. Een prof met
  enkel een u-nummer krijgt zijn status gewoon van die login.

### Het inlogscherm is één knop, met een regeltje eronder

Verreweg de meeste bezoekers zijn student. Twee even grote formulieren naast
elkaar zetten betekent dat de helft van hen eerst een wachtwoord probeert te
verzinnen dat niet bestaat. Dus: één grote knop "Inloggen met KU Leuven
Authenticator", en daaronder in het klein "Geen KU Leuven student (meer): klik
hier", dat het e-mailformulier openklapt met daarin de link naar registratie en
naar wachtwoord vergeten. Staat SSO uit (geen env-vars), dan staat dat formulier
gewoon open; er valt dan niets te verbergen.

### Ereleden

Een alumnus kan door een beheerder als **erelid** aangeduid worden
(`User.honoraryMember`; nooit door het lid zelf). Daarmee ziet die persoon
ticketsoorten met `TicketAudience.HONORARY`, bijvoorbeeld gratis naar een
cantus.

**De ereleden worden beheerd als tweede lijst op `/admin/leden`** (keuze Leden /
Ereleden bovenaan, `?lijst=ereleden`), met een zoekbalk om iemand toe te voegen
en een intrekknop per rij. Dat was eerst een vinkje op `/admin/gebruikers/<id>`:
wie de ereleden bijhoudt, moest dan elk account apart openen en had nergens een
overzicht van wie het al was. Het recht is `leden.manage`, net als iemand gratis
lid maken; beide geven toegang tot tickets die anderen niet zien. Ereleden
hangen niet aan een academiejaar, dus die lijst heeft geen jaarkeuze. Op de
gebruikerspagina staat de status nog enkel ter info.

Zo'n ticketsoort wordt voor iedereen anders **weggefilterd**, niet uitgegrijsd.
Wat de kring aan haar ereleden geeft, hoort geen zichtbare uitzondering te zijn
waar de rest van de site zich vragen bij stelt; wie geen erelid is, ziet gewoon
het gewone aanbod. `createTicketCheckout` weigert zo'n type ook serverside, met
dezelfde fout als bij een onbestaand type.

**Een erelid is ook lid van de kring**, in elk academiejaar dat hij erelid is
(november 2026, op vraag van wie de ereleden bijhoudt: ereleden kregen geen
ledenprijs en geen ticket "alleen leden"). Dat staat in `userIsMember` als derde
weg naast `firwStudent` en een geactiveerd lidmaatschap, en geldt dus overal
waar de site naar het lidmaatschap kijkt: de ledenprijs, ledentickets, de
ledenplaatsen en "lid" op de deelnemerslijst.

- **Afgeleid, geen `Membership`-rij bij het toekennen.** Een erelid is erelid
  tot een beheerder het intrekt; een rij voor één academiejaar zou op
  14 september vervallen terwijl de vlag blijft staan, en dan stond hetzelfde
  probleem er het jaar nadien opnieuw.
- **Geen aanbod om lid te worden.** `membershipOffer` geeft een erelid niets
  (`already`), zodat /account, /lidmaatschap en de studiebevestiging hem niet
  vragen te betalen voor wat hij al heeft. Die schermen zeggen "Je bent erelid
  van VTK, dus je telt als lid".
- **De ledenlijst op /admin/leden toont enkel rijen**, zoals een student van de
  faculteit die de vraag oversloeg er ook niet in staat. De ereleden hebben
  daar hun eigen lijst.

### Een tickettype kiest zijn kopers, en dat blijft aanpasbaar

Elk tickettype draagt wie het mag kopen: **leden en niet-leden**, **alleen
leden**, of **alleen ereleden**. "Lid" betekent daarbij: iemand met een
VTK-account die ingelogd is. Er bestaat geen lidkaart- of lidgeldmodel in de
database, dus een fijner onderscheid kan dit veld niet maken; het is een drempel
("je hebt hier een account voor nodig"), geen ledencontrole.

**De keuze blijft na het aanmaken aanpasbaar.** Dat is de hele reden dat er een
bewerkpaneel per tickettype is. De voorverkoop gaat vaak eerst open voor leden en
pas later voor iedereen, en dat mag geen archiveren-en-opnieuw-aanmaken vragen:
dat breekt de verkoopcijfers per type en de bestellingen verwijzen naar het oude.

**Een wijziging raakt nooit wat al verkocht is.** De doelgroep wordt enkel bij
het afrekenen gelezen. Iemand die gisteren als niet-lid een ticket kocht, houdt
dat ticket wanneer het type vandaag op "alleen leden" gaat; het alternatief zou
betekenen dat de kring een geldige aankoop intrekt omdat ze zelf van gedacht
veranderde.

### "Ik kom" zonder account, maar enkel bij een alumni-evenement

Bij een evenement met de alumni-doelgroep kan iemand **zonder account** aanduiden
dat hij komt (`CalendarEventGuestInterest`). Bij elk ander evenement kan dat niet:
daar is interesse een ledenmarkering, en een anonieme rij zou de teller waardeloos
maken.

De prijs van die openheid is dat de bezoeker iets over zichzelf zegt: een
afstudeerjaar, of dat hij in VTK zat, of allebei. **De naam is optioneel**: "iemand
van 2004 die in VTK zat komt ook" is al genoeg om een andere alumnus over de
streep te trekken. Een volledig lege rij wordt geweigerd, want die verhoogt enkel
een teller zonder iemand iets te vertellen.

Een cookie (alleen de hash bewaard) laat de bezoeker zijn keuze terugnemen en
houdt dubbele klikken van hetzelfde toestel tegen. Dat is geen waterdichte
fraudebescherming, en die bestaat ook niet zonder login; het is de bewuste ruil
voor het wegnemen van de drempel.

### De aanwezigheidslijst is publiek, en dat is het punt

Op een alumni-evenement staat een tabel met wie er komt: naam, afstudeerjaar, en
of die persoon ooit in VTK zat. **Alleen wie zelf een vakje aanvinkte staat erin**
(`showName` / `showGraduationYear` / `showWasInVtk` op `CalendarEventInterest`,
alle drie standaard uit). Wie enkel "ik kom" duidt, telt mee in het getal en
verschijnt nergens.

De lijst is publiek zichtbaar, ook voor wie niet ingelogd is. Dat is een bewuste
kringkeuze: het domino-effect is de hele reden dat dit bestaat. Een alumnus
beslist te komen wanneer hij ziet dat hij er iemand gaat kennen, en die
overtuiging moet werken vóór hij een account maakt, niet erna.

De drie vlaggen staan **per evenement** en niet op het profiel: "ik wil zichtbaar
zijn op de reünie van mijn eigen lichting" is iets anders dan "ik wil altijd en
overal met naam op de website staan".

### Het adresboek staat naast de opt-in-nieuwsbrieven, niet erin

De mailinglijsten uit `lib/mailinglists.ts` zijn studiegericht: ze eisen een
de expliciete status Student plus een studiebevestiging van het huidige
academiejaar. Een alumnus zonder studentstatus valt daar dus per definitie uit.

Daarom een eigen bron, met twee helften die pas bij de export samenkomen:

- **`AlumniContact`** (`/admin/alumni`, permissie `alumni.manage`): namen die de
  kring van reünies, oud-praesidia en inschrijvingslijsten overhoudt, zonder
  account. Per lichting te beheren, met een plakvenster voor een geëxporteerde
  lijst; zonder dat is vijfhonderd alumni invoeren een middag typen, en dan
  gebeurt het niet.
- **Site-accounts** met `alumni` én `alumniMailOptIn`. Dat vinkje staat in de
  onboarding én in de jaarlijkse bevestiging, samen met het afstudeerjaar en "ik
  heb ooit in VTK gezeten"; die drie verschijnen pas zodra iemand zichzelf als
  alumnus aanduidt.

Ze worden **op e-mailadres ontdubbeld en het account wint**. Een alumnus die later
toch een account maakt, hoeft dus niet handmatig uit het adresboek gehaald te
worden, en niemand krijgt dezelfde mail twee keer.

**Beide bronnen staan ook in het beheerscherm**, niet enkel in de export. Een
beheerder die op een reünie hoort "zet mij ook op die lijst" moet dat kunnen doen
zonder te weten of die persoon toevallig een account heeft. Voer je iemand in wiens
adres al bij een account hoort, dan maken we géén tweede rij maar zetten we dat
account als alumnus in de mailinglijst; de plakimport doet hetzelfde. Aan zo'n
account valt hier maar één ding te wijzigen, en dat is of hij mails krijgt: naam,
afstudeerjaar en VTK-verleden blijven van het lid en staan in zijn eigen profiel.

**Uitschrijven is niet verwijderen.** Een uitgeschreven contact blijft in de tabel
staan met een `unsubscribedAt`, precies zodat de volgende import van een oude
lijst hem niet stilletjes weer toevoegt. Verwijderen is er voor een tikfout of een
dubbele rij.

In Brevo is dit **een eigen lijst met een eigen sync** (`lib/brevo/alumni.ts`,
`Setting`-sleutel `brevo.alumniList`), bewust buiten `BREVO_LIST_KEYS`. Die
lijsten worden elke nacht gereconcilieerd tegen `desiredListKeys()`, dat enkel
naar `User`-rijen kijkt en per definitie geen enkele alumnus teruggeeft; zat de
alumnilijst daarin, dan maakte de reconciliatie ze elke nacht leeg.

Die eigen sync draait wél mee in dezelfde nachtelijke cron-route, want ze haalt
ook de uitschrijvingen uit Brevo op (zie "Uitschrijven komt uit Brevo terug").
Zonder dat zou een alumnus die op de uitschrijflink klikt pas uit de lijst vallen
wanneer iemand toevallig op de sync-knop in het beheer drukt, en tot dan in elke
export blijven staan.

---

## Wie een evenement organiseert, is niet altijd wie het beheert

Een `CalendarEvent` hangt aan één `Group`, en die groep bepaalt wie het evenement
mag bewerken (`calendar.create` binnen de eigen groep, `calendar.manageAll`
erboven). Tot september 2026 was diezelfde groep ook overal de organisator: op de
eventpagina, in de kalender, op de homepage en in de app stond gewoon haar naam.

Dat klopt niet altijd:

- **Crossovers.** Een TD samen met Industria of een cantus met Wina wordt door
  één van de twee kringen in onze kalender gezet. "Activiteiten" er dan alleen
  boven zetten, wist de andere kring uit.
- **Evenementen die een partner koopt.** Een bedrijf betaalt om zijn eigen
  activiteit in onze kalender te krijgen. Iemand van VTK beheert die rij, maar
  VTK organiseert niets: de bezoeker moet de partner zien staan.

Daarom is er `CalendarEvent.organiserName`: **één optioneel vrij tekstveld naast
de groep, niet in plaats ervan.** Staat het leeg, dan verandert er niets en blijft
de groepsnaam de organisator. Staat het ingevuld, dan vervangt die naam de
groepsnaam overal waar een bezoeker leest van wie het evenement is: de kop en het
infokaartje van de eventpagina, het label in de agendalijst en de voorvertoning op
/kalender, en `groupName`
in de app-API. `lib/calendar/organiser.ts` is de enige plaats waar die keuze
gemaakt wordt; roep die helper aan in plaats van de groepsnaam opnieuw te picken.

Drie keuzes die daarbij horen:

- **De beherende groep blijft de beherende groep.** Er verandert niets aan de
  rechten, aan wie het evenement in /admin/kalender ziet staan, of aan het
  logistiek- en ticketevent eronder. Het veld is een label voor bezoekers, geen
  tweede eigenaar. Daarom blijft `groupSlug` in de app-API ook de echte groep,
  ook al draagt `groupName` er de organisator.
- **Eén taalloze naam, geen NL/EN-paar.** Een organisator is een eigennaam
  ("Industria", "Bosch", "VTK × Wina") en die vertaalt niet. De taalkeuze geldt
  enkel nog voor de terugval op de groepsnaam.
- **Geen koppeling naar een externe organisatie.** Geen tabel met partners, geen
  logo, geen link: dat zou een tweede partnerbeheer worden naast de
  hoofdpartners op de homepage, voor een naam die één keer per evenement
  ingetikt wordt. Wie de bezoeker naar de partner wil sturen, heeft daar al
  `CalendarEvent.url` voor.

Het label op de eventpagina heet daarom "Organisator" en niet meer "Groep": dat
opschrift klopt in beide gevallen.

### De knop naar `CalendarEvent.url` draagt zijn eigen tekst

Die knop zei altijd "Externe eventlink". Dat zegt enkel dat je de site verlaat,
niet wat er aan de andere kant staat, terwijl die link in de praktijk bijna altijd
iets concreets is: de inschrijvingen van een partner, de ticketverkoop van een
andere kring, een infopagina. `urlLabelNl` / `urlLabelEn` laten de redacteur er
"Inschrijflink" of "Ticketverkoop" van maken; leeg blijft de oude tekst staan.

- **Wél een NL/EN-paar, anders dan `organiserName` hierboven.** Dit is geen
  eigennaam maar knoptekst, en die vertaalt wel.
- **Het Engels valt terug op het Nederlands, niet op de standaardtekst.** Wie één
  veld invult, bedoelt dat voor beide talen, en "Inschrijflink" is op de Engelse
  site nog altijd duidelijker dan "External event link".
- **Hoogstens veertig tekens.** Het is een knop naast "Zet in mijn agenda" en
  "Terug naar kalender", geen zin.
- **De app toont dezelfde tekst.** `urlLabel` in de app-API komt al opgelost in
  de gevraagde taal binnen; de app koos vroeger zelf "Meer info", waardoor
  dezelfde link daar anders heette dan op de site.

`lib/calendar/eventLink.ts` is de enige plaats waar die keuze gemaakt wordt.

---

## Doelgroepen zijn een label, geen slot

Een `CalendarCategory` met een `audience` (eerstejaars, internationaal,
laatstejaars, alumni) zegt voor wie een evenement bedoeld is. Tot augustus 2026
verborg de site zo'n evenement ook voor wie er niet bij hoorde: op de homepage, in
de zoekresultaten en in de app zag een tweedejaars geen enkele alumni-activiteit.

Dat is de omgekeerde wereld voor een kring die net wil dat mensen ontdekken wat er
allemaal is. **Standaard staat nu alles overal.** Het filter blijft bestaan als
persoonlijke voorkeur: `User.calendarOnlyMyAudiences` (op /account) houdt de
algemene evenementen plus de eigen doelgroepen over, en geldt dan op de homepage,
de kalender, de zoekresultaten, de app en de persoonlijke agendafeed. Gebruik
`viewerAudienceFilter()` en niet `audienceFilter(await viewerAudiences())`: die
laatste combinatie negeert de voorkeur.

Op /kalender staat de chip "Afstemmen op mijn profiel"; zijn beginstand komt uit
die accountvoorkeur. **Sinds september 2026 bewaart de chip ook**: wie hem
aanvinkt, zet de accountvoorkeur aan, en /kalender opent de volgende keer zo.
Daarvoor gold hij enkel voor dat ene bezoek, en moest je hem telkens opnieuw
aanzetten. Er is bewust geen tweede, kalender-eigen voorkeur: het vinkje op
/kalender en dat op /account zouden anders uit elkaar lopen. Het gevolg is dat
de chip ook de homepage, de zoekresultaten, de app en de persoonlijke agendafeed
mee omzet. Zonder account wordt er niets bewaard.

### Zij-instromers, en een doelgroep zonder profielregel

Tot oktober 2026 moest elke doelgroep op /admin/kalender/categorieen aan één van
de vier profielregels hangen (eerstejaars, internationals, laatstejaars,
alumni). Een doelgroep "Zij-instromers" was daardoor niet aan te maken zonder te
liegen: ze zou als eerstejaars of alumni gefilterd worden. Dat is op twee
manieren opgelost.

**Zij-instromer is nu een vraag in het studieprofiel** (`User.sideEntrant`),
naast internationale student, en een doelgroep met een eigen regel
(`CalendarAudience.SIDE_ENTRANTS`). Net als `internationalStudent` valt het uit
geen ander veld af te leiden: een zij-instromer zit in een gewoon masterjaar.
Bestaande leden staan op `false`, wat "niet aangeduid" betekent; ze vinken het
aan op /account of bij de jaarlijkse studiebevestiging. Het is enkel een
kalenderdoelgroep: er is geen ticketsoort "enkel zij-instromers"
(`TicketAudience`), dus de ticketshop negeert het veld.

**Daarnaast kan een doelgroep niet gekoppeld zijn** (`CalendarAudience.CUSTOM`),
voor een groep waar het profiel niets over zegt (bv. de masterstudenten van één
richting). Dat is de standaard op het toevoegformulier: die met een regel
bestaan al, dus een nieuwe is bijna altijd een eigen groep. Zo'n doelgroep
gedraagt zich als elke andere (eigen rij met doelgroepfilters, eigen pagina en
feed, opvallend label op het evenement, geen standaardbanner), met twee
verschillen:

- **De profielfilter verbergt ze voor niemand.** Het profiel zegt niet wie erbij
  hoort. Wegfilteren zou het evenement dus net verbergen voor wie het bedoeld is
  en de kalender op het eigen profiel afstemt, en een label mag geen slot
  worden. Dat geldt ook naast een gekoppelde doelgroep: een evenement voor
  "eerstejaars en de masterstudenten Architectuur" blijft bij iedereen staan
  (`audienceFilter` in `lib/calendar/audience.ts`).
- **Wie de categorie volgt, krijgt de pushmelding**, zonder profielcontrole.
  Bij een gekoppelde doelgroep krijgt een volger ze enkel bij een passend
  profiel; hier valt dat niet na te gaan.

Het label op de eventpagina is bij een niet-gekoppelde doelgroep de naam van de
categorie en geen zin als "Voor eerstejaars": die zinnen zijn per vaste
doelgroep geschreven, omdat "Voor " plus een vrije naam geen Nederlands
oplevert.

### Er is geen ledenexclusief evenement meer

`EventVisibility.MEMBERS` is verdwenen (migratie
`20260826110000_drop_event_visibility`). VTK plant niets in wat niet op de
publieke kalender mag staan; wat wél besloten is (een vergadering, een intern
moment) staat sowieso nergens in `CalendarEvent`. De vlag leverde vooral een
extra regel in elke query op en een keuzelijst in de admin die niemand ooit anders
zette.

Wie een evenement niet online wil, zet het op **concept** (`publishedAt = null`).
Dat is sinds dezelfde release ook terug te draaien vanaf een gepubliceerd event
("Terug naar concept", met bevestiging: het verdwijnt meteen van de kalender, de
homepage, de feeds en de app, maar inhoud, categorieën, tickets en formulier
blijven bewaard).

---

## Abonneren op de kalender: vier samenstellingen

De abonneerknop wees vroeger naar de feed van de filterchip die toevallig aanstond
(zonder dat ergens te zeggen). Dat is de soort stille koppeling waar iemand pas
achter komt wanneer hij drie maanden later geen enkel evenement in zijn agenda
ziet.

Nu zegt de knop wat ze gaat doen ("Abonneren op de alumni-kalender") en zet een
dialoog de vier zinvolle keuzes naast elkaar:

1. **de hele kalender**: alles, alle doelgroepen inbegrepen;
2. **algemene evenementen + één doelgroep**: het antwoord voor een alumnus: de
   alumni-avonden én de fuiven waar iedereen welkom is, maar niet de
   eerstejaarsdoop;
3. **enkel die doelgroep of categorie**;
4. **een eigen selectie** van categorieën.

Dat gebeurt met **parameters op de bestaande feed-URL** (`?c=alumni&algemeen=1`)
en niet met een nieuw pad per combinatie. Een agenda-abonnement is een URL die
jaren in iemands telefoon blijft staan; hoe minder verschillende vormen daarvan
rondzwerven, hoe minder er ooit stil kapotgaat. `/api/calendar/feed/c/<slug>.ics`
blijft bestaan voor wie zich al abonneerde.

De dialoog zegt er ook bij dat het via je agenda-app, Google Calendar of een
abonnementslink gaat. "Abonneren" alleen laat in het midden of je een bestand
krijgt, een mail, of iets in je agenda, en dat is precies de onduidelijkheid die
maakt dat mensen er niet op klikken.

### De filterchips zijn links, geen knoppen

Elke categorie heeft een eigen pagina (`/kalender/alumni`), en die hoort in de
adresbalk te staan: dan is ze deelbaar, staat ze in de geschiedenis, en ziet
iemand die op "Alumni" duwt meteen **dat** er een alumnikalender bestaat. De chip
die al aanstaat wijst terug naar `/kalender` en zet zichzelf dus uit.

Gevolg: de gekozen categorie is geen clientstate meer maar de route zelf, en de
chips blijven ook op een categoriepagina staan (ze verdwenen daar vroeger, zodat
je van `/kalender/alumni` niet naar `/kalender/sport` kon zonder terug te gaan).

### Legende en abonneren staan boven het raster

Ze stonden als kolom van 260 pixels rechts naast de kalender en aten daarmee een
vijfde van de breedte op. In een dagcel bleef dan geen ruimte over voor een
eventtitel: je las "Alumni-r..." en moest klikken om te weten wat er stond. De
legende is een handvol korte namen die evengoed naast elkaar passen; de kalender
is het scherm.

### Klikken op een evenement opent eerst een kaartje

In een cel van het maandraster past hoogstens een afgekapte titel. Meteen
doorsturen naar een volledige pagina is dan een dure manier om te ontdekken dat je
het verkeerde evenement aanklikte. Een klik opent daarom een voorvertoning met de
volledige titel, een samenvatting, waar en wanneer, en de teller; de knop eronder
gaat pas naar de eventpagina. De `href` blijft op het element staan, zodat
middenklik, ctrl-klik en een zoekmachine nog altijd een echte link zien.

In dat kaartje staat ook **"ik kom naar dit evenement"**. Wie in de kalender op
iets klikt, heeft precies dán de vraag "ga ik?" in zijn hoofd; hem daarvoor eerst
naar een tweede pagina sturen kost de helft van de klikken. Een bezoeker zonder
account krijgt er een link naar de eventpagina: het gastformulier vraagt een
afstudeerjaar of een VTK-verleden, en dat hoort niet in een kaartje van tien
regels.

Op de eventpagina zelf staat dezelfde knop **in de knoppenrij** naast "Tickets
kopen" en "Zet in mijn agenda". Het is dezelfde soort beslissing over dit
evenement; een eigen box eronder maakte er een tweede, zwaarder ogende sectie van
die je pas zag na de beschrijving. Wat er méér nodig is (de
zichtbaarheidsvakjes, of het gastformulier) klapt open over de volle breedte van
die rij.

---

## Bonnetjes betalen aan een toog

Shiftbonnetjes bestonden al: één per begonnen uur, uit te betalen door een
beheerder of aan de afhaalbalie op te gebruiken voor een broodje. Wat erbij komt
is een derde weg: de student toont een QR in de app, een praesidiumlid scant hem
en tikt een bedrag in.

**Het heet "bonnetjes" en niet iets nieuws.** De admin, de mails en de
afhaalbalie zeggen het al zo; er een tweede woord naast zetten (VTK-coins, punten)
levert precies het soort discussie op waar aan een toog geen tijd voor is.

**Het saldo blijft één getal op één plek**: `Shift.reward` min
`ShiftParticipant.rewardPaid`. Er is geen aparte portefeuille, want dan zouden er
twee saldo's zijn die uit elkaar kunnen lopen, en dan is geen van beide nog te
vertrouwen. `ShiftRewardRedemption` is het logboek van deze derde weg, niet de
waarheid; dat staat ook in de app onder de historiek, want een lijst die niet
optelt naar het getal erboven is anders gewoon verwarrend.

Drie regels die het misbruik afdekken dat er anders zou zijn:

- **Aanvaarden zit achter een eigen recht** (`shift.rewardRedeem`), niet achter
  "zit in een praesidiumpost". Dit raakt geld aan, en het moet iemand afgenomen
  kunnen worden zonder hem uit zijn post te zetten. De seed geeft het aan de
  basisrol `praesidium`, dus in de praktijk heeft elk praesidiumlid het meteen.
- **Je kan niet bij jezelf afboeken.** Wie mag aanvaarden heeft zelf ook
  bonnetjes; zijn eigen pas scannen is de kortste weg naar een gratis pint zonder
  dat er iemand meekijkt.
- **Opzoeken en afboeken zijn twee stappen.** Wie scant, ziet eerst de naam en het
  saldo en tikt dan pas een aantal in. Eén gecombineerde beweging zou betekenen
  dat je afboekt bij iemand die je nog niet herkend hebt.

De pas zelf leeft twee minuten en vernieuwt zichzelf. Een QR die uren geldig
blijft, staat na één keer tonen in een groepschat. De prijs is dat je hem niet
offline kan tonen; aan een balie staat altijd iemand met netwerk. Een **ticket**
is bewust het omgekeerde: dat wordt uit de leescache getekend en werkt zonder
netwerk, want aan de ingang van een zaal is dat er vaak niet.

---

## Inchecken aan de fakbar met een opgehangen QR

Naast de kaartlezer aan de bar hangt een QR. Wie hem met de app scant, krijgt
dezelfde check-in als wie zijn studentenkaart voorlegt. De kaartlezer blijft: dit
is een tweede weg voor wie zijn kaart niet op zak heeft, geen vervanging.

**De beperking is echt en we lossen ze niet op in het token.** Die code hangt daar
maanden en verloopt dus niet; wie er een foto van neemt, heeft hem voorgoed. Een
rollende code zoals bij de scanner-uitnodiging kan niet, want daar hoort een
scherm bij en de Pi heeft er een van twee regels van zestien tekens.

Wat de code waardeloos maakt buiten de bar zijn drie grendels die er niet in
zitten:

1. **'t ElixIr moet op dat moment open gemeten worden.** De geluidsmeting die de
   openingsstatus op de site voedt, is hier de poort; is ze verouderd of stil, dan
   telt er niets. Dit is de grendel die er echt toe doet, want hij maakt de code
   buiten de openingsuren nutteloos.
2. **Eén keer per bardag**, precies zoals bij de kaartlezer. Dezelfde
   `registerCheckin`, dus dat kan niet uit elkaar lopen.
3. **Er moet een account met een r-nummer achter zitten.** De stand hangt aan het
   r-nummer.

Wie de code doorstuurt naar iemand die niet in de bar staat, geeft die persoon dus
hoogstens één check-in op een avond dat de bar toch open is. Dat is aanvaardbaar
voor een spaarkaart voor pinten; het zou dat niet zijn voor iets met geldwaarde,
en daarom hangt betalen met bonnetjes aan een kortlevende pas en niet aan een
opgehangen code.

## Samen blokken: studietijd meten onder vrienden

De app kan je studietijd meten en die naast die van je vrienden zetten. Dat is
geen ranglijst van VTK maar een blokgroep: je maakt er een, je deelt de code, en
binnen die groep zie je van elkaar wie er nu zit.

**Waarom de groep vooraan staat en niet je eigen cijfer.** Een ranglijst
motiveert de eerste drie. Wat wél voor iedereen werkt is de reden waarom mensen
naar de bib gaan terwijl ze thuis dezelfde stoel hebben: er zit iemand naast je.
Het scherm opent daarom met wie er nu bezig is en hoelang al, met jouw plaats er
leeg naast. De cijfers staan eronder, niet erboven.

**Er is geen ranglijst per opleiding en geen VTK-brede lijst.** Studietijd is
persoonlijk, en een kringbrede lijst meet vooral wie geen leven heeft. Niemand
gaf zich daarvoor op. Je totalen zijn zichtbaar voor wie in dezelfde groep zit en
voor niemand anders; stap je eruit, dan ben je weg uit die lijst.

**De uitzondering is het praesidium** (eind november 2026). Wie op een post van
het huidige werkingsjaar staat, zit vanzelf in de groep "Praesidium 26-27", met
een competitie per persoon en per post. Het praesidium is geen willekeurige groep
studenten maar een ploeg die elkaar kent en dat zo vroeg; daarom hoeft er niemand
eerst een code rond te sturen. Het blijft wel een keuze: wie uitstapt, blijft
eruit tot hij zelf terugkomt of tot het volgende werkingsjaar
(`StudyProfile.praesidiumLeftYear`). De groep staat niet in de databank maar volgt
uit de posten, dus wie van post wisselt of erbij komt, staat er meteen goed in.
**Een post telt met het gemiddelde per lid**, niet met de som: anders wint de
grootste post altijd. Naast deze week is er een tweede stand, sinds het begin van
de blok of daarbuiten van het semester (`studyPeriod` in
`lib/app-api/studyGroups.ts`, een tabel met vaste startdata). Het vak waaraan
je werkt mag je bovendien per sessie verbergen: dan telt de tijd wel mee maar
staat er niet bij waarvoor.

**De teller loopt door buiten de app** (november 2026; tot dan was weg uit de
app pauze). Wie gaat studeren, legt zijn telefoon weg, en een teller die dan
stilvalt meet net het studeren niet. Een pauze neem je nu met de knop, en een
pauze korter dan een minuut telt niet mee. Wat het misbruik tegenhoudt, is het
levensteken: blijft de app langer dan drie uur dicht, dan telt de sessie tot drie
uur na het laatste levensteken en sluit ze daar. Anders levert een telefoon die
's avonds leegloopt, of een teller die iemand vergat, de volgende ochtend een
nacht op. Boven de acht uur netto wordt een sessie afgekapt.

**Enkel tijd met de apps op slot telt in de ranglijst** (december 2026). De app
kan de andere apps op je telefoon op slot zetten zolang de teller loopt, alles
behalve wat je zelf toelaat, zoals Deep Focus in Forest. Zonder slot mag je blijven
meten, en je eigen cijfers tellen dat; in de ranglijst van een groep en van het
praesidium telt het niet. Een pauze haalt het slot eraf en telt dan volledig als
pauze, zonder de marge van een minuut. De regel gaat in op
`STUDY_LOCK_REQUIRED_FROM` en raakt niets van ervoor. Ze staat uit tot Apple
Family Controls goedkeurde: anders staat elke iPhone op nul. Een sessie gestart
op Burgieclan heeft geen slot en telt dan dus ook niet mee.

**Een sessie hoort bij de dag waarop ze begon.** Wie om half twaalf 's avonds
begint en tot twee uur doorgaat, heeft dat op één avond gedaan. Die tijd over twee
kalenderdagen splitsen zou een reeks breken die niemand gebroken heeft.

**De code is de hele toegangscontrole.** Zes tekens, in een alfabet zonder de
tekens die je verkeerd overtikt. Dit is een blokgroep onder vrienden en geen
kluis; wie de code heeft, mag erbij. Wie de groep maakte, kan iemand er weer
uitzetten, want een code die rondgaat belandt vroeg of laat bij iemand voor wie ze
niet bedoeld was. Vertrekt de eigenaar zelf, dan gaat de groep naar wie er het
langst in zit; vertrekt de laatste, dan verdwijnt de groep, want een lege groep
met een rondslingerende code is niets dan een val.

**Het groepsdoel is er om het coöperatief te maken.** Samen honderd uur halen is
iets waar de laatste in de lijst ook aan meedoet, en dat is in een blokgroep
meestal het punt. Zonder zo'n doel blijft er enkel een wedstrijd over, en die
wint altijd dezelfde.

**Starten stuurt de groep geen bericht meer** (december 2026). Dat bericht vertrok
één keer per groep per dag, en in een grote groep zette iedereen het uit.

### Samen blokken als pixelstad

In december 2026 kwamen er gebouwen in de plaats van de skyline met verdiepingen. De
bedoeling was dat studenten dit liever gebruiken dan Forest of YeolPumTa, en daarvoor
moet het ook iets van Leuven zijn. Je kiest een gebouw uit Leuven of van campus
Arenberg, en je bouwt het door te studeren. Een park duurt tien minuten, de
Universiteitshal zes uur. De getallen staan in `STUDY_BUILDINGS` (contract). Tot en met
de CBA (45 minuten) zijn ze nooit veranderd, zodat er genoeg blijft voor een korte
sessie. Wat al af was, blijft af: dat staat bij het gebouw zelf en wordt niet herrekend.

**Vier grote bouwwerken zijn een doel en geen timer** (`STUDY_LANDMARKS`): de
universiteitsbibliotheek (50 uur), imec (100), het kasteel (200) en het stadhuis (300).
Je kiest er één, en alles wat je vanaf dan studeert telt ervoor, naast het gewone gebouw
van je sessie. Zo blijft een korte sessie iets opleveren en is er toch iets dat een heel
semester duurt. Tijd van voor je keuze telt niet mee. Wissel je, dan houdt het vorige
zijn uren. Elk kan je één keer bouwen, en ze leveren geen muntjes op: die verdien je al
per sessie. De stand wordt nergens bewaard maar is de som van de sessies die ervoor
telden (`StudySession.landmark`). Wie er een bouwde toen ze nog een timer hadden (de
eerste dagen van december 2026), houdt die in het klein.

**Vroeger stoppen laat een werf staan, geen dode boom.** Wat je studeerde, is
gestudeerd. Onder de vijf minuten bewaren we geen gebouw; de tijd telt wel. Loopt de
timer af en ben je nog bezig, dan telt de tijd gewoon verder.

**Muntjes zijn geen bonnetjes en niet te koop.** Je krijgt er één per vijf minuten met
je andere apps op slot, en een extraatje wie zijn timer uitzit of zijn dagdoel haalt
op een reeks. Je koopt er avatars, thema's, stukken voor je figuur en een vrije dag
mee, en niets anders. Een extraatje per gebouw is er enkel vanaf een halfuur, want
anders is twaalf keer een park lonender dan één bibliotheek.

**Er staat een rem op.** Boven acht uur op een dag en tussen één en zes uur 's nachts
verdien je niets. De tijd telt dan wel. Een app die blokken beloont, mag slapen niet
bestraffen.

**Een vrije dag breekt de reeks niet.** Ze kost muntjes, er is er hoogstens één per
week, en ze kan ook nog voor gisteren. Een reeks die op één zieke dag sneuvelt, doet
mensen stoppen.

**Je avatar vervangt je profielfoto enkel in een blokgroep.** Nergens anders op de
site of in de app.

**Jezelf als figuur maken kost niets** (december 2026, `STUDY_LOOK_SLOTS`). In elk vak
is er genoeg dat gratis is; enkel wat opvalt, kost bakstenen. Wat je kocht, blijft van
jou, ook wanneer je het niet draagt. Een lijst kopen is alles of niets, zodat niemand
de helft betaalt van een figuur die hij daarna niet kan bewaren. De server beslist wat
er bestaat, wat het kost en wat je mag dragen; de site zelf toont nergens een figuur.

**Berichten tussen groepsgenoten zijn begrensd** (`lib/app-api/studyNudges.ts`). Wie
bezig is, kan de groep vragen om pauze te nemen, één keer per halfuur. In de
praesidiumgroep gaat dat enkel naar wie nu zelf bezig is. Iemand aanmoedigen, of vragen
of hij niet moet studeren, kan één keer per dag per persoon. Dat tweede komt hoogstens
drie keer per dag aan, en enkel tussen 9 en 21 uur. Elk soort kan je uitzetten onder
Meldingen. Uit de praesidiumgroep komen ze standaard niet aan (`study.praesidium`): daar
zit je vanzelf in, dus wie ze wil, zet ze zelf aan. Ze halen de drempel van "Wanneer de app een pushbericht stuurt" niet; ze
mogen omdat een vriend ze stuurt en niet VTK.

**Een groep toont ook vorige weken en maanden, maar niet van voor ze bestond.** Wie in een
groep stapt, koos er niet voor om zijn oude tijd te tonen. De praesidiumgroep gaat terug
tot het begin van het werkingsjaar. Je eigen statistieken (per uur, per dag, per vak)
ziet niemand anders.

**Wie er over je eiland wandelt, levert een paar muntjes op** (`STUDY_VISITORS`). Elke dag
lopen er twee van de twaalf rond; de server kiest ze uit het lid en de datum. De eerste
keer dat je iemand aantikt, krijg je vijf muntjes, daarna één, en hoogstens één keer per
dag. Dat is de enige manier om muntjes te krijgen zonder te studeren, dus het blijft klein:
een avatar kost er zestig of meer. Bij een bestaande persoon staat enkel een controleerbaar
feit. Wil iemand er niet in, haal dan de sleutel uit de lijst.

**Wat er bewust niet in zit:** een VTK-brede ranglijst, betalen voor muntjes, en een
straf voor wie stopt.

## Rekeningen (de opvolger van billsheet)

Een lid koopt iets voor VTK; die kost moet terug bij het lid geraken en bij de
boekhouder. Dat liep tot 2026 via **billsheet**, een aparte Next.js-app op
Supabase met een eigen ledenlijst, een eigen login en een eigen postenlijst.
Alles daarvan zit nu in `/admin/rekeningen`. De werkende keuzes:

**De boekhouder wil één vast blad, dus dat blad blijft.** `blad.pdf` staat onder
`apps/web/public/rekeningen/`, en `lib/rekeningen/report.ts` vult het in op exact
dezelfde coördinaten als billsheet. De bladen van vóór en na de overstap liggen
bij de boekhouder in dezelfde map; ze moeten er dus hetzelfde uitzien. Een
mooiere, zelfgetekende PDF was hier de verkeerde verbetering.

**De bestandsnaam is `JJ-JJ_POST_ACTIVITEIT_OMSCHRIJVING_BEDRAG`**
(`26-27_Fakbar_Doopcantus_Bierbestelling_248.9.pdf`), op vraag van Beheer in
oktober 2026. In september stond er nog `26_27` en geen omschrijving, omdat die
toen een hele zin was ("Een kleine vuilbak voor secri aangekocht in de action").
Sindsdien zijn activiteit en omschrijving kort (zie hieronder), en dan zegt de
omschrijving wél iets in een map vol bladen. Het jaar staat er weer als `26-27`,
zoals op het blad zelf. De download en de bijlage van de mail naar de boekhouder
dragen dezelfde naam (`expenseReportFilename`). Een rij in de lijst heeft daarom
een vierde knop die het blad meteen downloadt, naast "Blad bekijken": wie een
reeks rekeningen in een map wil zetten, hoeft niet voor elke rekening het
voorbeeldvenster te openen. Draaien kan enkel in dat venster.

**Activiteit en omschrijving zijn een paar woorden; uitleg gaat in de
opmerking.** Standaard drie woorden per veld, in te stellen onder Rekeningen →
Instellingen (`maxWords` in `expenses.config`). Ze staan in de bestandsnaam, en
een naam van tachtig tekens leest niemand meer in een verkenner. Wat er verder te
zeggen valt (waarvoor precies, voor wie, waarom dit bedrag) gaat in
`Expense.comment`, een vrij veld dat niet op het blad en niet in de bestandsnaam
komt. Een rekening van voor die grens houdt haar lange omschrijving: de grens
geldt pas wanneer iemand het veld wijzigt, in het formulier en in de action.

**Groep 5 valt bij de rekeningen uiteen in praeses, vice, secretaris en beheer.**
Op de site is het één post, maar die vier houden elk een eigen budget bij en de
boekhouder wil ze apart. De rekening blijft aan Groep 5 hangen (`groupId`), zodat
de toegang van de post niet verandert; de deelpost staat in `postLabel`, en dus
op het blad en in de bestandsnaam. Groep 5 zelf is geen keuze meer. Een oude
rekening op "Groep 5" toont bij bewerken een lege postkeuze, zodat je er een
deelpost aan geeft. De lijst staat in `EXPENSE_POST_SPLITS`, op de code van de
post; een andere post opsplitsen is daar één regel.

**Wie geen Beheer is, ziet enkel of er terugbetaald is.** "Door te sturen", "In
te boeken" en "Afgehandeld" zijn het werk van Beheer en de boekhouder. Een lid
dat iets voorschoot, heeft één vraag: heb ik mijn geld al terug? Indieners en
postbeheerders zien dus "Terug te betalen", "Terugbetaald" of "Kaart VTK"
(`reimbursementState`), ook in de tabs en de cijfers bovenaan. Dat kijkt naar
`paidAt` en niet naar de workflowstatus: een rekening die ingeboekt is voor ze
terugbetaald werd, is voor het lid nog open. De datums van doorsturen en
inboeken gaan in die weergave ook niet mee naar de browser.

**De mededeling van een terugbetaling staat klaar om te kopiëren.** Beheer schreef
voor elke overschrijving "Terugbetaling Voornaam Achternaam - Post - Activiteit" over in
de bankapp. Bij een rekening met een persoonlijke kaart staat die tekst nu in het
detail met een kopieerknop, net als het IBAN. Enkel voor wie terugbetaalt.

**De lijst staat op indiendatum, en wat je nog niet opende, staat gearceerd.** Op
de datum van de uitgave zakte een bonnetje van een maand geleden dat vandaag
binnenkwam meteen onder de vouw, en zag niemand het. Sorteren op die datum kan
nog met één klik (`?sorteer=datum`); de datumkolom toont dan die datum vooraan
en de andere eronder. "Gezien" is per gebruiker (`ExpenseView`), want elk lid van
Beheer moet zelf zien wat er voor hem nieuw is, en het is pas gezien wanneer je
de rekening opent. Je eigen rekeningen en die van voor de invoering
(`EXPENSE_VIEWS_SINCE`) gelden als gezien; anders stond de hele historiek
gearceerd.

**Het bonnetje kan gedraaid worden voor het vertrekt.** Een kassaticket komt van
een telefoon en ligt vaak op zijn kant. Het voorbeeldvenster genereert bij elke
draai gewoon een nieuw blad; wat je ziet is exact wat je downloadt of doorstuurt.
Billsheet had dit ook, en het is geen luxe: zonder dat krijgt de boekhouder een
liggende bon.

**Vier statussen, afgeleid uit drie datums.** `paidAt` (terugbetaald), `sentAt`
(blad vertrokken naar de boekhouder), `bookedAt` (boekhouder bevestigde). Daar
volgen "terug te betalen → door te sturen → in te boeken → afgehandeld" uit. Er is
bewust géén statuskolom in de database: die kan afwijken van de datums, en dan
weet niemand meer welke van de twee klopt. De statustabs bovenaan het overzicht
zijn dus gewoon vier `where`-fragmenten.

**Een rekening met de VTK-kaart staat meteen op "terugbetaald".** Er is niets
terug te betalen: het geld ging nooit uit de zak van het lid. Zo blijft de lijst
"terug te betalen" precies het bedrag dat nog ergens naartoe moet, wat de vraag is
die Groep 5 elke week stelt. Billsheet deed hetzelfde (`paid: values.paymentMethod
=== "vtk"`), en het is de reden dat het cijfer bovenaan bruikbaar is.

**Terugbetaald, doorgestuurd of ingeboekt = niet meer aanpasbaar.** Het bedrag op
het blad moet gelijk blijven aan wat er uitbetaald en geboekt is. Wie het toch moet
rechtzetten, haalt eerst het vinkje weg; dat kan enkel Groep 5. Nieuw tegenover
billsheet is dat de **indiener zelf** zijn rekening mag corrigeren zolang er niets
van dat alles gebeurd is: een tikfout in het bedrag was anders een berichtje naar
Groep 5.

**"Doorgestuurd" is geen vinkje.** Het wordt gezet door de mail effectief te
versturen, niet door te beweren dat je dat deed. Zonder mailserver weigert de
actie dus in plaats van een blad af te vinken dat nooit vertrok (zie de
waarschuwing bovenaan `@vtk/mail`); je kan het blad dan downloaden en zelf mailen.

**Een standaard-IBAN is optioneel; de rekening blijft een momentopname.** Wie
rekeningen mag indienen, stelt onder Rekeningen → Mijn rekeningen een standaard
in of wijzigt die. Bij een persoonlijke betaling vult het formulier die vooraf in,
maar het veld blijft per rekening aanpasbaar en opslaan verandert de standaard
niet. `Expense.iban` houdt dus het nummer waarmee precies die uitgave
terugbetaald moet worden; een latere wijziging aan `User.defaultIban` herschrijft
geen bestaande rekeningen. De standaard zit ook in de eigen gegevensexport en
wordt bij accountwissing verwijderd.

**Het rekeningnummer zit niet in de onboarding en niet in het profiel.** Het
stond eerst onder "Terugbetalingen" in het profielformulier, en dus ook in de
onboarding van elk nieuw lid. De meeste leden dienen nooit een rekening in, en een
rekeningnummer is geen gegeven dat de kring van iedereen hoeft te vragen. Het
staat daarom enkel bij de rekeningen zelf, waar alleen komt wie
`expenses.submit` of een beheerrecht heeft. Het profielformulier raakt het veld
ook niet meer aan: anders zou elke gewone profielopslag het wissen.

**De postnaam wordt vastgeklikt bij het indienen.** `Expense.postLabel` is een
kopie van de naam zoals de post op dat moment heette, naast de gewone
`groupId`-relatie. Die naam staat op het blad bij de boekhouder; hernoemt de post
later, dan mag zijn map niet ineens twee namen bevatten voor hetzelfde jaar.

**Er is geen gebruikersbeheer meer.** Billsheet had een eigen `profiles`-tabel met
`admin`, `allowed_posts`, naam, post en IBAN, plus registratie op `@vtk.be` en een
wachtwoordreset. Dat is nu de gewone toegangscontrole van de site: posten,
rollen en KU Leuven SSO. `expenses.submit` zit in de rol `praesidium` (dus elke
post), `expenses.manage` in de rol `admin` (dus IT en Groep 5), en
`expenses.managePost` is er voor een postverantwoordelijke die de rekeningen van
zijn eigen post wil opvolgen.

**Een werkgroep die zelf terugbetaalt, vinkt dat ook zelf af.** Sommige
werkgroepen betalen hun leden terug van hun eigen rekening, en Beheer moest dan
op hun woord het vinkje zetten. Daar is sinds oktober 2026 een eigen recht voor,
`expenses.reimbursePost`, dat je via een rol aan de verantwoordelijke van een
werkgroep geeft (LEADER-grant). Het is bewust smal: enkel het vinkje
"terugbetaald", enkel bij rekeningen van de eigen post of werkgroep die met
eigen kaart betaald werden, en enkel zolang Beheer ze nog niet doorstuurde of
inboekte. Daarna ligt het bedrag bij de boekhouder en hoort rechtzetten bij
Beheer. Bewerken en verwijderen zitten er niet in, en het recht hangt niet aan
`expenses.managePost`: dan kreeg elke postbeheerder het erbij, en dat is precies
het gat dat billsheet had. Wie het vinkje zette, staat bij de rekening en in het
adminlogboek.

**Wat billsheet fout deed en hier niet meer kan.** `requireAdmin` liet een
post-beheerder door voor `setPaid`, `setBooked`, `updateBill` én `deleteBill`
zónder ooit te toetsen of de rekening bij zijn post hoorde; enkel de *lijst* werd
in de browser gefilterd. Wie een id kende, kon met één POST elke rekening van de
hele kring op betaald zetten. Elke check zit nu serverkant en op de rekening zelf
(`lib/rekeningen/server.ts`).

**Bonnetjes gaan niet door `/api/media`.** Die route vraagt niets en vertrouwt
erop dat storage-keys onraadbaar zijn: prima voor een partnerlogo, fout voor een
kassabon met een naam, een bedrag en soms een rekeningnummer. Ze staan onder
`bonnetjes/` en gaan enkel via `/api/admin/rekeningen/[id]/bon`, die de rekening
opzoekt en de toegang erop toetst. De uploadroute hercodeert elke foto naar JPEG,
wat meteen de EXIF (inclusief GPS) weggooit die een telefoon in een bonfoto stopt.

**Zoeken gebeurt in de database, niet in de browser.** Billsheet haalde álle
rekeningen op en filterde ze met Fuse.js; dat is tolerant voor tikfouten en werkt
tot het niet meer werkt. Hier staan de filters in de URL en de selectie in
`?sel=`, zodat een gefilterde lijst en een geopende rekening deelbare links zijn,
de terugknop werkt, en de lijst met tienduizend rijen overweg kan.

**De opslagmeter is gebleven, de limiet niet.** Billsheet toonde het
Supabase-verbruik met een waarschuwing bij 80% van 1 GB, want daarboven werd het
hele project geblokkeerd. De objectopslag van de site heeft dat quotum niet, dus
het cijfer staat er nog als informatie en niet meer als alarm.

### De kiesploeg bij de rekeningen (november 2026)

Beheer vroeg een post "Ploeg" bij de rekeningen, met de ploegbeheerder die alle
rekeningen van die post ziet. Dat is **geen `Group`**: een kiesploeg heeft al
een eigen structuur (zie "De kiesploeg is een aparte structuur"), en een
praesidiumpost "Ploeg" zou elk jaar opnieuw de verkeerde mensen bevatten.

- **De g5 van een kiesploeg krijgt functies**: praeses, vice, secretaris en
  beheer (`KiesploegMember.function`), in te stellen per lid bij Posten &
  werkgroepen › Kiesploeg. Los van de vrije post van het lid: de functies zijn
  er van in het begin, de postverdeling pas later. Meerdere leden mogen
  dezelfde functie hebben.
- **"Ploeg" is een keuze in de postlijst** (`Expense.kiesploegId`, postnaam
  "Ploeg" op het blad, zoals Beheer het vroeg). Elk lid van een actieve
  kiesploeg mag erop indienen, ook zonder praesidiumpost of het recht
  "Rekeningen indienen": daarvoor ziet zo iemand Rekeningen in de zijbalk.
- **Wie in de ploeg Beheer is, beheert haar rekeningen zoals een post de
  hare**: zien, corrigeren en wissen tot Beheer van VTK ze doorstuurt, en het
  vinkje "terugbetaald" zetten. Doorsturen en inboeken blijft bij Beheer van
  VTK. Dat geldt ook na het aantreden, zodat de historiek zichtbaar blijft.
- **Enkel de eigen ploeg staat in de lijst.** Wie in een kiesploeg zit, is voor
  de verkiezingen niet publiek, dus een ander lid ziet "Ploeg (Kiesploeg
  Delta)" niet staan, en de server weigert een vreemde ploeg
  (`canChoosePloeg`). Volledig beheer ziet elke actieve ploeg.
- Een bestaande rekening hangt aan geen kiesploeg: die post bestond niet.

## Kassa's (de opvolger van het rekenblad "Overzichtdocument Kassa's")

Een post die voor een activiteit een kassa met wisselgeld nodig had, mailde
Beheer, en Beheer hield alles bij in een rekenblad: per kassa een blok van elf
rijen (één per coupure), met begin- en eindkassa, bonnen, Bancontact, Payconiq en
de ticketverkoop. Dat staat nu op `/admin/kassas` (`lib/kassas`, `app/actions/kassas.ts`).

**Aanvragen is een recht van elk praesidiumlid, beheren dat van Beheer.**
`cashRegisters.request` zit in de rol `praesidium`, `cashRegisters.manage` in de
rol `admin` (IT en Groep 5), dezelfde verdeling als bij de rekeningen. De
migratie kent ze ook op een draaiende omgeving toe, want de seed draait niet mee.
Een post ziet de kassa's die ze zelf of een postgenoot aanvroeg, niet die van
andere posten.

**De post past aan tot Beheer aanvaardt, daarna niet meer.** Beheer maakt de
kassa met het wisselgeld dat er op dat moment staat; een stille wijziging achteraf
zou een kassa met het verkeerde wisselgeld opleveren. Wie nog iets wil, mailt
Beheer, en dat zegt het scherm ook. Intrekken kan om dezelfde reden enkel zolang
de aanvraag nog niet aanvaard is.

**Een post duidt het wisselgeld aan, Beheer kiest het aantal.** Een post weet
zelden of ze 30 of 40 munten van 20 cent nodig heeft, wel dat ze er nodig heeft.
De aanvraag heeft dus geen aantallen maar een knop per munt en briefje, en wie
aanduidt, krijgt het standaardaantal (`STANDARD_FLOAT`): een volle rol van 40 voor
10, 20 en 50 cent, een rol van 25 voor € 1 en € 2, en vijf briefjes van € 5,
drie van € 10 en één van € 20. 5 cent, € 50 en € 100 vraag je niet aan; wie dat
toch nodig denkt te hebben, zet het in de opmerking. Opgeslagen wordt wel het
aantal, zodat het systeem weet dat er telkens een volle rol meeging. Beheer ziet
bij het aanvaarden het raster met die aantallen al ingevuld en past enkel aan wat
er anders meegaat. Past een post daarna de aanvraag nog aan, dan houdt een
coupure die al aangeduid stond haar aantal: dat kan Beheer al bijgesteld hebben.

**Aanvaarden is één formulier dat ook mailt.** Beheer stelt er de startkassa bij,
kiest het Bancontact-bakje en de Payconiq-rekening voor wat de post vroeg, en
aanvaardt. De status gaat van "aangevraagd" naar
"te maken" en de aanvrager krijgt een mail dat hij zelf een ophaalmoment afspreekt:
persoonlijk met een van de financieel beheerders, of via het adres van Beheer
(standaard `beheer@vtk.be`, in te stellen). Er is geen vast ophaalmoment, dus de
mail belooft er ook geen. Daarom kan de statuskeuze niet van "aangevraagd" naar
verder springen: dan vertrok er geen mail. Lukt de mail niet, dan gaat de
aanvaarding toch door en zegt de melding dat, zodat Beheer het zelf laat weten.
De mail noemt de uren, de startkassa en het gekozen bakje en de rekening, zodat
de post weet wat ze komt ophalen.

**De mail gaat naar het `@vtk.be`-adres.** Een kassa vraag je aan als lid van een
post, en dat is werk van de kring. De mailvoorkeur in het profiel kiest tussen het
universiteits- en het persoonlijke adres en is er voor wat de site aan iedereen
stuurt. Dit kwam van Beheer: de mail van een eigen aanvraag kwam op het
persoonlijke adres toe. Sinds november 2026 is dat ook zo voor wie zijn account
niet koppelde (`cashRegisterMailTo`):

- Een gekoppeld account gaat voor: dat adres bestaat zeker, en een naamgenoot
  heeft een ander adres (`jan.peeters2`) dan wat je uit de naam zou bouwen.
- Zonder koppeling: `voornaam.achternaam@vtk.be`, met een achternaam uit meerdere
  delen aan elkaar (`jasper.vanelsacker@vtk.be`).
- Staat de kassa op een werkgroep: `werkgroep.voornaam.achternaam@vtk.be`. Het gaat
  om de post die op de kassa staat, niet om waar de aanvrager lid van is.
- BEST krijgt altijd het voorkeursadres, ook met een gekoppeld account.

**Mailen dat een kassa geteld is, is een knop.** Beheer klikt erop op de pagina van
de kassa, zodat de post niet zelf moet gaan kijken. Niet automatisch bij het
opslaan van de telling: die wordt vaak in stappen ingevuld en nog rechtgezet. De
mail linkt naar de kassa, en daar ziet de post het resultaat pas vanaf
"doorgegeven"; een kassa die nog niet zo ver staat, schuift daarom mee op. Lukt de
mail niet, dan blijft de status staan. Opnieuw sturen mag, want een telling kan
later nog veranderen. De opmerking van Beheer bij het tellen staat niet in de mail.

**Een toestel ligt nooit op twee plaatsen tegelijk.** Daarom vraagt de aanvraag
een begin- en einduur; een einduur dat vroeger op de klok staat dan het begin,
valt de dag erna (22:00 tot 03:00). Een bakje of rekening is bezet zodra Beheer
het op een kassa zet, van het begin tot het einde van die activiteit; aansluitend
(tot 22:00 en vanaf 22:00) mag. Het aanvaardformulier grijst een bezet toestel uit
met de naam van de andere activiteit, en elke plek die een toestel op een kassa
zet (aanvaarden, de telling, andere uren in de aanvraag) weigert een dubbele
uitlening. Een kassa van voor de uren gevraagd werden, heeft er geen en houdt haar
toestellen de hele dag bezet: welk deel van de dag het was, is niet te kennen, en
een fail-safe die bij twijfel doorlaat, is er geen.

**Een kassa kan over meerdere dagen lopen (november 2026).** Voor de
onthaaldagen houdt een post één kassa een hele week bij zich; daarvoor moest er
per dag een aanvraag komen. Het vinkje "Over meerdere dagen" vraagt een eerste en
een laatste dag: het beginuur geldt op de eerste dag, het einduur op de laatste,
en de toestellen blijven die hele tijd bezet, ook 's nachts. Het is één kassa
met één telling, niet één per dag. `CashRegister.date` blijft de eerste dag
(werkingsjaar, sortering); de laatste dag zit in `endsAt`, zodat er geen kolom
bij moest en bestaande kassa's niets veranderen. Een einde de dag erna dat
vroeger op de klok staat dan het begin, leest het scherm als een nacht en niet
als twee dagen.

**De statussen zijn die van het rekenblad, met de hand gezet.** Te maken,
gemaakt, meegegeven, teruggebracht, geteld, doorgegeven, kasboek. Anders dan bij
de rekeningen is de status hier wel een kolom: het zijn handelingen in de echte
wereld (een kassa meegeven) die nergens anders een spoor nalaten. Beheer zet ze
in het overzicht per rij, zoals de keuzelijst in het blad, en in dezelfde kleuren
als daar (`--kassa-*` in `vtk-base.css`), want Beheer las die kolom op kleur.

**Een niet getelde kassa is geen lege kassa.** In het blad telde een lege
eindkassa als nul, waardoor een kassa die nog niet terug was op een verlies van de
hele beginkassa stond (Studentenwelkom: -1950). Hier is `endCounts` NULL tot er
geteld is, en telt het kassaresultaat dan niet mee; vul je één coupure in, dan
geldt de rest als nul stuks. Hetzelfde voor een Bancontact-bedrag: leeg is "nog
niet afgelezen", 0 is "het toestel deed niets".

**"n.v.t." is geen bakje.** De keuzelijsten van het blad hadden "n.v.t." naast
Evenementen, Cudi, Theo en Fak. Hier krijgt een kassa zonder Bancontact of
Payconiq gewoon geen regel, en een kassa kan er meerdere hebben (Studentenwelkom
had drie Bancontact-bakjes). De namen staan in de instellingen en zijn daar te
hernoemen, toe te voegen en te schrappen; een kassa houdt de naam die het bakje
had toen het gekozen werd, zodat hernoemen geen getelde kassa verandert.

**Bonnen tellen mee aan € 1,20, en die waarde wordt vastgeklikt.** Het finaal
resultaat van het blad telde een kolom voor de waarde van de bonnen mee, en het
tabblad CUDITHEOFAK rekende die aan € 1,20 per bon. Die waarde staat nu in de
instellingen (per soort, 0 = enkel tellen) en wordt bij het aanvragen op de kassa
gezet, zodat een nieuwe waarde volgend jaar geen afgesloten kassa herrekent.

**De ticketverkoop wordt gekoppeld, niet overgetikt.** Een kassa kan aan een of
meer ticketverkopen hangen; hun netto online verkoop (uitgegeven tickets min wat
effectief teruggestort is, dezelfde regel als de ticketstatistieken) telt mee in
het finaal resultaat. Het bedrag wordt telkens opnieuw berekend en niet
opgeslagen: een terugbetaling na de telling staat zo meteen in het resultaat.

**De post ziet haar resultaat pas vanaf "doorgegeven" (oktober 2026).** Tot dan
staat het enkel bij Beheer: de telling is werk in uitvoering, en een tussenstand
(een Bancontact-bedrag dat nog niet afgelezen is, een ticketverkoop die nog niet
gekoppeld is) leest voor een post als een verlies. Zet Beheer de kassa op
"doorgegeven", dan ziet de post op haar kassa hetzelfde resultaatpaneel als
Beheer onder de telling (`ResultSummary`), met de ticketverkoop erin, en in
"Mijn aanvragen" het finaal resultaat; ook in het kasboek blijft het staan
(`resultSharedWithPost`). De opmerking van Beheer bij de telling blijft enkel
voor Beheer. Eerder zag een post het resultaat nooit, omdat niet elk postlid de
omzet van een ticketverkoop zou mogen zien; Beheer vroeg het toch, en het
doorgeven is het moment waarop zij die cijfers vrijgeven. Een kassa hoort bij
één post, en de ticketverkoop die eraan hangt, is meestal die van dezelfde
activiteit.

**Cudi, Theokot en Fakbar zijn samen te bekijken.** Ze hebben een kassa die het
hele semester meegaat, en het blad had er een eigen tabblad voor. In het
overzicht is dat één keuze in de postfilter, naast elke post apart. Het gaat op
de code van de post (`PERMANENT_POST_CODES`), net als `EXPENSE_POST_SPLITS`.

**Een jaarwerking is een keuze in de postlijst, geen post (november 2026).**
Beheer vroeg "Jaarwerking" naast de posten: Kanweek, Studentenwelkom of Skireis
zijn van verschillende posten samen. Zo'n kassa staat op geen post (`groupId`
leeg, postnaam "Jaarwerking", `isYearlyEvent`), en welke jaarwerking het is,
zegt de activiteit. Eén keuze en niet een per jaarwerking zoals op het BO-scherm:
de activiteit noemt ze al, en een lijst jaarwerkingen in de code veroudert. De
keuze staat net onder je eigen post, niet onderaan tussen de werkgroepen. Omdat
er geen post achter zit, ziet enkel de aanvrager (en Beheer) zo'n kassa, en gaat
de mail naar `voornaam.achternaam@vtk.be`. In het overzicht is ze een keuze in
de postfilter.

**De eindkassa schuift door naar de volgende kassa (november 2026).** Gaat het
cash zonder leegmaken van de ene activiteit naar de volgende, dan kopieerde
Beheer in het rekenblad de eindkassa naar de startkassa van het volgende blok.
Op de pagina van een getelde kassa staat daarvoor "Doorschuiven naar de volgende
kassa": kies een latere kassa die nog niet geteld is (ook een aanvraag, ook van
een andere post), en haar startkassa wordt per munt en briefje deze eindkassa.

- Het heet doorschuiven en niet doorgeven, want "doorgegeven" is al de status
  waarin de post haar resultaat ziet.
- Enkel het cash. De bonnen, Bancontact en Payconiq brachten op bij de eerste
  activiteit en blijven daar; elke kassa rekent haar eigen resultaat als
  eindkassa min startkassa, dus de tweede telt enkel wat ze zelf bijbracht.
- De volgende kassa onthoudt van welke kassa ze kwam (`startFromId`), en één
  kassa schuift naar één andere: naar een andere doorschuiven verhuist de
  koppeling, en de vorige houdt haar startkassa (wat daar anders had moeten
  staan, is niet te kennen). Waar een startkassa vandaan komt, toont enkel
  Beheer; de kassa ervoor is vaak van een andere post.
- Een telling die nadien rechtgezet wordt, schuift niet vanzelf mee: de telling
  wordt in stappen ingevuld, en de startkassa van de volgende kan intussen
  bijgesteld zijn. De kassa zegt wel wanneer de twee niet meer gelijk zijn, en
  opnieuw doorschuiven naar dezelfde kassa mag dan ook als die al geteld is.
- Kassa's van voor november 2026 hebben geen koppeling: wat in het rekenblad
  doorgeschoven werd, staat nergens.

## Vaste kassa's van Cudi, Theokot en Fakbar (oktober 2026)

Een kassa per activiteit past niet op die drie posten: daar is de kassa een
lopende kost. Beheer geeft bij de start van het semester een kassa met geld mee,
de post geeft tussendoor geld af zonder dat de kassa terugkomt, en op het einde
van het kwartaal vraagt Beheer een telling om de winst van dat kwartaal te
kennen. Dat staat nu op `/admin/kassas/vast` als een kasboek per post
(`PermanentCashEntry`, `lib/kassas/permanent.ts`). Uit vier richtingen op een
ontwerpbord (kasboek per post, kwartaalstaat, drie kaarten naast elkaar, het
rekenblad) koos Beheer het kasboek per post.

**De winst rekent zoals Beheer ze uitlegde: wat binnenkwam min wat uitging.**
Binnen kwamen de afgiftes en de slottelling, uit gingen de openingstelling en
wat meegegeven werd. De openingstelling is de laatste telling van voor het
kwartaal; bestaat die niet, dan begon de kassa leeg. Is er op het einde van een
kwartaal niet geteld, dan staat dat kwartaal als "geen telling" en schuift de
winst door naar het eerste kwartaal waarin wel geteld wordt. Zo telt elke euro
precies één keer, en de som van de kwartalen is wat de kassa in totaal opbracht.
Een telling tussendoor verandert de som niet: ze toont enkel per telling de winst
sinds de vorige.

**Kwartaal = kalenderkwartaal, het jaar loopt van juli tot juni.** Januari tot
maart enzovoort, de kwartalen van de boekhouding. Het kasboekjaar loopt van juli
tot juni en niet vanaf 15 juli zoals het werkingsjaar, zodat geen kwartaal half
in twee jaren valt.

**Bonnen tellen voor de post, niet voor Beheer (november 2026).** Een telling
en een afgifte kunnen shifters-, elixir- en Guidobonnen en bonnen voor een
gratis broodje bevatten, aan de waarde uit de instellingen op het moment van
ingeven (standaard € 1,20, € 1,20, € 1 en € 2,60; het gratis broodje is een
schatting van Beheer). Eerst telden ze ook mee in de winst, zoals het tabblad
CUDITHEOFAK (`=1.2*(I+J)`), maar Beheer vroeg het anders: voor Beheer telt
enkel het cash, de bonnen zeggen iets over het resultaat van de post. Dus:

- De post ziet haar telling met de bonnen erbij (`entryValueCents`).
- Beheer ziet in het kasboek, de kerncijfers en de winst enkel cash
  (`entryCashCents`); de bonnen staan wel in de omschrijving van de regel.
- Een bonsoort die er later bijkomt, krijgt bij een oude regel waarde 0 met 0
  stuks; wie zo'n regel aanpast, krijgt de huidige waarde
  (`voucherValuesFor`), want met nul stuks telde ze nergens mee.

De Guidobonnen en de broodjes bestaan enkel in de vaste kassa's; de gewone
kassa per activiteit houdt haar twee soorten en rekent ze nog mee in haar
resultaat.

**Beheer geeft meegeven en teruggeven in, de post telt.** Beheer geeft of krijgt
het geld, dus enkel zij weten het bedrag zeker; de post ziet die regels wel in
haar kasboek. Een post telt haar kassa per coupure, zoals Beheer een gewone kassa
telt, en ziet het totaal meerekenen terwijl ze typt. Beheer kan ook zelf een
telling ingeven, bijvoorbeeld wanneer de kassa even bij Beheer ligt.

**Een post ziet haar tellingen, niet haar winst.** Om dezelfde reden als bij de
gewone kassa's: heeft de post geld afgegeven en Beheer dat nog niet ingegeven,
dan leest de tussenstand als een verlies. De winst staat enkel bij Beheer.

**Een post past een telling aan tot veertien dagen na de datum ervan**
(`POST_COUNT_WINDOW_DAYS`), en dateert er een hoogstens zo ver terug. Lang genoeg
om de telling van 31 maart op 2 april in te geven of een tikfout recht te zetten,
kort genoeg dat een kwartaal dat Beheer al afrekende niet stil verandert. Beheer
past alles aan. Een datum in de toekomst kan niet.

**De volledige kassa terug is een afgifte met een vinkje.** Komt de kassa op het
einde van het jaar helemaal terug, dan geeft Beheer het hele bedrag in als
teruggegeven en vinkt aan dat de kassa volledig terugkwam. Daarna staat ze op
nul, en het volgende jaar begint van daar, niet van de laatste telling.

**Wat meegaat en terugkomt, gaat per munt en briefje (november 2026).** Beheer wil
bijhouden welke munten en briefjes er meegegeven en teruggebracht worden, niet
enkel hoeveel, dus "Meegeven" en "Terugkrijgen" hebben hetzelfde raster als een
telling en het bedrag is de som daarvan. Een leeg veld is hier gewoon nul stuks.
Bij terugkrijgen mag het hele raster leeg blijven: een afgifte kan enkel uit bonnen
bestaan. Een regel van daarvoor heeft geen coupures (`counts` NULL) en houdt bij
het aanpassen haar bedragveld: welke munten het waren is niet meer te kennen, en
een leeg raster zou haar bedrag op nul zetten.

**Op dezelfde dag geldt de volgorde van ingeven.** Een regel heeft een datum en
geen uur; telt de post 's ochtends en geeft ze 's middags geld af, dan hoort de
afgifte bij de volgende periode zolang ze na de telling ingegeven werd.

## Het kasboek van Beheer (november 2026)

Beheer vroeg om bij de kassa's te kunnen bijhouden wanneer het cash van de kring
gebruikt of afgehaald wordt: stortingen, afhalingen en aankopen. Dat staat nu
onder Kassa's › Kasboek (`CashBookEntry`, `lib/kassas/cashBook.ts`), enkel voor
wie de kassa's beheert.

- **Drie soorten, één bedrag**: een afhaling (van de bank, het cash neemt toe),
  een storting (naar de bank) en een aankoop met cash. Sinds december 2026 een
  vierde, de ontvangst (zie onder). Het bedrag staat altijd
  positief; de richting zit in de soort. Per werkingsjaar, zoals de rekeningen,
  met de totalen per soort en het netto (afhalingen min stortingen en
  aankopen).
- **Een aankoop heeft altijd een factuur.** De server weigert een aankoop
  zonder, ook bij aanpassen. De factuur volgt de weg van een bonnetje:
  `bonnetjes/`, foto's hercodeerd zonder EXIF, en enkel te lezen via een
  afgeschermde route.
- **Geen kassastand.** Het kasboek toont wat er in en uit ging, geen saldo: het
  wisselgeld dat met de kassa's meegaat en terugkomt, staat er niet in, dus een
  saldo zou verkeerd zijn zonder dat iemand het ziet.
- **Een aankoop is geen rekening.** Ze staat los van de rekeningen en gaat niet
  mee op het blad naar de boekhouder; zo koos Beheer het. De factuur zit bij de
  regel.
- **Een ontvangst, altijd met een bewijs (december 2026).** Beheer vroeg er een
  vierde soort bij (Dopl WEBSITE-91): cash dat binnenkomt buiten een kassa om,
  zoals statiegeld voor leeggoed. Het cash neemt toe, net als bij een afhaling,
  dus het netto is nu afhalingen en ontvangsten min stortingen en aankopen.
  Een ontvangst heeft, zoals een aankoop, altijd een bewijs (het ticket van de
  leeggoedautomaat, een ontvangstbewijs): zonder kan niemand later nagaan waar
  het cash vandaan kwam. Het bewijs gebruikt dezelfde kolommen en dezelfde
  afgeschermde route als de factuur van een aankoop; enkel het woord verschilt.

## Admin-navigatie: domeinen, losse modules en vastgepinde tabs

De zijbalk van `/admin` telde tweeëntwintig rijen voor wie alles mag zien (IT en
Groep 5), en dat is de ingeklapte stand: volledig open waren het er negenveertig.
Zeventien van die tweeëntwintig waren losse items zonder groep, vijf waren
groepen, en alles stond door elkaar alfabetisch. Het probleem was niet de lengte
maar de ontbrekende regel: je kon niet voorspellen waar iets stond.

**De volgorde staat nu vast in `apps/web/lib/admin-nav.ts` en er wordt niet meer
gesorteerd.** Ook niet binnen een groep. Alfabetisch sorteren zette een map met
tien schermen (IT) tussen twee losse tools, en omdat er op het *vertaalde* label
gesorteerd werd, kreeg dezelfde persoon een andere zijbalk zodra hij naar Engels
wisselde. Een vaste volgorde lost allebei op en laat toe om de vijf schermen die
samen de homepagina beschrijven ook naast elkaar te zetten.

**Een module die één post dagelijks gebruikt, blijft een los item.** Dit is de
belangrijkste uitzondering op "alles in een domein". Theokot, Piano, Fakscanner
en Grocomeet in een groep "Diensten" stoppen betekent dat net de mensen die er
het meest inzitten er elke keer naar moeten zoeken; de winst van een kortere
lijst gaat dan naar de mensen die die tab toch nooit openen. Wachtwoorden en
Logistiek staan om dezelfde reden los: die gebruikt iedereen rechtstreeks.

**Beheer is een groep (oktober 2026)**: Rekeningen, Kassa's, Boekhoudcodes en
Bestuursorgaan, alles wat met het geld van de kring te maken heeft. Rekeningen
stond eerst los om de reden hierboven, maar wie enkel een rekening indient, ziet
in die groep maar één item en krijgt het dus vanzelf als losse tab terug; voor
hem verandert er niets. Wie er meer van ziet (Groep 5, Beheer, de penning), vond
vier losse tabs naast elkaar onoverzichtelijk. De naam is die van de post die
het doet, dus geen vage verzamelnaam zoals "Werking".

**Een groep met een vage naam is erger dan geen groep.** Er stond even een groep
"Werking" met Rekeningen, Wachtwoorden en Logistiek erin. Die is geschrapt: je
wist niet wat erin zat tot je hem opendeed, en dan is een groep enkel een extra
klik. Later stond er om dezelfde reden een "Overig" die Fakscanner en Theokot
samennam, maar enkel voor IT en Groep 5. Ook die is weg, en met haar het idee dat
de zijbalk per post anders is: welke tabs je ziet hangt van je rechten af, niet
van je post, en hetzelfde onderdeel hoort voor iedereen op dezelfde plaats te
staan. Fakscanner staat dus gewoon los.

**Een module met meerdere schermen wordt een eigen categorie, geen verzamelmap.**
Theokot is er sinds de verhuur twee (Broodjes en Verhuur, later ook de
uitleendienst) en staat daarom als categorie naast Onderwijs en Communicatie. Dat
is iets anders dan "Overig": de naam zegt wat erin zit, en wie maar één van de
twee mag zien, krijgt dat ene item vanzelf als los item terug.

**Waar de twijfelgevallen terechtkwamen, en waarom.**

- *Forms en Shiften* staan bij Website, niet bij Evenementen. Ze hangen niet
  altijd aan een evenement; een formulier of een shift kan evengoed op zichzelf
  staan.
- *Media* staat bij Communicatie, samen met de mailinglijsten en de
  app-pushberichten. Dat is wat de kring naar buiten brengt. De groepsadressen
  stonden er ook, maar zijn sinds november 2026 een eigen item, **Google Admin**:
  met de accounts, hun organisatie-eenheden en de koppelingen erbij is het meer
  het werk van IT en de vice dan van communicatie. Zie "Google Admin: één item,
  tabbladen erin".
  *App-pushberichten* stond onder IT, maar wie een pushbericht stuurt doet
  communicatie, geen systeembeheer.
- *Dashboard* is een groep met Overzicht en Dashboardtegels. Die tegels kan elke
  post aanpassen, dus ze horen bij het dashboard en niet bij IT.
- *Alumni* staat bij Ledenbeheer en niet bij Communicatie: het is een adresboek
  per lichting, geen opt-in lijst. Een afgestudeerde geeft per definitie nooit
  meer een studiebevestiging van dit werkingsjaar. Zie ook de drie dingen die
  "mailinglijst" heten, hierboven.
- *Wachtwoorden* blijft los van IT, om dezelfde reden als vroeger: een
  postverantwoordelijke beheert de wachtwoorden van zijn eigen post en hoort
  daarvoor niet in een IT-map te moeten kijken. Het kluisbeheer zelf staat er wel
  onder.

**Een groep waarvan je maar één item mag zien, rendert als los item.** Anders
betaalt iemand met één zichtbare tab een klik voor een indeling die enkel nut
heeft wanneer je er meerdere ziet.

**De zijbalk markeert de tab met het langste passende pad.** Ze markeerde eerst
elke tab waarvan het pad een prefix was van de huidige URL, en dan lichtte
`/admin/theokot/verhuur` ook Broodjes op. `exact` erop zetten helpt niet: die
bovenliggende tab heeft zelf onderliggende schermen die hem wél moeten laten
oplichten (`/admin/theokot/afhalen`). Sinds `AdminNav` de langste match kiest,
klopt het ook voor Wachtwoorden en Media, waar hetzelfde stil misging.

### Vastgepinde tabs

Elke gebruiker kan tabs vastpinnen (`UserAdminNavPin`), en die staan dan bovenaan
onder "Vastgepind", met de volledige lijst er standaard open onder. IT en Groep 5
hebben een ander dagelijks lijstje dan de rest, en dit is het enige deel van de
indeling dat dat verschil erkent. Hetzelfde idee als de dashboardtegels, die ook
al per gebruiker te schikken zijn.

- **Er wordt op de tab-key gepind, niet op het pad.** Verhuist een scherm later
  naar een ander pad, dan blijft de pin staan.
- **Een pin op een tab die je niet meer mag zien, blijft bewaard.** Hij rendert
  gewoon niet. Rechten zijn werkingsjaar-gescoped; wie zijn post volgend jaar
  terugkrijgt, krijgt ook zijn pin terug.
- **Het verplaatsen van de tab is de bevestiging, dus geen toast bij succes.**
  Enkel als het opslaan mislukt komt er een rode toast en springt de pin terug.
  Dat is de uitzondering op de regel dat opslaan altijd zijn uitkomst meldt: hier
  is de uitkomst zichtbaar in de zijbalk zelf.
- **De volledige lijst staat er open onder, niet ingeklapt.** Anders vallen
  nieuwe tabs niet meer op bij wie enkel nog naar zijn pins kijkt.

---

## Twee fotogalerijen: vtk.be en 't ElixIr

De fakbar heeft een **eigen fotogalerij** op haar eigen app, los van die op
vtk.be, en dat is een kringkeuze en geen technische.

**Waarom.** VTK wil op de hoofdsite enkel kwalitatief, geselecteerd werk: de
fotogalerij daar is een visitekaartje dat ook door bedrijven, ouders en nieuwe
studenten bekeken wordt. De fakbar wil na elke avond gewoon alles kunnen posten,
ook wat minder scherp of minder flatteus is; voor wie er die avond bij was, is
dat net de waarde. Dat zijn twee verschillende redacties met twee verschillende
latten, en die passen niet in één galerij met een vinkje per album: één
verkeerde klik zet dan een rommelige barnacht op de voorpagina van de kring.

**Hoe het gescheiden blijft.** Eén Immich-installatie, één API-sleutel, maar per
galerij een eigen **merker** in de albumbeschrijving: `[gallery]` voor vtk.be,
`[fakbar]` voor 't ElixIr. Een album hoort bij de galerij waarvan het de merker
draagt **en bij die alleen**: draagt het er twee, dan verschijnt het nergens en
zet /admin/fotos het als "staat nergens" in beeld. Die wederzijdse uitsluiting
is het hele punt; zonder haar zou één album met beide merkers alsnog op de
hoofdsite belanden. De merker komt bij het uploaden altijd uit de client en
nooit uit het formulier, dus een upload vanuit de fakbar-app kan per constructie
niet in de galerij van vtk.be terechtkomen.

**Uploaden vanaf de hoofdsite staat standaard uit.** Wie in /admin/media werkt
heeft soms toch de foto's van de fakbar in handen, dus er is een bestemmingskeuze
per album. Die verschijnt pas nadat iemand met `media.manage` de schakelaar
aanzet (`Setting["media.fakbarUpload"]`). Standaard uit, omdat een keuze die er
altijd staat er ooit eentje is die verkeerd gaat, en dan is precies het
onderscheid weg waar dit hele verhaal om draait. De schakelaar geldt voor het
hele team en niet per gebruiker: het is een afspraak, geen voorkeur.

**Wat er bewust niet is.** De fakbargalerij heeft geen gezichtszoeker. Die op
vtk.be draait op een aparte Immich-databank en is gebouwd voor het geselecteerde
archief; hem hier bijzetten zou betekenen dat je jezelf kan terugvinden op elke
avond die iemand ooit gepost heeft, en dat is een ander gesprek dan een galerij.

De implementatie staat in `packages/gallery` (gedeeld), `apps/fakbar/lib/gallery.ts`
en `apps/web/lib/fakbar-gallery.ts`.

## Theokot verhuren: het Google Form, de Sheet en de mailmerge in één scherm

Naast de broodjes verhuurt Theokot ook de zaal zelf: aan een post of werkgroep
van VTK, of aan een student die er een verjaardag geeft. Dat liep tot nu via een
Google Form, een Sheet met vier opvolgkolommen ernaast, en mails die iemand elke
keer uit een oud bericht kopieerde. Dit vervangt die drie.

### Theokot is een groep in het beheer, geen tab

Broodjes verkopen en de zaal verhuren delen niets behalve de post die het doet:
andere mensen, andere schermen, andere week. Ze zaten wel onder één tab, en dan
staat het ene altijd in de weg van het andere. In `lib/admin-nav.ts` is Theokot
daarom een groep met **Broodjes** en **Verhuur**; de uitleendienst komt daar later
bij. Wie maar één van de twee mag zien, krijgt dat ene item vanzelf als losse tab
(de layout klapt een groep met één zichtbaar item plat).

Dat legde meteen een oud probleem bloot: de zijbalk markeerde elke tab waarvan
het pad een prefix was van de huidige URL, dus `/admin/theokot/verhuur` lichtte
ook Broodjes op. Sinds `AdminNav` de **langste** match kiest, geldt dat ook voor
Wachtwoorden en Media, waar hetzelfde stil misging.

### De vragen staan in de database, de kalender hangt aan drie ervan

De vraagteksten van het formulier zijn bewerkbaar in `/admin/theokot/verhuur`
(`Setting: theokot.rental.questions`), want ze zijn elk jaar bijgeschaafd en dat
mag geen deploy kosten. Elf kernvragen zijn wel **te herschrijven maar niet te
schrappen**: op de dag en de twee uren hangt de kalender en de
dubbelboeking-waarschuwing, en zonder e-mailadres gaat er geen antwoord ergens
naartoe. Wat Theokot er zelf bij zet, landt als `extraAnswers` in een JSON-kolom.

Het oude formulier toonde elke vraag twee keer, met
`############## English version ##############` ertussen, omdat een Google Form
maar één taal kent. Hier staat per vraag een NL- en een EN-tekst en kiest de site
zelf. De taalvraag zelf blijft wel bestaan: iemand vult het formulier in het
Nederlands in en wil toch een Engels antwoord, en die keuze stuurt het sjabloon.

### Een einduur voor het startuur is de volgende ochtend

Een verhuur die om 02:00 stopt, is de regel en niet de uitzondering. `endsAt`
schuift daarom een dag op wanneer het einduur kleiner is dan het startuur; enkel
exact hetzelfde uur wordt geweigerd. De kalender rekent in minuten sinds
middernacht van de startdag en kapt het blokje op 24:00 af, zodat het raster niet
verschuift; het echte einduur staat in de tekst ernaast.

Die regel geldt enkel voor een aanvraag van één dag. Met een laatste dag erbij
(hieronder) ligt het einde op die laatste dag, op het einduur.

### Een aanvraag over meerdere dagen, geen blokkering ernaast (november 2026)

Cudi had het Theokot twee weken nodig, van 30 januari tot 12 februari 2027, en
vroeg om "de verhuuragenda te blokkeren". Een aanvraag kon toen maar één dag of
één avond beslaan, dus dat waren veertien aanvragen geweest.

Een aparte knop "Blokkeren" in het beheer lag voor de hand en is bewust niet
gebouwd. Hij zou terugdraaien wat hieronder bij "Wat er níét in zit" staat: alles
komt via het formulier binnen, ook wanneer Theokot de zaal zelf blokkeert, zodat
de gegevens op één plaats compleet zijn. En een post die de zaal twee weken nodig
heeft, is gewoon een interne huurder: intern contract, geen waarborg,
goedgekeurd door Theokot, met dezelfde mails. Een blokkering had een tweede soort
item met eigen regels voor botsingen, een eigen blokje in beide kalenders en een
eigen manier van verwijderen gevraagd, naast verhuren die dat al doen.

Daarom heeft het formulier onder "Dag" een vinkje "Meerdere dagen na elkaar",
dat de kernvraag "Tot en met (dag)" (`endDay`) tevoorschijn haalt:

- **Zonder vinkje is het één dag of één avond**, precies zoals het formulier
  altijd werkte, met de regel voor een einduur na middernacht. Een laatste dag
  zonder vinkje (uit een oud tabblad, of een veld dat de browser liet staan)
  telt niet.
- **Een vinkje en geen veld dat altijd openstaat**: bijna elke aanvraag is één
  avond, en een leeg optioneel veld ernaast laat mensen twijfelen of ze het
  moeten invullen. Met het vinkje is de laatste dag verplicht; in de
  instellingen is die vraag daarom niet verplicht of optioneel te zetten.
- **Met een latere dag** geldt het startuur op de eerste dag en het einduur op
  de laatste. Dezelfde dag nog eens invullen is gewoon één dag. Het beheer heeft
  geen vinkje: daar staat "Tot en met (dag)" gewoon naast "Dag", en leeg is één
  dag.
- **Hoogstens 31 kalenderdagen** (`RENTAL_MAX_DAYS`), de eerste en de laatste
  meegeteld. Elke aanvraag wordt toch met de hand goedgekeurd, dus de grens is er
  niet tegen misbruik maar tegen een tikfout in het jaar, die anders een maand
  van het beheer vult. Het beheer zelf kent die grens niet. Theokot mag dit getal
  veranderen.
- **Open voor iedereen**, niet enkel voor posten. Het formulier kan een post
  enkel raden uit de vierkante haakjes vooraan de activiteit, dus een grens op
  "enkel posten" zou op een gok rusten; een externe huurder die twee weken vraagt,
  weigert Theokot met één klik.

In de kalenders staat een verhuur van **meer dan 24 uur** (in wandklok) op elke
dag die ze raakt, als "vanaf 09:00", "hele dag" en "tot 18:00"
(`groupByDay` en `buildRentalTimeSegments` in `components/theokot/rentalGrid.ts`).
Een avond die na middernacht stopt, blijft enkel op haar eerste dag staan in het
maandraster, zoals voorheen.

In de mails draagt `{einduur}` over meerdere dagen zijn eigen datum ("vrijdag 12
februari 2027 om 18:00"), zodat "op {datum} van {startuur} tot {einduur}" in
elk sjabloon juist leest, ook in een sjabloon dat Theokot zelf schreef. Er kwam
geen nieuwe plaatshouder bij: een sjabloon dat die niet gebruikt, zou over twee
weken stil een verkeerde zin sturen.

### De kalender toont wat de zaal bezet houdt

Een goedgekeurde verhuur staat er vol op, een aanvraag die nog wacht dof met een
streepjesrand. Wat **geweigerd of geannuleerd** is, staat er standaard níét op:
die zeggen niets over of de zaal vrij is, en op een drukke week duwen ze net de
aanvragen weg waar het over gaat. Een vinkje in de legende zet ze terug,
doorstreept, voor wie wil nagaan of er al eens geweigerd werd.

Zolang er niets aangeklikt is, krijgt de kalender de hele paginabreedte. Het
paneel ernaast toont dan enkel de zin "klik op een aanvraag", en daarvoor een
weekraster tot zeven kolommen van een centimeter knijpen is een slechte ruil. Bij
de lijsten blijft dat paneel wel staan: daar is elke rij één regel tekst, en die
over de volle breedte uitrekken leest slechter dan de hint ernaast.

### De publieke kalender toont wat vrij is, niet wie er zit

De zaal hing vroeger in een publieke agenda, en dat was geen detail: wie wilde
huren, keek eerst of zijn avond nog vrij was. Toen het formulier hierheen
verhuisde, verdween die kalender, en de dubbele aanvragen kwamen terug; de groco
vroeg ze expliciet terug. Ze staat daarom boven het formulier op
`/theokot/verhuur`, in die volgorde: eerst kijken, dan pas invullen.

Drie keuzes die niet vanzelf spreken.

**Enkel wat de zaal echt bezet houdt** (`PUBLIC_BUSY_STATUSES`): goedgekeurd,
afgelopen en afgerond. Een **onbeantwoorde** aanvraag staat er bewust níét op,
terwijl ze in het beheer wel meetelt. Publiek zou ze een avond wegnemen die
niemand heeft: de volgende bezoeker ziet bezet, vraagt niet aan, en wordt de
eerste aanvraag daarna geweigerd, dan is die avond voor niets leeg gebleven.
Intern is het omgekeerde waar, want daar moet je net zien dat er al iemand
aanklopte. Afgelopen en afgerond staan er wel op: dat zijn goedgekeurde verhuren
die intussen voorbij zijn, en zonder hen lijkt elke voorbije week leeg zodra
Theokot haar opvolging bijwerkt.

**Anoniem, tenzij iemand de activiteit vrijgeeft.** Standaard staat er enkel
"bezet" met de uren. De aard van de activiteit komt er per aanvraag bij met een
vinkje in het beheer (`TheokotRental.purposePublic`). Dat is met opzet geen
instelling voor alles samen: een post schrijft er "[Theokot] Kaas- en wijnavond",
een externe huurder even vaak een naam of een verjaardag, en één schakelaar zou
die twee niet uit elkaar houden. Het vinkje staat onder de interne notitie met de
tekst er letterlijk bij, want het is het enige veld van dat kader dat buiten het
beheer terechtkomt. Verder geeft de server niets mee: naam, adres, telefoon en
notities komen niet uit de database, dus ze kunnen ook niet onzichtbaar in de
HTML van de pagina belanden.

**Vrij is een eigen toestand, geen lege cel.** De vraag is "wanneer kan ik", niet
"wat staat er te gebeuren", en een lege dag in een raster beantwoordt die vraag
maar half: ze kan ook betekenen dat de kalender niets weet. Een dag die nog aan
te vragen valt, draagt daarom de gele streep. De wachttijd uit de instellingen
(`minLeadDays`) is een derde toestand: die dagen zijn niet bezet maar ook niet
meer aan te vragen, en ze vrij noemen levert precies de aanvraag op die het
formulier tien seconden later weigert. Staat het formulier dicht, dan valt "vrij"
helemaal weg; dan is er niets om aan te vragen.

Het raster zelf is hetzelfde als in het beheer
(`components/theokot/RentalMonthGrid.tsx` en `rentalGrid.ts`): de component bezit
de 42 cellen en de weekdagen, de beller vult de inhoud. Een tweede kalender ernaast
zou binnen het jaar uiteenlopen, net zoals de eventkaart dat ooit deed. Onder de
700px vervangt een lijst van de bezette avonden het raster; zeven kolommen van een
centimeter zijn op een telefoon geen kalender meer.

### Vier opvolgvelden die los van elkaar staan

Status, waarborg, contract en sleutel zijn vier aparte kolommen, precies zoals de
Sheet ze had. Ze staan bewust los: een aanvraag kan goedgekeurd zijn terwijl het
contract nog niet getekend is en de sleutel nog binnen ligt. De waarborgkolom
draagt de termen van Theokot zelf ("OS Binnen", "C Terug"): OS is een
overschrijving, C is cash, binnen is ontvangen en terug is teruggegeven. Ze start
op wat de aanvrager in het formulier koos, want "overschrijving" zonder meer
betekent daar gekozen maar nog niet betaald.

### De waarborg komt per overschrijving, niet meer cash

Sinds oktober 2026 biedt het aanvraagformulier voor de waarborg enkel nog
**overschrijving** en **NVT** (posten en werkgroepen) aan; cash bij het ophalen
van de sleutel is weg (`REQUESTABLE_DEPOSIT_CHOICES` in `lib/theokotVerhuur.ts`).
Een aanvraag die toch cash meestuurt, bijvoorbeeld uit een tabblad dat nog van
voor die wijziging openstond, wordt geweigerd met een melding die dat zegt, en
niet stil omgezet naar NVT.

Aanvragen die vroeger cash kozen, blijven dat: `CASH` staat nog in het enum, en
de waarborgkolom in het beheer houdt "Cash", "C Binnen" en "C Terug", zodat zo'n
waarborg tot het einde opgevolgd kan worden.

### Eén adres voor wie behandelt, mailt en antwoordt

De instellingen hadden even een apart antwoordadres naast "wie de aanvragen
behandelt". Dat is dezelfde groep: een huurder die op onze goedkeuring antwoordt,
moet bij wie zijn aanvraag behandelt terechtkomen. Twee velden die hetzelfde
horen te zijn, lopen na een jaar uiteen, dus het antwoordadres wordt afgeleid.
Een antwoord komt bij alle behandelaars toe; het eerste adres uit die lijst staat
op de publieke pagina onder "Een vraag?", want een `mailto:` met drie adressen
erin is voor een bezoeker geen adres meer maar een lijst.

### Status zetten en mailen zijn twee knoppen, overal

Dit is de kern van het scherm en van de meldingsmail. Een status wijzigen mag
nooit stilzwijgend een mail losmaken, en een mail mag nooit vertrekken zonder dat
iemand ze gezien heeft. In het beheer staan ze daarom in twee kaders met elk hun
eigen kop: **Opvolging** ("opslaan verstuurt geen enkele mail") en **Antwoorden**
("dit verstuurt wél een mail", met de tekst en een voorbeeld erboven).

Dat tweede geval is echt en geen theorie: een verhuur die aan de toog al
afgesproken werd, een aanvraag waar iemand liever zelf een mail over schrijft, of
een annulering die de aanvrager zelf doorbelde.

### Beslissen vanuit de meldingsmail, met een scherm ertussen

Wie de melding van een nieuwe aanvraag krijgt, wil ze vanaf zijn telefoon kunnen
goedkeuren. De twee links in die mail **doen daarom niets**: ze openen een
bevestigingsscherm met de aanvraag, de mail die klaarstaat (bewerkbaar, met
voorbeeld) en twee knoppen, waarvan de tweede enkel de status zet. Een link die
meteen zou goedkeuren, wordt vroeg of laat afgevuurd door een mailclient die
links vooruitlaadt, of door een virusscanner.

De sleutel in die link is eenmalig, wordt enkel als hash bewaard
(`TheokotRentalActionToken`) en vervalt na dertig dagen. Zodra er beslist is —
ook in het beheer — worden de resterende sleutels van die aanvraag ingetrokken:
een doorgestuurde melding mag een beslissing niet kunnen omkeren zonder te tonen
dat er al geantwoord was.

### Twee huurcontracten, want intern tekent iets anders dan extern

Een post of werkgroep van VTK tekent een ander contract dan een externe huurder.
Welk van de twee meegaat, volgt uit de aanvraag (`renterType`) en niet uit het
sjabloon; anders zou er een sjabloon per combinatie nodig zijn. De eerste gok komt
uit het formulier zelf: een post schrijft haar naam tussen vierkante haakjes
vooraan de activiteit ("[Theokot] Kaas- en wijnavond"). Die gok is achteraf te
overschrijven, want daar hangt aan welk contract er in de bijlage zit.

Per doelgroep mag er een Nederlandse en een Engelse pdf staan. Ontbreekt de
Engelse, dan gaat de Nederlandse mee; ontbreken ze allebei, dan zegt het scherm
dat op voorhand in plaats van een mail zonder bijlage te laten vertrekken.

### Een mailvoorbeeld bij elk sjabloon

Een sjabloon bewerk je met `{plaatshouders}` in beeld, en dat is precies niet wat
de ontvanger krijgt. Bij elk sjabloon staat daarom een voorbeeld van de mail zoals
ze aankomt: afzender, ontvanger, onderwerp, tekst en bijlage, met
voorbeeldgegevens ingevuld. Plaatshouders die blijven staan worden apart opgesomd,
want dat is bijna altijd een tikfout die anders pas bij de ontvanger opvalt.

Dat voorbeeld (`components/admin/MailPreview.tsx`) is bewust één component voor
alle beheerschermen die mails versturen: lesbezoeken, rekeningen en de
Theokot-verhuur. Anders krijgt elk scherm zijn eigen idee van hoe een voorbeeld
eruitziet, en dan verschilt het voorbeeld meer van de andere schermen dan van de
echte mail.

### Wat er níét in zit

- **Geen betaling.** De waarborg wordt met de hand opgevolgd, zoals nu. Er zit
  geen Mollie aan vast, want het bedrag komt per overschrijving binnen en gaat er
  meestal ook zo weer uit.
- **Geen automatische weigering bij een dubbele aanvraag.** Het formulier
  belooft dat een tweede aanvraag voor een bezette dag geweigerd wordt, maar de
  uitzondering ("tenzij het een post is") is precies het geval waarin een mens
  moet kijken. De botsing staat daarom in de melding en bij de aanvraag, en het
  weigeren blijft een klik.
- **Geen aanvraag aanmaken in het beheer.** Alles komt via het formulier binnen;
  wil Theokot de zaal zelf blokkeren, dan dient ze een aanvraag in en keurt ze
  die goed, ook voor meerdere dagen na elkaar (zie hierboven). Eén weg naar
  binnen betekent één plaats waar de gegevens compleet zijn.

---

## De uitsnede van een eventfoto: een punt, geen bijgesneden bestand

Een affiche voor een evenement is meestal staand en draagt haar tekst bovenaan.
De site toont diezelfde foto in drie verhoudingen: 16/9 op een homepagekaart,
16/10 op de eventpagina en 4/3 op een telefoon. Met een automatische uitsnede
rond het midden valt de tekst er in alle drie precies af, en dat is wat het
probleem was.

**Wat een redacteur nu kiest is een punt op de foto, niet een uitsnede.** Dat punt
(`CalendarEvent.imageFocusX` / `imageFocusY`, 0..1 met linksboven (0, 0)) reist
als `object-position` mee naar elk formaat. Drie gevolgen, en alle drie zijn de
reden:

- **Eén keuze werkt in alle formaten.** Een echte uitsnede zou voor één
  verhouding kloppen en in de twee andere opnieuw gesneden worden.
- **De upload blijft ongeschonden**, dus het punt is achteraf nog te verleggen.
  Dat was uitdrukkelijk gevraagd: de evenementen die er al stonden moesten recht
  te zetten zijn zonder de foto opnieuw te uploaden. Het uitsnedeveld staat er
  daarom ook bij het openen van een bestaand evenement, niet enkel na een upload.
- **Het midden is de standaard**, en dat is precies wat de browser zonder deze
  waarde al deed. Een bestaand evenement verandert dus niet van uitzicht tot
  iemand er iets aan doet.

Dit is bewust iets anders dan de profielfoto op /account. Die wordt wél echt
bijgesneden (`AvatarCropField`), want daar is er één vorm (een vierkant), is de
uitsnede zelf het onderwerp, en scheelt het bijsnijden in de browser een
volledige upload van een telefoonfoto. Hier is de foto redactionele inhoud die in
meerdere kaders hergebruikt wordt.

Naast het aanduidvlak staan de drie echte uitsneden van de site
(`ImageFocusField`). Zonder die voorbeelden is een punt verslepen giswerk: je ziet
pas na het opslaan wat de homepage ervan maakt. Om dezelfde reden volgt de
duimnagel van de upload erboven hetzelfde punt; twee kadertjes van dezelfde foto
die elkaar tegenspreken zijn erger dan één.

### Een eigen uitsnede op een telefoon, met zoom

Op een telefoon is het kader op de eventpagina 4/3, en een liggende affiche
verliest daar links en rechts het meest; net daar staan vaak de logo's van de
partners. Eén punt voor alle formaten volstond dan niet: verleggen haalt er
hoogstens één terug.

**Daarom kan een evenement een eigen telefoonuitsnede krijgen**, standaard uit:
een eigen punt en een zoom (`CalendarEvent.imageFocusMobileX/Y`,
`imageZoomMobile`). Zoom 1 is het kader net gevuld; kleiner zoomt uit. "Hele
foto in beeld" kiest de zoom waarbij de hele affiche past.

- **Uitgezoomd vult een vervaagde kopie van dezelfde foto de rest van het
  kader**, geen effen band: een lege strook boven en onder leest als een foto
  die niet laadde. Dezelfde `src`, dus de browser haalt de foto maar één keer.
- **De pagina rekent de maat van de foto zelf uit**, uit haar verhouding
  (`imageRatioMobile`, gemeten in het beheer) en met containereenheden in CSS.
  De eerste versie zette een `transform: scale()` op de foto, maar `object-fit:
  cover` snijdt in een kader altijd hetzelfde deel weg, dus dat verkleinde enkel
  wat er al overbleef: de logo's bleven weg. Zonder verhouding draait de
  telefoon enkel rond het eigen punt.
- **Het aanduidvlak tekent een kader rond wat de telefoon toont**, en de
  telefoonvoorvertoning staat bij die uitsnede in plaats van bij de gewone.
- Enkel de eventpagina (en de ticketpagina die diens foto overneemt) heeft een
  ander kader op een telefoon. De kaarten op de homepage en /kalender zijn overal
  16/9 en volgen de gewone uitsnede.

## Een te kleine eventfoto: waarschuwen, niet weigeren

De klacht was "de foto van een event is soms potato kwaliteit", met als
vermoeden dat de uploadlimiet te laag stond. Dat vermoeden klopte niet: de
limiet is 45 MB. De gemeten oorzaak was de andere kant op. Van de vijf events
die op dat moment op de homepagina stonden, waren er vier bewaard op ongeveer
600 px breed (596x335, 600x400, 600x314, 447x447); één was 6960x4640. Zeshonderd
pixels breed is het formaat van een Facebook-linkvoorbeeld, dus die affiches zijn
uit een preview geplukt in plaats van bij de ontwerper gehaald.

Het kader op de eventpagina is ongeveer 650 px breed, wat op een telefoon of een
retina-scherm ruim 1300 echte pixels is. `next/image` vergroot nooit boven de
bron (nagegaan: `w=640`, `w=1200` en `w=2048` gaven voor zo'n foto alle drie
596x335 terug), dus de uitvergroting gebeurt in de browser van de bezoeker. Onze
eigen hercodering is niet de boosdoener: de JPEG-tussenstap op q86 kost op een
affiche met veel tekst RMSE 3,19 tegenover 2,70 zonder tussenstap, merkbaar voor
wie erop let en verwaarloosbaar naast een uitvergroting van 2,2x.

**Het veld waarschuwt dus zodra een upload smaller is dan 1600 px, en weigert
niet.** Drie keuzes zitten daarin:

- **Waarschuwen en niet weigeren.** Van een affiche bestaat er soms niets beters
  dan wat iemand doorstuurde, en een wazige affiche is nog altijd beter dan het
  gestreepte patroon. Een weigering zou het evenement zonder foto laten.
- **De gemeten breedte staat in de melding**, niet enkel "deze foto is klein".
  "Deze foto is maar 596 px breed" is na te trekken; het zegt meteen dat de
  bron het probleem is en niet de upload.
- **1600 px en niet 1300.** De streefmaat ligt boven wat het grootste kader
  vandaag vraagt, zodat een foto niet net-aan is en bij de eerste layoutwijziging
  opnieuw tekortschiet.

De waarschuwing zit in `StorageImageField` achter een `minWidth`-prop, dus ze
verschijnt enkel waar iemand een streefmaat opgeeft. Het eventveld doet dat; de
andere uploadvelden zwijgen tot iemand er dezelfde afweging voor maakt.

## De foto van een contentpagina: een plaat boven de tekst, geen behang onder de kop

Een contentpagina kan haar eigen foto hebben (`Page.imageKey`, uploadbaar in de
pagina-editor). Die foto lag onder de donkere paginakop, onder een navy waas die
aan de titelkant op 94% stond en pas rechts opklaarde. In een band van zo'n 260
pixels hoog bleef daar een donkere streep van over waar met moeite iets in te
herkennen viel. De foto stond er, maar niemand zag ze.

**De foto staat nu onbewerkt boven de tekst, als brede plaat van 2,45:1.** De
paginakop toont weer op élke pagina het technische patroon, zonder uitzondering,
dus `/tickets`, de categoriepagina's en de contentpagina's hebben opnieuw exact
dezelfde aanhef. Wat daarmee wegvalt is de vraag "welke van de twee koppen krijgt
deze pagina", en die vraag hoefde niemand te beantwoorden.

Waarom dit en niet de drie andere richtingen die naast elkaar bekeken zijn:

- **De waas alleen hoger of anders leggen** (een hogere band met de waas onderaan
  verankerd) toont de foto wel, maar zet de titel
  nog altijd óp de foto. Bij een drukke of lichte foto blijft dat elke keer
  spannend, en dat is niet iets wat een redacteur kan zien voor ze publiceert.
- **De band splitsen** (links navy met de titel, rechts de foto tot aan de rand)
  lost dat op en was de tweede keuze, maar het is wél een tweede soort
  paginakop naast de bestaande.
- **De foto als kaart in de band, over de onderrand hangend**, geeft de kleinste
  foto van de vier en vraagt marge onder de band, dus de kop kan dan niet meer
  strak tegen de tekst staan.

De plaat loopt over de volle inhoudsbreedte, dus ook over de rail heen. Een foto
die stopt waar de tekstkolom stopt, leest als een illustratie bij de eerste
alinea in plaats van als de foto van de pagina.

**Er hoort een bijschrift bij** (`Page.imageCaptionNl` / `imageCaptionEn`,
optioneel). Een foto zonder woorden boven een artikel is decoratie; met een regel
erbij is het inhoud, en het zegt wie of wat er op staat. Het bijschrift is meteen
de alt-tekst: zonder bijschrift is de plaat een decoratieve foto met een lege
alt, want de titel erboven zegt al waar de pagina over gaat.

**En er hoort een uitsnedepunt bij** (`Page.imageFocusX` / `imageFocusY`,
dezelfde `lib/imageFocus` als bij een eventfoto). De plaat is 2,45:1, de plaat op
een telefoon 16/10 en de kaart op de categoriepagina bijna vierkant: één vaste
uitsnede bestaat hier niet. Het midden is de standaard, precies wat de browser
zonder die waarde al doet, dus bestaande pagina's veranderen niet van uitsnede
tot iemand het punt verlegt. Zie ook "De uitsnede van een eventfoto".

## Foto's tussen de tekst: een uitgevulde strook, geen nieuwe syntax

Een contentpagina is vaak een lap tekst. Er moest een manier komen om er een
reeks foto's tussen te zetten, en er zijn vier richtingen naast elkaar bekeken:
een uitgevulde strook, een veegbare filmstrook, een raster van vier gelijke
foto's op een rij, en een volle navy band zoals onderaan de pagina.

**Het is de strook geworden.** Een rij foto's op gelijke hoogte, elk in haar
eigen verhouding, samen precies zo breed als de kolom. De redenen, op volgorde:

- **Er wordt niets bijgesneden.** Een staande foto blijft staand en neemt gewoon
  minder breedte in. Het raster van gelijke cellen was de tweede keuze en leest
  het rustigst, maar het kost elke staande foto haar boven- en onderkant en elke
  groepsfoto de mensen aan de zijkant. Wie de foto's kiest, kan dat niet zien
  voor ze publiceert.
- **De filmstrook verstopt de helft.** Twintig foto's kosten er evenveel hoogte
  als drie, wat de enige reden is om ze te kiezen; maar wat rechts hangt, ziet
  lang niet iedereen. Ze blijft wel het gedrag op een telefoon: daar zijn vier
  foto's naast elkaar postzegels, dus onder 640px wordt de strook één veegbare
  rij van 200px hoog.
- **De volle band kan niet middenin.** Ze is de sterkste onderbreking, maar de
  rail loopt naast de tekst en zou over de band schuiven. Een band hoort dus
  onderaan de pagina, waar de banden van een werking al staan, en niet tussen
  twee alinea's.

**De strook loopt door tot waar de rail begint**, niet tot waar de tekst stopt.
Dezelfde redenering als bij de plaat boven de tekst: een reeks die precies zo
breed is als de alinea erboven, leest als een illustratie bij die alinea in
plaats van als een pauze in het lezen. De tekst houdt haar leesbreedte van 74ch.

**Een redacteur zet er een neer zonder iets nieuws te leren: twee of meer
afbeeldingen die in de markdown tegen elkaar aan staan, zijn samen een galerij.**
Een lege regel ertussen splitst ze weer, en een enkele foto blijft de foto die ze
altijd was. Een markering in de trant van `[[galerij]]` (zoals `[[formulier]]`)
is overwogen en afgevoerd: die moet je uitleggen en onthouden, terwijl "de
foto's staan onder elkaar" precies is wat je al doet als je er vier na elkaar
uploadt. De werkbalkknop kiest er dan ook meerdere tegelijk, en bestaande
pagina's met twee foto's onder elkaar worden er zonder werk beter van.

**De alt-tekst is het bijschrift.** Ze verschijnt in het vergrootglas en blijft
wat een schermlezer voorleest. Er staat bewust geen bijschrift onder elke foto in
de rij zelf: bij vier foto's naast elkaar worden dat vier regeltjes van een paar
woorden onder een rij van 190 pixels hoog, en dat leest als ruis.

**De maten van elke foto staan in de URL** (`?w=1600&h=1067`, geschreven door de
uploadroute). Zonder die maten is de verhouding pas bekend nadat de foto geladen
is, en dan zou de hele strook verspringen terwijl je leest. Een reeks waarvan één
foto haar maten mist, valt daarom terug op een raster met een vaste uitsnede: dat
staat meteen goed. Oudere pagina's zitten in dat geval; ze komen in de strook
zodra de foto's opnieuw geüpload worden.

## Feedback over de website ("Feedback Website")

Elk ingelogd lid kan via het accountmenu iets over de site zelf melden: een bug,
een fout in de inhoud, iets aan het ontwerp of een idee.

**Sinds oktober 2026 landt die feedback in Dopl**, het platform waar IT al zijn
werk bijhoudt, bij de intake van het project Website (het publieke formulier
`website-feedback-nieuwe-website`). Voordien bewaarde de site de meldingen zelf
en las IT ze op `/admin/it/feedback`; dat was een tweede werklijst naast die in
Dopl, en wat daar binnenkwam, moest iemand overtypen. Dat beheerscherm en het
recht `feedback.manage` zijn in november 2026 weggehaald: alles loopt nu via
Dopl. De tabel `WebsiteFeedback` blijft staan met wat er nog in zat (de
bewaartermijn koppelt de melders na een jaar los), maar geen scherm leest ze nog. De upload `feedback` voor screenshots is weg: Dopl neemt zelf
bijlagen aan, en een uploadsoort die elk lid mag gebruiken zonder dat er nog
een formulier bij hoort, is enkel een open opslagplaats.

**Het staat in het accountmenu en niet in de navigatie.** Feedback over de site
is geen dienst van de kring waar je naartoe navigeert; het is iets wat je doet
op het moment dat je tegen iets aanloopt. Dat menu is bovendien al waar je je
eigen zaken beheert, en het hangt op elke pagina in dezelfde hoek.

**Het formulier van Dopl in onze eigen modal, niet via `embed.js`.** Het script
van Dopl zet een zwarte knop in de hoek van elke pagina, in een andere
huisstijl, en laadt een extern script voor elke bezoeker. Hier blijft de ingang
waar ze was en laadt Dopl pas na een klik, in een iframe met hetzelfde protocol
als `embed.js` (`?embed=modal`, de berichten `dopl:resize` en `dopl:close`,
enkel aanvaard van `https://dopl.vtk.be`). Het formulier draagt zijn eigen titel
en sluitknop, dus de modal is enkel een kader; onder dat kader staan nog een
link om het in een nieuw tabblad te openen en een sluitknop, voor wanneer Dopl
niet laadt.

**Taal, naam en adres gaan mee in de URL.** Dopl zelf is Engelstalig, maar zijn
publieke formulier spreekt Nederlands met `?lang=nl`, en neemt `?email=` en
`?name=` over als voorinvulling (Dopl D-142). De site geeft de taal van de pagina
mee en, omdat enkel wie ingelogd is het accountmenu heeft, de naam en het adres
van het account. Dopl toont die dan als één regel ("Je verstuurt dit als ...")
met een knop om ze te wijzigen, in plaats van twee lege velden. Het adres blijft
wijzigbaar: het is waar het antwoord van IT naartoe gaat, en dat mag een ander
zijn. Het staat daardoor wel in de URL van de iframe, en dus in de toegangslog
van Dopl; dat is hetzelfde adres dat bij het indienen toch naar Dopl gaat.

De bevestigingsmail en de statuspagina van Dopl zijn nog Engels: die taal zou
Dopl bij de aanvraag moeten bewaren, en dat doet het (nog) niet.

**Het pad gaat niet vanzelf mee.** Het formulier heeft geen veld voor de pagina,
dus de modal toont de pagina waar je stond, zodat je ze kan overnemen. Wie dat
terug automatisch wil, geeft het formulier in Dopl een verborgen veld dat uit de
URL voorinvult; het pad hangt dan aan `doplFeedbackEmbedUrl` in `lib/feedback.ts`.

**Dopl moet de site toelaten.** Een inzending wordt in Dopl enkel aanvaard van
een oorsprong in de `allowedEmbedOrigins` van het formulier (leeg = overal). Staat
die lijst niet leeg, dan horen `https://vtk.be` en de dev-site erin.

## De kalender opent op vier weken, niet op een maandraster

`/kalender` toont een rollend venster van **vier weken** vanaf de maandag van
deze week, en de pijlen schuiven dat venster met vier weken op. Er is geen
maandraster meer in de agendaweergave; de lijstweergave werkt wel nog per maand.

**Waarom.** Het was zes weken (één terug, deze, vier vooruit) en de pijlen
sprongen daarna naar een klassiek maandraster van zes rijen. Zes rijen van 132
pixels zijn 792 pixels, en daarboven stonden de siteheader (88), de donkere
paginakop (230) en een witte kaart met de maandregel, de weergaveknoppen en
vijftien filterchips (250). De eerste rasterrij begon dus op 610 pixels: op het
scherm van een 13-inch laptop (790 pixels bruikbaar) zag je bij het openen van
de kalender anderhalve week, en het raster liep tot ver voorbij 1400.

Drie ingrepen samen brengen dat terug naar 385:

- **De balk staat in de donkere kop, naast de titel.** De weergave en Abonneren
  zijn de bediening van de kalender, dus horen ze bij de titel en niet in een
  tweede kaart eronder. De filterchips blijven wel op papier: dat zijn er
  vijftien en ze horen bij het raster. Het bladeren stond er eerst ook bij, maar
  is teruggekeerd naar het papier; zie hieronder.
- **De filters staan los op het papier**, zonder witte kaart eromheen. De chips
  zijn zelf al omlijnde pillen; de kaart voegde een tweede rand en 28 pixels
  padding toe.
- **Vier weken in plaats van zes**, en de pijlen houden dat venster vast. Sprong
  je vroeger naar een maandraster, dan was het raster meteen weer zes rijen hoog.

### De maandregel staat op papier, de weergaveknoppen in de kop

Bladeren stond eerst mee in de donkere kop, tussen de titel en de knoppenrij in.
Daar hing het los in het midden: de rechterkolom lijnt naar rechts uit en de
maand is daarin het meest linkse van drie dingen, dus er stond aan beide kanten
lucht. Een maandregel die nergens tegenaan ligt, leest als een widget die per
ongeluk in het midden is blijven staan.

Ze staat nu als eerste regel op het papier, boven de filterchips: op dezelfde
linkerlijn als de chips en het raster die ze bepaalt, en in leesvolgorde vlak
voor wat ze verandert. Dat kost één regel van een veertigtal pixels, niet de 250
van de oude witte kaart, want de weergavekeuze en Abonneren blijven in de kop
staan. De maand is daar ook kleiner dan toen ze de kop van de pagina was (22 px):
boven haar staat de paginatitel, en twee koppen onder elkaar laten je twee keer
beginnen. Het aantal evenementen staat achter de maand in plaats van eronder,
zodat de regel even hoog blijft als de pijlen ernaast.

Vier andere posities zijn bekeken: laten staan, rechts in één blok bij de
weergaveknoppen, onder de titel in de donkere band, en als kop van het raster
onder de filters. De eerste twee houden de maand bij knoppen die iets anders
doen (van weergave wisselen verandert niet welke periode je ziet), de derde zet
twee titels onder elkaar in de band.

**De week die net voorbij is, valt weg.** Het oude venster begon een week terug.
Een venster dat vooruitkijkt heeft daar niets aan, en die rij kostte evenveel
hoogte als een week met iets erin. Wie terug wil, bladert terug.

**Lege weken aan de randen vallen weg**, tot er nog één rij over is. Een venster
dat opent op een stille week toonde anders zeven lege cellen die de weken met
iets erin naar beneden duwden. Twee uitzonderingen: de week van vandaag blijft
altijd staan, ook leeg, want dat is het punt waarop iemand zich oriënteert; en
er wordt pas ingekort zodra de evenementen binnen zijn, anders knipt de eerste
render (waarin nog niets geladen is) het hele raster weg.

## Een evenement in een dagcel is een kleurstreep op wit

De pil in een dagcel is een witte kaart met een streep van 3 pixels in de kleur
van zijn eerste categorie. Geen getinte vulling.

**Waarom.** Ze codeerde diezelfde categorie drie keer: een streep links, een
vulling van 10% dezelfde kleur, én een gevuld doelgroeplabel erboven in een
tweede kleur. De categoriekleuren komen los uit de admin en zijn dus nooit op
elkaar afgestemd; zeven getinte vullingen onder elkaar in een kolom van 167
pixels vloekten met elkaar. Roze op roze met een turkooizen badge erop is het
scherpste voorbeeld.

De streep blijft, want die leest snel en botst met niets. Het doelgroeplabel
blijft ook gevuld: op een witte kaart is dat het enige gekleurde vlak, en "voor
wie is dit" moet je in één oogopslag zien.

**De weekweergave gebruikt dezelfde kaart.** Die stond nog op de oude vierkante
variant met monospace tijden, en dat las als een tweede kalender op dezelfde
pagina.

## Het raster met affiches is de standaardweergave van /kalender

De weergavekeuze is **Raster · Agenda · Week**, en Raster staat aan wanneer je de
pagina opendoet. Het verving de lijstweergave; de agenda (het maandraster met de
cellen) en de week blijven ernaast staan.

**Waarom.** Wie de kalender opendoet wil eerst weten *wát* er is. In een dagcel
past hoogstens een afgekapte titel; een kaart met de affiche erop zegt het in één
blik. De andere kringen doen dit ook: Ekonomika, VRG en Wina hebben alle drie een
raster van affiches als evenementenpagina en geen kalenderraster. De agenda blijft
wel staan, want wie op een datum zoekt heeft er meer aan dan aan een raster.

**Per week gebundeld,** met een dunne regel "Week van 14 september" erboven. Een
raster leest van links naar rechts en raakt daarmee de tijdlijn kwijt die een
kalender juist wel heeft; de kopjes brengen die terug. Wina doet hetzelfde.

Gegroepeerd op de maandag van de **startdag**, en niet op elke dag waarop een
evenement valt: een meerdaags evenement zou anders in twee weekblokken staan en
twee keer geteld worden. Een evenement dat in de vorige maand begint en in deze
doorloopt, krijgt dus een kopje uit die vorige maand. Dat klopt ook.

**Binnen de huidige maand begint het raster bij deze week.** Het is de eerste
weergave die iemand ziet, en dan is "wat komt er" de vraag, niet "wat heb ik
gemist". De knop "Ook tonen wat al voorbij is" haalt ze alsnog terug, met het
aantal erbij. In een maand die volledig achter ons ligt gebeurt dat niet, want
dan blijft er niets over.

### De kaart

Affiche bovenaan in 16:9, daaronder een wit blok. De titel blijft donker op wit;
dat leest het makkelijkst bij lange Nederlandse evenementnamen.

16:9 en niet 3:2: dat is de verhouding waarin een evenementenbanner toch al
gemaakt wordt (Facebook, Instagram), en de kaart wordt er veertig pixels korter
van. Een staande of vierkante affiche verliest hier wel meer aan de snede; het
brandpunt per evenement (`imageFocusX/Y`) bepaalt wat er blijft staan.

**De datum is een vierkant geel plaatje dat rechtsboven over de onderrand van de
affiche hangt.** Ze stond eerst als grijze regel boven de titel, in dezelfde
grootte en kleur als de plaats eronder, terwijl de datum net is waarop je een
kalender afscant. Vierkant en niet liggend, want zo staat een datum op een
kalenderblad: weekdag boven, het getal groot, de maand onder.

Geel en niet navy. Navy was de eerste versie, en die verdween in elke donkere
affiche: een aula in het donker, een fuifzaal, een nachtfoto. Precies daar moet
de datum blijven staan. Geel is de enige kleur op deze site die niet uit een foto
kan komen. De kaart heeft er verder maar één plek voor (de streep onder de
titel), dus botsen doet het niet.

Rechts en uit de tekststroom, niet links erin: als blok links duwde de pin het
hele tekstblok naar beneden en werd de witte balk onder elke affiche even hoog
als de pin zelf. Nu begint de tekst bovenaan en is die balk 26 pixels korter;
enkel de themaregel houdt plaats vrij naast de pin.

**De pin hangt aan de foto en niet aan het tekstblok.** Dat is geen detail: de
titel spant met `.ev-card-link::after` een klikvlak over de hele kaart, en dat
vlak zoekt zijn kader bij de dichtste geplaatste voorouder. Zolang dat kader het
tekstblok was, hield het klikvlak op bij de foto en opende een klik op de
affiche niets.

**Thema en doelgroep staan in het tekstblok en niet meer op de affiche.** Als
pillen stonden ze in de twee bovenhoeken van de foto, en dat is precies waar een
affiche haar eigen titel draagt. Het thema is nu een gekleurde stip met het woord
ernaast; de doelgroep blijft een gevulde pil in de kleur van haar categorie,
want die moet luid blijven (zie "Doelgroepen filteren vanzelf" hierboven).

De naam van het thema staat er **gewoon geschreven**, niet in gespatieerde
kapitalen: "O N T S P A N N I N G" leest trager dan het woord zelf, en die namen
komen uit de admin, dus ze horen er te staan zoals iemand ze intikte.

**Onder de titel loopt dezelfde gele streep als onder een sectiekop op een
inhoudspagina** (`.prose-vtk h2::after`), even breed als de titel zelf. Het
accent van de kaart is daarmee hetzelfde accent als elders op de site, en de
kaart heeft één gele plek in plaats van geen.

**Onderaan staan het uur, de plaats, de teller en twee handelingen op één regel:
de ster en "Zet in mijn agenda".** Dat is hetzelfde paar als op de homepagekaart,
inclusief de `.ics`-link zonder `download` (iOS zet een gedownload bestand in de
Bestanden-app in plaats van het als evenement te openen).

De teller is daar gewone grijze tekst en geen gele pil zoals in de lijst: hij
staat vlak naast de ster, en die wordt geel zodra jij aanduidt dat je komt. Twee
gele vlakken naast elkaar lopen in elkaar over, en dan zegt het geel niets meer.

Die onderste regel valt nooit weg, want de twee knoppen staan er altijd; de
kaarten in een rij blijven dus even hoog. Dat was eerder de reden om de ster
bovenaan naast de datum te zetten: een regel met enkel de teller verdween zodra
niemand had aangeduid dat hij kwam.

**Een kaart is een `article`, geen `a`.** De ster is een knop, en een knop in een
anker is ongeldige HTML; op een telefoon opent de ster dan de eventpagina. De
titel is de link en spant zich over de hele kaart (`.ev-card-link::after`), de
ster ligt erboven. Dezelfde constructie als in de lijstrij.

**Een kaart gaat rechtstreeks naar de eventpagina,** zonder voorvertoning. Die
blijft waar ze iets toevoegt: in een dagcel van het maandraster staat hoogstens
een afgekapte titel, op deze kaart staat alles al.

**Een evenement zonder eigen affiche houdt de standaardfoto.** Dat is bewust
gekozen boven een gegenereerde plaat met de titel op de categoriekleur: de
standaardfoto is een echte VTK-foto en blijft herkenbaar. Welke dat is, hangt af
van het thema (zie "Elk thema heeft zijn eigen standaardbanner"), zodat een maand
met weinig eigen affiches niet één foto naast zichzelf zet maar de foto's van de
thema's die er staan. Binnen één thema blijft die herhaling bestaan; dat is een
reden om affiches te uploaden, niet om de weergave aan te passen.

## Shiftsjablonen zijn beheerbaar, en dat is een eigen recht

Een sjabloon is de vaste reeks shiften van een evenement dat telkens terugkomt:
een cantus (bijrijden, opbouw, inkom, twee tapblokken, pispolitie, stewarden,
afbraak, bijrijden) of een Theokot-verkoopdag (smeren, middag, namiddag). Wie
shiften mag aanmaken, zet met /admin/shiften/sjablonen zo'n hele reeks in twee
klikken neer in plaats van ze veertien keer in te tikken.

**Die sjablonen stonden als constante in de code.** Een reeks bijstellen was dan
een commit en een deploy, dus in de praktijk deed enkel IT het en zetten de
posten hun avonden weer met de hand neer, of vroegen ze het aan IT en gebeurde
het niet. Ze staan nu in `ShiftTemplate` / `ShiftTemplateEntry` en worden beheerd
op /admin/shiften/sjablonen/beheer. De constanten bestaan nog, in
`packages/db/src/shiftTemplates.ts`, maar zijn nu enkel nog de **seed**: die is
create-only zoals de rest, want een reeks die iemand in de admin bijstelde mag
een herseed niet terugdraaien. Verwacht dus dat die lijst na de eerste dag
afwijkt van de echte site, net als de fixtures.

**Het beheer hangt aan een eigen recht (`shift.templates`), niet aan
`shift.edit`.** Dat laatste zet shiften neer voor één avond en mag ruim gegeven
worden; dit verandert de reeks die iederéén daarna neerzet, en is dus van een
andere orde. Er hangt bovendien code aan één sjabloon: `theokot` bemant
automatisch elke verkoopdag van een nieuwe verkoopweek
(`apps/web/app/actions/theokot.ts`). Daarom is een **meegeleverd sjabloon
(`builtIn`) wel bewerkbaar maar niet verwijderbaar**: wie het weghaalt, zou pas
op de verkoopdag zelf merken dat er niemand achter de balie staat.

**De tijden staan als offset, niet als klokuur.** `startOffsetMinutes` is het
aantal minuten t.o.v. de start die je invult bij het neerzetten; negatief is
ervoor. Anders zou hetzelfde sjabloon niet op een ander uur kunnen staan, en dat
is precies waar een sjabloon voor dient. De prijs is dat "-150" niets zegt, dus
rekent het beheerscherm elke offset om naar het klokuur dat eruit volgt op het
standaarduur van het sjabloon, inclusief "(+1 dag)" voor de afbraak om 01:00.
Dat standaarduur is dan ook enkel een voorstel: wie een reeks neerzet, kiest zelf
datum en uur.

**Een shift kan van de algemene locatie of post afwijken, en dat heeft drie
toestanden, geen twee.** Bijrijden vertrekt altijd aan de loods, ook wanneer de
cantus in de Waaiberg doorgaat. Voor de post is "volg het sjabloon", "bewust geen
post" en "deze vaste post" alle drie iets anders, en één nullable veld kan dat
niet zeggen; vandaar `ownPost` naast `post`.

**Bij het opslaan worden de shiftregels vervangen, niet bijgewerkt,** en de
volgorde wordt op de chronologie gezet. Rijen kunnen verdwenen, bijgekomen en van
plaats gewisseld zijn, en niets buiten het sjabloon verwijst naar zo'n regel. Een
gebruiker hoeft dus geen rijen te verslepen: een shift verplaatsen is haar
starttijd aanpassen, en de lijst leest daarna zoals de avond verloopt.

**Wat je hier wijzigt, raakt geen enkele bestaande shift.** Wat al op de kalender
staat, staat los in `Shift`, met zijn inschrijvingen. Een sjabloon verwijderen
haalt dus enkel het sjabloon weg. Dat staat met zoveel woorden in de
bevestigingsdialoog, want de omgekeerde vrees ("verlies ik de inschrijvingen van
vorige maand?") is precies de reden waarom iemand van een opkuis afziet.

## Titels voor shiften

Wie genoeg shiften doet, krijgt een titel. De drempels zijn die van de kring
(oktober 2026), op het aantal voltooide shiften in een werkingsjaar:

| Shiften | Titel |
| --- | --- |
| 3 | Medewerker |
| 10 | Bronze |
| 15 | Vaste medewerker |
| 20 | Silver |
| 30 | Gold |
| 50 | Platinum |

Ze staan één keer, in `apps/web/lib/shift/tiers.ts`; de ranglijst in
/admin/shiften zet bij elke drempel een tussenkop boven de rijen die die titel
halen, en een laatste groep "Nog geen titel" voor wie onder de 3 blijft. Een
titel waar niemand in valt, krijgt geen kop.

- **Enkel in de totaalweergave.** Kies je één post, dan telt de ranglijst enkel
  de shiften van die post, en een kop "Silver" boven iemand met 20 shiften bij
  die ene post zou een titel suggereren die over alle shiften samen gaat. Daar
  blijft het één lijst.
- **Op de site is het een indeling van de ranglijst.** Er hangt geen recht of
  melding aan, en de titel wordt nergens bewaard: hij volgt telkens uit het
  aantal. Een shift die later geschrapt wordt, of een afname (hieronder), kan
  iemand dus terug onder een drempel zetten.
- **Het lid ziet zijn eigen titel** op /shift/history, sinds oktober 2026 (zie
  "Mijn shiftgeschiedenis" hieronder). Enkel de eigen: de ranglijst met de
  titels van anderen blijft in het beheer.
- **Zo telt het, zoals het Intern Reglement het wil** (december 2026,
  WEBSITE-89). Geen overdracht: enkel shiften van het lopende werkingsjaar, en
  op 15 juli begint iedereen op nul. Een lange shift telt per voltooid blok van
  twee uur: twee uur of korter is één, drie uur ook, vier uur twee, zes uur
  drie. Dat staat één keer, in `apps/web/lib/shift/count.ts`, en elke telling
  gebruikt het: de rail op /shift, /shift/history, de ranglijst in het beheer
  en `/api/shift/ranking`, de voorverkoop (shop en mail), de app en de MCP. Een
  afname blijft één shift, en de bonnetjes volgen de beloning van de shift, niet
  deze telling. Op /shift/history staat bij een lange shift "telt voor 2
  shiften", anders klopt de lijst niet met het getal erboven.

## Mijn shiftgeschiedenis

/shift/history was een tabel met per post een aantal en één totaal over alle
jaren heen. Dat klopte, maar zei een lid niets over waar het stond, en op een
telefoon viel ze leeg (de waarden stonden buiten beeld, zie `vtk-basic.css`).
In oktober 2026 zijn vier richtingen naast elkaar gezet, elk in de volledige
pagina: een logboek zoals /shift (elke shift per dag, het jaar in de marge),
een **titelladder**, een jaarkalender met een geel vakje per shift, en een
bonnetjesafschrift met wat je verdiende en uitgaf. Gekozen werd de ladder.

- **De titel staat vooraan, en groot.** Daaronder de zes titels van 3 tot 50
  shiften (`SHIFT_TIERS`) als ladder, met waar je staat en hoeveel er nog
  ontbreekt tot de volgende. Bij 15 staat dat je dan in de voorverkoop van
  tickets zit (`PRESALE_SHIFT_THRESHOLD`): dat is het enige wat een titel ook
  echt oplevert, en het is precies wat iemand met 12 shiften wil weten.
- **De titels staan gelijk verdeeld, niet op schaal.** Op schaal lagen 3 en 10
  tegen elkaar en was de helft van de ladder de lege strook van 30 naar 50
  (`shiftLadderPosition`). Op een telefoon staat de ladder verticaal.
- **Per academiejaar, met elk jaar in een tabel ernaast.** Een titel geldt per
  jaar, dus een totaal over alle jaren zegt niets meer. Een ander jaar is een
  link (`?jaar=`), zodat de pagina geen client-JS nodig heeft.
- **De shiften zelf zitten in een uitklapblok onderaan: open voor het lopende
  jaar, dicht voor een voorbij jaar.** Wat je dit jaar deed, wil je zien zonder
  te klikken; een jaar dat voorbij is, is enkel nog een getal in de tabel tot je
  het opent.
- **Zelfde telling als de rest.** Een shift telt zodra ze voorbij is, in het
  werkingsjaar waarin ze begon; een afname gaat van het aantal en dus van de
  titel af, niet van de bonnetjes; een praesidiumjaar telt mee maar levert geen
  bonnetjes op (`lib/shift/history.ts`). Wie nu in een praesidiumpost zit, leest
  dat hij al in de voorverkoop zit in plaats van "nog 3 tot".
- Het bonnetjesafschrift viel af omdat het een andere pagina is (hoeveel heb ik
  nog?) en de uitgaven aan de toog en bij Theokot nog nergens voor het lid
  staan.
- **Het saldo staat er sinds oktober 2026 wel, als eigen blok "Je bonnetjes
  nu" onder de titelkaart.** Een lid meldde via het contactformulier dat het
  nergens op de site kon zien hoeveel bonnetjes het nog had of al gebruikte.
  Het blok toont het saldo, wat er in totaal verdiend en wat er opgehaald of
  gebruikt is, en de laatste keren aan de afhaalbalie of een toog. Het staat
  los van het gekozen jaar, want het saldo telt alle jaren en PAL+ samen, en
  het komt uit dezelfde bron als de app (`voucherOverview`), zodat site en app
  nooit een ander getal tonen. Bonnetjes die aan de balie op papier meegegeven
  worden, laten geen eigen logregel na; ze tellen mee in "opgehaald of
  gebruikt" maar staan niet apart in de lijst. Een zin die dat uitlegde, is
  op vraag weggelaten.

## Shiften afnemen

Op /admin/shiften, tab Extra shiften, kan wie `shift.manual` heeft naast
shiften toekennen ook shiften **afnemen**, met een verplichte reden: iemand kwam
niet opdagen, of er is een andere reden (oktober 2026). Het is dezelfde tabel
(`ManualShiftGrant`), met een negatief aantal.

- **Een afname is geen negatieve shift.** Een toekenning maakt echte shiften aan
  en telt daardoor overal vanzelf mee. Een afname heeft geen shiften: anders
  stond er een shift van min één in iemands lijst, zijn agenda en zijn
  bonnetjes. Elke plek die shiften *telt*, trekt de afnames er zelf af
  (`lib/shift/deductions.ts`): de ranglijst en zijn titels, de voorverkoop voor
  vaste medewerkers (15 shiften), /shift, de shiftgeschiedenis, het profiel in de
  app en de MCP. Een lijst van shiften raakt ze niet.
- **Ze raakt de bonnetjes niet.** Bonnetjes hangen aan een shift, en een afname
  heeft er geen. Kwam iemand niet opdagen en moet ook het bonnetje van die shift
  weg, dan schrijf je hem uit bij die shift (Beheer): dan valt de shift met haar
  bonnetjes weg. Een afname daarbovenop is een straf. Het venster zegt dit, zodat
  niemand denkt dat een afname de bonnetjes al regelt.
- **Per academiejaar en optioneel per post**, net als een toekenning. Met een
  post gaat ze in de ranglijst per post van die post af; zonder post van "Geen
  post".
- **Nooit onder nul voor het lid, wel voor het beheer.** Wat een lid ziet (/shift,
  de geschiedenis, de app) en de voorverkoopregel stoppen op nul. De afname
  blijft wel lopen: wie op nul staat met één shift afgenomen, staat na zijn
  volgende shift nog op nul. De ranglijst in de admin toont het echte saldo, ook
  onder nul, zodat het beheer ziet dat er nog een afname openstaat.
- **Het lid ziet hoeveel, niet waarom.** De shiftgeschiedenis toont een regel
  "Afgenomen door het beheer" met het aantal. De reden staat in de lijst op de
  tab en in het adminlogboek, en is voor het beheer: er kan een interne
  opmerking in staan.
- **Gelogd, ook na het intrekken.** Afnemen en intrekken komen allebei in het
  adminlogboek (`shiftManual`), met de reden. Wie een afname intrekt, haalt ze
  uit de tellingen, maar het logboek houdt bij dat ze er was.

## Een nieuwe ticketverkoop staat standaard op je eigen post

November 2026. De "Verantwoordelijke groep" bij een nieuwe verkoop
(`/admin/tickets/new`) stond op de eerste post in de praesidiumvolgorde. Wie
alles beheert, maakte zo ongemerkt verkopen aan voor een post die er niets mee
te maken had, en die post kreeg dan de rol Eventbeheerder (elk lid van de
verantwoordelijke groep krijgt `MANAGER` bij het aanmaken).

- **Standaard je eigen post** van dit werkingsjaar, eerst een praesidiumpost en
  anders een werkgroep of jaarwerking, zolang je er een verkoop voor mag
  aanmaken.
- **Een gekoppeld kalenderevent en een sjabloon gaan voor.** Die zeggen allebei
  uitdrukkelijk van wie de verkoop is. Mag je niet aanmaken voor de groep van
  het sjabloon, dan valt de keuze terug op je eigen post en niet op de eerste
  optie van de lijst.
- De keuze blijft een gewone lijst: wie voor een andere post aanmaakt, kiest die
  zelf.

## Ticketsjablonen: een cantus is elke keer dezelfde verkoop op een andere dag

Drie cantussen die binnen twee dagen na elkaar aangemaakt werden, verschilden op
de productieserver bijna alleen in titel en datum: dezelfde vier tickets (bier en
water, lid en niet-lid), dezelfde prijzen, dezelfde capaciteit, één ticket per
bestelling, verkoop die enkele dagen vooraf om 18:00 opent en sluit bij de start.
Dat werd elke keer opnieuw ingetikt, tickettype per tickettype, want het
aanmaakscherm maakte precies één `STANDARD`-ticket. Nu staat dat als
**ticketsjabloon** in de databank, met hetzelfde stramien als de shiftsjablonen.

**Een sjabloon bewaart duurtijden, geen datums.** "Verkoop opent drie dagen
vooraf" past op elke editie; "opent op 19 september" is één keer waar. Vandaar
`salesOpensMinutesBefore` / `salesClosesMinutesBefore` en `durationMinutes`,
t.o.v. de start die je bij het aanmaken invult, precies zoals
`ShiftTemplateEntry.startOffsetMinutes`. De prijs is dat "4320" niets zegt, dus
schrijft elk scherm de offset voluit ("3 dagen vooraf"). Het startuur is
eveneens een voorstel: de dag kies je per editie.

**Het sjabloon vult het gewone aanmaakformulier in; het vervangt het niet.** De
datum verandert per definitie, en de prijs van een cantusticket verandert vaker
dan iemand denkt. De tickets staan er dus als bewerkbare rijen, niet als een
lijstje "dit wordt aangemaakt", en wat er bij het opslaan staat, is wat er
verkocht wordt. Van sjabloon of dag wisselen bouwt het formulier volledig
opnieuw op: half overschrijven levert een scherm op waar de titel van het ene
sjabloon boven de prijzen van het andere staat. Zit er al werk in, dan gaat er
eerst een bevestiging over.

**Wat het scherm niet vraagt, komt toch mee: de deelnemersvragen en het
ticketontwerp.** Die stonden bij het aanmaken niet eens in beeld en werden dus in
de praktijk nooit ingevuld. De status komt bewust *niet* mee: een nieuw event
blijft DRAFT, want publiceren is de ene handeling waar je niet per ongeluk in
wil rollen.

**Een leeg formulier kan bij het aanmaken alles wat een sjabloon kan
invullen.** Eerst kreeg je zonder sjabloon één ticket met een naam en een prijs,
terwijl het cantussjabloon meteen vier tickets met ledenprijzen neerzette; een
tweede ticket of een ledenprijs kon je pas na het aanmaken toevoegen. Hetzelfde
gold voor het bevestigingsbericht, de voorverkoop en wie mag scannen: het
sjabloon zette ze stil, buiten het formulier om, en zonder sjabloon waren ze bij
het aanmaken niet te kiezen. Nu zijn de ticketrijen met en zonder sjabloon
dezelfde (`TicketSetupEditor`), en staan die drie instellingen in het
aanmaakformulier, voorgevuld uit het sjabloon. Een sjabloon is dus enkel nog
een vertrekpunt voor wat je ziet, plus de vragen en het ontwerp hierboven.
"Wie mag scannen" staat enkel bij het aanmaken in het formulier; daarna hoort het
bij Toegang, naast de toekenningen waar het over beslist.

**Het ontwerp reist zonder afbeeldingen.** Artwork en logo's staan per event in
object storage onder `ticket-design/<eventId>/` en worden bij het uitlezen tegen
dat ene event gecontroleerd. Een gekopieerde key hoort dus bij een ander event,
en de controle laat het ontwerp dan stil terugvallen op de standaard: het
sjabloon draagt enkel de sjabloonkeuze, de kleuren en de footer.

**Het eerste sjabloon bestaat al: het is de cantus van vorige week.** Daarom kan
een bestaand event met één knop een sjabloon worden ("Bewaar als sjabloon" op de
instellingen), waarbij de datums teruggerekend worden naar duurtijden. Een leeg
beheerscherm laten volschrijven is precies het werk dat deze functie moest
wegnemen.

**De ledenprijs en de medewerkersvoorverkoop reizen mee.** Toen het sjabloon
gebouwd werd, bestond een ledenkorting nog als twee aparte tickets ("Bier
(lid)" en "Bier"); intussen is het één ticket met twee prijzen
(`TicketType.memberPriceCents`) en gaat de voorverkoop ook naar wie dit jaar
genoeg shiften deed (`presaleHelpers`). Een sjabloon dat die twee niet droeg,
zette bij elke nieuwe editie stilzwijgend de korting op nul en de medewerkers
buiten de voorverkoop, en dat merk je pas wanneer de verkoop al open staat. De
sjabloontabellen dragen ze dus allebei, met dezelfde regel als op het
ticketformulier zelf: een ledenprijs hoort enkel bij een ticket dat voor
iedereen te koop staat en moet lager liggen dan de gewone prijs. Wordt de prijs
in het aanmaakscherm onder de ledenprijs gezet, dan valt de ledenprijs weg in
plaats van een "korting" op te leveren die duurder is dan het ticket.

**Beheren is een eigen recht (`tickets.templates`), toepassen niet.** Zelfde
redenering als bij de shiftsjablonen: `tickets.create` gaat over één event, het
sjabloon over het vertrekpunt van alles wat daarna aangemaakt wordt. Een
meegeleverd sjabloon is bewerkbaar maar niet verwijderbaar, zodat er na een
enthousiaste opkuis altijd één werkend vertrekpunt staat. En wat je aan een
sjabloon wijzigt, raakt geen enkel bestaand ticketevent: die staan los, met hun
bestellingen. Dat staat met zoveel woorden in de verwijderdialoog, want de
omgekeerde vrees is precies waarom iemand van een opkuis afziet.

## Plaatsen: potten met een plafond voor leden

Een event had één getal plaatsen dat alle tickets deelden: "160 plaatsen, of dat
water- of biertickets zijn maakt niet uit". Dat volstond niet voor wat de kring
in de praktijk wil zeggen: "hoogstens 80 leden en 20 niet-leden", "hoogstens 20
niet-leden, maar alle 100 mogen naar leden", of "100 tickets voor studenten en 50
voor proffen".

**Twee dingen, die samen elk van die zinnen dekken.**

- **Meerdere potten per event** (`TicketInventoryPool`, die bestond al maar het
  scherm maakte er altijd één). Elk ticket gaat af van precies één pot; tickets
  in dezelfde pot delen haar plaatsen. Studenten en proffen zijn twee potten.
- **Per pot een optioneel plafond voor leden en een voor niet-leden**
  (`memberCapacity`, `nonMemberCapacity`), binnen de capaciteit van die pot.
  "80 leden en 20 niet-leden" zet beide; "hoogstens 20 niet-leden" zet enkel
  het tweede, en dan mogen leden tot alle plaatsen. Leeg is geen plafond.

Bewust geen plafond per ticketsoort: "80 leden" gaat over bier- en watertickets
samen, en een plafond per soort zou de kring dwingen het aantal leden over de
soorten te verdelen.

**Wat telt als ledenplaats** (`isMemberSeat` in `lib/ticketing/seats.ts`): een
ticket dat een lid koopt, behalve aan de gewone prijs van een soort met
ledenprijs. Dat laatste kiest een lid bewust voor een vriend die geen lid is
(zie "Ledenprijs: één ticket met twee prijzen"). Bij een soort zonder ledenprijs
weten we van de deelnemers niets meer dan van de koper, dus telt elk ticket dat
een lid daar koopt als lid. Een niet-lid neemt altijd een niet-ledenplaats.

**De soort plaats ligt vast bij het bestellen** (`TicketOrderItem.memberSeat`),
net als de pot (`inventoryPoolId`). Vrijgeven, betalen en terugbetalen raken
daardoor dezelfde teller als het reserveren, ook als de koper intussen geen lid
meer is of een beheerder het ticket naar een andere pot verhuisde. De pot houdt
naast `reservedCount`/`soldCount` het ledendeel ervan bij
(`memberReservedCount`/`memberSoldCount`), altijd, ook zonder plafond: een
plafond dat pas na de start van de verkoop gezet wordt, klopt zo meteen.
Bestaande bestellingen zijn bij de migratie enkel als lid geteld wanneer dat
zeker was (ledenprijs of een ticket alleen voor leden); of een koper toen lid
was, is niet bewaard.

**De controle zit in de UPDATE zelf** (`reserveInventory`), net als die op de
capaciteit, zodat twee gelijktijdige bestellingen samen nooit over een plafond
gaan. Een plafond houdt enkel tegen wat eronder valt: verlaagt een beheerder het
ledenplafond onder wat al verkocht is, dan stopt de verkoop aan leden en kan een
niet-lid nog gewoon kopen.

**De shop rekent per bezoeker.** Wat een regel nog kan nemen, hangt af van wie
kijkt (`forViewer` in `lib/ticketing/queries.ts`). Zit enkel het plafond van zijn
soort vol, dan zegt de shop "De plaatsen voor niet-leden zijn op" in plaats van
enkel "Uitverkocht", en een geweigerde bestelling krijgt `SOLD_OUT` met
`field: NON_MEMBER_SEATS` (of `MEMBER_SEATS`). De code blijft `SOLD_OUT`, zodat
de app er niets nieuws voor moet kennen.

**Het maximum in de kop van de shop is wat je echt kan kopen.** Daar stond het
maximum van het event (standaard 8), ook wanneer elk ticket er hoogstens 1
toeliet; dat leek op een rekenfout. Nu staat er het kleinste van het
eventmaximum en de som van de maxima per ticket, en een ticket dat strenger is,
zegt zijn eigen maximum onder zijn naam (`orderLimit` in
`components/ticketing/public/types.ts`).

**Het aanmaakscherm vraagt geen code meer.** `STANDARD` of `TYPE_2` intikken
diende nergens voor wie een event maakt: de code volgt nu uit de naam, en een
ticket uit een sjabloon houdt de zijne, want de vragen van het sjabloon hangen
eraan. Elk ticket is een kaart met gelabelde velden in plaats van een tabelrij
(prijs en ledenprijs naast elkaar), met de eigen keuzelijsten van de site, en
de plaatsen en het maximum per bestelling staan er meteen onder in plaats van
verspreid over "Planning en verkoop".

## Ereledenprijs: één ticket per erelid per event, gratis of niet

Wat de kring aan haar ereleden geeft, kon enkel met een apart tickettype met
doelgroep "Alleen ereleden" aan 0 euro. Dat werkte, maar elk erelid kon er in
een tweede bestelling opnieuw een nemen, en het was een type naast het echte
ticket met een eigen kleur en een eigen naam aan de deur.

Daarna werd het een vinkje per tickettype, "Gratis voor ereleden". Dat dekte
enkel gratis; een erelid dat een korting krijgt maar wel iets betaalt, kon niet.

**Nu is het een ereledenprijs per tickettype** (`TicketType.honoraryPriceCents`),
naast de ledenprijs. In het beheer blijft het een vinkje "Ereledenprijs",
standaard uit; **aangevinkt staat de prijs op 0 (gratis)**, en die kan je
verhogen. `null` is geen ereledenprijs. De migratie zette elk aangevinkt
"Gratis voor ereleden" om naar een ereledenprijs van 0, dus voor wie het al
gebruikte, verandert er niets. Een erelid ziet bij dat type een extra regel ("Erelid, 1
gratis", of "Erelid, max. 1" met de prijs ernaast) naast de gewone prijs(zen);
voor iedereen anders bestaat de prijs niet, ook niet in de paginabron.

- **Ze mag niet hoger liggen dan de gewone prijs**: anders koopt een erelid
  per ongeluk duurder dan zijn vrienden. Gelijk mag wel (anders dan bij de
  ledenprijs), zodat ook een gratis ticket een gratis erelidticket kan hebben.
  Lager dan de ledenprijs hoeft niet; dat is aan de organisator.
- **Hoogstens één ticket aan de ereledenprijs per erelid per ticketevent**, ook
  wanneer het niet gratis is: het blijft een voorrecht van het erelid zelf, en
  de rest van zijn bestelling (voor vrienden) gaat aan de gewone prijs. De
  grens geldt over alle types en al zijn bestellingen heen. De checkout telt de
  bestelregels met `honoraryPrice` van deze koper voor dit event, binnen hetzelfde slot op de koper
  als de rest van de checkout, zodat twee gelijktijdige bestellingen er samen
  geen twee krijgen. Een vervallen bestelling of een terugbetaald ticket telt
  niet meer. Per ticketevent en niet per kalenderevent: een event met twee
  ticketpagina's (de volledige 12u en de losse cantussen) geeft er dus één per
  pagina.
- **De rest van de bestelling betaalt gewoon.** Een erelid kan zijn
  erelidticket nemen en in dezelfde bestelling tickets aan de gewone prijs voor
  vrienden.
- **Het erelidticket neemt een ledenplaats**: een erelid hoort bij de kring.
  Zit het ledenplafond van de pot vol, dan is er ook geen erelidticket meer
  (zie "Plaatsen: potten met een plafond voor leden"). Om dezelfde reden gaat
  het open met de leden, ook wanneer niet-leden later mogen beginnen (zie
  "Niet-leden na de leden").
- De bestelregel heet "Bierticket (erelid)", zodat de mail, de pdf en de scanner
  het zonder eigen logica tonen.

## Deelnemers per groep: praesidium, ereleden, leden, niet-leden

Op de deelnemerslijst van een event filter en sorteer je op wie er komt, en de
statistieken tellen dezelfde groepen ("Wie komt er"). De vraag kwam van wie
een alumni-avond organiseerde en wilde weten hoeveel ereleden er kwamen, en van
wie aan de deur wilde zien wie van het praesidium was.

- **Eén groep per deelnemer, met voorrang**: praesidium (een post in het
  lopende werkingsjaar), dan erelid, dan lid, dan niet-lid. Zo telt het
  overzicht op tot het totaal, en zegt de filter hetzelfde als het getal.
- **Het gaat om de deelnemer, niet om de koper.** Een lid dat vier tickets koopt,
  brengt geen vier leden mee. Daarom is dit niet `memberSeat`: dat is de plaats
  die de koper nam, en die blijft voor het plafond van de pot.
- **Een deelnemer koppelen we aan een account** langs zijn e-mailadres, zijn
  r-nummer, of zonder e-mailadres de naam van de koper. Wie we zo niet
  terugvinden, is niet-lid: meer weten we niet. Een ticket aan de
  ereledenprijs is altijd een erelid.
- **Elk adres van het account telt**: de login, het privéadres (ook dat van
  "Toegang na KU Leuven") en het gekoppelde `@vtk.be`-adres. Enkel het eerste
  ticket van een bestelling is vooraf ingevuld met de login; bij het tweede tikt
  iemand even goed zijn Gmail of `@vtk.be` in, en stond dan als niet-lid naast
  zijn eigen ticket als lid. Staat een privéadres op twee accounts, dan telt het
  account met de sterkste groep. Het adres uit de e-mailhandtekening telt niet:
  dat kan een gedeeld postadres zijn.
- **Gerekend op het moment van kijken**, niet bij de aankoop: wie na 15 juli
  geen post meer heeft, staat bij een oud event niet meer als praesidium. Een
  overzicht van wie er nu komt, hoort te kloppen met wie het nu is.
- De code staat in `lib/ticketing/attendeeGroups.ts` (puur) en
  `attendeeAccounts.ts` (het opzoeken), en de CSV van de deelnemers krijgt
  dezelfde kolom.

## Ereleden: één ticket in totaal, als vinkje per event

Bovenop de ereledenprijs kan een event zeggen dat een erelid er **hoogstens één
ticket in totaal** koopt (`TicketEvent.honoraryOneTicket`, het vinkje "Ereleden
kopen hoogstens één ticket" bij de instellingen en in het sjabloon). Zonder dat
vinkje neemt een erelid zijn ticket aan de ereledenprijs en koopt het daarnaast
gewoon tickets voor vrienden; met het vinkje niet.

- **Standaard uit**, en bestaande events en sjablonen staan uit: daar verandert
  niets aan een lopende verkoop.
- **Over alle tickettypes en al zijn bestellingen heen, aan welke prijs ook.**
  Ook een type met doelgroep "Alleen ereleden" of een gewoon ticket aan de
  ledenprijs telt mee. Het is één ticket voor het erelid zelf, niet één
  goedkoop ticket.
- **Dezelfde telling als bij de ereledenprijs** (`lib/ticketing/honorary.ts`):
  een bestelling die nog op betaling wacht telt, een vervallen bestelling of een
  terugbetaald ticket niet. Binnen hetzelfde slot op de koper, zodat twee
  gelijktijdige bestellingen er samen geen twee krijgen.
- **Het hangt aan het account.** Een erelid dat uitgelogd koopt, is voor de shop
  iedereen, net zoals het dan de ereledenprijs niet ziet. De grens regelt wat
  een erelid als erelid krijgt, geen deurbeleid.
- De shop toont het vooraf ("Als erelid koop je voor dit event één ticket") en
  laat niet meer kiezen dan dat; de checkout is het slot erachter
  (`HONORARY_TICKET_LIMIT`). Voor wie geen erelid is, staat er niets over op de
  pagina.

## Voorverkoop koop je voor jezelf, en "1 ticket" is één per account

De voorverkoop is een voorrecht voor de praesidiumposten, de vaste medewerkers
en de ereleden, niet een manier om vóór de rest een tafel voor je vrienden vast
te leggen. Twee grenzen houden dat zo, allebei aan het account:

**In de voorverkoop koopt een ingelogd account één ticket, op eigen naam.** Eén
ticket in de bestelling, en de koper en de aanwezige zijn de naam en het adres
van het account (hoofdletters en dubbele spaties tellen niet, een leeg adres bij
de aanwezige mag). De shop vult die velden zelf in en zet ze vast; de checkout
is het slot erachter (`PRESALE_SELF_ONLY`). Ook een tweede bestelling tijdens de
voorverkoop kan niet (`ACCOUNT_TICKET_LIMIT`). Zodra de verkoop voor iedereen
opengaat, valt dit weg en koopt hij zoals iedereen.

- **Wie met de private voorverkooplink koopt zonder in te loggen, valt
  erbuiten.** Die link is er voor de band, sponsors en helpers zonder account,
  die net voor anderen kopen. Wie met de link koopt terwijl hij ingelogd is,
  heeft wel een account en krijgt dezelfde grens.

**Het eventmaximum geldt per account (`maxTicketsPerAccount`), over alle
bestellingen heen.** Wie al tickets kocht voor dit event (ook tijdens de
voorverkoop), kan na de ticketdrop enkel nog het resterende deel bijkopen;
bij `1` is een tweede bestelling dus altijd geblokkeerd (`ACCOUNT_TICKET_LIMIT`).

- **Los daarvan staat het vinkje "Max. 1 ticket per bestelling"
  (`oneTicketPerOrder`).** Bedoeld voor drukke ticketdrops, zodat iedereen bij
  de start evenveel kans krijgt en niemand met één klik de zaal leegkoopt. Wie
  nog ruimte heeft binnen `maxTicketsPerAccount`, kan daarna gewoon opnieuw
  bestellen.
- **Uitgelogd geldt het accountmaximum per bestelling, tenzij `requireLogin`
  aanstaat.** Een event met enkel publieke tickets kan je standaard uitgelogd
  blijven kopen; zet een beheerder "Inloggen verplicht om te kopen" aan, dan
  blokkeert de shop en checkout ook publieke tickets zonder account zodat de
  accountgrens voor elke koper telt.
- **Dezelfde telling als bij de ereleden** (`accountHeldTicketsWhere` in
  `lib/ticketing/honorary.ts`): een bestelling die nog op betaling wacht telt
  mee, een vervallen bestelling of een terugbetaald ticket niet. Wie de
  betaling afbreekt, kan dus pas opnieuw kopen wanneer de reservatie vervalt.

Het maximum dat de shop en de app tonen, komt uit één functie
(`accountOrderMax` in `lib/ticketing/accountLimit.ts`), zodat geen van beide
iets laat kiezen wat de checkout daarna weigert.

## De e-mailhandtekening is een recht, geen ledenfunctie

De handtekeninggenerator op `/account` bouwt een mailhandtekening met het
VTK-schild, de naam van het lid en een functietitel. Hij stond voor elk ingelogd
lid open, en dat is te ruim: een lid zonder post kon er "VTK <eender wat>" in
zetten, en zo'n handtekening hangt aan mails die namens de kring de deur uitgaan.

Daarom is het een permissie geworden: `signature.generate`, in de categorie
`account`. Geen harde check op "zit in een praesidiumpost", om dezelfde reden als
bij `grocomeet.reserve`: een recht kan je aan een rol hangen, een
post-lidmaatschap niet. De geseede rol `praesidium` draagt het recht, dus elk
praesidiumlid houdt de generator; het beheer zet hem **per post** aan in
`/admin/roles` — een werkgroep, een losse post of één persoon die hem nodig heeft
krijgt er een rol met dit recht bij.

De generator zelf verandert niet: de HTML en de functiepresets uit de
groepslidmaatschappen blijven zoals ze waren. Wie het recht niet heeft, ziet de
kaart niet, en de lidmaatschappen worden voor die pagina dan ook niet meer
opgehaald. Waar de ingevulde gegevens bewaard worden, is sindsdien wel
veranderd: zie de sectie hieronder.

## De ondertekening van een beheersmail is die van wie ze verstuurt

Dit gaat over de mails die een post zelf verstuurt vanuit een beheerscherm: de
lesbezoeken naar een professor, de verhuurmails van het Theokot. Onderaan elk
sjabloon staat `{ondertekening}`, en wat daarvoor in de plaats kwam, was een
instelling per werking: een tekstvak van drie regels in /admin.

Dat klopte niet met hoe het werkt. Een lesbezoek wordt geregeld door iemand van
Onderwijs, een verhuur door iemand van Theokot, en die persoon schrijft de mail
ook. Een vaste tekst onder elke mail betekent dat de professor een naam ziet die
niets te maken heeft met wie hem geschreven heeft, of, vaker, een postnaam
waarop hij dan maar antwoordt. Het tekstvak liep ook elk jaar uiteen met de
werkelijkheid: het ene jaar stond er "VTK Onderwijs", het volgende de voornaam
van iemand die er al een jaar niet meer zat.

**De ondertekening is daarom de handtekening van het lid dat de mail
verstuurt**, dezelfde als die op /account. Er is een generator
(`lib/signature.ts`) en die blijft de enige; deze mails nemen er de platte
variant van, want ze vertrekken als platte tekst.

**Daarvoor moest die handtekening verhuizen.** Ze stond in `localStorage`, dus
ze was weg op een andere browser en de server kon ze niet lezen. Ze staat nu op
het profiel (`User.signatureName`, `signatureRoleTitle`, `signatureEmail`,
`signaturePhone`). Wie ze ooit in deze browser invulde, ziet ze nog een keer
voorgevuld staan; opslaan zet ze op het profiel en ruimt de browseropslag op.

**Elk veld mag leeg blijven.** Leeg betekent "leid maar af" en niet "leeg in de
mail": de naam van het lid, `buildDefaultVtkEmail` voor het adres, en de post van
dit werkingsjaar voor de functie. Dat is per veld, niet alles-of-niets, zodat wie
enkel zijn nummer invulde een kloppende naam en functie houdt. De functiepresets
staan in `lib/signatureProfile.ts` en worden door het handtekeningscherm en de
mails allebei gebruikt: twee kopieen van die regel lopen uiteen zodra iemand er
een aanpast.

**Het adres is dat van de persoon**, niet dat van de post. Het antwoordadres van
de mail blijft wel de postmailbox (`notifyEmail` / `notifyEmails`), dus een
professor die op "beantwoorden" klikt, komt nog altijd bij de hele post terecht
en niet bij iemand die in blok zit. Wat er in de handtekening staat, zegt wie
geschreven heeft; wat er gebeurt bij antwoorden, is een zaak van de post.

**Het nummer is opt-in.** `User.phone` bestaat al, maar dat is het nummer dat een
lid aan de kring gaf, niet een nummer dat het onder elke mail naar een professor
wil zetten. Daarom een apart veld dat leeg begint. Leeg laat de regel weg in
plaats van een kale "M:" achter te laten; onder een persoonlijke mail is dat een
schoonheidsfout, onder elke lesbezoek- en verhuurmail van het jaar leest het als
een half ingevuld formulier.

**Twee mails hebben geen afzender, en die tekenen met de post.** De
ontvangstbevestiging van een verhuuraanvraag vertrekt vanuit het publieke
formulier, en de goedkeuring of weigering via de knop in de meldingsmail hangt
aan een token dat zegt welke aanvraag het is en niet wie erop klikt. Daar zet
`signatureTextForPost` de post zelf onder de mail, met het postadres. Een mail
van de kring hoort niet naamloos te vertrekken, en een willekeurig lid eronder
zetten zou een naam beloven die niemand gecontroleerd heeft.

De geplande mails (de herinnering aan een professor) zijn hier geen uitzondering
op: hun tekst wordt opgeslagen op het moment dat iemand ze inplant, dus ze dragen
de handtekening van wie ze ingepland heeft, ook als ze pas dagen later vertrekt.

Dit staat los van `signature.generate` hierboven. Dat recht gaat over de kaart op
/account; deze ondertekening hoort bij het versturen van een mail en zit al
achter het beheerrecht van de werking zelf.

## Een deelnemer verwijderen, met of zonder terugbetaling

Tot november 2026 kon een ticket enkel verdwijnen door het terug te betalen.
Toen bleek dat een paar mensen in de voorverkoop tickets voor anderen gekocht
hadden (van vóór de grens hierboven), wou het beheer die tickets weghalen, maar
enkel die: wie er vijf kocht, houdt het ticket dat wel voor hemzelf was.

- **Per deelnemer, niet per bestelling.** De knop "Ticket verwijderen" staat in
  het uitklappaneel van elke deelnemer op het tabblad Deelnemers
  (`RemoveAttendee.tsx`). De andere tickets van de bestelling blijven geldig.
- **Of het geld teruggaat, kies je in de bevestiging.** Een vinkje "Ook ... terugbetalen
  via Mollie" loopt langs de gewone terugbetaling (`requestTicketRefund`, recht
  `REFUND`). Uitgevinkt wordt het ticket enkel ingetrokken
  (`voidTicketWithoutRefund`, recht `MANAGE_ORDERS`): status `VOID`, de scanner
  weigert het, de plaats komt vrij, de bestelling blijft betaald en er gaat
  geen geld terug. Het vinkje staat standaard uit: geld terugsturen maak je
  niet ongedaan.
- **Bancontact krijgt geen vinkje.** Die provider betaalt voor ons niet terug
  via de API. De bevestiging zegt dan dat wie terug wil betalen dat met de hand
  doet en "Met de hand terugbetalen" bij de bestelling gebruikt; dat trekt het
  ticket ook in.
- **Een ingetrokken ticket kan je daarna niet meer via de site terugbetalen**
  (de terugbetaling vraagt een geldig ticket); dat moet dan rechtstreeks in
  Mollie. Een gescand ticket kan je niet verwijderen.
- **De koper krijgt een mail met de reden, tenzij je dat uitvinkt.** Het vinkje
  "De koper mailen" staat standaard aan: wie zonder bericht een dood ticket
  heeft, staat anders aan de deur. Met de mail is een reden verplicht; die staat
  letterlijk in de mail (`ticketCancelledMail`, voorvertoning op
  /admin/it/flows). De mail zegt zelf enkel iets over geld wanneer de
  terugbetaling via Mollie meeging; bij Bancontact of zonder terugbetaling hoort
  dat in de reden. Ze gaat naar de koper en niet naar de deelnemer: de koper
  kreeg de tickets. De reden komt niet in het auditlog van het event, want dat
  overleeft het archiveren en die vrije tekst noemt vaak mensen.
- **Een ingetrokken ticket telt nog mee voor de koper** bij één ticket per
  account en in de voorverkoop (`accountHeldTicketsWhere` sluit enkel
  terugbetaalde tickets uit): wie te veel kocht, krijgt er zo geen nieuwe
  kans bij.

## Tickets met de hand: uitgeven, van type wisselen, deelnemers mailen

Op vraag van de organisatoren (november 2026) kan het tabblad Deelnemers van
een ticketevent drie dingen die eerst enkel via de shop of buiten de site
konden. Het recht is `MANAGE_ORDERS`, hetzelfde als een deelnemer verwijderen.

**Een ticket uitgeven** ("Ticket aanmaken") voor een gast, een medewerker of
iemand die cash betaalde, zonder dat die zelf door de shop gaat.

- Het is een gewone bestelling van één ticket, met de deelnemer als koper:
  de mail met het ticket, de bestelpagina, de scanner, verwijderen en de
  statistieken werken zoals bij elke bestelling.
- **Het bedrag kiest de organisator**, standaard 0. Een bedrag dat buiten de
  site betaald werd, telt mee in de ontvangsten van het event onder de
  betaalwijze "Manueel (buiten de site)" (provider `manual`). Terugbetalen gaat
  dan, zoals bij Bancontact, met de hand.
- **Het neemt een plaats in de pot van zijn type**, een ledenplaats wanneer het
  adres bij een account hoort dat lid is. Zit de pot vol, dan weigert het: wie
  er toch iemand bij wil, verhoogt eerst de capaciteit. Een stille uitzondering
  op het plafond verkoopt een plaats die er niet is.
- De grenzen per koper uit de shop (maximum per bestelling, één erelidticket)
  gelden niet: het is de beslissing van de organisator.
- De mail met het ticket staat standaard aan; uit voor wie het ticket anders
  krijgt.

**Een ticket van type wisselen** (upgrade of downgrade), per deelnemer.

- **Enkel het type wisselt, het geld niet.** Het betaalde bedrag blijft staan
  en een prijsverschil regelt de organisator buiten de site (bijbetalen aan de
  toog, of een deel met de hand terugstorten). Zo blijven de ontvangsten gelijk
  aan wat er echt binnenkwam. Automatisch terugstorten bij een downgrade werd
  niet gekozen.
- Het ticket houdt zijn code en QR: de scanner leest het type uit de
  bestelregel. De plaats verhuist naar de pot van het nieuwe type; zit die vol,
  dan gebeurt er niets. Mag ook na het inchecken: een upgrade aan de deur is
  net het geval waarvoor dit bestaat.
- De koper kan een mail krijgen (standaard aan) met een optioneel bericht,
  bijvoorbeeld wat er nog bij te betalen valt.

**Deelnemers mailen**: een onderwerp en een bericht aan alle deelnemers met een
geldig ticket, of aan die van een of meer tickettypes en/of groepen
(praesidium, erelid, lid, niet-lid). Beide samen gelden allebei: leden met een
bierticket.

- **Eén mail per adres**, aan de deelnemer, en zonder eigen adres aan de koper,
  zoals de deelnemerslijst het toont. Verwijderde en terugbetaalde tickets
  krijgen niets.
- Het formulier telt de adressen terwijl je kiest en de bevestiging noemt het
  aantal: een verstuurde mail krijg je niet terug. De adressen zelf staan niet
  in de pagina; de server rekent de ontvangers bij het versturen opnieuw uit.
- De mails gaan langs de ticket-outbox, maar **na** de bestelbevestigingen:
  een bericht aan honderden mag niet minutenlang tussen een koper en zijn
  ticket staan. Bij veel deelnemers duurt het daardoor enkele minuten.
- De tekst van het bericht staat niet in het auditlog van het event, enkel
  het aantal en de keuze: dat logboek overleeft het archiveren.

## Voorverkoop: een duur voor de verkoopstart, niet een tweede datum

Een ticketevent kan een **voorverkoop** hebben: een periode waarin enkel het
praesidium (en eventueel een paar extra groepen) al kan bestellen, terwijl de
rest nog moet wachten. Dat is de gewone gang van zaken bij een galabal of een
cantus met te weinig plaatsen: wie het event draait, hoort niet in de rij te
staan voor zijn eigen feest.

**Het is een duur, geen datum.** Je vult in "48 uur eerder" of "3 dagen eerder",
en de voorverkoop begint zoveel voor de verkoopstart. Twee losse datums leken
eerst voorspelbaarder, maar de verkoopstart verschuift vaak (een affiche die
later klaar is, een examenrooster) en dan blijft de tweede datum staan. Zo krijg
je een event waar de voorverkoop na de gewone verkoop begint, en dat merkt
niemand tot het te laat is. Met een duur schuift alles mee.

Zonder verkoopstart bestaat er geen voorverkoop: de verkoop staat dan al voor
iedereen open en er valt niets vroeger te zetten. Het formulier weigert de
combinatie in plaats van ze stil te negeren.

**Wie erin mag, staat per event.** Standaard elke praesidiumpost; daarnaast kan
je groepen aanvinken, bijvoorbeeld de werkgroep die het event organiseert. Je
kan het praesidium ook uitvinken en enkel die ene werkgroep aanduiden, voor een
event dat van hen is. Dat staat los van de beheerrechten op het event
(`TicketEventGroupGrant`): vroeger mogen kopen is iets anders dan het event
mogen beheren, en op één tabel leggen zou elke groep met een voorverkoop in het
ticketbeheer zetten.

**De voorverkoop verschuift enkel het eventvenster.** Een tickettype met een
eigen verkoopstart ("late tickets vanaf 5 december") houdt die: dat venster is
een aparte beslissing van de beheerder, en de voorverkoop hoort ze niet stiekem
naar voren te halen. Wie in de voorverkoop mag, krijgt dus het laatste van de
twee: de vervroegde eventstart of de eigen start van het type.

**Een gewone bezoeker ziet niet dat er een voorverkoop loopt.** Hij krijgt de
pagina die hij anders ook kreeg, met de tickets zichtbaar en de melding "de
verkoop start op ...". Zeggen dat anderen al mogen kopen levert enkel de vraag
op waarom hij daar niet bij hoort, en het antwoord daarop staat niet op een
ticketpagina. Wie wél in de voorverkoop zit, krijgt het omgekeerde: een groene
regel die zegt dat hij nu al kan bestellen en wanneer de verkoop voor iedereen
opengaat; anders lijkt het alsof hij gewoon vroeg is en koopt hij misschien
morgen pas, wanneer het uitverkocht is.

De regel staat puur in `apps/web/lib/ticketing/presale.ts` en wordt gelezen door
de shoplijst, de eventpagina en het slot bij het afrekenen, net als
`audience.ts`. De voorverkoop is dus **niet** enkel een kwestie van een knop
uitgrijzen: `createOrder` rekent met dezelfde vervroegde start, dus een
gekopieerde bestelling van iemand die er niet in mag, krijgt `EVENT_NOT_ON_SALE`.

**Ook de vaste medewerkers, standaard.** Wie dit werkingsjaar minstens vijftien
shiften deed, zit in de voorverkoop, ook zonder post
(`PRESALE_SHIFT_THRESHOLD`). Zonder die tak was de voorverkoop van "wie
meewerkt" stilzwijgend "wie een postje heeft", terwijl de mensen die het
vaakst achter de toog staan er dan net buiten vielen. De drempel telt enkel
voltooide shiften van het lopende werkingsjaar, dezelfde definitie als de
ranglijst, en reset dus mee op 15 juli. Een lange shift telt per voltooid blok
van twee uur (`lib/shift/count.ts`, zie "Titels voor shiften"). Per event uit te zetten naast het
praesidium-vinkje (`presaleHelpers`).

**En de ereleden, standaard.** Een erelid (`User.honoraryMember`) koopt mee in
de voorverkoop, zoals de oude site dat deed: ereleden hebben bij de kring van
oudsher voorrang op de voorinschrijving. De nieuwe site had ze daar eerst niet
bij, en dat werd als gemis gemeld. Daarom zette de migratie het ook voor
bestaande events aan; per event uit te zetten bij de voorverkoop
(`presaleHonorary`). Het hangt aan het account, dus een erelid moet ingelogd
zijn, net als een praesidiumlid.

**Een tickettype volgt de voorverkoop, tenzij het echt later start.** Een eigen
verkoopstart die op of vóór de publieke verkoopstart valt, zegt niets bovenop
het eventvenster; ze staat er omdat het formulier ze mee overneemt. Enkel een
**latere** eigen start ("late tickets vanaf 5 december") is een aparte
beslissing en blijft staan, ook in voorverkoop. Dit is een keuze uit de
praktijk: het eerste event met een voorverkoop toonde wie erin zat wel de
melding "jij kan nu al bestellen", terwijl elk tickettype op "Binnenkort" stond
en er niets te kopen viel. De regel staat in `viewerTypeSalesStart`.

**Daarnaast is er één private link per event** (`TicketEvent.presaleToken`,
`/tickets/<slug>/voorverkoop/<token>`). Wie hem opent, koopt mee in de
voorverkoop, ook uitgelogd en zonder post of shiften. Die bestaat voor de groep
die je niet in een post of werkgroep kan vatten: de band die komt spelen, de
sponsors, de ouders van. Zonder die weg was het alternatief de verkoop vroeger
openzetten voor iedereen.

- De link zet een cookie voor dat ene event en stuurt door naar de gewone
  ticketpagina, zodat het geheim niet in elke gedeelde link en in elke
  browsergeschiedenis blijft staan, en de bezoeker kan herladen en afrekenen
  zonder de link opnieuw nodig te hebben. De cookie vervalt wanneer de verkoop
  voor iedereen opengaat.
- Vernieuwen maakt de vorige link meteen waardeloos. Dat is de enige manier om
  een link terug te nemen die te breed gedeeld werd, en dus ook het antwoord op
  "hij staat op Facebook".
- Een verkeerde of ingetrokken link leidt gewoon naar de ticketpagina in plaats
  van naar een foutmelding: die zou enkel verklappen dat er een link bestaat.

## Privéverkoop: een event dat enkel via een link bestaat

September 2026. Sommige verkopen zijn niet voor de hele kring: een
praesidiumweekend, een sponsordiner, een activiteit van één werkgroep. Die
hoorden niet op /tickets te staan, maar een ticketevent was tot nu toe ofwel
concept (niemand kan kopen) ofwel gepubliceerd (iedereen ziet het).

**Een ticketevent kan daarom privé zijn** (`TicketEvent.isPrivate`), met een
eigen geheime link (`privateToken`, `/tickets/<slug>/prive/<token>`). Het beheer
zet dat in het paneel "Openbaar of privé" bij de instellingen, los van
publiceren: een privé-event is gewoon gepubliceerd, gepauzeerd of gesloten,
maar staat nergens.

- **Nergens betekent nergens.** Niet op /tickets, niet als tab of knop bij het
  kalenderevent, niet op de evenementkaarten van de homepage en de kalender,
  niet in het nieuws (ook niet als voorverkoop) en niet in de app. Ook niet
  voor wie de link al volgde: een lijst is wat de hele kring ziet.
- **Zonder de link bestaat de pagina niet.** `/tickets/<slug>` geeft een 404,
  dezelfde als een verkeerde slug, en het afrekenen weigert met
  `EVENT_NOT_ON_SALE`. Een slug is geen geheim ("weekend", "cantus"), dus
  enkel "niet in de lijst zetten" was geen privéverkoop geweest.
- **De link werkt zoals de voorverkooplink.** Een cookie voor dat ene event,
  dan door naar de gewone ticketpagina. Het verschil is hoe lang ze leeft: tot
  de verkoop sluit (of tot het event voorbij is), want hier komt iemand dagen
  later terug om te bestellen, na overleg met wie meegaat.
- **Vernieuwen neemt de link terug**, ook van wie hem al opende. Openbaar
  maken doet dat niet: het token blijft staan, zodat wie per ongeluk op
  "Openbaar maken" klikte en het terugdraait dezelfde, al gedeelde link
  terugkrijgt.
- **Tickettypes en voorverkoop blijven gelden.** De link bepaalt wie het event
  ziet, niet wie welk ticket mag: een ledenticket op een privé-event is nog
  steeds enkel voor leden. De voorverkooplink van een privé-event opent de
  pagina ook, zodat de groep die vroeger mag geen tweede link nodig heeft.
- **De link hangt aan het event, niet aan een persoon.** Er is bewust geen
  lijst van wie mag kopen: de vraag was een link om te delen met een groep, en
  een gastenlijst per naam is een ander stuk werk (en een ander soort
  beheer). Wordt de link te breed gedeeld, dan is vernieuwen het antwoord.
- In het beheer opent "Ticketshop" een privé-event via de privélink, maar enkel
  voor wie het event beheert; een scanner of een lezer van de statistieken
  krijgt het voorbeeld. De link is de toegang zelf en hoort niet in elke
  beheerpagina.

## Lidmaatschap van de kring

VTK houdt per **academiejaar** bij wie lid is (`Membership`, uniek op lid +
jaar). Dat is iets anders dan `GroupMembership`: dat is een post in een
werkingsjaar, dit is "deze student is dit jaar lid van de kring". Het hangt aan
dezelfde klok als de studiebevestiging (het academiejaar, cutover
14 september), want het wordt op datzelfde scherm gevraagd.

**Gratis voor de faculteit, betalend daarbuiten.** Een student van de faculteit
Ingenieurswetenschappen wordt gratis lid; wie er niet studeert, betaalt (default
€25, instelbaar in /admin/leden). De faculteit komt van KU Leuven zelf
(`User.firwStudent`, uit `eduPersonOrgUnitDN`), niet uit een vinkje van het lid.

**De vraag staat bij de studiebevestiging en bij de onboarding**, niet op een
eigen scherm dat niemand uit zichzelf opent. Eén vinkje, nooit twee: je krijgt
de gratis weg óf de betalende te zien, want welke van de twee het is, hangt van
je faculteit af en niet van een voorkeur. Het vinkje staat niet voor,
en is niet verplicht: het is een beslissing van het lid, bij de betalende weg
zelfs een uitgave, en de studiebevestiging mag er niet op blijven hangen.

**Betalen gebeurt na het bevestigen**, want een betaling kan de poort niet
ophouden. Wie de betalende weg koos, gaat meteen door naar de betaalpagina; wie
ze laat vallen, is gewoon geen lid en wordt verder met rust gelaten. Het
lidmaatschap is pas geldig wanneer het geld er is (`activatedAt`), en dat is
precies het verschil tussen "heeft aangeduid lid te willen worden" en "is lid".

**Enkel Mollie**, terwijl ticketing ook een rechtstreekse Bancontact-koppeling
kent. Bancontact host zelf geen betaalpagina; die moeten wij dan hosten, en bij
ticketing is dat een heel scherm rond één bestelling. In de gehoste checkout van
Mollie staat Bancontact gewoon tussen de betaalwijzen, dus het lid betaalt
precies zoals gevraagd, zonder een tweede scherm om te onderhouden.

**Wie telt als lid**, voor bijvoorbeeld een ticketsoort "alleen leden": een
student van de faculteit (KU Leuven bevestigt dat, en die bevestiging is sterker
dan een vinkje), of wie een geactiveerd lidmaatschap van dit academiejaar heeft,
gratis, betaald of door een beheerder toegekend. Zonder die eerste tak zou het
halve publiek van de kring buiten staan tot iedereen het formulier ooit eens
invulde. Vroeger betekende `TicketAudience.MEMBERS` enkel "heeft een account".

**Een beheerder kan iemand handmatig lid maken**, zonder betaling: iemand
betaalt cash aan de toog, een uitwisselingsstudent valt buiten de
faculteitscheck, of KU Leuven geeft een faculteit verkeerd door. Zo'n
lidmaatschap krijgt altijd `MANUAL`, ook voor een student van de faculteit,
zodat in de ledenlijst zichtbaar blijft dat een beheerder het deed en wie.

**De prijs staat op de rij, niet enkel in de instelling.** Verandert het bestuur
de prijs, dan verandert wat vorig jaar betaald is niet mee.

**Nee zeggen is niet definitief.** Het vinkje bij de studiebevestiging mag je
laten staan, en dan kan je later alsnog lid worden op `/lidmaatschap`, met een
link daarnaartoe op `/account`. Zonder die weg was "ik bekijk het nog wel even"
hetzelfde als "dit academiejaar niet", en dat is precies de beslissing die
iemand op dat moment níét wilde nemen. Het blijft één plek om lid te worden: de
accountpagina toont de status en linkt ernaartoe, ze bouwt geen tweede
formulier.

## Betalende ereleden

Naast het gratis erelidmaatschap dat een beheerder toekent (`User.honoraryMember`,
zie "Ereleden") kan iemand **zelf betalend erelid worden op `/lidmaatschap`**,
standaard voor €75 (november 2026). De prijs en of de weg openstaat, staan bij
/admin/leden › Instellingen (`leden.config`, `honoraryPriceCents` en
`honoraryOpen`).

- **Per academiejaar, niet blijvend.** Een betalend erelid is een `Membership`
  van soort `HONORARY` voor één academiejaar, en vervalt op 14 september zoals
  elk lidmaatschap; volgend jaar betaal je opnieuw. Daarom is het een rij en
  geen vlag: de vlag blijft wat een beheerder blijvend toekent.
- **Enkel voor wie geen student is** (`User.isStudent` uit): alumni, personeel
  en externen. Een student wordt lid, geen erelid. `honoraryOffer` in
  `lib/membership/offer.ts` beslist, en de action rekent het opnieuw na.
- **Eén rij per lid per jaar.** Wie dit jaar al een geldig lidmaatschap heeft
  (ook een betaald van €25), krijgt het aanbod niet: een tweede betaling
  bovenop de eerste zou een terugbetaling worden. Een **onbetaald**
  lidmaatschap van een andere soort wordt wel omgezet, en zijn openstaande
  betaalpogingen gaan dicht (`closeOpenMembershipCheckouts`), zodat een oude
  betaalpagina van €25 het erelidmaatschap niet kan activeren. Komt zo'n oude
  betaling toch nog binnen, dan wordt ze geboekt maar activeert ze niets
  (te laag bedrag), en dat staat in de logs.
- **Een betalend erelid is overal erelid**: ledenprijs en ledentickets (via
  het lidmaatschap), en daarnaast de ticketsoorten en de ereledenprijs voor
  ereleden, de voorverkoop, de groep "erelid" op de deelnemerslijst en de mail
  bij een geopende inschrijving. Elke plek die vroeger enkel naar de vlag keek,
  leest de betaalde rij mee met `honoraryMembershipSelect` en
  `isHonoraryMember` (`lib/membership/honorary.ts`). Wie nieuwe code schrijft
  die vraagt "is dit een erelid?", gebruikt die helper en niet de kale vlag.
- **Hetzelfde betaalspoor en dezelfde boekhoudcode als het lidgeld**: Mollie,
  de webhook van het lidmaatschap, met "VTK-erelidmaatschap 26-27" als
  omschrijving.
- **Het tabblad Ereleden toont beide soorten**, te filteren op gratis en
  betalend, met een jaarkeuze voor de betalende. Wie beide is, staat één keer
  in de lijst en in beide filters. Het betalende intrekken verwijdert de rij en
  betaalt niets terug, net als bij een lidmaatschap. In de ledenlijst staan de
  betalende ereleden als soort "Betalend erelid", zodat het ledenaantal en de
  ontvangsten kloppen.

## Sorteren in de ledenlijst

De leden- en de ereledenlijst op /admin/leden sorteer je met een klik op de
kolomkop, en die sortering staat in de URL (`?sorteer=naam&richting=op`), net
als de zoekterm en de soort. Bewust op de server en niet in de browser: een
ledenlijst telt duizenden faculteitsstudenten, en de Excel-export volgt zo
vanzelf dezelfde volgorde als het scherm. Een lege waarde (geen r-nummer, nog
niet betaald) staat altijd achteraan. Zonder keuze staan de nieuwste leden
bovenaan en de ereleden op naam.

## Ledenprijs: één ticket met twee prijzen

Een cantus verkoopt hetzelfde bierticket aan €14 voor leden en €17 voor
niet-leden. Dat stond als vier losse tickettypes in het beheer ("Bierticket
(Lid)" met doelgroep "alleen leden", "Bierticket (Niet-lid)" publiek, en zo ook
voor water), en op de pagina als vier gelijke rijen waarin je zelf moest zoeken
welke prijs voor jou gold.

**Een tickettype kan nu een optionele ledenprijs hebben** (`TicketType.memberPriceCents`).
Het blijft één type: één voorraad, één verkoopvenster, één set vragen, één
scannerkleur, één "maximum per bestelling" over beide prijzen samen. Twee
gekoppelde types zouden elk hun eigen kopie van dat alles dragen, en die lopen
vroeg of laat uit de pas (de ledenversie die een uur later opengaat omdat
iemand maar één van de twee aanpaste).

- **Een lid ziet beide prijzen en kan beide kopen.** Het gewone ticket is er
  dan voor een vriend die geen lid is; een ticket staat op naam van de
  aanwezige, niet van de koper.
- **Een niet-lid ziet enkel de gewone prijs.** De ledenprijs staat voor hem ook
  niet in de paginabron. Wie niet ingelogd is, krijgt één regel "Lid van VTK?
  Log in voor de ledenprijs", en wie ingelogd is maar geen lid, "Leden betalen
  minder. Word lid": wie gratis lid is via de faculteit, weet dat anders niet.
- **Enkel bij doelgroep "leden en niet-leden".** Een ticket dat al alleen voor
  leden of ereleden is, heeft geen gewone prijs om naast te staan; het veld
  staat dan uit en de server wist een oude waarde.
- **De ledenprijs moet lager zijn dan de gewone prijs**, anders is het geen
  ledenprijs en koopt een lid per ongeluk duurder.
- **De bestelregel draagt "(lid)" of "(niet-lid)" in haar naam** en
  `TicketOrderItem.memberPrice`. De naam reist zo mee naar de mail, de pdf, de
  wallet, de scanner en de betaalpagina zonder dat elk van die plaatsen de vlag
  moet kennen. Een type zonder ledenprijs houdt gewoon zijn naam.
- **"Lid" is hetzelfde lid als overal** (`userIsMember`, zie "Lidmaatschap van
  de kring"), en de checkout toetst het opnieuw: een ledenprijs meesturen als
  niet-lid geeft `MEMBERSHIP_REQUIRED`.

De bestaande losse types ("Waterticket (Lid)") blijven werken zoals ze waren;
omzetten doet de beheerder door één type een ledenprijs te geven en het andere
te archiveren.

## Niet-leden na de leden: een duur na de verkoopstart

Bij een event voor leden en niet-leden wil de kring soms dat haar leden eerst
kunnen kopen: een galabal of een reis met te weinig plaatsen. **Per tickettype
kan de verkoop voor niet-leden zoveel uur en minuten na die voor de leden
starten** (`TicketType.nonMemberDelayMinutes`, in het beheer als "Niet-leden 2
uur 30 min na de leden").

- **Een duur, geen tweede datum**, om dezelfde reden als de voorverkoop: schuift
  de verkoopstart, dan schuift de start voor niet-leden mee. Ze telt van de
  verkoopstart van het type, of van het event wanneer het type er geen eigen
  heeft. Zonder verkoopstart staat de verkoop al open en is er niets om na te
  tellen; het formulier weigert die combinatie in plaats van ze stil te negeren.
- **Enkel bij doelgroep "leden en niet-leden".** Een ticket voor leden alleen
  heeft geen niet-leden om te laten wachten.
- **Wat wacht, is de niet-ledenplaats** (zie "Plaatsen: potten met een plafond
  voor leden"): wat een niet-lid of een uitgelogde bezoeker koopt, en bij een
  ticket met ledenprijs ook de gewone prijs die een lid voor een vriend neemt.
  Anders haalt een lid in het ledenuur de tickets van zijn vrienden al binnen,
  en zijn de plaatsen weg voor de niet-leden er zijn. De ledenprijs en het
  erelidticket gaan met de leden open.
- **Wie in de voorverkoop zit, wacht niet**, ook niet voor een niet-ledenplaats.
  De voorverkoop is "jij mag vóór iedereen", en de private voorverkooplink is er
  net voor een groep die de site niet kent (de band, de sponsors); die zijn
  meestal geen lid en zouden anders achter de niet-leden aansluiten. Een type
  met een eigen, latere start valt buiten de voorverkoop, en daar wacht dus
  iedereen die geen lid is.
- **De shop toont de regel, met wanneer ze opengaat** ("Vanaf do 9 okt,
  21:30"), in plaats van haar te verbergen: een niet-lid ziet zo dat er een
  ticket voor hem komt. Een uitgelogde bezoeker krijgt "Lid van VTK? Log in,
  dan kan je nu al bestellen", een ingelogd niet-lid "Leden kunnen nu al
  bestellen. Word lid." Op /tickets zegt de kaart "Te koop vanaf ..." tot er
  voor die bezoeker iets te koop is.
- **De checkout toetst het opnieuw**: een niet-ledenplaats vóór haar start
  meesturen geeft `INVALID_TICKET_TYPE`, zoals elk type buiten zijn venster.

De regel staat puur in `nonMemberTypeSalesStart` in
`apps/web/lib/ticketing/presale.ts`, naast de voorverkoop, en wordt gelezen
door de shoplijst, de eventpagina en het slot bij het afrekenen.

## De ticketpagina van één event

`/tickets/[slug]` opende met een navy band waarop de volledige beschrijving
stond, met emoji-opsommingen en al, en daaronder een witte kaart met grijsblauwe
rijen per tickettype en een tweede kaart die het event nog eens herhaalde. Uit
vier richtingen (een kalenderachtige pagina, een kassa-eerst-tabel, tickets als
afscheurstrookjes, gegroepeerd per soort) en vier uitwerkingen van de eerste
werd **de kalenderpagina met tickets per soort** gekozen.

- **De kop is die van een event in de kalender** (`vtk-event-head`): titel,
  datum, organisator en locatie. De beschrijving staat eronder op papier, met
  de gele streep onder "Over dit event", en naast de tekst een register
  "Praktisch" in de marge zoals op een contentpagina.
- **De poster komt van het gekoppelde kalender-event.** Een ticketevent heeft
  geen eigen foto; zonder koppeling is er geen poster, geen streepjesvlak.
- **De tickets staan in één wit paneel rechts dat meescrollt**, per soort:
  naam en beschrijving, en bij een ledenprijs twee korte regels "Lid" en
  "Niet-lid". Hoeveel er nog zijn, staat er enkel bij twintig of minder: pas dan
  helpt het getal iemand beslissen.
- **Een melding over de verkoop staat één keer bovenaan het paneel**, niet onder
  elke rij.
- **De gegevens komen pas na "Verder naar gegevens"**, bovenaan de linkerkolom,
  met de voorwaarden en de betaalwijzen eronder. In een paneel van 400px passen
  de vragen per aanwezige niet, en een formulier dat meegroeit terwijl je nog
  aan het kiezen bent, duwt de beschrijving weg voor je ze gelezen hebt.
- **Op een gsm staan de tickets eerst**, daarvoor kwam je.

## Tickets op de eventpagina, en meerdere ticketpagina's per event

`/kalender/<slug>` en `/tickets/<slug>` waren voor een event met tickets bijna
dezelfde pagina: dezelfde kop, dezelfde affiche, meestal dezelfde tekst, enkel
het paneel rechts verschilde ("Doe mee" of de tickets). Uit drie richtingen
(de kassa in de zijbalk, "Doe mee" houden met de tickets in een band eronder,
en de ticketpagina als hoofdpagina) werd in september 2026 **de kassa in de
zijbalk** gekozen, met tabs voor meerdere verkopen.

- **Samenvoegen is een keuze per ticketpagina** (`TicketEvent.onEventPage`,
  "Op de eventpagina" in het ticketbeheer), niet verplicht. Een event zonder
  tickets en een ticket zonder event blijven exact zoals ze waren; een
  gekoppelde verkoop zonder het vinkje houdt haar eigen pagina, met een knop op
  de eventpagina. Bestaande koppelingen stonden bij de invoering uit: er
  veranderde niets tot iemand het aanzette. Nieuw aangemaakt vanuit een
  kalenderevent staat het aan.
- **Samengevoegd is het paneel rechts de shop** en staan "Geïnteresseerd" en
  "Zet in mijn agenda" klein eronder, omlijnd en niet navy: de ticketknop is de
  handeling. "Terug naar kalender" valt weg, de kop draagt die link al. Op een
  gsm volgen interesse en agenda meteen op de tickets, voor de affiche.
- **Een event kan meerdere ticketpagina's hebben** (`calendarEventId` is niet
  meer uniek): de volledige 12u naast de losse cantussen, een eerstejaarsuur
  vooraf, de waves van Galabal. Op de eventpagina staan ze als tabs bovenaan het
  paneel, chronologisch en bij hetzelfde uur in volgorde van aanmaken.
  - **Elke tab is een link naar het eigen adres van die verkoop**
    (`/tickets/<slug>`), en dat adres toont de eventpagina met die tab gekozen.
    Zo is "de losse cantussen" te delen zonder de volledige 12u erbij, en blijven
    links op affiches en in mails werken. `/kalender/<slug>` toont de eerste.
  - **Een bestelling blijft per verkoop.** Een andere tab is een ander mandje;
    wat je koos, verdwijnt bij het wisselen.
  - **De titel komt van het event en is voor elke tab dezelfde**, dus een tab
    heeft een eigen naam (`labelNl`/`labelEn`). Die is verplicht zodra er een
    tweede verkoop op de pagina staat. Wie een bestaande losse verkoop achteraf
    koppelt, krijgt haar oude titel als naam, anders was "Cantussen apart"
    nergens meer te lezen.
  - **Een verkoop kan eigen uren hebben** (`ownTimes`): een eerstejaarsuur dat
    een uur vroeger begint, of een wave. Titel, beschrijving en locatie blijven
    van het event; enkel de uren niet, zodat de bevestigingsmail en het ticket
    het juiste uur dragen. Het paneel zegt dan "Deze tickets: 19:00 - 00:00".
    Zonder dat vinkje volgen de uren het event, zoals voordien.
- **De koppeling kan achteraf gezet of gewijzigd worden** in het ticketbeheer;
  voordien lag ze vast bij het aanmaken, en een verkoop die al bestond, kon niet
  meer bij haar event.
- **De kaart op /kalender en op de homepage en de app** linken naar de eerste
  gepubliceerde verkoop (`publishedTicketSlug`). Staat die op de eventpagina,
  dan opent die link net die pagina met de tickets gekozen.
- De ontwerpen staan in een canvas met de drie richtingen; de keuze is A met de
  tabs uit de rij "meerdere ticketpagina's".

### Een verkoop zonder kalenderevent: waarschuwen en een event voorstellen

De vraag was of tickets online kunnen staan zonder op de eventpagina van de
activiteit te verschijnen. Dat kan: de eventpagina toont enkel verkopen met een
`calendarEventId`, de koppeling is optioneel, en publiceren vroeg er niet naar.
Wie een verkoop via /admin/tickets/new aanmaakte en de keuzelijst liet staan,
stond live op /tickets en nergens op `/kalender/<slug>`. Sinds november 2026
staat onder de publiceerbalk een waarschuwing met de events die erbij lijken te
horen (`TicketCalendarLinkHint`, `lib/ticketing/calendarSuggestion.ts`).

- **Een waarschuwing, geen blokkade.** Niet elke verkoop hoort bij een
  activiteit in de kalender. Publiceren blijft dus kunnen.
- **In concept altijd, live enkel met een voorstel.** In concept valt het nog
  recht te zetten voor iemand het merkt. Een live verkoop zonder enig event dat
  erop lijkt, hoort meestal bij geen activiteit, en een blijvende waarschuwing
  is daar enkel ruis. Een privéverkoop krijgt geen waarschuwing: die hoort
  bewust niet op de eventpagina.
- **Voorgesteld wordt op datum en titel, binnen de eigen post.** Een event op
  dezelfde dag komt altijd in aanmerking; een andere dag enkel met een
  gelijkaardige titel en binnen 45 dagen. Hoogstens drie, het beste eerst, met
  erbij waarom ("zelfde dag, gelijkaardige titel"). Enkel van de eigen post,
  omdat koppelen over posten heen niet kan: een voorstel daarbuiten zou op een
  fout uitkomen. Een nacht na middernacht hoort bij de avond ervoor.
- **Koppelen gaat met één knop, na een bevestiging die zegt wat er verandert**:
  titel, beschrijving en locatie komen van het event, de eigen titel blijft de
  naam op de eventpagina, en een eigen beschrijving vervalt. Twee dingen
  veranderen bewust niet: de verkoop houdt haar eigen pagina (de eventpagina
  krijgt een knop, `onEventPage` uit) en, als ze afwijken, haar eigen uren. Wie
  de tickets in het paneel van de eventpagina wil, zet dat daarna zelf aan.

## De bestelpagina: je bestelling in het paneel waar je mandje stond

`/tickets/bestelling/[orderId]` was het enige scherm van de ticketreeks zonder
donkere paginakop: een statusregel op kaal papier, het event in een hokjesraster
van vier velden, en daaronder de tickets. Uit vier richtingen (deze, de eventkop
met het beheer in de marge, de toegangsbewijzen op een donkere band, en alles in
één bon met een lijntabel) werd **het bestelpaneel naast de tickets** gekozen.

- **De pagina die je net verliet, komt terug.** Dezelfde kop als de ticketpagina
  van het event (`vtk-event-head`), dezelfde twee kolommen en hetzelfde witte
  paneel rechts (`.tshop`, `.tshop-panel`). Het paneel dat daar je winkelmandje
  droeg, draagt hier je bestelling. Bouw er geen tweede kaart naast: dat is
  precies hoe de eventkaart ooit twee keer bestond en uit elkaar liep.
- **De kop draagt de status, niet de eventnaam.** Kicker "Tickets · <event>",
  als titel wat er met je bestelling gebeurd is ("Je tickets zijn klaar"), en in
  het blokje rechts (waar op de eventpagina organisator en locatie staan) het
  bedrag met het bestelnummer en de status eronder. De titel is een zin en staat
  daarom een maat kleiner dan een eventtitel.
- **Het paneel zegt wát je betaald hebt.** Poster, event, dan een regel per
  tickettype met het aantal en het bedrag, en het totaal. Dat ontbrak volledig:
  een bestelling van twee bier- en twee watertickets toonde enkel "€ 39,00". De
  regels komen uit de bestelitems en niet uit de uitgegeven tickets, zodat een
  bestelling die nog op betaling wacht ze ook heeft.
- **De stukprijs staat er enkel bij meer dan één.** Bij één ticket zou twee keer
  hetzelfde bedrag onder elkaar staan.
- **De betaalwijzen staan in dat paneel**, zonder eigen kaart eromheen: wie nog
  moet betalen, vindt de knop op de plaats waar bij een betaalde bestelling het
  totaal staat. Een kaart in een kaart is hier dezelfde fout als in het
  gegevensblok van de shop.
- **Links staat altijd iets.** Betaald: de toegangsbewijzen onder "Jouw
  toegangsbewijzen" met de gele streep. Anders een gestippeld vlak dat zegt dat
  de QR-codes hier verschijnen, of dat er geen uitgegeven zijn, met "Opnieuw
  bestellen" erbij. Een lege kolom naast een vol paneel leest als een fout.
- **Op een gsm hangt de volgorde van de bestelling af.** De shop zet haar paneel
  altijd bovenaan; hier staan de tickets eerst zodra ze er zijn (daarvoor open je
  deze pagina), en staat het paneel eerst zolang er nog betaald moet worden,
  want dan is dat de handeling.
- **Het toegangsbewijs is een brede witte kaart** met de QR op een navy strook
  links, de soort als gele pil, de naam als titel en het ticketnummer eronder.
  Het geel is het enige accent op de kaart: het is wat dit ticket onderscheidt
  van het andere ticket in dezelfde bestelling.
- **De wallet-knoppen staan uit** (`SHOW_WALLET_BUTTONS` in `TicketPass.tsx`)
  tot Apple/Google Wallet echt werkt. De routes en de links in de
  bevestigingsmail blijven bestaan; een knop die niets oplevert, kost meer
  vertrouwen dan ze waard is.
- **"Mijn tickets" in je account spreekt dezelfde taal**: per bestelling de
  poster, de titel met wanneer en waar eronder, en rechts het bedrag met de
  statuspil. Haarlijnen in plaats van kaartjes in een kaart, en het navy
  datumblokje is weg: de poster zegt sneller welk event het is.

## Het ticketoverzicht: brede kaarten met de prijzen erbij

`/tickets` toonde elk event als een smalle kaart met een grijze datum en één
"vanaf"-prijs. Uit vier richtingen (een agenda per maand, postertegels zoals
`/kalender`, één uitgelicht event met de rest eronder, brede kaarten met alle
prijzen) werden **de brede kaarten** gekozen.

- **Poster, wat het is, en de tickets rechts.** Links de poster van het
  gekoppelde kalender-event met de gele datum erop (zonder koppeling het
  streepjesvlak), in het midden organisator, titel met gele streep, datum,
  plaats en de eerste alinea van de beschrijving, rechts de tickets met hun
  prijs. Je ziet wat water en bier kosten zonder het event te openen.
- **De prijs is die van de bezoeker.** Een lid ziet de ledenprijs met "Lid ·
  niet-lid €17" eronder; een niet-lid ziet de gewone prijs, en onder de lijst
  één regel om in te loggen of lid te worden. Meer dan vier soorten worden "+2
  andere": de kaart is een overzicht, geen kassa.
- **Filters in de URL**: "Nu te koop" (standaard), "Binnenkort" en "Alles", als
  links met `?filter=`, zodat je "wat binnenkort komt" kan doorsturen en het
  zonder JavaScript werkt.
- **"Binnenkort" betekent dat een event al vóór de verkoopstart op /tickets
  staat**, met de prijzen en "Te koop vanaf ...". Voorheen verscheen een event
  pas zodra de verkoop opende, en dan wist niemand dat het galabal eraan kwam.
  Wie in de voorverkoop zit, ziet het meteen onder "Nu te koop". Dit geldt enkel
  voor de website (`listPublishedTicketEvents(..., { overview: true })`): de
  lijst in de app belooft dat je nu kan kopen en blijft zoals ze was.
- **Uitverkocht blijft in de lijst staan**, met een grijze datum en streep: dat
  het event bestaat, is ook informatie.

## Een autorit doorgeven aan een post

Logistiek heeft niet voor elke rit een chauffeur, en voor de **auto** hoeft dat
ook niet: daar rijdt elk lid met een geldig rijbewijs mee. De post die de rit
vroeg, weet meestal zelf wie er die avond kan; Logistiek weet dat niet en moet
het anders gaan navragen. Een rit kan daarom aan een post of werkgroep
**doorgegeven** worden (`UitleenTransportBooking.assignedGroupId`). De
verantwoordelijke van die post krijgt daar een mail over en duidt op `/ritten`
zelf de chauffeur aan.

**Enkel voor de auto, nooit voor de kar.** Een voertuig met `needsVanDriver`
vraagt een goedgekeurde karchauffeur uit de pool, en of iemand die bestelwagen
aankan, is een oordeel van Logistiek en niet van de post die iets te vervoeren
heeft. De keuzelijst staat er niet bij zo'n voertuig, en de server weigert het
ook: een keuzelijst is geen poort, en een voertuigwissel achteraf mag dit niet
stil openzetten.

**Doorgeven vervangt de chauffeur niet.** Staat er al iemand op de rit, dan
blijft die staan; doorgeven betekent "jullie mogen dit wijzigen", niet "wij
wissen wat er staat".

**De mail gaat naar de verantwoordelijken (`LEAD`), niet naar de hele post.**
Het is een taak die iemand moet verdelen, en veertien mensen mailen om er één te
laten antwoorden is precies hoe een mailbox onleesbaar wordt. Heeft de post dit
werkingsjaar geen verantwoordelijke, dan vertrekt er niets en zégt de melding
dat: de toewijzing lukte, maar ze bereikt zo niemand, en dat wil je weten voor
je verder gaat in plaats van een week later.

**De melding kent drie uitkomsten en niet twee.** "Geen verantwoordelijke" en
"de mail vertrok niet" zijn twee verschillende dingen om te gaan doen: het
eerste verwittig je zelf, het tweede is meestal de mailserver. Ze allebei als
"0 verstuurd" melden zag er correct uit en stuurde het team achter de verkeerde
oorzaak aan; dat kwam pas boven bij een test op een laptop zonder SMTP, waar de
post twee verantwoordelijken had en het scherm zei dat er geen was.

**Doorgeven kan ook meteen bij het intekenen**, in de transportplanning, en niet
enkel achteraf op een bestaande rit. Het team plant een rit vaak in precies
omdat er nog geen chauffeur is; die dan eerst opslaan om ze daarna opnieuw te
moeten openen, is een stap die niets beslist. Dezelfde twee regels gelden
(bestaande post, nooit bij de kar), en wisselen naar de kar wist de keuze in
plaats van ze onzichtbaar mee te sturen.

**Wie de post aanduidt, hoeft geen chauffeur van Logistiek te zijn.** Dat is het
hele punt. De server aanvaardt een lid van diezelfde post van dit werkingsjaar,
of iemand die al in de chauffeurslijst staat; iemand anders niet, want een
chauffeur toewijzen is meteen leestoegang tot die rit.

## "Mijn ritten" toont ook de ritten van je post

`/ritten` was strikt persoonlijk: enkel wat aan jou als chauffeur toegewezen
was. Daar is een tweede lijst bijgekomen met de ritten van je eigen post, om
twee redenen die allebei tot een telefoontje naar Logistiek leidden:

- **Een rit die aan je post doorgegeven is** (zie hierboven) heeft nog geen
  chauffeur, en zonder dit scherm is die ene mail naar de verantwoordelijke het
  enige spoor ervan.
- **Een rit die je post aanvroeg en die al toegewezen is**: dan weet je wie er
  rijdt zonder het te moeten navragen, met zijn nummer erbij.

Enkel wat er nog aankomt. Wie er vorige maand reed, is historiek van Logistiek
en niet iets waar een post nog iets mee doet; dat staat wel in de statistieken.
Je eigen ritten staan er niet nog eens bij: die hebben hun eigen lijst bovenaan,
en dezelfde rit twee keer op één pagina leest als twee ritten.

De link naar dit scherm verschijnt ook voor wie **geen** chauffeur is maar wel
een rit op zijn post heeft staan. Anders raakt die persoon er enkel via de mail,
en mist hij de tweede rit, waar geen mail meer voor vertrekt.

## Het nummer van een chauffeur: drie bronnen, in volgorde van betrouwbaarheid

"Bel de chauffeur" mag niet beginnen met "vraag eerst zijn nummer aan iemand".
`driverPhones` legt daarom drie bronnen samen en neemt de sterkste die iets
heeft (`resolveDriverPhones` in packages/db/src/driverPhones.ts, gedeeld met vtk.be):

1. **Het team.** Wat Logistiek zelf invulde bij Chauffeurs
   (`UitleenDriver.phone`). Dat is nagekeken en wint van alles.
2. **Het profiel.** Het gsm-nummer op het account (`User.phone`), ingevuld door
   het lid zelf tijdens de onboarding of op /account. Het klopt dus per
   definitie voor die persoon, maar niemand van Logistiek heeft het bevestigd.
3. **De historiek.** Het meest recente nummer dat deze persoon zelf bij een rit
   of een materiaalaanvraag opgaf. Het laatste redmiddel: het kan het nummer van
   toen zijn en niet van vandaag.

Die derde bron was er eerst alleen, want een nummer op het account bestond nog
niet. Nu het er wel is, zakt ze naar onderen in plaats van te verdwijnen: een
oud nummer uit een aanvraag is nog altijd beter dan niets, en het is bovendien
het enige dat bestaat voor iemand die zijn profiel nooit invulde.

**Het scherm zegt erbij waar het nummer vandaan komt**, maar enkel wanneer dat
niet het team is: "van zijn profiel", "uit een eerdere aanvraag". Stond er ook
iets bij een vastgelegd nummer, dan las elke rij hetzelfde zodra het beheer zijn
werk gedaan had. Wat gevonden wordt, wordt **niet** weggeschreven: dit draait op
een leespad, en een pagina die stil rijen bijwerkt terwijl je ze bekijkt, is een
pagina waarvan je de gegevens niet meer kan verklaren.

Het nummer van een **bijrijder** telt hier niet mee. Dat is het nummer van die
bijrijder en niet van wie de rij aanmaakte; `addedById` erop loslaten zou de
helft van de chauffeurs het nummer van iemand anders geven, en een verkeerd
nummer is erger dan geen nummer.

## De materiaallijst hangt in de lading van de rit

Wordt een levering aangemaakt vanaf een materiaalaanvraag, dan staat de link
naar die aanvraag voorgevuld in het veld **Lading**, en in het ritformulier
staat er een knop om hem er alsnog in te plakken. Er bestaat al een koppeling in
de database (`reservationId`), maar dat is een relatie en geen zin die iemand
leest. De lading is het veld dat meereist naar "Mijn ritten": wie de rit
openslaat, ziet dan in één regel wat er mee moet en waar de lijst staat, in
plaats van hem terug te zoeken via de naam van de aanvrager.

Adressen in de lading en in de nota's zijn overal aanklikbaar
(`lib/linkify.ts`). Bewust geen markdown en geen html: dit is een invoerveld
waar iemand snel iets in tikt, en de enige structuur die er ooit in zit, is een
adres. Een kale `www.iets.be` blijft tekst, want er is geen manier om te weten
of "3 bakken vs.be" een adres bevat, en een verkeerd geraden link is erger dan
geen link.

## Statistieken over het vervoer: uren zijn het geboekte venster

`/beheer/statistieken` beantwoordt wie er wanneer reed, hoelang en voor welke
post. Drie keuzes die daaronder zitten:

**"Gereden" is goedgekeurd of afgerond, niet enkel afgerond.** Afronden is de
stap waarin de kilometers ingevuld worden, en dat hoeft enkel bij een tarief per
km. In de praktijk blijft de helft van de ritten dus op "goedgekeurd" staan, en
een jaaroverzicht dat die weglaat omdat niemand op een knop duwde, is geen
jaaroverzicht. Afgewezen en geannuleerde ritten tellen apart, als eigen getal.

**"Uren" is het geboekte venster, niet de tijd achter het stuur.** De app weet
niet wanneer de motor startte. Dat venster is wél precies wat het voertuig bezet
hield, en dat is de vraag die dit scherm beantwoordt; overal waar een getal uren
toont, staat dat woord erbij.

**Dit is geen afrekening.** Er staan geen bedragen op. Wie wat betaalt, hangt aan
het type aanvrager (`chargesRequester`) en staat bij de rit zelf; een
jaartotaal per post naast een bedrag zou gelezen worden als een factuur die
niemand zo bedoeld heeft.

**Lange ritten tellen niet mee.** Een rit langer dan een grens (standaard 5 uur,
in te stellen bij Beheer › Instellingen › Algemeen, `statsMaxTripHours`) staat in
geen enkel getal: niet in de ritten, de uren, het gemiddelde, per chauffeur, per
post, per week, in de drukteweergave of in de vorige periode voor de trendpijl.
Zo lang rijdt niemand; een langer venster is een voertuig dat een dag of een
weekend weg was, en precies omdat de uren het geboekte venster zijn, gaf één zo'n
rit een chauffeur meer uren dan een maand gewone ritten.

- **Weglaten, niet afkappen.** Een weekend als vijf uur tellen, zou een rit
  verzinnen die niemand zo reed; het venster zegt niets over de tijd achter het
  stuur, dus er valt niets eerlijks uit te halen.
- **Niet stil.** De kop van het scherm en de tegel Ritten zeggen hoeveel ritten
  er zo wegvallen, en in de lijst onderaan (en de CSV) staan ze nog, met "telt
  niet mee: langer dan 5 u". Wie de lijst optelt, weet zo waarom hij op iets
  anders uitkomt dan de tegel.
- **Precies op de grens telt nog mee** (`countsInStats`): een rit van 14:00 tot
  19:00 is een gewone avondrit.
- **Een instelling, geen filter op het scherm.** Het is een afspraak over wat een
  rit is, en die hoort voor iedereen die het scherm opent dezelfde te zijn; een
  filter in de URL gaf twee teamleden twee jaartotalen. Een instelling van voor
  deze grens krijgt de standaard van vijf uur, niet "geen grens".
- **Enkel de statistieken.** De planning, "Mijn ritten" en de chauffeurslijst
  tonen elke rit; daar gaat het over wat er gebeurt, niet over wat er geteld
  wordt.

**Tellen in uren of in ritten.** Boven de grafieken staat één schakelaar, Uren of
Ritten (standaard Uren). Wie de meeste uren reed, is niet altijd wie het vaakst
reed: één lange rit naar de Ardennen weegt in uren zwaarder dan tien keer de kar
naar Gasthuisberg, en wie de chauffeurs wil bedanken, telt die tien keer.

- **Eén schakelaar voor alle grafieken, geen knop per grafiek.** Anders telt de
  ene balk uren en de andere ritten zonder dat je het merkt. De tegels bovenaan
  tonen allebei al, en de lijst onderaan toont per rit de duur; die volgen de
  schakelaar niet.
- **Een rit telt één keer, op het uur en de weekdag waarop ze vertrekt.** In
  uren telt een rit van drie uur in drie vakjes van de drukteweergave; in ritten
  zou dat er drie ritten van maken. Daarom heet die weergave in ritten "Wanneer
  de ritten vertrekken", en tellen de vakjes op tot het aantal ritten.
- **Ritten zijn hele getallen**: de as van "Wanneer er gereden wordt" loopt dan
  tot een even getal, zodat het middelste streepje geen halve rit is.
- **Niet onthouden.** Het is een vraag die je even stelt, geen voorkeur; wie het
  scherm opent, ziet uren, zoals de tegels en de lijst.

## Archiveren en verwijderen in het ticketbeheer

Alles in het ticketbeheer kon enkel gearchiveerd worden: een tickettype, een
deelnemersvraag en een event zelf. Dat klopt zodra er verkocht is (een verkocht
ticket wijst naar zijn type, een antwoord naar zijn vraag, een bestelling naar
haar event) maar niet daarvoor, en dan blijft een typfout of een event dat niet
doorging voor altijd als "gearchiveerd" in de lijst staan.

**De grens is dus niet de status maar de eerste bestelling.** Een concept, een
gepubliceerd event zonder verkoop en een gearchiveerd tickettype waar nooit iets
van besteld is, mogen alle drie echt weg; wat één spoor van een bezoeker draagt,
niet meer.

- **Tickettype**: weg zolang `_count.orderItems` nul is. De vragen die enkel aan
  dat type hingen, gaan mee (ze gelden zonder hun type nergens meer voor); staat
  er toch een antwoord op zo'n vraag, dan stopt het daar.
- **Deelnemersvraag**: weg zolang niemand ze beantwoordde.
- **Event**: weg zolang er **geen enkele** `TicketOrder` op staat, ook geen
  vervallen of geannuleerde. Zo'n rij is een bezoeker die in de kassa stond, met
  een betaalpoging eraan; die gooien we niet weg om op te ruimen. Dan blijft
  archiveren over, en dat is ook wat het scherm zegt.
- **Archiveren verdwijnt niet.** Het is iets anders dan verwijderen: een
  tickettype uit de verkoop halen en laten staan. Beide knoppen staan naast
  elkaar zolang ze allebei kunnen.
- De regel in het adminlogboek overleeft het verwijderen: wie het deed en van
  welk event, blijft leesbaar in /admin/it/logboek.

## Het gsm-nummer van een lid

Een lid heeft één optioneel gsm-nummer in zijn profiel (`User.phone`), in te
vullen tijdens de onboarding en op /account, en door een beheerder in het
gebruikersbeheer.

- **Waarvoor het bestaat**: de dagelijkse werking. Wie zich voor een shift
  inschreef en niet komt opdagen, bel je; een mail helpt dan niet. Daarom staat
  het in de ingeschrevenenlijst van een shift in het beheer, en nergens
  publiek.
- **Vrije tekst, geen validatie** buiten een lengtegrens. Buitenlandse nummers,
  een spatie hier, een streepje daar: een strenge regex weigert vroeg of laat
  een nummer dat gewoon werkt, en een nummer dat niet opgeslagen kan worden is
  erger dan een nummer met een streepje te veel.
- **Optioneel blijft optioneel.** Een lid dat niets invult, houdt een leeg veld
  en de lijst toont een streepje. Het is geen voorwaarde om te shiften.
- Het nummer hoort bij de persoonsgegevens: het gaat mee in de gegevensexport en
  wordt gewist wanneer een account geanonimiseerd wordt.

## De Career-vraag op de studiebevestiging

Career is voor de kring de lijst die geld opbrengt: bedrijven betalen voor dat
bereik, dus hoe meer studenten erin zitten, hoe meer VTK kan doen. De jaarlijkse
studiebevestiging is het enige scherm waar élke student langskomt, en dus de
enige plek waar die vraag iedereen bereikt.

**De bevestiging loopt in twee stappen.** Eerst wie je bent en waar je woont
("Ik ben", de studiejaren, de richtingen, de adressen), dan een tweede stap met
het lidmaatschap en Career, en pas daar de knop "Bevestigen". De vragen die het
meest opbrengen stonden onderaan een kolom van vier statussen, vijf
studiejaren, zestien richtingen en twee adressen, bij een lid dat al tien keer
geklikt had en enkel nog "bevestigen" zocht.

Het blijft **één formulier met twee panelen**, geen twee POSTs: de verborgen
stap blijft in de DOM, dus alles vertrekt in één keer. Zo kan niemand halverwege
blijven hangen met een bevestigde studie maar een onbeantwoorde
lidmaatschapsvraag, hoeft de action geen tussenstand te kennen, en verliest
"Terug" niets. Valt de tweede stap leeg (al lid én Career al aangeduid), dan
blijft het één pagina: een extra klik voor een leeg scherm is geen stap. Zonder
JavaScript staan beide panelen open met één knop; een gate die op "Ga verder"
blijft steken, laat niemand meer binnen. Zie `ConfirmStudySteps`.

**Eén categorie apart, de rest niet.** Op die tweede stap staat één vinkje
voor `MailCategory.CAREER`. De volledige lijst met acht categorieën blijft waar
ze stond (de onboarding en `/account`): acht vinkjes op de gate zouden van een
bevestiging een formulier maken, en dan haakt precies de student af die we nog
niet in de lijst hebben.

Het is dezelfde categorie en geen tweede soort toestemming: wie het hier
aanduidt, ziet het op `/account` gewoon aangevinkt staan en zet het daar ook
weer uit.

**We vragen het maar één keer.** Wie Career ooit aanduidde, in welk jaar dan ook,
krijgt het blok niet meer te zien. `mailCategories` is een voorkeur en geen
jaarlijkse keuze, dus het staat er al; een leeg vinkje tonen aan iemand die al ja
zei leest als "je stond er niet in", en een leeg gelaten vakje zou dan lijken uit
te schrijven. Vier groepen krijgen het evenmin, telkens omdat hun aanduiding
niets zou opleveren: wie zich via de uitschrijflink in een mail uitschreef
(`mailUnsubscribedAt` blokkeert élke lijstmail), wie **geen richting van ons**
aanduidde (de Career-lijst is opgesplitst per richting, dus zonder richting past
het lid in geen enkel deel), wie buiten de faculteit studeert (`notAtFaculty`
valt sowieso uit de Career-lijst, want de bedrijven vragen studenten van deze
faculteit), en wie **enkel eerste bachelor** is. Zie `lib/careerOptIn.ts`.

**Eerste bachelors krijgen de vraag niet.** De career-activiteiten zijn niet op
hen gericht en de lijst heeft er ook geen deel voor: in `CAREER_YEAR_GROUPS`
telt het eerste jaar enkel mee via "alle bachelors". Ze staan bovendien allemaal
in de Algemene Bachelor, dus er valt niet eens een richting te noemen in de
titel. Vanaf de tweede bachelor krijgt iedereen ze wel. Wie het als eerstejaars
tóch wil, vindt het vinkje gewoon op `/account`.

**De regel kijkt naar dit jaar, dus naar stap 1.** Het profiel dat de server bij
het openen van de gate kent, is dat van vorig jaar: de bevestiging is net het
moment waarop het lid zijn nieuwe jaar aanduidt. Het scherm besliste eerst op dat
oude profiel, en dan kreeg precies de groep die er voor het eerst bij hoort de
vraag niet: wie vorig jaar eerste bachelor was, is nu tweede. De titel noemde om
dezelfde reden het jaar van vorig jaar ("Bedrijven zoeken 1ste masters" aan een
tweede master). Sinds 22 september 2026 volgt het blok live wat het lid in stap 1
aanvinkt (`CareerOptIn` leest het formulier bij elke wijziging): het verschijnt,
verdwijnt en past zijn titel aan. Wat niet van stap 1 afhangt (Career al aan,
uitgeschreven via een mail) ligt vast bij het laden. Valt de vraag door stap 1
weg en is er ook geen lidmaatschapsvraag, dan wordt het weer één stap. Een
verborgen blok staat ook `disabled`, zodat een vinkje dat het lid zette voor het
terugging en "niet aan de faculteit" aanduidde, niet ongezien meegaat. De server
beslist bij het opslaan opnieuw, op dezelfde regel en op de studie die net
bevestigd is.

**De titel noemt zijn richting.** "Bedrijven zoeken 2de masters Energie" is
moeilijker over te slaan dan "blijf op de hoogte", en het is waar: de lijst
splitst echt per studiejaar en per richting (`lib/careerLists.ts`).

Bij meer dan één richting noemen we er gewoon één, in plaats van terug te vallen
op "studenten van jouw richtingen": dat is precies de vage zin die dit blok moest
vervangen, en wie twee richtingen aanduidde herkent zich in allebei.
**Algemene Bachelor valt daarbij af** zolang er een echte richting naast staat;
daar zoekt geen enkel bedrijf op. Blijft er geen richting over, dan draagt het
studiejaar de titel ("Bedrijven zoeken 2de bachelors"), en pas zonder allebei
komt de algemene zin terug.

**De foto van de Career Fair draagt het blok.** Een zaal vol bedrijven zegt
sneller waar die mails over gaan dan een zin. De tekst stond eerst linksonder op
een **gelijkmatige wash** van 45% navy over de hele foto. Dat werkte niet: de
titel lag midden in de drukte, moest op negentien tekens breken, en bij een lange
richting zakte ze over drie regels naar beneden. Bovendien werd de hele foto er
grijs van om tekst leesbaar te houden die het tóch maar half was. Vier richtingen
zijn naast elkaar gelegd (tekstpaneel naast de foto, titel onder de foto, een
donkere balk tegen de onderrand, en dit); wat het haalde staat in
`vtk-career-optin.css`:
- een **verloop van links naar rechts**: 92% donker waar de tekst staat, opgelost
  tot 12% aan de rechterrand. De standen en de drukte blijven zo in kleur, en de
  tekst ligt op een vlak dat overal donker genoeg is. Niet op minder dan 92%
  beginnen: een zaalfoto heeft felle plekken, en witte tekst op een
  halfdoorzichtige wash over een lichte stand is onleesbaar.
- de titel staat achter een **gele verticale regel** en vult hoogstens 56% van de
  breedte. De regel geeft het blok een kant om tegen uit te lijnen op een foto
  die geen rand of rustige hoek heeft, en herhaalt het accent van de kicker.
- **3.4:1** op een gewoon scherm, en 2.2:1 onder 700px: op een telefoon is 3.4:1
  een streep van honderd pixels waarin de titel niet past. Daar neemt de
  tekstkolom de volle breedte, dus draagt het verloop ook over de volle breedte.
- de uitsnede zit **horizontaal op 72%**: de linkerhelft gaat toch onder het
  verloop, dus het onderwerp hoort aan de kant die zichtbaar blijft.
- het vinkje is **dezelfde chip** als "Student" of "Energie" hierboven op het
  scherm. Een eigen vinkje-vorm voor deze ene vraag las minder als een keuze; wie
  hier komt, heeft er dan al twintig van die chips aangeklikt.

**Het mag opvallen, binnen de AVG.** Wat er niet mag, is precies wat het meeste
zou opleveren: het vakje staat **niet** voorgevinkt (een voorgevinkt vakje is geen
toestemming), bevestigen kan zonder het aan te duiden, de tekst zegt wat je
krijgt (studentenjobs, stages en vacatures op maat van je richting) in plaats van
enkel "blijf op de hoogte", en ze zegt erbij dat uitschrijven altijd kan.

**Aanduiden voegt toe, leeg laten doet niets.** De action schrijft nooit uit: de
andere categorieën van het lid staan niet op dit scherm, dus een `set` met enkel
Career zou ze wissen. Een leeg gelaten vakje betekent "nu niet"; uitschrijven doe
je op `/account`, waar alle categorieën staan en je ziet wat je uitzet.

**We houden bij welk scherm de opt-in vastlegde**, want de vraag staat op drie
plaatsen en zonder dat is niet te zien welke ervan werkt.
`User.careerOptInSource` (`ONBOARDING`, `ACCOUNT`, `STUDY_CONFIRMATION`) plus
`careerOptInAt` hangen aan de **lopende** opt-in: zet het lid Career weer uit,
dan gaan ze mee op null. Anders telt /admin/mailinglijsten herkomsten van mensen
die niet meer op de lijst staan. Wie al aangeduid stond voor we dit bijhielden
(17 september 2026), heeft geen herkomst. Die stonden eerst apart als "Eerder",
maar dat waren in de praktijk allemaal onboardings: de admin telt ze daarom bij
de onboarding, met `onboardedAt` als datum in de grafiek. In de database blijft
de kolom leeg, want gemeten is het niet. Bewust geen logtabel met alle aan- en
uitzettingen: de vraag is "waar komt deze inschrijving vandaan", niet "hoe vaak
twijfelde dit lid".

**Wie de vraag gezien heeft, wordt apart geregistreerd** (`StudyConfirmation`,
sinds 22 september 2026). De herkomst hierboven telt enkel de ja's, en een
conversie heeft een noemer nodig: hoeveel studenten de vraag kregen. Die is
achteraf niet af te leiden, want de bevestiging overschrijft net het profiel
waarvan de vraag afhing. Per lid en per academiejaar komt er één rij met het
moment, het scherm (`CONFIRMATION`, `ONBOARDING`, of `ACCOUNT` voor een opslag op
/account die tussen 14 en 21 september een nieuw jaar bevestigde), of Career al
aan stond, of de vraag op het scherm stond en of het lid ja zei, plus een
momentopname van studiejaar en richting voor de uitsplitsing.
- "De vraag stond op het scherm" is een verborgen veld dat enkel meegaat wanneer
  het blok zichtbaar was, **én** de regel die op de nieuwe studie ja zegt. Het
  veld alleen is te vervalsen; de regel alleen telt wie zonder JavaScript een
  blok zag dat stap 1 niet volgde.
- Een rij is één bevestiging, geen opslag: een tweede POST of een latere opslag
  op /account laat de eerste staan.
- Een fout bij het wegschrijven houdt de bevestiging niet tegen. Een lid dat voor
  de gate blijft staan omdat een teltabel haperde, is erger dan een rij die
  ontbreekt.
- Wie bevestigde voor de registratie bestond (21 en 22 september 2026), heeft
  geen rij. De admin toont die groep als "niet geregistreerd" en de 46 Career-ja's
  van toen als "aangeduid voor de registratie", in plaats van een reconstructie
  als meting op te slaan.
- Bij een verwijdering van het account gaan de rijen mee weg (ze dragen studiejaar
  en richting); de tellingen van die ronde zakken dan met één.

**Het verloop van een lijst wordt dagelijks geteld**
(`MailingListDailyCount`), want een lijst is een momentopname: wie Career uitzet
of zijn studie niet bevestigt, verdwijnt eruit zonder spoor. De
background-worker schrijft elke vijf minuten de stand van vandaag weg, voor élke
lijst en niet enkel Career: een verloop dat je pas begint te meten wanneer iemand
erom vraagt, heeft geen verleden. Voor de eerste telling is "Career aan"
gestippeld opgeteld uit de opt-in-datums (wie Career intussen uitzette, ontbreekt
daarin); "op de lijst" heeft geen verleden, want de datum van een bevestiging
werd voordien nergens bewaard. Een dag waarop de worker stil lag, blijft een gat.

**Elke uitsplitsing in de admin sluit.** Het scherm toonde "Career: 498 leden"
bovenaan en "870 met Career aan" eronder, zonder dat ergens stond waarom die
verschilden (de bevestigingsronde was de dag ervoor opengegaan, en wie nog niet
bevestigde, valt tot dan uit de lijst). Nu loopt elk blok van een totaal naar
een deel, met de stappen ertussen als min-regels: van alle opt-ins naar de lijst,
van alle studentaccounts naar onze studenten, van alle bevestigingen via de gate
naar wie de vraag kreeg. De rij Career bovenaan zegt er zelf bij hoeveel opt-ins
nog op hun bevestiging wachten.

**"Onze studenten" is de noemer van het percentage**, en die is nauwer dan
"iedereen met een account": actief, status Student, een richting van de faculteit
aangeduid en niet `notAtFaculty`. Dat is precies het publiek dat Career aan
bedrijven belooft. Het scherm is nog een tikje nauwer (eerste bachelors krijgen
de vraag niet), maar de noemer blijft de volledige groep: zij kunnen het vinkje
op `/account` wel aanzetten en horen dus in het percentage (`lib/careerStats.ts`).
De database kent enkel wie al eens inlogde, dus dit is het bereik binnen de site
en niet binnen de faculteit. Daarom staat ernaast hoeveel accounts volgens de
KU Leuven-login (`firwStudent`) van de faculteit zijn, los van wat ze zelf
aanduidden, en waar de rest van de studentaccounts naartoe gaat (onboarding niet
afgewerkt, niet aan de faculteit, geen richting): `isStudent` staat standaard aan,
dus ook wie na de eerste login nooit verder kwam, telt als student.

## De uitleendienst gebruikt de volle vensterbreedte

Elke pagina van vtk.be staat in een kolom van 1240px. Dat is geen willekeurig
getal: het is de breedte waarop een regel tekst nog te volgen is. Loopt een
alinea over een breed scherm door, dan raak je aan het einde van een regel kwijt
waar de volgende begint.

**De uitleendienst is geen leestekst maar een werkblad, en heeft daarom geen
`--max`.** Logistiek vroeg het zelf: "die zijkanten mogen opgevuld worden, zodat
ik niet hoef in te zoomen." Wat daar op het scherm staat, is een week met zeven
dagkolommen naast een urenkolom, en een ritlijst met zeven kolommen. Die worden
in een kolom van 1240px niet rustiger maar smaller: een rit van vier uur wordt
een blokje waarin "Cantusmateriaal ophalen bij de brouwerij" drie woorden is, en
dan zit je te zoomen op een scherm waar plaats zat op staat. Het beheer stond om
dezelfde reden al op 1440px met een knop om de zijbalk in te klappen; die knop
was het symptoom.

De zijmarge blijft wel bestaan (`clamp(20px, 3vw, 36px)`, de klasse
`.logistics-gutter`), dus niets plakt tegen de vensterrand. Die marge is sindsdien
ook het enige wat de koptekst, de pagina, het beheerblad en de voettekst nog onder
elkaar uitlijnt; daarvoor deed de gedeelde kolombreedte dat vanzelf.

**Ook de formulieren lopen tot de rand.** Eerst hielden de instellingen, de
teksten, de chauffeurs, de sjablonen, het aanvraagformulier voor een rit en de
detailkaart van een rit of een aanvraag een leesbreedte van 1100px
(`.logistics-form-width`), omdat een invoerveld van negenhonderd pixels voor één
zin leegte is. In november 2026 vroeg Logistiek die grens weg: naast de
weekplanning en de ritlijsten, die tot de marge liepen, stopten die tabs
halverwege het scherm, en dat las als een fout en niet als een keuze.

Wat er tegen de leegte beschermt, zit sindsdien in het formulier zelf en niet in
de breedte van de pagina:

- Een alinea uitleg houdt haar eigen `max-w-2xl`; die wordt niet breder.
- Twee korte velden staan naast elkaar (telefoon en e-mail in kopie bij een
  rit), in plaats van elk als balk over de volle breedte.
- Een `dl` op een detailkaart krijgt vanaf `sm` een vaste labelkolom
  (`sm:grid-cols-[10rem_minmax(0,1fr)]`), met de waarde links. Met
  `justify-between` stonden "Voertuig" en "Bakfiets" 1400px uit elkaar. In een
  smalle zijkolom (340px) mag `justify-between` blijven.

Dit is de enige plek waar de uitleendienst van de huisstijl afwijkt. Alles
anders (het palet, de donkere paginakop, de kaarten, de typografie) blijft
hetzelfde als op vtk.be; zie de uitzondering in `CLAUDE.md` onder "Layout".

## De uitleendienst deelt het vangnet en de foutpagina met vtk.be

Tot november 2026 had de uitleendienst geen `error.tsx` en geen vangnet rond
haar server actions. 35 van de 36 clientcomponenten die een action aanriepen,
vingen geen fout op, en `requireSession` gooit wanneer de sessie verlopen is. Na
een deploy, zonder verbinding of na een verlopen login verving Next het scherm
door zijn eigen kale foutmelding (wit, Engels, geen weg terug), met alles wat er
ingevuld stond.

- **Dezelfde componenten als vtk.be, uit `@vtk/ui`.** `SaveForm`, de toasts,
  `unsentGuard` en de hover-prefetch `Link` stonden in apps/web, met een
  vereenvoudigde kopie in de uitleendienst die al zei dat ze kandidaat was om te
  verhuizen. Ze staan nu in het pakket (`@vtk/ui/save-form`, `/toast`,
  `/unsent-guard`, `/link`, telkens een eigen ingang en niet in de barrel, zodat
  wie enkel `Button` importeert er niets van meekrijgt). De bestanden in
  apps/web zijn doorgeefluiken gebleven, zodat elke import en elke verwijzing in
  `CLAUDE.md` blijft kloppen.
- **Eén meldingsstapel, in de root layout.** De ledenkant had geen
  `ToastProvider`; een paar pagina's zetten er een rond één blok. Zonder
  provider had de melding van het vangnet geen plek. De toastkleuren lopen via
  eigen `--toast-*`-variabelen met vtk.be als standaard; de uitleendienst zet ze
  op haar tokens, zodat ze in de donkere modus meeflippen.
- **Een verlopen sessie is geen foutpagina.** `requireSession` en
  `requireManage` gooien een fout met `digest: "UNAUTHENTICATED"` of
  `"FORBIDDEN"` (`@vtk/ui/action-errors`). Next laat in productie de tekst van
  een fout uit een action weg, maar geeft een digest die er al op staat
  ongewijzigd door, zoals bij `redirect()`. Het vangnet herkent die twee en toont
  een rode toast ("je bent niet meer ingelogd; wat je invulde staat er nog"),
  zonder dat één van de honderd actions moest veranderen. Een code teruggeven
  zou elke action raken, en wie er ooit één vergat, kreeg weer het foutscherm.
- **Een echte fout krijgt een foutpagina binnen de site.** `app/error.tsx` met
  de donkere paginakop zoals de 404, en `app/beheer/error.tsx` als paneel in de
  inhoudskolom: de zijbalk blijft staan, zodat je meteen naar een ander tabblad
  kan. De foutcode (de digest) staat erbij, om in de serverlog terug te vinden.
- **Achtergrondverzoeken melden niets.** De zachte beschikbaarheidscheck in de
  catalogus en het "gezien"-merkteken vangen hun fout stil op: een rode melding
  over iets waar niemand op klikte, verwart meer dan ze helpt.

## De startpagina van de uitleendienst is persoonlijk

De startpagina opende met "Alles wat je nodig hebt", drie kaarten die de
navigatie herhaalden, een rij "Zo werkt het" in drie icoontjes en een band "Goed
geregeld" waarvan de titel halverwege een zin afbrak ("Van eerste aanvraag
tot"). Niets daarvan vertelde een lid dat terugkomt iets wat het niet al wist.

- **Eerst wat loopt.** Je openstaande aanvragen en ritten (ook die van je post),
  op hun eerste dag en met hun status, en een link naar al je aanvragen. Dan de
  ritten die jij of je post rijdt, voor wie chauffeur is of er een heeft staan.
- **Dan drie compacte knoppen** om iets nieuws aan te vragen: materiaal,
  transport, en flesserke voor wie bij een post of werkgroep hoort. De uitleg
  onder de eerste twee blijft bewerkbaar op /beheer/teksten.
- **Geen stappen en geen afsluitende band**, en hun teksten zijn uit
  /beheer/teksten weg. Hoe aanvragen werkt, staat bij het formulier zelf.

## In een aanvraagformulier staat enkel "optioneel" aangeduid

Het transportformulier duidde velden op drie manieren aan: een rood sterretje
bij sommige verplichte velden, "(optioneel)" in het label van andere, "Optioneel."
in de uitleg onder een derde, en niets bij het telefoonnummer. In het
materiaalformulier had "Afhalen op" een sterretje en "Terugbrengen op", even
verplicht, niet.

- **Enkel wat optioneel is, staat aangeduid, en altijd in het label**: "Laadadres
  (optioneel)". Verplicht is de standaard; wie iets vergeet, krijgt bij het
  indienen een melding en de focus op dat veld.
- **"Extra adres dat op de hoogte blijft" heet "E-mail in kopie"**: het is een
  e-mailveld, en zo zegt de naam wat het doet.

## Ritaanvragen: rijen, en één paneel tegelijk

`/beheer/vervoer` renderde voor elke rit het volledige beslis- of beheerpaneel,
twee keer (kaarten voor de telefoon en een tabel voor een breed scherm), met de
keuzelijsten van chauffeurs, posten en evenementen erin. Gemeten in november 2026:
344 kB HTML voor elf ritten, 866 `<option>`-elementen, en op een telefoon een
pagina van 11.366 pixels hoog. En de query stopte bij 200 ritten, aflopend op
datum: zodra er meer waren, vielen net de oudste weg, ook een rit die nog betaald
moest worden.

- **De lijst toont rijen, het paneel staat voor één rit open.** Een klik zet
  `?rit=<id>` in de URL; enkel die rit haalt zijn chauffeurs, voertuigen, posten,
  evenementen en historiek op (`trip-panel.tsx`). Zonder open paneel staat er
  geen enkele keuzelijst op de pagina. Via de URL en niet via clientstate: een
  rit blijft deelbaar en de terugknop sluit hem, en vanuit de kalender kom je
  met dezelfde link binnen.
- **Eén opbouw voor elk scherm.** Op een breed scherm de kolommen met koppen
  erboven, op een telefoon twee regels (wanneer en voertuig met de status; wie en
  waarvoor), met de labels op een eigen regel. Het paneel staat op een breed
  scherm onder zijn rij en schuift op een telefoon als blad onderaan over de
  lijst.
- **Open werk zonder bovengrens, de rest in een archief per werkingsjaar.** Open
  is te beslissen, goedgekeurd, of gereden door een externe die nog niet
  betaalde (`OPEN_TRANSPORT_WHERE`). Het archief toont één werkingsjaar, nieuwste
  eerst, met pagina's van vijftig en "x tot y van z". De sorteerpillen gelden
  voor het open werk.
- **Afwijzen is omlijnd rood, verwijderen staat onderaan.** Afwijzen is routine;
  verwijderen is de ene onomkeerbare actie. Een vol rode afwijsknop vlak boven een
  rode verwijderknop riep allebei even hard (knopvariant `dangerOutline` in
  `@vtk/ui`).

## Het beheer op een telefoon begint bij het werk

Op een telefoon begon de inhoud van elk beheerscherm 404 pixels onder de
bovenkant, en in de weekplanning pas rond 700: de kop, een blok "VTK Logistiek /
Beheer uitleendienst", de tabknop en vier rijen werkbalk.

- **Geen titelblok.** De zijbalk zegt al dat je in het beheer bent; de titel
  staat er nog voor een screenreader.
- **De kalender heeft op een telefoon één rij werkbalk**: vooruit, achteruit,
  vandaag, een nieuwe rit en de dagweergave. Weergave, filters, wat er in een
  blok staat en de zoom staan achter "Meer" (`toolbarMenu` van
  `TransportCalendar`).
- **De planning opent op een telefoon op één dag**, zolang er geen weergave in de
  URL staat. Zeven kolommen van vijftig pixels lezen daar niet.
- **De week opent op de werkdag**: op de eerste rit overdag, anders om 07:00. Een
  nachtrit (de terugrit van een fuif om 01:00) trok de hele week naar
  middernacht.

## Plafonds per lid in de uitleendienst

Wat één account kan aanvragen, publiceren en aan teammails kan uitlokken, heeft
een bovengrens (S4, S5 uit de audit van november 2026). Zonder die grenzen kon
één account de tabellen vullen, en met dringende aanvragen ook de mailbox van
het team.

- **Twintig openstaande aanvragen per lid**, materiaal, flesserke en ritten
  samen (`MAX_OPEN_REQUESTS` in `lib/request-limits.ts`). Een materiaalaanvraag
  telt zolang ze op een beslissing wacht of het materiaal buiten is; een rit
  zolang ze niet voorbij is; heen en terug zijn één aanvraag. Twintig is ruim
  meer dan een post voor een druk weekend nodig heeft. Wie er toch tegenaan
  loopt, krijgt een melding met het adres van Logistiek, geen foutpagina.
- **Tien actieve sjablonen per persoon**, en **een externe publiceert er
  geen**: een sjabloon is voor iedereen te kiezen, en een externe krijgt de
  sjablonen ook niet te zien.
- **Hoogstens drie teammails per uur over de aanvragen van één lid.** Een
  aanvraag die binnen het etmaal begint, omzeilt de uurlijkse bundel; na drie
  mails in een uur wacht de volgende toch op de bundel, die hoogstens een uur
  later vertrekt. Drie omdat een post die vanavond materiaal, flesserke en een
  rit nodig heeft, dat alle drie meteen gemeld wil zien. Een bundel telt als één
  mail (`recentTeamMailsFor` telt verschillende tijdstempels).

## De focusring van de uitleendienst

Eén focusring voor alles wat je met het toetsenbord bereikt (V4 uit de audit
van november 2026), in `app/design/controls.css`. De audit stelde geel voor;
het werd **navy (`--emphasis`) op papier en kaarten, en geel op de donkere kop,
paginakop en voet**. Geel op het lichte papier haalt het contrast van 3:1 niet
dat een focusring nodig heeft, en vtk.be doet het ook zo (inkt op licht, geel op
donker). In het donker is `--emphasis` licht, dus de ring blijft zichtbaar.

De regel staat in `@layer base` en in `:where()`: een onderdeel met een eigen
ring (een tekstveld met zijn gele gloed) of een Tailwind-klasse wint. Buiten een
laag zou de regel van elke utility winnen, hoe specifiek die ook is.

## Lange beheerschermen op een telefoon

Instellingen, chauffeurs en statistieken waren op een telefoon vijf tot acht
schermen lang (M4 uit de audit van november 2026).

- **Instellingen en chauffeurs klappen dicht** (`components/disclosure.tsx`, een
  native `<details>` zoals `AdminDisclosure` op vtk.be). De kop zegt wat er nu
  ingesteld staat: het tarief van een voertuig, of de externen kunnen aanvragen,
  welke soort geen meldingsadres heeft; bij een chauffeur zijn kleur, of hij met
  de kar rijdt, zijn nummer en zijn ritten.
- **De statistieken tonen op een telefoon een samenvatting** in plaats van de
  volle tabellen: de vijf drukste uren in plaats van het rooster van 168
  vakjes, en de eerste tien ritten als lijst met "Toon alle" in plaats van de
  tabel van acht kolommen. Op een breder scherm blijft alles zoals het was.

## De donkere modus van de uitleendienst

De uitleendienst wordt gebruikt waar het donker is: in de kelder bij het
klaarzetten, in een camionette onderweg, op een telefoon tijdens een opbouw.
Een site die daar vol wit scherm opengaat, is er eentje die je wegdraait. Sinds
de donkere modus bestaat, kiest de uitleendienst hem niet zelf: hij volgt je
toestel, en de knop in de kop overrulet dat.

**Er is één palet en het staat in `apps/logistiek/app/design/theme.css`.** Twee
blokken met dezelfde tokennamen, `:root` voor licht en
`:root[data-theme='dark']` voor donker; elke kleur van de site komt daaruit.
Dat is de hele afspraak: staat er een hex in een component, dan flipt die niet
mee en heeft iemand in de andere modus een vlak dat hij niet ziet. De
Tailwind-utilities (`bg-vtk-surface`, `text-vtk-muted`, `border-vtk-navy/15`)
wijzen via `@theme inline` naar diezelfde tokens, dus ze flippen mee zonder dat
er één className verandert.

**De variant heet "Nachtdienst" en is de hardste van drie.** Er lagen er drie
voor: het navy van de huisstijl doorgetrokken tot in de werkvlakken, een koel
grafiet met navy enkel als chrome, en dit: bijna zwart met zichtbare randen.
Het werd de derde omdat dit scherm zelden in een kantoor staat. Vandaar ook de
randen op 16% in plaats van 10%: een zachte grijze lijn is op een telefoon in de
zon of in een donkere kelder gewoon geen lijn.

**De chrome blijft de donkerste laag, niet de lichtste.** In de lichte modus
herken je de paginakop, de header en de voetnoot omdát ze donker zijn. Zet je de
pagina zelf donker, dan is dat contrast weg. Ze gaan daarom nog een stap dieper
dan de pagina (`--chrome` is `#000308` op een grond van `#05070d`) en de gele
regel onder de kop doet het echte scheidingswerk. Omgekeerd meekleuren zou van
de kop een lichte balk maken, en dan is het de hele site die van vorm verandert
in plaats van van kleur.

**De nadrukkleur is in het donker licht.** Het token `--emphasis` (in Tailwind
nog altijd `vtk-navy`, want honderden utilities heten zo) draagt drie dingen
tegelijk: de volle knop of actieve pil, nadrukkelijke tekst, en met een alfa élke
haarlijn en elk licht vlak. Precies daarom moet het omkeren: `border-vtk-navy/15`
hoort in beide modi een lijn te zijn die je net ziet, en een volle knop hoort op
te vallen tegen zijn grond. Een navy knop op bijna zwart valt weg. Wat niet
meekeert, staat apart: `--scrim` (de waas over een foto of onder een modal) en
`--on-chrome` blijven donker respectievelijk licht, want daar ligt altijd
hetzelfde soort vlak onder.

**De chauffeurskleuren hebben een tweede reeks.** De vierentwintig tinten waren
bewust licht met donkere tekst; in het donker zijn dat vierentwintig felle
vlakken op bijna zwart. Er is dus een donkere reeks met dezelfde tinten in
dezelfde huisvolgorde, en `--driver-ink` keert mee. Een eigen kleur met schuiven
doet hetzelfde met drie tokens (`--driver-l0`, `--driver-l1`, `--driver-c-max`)
in plaats van veertig. De arcering per voertuig en
het streeppatroon voor "nog te beslissen" gaan van donkere naar lichte alfa,
anders verdwijnen ze in hun eigen blok. De helderheid wisselt licht per buur
(0,23 en 0,29), want vierentwintig kleuren enkel op tint uit elkaar houden lukt
niet: twee blauwen naast elkaar zijn anders één blok.

**Op papier is alles licht.** `@media print` in hetzelfde bestand zet een eigen,
kleurloos palet: een klaarzetlijst of een aanvraagblad hoort niet als een blad
vol inkt uit de printer te komen omdat iemand zijn scherm donker had staan.

**De knop wisselt tussen twee standen, niet tussen drie.** Geen "systeem /
licht / donker" om door te fietsen: zolang je niets kiest, volgt de site je
toestel (ook wanneer je dat toestel 's avonds omzet), en vanaf je eerste klik
staat je keuze vast tot je opnieuw duwt. Het pictogram toont waar je naartoe
gaat en niet waar je staat: een maan wanneer het licht is.

**De keuze staat op `<html>` voor de eerste verf.** Een inline script bovenaan de
body leest localStorage en valt terug op de systeemvoorkeur; zonder dat flitst
elke pagina eerst wit op, want de server weet niet wat er in je browser staat.
Datzelfde script bewaakt het attribuut met een `MutationObserver`. Dat is geen
overdaad: faalt de hydratie ergens op een pagina, dan tekent React de hele boom
opnieuw vanaf `<html>` en gooit het attribuut weg dat de server nooit
gerenderd heeft, en dan sprong het scherm middenin het kijken terug naar licht.

## Transportronde 6 (november 2026)

De zesde feedbackronde van Logistiek (werkplan: `docs/logistiek-transport-ronde-6.md`).
De keuzes die niet uit de code te lezen zijn:

- **Een bewust dubbele rit is een gewone rit.** De botsingscontrole bij een
  wijziging loopt enkel wanneer het venster verschuift (`windowMoved`). Wie
  eerst dubbel inplant om het geheel te overzien en daarna schuift, moest bij elke
  opslag, ook voor een nota, "Toch verschuiven" bevestigen terwijl er niets
  verschoof, en schreef telkens een overlap-nota in de historiek.
- **Een dubbelboeking toont nog steeds welk voertuig.** De arcering van het
  voertuig blijft op de rode vulling staan, en het voertuig staat altijd in het
  blok, ook als "Weergave" het uit heeft: een botsing gaat over een voertuig, en
  de rode kleur zegt enkel dat er iets mis is.
- **Een rit in het verleden kan enkel het team aanmaken** (`byTeam` in
  `buildTransportBookings`), voor de administratie. Ze komt goedgekeurd binnen, de
  historiek zegt "met terugwerkende kracht", en ze telt mee in de statistieken. Een
  lid blijft geweigerd: die aanvraag zou nooit meer beslist worden.
- **De aanvragende post kiest standaard zelf de chauffeur.** Op elke aanvraag via de
  site staat `assignedGroupId` op de gekozen post of werkgroep, behalve bij de kar
  (die vraagt een goedgekeurde karchauffeur). Bij een werkgroep is `groupId` leeg;
  `assignedGroupId` mag wel de werkgroep zijn, en dan staat de rit ook onder
  "Ritten van mijn post" voor haar leden. Bestaande ritten veranderen niet mee.
  Bij een voertuig zonder chauffeur (de bakfiets) verdwijnt de keuzelijst.
- **Een voertuig kan voorbehouden zijn aan het team** (`requestableByMembers`).
  Een gehuurd busje staat zo in de planning maar niet in het aanvraagformulier. De
  poort zit in `buildTransportBookings` en niet enkel in het formulier.
- **Externen zien het materiaal niet** zolang indienen dicht is (zie "De
  uitleendienst gaat in fases open"). Jaarwerkingen bestonden in productie niet
  als groep en telden daardoor als extern; ze zijn sindsdien een eigen soort groep
  (zie "Jaarwerkingen als derde soort groep"), dus hun leden zijn geen externen.
- **Elk praesidiumlid mag bij elke rit een bijrijder toevoegen, maar enkel de eigen
  toevoegingen weghalen.** De nummers van andermans ritten blijven bij de post van
  de rit. Een werkgroeplid valt hier niet onder: die regelt de bijrijders van de
  eigen ritten via zijn groep.
- **De rail van "van mijn post" is de nadrukkelijke kleur, niet geel.** Geel viel
  weg op een pastelkleur die zelf geel is. Daarnaast zet "Enkel mijn post
  benadrukken" de andere ritten lichter; dat is een voorkeur in de browser.
- **Het palet heeft veertig kleuren, maar de hash blijft op vierentwintig.** De
  zestien middentonen zijn enkel te kiezen. Verhoog je de modulus van de hash,
  dan krijgt elke chauffeur zonder gekozen kleur een andere; een test legt de
  uitkomsten van voor de uitbreiding vast. Een toegevoegde chauffeur start op
  Salie.
- **Nota's en "Extra info van Logistiek" blijven twee dingen, naast elkaar.** De
  extra info gaat mee in de mail naar de aanvrager en is de afwijzingsreden; een
  eigen nota heeft een zichtbaarheid. Samenvoegen geeft één veld met twee
  betekenissen. De nota's staan daarom direct onder de extra info in het paneel.
- **Op de publieke planning leest een post enkel de nota's van de ritten waar hij
  zelf bij hoort.** "Extra info van Logistiek" en de nota's met zichtbaarheid post
  (of post en Logistiek) komen enkel voor de eigen ritten uit de databank. Het
  team leest ze allemaal, de privénota's nooit.
- **Een wijziging van Logistiek is zichtbaar voor de aanvrager én het team.** De
  bron is de auditlog (`teamChangeLines`), geen nieuwe kolom: de aanvrager leest
  "Logistiek paste je aanvraag aan" op zijn lijst, zijn ritpagina en bovenaan de
  goedkeuringsmail, het team ziet een badge "Gewijzigd t.o.v. aanvraag".
- **Een herhaalde rit is een rij gewone ritten met dezelfde `seriesId`.** Geen tabel
  en geen regel die in de planning leeft: elke herhaling kan je openen, schuiven
  of een chauffeur geven. Bestaande ritten hebben `NULL`, "geen reeks"; niemand kan
  achteraf weten welke oude ritten bij elkaar hoorden. De data worden berekend op
  Brusselse klokstrings, zodat een wekelijkse rit om 18:00 over de zomertijdwissel
  18:00 blijft. Een maand zonder de dag (de 31ste) valt over in plaats van te
  verspringen. De voorvertoning toont vooraf welke ritten botsen. Verwijderen kan
  enkel "deze en de volgende", en niet wat al gereden is of een betaling heeft.
  Een herhaling gaat niet samen met heen en terug.
- **De drukteweergave volgt de gekozen chauffeur**, en "Op welk uur" kan ook per
  weekdag en per chauffeur naast elkaar. Een gestapelde balk heeft enkel voor het
  onderste segment een gedeelde basislijn; "Per chauffeur" zet elke chauffeur op
  dezelfde schaal.
- **Een klok kent geen 24:35.** Een kalenderdag kan voorbij middernacht doortellen
  (het intekenscherm loopt van 05:00 tot 05:00), maar de klok niet: enkel 24:00
  zelf blijft staan, als einde van de dag (`clockLabel`). De omzetting
  vergeleek uren (`> 24`) in plaats van minuten, en een band tot 00:35 stond als
  "24:35" op het scherm.
- **"Hele dag" toont de hele dag.** De ondergrens per uur is 18 pixels, de
  evenementenstrook heeft hoogstens twee rijen (de rest achter "+N meer"), en de
  pane heeft op een breed scherm een minimumhoogte van 36rem. De meting gebruikt
  enkel layout-pixels: onder het 90%-zoom van de site mengde ze visuele en
  layout-pixels.

## Interesse per dag van een reeks

Een evenement met losse momenten (`CalendarEventMoment`: een loopweek met elke
dag een loopje, een filmreeks met drie avonden) is één evenement met één pagina
en één affiche. De vraag "kom je?" is er wél per dag: naar het loopje van
woensdag komen zegt niets over dat van vrijdag.

**De ster staat per dag waar de site een dag toont.** Op de eventpagina staat
onder "Wanneer" de lijst van die dagen; daar hangt de ster aan díé dag. Voordien
stond er één ster op de eerste rij die de reeks kreeg en een grijze plaatshouder
op alle volgende, waardoor je je bij Loopje 3 wel kon aanduiden en bij Loopje 4,
5 en 6 niet.

**De ster staat voor de hele reeks waar de site de reeks als geheel toont.** Op
een eventkaart (de homepage, /kalender) en op de knop "Geïnteresseerd" onderaan
de eventpagina is er geen dag om op te mikken; die zetten alle dagen tegelijk
aan of uit. Hetzelfde geldt voor de ster in de app: die kent de momenten nog
niet, en een halve toestand tonen is erger dan geen keuze aanbieden.

**De teller telt mensen, niet markeringen.** Wie vier loopjes aanduidt, is één
persoon die komt. Alle tellers groeperen daarom per lid, en de publieke
aanwezigheidslijst van een alumni-evenement toont elke persoon één keer. In het
beheer staan de aangeduide dagen als kleine chips onder de naam en niet in een
eigen kolom: de inhoudskolom van de admin is 900 px en een vijfde kolom duwt de
tabel achter een scrollbalk.

**De herinnering telt af naar de dag die je aanduidde.** Een markering voor één
moment krijgt haar bericht 24 uur voor dát moment; een markering voor het
evenement zelf 24 uur voor de start. Anders kreeg wie enkel donderdag aanduidde
zijn herinnering op maandag, en daarna nooit meer.

**De markering hangt aan het startinstant en niet aan de moment-id.** Dat is
geen elegantie maar noodzaak: de bewaaractie van een evenement gooit alle
momenten weg en maakt ze opnieuw aan, dus elke id verandert zodra iemand een
komma in de beschrijving aanpast, en dat zou de interesse van iedereen wissen.
Verzet een organisator het uur van een dag, dan laat de markering voor die dag
los; dat is gewenst, want het is een ander moment geworden.

## Het icoon van een voertuig: automatisch, tenzij

In elk blok van de transportplanning staat een icoon naast de naam van het
voertuig. Dat icoon werd afgeleid uit de code van het voertuig: iets met
"fiets" wordt een bakfiets, iets met "auto" of "wagen" een auto, en al de rest
een bestelwagen. Voor de kar, de auto en de bakfiets klopt dat, en niemand
heeft er ooit iets voor moeten instellen.

**De afleiding blijft de standaard, en `UitleenVehicle.icon` overschrijft ze.**
`null` betekent dus "automatisch" en niet "geen icoon"; een voertuig zonder
icoon bestaat niet, want in een blok van een kwartier is het icoon vaak het
enige dat nog leesbaar is. Dat de keuze er nu is, komt omdat de afleiding
raadt: het team voert zelf voertuigen in, en een gehuurd busje dat "Dockx" heet
bevat geen van de woorden waar ze op let.

**Bestaande voertuigen krijgen geen ingevulde waarde, ook niet de waarde die de
afleiding toch al geeft.** Anders is "nog niet gekozen" niet meer van "bewust
gekozen" te onderscheiden, en blijft een voertuig dat hernoemd wordt zijn oude
icoon dragen zonder dat iemand weet waarom.

**Enkel iconen die een voertuig voorstellen staan in de lijst.** De set telt er
dertig, maar een keuzelijst waarin een krat of een fles naast een bestelwagen
staat, vraagt niet welk voertuig dit is maar of je oplet.

**Het icoon staat naast de arcering, niet in de plaats ervan.** De arcering
(zie de kleurenkeuzes van de planning) herken je over een hele week heen, het
icoon lees je van dichtbij in één blok. Ze zeggen hetzelfde en dat is de
bedoeling: op afstand zie je het patroon, van dichtbij het tekeningetje.

## Een gehuurd voertuig blijft bestaan in de weken waarin het reed

VTK huurt soms een busje bij Dockx, voor een gala of een jobfair. Dat is geen
uitzonderingsgeval in de app: je voegt het toe bij Voertuigen & tarieven, zet
het tarief en de vlag "vraagt een chauffeur die de kar mag rijden", plant ermee,
en zet het daarna op non-actief.

**Op non-actief zetten haalt het uit elke keuzelijst, maar niet uit het
verleden.** Wie een rit aanvraagt of inplant, kiest uit de actieve voertuigen;
de planning tekent daarnaast elk voertuig waar in het getoonde venster een rit
op staat. Zonder dat tweede verloor een gereden rit zijn voertuignaam, zijn
icoon en zijn arcering op het moment dat het busje terugging, en een
gedeactiveerde bakfiets kreeg achteraf "geen chauffeur" in het rood terwijl daar
nooit een chauffeur bij hoorde. De prijs klopte wel, want die is een snapshot;
alles eronder niet meer.

**Een week waarin het busje niet reed, noemt het niet.** De legende onder de
kalender zou anders volstaan met voertuigen van vorig jaar.

**Er is geen "beschikbaar van/tot" per voertuig.** Dat is overwogen omdat
deactiveren iets is waar iemand aan moet denken. Het is niet gebouwd: een datum
die vooruit beslist wanneer een gehuurd busje terug moet, is een tweede waarheid
naast de huurovereenkomst, en een verhuur die uitloopt zou het voertuig midden
in een weekend uit het aanvraagformulier halen. Eén klik met een dialoog die
zegt wat er gebeurt, weegt daar niet tegen op.

## Op welk uur er gereden wordt: de kleuren van de kalender

Naast de drukteweergave (bezette uren per weekdag en uur) staat een tweede
tijdsgrafiek: uren per uur van de dag, met een segment per chauffeur. De eerste
zegt wanneer de voertuigen weg zijn, de tweede wie er dan reed. Dat is de vraag
die erna komt zodra er iemand gezocht wordt voor een rit om zes uur 's ochtends.

**Een rit wordt per kwartier uitgesmeerd, niet in het uur waarin ze begint.** Een
rit van 14:15 tot 15:45 staat voor een half uur op 14 en voor drie kwartier op
15. Anders wordt de piek een streep op precies de uren waarop iedereen vertrekt.
Dezelfde wandeling voedt de drukteweergave, zodat de twee grafieken niet uit
elkaar kunnen lopen.

**Enkel ritten met een chauffeur staan in de balken, en wat wegvalt staat
eronder.** Een bakfiets die iemand zelf rijdt, heeft geen chauffeur, en zo'n rit
als een grijs blok "niemand" meetekenen zou in dit beeld vaak het grootste blok
zijn terwijl de as over chauffeurs gaat. Eén regel onder de grafiek zegt hoeveel
uren er buiten vallen, zodat het verschil met "Uren onderweg" verklaard is en
niet als een telfout leest.

**De kleur van een chauffeur is die van de planning.** Wie in de kalender mint
is, is dat hier ook; een eigen palet naast dat van het scherm waar het team elke
dag op kijkt, is een tweede taal leren voor dezelfde mensen. De keerzijde is dat
de kalender die kleur uit een hash over vierentwintig kleuren afleidt, dus twee
chauffeurs kunnen erop samenvallen. In een kalender valt dat mee (ze staan zelden
in hetzelfde blok), in een gestapelde balk niet. Daarom noemt het scherm het bij
naam zodra het gebeurt, met een link naar Chauffeurs, waar een kleur zetten al
bestond. Zo is het één keer rechtzetten, voor beide schermen tegelijk.

**Acht chauffeurs bij naam, de rest samen.** Een balk met veertig segmenten is
geen grafiek meer en een legende met veertig namen leest niemand; de hoogte van
de balk blijft wel kloppen, want de rest staat er samen in. Wie verder wil
kijken, klikt iemand aan bij "Wie reed het meest": de grafiek toont dan enkel de
uren van die persoon, en de tabel onderaan enkel zijn ritten.

**Per 1, 2 of 4 uur.** Vierentwintig balken vragen breedte die een telefoon niet
heeft, en over een werkingsjaar is het verschil tussen 14u en 15u vaak ruis. Per
4 uur past het beeld op 390px zonder te schuiven.

## Nieuws boven de openingsuren

De homepage heeft een Nieuws-band boven de openingsuren:
links het uitgelichte bericht, rechts de rest als tegels in een carrousel.
Beheer via Admin → Website → Nieuws (`news.manage`), waar de band ook helemaal
uit kan. Code: `apps/web/lib/news` (regels, instelling, lezen),
`components/editorial/NewsBand.tsx` en `NewsCarousel.tsx`.

**Waarom een band en geen aankondiging.** Een aankondiging is één bericht dat
je wegklikt. Veel dingen die de kring wil zeggen, passen daar niet in: een
mededeling met veel uitleg, een link naar een pagina die niet in de header
hoort, of gewoon "de ticketverkoop van het galabal is open". Die horen op een
vaste plek waar je ze terugvindt.

**De vorm: de brief links, eventtegels in een carrousel ernaast.** Eerst stond
er een register naast de uitgelichte kaart, met per soort een gekleurde tegel
en een icoon (blauw voor tickets, groen voor inschrijvingen, oranje voor het
woordje). Die kleuren en iconen kwamen nergens anders op de site terug. Nu is
elk bericht de eventtegel van de kalender en de band "Aankomende evenementen"
(`vtk-eventcard.css`, dezelfde klassen, geen tweede kaart), met de gele
datumpin op de foto en de soort als woord in kleine kapitalen, zoals
"TICKETS" op /tickets. Zonder foto krijgt een tegel het streepjesvlak.

- **De soort is een woord, geen kleur.** `--news-*` en de iconentabel zijn
  weg; kom er niet op terug zonder dat die kleuren ook elders iets betekenen.
- **De tegels schuiven, de brief blijft staan.** Drie tegels in beeld (twee
  op een tablet, één en een stukje op een telefoon), met een knop links en
  rechts, en om de tien seconden vanzelf één verder; na de laatste begint
  het weer vooraan. Zo kan de band meer dan vier berichten tonen zonder hoger
  te worden. Het is een gewone scroller met snap-punten, zodat een telefoon
  erdoor swipet en een toetsenbord dat naar een tegel buiten beeld tabt, hem
  vanzelf in beeld haalt.
- **Wat vanzelf beweegt, is te stoppen.** Er is een pauzeknop, de wekker
  wacht zolang de muis erop staat, de focus erin zit of het tabblad verborgen
  is, en bij `prefers-reduced-motion` is er geen autoplay. Passen alle tegels,
  dan vallen knoppen en wekker weg.
- **De brief bepaalt zijn eigen hoogte, de tegels zijn 85% daarvan.**
  Drie varianten werden gemeten waarin de tegels de hoogte bepalen en de brief
  die ruimte vult (over twee rijen tegels, als strook erboven, of met foto's
  die meerekken). Gekozen is de eenvoudigste: de brief houdt zijn negen regels.
  Tegels op hun natuurlijke hoogte voelden daarnaast te klein, dus
  `NewsCarousel` meet de uitgelichte kaart en maakt elke tegel 85% zo hoog (75%
  werd geprobeerd en voelde nog te klein); de
  extra hoogte gaat naar de foto, niet naar een leeg vlak onder de titel. Een
  opengeklapte brief verandert die maat niet, en waar de kaart boven de tegels
  staat (smal scherm), geldt ze niet.

Eerder werden naast het register een raster van ticketpassen en de kaarten
van /tickets bekeken; het register won toen omdat het met en zonder foto's
werkte. Het streepjesvlak lost dat nu op binnen de tegel. De band is
lichtblauw (`--paper-2`), en de openingsuren sluiten er navy op aan. Zonder berichten, of met de band uit, valt hij helemaal weg en staat alles
zoals voordien.

**Half automatisch.** Wat iemand zelf schrijft (een mededeling, een woordje van
de praeses) staat in `NewsPost`. De rest wordt bij het lezen afgeleid uit zijn
bron, zodat een album dat verdwijnt of een verkoop die sluit vanzelf wegvalt:

- **Ticketverkoop**: twee weken vanaf de publieke start van de verkoop (of het
  publiceren, als dat later kwam), zolang de verkoop loopt en het event niet
  begonnen is. Een voorverkoop staat enkel in het nieuws van **wie erin mag**
  (post, vaste medewerker, extra groep of de private link), vanaf haar start tot
  de publieke verkoop begint; daarna neemt het gewone bericht het over met
  dezelfde sleutel. Voor iemand anders zou het een knop naar een shop zijn die
  "Binnenkort" zegt. Omdat dat per bezoeker verschilt, staat het los van het
  gedeelde, gecachete nieuws (`getPresaleNews` in `lib/news/load.ts`). Tijdens
  de voorverkoop staat het bericht nog niet in /admin/nieuws.
- **Inschrijvingen**: een evenement met een externe link waarbij in de
  kalender aangevinkt is dat die link de inschrijvingen opent
  (`CalendarEvent.registrationNewsAt`), tot het evenement begint. Het is een
  vinkje en geen gok op de knoptekst: "Inschrijflink" staat ook bij events waar
  je je al lang niet meer kan inschrijven.
- **Het Bakske en Ir.Reëel**: per blad het nieuwste nummer, drie weken lang.
  De tegel toont de bovenkant van bladzijde 1 als foto (`coverKey`). Die kaft
  wordt één keer gemaakt, op de server (`lib/magazineCover.ts`, pdf.js op
  `@napi-rs/canvas`), en niet bij elke bezoeker: pdf.js op de homepage zou
  iedereen een megabyte script en een stuk pdf laten laden voor één tegel.
  - Eerst gebeurde dit in de browser van wie uploadde, met een knop voor oudere
    edities. Het nummer dat al online stond, bleef zo zonder kaft tot iemand aan
    die knop dacht. Nu komt een kaft er vanzelf: bij het uploaden, na het
    antwoord zodra het nieuws een editie zonder kaft toont, en voor oudere
    nummers een paar per ronde van de onderhoudstaak.
  - Zonder kaft (een kapotte pdf, een oude link die niet meer bestaat) blijft
    het streepjesvlak. Het fotoknopje in /admin/media maakt een kaft opnieuw.
- **Fotoalbums**: twee weken vanaf de datum van het album. Bewust die datum en
  niet het uploadmoment: Immich geeft dat niet mee, en een album van een
  activiteit van een maand geleden is geen nieuws meer.

Een automatisch bericht kan uit het nieuws gehaald worden zonder aan de bron te
komen (`NewsHidden`); per bron kan het ook helemaal uit.

**Een ticketverkoop van een werkgroep staat standaard niet in het nieuws.** Een
werkgroep verkoopt haar tickets via de site, maar wat er op de homepage komt,
beslist de redactie van de kring. Zo'n verkoop staat in /admin/nieuws dus als
verborgen, met de uitleg erbij, en wie `news.manage` heeft (de redactie, niet de
werkgroep zelf) zet ze er met het oog in (`NewsShown`, het omgekeerde van
`NewsHidden`; de actie houdt de twee exclusief, en verbergen wint). Dat geldt
voor het gewone bericht en voor de voorverkoop, die dezelfde sleutel dragen. De
regel staat in `ticketNeedsNewsOptIn` (`lib/news/rules.ts`) en kijkt naar het
type van de eigenaarsgroep. Een verkoop die al in het nieuws stond toen dit
erbij kwam, viel eruit tot iemand ze erin zette; dat was de bedoeling. Het
paneel "Openbaar of privé" van zo'n event belooft daarom ook geen plaats in het
nieuws.

**Een uitverkochte ticketverkoop valt uit het nieuws** (november 2026). Een
tegel die naar een shop wijst waar niets meer te koop is, is geen nieuws. Dat
geldt voor de homepage, /nieuws en /admin/nieuws samen (ze lezen dezelfde
`collectNews`), en ook voor de voorverkoop. Uitverkocht betekent hier: geen
enkel actief tickettype heeft nog een vrije plaats, voor een lid noch voor een
niet-lid (`ticketSoldOut` in `lib/news/rules.ts`). Een pot met enkel nog
ledenplaatsen blijft dus in het nieuws, want het nieuws is voor iedereen
hetzelfde. Een plaats in een lopende reservatie telt als bezet, zoals op
/tickets; vervalt de reservatie, dan komt het bericht binnen de minuut terug.

**Een ticketverkoop en een inschrijving tonen de dag van het evenement.** De
datumpin en de kopregel stonden op het moment dat de verkoop opende, en "do 24
sep" boven een uitstap op de 29ste las als de dag van de uitstap. Wanneer de
verkoop begon, is voor een lezer niet relevant. Dat moment blijft wel het label
"Nieuw" en de keuze van het uitgelichte bericht bepalen (`NewsEntry.shownDate`
naast `date`).

**De tegels volgen hun pin: eerst wat komt, het vroegste eerst.** Gesorteerd op
wanneer iets nieuws werd, stond een verkoop die gisteren opende voor een cantus
over twee weken vóór de sector night van morgen, en sprongen de pinnen heen en
weer (1 okt, 6 okt, 28 sep). Nu staat in de carrousel eerst alles met een dag
die nog moet komen, het vroegste eerst, en daarna wat al gebeurde (een woordje,
een album, een Bakske), het recentste eerst (`compareNewsTiles` in
`lib/news/rules.ts`). Een tijdlijn van oud naar nieuw werd niet gekozen: dan
opent de band met het oudste album.

**Het Bakske staat altijd als eerste tegel.** Op zijn pin viel het nieuwste
nummer achter elke ticketverkoop en inschrijving, en stond het met drie of meer
verkopen buiten beeld tot de carrousel er eens langs schoof. Het blad van de
kring hoort meteen naast het uitgelichte bericht, dus `composeNews` zet het
nieuwste Bakske vooraan en laat de rest de volgorde van hun pin houden. Enkel
het Bakske: Ir.Reëel en de andere berichten volgen gewoon hun pin. Is het
Bakske zelf uitgelicht, dan verandert er niets aan de tegels.

**Er is geen maximum aantal berichten.** Er was een instelling van 3 tot 8, en
wat erbuiten viel, stond in het beheer als "Band vol". Maar de tegels staan in
een carrousel die schuift, dus er is geen plaats die volloopt; het maximum liet
enkel berichten vallen die wel in het nieuws hoorden. Wat te oud is, valt er al
uit via de houdbaarheid hierboven, en wat er niet in hoort, haal je er in het
beheer uit. Een opgeslagen `count` in `home.news` wordt genegeerd.

**Uitgelicht: de keuze van de redactie, anders het woordje, anders het
nieuwste.** Het woordje van de praeses is voor het Bakske geschreven, een halve
A5 met aanhef en groet. Het wordt dus geen tegel tussen de andere berichten,
maar staat in de uitgelichte kaart: de eerste negen regels
met een zachte uitloop, en "Lees de hele brief" klapt de rest ter plekke open.
Zo blijft de band even hoog tot iemand klikt. Een venster en een brief over de
volle breedte werden ook bekeken; het venster verstopte de tekst achter een
klik te veel, de volle breedte duwde de openingsuren een scherm naar beneden.

**Ook een automatisch bericht kan uitgelicht worden.** Een ticketverkoop die
een duwtje nodig heeft (het Oktoberfest), hoort in de grote kaart met zijn
affiche en een knop "Tickets kopen", niet als een van de tegels. De ster in
"Nu in het nieuws" werkt daarom voor elk bericht. Een zelfgeschreven bericht
draagt de keuze in `NewsPost.featured`, een automatisch in de instelling
`home.news.featured`; de actions houden de twee exclusief. De keuze verlengt de
houdbaarheid niet: wie een ticketverkoop uitlicht, ziet ze na twee weken toch
verdwijnen, en dan neemt de standaard het over. Een bericht dat uit het nieuws
gehaald wordt, verliest zijn ster.

**/nieuws** toont alles wat nu in het nieuws staat (zonder de grens van de
band) en de eerdere mededelingen en woordjes, als agenda (`groupNewsByPeriod`
in `lib/news/rules.ts`), op de dag die een bericht toont: bij een ticketverkoop
of inschrijving de dag van het evenement. Eerst wat komt (deze week, volgende
week, daarna per maand, het vroegste eerst), dan wat voorbij is (vorige week,
daarvoor per maand, het recentste eerst), in dezelfde volgorde als de band.
Eerder telde het moment waarop iets nieuws werd, en stond een cantus van
donderdag onder "Vorige week" omdat de tickets toen te koop gingen. Bovenaan filterchips per soort met hun
aantal, dezelfde als op /tickets en in de URL (`?soort=inschrijvingen`), zodat
je een filter kan doorsturen. Rechts een rail met het laatste woordje van de
praeses en het laatste nummer van het Bakske en Ir.Reëel: tussen tien
ticketverkopen zakten die anders weg. Automatische berichten hebben daar geen
historiek: hun bron staat nog op zijn eigen plek.

- **Op /nieuws is de pin geel voor een dag die nog komt, grijs voor een
  voorbije.** Een ticketverkoop of inschrijving toont de dag van het event, en
  die is bijna altijd nog te gaan; een woordje, album of Bakske toont zijn
  eigen datum, die voorbij is. Zo treedt wat alleen nog te lezen valt terug,
  zoals een afgelopen event op /kalender. "Nieuw" blijft het gele label.

**Het woordje voluit: het portret eerst.** Op zijn eigen pagina staat de
afzender links als vierkant portret, zoals een tegel op /praesidium
(`.vtk-roster-photo`), 200 pixels breed, en het blijft staan terwijl je leest.
Voordien stond de afzender pas onderaan en bleef de rechterhelft leeg. Bewust
kleiner dan de 260 pixels van het voorstel: het is een brief met een gezicht,
geen portretpagina. Een afzender zonder foto krijgt zijn initialen op de zachte
tint. Er is geen apart veld voor een aanhef; wie er een wil, schrijft die in
de tekst.

## De eventpagina: omschrijving onder de foto, een paneel ernaast

Op de eventpagina stond alles wat bij een evenement hoort (de omschrijving, de
dagen, de knoppen) in één kaart naast de foto. Bij een korte omschrijving stonden
foto en kaart mooi even hoog naast elkaar. Bij een lange (de Speedytrainingen:
een pagina tekst en twaalf dagen) werd die kaart drie schermen hoog, bleef links
een leeg vlak staan en stonden de knoppen helemaal onderaan.

Nu heeft de pagina dezelfde opbouw als de ticketpagina: links de foto met de
omschrijving eronder, als gewone leestekst zonder kaart; rechts een paneel
"Doe mee" met wanneer en de knoppen, dat blijft staan terwijl je leest. Een
evenement met losse momenten toont er de eerste zeven dagen, met "Toon alle
dagen" voor de rest (`EVENT_MOMENTS_VISIBLE` in `lib/calendar/moments.ts`).
Op een smal scherm komt het paneel meteen onder de foto, voor de omschrijving.

Vier richtingen werden bekeken. De omschrijving inkorten naast de foto hield
de korte events exact zoals ze waren, maar wie alles wou lezen, moest klikken
en de knoppen schoven dan alsnog naar onder. De foto als brede plaat met een
rail ernaast leest als een artikel, maar een affiche in staand formaat valt in
een brede strook slecht. De opbouw van de ticketpagina won: lang of kort maakt
er niet uit, en een event en zijn ticketshop zien er nu uit als één geheel.

## Ticketstatistieken: wat telt, voor wie, en welke events

Onder alf.io had de kring per event een grafiek van de verkoop per dag en per
tickettype. De nieuwe ticketmodule had enkel tellers. Nu is er een tab
"Statistieken" per event en een pagina `/admin/tickets/statistieken` voor een
selectie: een werkingsjaar, een post, alles met "cantus" in de naam, of een
eigen lijst aangevinkte events. De rekenkant staat in
`lib/ticketing/statsCompute.ts`, het ophalen en de toegang in `stats.ts`.

- **Verkocht is een geldig ticket.** Terugbetaald en ongeldig gemaakt tellen
  apart. Het moment van verkoop is de betaling, en een dag of uur is Brusselse
  tijd. Voor de verkoopsnelheid ("uitverkocht na 4 min") telt wat later
  terugbetaald werd wel mee: op dat moment was het weg.
- **Wie statistieken ziet, volgt `VIEW_REPORTS`**: dezelfde grants als het
  eventoverzicht, niet de standaard scantoegang. De omzet enkel waar ook
  `VIEW_FINANCE` geldt; in een selectie met gemengde toegang staat erbij over
  hoeveel events de omzet gaat, in plaats van een getal dat stil een deel mist.
- **Een concept telt standaard niet mee in een selectie.** Het verkoopt niets,
  maar zijn capaciteit trok de bezetting van het hele jaar omlaag. Aanvinken
  kan wel.
- **Filters en selectie zijn twee formulieren.** In één formulier reisden de
  vinkjes van het vorige jaar mee wanneer je van jaar wisselde.

## Boekhoudcodes in de betaalinfo

Een betaling die binnenkwam via Bancontact of Mollie was voor de penning niet aan
een evenement te koppelen. Bij Mollie het ergst: één uitbetaling bundelt alles,
en kaartbetalingen komen pas in een latere uitbetaling. Nu kiest elke
ticketverkoop een boekhoudcode uit het rekeningstelsel van de kring, en die staat
samen met de eventnaam in de betaalinfo. Het lidgeld gaat onder 730000. Techniek
en bestanden: `docs/ticketing.md`, "Boekhoudcodes".

- **Eén code per verkoop, niet per tickettype.** Een bestelling is één betaling,
  en één betaling heeft één mededeling. Een verkoop die onder twee codes hoort,
  zijn twee verkopen.
- **Een subcode staat met een spatie achter haar hoofdrekening**: 700120 en 12002
  wordt "700120 12002". De eerste versie schreef ze aaneen (70012012002), tot de
  boekhouder liet weten dat de vijf cijfers een analytische code zijn die hij in
  een apart vakje invult, geen verlengstuk van het rekeningnummer. Aaneen moest
  hij ze dus eerst weer splitsen. Een post zonder eigen subcode boekt gewoon op
  de hoofdrekening; het analytische vakje blijft dan leeg.
- **De lijst die we eerst kregen, was op twee plaatsen fout**: Onthaal (700101)
  is 10101 tot 10103 en Bedrijvenrelaties (704100) 41001 tot 41009. Een migratie
  zette dat bij de volgende deploy recht, samen met de spatie, en paste ook de
  kopie op bestellingen die al betaald waren aan. Dat is bewust een uitzondering
  op "wat verkocht is, verandert niet mee" hieronder: daar gaat het om een keuze
  van de penning, hier om onze fout. Bleef de oude schrijfwijze staan, dan
  telden de statistieken dezelfde rekening twee keer, en voor Onthaal en
  Bedrijvenrelaties een code die in de boekhouding niet bestaat.
- **Bij elke code staat wat er via de ticketverkoop binnenkwam.** Netto na
  terugbetalingen, op dezelfde bestellingen als de omzet per event, over alle jaren
  samen. Een hoofdrekening telt haar subcodes mee. Wat onder een oude code of zonder
  code verkocht is, staat in een eigen blok onder de lijst, zodat de som blijft
  kloppen met wat er echt binnenkwam.
- **Het beheer is een register zoals het rekenblad van de penning.** Elke
  hoofdrekening een kop, haar subcodes ingesprongen eronder, één regel per code,
  een zoekveld bovenaan, en een klik op een rij bewerkt ze ter plaatse. De
  eerste versie was een gewone beheertabel met hoge rijen en twee knoppen per
  code, zonder zichtbaar verschil tussen hoofdrekening en subcode; naast het
  rekenblad dat ze al gebruikten, was dat de slechtere keuze.
- **De volgorde is die van de penning, niet die van het getal.** De lijst is te
  slepen (`AccountingCode.sortOrder`), en de keuzelijst bij een ticketverkoop
  volgt diezelfde volgorde. Een subcode in een andere hoofdrekening neerzetten
  verandert haar code, en dus wat er in de betaalinfo komt; dat gebeurt pas na
  een bevestiging die de nieuwe code noemt. Een hoofdrekening wordt door slepen
  nooit een subcode.
- **De code is verplicht**, bij het aanmaken en bij publiceren. Een event van
  voor de codes blijft verkopen, met een waarschuwing tot iemand er een kiest.
- **Kiezen gebeurt met een zoekveld, per hoofdrekening.** Een gewone keuzelijst
  van zeventig codes was enkel te doorscrollen. Nu tik je "internationaal" en
  zie je die categorie met haar subcodes, of "cantus" en zie je de Cantussen van
  elke post onder hun eigen kop. Een subcode toont enkel haar eigen vijf cijfers
  onder haar hoofdrekening; de volledige code telkens herhalen maakte de lijst
  onleesbaar.
- **Wat er per code verkocht is, staat bij de statistieken**, niet naast het
  veld in de basisinformatie. Daar ging het om wat de verkoop is, niet om wat ze
  opbracht; een tabel met bedragen tussen de URL-naam en het kalenderevent was
  daar misplaatst.
- **Wat verkocht is, verandert nooit mee.** Een bestelling bewaart de code die in
  haar betaalinfo stond. Bleek de code fout, dan pas je ze aan voor wat nog komt,
  en de statistieken tonen per code hoeveel tickets en hoeveel geld eronder
  binnenkwam, per betaalwijze en met de periode erbij. Een bestaande bestelling
  van code wisselen kan bewust niet: dan klopt ze niet meer met het uittreksel.
- **Een sjabloon stelt een code voor, maar dwingt ze niet af.** Een cantus
  hoort elke keer onder Cantussen, dus het sjabloon vult ze voor; wie het event
  maakt, kan ze aanpassen. Een sjabloon zonder code laat de keuze aan de maker.
- **Bancontact bundelt per code.** De code gaat ook mee als `bulkId`. Bundelt
  het betaalprofiel de uitbetalingen, dan krijgt elke code haar eigen storting
  in plaats van één bedrag voor tien events; bundelt het niet, dan negeert
  Bancontact het veld.
- **Het ordernummer gaat uit de betaalinfo zodra er een code is.** Voor een
  student was het een tweede reeks willekeurige tekens naast die van de bank. Bij
  Bancontact neemt de code zijn plaats in, bij Mollie blijft het in de metadata.
  Wie een betaling van het uittreksel terugzoekt, zoekt in de bestellingen op de
  betaal-ID van de provider.
- **Wat niet in code kan:** de naam van de begunstigde ("Ticketsysteem test")
  is de naam van het betaalprofiel bij Bancontact, en de naam bovenaan de
  Mollie-betaalpagina die van het websiteprofiel bij Mollie. Beide pas je aan in
  het dashboard van de provider. De kenmerken die Bancontact en de bank vóór onze
  tekst zetten (`txufk...`, `01a0f...`, `PQ ...`) zijn niet weg te krijgen.

## Afgelopen ticketevents staan standaard niet in de lijst

`/admin/tickets` toont standaard enkel wat nog moet komen of nu loopt. Na een
paar maanden duwden afgelopen events de lopende verkoop onder de vouw. Een
event is afgelopen zodra het voorbij is (`endsAt`), niet zodra het begint:
tijdens de cantus staat ze er nog. De lijst zegt hoeveel er verborgen is, met
een link om ze te tonen, en de periodefilter heeft "Afgelopen" en "Alle
evenementen".

## De herkomst van een koper: een label op de bestelling, geen tracking

Het bestuur wil weten langs waar kopers binnenkomen: de agenda bovenaan de
homepage, de band met aankomende evenementen, het nieuws, de kalender, een post
op Facebook. Dat staat nu als één label op `TicketOrder.source` (plus een
optionele `sourceCampaign`), afgeleid in `lib/ticketing/source.ts`.

- **Onze eigen links dragen `?via=`.** Een referrer zegt enkel "de homepage",
  niet welk blok erop. Een eventpagina geeft haar eigen herkomst door aan de
  ticketknop, zodat wie via de homepage-agenda naar een event klikt en daar
  koopt, voor de homepage telt.
- **Een deelbare link uit het beheer** (`?via=instagram&c=story`) vangt wat
  een referrer niet vangt: Instagram, WhatsApp en mail geven meestal niets mee.
  Geen opgeslagen campagnes: de link draagt alles zelf.
- **Geen cookie, geen storage, geen volledige referrer.** De shop leest de
  herkomst bij het laden, houdt ze in het geheugen, haalt de parameters uit de
  adresbalk (anders erft wie de link doorstuurt de herkomst mee) en geeft ze
  mee aan de login-link. Van een externe referrer bewaren we enkel het kanaal of
  de host. Het label zegt iets over de bestelling, niet over de bezoeker.
- **Oudere bestellingen zijn "niet gemeten", nooit "direct".** Direct is een
  meting (er was niets om op af te gaan); niet gemeten is een gat in de meting.

## Tickettypes voor een doelgroep

Een tickettype kan nu voor eerstejaars, laatstejaars, internationals of alumni
zijn: dezelfde vier doelgroepen als de kalender, afgeleid uit hetzelfde
studieprofiel (`lib/calendar/audienceProfile.ts`).

- **Onzichtbaar voor wie er niet bij hoort**, zoals een erelidticket en anders
  dan een ledenticket. Een tweedejaars heeft niets aan een uitgegrijsd
  eerstejaarsticket, en een event met vier doelgroepprijzen zou vooral tonen
  wat je niet mag.
- **Een uitgelogde bezoeker krijgt wel een hint** ("Eerstejaars? Log in, er
  zijn ook tickets voor jou."): die kan er misschien bij horen. Ereleden blijven
  daar buiten; dat ticket bestaat voor de rest van de site niet.
- **Het studiejaar telt enkel na de studiebevestiging van de lopende ronde.**
  In de kalender is een verouderd profiel onschuldig; bij een ticket is het een
  goedkopere prijs voor wie vorig jaar eerstejaars was. Internationaal en
  alumnus zijn geen jaarlijkse gegevens en tellen altijd. Een studiejaar telt
  ook niet voor wie geen student meer is.

## Het authorisatievoorbeeld: de uitweg staat altijd in beeld

Tijdens een authorisatievoorbeeld blokkeert `proxy.ts` elke POST, behalve de
stoproute. Twee dingen liepen daardoor vast. De balk met "Voorbeeld stoppen"
stond in de flow onder de kop, waar ze afgedekt kon raken. En uitloggen is een
server action, dus een 403 en een crashende pagina.

- **De balk zweeft onderaan** (`.vtk-preview-bar`), op elke pagina en bij
  elke scrollpositie. De cookiekeuze en de onderkant van de pagina schuiven mee
  omhoog.
- **Uitloggen loopt tijdens een voorbeeld via de stoproute** (`logout=1`): die
  wist het voorbeeld en logt daarna uit. De proxy blijft zo streng als ze was;
  er komt geen tweede uitzondering bij.

## De site op 90% op een laptop tot 14 inch

Op een MacBook Air 13" en een MacBook Pro 14" oogde de site op 100% te groot
(de koppen, de knoppen), en na één keer Ctrl - net goed. Dat is nu de
standaard: `zoom: 0.9` op de hele pagina (`vtk-base.css`), vanaf 15 inch blijft
alles op 100%.

- **Een schermgrootte in inch bestaat niet in CSS.** De breedte in CSS-pixels komt
  het dichtst bij: 1024 tot 1600 vangt de 13- en 14-inch-laptops (1280 tot 1512),
  en laat een MacBook Air 15" (1710), een MacBook Pro 16" (1728) en een extern
  scherm op 100%. Een Windows-laptop van 15,6 inch op 125% schaal (1536) valt er
  wel binnen; dat is aanvaard.
- **Enkel met een muis of trackpad** (`hover: hover` en `pointer: fine`): een tablet
  in liggende stand is geen laptop, en daar is kleiner vooral moeilijker aan te
  tikken.
- **Waarom `zoom` en geen kleinere maten.** De site rekent in pixels, niet in rem;
  alle maten 10% kleiner zetten zou elke component raken. `zoom` doet precies wat
  Ctrl - doet.
- **Wat `zoom` niet meeneemt, is opgevangen.** `vw` en `vh` schalen niet mee, dus
  een volle-breedteband hield 5% voor elke rand op; die maten lopen via
  `--vtk-vw`/`--vtk-dvh`. Code die muisposities of hoogtes meet, rekent met een
  verhouding in plaats van met losse pixels (grafiek-hover, de meeschuivende
  beheerzijbalk, de ruimte onder de cookiebanner).

## De banner van een ticketevent: eigen foto, themabanner of die van de kalender

Een ticketevent kiest zijn banner zelf, in het paneel "Banner" van de
instellingen (en al bij het aanmaken). Tot dan kwam de foto enkel van het
gekoppelde kalenderevent, dus een ticketverkoop zonder kalenderevent (een
losse inschrijving, een verkoop voor iets dat niet in de kalender hoort) had
nergens een foto: niet in de shop, niet op /tickets en niet in het nieuws.

- **Drie keuzes, hoogstens één actief.** Een eigen foto (met een uitsnede, zoals
  bij een kalenderevent), de standaardbanner van een kalenderthema (dezelfde
  foto die een evenement van dat thema zonder affiche krijgt), of geen eigen
  keuze. Code: `lib/ticketing/poster.ts`, veld `TicketBannerField`.
- **Een eigen keuze wint van het kalenderevent.** Wie ze maakt, doet dat op het
  scherm waar het om de ticketverkoop gaat; die keuze stil laten overschrijven
  door een foto op een ander scherm zou verrassen. Zonder eigen keuze blijft
  de foto van het kalenderevent staan, zodat bestaande ticketevents niets zien
  veranderen.
- **Enkel een thema met een banner is te kiezen.** Een doelgroep draagt er geen
  (zie `lib/defaultEventImage.ts`), en een thema zonder banner zou een keuze
  tonen die op de site niets oplevert.
- **Achteraf aanpasbaar, en de oude foto wordt opgeruimd.** Een vervangen of
  weggeklikte eigen foto gaat uit de opslag, zoals bij een kalenderevent.
- Wie een ticketevent beheert via een grant maar geen globaal uploadrecht heeft,
  mag er toch een banner voor uploaden: de uploadroute kijkt naar `MANAGE_EVENT`
  op dat ene event.

## De groepjesmaker

Onthaal deelt eerstejaars in peter-metergroepen, internationaal maakt
kwisploegen. Beide laten iedereen een publieke form invullen en willen daarna
groepjes op basis van de antwoorden. De technische kant staat in
`docs/forms.md`, "Groepjesmaker"; hier staat waarom het zo werkt.

**Het hangt aan een gewone form, geen eigen module.** Een inschrijving met een
publieke link, een sluitmoment, een maximum, een export en toegang per post
bestaat al; een tweede soort inschrijvingsformulier zou daar na een jaar van
afwijken. De groepjesmaker hangt dus aan een form, en een vraag krijgt er een
rol in. In het beheer staat hij wel onder **Apps** en niet onder Forms: er
komen nog hulpmiddelen bij, en die horen samen op één plek in plaats van elk
een eigen tab of verstopt in een ander scherm. Elke app is een item in de
zijbalkgroep Apps; een aparte lijstpagina met de apps werd bekeken en
vervangen, want dat is een klik extra voor wat de zijbalk al toont.

**Wie samen inschrijft, vult één keer in.** Het verslag van onthaal zegt het
letterlijk: "als ze samen willen zitten moet 1 persoon ze inschrijven". Die
persoon geeft aan met hoeveel ze zijn en somt de namen op, met komma's. Die
inschrijving is één blok dat nooit gesplitst wordt en telt voor iedereen die ze
meebrengt. Een formulier met herhaalbare velden per persoon was de andere weg,
maar dat bestaat niet en vraagt de invuller gegevens van anderen die hij niet
kent.

**Peters en meters zijn de kern van een groep, met eigen grenzen.** Onthaal wil
groepen van ongeveer 14 à 15 petekinderen met 5 à 6 peters en meters. Dat zijn
twee soorten grenzen: de min/max per groep gaat over de gewone leden, de
kerngrenzen apart over de peters en meters. Een groep peters en meters die zich
samen inschreef, krijgt altijd een eigen groep (ook al is ze groter dan het
maximum), en wie aangeeft "geen losse peters of meters meer", krijgt er geen
bij. Losse peters en meters worden over de groepen verdeeld die nog openstaan.

**Internationaal kiest een partner, geen vriendengroep.** Een kwis mengt
landen; wie één iemand meebrengt, is niet alleen, maar een groep van vijf
vrienden uit hetzelfde land maakt het mengen zinloos. Daarom is de partner een
eigen rol naast de groepsinschrijving: een form van internationaal zet enkel
een partnervraag, die van onthaal het aantal en de namen. De partnervraag zoekt
de andere inzending op naam, e-mail of r-nummer. Vindt ze niemand, dan deelt de
site gewoon in en meldt ze het; ze blokkeert niet op een tikfout.

**De grenzen zijn een doel, geen voorwaarde.** Met 61 inschrijvingen lukt
"precies 15 per groep" niet. De indeling faalt dan niet maar komt zo dicht
mogelijk, en zegt per groep wat er buiten valt. Een indeling die weigert, laat
onthaal op de avond zelf zonder groepen.

**Automatisch indelen gebeurt één keer.** "Zodra alle antwoorden er zijn" is het
sluitmoment, het maximum aantal inzendingen of een verwacht aantal personen,
wat eerst komt; dan sluit de form en maakt de site de groepjes. Daarna schuift
een beheerder met de hand, en een worker die elke minuut opnieuw indeelt, zou
dat werk stil weggooien. Opnieuw indelen kan met de knop, na een bevestiging
die zegt hoeveel verplaatsingen verloren gaan.

**Dezelfde inschrijvingen geven dezelfde groepen.** Het toeval in de indeling
hangt aan een vaste seed per form. Anders gaf "opnieuw indelen" om een
waarschuwing te bekijken telkens andere groepen, en kan je twee versies niet
vergelijken.

**Enkel de organisatoren zien de groepen.** Het verslag van onthaal: "maar enkel
naar ons en niet naar die personen zelf". Er gaat geen mail naar de deelnemers
en de publieke pagina toont niets; de groepen staan in het beheer en in een CSV.

## Admin: de zijbalk inklappen

September 2026. Op een laptop krijgt de inhoud van de admin 900px, en een brede
beheertabel schuift dan achter een scrollbalk. Drie richtingen zijn als ontwerp
naast elkaar gelegd: een icoonrail, een rail die over de inhoud openklapt, en
de zijbalk helemaal weg achter één knop.

- **Standaard verandert er niets.** De zijbalk met namen blijft de standaard;
  inklappen is een keuze per browser (cookie), met een kleine knop naast ADMIN.
  Iemand die de admin twee keer per jaar opent, vindt een tab aan zijn naam en
  niet aan een icoon.
- **De rail won** (60px, dezelfde kaart en iconen als de zijbalk, de groep waar
  je bent in het lichtblauw van de actieve rij). Een klik op een groep opent
  haar tabs in een kaart ernaast; een losse tab is gewoon een link. De rail die
  bij hover de volledige zijbalk over de inhoud legde, is afgewezen; de variant
  zonder zijbalk ook, omdat elke wissel dan een extra klik kost.
- **Een compactere rail (52px, knoppen van 36px) is geprobeerd en teruggedraaid**:
  die las krap. Wat wel bleef: 20px tussen rail en inhoud in plaats van 48.
- **De rail begint op de hoogte van de paginatitel**: haar bovenkant staat
  gelijk met het woord "Dashboard". Eerst begon ze bij het eerste omkaderde
  element onder de titel (een kaart, tabs, een rij tegels), met het idee dat een
  smalle rail die boven de inhoud uitsteekt er los naast hangt. In de praktijk
  leek ze zo onder de titel weggezakt, en stond ze op elke pagina op een andere
  hoogte (september 2026 teruggedraaid). De titel wordt gemeten, zodat een
  pagina zonder `h1` de rail gewoon bovenaan houdt.
- **Het beheer van de uitleendienst doet hetzelfde** (oktober 2026). Logistiek
  had sinds september een eigen versie die de zijbalk helemaal weghaalde: een
  knop "Zijbalk inklappen" rechtsboven, een tweede "Inklappen" boven BEHEER, en
  ingeklapt "Tabs tonen" rechtsboven plus een zwevende knop "Tabs" links. Drie
  knoppen voor één actie, en de zwevende schoof bij het scrollen over de uren
  van de weekplanning. Nu is het de rail van `AdminNav`, met een eigen cookie
  (`lib/admin-nav-cookie.ts`). Dat kost de planning ingeklapt 80px tegenover
  helemaal weg, ongeveer 11px per dag op 1440px; de knop om terug te komen staat
  daarvoor altijd op dezelfde plek en ligt nergens over.
- **De sneltoets `[` of Ctrl/Cmd+B** kwam uit die logistiekversie en zit nu in
  `AdminNav`, dus ook in de admin van vtk.be. Hij doet niets terwijl je typt
  (daar is Ctrl+B vet) en niets onder 860px, waar er geen rail is.

## Admin: de compacte stand

November 2026. Op een laptop toonde een beheertabel zoals /admin/gebruikers elf
rijen, en de zijbalk met één groep open was langer dan het scherm. Drie
richtingen zijn naast elkaar gelegd op een nabouw van /admin/rekeningen, met het
aantal rijen dat in beeld bleef: alles kleiner zoomen (`zoom: 0.85`), lucht
weghalen met een tweede reeks maten, en enkel tabellen compacter maken met een
knop per tabel.

- **Lucht weghalen won; de letters blijven staan.** De zoom gaf minder rijen in
  beeld dan de compacte stand, en zette de tabeltekst op een laptop op 10,7px
  (de site staat daar al op 90%). Enkel tabellen raakte de kop boven de tabel
  niet, en die nam met titel, uitleg en filters al ruim 300px in. Gemeten op
  /admin/gebruikers: van 11 naar 17 rijen, een rij met icoonknoppen van 57 naar
  41px, en de hele zijbalk past weer op één scherm.
- **Standaard verandert er niets.** Compact is een knop naast "Zijbalk
  inklappen", per browser in een cookie (`vtk-admin-density`), om dezelfde reden
  als het inklappen: op een groot scherm is er plaats, op een laptop niet. Per
  account bewaren is afgewezen omdat het je dan ook op dat grote scherm volgt;
  automatisch op schermhoogte ook, omdat er dan geen uitweg is voor wie de ruime
  stand verkiest.
- **Enkel vanaf 860px en met een muis of trackpad.** Op een telefoon of tablet
  blijft alles even groot om te tikken, en de knop staat er dan ook niet.
- **28px is het kleinste klikdoel** (icoonknoppen, kleine knoppen). Onder de
  laptopzoom is dat 25,2px, net boven de 24px die WCAG 2.2 vraagt.
- **Wat niet meekrimpt**: een bevestigingsdialoog (de onomkeerbare actie mag
  ruim blijven), een voorvertoning van een publiek scherm (`.vtk-admin-preview`),
  een tekstvak, en alles met een eigen padding die niet `p-4`, `p-5` of `p-6` op
  een `Card` is. Dat laatste breekt niets; zo'n blok blijft gewoon ruim.
- **De uitleendienst en de Fakbar doen (nog) niet mee.** Ze gebruiken dezelfde
  `AdminNav`, maar zonder de prop `density` is er geen knop, en de zijbalk leest
  zijn maten met de gewone waarde als fallback.

## Mediabeheer: twee panelen, en nooit Immich

Oktober 2026. `/admin/media` was één lange pagina: bovenaan de leescijfers
(die zonder `UMAMI_SHARE_ID` enkel "nog niet ingesteld" toonden), dan de
magazines, de promovideo's, een schakelaar voor de fakbargalerij, een uploader
met drie modi en tot slot 144 albums als rijen tekst. Elk album had daarnaast een
eigen pagina met zeven blokken onder elkaar. Wie een foto wilde terugzetten of een
album wilde nakijken, moest in Immich zijn.

- **Vier tabbladen**, met de code van die van Tickets (`.ticket-admin-tabs`,
  echte links per tabblad): Foto's, Magazines, Aftermovies en
  Verwijderverzoeken, dat laatste met het aantal open verzoeken in het geel.
- **Foto's is twee panelen.** Links alle albums, per werkingsjaar, met een
  zoekveld en een filter op zichtbaar of verborgen; rechts het open album. Drie
  richtingen zijn als mockup naast elkaar gelegd: albumtegels met een eigen
  scherm per album, twee panelen, en "uploaden eerst" met een tabel. De twee
  panelen wonnen: wisselen van album zonder te navigeren, en de lijst blijft staan
  (ze zit in de layout van de route-groep `(fotos)`, dus zoekterm en scroll ook).
- **Zichtbaar is één schakelaar, op album en op foto.** Een verborgen foto blijft
  gedimd in het beheer staan in plaats van te verdwijnen naar een aparte lijst
  onderaan; zo zie je meteen wat er van de site staat, en zet je ze in één klik
  terug.
- **Verwijderen gaat naar een prullenmand in het beheer zelf**, 30 dagen lang
  terug te zetten. Voordien kon dat enkel in Immich. Een album in de prullenmand
  is enkel verborgen en uit de lijst; pas na 30 dagen gaat het echt weg.
- **Een nieuw album staat standaard meteen op de site**, met "Eerst nakijken" als
  keuze. Andersom zou een vergeten schakelaar een album onzichtbaar laten zonder
  dat iemand het merkt.
- **De leescijfers staan onderaan Magazines**, niet meer bovenaan het hele beheer:
  je komt naar Media om iets op te laden, niet om cijfers te lezen. Ze bleven
  ongewijzigd, en zijn het eerste wat weg kan als niemand ze mist.
- **Tabs maak je in het album zelf.** De uploader met drie modi (één album, een
  album met tabs, een tab aan een bestaand album) is weg; "Nieuw album" vraagt
  enkel een titel en de foto's.
- **Het woord Immich staat nergens in het beheer.** Foutmeldingen spreken van "de
  fotobibliotheek"; de merkers (`[gallery]`, `[tab:]`) blijven een detail van de
  code. Hoe dat technisch werkt, staat in `docs/immich-gallery.md`.
- **Downloaden (november 2026): een album als zip en elke foto apart.**
  Communicatie haalt de foto's van een evenement op voor een partner of een
  nieuwsbrief, en moest daarvoor bij Immich zijn. Drie keuzes:
  - **Een verborgen album kan wel gedownload worden.** "Verborgen" betekent hier
    enkel dat het niet op vtk.be staat, bijvoorbeeld omdat het nog nagekeken
    wordt; juist dan wil Communicatie ermee werken.
  - **Verborgen foto's zitten wel in de zip.** Communicatie wil het hele album
    kunnen doorgeven, en een zip waar je moet uitzoeken wat ontbreekt, helpt
    niemand. Het eerste ontwerp liet ze weg, omdat een foto vaak verborgen wordt
    na een verwijderverzoek en een zip de site verlaat; dat is op uitdrukkelijke
    vraag omgekeerd. Wie een foto om die reden verborg, moet dus weten dat ze met
    een zip mee kan gaan. Een verborgen foto staat achter de zichtbare van haar
    tab.
  - **Altijd het origineel, nooit een verkleinde versie.** Wie een nieuwsbrief of
    affiche maakt, wil de volle resolutie.
- **Privélinks (november 2026): een album delen zonder het op de site te zetten.**
  Communicatie kon een album enkel tonen door het publiek te maken. Nu kan het
  vanuit het album een link maken naar `/media/gedeeld/<token>`; de techniek
  staat in `docs/immich-gallery.md`, "Een album delen met een link". De keuzes:
  - **Drie soorten link, op vraag van IT:** iedereen met de link, met de link
    enkel het praesidium, of met de link enkel één werkgroep, gekozen in een
    keuzelijst. Een post of een jaarwerking als groep kan (nog) niet: niet
    gevraagd, en het is later dezelfde keuzelijst met meer groepen.
  - **Een eigen link op vtk.be, geen gedeelde link van Immich.** Enkel zo kan een
    link vragen dat iemand inlogt, zie je hoe vaak hij geopend is, en staat er
    geen sleutel in de foto-URL's die het album op de fotoproxy opent.
  - **Standaard een maand, en nooit voorbij 15 juli.** Een vergeten link verloopt
    vanzelf. Op 15 juli wisselt het werkingsjaar, en daarmee wie er in het
    praesidium of een werkgroep zit en wie er in Communicatie zit; wie daarna
    nog moet kijken, krijgt een nieuwe link van de nieuwe ploeg. Er is geen
    link zonder einddatum.
  - **Downloaden staat standaard aan.** Meestal is dat net de bedoeling: een
    partner of een fotograaf wil de foto's hebben. Uit is enkel bekijken, en het
    venster zegt eerlijk dat een schermafbeelding dat niet tegenhoudt.
  - **Verborgen foto's gaan nooit mee**, ook niet in de zip van een link. Dat is
    het omgekeerde van de zip in het beheer, en bewust: die zip blijft bij
    Communicatie, een link gaat naar buiten, en een foto wordt vaak verborgen na
    een verwijderverzoek. Wie ze toch moet doorgeven, gebruikt de zip.
  - **Geen eigen recht.** Wie een album als zip kan downloaden, kan het nu al
    doorsturen; een link is daar de veiligere vorm van. Dus `media.manage` of
    `photos.manageAlbums`, zoals de rest van het albumbeheer.
  - **Een telling, geen lijst van wie keek.** Ook bij een link voor het
    praesidium, waar de site weet wie er inlogt, staat enkel hoe vaak en wanneer
    laatst. Wie er keek, is een vraag die niemand moet kunnen beantwoorden.
  - **Geen wachtwoord en geen mail vanaf de site** in deze versie. Een wachtwoord
    in hetzelfde bericht als de link beschermt niets extra, en praesidium of
    werkgroep dekt het interne geval. Een link gaat nu via WhatsApp of mail; een
    mail vanaf de site vraagt een sjabloon en een voorvertoning op
    /admin/it/flows, en komt er pas als iemand erom vraagt.
  - **Intrekken staat in het venster van de link, niet in de rij.** Een klik op de
    rij opent de link; het icoon in de rij kopieert hem, want dat doe je het vaakst.
    Intrekken is de enige onomkeerbare actie, en de bevestiging zegt wat er weg is
    (de URL) en wat blijft (het album, de andere links).
  - **Verbergen sluit ook de oude publieke link van Immich**, en dat hoort hierbij:
    met privélinks ernaast moet "Verborgen" in het beheer kloppen. Voordien was
    een verborgen album via de fotoproxy nog te openen voor wie ooit een
    foto-URL had.
- **Rechten op de fotoalbums (november 2026): drie trappen.** Tot dan gaf elk
  recht op albums alles, ook publiceren en weggooien, en `photos.upload` (in de
  basisrol van het praesidium) gaf eigenlijk niets in het mediabeheer. Nu, in
  `lib/media-album-access.ts`:
  - **`photos.upload`: foto's toevoegen aan een album dat er al is.** Het tabblad
    Foto's opent, de dropzone werkt, en dat is het. Geen nieuw album, geen
    titel of cover, geen foto verbergen, niets downloaden of delen. Een upload in
    een album dat op de site staat, staat meteen online: dat is de bedoeling (wie
    op de activiteit fotografeerde, vult het album aan), en daarom controleert de
    server dat het album bij vtk.be hoort en niet in de prullenmand ligt.
  - **`photos.createAlbums`: ook een album aanmaken, maar niet publiceren of
    verwijderen.** Een nieuw album begint altijd verborgen, wat het formulier ook
    meestuurt. Zolang het verborgen is, is het een kladversie en mag deze trap de
    titel, de beschrijving, de cover en de tabs nog wijzigen; eens het op de site
    staat (openbaar of privé), niet meer, want elke wijziging is dan een
    publicatie. Een tab toevoegen mag wel bij elk album: dat is een album
    aanmaken, en de tab krijgt de stand van zijn album.
  - **`photos.manageAlbums` en `media.manage`: alles**, ook de stand kiezen, foto's
    verbergen, privélinks, downloaden en de prullenmand.
  - Er is geen eigenaar per album: wie albums aanmaakt, mag elke kladversie
    bewerken, niet enkel de eigen. Een eigenaar bijhouden vraagt een tabel naast
    Immich, en daar was (nog) geen vraag naar.
- **Een derde stand: privé (`[gallery-private]`).** Naast "op vtk.be" en
  "verborgen" kan een album gepubliceerd zijn zonder in het overzicht te staan:
  niet op /media, niet in de zoekfunctie, niet in de nieuwsband en niet in de
  app, en `noindex` voor zoekmachines, maar wie het adres `/media/<slug>` heeft,
  ziet de foto's zonder in te loggen. Dat is iets anders dan een privélink: die
  werkt ook voor een verborgen album, verloopt, kan inloggen vragen en telt hoe
  vaak hij geopend is. Privé is voor een album dat gewoon niet in de etalage
  hoort (een bedankavond voor de helpers), niet voor iets dat geheim moet
  blijven: het adres volgt uit de titel en is dus te raden. Wie dat niet wil,
  verbergt het album en maakt een privélink.

## Vervangbaar op een shift: een student neemt de plaats van het praesidium in

Een praesidiumlid vult soms een shift in omdat ze anders leeg blijft. Schrijft er
later toch een student in, dan had dat praesidiumlid die shift niet hoeven te
doen. Wie zich daarom inschrijft, vinkt "Een student mag mijn plaats innemen"
aan (`ShiftParticipant.replaceable`, ook achteraf aan of uit te zetten in het
venster van de shift).

- **Enkel voor het praesidium**, in het werkingsjaar van de shift (dezelfde
  grens als de bonnetjes: `praesidiumYears`, kantelt op 15 juli). Voor wie
  geen post heeft, staat het vinkje er niet, en de server negeert het.
- **Enkel een student vervangt**, nooit een ander praesidiumlid: het doel is dat
  de shift naar een student gaat, niet dat het praesidium onderling schuift.
- **De student ziet het niet.** Voor hem telt die plaats als vrij (3/4 in plaats
  van 4/4) en staat die naam niet in de lijst "Al ingeschreven". Hij schrijft
  zich in zoals op elke shift met plaats; dat hij iemand vervangt, is niet zijn
  zaak. Het praesidium ziet de echte bezetting.
- **Wie er vervangen wordt: de laatst ingeschreven vervangbare.** Wie zich het
  laatst inschreef, heeft er het minst lang op gerekend.
- **Het praesidiumlid krijgt meteen een mail** dat het niet meer moet komen
  (`shiftReplacedMail`, voorvertoning op /admin/it/flows). Vertrekt die mail
  niet, dan blijft de vervanging staan; de fout gaat naar de log.
- **Tot de start van de shift**, ook binnen de 24 uur waarin uitschrijven niet
  meer kan: een student die er toch nog bij komt, is precies wat de optie wil.
- **Niet op een cursusdienst-shift**: die inschrijving staat ook op cudi.vtk.be
  en kan daar niet mee omgewisseld worden.
- Bestaande inschrijvingen staan uit: niemand wordt vervangen zonder het zelf
  aangeduid te hebben. De app schrijft in langs dezelfde route, dus een student
  in de app vervangt net zo; het vinkje zelf staat (nog) enkel op de site.

## Shiftenoverzicht praesidium

Oktober 2026. Naast de shiften op /shift vult het praesidium shiftenlijsten in
Google Sheets: die van de grote evenementen (24UL, Studentenwelkom, een cantus)
en het rooster van de wekelijkse praesidiumshiften (fak kuisen, stewarden,
containerpark, bekers afwassen). De vice hield met de hand bij wie op welk
evenement hoeveel deed, om wie onder het gemiddelde zat op te bellen wanneer
er nog shiften open stonden. Dat doet /admin/shiftenoverzicht nu, achter het
recht `shift.praesidium` (de rol `admin`, dus Groep 5 en IT, heeft het vanzelf).

- **Twee tabbladen.** "Shiftenlijsten" (standaard) telt per praesidiumlid de
  lijsten van de evenementen en de shiften op /shift; "Praesidiumshiften" telt
  het wekelijkse rooster apart. Die laatste tellen bewust niet mee in "Alles":
  dat is een vaste beurtrol, geen keuze om meer te doen. In het detail van een
  lid staan ze wel.
- **De vice laadt een export op (xlsx), de site koppelt niets live aan Google.**
  De lijsten veranderen tot vlak voor het evenement; een nieuwe export van
  dezelfde lijst vervangt de vakjes maar houdt de instellingen en de keuzes per
  naam, zodat enkel de nieuwe namen nagekeken moeten worden. Een opgeladen lijst
  staat eerst als concept en telt pas mee nadat de vice ze bevestigt.
- **Een naam is een vakje onder een uur.** De lijsten hebben geen vaste vorm,
  maar boven elke kolom met namen staat een uur ("13u00-14u30", "8:00 - 10:00",
  "21h-23h"). Labels links, opmerkingen rechts en tellers bovenaan vallen zo
  vanzelf weg. Een tabblad zonder uren maar met kolommen "Chauffeur" of
  "Bijrijder" (het transport van 24UL) wordt als tabel gelezen. Een
  overzichtstabblad met telefoonnummers wordt herkend en telt nooit als shift.
- **Wat er telt, kiest de vice per lijst**: welke tabbladen (zegt een tabblad
  bovenaan zelf "telt niet mee", dan staat het uit; een rij met die woorden
  ernaast telt nooit), welke vulkleur, en of een vakje één shift is of telt naar
  duur ("een shift is twee uur": een vakje van een uur is dan een halve, zoals
  24UL het zelf rekent). Plus een richtlijn per lid ("iedereen doet 6 shiften",
  die de site uit de lijst zelf voorstelt).
- **Meerdere kringen: de kleur, of de kolom Kring.** Op een gedeelde lijst heeft
  elke kring zijn kleur, en enkel die van VTK telt. In de export van
  Studentenwelkom zit die kleur echter niet (de vakjes zijn allemaal hetzelfde
  rood, de groene kleur is voorwaardelijke opmaak voor "gevuld"); daar zegt het
  overzichtstabblad met de kolom Kring wie bij een andere kring hoort, en die
  namen worden niet gekoppeld.
- **Bijnamen worden onthouden, over de lijsten heen.** Een naam wordt
  voorgesteld in deze volgorde: een onthouden bijnaam, een andere kring volgens
  het overzicht, de volledige naam (ook met een tikfout), een voornaam die maar
  één praesidiumlid heeft, voornaam plus het begin van de achternaam ("Jarne
  P"). Een volledige naam die bij niemand past, is geen praesidium (werkgroep,
  andere kring); één los woord dat bij niemand past ("Mekkie") wacht op de vice.
  Wat hij kiest met "Onthouden" aan, wordt een bijnaam die ook geldt op elke
  lijst waar die naam niet met de hand gekozen was, ook oudere. Een voornaam
  van twee praesidiumleden ("Jarne") onthoudt standaard niet: de volgende lijst
  kan de andere bedoelen. Een fout rechtzetten kan op de lijst zelf of op
  /admin/shiftenoverzicht/bijnamen; de lijsten volgen meteen.
- **Wie "het praesidium" is, komt uit /admin/groepen**: de leden van een
  praesidiumpost in het werkingsjaar van de lijst. Staat iemand daar niet, dan
  telt hij niet en lijkt zijn volledige naam "geen praesidium".
- **Shiften op /shift: vrije wil, tenzij de vice zegt dat het noodzaak was.**
  Raakt een shift niet vol en wordt het praesidium gevraagd ze te vullen, dan
  duidt de vice die inschrijving aan als noodzakelijk. Dat hangt aan de
  inschrijving zelf en verdwijnt dus mee wanneer iemand zich uitschrijft. Het
  overzicht toont de twee apart, want een noodzakelijke shift weegt zwaarder; er
  is bewust geen gewogen score, de vice leest de kolommen zelf. Wie zich minder
  dan twee dagen op voorhand inschreef, staat in het oranje: dat is vaak zo'n
  oproep. Manuele toekenningen (overdracht van de vorige site) tellen niet mee.
- **Gemiddelden zijn over iedereen van het praesidium**, ook wie nergens op
  staat: een nul is precies wat de vice zoekt. Er zijn twee gemiddelden, één
  voor de shiftenlijsten en één voor alles samen, en de tabel vergelijkt met
  het gekozen gemiddelde.
- **Telefoonnummers**: dat van het profiel, en anders het nummer uit het
  overzichtstabblad van een lijst (gemarkeerd als "lijst"), enkel wanneer dat
  overzicht de volledige naam of een bijnaam gaf. Een nummer van een lijst
  wordt nooit naar het profiel geschreven.
- **Iemand overslaan op een lijst** (één persoon of een hele post). Logistiek
  werkt op 24UL als logistiek en krijgt daar geen praesidiumshiften voor. Wie
  overgeslagen wordt, telt op die lijst helemaal niet mee: de vakjes niet, en
  ook niet in het gemiddelde, de richtlijn of de bellijst van die lijst, want
  wie de hele dag als logistiek werkt, kan geen praesidiumshiften doen en hoort
  niet als "ondergemiddeld" opgebeld te worden. In het overzicht wordt zo
  iemand vergeleken met het gemiddelde van de lijsten waar hij wel meetelt
  (gemarkeerd met een sterretje). Daarom is het gemiddelde op de shiftenlijsten
  de som van het gemiddelde per lijst: zolang niemand overgeslagen wordt, is dat
  precies het gemiddelde van ieders totaal, en met overgeslagen mensen blijft
  het vergelijkbaar.
- **Iemand voor een deel laten meetellen** (oktober 2026). Overslaan was alles
  of niets, terwijl logistiek op 24UL soms maar een deel van de dag als
  logistiek werkt. Op het tabblad Overslaan staat daarom een percentage voor
  een post of een persoon: 0% is overslaan zoals hierboven, 50% betekent dat
  die lijst voor die persoon half weegt. Van de drie lezingen die op tafel
  lagen, koos de vice die waarin **de shiften én wat van iemand verwacht wordt
  samen krimpen**: wie op 50% zes shiften doet waar het gemiddelde zes is,
  telt er drie tegen een verwachting van drie. Zijn verschil op die lijst
  halveert dus, en wie er nul deed, staat er -3 in plaats van -6. Het voordeel
  is dat 0% precies overslaan is, zodat er één knop is in plaats van twee
  regels die naast elkaar bestaan. Verworpen: enkel de verwachting halveren
  (dan telt elke shift van logistiek volledig en moet ze maar de helft doen)
  en enkel de shiften halveren tegen het volle gemiddelde (dan is 0% strenger
  dan overslaan). In het gemiddelde van de lijst is iemand op 50% een halve
  persoon met zijn shiften zoals ze op de lijst staan, zodat de verschillen
  van iedereen samen nog altijd op nul uitkomen. Wie bestond als
  "overgeslagen", staat in de database op 0% en is niet veranderd.
- **"Geen praesidium" of "geen naam"** (oktober 2026). In een vakje staat niet
  altijd een persoon: "Cultuur", "Onthaal", "Iedereen", "Preasidium",
  "Karchauffeur" zijn een post, een taak of een opmerking. Die wachtten als
  "niet herkend" op een keuze en hielden de waarschuwing op het overzicht open.
  Ze als "geen praesidium" aanduiden klopte niet: dat is voor een persoon buiten
  het praesidium (werkgroep, andere kring), en zo'n shift telt mee als "door
  anderen" en als VTK-shift. "Geen naam" telt daarom voor niemand en ook niet
  mee in de totalen van de lijst; de stand zegt hoeveel vakjes zo wegvielen. Net
  als de andere keuzes kan ze onthouden worden voor de volgende lijsten. Een
  post automatisch herkennen (de naam van een praesidiumpost) is bewust niet
  gedaan: een vakje "Cultuur" kan ook betekenen dat iemand van Cultuur het moet
  vullen, en de vice ziet dat beter dan de parser.
- **Eén vakje met de hand regelen** (oktober 2026). Een lijst zegt niet alles:
  de driver shift op Studentenwelkom ging niet door, de bekers wassen op 24UL
  is eigenlijk een praesidiumshift, en "Jarne" is op dezelfde lijst Jarne P bij
  IT maar Jarne N bij de foto's. In de lade van een lid krijgt daarom elk vakje
  een potlood: het telt dan voor niemand, of voor een ander praesidiumlid. Dat
  is bewust per vakje en niet per naam: de keuze per naam blijft gelden voor
  alle andere vakjes, en een bijnaam onthouden zou de volgende lijst fout
  koppelen. Een vakje dat met de hand geregeld is, blijft ook zichtbaar bij wie
  de naam volgens de lijst is ("naar Jarne N", "telt niet mee"), zodat de vice
  ziet waarom diegene er minder heeft en het kan terugzetten. Er is geen reden
  bij te vullen: het auditlog zegt wie het deed. Een nieuwe export houdt de
  keuze wanneer dezelfde naam met dezelfde taak en hetzelfde uur er nog staat,
  ook als er rijen bijkwamen; is dat vakje niet meer eenduidig terug te
  vinden, dan vervalt de keuze en zegt de toast het, liever dan dat ze op een
  vakje belandt waar ze nooit over ging.
- **Het scherm is een rustig register** (oktober 2026). De eerste versie
  volgde de gewone beheertabel en las als onaf: een lange tabel met kleine
  balkjes, losse meldingen en een lijstpagina die één lange rol formulieren
  was. Op een bord met vier richtingen (een register, een bellijst met
  belstatus, een muur van tegels per post zoals /praesidium, en het rekenblad
  van de vice) koos de vice het register: wat aandacht vraagt in één kaart
  bovenaan, de lijsten als kaarten met hun gemiddelde tegen de richtlijn, en de
  stand als één regel per persoon, al gesplitst in "onder het gemiddelde" en
  "rond of boven", met het verschil als pil. Een regel opent een lade met alles
  van die persoon. Een lijst heeft tabbladen (Namen, Wat telt, Stand,
  Overslaan, Bestand) in plaats van één lange pagina, en een naam kiezen slaat
  meteen op. Bord: https://claude.ai/artifact/Rs89WJ6Pf4b2Kecjkk8Pbs
- **Namen kies je in een keuzelijst waarin je typt** (`SearchPicker`, dezelfde
  vorm als de boekhoudcodekiezer): met tachtig praesidiumleden is de keuzelijst
  van de browser niet te doen. De waarschijnlijke kandidaten ("Jarne" bij twee
  Jarnes) staan als knopjes onder het veld.
- **Een shift bij de eigen post wordt nagekeken** (december 2026). Neemt een
  praesidiumlid op /shift een shift van de eigen post op (Fakbar op een
  Fakbarshift), dan staat er een rood bolletje naast de naam in de lijst, tot
  iemand met `shift.praesidium` die shift in de lade goedkeurt
  (`PraesidiumShiftOwnPostApproval`). Zo'n shift is vaak gewoon werk van de
  eigen post en geen shift voor de kring, en dat ziet de vice beter dan een
  regel. De goedkeuring verandert de telling niet: de shift telt mee zoals elke
  andere, ook zolang het bolletje er staat. Wie er niet mag staan, haal je van
  de shift met de vuilbak ernaast; dat schrapt de inschrijving op /shift zelf
  (ook na de shift), niet enkel in het overzicht. Een eigen post is een post in
  het werkingsjaar van de shift (`Shift.post` tegen `Group.code`). Bestaande
  inschrijvingen kregen geen goedkeuring: ze zijn nooit nagekeken, dus ze staan
  voortaan als "na te kijken".

## Bestuursorgaan

Elke week passeren op het Bestuursorgaan (BO) de budgetten en resultaten van de
posten, als rekenbladen in de map Bestuursorgaan op de gedeelde drive
Praesidium. `/admin/bestuursorgaan` (`lib/bo`) leest die map en toont per post
welke budgetten er al passeerden, of er al een resultaat is, en de bedragen.
Hoe het werkt staat in `docs/bestuursorgaan.md`; dit zijn de keuzes erachter.

- **Enkel Groep 5, en bewust niet de rol admin** (oktober 2026). De cijfers van
  elke post zijn het werk van het dagelijks bestuur. Admin dragen IT en Groep 5
  samen, en dat IT de koppeling opzet, is geen reden om de budgetten van elke
  post te zien. Daarom een eigen rol `bestuursorgaan` aan Groep 5, en een lijst
  `ADMIN_EXCLUDED_PERMISSIONS` die de seed en de sync bij elke start volgen; een
  superadmin ziet het, zoals alles, wel. Een eigen rol laat het beheer het later
  ook los toekennen, aan een penning buiten Groep 5, zonder admin mee te geven.
- **Drive blijft de bron; de site schrijft er niets in.** De posten werken al
  met die mappen en die naamgeving, en het BO leest ze daar. Een tweede plek om
  een budget in te dienen, zou betekenen dat een deel in Drive staat en een deel
  op de site. Wat in Drive fout staat (een naam zonder soort, een map die niet
  gedeeld is), meldt het scherm bij "Na te kijken"; rechtzetten doe je in Drive.
  Enkel een paar beslissingen bewaart de site zelf, omdat ze nergens in Drive
  passen: welke post(en) een naam als "WERKGROEPEN" is, bij welke post een
  bestand hoort als zijn naam het mis heeft, bij welk budget een resultaat
  hoort waarvan de naam op niets lijkt, en dat een resultaat zonder budget
  mocht (zie hieronder).
- **De naam wint van de map.** Een bestand `26-27_Budget_Statix_Ontbijt` in een
  map Resultaten is een budget; het scherm noemt wel waar het stond. De naam
  typt iemand bewust, in welke map iets belandt is een sleepbeweging. Zegt de
  naam het niet (`26-27_Development_ECC`), dan beslist de map.
- **Niemand moet een bestand hernoemen om in het overzicht te staan.** De
  herkenning aanvaardt wat in de map van 26-27 voorkwam: kleine letters, een
  dubbelpunt, de post vóór het soort, `Acti` voor Activiteiten. Een strikte
  regel had een derde van de bestanden gemist, en dan klopt het overzicht net
  voor de posten die het minst op de afspraak letten.
- **Een register, geen momentopname.** Verdwijnt een map of een bestand uit
  Drive, dan blijft het staan met "niet meer in Drive": wat langs het BO
  passeerde, is gebeurd, ook als iemand de map later opruimt.
- **Alles rekent op de datum van de BO, niet op de datum van de activiteit**
  (oktober 2026, op vraag van Groep 5). Een resultaat is open zodra het budget
  op een BO passeerde, en "12 d" betekent twaalf dagen sinds die BO. Eerst
  rekende de site op de datum uit het blok Info van het rekenblad, maar die
  ontbrak bij een groot deel van de budgetten, en een oud sjabloon gaf "8043
  dagen open". De BO-datum is er altijd en zegt wat Groep 5 wil weten: hoe lang
  wachten we al op dit resultaat. De datum uit het rekenblad staat nog ter info
  in het detail. Enkel een budget op een BO die nog moet komen, "komt nog".
- **Eén uitzondering: de herinnering op het dashboard wacht op de activiteit**
  (november 2026). "Nog te brengen resultaten" op /admin toont een open
  resultaat pas vanaf de dag na de activiteit (de datum uit het rekenblad). Een
  budget passeert het BO vóór de activiteit, dus een activiteit in december
  stond er al vanaf september, terwijl er nog niets te brengen viel. Zonder
  datum in het rekenblad blijft de herinnering zoals voordien. Status, "open
  sinds" en alle tellingen blijven op de BO-datum; ook "Mijn budgetten" toont
  zo'n resultaat gewoon als open (`openResults` in `lib/bo/own.ts`).
- **Het lopende werkingsjaar en het vorige.** De resultaten van vorig jaar
  komen nog binnen in de eerste BO's van het nieuwe, en hun budgetten staan in
  de map van vorig jaar. De jaarmap zoekt de site zelf ("2026 - 2027 ..."), zodat
  de 15-juli-wissel geen handwerk vraagt.
- **Het scherm is een verkenner**, zie hieronder. De eerste versie was het
  rustige register van het shiftenoverzicht (één tabel met een kopregel per
  post); dat toonde wat er was, maar je kon niet verder klikken dan het rekenblad
  in Drive, en er stond geen percentage en niets per BO.

## Bestuursorgaan: posten, rollen en categorieën

Na de eerste week met echte bestanden (oktober 2026) bleek "een post" voor het
BO ruimer dan een `Group`. Wat Groep 5 vroeg, en waarom het zo gebouwd is:

- **Het scherm heette "Budgetten & Resultaten"**, in de zijbalk en als titel;
  sinds november 2026 heet het "Resultatenoverzicht", en is "Bestuursorgaan"
  de naam van de mappen per BO (zie "Bestuursorgaan: budgetten op de site").
  "Bestuursorgaan" is de vergadering, niet wat je er komt zoeken. De URL
  (`/admin/bestuursorgaan`), het recht en de rol blijven: een label wijzigen is
  geen reden om bladwijzers en rechten te breken.
- **Groep 5 is vier vakken: Praeses, Vice-praeses, Secretaris en Beheer.** Elk
  dient eigen budgetten in, en één blok "Groep 5" verborg wie wat openliet.
  `26-27_Budget_Vice_LOKO` herkent de site daarom vanzelf; Groep 5 zelf blijft
  kiesbaar voor wat het hele dagelijks bestuur aangaat.
- **Elke jaarwerking is een eigen vak** (Kanweek, Parttime, Halftime,
  Fulltime, Overtime, Duplex, Triplex, Skireis, Studentenwelkom), onder de kop
  Jaarwerkingen, zoals in het rekenblad waarmee Groep 5 dit vroeger bijhield.
  Eén vak "Jaarwerkingen" was eerst gebouwd, maar dan zie je niet welke
  jaarwerking achterloopt. Voor een jaarwerking die er niet bij staat, is er
  "Andere jaarwerking"; `JW_...` en `WG_...` in een naam lezen als het soort,
  met de post erna.
- **Overige** is een vak voor wat niet bij één post hoort ("random", zoals het
  de vraag was).
- **Die zes vakken staan in code** (`BO_EXTRA_POSTS` in `lib/bo/posts.ts`), niet
  als `Group`: ze hebben geen leden, geen pagina en geen werkingsjaar, en
  zouden als groep in elke ledenlijst en elk rechtenscherm opduiken. Een vak en
  een post met dezelfde naam: het vak wint.
- **Een budget kan bij twee posten horen** (`26-27_Budget Cultuur+Onthaal_...`).
  Het staat dan bij elk van beide posten, en telt in elk totaal (het jaar, een
  BO, de lijst) één keer. De site herkent `+`, `&`, `/`, `,` en " en " zelf,
  maar enkel als elk deel een post is; anders vraagt ze het. Een naam als
  `WERKGROEPEN` hangt Groep 5 één keer aan de werkgroepen die meedoen.
- **Een resultaat zonder budget kan mogen.** De grocomeet keurt soms iets
  versneld goed (de 5G-router), en dan komt er nooit een budget op het BO. Bij
  "Na te kijken" kies je dan "Versneld goedgekeurd door de grocomeet" of "Geen
  budget nodig" in plaats van een budget: het resultaat telt als afgerond,
  zonder afwijking (er is niets om mee te vergelijken), en de keuze is
  ongedaan te maken bij Bestanden.
- **De post van één activiteit kan je met de hand wijzigen** ("Post wijzigen"
  in het detail, in beide weergaven), voor alle bestanden van die activiteit.
  Dat wint van de naam; leeg toepassen zet de naam weer in charge.
- **Een post kiezen bij "Na te kijken" geldt standaard enkel voor dat bestand.**
  "2026/09/07 Eetstand Wiskundeweek Begroting" hoort bij Onthaal, maar
  "Eetstand" is daarom geen schrijfwijze van Onthaal. Wie wil dat de naam ook
  voor volgende bestanden geldt (WERKGROEPEN), vinkt dat aan. Eerst was het
  omgekeerd, en dan werd elk volgend bestand met die naam stil bij de verkeerde
  post gezet. De naam die geen post bleek, blijft deel van de activiteit
  ("Eetstand Wiskundeweek").
- **Een nieuwe versie is geen nieuwe activiteit.** `_v2`, `versie 3`, `(1)`,
  `_final` en "Kopie van ..." vallen weg uit de activiteit; de versies staan
  samen onder één activiteit en de laatste (op dezelfde BO de hoogste) telt.
  Zonder dat stond "werkgroepen-feestje" naast "werkgroepen-feestje v2", allebei
  open.
- **Wat er niet hoort, haal je weg met "Niet meetellen"**, per bestand (bij
  Bestanden en bij Na te kijken) of voor een hele activiteit (in de kop van het
  detail). Drive verandert niet en de scan zet het niet terug
  (`BoDocument.hiddenAt`); terugzetten kan onder Instellingen, bij "Niet
  meegeteld". Wegdoen vraagt een bevestiging die zegt wat er verdwijnt,
  terugzetten niet: daar gaat niets bij verloren.
- **Een jaartal anders geschreven is nog altijd 26-27**: `26_27`, `2627`,
  `2026-2027` en `26 - 27` herkent de site, net als een datum vooraan
  (`2026/09/07 Eetstand ... Begroting`) en een streepje waar een underscore
  hoorde (`Statix-Talks`). Dezelfde regel als hierboven: niemand hoeft te
  hernoemen om in het overzicht te staan.
- **Een datum uit het rekenblad die niet bij de BO's past, toont de site niet**
  (meer dan een half jaar voor de eerste BO of 400 dagen na de laatste: een oud
  sjabloon). Een jaar buiten 2000 tot 2100 (een typfout als "5/3/20026") valt
  al bij het lezen weg; dat hield eerst de hele scan tegen.
- **"Na te kijken" staat dicht**, als één regel met de aantallen. Open stond het
  als een lange lijst boven de cijfers, en die kwamen pas na een scroll in
  beeld. De keuzes erin zijn doorzoekbare lijsten (`SearchPicker`,
  `SearchMultiPicker`), geen kale `<select>` van veertig posten.
- **De linkerkolom van de verkenner is één regel per post, per vak** (Groep 5,
  Posten, Werkgroepen, Jaarwerkingen en overige, Niet herkend), met rechts
  "3/4": hoeveel resultaten binnen zijn van wat al voorbij is, in dezelfde
  kleur als het overzicht per post, of een streepje als er nog niets voorbij is. Twee
  regels met een balkje waren te druk; "2 open" alleen zei te weinig, want 2
  van 3 is iets anders dan 2 van 20.
- **De stand is altijd een van vier woorden**: Open, Komt nog, Afgerond, Geen
  budget, elk met een vaste kleur. Wat erbij hoort (hoeveel dagen, de
  afwijking, "via grocomeet") staat als tekst naast de BO-datum. Eerst stonden
  "Open · 16 d", "Op 3 nov", "Via grocomeet", "Afgerond" en "+€ 3,49" allemaal
  als pil in dezelfde kolom, en dat las als een raadsel.
- **Onderaan staat "Resultaten per post"**, gemaakt voor een schermafbeelding
  op de wekelijkse slide waarmee Groep 5 posten aanspreekt. Het volgt het oude
  rekenblad: per post de gepasseerde budgetten, de resultaten, wat mist en het
  percentage in kleur, elke post ook zonder budget, en
  bovenaan de totalen voor VTK en voor de werkgroepen. Alles staat in één
  kader, met de datum en de laatste BO erin, zodat één schermafbeelding volstaat.
- **De kleur van een percentage loopt door**: donkerrood bij 0%, oranje rond
  50%, donkergroen bij 100% (`pctScale` en `.vtk-bo-pct-scale`). Het oude
  rekenblad had drie vaste kleuren (rood onder 50%, oranje onder 100%, groen bij
  100%), en dan stond een post met 9 van 10 resultaten even oranje als een met
  5 van 10. Op de slide las 90% daardoor als slecht, terwijl dat al goed is.
- **De afwijking staat niet in de balk met de cijfers van het jaar.** Een som
  van meevallers en tegenvallers over alle posten zei Groep 5 niets; per
  activiteit en per post staat ze er wel.
- **Hetzelfde bestand in twee BO-mappen is één bestand** (een snelkoppeling): het
  telt op de eerste BO, en het detail zegt waar het ook stond. Behalve wanneer
  het op de ene BO het budget en op een latere het resultaat was: zie
  hieronder.
- **Budget en resultaat in één blad is een budget én een resultaat** (oktober
  2026, Stadsspel van Onthaal). Het sjabloon van de penning heeft een kolom
  Budget en een kolom Resultaat, en een post vult vaak gewoon de tweede in,
  hernoemt het blad tot `Resultaat` en hangt het in een latere BO. De site las
  enkel de huidige naam en zag op BO 3 een resultaat zonder budget, terwijl in
  de map van BO 3 nog `Budget` stond. "De naam wint" geldt nu voor de naam
  zoals ze **in die BO-map** stond: die van de snelkoppeling, die Drive niet
  mee hernoemt. Een blad dat in Budgetten stond en later als resultaat
  terugkomt, was op die eerste BO het budget, ook zonder snelkoppeling (de map
  van een werkgroep). Niemand moet dus een kopie maken om het resultaat in te
  dienen; dezelfde regel als hierboven: niemand hernoemt of kopieert om in het
  overzicht te staan.

## Bestuursorgaan: de post ziet haar eigen budgetten

In oktober 2026 kwam de vraag dat de posten zelf zien welke resultaten ze nog
naar het BO moeten brengen, in plaats van het enkel op de wekelijkse slide te
horen. Gekozen uit drie (een blok op het dashboard, een eigen pagina, of
allebei): allebei.

- **Op het dashboard staat enkel wat nog moet komen** ("Nog te brengen resultaten"):
  activiteit, de BO van het budget, hoe lang al open, en het rekenblad in
  Drive. Daar komt elk praesidiumlid binnen, dus daar ziet een post het zonder
  te zoeken. Zonder open resultaat staat er niets: een groen vinkje dat elke
  dag zegt dat alles in orde is, leert je het blok te negeren.
- **"Mijn budgetten" toont alles van de eigen post**, met de bedragen: elke
  activiteit met haar BO's, budget, resultaat en stand, in dezelfde tabel en
  dezelfde vier woorden als de lijst van Groep 5. Een post en Groep 5 lezen
  over één activiteit dus hetzelfde.
- **Het lidmaatschap beslist, geen recht.** Wie dit werkingsjaar in een post
  zit, ziet die post; niets van een andere. Bij een werkgroep enkel de G3/G4
  (`role = LEAD`, `countsForBo` in `lib/bo/own.ts`): sinds november 2026 zag een
  gewoon lid de budgetten van zijn werkgroep niet meer, omdat de G3/G4 ze naar
  het BO brengt en de werkgroep tientallen leden telt. Een recht zou betekenen
  dat iemand het aan elke post moet hangen, en een post die het niet kreeg,
  ziet dan niet wat ze nog moet brengen. Het zijn haar eigen rekenbladen: ze
  staan al in haar eigen map in Drive. Het overzicht van alle posten blijft
  `bestuursorgaan.manage`, enkel voor Groep 5.
- **Groep 5 krijgt er haar vier vakken bij** (Praeses, Vice-praeses,
  Secretaris, Beheer), maar enkel wanneer er iets in zit. Jaarwerkingen en
  Overige hebben geen leden en staan bij niemand.

## Bestuursorgaan: de stand tegenover de begroting

In november 2026 vroeg Groep 5 om op "Resultaten per post" ook te zien hoe goed
het jaar loopt tegenover de begroting, om sneller te kunnen bijsturen. Elk blad
heeft een regel Begroting; het getal is per activiteit het resultaat min die
regel, of zolang er geen resultaat is het budget min die regel, opgeteld per
post en bovenaan voor Totaal, VTK en Werkgroepen. Plus is beter dan begroot.

- **Het resultaat wint van het budget**: dat is het meest accuraat. Een budget
  telt pas mee zodra zijn BO voorbij is (of het schriftelijk goedgekeurd werd),
  dezelfde activiteiten als de kolom Budgetten; een budget voor een BO die nog
  moet komen, is nog niet goedgekeurd.
- **Een blad zonder regel Begroting telt niet mee**, en het scherm zegt over
  hoeveel van de budgetten het getal gaat ("22 van 27"). Een lege regel als 0
  lezen zou elk zo'n budget volledig als afwijking tellen.
- **Elke activiteit telt apart, ook bij een potje.** Een potje (meer uitgaven op
  één begrotingslijn) hoort in één blad; een post die het over vier bladen
  verdeelt met telkens de hele begroting erin, doet het verkeerd, en dat
  corrigeert het overzicht niet.
- **Komt een potje terug met dezelfde naam, dan telt enkel het meest recente
  blad.** Een potje als IT Nieuw Materiaal (begroting -500) kan na zijn
  resultaat opnieuw een budget krijgen. Dat blad is dezelfde activiteit en
  draagt de stand van het hele potje, dus tellen we het niet naast het oude
  resultaat. Zodra de BO van dat nieuwe budget voorbij is, staat de activiteit
  weer open, wacht ze op een eigen resultaat, en rekent "open sinds" vanaf die
  BO; het oude resultaat blijft bij de bestanden staan. Een nieuw budget voor
  een BO die nog moet komen, verandert niets, net zoals elders.
- **Bij een activiteit met een andere kring telt enkel het deel van VTK**
  (november 2026). Het blad staat er met het volle bedrag in, en het blok
  "Organisatie / Verdeling" zegt hoeveel VTK draagt; de regel Begroting is
  enkel het deel van VTK. HalloweenParty (BO 9, 26-27) stond op -512,27 met
  20% voor VTK en een begroting van -200, en de site meldde "€ 312,27
  slechter dan de begroting" terwijl VTK -102,45 draagt. Budget, resultaat en
  afwijking blijven het volle bedrag, zoals in het blad; tegenover de
  begroting staat het deel van VTK (`vtkPartCents` in `lib/bo/share.ts`, en
  `vtkShareOf` in de budgeteditor), ook in "budget erboven" en in een potje.
- Op een telefoon wijkt de kolom Missend (budgetten min resultaten), zodat de
  naam van de post plaats houdt.
- **Een activiteit kan buiten de begroting staan en toch meetellen.** Sommige
  budgetten horen niet in de stand: Studentenwelkom betaalt de stad, en een
  blad dat nog maar half is (de cultuurreis) trekt het getal scheef. "Niet
  meetellen" vraagt daarom hoe: "Enkel niet in de begroting" (met een reden)
  houdt de activiteit in budgetten, resultaten en percentage, maar laat ze
  weg uit het bedrag; "Helemaal niet meetellen" is het oude gedrag voor een
  kopie of een oude versie. De eerste keuze staat bovenaan, omdat ze het
  minst wegneemt. Welke er buiten staan, staat onder Instellingen en onder
  "Resultaten per post", met de reden; terugzetten kan daar en in het detail,
  zodra het blad klopt.
- **De stand tegenover de begroting kan uit, met een schakelaar boven het kader**
  (november 2026, `BoSummaryToggle.tsx`). Beheer zet het kader op een slide
  voor het BO, en die bedragen horen daar niet altijd bij. "Zonder begroting"
  verbergt de kolom, de regel onder elk kerncijfer en de uitleg erover; de rest
  blijft gelijk. De schakelaar staat buiten het kader, zodat hij niet mee op de
  schermafbeelding komt, en elke keer staat hij opnieuw op "met begroting": wie
  niet weet dat hij er is, ziet zo alles.

## Bestuursorgaan: potjes

Een potje is een deelbudget waaruit een post door het jaar koopt
(shiftersvoorzieningen, nieuw materiaal). In november 2026 vroeg Groep 5 om ze
te kunnen aanduiden, omdat ze in het overzicht scheef liepen: een potje bleef
"Open" staan terwijl er nog geen resultaat hoort, en een tussentijds resultaat
van een paar tientjes telde in de stand tegenover de begroting als een
activiteit die honderden euro beter deed dan begroot.

- **Twee manieren**: de knop "Potje" in het detail van een activiteit
  (`BoDocument.potAt`, voor al haar bestanden, terug te zetten met dezelfde
  knop), of de naam: `26-27_Deelbudget_POST_ACTIVITEIT` (en `Deelresultaat`).
  Die naamgeving stelde Groep 5 zelf voor; een potje door zijn naam heeft
  geen knop, de naam beslist.
- **Een potje wacht niet op een resultaat.** Het heeft een eigen stand,
  "Potje", en telt niet bij open of afgerond (dus ook niet in het percentage
  of de herinnering op het dashboard). Het blijft wel in het overzicht van de
  post staan, met een tussentijds resultaat erbij als dat er is.
- **In de stand tegenover de begroting telt het begrote bedrag**, niet het
  budget en niet een tussentijds resultaat: zolang een potje loopt, zegt dat
  niets over wat er tegen het eind van het jaar nog uit gaat. Zo staat een
  potje op 0 tegenover de begroting, en telt het mee in "over hoeveel
  budgetten". Een blad zonder regel Begroting telt, zoals elk blad, niet mee.
- Een resultaat zonder budget wordt nooit een potje, ook niet als het
  `Deelresultaat` heet: dat blijft iets om na te kijken.

## Bestuursorgaan: de verkenner

Op een bord met het register en vijf richtingen (een lijst met formulieren zoals
Odoo, een cockpit met kerncijfers en grafieken, een pijplijn met kaarten, een
matrix van posten tegen BO's, en een verkenner met drie panelen) koos Groep 5 de
verkenner. De vraag was "een beetje als Odoo, dat je echt kan doorklikken", en
"des te meer info, des te beter". Bord:
https://claude.ai/artifact/VpxcbRLcNKHuuaxpYKnejB

- **Drie panelen, zoals een mailprogramma**: links Posten, BO's of Open, in het
  midden de activiteiten van wat links gekozen is, rechts alles over één
  activiteit. Je verliest nooit waar je zat, en springt met één klik van de ene
  post naar de andere. Zonder gekozen activiteit toont het rechterpaneel de
  cijfers van de post of de BO, zodat het nooit leeg staat.
- **Het percentage per post telt enkel wat voorbij is.** "7/9 · 78%" betekent:
  van de negen budgetten die al op een BO passeerden, hebben er zeven een
  resultaat. Een budget voor een BO die nog komt, drukt het percentage niet.
- **Open is een eigen tab, ingedeeld naar hoe lang het al duurt** sinds de BO
  van het budget: minder dan twee weken, twee tot vier, een tot twee maanden,
  langer, en schriftelijk goedgekeurd (zonder BO-datum). Een
  achterstand van drie dagen is geen probleem, een van drie maanden wel; een
  lijst zonder die indeling maakt ze even zwaar.
- **Per activiteit de posten uit het rekenblad** (Zaal, Drank, Inkom), budget en
  resultaat naast elkaar, met het verschil per post. Een afwijking van € 200 zegt
  weinig zonder te zien of ze uit de drank of uit de zaal komt.
- **De keuze staat in de URL** (`?post=`, `?bo=`, `?activiteit=`), maar een klik
  gaat niet langs de server: het hele jaar komt bij het laden mee, en de
  verkenner zet enkel de URL (`history.pushState`). Zo is een link naar één
  activiteit te delen, werkt de terugknop, en voelt doorklikken als bladeren.
- **In de kolom van 900 px**, zonder uitzondering zoals de uitleendienst: 200 +
  270 + de rest past, en het bord toonde dat de volle breedte niets toevoegde
  wat de keuze veranderde. Wordt de kolom smaller dan 760 px, dan staat er één
  paneel tegelijk met een terugknop; dat beslist een containerquery op de
  verkenner, niet de breedte van het scherm.
- **De lijst staat er als tweede weergave naast** (richting A van het bord,
  `BoList.tsx`): zoals Odoo een lijst die je groepeert op post, BO, stand of
  maand, met per groep het aantal, het percentage en de sommen, en achter elke
  rij een formulier met slimme knoppen, een statusbalk, tabbladen en een
  logboek. Groep 5 wilde allebei: de verkenner om rond te kijken, de lijst om
  over het hele jaar heen te tellen en te vergelijken. Beide lezen dezelfde
  URL (`?post=`, `?bo=`, `?activiteit=`), dus een gedeelde link komt in elke
  weergave op dezelfde plek uit, en wat ze tonen over één activiteit
  (bedragen, tijdlijn, bestanden) komt uit dezelfde componenten
  (`BoParts.tsx`).
- **Welke weergave iemand verkiest, wordt per account onthouden**
  (`UserViewPreference`), niet per browser zoals de ingeklapte zijbalk: die
  hangt af van de schermgrootte, dit van hoe iemand werkt. Wie nog niets koos,
  krijgt de verkenner. Wisselen meldt zich niet met een toast: de weergave
  wisselt zichtbaar, en enkel een mislukte bewaring krijgt een melding.

## Bestuursorgaan: budgetten op de site

Op een BO gaat veel tijd naar controles die een machine kan doen: werken de
links, kloppen de prijzen, is de BTW juist toegepast, kloppen de sommen, komen
de percentages op 100 %. In november 2026 bekeken we BO 12 (13 budgetten, 3
resultaten) op een bord met hoe dat op de site zou gaan
(https://claude.ai/artifact/Ug2f5LKzJ4ALofmuuCBSBv), en daarna is de eerste
stap gebouwd. Hoe het werkt staat in `docs/bestuursorgaan.md` ("Budgetten op de
site").

- **Een proef naast Drive, geen vervanging** (november 2026, op vraag van IT:
  "we zijn nog niet zeker of we gaan overstappen"). "Drive blijft de bron"
  hierboven geldt nog: het BO, de verkenner, de lijst, "Mijn budgetten" en het
  dashboard lezen enkel de BO-map. Een post die de proef doet, stelt haar budget
  op de site op en downloadt het als rekenblad voor de map Budgetten; de scan
  leest dat zoals elk blad. Zo kan de kring proberen zonder dat er een tweede
  plek ontstaat waar het BO moet gaan kijken.
- **Groep 5 kiest wie meedoet.** Groep 5 zelf altijd, een andere post pas als ze
  aangevinkt is bij de instellingen. Wie niet meedoet, ziet niets nieuws: een
  knop "Nieuw budget" voor elke post zou zeggen dat dit de nieuwe werkwijze is.
- **Een rekenblad zonder formules, geen formulier.** Naam, aantal en prijs typ
  je in de cel, met Enter naar de volgende regel; wat de site rekent, staat
  zonder vlak en is niet te typen. Bron, BTW, Flesserke en opmerking staan in
  een paneel achter het potlood. Het bord toonde ook gestructureerde regels die
  openklappen; die vroegen een klik per regel om iets te typen, en dat is
  precies wat een post in Sheets niet hoeft.
- **De kop scrolt mee, zoals het evenementenformulier**: naam, totaal, verschil
  met de begroting, "Bewaard om ..." en de download. Bewaren gebeurt vanzelf,
  een halve seconde na elke wijziging, zoals in Sheets.
- **BTW per regel: incl. of excl., en het tarief van het product.** Niemand
  typt nog een BTW-formule. De site rekent excl. × (1 + tarief van de post),
  zoals Bedrijvenrelaties (`=1.85/1.06`), IT (`=(119/1.21)*1.105`) en Cultuur
  (`=SUM(...)*1.21`) het met de hand deden. Enkel die drie tarieven zijn
  gekend; de andere vult Beheer in, en tot dan telt elke prijs zoals ingetypt.
  Open: geldt 21 % van Cultuur ook op een product met 6 %?
- **Percentages per verdeling, niet over alles samen.** Een rest-regel (water
  op een cantus) en een mix (Mimosa) zijn eigen begrippen. Zo klopt Live
  Cantus met 89,25 %, FIESTA I met 200 % en PeMe met 114 %.
- **Live prijzen bij Collect&Go, op vraag.** De site leest de productpagina
  zoals een browser, met een eerlijke user-agent, en vergelijkt met de regel.
  Er is geen openbare prijs-API (de productsearch van colruyt.be vraagt een
  sleutel) en Colruyt weert bots; lukt het niet, dan zegt de editor dat en
  bevestigt de post de prijs met datum. Bewust op vraag en niet elke nacht voor
  elk budget: een paar pagina's wanneer een post erom vraagt, valt niet op, een
  nachtelijke ronde over alles wel. Groep 5 kan het uitzetten.
- **Een bron per regel, niet enkel een link.** Ruim een derde van de regels in
  BO 12 had geen link, vaak terecht (huur, offerte, servicekost). Daarom kiest
  elke regel een soort bron: webshop, Collect&Go, offerte, Flesserke of vaste
  afspraak met reden, of de prijs van de zaal.
- **Locaties, BTW per post en de Collect&Go-servicekost staan één keer**, bij
  de instellingen van Groep 5, in plaats van in elk blad. In de code staat geen
  tarief, geen zaal en geen prijs als standaard, behalve de servicekost (6,95)
  en de sangria zonder prijs van de zaal (1,95), allebei aan te passen.
- **Flesserke telt mee als kost**, zoals Heverlicht het deed, met een
  schakelaar bij de instellingen. Open: hoort dat zo?
- **Een budget op de site staat onder de tabel van "Mijn budgetten"**, in een
  eigen blok "Op de site (proef)". Bovenaan blijft wat in Drive staat, met de
  uitleg van voordien; in die tabel is de stand altijd een van vier woorden.
- **Nog niet gebouwd**: de wachtrij voor de GM, de BO-modus, het resultaat naast
  het budget, de begroting uit één bron, en de site-budgetten in de verkenner.
  Klein of groot bleek in BO 12 niet aan het bedrag te hangen (Live Cantus
  −1.167 was klein, Poolavond −144 groot), maar aan of er iets te bespreken
  viel; dat beslist de GM.

### Budgetten op de site: tweede ronde (november 2026)

Na de eerste stap zijn alle 209 bladen van 26-27 naast de site gelegd; de
telling staat in `docs/bestuursorgaan.md` ("Wat de 209 bladen van 26-27
vroegen").

- **Maken en nakijken zijn twee weergaven, geen twee schermen.** Wie een budget
  opstelt, heeft cellen, knoppen en panelen nodig; wie het nakijkt (de GM, het
  BO, een andere kring) wil alles op één blad zien en niets kunnen aanraken. Eén
  schakelaar in de kop, dezelfde URL, en `?weergave=nakijken` voor wie van
  buitenaf komt. In Nakijken staat per regel de som uitgeschreven en de bron met
  de stand van de prijscontrole: dat is precies wat op het BO nu mondeling
  gevraagd wordt.
- **Berekeningen in een cel, maar geen rekenblad.** 67 bladen hadden een losse
  som in een cel en 96 verwezen naar een eigen parameter; zonder dat moest een
  post buiten de site rekenen en zag niemand nog waar "0,6975" vandaan kwam.
  Verwijzen naar een andere regel en ALS() kunnen bewust niet: daar gingen de
  bladen stuk (een som die een rij mist, een percentage dat over twee secties
  heen telt), en dat was de reden om van de bladen weg te willen.
- **Een leeg resultaat is "nog niet ingevuld", geen nul.** Zo is een
  tussentijds resultaat gewoon een resultaat dat nog niet af is, en zegt de site
  hoeveel regels nog ontbreken in plaats van een te goed totaal te tonen.
- **Een potje is een lijn uit de begroting, geen eigen ding.** Twee budgetten
  die dezelfde lijn kiezen, horen samen; er is niets om aan te maken of te
  beheren. De begroting komt uit het rekenblad van Beheer, opgeladen bij de
  instellingen: geen lijn en geen bedrag in de code. Een budget houdt het
  bedrag dat het overnam, ook wanneer de begroting later vervangen wordt.
- **Een deellink is een geheim in de URL, zonder account.** De vraag kwam van
  twee kanten: een kring waarmee samengewerkt wordt en die niet in de admin
  kan, en de slides van het BO. Twee links, bekijken en aanpassen, elk
  intrekbaar; een link geeft toegang tot één budget en tot niets anders, en
  verwijderen of delen blijft bij de post. Geen inlog voor de andere kring:
  dat vroeg een account per persoon voor iets wat één avond duurt.
- **Mappen per BO, zoals Drive.** De verkenner en de lijst groeperen op post
  en stand; wie een budget zoekt, weet meestal op welke BO het passeerde. De
  mappen tonen de bladen uit Drive en de budgetten op de site door elkaar, met
  erbij waar een bestand staat. Een post ziet enkel haar eigen bestanden: de
  regel "een post ziet enkel haar eigen budgetten" geldt hier ook.
- **Prijzen: automatisch bij de vijf meest gebruikte winkels, ook waar dat
  een echte browser vraagt.** bol.com, Partywinkel en Action weigeren alles wat
  geen browser is. De kring wilde geen tussenstap voor wie een budget maakt
  (geen extensie, geen klik per product), dus opent een Chromium in een eigen
  container die pagina's, op vraag en traag (`docs/bestuursorgaan.md`, "De
  prijsbrowser"). De grens: een gewone browser die een openbare productpagina
  laadt, niets dat een captcha oplost of zich voordoet als iets anders. Colruyt
  heeft een prijs per winkel: Groep 5 stelt de postcode in van de winkel waar
  de kring koopt, zodat de prijs die van die winkel is en niet een gemiddelde.
  Helloprint en Drukzo geven de prijs excl. BTW, en zo neemt de site ze over.

- **Na de eerste dag met echte bladen (13 november 2026) vroeg Groep 5 dit:**
  - *Geen lijst "Aandachtspunten" in Nakijken.* Ze herhaalde wat al bij de regel
    stond, en met overgenomen bladen was ze langer dan het budget.
  - *Vaste prijzen.* De huur en de drank van een zaal zijn elk jaar dezelfde,
    zonder offerte per activiteit. "Geen bron" bij elk budget is dan lawaai, en
    wie lawaai ziet, leest de echte vragen niet meer. Groep 5 houdt een lijst
    bij; een regel met die omschrijving en die prijs vraagt geen bron.
  - *Prijzen vanzelf, om de vier uur, tot het budget vastligt.* Een knop die
    enkel in Maken stond, drukte wie nakijkt nooit in. Vier uur is de afweging
    tussen een verse prijs op het BO en een winkel die niet bestookt wordt;
    honderd kijkers tegelijk zijn één aanvraag. Na het BO verandert een budget
    niet meer, dus ook zijn prijzen niet.
  - *Bron en controle als twee kolommen, de controle als icoon (14 november
    2026).* De kolom "Bron en controle" zette per regel een link met pijltje,
    een zin en een omkaderde knop naast elkaar, en las als een muur van
    "Collect&Go ↗ wordt vanzelf nagekeken [Zelf nagekeken]". Vier richtingen
    zijn bekeken (icoon, twee kolommen met een woord, enkel wat scheelt, per
    winkel gegroepeerd); gekozen is het icoon, met de uitleg in de tooltip,
    zoals de rij-acties elders in de admin. Wat aandacht vraagt, blijft een
    zichtbaar woord.
  - *De budgetten van het eerstvolgende BO ook zonder bezoek (14 november
    2026).* Wachten tot iemand een budget opent, betekende dat de GM een budget
    opende waarvan de helft nog "wordt vanzelf nagekeken" zei. De server kijkt
    dus om de vier uur de niet-ingediende budgetten na met een BO-datum tot en
    met het eerstvolgende BO in Drive. Budgetten voor een later BO wachten nog
    op een bezoek: die zijn nog in opbouw, en hun prijs is tegen het BO toch
    weer vier uur oud.
  - *Zelf nagekeken, met naam en uur.* Een link naar een frituur kan de site
    niet lezen. Dan zegt een mens dat hij keek, en staat erbij wie en wanneer:
    zonder naam is "nagekeken" een vinkje dat niemand hoeft te verantwoorden.
    De naam komt van de server.
  - *Het totaal onder de regels*, zoals in het blad: boven de regels moest je
    geloven dat ze ertoe optellen.
  - *Negatief is een min in het rood.* Uitgaven stonden als een positief getal
    onder een kop "Uitgaven", en in een tabel zonder die kop las een kost als
    een inkomst.
  - *De link in de tabel.* Het potlood openen voor elke link was de traagste
    stap van een budget overtypen.
  - *Vrije secties.* De soorten (kosten, kosten per persoon, inkomsten) zeggen
    hoe er gerekend wordt, niet hoe een budget ingedeeld moet zijn.
  - *Geen gekleurde rand links van een blok.* Dat patroon staat elders op de
    site als accent op een uitgelichte kaart; hier stond het op elk bericht, en
    las het als een sjabloon. In de budgetten is het weg.
  - *Namen.* "Mappen per BO" werd "Bestuursorgaan" en "Budgetten & Resultaten"
    werd "Resultatenoverzicht"; de instellingen voor budgetten hangen onder
    Bestuursorgaan. De URL's en het recht blijven.
  - *Eén rij per activiteit in een map.* Na "Bladen van deze BO op de site
    zetten" stond alles dubbel: het blad in Drive en het budget op de site. Nu
    is dat één rij met twee links.
  - *De proef is dicht.* Een post die niet aangevinkt is, ziet niets van de
    site, ook niet wat Groep 5 voor haar overnam.

- **Bestaande rekenbladen overnemen, als uitkomst en niet als berekening.**
  Om te beslissen of de kring wil overstappen, moet ze de site zien met wat al
  passeerde. Een blad komt binnen met dezelfde regels en hetzelfde totaal, maar
  een variabele regel is op de site het aantal eenheden tegen de prijs: de
  formule naspelen zou bij de helft van de bladen een ander bedrag geven dan wat
  het BO goedkeurde, en dan vertrouwt niemand de import. Waar de regels niet op
  het totaal uitkomen, neemt de site enkel het overzicht en zegt ze dat. Een
  import raakt nooit een budget dat op de site zelf opgesteld is.

### Budgetten op de site: één blad, zoals het rekenblad (14 november 2026)

De nakijkweergave vond de gebruiker onoverzichtelijk, en het rekenblad van
voordien duidelijker: bovenaan een Overzicht met per sectie Budget en Resultaat,
ernaast de Parameters, en daaronder elke sectie als band met een totaalrij.
Vier richtingen zijn bekeken op een bord
(https://claude.ai/artifact/XUsYV9fGnVGKJr9NRt2Q66): A overzicht en parameters
bovenaan, B één doorlopende afrekening, C een overzicht dat openklapt, D het
rekenblad met raster. Gekozen is A.

- **Maken en Nakijken zijn één blad.** De schakelaar is weg, en
  `?weergave=nakijken` ook. Wie maakt, ziet bij elke regel meteen de bron en de
  controle; wie nakijkt, kan een prijs verbeteren in dezelfde cel. Twee
  weergaven van hetzelfde budget betekende dat een post nooit zag wat de GM zag.
  Wie niet mag wijzigen, krijgt hetzelfde blad met tekst in plaats van cellen.
  Dit vervangt "Maken en nakijken zijn twee weergaven" hierboven.
- **Overzicht en Parameters naast elkaar, bovenaan.** Zoals het blad: eerst waar
  het geld heen gaat (elke sectie, de sommen, de begroting), dan waarmee
  gerekend wordt. Het navy blok met de bedragen is weg: een donkere kaart in een
  lichte admin, en het herhaalde wat in de kop stond. Het totaal staat in de
  meescrollende kop pas wanneer het overzicht uit beeld is.
- **Geen sectie "Nog na te kijken voor het BO"** (expliciet gevraagd). Wat
  scheelt, staat bij de regel, onder de sectie of onder het veld; het overzicht
  telt per sectie "N open", en de kop zegt hoeveel er in totaal openstaan met
  een klik naar het eerste.
- **De knop "Prijzen opnieuw ophalen" is terug**, naast het vanzelf nakijken om
  de vier uur. Wie een prijs net aanpaste bij de winkel of een budget voor het
  BO nog eens wil nakijken, wil niet wachten. De knop vraagt elke winkel vers,
  dus hoogstens om de twee minuten per budget: tien kliks na elkaar zijn anders
  tien bezoeken per product. Niet meer eens het budget vastligt, zoals de ronde.
- **De stand van de prijzen staat apart boven de secties**, geteld met dezelfde
  iconen als de kolom Controle, met wanneer de laatste ronde liep en vanaf
  wanneer de volgende kan. Zo zie je zonder door de regels te scrollen of er
  iets gewijzigd is of een winkel niet antwoordde.
- **Een logboek van elke prijscontrole** (/admin/bestuursorgaan/prijzen, enkel
  Groep 5, zestig dagen). Zonder logboek was "geen antwoord" bij een regel niet
  na te gaan: lag het aan de winkel, aan de prijsbrowser, of liep de ronde niet?
  Ook een antwoord uit het geheugen staat erin, met de reden waarom de site
  vroeg. De link staat bij de instellingen en in het blok van elk budget.

## Bestuursorgaan: aanwezigheden

In november 2026 kwam de telling van wie er op het BO was op de site
(`/admin/apps/aanwezigheden`), uit de kleuren in de verslagen. De keuzes:

- **IT en Groep 5, verder niemand.** Anders dan de budgetten zit dit wel in de
  rol admin (`bestuursorgaan.attendance`): wie er op een vergadering zat, is
  geen cijfer van een post, en IT hield de telling al bij. Een post ziet haar
  eigen aanwezigheid hier niet.
- **Onder Apps, niet onder Bestuursorgaan.** Die module is van Groep 5 en de
  posten (budgetten); de aanwezigheden zijn een hulpmiddel ernaast.
- **De aanwezigheidsgraad is aanwezig op wie ingekleurd was**: aanwezig gedeeld
  door aanwezig, verontschuldigd en afwezig. Verontschuldigd telt dus als
  niet aanwezig, en staat er apart naast ("aanwezig of verontschuldigd"). Een
  BO waarop iemand niet op de lijst stond, telt voor die persoon niet.
- **Op te volgen** is wie drie keer of meer onverwittigd afwezig was, of de
  laatste twee BO's na elkaar. Dat is een eerste voorstel; verander de drempel
  in `buildAttendance` als Groep 5 een andere wil.
- **De site schrijft niets in Drive.** Een fout in een verslag (een naam niet
  ingekleurd, een tikfout) pas je daar aan; de volgende scan neemt het over.

## Nieuwe evenementen in Discord

Op /admin/kalender/discord hangt de kring Discord-webhooks aan de kalender. Een
nieuw evenement verschijnt daar vanzelf, als **VTK Kalender** met het schild
(`vtk-discord-avatar.png`: het schild kleiner en gecentreerd op wit, want
Discord knipt een avatar rond en het gewone schild verloor zo zijn hoeken), in
één embed in het geel van de site met de banner
groot eronder. Logica in `apps/web/lib/discord`, het bericht zelf in
`eventMessage.ts`.

- **Ten vroegste twee weken op voorhand.** Een evenement van over twee maanden
  zegt in het kanaal nog niemand iets, en tegen dat het eraan komt, is het
  bericht weggescrold. Het vertrekt dus wanneer het binnen de twee weken voor
  zijn start komt, ook wanneer het al lang online staat; wat binnen die twee
  weken gepubliceerd wordt, vertrekt meteen. De worker neemt dat elke vijf
  minuten op, het beheer toont zo'n evenement als "Gepland" met de datum.
- **Enkel met een eigen banner.** Een post zonder affiche is een grijs blok tekst
  tussen de berichten. Een evenement dat zonder banner gepubliceerd wordt, wacht
  dus, en verschijnt zodra de banner er later bij komt. Het beheer zegt bij zo'n
  evenement "Wacht op banner", zodat niemand denkt dat de koppeling stuk is.
- **Eén keer per kanaal, wat er daarna ook verandert.** Een betere beschrijving,
  een andere banner of een verschoven uur post niets opnieuw: een kanaal waar
  hetzelfde evenement drie keer in staat, leest niemand nog. De rij in
  `DiscordWebhookPost` is de claim, met een unieke sleutel op (kanaal,
  evenement). Bij twijfel liever geen bericht dan twee: enkel wanneer Discord
  zelf antwoordde dat er niets gepost is (429, 5xx), probeert de worker opnieuw;
  een time-out kan een bericht zijn dat wel aankwam, en dat blijft staan als
  mislukt met de vraag om in Discord te kijken.
- **Niet wat al klaarlag voor de webhook bestond.** Een evenement wordt "nieuw"
  voor Discord bij het publiceren, of twee weken voor de start als dat later is
  (`discordDueAt`). Lag dat moment voor de webhook erbij kwam of weer aangezet
  werd (`autoSince`), dan post je het met de hand vanuit dezelfde pagina; ook
  zonder eigen banner, dan met de standaardfoto van het thema. Zo gooit een
  nieuwe webhook niet alles van de komende twee weken in één klap in het kanaal,
  terwijl wat later begint wel vanzelf volgt.
- **Meteen na het bewaren, met de worker als vangnet.** De bewaaractie post via
  `after()`, zodat Discord het bewaren niet ophoudt; de background-worker haalt
  elke vijf minuten in wat daar niet vertrok.
- **De knoppen tellen kliks**: "Meer info" en de inschrijf- of ticketlink lopen
  via `/api/discord/klik/<post>/<knop>`. Een browser telt per knop één keer (een
  cookie op het pad van die ene post, zonder identiteit), en linkvoorbeelden van
  bots tellen niet. Zo benadert het getal hoeveel mensen klikten, en dat is wat
  de vraag was: levert dit iets op? De bestemming wordt bij elke klik opnieuw
  opgezocht, zodat een ticketverkoop die later een andere slug kreeg niet op een
  404 uitkomt.
- **De tweede knop volgt de eventpagina**: eerst de eigen ticketverkoop, dan het
  formulier, dan de externe link (`lib/calendar/signupLink.ts`, gedeeld met de
  herinneringsmail). Het tijdstip staat als Discord-tijdstempel, zodat Discord
  het toont in de taal en tijdzone van wie leest, met "over 3 dagen" erbij.
- **Voor wie alle evenementen beheert** (`calendar.manageAll`), zoals de
  categorieën: een webhook post elk evenement van elke post, en de URL is een
  geheim waarmee je onder de naam van de kring in een kanaal schrijft. Ze verlaat
  de server nooit; het beheer toont enkel het kanaal. Een beschrijving die een
  lid schreef, pingt nooit `@everyone` (`allowed_mentions` is leeg).

## Een herinnering per mail de dag voor een evenement

Wie interesse aanduidt in een evenement én de mailinglijst **Evenementen** aan
heeft in zijn account, krijgt de dag ervoor om **12u** een mail. Regels in
`apps/web/lib/calendar/interestReminder.ts`, de mail in
`interestReminderMail.ts`, voorvertoning op /admin/it/flows.

- **12u de dag ervoor**, en niet 24 uur vooraf zoals de push: een vast uur
  waarop je de mail leest en nog iets kan regelen (een ticket, je avond
  vrijhouden). Om middernacht of om 7u verdwijnt ze onder de rest.
- **De lijst Evenementen is de schakelaar**, geen nieuw vinkje. Dat was de
  vraag: wie Evenementen aan heeft, krijgt dit. De uitleg bij de mailinglijsten
  op /account zegt het er nu bij. Een uitschrijving via een mail
  (`mailUnsubscribedAt`) geldt ook hier, zoals voor elke lijstmail. De
  studiebevestiging telt hier niet: het is post over iets dat het lid zelf
  aanduidde, geen bulkmail naar studenten.
- **Eén mail per lid per dag**, met al zijn evenementen van morgen erin; drie
  sterren geven geen drie mails. Bij een reeks momenten telt de dag van het
  moment dat het lid aanduidde.
- **Wie pas na 12u interesse aanduidt, krijgt niets meer**: die besliste net
  zelf, en een herinnering vijf minuten later is ruis.
- **De uitschrijfknop zet de lijst Evenementen uit in het profiel**, zonder
  login, via een ondertekende link (`lib/mailUnsubscribe.ts`) die niet vervalt.
  De pagina vraagt eerst een klik: mailscanners van de universiteit openen elke
  link in een mail, en een link die bij openen al uitschrijft, schrijft iedereen
  uit. De mail draagt daarnaast `List-Unsubscribe` met one-click (RFC 8058),
  zodat Gmail en Outlook hun eigen knop tonen; die post rechtstreeks naar
  `/api/mail/uitschrijven`, en een scanner post niet. Uitschrijven gaat meteen
  naar Brevo, net als het vinkje op /account, en `/uitschrijven` staat open
  tijdens de onboarding- en studiebevestigingsgate.

## Een mail wanneer de ticketverkoop of de inschrijvingen opengaan

November 2026. Wie interesse aanduidt in een evenement, wil weten wanneer hij
een ticket kan kopen of zich kan inschrijven, en niet pas de dag ervoor horen
dat het uitverkocht is. Regels in `apps/web/lib/calendar/signupOpened.ts`, de
verzender in `signupOpenedMailer.ts` (achtergrondworker, elke vijf minuten), de
mail in `signupOpenedMail.ts`, voorvertoning op /admin/it/flows.

- **Dezelfde schakelaar als de herinnering**: de mailinglijst Evenementen, en
  een uitschrijving via een mail geldt ook hier. Interesse alleen is geen
  toestemming voor mail.
- **Drie manieren om binnen te geraken**, elk één keer per lid: een
  ticketverkoop van VTK bij het evenement, het formulier bij het evenement, en
  de externe link, maar die laatste enkel met "deze link opent de inschrijvingen"
  aangevinkt (`registrationNewsAt`, hetzelfde vinkje als het nieuws op de
  homepage). Een link zonder dat vinkje is meestal een Facebook-event, en dan
  gaat er niets open. Een externe link toevoegen zonder vinkje stuurt dus geen
  mail.
- **Elke ticketverkoop apart.** De tweede wave van Galabal is een eigen
  bericht; wie interesse had, wil ook die weten.
- **Wie in de voorverkoop zit, krijgt de mail bij de start van de
  voorverkoop**, en bij de publieke start geen tweede. Dezelfde regel als de
  shop (`inPresaleAudience`): praesidiumposten, ereleden, vaste medewerkers en
  de groepen die de beheerder erbij zette, elk volgens de vinkjes van die
  verkoop. De private voorverkooplink telt niet: die hangt aan een cookie in een
  browser, niet aan een account; wie zo binnen mag, krijgt de mail bij de
  publieke start.
- **Enkel wie al interesse had voor het openging.** Wie pas daarna op de ster
  klikt, zag de knop al staan.
- **Gemist is gemist na 24 uur**, of zodra het evenement begint of de verkoop
  sluit. Lag de worker even plat, dan vertrekt de mail nog; een verkoop die al
  dagen loopt, levert na een deploy geen golf mails op.
- **Eén mail per lid per ronde**, met alles wat voor hem openging. Welke mails
  vertrokken, staat in `CalendarEventSignupMail`: de rij is ook de claim, zodat
  twee containers niet allebei versturen.
- **Een alumnus zonder account** (`CalendarEventGuestInterest`) krijgt deze mail
  niet: die gaf geen toestemming om gemaild te worden.

## Commu-aanvraag

Oktober 2026. Posten meldden hun evenementen bij communicatie aan met een Google
Form ("Evenementen form x Acti-script") met de tekstjes in een losse Google
Sheet. Dat is nu een formulier op de site met een overzicht voor commu op
/admin/commu-aanvragen.

- **Een gewoon formulier, geen eigen model.** De aanvraag is een formulier uit
  de formulierenmodule (slug `commu-aanvraag`, aangemaakt met
  `npm run forms:commu`). Commu past de vragen zelf aan in de formulierbouwer;
  de site kent enkel de vaste veldcodes die het overzicht leest. Welk formulier
  het is, staat in de instelling `communicatie.requestForm`.
- **Een evenement kies je uit de kalender, maar het hoeft niet.** De megafoon bij
  een evenement in /admin/kalender en op /admin/commu-aanvragen opent het
  formulier met dat evenement ingevuld, en daarmee ook de naam, de datum, de uren,
  de locatie en de post. Leeg laten en alles zelf invullen kan nog, voor wat
  (nog) niet in de kalender staat. Hangt een aanvraag aan een evenement, dan
  volgt ze het: verschuift het evenement, dan verschuift ze mee naar de juiste
  week.
- **De vragen zijn die van de Google Form**, met de sprong per post naar een
  eigen "Soort evenement" (Activiteiten, Onthaal, Internationaal); een andere
  post komt in "Andere" en gaat meteen naar de communicatievragen. Begin- en
  einduur staan bij het evenement in plaats van bij de communicatievragen,
  omdat het evenement ze invult.
- **De tekstjes staan in het formulier, niet in een Sheet.** Je kan een aanvraag
  later aanvullen; elk bezoek aan het formulier is een nieuwe aanvraag, een oude
  open je via "Bewerken" op /admin/commu-aanvragen.
- **Status: Nieuw, Ingepland, Niet opgenomen.** Dat is de gewone beoordeling van
  een inzending, enkel anders gelabeld; een eigen statusveld zou een tweede
  waarheid naast die van de formulierenmodule zijn. Commu zet ze per rij.
- **Een post ziet de status** van de aanvragen voor zijn eigen evenementen, ook
  wanneer een collega van de post ze indiende. Bewerken kan enkel wie ze
  indiende.
- **Wie wat ziet, komt uit de rechten op het formulier**, niet uit een eigen
  permissie. Communicatie is eigenaar (alle leden beheren de inzendingen), IT en
  Groep 5 zien alles via `forms.manageAll`, en commu zet er zelf iemand bij via
  "Toegang". Elke post (`calendar.create`) ziet het item om aan te vragen.
- **"Nog geen aanvraag":** onder de aanvragen staan de gepubliceerde evenementen
  van de komende drie weken zonder aanvraag, zodat commu weet wie ze nog moet
  aanspreken.
- **Bewust niet gebouwd:** een deadline (hoeveel dagen vooraf je moet aanvragen),
  het importeren van de oude Google-antwoorden, en een eigen mail; de melding aan
  communicatie@vtk.be is de gewone melding van een formulier.

## 24 urenloop: je rondes in je account

Na de race laadt Sport `laps.csv` uit de export van de telapp op in
/admin/24urenloop (recht `urenloop.manage`, dat Sport per post krijgt in
/admin/roles). Elke loper met een r-nummer ziet daarna op Mijn VTK een kaart
met zijn rondes, gemiddelde, snelste ronde en plaats, en op /account/24urenloop
elke ronde met het vertrekuur.

- **De koppeling is het r-nummer, bij het lezen.** `UrenloopLap.rNumber` wordt
  vergeleken met `User.rNumber` wanneer de pagina laadt, niet bij de upload.
  Wie pas na de race een account maakt of zijn r-nummer invult, ziet zijn
  rondes dus vanzelf. Op naam koppelen doen we niet: twee keer dezelfde naam,
  of een andere schrijfwijze, en iemand ziet de rondes van een ander.
- **Enkel `laps.csv`, geen zip.** De volledige export bevat telefoonnummers,
  mails en belnotities. De upload weigert een zip met de vraag om enkel
  `laps.csv` te kiezen, zodat de rest nooit op de server komt.
- **Geen namen in de database.** Een ronde draagt het r-nummer, of `anon-<n>`
  voor een loper zonder: de naam-hash uit de export (`name_<sha1>`) bewaren we
  niet, want die is met een lijst namen terug te rekenen. Zo tellen ook de
  lopers zonder r-nummer mee voor de plaatsen, zonder dat ze herkenbaar zijn.
- **De plaatsen zijn binnen VTK.** "Plaats 5 van 319" telt elke loper van de
  ploeg met minstens één ronde, ex aequo op dezelfde plaats. Een noodronde die
  niemand kon toewijzen (`unknown`) telt voor de ploeg, niet als loper.
- **Meteen zichtbaar na de upload.** Er is geen aparte publicatiestap: wat
  Sport oplaadt, is de afgesloten race. Een nieuwe upload van hetzelfde jaar
  vervangt dat jaar volledig (een gecorrigeerde export), andere jaren blijven.
  Verwijderen kan per jaar.
- **Afstand is 530 m per ronde**, zoals de speedyteam-test en de data-analyse
  (`24UL-data-analysis`) rekenen.
- **Account verwijderen anonimiseert de rondes.** Ze blijven meetellen voor de
  ploeg en de plaatsen van anderen, maar staan niet meer op dat r-nummer. Laadt
  Sport daarna dezelfde export opnieuw op, dan staan ze er wel weer onder; dat is
  de prijs van geen namen bijhouden.

## Online inkomsten (de opvolger van het rekenblad "Oriëntatie Online Inkomsten")

Beheer maakte elk kwartaal met de hand een rekenblad voor de boekhouder: wat er
via Payconiq en Mollie binnenkwam, onder welke code en op welke rekening. Dat
staat nu op `/admin/inkomsten` (`lib/inkomsten`, technisch in
`docs/inkomsten.md`).
Fase 1 (oktober 2026): Payconiq en Mollie. Fase 1b (oktober 2026): het blad voor
de boekhouder, het controlebestand, de controlelijst en de boekhoudcodes als CSV.
Fase 3 (oktober 2026): SumUp en Europabank. Fase 2 (oktober 2026): de
kassacontrole, de code van een kassa en de koppeling op de kassa die een toestel
had.

- **Alles in de maand van de betaling, ook Mollie, met een berekende reserve.**
  Beheer vroeg het in de review van 18 november 2026: per kwartaal moet elke
  betaling in haar categorie geboekt worden in het kwartaal van de betaling,
  ook wanneer Mollie ze pas later uitbetaalt. Tot dan telde Mollie in de maand
  van de uitbetaling, zoals het rekenblad (oktober 2026: zo klopte elk kwartaal
  met de uittreksels, en wat nog niet uitbetaald was, stond apart). Dat
  zette een betaling van 30 september in het vierde kwartaal, terwijl ze in het
  derde gebeurde. Nu telt ze in september, en het verschil met wat Mollie
  overschreef staat op de regel "Wijziging dynamische reserve", die de site
  zelf uitrekent: overgeschreven min alles van Mollie in de periode. Zo is de
  Mollie-kolom nog steeds gelijk aan wat op de bank kwam. Dat is precies hoe
  Beheer het in de eigen poging voor het derde kwartaal van 2026 deed
  (€ −226,89); de "x"-regel van het rekenblad hield onder de oude regel enkel
  Mollies eigen reserveregels. De reserve telt mee in TOTAAL GEHEEL en heeft
  geen boekhoudcode: het is geld dat Mollie nog bijhoudt (Beheer). De site
  kent ze enkel wanneer de betalingenexport en het balansrapport dezelfde
  betalingen noemen, want een ontbrekende betaling zou er stil in verdwijnen.
  Een betaling met status "refunded" telt voor haar volle bedrag en de
  terugbetaling als eigen regel, in de maand van de terugbetaling.
- **Kosten met een aparte factuur tellen niet in het overzicht.** De
  transactiekosten van SumUp komen op een factuur die de boekhouder zelf
  inboekt; stonden ze ook in het kwartaalblad, dan boekte hij ze twee keer
  (Beheer, november 2026). Dat is een instelling per bron en geen regel in de
  code, want hoe de boekhouder de factuur van een provider boekt, is een keuze
  van de kring. Europabank stuurt geen factuur, dus haar commissie blijft
  erin; Payconiq houdt niets in; voor Mollie vraagt Beheer het na bij de
  boekhouder. De kostenregels blijven bewaard en tellen in de som per
  uitbetaling, want wat op de bank komt, is na de kosten.
- **Alles over VTK zelf is data, niets staat in de code.** Welke stickers er
  zijn, op welke rekening ze storten en vanaf wanneer, onder welke code een
  sticker standaard valt, welke code de kosten krijgen, welke teksten onder
  welke code horen en welke periode afgesloten is:
  dat vult Beheer in de site in. In de code staat enkel kennis over de
  bestanden (kolommen, statussen, "Withheld fees"). Het rekenblad toonde
  waarom: in één jaar wisselden de Theokot-sticker en de stickers van
  evenementen van rekening. Een kanaal verschijnt vanzelf bij de eerste export
  die het noemt; er is niets vooraf ingevuld.
- **Geen kostencode als standaard.** Het rekenblad gebruikte 657000, maar die
  code staat niet in het register (dat bevat enkel opbrengsten). Een vaste code
  in de code zou wijzen naar iets wat de site niet kent; Beheer voegt ze toe en
  kiest ze. Tot dan staat de kostenregel als "nog geen code gekozen". Ook de
  uitleg bij die instelling noemt geen code.
- **Exact koppelen gaat voor afleiden.** Een betaling via de site koppelt op
  haar betaal-ID aan de bestelling en haar code, en een terugbetaling via de
  terugbetaling op de site. Een code vooraan in de omschrijving telt daarna,
  dan de kassa die het toestel had, een onthouden tekst en de standaardcode van
  het kanaal. Wat overblijft, staat bij Na te kijken.
- **Na te kijken groepeert op wat zinvol is.** Een vaste tekst (Mollie,
  printkrediet) per tekst, en die kan onthouden worden; wat iemand bij een
  sticker typt ("pintje") per sticker per dag, en dat kan niet onthouden worden.
  Onthouden staat standaard uit, zoals bij het BO.
- **Een dag in Na te kijken loopt van 9:00 tot 9:00.** Zo deed het script van
  de eigen poging van Beheer, en zo blijft een avond tot 4 uur één groep onder
  de dag waarop ze begon. Enkel het groeperen: een betaling om 2 uur op 1
  oktober telt nog altijd in oktober, want de boekhouder rekent op de
  kalender.
- **Een uitgeleend toestel is een koppelregel met een begin en een einde, geen
  eenmalige wijziging** (Beheer, november 2026, review "Opmerkingen versie 1",
  punt 3). Leent een post een paar dagen het toestel van een andere (de
  cursusdienst een week met de SumUp van Theokot), dan maakt Beheer één
  uitlening: kanaal, eerste en laatste dag, code. Het vorige formulier gaf één
  dag tegelijk met de hand een code; daarvan bleef niets bewaard, er was niets
  om terug te zien, en wat later voor die dag opgeladen werd, kreeg de
  standaardcode. Een uitlening staat in een lijst met haar transacties, en
  wat later binnenkomt, krijgt ze ook.
  - **Ze staat onder wat exact koppelt en boven de standaardcode** (regel 6).
    Een betaling van de site, een code in de tekst, een kassa tijdens haar uren
    en een onthouden tekst weten het beter dan de datum; de standaardcode is
    net wat ze vervangt. Na de uren van een kassa geldt de uitlening weer, ook
    op een gedeeld toestel: zij zegt wie het toestel die nacht had.
  - **Wat met de hand een code kreeg, blijft.** Een regel die bij elk koppelen
    over een keuze van een mens heen schrijft, verrast. Wat met de hand
    dezelfde code kreeg (de dagen van het oude formulier), neemt Beheer met een
    knop over in de uitlening; dat verandert enkel de regel, geen totaal. Zo
    werden de zeven dagen van september 2026 één uitlening, op vraag van
    Beheer. Een andere code blijft met de hand: daar koos iemand bewust.
  - **Haar dagen lopen van 9:00 tot 9:00**, zoals in Na te kijken, zodat een
    avond tot 3 uur bij haar dag hoort. De standaardcode blijft op
    kalenderdagen. Geen van beide verandert de maand waarin iets telt.
  - **Niet als standaardcode met een einddatum.** `IncomeChannelCode` heeft
    geen einde, staat onder de onthouden tekst op de plaats van de
    standaardcode, en hoort bij Instellingen; een uitlening is werk van Na te
    kijken, met een eigen lijst.
- **Overschrijvingen voert Beheer per stuk in, met de rekening en de code**
  (Beheer, november 2026, vraag 12: "voor mensen die rechtstreeks op een
  rekening betalen"). Het oude rekenblad had er een tabblad voor. Een export
  bestaat er niet voor, en de lijnen van leden op een bankafschrift bewaart de
  site bewust niet (namen en rekeningnummers), dus kan ze ze niet zelf vinden.
  - **Een eigen bron, "Overschrijvingen"**, achteraan in het overzicht en het
    kwartaalblad, met een kolom per rekening: zo ziet de boekhouder ze zoals
    in het rekenblad, en elke rekening kan naast haar uittreksel.
  - **Zonder naam of rekeningnummer van wie stortte.** De omschrijving zegt
    waarvoor het geld was; wie het was, hoort niet in deze module.
  - **Een terugbetaling per overschrijving vul je negatief in**, zodat ook die
    een plaats heeft; de exports bevatten ze niet.
  - **Ze telt in de maand van haar dag**, zoals elke bron. Een overschrijving
    heeft geen uur, dus staat ze op 12:00: dan schuift ze nooit naar een
    andere maand of een andere dag in Na te kijken.
- **Transacties filtert ook op de dag van de betaling, van 9:00 tot 9:00**
  (Beheer, november 2026: "9:00 tot 9:00 lijkt best"). Zo blijft een avond
  bij de dag waarop ze begon, zoals in Na te kijken en bij een uitlening. De
  snelkeuzes (deze maand, vorige maand, de kwartalen) gaan wel op de maand
  waarin iets telt: dat is wat het overzicht en de boekhouder optellen, en
  een kwartaal moet hier hetzelfde totaal geven als daar.
- **Elke code is te verbeteren, zoals een cel in het rekenblad.** In de Excel
  tikte Beheer over een foute code heen; in Transacties opent een klik op een
  rij de code, en vinkjes geven veel rijen samen een code, tot "alles wat aan
  de filter voldoet". Anders dan bij een uitlening gaat dat ook over een exacte
  koppeling: wie één rij bekijkt en de code verandert, weet dat de kassa of de
  betaling van de site het hier mis had. De koppeling met die kassa of verkoop
  gaat dan mee weg, zodat de kassacontrole die betaling niet meer meetelt;
  "Terug naar de regels" legt ze opnieuw. Een onthouden tekst die zelf fout
  is, past Beheer aan in Instellingen, niet rij per rij.
- **Periodes zijn een reeks maanden, het boekjaar ligt niet vast.** Het
  rekenblad had augustus en september als derde kwartaal en juli apart; de site
  biedt de kalenderkwartalen als snelkeuze, en elke andere reeks kiest Beheer.
- **Afgesloten is afgesloten**, zoals bij de rekeningen: een import voegt er
  niets aan toe, toewijzen kan er niet meer, en een export met transacties erin
  kan niet weg. Heropenen kan, met een bevestiging die zegt dat de boekhouder dan
  een nieuwe versie nodig heeft.
- **Elke admin ziet het** (IT en Groep 5), met een gewoon recht
  `income.manage` in de rol admin, zoals de rekeningen en de kassa's. Een eigen
  rol enkel voor Groep 5, zoals het BO, werd overwogen en niet gekozen.
- **Geen persoonsgegevens.** De import neemt naam en rekeningnummer van de
  betaler niet over, haalt e-mailadressen uit omschrijvingen en bewaart het
  bestand niet. Daardoor hoort deze tabel niet bij de gegevensexport of de
  accountwissing.
- **Van een bankafschrift enkel de regels van providers** (Beheer, november
  2026, punt 8). Een afschrift van KBC staat vol met leden; de site leest het
  om uitbetalingen te bevestigen en per rekening af te stemmen, en houdt
  daarvoor enkel SumUp, Payconiq, Mollie en Europabank over: dag, bedrag en
  referentie. Het bestand en elke andere regel bewaart ze niet.
  - **Een bevestiging van de bank wordt afgeleid, niet bewaard.** Staat de
    uitbetaling met hetzelfde bedrag op een afschrift, dan is ze in orde; een
    vinkje met de hand gaat altijd voor. Verdwijnt het afschrift, dan staat ze
    weer open.
  - **De laatste dag van een periode hoort bij het volgende afschrift**
    (Beheer: "de laatste dag mag niet in rekening gebracht worden"). Een
    verkoop telt in de periode van haar dag, haar geld komt de volgende
    bankdag; de afstemming toont dat als twee regels die geen verschil zijn.
    De volgende bankdag en niet de volgende kalenderdag: op de afschriften van
    het derde kwartaal kwam een verkoop van vrijdag tot zondag maandag binnen.
  - **De afstemming verandert nooit wat meetelt.** Ze leest; het overzicht, het
    kwartaalblad en `quarterLineKey` blijven zoals ze zijn.
- **Het balansrapport van Mollie naast de betalingenexport, niet in de plaats
  ervan.** Daarin staat bij een betaling niet in welke uitbetaling ze zit, dus
  de betalingen blijven uit de betalingenexport komen. Wat het balansrapport
  wel heeft, neemt de site: de overschrijvingen naar de bank (het bedrag op het
  uittreksel) en de maandfactuur met de kosten. Beheer vroeg in oktober 2026
  om Mollie te vergelijken met wat er echt op de rekening kwam. De
  maandfactuur en de reserve tellen in hun eigen maand: Mollie hield ze die
  maand al wekelijks in op elke uitbetaling, zoals de export per uitbetaling
  van het rekenblad toont, en zet ze in het balansrapport enkel nog eens als
  één regel op de laatste seconde. Een eerste versie hing ze aan de volgende
  overschrijving; dat schoof ze een maand op, en de kosten van de laatste
  maand van een kwartaal vielen weg.
- **De site gelooft de overschrijving niet blind, en de eigen som ook niet.**
  In het derde kwartaal van 2026 kwam de som per uitbetaling uit de
  betalingenexport niet uit op de overschrijving, in beide richtingen. Dat kan
  ook niet: Mollie houdt per uitbetaling kosten en reserve in en geeft oudere
  reserve vrij, en dat staat enkel in de export per uitbetaling. De
  overschrijving is het bedrag op het uittreksel, dus een uitbetaling van
  Mollie is in orde zonder vinkje. Is de som van de betalingen anders, dan
  staat het verschil erbij als informatie: sinds november 2026 zit het in de
  berekende wijziging van de dynamische reserve. Een vinkje gaat voor.
- **SumUp per uitbetaling, zoals Mollie.** Elke verkoop zegt in welke
  uitbetaling ze zat, en de som van de verkopen min hun kosten was in het
  derde kwartaal van 2026 per uitbetaling exact wat SumUp overschreef. Een
  verkoop blijft wel in de maand van de verkoop tellen, zoals het rekenblad:
  enkel het afvinken gaat per uitbetaling.
- **Post is de hoofdrekening, overal.** Beheer vroeg het in de review van
  november 2026: de kolom Post noemt "Activiteiten opbrengsten", niet
  "Cantussen". De boekhouder boekt op de hoofdrekening; de analytische code
  staat er in een eigen kolom bij. "Overal" lezen we als het kwartaalblad en het
  overzicht op het scherm; waar je één transactie ziet of een code kiest, blijft
  de eigen naam van de code, want daar herken je er de subcode aan.
- **De boekhouder krijgt het kwartaalblad, met zijn kleuren.** Hij wil het zoals
  de Excel: kolommen per bron en per rekening, het totaalblok per rekening, de
  kleuren en de euronotatie van het tabblad "4e Kwartaal". Dezelfde redenering
  als bij de rekeningen, waar het blad van billsheet bewust behouden bleef. Het
  is een xlsx, geen CSV, zodat Beheer er niets meer aan moet opmaken.
- **Elke stap blijft controleerbaar, zoals in het rekenblad.** Dat was te
  controleren omdat elke laag zichtbaar was: de export, het overzicht per
  kanaal, het kwartaalblad met formules. Het controlebestand geeft die lagen
  terug (de transacties met waarom ze hun code kregen, een tabblad per bron
  zoals de tabbladen per export in het rekenblad, de groepen, de
  uitbetalingen, wat niet meetelt) en rekent het kwartaalblad met formules op
  de transacties, zodat een klik op een cel toont wat ze optelt. Het bevat wat
  betalers typten en blijft dus bij Beheer.
- **De controlelijst kijkt per account, met ruis.** Een export van SumUp of
  Europabank is één account of terminal, dus "er zijn regels van SumUp" zegt
  niets over de SumUp van Fakbar wanneer die van Theokot er is. Een account met
  regels in de periode of de drie maanden ervoor verwacht ze elke maand; een
  terminal die in de examens stillag, meldt ze ook. Liever een melding te veel
  dan een vergeten account.
- **Een controlelijst, geen slot.** Voor het afsluiten zegt het overzicht per
  stap of hij in orde is: een vergeten maand, ontbrekende Mollie-kosten, een
  uitbetaling die niet afgevinkt is tegen het uittreksel, iets na te kijken, een
  kanaal zonder rekening, geen kostencode. Afsluiten kan met open stappen, want
  Beheer weet soms waarom een stap open staat (een maand waarin er echt niets
  via Mollie binnenkwam); de bevestiging noemt ze wel. Een afgevinkte
  uitbetaling onthoudt haar bedrag: komt er later een regel bij, dan staat ze
  terug open.
- **Alles telt mee, ook wat op de eigen rekening van een post binnenkomt.** Het
  rekenblad van 2025-2026 liet de dagelijkse werking van Theokot weg zodra haar
  QR-code eind november 2025 naar de rekening van Theokot verhuisde. In haar
  eigen poging van augustus en september 2026 telde Beheer de QR-codes en de
  SumUp van Theokot en Fakbar wel mee, elk onder de code van de post. De site
  volgt die laatste: een QR-code die altijd voor dezelfde post dient, krijgt in
  de instellingen een standaardcode, en wat erop binnenkomt en geen andere regel
  koppelt, telt onder die code. De rekening bepaalt enkel de kolom in het
  kwartaalblad, dus het maakt niet meer uit wanneer een QR-code van rekening
  wisselde. Een eerste versie liet zo'n kanaal als "eigen rekening" wegvallen.
  Beheer bevestigde in oktober 2026 dat ook die inkomsten in het kwartaalblad
  horen, al staan ze op een eigen rekening, en dat een toestel van een post
  (zoals haar SumUp) normaal nooit voor iets anders dient: de standaardcode
  dekt dus het gewone gebruik. Een kassa van een andere post op die QR-code
  gaat tijdens haar uren voor op de standaardcode, zoals de opmerking in het
  rekenblad het wilde.
- **De standaardcode geldt vanaf een dag, zoals de rekening.** "Normaal nooit"
  bleek één week: in september 2026 gebruikte de cursusdienst de SumUp van
  Theokot (€ 41.228,86 van de € 42.466,47 die maand). Met één code zonder datum
  kwam dat bij Theokot, en kon Beheer het niet meer per dag toewijzen. Nu zet
  Beheer per toestel regels "vanaf deze dag deze code, of geen". Een week van
  een andere post is een regel zonder code, en die dagen staan bij Na te
  kijken, waar Beheer ze per dag een code geeft, zoals in de eigen poging. Een
  einddatum per regel werd niet gekozen: de volgende regel is het einde, net
  als bij de rekeningen, en zo kunnen twee regels elkaar niet overlappen.
- **SumUp en Europabank rekenen zoals het rekenblad, op twee punten na.** Ze
  tellen in de maand van de betaling, met het totaalbedrag van SumUp en het
  originele bedrag van Europabank, en van Europabank enkel de commissie als
  kost (geen interchange of schemakost), zoals de formules van Beheer. Anders
  dan het rekenblad telt de site enkel SumUp-betalingen die lukten: de formule
  van Beheer nam ook mislukte pogingen mee (€ 104,60 in het vierde kwartaal
  van 2025). De transactiekosten van SumUp telden eerst als kost; het
  rekenblad had ze niet, omdat de SumUp van Theokot er niet in stond. Sinds
  november 2026 staan ze er niet meer in, omdat er een aparte factuur van komt
  (zie "Kosten met een aparte factuur"). Alle kosten staan
  op één regel, onder de ene kostencode die Beheer kiest, zoals "Financiële
  kosten" in het kwartaalblad. De terminal van evenementen krijgt geen
  standaardcode: wat erop binnenkomt, krijgt de code van de kassa die ze had,
  en wat buiten elke kassa valt, staat per dag bij Na te kijken.
- **De kassacontrole vergelijkt, ze schrijft niet.** Beheer tikt bij elke kassa
  het bedrag in dat het Bancontact-bakje of de Payconiq-rekening toont, en dat
  blijft het bedrag van de kassa: de online inkomsten staan ernaast, met een
  waarschuwing bij een verschil (meestal betaalde iemand op een ander
  toestel), en "Overnemen" vult enkel een leeg veld. Zo vroeg Beheer het in
  oktober 2026. De vergelijking telt over de uren van de kassa wanneer een
  andere kassa dat toestel dezelfde dag had, en anders over de hele dag, zoals
  Beheer afleest: voor en na een evenement, of het dagtotaal. Welk kanaal welk
  toestel is, vult Beheer in; de namen van de toestellen komen uit de
  instellingen van de kassa's, niet uit de code. Een eigen tabblad Controle
  bij de kassa's zet elke kassa met een verschil onder elkaar, zodat Beheer na
  het opladen van een kwartaal niet elke kassa moet openen. Wat daar staat,
  past Beheer aan op de kassa zelf, niet in de lijst: een bedrag aanpassen
  blijft een bewuste stap per kassa. Zag de import niets en tikte Beheer 0
  in, dan staat de kassa bij "klopt" en niet bij "niets in de import" (Beheer,
  november 2026): een toestel dat niemand gebruikte, is in orde. Een ander
  bedrag naast niets blijft een waarschuwing, want dan ontbreekt wellicht de
  export.
- **Beheer kiest de code van een kassa, bij het aanvaarden.** Niet de post in
  haar aanvraag. In het rekenblad tikte Beheer per evenement de post, de
  periode en de code in, en het overzicht van de kassa's had geen kolom voor
  een code; zo blijft het (oktober 2026). Later aanpassen kan op de kassa zelf,
  en elke wijziging koppelt opnieuw, buiten de afgesloten periodes. Hangt er
  een ticketverkoop met een code aan de kassa, dan staat die code voorgesteld:
  wat aan de kassa binnenkomt, is meestal van hetzelfde evenement. Het blijft
  een voorstel; hebben de ticketverkopen verschillende codes, dan vult de site
  niets in.
- **Een gedeeld toestel hoort bij een kassa tijdens haar uren plus de uitloop
  van die nacht (tot 9:00), een toestel van een post enkel tijdens haar uren.**
  Een eerste versie liet een gedeeld toestel doorlopen tot de volgende kassa
  met dat toestel, naar het rekenblad met "wie de sticker had". Op de echte
  kassa's van oktober 2026 bleek dat te ruim: tussen twee kassa's in de site
  zitten soms activiteiten die geen kassa aanvroegen (zoals Mechanix BBQ op
  29 september na Introduction Cantus op 25 september), en die kregen dan stil
  de code van de vorige kassa van weken eerder. Nu geldt een kassa op een
  gedeeld toestel tijdens haar uren en tot 9:00 de ochtend na haar einde
  (`reviewDay`, zolang er geen volgende kassa begon), zodat nachtbetalingen bij
  de avond blijven en een latere dag zonder kassa veilig bij Na te kijken
  verschijnt. Op een toestel van een post geldt de kassa enkel tijdens haar
  uren; daarvoor en daarna neemt de standaardcode van de eigenaar het weer
  over. Een code in de omschrijving gaat altijd voor op de kassa.
- **Een kassa krijgt 2 uur marge rond haar uren, bij het koppelen en bij de
  kassacontrole.** Beheer vroeg het in de review van november 2026 ("pak 2u"):
  mensen betalen soms voor de kassa opent of nadat ze sloot, en die betalingen
  kregen dan de standaardcode van het toestel of stonden bij Na te kijken. Een
  marge alleen bij het koppelen zou een betaling bij een kassa zetten zonder
  dat de kassacontrole ze meetelt, dus beide rekenen met dezelfde marge. Twee
  kassa's met hetzelfde toestel delen het gat ertussen in het midden, zodat een
  betaling nooit bij beide hoort; de uren van een kassa gaan voor op de marge
  van een andere. Een kassa zonder uren (van voor oktober 2026) dekt al de
  hele dag en krijgt geen marge.
- **Veel bestanden tegelijk, elk een eigen import.** Europabank laat enkel per
  dag downloaden, dus een kwartaal van één terminal is een negentigtal
  bestanden. Beheer kiest ze samen; de site toont wat ze samen en per bestand
  doen, en bewaart ze elk als eigen import, zodat een fout bestand apart weg
  kan. Is er één bestand onleesbaar, dan gaat er niets op: een half opgeladen
  keuze is moeilijker op te ruimen dan opnieuw kiezen.
- **De kosten per betaling, niet per dag.** SumUp en Europabank zetten de
  kosten op elke betaling. De site maakt er per betaling een kostenregel van,
  met dezelfde sleutel als de betaling, zodat een export die een eerdere
  overlapt de kosten nooit dubbel telt. Per dag optellen las korter, maar dan
  kon een tweede, vollere export van dezelfde dag de som niet meer aanvullen.
- **Boekhoudcodes opladen voegt toe, het verwijdert nooit.** De penning houdt de
  lijst in een rekenblad bij, dus opladen voegt toe en hernoemt. Een code die
  niet meer in het bestand staat, blijft, want ticketverkopen en bestellingen
  hangen eraan; de voorvertoning toont ze en verwijderen blijft een aparte,
  bevestigde stap. Enkel een volledige lijst bepaalt de volgorde: met een
  bestand van twee nieuwe codes zou de rest anders door elkaar geschud worden.
- **Een SumUp-uitbetaling zonder nummer vindt het afschrift op bedrag en dag
  (december 2026).** SumUp verving eind 2026 zijn transactielijst door een
  zonder `Uitbetalingsnummer` (Dopl WEBSITE-93), en net op dat nummer koppelde
  een regel van KBC aan zijn uitbetaling. Zonder koppeling zou elke
  SumUp-uitbetaling op een gedekte dag "Niet op het afschrift" krijgen en
  moest Beheer ze allemaal met de hand afvinken. Gekozen in december 2026:
  een regel van SumUp die op de referentie niets vindt, koppelt aan de
  uitbetaling van een account en dag wanneer het bedrag exact de som van haar
  regels is, ze op die dag of de bankdag erna staat, de rekening klopt, en er
  aan beide kanten precies één kandidaat is. Dat is de enige uitzondering op
  "nooit op dag en bedrag", en ze geldt enkel voor SumUp: dat betaalt een
  account hoogstens één keer per dag uit en zegt die dag in de export. Bij
  Payconiq blijft het verboden, want wanneer een dag sluit, hangt daar af van
  de soort winkel. Twee gelijke bedragen laten beide ongekoppeld: liever een
  regel bij "Na te kijken" dan een stil verkeerde koppeling.
- **De oude en de nieuwe lijst van SumUp mogen door elkaar.** Ze delen hun
  ID's, dus een verkoop telt één keer, en wat al met de oude lijst binnenkwam,
  houdt zijn uitbetalingsnummer. Zo moet Beheer niets opnieuw opladen, en
  blijft de overgangsperiode waarin SumUp beide lijsten gaf, gewoon bruikbaar.

## Theokot: shiftenoverzicht

Theokot wilde in één oogopslag zien op welke dagen en uren er nog shifters
nodig zijn. Dat staat op `/admin/theokot/shiften` (`lib/theokotShifts.ts`,
`ShiftTimeline.tsx`), november 2026.

- **Een eigen pagina in de groep Theokot, geen tab binnen Broodjes.** Naast
  Broodjes en Verhuur in de zijbalk, op vraag van Theokot: de shiften horen bij
  het draaien van de zaak, niet bij het aanbod van een verkoopdag.
- **Een tijdlijn per dag.** Vier richtingen lagen voor (een weekraster, een
  lijst met eerst wat open staat, een agenda per dag zoals /shift, en deze
  tijdlijn); Theokot koos de tijdlijn. Elke shift is een balk op haar uur, dus
  een extra of een ontbrekende shift valt op zonder dat het scherm daar een
  regel voor nodig heeft.
- **Maandag tot vrijdag, nooit het weekend.** Theokot verkoopt niet op zaterdag
  of zondag. In het weekend opent het scherm op de volgende week: van de week
  die net voorbij is, valt niets meer te regelen.
- **Wat een Theokot-shift is, zegt het sjabloon `theokot`.** De post van dat
  sjabloon (en THEOKOT, altijd), dezelfde post waarmee een verkoopweek haar
  shiften neerzet.
- **Een vaste shift die er niet is, staat er gestreept.** Het vaste rooster komt
  uit hetzelfde sjabloon (het uur van de eerste shift plus de offsets). Een vaste
  shift telt als aanwezig zodra een shift die dag ermee overlapt, niet enkel bij
  een gelijk uur, zodat een dag die een halfuur later opent er niet uitziet
  alsof alles ontbreekt. Een dag zonder één shift is gewoon dicht en krijgt geen
  strepen.
- **Kleur en tekst zeggen hetzelfde.** Rood is nog niemand, geel nog plaats,
  grijs volzet, en in de balk staat "2 open" of "volzet". Een afgelopen shift
  blijft zichtbaar maar vaag, en telt niet mee in wat er nog nodig is.
- **In de balk staat de naam zonder het evenement** ("Broodjes smeren", niet
  "Broodjes smeren - Theokot"): op een pagina die enkel Theokot toont, zegt dat
  achtervoegsel niets en kost het de regel die de balk niet heeft. De volledige
  naam blijft in de tooltip en in het paneel eronder. De balk is hoog genoeg voor
  twee regels plus de plaatsenrij; daarvoor kromp de naam en stond de tweede regel
  er half afgeknipt.
- **Het recht is `theokot.manage`**, wie de broodjes beheert. Geen apart recht:
  de rol van Theokot draagt het al, en de afhaalbalie (`theokot.pickup`) plant
  geen shiften.
- **Twee tabbladen sinds november 2026**: Shifters (deze tijdlijn) en
  Verantwoordelijken (hieronder). De gekozen week reist mee.

## Theokot: verantwoordelijken

Theokot duidde in een Google-rekenblad aan wie de zaak openhoudt: elke
verantwoordelijke typte de eigen naam in de blokken waarin die kon, iemand
kleurde per blok groen wie het deed, en een overzichtje telde per persoon "deze
week" en "aller tijden". Dat staat sinds november 2026 op
`/admin/theokot/shiften/verantwoordelijken` (`lib/theokotDuty.ts`,
`DutyRoster.tsx`).

- **Het rekenblad, nagebouwd, als tweede tabblad van Shiften.** Vier richtingen
  lagen voor (dit raster, een laag boven de tijdlijn van de shifters, een rij per
  persoon, en invullen en verdelen als twee schermen); Theokot koos het raster
  omdat het hetzelfde leest als hun blad: de dagen naast elkaar, de blokken onder
  elkaar, in elk vak wie kan. Een klik op een naam deelt die in.
- **Vier vaste blokken**: 10:00–12:30, 12:30–14:00, 14:00–16:00 en, enkel van
  maandag tot donderdag, 16:00–18:00. De ochtend begint een halfuur voor de
  gewone shifters. Wat op één dag afwijkt (een tweede verantwoordelijke, een
  notitie zoals "Bureau" of "Broodjes gm", een blok dat er niet is of een avond
  op vrijdag), zet je met het potlood in het vak; dat is een `TheokotDutyBlock`,
  geen wijziging aan de vaste blokken.
- **Elk duidt zelf aan.** Enkel wie in het werkingsjaar van die week lid is van
  de post Theokot, ziet "Ik kan" en het kruisje bij de eigen naam. Wie iets
  wist, valt ook uit de indeling van dat blok. Indelen kan iedereen met
  `theokot.manage`, maar enkel wie het blok aanduidde.
- **Een blok voor één persoon wisselt bij een klik op een andere naam**; in een
  blok voor meer is vol een foutmelding, want wie er dan moet wijken is niet te
  raden.
- **De telling loopt per werkingsjaar** (sinds 15 juli): de startstand plus elk
  blok waarin iemand dat werkingsjaar ingedeeld is. De startstand
  (`TheokotDutyCarryOver`) is wat iemand al openhield voor het rooster op de site
  stond; het rooster kwam er halverwege het jaar, en zonder startstand zou het
  voorstel wie al twintig keer openhield gelijk zetten met wie nog nooit deed.
- **"Eerlijk voorstel" vult enkel open plaatsen**, en laat wie al ingedeeld is
  staan. Eerst de blokken met de minste kandidaten, daarna per plaats wie de
  laagste telling heeft, liever niet twee blokken op één dag.
- **Geen `Shift`.** Een verantwoordelijk blok staat niet op /shift, levert geen
  bonnetjes op en staat niet in de shiftgeschiedenis. Niemand krijgt een mail:
  de verantwoordelijken kijken zelf op deze pagina.

## Theokot: afwasbeurten

Een post die na een evenement vuile bekers, glazen of kommetjes naar de loods
brengt, moet die in Theokot komen afwassen. Dat liep via een Excel "bekers
afwassen": links wat er vuil is (post, hoeveel, soort, afgewassen), rechts de
tijdsloten. Die lijst staat nu op `/admin/theokot/afwas` (`lib/theokotAfwas*.ts`),
november 2026.

- **Drie uren per werkdag, één groep per uur**, zoals de tabbladen per week in
  de Excel: 14u-15u, 15u-16u en 16u-17u. Een afwas mag meerdere uren van dezelfde
  dag nemen (BR deed vaak 14u-16u, Dev eens de hele namiddag), en verschillende
  groepen delen een dag. Het eerste uur begint waar de namiddagshift uit het
  sjabloon "Theokot opening" begint (de shift met "namiddag" in de naam, anders
  de laatste): verschuift Theokot de namiddag in het sjabloon, dan volgt de afwas.
  Een uur is uniek per dag in de database (`TheokotDishwashHour`), zodat twee
  groepen die tegelijk boeken niet allebei hetzelfde uur krijgen.
- **Posten, werkgroepen en jaarwerkingen boeken allemaal**, elk lid voor zijn
  eigen groep.
- **Theokot is open tenzij we zeker weten van niet.** Een verkoopweek staat pas
  de week ervoor online, terwijl een post verder vooruit boekt. Staat er voor
  een week nog niets, dan telt elke dag als open. Zet Theokot de week online
  zonder een dag (of zet ze een dag op dicht), dan is die namiddag niet meer te
  boeken, en krijgt een groep die er al stond één mail om met "Namiddag
  wijzigen" een andere te kiezen. De boeking blijft staan: "Theokot regelt het
  als het fout is".
- **De week na het evenement is een waarschuwing, geen regel.** Logistiek brengt
  de vuile bekers op de maandag na het evenement naar Theokot en haalt ze de
  maandag daarna terug, dus de afwas hoort in die week. Wie uren boekt,
  vult de datum van het evenement in; buiten de week erna zegt het venster dat,
  en de lijst toont het, maar boeken kan. De Excel zei "max 1 week na het
  evenement"; Theokot koos ervoor om dat niet af te dwingen, want vijf
  namiddagen per week raken in een drukke week op.
- **Wat er vuil is en het tijdslot zijn één regel**, met een namiddag die
  ontbreken mag. Zo staat wat er in de Excel links stond (soort, hoeveel) in
  dezelfde rij als het tijdslot rechts.
- **Eerst noteren, de namiddag later.** "Afwas noteren" is de hoofdingang en
  vraagt geen namiddag; vaak noteert Logistiek of Theokot het, en kiest de post
  daarna zelf wanneer ze komt. Dat gebeurt met "Namiddag kiezen" op de regel:
  het raster gaat in kiesmodus en duidt de week na het evenement aan. Dezelfde
  knop heet "Namiddag wijzigen" zodra er een namiddag is: verzetten houdt de
  regel (wat, hoeveel, evenement), waar annuleren en opnieuw boeken alles
  opnieuw liet intikken. Een vrije namiddag rechtstreeks aanklikken kan nog
  altijd; heeft de groep een regel zonder namiddag, dan stelt het venster die
  voor in plaats van een tweede te maken.
- **Wie iets voor een andere groep noteert, verwittigt die groep.** De leden
  krijgen meteen een mail (zonder namiddag: kies er een; met namiddag: wanneer).
  Staat een regel twee dagen later nog zonder namiddag, dan volgt één
  herinnering; die geldt ook voor wat de groep zelf zonder namiddag noteerde.
  Twee dagen, omdat Logistiek de bekers op maandag brengt: wie maandag genoteerd
  wordt, heeft woensdag nog donderdag en vrijdag. Wie een namiddag van een andere
  groep verzet, stuurt geen aparte mail; de herinnering van de dag ervoor volgt
  de nieuwe namiddag.
- **Wie toevoegt, afvinkt en annuleert.** Elk lid van een groep voor zijn eigen
  groep, met of zonder namiddag. Theokot (`theokot.manage`) en Logistiek
  (`logistiek.manage`) voor elke groep: Logistiek weet als eerste dat er vuile
  bekers in de loods liggen. Alle drie vinken af. Een groep annuleert tot het
  begin van haar namiddag en zolang niets afgevinkt is; Theokot en Logistiek
  altijd. Annuleren voor een andere groep stuurt geen mail, zoals een verkoopdag
  verwijderen dat ook niet doet.
- **Afvinken vraagt geen bevestiging.** Onder de lijst staan de laatste
  afgevinkte regels met een knop om ze terug te zetten; dat is de weg terug.
- **Een herinnering de dag ervoor, aan elk lid van de groep**, via de
  shift-worker, net als de andere drie mails. Niet voor wie binnen de 24 uur
  boekt, niet op een dag dat Theokot dicht is, en niet wanneer alles al
  afgevinkt is.
- **Telt nergens mee.** Geen beurtrol, geen quotum, geen bonnetjes: het is iets
  wat een post doet omdat haar evenement iets vuil maakte.
- **De oude regels worden overgetikt, niet geïmporteerd.** Theokot zet de paar
  regels die in de Excel nog open stonden met de hand op de site, zonder
  namiddag; de posten krijgen dan de mail om een namiddag te kiezen. Een importknop voor één keer vijftien rijen was meer werk dan het
  overtikken.

## Opruiming van de bucket

Wie in de editor een nieuwe PDF uploadt en de link naar de oude weghaalt, liet
de oude voorgoed in de bucket staan: de algemene uploader (`/api/admin/upload`)
maakt geen rij in de database, het bestand leeft enkel als link in een tekst.
Over jaren worden dat duizenden bestanden die niemand nog toont. De opruiming
staat in `apps/web/lib/storage-cleanup*.ts`, het scherm op
`/admin/it/storage/cleanup`, november 2026.

- **Niet bij het opslaan, maar elke nacht.** De oude en de nieuwe tekst
  vergelijken en weggooien wat verdween, breekt de andere plekken waar
  hetzelfde bestand staat (de NL- en de EN-tab, een nieuwsbericht dat naar
  hetzelfde reglement linkt), moet in elke opslaan-actie zitten, en heeft geen
  weg terug voor wie per ongeluk een link wist.
- **De hele database wordt doorzocht, niet een lijst kolommen.** Elke tekst-,
  JSON- en arraykolom van elke tabel, naar `<map>/<24 hex>`, het formaat van
  `newStorageKey`. Een nieuwe feature met een eigen key-kolom of markdownveld
  zit er zo vanzelf in. Ook het e-maillogboek telt mee: een afbeelding in een
  mail die net vertrok, blijft zolang dat logboek ze bewaart.
- **30 dagen aan één stuk zonder verwijzing**, en pas na 7 dagen beoordeeld
  (de editor uploadt voor het opslaan). Links die mensen buiten de site deelden
  (Discord, Instagram), breken na die termijn; daarom geen dag of een week.
- **Eerst enkel rapporteren.** Verwijderen staat standaard uit; een superadmin
  zet het aan op het scherm, nadat de lijst een tijd klopte. Hoogstens 500 per
  nacht, en een scan die geen enkele verwijzing vindt, raakt niets aan.
- **Enkel de mappen van de algemene uploader**: `images/`, `pdfs/`, `files/`,
  `logos/`, `tiles/`, `badges/`, `uploads/`. `bonnetjes/` blijft er bewust
  buiten, want de boekhouding heeft een bewaarplicht; `forms/`, `avatars/`,
  `publications/`, `uitleen/`, `ticket-design/` en `theokot/contracten/` hebben
  een eigenaar-rij en hun eigen opruiming.
- **Verwijderd is weg.** Er is geen prullenmand in de bucket; wat terug moet,
  moet opnieuw geüpload worden.

## Jaarwerkingen als derde soort groep

Kanweek, Halftime, Parttime, Fulltime, Duplex en Triplex hebben elk een ploeg
per werkingsjaar en kunnen, net als een werkgroep, rollen aan hun leden
toekennen. Ze zijn een derde soort `Group` (`type = JAARWERKING`) naast de
praesidiumposten en de werkgroepen, beheerd op `/admin/jaarwerkingen` onder
Ledenbeheer, november 2026. Hetzelfde scherm als de werkgroepen
(`WerkingenAdmin`), met wat per soort verschilt in `apps/web/lib/groupKinds.ts`.

- **Een eigen beheerrecht, niet dat van de werkgroepen.**
  `jaarwerkingen.manage` en `jaarwerkingen.manageOwnMembers` volgen exact de
  regels van hun werkgroep-tegenhanger (zie `docs/permissions.md`), maar lopen
  er niet in over: wie werkgroepen beheert, beheert daarmee geen Kanweek. Elke
  actie controleert dat de groep van het juiste soort is.
- **Een eigen rol per jaarwerking** (`jaarwerking-<code>`), aan elk lid
  toegekend, als lege container zoals bij de werkgroepen. De migratie maakte
  de zes jaarwerkingen en hun rol eenmalig aan; daarna zijn ze GUI-beheerd.
- **Geen publieke pagina en geen infotekst.** Er is al een contentpagina
  "Jaarwerkingen"; de site toont de groepen nergens publiek. Daarom ziet een
  gewoon lid van een jaarwerking het beheerscherm ook niet: er valt voor hem
  niets te bewerken. De verantwoordelijke met `manageOwnMembers` wel.
- **De titel van de verantwoordelijke** begint op "Verantwoordelijke" en is vrij
  te kiezen, zoals G3 of G4 bij een werkgroep.
- **Het BO blijft de jaarwerkingen als vak kennen** (`x:kanweek`, zie
  "Bestuursorgaan: posten, rollen en categorieën"), niet als groep. De groepen
  staan buiten de postherkenning en buiten "Mijn budgetten": met de groep erbij
  zou "Kanw" voor twee doelen passen en niet meer herkend worden, en een lid
  van Kanweek kreeg een leeg blok terwijl er wel budgetten van Kanweek zijn.
  Het lidmaatschap koppelen aan het vak is een latere keuze van Groep 5.
- **De kassa's houden de ene keuze "Jaarwerking"** (zie hierboven, november
  2026). De groepen staan daar niet nog eens apart in de lijst.
- **De koppel-je-@vtk.be-poort telt een jaarwerking niet mee.** Wie enkel in
  Kanweek zit, krijgt geen poort die een kringaccount eist. Staat een
  jaarwerking als bron in een groepsadres ("Elke jaarwerking" of één
  jaarwerking), dan toont dat scherm wie nog niet gekoppeld is.
- **Verder gedraagt een jaarwerking zich als een werkgroep**: ze staat in de
  keuzelijsten die elke groep tonen (eigenaar van een evenement, ticketverkoop,
  formulier, rekening), in de uitleendienst vraagt ze aan onder het type
  "werkgroep of jaarwerking", en haar ticketverkoop komt zoals die van een post
  vanzelf in het nieuws (enkel een werkgroep vraagt eerst de redactie).

## POC-peilingen

De RiVers zetelen in de POC om de mening van de studenten te brengen, maar op de
tweewekelijkse vergadering zitten vaak maar een paar mensen per richting. Een
peiling laat hen de hele richting bevragen: ja of nee, een score van 1 tot 5, of
een open vraag. Code in `apps/web/lib/pocPolls`.

- **De vragen staan op de homepage, in de POC-band, en niet op een eigen pagina.**
  Een aparte pagina bezoekt niemand. Alle vragen staan tegelijk in rijen; één vraag
  per keer en een los formulier zijn bekeken en afgewezen.
- **Een gele strook onder de sitekop wijst ernaar.** De band staat vier schermen
  naar beneden, en wie enkel voor de kalender komt, scrolt daar nooit langs. Op de
  homepage scrolt de pijl naar de vragen, op elke andere pagina brengt ze je terug
  naar de homepage. Niet op de hero zelf: dat werkte maar op een of twee van de
  vijf hero-ontwerpen. Niet zwevend onderaan: daar zit de aankondigingskaart al.
- **De strook vertelt waarom je antwoord telt** ("Op 24 november zitten je RiVers
  met je proffen rond de tafel op de POC"). Zonder gekende vergadering valt die zin terug op
  een algemene, en de laatste twee dagen is de deadline het verhaal.
- **Wie we niet aan een richting kunnen koppelen, krijgt de strook enkel op de
  homepage**, met de vraag om aan te melden of een richting in te stellen. Op elke
  pagina zou ze ook ouders en bedrijven lastigvallen.
- **Niemand ziet een tussenstand.** Wat anderen antwoordden, kan je eigen mening
  kleuren; daarom toont de site na het versturen enkel je bevestiging.
- **Een antwoord is anoniem, en dat zit in de tabel.** `PocPollAnswer` heeft geen
  userId, geen eigen id en geen tijdstempels, enkel een HMAC over de peiling en de
  gebruiker. Daarmee telt iedereen één keer en kan je wijzigen tot de peiling
  sluit. Wie zowel de database als `BETTER_AUTH_SECRET` heeft, kan die sleutel voor
  een gekende gebruiker wel narekenen; de RiVers horen enkel totalen te zien.
- **Een vraag overslaan mag.** Wie geen mening heeft, hoort geen antwoord te
  verzinnen om verder te geraken. Minstens één antwoord is genoeg om te versturen.
- **De RiVers stellen hun eigen peilingen op, zonder apart recht.** Wie dit
  werkingsjaar RiVer is, krijgt de tab Peilingen voor de eigen POC; `pocs.manage`
  ziet alle POC's. Na publiceren liggen de vragen vast, anders gaan de antwoorden
  niet meer over dezelfde vraag.
- **De RiVers zien de cijfers live, ook tijdens de looptijd, en per fase hoe klein
  die ook is** (november 2026). Eerst zagen ze tijdens de looptijd enkel de
  deelname, en werd een fase met minder dan vijf antwoorden nooit apart getoond.
  Dat vond VTK Onderwijs onlogisch: wie een peiling uitzet, wil zien hoe ze loopt.
  De prijs is bewust aanvaard: bij een handvol antwoorden, of wie na elk nieuw
  antwoord herlaadt, kan een RiVer een antwoord tot een persoon herleiden. De
  studenten zelf zien nog steeds geen tussenstand, en de tekst bij de peiling
  belooft enkel nog dat niemand ziet wie wat antwoordde. Open antwoorden markeren
  kan pas na de deadline: tot dan kan een student zijn antwoord nog wijzigen.
- **Na de POC vertellen de RiVers wat er met de antwoorden gebeurde**: een
  samenvatting staat 30 dagen bij de POC op de homepage. Wie ziet dat zijn stem
  iets deed, antwoordt de volgende keer weer.
- **Op Discord telt een student één keer, en enkel met een gekoppeld VTK-account.**
  Zonder koppeling kan de site niet weten of iemand tot de richting behoort of al
  stemde. De koppeling kost één klik extra, één keer. Een ingebouwde Discord-poll
  kan niet: daar is de tussenstand zichtbaar.
- **Op Discord krijgt elke POC rollen en een eigen kanaal.** Studenten koppelen hun
  account onder één publiek bericht, en de bot geeft hen de rollen van hun POC. Zo
  zien ze enkel de peilingen van hun eigen richting. Eén kanaal voor alles kan niet:
  Discord kent geen zichtbaarheid per bericht. Privéberichten van de bot zijn bekeken
  en afgewezen.
- **Het kanaal hoort bij de POC, en staat ingesteld op /admin/peilingen** (november
  2026). Het stond eerst in /admin/pocs, onder de POC-instellingen; Onderwijs zoekt
  het bij de peilingen, dus daar staat nu de lijst "Discord-kanalen per POC". Een
  RiVer kiest geen kanaal: zijn peiling komt in dat van zijn POC, of niet op
  Discord. Enkel VTK Onderwijs (`pocs.manage`) kan bij een peiling een ander kanaal
  kiezen. De site dwingt dat af in de action, niet enkel in het formulier.
- **Een POC kan meerdere rollen hebben, elk eventueel voor bepaalde fases.** De BPOC
  hangt aan "1ste bachelor", "2de bachelor" en "3de bachelor"; een eerstejaars krijgt
  enkel de eerste. Een rol zonder fase krijgt iedereen van de POC.
- **De site neemt enkel een rol af die ze zelf gaf.** Studenten kiezen die jaarrollen
  ook zelf op Discord. Wat de site gaf, staat in `User.discordRoleIds`; een rol die
  een lid al had of zelf koos, blijft van de site af, ook na een klik op het
  koppelbericht.
- **VTK Onderwijs kan een peiling voor alle richtingen maken** (`pocId` leeg, enkel
  met `pocs.manage`), eventueel beperkt tot fases zoals de eerstejaars of de
  laatstejaars. Ze staat naast de peiling van een POC en niet in de plaats ervan: in
  de POC-band een eigen rij "VTK Onderwijs" onder de POC's, en in de strook de
  eerste peiling die je nog niet invulde. Wie beide heeft, ziet ze dus allebei.
- **De rol volgt het account, ook de jaarlijkse bevestiging.** Wie sinds 21 september
  de studie niet bevestigde, verliest de rol en krijgt ze terug na het bevestigen.
  Anders stemt iemand die de site niet meer opent nog jaren met de richting van toen.
- **Een open peiling gaat voor de stand van de band.** Staat de band in
  `/admin/pocs` verborgen of op de verkiezingen, dan blijven de POC's met een open
  peiling er toch staan: anders wijst de strook naar niets.

## Beheermodules in tabbladen

November 2026. Grocomeet, VTK Bureau, POC's, Lesbezoeken en PAL+ waren elk
één lange pagina met kaarten onder elkaar, of tabbladen als `?tab=`-pillen
onder een losse titel. Ze krijgen nu dezelfde kop als Tickets en Media:
`ModuleAdminShell` (`apps/web/components/admin/ModuleAdminShell.tsx`), met de
pillen van `.ticket-admin-tabs`, een icoon per tabblad, en elk tabblad een
eigen route onder de layout van de module. Een tabblad is zo te delen en te
bookmarken, en laadt enkel wat het toont.

- **Eén component voor de kop**, niet nog vijf kopieën van `MediaAdminNav`.
  Media, de formulieren en een ticketevent hebben hun eigen nav nog; zet een
  nieuwe module op `ModuleAdminShell`.
- **Het werk van elke week is het eerste tabblad.** Bij Grocomeet en het
  Bureau is dat Vergaderingen, niet de kalender: de kalender en een losse
  vergadering toevoegen delen het tabblad Planning, omdat je die een keer per
  semester gebruikt. Bij POC's staan de POC's met hun vertegenwoordigers eerst,
  en de groepsadressen, de homepageband en Discord elk apart.
- **Een vergadering heeft een eigen pagina** (`.../vergadering/<id>`), vanuit
  een tabel met een rij per vergadering. Vroeger stond elke vergadering als
  kaart onder elkaar met de bestellingen achter een uitklapper; met tien per
  semester vond je die van deze week niet terug. Bovenaan die pagina staat
  **Uit te delen**: hoeveel van elk broodje en elk drankje er mee moet, over
  alle inschrijvingen samen en bij een GM met wat grocos zelf bij Theokot
  bestelden. Daaronder **Per persoon**, standaard alfabetisch in twee kolommen
  zodat de hele groep bij het uitdelen op één scherm past, en met één klik de
  tabel met bedragen en afvinken.
- **De "Organisaties & mails" van Lesbezoeken zijn drie tabbladen**:
  Organisaties, Bijzonderheden en Mails. Drie kaarten onder één naam lieten je
  zoeken naar wat je kwam aanpassen.
- **Een oude `?tab=`-link stuurt door** naar het nieuwe tabblad (Lesbezoeken,
  PAL+), zodat een bladwijzer blijft werken.
- **Een teller staat in de naam van het tabblad** ("Aanvragen (3)"), berekend
  in de layout voor het lopende werkingsjaar. Elke action van die module
  vernieuwt de hele layout (`revalidatePath("/[locale]/admin/...", "layout")`),
  anders blijft de teller staan.

**Dit is de standaard voor elk beheerscherm (november 2026).** Na de eerste
vijf modules volgden de homepage, openingsuren, nieuws, de header en de
pagina's, shiften, piano, de 24 urenloop, de kalender, leden, het
shiftenoverzicht, alumni, de mailinglijsten, rekeningen, kassa's, de online
inkomsten, het bestuursorgaan (resultatenoverzicht, mijn budgetten met de
budgetten op de site, de BO-mappen), Theokot (broodjes en verhuur), IT
(configuratie, storage, logboeken, authorisatievoorbeeld, mails en schermen,
de 24UL-app) en de deur. Een nieuw beheerscherm begint dus met een
`layout.tsx` op `ModuleAdminShell`, ook wanneer het voorlopig maar één tabblad
heeft: dan toont de kop enkel de titel, en het tweede tabblad past er later
zonder ombouw bij. De regels staan in CLAUDE.md onder "Admin".

- **Tabbladen in de pagina zelf zijn verdwenen.** Leden en Ereleden
  (`?lijst=`), de tabs van Shiften in een clientcomponent, de `?tab=` van
  Lesbezoeken, PAL+ en de verhuur, en de eigen navs van Rekeningen, Kassa's,
  Online inkomsten en Theokot: allemaal één kop. Een verzamelbak
  ("Instellingen" met zes kaarten bij de verhuur, "Organisaties & mails" bij
  de lesbezoeken) werd een tabblad per taak.
- **Wat vroeger een link of knop naast de titel was, is een tabblad** wanneer
  het een eigen scherm is (de categorieën en Discord-webhooks van de kalender,
  de bijnamen en de shiften op /shift in het shiftenoverzicht). Een knop die
  iets doet ("Nieuw evenement", "Rekening indienen") blijft een knop.
- **Een dienst per tabblad** bij de openingsuren: elke post ziet enkel haar
  eigen dienst, en wie er maar één heeft, krijgt geen tabbalk.

### Tweede ronde: wat er dubbel stond, en wat te veel plaats nam

November 2026, na een week werken met de tabbladen.

- **Een tabblad staat niet nog eens in de zijbalk.** IT is in de zijbalk vier
  items: Deur, Kluisbeheer, SSO & apps en IT. Configuratie, storage, de twee
  logboeken, het authorisatievoorbeeld, mails & schermen en de 24UL-app zijn
  tabbladen onder IT, en stonden er ook nog als losse items naast. Hetzelfde
  voor Verwijderverzoeken (een tabblad van Media) en Alumni (nu een tabblad van
  Leden). Zo'n tabblad blijft wel een **verborgen item** (`hidden` in
  `lib/admin-nav.ts`): Ctrl/Cmd+K vindt "Adminlogboek" nog, en wie het al had
  vastgepind, houdt zijn pin. Een item dat niet in de lijst staat maar wel
  zoekbaar is, is goedkoper dan een pin die stil verdwijnt.
- **Wie enkel een tabblad van IT mag zien** (`audit.view`,
  `urenloopApp.manage`), krijgt het item IT ook, en `/admin/it` stuurt hem naar
  dat tabblad: de configuratie zelf blijft voor superadmins.
- **Posten, werkgroepen, jaarwerkingen en de kiesploeg zijn één module**
  ("Posten & werkgroepen", route-groep `(posten)`), met elk tabblad op zijn
  eigen recht (`lib/postenAccess.ts`). Het zijn vier lijsten van wie in welke
  ploeg zit; vier items in de zijbalk lieten dat lijken op vier soorten werk.
  Het item houdt de key `groups`, zodat een pin blijft staan, en wie geen
  posten beheert, komt via `/admin/groepen` op zijn eerste tabblad.
- **Iemand lid maken staat op het tabblad Leden**, boven de ledenlijst, zoals
  iemand erelid maken op het tabblad Ereleden staat. Een eigen tabblad "Lid
  maken" naast Ereleden was ongelijk: bij het ene tabblad kon je iemand
  toevoegen, bij het andere moest je eerst naar een derde.
- **Header en Pagina's zijn terug twee modules.** Samen onder "Header &
  pagina's" stonden ze twee keer: als twee items in de zijbalk en als twee
  tabbladen onder één kop. Elk heeft zijn eigen recht, dus twee items en twee
  koppen; de tekst bij de pagina's linkt naar de header.
- **De standaardbanner van een evenement hoort bij de kalender**
  (`/admin/kalender/standaardbanner`, `calendar.manageAll`), naast de banners
  per categorie, en niet bij de homepage: ze geldt op elke eventpagina.
- **Een evenement bewerken ziet eruit als een ticketevent**: een eigen kop met
  "Alle evenementen", de titel, de status en de opslagknoppen, en daaronder
  tabbladen (Algemeen, Wanneer, Beschrijving, Affiche, Doelgroep, Link, en bij
  een bestaand evenement Interesse en Tickets). Daarom staan `[id]` en `new`
  buiten de route-groep `(overzicht)` van de kalender. **Dit zijn knoppen in
  één formulier en geen routes**, anders dan bij elke module: het evenement
  slaat in één keer op, en een route per tabblad zou het in zes formulieren
  knippen die elk apart bewaren. Alle velden blijven gemonteerd; een verplicht
  veld op een verborgen tabblad opent dat tabblad bij het opslaan. Het
  tabblad staat in de hash.
- **Bovenaan de evenementenlijst staat één regel**, geen drie blokken: de
  filter, "Nieuw evenement" en welke evenementen in de hero staan. De uitleg
  over de hero zit achter een "i".
- **Grocomeet en Bureau tonen enkel wat nog komt**, met "Toon voorbije (n)".
  Wie het tabblad opent, zoekt de volgende vergadering.
- **Een grocoschuld los je in één keer af** (Openstaand, het vinkje per
  persoon): een groco betaalt alles samen, niet per grocomeet. Per bestelling
  afvinken kan nog op de vergadering zelf.
- **Een werkgroepaccount kan "niet nodig" zijn** (`WerkgroepAccountSkip`), per
  lid en werkgroep en niet per jaar. De lijst op Aanvragen las anders als werk
  dat nog moest gebeuren, terwijl bijna iedereen er al een had. Bestaat het
  adres dat de site zou voorstellen al in Google, dan staat het lid als
  "bestaat al in Google" in plaats van "geen account", en kan IT of de vice
  het koppelen zonder een nieuw account te maken.
- **Een shift heeft een Engelse naam, beschrijving en uitleg**, optioneel, met
  dezelfde NL/EN-schakelaar als het evenementformulier. Leeg toont het
  Nederlands; elke shift van daarvoor blijft dus wat ze was
  (`lib/shift/localize.ts`).

## Weekmail van de kalender

Elke zaterdagavond krijgt wie de mailinglijst Evenementen aan heeft een
overzicht van de week die komt (`lib/calendar/weekOverview*.ts`). Uit drie
ontwerpen (een agenda per dag, één uitgelicht evenement met de rest als lijst,
een raster van affiches) is het uitgelichte gekozen: een week heeft meestal één
activiteit waar mensen een ticket voor moeten kopen, en die hoort de knop
bovenaan te krijgen.

- **Zaterdag vanaf 19u**, over maandag tot en met zondag. Zaterdagavond is een
  moment waarop mensen hun week nog plannen. Lag de worker plat, dan vertrekt ze
  zondag nog, maar nooit meer zodra de week begonnen is.
- **Een lege week geeft geen mail.** Een mail die zegt dat er niets is, leert
  mensen deze mail niet te openen.
- **Bovenaan staat wat met de ster in /admin/kalender uitgelicht is**, dezelfde
  ster als de affiches in de hero. Zonder ster het eerste evenement met tickets
  of een inschrijving, en anders het eerste van de week. Zo kiest niemand elke
  week met de hand, en staat er nooit een lege kop.
- **Wat in die week begint, één keer per evenement.** Een reeks met momenten
  staat op haar eerste moment in de week, met "Nog 2 keer deze week". Wat vóór
  maandag begon, staat er niet in: wie het wou, zag het vorige week.
- **Alle evenementen, ook die van Feest, Sport of Career.** De lijst Evenementen
  is de algemene lijst; wie ook Feest aan heeft, krijgt de cantus dus in beide.
  Wie op /account de doelgroepfilter aanzette, krijgt enkel wat hij op de
  kalender ziet, en geen mail wanneer daarvan niets overblijft.
- **Niet vergeten**: een publieke ticketverkoop die opent, of een inschrijving
  bij een evenement die sluit, tussen het versturen en het einde van de week.
  Ook wanneer het evenement zelf later valt: dat is net wat iemand mist.
- Eén rij per lid per week in `CalendarWeekMail` is de claim, zoals bij de
  andere kalendermails, zodat geen lid er twee krijgt wanneer de website op meer
  dan één container draait. De worker verstuurt in rondes van 300 leden om de
  vijf minuten.

## De planning in de app is die van Burgieclan

De app heeft onder Kalender een tabblad Planning: je lessenrooster van KU Leuven,
je deadlines en VTK-evenementen in één agenda. Dat is de planner van Burgieclan,
niet een tweede planner. Zie `docs/burgieclan-planning.md` voor hoe.

- **Eén planner, bij Burgieclan.** De site bewaart er niets van en geeft elke
  aanvraag door. Twee planners die elkaar proberen bij te houden, lopen na de
  eerste mislukte synchronisatie uit elkaar, en dan weet niemand welke klopt.
- **VTK-evenementen zet je er zelf in**, apart van de ster ("ik ga misschien").
  De ster is een lijstje en een herinnering; de planning is een agenda waarop je
  je agenda-app abonneert. Wie tien dingen stert, wil die niet allemaal tussen
  zijn lessen.
- **Een evenement in je planning volgt de kalender.** Verschuift het uur of de
  plaats, dan verschuift het binnen het uur mee in de planning en de
  geëxporteerde agenda. Trekt VTK het in, dan verdwijnt het; het staat er weer
  als het terugkomt.
- **Drie dagen naast elkaar in de app**, verticaal door alle uren, horizontaal
  per dag verder. Zeven kolommen zijn op een telefoon te smal voor een vaknaam;
  vandaag en de twee dagen erna is wat je met een telefoon in je hand wil weten.
  De gewone kalender met de VTK-evenementen blijft ernaast staan.
- **Een lessenrooster is de voorwaarde.** Zonder gekoppeld rooster is er geen
  planning, ook niet voor enkel VTK-evenementen: daarvoor bestaan de ster en de
  ICS-feeds van de kalender al.
- **Deadlines toevoegen en het overzicht per vak blijven voorlopig op
  Burgieclan.** De app vinkt ze af en verwijdert ze; invullen met een vak, een
  datum en een uur is een formulier dat op een groot scherm beter werkt.

## Vrienden zien elkaars lessen, via een QR die vervalt

In de planning van de app kan je het rooster van een vriend bij het jouwe leggen,
of een les van hem overnemen (samen oefenzitting doen in zijn reeks). Techniek:
`docs/burgieclan-planning.md`, "Vrienden".

- **Vrienden word je naast elkaar, niet via een zoekveld.** De ene toont een
  QR-code, de andere scant ze. Een rooster zegt waar iemand wanneer zit, en een
  verzoek dat je gedachteloos aanvaardt, is daar te licht voor.
- **De code vervalt na vijf minuten.** Een vaste code zou na één foto in een
  groepschat voor iedereen blijven werken.
- **Altijd in beide richtingen.** De lijst van wie je ziet, is ook de lijst van
  wie jou ziet. Wie zijn code toont, krijgt meteen te zien wie ze scande.
- **Enkel lessen, en enkel wat je niet verborg.** Afgevinkt, verplicht, deadlines,
  examens, VTK-evenementen en privé items blijven van jou.
- **Stopt de vriendschap, dan gaan de overgenomen lessen weg.** Ze bewaren zou
  betekenen dat iemands rooster blijft meekijken na het verwijderen.
- **Het gekozen rooster wordt niet bewaard.** Wie morgen zijn planning opent, ziet
  zijn eigen lessen.

## Praesidium koppelt AI-assistenten via OAuth 2.1, DCR en een lees-allowlist

Praesidiumleden kunnen een eigen AI-assistent (Claude, ChatGPT, Cursor) met de
site verbinden op `POST /api/mcp` via hun gewone VTK-login (`docs/mcp.md`), naast
het statische `MCP_API_TOKEN` voor coding agents.

- **OAuth 2.1 + DCR binnen strikte grenzen.** Dynamic Client Registration
  (`/oauth2/register`) laat geen vertrouwelijke clients en geen identiteitsscopes
  (`vtk:student_number`, `vtk:contact`, `entitlements`) toe: enkel publieke
  PKCE-clients met `mcp:read`, `mcp:create` en `offline_access`, een vaste
  redirect-host-allowlist (`claude.ai`, `chatgpt.com`, `chat.openai.com`,
  `cursor.sh`, loopback + `MCP_DCR_ALLOWED_REDIRECT_HOSTS`), een dedicated rate
  limit en de ene `OauthResource` (`<origin>/api/mcp` via
  `OauthClientResource`). Het toestemmingsscherm toont de redirect-host en laat
  `mcp:create` standaard uitgevinkt.
- **Live rechten op `mcp.use` en per-request.** De toegangspoort (`mcp.use` in
  `checkClientAccess` én bij elke `/api/mcp`-call) en de live databaserollen en
  actieve postlidmaatschappen worden bij elk verzoek opnieuw opgelost, met
  korte access tokens (15 minuten) en `offline_access` voor vernieuwing.
- **Strenge lees-allowlist tegen datalekken.** OAuth-principals mogen standaard
  enkel redactionele, catalogus- en definitieresources zonder persoonsgegevens
  lezen (`MCP_OAUTH_SAFE_READ_RESOURCES`). Alles met namen, e-mails, bestellingen
  of logs blijft dicht tenzij `MCP_OAUTH_ALLOW_PII_READS="true"` expliciet wordt
  gezet.

## Wie heeft de app

Admin › Website › App toonde enkel totalen, bewust "nooit een lijst van wie wat
deed". Sinds eind november 2026 is er een tabblad bij dat per persoon
toont of die de app heeft, zodat je weet wie van het praesidium of de leden je
nog moet aanspreken.

- **Of iemand de app heeft, wel; wat iemand erin doet, niet.** Per persoon: het
  toestel, sinds wanneer, laatst geopend, de versie en of meldingen aan staan.
  Schermen en bestellingen per persoon blijven weg; die staan enkel in de
  totalen.
- **Behalve studietijd** (sinds december 2026, op vraag): een laatste kolom toont
  hoeveel uur iemand al via de app heeft gestudeerd, of die er nog niet is. Het
  is de som van de `StudySession`-rijen van die persoon, met wat nu loopt
  meegerekend via `netSeconds`, zodat het beheer hetzelfde cijfer ziet als het
  lid. Dit is geen VTK-brede ranglijst: de kolom staat achter `users.view` en de
  lijst sorteert er niet naar.
- **Standaard het praesidium van dit werkingsjaar**: dat is de groep die de app
  zeker hoort te hebben, en een lijst van negentig mensen leest beter dan een van
  duizenden. De leden van dit academiejaar en elk account met de app zijn een
  klik verder. "Elk account zonder de app" bestaat niet: dat is elk account op
  de site.
- **Wie de app niet heeft, staat bovenaan**: dat is wie je zoekt.
- **Wie de app het laatst kreeg, staat bovenaan bij elk account met de app**
  (sinds december 2026, "Nieuwste eerst"; elders een klik). "Sinds" is de
  vroegste installatie of het vroegste pushtoken van die persoon, dus een nieuwe
  telefoon maakt iemand niet opnieuw nieuw.
- **Hoeveel buiten het praesidium**: bij de leden en bij elk account telt een
  cijfer wie de app heeft zonder dit werkingsjaar een praesidiumpost te hebben,
  en "Niet in het praesidium" toont die mensen. De postkolom staat daarom ook bij
  de leden en bij elk account.
- **`users.view` naast `home.edit`**: het is een lijst van namen en
  e-mailadressen, en wie de homepagina beheert, mag die niet vanzelf zien.
- Statistieken, wie heeft de app en de links naar de winkels zijn drie
  tabbladen (`ModuleAdminShell`); de links stonden eerst onderaan de
  statistieken.

## Collect&Go-kastickets

Sinds eind 2026 staat het ordernummer niet meer op de factuur die Collect&Go naar
de financieel beheerder mailt. Een praesidiumlid stuurde het nummer daarom apart
door. Dat doet nu de site: de post meldt haar bestelling op /admin/collectgo, en de
site haalt de kastickets (met ordernummer) zelf uit het Xtra-profiel van de kring.
Techniek en vallen: `docs/collectgo.md`.

- **Wie bestelt, meldt, zonder apart recht.** Elk lid van een post, werkgroep of
  jaarwerking zet een bestelling op een van zijn eigen groepen, zoals bij de afwas
  van Theokot. Het nummer kennen enkel wie besteld heeft, en een recht dat Beheer
  eerst moet uitdelen, maakt dat niemand het doet.
- **Een post en een evenement of een omschrijving.** De post betaalt; het
  evenement of de omschrijving zegt waarvoor. Een bestelling die bij geen
  evenement op de site hoort (drank voor een vergadering), krijgt een paar woorden
  in plaats van een verzonnen evenement.
- **Beheer ziet alles en koppelt de rest** (`collectgo.manage`): een kasticket
  waarvan niemand het nummer meldde, koppelt Beheer zelf aan een post, en dat telt
  dan als een gemelde bestelling. Een post ziet enkel de bestellingen van haar
  groepen, en enkel de kastickets daarvan.
- **Het ordernummer is de sleutel, en uniek.** Een tweede melding van hetzelfde
  nummer wordt geweigerd met de post waar het al op staat, in plaats van twee
  posten dezelfde factuur te geven.
- **De achtergrondtaak doet om de zes uur een ronde, niet vaker.** Elke ronde na
  een uur vraagt Xtra een bevestiging per mail aan transport@vtk.be, die via de
  groep Logistiek bij mensen landt. Een kasticket dat een paar uur later
  binnenkomt, stoort Beheer niet; twintig mails per dag stoort Logistiek wel.
- **De site laat nooit een sms vertrekken, ook niet met een beheerder erbij.**
  Wil Xtra er een sturen, dan stopt de aanmelding en zegt het scherm waarom. De
  aanvraag die de sms verstuurt, staat nergens in de code (een test bewaakt dat).
  Het wachtwoord tikt enkel een beheerder in, nooit de achtergrondtaak.
- **Elke aanvraag naar Xtra loopt langs de relay van de deurscanner**, dezelfde
  als die van de prijsscan (`PRICE_BROWSER_PROXY`), en zonder relay praat de
  site niet met Xtra. Xtra vraagt een sms wanneer een aanmelding er verdacht
  uitziet, en een IP van een datacenter ziet er verdacht uit; langs een gewone
  verbinding komt die vraag zelden.
- **Het wachtwoord tikt een mens in, in zijn eigen browser.** Vanaf de server
  (ook langs de relay) volgde op het wachtwoord een sms. Een beheerder meldt
  daarom aan in zijn browser en plakt de aanvragen als cURL op Verbinding; de
  server neemt die sessie over en gaat zelf verder met de mailcode. Opnieuw
  overnemen wanneer de sessie bij Xtra afloopt, is de prijs; een sms naar de
  telefoon van het account is dat niet waard.
- **Het Xtra-wachtwoord staat in de site, versleuteld, en niet in de omgeving.**
  Beheer kan het zo zelf wijzigen wanneer het account een ander wachtwoord krijgt,
  zonder iemand met toegang tot de server.

## Back-ups van de site

Enkel de fotoalbums gingen naar Google Drive. Van de database, de wachtwoordkluis
en de opgeladen bestanden (bonnetjes, affiches, pdf's) bestond geen enkele
automatische kopie. Sinds december 2026 gaat dat elke nacht mee
(`scripts/site-backup.sh`). Techniek, opzet en terugzetten: `docs/backups.md`.

- **Versleuteld, anders dan de foto's.** In de dump zitten ledengegevens,
  bestellingen en deurlogs, en in de configuratie elk geheim van de site; de
  gedeelde drive is leesbaar voor iedereen die er lid van is. De namen blijven
  leesbaar, zodat je in Drive ziet welke nachten er zijn.
- **De wachtzin staat niet in de wachtwoordkluis (alleen).** De kluis draait op
  dezelfde server en zit zelf in de back-up; wie de server kwijt is, is dan ook
  de sleutel kwijt. Ze hoort op papier of in een andere wachtwoordmanager, bij
  minstens twee mensen.
- **30 dagen elke nacht, daarvoor één per maand, tot ongeveer zes maanden.** Lang
  genoeg om een fout te vinden die pas het volgende semester opvalt, kort genoeg
  om iemand die vraagt om verwijderd te worden een einddatum te geven. Langer
  bewaren is een vraag voor het bestuur, geen instelling om stil op te trekken.
- **Een verwijderd bestand blijft even lang in de back-up** als de dumps die er
  nog naar verwijzen. De opruiming van de bucket (zie hierboven) heeft zelf nog
  altijd geen prullenmand; dit is het vangnet erachter.
- **Terugzetten is een handeling op de server, geen knop in de admin.** De hele
  database terugdraaien wist elke bestelling en betaling van sindsdien. Het gewone
  geval is de dump ernaast laden en enkele records terughalen.

## Geen gele rail op een afgeronde kaart

Een uitgelichte kaart, een melding of een gekozen optie kreeg een geel streepje
links (`inset 3px 0 0 var(--yellow)`). Op een kaart met afgeronde hoeken buigt
dat streepje mee met de hoek, en dat las als een glitch, niet als een accent.
In december 2026 is het op vraag overal weggehaald: admin, publieke site,
uitleendienst en Fakbar.

- **Uitgelicht of gekozen wordt een inktrand** (`border-color: var(--ink)`), of
  niets wanneer de kaart al iets anders draagt (een vinkje, een achtergrond, een
  status). Een witte kaart met een dunne rand volstaat voor een melding.
- **Een rechte lijn mag blijven**: op een tabelrij (eigen afwasbeurt, een
  ongezien rekeningetje, de beste ronde), naast een regel tekst zonder afronding,
  in het mobiele menu, en de rand van een mail (links recht afgesneden).
- **Een citaat (pull quote) houdt zijn balk**: dat is typografie in de tekst, en
  de balk tekent zichzelf bij het scrollen.

## Een ticketevent is van de hele post

Bij het aanmaken van een ticketverkoop kreeg de eigenaarspost een
`MANAGER`-grant met scope `LEADS_ONLY`: enkel de verantwoordelijke kon de
verkoop beheren. Een cantus of TD wordt zelden door de lead alleen
georganiseerd, dus sinds december 2026 krijgt **elk lid** van de post die grant
(`ALL_MEMBERS`).

- **Ook voor wat al bestond**: de migratie zette de standaardgrant van de
  eigenaarspost op `ALL_MEMBERS`, en gaf een event zonder grant voor zijn eigen
  post er een. Een grant voor een andere post of met een andere rol bleef staan.
- **`MANAGER`, niet `OWNER`**: terugbetalen, de financiële cijfers en de toegang
  zelf beheren blijven bij de maker (die een eigen `OWNER`-grant krijgt) en bij
  wie `tickets.manageAll` heeft. Wie meer nodig heeft, krijgt het op het tabblad
  Toegang.
- Op de kalender was dat al zo: een evenement hoort bij een groep, en elk lid met
  `calendar.create` kan de evenementen van zijn post bewerken.

## Mijn tickets: wat nog komt, de rest achter een knop

Op /account stonden alle bestellingen onder elkaar, op datum van aankoop. Na een
semester cantussen was het ticket van volgende week een van twintig regels. Sinds
december 2026 staat bovenaan enkel wat nog moet komen (het eerstvolgende eerst),
en zit wat voorbij is achter "Eerdere tickets tonen (n)", het recentste eerst.

- **Komend tot het event voorbij is**, niet tot het begint: wie om tien uur op
  een cantus van acht uur zijn ticket zoekt, vindt het nog bovenaan. Zonder
  einde telt de dag waarop het begint.
- **Een `<details>`, geen aparte pagina**: de oudere tickets zijn één klik en
  werken zonder JavaScript; een link naar een bestelling blijft dezelfde.

## Een ticket overdragen

Wie een ticket kocht voor een vriend, stuurde de mail door; het ticket bleef in
het account van de koper staan, en de vriend zag het nergens. Sinds december
2026 staat er per ticket op de bestelpagina "Overdragen": het ticket gaat naar
het account met het r-nummer dat je intikt (`lib/ticketing/transfer.ts`).

- **Een r-nummer, geen zoekfunctie.** Zo kan niemand met deze knop opzoeken wie
  er een account heeft of hoe iemand heet: je moet het volledige nummer al
  kennen, en je hoort vooraf geen naam. Een onbekend r-nummer telt als
  mislukte poging; na tien per uur stopt het. Ook een u-nummer (personeel) mag.
- **Het oude ticket vervalt.** De publieke code en de QR worden vernieuwd. Wat
  de koper nog had (de doorgestuurde mail, de pdf, een wallet-pas, of de code om
  met de hand in te tikken aan de scanner) werkt niet meer. Anders zouden twee
  mensen met hetzelfde ticket aan de deur staan.
- **De bestelling blijft van de koper.** Betaling, terugbetaling, de
  boekhouding en de telling "zoveel per account" blijven op de koper; de
  deelnemer op het ticket wordt de nieuwe houder (naam, e-mailadres, en het
  r-nummer bij inchecken op studentenkaart). Een mail van het beheer over dat
  ticket (type gewijzigd) en een bericht aan de deelnemers gaan dus naar de
  houder; een annulering met terugbetaling gaat naar wie betaalde.
- **Enkel de houder draagt verder over**, ook terug naar de koper. De koper kan
  een overgedragen ticket niet terugnemen: dat zou de vriend het ticket
  afnemen zonder dat die iets deed.
- **Niet over te dragen**: een gescand ticket, een event dat voorbij of
  geannuleerd is, een ticket met een lopende terugbetaling, en een
  erelidticket (dat is persoonlijk). De doelgroep en het maximum per account
  van de ontvanger worden niet nagekeken: een doorgestuurde mail deed dat ook
  niet, en de deur controleert het ticket, niet wie het kocht.
- **Bestaande tickets** blijven bij hun koper: `Ticket.holderUserId` is leeg tot
  er een overdracht gebeurt, en leeg betekent "de koper".

## Materiaallijsten van de week (uitleendienst)

M15 uit de meeting van december 2026, beslissing D3. Het team wil alle
klaarzetlijsten van een week in één keer, om in de loods af te drukken.

- **Eén knop, het formaat is een instelling.** "Materiaallijsten van deze week"
  staat in `/beheer/kalender` (de week waarin het gekozen bereik begint) en bij
  `/beheer/aanvragen` (deze week). Wat hij geeft, kiest het team één keer in
  `/beheer/instellingen` ("Week downloaden als"): één PDF met alle lijsten na
  elkaar, een zip met een PDF per aanvraag, of beide (een zip met de
  samengevoegde PDF en de losse in een map). Standaard één PDF.
- **Welke lijsten**: dezelfde als "Alles afdrukken" per dag, goedgekeurd of al
  afgehaald, met afhaling van maandag tot en met zondag, op afhaalmoment
  (dag, dan dagdeel met "geen dagdeel" eerst, dan naam).
- **Niet automatisch naar de printer.** De PDF opent in de browser en daar is
  printen één klik; een netwerkprinter in de loods is een ander project.
- **Getekend met `pdf-lib`, niet door een headless browser.** Chromium in de
  image is zwaar. De opmaak bestaat daardoor twee keer (`print-sheet.tsx` en
  `lib/material-list-pdf.ts`), maar de inhoud één keer: beide lezen
  `materialListSheet` in `lib/material-list.ts`. Een regel die op het ene blad
  komt of verdwijnt, doet dat ook op het andere. Met de vakjes Klaar, Mee en
  Terug (M16), Klaar al aangevinkt wanneer de lijn klaargezet is.
- Een eigen `Setting`-rij (`logistiek.weekDownload`) en geen veld in
  `logistiek.settings`: dat blok wordt bij elke opslag van "Algemeen" in zijn
  geheel overschreven.
