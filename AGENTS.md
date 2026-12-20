<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# De mobiele app staat in een eigen repo: `vtk-app`

De VTK-app (Expo, iOS + Android) stond tot november 2026 in `mobile/` in deze
repo en heeft nu haar eigen repo,
[VTKLeuven/vtk-app](https://github.com/VTKLeuven/vtk-app), met de volledige
historiek van die map. De handleiding staat daar in `docs/ontwikkelen.md`. Clone
ze naast deze repo (`../vtk-app`).

Wat de twee nog delen, is het contract van de app-API
(`apps/web/lib/app-api/contract.ts`, zie `docs/app-api.md`). **Het origineel
staat hier**; de app houdt een letterlijke kopie bij in `src/api/contract.ts`.

- **Wijzig je het contract, zet het dan ook in de app**: `npm run contract:sync`
  in vtk-app, en daarna een EAS Update vanuit die repo. Staat vtk-app naast deze
  repo, dan faalt `apps/web/test/appApiContract.test.ts` zolang de kopie
  afwijkt; in CI slaat die test over.
- **Een nieuwe app-route is achterwaarts compatibel.** Een geïnstalleerde app kan
  maanden ouder zijn dan deze server; breek je een bestaande vorm, dan komt er
  `/api/app/v2` naast (zie `docs/app-api.md`).

# Local setup: `make up && make db && make dev`

The root `Makefile` is a thin layer over the npm scripts; `make help` lists
everything. The npm scripts stay the source of truth (CI runs those), so never
put logic in a make target that exists only through `make`.

- **The local database lives in `infra/compose.dev.yml`**, not in
  `infra/docker-compose.yml`. That second file is the **deploy stack**: it builds
  the web and logistiek images and starts Immich, Umami and five workers. Bring
  it up on your laptop and you get two Postgres containers on the same data
  volume; that is one data directory with two postmasters, with everything that
  follows from it. Locally, run only `make up`.
- Postgres listens on **127.0.0.1:5433**, deliberately not on every interface:
  otherwise a database with password `vtk` is open to the whole wifi network.
- **MinIO runs alongside it** on 9000 (console on 9001), because without object
  storage every `/api/media/...` is a 404 and every upload field in the admin
  fails, so no photo anywhere on the site can be tried out locally. The `S3_*`
  block in `.env.example` points at it; those credentials are not secrets.
  `make db` finishes with `npm run db:images`, which uploads placeholder partner
  logos generated from `fixtures/partners.json`.

# Seed: content comes from fixtures, not from constants

`packages/db/prisma/fixtures/*.json` holds the editorial content of the dev site
(navigation, CMS pages, calendar categories, POCs, partners, some homepage
settings). `prisma/seed.ts` uses them; if they are missing it falls back to the constants in
`packages/db/src/groups.ts`.

That split exists because the seed is **create-only**: a reseed must not
overwrite work done in the admin. As a result the constants drift away from the
real site from their first use onwards. That once cost half an evening chasing a
"bug" in the site header that only existed locally: local had eleven tabs, the
site had nine, and the navigation therefore ran over the search button.

- Updating is done by someone with access to the dev database:
  `FIXTURES_SOURCE_DATABASE_URL="postgresql://..." make fixtures`, and they
  commit the result.
- **Never `pg_dump` for fixtures.** This rule is about what lands in the
  repository; a real backup is the other story and dumps everything on purpose
  (`make backup`, into a gitignored `backups/`). That database carries member
  data, orders, payments, door logs and mailing lists, `Setting` holds
  `s3.config`, `sentry.config`, `door.config` and `brevo.lists`, and
  `OauthClient.clientSecret` is stored in plaintext. `scripts/export-fixtures.ts` therefore exports per table, from a
  fixed list and with a per-key allowlist for settings.
- If you add a table to that export, two rules hold without exception: no
  personal data, and key on the natural key (`code`, `slug`) instead of the
  `cuid`, or the fixtures can only be imported into an empty database.
- **A storage key never travels into the fixtures.** Production keys are random
  (`logos/<hash>.png`) and point at a bucket a laptop cannot read, so they would
  all 404. The header tab photo is dropped entirely; the partner logo is rewritten
  to a deterministic `partners/seed/<slug>.svg` that `npm run db:images` fills
  with a placeholder.

# Dev server: do NOT use Turbopack

`apps/web` and `apps/logistiek` both run `next dev --webpack` in their `dev`
script. This is intentional. Next.js 16 + Turbopack + Tailwind v4's PostCSS
plugin has a severe memory leak where every CSS recompile spawns a fresh
`.next/dev/build/postcss.js` child process that is never reaped. In this
monorepo that quickly balloons to hundreds of workers and tens of GB of
memory (see https://github.com/vercel/next.js/discussions/77102).

- Do NOT change the dev script back to plain `next dev`.
- If you need to experiment with Turbopack, use the explicit
  `npm run dev:turbopack -w @vtk/web` script and watch
  `pgrep -f postcss.js | wc -l` — if that number keeps growing, kill it.
- `next build` uses Turbopack and is fine (single-shot, no leak).

# Een deploy bouwt enkel de apps die veranderden

De builder-stage van `infra/docker/{web,logistiek,fakbar}.Dockerfile` kopieert
enkel wat die build leest: `package.json`, de packages die de app gebruikt en
de app zelf, en niet meer `COPY . .`. Een app waaraan een commit niets
verandert, is op de server dus een cache-hit: dezelfde image, en `up -d` laat
die container draaien. De CI-build in `deploy-dev.yml` kiest met
`scripts/affected-apps.mjs`, dat dezelfde Dockerfiles en `.dockerignore` leest,
en vergelijkt met de laatste geslaagde run op main.

- **Importeert logistiek of fakbar een nieuwe `@vtk/...`-package** (ook via een
  andere package), zet dan een `COPY packages/<naam>` in haar Dockerfile.
  `apps/web/test/dockerBuildInputs.test.ts` faalt zolang dat ontbreekt; de
  website kopieert `packages/` in zijn geheel.
- **Leest een app iets buiten haar eigen map en de packages**, dan moet het
  daar als `COPY` bij: wat niet gekopieerd wordt, bestaat niet tijdens de build.
- Wat geen image leest (docs, tests, ontwerpen), staat in `.dockerignore`, zodat
  een commit die enkel dat raakt niets bouwt.
- Wijzigt er iets aan de `build:`-sectie in `infra/docker-compose.yml`, dan
  ziet de CI-build dat niet (Docker op de server wel, want build-args horen bij
  zijn cache). Start dan een handmatige run van de workflow: die bouwt alles.
- **Op dev bouwt de server al terwijl de checks lopen.** De job "Build on dev
  server" draait `infra/deploy.sh <sha> auto build` meteen bij de push; de job
  "Deploy to dev (elise)" draait `... switch` pas wanneer "Types and lint",
  "Unit and integration tests" en de productiebuild groen zijn. Tot dan blijven
  de oude containers draaien. Prod roept het script zonder fase aan en doet
  alles in één keer. Hernoem je een van die checks, pas dan ook de controles in
  `deploy-prod.yml` en `audit-fix.yml` aan: die zoeken ze op naam.
- **De Docker-build typecheckt niet** (`VTK_SKIP_BUILD_TYPECHECK=1`, gelezen in
  elke `next.config.ts`): dat doet "Types and lint" al, en zonder die check
  schakelt geen deploy om. Lokaal en in de CI-build blijft de typecheck aan.
- **In de runner-stage komt `node_modules` als eerste laag, uit `deps`**, met de
  Prisma-client (`node_modules/.prisma`, uit de stage `prisma`) als eigen kleine
  laag erbovenop. Zet ze niet terug na `.next`: dan maakt elke codewijziging
  heel `node_modules` opnieuw aan, en exporteerde elke deploy per app 50 tot 90
  seconden aan lagen.
- **Een wijziging aan een `package.json` herbouwt `node_modules`**, ook als
  enkel `scripts` verandert: de deps-stage kopieert de `package.json` van de
  root, van de app en van elke package vóór `npm install`. Een vlag die enkel CI
  nodig heeft (zoals `--cache` voor eslint in "Types and lint"), zet je daarom
  in de workflow en niet in een script.
- **`NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` blijft vast.** `infra/deploy.sh` zet
  ze eenmalig in de `.env` van de server en geeft ze als build-arg aan de drie
  apps. Zonder vaste sleutel krijgt elke server action na elke deploy een
  andere ID, en wie dan een formulier openhad, verloor bij het opslaan alles
  ("Failed to find Server Action" in de logs). Elke aanroep van een action
  vangt dat sindsdien op met een toast en laat het formulier staan
  (`components/ui/unsentGuard.tsx`), maar de sleutel is wat het voorkomt.

# Workspace root is pinned

Both `next.config.ts` files set `turbopack.root` and `outputFileTracingRoot`
to the monorepo root. Do not remove these. Without them Next.js walks
upwards to find a lockfile and can latch onto a stray `package-lock.json`
in the user's home directory, then try to scan things like OrbStack
container mounts (which contain symlink cycles).

# Tailwind v4 source scanning is explicit

`apps/*/app/globals.css` uses `@import "tailwindcss" source(none);` plus
explicit `@source` directives. Do not switch back to auto-detection: the
oxide scanner follows symlinks and was walking `~/OrbStack/**`.

# Never hand-edit deps; regenerate the lockfile

npm drops other platforms' native binaries from `package-lock.json` on an
incremental `npm install` (npm/cli#4828). The lockfile keeps working on the
machine that wrote it, so this ships unnoticed: `npm ci` on Linux (the server
and CI) or macOS then installs a binding package with no `.node` file in it,
and the failure only surfaces at build/dev time as a cryptic "cannot find
native binding". It has bitten us twice: `@rolldown/binding-*` (fixed in
691f554) and `lightningcss-*` (fixed after `cee7046` shipped it broken again).

- After changing dependencies, do NOT commit an incrementally-updated lockfile.
  Regenerate it: `rm -rf node_modules package-lock.json && npm install`.
  A clean resolve pulls in every platform's optional deps.
- `npm run verify:lockfile` (`scripts/check-lockfile-platforms.mjs`) asserts
  that every declared platform binding has a lockfile entry. CI runs it before
  `npm ci`, so a pruned lockfile fails the PR instead of the deploy.
- Symptom on Windows: every page 500s in dev with a lightningcss error.
  Installing just the one missing binary (`npm install --no-save
  lightningcss-win32-x64-msvc`) unblocks your machine but leaves the lockfile
  broken for Linux and macOS. Fix the lockfile instead.
- Renovate bumps dependencies for us and updates the lockfile incrementally,
  so its PRs can trip this. The `Renovate lockfile` workflow re-resolves the
  lockfile on such a PR when `verify:lockfile` fails; `docs/dependencies.md`
  describes that setup, the version pins and the app's EAS Update rule.

# Prisma client must not be re-exported from @vtk/db

`packages/db/src/index.ts` exports `prisma` only. Do NOT re-export from
`@prisma/client` (not even as types). The generated `index.d.ts` is
~28k lines and pulling it through the bundler is pathologically slow.
Import Prisma model types directly from `@prisma/client` at the call site
if you need them.

# `npm run verify` draait automatisch voor elke push

`.githooks/pre-push` draait `npm run verify` (lockfile-check, `next typegen` +
`tsc --noEmit`, eslint en de unit tests van `@vtk/web`). Dat zijn dezelfde
checks als de `checks`-job in `.github/workflows/deploy-dev.yml`, minus wat een
database, een browser of een volledige build nodig heeft. Een mislukte verify op
main blokkeert de deploy, dus je wil dat lokaal weten en niet uit de pipeline.

- De hook installeert zichzelf: het `prepare`-script zet bij `npm install`
  `core.hooksPath` op `.githooks`. Na een verse clone volstaat `npm install`.
  Handmatig kan ook: `git config core.hooksPath .githooks`.
- Overslaan doe je met `git push --no-verify` of `SKIP_VERIFY=1 git push`.
  Enkel doen als je zeker weet dat de checks elders al groen stonden.
- Voeg je een check toe aan de CI-job, voeg ze dan ook toe aan `npm run verify`
  wanneer ze zonder database en zonder build kan draaien.
