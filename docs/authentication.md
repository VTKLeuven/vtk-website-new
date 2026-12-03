# Authenticatie (better-auth, KU Leuven OIDC, sessies)

Referentie voor alles rond inloggen en sessies op de VTK-site: de twee
login-paden (wachtwoord en KU Leuven SSO), hoe better-auth geconfigureerd is,
hoe een sessie tot permissies leidt, en hoe de submodule-apps (logistiek)
diezelfde sessie hergebruiken.

Verwante docs, die hier niet herhaald worden:

- `docs/permissions.md`: het rollen + posten + permissies-model en hoe rechten
  per werkingsjaar resolven. Dit document stopt bij "de sessie kent zijn
  permissies"; hoe die lijst tot stand komt staat daar.
- `docs/onboarding-study-gate.md`: de onboarding- en studiebevestiging-gates in
  `apps/web/proxy.ts` (netwerkgrens), en waarom ze niet in een layout leven.
- `docs/design-decisions.md`: de product-/kringkeuzes rond ledenregistratie
  (wie mag registreren, verplichte onboarding, jaarlijkse studiebevestiging).

## Overzicht

Er zijn twee manieren om binnen te geraken, allebei via [better-auth](https://better-auth.com):

1. **Wachtwoord** (`credential`-account, argon2-hash). Voor accounts die een admin
   aanmaakte, én sinds augustus 2026 voor wie zichzelf registreert op
   `/registreren` (zie "Zelfregistratie" hieronder). Better-auths eigen
   `signUpEmail` blijft uit; wij maken die rijen zelf aan.
2. **KU Leuven SSO** (OpenID Connect, Authorization Code Flow + PKCE). Het lid
   logt in bij KU Leuven; een onbekend KU Leuven-account mag zichzelf
   aanmaken en belandt dan in de onboarding.

Beide leiden tot dezelfde better-auth-sessie (dezelfde cookie, dezelfde
`Session`/`Account`-tabellen). Daarbovenop bouwt de app een rijkere
`SessionPayload` met de permissies van het huidige werkingsjaar.

De centrale app (`@vtk/web`, `vtk.be`) is de enige die better-auth echt draait.
De submodule-apps (`@vtk/logistiek`, `logistiek.vtk.be`) hebben geen eigen
auth: ze verifiëren de gedeelde cookie remote tegen de hoofdsite.

## Waar staat wat (`packages/auth`)

Het `@vtk/auth`-package bundelt alle auth-logica. Het heeft bewust gescheiden
entrypoints zodat client-, server- en remote-code niet door elkaar lopen:

| Import | Bestand | Voor |
| --- | --- | --- |
| `@vtk/auth` | `src/index.ts` | Types + browser-veilige helpers (`hasPermission`, `SessionPayload`, `AuthError`, ...). Mag overal. |
| `@vtk/auth/server` | `src/server.ts` | Server-only. De centrale app: `getSession`, `signInEmail`, `signOut`, `ApiHandler`, `createUser`, ... |
| `@vtk/auth/remote` | `src/remote.ts` | Server-only. Submodule-apps: `fetchSession` (valideert de cookie tegen de hoofdsite). |
| `@vtk/auth/client` | `src/client.ts` | `'use client'`. De better-auth react-client + `signInKul`. |

Interne bestanden:

- `src/auth.ts`: de `betterAuth({...})`-configuratie (het hart).
- `src/logins/kul.ts`: de KU Leuven OIDC-provider (genericOAuth-config).
- `src/logins/password.ts`: argon2 hash/verify.
- `src/server/session.ts`: `getSession` (sessie -> permissies, per werkingsjaar).
- `src/server/users.ts`: admin-gebruikersbeheer (`createUser`, ...).
- `src/apiHandlers/`: de `/api/auth/[...all]`-router (better vs remote).
- `src/permissions.ts`, `src/workingYear.ts`, `src/names.ts`: zie `permissions.md`.

`@vtk/auth` re-exporteert bewust **geen** Prisma-client-types (zie `AGENTS.md`).

## better-auth-configuratie (`src/auth.ts`)

```ts
betterAuth({
  appName: "VTK",
  baseURL: process.env.BETTER_AUTH_URL,     // bv. https://dev.vtk.be
  basePath: "/api/auth/better",             // alle better-auth-endpoints hangen hieronder
  secret: process.env.BETTER_AUTH_SECRET,   // cookie/token-signing; openssl rand -base64 32
  trustedOrigins: isProduction ? ["https://*.vtk.be"] : ["http://localhost:3000", "http://localhost:3001"],
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  plugins: [ ...(kulConfig ? [genericOAuth({ config: [kulConfig] })] : []), nextCookies() ],
  emailAndPassword: { enabled: true, disableSignUp: true, password: { hash, verify } },
  account: { accountLinking: { enabled: true, trustedProviders: ["kuleuven"] } },
  databaseHooks: { session: { create: { before: activeGate } } },
  session: { expiresIn: 30d, updateAge: 1d },
  advanced: { cookiePrefix: "vtk", useSecureCookies: cookieMode.secure, crossSubDomainCookies: {...} },
  user: { additionalFields: { rNumber, rNumberFromKul, avatarKey, locale, active, isSuperAdmin } },
})
```

Belangrijke keuzes:

- **`basePath: "/api/auth/better"`.** Alle better-auth-routes leven onder
  `/api/auth/better/*`. De callback-URL voor OIDC wordt hieruit afgeleid (zie
  KU Leuven-sectie). `nextCookies()` moet **als laatste** plugin staan.
- **`disableSignUp: true`.** Het better-auth-endpoint
  `/api/auth/better/sign-up/email` blijft dicht. Wachtwoord-accounts komen er via
  `createUser` (admin) of `registerSelfServiceAccount` (`/registreren`); allebei
  maken ze de `User`- en `Account`-rijen zelf aan, achter onze eigen controles.
  KU Leuven-accounts mogen zichzelf provisionen via SSO (zie hieronder).
- **Cross-subdomain cookies.** In productie is de cookie `vtk.*` en geldt ze
  voor `BETTER_AUTH_COOKIE_DOMAIN` (`.vtk.be`), met `useSecureCookies`. Zo kan
  `logistiek.vtk.be` diezelfde cookie meesturen en remote laten valideren.
  Lokaal staat dit uit (http, localhost). Wat het beslist, is `authCookieMode`
  (`packages/auth/src/index.ts`): `secure` in een productiebuild, behalve
  wanneer `BETTER_AUTH_URL` een `http://`-adres is. Dat is een productiebuild
  die lokaal in een container draait (bv. over Tailscale op
  `http://apollo:3000`): een browser bewaart een `__Secure-`-cookie daar niet,
  en dan kon je wel aanmelden maar bleef elke beveiligde pagina naar de login
  sturen. Zet `BETTER_AUTH_URL` dan op het adres waarmee je de site opent.
- **Actieve-lid-gate op sessieniveau.** `databaseHooks.session.create.before`
  gooit `FORBIDDEN / INACTIVE_USER` als `user.active` false is. Zo kan een
  gedeactiveerd lid **langs geen enkel pad** (wachtwoord noch SSO) een sessie
  krijgen. De wachtwoord-`loginAction` checkt `active` ook vooraf voor een nette
  foutmelding, maar deze hook is het slot.
- **`additionalFields`.** Extra User-kolommen die better-auth in de sessie moet
  kennen of zelf mag schrijven. `rNumber` staat op `input: true` (default) zodat
  de KU Leuven-profielmapping hem bij eerste login kan wegschrijven; `active`,
  `isSuperAdmin`, `avatarKey` staan op `input: false` zodat ze niet via een
  client-request te zetten zijn. **Let op:** better-auth negeert
  `input: false`-velden bij het overnemen van een OAuth-profiel, dus een veld
  dat uit SSO gevuld moet worden mag niet `input: false` zijn.

## Wachtwoord-login (`credential`)

- Hash: argon2id via `@node-rs/argon2` (`src/logins/password.ts`), met de
  better-auth-defaults. `hashPassword`/`verifyPassword` worden aan
  `emailAndPassword.password` doorgegeven.
- Een wachtwoord-account is een `Account`-rij met `providerId: "credential"` en
  id `credential:<userId>`. `createUser`/`setUserPassword` beheren die
  (zie Gebruikersbeheer).
- **Login-flow** (`apps/web/app/actions/auth.ts`, `loginAction`):
  1. valideert e-mail/wachtwoord (zod);
  2. `checkLoginBlocked(email, password)` -> `INVALID` (onbekend of gedeactiveerd),
     `UNVERIFIED` (zelfgemaakt account met onbevestigd adres, en het wachtwoord
     klopte) of `NONE`;
  3. `signInEmail(headers, {...})` -> better-auth zet de cookie;
  4. redirect naar `next` (enkel interne paden).
  Foute credentials en inactieve accounts geven allebei `INVALID` (geen
  user-enumeratie).
- **Snelheidslimiet** (`apps/web/lib/authThrottle.ts`). De `rateLimit` van
  better-auth geldt enkel voor HTTP-verzoeken naar `/api/auth/better`; een
  server action die `auth.api.*` aanroept, komt daar nooit langs. Daarom telt
  `loginAction` zelf de mislukte pogingen: 10 per account per kwartier (ook
  vanaf veel adressen) en 100 per IP. Vol is `TOO_MANY`, voor een adres met en
  zonder account gelijk; een geslaagde login wist de teller van het account.
  Registreren (10 per IP per uur) en de herstel- en bevestigingsmails (3 per
  mailadres en 20 per IP per uur) hebben hun eigen drempel; een vol mailadres
  antwoordt toch "verstuurd", zodat het niets verklapt. De tellers staan in het
  geheugen van het proces en beginnen na een herstart opnieuw.
- **De HTTP-route `/sign-in/email` staat uit** (`disabledPaths`). Ze sloeg de
  limiet en `checkLoginBlocked` over, dus een zelfgemaakt account kwam er
  zonder bevestigd adres mee binnen. `auth.api.signInEmail` werkt wel nog:
  `disabledPaths` geldt enkel voor de router.
- **Een nieuw wachtwoord zet anderen buiten.** Een herstel via de mail
  (`resetPasswordWithToken`) wist elke sessie en elk SSO-token van het lid;
  een wijziging vanaf /account (`setOwnPassword`) wist alle sessies behalve de
  huidige. Een toestel met een ondertekende cookie merkt dat binnen vijf
  minuten (`cookieCache`).

## Zelfregistratie met e-mail en wachtwoord (`/registreren`)

De site draait op KU Leuven SSO, maar een alumnus van 2004 heeft geen werkende
KU Leuven-login meer. `packages/auth/src/server/selfSignup.ts` is de tweede deur.

- **`registerSelfServiceAccount`** maakt dezelfde twee rijen als `createUser`
  (`User` + `Account { providerId: "credential" }`), met `selfRegisteredAt`
  gestempeld, `emailVerified: false`, `onboardedAt: null` (de onboarding-gate
  vraagt daarna het profiel) en `alumni: true` als startwaarde.
- **Bestaat het adres al, dan gebeurt er niets** en komt er ook geen mail. De
  functie geeft `token: null` terug en het scherm toont exact hetzelfde als bij
  een geslaagde registratie: anders is dit formulier een manier om te achterhalen
  wie hier een account heeft.
- **`AccountEmailToken`** draagt de bevestigings- en herstellinks. Enkel de
  sha256-hash gaat de database in (zelfde redenering als `CalendarFeedToken`), een
  nieuwe token trekt de vorige van dezelfde soort in, en de vervaltijden zijn
  zeven dagen (bevestiging) en één uur (herstel).
  Bewust een **eigen tabel** naast better-auths `Verification`: die tabel is van
  de plugin, die er zelf in schrijft en opruimt.
- **`checkLoginBlocked`** (aangeroepen door `loginAction`) is de poort. Ze geeft
  `UNVERIFIED` enkel wanneer het wachtwoord klópte; verkeerde credentials en een
  gedeactiveerd account geven allebei `INVALID`. `emailVerified` telt **alleen**
  wanneer `selfRegisteredAt` gezet is: een account van een admin of via SSO is per
  definitie vertrouwd, en daarop gaan gaten zou elke bestaande admin buitensluiten.
- **Wachtwoord vergeten** (`/wachtwoord-vergeten`) werkt enkel voor accounts die
  een wachtwoord hébben. Een geslaagde reset zet `emailVerified` mee op true: wie
  zijn wachtwoord kan herstellen, bewijst daarmee dat het adres van hem is.

### Migratiepad: van KU Leuven naar een wachtwoord

Een KU Leuven-account verdwijnt een tijd na het afstuderen. Zonder wachtwoord is
er dan geen enkele manier meer om binnen te geraken, en een herstelmail zou naar
een dode mailbox gaan. Drie stukken vangen dat op:

- **`setOwnPassword(userId, password)`** zet (of vervangt) de `credential`-rij
  voor een ingelogd lid. Het paneel staat op `/account` en dringt aan zodra
  iemand zichzelf als alumnus of als niet-meer-studerend aanduidde en nog geen
  wachtwoord heeft. `passwordStatus(userId)` levert wat dat paneel toont.
- **`createPasswordReset` stuurt naar `personalEmail`** wanneer dat ingevuld is,
  en zoekt ook op dat adres. Naar de universiteitsmail sturen is een link die
  niemand meer leest.
- **`resolveLoginEmail(email)`** vertaalt een ingetikt persoonlijk adres naar het
  login-adres (`User.email`), en `loginAction` gebruikt dat vóór
  `checkLoginBlocked` en `signInEmail`. Zonder die vertaling is het geheel een
  val: je herstelt je wachtwoord via je persoonlijke adres en geraakt er daarna
  niet mee binnen. Enkel wanneer dat adres **één** account aanwijst; botst het
  met een login-adres of met een tweede profiel, dan blijft het ingetikte adres
  staan en faalt de login gewoon. Raden doen we hier niet.

`User.email` blijft dus de identiteit en verandert nergens. Dat is met opzet: hem
laten wijzigen raakt de account-linking met KU Leuven en de unieke index, voor een
probleem dat met een tweede login-adres al opgelost is.
- De mails staan in `apps/web/lib/accountMail.ts`: platte tekst met één link, want
  ze moeten door een spamfilter en op een oude telefoon leesbaar zijn.

### Het inlogscherm

Eén grote knop voor KU Leuven, en daaronder in het klein "Geen KU Leuven student
(meer): klik hier" dat het e-mailformulier openklapt (`PasswordSignIn`), met
daarin de links naar registratie en wachtwoordherstel. Staat SSO uit (geen
env-vars), dan staat dat formulier open: er valt dan niets te verbergen.

Mislukt een KU Leuven-login, dan toont het scherm de foutcode uit `?error=`
(van better-auth, of van KU Leuven zelf, zoals `access_denied`), zodat een lid
dat it@vtk.be mailt zegt wat er misging. `account_not_linked` en
`access_denied` krijgen een eigen uitleg.

## KU Leuven SSO (OpenID Connect)

### Wat het is

KU Leuven draait een **Shibboleth OIDC OP** op `https://idp.kuleuven.be` (issuer),
discovery op `https://idp.kuleuven.be/.well-known/openid-configuration`. ICTS
onboardt ons als **confidential client** onder de **Authorization Code Flow**:
de client secret blijft server-side en mag nooit in de browser. We gebruiken
**PKCE** (S256) en `client_secret_post`. We registreren de provider als
better-auth **`genericOAuth`**-provider en laten better-auth de code-uitwisseling
en de userinfo-call afhandelen.

### Provider-config (`src/logins/kul.ts`)

De config komt volledig uit env-vars, zodat de ICTS-credentials zonder
code-wijziging ingevuld kunnen worden. `kulOAuthConfig()` geeft `null` terug als
de env-vars ontbreken; dan wordt de provider niet geregistreerd en werkt de site
met enkel wachtwoord-login (`isKulEnabled()`).

```ts
{
  providerId: "kuleuven",
  clientId: KUL_OIDC_CLIENT_ID,           // = de Entity ID die ICTS registreerde (bv. dev.vtk.be)
  clientSecret: KUL_OIDC_CLIENT_SECRET,   // backend-only, uit de aparte ICTS-mail
  issuer: "https://idp.kuleuven.be",
  authorizationUrl: "https://idp.kuleuven.be/idp/profile/oidc/authorize",
  tokenUrl: "https://idp.kuleuven.be/idp/profile/oidc/token",
  userInfoUrl: "https://idp.kuleuven.be/idp/profile/oidc/userinfo",
  scopes: ["openid", "profile", "email", "allattributes"],
  getUserInfo: getKulUserInfo,             // haalt userinfo altijd op en voegt ID-tokenclaims samen
  pkce: true,
  authentication: "post",                 // client_secret_post (matcht ICTS-registratie)
  mapProfileToUser: (profile) => ({ email, name, emailVerified: true, rNumber? }),
}
```

- **De callback-URL is gepind, niet afgeleid.** Ze blijft
  `<BETTER_AUTH_URL>/api/auth/better/oauth2/callback/kuleuven`, want zo staat ze
  bij ICTS geregistreerd en moet ze exact matchen. Enkel de host komt nog uit
  `BETTER_AUTH_URL`; het pad staat als `KUL_CALLBACK_PATH` in
  `packages/auth/src/index.ts`. `KUL_OIDC_REDIRECT_URI` overschrijft het geheel,
  en blijft normaal leeg.

  Dat pad was ooit wel een afleiding: het was waar de `genericOAuth`-plugin haar
  callback aanbood. **Better Auth 1.7 verhuisde elke provider naar de gedeelde
  core-route `/callback/<providerId>`** en bedient het oude pad niet meer. Die
  nieuwe URI staat niet bij ICTS, dus zonder pin weigert Shibboleth de
  autorisatie met `InvalidRedirectionURI`, nog voor het loginformulier.
  `apiHandlers/apiHandler.ts` geeft een callback op het oude pad daarom door aan
  de core-route. Wil je ooit naar het nieuwe pad, dan is dat één registratie per
  omgeving bij ICTS (dev en prod zijn aparte configs) en pas daarna deze pin
  weg.
- **Endpoints zijn expliciet geconfigureerd.** Ze komen overeen met KU Leuvens
  officiële discoverydocument, maar Better Auth krijgt bewust geen
  `discoveryUrl`: anders haalt de plugin dat document op vóór elke redirect en
  nogmaals vóór elke callback. Een tijdelijke timeout van de metadata-URL zou
  dan zelfs het openen van de KU Leuven-login blokkeren. De
  `KUL_OIDC_DISCOVERY_URL`-env blijft voorlopig de feature-toggle, zodat bestaande
  omgevingsconfiguratie compatibel blijft.
- **`mapProfileToUser`** vertaalt de KU Leuven-claims naar de velden waarmee
  better-auth een User zoekt/aanmaakt:
  - **`email`**: stuurt account-linking aan (zie hieronder), dus moet matchen met
    de `User.email` van een voorgeprovisioneerd lid. KU Leuven levert e-mail via
    `email`, met fallback op `preferred_username`/`upn`.
  - **`name`**: weergavenaam (`name` / `displayName`, of `given_name` +
    `family_name`).
  - **`rNumber`**: het studentennummer, om het onboarding-veld voor te vullen.
    KU Leuven's `uid`-attribuut is voor studenten `r` + 7 cijfers; we hardcoden
    de claim-naam niet maar scannen elke string-claim op die vorm (`profileRNumber`).
    Wordt **enkel bij de eerste login** (user-aanmaak) gezet; latere logins
    overschrijven bewust niets (anders zou een naamswijziging uit onboarding
    telkens teruggezet worden). Vereist het `rNumber`-`additionalField` in
    `auth.ts`. Het stuurt daarnaast de koppeling aan een bestaand account onder
    een ander adres; zie "Account-linking" hieronder.
  - **`rNumberFromKul`**: `true` wanneer het r-nummer van KU Leuven kwam. Dan
    staat het veld in het profielformulier **read-only** (net als de e-mail) en
    weigert `saveProfileAction` het te wijzigen. Wie zelf een r-nummer intypte
    (flag blijft `false`) mag het gewoon aanpassen. Ook een `additionalField`,
    om dezelfde reden als `rNumber`.

### Welke claims geeft KU Leuven vrij?

- **We loggen de claims niet.** Volgens de gebruiksvoorwaarden van de KU Leuven
  SSO mogen we de claims die we bij een login ontvangen niet bijhouden. Er stond
  ooit een opt-in debuglog (`/admin/it/kul-sso`, tabel `KulAuthLog`, `Setting`
  `kul.debug`), enkel om te testen of de FirW-parsing werkte; die is verwijderd,
  samen met de bewaarde rijen. Bouw zo'n log niet opnieuw, ook niet tijdelijk.
  `mapProfileToUser` gebruikt de claims enkel om de velden hieronder af te leiden.
- **Userinfo wordt altijd opgehaald**: better-auth zou standaard meteen de
  **ID-token**-claims gebruiken zodra die `sub` en `email` bevatten. Daardoor
  ontbraken attributen die ICTS enkel via userinfo vrijgeeft. Onze custom
  `getKulUserInfo` (`packages/auth/src/logins/kul-userinfo.ts`) haalt daarom bij
  elke login `https://idp.kuleuven.be/idp/profile/oidc/userinfo` op en voegt die
  claims samen met het ID-token. Bij een tijdelijke userinfo-fout blijft de login
  werken met de ID-tokenclaims; een afwijkende `sub` wordt om veiligheidsredenen
  geweigerd.
- **`allattributes`-scope**: KU Leuvens eigen OIDC-testclient vraagt naast
  `openid profile email` ook deze KU Leuven-specifieke scope aan. Ze staat niet
  in `scopes_supported` van het discoverydocument, maar activeert de
  client-specifieke attributen die ICTS voor VTK vrijgeeft. Zonder die scope én
  zonder de expliciete userinfo-call zagen we alleen de 15 standaardclaims uit
  het ID-token.
- **Faculteit Ingenieurswetenschappen**: voor studenten bevat
  `eduPersonOrgUnitDN` de faculteitseenheid. De adminweergave herkent
  `KULouNumber=50000486,...` expliciet als de faculteit Ingenieurswetenschappen en
  licht daarnaast `KULemployeeType`, `KULdipl` en `KULopl` uit als die door ICTS
  worden vrijgegeven.
- **Opgeslagen FirW-status**: na elke geslaagde userinfo-call wordt
  `User.firwStudent` afgeleid uit nummer `50000486` in `eduPersonOrgUnitDN`, op
  het account waarop de login landt (niet op het KU Leuven-adres; zie
  "Account-linking").
  `User.firwStudentChangedAt` wordt bij de eerste geldige controle ingevuld en
  daarna alleen aangepast als de boolean effectief wijzigt. Een tijdelijke
  userinfo-fout wijzigt geen van beide velden. De update is atomair, zodat ook
  gelijktijdige logins de wijzigingsdatum niet onnodig verschuiven.

### Account-linking & self-provisioning

`account.accountLinking.trustedProviders: ["kuleuven"]`. Omdat KU Leuven een
geverifieerd e-mailadres teruggeeft, linkt better-auth een KU Leuven-login aan
het bestaande lid met datzelfde e-mailadres, in plaats van te falen op een
duplicaat.

- **Bestaand lid** (voorgeprovisioneerd met dat e-mailadres): de KU Leuven-account
  wordt eraan gelinkt.
- **Onbekend KU Leuven-account**: better-auth maakt een verse User aan
  (self-provisioning). Er is geen `user.create`-hook die dat blokkeert; omdat
  wachtwoord-signup uitstaat en admin-users buiten better-auth om worden
  aangemaakt, gebeurt dit enkel voor SSO. Het nieuwe lid komt binnen zonder
  posten/permissies en met `onboardedAt = null`, waardoor de onboarding-gate het
  eerst het profiel laat invullen.
- **Bestaand lid onder een ander adres, met hetzelfde r-nummer**: better-auth
  koppelt enkel op e-mail, dus `resolveKulLink` (`logins/kul-link.ts`) geeft haar
  het adres van het account dat dit r-nummer al draagt. Zo landt een lid dat
  zich registreerde op `voornaam@gmail.com` en zijn r-nummer invulde, na zijn
  eerste KU Leuven-login op datzelfde account, met beide logins eraan. Een
  exacte match op het KU Leuven-adres wint altijd, en het r-nummer wordt
  hoofdletterongevoelig vergeleken. Zonder r-nummer en met een ander adres
  ontstaat er wél een tweede account; die smelten achteraf niet vanzelf samen.

- **Twee KU Leuven-logins op één account** (r- en u-nummer van een
  doctoraatsstudent): het lid koppelt de tweede zelf op `/account#kul`
  (`linkKul` in `src/client.ts`, better-auths `linkSocial` met
  `prompt=login`). `accountLinking.allowDifferentEmails` staat daarvoor aan;
  better-auth leest die vlag enkel in de expliciete link-flow. Komt de koppeling
  terug zonder nieuwe `Account`-rij, dan koos het lid bij KU Leuven dezelfde
  login en zegt /account dat (`voor` in de callback-URL). Hangt de login al aan
  een ander account, dan is de fout `account_already_linked_to_different_user`;
  IT koppelt hem los op `/admin/gebruikers/<id>`. Een personeelslogin naast een
  andere KU Leuven-login zet de FirW- en studentstatus niet
  (`kulStatusFromThisLogin`). Zie `docs/design-decisions.md`.

Vallen waar we in gelopen zijn:

- **better-auth neemt bij een koppeling niets uit het profiel over.** Wat
  `mapProfileToUser` teruggeeft (`firwStudent`, `rNumber`, `rNumberFromKul`)
  landt enkel op een nieuw account. De FirW-status schrijven we daarom zelf, op
  het account dat `resolveKulLink` aanwijst. Die schreef lang op het KU
  Leuven-adres, en een lid dat via zijn r-nummer gekoppeld was, draagt dat adres
  nergens: het bleef `firwStudent = false`, dus geen lid en geen ledenprijs,
  hoe vaak het ook via KU Leuven inlogde. `updateUserInfoOnLink` aanzetten is
  geen alternatief: de `user.update`-hook in `auth.ts` weigert `firwStudent`.
- **better-auth koppelt enkel aan een account met `emailVerified = true`**
  (`requireLocalEmailVerified`, standaard aan en volgens de docs binnenkort
  onvoorwaardelijk). Is het doelaccount niet bevestigd, dan stuurt ze het lid
  naar `/inloggen?error=kul` met `account_not_linked` in de log. Dat raakte elk
  account van een beheerder en elk account van vóór de overstap naar
  better-auth: de kolom kwam er met `DEFAULT false` en `createUser` zette hem
  nooit. Sinds `20260921120000_admin_accounts_email_verified` geldt elk account
  dat niet zichzelf registreerde als bevestigd. Enkel een zelfgemaakt account
  zonder bevestigde mail blijft geweigerd, en daar is de regel ook voor.

### De login-knop

- `isKulEnabled()` bepaalt of de knop getoond wordt (`inloggen/page.tsx`); zonder
  de env-vars verschijnt ze niet.
- `KulSignInButton` roept `signInKul(next)` aan (`src/client.ts`), dat
  `authClient.signIn.social({ provider: "kuleuven", callbackURL, errorCallbackURL })`
  start. Sinds 1.7 is dat de gewone social-route: de `genericOAuth`-plugin
  registreert KU Leuven als volwaardige provider en heeft geen eigen endpoints
  meer. Bij een fout keert het lid terug naar `/inloggen?error=kul`.

### Registratie bij ICTS

- De **Entity ID** die je in de Shibboleth-tool invult **is** de OIDC
  `client_id`. Voor dev registreerde ICTS `dev.vtk.be`. Dit is een stabiele
  identifier; die mag niet wijzigen tussen deploys, daarom uit
  `KUL_OIDC_CLIENT_ID` en niet uit de host afgeleid.
- De **client secret** hoort bij één specifieke `client_id`. Gebruik dus de
  `client_id` waarvoor jouw secret is uitgegeven; een mismatch geeft
  `invalid_client` op het token-endpoint.
- **`/sso-metadata`** (superadmin-only, `apps/web/lib/sso.ts`) toont de exacte
  waarden om te registreren (Entity ID, Redirect URI, info-/privacy-/logo-URL),
  allemaal afgeleid uit `BETTER_AUTH_URL` zodat ze per deployment kloppen.
- **Dev en prod zijn aparte ICTS-configs**, elk met een eigen `client_id` +
  secret. Dev = `dev.vtk.be`; prod (`vtk.be`) is een aparte config die ICTS in
  een volgende stap aanmaakt.

## Sessies & permissies

### `getSession` (`src/server/session.ts`)

Dit is de brug tussen better-auth en het rechtenmodel. Het:

1. haalt de ruwe better-auth-sessie op (`auth.api.getSession`);
2. laadt de User met zijn posten (`memberships`) en direct toegewezen `roles`,
   **gefilterd op het huidige werkingsjaar** (`currentWorkingYear()`);
3. weigert (`return null`) als de User weg is of `active` false;
4. verzamelt de permissie-codes en rol-id's uit die rollen (posten geven
   `DEFAULT`-rollen aan elk lid en `LEADER`-rollen enkel aan de lead);
