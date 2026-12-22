# Werkplan: meeting Logistiek (december 2026)

Bron: de notities `logi_meet.md` (Nextcloud, map `logistiek_vtk`), een losse lijst
van 25 punten zonder volgorde. De taakcodes (`M1` ... `M25`) volgen de volgorde van
die notities, zodat "punt 12 van de meeting" aan beide kanten hetzelfde is. De
fases hieronder groeperen ze per onderwerp.

Bouwt voort op `docs/logistiek-feedback-plan.md`, `logistiek-feedback-ronde-2.md`
en `logistiek-transport-ronde-3.md` tot en met `-6.md`.

Technische kaart van de module: `docs/uitleendienst.md`.
Productkeuzes: `docs/design-decisions.md` (§ Uitleendienst).

---

## Werken met meerdere agents tegelijk

Dit bestand is het bord. Elke agent (of sessie) houdt zich aan deze regels.

1. **Een taak claimen.** Zet in de tabel "Statusbord" de status op `🟡 bezig`, vul
   `Wie` in (sessienaam of je naam) en de datum, en commit enkel die regel
   (`docs(logistiek): claim M5`). Pas daarna begin je. Staat er al iemand, kies
   een andere taak.
2. **Statussen.** `⬜ open` · `🟡 bezig` · `🔍 review` (gebouwd, wacht op nakijken
   of op Logistiek) · `✅ af` · `⛔ geblokkeerd` (zet in de kolom Opmerking
   waarop) · `💤 later` (bewust geparkeerd).
3. **Afronden.** Status `✅ af`, het commit-hashje in de kolom Commit, en onder
   "Wat er gebouwd is" een paar regels over waar het afweek van het plan.
4. **Eén taak, één commit** (of een paar kleine). Geen push zonder dat Maxime
   het vraagt.
5. **Migraties: enkel toevoegen, elk in een eigen map.** Taken met 🗄️ raken
   `packages/db/prisma/schema.prisma`. Sinds de tweede ronde werken agents in een
   eigen worktree en schrijven ze tegelijk migraties, op voorwaarde dat die enkel
   iets toevoegen (een nullable kolom, een nieuwe tabel, een nieuwe enumwaarde)
   en een model raken dat geen andere lopende taak raakt. Ze gaan met
   `prisma migrate deploy` op de gedeelde lokale database. Mapnaam:
   `YYYYMMDDHHMMSS_uitleen_<wat>`, met het uur waarop je ze schrijft. Wie de takken
   samenvoegt, kijkt de volgorde van de mappen na.
6. **Gedeelde bestanden.** Zie "Bestanden waar taken elkaar raken" onderaan:
   twee taken die hetzelfde bestand raken, draaien niet tegelijk.
7. **Iets onduidelijk?** Zet het onder "Open vragen", status `⛔`, en ga verder
   met een andere taak. Kies niet zelf wat een kringkeuze is.

Tekens bij een taak: **🗄️** Prisma-migratie, **📝** sectie in
`docs/design-decisions.md`, **✉️** nieuwe mail of scherm (voorvertoning op
`/admin/it/flows`, zie `CLAUDE.md`), **📦** nieuwe dependency (lockfile opnieuw
genereren volgens `AGENTS.md`; let op `better-auth`, zie de memory over de
lockfile).

Prioriteit: **P1** dagelijkse ergernis of bug, **P2** duidelijke verbetering,
**P3** groot of "ooit".

Alles wordt op **390px breed** en op een laptop (1280x800, met de zoom van 0.9)
nagekeken, in licht én donker. Raak je het gedrag van een rit aan, draai dan
`npm run test:integration -w @vtk/logistiek`.

---

## Statusbord

| Code | Taak | Fase | Prio | Tekens | Status | Wie | Commit | Opmerking |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 🗄️ | Schema-slot | - | - | - | vervallen | | | zie regel 5 |
| B4 | Afhaaldatum na de startdatum van het evenement wordt niet tegengehouden | 2 | P2 | | 🔍 review | | | gevonden door de testdata |
| B5 | Een rit die het team inplant, staat op naam van het teamlid | 6 | P3 | | ✅ af | | | bewust zo gelaten, zie D7 |
| B6 | Conflictpaneel telt afgewezen lijnen van andere aanvragen mee | 2 | P2 | | 🔍 review | | `42f7edeb` | gevonden bij M19; `reservationConflicts()` geeft `other.lines` door i.p.v. `holdingLines(other.lines)` |
| T1 | Integratietests laten groepen achter in de lokale database | - | P3 | | 🔍 review | | | `integration-<uuid>`, `scan-<uuid>` |
| U1 | Datum en dagdeel delen één label | 2 | P2 | | 🔍 review | agent lid, 20/12 | `1e84688a`, `c140ec0b` | e2e groen, uit `KNOWN` |
| U2 | Categoriefilter zonder naam | 1 | P2 | | 🔍 review | agent lid, 20/12 | `fc8e8c5c` | e2e groen, uit `KNOWN` |
| U3 | Fotolink op een categoriekaart zonder tekst | 1 | P3 | | 🔍 review | agent lid, 20/12 | `7d83d306` | e2e groen, uit `KNOWN` |
| U4 | Verplichte velden niet als verplicht gemarkeerd | 2 | P2 | | 🔍 review | agent lid + beheer, 20/12 | `fd2a20ae`, `c140ec0b` | e2e groen, uit `KNOWN` |
| U5 | Een leeg verplicht veld wijst het veld niet aan | 2 | P2 | | 🔍 review | agent lid + beheer, 20/12 | `fd2a20ae`, `c140ec0b` | e2e groen, uit `KNOWN` |
| U6 | Nota per lijn heet overal "Logi:" | 2 | P3 | | 🔍 review | agent beheer, 20/12 | `7f6254bf` | e2e groen, uit `KNOWN` |
| U7 | Aantal op twee plaatsen tegelijk aan te passen | 2 | P3 | | 🔍 review | agent beheer, 20/12 | `7f6254bf` | steppers per lijn verdwijnen zolang "Aanvraag bewerken" open staat |
| U8 | Knop "Reservatie annuleren" op een "aanvraag" | 2 | P3 | | 🔍 review | agent lid, 20/12 | `9adacbb6` | e2e groen, uit `KNOWN` |
| U9 | Uitleg voor externen verschilt per pagina | 1 | P3 | | 🔍 review | agent lid, 20/12 | `48866929` | flesserke blijft "enkel voor de eigen werking", materiaal en vervoer "nog niet open": bewust verschil, nu één paneel |
| U10 | Stepper flesserke zonder labels | 1 | P3 | | 🔍 review | agent lid, 20/12 | `ca3ac27c` | e2e groen, uit `KNOWN` |
| M1 | Flesserke blijft in de site | 0 | - | 📝 | ⛔ geblokkeerd | | | de reden staat niet in de notities; vraag ze aan Logistiek |
| B1 | Teambewerking wist lijnbeslissingen | 2 | P1 | | 🔍 review | | | bevestigd door `scenarios.integration.ts` |
| B2 | Teambewerking weigert door een afgewezen lijn | 2 | P1 | | 🔍 review | | | gevonden door `scenarios.integration.ts` |
| B3 | Nota voor het lid ontbreekt in de goedkeuringsmail | 2 | P1 | ✉️ | 🔍 review | | | gevonden door `scenarios.integration.ts` |
| M2 | Scanner om voorraad toe te voegen | 1 | P2 | 🗄️ 📦 | 🔍 review | agent scanner, 20/12 | `e8323242` | terugval `@zxing/browser` (D9), getest in Chrome met nepcamera; nog na te kijken op een echte iPhone (https) |
| M3 | Reserveren bij het aanvragen | 1 | P1 | 📝 | 🔍 review | | | | |
| M4 | Materiaal en flesserke apart in beheer | 2 | P2 | | 🔍 review | | | |
| M5 | Hoeveelheden snel aanpassen + kleurcode | 2 | P1 | 🗄️ | 🔍 review | | | | na B1 |
| M6 | "Jouw aanvraag" hangt over de lijst | 1 | P1 | | 🔍 review | | | | |
| M7 | Totaal, gereserveerd, beschikbaar | 1 | P1 | | 🔍 review | | | | na M3 |
| M8 | Overzicht klaargezet per aanvraag | 3 | P2 | | 🔍 review | | | |
| M9 | Budget nakijken tegen flesserke | 7 | P3 | | 🔍 review | | | na M3 |
| M10 | C&G-ordernummer in de aanvraag | 7 | P2 | 🗄️ | 🔍 review | | | ook op het beheerscherm, de materiaallijst en de week-PDF (`7d381161`); bron van de koppeling en Ontkoppelen (D12, `c1e9679a`) |
| M11 | Filter op vervaldatum | 1 | P2 | | 🔍 review | | | | |
| M12 | Bezetting heet Transportplanning | 6 | P1 | | 🔍 review | | | | |
| M13 | "Mijn"-tabbladen onder één tab | 6 | P2 | 📝 | 🔍 review | | | | |
| M14 | Beschikbaarheid op pc als op mobiel | 6 | P1 | 📝 | 🔍 review | | | | volledige herwerking, zie D5 |
| M15 | Alle materiaallijsten van de week downloaden | 3 | P2 | 📦 | 🔍 review | | | `pdf-lib` en `fflate` staan in `apps/logistiek/package.json` |
| M16 | Vakjes Klaar, Mee en Terug op de lijst | 3 | P1 | | 🔍 review | | | | |
| M17 | Aanduiden hoeveel je liefst rijdt | 6 | P2 | 🗄️ 📝 | 🔍 review | | | samen met M20, na M14 |
| M18 | Opmerkingen bij een aanvraag | 2 | P2 | 🗄️ | 🔍 review | | | |
| M19 | Groot overzicht van alle aanvragen | 4 | P2 | | 🔍 review | agent overzicht, 20/12 | `0d596af6` | weergave Week met krapte op `/beheer/kalender`; vorm kan wijzigen als de oude sheet opduikt |
| M20 | Ritten per week | 6 | P2 | | 🔍 review | | | is M17 |
| M21 | Mail bij een nieuwe aanvraag, instelbaar | 5 | P2 | 🗄️ ✉️ | 🔍 review | | | |
| M22 | Evenementen in een week, overlap materiaal | 4 | P2 | | 🔍 review | agent overzicht, 20/12 | `0d596af6` | is M19 |
| M23 | Beheer van Logistiek in de app | 8 | P3 | | 💤 later | | | beslist: later |
| M24 | Provinciale uitleendienst (Leuven, Bekkevoort, Asse) | 7 | P3 | 🗄️ 📝 | 🔍 review | agents depot, provincie-inhoud en sjablonen, 20/12 | `35968ca6` | deel A af (322 artikels, live beschikbaarheid werkt zonder aanmelden); knop één keer per uur (D10), eigen tabblad op de itempagina (D11, `a0ff0549`); aanvragen uit het depot (D14, `0720e238`), sinds D15 als bron in /materiaal met loods en depot in één aanvraag (`ad51ed05`); foto's (in onze bucket), beschrijving, eigenschappen en handleidingen van elk artikel bij elke sync (`6bbfa638`, getoond in `6a5db428`); depotmateriaal in sjablonen (editor met Loods/Depot, opslaan uit een aanvraag of het mandje, toepassen) in `f1287454`; deel B (de site bestelt zelf) niet meer nodig zolang Logistiek met de hand bestelt |
| M25 | Bijrijder kiezen uit de leden van de post | 6 | P2 | 🗄️ | 🔍 review | | | enkel bij een bestaande rit, niet in het aanvraagformulier |
| M26 | Flesserke-aanvragen apart en per lijn beslissen; Materiaal als groep met Aanvragen en Inventaris | 4 | P2 | 🗄️ 📝 | 🔍 review | agent flesserke, 20/12 | `889e6959` | op vraag van Maxime, 20/12: eigen detailpagina, vinkje/weigeren/+- per lijn met tussentijds opslaan, één knop Bevestigen, zonder de zijpanelen |
| M27 | Printbladen (klaarzetlijst, week-PDF) opnieuw vormgeven | 4 | P2 | 📝 | 🔍 review | agent printblad, 20/12 | `6f6e0ea7` | op vraag van Maxime, 20/12: VTK-stijl, weinig kleur, vakjes rechts, kolom voor notities |
| M28 | Logikot: de week per dag en per evenement, alles afdrukken, en een digitale klaarzet- en meegeeflijst voor de telefoon | 4 | P1 | 🗄️ 📝 | 🔍 review | agent logikot, 20/12 | `1b8d928f` | op vraag van Maxime, 20/12: nieuw tabblad, loods, depot en flesserke samen, Mee per lijn aantikken |
| M29 | Collect&Go-nummer achteraf doorgeven vanuit Mijn evenementen | 2 | P2 | 📝 | 🔍 review | agent c&g-nummer, 20/12 | `3c9e8986` | op vraag van Maxime, 20/12: ook na het afhalen, niet enkel in het aanvraagformulier |
| M30 | Collect&Go-bevestigingen uit Gmail inlezen (transport@ is een alias van logistiek@) | 2 | P2 | 📝 | 🔍 review | Claude, 22/12 | | op vraag van Maxime, 22/12: aanzetten op /beheer/collectengo, enkel lezen, vanaf het moment van aanzetten |
| M31 | Collect&Go-bestelling niet importeren, enkel het overschot scannen: de producten van de bestelling bij een onbekende code, snel aantal en vervaldatum | 2 | P2 | 📝 | 🔍 review | Claude, 22/12 | `57fb282a` | op vraag van Maxime, 22/12: importscherm weg, bestelling enkel om te lezen; scanner met `?bestelling=`, +1 bij dezelfde code, datum als 150327, "Zelfde als vorige"; geen migratie, geen automatische opruiming |
**Wat kan tegelijk.** Fase 1, 3, 5 en 6 raken nauwelijks dezelfde bestanden en
kunnen elk een eigen agent krijgen. Fase 2 en 4 delen
`app/beheer/aanvragen/**`; doe die na elkaar. Binnen een fase staan de taken in
de volgorde waarin ik ze zou bouwen.

