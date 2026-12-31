# Hoe de VTK-app gebruikt wordt

Admin › Website › App › Statistieken toont of de app een succes is: hoeveel mensen ze hebben,
hoe vaak ze ze openen, of ze terugkomen, wat ze erin doen, en hoeveel van wat er
besteld wordt uit de app komt in plaats van van de website. Sinds 24 november
2026.

## Wat de app meldt

De app (`src/usage.ts` in vtk-app) stuurt een rapport (`AppUsageReport`) naar
`POST /api/app/v1/gebruik`: bij de start, wanneer ze naar de achtergrond gaat,
en om de minuut zolang er iets te melden is. Het rapport draagt:

- **een installatie-id**: willekeurig, door de app gemaakt bij de eerste start en
  lokaal bewaard. Geen toestel-id van Apple of Google; wie de app opnieuw
  installeert, is een nieuwe installatie.
- **het toestel en de versie**: platform, versie van het besturingssysteem, het
  model (enkel op Android), de appversie, de EAS Update die draait, het kanaal,
  Expo Go of niet, de taal, en of meldingen aan staan. Bewaard als laatste stand
  in `AppInstall`.
- **de sessie**: een id en het begin. Een sessie is gebruik zonder pauze van een
  halfuur of langer; ze begint bij een koude start of wanneer de app na zo'n
  pauze terug op de voorgrond komt. Elk rapport telt de seconden op de voorgrond
  erbij (`AppSession.activeSeconds`).
- **de schermen**: het routepatroon uit expo-router (`evenement/[id]`, nooit de
  id zelf) of een tabblad binnen een scherm (`kalender:planning:semester`), met
  hoe vaak. Per dag, installatie en scherm één rij (`AppScreenDay`).
- **losse gebeurtenissen**, zoals een tik op een pushbericht (`push_open`), in
  `AppAction`.

Wie ingelogd is, krijgt zijn `userId` bij de installatie en de sessie. Zo kan het
beheer "hoeveel leden hebben de app" tellen. De statistieken tonen enkel totalen,
nooit een lijst van wie wat deed.

## Wie heeft de app

Het tabblad Wie heeft de app (`/admin/app/gebruikers`, `lib/app-users.ts`) toont
per persoon óf die de app heeft: op welk toestel, sinds wanneer, wanneer laatst
geopend, de appversie en of meldingen aan staan, en hoeveel uur die al via de
app heeft gestudeerd. Voor het praesidium van dit werkingsjaar (standaard), de
leden van dit academiejaar, elk account met de app, wie de app heeft maar niet in
het praesidium zit, of wie de app heeft maar niet aan de faculteit studeert. Wie
de app niet heeft, staat bovenaan.

- **Niet aan de faculteit** (`?groep=andere-faculteit`) is elk account met de app
  waarbij `User.firwStudent` uit staat: studenten die niet tot de kring horen.
  Wie nooit gecontroleerd werd (`firwStudentChangedAt` leeg, geen KU
  Leuven-login met userinfo sinds die kolom bestaat), staat er ook bij, maar met
  "nooit gecontroleerd" in de kolom Faculteit en een eigen telling: dat is "niet
  gevraagd", niet "een andere faculteit".

- **De app hebben is ooit ingelogd in de app.** Een installatie zonder login is
  van niemand; die persoon staat bij "zonder de app".
- **Twee bronnen**: `AppInstall` (sinds 24 november 2026, houdt de laatste
  `userId` ook na uitloggen) en `AppPushDevice` (ook van voor die update). Wie de
  app eerder had en de update nog niet opende, staat enkel in die tweede.
- **Wat iemand in de app deed (schermen, sessies, bestellingen), staat hier niet,
  behalve de studietijd.** Die komt uit `StudySession` (sinds december 2026, op
  vraag): de som van de sessies van die persoon, met wat nu loopt meegerekend
  via `netSeconds`, zodat het cijfer klopt met wat het lid zelf ziet. Wie nog
  geen sessie startte heeft een streep. De rest blijft bij de totalen van de
  statistieken.