5. geeft een `SessionPayload` terug: `{ token, expiresAt, user, groups,
   permissions, roleIds }`.

Omdat de permissies per werkingsjaar bepaald worden, **resetten rechten
automatisch op 15 juli** (behalve `isSuperAdmin`, dat op de User zelf staat).
Details van dat model: zie `docs/permissions.md`.

### Permissie-checks (`@vtk/auth`, browser-veilig)

`hasPermission(session, code, { groupId? })` bevat de **superadmin-bypass**
(een superadmin passeert elke check). Daarnaast `hasAnyPermission`,
`hasAllPermissions`, `isMemberOfGroup`. Deze zijn puur en importeerbaar in
client-components.

### Web-helpers (`apps/web/lib/session.ts`)

- `getCurrentSession()`: `getSession(await headers())` in React `cache`, zodat de
  layout-gate, de header en de pagina samen één DB-round-trip delen per render.
- `requireSession(redirectTo?)`: sessie of redirect/throw.
- `requirePermission(p)` / `requireAnyPermission([...])`: sessie + rechtencheck,
  gooien `FORBIDDEN`.
- `authErrorResponse(err)`: zet die throws om in een 401/403 JSON-response (voor
  route-handlers).

## API-routes (`/api/auth/[...all]`)

Eén catch-all route (`apps/web/app/api/auth/[...all]/route.ts`) delegeert naar
`ApiHandler()` uit `@vtk/auth/server`. Die routeert op het eerste pad-segment
(`src/apiHandlers/apiHandler.ts`):

