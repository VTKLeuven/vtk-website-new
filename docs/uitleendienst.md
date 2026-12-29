# Uitleendienst (logistiek.vtk.be): architectuur & file map

De uitleendienst van VTK Logistiek in `apps/logistiek`: leden vragen per
**evenement** materiaal, vervoer (kar/auto/bakfiets) en flesserke aan; het team
keurt goed en verwerkt afhaling/terugbrengen/betaling. Dit vervangt het
e-mailproces (zie "How to logi"). Productkeuzes: `docs/design-decisions.md`
(§ Uitleendienst). Dit is de technische kaart; het invul- en testwerk dat het team
zelf doet staat in `docs/logistiek-ingebruikname.md`.

## End-to-end flow

1. **Aanvragen**: een ingelogd vtk.be-lid (sessie gedeeld via het
   `.vtk.be`-cookie, remote geverifieerd via `@vtk/auth/remote`) vraagt aan per
   evenement: naam, locatie, startuur, verwachte opkomst, contact, levering. Het
   **aanvragertype wordt automatisch uit de login afgeleid** (praesidiumlid in een
   post -> INTERN namens die post; anders EXTERN met de eigen naam), server-side
   afgedwongen. Materiaal, vervoer (voertuigkeuze) en flesserke (aparte tab, enkel
   praesidium) zijn elk een eigen aanvraag/flow. Het **depot van de provincie**
   (D14) is geen eigen flow maar een tweede bron in `/materiaal` (D15, enkel
   voor wie bij een post, werkgroep of jaarwerking hoort): boven de zoekbalk
   kies je Loods of Depot (`?bron=depot`), en wat je uit beide kiest, wordt één
   aanvraag met `lines` en `UitleenDepotLine`s. Logistiek bestelt de
   depotlijnen na het goedkeuren zelf bij de provincie. Status `REQUESTED`;
   prijzen/waarborgen gesnapshot. Een lid mag zijn aanvraag bewerken zolang ze
   `REQUESTED` is.
2. **Beslissen**: het team (`logistiek.manage`) keurt goed of wijst af in
   `/beheer/aanvragen` (Materiaal › Aanvragen) of `/beheer/flesserke/aanvragen`
   (Flesserke › Aanvragen; tabs per aanvragertype, last-minute badge; een
   gemengde aanvraag van voor de aparte formulieren staat in beide en opent bij
   materiaal) en `/beheer/vervoer`. Een flesserke-aanvraag heeft een eigen
   pagina, `/beheer/flesserke/aanvragen/<id>` (M26): het team beslist er per
   lijn (goedkeuren, weigeren, het aantal bijstellen, een nota), elke klik meteen
   bewaard, en zet het in één keer door met **Bevestigen**. Zie "Flesserke per
   lijn beslissen" hieronder. Bij goedkeuring kiest het team `ONLINE`/`OFFLINE`. De
   **harde voorraadcheck** loopt in een Serializable-transactie: materiaal =
   quantity min overlappende `APPROVED`/`PICKED_UP` in de periode; flesserke =
   quantity min status-gebaseerd gereserveerd (`REQUESTED`, `APPROVED` en
   `PICKED_UP`: flesserke reserveert al vanaf het indienen, en dezelfde controle
   loopt ook bij het indienen en bij een bewerking door het lid, zie
   `checkFlesserkeStock`); vervoer = geen twee `APPROVED`
   ritten van hetzelfde voertuig op hetzelfde moment. Het team mag een `APPROVED`
   aanvraag bewerken; de save hercheckt dan de voorraad in dezelfde tx.
3. **Vervoer**: tarief per voertuig (team-configureerbaar: gratis/per uur/per
   km/vast). Chauffeur is optioneel bij goedkeuring en wordt later toegewezen; de
   keuzelijst is de post Logistiek plus de zelf toegevoegde chauffeurs (zie
   "Chauffeurs" hieronder).
   Prijs is `null` tot ze gekend is (per km: bij afronden voert het team de
   kilometers in). Het team kan het voertuig wisselen (re-snapshot + herberekening).
4. **Betalen**: enkel de huurprijs gaat online (Mollie/mock); de waarborg blijft
   cash bij afhaling. `OFFLINE` markeert het team aan de balie.
5. **Klaarzetten en meegeven**: in Logikot (`/beheer/logikot`, M28) per dag en
   per evenement, op papier of op een telefoon, met Klaar en Mee per lijn
   (loods, depot en flesserke). Zie "Logikot" hieronder.
6. **Afhalen/terugbrengen**: `PICKED_UP` -> `RETURNED`. Bij flesserke voert het
   team per lijn het teruggekeerde (gesloten) aantal in; het verbruik
   (`quantity - returned`) wordt in dezelfde tx van de flesserke-voorraad
   afgeboekt. Daarna "waarborg terug".

## Woordenlijst

Eén woord per ding, overal op het scherm (N1 uit de audit van november 2026).
Daarvoor heette de publieke bezettingspagina "Transportplanning",
"Bezettingsoverzicht" en "Publieke bezetting", en stuurde een melding mensen naar
"Mijn aanvragen" terwijl de pagina "Mijn reservaties" heette.

| Op het scherm | Wat het is | Adres |
| --- | --- | --- |
| Materiaal | De catalogus, en een materiaalaanvraag indienen; boven de zoekbalk de bron: Loods of Depot (D15) | `/materiaal`, `/materiaal?bron=depot` |
| Een artikel uit het depot | Het detailvenster van een artikel van de provincie, zoals dat van een item; `/depot` stuurt door naar `/materiaal?bron=depot` | `/materiaal/depot/<nummer>` |
| Transport | Een rit aanvragen met de kar, de auto of de bakfiets | `/vervoer` |
| Mijn aanvragen | Alles wat je aanvroeg: materiaal, flesserke en ritten | `/reservaties` |
| Transportplanning | Publiek: wanneer een voertuig bezet is (in het beheer: "Ledenweergave") | `/vervoer/planning` |
| Logikot | Beheer: de week van de loods per dag en per evenement, afdrukken, en de digitale lijst om Klaar en Mee aan te tikken (M28) | `/beheer/logikot`, `/beheer/logikot/<aanvraag>` |
| Materiaal › Aanvragen | Beheer: materiaalaanvragen beslissen (de groep Materiaal in de zijbalk, met Inventaris ernaast) | `/beheer/aanvragen` |
| Materiaal › Inventaris | Beheer: de catalogus van de loods | `/beheer/materiaal` |
| Flesserke › Aanvragen | Beheer: flesserke-aanvragen beslissen (M4), per lijn met één Bevestigen (M26); een gemengde aanvraag staat ook bij materiaal | `/beheer/flesserke/aanvragen`, één aanvraag op `/beheer/flesserke/aanvragen/<id>` |
| Ritaanvragen | Beheer: ritten beslissen en opvolgen | `/beheer/vervoer` |
| Transportplanning | Beheer: de week per voertuig, met chauffeurs en beheeracties | `/beheer/vervoer/week` |
| Provincie | Beheer: de catalogus van de provinciale uitleendienst, en welk artikel bij welk item van ons hoort | `/beheer/provincie` |

Sinds december 2026 (M12 uit de meeting) heten de publieke bezetting en de
weekplanning van het team allebei "Transportplanning": voor Logistiek is het één
planning, met meer of minder details naargelang wie kijkt. Waar het team beide
naast elkaar ziet (de knoppen bij Ritaanvragen, de link in de planning), heet de
publieke kant "Ledenweergave". `/vervoer/bezetting` stuurt door naar
`/vervoer/planning` (`redirects()` in `apps/logistiek/next.config.ts`, met
`?week=` erbij), omdat dat adres in mails, bladwijzers en de app staat.

De andere adressen bleven staan: ze staan in mails, bladwijzers en de agendafeed. In de
code heet het vervoer nog `van`/`transport`; dat ziet niemand.

## Flesserke per lijn beslissen

Een flesserke-aanvraag opent onder Flesserke › Aanvragen op haar eigen pagina
(`app/beheer/flesserke/aanvragen/[id]`, M26). Een oude link naar
`/beheer/aanvragen/<id>` stuurt een aanvraag met enkel flesserke daarheen
(`isFlesserkeOnly` in `lib/request-href.ts`); de pagina stuurt een gemengde
aanvraag terug naar materiaal. Wie een link naar een aanvraag in beheer bouwt,
gebruikt `beheerRequestHref`.

- **Elke klik is meteen bewaard** (`app/actions/beheer/flesserke-aanvragen.ts`):
  goedkeuren of weigeren per lijn, het toegekende aantal (min, plus of getypt,
  na 600 ms of bij het verlaten van het veld) en een nota voor het lid. Een
  hoger aantal of een geweigerde lijn die toch weer toegekend wordt, controleert
  de voorraad van dat ene product. Een geweigerde lijn of een verlaagd aantal
  geeft de voorraad meteen vrij.
- **Het lid ziet niets tot Bevestigen.** Per klik geen mail en geen regel in de
  historiek (die zou de badge "gewijzigd" bij het lid aanzetten), en
  `memberFlesserkeLines` toont zolang de aanvraag `REQUESTED` is wat het lid
  vroeg.
- **Bevestigen** (`confirmOutcome`): minstens één lijn goedgekeurd wordt
  `APPROVED`, met de toegekende aantallen; een lijn die nog open staat, gaat mee
  zoals ze staat, net zoals bij het goedkeuren van materiaal. Elke lijn
  geweigerd wordt `REJECTED`, en dan is de nota de verplichte reden. Eén regel in
  de historiek met wat anders ging dan gevraagd (`confirmNote`) en de gewone
  mail, die nu ook de toegekende en geweigerde flesserke-lijnen noemt.
- **De hele aanvraag afwijzen** zit achter een bevestiging met een verplichte
  reden en weigert elke lijn. Terugdraaien zet ze weer open, na een
  voorraadcontrole.
- **Een bewerking door het lid** volgt `carryFlesserkeMemberEdit`: een
  ongewijzigd gevraagd aantal houdt de beslissing, een ander aantal is een
  nieuwe vraag. Een bewerking door het team (`carryFlesserkeTeamEdit`) houdt de
  beslissing en het gevraagde aantal.
