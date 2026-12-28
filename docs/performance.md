# Performance van vtk.be

Wat de site traag of zwaar maakte, wat eraan gedaan is, en wat je niet opnieuw
moet invoeren. De meetpunten komen uit de Web Vitals in Umami (enkel bezoekers
die statistieken toestonden), uit Playwright met een gesimuleerde telefoon
(trage 4G, 4x tragere CPU) en uit de productieserver zelf.

---

## In één oogopslag

| Wat | Voor | Na |
|---|---|---|
| JavaScript op de homepage (gzip) | 402 KB | 222 KB |
| JavaScript op /kalender | 395 KB | 219 KB |
| JavaScript op een contentpagina | 407 KB | 231 KB |
| Fonts die elke pagina vooraf laadt | 5 (130 KB) | 2 |
| Prefetches per paginaweergave | 13 tot 42 | 0 tot er iemand een link aanwijst |
| CLS op /kalender (p75 laptop, echte bezoekers) | 0,54 | de pagina rendert de eerste maand al op de server |

---

## Wat er gedaan is, en waarom

### De eerste weergave komt van de server (`/kalender`, `/shift`)

Beide pagina's renderden eerst leeg ("Geen evenementen deze maand") en vulden
zich na een fetch in de browser. De footer sprong daarbij honderden pixels naar
beneden: een CLS van 0,8 op /kalender. De server geeft nu de evenementen van de
openingsweergave mee (`loadOpeningCalendarEvents`) en de shiftlijsten
(`lib/shift/lists.ts`); de API-routes gebruiken dezelfde functies.

### Prefetch pas bij hover of aanraking (`components/ui/Link.tsx`)

Elke pagina hier is dynamisch (de root layout leest cookies). Een prefetch van
een dynamische route zonder `loading.js` levert in Next 16 weinig op, want de
data wordt niet gecachet en de klik rendert de pagina toch opnieuw. De server
betaalde wel: 150 à 200 ms render per prefetch, en de header, footer en kaarten
samen gaven 13 tot 42 prefetches per paginaweergave. Alle links in `apps/web`
gebruiken daarom `@/components/ui/Link`, die pas prefetcht wanneer iemand de
link aanwijst, aanraakt of er met het toetsenbord op komt.

### Sentry pas na toestemming (`lib/sentryClient.ts`)

De SDK met Replay is 153 KB gzip (497 KB JavaScript om te parsen). Statisch
geïmporteerd kwam ze op elke pagina, ook bij wie nooit toestemming gaf en bij
wie Sentry dus nooit start. Nu laadt `instrumentation-client.ts` haar met een
dynamische import, en start de cookiebanner haar op het moment van toestemming.

### De cookiebanner rendert op de server en herlaadt niet meer

De banner verscheen pas na de hydration en werd bij een eerste bezoek het late
LCP-element. Nu leest de root layout de cookie en rendert de banner meteen.
"Enkel noodzakelijk" en "toestaan" herladen de pagina niet meer; enkel het
intrekken van toestemming doet dat nog, want Sentry en Umami zijn niet netjes
te stoppen.

### Woordenboeken en markdown enkel waar nodig

Beide woordenboeken (~40 KB gzip) en de markdown-renderer (~43 KB) stonden op
elke pagina. Oorzaken en oplossingen:

- `@vtk/i18n` was een barrel: `pick` en `LOCALES` zaten in hetzelfde bestand
  als de woordenboeken. De woordenboeken staan nu in een eigen module
  (`dictionaries.ts`), het package is `"sideEffects": false`, en
  `optimizePackageImports` in `next.config.ts` laat de bundler enkel laden wat
  gebruikt wordt.
- Clientcomponenten in de gedeelde bundel die `getDictionary` riepen
  (`PageGallery`, `FeedbackDialog`, `HomeShiftBand`) krijgen hun labels nu
  van de server of laden pas wanneer ze openen.
- `Markdown` wordt in clientcomponenten via `next/dynamic` geladen.

### Timeouts op externe fetches

Zonder grens wacht `fetch` tot vijf minuten op een antwoord. Een hangende
cudi.vtk.be hield zo de homepage vast, een hangende Immich /media. Elke externe
aanroep heeft nu een timeout; bij Immich enkel tot de headers binnen zijn,
zodat een groot origineel mag doorstromen.

### PageSpeed op de homepage (november 2026)