- **`/api/auth/better/*`** -> de echte better-auth-handlers (`toNextJsHandler(auth)`):
  login, logout, OAuth-callback, sessie, ... Alles wat de client-SDK en de OIDC
  flow gebruiken.
- **`/api/auth/remote/session`** (enkel GET) -> geeft de `SessionPayload` als JSON
  terug voor remote apps, of `401 null`. Antwoorden zijn `Cache-Control: no-store`.
- Al de rest -> 404; verkeerde methodes -> 405.

## Remote apps (logistiek, fakbar)

De submodule-apps draaien geen better-auth. Ze hergebruiken de gedeelde
`.vtk.be`-cookie:

- `apps/logistiek/lib/session.ts` (en `apps/fakbar/lib/session.ts`) roept
  `fetchSession(headers)` uit `@vtk/auth/remote` aan.
- `fetchSession` (`src/remote.ts`) stuurt de `cookie`-header door naar
  `${VTK_MAIN_URL}/api/auth/remote/session` en krijgt de `SessionPayload` terug.
  In Compose praat dat over het interne Docker-netwerk (`VTK_MAIN_URL` ->
  `http://web:3000`); daarbuiten over het internet.
- De permissie-checks (`hasPermission`) draaien lokaal op de teruggekregen
  payload. Logistiek: elk ingelogd lid mag aanvragen; beheer vraagt
  `logistiek.manage`. Fakbar: de publieke site staat voor iedereen open; het
  beheer vraagt `fakbar.manage` (vroeger was dat een groepslidmaatschap van de
  post FAKBAR, sinds de centrale permissie `fakbar.manage` is het een rolrecht
  dat op de rollenpagina van vtk.be beheerd wordt —zelfde patroon als
  `logistiek.manage`).

