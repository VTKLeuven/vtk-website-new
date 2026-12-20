# MCP-server voor coding agents en praesidium

De website biedt een stateless Streamable HTTP MCP-endpoint op:

```text
POST /api/mcp
```

Er zijn twee manieren om te authenticeren:

1. **OAuth 2.1 voor praesidiumleden** (Claude.ai, Claude Desktop, ChatGPT, Cursor): plak de server-URL (`https://vtk.be/api/mcp`) in je AI-client en meld je aan via de browser.
2. **Statisch serviceaccounttoken (`MCP_API_TOKEN`)** voor coding agents en CI.

## OAuth 2.1 voor praesidiumleden (RFC 8707 + RFC 9728)

AI-clients ontdekken de VTK OAuth-server automatisch via:

- `GET /.well-known/oauth-protected-resource`
- `GET /.well-known/oauth-protected-resource/api/mcp`
- `WWW-Authenticate: Bearer realm="VTK MCP", resource_metadata="..."` op `401`-antwoorden van `POST /api/mcp`.

Toegang, scopes en gegevensbescherming:

- **Toegangspoort (`mcp.use`):** Enkel actieve leden met de canonieke permissie `mcp.use` (standaard toegekend aan de rollen `praesidium` en `admin`, plus superadmins) kunnen OAuth-autorisaties voor MCP doorlopen en tokens gebruiken.
- **Dynamic Client Registration (RFC 7591):** `POST /api/auth/better/oauth2/register` staat open voor publieke PKCE-clients (`token_endpoint_auth_method: "none"`) en is strikt beperkt tot:
  - MCP-scopes (`mcp:read`, `mcp:create`, `offline_access`; nooit `vtk:student_number`, `vtk:contact`, `entitlements`, enz.);
  - de MCP-resource (`<origin>/api/mcp`) via `OauthResource` + `OauthClientResource` (`clientRegistrationDefaultResources`);
  - een expliciete redirect-host-allowlist (`claude.ai`, `chatgpt.com`, `chat.openai.com`, `cursor.sh`, loopback-hosts `localhost`, `127.0.0.1`, `[::1]`, plus optionele `MCP_DCR_ALLOWED_REDIRECT_HOSTS`) en een dedicated rate limit (5 registraties per minuut per IP).
- **Toestemmingsscherm:** Toont de werkelijke redirect-host ("Je wordt teruggestuurd naar `<host>`") en laat `mcp:create` standaard uitgevinkt zodat een lid bewust opt-in kiest voor concept-creatie.
- **Live rechten & scope-grens:** Bij elke MCP-request worden de live databaserollen, permissies en actieve postlidmaatschappen van het huidige werkingsjaar opgehaald. Een token met enkel `mcp:read` kan geen create-tools uitvoeren, ook al heeft het lid create-permissies. Access tokens vervallen na 15 minuten (`scopeExpirations`), zodat ingetrokken rechten snel doorwerken.
- **Auditlogboek:** Alle `create`-acties via OAuth worden in **Admin -> IT -> Logboek** toegeschreven aan het betrokken praesidiumlid (`actorId` + naam en client).
- **Strenge GDPR/PII-allowlist (standaard):** Voor OAuth-gebruikers geldt een strikte read-allowlist (`MCP_OAUTH_SAFE_READ_RESOURCES` in `apps/web/lib/mcp/read.ts`): enkel redactionele, catalogus- en definitieresources zonder persoonsgegevens (`pages`, `navigation`, `announcements`, `calendar`, `tickets`, `forms`, `photos`, `partners`, `editorial_settings`, `dashboard`, `shortlinks`, `groups`, `roles`, `logistiek_catalog`, `meeting_schedule`, `lesbezoek_calendar`, `module_access`) zijn toegestaan. Alle andere resources (zoals `users`, `user_search`, `ticket_orders`, `form_entries`, `door`, `mailing_lists`, `shifts`, `shift_ranking`, `theokot`, `meetings`, `piano`, `logistiek`, `pocs`, `vault_metadata`, `lesbezoeken`, `urenloop_app`, `audit_log`, `oauth_clients`) blijven geblokkeerd tenzij `MCP_OAUTH_ALLOW_PII_READS="true"` in `.env` staat (statische `MCP_API_TOKEN`-serviceaccounts blijven ongewijzigd).

## Statisch serviceaccount (`MCP_API_TOKEN`)

Het statische serviceaccount is standaard uitgeschakeld. Zet `MCP_API_TOKEN` op een willekeurig geheim van minstens 32 tekens en configureer daarnaast de serviceaccountrechten:

```dotenv
MCP_CLIENT_NAME="Codex productie"
MCP_PERMISSIONS="calendar.manageAll"
MCP_GROUP_CODES="CULTUUR,ONDERWIJS"
MCP_ROLE_CODES="editor"
```

