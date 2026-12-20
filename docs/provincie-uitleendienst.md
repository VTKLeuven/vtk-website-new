# De provinciale uitleendienst (RentMagic)

De uitleendienst van de provincie Vlaams-Brabant
(`https://uitleendienst.vlaamsbrabant.be`) leent geluid, licht, podia,
walkietalkies en meer uit vanuit drie balies: Leuven, Bekkevoort en Asse. Hun
shop is een app in JavaScript op **RentMagic**, die een JSON-API aanspreekt op
`https://provincievlaamsbrabant.rentmagic.net`.

Wat de uitleendienst van VTK daarmee doet (M24 deel A, beslissing D8): de
publieke catalogus elke nacht lezen, in het beheer een artikel aan een item van
ons koppelen, en een lid op de pagina van dat item laten zien dat hij het ook
bij de provincie kan lenen. De kringkeuzes staan in `docs/design-decisions.md`,
"De catalogus van de provincie (uitleendienst)".

**Niet gebouwd: een bestelling invullen (deel B).** VTK heeft een account bij de
provincie, maar dat blijft buiten de site (D6): geen wachtwoord in de code, een
env-var of een instelling, en de code spreekt geen enkel endpoint aan dat een
aanmelding, een mandje of een bestelling raakt.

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
| `Images[0]` | `imageUrl` | Een pad, absoluut gemaakt op het domein van RentMagic. |
| (afgeleid) | `itemUrl` | `https://uitleendienst.vlaamsbrabant.be/product/details/<slug of ID>` |

Niet bewaard: `LongDescription` (HTML), `Properties`, `ItemAttachments`
(handleidingen), `EANCode`, `Stock` (zie hieronder) en de btw-velden.

## Wat de site doet

- **De sync** (`apps/logistiek/lib/provincie/`): `fetch.ts` haalt na elkaar de
  balies, de categorieën en per hoofdcategorie de artikels op, pagina per
  pagina van 100, met anderhalve seconde tussen twee aanvragen, een time-out van
  20 seconden per aanvraag en de `User-Agent` `VTK-uitleendienst-catalogus/1.0`.
  `parse.ts` zet de JSON om (puur, getest in `test/provincie.test.ts` op kleine
  fixtures in `test/fixtures/provincie/`). `sync.ts` schrijft weg en houdt het
  slot en de status bij. Op 20 december 2026: 322 artikels in 14
  hoofdcategorieën, 16 aanvragen, 29 seconden.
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
  minuten.
- **Status**: `Setting` `logistiek.provincieSync` (tijdstip van de laatste
  poging en de laatste geslaagde, aantallen, fout). `/beheer/provincie` toont
  ze. Geen geheim en geen URL; ze staat niet in de MCP-allowlist en hoort er ook
  niet in.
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
  artikel de naam, merk en model, hun foto (zonder referrer), de balies, de
  prijs per periode, een link naar hun pagina en "Beschikbaar van ... tot
  ...?": dat vraagt `/stock` live aan de provincie via
  `provincieAvailabilityAction`, bewaart niets, en houdt een antwoord tien
  minuten in het geheugen van het proces vast. Hoe een lid daar leent, staat er
  niet: dat is nog niet beslist.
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
  aan RentMagic. Een absolute URL naar een ander domein nemen we niet over: de
  CSP (`lib/csp.ts`) laat voor afbeeldingen enkel RentMagic toe.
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
   dat item. Hun foto laadt dan rechtstreeks van RentMagic.

De tests raken de API nooit: `test/provincie.test.ts` gebruikt fixtures en een
nagebootste `fetch`, en `test/integration/provincie.integration.ts` schrijft
met een eigen voorvoegsel in de database.