Belangrijk: een remote app importeert **`@vtk/auth/remote`**, nooit
`@vtk/auth/server` (dat zou better-auth + Prisma mee de submodule in trekken).

### Test-login (enkel testomgeving)

Op een testomgeving (lokaal, `logistiek.dev.vtk.be`) is inloggen via de echte KU
Leuven-SSO lastig, en logistiek heeft zelf geen auth. `LOGISTIEK_TEST_LOGIN`
schakelt daarom een **test-login** in: via `/test-login` kies je een vast profiel
en `getSession` fabriceert een `SessionPayload` voor die persoon (cookie
`logistiek-test-user`). Zonder geldige cookie valt hij terug op de echte
`fetchSession`, dus de gewone website-login blijft ernaast werken.

- De profielen (`apps/logistiek/lib/test-users.ts`) dekken elk toegangsniveau:
  `logistiek` (post Logistiek, `logistiek.manage` -> beheer), `it` (superadmin),
  `post` (gewoon praesidiumlid), `mechanix` (werkgrooplid), `student` (extern).
- **Drie standen** (`testLoginMode` in `lib/test-login-gate.ts`):
  - `""` -> `off`: `/test-login` geeft 404 en de cookie wordt genegeerd.
  - `"true"` -> `gated`: enkel wie logistiek mag beheren (`canManage`, dus
    Logistiek of superadmin/IT) kan wisselen. Dit hoort op dev.vtk.be te staan.
  - `"open"` -> `open`: iedereen, **enkel voor een laptop** waar de hoofdsite
    niet draait en er dus geen echte sessie bestaat om op te gaten.