---

**U1 tot U10** komen uit de browsertests (`apps/logistiek/e2e`, `npm run
test:e2e -w @vtk/logistiek`). Elk staat er als `test.fail()` met de reden: los je
er een op, dan faalt die test en zet je hem om naar een gewone `test`.

---

## Beslissingen

- **D1. Flesserke wordt gereserveerd zodra iemand aanvraagt** (M3). Een aanvraag
  telt als gereserveerd vanaf het indienen, niet pas bij het goedkeuren. De
  fysieke voorraad zakt nog altijd pas bij het terugbrengen (verbruikt = mee
  min ongeopend terug). Beslist door Maxime op 19 december 2026.
- **D2. Het C&G-ordernummer geeft de aanvrager mee in de aanvraag** (M10). Zodra
  de bestelmail van Collect&Go geïmporteerd is, komen de producten op de
  materiaallijst van die aanvraag. Beslist op 19 december 2026.
- **D3. De week downloaden geeft een PDF, een zip, of beide** (M15), te kiezen in
  `/beheer/instellingen`. De PDF is alle lijsten na elkaar, de zip elke lijst als
  eigen PDF. Eén knop. Beslist op 19 december 2026.
- **D4. Beheer in de app is voor later** (M23). Geen ontwerp nu. Beslist op 19
  december 2026.
- **D5. M14 gaat over de beschikbaarheid, niet over de planning.** "Transportplanning
  op laptop intuïtiever" betekent: het intekenen van je beschikbaarheid op een pc
  volledig herwerken naar het model van de telefoon. Beslist door Maxime op 19
  december 2026.
- **D6. "Het depot" is de provinciale uitleendienst van Vlaams-Brabant**
  (`https://uitleendienst.vlaamsbrabant.be`), met uitleenbalies in Leuven,
  Bekkevoort en Asse. VTK heeft er een account, maar de inloggegevens komen niet
  in de code, in een env-var of bij een agent. Bevestigd op 19 december 2026.

- **D7. Een rit die het team inplant, blijft op naam van het teamlid** (B5). Het
  teamlid ziet ze onder "Mijn ritten"; dat stoort niet. Beslist door Maxime op
  20 december 2026.
- **D8. De publieke catalogus van de provincie mag automatisch gelezen worden**
  (M24, deel A): rustig, één keer per nacht, zonder aanmelden. Deel B (een
  bestelling invullen) wacht nog op de netwerkopname. Beslist door Maxime op 20
  december 2026.
- **D9. De scanner werkt ook op een iPhone** (M2): `@zxing/browser` als terugval
  waar de browser geen `BarcodeDetector` heeft. Beslist door Maxime op 20
  december 2026.

- **D10. "Nu bijwerken" bij de provincie mag één keer per uur** (M24). De
  nachtelijke ronde houdt haar 20 uur. Beslist door Maxime op 20 december 2026.
- **D11. De provincie staat op de pagina van het item, in een eigen tabblad**
  (M24), niet in de lijst op /materiaal. Beslist door Maxime op 20 december 2026.
- **D12. Een Collect&Go-bestelling blijft vanzelf koppelen op het nummer dat het
  lid opgaf** (M10), maar het team ziet in het beheer waar de koppeling vandaan
  komt en kan ze ongedaan maken. Beslist door Maxime op 20 december 2026.
- **D13. Next.js wordt nu niet bijgewerkt**, ook al meldt `next dev` een
  kwetsbaarheid in 16.4.3. Apart op te nemen. Beslist door Maxime op 20 december
  2026.

- **D14. Materiaal uit het depot van de provincie vraag je aan in de site**
  (M24), net zoals materiaal van VTK, maar in een eigen tabblad "Depot" zodat
  duidelijk is wat vanwaar komt. Logistiek ziet de aanvraag, keurt ze goed en
  bestelt ze zelf op de site van de provincie, met het ene account van VTK en
  altijd dezelfde contactpersoon. Daarbij:
  - de hele catalogus (wat niet verdwenen is) is aan te vragen;
  - drie weken op voorhand, maar enkel als waarschuwing: later mag, en het team
    ziet dat het kort dag is;
  - Logistiek kiest de balie en haalt het materiaal op; de post haalt het af
    in de loods zoals ander materiaal;
  - het lid ziet geen prijzen van de provincie.
  Beslist door Maxime op 20 december 2026. De site bestelt niets zelf bij de
  provincie (deel B blijft buiten bereik).

