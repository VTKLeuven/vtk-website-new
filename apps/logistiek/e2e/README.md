# E2E-scenario's van de uitleendienst

Playwright-specs die de schermen gebruiken zoals een postlid en een lid van
Logistiek dat doen. Ze draaien tegen een lopende dev-server en een lokale
databank, niet in CI.

```sh
make up                                   # Postgres op 5433
npm run dev -w @vtk/logistiek             # poort 3100, met LOGISTIEK_TEST_LOGIN=open in .env
npm run test:e2e -w @vtk/logistiek        # alle specs
npm run test:e2e -w @vtk/logistiek -- e2e/03-ambiguiteit.spec.ts
```

- **Browser**: standaard de geïnstalleerde Chrome (`channel: 'chrome'`). Met
  `E2E_BROWSER_CHANNEL=` (leeg) gebruikt Playwright zijn eigen Chromium, als die
  geïnstalleerd is (`npx playwright install chromium`).
- **Andere server**: `LOGISTIEK_E2E_BASE_URL=http://localhost:3101`.
- **Schermafbeeldingen** gaan naar `E2E_SHOTS` (een map buiten de repo).
- **Data laten staan** om na te kijken: `E2E_KEEP=1`.

## Wat er staat

| Spec | Wie | Wat |
| --- | --- | --- |
| `01-lid-aanvragen` | Carol (post Sport), Eve (student) | materiaal voor een nieuw evenement, flesserke en een rit eronder, Mijn aanvragen, een dubbele aanvraag annuleren; een student ziet "nog niet open" |
| `02-team-behandelt` | Alice (Logistiek) | goedkeuren met een lijn "op", afwijzen als dubbel, een botsing oplossen door te verzetten, een aantal aanpassen, klaarzetten/afgehaald/teruggebracht met flesserke, een rit met chauffeur, een overlap met "Toch goedkeuren" |
| `03-ambiguiteit` | beide | per formulier, op 1280x800 en 390x844: namen van velden, dubbele namen, verplichte velden, fout bij leeg verzenden, axe (WCAG 2.2 AA) |
| `06-collectgo-achteraf` | Carol (post Sport) | het Collect&Go-nummer achteraf doorgeven op Mijn evenementen bij een afgehaalde aanvraag, herladen, de aanvraag zelf met het veld en de bevestiging bij wissen, een evenement met twee aanvragen (M29) |
| `07-flesserke-beslissen` | Alice, Carol | een flesserke-aanvraag per lijn beslissen (goedkeuren, aantal verlagen, weigeren met een nota), herladen halverwege, Bevestigen; Carol ziet tot dan niets veranderen |
| `08-logikot` | Alice (Logistiek) | Logikot: een aanvraag onder de juiste dag en het juiste evenement in de week, op een telefoon Mee aantikken, herladen en zien dat het bleef, en Klaar en Mee aangevinkt op het printblad per aanvraag en per evenement, ook voor het depot en het flesserke (M28) |
| `09-overschot-scannen` | Alice (Logistiek) | het overschot van een Collect&Go-bestelling scannen (M31): de bestelling lezen zonder importknop, "Overschot scannen", een onbekende code aan een product van de bestelling koppelen, dezelfde code nog eens scannen terwijl de focus in het datumveld staat (+1, het veld blijft leeg), de vervaldatum als zes cijfers en Enter, een nieuw product uit de naam in de mail, een gekende code met "Zelfde als vorige", en de lijst zonder status; de scanner is Playwright die de cijfers zonder pauze en een Enter tikt |

`03-ambiguiteit` zet wat nu echt onduidelijk is als `test.fail()` in de tabel
`KNOWN`, met de reden. Los je het op, dan wordt die test rood: haal de regel uit
`KNOWN`.

## Testdata

`support/data.ts` maakt een eigen inventaris aan (alles begint met `E2E `) en
ruimt bij het einde **enkel rijen op waarvan de naam met `E2E ` begint**:
aanvragen, ritten en evenementen van de testprofielen. Andere testdata (de seed
met `TEST ...`, of wat je met de hand als testprofiel aanmaakte) blijft staan.
Een item waar nog een vreemde aanvraag aan hangt, blijft ook staan.