- Het tabblad vraagt `users.view` naast `home.edit`: het toont namen en
  e-mailadressen. Zie `docs/design-decisions.md`, "Wie heeft de app".

Een rapport dat niet aankomt, gaat met het volgende mee; er gaat niets naar
schijf. Lukt ook dat niet (geen netwerk tot de app sluit), dan is dat stuk
gebruik weg. Dat is aanvaardbaar voor statistiek, en het houdt de app vrij van
een schrijfwachtrij.

## App of website

Wat er via de app besteld wordt, herkent de site zelf:

- **Tickets** dragen het in `TicketOrder.source` = `app`. De checkout zet dat
  voor elke aanvraag met de kop `X-VTK-Client: app`, ook als de app geen
  `source` meestuurt. In de ticketstatistieken heet die bron "VTK-app".
- **Broodjes, cursusdienst, piano**: hun app-route (`/api/app/v1/theokot/order`,
  `/cudi/bestellen`, `/piano/reservatie`) zet een `AppAction` met de id van wat
  ze maakte. Die routes zijn enkel voor de app, dus elke aanroep telt.
- **Shiften** gaan voor de site en de app langs `/api/shift/register`; daar telt
  enkel een aanvraag met de kop `X-VTK-Client`.

`recordAppAction` vangt elke fout op: statistiek mag een bestelling nooit doen
mislukken. De cursusdienst houdt haar eigen bestellingen bij op cudi.vtk.be,
dus daar toont het beheer enkel wat uit de app kwam.

## Wat de cijfers betekenen

- **Actief**: een installatie met een sessie in die periode.
- **Plakkerigheid**: gemiddeld dagelijks actief gedeeld door maandelijks actief.
  Boven 20% is een app een dagelijkse gewoonte.
- **Leden met de app tegenover actieve leden**: de noemer is wie de laatste 30
  dagen een sessie had op vtk.be of in de app (`session.updatedAt`).
- **Terugkomen na een dag, week, maand**: van de installaties uit de periode, het
  deel met een sessie minstens zo lang na de eerste start. Wie nog niet zo lang
  geleden installeerde, telt voor die termijn niet mee.
- **Cohorten**: per installatieweek het deel dat de app in week 0, 1, 2, ... nog
  opende. Een week die nog niet voorbij is, blijft leeg en is geen 0.

Alle dagen zijn dagen in Brussel. De cijfers beginnen op de dag van de eerste
installatie; een periode die vroeger begint, wordt ingekort.

Statistieken, Blokken en Wie heeft de app komen uit een cache in het geheugen
van de server (`lib/appAdminCache.ts`): een minuut vers, en tot tien minuten oud
getoond terwijl op de achtergrond een nieuwe berekening loopt. Naast de periode
staat wanneer de cijfers berekend werden. Wie een van de drie opent, laat
meteen de twee andere voorrekenen, zodat wisselen niet meer op het rekenwerk
wacht. Wat ouder is dan tien minuten, wordt nooit getoond: dan wacht de pagina.

## Leden met de app per dag

Een lid heeft de app vanaf zijn eerste sessie waarin hij ingelogd was
(`min(AppSession.startedAt)` per `userId`). De grafiek loopt altijd per dag, ook
wanneer de rest van de pagina per week tekent. Wie de app enkel had van voor 24
november 2026 en ze sindsdien niet opende, staat er niet in; die staat wel onder
Wie heeft de app (via `AppPushDevice`).

## Waar de downloads vandaan komen

Sinds 14 december 2026 telt `vtk.be/app` elk bezoek (`AppPageVisit`,
`lib/appPageVisits.ts`), met de bron erbij:

- **Een verkorte link** op on.vtk.be die naar `vtk.be/app` wijst, geeft zijn
  slug mee als `?via=` (`app/api/go/[slug]/route.ts`). Discord kreeg
  `on.vtk.be/app-d` en Instagram `on.vtk.be/app`, zodat die twee los staan van
  het gewone adres. Zet in de notitie van zo'n link waar ze staat; de
  statistiek toont die notitie. Een nieuwe link naar `vtk.be/app` verschijnt
  vanzelf als bron.
- **Rechtstreeks**: wie `vtk.be/app` zelf intikt of de QR-code op de affiches
  scant. Een `via` die geen verkorte link naar de app is, telt ook zo.

Per bezoek staat er enkel het soort toestel (iPhone, Android, computer), de app
waarin de link openging (Instagram, Facebook, TikTok, ... aan de user-agent; de
user-agent zelf wordt niet bewaard), en of de pagina meteen naar de winkel
doorstuurde. Geen IP, geen account. Niet geteld: een linkvoorbeeld (Discord,
WhatsApp, een zoekrobot, `isLinkPreviewAgent`), de voorvertoning met `?toon=1`
en een prefetch.

**Een download zelf ziet de site niet.** De App Store en Google Play zeggen niet
wie de app installeerde. Wat we wel weten: een telefoon die op `vtk.be/app` komt,
gaat meteen door naar de winkel. Daarom staat "naar de winkel gestuurd" naast
de nieuwe installaties per dag. Wil je een download echt aan een link koppelen,
dan kan dat enkel op Android, met de install referrer van Google Play in de app
(`?referrer=` op de Play-link, uit te lezen met `expo-application`), en voor
iPhones enkel in de campagnestatistieken van App Store Connect.

`ShortLink.clicks` blijft de teller van de link onder Links. Die telt ook de
linkvoorbeelden en alles van voor 14 december; de kolom "Kliks ooit" toont hem,
zodat de statistiek en het linkoverzicht naast elkaar te leggen zijn.

## Blokken

Admin › Website › App › Blokken (`lib/study-stats.ts`) toont hoe het studeren in
de app gebruikt wordt. **Enkel totalen, nooit wie**: geen namen, geen lijst per
lid, ook niet van wie het meest studeerde (zie "Samen blokken" in
`docs/design-decisions.md`).

- **Elke periode begint ten vroegste op 13 december 2026**, toen de app publiek
  werd (`BLOKKEN_STATS_SINCE` in `lib/statsSince.ts`). Ervoor studeerden enkel
  testers, en die dagen trokken elk gemiddelde naar beneden. Wat "ooit" of "nu"
  zegt (leden die ooit studeerden, groepen, saldo, prestaties in totaal), telt hen
  wel mee. Het tabblad Statistieken heeft deze grens niet.
- **Tegelijk aan het studeren** (`lib/study-concurrency.ts`): per lid de stukken
  waarin een sessie liep, zonder de pauzes met de knop. Een sessie die aan het
  slot geknipt werd en twee toestellen tellen één keer. Per kwartier staat het
  hoogste aantal in dat kwartier; de piek per dag is het hoogste moment van de
  dag. Hier hoort de tijd bij de dag waarop ze viel. Een rij van voor december
  2026 heeft geen tijdstippen van haar pauzes en telt van begin tot einde; een
  pauze van een pomodoro staat nergens opgeslagen en telt mee.
- **Uren per dag** volgen de regel van de app: een sessie hoort bij de dag
  waarop ze begon.
- **Een studeerbeurt** is één keer studeren: de rijen die aan het slot geknipt
  werden (`endedReason` = `lock`, zelfde gebouw), samengevoegd
  (`chainSessions`). Zonder dat telt wie zijn slot wisselt twee korte sessies.
- **Vakken** staan er pas wanneer minstens drie leden het vak zo noemden
  (`SUBJECT_MIN_MEMBERS`), en nooit wanneer het verborgen was.
- Per kwartier gaan hoogstens de laatste 92 dagen naar de browser
  (`MAX_DETAIL_DAYS`); de piek per dag dekt de hele periode.
