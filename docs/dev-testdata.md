# Testdata op de dev-server

De dev-site (`dev.vtk.be`, host `elise`) draait dezelfde stack als productie maar
met een eigen, lege database. Leeg is hier het probleem: zonder pagina's,
ticketevents of foto's kan je precies de schermen niet uitproberen waarvoor je
naar dev gaat. Dit document beschrijft wat er staat, waar het vandaan komt en
hoe je het opnieuw opbouwt.

Alles hieronder draait **in de webcontainer**. Die draagt de env (databasehost,
tokens, S3) en de app-code; op de host zelf staat geen Node en geen
`node_modules`.

## 1. De redactionele kant: de gewone seed

`packages/db/prisma/seed.ts` vult navigatie, CMS-pagina's, partners, POC's,
kalenderevents, shiften, het Theokot-aanbod, de voertuigen van de uitleendienst
en de prototype-logins. Hij zit in de web-image, samen met de fixtures.

```bash
cd ~/vtk-website-new
docker compose -f infra/docker-compose.yml exec web sh -lc \
  "cd /app && npx tsx packages/db/prisma/seed.ts"
```

De seed is **create-only**: hij overschrijft nooit wat er in de admin gewijzigd
is, en twee keer draaien doet geen kwaad. De prototype-accounts zijn
`<post>@vtk.prototype` met wachtwoord `prototype` (te overschrijven met
`SEED_PROTOTYPE_PASSWORD`). Een superadmin maakt de seed enkel aan wanneer
`SEED_ADMIN_EMAIL` en `SEED_ADMIN_PASSWORD` allebei in de env staan.

## 2. Ticketevents, bestellingen en formulieren

De seed kent geen ticketevents. `scripts/dev-testdata.ts` vult die, samen met
betaalde bestellingen (inclusief echte tickets en één gescand ticket) en een
paar formulieren. Het script staat niet in de image, dus kopieer het er eerst in:

```bash
cd ~/vtk-website-new
docker compose -f infra/docker-compose.yml exec web mkdir -p /app/scripts
docker cp scripts/dev-testdata.ts \
  "$(docker compose -f infra/docker-compose.yml ps -q web)":/app/scripts/dev-testdata.ts
docker compose -f infra/docker-compose.yml exec web sh -lc \
  "cd /app && npx tsx --conditions=react-server scripts/dev-testdata.ts"
```

`--conditions=react-server` is niet optioneel: het script importeert de
ticketcode van de app, en die begint met `import "server-only"`. Zonder die
conditie lost dat package op naar de variant die meteen gooit.

Opruimen: hetzelfde commando met `--reset`. Dat verwijdert enkel wat het script
aanmaakte (alles met het voorvoegsel `dev-`).

Wat je krijgt, en waarom net die gevallen:

| Event | Waarvoor |
| --- | --- |
| `dev-galabal` | Lopende **voorverkoop**: het praesidium kan al bestellen, een gewone bezoeker ziet "de verkoop start op ...". |
| `dev-doopcantus` | Gratis ticket (dus login verplicht), bijna vol, met vragen aan de deelnemers en `cardCheckIn`. Draagt de bestellingen en de gescande tickets. |
| `dev-bedrijvenavond` | Blijft **concept**: hiermee test je de Voorbeeld-knop naast Publiceren. |
| `dev-winterbar` | Verkoop moet nog starten, zonder voorverkoop. |
| `dev-kerstmarkt` | Verkoop gesloten, event nog niet geweest: deelnemerslijst en scanner horen te werken terwijl de shop dicht is. |

De bestellingen gaan door `fulfillPaidOrder` heen, dus de voorraad, de tickets,
de QR-credentials en het ticketontwerp kloppen echt. De bevestigingsmails worden
meteen uit de outbox gehaald: die kopers bestaan niet, en een wachtrij vol
onbestelbare adressen verbergt de mails die je wél test.

## 2b. Het broodjessysteem van Theokot

De seed zet het standaardaanbod klaar, maar geen verkoopdagen en geen
bestellingen, en net daarmee test je de balie, de turflijst en de bans.
`scripts/seed-theokot-broodjes-demo.ts` vult dat aan:

```bash
npm run db:demo:broodjes          # of: make broodjes
npm run db:demo:broodjes -- --reset   # enkel opruimen
```

Het script draait **enkel tegen een lokale database**; het maakt bestellingen,
no-shows en een ban aan op naam van verzonnen studenten, en die horen niet in de
historiek van de echte site.

Wat je krijgt, en waarom net die gevallen:

| Dag | Waarvoor |
| --- | --- |
| gisteren | Volledig afgehandeld (`processedAt` gezet): no-show-historiek en een turflijst van een voorbije dag. |
| vandaag | De afhaal loopt: hier test je de balie, het laattijdig uitdelen en "afhaalronde afsluiten". Draagt ook een grocomeet, dus de turflijst toont de GM-kolom en het drankje. |
| morgen | Bestellen staat open en er is niets opgehaald: de enige dag die je nog kan verwijderen. |
| overmorgen | Vier broodjes kaas besteld terwijl er twee in het aanbod staan: de rode regel in de aanbod-editor, de bevestiging bij het opslaan en het schrappen van een bestelling. |
| over vijf dagen | Bestellen opent pas later: de student ziet "Reserveren opent op ...". |