- **D15. Het depot staat in /materiaal, niet op een eigen pagina** (M24, D14).
  Boven de zoekbalk kies je de bron: Loods, Depot (en later andere). Een
  artikel uit het depot ziet eruit en werkt zoals een item uit de loods (zelfde
  kaart, knoppen en detailvenster), en loods en depot delen één aanvraag:
  een post vraagt per evenement één keer aan, met lijnen van beide. Beslist door
  Maxime op 20 december 2026; dat het één aanvraag is, koos Claude (zeg het als
  het twee aparte aanvragen moeten blijven).

## Aannames (zeg het als het anders moet)

- **M6 is een layoutfout, geen aanvraag die blijft hangen.** De schermafbeelding
  uit de notities toont het paneel "Jouw aanvraag" bovenop de kolommen van de
  lijst. Lees je "blijft hangen" als "de aanvraag komt niet door", dan is M6 een
  andere taak.
- **M5 gaat over het team** (aanvraag snel bijsturen bij het goedkeuren); de
  kleurcode is zichtbaar aan beide kanten, dus ook in "Mijn aanvragen".
- **M7 gaat over flesserke.** Voor materiaal hangt "beschikbaar" af van de
  datums; dat staat al in de catalogus en de conflictcontrole.
- **M16 gaat over het papier op de rekken**, lege vakjes om met de pen aan te
  vinken. Klaar is al digitaal (`preparedAt`) en wordt voorgevuld; Mee en Terug
  komen niet in de database.
- **M17 en M20 zijn één taak.** Beide vragen dat een chauffeur kan zeggen hoeveel
  hij of zij wil rijden, los van de beschikbaarheid.
- **M19 en M22 zijn één taak.** Beide vragen één overzicht per week waarin je
  ziet welke aanvragen en evenementen tegelijk materiaal nodig hebben.

## Te vragen aan Logistiek (uit het bouwen)

- **M14:** mist iemand de kwartieren? Zijn rijen van 18 px op een laptop groot
  genoeg? Shift-klik vult een blok (dezelfde uren op meerdere dagen), geen
  doorlopende tijd: is dat wat ze verwachten?
- **M5:** een aanvraag met een afgewezen tap naast toegekende tafels heet
  "deels" toegekend, niet "niet". Een aantal wijzigen vóór de goedkeuring stuurt
  geen aparte mail; het staat in de goedkeuringsmail als "(12 gevraagd)".

### Uit ronde 2

- **M18:** mogen ook de leden van de post opmerkingen schrijven bij de aanvragen
  van hun post? Nu wel. Moet een nieuwe opmerking een mail sturen?
- **M8:** is 7 dagen het juiste venster voor "Nog klaar te zetten"?
- **M10:** is het nummer dat een post in de Collect&Go-app ziet hetzelfde als het
  reservatienummer in de bevestigingsmail? De code gaat daarvan uit.
- **M9:** een budget telt soms per bak, het flesserke per fles. Volstaat het om
  op hetzelfde product te matchen?
- ~~**M2:** moet de camera ook op een iPhone werken?~~ Ja, zie D9. Dat vraagt `@zxing/browser` in
  de uitleendienst (zie de dependencyvraag in M15).
- **M25 (privacy):** wie een collega als bijrijder kiest, ziet daarna diens
  gsm-nummer op de rit. Vandaag ziet een post de nummers van haar leden niet in
  de uitleendienst. Mag dat, of blijft het nummer enkel voor het team en de
  chauffeur?
  Tot ze beslissen, is het nummer van een gekozen lid enkel voor het team en de
  chauffeur: het staat op de rit, maar de post ziet er enkel de naam van
  (`helperPhoneFor` in `apps/logistiek/lib/uitleen.ts`). Een nummer dat de post
  zelf intikte, ziet ze wel.
- **M21:** moet een aanvrager een mail "we hebben je aanvraag" krijgen bij het
  indienen? Klopt het dat een eigen keuze je adres uit de gedeelde lijst van die
  soort haalt? Mag elk teamlid de keuzes van een ander instellen, of enkel de
  verantwoordelijke?
- **M19 + M22:** kan iemand de oude overzichtsheet bezorgen? Moet "tegelijk nodig" de strikte som blijven die het goedkeuren gebruikt (eigen aantal plus alles wat in die periode al vastligt), of een piek per dag? Moeten ritten ook in de week staan?
- **M10:** een Collect&Go-lijn op de materiaallijst krijgt enkel de vakjes Klaar en Mee, niet Terug: boodschappen komen niet terug op een rek. Klopt dat?
- ~~**M24:** moet "Nu bijwerken" ook 20 uur wachten na een geslaagde ronde, of mag
  dat vaker (bv. één keer per uur)? Moet de hint "Ook te lenen bij de provincie"
  ook in de lijst op /materiaal staan, niet enkel op de pagina van het item? En
  wat moet een lid doen om iets bij de provincie te lenen (bv. "vraag het aan
  Logistiek")? Dat staat er nu niet bij. Beslist: D10, D11, D14.
- ~~**M10 (uit de review):**~~ beslist in D12. Een lid dat een Collect&Go-ordernummer intikt, krijgt
  elke bestelling met dat nummer die nog aan geen aanvraag hangt, ook die van
  een andere post, en ziet dan de producten. Moet het team zo'n koppeling eerst
  bevestigen, of volstaat het nummer?
- **M17:** de statistiek vergelijkt elke week met het huidige gewenste aantal;
  er is geen historiek van dat getal.

## Open vragen

- **M24, deel B.** Iemand met het account van VTK meldt zich aan op
  `uitleendienst.vlaamsbrabant.be`, opent DevTools (tabblad Network, filter
  `rentmagic`), zet één artikel in het mandje, kiest balie en periode, en stuurt
  de lijst met aanvragen (URL, methode, body; **zonder** de cookies en de
  `Authorization`-header). Daaruit blijkt hoe het mandje werkt. Zonder dat begint
  niemand aan het invullen van een bestelling.
- ~~**M24.** Mag een site de publieke catalogus van de provincie automatisch lezen?~~ Ja, zie D8.
- **M19.** Kan iemand de "overzicht sheet" bezorgen die vroeger gebruikt werd?
  Dan neemt het nieuwe overzicht dezelfde vorm (rijen en kolommen) over.
- **M10.** Moet het ordernummer ook meteen als bestelling van de post op
  vtk.be/admin/collectgo komen? Dan hoeft de post het niet twee keer te melden.
  Dat zijn twee aparte systemen (`apps/web/lib/collectgo` en
  `apps/logistiek/lib/collectengo`); zie M10.

---

# Fase 0: beslissingen zonder code

### M1. Flesserke blijft in de site
**📝 · geen code**

*"flesserke in site laten"*

Schrijf in `docs/design-decisions.md` (§ Uitleendienst, flesserke) dat het
flesserke in de site blijft en niet terug naar een rekenblad gaat, met de reden
die op de meeting gegeven werd (vraag die na als je ze niet kent).

---

# Fase 1: flesserke, een voorraad die klopt

### M3. Reserveren bij het aanvragen
**P1 · 📝**

*"automatisch bij aanvragen uit flesserke halen"* (zie D1)

**Wat er nu is.** `flesserkeReserved` (`apps/logistiek/lib/uitleen-server/flesserke.ts:57`)
telt enkel lijnen van aanvragen in `APPROVED` of `PICKED_UP`. Bij het indienen
wordt niets gecontroleerd (`lib/reservation-form.ts:266`); de harde controle zit
bij het goedkeuren (`app/actions/beheer/aanvragen.ts:57-64`, `NO_STOCK`). De
voorraad zakt bij het terugbrengen (`markReturnedAction`, `consumeFlesserkeStock`,
first-in-first-out op vervaldatum).

**Plan.**

- `flesserkeReserved` telt ook `REQUESTED`. Geannuleerd en afgewezen geven vrij,
  zoals nu.
- Bij indienen en bij bewerken door het lid: controle `aanvraag <= voorraad -
  gereserveerd`, waarbij de eigen aanvraag niet meetelt bij een bewerking. Doe
  dat in `runSerializable` (`lib/tx.ts`), zodat twee leden die tegelijk de laatste
  flessen vragen niet allebei slagen.
- Een te grote vraag is een verwachte invoerfout: `saveError('NO_STOCK')` met de
  naam van het product en hoeveel er nog is, geen throw.
- De controle bij het goedkeuren blijft, want het team kan hoeveelheden verhogen.
- 📝 In `design-decisions.md`: "flesserke reserveert bij het aanvragen, materiaal
  pas bij het goedkeuren", met de reden (verbruiksgoed, geen datumvenster).

**Let op.** Een vergeten aanvraag in `REQUESTED` houdt nu voorraad vast. Toon in
het beheer bij elk product welke open aanvragen reserveren (zie M7).

**Test.** Unit test op `flesserkeReserved` met de vier statussen; test op de
indiencontrole met en zonder eigen aanvraag.

### M7. Totaal, gereserveerd, beschikbaar
**P1 · na M3**

*"totaal, gereserveerd, beschikbaar"*

**Wat er nu is.** Leden zien op `/flesserke` enkel de kolom "Voorraad"
(`app/flesserke/request-form.tsx:345`). `flesserkeAvailability()` bestaat
(`flesserke.ts:173`) maar niemand roept ze aan. Het beheer
(`app/beheer/flesserke/flesserke-manager.tsx`) toont al gereserveerd en
beschikbaar.

**Plan.**

- `getFlesserkeCatalog()` geeft per product `total`, `reserved` en `available`
  mee (via `flesserkeAvailability`).
- In de lijst drie gelabelde kolommen (CLAUDE.md: geen waarden met middots in één
  regel), op mobiel als label per waarde (`.logistics-stock-*` in
  `app/design/lists.css`).
- De stepper krijgt `max = available` (+ wat de eigen aanvraag al had bij een
  bewerking), niet meer `item.quantity`.
- In het beheer: klik op "gereserveerd" toont welke aanvragen dat zijn.

### M6. "Jouw aanvraag" hangt over de lijst
**P1 · eerst reproduceren**

*"jouw aanvraag blijft op dit moment hangen"* + de schermafbeelding.

**Wat ik vermoed.** De pagina is een raster
`lg:grid-cols-[minmax(0,1fr)_340px]` (`request-form.tsx:271`) en de lijstrijen
hebben een minimumbreedte van ongeveer 580px plus tussenruimte
(`app/design/lists.css:108`). Tussen 1024px en ongeveer 1200px is de linkerkolom
smaller dan dat, de rijen lopen eruit en het `lg:sticky`-paneel ligt erbovenop.
Dat is precies de schermafbeelding: de steppers staan naast en onder het paneel.

**Plan.**

- Reproduceren op 1024, 1100, 1280 en 1440px breed, met de laptopzoom.
- Oplossen in de lijst, niet in het paneel: kolommen die mogen krimpen, of het
  raster pas vanaf `xl` naast elkaar en daaronder het paneel als uitklapbare balk
  onderaan.
- Hetzelfde nakijken op `/materiaal` (`app/materiaal/reservation-form.tsx`), dat
  hetzelfde patroon gebruikt.

### M11. Filter op vervaldatum
**P2**

*"filteren op vervaldatum in flesserke lijst zetten of melding of knop om te tonen
welke producten binnen een maand vervallen"*

**Wat er nu is.** In `flesserke-manager.tsx` kan je enkel sorteren op naam en
categorie (`useSort`, regels 264 en 285-287). `isExpiringSoon` (regel 63) kleurt
een rij rood binnen drie weken. Vervaldatum staat per lading
(`UitleenFlesserkeBatch.expiryDate`); `UitleenFlesserkeItem.expiryDate` is de
vroegste datum van een lading met voorraad.

**Plan.**

- Sorteerbare kolom "Vervalt" (`SortHeader`), lege datums achteraan.
- Een filterchip "Vervalt binnen een maand (N)" naast de categoriefilter, met het
  aantal erin. Eén grens voor alles: zet `isExpiringSoon` ook op een maand.
- Op het beheeroverzicht (`/beheer`) een regel "N producten vervallen binnen een
  maand" die naar de gefilterde lijst linkt; geen regel als N nul is.
- Klapt een rij open, dan staat de lading die vervalt bovenaan.

### M2. Scanner om voorraad toe te voegen
**P2 · 🗄️ · 📦**

*"scanner proberen toevoegen in de site (manueel wel zelf nog vervaldatum
invullen)"*