- **De `.env` van de host is de schakelaar, en er is bewust geen
  `NODE_ENV`-grendel.** Die heeft hier ooit één deploy lang bestaan en zette de
  test-login uit op de testomgeving zelf: `infra/docker-compose.yml` zet
  `NODE_ENV: production` op de logistiek-container, want het is een
  productie-build. `logistiek.dev.vtk.be` en `logistiek.vtk.be` draaien dezelfde
  build op verschillende hosts, dus `NODE_ENV` kan die twee onmogelijk uit
  elkaar houden. Op productie hoort `LOGISTIEK_TEST_LOGIN` leeg te staan; de
  echte bescherming is de rechtencontrole hieronder, die ook een vergeten `true`
  beperkt tot IT en Logistiek.
- **De poort zit in `getSession` en in de server action**, niet enkel op de
  picker. `activeTestUser` (`lib/session.ts`) toetst de cookie bij élke aanvraag
  aan de **echte** sessie (`getRealSession`, buiten de cookie om), en
  `loginAsTestUser` doet dezelfde controle. Een server action is een endpoint:
  het scherm verbergen belet niemand om ze rechtstreeks aan te roepen.
- **Je ziet altijd dat je iemand anders bent.** `ImpersonationBanner`
  (`components/impersonation-banner.tsx`) staat boven de sitekop op elke pagina
  en zet "terug naar mijn account" op één klik.
