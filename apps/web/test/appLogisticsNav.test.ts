import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LOGISTICS_NAV } from "../lib/app-api/logisticsNav";

/**
 * De app toont de zijbalk van logistiek.vtk.be/beheer uit een eigen lijst. Deze
 * test leest de echte zijbalk, zodat een nieuw of verplaatst onderdeel niet stil
 * in de app ontbreekt.
 */
describe("de onderdelen van Beheer Logistiek in de app", () => {
  it("zijn dezelfde als die van de zijbalk van logistiek", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../../logistiek/app/beheer/beheer-nav.tsx", import.meta.url)),
      "utf8",
    );
    const site = [...source.matchAll(/key: '(\w+)', href: '([^']+)', label: '([^']+)'/g)]
      .map(([, key, href, label]) => ({ key, href, label }))
      // Het overzicht is het scherm in de app zelf.
      .filter((link) => link.href !== "/beheer");
    const app = LOGISTICS_NAV.flatMap((group) => group.links).map(({ key, href, nl }) => ({ key, href, label: nl }));

    const byKey = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key);
    expect(site.length).toBeGreaterThan(0);
    expect(app.sort(byKey)).toEqual(site.sort(byKey));
  });
});
