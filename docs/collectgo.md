# Collect&Go-kastickets

Op de factuur die Collect&Go (Colruyt) naar de financieel beheerder mailt, staat
sinds eind 2026 geen ordernummer meer. Beheer kon een factuur daardoor niet meer
aan een post koppelen, behalve als het praesidiumlid dat bestelde het nummer
apart doorstuurde. Het kasticket in het Xtra-profiel van de kring heeft het nummer
wel (rechtsboven: Ordernummer, Kasticket, Datum). `/admin/collectgo` doet twee
dingen:

1. **Een post meldt haar bestelling**: het ordernummer, de post die betaalt, en een
   evenement of een korte omschrijving. Dat mag elk lid van een post, werkgroep of
   jaarwerking voor zijn eigen groepen, zonder apart recht (tabblad Bestellingen).
2. **De site haalt elk kasticket uit Xtra** (PDF), leest er ordernummer,
   kasticketnummer, datum en uur uit, en zet het naast de gemelde bestelling.
   Beheer (`collectgo.manage`) ziet welke kastickets gekoppeld zijn en welke niet,
   en koppelt de rest met de hand (tabbladen Kastickets en Verbinding).

Kasticket en bestelling horen samen op de **waarde** van het ordernummer, niet via
een vreemde sleutel: een post meldt dagen voor het kasticket bestaat, of pas weken
erna. De kringkeuzes staan in `docs/design-decisions.md`, "Collect&Go-kastickets".

## Bestanden

| Waar | Wat |
| --- | --- |
| `lib/collectgo/b2c.ts` | De pagina's van de Xtra-login lezen (puur) |
| `lib/collectgo/jar.ts` | Cookie-jar voor de aanvragen naar Xtra (puur) |
| `lib/collectgo/receipts.ts` | Kasticketlijst, PDF-velden, ordernummer, verificatiemail (puur) |
| `lib/collectgo/xtra.ts` | Het gesprek met Xtra: lijst, PDF, aanmelden |
| `lib/collectgo/transport.ts` | Elke aanvraag naar Xtra, langs de relay |
| `lib/collectgo/browserSession.ts` | De cookies uit geplakte cURL-opdrachten (puur) |
| `lib/collectgo/pdf.ts` | Tekst met positie uit een PDF (pdf.js) |
| `lib/collectgo/mailCode.ts` | De verificatiecode uit de mailbox (Gmail-API, of IMAP) |
| `lib/collectgo/connection.ts` | Account en sessie in `Setting`, versleuteld; de lock |
| `lib/collectgo/sync.ts` | Een ronde: aanmelden waar nodig, nieuwe kastickets importeren |
| `lib/collectgo/access.ts`, `overview.ts` | Wie wat mag; lijsten voor de schermen |
| `app/actions/collectgo.ts` | Server actions |
| `app/api/admin/collectgo/kastickets/[id]` | De PDF, achter een login |

De tests staan in `test/collectgo.test.ts`, met echte voorbeelden in
`test/fixtures/collectgo/` (de lijst, de tekst van een PDF, de mail met de code).

## Hoe Xtra werkt

Xtra is Azure AD B2C (`login.myxtra.be`, tenant `dcsxtraprod`) voor
`profiel.mijnxtra.be`, waar onder **Kastickets** elk kasticket als PDF staat. Wat
de site doet, is precies wat de JavaScript van die pagina's doet, zonder browser:

- Elke B2C-pagina draagt `var SETTINGS = {...}` met `csrf`, `transId`,
  `hosts.tenant` (tenant en beleid samen, bv. `/dcsxtraprod.onmicrosoft.com/B2C_1A_signin`)
  en `api`, de stap. Insturen is een POST naar `<tenant>/<pad>?tx=..&p=..` met
  `X-CSRF-TOKEN`, het antwoord is `{"status":"200"}`, en daarna volgt een GET naar
  `<tenant>/api/<api>/confirmed?csrf_token=..`, die doorstuurt naar de volgende
  stap of terug naar het profiel.
- **Aanmelden** (`CombinedSigninAndSignup`): `signInName` en `password`.
- **Sms** (`Phonefactor`): Xtra vraagt die op eigen inschatting, wanneer een
  aanmelding er verdacht uitziet (een nieuw toestel, een IP van een datacenter).
  De pagina zelf verstuurt nog niets: de sms vertrekt pas op een aparte aanvraag
  (`Phonefactor/verify` met `VERIFICATION_REQUEST`). **Die aanvraag doet de site
  nooit**; ze stopt op die pagina (zie hieronder).
