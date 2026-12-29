#!/usr/bin/env node
/**
 * De tekencode van de figuren, gelijk houden met de app (29 december 2026).
 *
 * vtk.be tekent de groepsfoto van Samen blokken (`apps/web/lib/app-api/studyPhoto.ts`) met een kopie van wat
 * de app zelf gebruikt. Hier is de app de bron: pas `apps/web/lib/app-api/avatar/` niet met de hand aan.
 *
 *   node scripts/sync-avatar.mjs           kopieert ze uit vtk-app
 *   node scripts/sync-avatar.mjs --check   faalt wanneer er iets verschilt
 *
 * Zoekt vtk-app naast deze repo, of waar `VTK_APP_DIR` naar wijst. Enkel de import van het contract verandert:
 * dat staat hier een map hoger. `apps/web/test/studyPhoto.test.ts` en `npm run contract:check` in vtk-app kijken na
 * of ze gelijk zijn.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(resolve(process.env.VTK_APP_DIR ?? join(root, "..", "vtk-app")), "src/avatar");
const to = join(root, "apps/web/lib/app-api/avatar");
const check = process.argv.includes("--check");

if (!existsSync(join(from, "photo.ts"))) {
  console.error(`Geen vtk-app gevonden (${from}); zet VTK_APP_DIR of clone ze naast deze repo.`);
  process.exit(1);
}

const list = (dir) => (existsSync(join(dir, "stukken")) ? readdirSync(join(dir, "stukken")).filter((name) => name.endsWith(".ts")) : []).map((name) => join("stukken", name));
const files = ["photo.ts", "png.ts", "voxel.ts", ...list(from)];
const rewrite = (code) => code.replace(/'((?:\.\.\/)+)api\/contract'/g, "'$1contract'");

let differs = 0;
mkdirSync(join(to, "stukken"), { recursive: true });
for (const file of files) {
  const code = rewrite(readFileSync(join(from, file), "utf8"));
  const target = join(to, file);
  if (existsSync(target) && readFileSync(target, "utf8") === code) continue;
  differs += 1;
  if (check) console.error(`verschilt: ${file}`);
  else writeFileSync(target, code);
}
for (const file of list(to)) {
  if (files.includes(file)) continue;
  differs += 1;
  if (check) console.error(`staat niet in vtk-app: ${file}`);
  else rmSync(join(to, file));
}
if (check && differs > 0) process.exit(1);
console.log(check ? "De tekencode is gelijk aan vtk-app." : `${differs} bestanden bijgewerkt uit ${from}`);
