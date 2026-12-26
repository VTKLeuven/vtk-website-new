# Toegang tot de studentendiscord

Elke uitnodiging blijft werken, maar wie binnenkomt ziet niets tot het VTK-account
gekoppeld is op `/discord`. Wie al lid was, houdt zijn toegang.

## Hoe het loopt

1. Het lid meldt zich opnieuw aan met KU Leuven (`prompt=login`). Een studentenlogin
   (r-nummer) van hoogstens een kwartier oud telt, samen met `User.kulStudent`: die
   vlag valt na het afstuderen niet vanzelf weg.
2. Het lid meldt zich aan bij Discord (scope `identify`). We bewaren naam en id, geen token.
3. De site zet een taak klaar; de VTK bot geeft `Geverifieerd` en de gekozen rollen.
4. Rollen wijzigen kan daarna op `/discord`. Jaar en richting staan vooraf aangevinkt.

Alumni en personeel laat je toe op `/admin/discord` (recht `discord.manage`; IT en
Groep 5 hebben het via `admin`).

## Bans

- Een ban hangt aan de persoon: `DiscordBan.personKey` is een HMAC van het r-nummer met
  `BETTER_AUTH_SECRET`. Roteer je dat secret, dan herkent de site een gewist account of
  een ander account met hetzelfde r-nummer niet meer; `userId` en `discordId` blijven werken.
- Een ban op Discord zelf komt met reden en moderator in de lijst. Pas als de site ze
  bewaarde, heft de bot ze op Discord op, zodat het IP van de campus niet geblokkeerd blijft.
- Was er geen VTK-account gekoppeld, dan schuift de ban door naar de persoon zodra die
  dat Discord-account wil koppelen. Met een nieuw Discord-account geraakt zo iemand wel binnen.
- Een ban opheffen geeft geen toegang terug: het lid koppelt opnieuw.

- Een ban koppelt het account los, zodat de POC-worker geen rol meer geeft. Een jaar na het
  einde wist `lib/privacy/retention.ts` de ban.

- De eerste koppeling neemt geen rollen af. Pas wie zijn rollen op `/discord` opslaat, krijgt
  precies die keuze.
- De koppellink onder een peiling (`/koppel-discord`) weigert een geband lid ook, en geeft nooit
  toegang: die link kan je doorsturen. Koppelt een geverifieerd lid daar een ander account, dan
  verliest het vorige zijn toegang en koppelt het lid opnieuw op `/discord`.
- `DISCORD_TEST_GUESTS="true"` laat elk VTK-account koppelen, ook een zelfgemaakt van
  `/registreren`. Dat werkt enkel op dev.vtk.be en localhost.

## Beheer vanuit Discord

`/vtk ban`, `unban`, `bans`, `status`, `toelaten`, `loskoppelen`, `rollen` en `overzicht`, voor wie
op Discord leden mag bannen. De antwoorden ziet enkel de moderator. `lib/discord/moderation.ts`
geeft nooit terug wie er achter een account zit; bij een ban van op de site valt ook de reden weg,
want daar kan een naam in staan. `toelaten` hangt aan het Discord-account (`DiscordApproval`). Elke
wijziging staat in het auditlog onder "VTK bot", met de moderator erbij.

## De bot

De bot heft een ban op Discord pas op als `@everyone` geen kanalen meer ziet; tot dan blijft ze
daar staan.

De site belt de bot nooit. De bot haalt elke vijf seconden taken op bij
`POST /api/discord/bot` met `DISCORD_BOT_SYNC_SECRET`. Zijn token heeft beheerdersrechten
en staat daarom niet op de webserver. Mislukte taken staan op `/admin/discord`.

De bot zoekt rollen op naam (`lib/discord/roleCatalog.ts`). Hernoem je een rol op Discord,
pas ze dan ook daar aan.

## Instellen

- Site: `DISCORD_LINK_CLIENT_SECRET` en `DISCORD_BOT_SYNC_SECRET`.
- Bot: `VTK_SITE_URL`, `DISCORD_BOT_SYNC_SECRET` (hetzelfde) en `VTK_SYNC_GUILD_ID`.
- Developer Portal, VTK bot, OAuth2, Redirects: `https://vtk.be/api/discord/callback`.

## De server omzetten

`switchover.py` staat bij de bot, niet in deze repo: `plan`, `prepare`, `members`, `alumni`, `close`, en
`rollback` met de backup die `close` maakt. Zonder `--apply` toont het enkel. Onboarding gaat
uit, want Discord eist daarvoor kanalen die `@everyone` ziet. Vakkanalen gaan open met de rol
van de richting of het jaar, of met `Alle vakken`. De POC-kanalen krijgen eigen rollen
(`POC CW`); kies die daarna per POC in `/admin/pocs`, dan volgen ze de richting op het account.

`alumni` laat wie op dat moment de rol Alumni heeft koppelen zonder studentenlogin.

De keuzepakketten van de 3de bachelor hadden nog geen rol. `prepare` maakt `Keuzepakket A` tot `H`;
wie nu in de 3de bachelor zit, krijgt ze allemaal, want Discord zegt niet welk pakket iemand koos.

Losse vakken: de bot meldt elk kanaal dat de rol `Alle vakken` opent, en op `/discord` kan een lid er
los bijkiezen. De bot zet daarvoor een uitzondering op naam van het lid. "Browse Channels" op Discord
kan enkel verbergen wat iemand al mag zien.

In besloten kanalen zoals `free-the-molen-hideout` beslist een moderator; wie zijn rollen opslaat,
verandert daar niets. Uitzonderingen op naam blijven op Discord staan als iemand vertrekt. Daarom sluit
de bot bij een vertrek, kick, ban, loskoppeling en terugkeer alles op naam, onthoudt hij wat een
moderator gaf (`/data/parked.json`), en zet hij dat terug zodra het lid weer gekoppeld is. Een verbod
blijft staan.

Wie via de site of `/vtk ban` geband wordt, krijgt net voor de kick een privébericht met de duur en
discord@vtk.be, zonder de reden. Bij een ban via Discord zelf kan dat niet, want dan is het lid al weg.

Discord laat 1000 rollen en leden samen toe in de rechten van een kanaal. Vanaf 800 waarschuwen
`/admin/discord`, `/vtk overzicht` en een ping aan de helpers in `helpers`, vanaf 950 kan niemand het vak nog los kiezen. Geef zo'n vak
een eigen rol.

Bij de eerste koppeling neemt de bot niets af. Hij meldt welke rollen het lid al had, en de site neemt
die over in de keuze op `/discord`. Een nieuwe rollentaak vervangt elke oudere open taak voor dat
account, zodat een nieuwe poging nooit een oude stand terugzet.

Jaarchats volgen het jaar en staan niet in de lijst met losse vakken. Wat in de onboarding onder "Wat
wil je nog zien?" stond (erasmus, tech, gaming), kies je op `/discord`, en elk heeft een eigen rol.
Bestaande leden krijgen ze allemaal bij het omschakelen; nieuwe leden kiezen zelf. Vakken
uit het archief of zonder optie in de onboarding ziet enkel wie ze los kiest.