- **Bevestiging voor de kastickets** (beleid `B2C_1A_stepup_hinted`): wie
  aangemeld is, moet voor de kastickets zijn identiteit nog eens bevestigen, en
  dat verloopt na ongeveer een uur. Keuze "via e-mail" (`mfaMethod=email`), dan
  `EmailVerificationForStepUpControl/SendCode` en `/VerifyCode`, en de code in
  `SelfAsserted`. Hier is **geen wachtwoord** voor nodig: de sessie bij Xtra
  volstaat.
- **Lezen**: met de cookie `__session` van het profiel geeft `/receipts` alle
  kastickets van de laatste zes maanden op één pagina, en
  `/receipts/file/<id>?filename=..` de PDF.

### Wat er dus automatisch gaat, en wat niet

| Stap | Achtergrondtaak | Beheerder op Verbinding |
| --- | --- | --- |
| Kastickets lezen met een geldige sessie | ja | ja |
| Bevestiging per mail (elke ronde na een uur) | ja, code uit de mailbox | ja, of code intikken |
| Wachtwoord intikken | **nooit** | ja, maar daarop volgt een sms, dus stopt het |
| Sessie overnemen uit een browser | nee | ja, de gewone weg |
| Sms laten vertrekken | **nooit** | **nooit** |

De achtergrondtaak tikt bewust nooit het wachtwoord in. Vraagt Xtra het
wachtwoord, dan zet de ronde de status op "Aanmelden nodig" en wacht ze op een
beheerder. Wil Xtra een sms sturen, dan stopt de aanmelding daar, ook met een
beheerder erbij, en zegt het scherm dat er geen sms vertrok.

Dat hangt niet af van één `if`, maar van drie lagen:

1. **Een allowlist van wat de site POST** (`isAllowedXtraPost` in `xtra.ts`):
   enkel `SelfAsserted` en de `SendCode`/`VerifyCode` van
   `EmailVerificationForStepUpControl`. Al de rest, en elk pad of veld met
   "phone" of "sms" erin, weigert `send` voor het de server verlaat. Een sms
   vertrekt bij B2C enkel op zo'n POST; een pagina openen (GET) verstuurt niets.
2. **Na "via e-mail" moet de mailstap volgen.** Krijgt de site na die keuze
   opnieuw een keuzescherm of iets anders, dan bood Xtra geen e-mail aan of koos
   het zelf voor sms, en stopt de aanmelding.
3. **Een pagina over een telefoon zonder e-mailcontrole telt als de sms-stap**
   (`classifyB2cPage`), en daar stopt de aanmelding altijd.

`test/collectgo.test.ts` faalt zodra de aanvraag die een sms verstuurt in de code
belandt, of de allowlist iets doorlaat dat een sms kan versturen.

### Langs de relay

Elke aanvraag naar Xtra (`login.myxtra.be`, `profiel.mijnxtra.be`) loopt langs een
relay, nooit rechtstreeks vanaf de server: `lib/collectgo/transport.ts`, met
`node:http` en `node:tls` door een tunnel. Standaard is dat dezelfde relay als
die van de prijsscan van Collect&Go, `PRICE_BROWSER_PROXY` in
`infra/price-browser/.env` (de relay van de deurscanner); de website leest dat
bestand al in. `COLLECTGO_PROXY` zet een eigen relay. Een HTTP-proxy (CONNECT) en
SOCKS5 werken allebei, met `gebruiker:wachtwoord@` in de URL als dat moet; het
scherm Verbinding toont de relay zonder dat wachtwoord.

- **Zonder relay praat de site niet met Xtra.** De knop op Verbinding staat dan
  uit, en de achtergrondtaak zet enkel een melding. `COLLECTGO_PROXY=direct` zet
  dat bewust uit, voor lokaal testen vanop een gewone verbinding.
- Waarom: Xtra vraagt een sms wanneer een aanmelding er verdacht uitziet, en een
  IP van een datacenter (Hetzner) is verdacht. Langs de relay ziet Xtra een
  gewone verbinding.
- Een redirect buiten die twee hosts volgt de site niet.
- De Gmail-API (de mailcode) en de bucket gaan niet langs de relay: die praten
  niet met Xtra.