- Bekabeling: `LOGISTIEK_TEST_LOGIN` in `.env` -> de logistiek-service in
  `infra/docker-compose.yml` geeft ze door aan de container.

## Gebruikersbeheer (`src/server/users.ts`)

Admin-CRUD op accounts, allemaal achter de `users.edit`-permissie
(`assertCan`). Loopt **buiten** better-auth om, rechtstreeks op Prisma:

- `createUser`: maakt een `User` + een `credential`-`Account` met argon2-hash, in
  één transactie. Zo omzeilt admin-aanmaak de `disableSignUp`-blokkade.
- `updateUser`: e-mail (genormaliseerd), naam, locale, `active`, `isSuperAdmin`, ...
- `setUserPassword`: upsert de `credential`-account met een nieuwe hash.
- `deleteUser`: verwijdert accounts + sessies + de user in één transactie.

## Onboarding & studiebevestiging

Een nieuw lid landt met `onboardedAt = null` en moet eerst zijn profiel
invullen. Alleen wie daar de expliciete status Student heeft, moet daarna elk
academiejaar zijn studie herbevestigen (die bevestiging vervalt op
21 september, niet op 15 juli zoals het werkingsjaar). Beide zijn blokkerende gates op de
**netwerkgrens** (`apps/web/proxy.ts`), niet in een layout. Het r-nummer-veld
wordt bij SSO voorgevuld uit de KU Leuven-claim; bij een zelfgemaakt
e-mail/wachtwoordaccount blijft het expliciet optioneel en toont de onboarding
geen universiteitsmail of communicatiekeuze.
Volledige uitleg: `docs/onboarding-study-gate.md` en de sectie
"Ledenregistratie & onboarding (KUL SSO)" in `docs/design-decisions.md`.