**Wat er nu is.** Voorraad komt binnen via het formulier voor een nieuwe lading
(`saveFlesserkeBatchAction`, `app/actions/beheer/flesserke.ts:98`) of via de
Collect&Go-import (`app/beheer/collectengo/`, `lib/collectengo/*`). Producten
hebben geen barcode. De enige camerascanner zit in `apps/web`
(`components/ticketing/scanner/ScannerApp.tsx`, `@zxing/browser`, op aanvraag
geladen).

**Plan.**

- 🗄️ Nieuwe tabel `UitleenFlesserkeBarcode` (`code` uniek, `itemId`), niet één
  kolom: een bak en een losse fles hebben een andere EAN en horen bij hetzelfde
  product. Nieuwe tabel, dus nul rijen; niets aan bestaande producten verandert.
- 📦 `@zxing/browser` als dependency van `@vtk/logistiek`, dynamisch geladen zoals
  in `apps/web`. De lockfile niet opnieuw genereren: dat tilt better-auth naar
  1.7.1. `@zxing/browser@0.2.1` stond al in de lockfile voor `apps/web`; enkel de
  regel in de workspace-entry van `apps/logistiek` kwam erbij.
- Nieuwe pagina `/beheer/flesserke/scannen`:
  - Camera aan, scan. Bekende code: het product verschijnt met de velden
    "Aantal" en "Vervaldatum" (verplicht in te vullen, zoals de notities vragen),
    opslaan via `saveFlesserkeBatchAction`, toast, klaar voor de volgende scan.
  - Onbekende code: kies een bestaand product (zoekveld) of maak een nieuw aan;
    de code wordt eraan gekoppeld en de volgende keer herkend.
  - Een veld met autofocus dat ook een USB- of bluetoothscanner aanneemt (die
    typen de code en een Enter). Zo werkt het ook zonder camera.
  - iOS Safari heeft geen `BarcodeDetector`; daar leest zxing (D9). Waar de
    browser het zelf kan (Chrome op Android), blijft de native API en laadt
    zxing nooit.
- Knop "Scannen" bovenaan de flesserkelijst.

**Test.** Unit test op het opzoeken en koppelen van een code; handmatig op een
telefoon (camera) en met een toetsenbord als scanner.

---

# Fase 2: aanvragen beheren

### B1. Een teambewerking wist de beslissingen per lijn
**P1 · bug · eerst reproduceren**

Gevonden tijdens het plannen, bevestigd door
`apps/logistiek/test/integration/scenarios.integration.ts` (een `it.fails`).
`adminEditReservationAction`
(`app/actions/beheer/terugdraaien.ts:509-640`) verwijdert alle lijnen en maakt ze
opnieuw aan via `buildReservationData`. `ReservationLineCreate`
(`lib/reservation-form.ts:53-60`) kent geen `lineStatus` en geen `adminNote`, dus
na een bewerking door het team staat een afgewezen lijn weer op "aangevraagd" en
is de nota van het team weg. Enkel `preparedAt` wordt overgenomen.

**Plan.** Bij het opnieuw aanmaken `lineStatus` en `adminNote` overnemen van de
oude lijn met hetzelfde item (zoals `preparedAt` al gebeurt). Test: lijn
afwijzen, aanvraag bewerken, lijn is nog afgewezen met dezelfde nota.

### B2. Een teambewerking weigert door een afgewezen lijn
**P1 · bug · gevonden door de scenariotests**

Bij een goedgekeurde aanvraag loopt de voorraadcontrole van
`adminEditReservationAction` over alle lijnen, ook de lijn die het team net
afwees omdat ze op was. Gevolg: zodra een lijn "op" is, kan het team niets meer
aan die aanvraag wijzigen ("Onvoldoende voorraad voor Tapinstallatie"). De
controle hoort enkel de toegekende lijnen te tellen, zoals
`approveReservationAction` al doet (`grantedLines`). Samen met B1 oplossen.

### B3. De nota voor het lid staat niet in de goedkeuringsmail
**P1 · bug · ✉️ · gevonden door de scenariotests**

Het veld bij goedkeuren heet "Nota voor het lid (optioneel)", met als voorbeeld
"afhalen kan tussen 18u en 19u" (`[id]/decision-forms.tsx`). `notifyReservation`
(`lib/uitleen-mail.ts`) geeft `adminNote` enkel door bij een afwijzing; bij een
goedkeuring staat enkel de betaalzin in de mail. Neem de nota mee (onder de
betaalzin) en kijk de voorvertoning op `/admin/it/flows` na.

### B4. Een afhaaldatum na het evenement wordt niet tegengehouden
**P2 · gevonden door de testdata**

`buildReservationData` weigert een afhaaldatum in het verleden en een
terugbrengdatum voor de afhaaldatum, maar vergelijkt de afhaaldatum niet met de
startdatum van het evenement (`eventStart`). "Foute datum" is daardoor een reden
die het team pas bij het afwijzen vindt. Plan: een fout op het veld wanneer de
afhaaldatum na `eventStart` ligt (of na de startdatum van het gekozen
`UitleenEvent`), met een melding die beide datums noemt. Geen harde fout bij een
terugbrengdatum voor het einde: dat kan bewust zijn.

### B5. Een rit die het team inplant, staat op naam van het teamlid
**P3 · 🗄️ · eerst vragen**

`UitleenTransportBooking.userId` is verplicht; een rit die Logistiek voor een post
inplant, komt op naam van het teamlid en verschijnt bij dat teamlid onder "Mijn
ritten". `plannedByTeam` bestaat al. Vraag eerst of dat stoort; zo ja, dan
toont "Mijn aanvragen" geen ritten met `plannedByTeam` en een post die het team
erop zette, ziet de rit bij de post. Een nieuwe kolom is niet nodig.

### M5. Hoeveelheden snel aanpassen, en een kleurcode
**P1 · 🗄️ · na B1**

*"aanvragen snel kunnen aanpassen, vooral hoeveelheden makkelijk aanpassen ⇒
kleuren code deel goedgekeurd, niet goedgekeurd, volledig goedgekeurd"*