## In gebruik nemen

1. Geef Beheer het recht **Collect&Go-kastickets beheren** (`collectgo.manage`) in
   /admin/roles. De rol admin krijgt het vanzelf.
2. Zet op **/admin/collectgo/verbinding** het mailadres van het Xtra-account.
   Het wachtwoord is optioneel (zie "Sessie uit een browser"); staat het er, dan
   versleuteld in `collectgo.config`, nooit in de code of de omgeving.
3. Zorg dat de site de mail "XTRA: Je verificatiecode" kan lezen (zie hieronder).
4. Controleer op Verbinding bij **Langs** dat de relay erstaat (zie "Langs de
   relay").
5. **Neem de sessie over uit je browser** (zie hieronder). De site haalt meteen
   de kastickets, maximaal 50 per ronde (de eerste keer een honderdtal, dus nog
   eens op Nu synchroniseren klikken).

### Sessie uit een browser

Vanaf de server vraagt Xtra na het wachtwoord een sms, ook langs de relay
(november 2026, de eerste aanmelding op dev). In een gewone browser niet: daar
draagt de aanmelding een reCAPTCHA-token en een gekend toestel mee, en dat kan
een server niet nabootsen. Het wachtwoord tikt dus een mens in, in zijn eigen
browser, en de server neemt die sessie over:

| Browser | Aanvragen bewaren | Exporteren | Op Verbinding |
| --- | --- | --- | --- |
| Chrome, Edge | Network, **Keep log** (vroeger Preserve log) | filter `xtra`, rechtsklik op eender welke rij, Copy, **Copy all listed as cURL (bash)** | plakken |
| Safari | Network, knop "Other filter options" naast All, **Preserve Requests** | **Export** rechtsboven (HAR); staat die grijs, dan **Copy as cURL** op een aanvraag naar `login.myxtra.be` van na de aanmelding en een naar `profiel.mijnxtra.be` | bestand kiezen, of plakken |
| Firefox | Netwerk, tandwiel, **Persist Logs** | rechtsklik, **Save All As HAR** | bestand kiezen |

Overal eerst de ontwikkelaarstools openen, dan pas aanmelden op
`profiel.mijnxtra.be` en Kastickets openen. De stappen staan per browser op het
scherm (`browserSteps` in `verbinding/page.tsx`).

`browserSessionFromText` leest beide vormen. Uit een cURL-opdracht het adres en
de cookies (`-b` of `-H 'cookie: ...'`, ook `$'...'` en dubbele
aanhalingstekens); uit een HAR per aanvraag de meegestuurde cookies en daarna de
`Set-Cookie` van het antwoord, in de volgorde van de aanvragen. Het houdt enkel
die van `login.myxtra.be` en `profiel.mijnxtra.be` over, met de laatste waarde
van elke cookie. Die worden de jar van de server; meteen volgt
een ronde die nooit het wachtwoord intikt. Vraagt Xtra toch het wachtwoord, dan
was de sessie niet geldig en zegt het scherm dat.

- **Preserve log is nodig**: de blijvende sessie (`x-ms-cpim-sso:...`) staat op
  `login.myxtra.be`, en zonder de aanvragen van de aanmelding zelf zit enkel
  `__session` van het profiel erbij. Die verloopt na een dag, en dan vraagt Xtra
  opnieuw het wachtwoord. De melding na het overnemen zegt het als die cookie
  ontbreekt.
- **Daarna gaat de server alleen verder**: de bevestiging voor de kastickets
  (elke ronde na een uur) vraagt geen wachtwoord en geen sms, enkel de mailcode.
  Hoe lang de blijvende sessie bij Xtra meegaat, is niet gekend; staat Verbinding
  op "Aanmelden nodig", dan neem je ze opnieuw over.
- Een bladwijzer of een pagina op vtk.be kan deze cookies niet lezen: ze zijn
  HttpOnly. DevTools wel, en daarom loopt het daarlangs.
- **Een aanvraag van vóór de ontwikkelaarstools openstonden, heeft geen
  cookies.** Safari toont dan geen "Copy as cURL" en zet Export grijs (de
  voorwaarde is `hasMetadata` in de Web Inspector). "Save File" bewaart enkel de
  HTML van de pagina, zonder cookies.
- **Geen HAR uit Chrome**: die laat de cookies standaard weg ("sanitized").
  Chrome geeft cURL, Safari en Firefox een HAR.
- Wat geplakt wordt, komt niet in de auditlog en niet in een foutmelding; enkel
  de cookies van Xtra worden bewaard, versleuteld in `collectgo.state`.

### De verificatiecode uit de mailbox

De mail gaat naar het mailadres van het Xtra-account (`transport@vtk.be`) en komt
via de groep Logistiek ook bij het beheerdersaccount van de Google-koppeling. De
site leest ze op een van twee manieren:

- **Gmail-API** (voorkeur): het service-account van `lib/google` met de scope
  `https://www.googleapis.com/auth/gmail.readonly` in de domeinbrede delegatie
  (zie `docs/google-workspace.md`). De mailbox is het veld "Mailbox met de
  verificatiecode" op Verbinding, en leeg de `subject` van de Google-koppeling.
- **IMAP**, met dezelfde `COLLECTENGO_IMAP_*` als de uitleendienst, voor een
  server zonder Google.

Zonder een van beide werkt alles nog, maar typt een beheerder bij elke ronde de
code zelf in, en doet de achtergrondtaak niets.

De uitleendienst leest in dezelfde mailbox de bevestigingen van Collect&Go
(`apps/logistiek/lib/collectengo/gmail.ts`), met dezelfde koppeling en scope.
Dat is een ander soort mail (de bestelling, niet de code) en een eigen
instelling (`collectengo.gmail`); zie `docs/uitleendienst.md`.

## Vallen waar we in gelopen zijn

- **Elke ronde na een uur is een mail aan Logistiek.** De bevestiging voor de
  kastickets verloopt na ongeveer een uur, en elke nieuwe bevestiging is een mail
  "XTRA: Je verificatiecode". Daarom doet de achtergrondtaak maar om de zes uur
  een ronde (`SYNC_INTERVAL_MS`). Zet dat niet terug op een halfuur: dat waren
  twintig mails per dag in een groep waar mensen meelezen.
- **Een herhaalde aanmelding vanaf een nieuw toestel vraagt een sms**, ook met een
  browser. Wie het protocol uitprobeert, doet dat dus best met een bewaarde sessie
  en niet met een verse aanmelding per poging. In een browser vertrekt die sms
  met één klik; de site klikt nooit.
- **Xtra geeft af en toe een 500 voor een PDF** die je vlak na een andere vraagt.
  Daarom een seconde pauze tussen twee PDF's, één nieuwe poging na vier seconden,
  en na drie fouten op rij stopt de ronde. Wat niet lukte, neemt de volgende ronde
  mee.
- **De datum in de bestandsnaam klopt niet altijd** (`Receipt_07102026_...` is een
  kasticket van 10 juli). De datum komt uit de lijst, het uur uit de PDF.
- **Label en waarde staan los in de PDF**, en niet altijd in die volgorde in de
  tekststroom: de waarde bij "Kasticket:" komt na de datum. Daarom zoekt
  `parseReceiptPdf` de waarde op dezelfde hoogte rechts van het label, en **per
  bladzijde**: "Te betalen:" stond op bladzijde 2 op dezelfde hoogte als een
  productregel "5.00" op bladzijde 1, en zo las de site een totaal van € 5.
- **De mail komt via een groep binnen**: `From` is `logistiek@vtk.be`. De echte
  afzender staat in `Reply-To` en `X-Original-From`; `parseXtraCodeMail` toetst
  op `mailxtra.colruytgroup.com` in een van die kopregels.
- **Eén gesprek met Xtra tegelijk.** Twee rondes met dezelfde cookies maken elkaars
  B2C-transactie ongeldig, en een gevraagde code klopt dan niet meer. De lock is
  een lease in `Setting` (`collectgo.lock`), geen advisory lock: Prisma neemt per
  query een andere verbinding uit de pool.
- **Een kasticket-PDF staat onder `bonnetjes/collectgo/`**: privé, nooit
  opgeruimd door de nachtelijke opruiming, en enkel te openen via de route met
  login (`/api/media` zou het aan iedereen geven die de key kent).
- **Geheimen**: `collectgo.config` en `collectgo.state` (de cookies, waarmee je de
  kastickets van de kring leest) staan versleuteld met `encryptSecret` en horen
  niet in de allowlist van de MCP-server of in de fixtures.