- **Overal waar flesserke geteld wordt, telt enkel wat voorraad houdt**:
  `flesserkeReserved`, de houders op `/beheer/flesserke`, het terugbrengen en
  het verbruik, het printblad en de dag-afdruk, de agenda en de week, de
  evenementenpagina's, de lijst met aanvragen en het BO-budget op vtk.be
  (`apps/web/lib/bo/budget/flesserkeStock.ts`).
- Een aanvraag van voor M26 telt zoals voordien: de migratie
  `20261220195656_uitleen_flesserke_lijnbeslissing` zette de lijnen van een
  beslist aanvraag op wat de aanvraag zei, en `requestedQuantity` blijft er
  `NULL`.

## Twee talen

De ledenkant volgt de taalcookie (`vtk-logistiek-locale`), het beheer blijft
Nederlands. Drie plekken, elk met een eigen reden (N3 uit de audit van november
2026):

- **Vaste teksten** staan in een woordenboek: `lib/copy.ts` voor wat op meerdere
  schermen staat (los van `next/headers`, dus ook in een clientcomponent te
  gebruiken), en een `copy.ts(x)` naast de componenten voor één scherm
  (`app/ritten/beschikbaarheid/copy.tsx`, `components/transport-calendar/copy.tsx`).
  Schrijf geen nieuwe `en ? ... : ...`-ternary; verhuis een bestaande naar het
  woordenboek wanneer je het bestand aanraakt.
- **De gedeelde kalender** neemt een `locale` (standaard Nederlands): de
  planning geeft niets mee, de publieke bezetting en het intekenscherm de taal
  van de bezoeker.
- **Meldingen van de ledenacties**: de Nederlandse zin in `app/actions/uitleen.ts`
  is de bron, `lib/action-translations.ts` vertaalt aan de rand
  (gettext-stijl). `test/action-translations.test.ts` faalt voor een nieuwe zin
  zonder vertaling. De validatie van het aanvraagformulier (`buildReservationData`,
  `buildTransportBookings`) krijgt de taal mee en gebruikt `lib/form-messages.ts`.

## Datamodel (packages/db/prisma/schema.prisma)

| Model | Wat |
| --- | --- |
| `UitleenCategory` / `UitleenItem` | Catalogus. `isSet` + `UitleenSetContent` (vrije-tekst inhoud, telt niet apart mee), `photoKey`, locatie (`locationShelf`/`Rack`), `condition` (informatief zolang het item geen exemplaren heeft). Soft-delete via `active`. |
| `UitleenEvent` | Optionele koepel boven materiaal-, flesserke- en vervoeraanvragen van hetzelfde evenement (A8). `onDelete: SetNull`: verwijderen is loskoppelen. `calendarEventId` koppelt aan een kalenderevenement op vtk.be: aangevinkt bij "Logistiek nodig", en naam/locatie/uren volgen dat evenement. |
| `UitleenRequestTemplate` / `...Line` / `...DepotLine` | Vaste set materiaal die het aanvraagformulier invult (M17): `...Line` uit de loods (naar `UitleenItem`), `...DepotLine` uit het depot van de provincie (naar `ProvincieItem`, `Restrict` zoals de loods; een sjabloon weghalen neemt beide mee). Beheerd door Logistiek in Beheer › Sjablonen (met de hand, met dezelfde keuze Loods of Depot als op `/materiaal`), of vanaf een aanvraag ("Bewaar als sjabloon"); een post maakt er een uit zijn mandje ("Sjabloon maken"). Elke actie die lijnen schrijft, kijkt de artikels van het depot na op de server: bestaat, niet `missingSince`, aantal tussen 1 en `maxPerCustomer` (afgetopt, met een melding). De regels staan puur in `lib/request-template.ts`, ook het toepassen en "Toch niet". Zie "Sjablonen met materiaal uit het depot" in `docs/provincie-uitleendienst.md`. |
| `UitleenItemUnit` | Eén fysiek exemplaar met een eigen staat, optioneel per item. Bestaan er exemplaren, dan is `item.quantity` de telling van de bruikbare (actief en niet KAPOT), bijgehouden door `syncItemQuantityFromUnits`. |
| `UitleenReservation` + `UitleenReservationLine` | Aanvraag met event-context + `requesterType` (+ `groupId`/`requesterName`), dagbereik, snapshots. Statusmachine `REQUESTED -> APPROVED/REJECTED/CANCELLED -> PICKED_UP -> RETURNED`. Per lijn: `note` (M15), `lineStatus` + `adminNote` (beslissing en teamnota per lijn), `requestedQuantity` (wat het lid vroeg; `quantity` is wat toegekend is, `NULL` = gelijk aan `quantity`, zie `lib/line-grant.ts`), `preparedAt`/`preparedById` (klaarzetten, A7) en `takenAt`/`takenById` (Mee, M28; zie "Logikot"). `pickupPart`/`returnPart` zijn een afspraak tussen mensen: de voorraad rekent op hele dagen. |
| `UitleenVehicle` | Voertuig (kar/auto/bakfiets); `pricingMode` (FREE/PER_HOUR/PER_KM/FLAT) + `rateCents`, team-configureerbaar. `pattern` = de arcering in de transportplanning, `icon` = het icoon in een ritblok (`null` = automatisch, uit de code), `requestableByMembers` = mogen leden het zelf aanvragen (uit voor een gehuurd busje). |
| `UitleenTransportBooking` | Rit met voertuig, tijdvenster, chauffeur, tarief-snapshot, `kilometers`/`priceCents` (nullable). `cargoNote` = wat er mee moet (ronde 3). |
| `UitleenTransportBooking.seriesId` | De reeks waartoe een herhaalde rit hoort (F6.22). `NULL` = geen reeks. Geen tabel: zie "Herhaalde ritten" hieronder. |
| `UitleenTransportHelper` | Bijrijder op een rit: naam + optioneel nummer, `addedById`. Vervangt `helpersNote`/`helpersPhone`, die voor bestaande ritten blijven staan. Ook achteraf te wijzigen door de aanvrager, een collega van dezelfde post, of het team. |
| `UitleenTransportNote` | Eigen nota bij een rit (F4.20), met auteur en `visibility` (`PRIVE` / `POST` / `POST_EN_LOGISTIEK`). Naast `memberNote` en `adminNote`, die bij de rit zelf horen en er één keer op staan; hier kunnen er meer zijn, elk van iemand anders. `PRIVE` is letterlijk privé, ook voor Logistiek: de queries halen andermans privénota niet eens op. Enkel de auteur wijzigt of wist ze. |
| `UitleenReservationNote` | Opmerking bij een materiaal- of flesserke-aanvraag (M18): "box 3 was kapot". Met auteur (optioneel: `SetNull`, de opmerking blijft staan wanneer het account verdwijnt), `visibility` (`TEAM` of `AANVRAGER`) en optioneel het item waarover ze gaat (`itemId` + `itemName` als momentopname, geen `lineId`: een bewerking maakt alle lijnen opnieuw aan). Het team schrijft op de detailpagina en bij het terugbrengen; de aanvrager en de leden van zijn post op `/reservaties/<id>`, altijd op `AANVRAGER`. Enkel de auteur past aan; weghalen mag ook het team. De regels staan in `lib/reservation-notes.ts`, de acties in `app/actions/opmerkingen.ts`. In de historiek staan ze uit hun eigen tabel, niet uit de auditlog. Geen mail. |
| `UitleenDriver` | Chauffeur die het team zelf toevoegt (uniek per `userId`, met notitie en `addedById`). Niet werkingsjaar-gescoped; verwijderen laat toegewezen ritten staan. `colorIndex` overschrijft de kleur die uit zijn id volgt. |
| `UitleenDriverAvailability` | Wanneer een chauffeur kan rijden: vensters, geen rooster, elk met een `kind` (`JA`, `LIEVER_NIET`, `NOOD`). Een hint voor de planning, geen blokkade. |
| `UitleenDriverAvailabilityNote` | Eén vrije nota per chauffeur per week (F4.5), naast de nota per venster. "Die week examens" hoort bij de week en niet bij een uurvak. Leeg maken wist de rij; het team leest ze onder de beschikbaarheidsstrook in de planning. |
| `UitleenFeedToken` | Abonneerbare `.ics`-feed op de planning (`TEAM` of `DRIVER`). Enkel de sha256 staat opgeslagen; `revokedAt` in plaats van verwijderen. |
| `UitleenFlesserkeCategory` / `UitleenFlesserkeItem` / `UitleenFlesserkeLine` | Verbruiksstock (vervaldatum, merk, Colruyt-link). Lijnen hangen aan `UitleenReservation`. Gereserveerd (lijnen van aanvragen in `REQUESTED`, `APPROVED` of `PICKED_UP`, behalve een geweigerde lijn) en beschikbaar (voorraad min gereserveerd) worden berekend, nooit opgeslagen; `returnedQuantity` legt het verbruik vast, en pas dan zakt de voorraad. Per lijn sinds M26 ook `lineStatus`, `requestedQuantity` en `adminNote`, met dezelfde betekenis als bij een materiaallijn: `quantity` is wat toegekend is, `requestedQuantity` wat het lid vroeg (`NULL` = gelijk aan `quantity`). Wat voorraad houdt, staat in `HOLDING_FLESSERKE_LINE` (`lib/flesserke-decision.ts`). Sinds M28 ook `preparedAt`/`preparedById` en `takenAt`/`takenById` voor Klaar en Mee in Logikot. |
| `CollectEnGoOrder` / `...Line` / `CollectEnGoProductMatch` | Een uitgelezen Collect&Go-bevestigingsmail: de boodschappen van een evenement, op zijn materiaallijst. Gaat nooit als geheel in de flesserke-voorraad; wat na het evenement over is, wordt gescand (M31). Lijnen bewaren aantal, prijs, leeggoed, de notitie van de besteller ("Acti - livecantus") en, na een scan, het item (`flesserkeItemId`); `...ProductMatch` onthoudt naar welk item een Colruyt-product ging. `status`, `importedAt` en `importedQuantity` zijn van de import van voor M31 en worden niet meer geschreven. Zie "Collect&Go-bestellingen" hieronder. |
| `UitleenDepotLine` | Een artikel uit het depot van de provincie op een aanvraag (D14). Hangt aan `UitleenReservation` zoals een materiaallijn, maar wijst naar een `ProvincieItem` (`Restrict`: een artikel met lijnen wis je niet; de sync wist sowieso niets). Naam en `rentMagicId` als momentopname, `quantity`/`requestedQuantity`/`lineStatus`/`note`/`adminNote` zoals bij materiaal, plus `warehouse` (de balie die Logistiek kiest, een van `ProvincieItem.warehouses`) en `orderedAt`/`orderedById` (het vinkje "Besteld bij de provincie"), plus `preparedAt`/`preparedById` en `takenAt`/`takenById` voor Klaar en Mee in Logikot (M28). Neemt geen voorraad van VTK in; geen prijs. Staat in dezelfde aanvraag als de lijnen uit de loods (D15). Het lid bewerkt ze in het materiaalformulier met dezelfde regels als een materiaallijn (`planDepotMemberEdit` in `lib/depot.ts`), behalve een lijn met `orderedAt`: die blijft staan. Het teamformulier laat ze staan; het team stuurt ze per lijn bij in het blok "Uit het depot (provincie)". Zie `docs/provincie-uitleendienst.md`. |
| `ProvincieItem` / `ProvincieItemMatch` | De publieke catalogus van de provinciale uitleendienst (RentMagic), elke nacht gelezen (M24). `missingSince` in plaats van wissen, de foto als link. `...Match` koppelt een artikel aan een `UitleenItem`, veel-op-veel. Zie `docs/provincie-uitleendienst.md`. |
| `UitleenPayment` / `UitleenPaymentWebhook` | Spiegel van `TicketPayment`; `provider` vrije string; precies één van `reservationId`/`transportBookingId`. |