Configureer minstens `MCP_PERMISSIONS` of `MCP_ROLE_CODES`. Rechten van de
bestaande databaserollen worden bij elke MCP-request opnieuw afgeleid en met de
directe allowlist samengevoegd. `MCP_PERMISSIONS="*"` geeft bewust alle
applicatiepermissies; gebruik dat alleen voor een afzonderlijke full-admin
credential. `MCP_ROLE_CODES="*"` doet in de praktijk hetzelfde: het neemt de
permissies van élke rol in de database over en koppelt élke rol als bewerkrol
aan nieuwe pagina's. Noem de rollen dus liever op. `MCP_GROUP_CODES="*"` laat
create-rechten voor elke groep toe; een corresponderend `*.manageAll`-recht
omzeilt die groepsgrens sowieso.

Stuur het token bij elke request als:

```http
Authorization: Bearer <MCP_API_TOKEN>
Content-Type: application/json
```

Een veilig token genereren:

```bash
openssl rand -base64 48
```

`MCP_CLIENT_NAME` bepaalt de actornaam in **Admin -> IT -> Logboek**.
`MCP_ROLE_CODES` bepaalt daarnaast welke rollen als bewerkrol aan nieuwe
CMS-pagina's worden gekoppeld. Gebruik een aparte credential en actornaam per
omgeving. Tokenrotatie gebeurt door de omgevingswaarde te vervangen en de
webservice opnieuw te starten.

## Toolgrens

De server gebruikt `packages/db/src/permissions.ts` als canonieke registry.
Elke permissie heeft in `lib/mcp/policy.ts` een expliciete MCP-policy met reads,
create-capabilities en geblokkeerde effecten. De typecheck faalt wanneer iemand
een applicatiepermissie toevoegt zonder die MCP-beslissing te maken.

Read-only:

- `system_list_capabilities` toont de effectieve serviceaccount, elke canonieke
  permissie, alle resources en alle create-kinds. Per veld komen ook het type,
  de enumwaarden, de lengte- en getalgrenzen, het formaat en de default mee,
  zodat een agent een create-call in één keer juist kan invullen;
- `app_read` leest permission-scoped data over de volledige applicatie:
  gebruikers en groepen, CMS, kalender, tickets, formulieren, foto's, POC's,
  partners, dashboard, shortlinks, shiften, Theokot, vergaderingen,
  lesbezoeken, piano, logistiek, deur, fakscanner, OAuth, vaultmetadata,
  auditlog, mailinglijsten en de 24UL-app. Resources die meerdere collecties in
  één antwoord bundelen (`theokot`, `piano`, `logistiek`, `door`, `fakscanner`,
  `module_access`, `vault_metadata`, `urenloop_app`, `mailing_lists`) hebben geen
  `id`- of `search`-filter en antwoorden `FILTER_NOT_SUPPORTED` in plaats van
  stilzwijgend alles terug te geven; blader daar met `limit` en `offset`;
- `study_report` leest de studietijd (Blokken) van het OAuth-lid **zelf**:
  over een periode (`day`, `week`, `month`, `year` = het werkingsjaar van de
  app, 1 september t/m 31 augustus, `custom` met `from`/`to`, of `forever`)
  komen totalen (netto en pauzes), de tijd per dag met het dagdoel, per
  ISO-week met het weekdoel, de huidige reeks, de tijd per vak, en per
  studiebeurt de start, het einde, de duur, de pauzes, het vak, het gebouw
  met modus, `endedReason`, of het slot aanstond en of de keer nog loopt.
  De tool wordt alleen
  geregistreerd voor een OAuth-principal en leest altijd `principal.userId`;
  er is geen `member`-filter en een statisch serviceaccount kent de tool niet,
  ook niet met `MCP_PERMISSIONS="*"`. Studietijd is persoonsgegeven: deze tool
  zit bewust niet in `app_read` en in geen enkele OAuth-read-allowlist, en
  `system_list_capabilities` toont onder `studyReport` of de tool voor deze
  principal beschikbaar is;
- de bestaande kalender- en site-readtools blijven als handige, getypeerde
  aliases bestaan wanneer de serviceaccount het betrokken domein mag lezen.

Create-only:

- `app_create` ondersteunt `page`, `header_tab`, `header_link`, `announcement`,
  `poc`, `partner`, `calendar_event`, `calendar_category`, `ticket_event`,
  `ticket_type`, `ticket_question`, `ticket_gate`, `form`, `form_section`,
  `form_field`, `photo_album`, `group`, `role`, `dashboard_tile`, `short_link`,
  `shift`, `theokot_product`, `theokot_session`, `meeting`,
  `lesbezoek_organisation`, `lesbezoek`, `lesbezoek_peculiarity`,
  `piano_window`, `uitleen_category`, `uitleen_item`, `uitleen_event` en
  `oauth_client`;
- `calendar_create_event` en `calendar_create_category` blijven als backwards
  compatible aliases bestaan.

Er zijn bewust geen update-, upsert-, publish-, unpublish- of delete-tools en ook
geen tools die mail versturen, betalingen/refunds uitvoeren, bestellingen of
reservaties plaatsen, voorraad claimen, rechten uitdelen, wachtwoorden lezen,
tokens aanmaken of deuren openen.

Waar een model een veilige toestand heeft, forceert MCP die server-side:

- pagina's, kalender- en ticketevents, formulieren en fotoalbums starten als
  draft of ongepubliceerd;
- headertabs, partners, groepen, ticketonderdelen, Theokotproducten,
  Theokotsessies, pianovensters en logistieke catalogusrecords starten verborgen,
  inactief, gesloten of uitgeschakeld;
- OAuth-clients starten uitgeschakeld, publiek, zonder secret en met PKCE;
- formulier- en ticketevents krijgen alleen een managergrant voor hun bestaande
  eigenaarsgroep, nooit een nieuwe persoonlijke of globale grant.

Read-toegang volgt eveneens de bestaande rechten. Zo geeft `users.search` alleen
de minimale user-pickerdata, `shift.ranking` geen e-mailadressen, en
`lesbezoeken.view` alleen kalenderdata. Volledige ticketbestellingen,
formulierinzendingen, deurregistraties en gebruikersprofielen vereisen hun
zwaardere beheerrechten. OAuth-secrets, sessie-/bearertokens, credential-hashes,
Vaultwarden-wachtwoorden en gevoelige `Setting`-keys worden nooit teruggegeven,
ook niet met `MCP_PERMISSIONS="*"`. `editorial_settings` bouwt zijn sleutellijst
op uit de allowlist in `lib/mcp/read.ts`; een `key` uit de request zou die
allowlist overschrijven in plaats van ze te verfijnen, en `Setting` bevat ook
`s3.config`, `vault.config`, `door.config` en `brevo.lists`.

## Netwerkbeveiliging

- De endpoint valt dicht wanneer `MCP_API_TOKEN` ontbreekt of te kort is.
- De endpoint valt ook dicht wanneer zowel rollen als directe permissies
  ontbreken, wanneer een code onbekend is, of wanneer een geconfigureerde rol
  niet in de database bestaat.
- Bearer-tokens worden constant-time vergeleken en nooit doorgegeven aan tools.
- `Host` wordt beperkt tot `BETTER_AUTH_URL`, `VTK_MAIN_URL` en optionele
  `MCP_ALLOWED_HOSTS`.
- Browser-Origins moeten exact in dezelfde basis-URL's of
  `MCP_ALLOWED_ORIGINS` staan; CLI-clients zonder `Origin` blijven ondersteund.
- Requests zijn maximaal 256 KiB en standaard beperkt tot 120 requests per
  minuut per proces. Stel daarnaast een gedeelde limiet in op de reverse proxy
  wanneer er meerdere webreplica's draaien.
- Alle creaties verschijnen in het bestaande adminlogboek.
- `@better-auth/oauth-provider@1.7.14` valideert RFC 8707 `resource`-indicators tegen `OauthResource` en per-clientkoppelingen in `OauthClientResource` (`clientRegistrationDefaultResources` koppelt DCR-clients automatisch aan `<origin>/api/mcp`). Elke autorisatie met `mcp:*`-scopes of deze resource wordt in `signup.shouldRedirect` / `checkClientAccess` op `mcp.use` gegated.

## Vallen waar we in gelopen zijn

- **Een `key` uit de request hoort nooit in het `Setting`-filter.** Het filter
  stond als `{ key: { in: ALLOWLIST }, ...(id ? { key: id } : {}) }` geschreven;
  door de spread wint de laatste `key` en verdween de allowlist. Een account met
  enkel `openingHours.manageOwn` las daarmee `s3.config`. Bouw de sleutellijst
  op uit de allowlist en filter erbinnen.
- **Een menu-item mag naar een pad op deze site wijzen.** `header_link.url`
  valideer je met `isEditableDestination` uit `lib/href.ts`, net als
  `saveHeaderTabLink`. Met `z.string().url()` was `/praesidium` hier niet op te
  slaan terwijl de renderer dat al aankan; dat liep in de admin ooit al eens uit
  elkaar.
- **Een filter dat niets doet, is erger dan geen filter.** De gebundelde
  resources negeerden `search` stil en gaven een volledige lijst terug die er
  gefilterd uitzag. Ze antwoorden nu `FILTER_NOT_SUPPORTED`.
- **Validatiefouten uit gedeelde helpers moeten vertaald worden.**
  `parseShift` gooit een eigen `ShiftValidationError`; zonder vertaling naar
  `McpInputError` belandt een te vroege eindtijd als `INTERNAL_ERROR` in de
  monitoring in plaats van als leesbare melding bij de agent.

## Uitbreiden

Nieuwe mutaties moeten als expliciete `app_create`-kind klein en domeinspecifiek
blijven. Voeg nooit generieke database-, update- of delete-toegang toe. Een
nieuwe create-kind hoort:

1. server-side inputvalidatie en kleine, expliciete velden te hebben;
2. alleen `find*` en `create` in de MCP data access layer te gebruiken;
3. referenties vooraf te controleren;
4. een `logSystemAudit`-regel te schrijven;
5. `destructiveHint: false` en `idempotentHint: false` te declareren;
6. een mapping in `MCP_PERMISSION_POLICY` en tests te krijgen.