**Wat er nu is.** Per lijn kan het team enkel goedkeuren of afwijzen
(`saveLineDecisionAction`, `aanvragen.ts:209-278`, UI `[id]/line-decisions.tsx`).
Een hoeveelheid verlagen kan enkel door het hele formulier opnieuw te openen
(`[id]/admin-edit-form.tsx`). Er is geen verschil tussen gevraagd en toegekend.

**Plan.**

- 🗄️ `UitleenReservationLine.requestedQuantity Int?`: wat het lid vroeg.
  `quantity` blijft wat toegekend is, want voorraad, prijs, afdruk en flesserke
  rekenen er al mee; zo verandert er aan al die plaatsen niets. Bestaande lijnen:
  `NULL`, wat "gelijk aan `quantity`" betekent. Dat is eerlijk: wat er vroeger
  gevraagd werd, weten we niet meer los van wat er nu staat. Zet die keuze in de
  comment van de migratie.
- Bij indienen en bij elke bewerking door het lid: `requestedQuantity =
  quantity`.
- In `line-decisions.tsx` krijgt elke lijn een stepper (− getal +) naast
  goedkeuren en afwijzen. Opslaan per lijn met een toast, of alle lijnen in één
  keer via `SaveForm`. Hoger dan gevraagd mag, en de voorraadcontrole loopt mee.
- Status per lijn: **volledig** (goedgekeurd, `quantity >= requestedQuantity`),
  **deels** (goedgekeurd, minder dan gevraagd), **niet** (afgewezen). De aanvraag
  als geheel krijgt de slechtste die erin voorkomt.
- Kleur nooit alleen (WCAG 1.4.1): een woord of icoon erbij ("deels: 8 van 12").
  Tokens uit `apps/logistiek/app/design/theme.css` (`bg-vtk-warn-soft`,
  `text-vtk-danger`, ...), geen palletklassen, want de donkere modus.
- Zichtbaar in de lijst `/beheer/aanvragen`, op de detailpagina en bij het lid
  (`/reservaties`).
- Elke wijziging komt in de auditlog (`writeAudit`, soort `EDITED`), zodat ze
  zichtbaar is zoals in ronde 6 (F6.11).

### M4. Materiaal en flesserke apart in het beheer
**P2**

*"in admin materiaal aanvragen en flesserke apart houden"*

**Wat er nu is.** Eén lijst, `app/beheer/aanvragen/page.tsx`, met tabbladen per
soort aanvrager (`?type=`) en een badge "Materiaal", "Flesserke" of
"Materiaal + Flesserke" (`requestKindLabel`, regel 98).

**Plan.**

- In `app/beheer/beheer-nav.tsx` wordt Flesserke een groep met "Voorraad"
  (`/beheer/flesserke`) en "Aanvragen" (`/beheer/flesserke/aanvragen`).
- `/beheer/aanvragen` toont enkel aanvragen met materiaallijnen, de nieuwe route
  enkel die met flesserkelijnen. Beide hergebruiken dezelfde lijstcomponent met
  een filter op soort; maak er geen kopie van.
- Een gemengde aanvraag staat in beide lijsten, met de badge, en op de detailpagina
  staan de twee delen onder een eigen kop.
- Bulkacties (`bulk-request-actions.tsx`) werken per lijst.

### M18. Opmerkingen bij een aanvraag
**P2 · 🗄️**

*"Comments toevoegen aan aanvragen? (bijvoorbeeld boxen kapot ofzo)"*

**Wat er nu is.** `memberNote` en `adminNote` op de aanvraag, `note` en
`adminNote` per lijn, en de auditlog (`UitleenAuditLog`, soort `NOTE` bestaat
maar niets schrijft hem). Ritten hebben wel een draad met zichtbaarheid:
`UitleenTransportNote` met acties in `app/actions/uitleen.ts:1755-1822`.

**Plan.**

- 🗄️ `UitleenReservationNote` naar het model van `UitleenTransportNote`: tekst,
  zichtbaarheid (team of ook de aanvrager), auteur, optioneel een lijn
  (`lineId`, voor "deze box was kapot"), tijdstempels. Nieuwe tabel, nul rijen.
- Toevoegen, bewerken en verwijderen (verwijderen met `DeleteIconButton`) op de
  detailpagina van het team, in het terugbrengformulier (`[id]/return-form.tsx`,
  daar meldt men schade), en bij het lid op `/reservaties` voor notities die voor
  hem of haar zichtbaar zijn.
- Toon de notities ook in de tijdlijn (`components/audit-timeline.tsx`).
- Geen mail bij een nieuwe notitie in deze taak; kan later via M21.

---

# Fase 3: in de loods, afdrukken en klaarzetten

### M16. Vakjes Klaar, Mee en Terug op de materiaallijst
**P1**

*"vakje van klaar bij materiaal lijsten op de rekken zeker toevoegen, ook MEE en
TERUG"*

**Wat er nu is.** `app/beheer/aanvragen/print-sheet.tsx` heeft één kolom "✓"
(regel 125), gearceerd als `preparedAt` gezet is, en onderaan
handtekeninglijnen.

**Plan.**

- Drie smalle kolommen met een leeg vakje: **Klaar**, **Mee**, **Terug**. Klaar
  is al aangevinkt als de lijn digitaal klaargezet is.
- Dezelfde kolommen op de afdruk per evenement
  (`app/beheer/evenementen/[id]/print/page.tsx`).
- Flesserkelijnen krijgen bij Terug een vakje en een lijn om het aantal
  ongeopend te noteren, omdat dat geteld wordt.
- Nakijken op A4 in de afdrukvoorvertoning van Chrome en Safari.

### M8. Overzicht klaargezet per aanvraag
**P2**

*"overzicht per aanvraag, checken wanneer je iets hebt klaar gezet, met een vinkje
ofzo"*

**Wat er nu is.** Per lijn `preparedAt` en `preparedById`, aan te vinken op de
detailpagina (`[id]/prepare-list.tsx`, `setLinePreparedAction`). Geen overzicht
over aanvragen heen, geen vinkje per aanvraag.

**Plan.**

- In `/beheer/aanvragen` en in de kalender (`/beheer/kalender`) een kolom
  "Klaargezet" met "5/7" en een vinkje bij 7/7. Afgeleid uit de lijnen, geen
  migratie.
- Een knop "Alles klaargezet" op de detailpagina die alle lijnen in één keer
  aanvinkt (met toast), naast het vinken per lijn.
- Een filter "Nog klaar te zetten" voor de goedgekeurde aanvragen van de komende
  dagen.
- `setLinePreparedAction` schrijft nu geen auditregel; zet er een bij voor
  "alles klaargezet", niet per lijn.

### M15. Alle materiaallijsten van de week in één keer downloaden
**P2 · 📦 · na M16** (zie D3)

*"knop alle materiaallijsten downloaden van de week ⇒ automatisch naar printer
sturen"*

**Wat er nu is.** Afdrukken is pure print-CSS, geen PDF. Er is al "Alles
afdrukken" per dag (`app/beheer/aanvragen/print/page.tsx?datum=`), gelinkt vanuit
de kalender. `pdf-lib` zit enkel in `apps/web` (`lib/forms/pdf.ts`),
`archiver` in `packages/storage`.

**Plan.**

- Instelling in `/beheer/instellingen`: "Week downloaden als" met **één PDF**,
  **zip met een PDF per aanvraag**, of **beide** (dan een zip met de
  samengevoegde PDF en de losse erin). Opslaan met `SaveForm`.
- Route `app/api/beheer/materiaallijsten/route.ts?week=YYYY-MM-DD` (achter
  `logistiek.manage`) die de lijsten van de week bouwt: alle `APPROVED` en
  `PICKED_UP` met afhaling in die week, gesorteerd op afhaalmoment.
- PDF: **eerst kiezen hoe**. Twee wegen:
  - `pdf-lib` en de lijst zelf tekenen, zoals `apps/web/lib/forms/pdf.ts`. Licht,
    werkt in de bestaande container, maar de opmaak van `print-sheet.tsx` moet
    dan een tweede keer bestaan.
  - Een headless browser die de bestaande printpagina afdrukt. Eén opmaak, maar
    Chromium in de image is zwaar en een nieuwe deploy-afhankelijkheid.
  Mijn voorkeur: `pdf-lib`, met de velden uit één gedeelde functie
  (`printSheetSelect` en een pure `materialListRows()`), zodat de HTML-afdruk en
  de PDF dezelfde rijen tonen. 📦 `pdf-lib` en (voor de zip) `archiver` of
  `fflate` als dependency van logistiek. Gebeurd door enkel de twee regels in de workspace te zetten: beide stonden al bovenaan de lockfile, en opnieuw genereren tilt better-auth naar 1.7.1.
- Knop "Materiaallijsten van deze week" in `/beheer/kalender` en
  `/beheer/aanvragen`, met de week die je bekijkt.
- "Automatisch naar de printer" doen we niet: de browser opent de PDF en daar is
  printen één klik. Een netwerkprinter in de loods is een ander project.

---

# Fase 4: overzicht van alle aanvragen en evenementen

### M19 + M22. Eén weekoverzicht: aanvragen, evenementen en krapte
**P2**

*"Miss ergens een grote overzicht (op kalender?) van alle aanvragen (zo overlap
vermijden, gelijkaardig aan overzicht sheet)"* en *"overzicht van evenementen in
een week => kijken of bepaalde materialen niet overlappen met evenementen
tegelijk gebeuren"*