## Environment-variabelen

Alle waarden staan in `.env.example`. De auth-relevante:

| Variabele | Betekenis |
| --- | --- |
| `BETTER_AUTH_URL` | Basis-URL van de app (bv. `https://dev.vtk.be`). Bepaalt de OIDC-callback en de `/sso-metadata`-waarden; moet exact matchen met de ICTS-registratie. |
| `BETTER_AUTH_SECRET` | Signing-secret voor cookies/tokens. `openssl rand -base64 32`. |
| `BETTER_AUTH_TRUSTED_ORIGINS` | Toegelaten origins (in prod `https://*.vtk.be`). |
| `BETTER_AUTH_COOKIE_DOMAIN` | Cookie-domein voor cross-subdomain (`.vtk.be`). |
| `VTK_MAIN_URL` | Waar remote apps de sessie valideren (hoofdsite). |
| `KUL_OIDC_DISCOVERY_URL` | `https://idp.kuleuven.be/.well-known/openid-configuration`. Leeg = SSO uit. |
| `KUL_OIDC_CLIENT_ID` | De Entity ID / `client_id` die ICTS registreerde (bv. `dev.vtk.be`). |
| `KUL_OIDC_CLIENT_SECRET` | Client secret uit de aparte ICTS-mail. **Backend-only.** |
| `KUL_OIDC_REDIRECT_URI` | Optioneel; overschrijft de afgeleide callback. Normaal leeg. |