PageSpeed Insights gaf desktop 100 en mobiel 87, met een LCP van 3,9 s op een
gesimuleerde telefoon. Echte bezoekers (CrUX) haalden de Core Web Vitals wel.
Het LCP-element is niet een foto maar het technische patroon over de hero
(`technisch-pattern.svg`, de `::after` van `.vtk-blueprint-hero`): het grootste
vlak boven de vouw. Lighthouse rekent bij een gesimuleerde LCP alles mee wat
vóór die paint gevraagd werd, dus elke grote download vroeg op de pagina telt,
ook als die onderaan staat.

- **Het patroon staat als preload in de `<head>`** (`BlueprintHero.tsx`), met
  `fetchPriority="high"`. Als CSS-achtergrond vond de browser het pas nadat de
  stylesheets binnen waren.
- **De foto's in de nieuwsband gaan langs next/image** (`NewsPhoto` in
  `NewsBand.tsx`). Het waren originelen tot 2560 px breed voor tegels van 300
  px: samen 1,2 MB, waarvan de uitgelichte foto (300 KB) meteen geladen werd.
  `sizes` houdt rekening met `object-fit: cover` in een vak dat hoger is dan
  16:9; op de live site gemeten verschilt het beeld met de nieuwe breedtes niet
  zichtbaar van het origineel. Albumcovers van Immich blijven een `<img>`.
- **Partnerlogo's laden lazy** (`PartnerLogo.tsx`): ze staan onderaan en werden
  anders samen met de hero opgevraagd.
- **De munt van de shiftband maskeert `vtk-logo-mask.png`** (256 px, 4 KB) in
  plaats van het volle `vtk-logo.png` (31 KB), voor een munt van hoogstens 34 px.
- **Geen meting meer meteen in een effect vóór een `ResizeObserver`**
  (`NewsCarousel`, `HomeShiftBand`): de observer meet de eerste keer toch zelf,
  na de layout. Meten in het effect dwong tijdens de hydration een synchrone
  layout af ("Forced reflow").

Bewust niet gedaan, omdat het iets zichtbaars verandert of meer kost dan het
oplevert:

- **"Legacy JavaScript" (13 KB)** is de `polyfill-module` die Next zelf in elke
  app zet (`Array.prototype.at`, `Object.hasOwn`, ...). Daar is geen instelling
  voor; een `browserslist` verandert er niets aan.
- **"Render-blocking requests"**: de vijftien stylesheets inlinen kan met
  `experimental.inlineCss`, maar dan downloadt elke volle paginalading de CSS
  opnieuw, en de meeste bezoekers komen terug. De CSS staat ook dubbel in de
  HTML (`<style>` en RSC-data).
- **"Non-composited animations"** zijn de `stroke-dashoffset`-lijnen van de
  bouwtekening. Die tekenen zich net zo; een andere techniek is een ander design.
- **Afmetingen op partnerlogo's**: die kennen we niet, zie `PartnerLogo.tsx`.

### Samen blokken: optellen in de databank (28 december 2026)

Sinds de app populair werd, steeg de CPU van de server van 5% naar pieken boven 15%. Het
overzicht van Samen blokken (`studyOverview`) was de duurste aanvraag, en elke telefoon met de
app open doet ze elke minuut, want ook elk levensteken antwoordt ermee. Ze haalde telkens elke
sessie van elk groepslid sinds het begin van de blok op, dus ze werd elke dag van de blok
trager. En omdat al het JavaScript van de site op één thread draait, stond al de rest daarachter
te wachten, ook de ranglijsten van Spelen.

Gemeten op een wegwerpdatabank met 1200 leden, 279.000 sessies en een praesidium van 110, vier
aanvragen tegelijk, op een laptop. De server zelf is hier niet gemeten.

| Aanvraag | CPU in Node voor | na | Antwoord (p50) voor | na |
|---|---|---|---|---|
| Overzicht, gewoon lid | 408 ms | 35 ms | 747 ms | 54 ms |
| Overzicht, praesidium | 1079 ms | 56 ms | 1955 ms | 107 ms |
| Levensteken | 428 ms | 27 ms | 777 ms | 50 ms |
| Ranglijst van een groep, maand | 466 ms | 6 ms | 686 ms | 22 ms |

- **De databank telt op** (`lib/app-api/studyTallies.ts`): een afgesloten sessie die binnen de
  grenzen valt, telt voor precies haar `seconds`. Als rij komt enkel nog wat loopt, wat over
  een grens heen liep, en wat gisteren en vandaag gebeurde.
- **De Brusselse klok onthoudt haar offset per uur** (`lib/brussels.ts`). `Intl` per rij was een
  groot deel van de rekentijd.