**Wat er nu is.** `/beheer/kalender` is een lijst per dag (7, 30 of 90 dagen)
zonder overlapcontrole. `reservationConflicts()` loopt enkel op de detailpagina
van een open aanvraag (`[id]/page.tsx:85-86`, `conflict-panel.tsx`).
`/beheer/evenementen` groepeert per evenement, zonder weekweergave.

**Plan.**

- Wacht op de oude overzichtsheet (zie Open vragen) voor de vorm. Zonder die
  sheet:
- Een weergave "Week" in `/beheer/kalender`: elke aanvraag als balk van afhalen
  tot terugbrengen, gegroepeerd per evenement, met de evenementen van die week
  (`UitleenEvent`) als kop.
- Daaronder een blok **Krapte**: per item dat die week in meer dan één aanvraag
  zit, de som van de gelijktijdige hoeveelheden tegenover de voorraad. Rood
  waar het niet past, met de aanvragen erbij. Hergebruik de logica van
  `reservationConflicts()`: maak er een functie van die een venster neemt in
  plaats van één aanvraag, en laat de detailpagina die ook gebruiken.
- Open aanvragen (`REQUESTED`) tellen mee, als "nog niet goedgekeurd" gemarkeerd,
  want het punt is overlap vermijden voor je goedkeurt.
- Unit test op de vensterfunctie met twee overlappende en een aansluitende
  aanvraag.

---

# Fase 5: meldingen

### M21. Mail bij een nieuwe aanvraag, en zelf kiezen wie wat krijgt
**P2 · 🗄️ · ✉️**

*"mail krijgen als er een aanvraag gebeurd is (aanpassen wie voor wat een mail
krijgt)"*

**Wat er nu is.** Het team krijgt nieuwe aanvragen in een digest per uur
(`sendTeamDigests`, `lib/uitleen-mail.ts:671`), meteen enkel als het binnen 24
uur is (`notifyTeamIfUrgent`, regel 732). Wie: één lijst adressen per soort
(materiaal, flesserke, transport) in een `Setting`, beheerd in
`/beheer/instellingen`. De aanvrager krijgt geen bevestiging bij het indienen.

**Plan.**

- 🗄️ `UitleenNotifyPreference` (`userId`, soort: materiaal, flesserke, transport;
  gebeurtenis: nieuw, gewijzigd, geannuleerd; wanneer: meteen, per uur, nooit).
  Nieuwe tabel, nul rijen: tot iemand iets instelt, verandert er niets.
- In `/beheer/instellingen` een raster per teamlid met die keuzes, en op een
  eigen pagina voor elk teamlid "Mijn meldingen". De adreslijsten blijven voor
  gedeelde adressen (zoals `logistiek@vtk.be`) en tellen mee.
- `sendTeamDigests` en `notifyTeamIfUrgent` lezen beide bronnen; niemand krijgt
  dezelfde mail twee keer (ontdubbelen op adres).