De vijf demostudenten hebben een r-nummer (`r9000001` tot en met `r9000005`),
want dat is waarmee de afhaalbalie zoekt. Joris (`r9000003`) heeft twee
openstaande bonnetjes uit een afgelopen shift, zodat het bonnetjesvenster
verschijnt, en zijn bestelling van vandaag staat als niet-opgehaald geboekt,
zodat je het laattijdig uitdelen kan proberen. Lies (`r9000004`) is geband.

Twee keer draaien levert geen tweede set op: het script onthoudt in de setting
`theokot.demo.broodjes` wat het aanmaakte en gooit precies dat weg voor het
opnieuw begint. Verkoopdagen die je zelf aanmaakte, blijven staan.

## 2c. Privélinks naar een album

`scripts/seed-media-share-demo.ts` zet alles klaar om de privélinks uit
[immich-gallery.md](immich-gallery.md) ("Een album delen met een link") te
proberen: een verborgen album "Praesidiumweekend 2026" met de tabs Zaterdag en
Zondag (en twee verborgen foto's), vier links en een demostudent.

```bash
GALLERY_IMMICH_API_URL=http://localhost:2283/api GALLERY_IMMICH_API_KEY=<sleutel> \
  npm run db:demo:delen
npm run db:demo:delen -- --reset   # enkel opruimen
```

Het draait **enkel tegen een lokale databank** en heeft een werkende Immich nodig
(zie hieronder); de foto's komen uit `infra/immich/seed/photos`. De URL's van de
links verschijnen in de terminal. Twee keer draaien levert geen tweede set op:
de setting `media.demo.delen` onthoudt wat het script maakte.

| Link | Waarvoor |
| --- | --- |
| Praesidium 2026-2027 | Enkel het praesidium, tot 15 juli. Zonder sessie zie je het inlogscherm, als `student.delen@vtk.prototype` "niet met jou gedeeld", als `it@vtk.prototype` de foto's. |
| Fotograaf (nakijken) | Iedereen met de link, een week, downloaden uit: geen knoppen om te downloaden, en de route weigert het origineel. |
| Werkgroep Revue | Enkel werkgroep Revue. De demostudent zit erin, `it@vtk.prototype` niet. |
| Kookploeg | Verlopen: het scherm "werkt niet meer", en gedimd in het beheer. |

De demostudent is `student.delen@vtk.prototype` met wachtwoord `prototype`: geen
post, wel lid van Revue in het lopende werkingsjaar.

## 2d. De uitleendienst: aanvragen en ritten in elke toestand

`apps/logistiek/scripts/scenario-testdata.ts` zet testevenementen met
materiaal-, flesserke- en ritaanvragen in elke toestand die een post of
Logistiek tegenkomt, zodat je elk scherm kan aanklikken zonder eerst zelf te
bestellen. De datums lopen vanaf vandaag.

| Wat | Voorbeelden |
| --- | --- |
| Inventaris | 10 items en 6 flesserkeproducten met ladingen; Chips en Cola vervallen binnen de maand, Ketchup is al vervallen. |
| Evenementen | Galabal, Cantus, Career Fair, Sportdag, Quiz, BBQ Mechanix, Revue repetitie, een extern trouwfeest en de Theokot-afterparty (al voorbij). |
| Materiaal | open (ook last-minute voor morgen), goedgekeurd met een lijn "op", deels klaargezet, afgehaald, teruggebracht, afgewezen (dubbel, foute datum, overlap), geannuleerd, aangepast door het team, verzet, twee aanvragen die om dezelfde statafels vechten, en materiaal met flesserke samen. |
| Flesserke | open, goedgekeurd, teruggebracht met verbruik (de voorraad is afgeboekt). |
| Ritten | open, goedgekeurd met chauffeur, heen en terug, twee ritten met de kar die bewust overlappen, afgewezen, geannuleerd, de bakfiets, bijrijders, afgerond met kilometers, een rit van het team gekoppeld aan een aanvraag. |
| Chauffeurs | drie testchauffeurs met beschikbaarheid voor de komende zeven dagen. |

Alles draagt het voorvoegsel `TEST`. De aanvragers zijn de profielen van
`/test-login` (Carol, Dave, Frank, Eve) en een paar `@vtk.prototype`-posten;
beslissingen staan op naam van Alice. Er vertrekt geen mail: het script schrijft
de rijen zoals de actions, met historiek, en zet `teamNotifiedAt`.

Een nieuwe run vervangt de vorige; `--reset` ruimt enkel op. Dat gebeurt op de
id's in de instelling `logistiek.scenarioTestdata`, en enkel voor rijen die ook
`TEST` dragen. Profielen van de test-login die het aanmaakte, blijven staan.

Lokaal:

```bash
cd apps/logistiek
npx dotenv -e ../../.env -- tsx scripts/scenario-testdata.ts
npx dotenv -e ../../.env -- tsx scripts/scenario-testdata.ts --reset
```

Op dev, in de logistiek-container:

```bash
cd ~/vtk-website-new
docker compose -f infra/docker-compose.yml cp \
  apps/logistiek/scripts/scenario-testdata.ts logistiek:/app/apps/logistiek/scripts/scenario-testdata.ts
docker compose -f infra/docker-compose.yml exec logistiek sh -lc \
  "cd /app/apps/logistiek && npx tsx scripts/scenario-testdata.ts"
```

Draai het niet tegelijk met de E2E-tests: hun opruiming neemt alles van de
testprofielen dat na hun start ontstond.

## 3. Immich: albums en foto's

Dev heeft een eigen Immich (`infra-immich-server-1`, poort 2283 op localhost).
Die begint leeg: geen gebruiker, geen API-sleutel, geen albums.

1. **Admin aanmaken** (eenmalig), via `POST /api/auth/admin-sign-up`.
2. **API-sleutel** maken en in `.env` zetten als `GALLERY_IMMICH_API_KEY`.
3. **Web en fakbar opnieuw aanmaken**, anders draaien ze met de oude env:
   `docker compose -f infra/docker-compose.yml up -d --force-recreate web fakbar`.
4. **Foto's uploaden** (`POST /api/assets`) en er albums van maken
   (`POST /api/albums`). Testfoto's haal je met `curl` van
   `https://picsum.photos/seed/<naam>/1600/1067`.
5. De **albumbeschrijving** bepaalt wat de site doet: `[gallery]` zet het album
   publiek, `[tab: ...]` en `[parent: <slug>]` maken er tabbladen van. Zie
   [immich-gallery.md](immich-gallery.md).

De gedeelde links maakt de site zelf aan; die hoef je in Immich niet te zetten.

**`photos.dev.vtk.be` moet wel bestaan.** De foto's op `/media` lopen niet langs
de site maar langs de Immich Public Proxy, en `GALLERY_PUBLIC_PROXY_URL` wijst
naar dat adres. De DNS staat goed (CNAME naar elise), maar zolang de Caddyfile
op elise er geen blok voor heeft, is er geen certificaat en laadt geen enkele
foto:

```caddy
photos.dev.vtk.be {
    reverse_proxy localhost:3014
}
```

Daarna `sudo systemctl reload caddy`; Caddy haalt het certificaat zelf op.

## Nooit op productie

De seed maakt de prototype-accounts aan (`<post>@vtk.prototype`, wachtwoord
`prototype` uit de repo), zet ze in de posten van het werkingsjaar, en voegt
verzonnen shiften, kalenderevents en een demoformulier toe. Op vtk.be stonden
die mensen zo op /praesidium en kon iedereen als "praeses" aanmelden. Dat
gebeurde meer dan eens, omdat het commando hierboven op liv precies hetzelfde
doet als op elise.

Daarom weigert `seed.ts` op productie (`packages/db/src/productionGuard.ts`),
zonder vlag om het toch te doen. Productie herkent hij aan:

- de env: `BETTER_AUTH_URL` of `VTK_MAIN_URL` wijst naar vtk.be;
- de database: de rij `instance.environment` in `Setting` zegt `production`.
  `prisma/sync.ts` schrijft die bij elke start op productie, zodat de seed ook
  weigert wanneer iemand hem van een laptop tegen de productiedatabase draait.

Een kopie van de productiedatabase op dev of lokaal neemt die markering mee, en
dan weigert de seed daar ook; dat is de bedoeling, want daar staan dan echte
leden in. Wil je er toch testdata op, verwijder die ene rij dan bewust.

Wat iemand op productie van de seed leek nodig te hebben (nieuwe permissies, de
rechten van de rol admin, de gebouwen), doet `sync.ts` al bij elke start.

### Opruimen wat er toch staat

`packages/db/prisma/remove-seed-data.ts` haalt de testdata van de seed en van
de demoscripts weer weg, enkel op hun markeringen (`@vtk.prototype`,
`seed-shift-*`, de events uit `seed-calendar-events.ts` die niemand aanmaakte,
het demoformulier). Zonder `--apply` toont het enkel wat weg zou gaan:

```bash
docker compose -f infra/docker-compose.yml exec web sh -lc \
  "cd /app && npx tsx packages/db/prisma/remove-seed-data.ts"
docker compose -f infra/docker-compose.yml exec web sh -lc \
  "cd /app && npx tsx packages/db/prisma/remove-seed-data.ts --apply"
```

Pagina's, POC's, partners, posten, rollen en het Theokot-aanbod uit de seed
laat het staan: die kunnen op productie echt zijn. Het script noemt ze, kijk ze
zelf na in de admin.

## Waarom dit niet automatisch bij een deploy gebeurt

De web-container draait bij het starten haar migraties, maar de seed enkel
wanneer `RUN_SEED=true`. Dat is bewust: een deploy mag geen seed-inhoud opnieuw
opleggen over wat iemand intussen in de admin aanpaste. Testdata is een
beslissing van een mens, geen gevolg van een push.