## Materiaal van het Theokot

Het Theokot leent zijn eigen materiaal uit (glazen, tv en consoles, pooltafel,
spellen, het Stockot) via dezelfde tabellen, hetzelfde formulier en dezelfde
acties als Logistiek, maar los ervan. De kringkeuzes staan in
`docs/design-decisions.md`, "Het Theokot leent zijn eigen materiaal uit".

- **`owner` (`UitleenOwner`: `LOGISTIEK` of `THEOKOT`)** staat op
  `UitleenCategory`, `UitleenItem` en `UitleenReservation`, met `LOGISTIEK` als
  default. Een aanvraag heeft precies één eigenaar en enkel zijn items: geen
  depot, flesserke, levering, Collect&Go, sjabloon, Logikot of weeklijst bij het
  Theokot. Namen, mailadres en teksten per eigenaar: `lib/owner.ts`.
- **Een nieuwe query over materiaal of aanvragen kiest een eigenaar.** Zonder
  `owner` in de `where` toont een lijst van Logistiek ook wat van het Theokot is,
  en niets waarschuwt daarvoor. `test/integration/theokot.integration.ts` bewaakt
  de lijsten, de catalogus, de inventaris en de meldingen.
- **Rechten**: `logistiek.theokot`, los van `logistiek.manage`; het ene geeft het
  andere niet (een superadmin heeft beide). Een beheeractie leest de eigenaar uit
  de rij en nooit uit wat de client stuurt: `lib/owner-access.ts`
  (`requireReservationManage`, `requireLineManage`, `requireItemManage`,
  `requireCategoryManage`). Een nieuwe actie op een aanvraag of een item
  gebruikt die, en niet `requireManage`. Een testmock van `@/lib/session` heeft
  dus ook `requireOwnerManage` nodig.
- **Rol**: `theokot-materiaal`, aan de post `THEOKOT` voor de groco (LEADER);
  iemand anders krijgt ze los op vtk.be.
- **Leden**: `/materiaal?bron=theokot`, de derde bron naast Loods en Depot. Het
  mandje is gedeeld; bij het indienen maakt `createReservationAction` er in één
  transactie twee aanvragen van. Kan een van de twee niet, dan wordt er niets
  bewaard. Enkel voor de interne werking, niet voor externen.
- **Beheer**: `/beheer/theokot/aanvragen` en `/beheer/theokot/inventaris`, met
  dezelfde componenten als Logistiek (`RequestDetail`, `RequestPrint`,
  `InventoryManager`, elk met `owner`). Een link onder de verkeerde eigenaar
  stuurt door; bouw links met `lib/request-href.ts`.
- **Melding**: soort `theokot` in de teammelding, naar iedereen met
  `logistiek.theokot` dit werkingsjaar (`theokotRecipients`), niet naar de rol
  admin of naar superadmins. Er is geen adreslijst en geen eigen voorkeur.
- **Tekeningen**: een item zonder foto krijgt een tekening uit
  `components/theokot-drawing.tsx`, gekozen op de naam, dan op de categorie. Een
  opgeladen foto gaat voor.
- De eerste inventaris staat in de migratie `20261229120000_uitleen_theokot`.

## Een veld toevoegen aan een rit

Wat een nieuwe kolom op `UitleenTransportBooking` doet met de ritten die er al
staan, hangt af van wat je toevoegt. De regel erachter is er maar één.

- **Een rit uit vorig jaar is geen rit van vandaag met lege velden.** Ze is
  afgesproken onder de regels van toen. Een nieuwe kolom verandert daar niets
  aan, en een backfill die doet alsof ze er toen al was, verzint geschiedenis.
- **Leeg betekent "niet gevraagd", nooit "nee".** Een oude rit zonder
  `cargoNote` is geen rit zonder lading; het is een rit waarvan niemand de
  lading noteerde. Elk scherm dat zo'n veld toont, moet dat verschil kunnen
  maken.
- **Snapshots worden nooit herrekend.** `pricingMode` en `rateCents` staan op de
  rij omdat het tarief van dat moment telt. Een tariefwijziging raakt geen
  enkele bestaande rit, en dat is geen achterstand maar de bedoeling.

| Wat je toevoegt | Krijgen bestaande ritten het? |
| --- | --- |
| Nullable kolom (`cargoNote`, `assignedGroupId`) | Ja, als `NULL`. Elk scherm dat het toont, moet "niet ingevuld" aankunnen. |
| `NOT NULL` met een default (`plannedByTeam`) | Ja, ze krijgen de default. Postgres 11+ doet dat zonder table rewrite, dus ook op een volle tabel snel. Maar de default is voor oude rijen meestal fout; dan hoort er een backfill bij. |
| `NOT NULL` zonder default | Nee, de migratie faalt op een niet-lege tabel. Voeg nullable toe, backfill, span pas in een tweede migratie aan. |
| Nieuwe tabel (`UitleenTransportHelper`) | Nee, nul rijen. Oude ritten houden wat ze hadden (`helpersNote`, `helpersPhone`), en die kolommen blijven daarom staan. |
| Snapshot-veld (`rateCents`, `pricingMode`) | Nee, en dat blijft zo. Een oude rit houdt de prijs die ze toen kreeg. |
| Afgeleide waarde | Enkel met een expliciete backfill in de migratie. Kan de oude waarde niet geweten zijn, dan hoort de kolom nullable te blijven. |

### Twee precedenten

- **`plannedByTeam`** (`20260911100000_uitleen_transport_planned_by_team`).
  `DEFAULT false` was voor elke bestaande rit fout: ook de ritten die het team
  zelf intekende werden zo onverwijderbaar. De migratie reconstrueert de waarde
  uit `UitleenAuditLog.note = 'ingepland door Logistiek'`, omdat die note uit
  precies één plek in de code komt.
- **`assignedGroupId`** (`20260917160000_transport_group_assignment`). Geen
  backfill, en terecht: er is geen bron waaruit je kan afleiden aan welke post
  een rit van vorig jaar doorgegeven zou zijn. `NULL` is hier het eerlijke
  antwoord. Het gevolg staat wel in de code, en dat is het soort stil verschil
  waar dit hoofdstuk voor bestaat: `tripsForGroups` bereikt zo'n rit enkel nog
  via zijn tweede tak (aangevraagd door de post, mét chauffeur), nooit via de
  tak op `assignedGroupId`.

### Hoe dit afgedwongen wordt

**Vraag het na voor je de migratie schrijft.** "Wat moet hier staan bij ritten
die er al zijn?" is geen technische detailvraag maar een keuze van de kring, en
ze is achteraf duur: een default die voor bestaande ritten onwaar is, staat er
zodra de migratie gedraaid heeft, en niemand ziet het aan het scherm. Kies die
waarde dus niet zelf, ook niet wanneer "leeg" voor de hand lijkt te liggen.
Schrijf het antwoord daarna in de comment van de migratie. Is het "de default is
voor hen fout", dan hoort er een `UPDATE` bij; is het "dat kunnen we niet
weten", dan blijft de kolom nullable.

Dat is geen erewoord maar een klem. Zonder database, dus mee in
`npm run verify` en dus vóór elke push:

- `apps/logistiek/test/rit-kolommen.test.ts` leest de kolommen uit de
  Prisma-DMMF en faalt zodra er één bijkomt die niet in zijn lijst staat, met de
  beslissing erbij.
- Datzelfde bestand faalt ook op een **nieuw model** naast de rit (alles wat
  `UitleenTransport...` heet en niet in `RIT_MODELLEN` staat). Een nieuwe tabel
  is net zo goed een nieuwe feature op een rit: bestaande ritten krijgen er nul
  rijen in, en of dat klopt is een vraag. `UitleenTransportHelper` was precies
  dat geval, en daar moesten `helpersNote`/`helpersPhone` blijven staan.
- Het controleert ook de omgekeerde richting: een kolom die van nullable naar
  `NOT NULL` gaat, is een wijziging die bestaande ritten wél raakt.

Met een database, en dus pas in CI:

- `apps/logistiek/test/integration/oude-rit.integration.ts` maakt een rit zoals
  die er vóór september 2026 uitzag (nieuwe kolommen `NULL`, geen bijrijders)
  en haalt ze door `tripsForDriver`, `tripsForGroups` en `buildTransportFeed`.

Wat de klem **niet** doet: nakijken of je backfill er echt is. Ze dwingt de
beslissing af, niet de uitvoering.