- ✉️ Een bevestigingsmail aan de aanvrager bij het indienen ("we hebben je
  aanvraag"), als pure functie in `packages/mail/src/logistiek.ts` en met een
  voorvertoning in `apps/web/lib/mailPreviews.ts` (`uitleendienstPreviews`).
  Vraag Maxime eerst of die mail er moet komen; de notities vragen enkel de
  teamkant.

---

# Fase 6: transport

### M12. "Bezetting" heet "Transportplanning"
**P1**

*"bezetting veranderen naar transportplanning"*

**Wat er nu is.** Label `navPlanning` in `apps/logistiek/lib/copy.ts:17` (nl) en
`:30` (en), pagina `/vervoer/bezetting`. Het team noemt zijn pagina
"Weekplanning" (`beheer-nav.tsx:37`).

**Plan.**

- Label "Transportplanning" (en "Transport planning"), ook in de titel van de
  pagina, de instelling `bezettingOpensPlanning` en de teksten op
  `/beheer/instellingen` (`planning-shortcut.tsx`).
- De teampagina heet ook "Transportplanning"; geef ze geen tweede naam.
- Nieuwe route `/vervoer/planning`, `/vervoer/bezetting` stuurt door (oude links
  in mails en agenda's blijven werken). Zoek naar `bezetting` in mails, de
  agendafeed (`lib/calendar/transport-feed.ts`) en `docs/`.

### M13. De "Mijn"-tabbladen onder één tab
**P2 · 📝**

*"'mijn' tabjes zetten onder 1 tab"*

**Wat er nu is.** In de kop (`components/site-header.tsx:53-64`,
`components/header-menu.tsx`) staan "Mijn aanvragen" (`/reservaties`), "Mijn
evenementen" (`/evenementen`) en "Mijn ritten" (`/ritten`, enkel chauffeurs), plus
`/ritten/beschikbaarheid`.

**Plan.**

- Eén item **Mijn** in de kop dat naar `/mijn` gaat, of een uitklappaneel zoals de
  hoofdsite. Ik kies een pagina met tabbladen: een route-groep `(mijn)` met een
  gedeelde layout, zodat `/reservaties`, `/evenementen`, `/ritten` en
  `/ritten/beschikbaarheid` hun adres houden. Tabbladen die je niet mag zien,
  verschijnen niet; één zichtbaar tabblad toont geen tabbalk.
- Op mobiel (`header-menu.tsx`) dezelfde ene ingang.
- 📝 Kort in `design-decisions.md` waarom.

### M14. Je beschikbaarheid intekenen op een pc, zoals op een telefoon
**P1 · 📝 · volledige herwerking** (zie D5)

*"transportplanning op laptop iets intuitiever maken (op mobile is die wel goed)"*,
verduidelijkt door Maxime: het gaat om het invullen van je beschikbaarheid om te
rijden, en dat moet op een pc werken zoals op een telefoon.

**Wat er nu is.** `/ritten/beschikbaarheid`
(`app/ritten/beschikbaarheid/availability-editor.tsx`) kiest met
`matchMedia('(max-width: 700px)')` (regel 184) tussen twee totaal verschillende
schermen:

- **Telefoon:** `availability-paint.tsx`. De week als raster van uurvakjes,
  zeven kolommen en vierentwintig rijen (05:00 tot 05:00), een penseel erboven
  (beschikbaar, liever niet, in noodgeval, wissen), vegen om aan te duiden,
  opslaan per dag bij het loslaten (`setAvailabilityDayAction`). Eén scherm dat
  niet scrolt. De vakjes zijn knoppen met `aria-pressed`. Dit vinden ze goed.
- **Pc:** het tijdrooster van de transportplanning (`TimeGrid` uit
  `components/transport-calendar/time-grid.tsx`) met vensters als balken die je
  met de muis trekt en versleept, een menu per balk (`band-menu.tsx`), daaronder
  nog twee tijdvelden en een lijst van vensters om weg te halen. Drie manieren om
  hetzelfde te doen, op een rooster dat voor ritten gemaakt is.

**Plan.** Eén scherm voor beide, gebouwd op het raster van de telefoon.

1. **`AvailabilityPaint` wordt de enige editor.** `availability-editor.tsx` kiest
   niet meer tussen twee componenten; de `TimeGrid`-tak, `band-menu.tsx`, de
   tijdvelden (`fields`) en de vensterlijst (`list`) verdwijnen van deze pagina.
   Controleer met `grep` dat `band-menu.tsx` en `availability-undo.ts` nergens
   anders gebruikt worden voor je ze weghaalt.
2. **Op een pc in de pagina, niet in volledig scherm.** De telefoon krijgt het
   eigen volledige scherm (sitekop weg), de pc toont het raster onder de gewone
   paginakop. Het penseel en "Kopieer vorige week" staan in een balk boven het
   raster, de weeknota (`AvailabilityNote`) ernaast of erboven, geen kaart in een
   kaart. Het raster vult de hoogte van het venster
   (`calc(100 * var(--vtk-dvh, 1dvh) - <kop>)`, niet `100vh`, wegens de zoom van
   0.9 op laptops) en scrolt zelf niet.
3. **Muis.** Hetzelfde gebaar als de vinger: indrukken op een vakje, slepen, en
   alles waar je over gaat krijgt het penseel. Met pointer events werkt dat al
   voor muis en touch tegelijk; ga na dat `setPointerCapture` en het opzoeken van
   het vakje onder de cursor (`elementFromPoint` of een rekensom) kloppen onder
   `zoom: 0.9` (CLAUDE.md, Implementation Constraints). Extra voor de pc:
   Shift-klik vult van het vorige aangeklikte vakje tot hier (een blok over
   meerdere dagen in één klik), en een klik op een dagkop of een uurlabel kleurt
   de hele kolom of rij.
4. **Toetsenbord (WCAG 2.5.7 en 2.1.1).** Elk vakje is al een knop; voeg
   pijltjestoetsen toe om door het raster te bewegen (roving `tabindex`, één
   tabstop voor het hele raster), Spatie of Enter zet het penseel, Shift+pijl
   breidt uit. Dat is ook het alternatief zonder slepen.
5. **Kwartieren vallen weg.** Het raster is per uur, het tijdrooster kon per
   kwartier. Bestaande vensters die niet op een uur vallen, toont het raster als
   het uur dat ze raken (dat doet het op de telefoon al via `cellsForDay`), en ze
   blijven ongewijzigd tot iemand die dag opnieuw inkleurt. Schrijf dat als
   beslissing in `design-decisions.md` 📝, en vraag Logistiek of iemand
   kwartieren mist; zo ja, dan een uitzondering via een klik op een vakje, niet
   via het tijdrooster.
6. **Groter scherm, meer context.** Naast het raster (vanaf ongeveer 1100px)
   kunnen de ritten die je die week al hebt als lichte markering in de vakjes
   staan, en een telling "N uur beschikbaar". Enkel als het het raster niet
   verdringt; anders laten.
7. **Opslaan blijft per dag bij het loslaten**, met de optimistische weergave en
   `unsentGuard` zoals nu. Een fout laat de vorige stand terugkomen met een rode
   toast.

**Test.** Unit tests op de pure delen (`lib/availability-day.ts`: vakjes per dag,
een veeg over middernacht, Shift-bereik over twee dagen). In de browser op
1280x800 en 1440x900 (laptopzoom), 1920x1080, en nog steeds op 390px breed; in
licht en donker; enkel met het toetsenbord een week invullen.

**Niet in deze taak.** De transportplanning van het team (`planner.tsx`) en het
publieke overzicht blijven zoals ze zijn.

### M17 + M20. Aanduiden hoeveel je wil rijden
**P2 · 🗄️ · 📝**

*"feature om aan te duiden hoeveel je liefst rijdt (niet altijd duidelijk aan
planning want je kan veel deadlines hebben maar dat is flexibel)"* en *"kunnen
aanduiden hoeveel ritten je per week wil"*

**Wat er nu is.** `UitleenDriver` (`schema.prisma:5925`) heeft geen voorkeur voor
een aantal. Beschikbaarheid per tijdvak (`UitleenDriverAvailability`, JA /
LIEVER_NIET / NOOD) en een nota per week (`UitleenDriverAvailabilityNote`),
bewerkt op `/ritten/beschikbaarheid`. De rangschikking bij het toewijzen
(`lib/driver-fit.ts`, `rankDriversForTrip`) kijkt niet naar hoeveel ritten iemand
al heeft.

**Plan.**

- 🗄️ `UitleenDriver.tripsPerWeekWanted Int?` (standaard) en
  `UitleenDriverAvailabilityNote.tripsWanted Int?` (deze week anders). Bestaande
  chauffeurs: `NULL`, op het scherm "niet ingevuld", nooit een standaardgetal.
  Schrijf dat in de comment van de migratie.
- Op `/ritten/beschikbaarheid` bovenaan: "Hoeveel ritten wil je per week?" met
  een getal, en per week "Deze week liever ...". Opslaan met `SaveForm`.
- In `driver-fit-list.tsx` en `driver-select.tsx`: "2 van 3 deze week" naast de
  naam. In `rankDriversForTrip` zakt wie zijn aantal bereikt heeft onder wie nog
  ruimte heeft, op hetzelfde beschikbaarheidsniveau; het verandert de niveaus
  zelf niet.
- In de statistieken (`lib/uitleen-stats.ts`, `DriverStat`) "gewild" naast
  "gereden" per week.
- 📝 "Een gewenst aantal is een voorkeur, geen limiet: het team kan er altijd
  boven gaan."
- Raakt het gedrag van ritten niet, maar draai toch de integratietests.

### M25. Bijrijder kiezen uit de leden van de post
**P2 · 🗄️**

*"uit lijst met je de mensen van de post, direct kunnen aanduiden wie zal
bijrijden"*

**Wat er nu is.** `UitleenTransportHelper` (`schema.prisma:6289`) heeft een vrije
naam en een telefoon, geen link naar een lid. Het formulier in
`components/trip-helpers.tsx` (regels 126-160) zijn twee tekstvelden. Zonder
bijrijder toont het al de leden van de post als belijst ("Nog geen bijrijder.
Leden van X", via `postMembersWithPhones`, `lib/uitleen-server/posten.ts:141`).

**Plan.**

- 🗄️ `UitleenTransportHelper.userId String?` (nullable, relatie naar `User`,
  `onDelete: SetNull`). Bestaande bijrijders: `NULL`, want die zijn vrije tekst en
  niet aan een lid te koppelen. Het is de tabel van de bijrijders, niet
  `UitleenTransportBooking`, maar ga na of `rit-kolommen.test.ts` hem meeleest.
- In het formulier eerst een lijst van de leden van de aanvragende post (de
  aanvrager zelf mag ook), één klik voegt toe; "Iemand anders" opent de huidige
  twee velden.
- Telefoonnummers: wie geen telefoons mag zien, krijgt enkel namen in de lijst;
  de server vult het nummer zelf in bij het opslaan. Geef telefoons nooit mee
  aan een client die ze niet mag tonen.
- De lijst "Leden van X" die er nu staat, krijgt per naam een knop "Rijdt mee".
- Hergebruik de bestaande rechten (`addTripHelperActionImpl`,
  `app/actions/uitleen.ts:1824`): elk praesidiumlid voegt toe, enkel eigen
  toevoegingen weghalen.

---

# Fase 7: koppelingen met andere systemen

### M10. Het Collect&Go-ordernummer in de aanvraag
**P2 · 🗄️** (zie D2)

*"bij bestelling direct ordernummer van c&g meegeven, zodat automatisch op
materiaal lijst kan worden gezet"*

**Wat er nu is.** Logistiek importeert bestelmails van Collect&Go
(`lib/collectengo/*`, poller `scripts/collectengo-poll.ts`) als
`CollectEnGoOrder` (met `reservationNumber`, niet uniek, en een `eventId`) en
`CollectEnGoOrderLine`. Een aanvraag heeft geen ordernummer. Los daarvan meldt een
post op vtk.be zijn bestelling (`apps/web/lib/collectgo`, `CollectGoOrder`) voor
de kastickets van Beheer.

**Plan.**

- Eerst nagaan: is het nummer dat een post in de C&G-app ziet hetzelfde als
  `reservationNumber` uit de mail die de poller leest? Kijk naar een paar echte
  mails in `CollectEnGoOrder`. Zo niet, dan zoeken we welk veld wel overeenkomt.
- 🗄️ `UitleenReservation.collectGoOrderNumber String?`, en
  `CollectEnGoOrder.reservationId String?`. Bestaande aanvragen: `NULL`.
- Optioneel veld "Collect&Go-ordernummer" in het materiaal- en het
  flesserkeformulier, met een korte uitleg waar je het vindt (`InfoTip`).
- Koppelen op twee momenten: bij het opslaan van de aanvraag (bestaat de import
  al) en bij het importeren (`lib/collectengo/store.ts`, bestaat de aanvraag al).
  Vergelijk op de waarde, zonder spaties en voorloopnullen.
- De C&G-producten staan op de detailpagina en op de materiaallijst (M16, M15)
  onder een eigen kop "Collect&Go", met aantallen. Ze tellen niet als
  flesserkevoorraad.
- Zie de open vraag over vtk.be/admin/collectgo. Bouw dat niet zonder antwoord.

### M9. Bij een budget nakijken of het uit het flesserke kan
**P3 · na M3**

*"automatisch bij budgetten controleren of je materiaal niet van flesserke kunt
halen (dan werken met de google sheets ofzo)"*

**Wat er nu is.** De budgetten op vtk.be (`apps/web/lib/bo/budget/*`,
`/admin/bestuursorgaan/mijn/[id]`) hebben per rij al een kolom `flesserke`
(`schema.ts:44`); `calc.ts:206-215` trekt die af van wat bij Collect&Go besteld
wordt, en `checks.ts:309` waarschuwt als er meer uit het flesserke komt dan
nodig. Wat er in het flesserke zit, weet het budget niet. Beide apps delen
dezelfde database. Logistiek koppelt C&G-producten aan flesserkeproducten in
`CollectEnGoProductMatch`.

**Plan.**

- Een leesfunctie in `apps/web/lib/bo/budget/` die voor de C&G-producten van een
  budget de beschikbare flesserkevoorraad teruggeeft (via
  `CollectEnGoProductMatch`, beschikbaar zoals in M3). Enkel lezen.
- In de budgeteditor per rij: "Flesserke heeft er N" en een knop die de kolom
  `flesserke` invult tot wat nodig is of wat er is.
- Een nieuwe check in `checks.ts`: "X wordt bij Collect&Go besteld, maar het
  flesserke heeft er nog N". Een waarschuwing, geen fout: de voorraad op de dag
  van het budget is niet die op de dag van het evenement.
- Ingelezen rekenbladen (`importSheet.ts`) krijgen dezelfde check.
- Raakt `apps/web` en de BO-regels in `CLAUDE.md`; lees `docs/bestuursorgaan.md`
  eerst.

### M24. De provinciale uitleendienst (Leuven, Bekkevoort, Asse)
**P3 · 🗄️ · 📝** (zie D6)

*"leuven / bekkevoort / asse depot scrapen en ook in de site steken. Met een knop
automatisch bestelling laten invullen in depot site"*

**Wat de site is** (bekeken op 19 december 2026, zonder aanmelden). De
uitleendienst van de provincie Vlaams-Brabant leent geluid, licht, video,
kabels, podia, organisatorisch materiaal (walkietalkies, AED, noodverlichting),
herbruikbaar cateringmateriaal en meer uit, vanuit drie uitleenbalies. De site
draait op **RentMagic**: een webshop in JavaScript die een JSON-API aanspreekt op
`https://provincievlaamsbrabant.rentmagic.net`. Zonder aanmelden geeft die:

- `GET /api/v2/shop/warehouse`: de drie balies (`WarehouseID` `Leuven`,
  `Bekkevoort`, `Asse`, met adres en telefoon).
- `GET /api/v2/shop/categories`: de categorieën (Geluid `1`, Licht `2`,
  Organisatorisch materiaal `20`, ...).
- `GET /api/v3/shop/items?category=<id>&size=<n>`: artikels, met onder meer
  `ID`, `Slug`, `Description`, `Brand`, `Images`, `ItemAttachments`
  (handleidingen), `WarehouseIDs`, `PeriodPrices`, `MaxReservationDays`,
  `MaxPerCustomer`, `EANCode` en `Stock`. Categorie 20 had er 63.
- `GET /api/v2/shop/items/<slug>` en `/api/v3/shop/items?ids=<id>`: één artikel.
- `Stock` stond op 0 zonder gekozen balie en periode. De voorraad per balie en per
  periode zit dus vermoedelijk achter de keuze "Afhaallocatie & periode"; welke
  parameters dat zijn, is nog niet nagegaan.

Aanmelden kan met e-mail en wachtwoord, met de vermelding "opgelet deze methode
zal verdwijnen", of via ACM/IDM van de Vlaamse overheid (itsme, eID, myGov). **Een
server kan zich daar dus op termijn niet meer zelf aanmelden**, en we krijgen het
wachtwoord ook niet (D6). Dat bepaalt de vorm van deel B.

**Deel A: de catalogus in de site** (kan nu, zonder account)

- 🗄️ `ProvincieItem` (RentMagic-`ID` uniek, slug, naam, merk, categorie,
  balies, prijs per periode, maximum per klant, foto-URL, laatst gezien) en
  `ProvincieItemMatch` (koppeling met een `UitleenItem`, zoals
  `CollectEnGoProductMatch`). Nieuwe tabellen, nul rijen.
- Een sync in `apps/logistiek/lib/provincie/` (pure parser + een dunne fetch),
  één keer per nacht via de bestaande maintenance-route, met een lock. Rustig:
  categorie per categorie, een pauze tussen de aanvragen, een eigen
  `User-Agent` zonder persoonsgegevens. Bewaar geen foto's in de bucket: link
  naar die van RentMagic.
- In het beheer een tab "Provincie" met de catalogus, filter op balie en
  categorie, en per artikel "Koppel aan ons item".
- Voor leden: bij een item dat wij niet of niet genoeg hebben, een regel "Ook te
  lenen bij de provincie (Leuven, Bekkevoort, Asse)" met een link naar het
  artikel. Geen voorraad tonen die we niet zeker kennen.
- Is de voorraad per balie en periode ook zonder aanmelden op te vragen, dan komt
  in deze fase een knop "Beschikbaar van ... tot ...?" die het live vraagt, niet
  bewaart.
- Eerst de vraag aan de provincie of automatisch lezen mag (zie Open vragen).

**Deel B: een bestelling invullen** (wacht op de netwerkopname uit Open vragen)

- Het mandje bestaat in de browser van iemand die aangemeld is, niet op onze
  server. De richting: in de site stelt Logistiek een lijst samen (vanuit een
  aanvraag of een evenement) en krijgt een code. Op de site van de provincie,
  aangemeld, zet een bladwijzer ("VTK-mandje", een bookmarklet) die lijst via de
  eigen API van de shop in het mandje, met de sessie van die persoon. Onze server
  ziet nooit een wachtwoord of token.
- Kan dat niet (het mandje leeft enkel in de pagina, of de API weigert), dan valt
  het terug op een lijst met per artikel een link en het aantal, af te vinken.
- De site bestelt nooit zelf: een mens kiest de periode en drukt op "Bestellen".
- Alles over de koppeling, en de vallen die we tegenkomen, in een eigen
  `docs/provincie-uitleendienst.md`; de kringkeuzes in `design-decisions.md` 📝.

---

# Fase 8: later

### M23. Beheer van Logistiek in de app
**P3 · 💤 later** (zie D4)

*"logie beheer in app steken"*

De app leest nu enkel de transportweek (`apps/web/app/api/app/v1/vervoer/route.ts`,
contract `apps/web/lib/app-api/contract.ts:3062`). Kandidaten voor later, in
deze volgorde: Mijn ritten en beschikbaarheid, klaarzetten en afvinken in de loods,
aanvragen goedkeuren. Elke nieuwe route is achterwaarts compatibel, en het
contract gaat mee naar `vtk-app` (`npm run contract:sync`, daarna een EAS Update).

---

## Bestanden waar taken elkaar raken

Twee taken uit dezelfde regel draaien niet tegelijk.

| Bestand | Taken |
| --- | --- |
| `packages/db/prisma/schema.prisma` | M2, M5, M10, M17, M18, M21, M24, M25 (via het schema-slot) |
| `apps/logistiek/lib/uitleen-server/flesserke.ts` | M3, M7, M11, M9 |
| `apps/logistiek/app/flesserke/request-form.tsx` | M3, M6, M7, M10 |
| `apps/logistiek/app/materiaal/reservation-form.tsx` | M6, M10 |
| `apps/logistiek/lib/reservation-form.ts` | B1, M3, M5, M10 |
| `apps/logistiek/app/actions/beheer/aanvragen.ts` | M5, M8 |
| `apps/logistiek/app/beheer/aanvragen/**` | M4, M5, M8, M15, M16, M18, M19 |
| `apps/logistiek/app/beheer/aanvragen/print-sheet.tsx` | M16, M15, M10 |
| `apps/logistiek/app/beheer/flesserke/**` | M2, M4, M7, M11 |
| `apps/logistiek/app/beheer/beheer-nav.tsx` | M4, M12 |
| `apps/logistiek/components/site-header.tsx`, `header-menu.tsx`, `lib/copy.ts` | M12, M13 |
| `apps/logistiek/app/beheer/instellingen/**` | M12, M15, M21 |
| `apps/logistiek/components/trip-helpers.tsx` | M25 |
| `apps/logistiek/app/ritten/beschikbaarheid/**`, `lib/availability-day.ts` | M14, daarna M17 |
| `apps/logistiek/lib/driver-fit.ts` | M17 |
| `apps/logistiek/lib/uitleen-mail.ts`, `packages/mail/src/logistiek.ts` | M21 |
| `apps/logistiek/package.json` + `package-lock.json` | M2, M15 (📦, niet tegelijk) |

## Wat er gebouwd is, en waar het afweek van het plan

### Review van 20 december 2026

Drie reviewers lazen alles sinds het werkplan (85 commits). Gevonden en
rechtgezet, elk met een test die zonder de fix faalt:

- Een Collect&Go-bestelling van een geannuleerde of afgewezen aanvraag gaat naar
  de nieuwe aanvraag met hetzelfde nummer (`cbda4287`).
- Een afwijzing terugdraaien controleert de voorraad van het flesserke (M3),
  want een open aanvraag houdt haar flessen vast (`2a01eaed`).
- Een bewerking door het lid houdt wat het team toekende en afwees; het
  formulier toont wat het lid vroeg (`3ebb61cb`).
- Een levering die het team inplant, geeft weer een merkteken "gewijzigd"; enkel
  "Alles klaargezet" niet (`e09f5bd5`).
- Bij het goedkeuren van flesserke gaat wie eerst aanvroeg voor; na een
  correctie naar beneden kon anders geen enkele open aanvraag nog door
  (`48420d35`).
- Het weekoverzicht zegt geen "0 nodig" meer zonder goedgekeurde aanvraag.
- Provincie: een rem op de live vraag (per lid, per server, één tegelijk), niet
  voor externen zolang dat dicht is, enkel voor gekoppelde artikels; een halve
  categorie markeert niets als verdwenen.
- De scanner weigert een vervaldatum die niet bestaat (31 februari).
- Een nota bij je beschikbaarheid overleeft het herschilderen (M14).
- M25: enkel de eigen post, de aanvrager of het team kiest een lid als
  bijrijder, en het nummer van een gekozen lid zien enkel het team en de
  chauffeur.
- M21: een melding in de bundel gaat niet opnieuw naar wie ze al kreeg.
- M17: de lopende week telt niet mee bij gewild naast gereden.


(Vul aan per taak bij het afronden.)

- **M2, camera op een iPhone (D9).** `scanner.tsx` kiest per start een lezer
  (`chooseScanEngine` in `lib/flesserke-scanner.ts`): `BarcodeDetector` wanneer
  die minstens één van onze formaten leest, anders `@zxing/browser`, pas dan
  met `import()` geladen. Een `BarcodeDetector` zonder EAN (kan op desktop)
  valt dus ook terug op zxing. De camera blijft van de scanner zelf: zxing leest
  met `reader.scan()` het `<video>` dat al speelt, zodat stoppen, opruimen en
  wat er na een scan gebeurt voor beide hetzelfde is. Een start die nog op de
  camera wacht wanneer iemand stopt of de pagina verlaat, ruimt zichzelf op.
  De knop "Camera gebruiken" staat nu in elke browser met `getUserMedia`
  (dus enkel over https). Getest in Chrome met een nepcamera en een EAN-13 als
  beeld, met en zonder `BarcodeDetector`; op een echte iPhone nog niet.