Zijn de drie `KUL_OIDC_*` leeg, dan is de KU Leuven-knop verborgen en draait de
site met enkel wachtwoord-login.

### Server-setup

De web-container leest de root-`.env` (`env_file: ../.env` in
`infra/docker-compose.yml`). Die `.env` is gitignored en blijft staan over
deploys heen, dus de secrets horen daar en komen nooit in de repo. Na een
wijziging: `docker compose -f infra/docker-compose.yml up -d --force-recreate web`
(een kale `restart` herleest env-file-wijzigingen niet). Controleer met
`docker compose ... exec web env | grep KUL`.

Het default Compose-netwerk heeft IPv6 aanstaan. Dat is nodig omdat
`idp.kuleuven.be` vanaf de productieserver niet via IPv4 bereikbaar is, terwijl
de host wel een werkende IPv6-route heeft. Bij de eerste deploy van deze
netwerkwijziging bouwt de workflow de images vooraf en voert ze daarna een
eenmalige `docker compose down` uit voor het oude IPv4-only `infra_default`
netwerk. De named volumes (waaronder PostgreSQL) worden daarbij niet verwijderd.

Een `ETIMEDOUT` uit Better Auth vóór er een regel in **Admin -> IT -> KU Leuven
SSO** verschijnt, betekent dat de token- of userinfo-call de IdP niet bereikte:
het adminlog wordt pas in `mapProfileToUser` geschreven nadat beide calls
geslaagd zijn. Controleer vanuit de web-container:

```bash
docker compose -f infra/docker-compose.yml exec web \
  node -e 'fetch("https://idp.kuleuven.be/.well-known/openid-configuration").then(r => console.log(r.status))'
```

## Niet-verwarren: KU Leuven-kaartverificatie

Er is een **tweede, losstaande** KU Leuven-integratie die niets met inloggen te
maken heeft: `apps/web/lib/kul-card.ts` verifieert een gescande studentenkaart
(Theokot-afhaalbalie, deurscanner) via de KU Leuven idverification-API
(`account.kuleuven.be`). Die gebruikt **aparte client-credentials**
(`KUL_CARD_CLIENT_ID`/`KUL_CARD_CLIENT_SECRET`), niet de OIDC-login-credentials
hierboven. Verwar de twee env-blokken niet. Waar de server KU Leuven niet rechtstreeks bereikt, gaat de
kaartcontrole via de relay van de cursusdienst (`KUL_CARD_RELAY_URL` /
`KUL_CARD_RELAY_SECRET`, zie `docs/design-decisions.md`).