## Toegang & zichtbaarheid

- **Leden**: elk ingelogd vtk.be-lid (`requireSession`) voor materiaal en vervoer;
   the request type is automatically derived (`deriveMemberRequester`). De
   **flesserke-tab** is zichtbaar en bruikbaar voor wie tot de interne werking
   behoort: een post, een werkgroep of een jaarwerking (`session.groups.length > 0`),
   server-side afgedwongen. Een jaarwerking is sinds november 2026 een eigen soort
   `Group` (`type = JAARWERKING`, beheerd op `/admin/jaarwerkingen`) en vraagt aan
   onder het type "werkgroep of jaarwerking". Vóór die tijd bestonden ze niet als
   groep, en telde een jaarwerkinglid als externe. Zie
   `docs/logistiek-transport-ronde-6.md`, F6.27. Werkgroepen horen daar
   dus uitdrukkelijk bij; de teksten zeiden ooit "enkel praesidium" en dat is
   hersteld, want werkgroepen concludeerden daaruit dat het niets voor hen was.
   Ziet een werkgroeplid de tab toch niet, dan hangt zijn account dit werkingsjaar
   aan geen enkele groep: dat is ledenbeheer op vtk.be (`/admin/werkgroepen`), niet
   de uitleendienst.
- **Beheer**: `hasPermission(session, "logistiek.manage")` (`requireManage`). Rol
   `logistiek` (seed) hangt aan de post `LOGISTIEK` (DEFAULT). Het Theokot heeft
   een eigen recht, `logistiek.theokot`; zie "Materiaal van het Theokot".
- **Chauffeurs**: geen permissie, maar data. De keuzelijst (`driverOptions()` in
   `lib/uitleen-server.ts`) is de unie van de leden van de post `LOGISTIEK` in het
   huidige werkingsjaar en de rijen in `UitleenDriver`, die het team beheert in
   `/beheer/chauffeurs`. Een toegevoegde chauffeur krijgt daardoor géén
   `logistiek.manage`: die ziet enkel `/ritten` ("Mijn ritten"), gefilterd op
   `driverId = session.user.id` (`tripsForDriver`). `approveTransportAction` en
   `assignDriverAction` herchecken `isDriver()`, want een toewijzing is meteen
   leestoegang tot die rit.
- **Externen** (wie dit werkingsjaar bij geen enkele groep hoort) kunnen sinds
   ronde 3 kijken maar niets indienen, zolang `externalRequestsOpen` in
   `logistiek.settings` uitstaat. De poort zit in `externalGate` in
   `app/actions/uitleen.ts`, niet enkel in het formulier.
- **Beschikbaarheid en bijrijders horen bij de ledenkant**
   (`app/actions/uitleen.ts`): een chauffeur heeft geen `logistiek.manage`, en
   bijrijders mag ook een collega van dezelfde post wijzigen
   (`vanBookingForMember` bepaalt wie dat is).
- Server actions herchecken altijd; verwachte fouten komen terug (SaveState/
   ActionResult), nooit als throw.

## Betalingen: @vtk/payments

Mollie/mock-gateways gehoist naar `packages/payments`. Logistiek-config in
`lib/payments.ts` (`LOGISTIEK_PAYMENT_PROVIDER`, `LOGISTIEK_PUBLIC_URL`).
Webhook `app/api/uitleen/mollie/webhook`, mock `.../mock/complete`, maintenance
`.../maintenance` (Bearer `LOGISTIEK_MAINTENANCE_SECRET`, `logistiek-worker` in
compose). Returnpagina reconciliëert bij `?betaling=1` (webhook wordt op
localhost weggelaten).

## Mails: @vtk/mail

De SMTP-helper is gehoist van `apps/web/lib/mail.ts` naar `packages/mail`; beide
apps gebruiken hem, inclusief de EHLO- en STARTTLS-lessen die erin zitten.
`apps/web/lib/mail.ts` houdt enkel nog de Theokot-berichten over.

`lib/uitleen-mail.ts` stuurt bij vier momenten: goedgekeurd, afgewezen, gewijzigd
en teruggedraaid (`notifyReservation` / `notifyTransport`). De teksten zelf staan
in `packages/mail/src/logistiek.ts` (`@vtk/mail/logistiek`), als pure functies die
`{ subject, text }` teruggeven; /admin/it/flows toont ze met verzonnen gegevens
(`apps/web/lib/mailPreviews.ts`, groep "Uitleendienst"). Een nieuwe mail krijgt
daar meteen een rij bij. Drie regels, alle drie met een reden (zie
`docs/design-decisions.md`):

1. **Ná de transactie aanroepen**, nooit erin: anders vertrekt er een mail over
   een wijziging die door een rollback niet gebeurd is.
2. **Falen mag de actie niet doen falen**: beide functies vangen zelf en loggen.
3. **De mail draagt de diff** die ook in de historiek staat
   (`describeReservationChanges` in `lib/uitleen.ts`).

`notifyEmail` op `UitleenReservation`/`UitleenTransportBooking` gaat in kopie; het
lid zelf krijgt de mail op zijn voorkeursadres (`emailPreference`).

Sinds ronde 3 gaat er ook een mail de **andere kant** op: de teammelding
(`sendTeamDigests`, `notifyTeamIfUrgent`) waarschuwt het team zodra er iets
ingediend wordt, met per soort (materiaal, flesserke, transport) een eigen lijst
adressen in `logistiek.settings`. Een lege lijst betekent geen mail, en
`/beheer/instellingen` zegt dat in het rood. Dezelfde drie regels gelden: ná de
write, faalt nooit de actie, en enkel bij het indienen.

Annuleert een lid iets wat het team al zag of goedkeurde, dan komt dat in
dezelfde melding (`teamNotifiedAt` terug op `null`, herkend aan de historiekregel
die het annuleren schrijft), en krijgt een chauffeur die op de rit stond meteen
een mail (`notifyDriversOfCancellation`). Zie "Een annulatie door de aanvrager
meldt het team en de chauffeur" in `docs/design-decisions.md`.

Zonder `SMTP_HOST` wordt de mail gelogd in plaats van verstuurd. Draait er lokaal
een mailcatcher zonder STARTTLS (bv. op `127.0.0.1:1025`), dan mislukt de
verzending met `502 Command not implemented`: `requireTLS` staat bewust aan.
Zet `SMTP_HOST` leeg om de mails in de dev-log te lezen.

## Agendafeed: `/api/kalender/<token>`

De transportplanning als `.ics`, met het geheim in de URL omdat een agenda-client
geen cookies meestuurt. `Cache-Control: private, no-store`, `X-Robots-Tag:
noindex`, 404 (niet 403) bij een onbekend of ingetrokken token. Twee scopes:
`TEAM` (de hele planning, vraagt `logistiek.manage`) en `DRIVER` (enkel de eigen
ritten, vraagt dat je chauffeur bent). De URL komt één keer terug, bij het
aanmaken; enkel de sha256 staat in de databank.

Die rechten gelden bij elke ophaling opnieuw, niet enkel bij het aanmaken
(`lib/calendar/feed-access.ts`): `TEAM` lost `logistiek.manage` op met
`userHasPermission` uit `@vtk/auth/grants`, `DRIVER` volgt de poort van `/ritten`.
Na de reset van 15 juli geeft de feed van wie het recht kwijt is dus een 404, en
wie het terugkrijgt, kan dezelfde URL weer gebruiken. Een token dat 90 dagen
niemand ophaalde, vervalt (`isFeedTokenExpired`, en `liveFeedTokenWhere` voor het
maximum per persoon).

`lib/calendar/ics.ts` is een **kopie** van `apps/web/lib/calendar/ics.ts`. Hoisten
naar een gedeeld pakket is netter, maar dat dwingt een volledige
lockfile-regeneratie af (AGENTS.md) en die laat `better-auth` doorfloaten naar een
versie waarop `packages/auth` niet meer typecheckt. Wijzig je hier iets aan de
RFC-kant (vouwen, escapen, `DTSTAMP`), kijk dan of het daar ook moet.

## Foto's: @vtk/storage

Naast elke opgeladen foto (`uitleen/<hex>.jpg`, 1200 px) staat een thumbnail van
400 px (`uitleen/<hex>.thumb.jpg`, `lib/photo-url.ts`); de catalogus en de
sjablonen laden die, lui en met vaste afmetingen. Een foto van vóór de
thumbnails krijgt er een bij de eerste vraag: de mediaroute maakt hem uit de
foto en bewaart hem. Een afgeleide key mag hier, want `uitleen/` staat niet in de
nachtelijke opruiming van de bucket (`CLEANUP_PREFIXES`); zet die map er dus
nooit bij zonder de thumbnails een eigen verwijzing te geven.

`instrumentation.ts` registreert de S3-resolver (leest de `s3.config`-`Setting`
die de web-admin beheert; vereist `BETTER_AUTH_SECRET` om de secret te
ontsleutelen). Upload `app/api/uitleen/upload` (gate `logistiek.manage`,
sharp-jpeg), serveren via eigen `app/api/media/[...key]`. `lib/storage.ts` geeft
de same-origin `publicUrl`.

## File map (apps/logistiek)

- **De kit (`components/kit`, opmaak in `app/design/kit.css`)**: koppen, panelen
  met rijen, datumtegels, statussen, filters, knoppen en formuliervelden, voor
  leden en beheer dezelfde. **Een nieuw scherm bouwt hiermee op**; ontbreekt er
  iets, dan komt het in de kit en niet in het scherm. Importeren doe je uit
  `@/components/kit`. Datums voor een tegel of een groep komen uit
  `lib/kit-dates.ts`, iconen uit `components/logistics-icon.tsx`. De regels staan
  in `docs/design-decisions.md`, "Eén kit voor elk scherm van de uitleendienst".
  Enkel het planningsrooster (`components/transport-calendar/`) en de printbladen
  hebben een eigen opmaak.
