# App releases

**Admin › Website › App › App releases** (`/admin/app/releases`, recht
`app.release`) start een build van een van onze apps en dient ze in bij Apple en
Google, zonder EAS. Expo bouwt maar 15 keer per platform per maand; de runners van
GitHub Actions zijn voor een publieke repo gratis en onbeperkt, ook die met macOS.

## Hoe het werkt

De builds zelf zijn workflows in de repo van elke app; de site start ze met een
`workflow_dispatch` en leest hun stand terug. Er draait niets op onze eigen
servers.

| App | Repo | Workflows |
|---|---|---|
| VTK | `VTKLeuven/vtk-app` | `ios-release.yml`, `android-release.yml` |
| SchussElo | `d1ff1cult0/schuss-elo` | `ios-release.yml`, `android-release.yml` |

Een app erbij is een regel in `RELEASE_APPS` (`apps/web/lib/app-releases.ts`) en
dezelfde twee workflows in haar repo, met dezelfde inputs (`workflowInputs`).

- **iOS** bouwt op `macos-26`: `expo prebuild`, een App Store-profiel per doel
  via de API van App Store Connect, handmatig ondertekenen, `xcodebuild archive`
  en `altool` naar TestFlight. Het buildnummer is het hoogste dat App Store
  Connect kent plus één. Eenmalige setup: `scripts/ios-release/README.md` in
  vtk-app.
- **Android** bouwt op `ubuntu-latest` een ondertekende `.aab` en zet ze op een
  track in de Play Console (`internal` of `production`, als concept of meteen
  uitgerold). De `versionCode` rekent elke workflow zelf uit het runnummer (in
  vtk-app plus `ANDROID_BASE_VERSION_CODE`).
- Beide zetten het kanaal `production` van expo-updates in de build. Dat deed EAS
  vroeger zelf; zonder dat komt geen enkele EAS Update bij de build aan.

Na een iOS-build moet je in App Store Connect de build nog aan de versie koppelen
en indienen voor review; dat doet de workflow bewust niet.

## De token

De site start de workflows met een GitHub-token: een **classic** token met de
scope `repo`, van iemand met schrijfrechten op alle repo's hierboven. Een
fine-grained token kan maar bij één eigenaar, en de repo's hebben er twee. Een
superadmin zet ze onderaan het tabblad (versleuteld in `Setting`
`appReleases.config`, zoals de andere geheimen van Admin › IT); anders geldt
`APP_RELEASES_GITHUB_TOKEN` uit de omgeving.

Wie op de knop drukte, zegt GitHub niet: daar startte de eigenaar van de token
alles. De site houdt het zelf bij per run (`appReleases.log`, de laatste 60) en in
het adminlogboek (`appRelease`).

## Vallen

- **"train is closed" (ITMS-90186)**: een versie die Apple al goedkeurde, neemt
  geen build meer aan. Kies een hogere versie in het formulier.
- **De eerste `.aab` van een nieuwe app** moet met de hand naar de Play Console;
  Google laat de API pas daarna toe. Ze staat als artifact bij de run.
- **Afgekeurde of concept-app in Play Console**: Google weigert soms automatisch
  indienen via de API (`changesNotSentForReview`). Vink dan "Niet automatisch
  indienen voor review" aan in het formulier en dien daarna zelf in via de Play
  Console.
- **Een run verschijnt niet meteen**: GitHub zet ze pas na enkele seconden in de
  lijst. De pagina ververst zichzelf zolang er een build loopt of net gestart is.