- **Een route die enkel wil weten wie je bent, haalt je rechten niet op** (`requireMember` in
  `lib/session.ts`): Samen blokken, Spelen en het gebruiksrapport.
- **De app vraagt minder**: schermen met hetzelfde overzicht delen één aanvraag, en Blokken
  ververst niet meer terwijl niemand ernaar kijkt (`src/api/useResource.ts` en
  `src/blokken/keepAlive.ts` in vtk-app).

---

## Wat nog op de server moet gebeuren

Deze stappen zitten niet in de repo: ze vragen root of een beslissing.

### Compressie naar Caddy

Next comprimeert nu zelf met gzip, op hetzelfde event loop dat de pagina's
rendert (de log toont `MaxListenersExceededWarning ... [Gzip]`). Caddy doet het
in Go op andere cores, en met zstd. In `/etc/caddy/Caddyfile`:

```caddy
www.vtk.be {
	redir https://vtk.be{uri} permanent
}

vtk.be {
	encode zstd gzip
	reverse_proxy localhost:3011
}
```

Zet daarna `NEXT_COMPRESSION=off` in de root-`.env` en herstart `web`; anders
comprimeert Next eerst en krijgt Caddy al gecomprimeerde bytes.

### Een toegangslog voor vtk.be, tijdelijk

De server rendert veel meer dan er bezoekers zijn: de query van de
evenementpagina liep 18 keer per seconde terwijl Umami een paar pageviews per
minuut telde. De prefetches verklaren een deel; voor de rest is een log nodig
(crawlers?). Zet een paar dagen dit in hetzelfde blok en kijk welke user-agents
en paden de hoofdmoot zijn:

```caddy
	log {
		output file /var/log/caddy/vtk-access.log {
			roll_size 50MiB
			roll_keep 3
		}
		format filter {
			wrap json
			fields {
				request>headers>Cookie delete
				request>headers>Authorization delete
				request>remote_ip delete
				request>client_ip delete
			}
		}
	}
```

### Logrotatie voor Postgres, Immich en Vaultwarden

`infra/docker-compose.yml` begrenst de logs van de apps en workers. Voor de
andere containers hoort het in `/etc/docker/daemon.json`, omdat een andere
logconfig in compose ze bij de volgende deploy opnieuw zou maken:

```json
{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" } }
```

---

## Vallen waar we in gelopen zijn

- **Een statische import van `@sentry/nextjs` in een clientbestand zet de hele
  SDK terug op elke pagina.** Ook in `global-error.tsx` en `error.tsx`: dat
  zijn root-bestanden. Gebruik `startSentry()` of een dynamische import.
- **`getDictionary` in een clientcomponent trekt beide woordenboeken mee**, en
  de bundler groepeert clientcomponenten van de layout in gedeelde chunks: één
  zo'n component in de header en ze staan op elke pagina. Geef labels mee van
  de server, zoals de albumpagina en `PageGallery` doen.
- **Een zwaar clientcomponent statisch importeren waar het zelden rendert**
  (markdown in een formulierveld, een dialoog achter een klik) zet het in een
  chunk naast `Link`, en dus op elke pagina. Gebruik `next/dynamic`.
- **Een eerste weergave die leeg rendert en zich in de browser vult, springt.**
  Geef de eerste data mee van de server.
- **`next/link` rechtstreeks importeren** zet de viewport-prefetch terug. Gebruik
  `@/components/ui/Link`.
- **`preload()` uit `react-dom` in een server component komt niet in de
  `<head>`.** De hint belandt enkel in de RSC-data, en de browser leest die pas
  bij de hydration. Zet een `<link rel="preload">` in de JSX; React 19 hijst die
  naar de `<head>`. Controleer het in de HTML van een productiebuild.
- **Een upload als kale `<img>` laadt het origineel.** Een foto van 2500 px voor
  een tegel van 300 px: gebruik next/image met `sizes` voor alles onder
  `/api/media/`.
- **Haal voor een som geen rijen op.** `findMany` over de sessies van een hele groep werkt in
  september en is in januari de duurste aanvraag van de site. Laat de databank optellen
  (`settledSeconds`), en haal enkel de rijen op die rekenwerk vragen.
- **Tel eerst de rijen die nog lopen, en dan pas de som.** Sluit een sessie tussen die twee
  vragen in, dan valt haar tijd anders even weg. Zie de kop van `studyTallies.ts`.
- **Meten doe je op een productiebuild**, niet op `next dev`: dev splitst de
  bundels anders. `npx next build && npx next start -p 3005`, en tel de scripts
  in de HTML.