- **Leden**: `app/page.tsx` (hub), `app/materiaal/` (catalogus met zoek/filter,
  gedeeld `reservation-form.tsx` incl. flesserke-sectie, `event-fields.tsx`,
  detailpagina `[id]` met set-inhoud + "vaak samen aangevraagd" + de hint over
  de provincie in `provincie-hint.tsx`). Sinds D15 heeft de catalogus bronnen:
  `source-switch.tsx` (Loods, Depot, boven de zoekbalk), één kaart voor elke
  bron (`catalog-entry-card.tsx`) en één detailvenster
  (`catalog-entry-detail.tsx`, voor `[id]` en voor `depot/[artikel]`), op de
  vorm `CatalogEntry` uit `lib/catalog-entry.ts`. Een artikel van de provincie
  krijgt die vorm in `provincieItemToCatalogEntry` (`lib/depot-entry.ts`), een
  item van de loods in `loodsItemToCatalogEntry`. De inhoud van een sjabloon
  (in de kiezer, in de melding na het toepassen en in Beheer › Sjablonen) toont
  `template-contents.tsx`, in dezelfde twee groepen als "Jouw aanvraag". De
  editor van een sjabloon (`app/beheer/sjablonen/template-editor.tsx`) gebruikt
  dezelfde `source-switch.tsx`, als knoppen in plaats van links, met de artikels
  als compacte lijst. `app/vervoer/`
  (voertuigkeuze), `app/reservaties/` (overzicht + detail + edit), `app/ritten/`
  ("Mijn ritten" voor een chauffeur; link in de header en een banner op de hub,
  enkel voor wie chauffeur is of nog een rit heeft staan). `ritten/beschikbaarheid`
  is het intekenscherm: op een breed scherm het tijdrooster, op een telefoon een
  raster van uurvakjes waar je met je vinger over veegt
  (`availability-paint.tsx`, met het rekenwerk in `lib/availability-day.ts`).
  Zie "De dag van het intekenscherm" hieronder; bovenaan staat op allebei de
  weeknota (`availability-note.tsx`).
- **Transportplanning** (`/beheer/vervoer/week`, ronde 3): een agenda-app met
  dag-, week- en maandweergave, zoom, volledig scherm, filters, en een paneel
  waarin je een rit opent, aanpast of aanmaakt; dat paneel is op een breed
  scherm een kaartje naast het blok waar je op klikte. De kalendercomponenten staan in
  `components/transport-calendar/` (`time-grid`, `month-grid`, `mobile-calendar`,
  `event-bars`, `trip-block`, `trip-inspector`, `availability-board`, `filters`,
  `transport-calendar`);
  op een telefoon geeft volledig scherm een eigen dagweergave
  (`mobile-calendar`) in plaats van de week in het klein; de
  berekeningen zijn puur en getest (`lib/week-lanes.ts`, `lib/month-lanes.ts`,
  `lib/calendar-range.ts`, `lib/transport-filters.ts`, `lib/driver-colors.ts`,
  `lib/vehicle-icon.ts`).
  **De kalender tekent de actieve voertuigen plus wie in dit venster gereden
  heeft** (`vehiclesToDraw`): een gehuurd busje dat achteraf op non-actief
  gaat, houdt zo zijn naam, icoon en arcering in de week waarin het reed.
  Kiezen gebeurt wel enkel uit de actieve (`activeVehicles`).
  Het tijdrooster is gedeeld met het publieke `/vervoer/planning`. De zoom is
  een factor op "de hele dag past in beeld" en geen pixelmaat
  (`components/transport-calendar/types.ts`, getest in `test/calendar-zoom.test.ts`);
  waarom, staat in `docs/design-decisions.md`.
  **"Rit afronden" staat hier bewust niet**; dat blijft op `/beheer/vervoer`.
  In het bewerkveld van dat paneel staat ook **voor wie de rit rijdt**: die lag
  tot september 2026 vast bij het aanmaken. Een rit wordt daar niet extern en een
  externe rit met een betaling verhuist niet; zie `docs/design-decisions.md`.
  De eigen nota's bij een rit (`components/trip-notes.tsx`, F4.20) staan zowel
  hier als op elke kaart van `/ritten`; welke je ziet, hangt af van wie je bent
  (`tripNotesFor` + `canReadTripNote`).
- **Beheer** (`app/beheer/`): `aanvragen/` (groepen per stap: te beslissen,
  goedgekeurd, klaar te zetten, buiten; last-minute, decision/edit/return-forms, klaarzetlijst per lijn + printblad `[id]/print` en dag-afdruk
  `print?datum=`), `flesserke/aanvragen/[id]/` (een flesserke-aanvraag per lijn
  beslissen: `decision-board.tsx`, `team-edit.tsx`, printblad `print/`), `logikot/` (M28: de week per dag en evenement in
  `page.tsx`, de digitale lijst in `checklist.tsx` voor één aanvraag `[id]` of
  een evenement `evenement/[id]?dag=`, en alles afdrukken in
  `print?week=|dag=|evenement=`, met `afdrukken=1` voor het afdrukvenster
  meteen; zie "Logikot" hieronder), `vervoer/` (decision + controls: chauffeur, voertuigwissel, km;
  `driver-select.tsx` groepeert de chauffeurs per bron), `chauffeurs/`
  (chauffeurslijst + user-picker op vtk.be-leden, de nummers uit de gedeelde
  gsm-lijst en de doorsnede per post; zie "De chauffeurslijst" hieronder),
  `materiaal/` (inventaris +
  set-editor + foto-upload), `flesserke/` (stockscherm met inline voorraad +
  vervaldatum-highlight), `collectengo/` (de binnengekomen Collect&Go-mails +
  een pagina per bestelling, enkel om te lezen), `flesserke/scannen/` (de
  scanner, met het overschot van een bestelling: `?bestelling=`), `provincie/` (de catalogus van de provinciale
  uitleendienst, filters, en "Koppel aan ons item" in `link-dialog.tsx`; zie
  `docs/provincie-uitleendienst.md`), `kalender/` (lijst per dag, en `?weergave=week`: de week met krapte uit `lib/stock-window.ts`, dezelfde telling als het goedkeuren en het conflictpaneel), `statistieken/` (wie reed wanneer,
  hoelang en voor wie; zie hieronder), `instellingen/` (voertuigtarieven +
  huurprijs-toggle, en het icoon per voertuig).
- **Actions**: `app/actions/uitleen.ts` (leden), `app/actions/beheer/` (team, per
  domein: inventaris, evenementen, sjablonen, aanvragen, terugdraaien, vervoer,
  chauffeurs, instellingen, agendafeed, flesserke; `app/actions/beheer.ts` geeft
  ze enkel door), `app/actions/collectengo.ts` (mails ophalen, plakken,
  aan een evenement hangen, verwijderen), `app/actions/provincie.ts` ("Nu bijwerken", koppelen, en de live
  vraag "Beschikbaar van ... tot ...?" voor leden). Wat een lid indient, gaat eerst langs `lib/action-input.ts`
  (gewone JSON, niet te diep, geen reuzentekst) en `lib/request-limits.ts`
  (de plafonds per lid; zie `docs/design-decisions.md`).
- **Lib**: `lib/uitleen.ts` (helpers), `lib/uitleen-server/` (queries +
  voorraad, per domein; `lib/uitleen-server.ts` geeft ze enkel door),
  `lib/uitleen-stats.ts` (de cijfers achter de planning, uit één
  query), `lib/driver-hours.ts` (de balken per uur van de dag; puur en getest,
  want dat rekenwerk draait in de browser),
  `lib/reservation-form.ts` (`buildReservationData`, gedeeld),
  `lib/uitleen-mail.ts` (mails naar de aanvrager), `lib/payments.ts`,
  `lib/runtime-config.ts`, `lib/storage.ts`, `lib/session.ts`,
  `lib/collectengo/` (`parse.ts` + `match.ts` zijn puur en getest; `imap.ts`,
  `store.ts`, `server.ts` en `eml.ts` doen de rest),
  `lib/provincie/` (`parse.ts`, `schedule.ts` en `availability.ts` zijn puur en
  getest; `fetch.ts` doet de aanvragen naar RentMagic, `sync.ts` het slot, de
  status en het wegschrijven, `server.ts` de queries),
  `lib/calendar/` (`ics.ts` is een **kopie** van `apps/web/lib/calendar/ics.ts`;
  `feed-token.ts` en `transport-feed.ts` bouwen de privéfeed).
- **Scripts**: `scripts/import-inventaris.ts` (materiaal + flesserke uit de xlsx),
  `scripts/group-events.ts` (historische aanvragen onder een evenement groeperen;
  dry-run tenzij `--apply`, via `npm run group:events -w @vtk/logistiek`),
  `scripts/collectengo-poll.ts` (de mailbox één keer nakijken:
  `npm run collectengo:poll -w @vtk/logistiek`).

## Printbladen

Drie bladen gaan naar de printer: de klaarzetlijst per aanvraag
(`/beheer/aanvragen/[id]/print`), dezelfde lijsten voor een hele dag
(`/beheer/aanvragen/print?datum=`), en de materiaallijst per evenement
(`/beheer/evenementen/[id]/print`, liggend). De week als PDF (M15,
`/api/beheer/materiaallijsten?week=`) tekent de klaarzetlijst opnieuw met
`pdf-lib`. Sinds december 2026 (M27) hebben ze allemaal dezelfde vorm.

- **Drie lagen, elk één keer.** Wat er op een blad staat:
  `materialListSheet` in `lib/material-list.ts` (welke lijnen, welke
  aantallen, wat afgewezen is valt weg). Hoe het gegroepeerd en geschikt wordt:
  `lib/material-list-layout.ts` (de secties loods, depot, flesserke en
  Collect&Go, de gegevens bovenaan, de kolombreedtes in `SHEET_MM`). Hoe het
  getekend wordt: `app/beheer/aanvragen/print-parts.tsx` + `print-checks.tsx`
  met de klassen `sheet-*` in `app/design/print.css` voor de browser, en
  `lib/material-list-pdf.ts` voor de PDF. Verander je een maat, doe het in
  `SHEET_MM` en kijk beide bladen na.
- **Kolommen van links naar rechts**: aantal, naam, plaats (de plank in de
  loods, de balie van het depot, de categorie bij Collect&Go), een brede kolom
  Notities, en tegen de rechterrand de vakjes Klaar, Mee en Terug (M16).
  Notities toont de nota van het lid en die van het team met klein `LID` of
  `LOGI` ervoor; zonder nota staat er een stippellijn voor de pen.
- **Geen kop en voet van de browser.** Het blad gebruikt een benoemde pagina
  (`@page sheet`, liggend `@page sheet-landscape`) zonder marge: Chrome en
  Firefox zetten titel en adres in die marge, en laten ze weg wanneer er geen
  is. De witruimte is de padding van het blad, op elke pagina opnieuw dankzij
  `box-decoration-break: clone`. Andere pagina's die iemand afdrukt, houden de
  gewone `@page` met 14 mm.
- **Lange lijsten**: de kolomkoppen staan op elke pagina opnieuw (`thead`), een
  regel breekt nooit over twee bladen, en handtekeningvelden en voetregel
  blijven samen. Past de lijst op één blad, dan staan de handtekeningen
  onderaan; anders meteen na de laatste regel.
- **Elk blad begint op een nieuwe pagina**, ook na een lijst die op een extra
  pagina doorliep; geldt voor de week, de dag en het evenement. Safari telt een
  pagina-einde enkel tussen gewone blokken en kent `@page sheet` niet. Daarom is
  alles rond een blad op papier `display: block`, en is de basis in `print.css`
  een gewoon blok met de marge van de pagina; het blad zonder marge en met de
  handtekeningen onderaan zit achter `@supports (box-decoration-break: clone)`.
  In Safari staan de handtekeningen dus meteen onder de lijst, worden de
  kolomkoppen niet herhaald en drukt de browser zijn eigen kop en voet af als die
  aanstaan. Wijzig je hier iets, druk dan een week met een lange lijst af in
  Chrome én Safari.
- **Paginanummers enkel in de PDF.** De PDF zet op elke pagina het kenmerk
  (`Aanvraag` + de laatste acht tekens van de id), het tijdstip van afdrukken en
  "Blad x van y", en op een volgend blad een smalle kop met de titel. In de
  browser kan dat niet: zonder paginamarge zijn er geen margevakken voor
  `counter(page)`, dus daar staan kenmerk en tijdstip enkel onderaan het blad.
- **Inkt op wit, ook op een donker scherm.** De kleuren zijn `--sheet-*` in
  `app/design/theme.css`, die bewust niet omkeren; de PDF tekent dezelfde
  tinten. Het enige accent is de gele lijn onder de titel, die op een
  zwart-witprinter lichtgrijs wordt. Het logo is een vectorpad
  (`lib/vtk-logo.ts`, overgenomen uit `design/vtk-logo.svg`): de PNG uit de kop
  is lichtgrijs voor op navy.
- **De PDF gebruikt Helvetica**, de browser Inter. Een teken buiten WinAnsi
  (een emoji in een evenementnaam) valt in de PDF weg in plaats van de PDF te
  breken.
- Testen: `test/material-list.test.ts` leest de tekst en de positie van elk
  stuk tekst uit de PDF (kolomvolgorde, nota's in de kolom Notities, "Blad x van
  y", kolomkoppen op elk blad). Het blad in de browser kijk je na met
  `page.pdf({ format: 'A4', preferCSSPageSize: true })` in Playwright; render
  de PDF van `pdf-lib` met Ghostscript, want `pdftoppm` heeft hier geen
  vette Helvetica en toont alles mager.

## Logikot: klaarzetten en meegeven

`/beheer/logikot` (M28) is de week van de loods: per dag, per evenement, wat
er af te halen valt, uit de loods, het depot en het flesserke. De keuzes staan
in `docs/design-decisions.md`, "Logikot".

- **Welke aanvragen**: `APPROVED` en `PICKED_UP` met afhaling in de week
  (`logikotWeekReservations`), gegroepeerd per dag en per `UitleenEvent`
  (`logikotWeek` in `lib/logikot.ts`, puur en getest). Wat nog `REQUESTED` is,
  telt `logikotUndecided` per dag, met een link naar de lijst waar het beslist
  wordt (flesserke apart).
- **Welke lijnen en aantallen**: dezelfde als het blad aan het rek, maar uit
  een eigen query in `lib/uitleen-server/logikot.ts`, omdat de lijst de id's
  van de lijnen en hun vinkjes nodig heeft. Loods en depot: de toegekende
  aantallen, zonder wat niet toegekend is (`decidedLineGoes`). Flesserke net
  zo sinds M26: een geweigerde lijn gaat niet mee (`flesserkeLineGoes` en
  `FLESSERKE_GOING_WHERE`, dezelfde regel als `HOLDING_FLESSERKE_LINE`), en
  `quantity` is het toegekende aantal.
- **Klaar en Mee per lijn**, op `UitleenReservationLine`, `UitleenDepotLine` en
  `UitleenFlesserkeLine`: `preparedAt`/`preparedById` en `takenAt`/`takenById`
  (migratie `20261220230600_uitleen_logikot_mee`; bestaande lijnen kregen
  `NULL`, niet aangetikt). De regels staan puur in `lib/logikot.ts`
  (`lineCheckUpdate`, `tickRefusal`, `effectiveChecks`), het schrijven in
  `applyLineCheck` en `applyAllChecks`, de acties in
  `app/actions/beheer/logikot.ts`. `setLinePreparedAction` en
  `setAllPreparedAction` (de klaarzetlijst op de aanvraag zelf, enkel de loods)
  lopen langs dezelfde weg.
  - Mee is ook Klaar; Klaar weghalen haalt ook Mee weg.
  - Geweigerd, als fout en niet als uitzondering: een aanvraag die niet
    goedgekeurd is (`NOT_DECIDED`), al teruggebracht (`RETURNED`), Mee na de
    afhaling (`PICKED_UP`), een lijn die niet toegekend is (`LINE_NOT_GOING`) of
    niet meer bestaat (`NOT_FOUND`).
  - **Een afgehaalde aanvraag staat helemaal op Mee en Klaar, afgeleid uit
    `pickedUpAt`, niet opgeslagen** (`effectiveChecks`). Zo ziet ook elke
    aanvraag van voor de migratie er juist uit.
  - Een lijn waarvan het aantal verandert, verliest Klaar en Mee (team-edit,
    `saveLineQuantityAction`, het aantal van een depotlijn); een ongewijzigde
    lijn houdt ze bij een team-edit. Bij flesserke maakt een team-edit de
    lijnen opnieuw aan; `carryFlesserkeChecks` neemt Klaar en Mee over voor een
    product met hetzelfde aantal.
  - "Alles mee" schrijft een `NOTE` "Alles meegegeven" in de historiek; die
    geeft de aanvrager geen merkteken "gewijzigd" (`unseenChanges`), net zoals
    "Alles klaargezet".
- **De digitale lijst** (`app/beheer/logikot/checklist.tsx`): optimistisch met
  `useOptimistic`, langs `unsentGuard`, ververst bij focus en om de vijftien
  seconden zolang de pagina zichtbaar is, Wake Lock en `navigator.vibrate`
  waar de browser ze kent. `data-ready` op de lijst zegt dat ze gehydrateerd is
  (de e2e wacht erop).
- **Het papier pre-tikt Mee (nog) niet.** `PrintSheet` toont Klaar uit
  `preparedAt`; om ook Mee voor te vullen, leest het `takenAt` per lijn (voor
  de drie soorten) en de status en `pickedUpAt` van de aanvraag, via
  `effectiveChecks`.
- Getest in `test/logikot.test.ts` (de regels), `test/integration/logikot.integration.ts`
  (tegen de database) en `e2e/08-logikot.spec.ts` (de week, en Mee aantikken
  op een telefoon).

## Env & infra

- `LOGISTIEK_PUBLIC_URL`, `LOGISTIEK_PAYMENT_PROVIDER`, `LOGISTIEK_MAIL_FROM`,
  `LOGISTIEK_MAINTENANCE_SECRET` (`.env.example`); `MOLLIE_API_KEY` gedeeld;
  `BETTER_AUTH_SECRET` nodig voor S3-secret. Logistiek-container krijgt
  `DATABASE_URL` (directe Prisma) + `depends_on: postgres`.
- `infra/docker/logistiek.Dockerfile` draait `prisma generate`; web blijft
  eigenaar van `migrate deploy`.
- De Collect&Go-import leest Gmail met de Google-koppeling van vtk.be
  (`google.config`, ontsleuteld met `BETTER_AUTH_SECRET`), aangezet in het
  beheer; of IMAP met `COLLECTENGO_IMAP_HOST/PORT/USER/PASSWORD/MAILBOX`, leeg =
  uit. `COLLECTENGO_IMAP_FROM` (standaard `collectandgo`) herkent de afzender in
  beide. De `collectengo-worker` in `infra/docker-compose.yml` POST elke vijf
  minuten naar `/api/uitleen/collectengo` met `LOGISTIEK_MAINTENANCE_SECRET`,
  ook zonder IMAP: of Gmail aan staat, staat in de database.
- Deps `sharp` + `xlsx` toegevoegd: lockfile from scratch regenereren (AGENTS.md).
  Idem voor `imapflow` + `mailparser` (Collect&Go).
- Dev: `npm run dev -w @vtk/logistiek` (poort 3100, webpack; nooit Turbopack).
- **De Content-Security-Policy staat in `proxy.ts`** (opgebouwd in `lib/csp.ts`),
  niet in `next.config.ts`: ze noemt de URL van Umami, en die komt pas bij het
  starten uit de omgeving, niet bij de Docker-build. Laadt de app ooit iets van
  een nieuw domein (een script, een `fetch`, een afbeelding), zet dat domein dan
  in `lib/csp.ts`; anders weigert de browser het op productie zonder dat de
  server er iets van merkt. De foto's van de provincie (M24) staan er zo in.
- De stijlen staan per schermfamilie in `app/design/*.css`, ingeladen vanuit
  `app/globals.css` in een vaste volgorde; afronding, bedieningshoogte en de twee
  eigen breekpunten staan als tokens in `app/design/theme.css` ("Vorm en maat").

## Importscript

`npm run import:inventaris -w @vtk/logistiek -- "<pad>/Inventaris Loods.xlsx"`
(optioneel `--materiaal-only` / `--flesserke-only`). Idempotent (upsert op
naam+categorie), deletet nooit, telt created/updated/skipped. Niet-numerieke
hoeveelheden -> aantal 1 + tekst in de beschrijving. Gereserveerd/Beschikbaar uit
de sheet worden genegeerd (live berekend).

## De chauffeurslijst

`/beheer/chauffeurs` doet drie dingen, in die volgorde: de lijst zelf, de
nummers, en de doorsnede per post.

**De lijst** is `driverPool()`: de leden van de post `LOGISTIEK` van dit
werkingsjaar plus de rijen in `UitleenDriver`. Wie via de post chauffeur is,
verdwijnt vanzelf op 15 juli; wie hier toegevoegd is, blijft staan.

**De nummers uit de gedeelde gsm-lijst** (F4.3). Het praesidium houdt ze bij als
contactenexport (`.vcf`). Er zijn twee wegen naar dezelfde kolom:

- `scripts/import-driver-phones.ts` (`npm run import:gsm`), voor wie al aan een
  shell zit. Schrijft niets zonder `--apply`.
- Het scherm in `/beheer/chauffeurs` (`phone-import.tsx`). **Het bestand blijft
  in de browser**: lezen, opkuisen en koppelen gebeuren daar, en naar de server
  gaan enkel de regels die aangevinkt staan. Een lijst met vierennegentig namen
  en nummers hoort niet in een request of een log, en het bestand daarom ook niet
  in de repo.

Het rekenwerk is pure TypeScript en getest: `lib/vcard.ts` (parsen, normaliseren
naar `0470 12 34 56`, koppelen op naam) en `lib/phone-import.ts` (wat er met elke
koppeling gebeurt). Koppelen doet exact op de naam en daarna op gesorteerde
naamdelen, **nooit op een deel van een naam**: twee leden die Wout heten, zijn
twee leden. Enkel een nummer dat het team zelf vastlegde (bron `TEAM`) staat
standaard uit; een nummer van iemands profiel of uit een oude aanvraag is nooit
bevestigd en mag de lijst overschrijven.

**Per post en werkgroep** (F4.10) staat onderaan: de doorsnede van de leden van
dit werkingsjaar en de chauffeurslijst (`driversPerGroup()`), met een knop om
iemand erbij te zetten. Dat is het andere eind van `groupMemberOptions()`: een
post die een doorgegeven rit krijgt, kan enkel haar eigen leden kiezen die
chauffeur zijn, en zonder dit scherm is een lege keuzelijst daar niet te
verklaren. De lijst is wel van de kring en niet van de post: iemand hier
toevoegen maakt hem overal kiesbaar.

## Statistieken over het vervoer

`/beheer/statistieken` staat op één query over de ritten van de gekozen periode;
al de rest gebeurt in geheugen (`lib/uitleen-stats.ts`). Twaalf keer dezelfde
rijen apart ophalen levert twaalf queries op die elk hetzelfde lezen, plus een
teller die niet meer optelt zodra er één een ander filter krijgt.

**Uren worden per kwartier uitgesmeerd.** Eén wandeling over de rit (`eachQuarter`)
voedt zowel de drukteweergave per weekdag en uur als de uren per chauffeur per
uur van de dag (F4.23). Wandel er niet een tweede keer overheen voor een derde
grafiek; hang ze aan diezelfde `add`.

**Per chauffeur staat één matrix van 168 getallen (`DriverStat.heat`, weekdag x
uur)**, uit dezelfde wandeling als `perHour` en de drukteweergave. De uren per
weekdag, de uren per uur van de dag en de drukteweergave van één chauffeur zijn
daar sommen van; sla ze niet apart op (F6.4, F6.6). De weergave "Per chauffeur"
(F6.5) en de weekdagbalken rekenen in `lib/driver-hours.ts`.

**De balken per uur rekenen in de browser** (`lib/driver-hours.ts`, puur en
getest): de keuze tussen blokken van 1, 2 of 4 uur mag geen nieuwe pagina vragen.
Die module hangt daarom niet aan `uitleen-stats.ts`, dat `server-only` is en
Prisma meetrekt. `charts.tsx` is `'use client'` en mag er enkel types uit halen.

**De kleur van een chauffeur komt uit `lib/driver-colors.ts`**, dezelfde als in
de kalender, via `color` (een CSS-waarde, `driverColorVar`) op elke `DriverStat`.
Een CSS-waarde en geen paletnummer, want een chauffeur kan ook een eigen kleur
met schuiven hebben (`UitleenDriver.customColor`), en die heeft geen nummer.
Twee chauffeurs kunnen op dezelfde kleur vallen; het scherm noemt dat en wijst
naar `/beheer/chauffeurs`. Zie `docs/design-decisions.md`.

**Elke grafiek draagt een tabelweergave.** Drie van de reekskleuren halen de
3:1 tegen wit niet, dus kleur is hier nooit de enige uitleg. Een nieuwe grafiek
krijgt er dus ook een.

## Herhaalde ritten

Een herhaling (C&G, containerpark, BO) is een rij gewone ritten met dezelfde
`seriesId` (F6.22). `lib/recurrence.ts` rekent de data uit (puur, getest); elke
herhaling gaat daarna door dezelfde validatie als een enkele rit
(`buildTransportSeries` in `lib/transport-form.ts`), zodat er geen tweede regelset
bestaat. Het intekenformulier toont via `previewTripSeriesAction` vooraf welke
ritten botsen. In het paneel staat "rit x van y" (`seriesPositions`) en
"deze en de volgende verwijderen" (`deleteTripSeriesFromAction`), dat gereden ritten
en ritten met een betaling laat staan.

- **De klok is die van Brussel.** De data zijn klokstrings (`YYYY-MM-DDTHH:mm`) en
  pas `buildTransportBookings` maakt er tijdstippen van, met de offset van die
  dag. "Plus zevenmaal 24 uur" verschuift een wekelijkse rit een uur over een
  zomertijdwissel.
- **Hoogstens 52 ritten per reeks**, en geen heen-en-terug in een herhaling.
- **Bij een reeks met een doorgegeven post gaat er één bericht**, niet één per rit.
- **Een rit van voor november 2026 heeft `seriesId = NULL`**; het scherm toont dan
  niets extra. Zie de comment van migratie `20261106110000`.

## De dag van het intekenscherm

**Een dag loopt hier van 05:00 tot 05:00, niet van middernacht tot middernacht**
(`DAG_START_UUR` in `lib/availability-day.ts`). Zaterdagnacht 02:00 hoort bij
zaterdag: dat is het uur waarop hier gereden wordt, en met een dagrand op
middernacht stond dat vakje bovenaan de kolom van zóndag, twintig rijen van
zaterdagavond vandaan. Eén veeg van 22:00 tot 02:00 bestond dan niet; het waren
twee vensters op twee dagen, en wie het tweede vergat, stond in de planning als
niet-beschikbaar op precies het uur waarvoor hij zich opgaf.

Wat er wél en niet mee verschuift:

- **Mee**: het intekenraster op de telefoon (`availability-paint.tsx`, vakje 0 is
  05:00 en vakje 23 is 04:00), het tijdrooster op een breed scherm (de `TimeGrid`
  krijgt daar `dayStartHour={DAG_START_UUR}`) en `setAvailabilityDayAction`, dat
  één dag herschrijft.
- **Niet mee**: de opgeslagen vensters zelf. Dat blijven gewone tijdstippen, dus
  de planning, de agendafeed en de beschikbaarheidsband weten hier niets van en
  houden hun eigen dagrand op middernacht. Een rit om 02:00 staat in de planning
  gewoon op de datum waarop hij rijdt.

**Het risico zit in `clipOutsideDay`.** Eén dag herschrijven verwijdert alles wat
die dag raakt en zet terug wat erbuiten viel; verschuift de dagrand zonder dat
die functie meeschuift, dan veegt het intekenen van één dag stil de buurdag weg.
`availabilityDayBounds` is daarom de enige plek waar die rand berekend wordt, en
`test/availability-day.test.ts` en `test/week-lanes.test.ts` leggen het vast.

**De weeknota** (`availability-note.tsx`, F4.5) staat bovenaan allebei de
schermen: één vrij veld per chauffeur per week, naast de nota per venster die er
al was. Ze slaat op bij het verlaten van het veld en niet met een knop, zoals de
rest van dit scherm, maar zegt dat wel ("Opslaan..." en dan "Bewaard"): een veeg
zie je gebeuren, tekst niet. Het team leest ze onder de strook "Wie kan er
rijden", en niet in de naamkolom ernaast: die is te smal voor een zin, en wie een
nota schreef zonder iets aan te duiden, heeft daar geen rij.

## Collect&Go-bestellingen

Boodschappen voor de kring worden bij Colruyt Collect&Go besteld: elke post
bestelt zelf, met het gedeelde account op transport@vtk.be (een alias van
logistiek@vtk.be). De bevestigingsmail bevat alle producten, aantallen en prijzen
en een reservatienummer. De site leest ze in, hangt ze aan de aanvraag en het
evenement, en zet de producten op de materiaallijst. **Logistiek zet een
bestelling nooit in de flesserke-voorraad** (M31, zie `docs/design-decisions.md`):
de boodschappen zijn voor het evenement. Wat er na het evenement over is, wordt
gescand, en de bestelling maakt dat scannen snel (stap 4).

1. **Binnenkomen**: `collectengo-worker` POST elke vijf minuten naar
   `app/api/uitleen/collectengo/route.ts` (zelfde bearer-secret als de
   maintenance-route). Die roept `pollCollectEnGo()` (`lib/collectengo/poll.ts`)
   aan, over elke bron die aan staat. Staat er geen aan, dan antwoordt de route
   `{"disabled":true}`. Vangnet: mail plakken of een `.eml` uploaden op
   `/beheer/collectengo`.
   - **Gmail** (`lib/collectengo/gmail.ts`, december 2026), de gewone weg.
     Iedereen bestelt met het gedeelde account op transport@vtk.be, een alias
     van de groep logistiek@vtk.be, dus de bevestiging komt ook toe bij het
     beheerdersaccount van de Google-koppeling (lid van die groep). De site
     leest daar met het service-account van `google.config` en de scope
     `gmail.readonly`, dezelfde als de verificatiecode van Xtra op vtk.be
     (`docs/collectgo.md`). Aanzetten doet het team op `/beheer/collectengo`
     (`Setting` `collectengo.gmail`: aan, mailbox, vanaf), niet in de omgeving.
   - **IMAP** (`lib/collectengo/imap.ts`), voor een server zonder Google, met
     `COLLECTENGO_IMAP_*` in de omgeving. Ongelezen mails van de afzender worden
     geparsed, bewaard en als gelezen gemarkeerd.

   Vallen bij Gmail:
   - **Het groepsadres herschrijft de afzender.** Via logistiek@vtk.be staat er
     `'Collect&Go' via Logistiek <logistiek@vtk.be>` in `From`; het echte adres
     staat in `Reply-To` of `X-Original-From`, en daar zoekt Gmail niet in. De
     zoekopdracht is daarom breed (`reservatienummer`, `collectandgo`,
     `"collect&go"`), en `isCollectEnGoSender` (`gmail-core.ts`) toetst daarna de
     kopregels. Van een mail die niet van Collect&Go komt, lezen we enkel die
     kopregels, nooit de inhoud. Een mail die iemand doorstuurde, valt erbuiten:
     andere Message-ID, dus anders een tweede rij voor dezelfde bestelling.
   - **Enkel lezen, dus geen "ongelezen" als wachtrij.** Een cursor
     (`collectengo.gmail.state`, de `internalDate` van de laatst bekeken mail)
     plus twee minuten overlap, en de unieke Message-ID houdt een mail tegen die
     twee keer langskomt. De worker en de knop "Nu mails ophalen" tegelijk
     botsen op die unieke sleutel; dat telt als al gekend.
   - **Eerst alle kopregels, dan op datum.** Gmail geeft de nieuwste eerst en
     niet altijd strikt op datum; zonder sorteren kon de cursor voorbij een mail
     schuiven die nog niet aan de beurt was.
   - **"Vanaf" bij het aanzetten.** Standaard het moment van aanzetten, zodat
     wat het team al plakte niet nog eens binnenkomt (een geplakte tekst heeft
     geen Message-ID). Een andere mailbox of startdatum zet de cursor terug.
   - **Een mail van Collect&Go die geen bevestiging is** (bv. "staat klaar")
     schuift de cursor voorbij en komt in een lijst van vijf op het scherm.
     Een fout bij het ophalen laat de cursor staan: de volgende ronde probeert
     dezelfde mail opnieuw.
2. **Parsen** (`lib/collectengo/parse.ts`, puur, getest op de echte mail in
   `test/fixtures/collectengo-mail.txt`). Let op de vier vormen die je niet mag
   missen: een hoeveelheidsregel kan `12 stuk(s)€ 2,69/Kg` of `1,0 Kg€ 1,49/Kg`
   zijn (die tweede heeft geen stuksaantal, `unit: WEIGHT`); een
   `leeggoed`-regel hoort bij het product **erboven**; de prijs per lijn is die
   ná promo terwijl het subtotaal ze nog niet aftrekt; en na tag-strippen kan de
   eenheidsprijs op een eigen regel staan.
3. **Voorstellen** (`lib/collectengo/match.ts`). "BONI Choco Bubbles 750g" wordt
   gesplitst in merk, naam en inhoud en vergeleken met de catalogus; een eerdere
   keuze (`CollectEnGoProductMatch`) wint altijd. Dezelfde naam met een andere
   inhoud is een voorstel, geen match: 2 L hoort niet bij het item van 1,5 L.
4. **Overschot scannen** (M31): `/beheer/collectengo/[id]` toont de bestelling
   enkel om te lezen (afhaalmoment, aanvraag, evenement, producten met de
   notitie van de besteller en of er al een streepjescode aan hangt), met
   "Overschot scannen" naar `/beheer/flesserke/scannen?bestelling=<id>`. Zonder
   die link kiest de scanner een bestelling uit die van de laatste 60 dagen
   (`leftoverOrderOptions`, op het afhaalmoment, anders de dag van de mail).
   - Een **onbekende code** koppel je dan aan een van de producten van de
     bestelling, als grote knoppen; elke knop zegt waar het product landt
     (`leftoverTarget` in `lib/collectengo/leftover.ts`): het item van een
     vorige scan van die lijn, de onthouden keuze, het voorstel van `match.ts`,
     of een nieuw product met merk, naam en inhoud uit de Colruyt-naam. "Ander
     product", de hele catalogus en "nieuw product" blijven ernaast.
   - `addScannedStockAction` maakt de code, de lading en (bij een lijn) de
     onthouden keuze (`CollectEnGoProductMatch`) en `line.flesserkeItemId` in
     één transactie. De lading heet "Overschot <evenement of aanvraag>, C&G
     <nummer>" in plaats van "Gescand". Een lijn die een nieuwe mail intussen
     verving, geeft `LINE_NOT_FOUND`: de keuze is dan al onthouden via de naam.
   - Snel invullen staat in `lib/flesserke-scan-entry.ts` (puur, getest):
     dezelfde code nog eens scannen telt er één bij, ook met de camera (die
     blijft lopen, een code telt pas opnieuw na 1,2 s uit beeld) en ook wanneer
     een USB-scanner in het datumveld tikt (herkend aan het tempo); de
     vervaldatum is zes cijfers (150327), vier cijfers kiezen het eerstvolgende
     jaar; "Zelfde als vorige" en "Vervalt niet"; Enter voegt toe.
   - Er is geen import meer: `status`, `importedAt`, `importedById` en
     `importedQuantity` blijven in de database voor de oude bestellingen, maar
     niets schrijft ze nog. `storeParsedOrder` vervangt een bestelling met
     status `NEW` (sinds M31 elke bestelling) wanneer er een nieuwe mail met
     hetzelfde nummer komt.
   - Bestellingen blijven staan; er is geen automatische opruiming, want de
     evenementkaart, de materiaallijst en de koppeling met de aanvraag (M10,
     M29) lezen ze. Verwijderen kan met de hand, op de lijst of de pagina van de
     bestelling; wat al gescand werd, blijft in de voorraad.
5. **Aan een aanvraag** (M10, `lib/collectgo-link.ts`): een bestelling koppelt
   vanzelf aan de aanvraag met hetzelfde ordernummer, bij het opslaan van de
   aanvraag of bij de mail, wat het laatst komt. Het beheer van de aanvraag zegt
   waar de koppeling vandaan komt en zet een ander evenement of een afhaaldag
   die meer dan drie dagen afligt in het oog (`collectGoLinkWarnings`, D12).
   "Ontkoppelen" (`unlinkCollectGoOrderAction`) maakt de bestelling los en haalt
   ook het nummer uit de aanvraag: beide koppelmomenten zoeken op dat nummer,
   dus zonder nummer komt dezelfde koppeling niet terug, en er hoeft geen kolom
   bij. Een evenement dat de koppeling meegaf, valt mee weg.
6. **Achteraf doorgeven** (M29, `app/actions/collectgo-number.ts`): het
   aanvraagformulier gaat dicht zodra de aanvraag afgehaald of betaald is, het
   nummer niet. Op Mijn evenementen › het evenement staat een blok Collect&Go:
   met één aanvraag die het nummer kan krijgen één veld, met meer een veld per
   aanvraag (wie, afhaaldag, status). Op de aanvraag zelf staat hetzelfde veld
   zodra ze niet meer via het formulier te bewerken is. Elke status behalve
   geannuleerd en afgewezen, dus ook afgehaald en teruggebracht.
   - **Wie mag** (`mayPassCollectGoNumber` in `lib/member-collectgo.ts`): wie de
     aanvraag of haar evenement vandaag al ziet. De aanvrager, een collega van
     dezelfde praesidiumpost bij een interne aanvraag (zoals
     `reservationForMember`), en wie het evenement mag openen: een groep van
     het evenement of wie het aanmaakte (zoals `memberEvent`). Een externe
     enkel voor zijn eigen aanvraag, en niet zolang de poort voor externen
     dicht staat. Een onbestaande aanvraag en een van een ander geven
     hetzelfde antwoord.
   - Het nummer en de koppeling gaan in één transactie langs
     `linkOrdersToReservation`, zoals bij het bewaren van de aanvraag: een mail
     die al binnen is, koppelt meteen, en een ander nummer neemt de koppeling
     mee. Een leeg veld wist het nummer en ontkoppelt, na een bevestiging. Hangt
     de mail met dat nummer al aan een andere aanvraag die loopt, dan blijft ze
     daar en zegt de melding dat.
   - Status, lijnen en voorraad veranderen niet, en een goedgekeurde aanvraag
     hoeft niet opnieuw beslist te worden. Elke wijziging staat als `EDITED` in
     de historiek van de aanvraag (wie, en van welk nummer naar welk).
   - Het ontkoppelen van het team (D12) werkt zoals voordien en haalt ook het
     nummer weg; het lid kan daarna hier het juiste nummer intikken.

## Lokaal testen

1. `npm run seed -w @vtk/db`. Login: team `logistiek@vtk.prototype` / `prototype`
   (LEAD van LOGISTIEK, krijgt `logistiek.manage`).
2. Web op 3000 + logistiek op 3100 (zelfde dev-Postgres); inloggen op de
   hoofdsite, het cookie geldt ook voor de logistiek-poort. Bij bezette poorten:
   `VTK_MAIN_URL`/`LOGISTIEK_PUBLIC_URL` inline op de gekozen poorten.
3. Betalingen: mock-provider (standaard in dev). Echte Mollie-test: zie
   `docs/ticketing.md` (tunnel), met `LOGISTIEK_PAYMENT_PROVIDER=mollie`.
4. Collect&Go zonder mailbox: plak de mail uit
   `apps/logistiek/test/fixtures/collectengo-mail.txt` op `/beheer/collectengo`;
   je komt op de pagina van de bestelling, en "Overschot scannen" opent de
   scanner met haar producten. Tik een code in het scanveld en Enter, zoals een
   USB-scanner. Met een echte mailbox: `npm run collectengo:poll -w @vtk/logistiek`.
