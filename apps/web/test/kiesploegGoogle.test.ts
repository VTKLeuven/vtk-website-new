import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addressMapCsv,
  defaultOrgUnitPath,
  kiesploegCategoryName,
  normaliseOrgUnitPath,
  parseMemberLines,
  pickPrivateAddress,
  sameName,
} from "@/lib/google/kiesploeg";
import { planAccountRows } from "@/lib/google/provision";
import {
  desiredAccountState,
  isInLimitingOrgUnit,
  setBySite,
  transitionAllowed,
} from "@/lib/google/accountState";
import { emptyFakeStore, fakeGoogleFetch, fakeUser, googleFakeEnabled } from "@/lib/google/fake";

/**
 * Kiesploegaccounts zonder Gmail en zonder kiesploegadres (december 2026). Zie
 * docs/design-decisions.md, "Kiesploegaccounts zonder Gmail".
 */

describe("parseMemberLines", () => {
  it("leest een rij uit een rekenblad, in eender welke kolomvolgorde", () => {
    const [line] = parseMemberLines("r0123456\tJan Peeters\tjan.peeters@student.kuleuven.be\tjan@gmail.com");
    expect(line.rNumbers).toEqual(["r0123456"]);
    expect(line.emails).toEqual(["jan.peeters@student.kuleuven.be", "jan@gmail.com"]);
    expect(line.name).toBe("Jan Peeters");

    const [swapped] = parseMemberLines("jan@gmail.com, Jan Peeters; R0123456");
    expect(swapped.rNumbers).toEqual(["r0123456"]);
    expect(swapped.name).toBe("Jan Peeters");
  });

  it("leest een naam met een adres tussen punthaken", () => {
    const [line] = parseMemberLines("Noël D'Hondt <Noel.DHondt@Gmail.com>");
    expect(line.emails).toEqual(["noel.dhondt@gmail.com"]);
    expect(line.name).toBe("Noël D'Hondt");
  });

  it("slaat lege regels en een kopregel over", () => {
    expect(parseMemberLines("Naam\tR-nummer\tE-mail\n\n  \nr0123456\n")).toHaveLength(1);
  });

  it("houdt een regel met enkel een naam", () => {
    const [line] = parseMemberLines("Thibault Van den Broeck");
    expect(line).toMatchObject({ rNumbers: [], emails: [], name: "Thibault Van den Broeck" });
  });
});

describe("pickPrivateAddress", () => {
  it("neemt een adres dat van niemand is en niet op het eigen domein staat", () => {
    expect(pickPrivateAddress(["jan@vtk.be", "jan@gmail.com"], new Set(), "vtk.be")).toBe("jan@gmail.com");
  });

  it("slaat het adres van het lid zelf over", () => {
    const own = new Set(["jan.peeters@student.kuleuven.be"]);
    expect(pickPrivateAddress(["jan.peeters@student.kuleuven.be"], own, "vtk.be")).toBeNull();
  });

  it("verkiest een niet-KU Leuven-adres boven een onbekend studentenadres", () => {
    expect(
      pickPrivateAddress(["jan.peeters@student.kuleuven.be", "jan@gmail.com"], new Set(), "vtk.be"),
    ).toBe("jan@gmail.com");
    expect(pickPrivateAddress(["jan.peeters@student.kuleuven.be"], new Set(), "vtk.be")).toBe(
      "jan.peeters@student.kuleuven.be",
    );
  });
});

describe("sameName", () => {
  it("negeert hoofdletters, accenten en leestekens", () => {
    expect(sameName("Zoë Hermans", "zoe  hermans")).toBe(true);
    expect(sameName("Jan Peeters", "Jan Peters")).toBe(false);
  });
});

describe("addressMapCsv", () => {
  it("geeft één mapping per regel, zonder kopregel, gesorteerd", () => {
    expect(
      addressMapCsv([
        { account: "Noor.Vermeulen@vtk.be", forwardTo: "noor@gmail.com" },
        { account: "arne.desmet@vtk.be", forwardTo: "Arne@Gmail.com" },
      ]),
    ).toBe("arne.desmet@vtk.be, arne@gmail.com\r\nnoor.vermeulen@vtk.be, noor@gmail.com\r\n");
  });

  it("laat een account zonder privéadres weg: een lege mapping is ongeldig", () => {
    expect(addressMapCsv([{ account: "a@vtk.be", forwardTo: null }])).toBe("");
  });
});

describe("namen van de categorie en de OU", () => {
  it("zet een ploeg onder Kiesploegen zonder het woord te herhalen", () => {
    expect(kiesploegCategoryName("Kiesploeg Epsilon")).toBe("Epsilon");
    expect(kiesploegCategoryName("kiesploeg  Zeta ")).toBe("Zeta");
    expect(kiesploegCategoryName("Lijst Delta")).toBe("Lijst Delta");
  });

  it("stelt /<formele naam> voor als OU", () => {
    expect(defaultOrgUnitPath("Kiesploeg Epsilon")).toBe("/Kiesploeg Epsilon");
  });

  it("aanvaardt enkel een bruikbaar OU-pad, en nooit de wortel", () => {
    expect(normaliseOrgUnitPath("Kiesploeg Epsilon")).toBe("/Kiesploeg Epsilon");
    expect(normaliseOrgUnitPath("/Kiesploegen/Epsilon/")).toBe("/Kiesploegen/Epsilon");
    expect(normaliseOrgUnitPath("/")).toBeNull();
    expect(normaliseOrgUnitPath("/Kiesploegen//Epsilon")).toBeNull();
    expect(normaliseOrgUnitPath("   ")).toBeNull();
  });
});

describe("planAccountRows", () => {
  const kiesploeg = { code: "epsilon", accountTemplate: "{voornaam}.{achternaam}" };
  const base = { firstName: "Jan", lastName: "Peeters", googleEmail: null };

  it("geeft een praesidiumlid geen tweede account en geen kiesploegadres", () => {
    const [row] = planAccountRows(
      [{ userId: "u1", name: "Ruben Claes", firstName: "Ruben", lastName: "Claes", googleEmail: "ruben.claes@vtk.be" }],
      { domain: "vtk.be", taken: new Set(), kiesploeg },
    );
    expect(row.mode).toBe("existing");
    expect(row.email).toBe("ruben.claes@vtk.be");
    expect(row.blocked).not.toBeNull();
    expect(row).not.toHaveProperty("alias");
  });

  it("wijkt uit voor een bezet adres en voor een naamgenoot in dezelfde ronde", () => {
    const rows = planAccountRows(
      [
        { userId: "u1", name: "Jan Peeters", ...base },
        { userId: "u2", name: "Jan Peeters", ...base },
      ],
      { domain: "vtk.be", taken: new Set(["jan.peeters@vtk.be"]), kiesploeg },
    );
    expect(rows.map((r) => r.email)).toEqual(["jan.peeters2@vtk.be", "jan.peeters3@vtk.be"]);
    expect(rows.every((r) => r.mode === "create" && r.blocked === null)).toBe(true);
  });

  it("blokkeert wie geen achternaam heeft", () => {
    const [row] = planAccountRows(
      [{ userId: "u1", name: "Senne", firstName: "Senne", lastName: null, googleEmail: null }],
      { domain: "vtk.be", taken: new Set(), kiesploeg },
    );
    expect(row.blocked).toMatch(/achternaam/);
  });
});

describe("de staat zonder Gmail", () => {
  const kiesploeg = (over: Partial<{ tookOffice: boolean; ownOrgUnit: boolean; sendFromAlias: boolean }> = {}) => ({
    sendFromAlias: false,
    tookOffice: false,
    keepAccount: false,
    ownOrgUnit: true,
    ...over,
  });

  it("zet een kiesploeglid van een ploeg met eigen OU zonder Gmail", () => {
    expect(desiredAccountState({ hasCurrentPost: false, kiesploeg: kiesploeg(), suspensionAllowed: false })).toBe(
      "NO_GMAIL",
    );
    // Ook wie vroeger vanaf het kiesploegadres mocht mailen: dat adres is er niet meer.
    expect(
      desiredAccountState({
        hasCurrentPost: false,
        kiesploeg: kiesploeg({ sendFromAlias: true }),
        suspensionAllowed: false,
      }),
    ).toBe("NO_GMAIL");
  });

  it("houdt de oude werkwijze voor een ploeg zonder eigen OU", () => {
    expect(
      desiredAccountState({
        hasCurrentPost: false,
        kiesploeg: kiesploeg({ ownOrgUnit: false }),
        suspensionAllowed: false,
      }),
    ).toBe("RESTRICTED");
  });

  it("laat een praesidiumlid volwaardig, ook in de kiesploeg", () => {
    expect(desiredAccountState({ hasCurrentPost: true, kiesploeg: kiesploeg(), suspensionAllowed: false })).toBe(
      "FULL",
    );
    expect(transitionAllowed("FULL", "NO_GMAIL")).toBe(false);
  });

  it("schorst wie zonder Gmail zat en geen post kreeg, en maakt wie een post kreeg volwaardig", () => {
    expect(
      desiredAccountState({
        hasCurrentPost: false,
        kiesploeg: kiesploeg({ tookOffice: true }),
        suspensionAllowed: true,
      }),
    ).toBe("SUSPENDED");
    expect(transitionAllowed("NO_GMAIL", "SUSPENDED")).toBe(true);
    expect(transitionAllowed("NO_GMAIL", "FULL")).toBe(true);
  });

  it("verhuist een account dat volwaardig wordt uit de OU van de ploeg, niet uit een eigen OU", () => {
    const ous = { restrictedOrgUnit: null, aliasSenderOrgUnit: null };
    expect(isInLimitingOrgUnit("/Kiesploeg Epsilon", ous, ["/Kiesploeg Epsilon"])).toBe(true);
    expect(isInLimitingOrgUnit("/Praesidium", ous, ["/Kiesploeg Epsilon"])).toBe(false);
    expect(isInLimitingOrgUnit("/Kiesploeg Epsilon", ous)).toBe(false);
  });

  it("zet geen Gmail-instellingen terug die de site niet zette", () => {
    expect(setBySite("NO_GMAIL")).toBe(false);
  });
});

describe("de nagebootste Workspace", () => {
  let dir: string;
  const previous = process.env.GOOGLE_FAKE_FILE;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "google-fake-"));
    process.env.GOOGLE_FAKE_FILE = path.join(dir, "store.json");
    const store = emptyFakeStore();
    store.users.push(fakeUser({ email: "noor@vtk.be", givenName: "Noor", familyName: "V", orgUnitPath: "/Kiesploeg Epsilon" }));
    store.users.push(fakeUser({ email: "ruben@vtk.be", givenName: "Ruben", familyName: "C", orgUnitPath: "/Praesidium" }));
    store.gmailOffOrgUnits = ["/Kiesploeg Epsilon"];
    fs.writeFileSync(process.env.GOOGLE_FAKE_FILE, JSON.stringify(store));
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.GOOGLE_FAKE_FILE;
    else process.env.GOOGLE_FAKE_FILE = previous;
  });

  const gmail = "https://gmail.googleapis.com/gmail/v1/users";
  const directory = "https://admin.googleapis.com/admin/directory/v1";

  it("weigert Gmail voor een account in een OU zonder Gmail, zoals Google", async () => {
    const off = await fakeGoogleFetch("GET", `${gmail}/noor%40vtk.be/settings/sendAs`, undefined);
    expect(off.status).toBe(400);
    const on = await fakeGoogleFetch("GET", `${gmail}/ruben%40vtk.be/settings/sendAs`, undefined);
    expect(on.status).toBe(200);
  });

  it("maakt een account aan in de gevraagde OU en weigert een bezet adres", async () => {
    const created = await fakeGoogleFetch("POST", `${directory}/users`, {
      primaryEmail: "elise.goossens@vtk.be",
      name: { givenName: "Elise", familyName: "Goossens" },
      orgUnitPath: "/Kiesploeg Epsilon",
    });
    expect(created.status).toBe(200);
    expect((await created.json()).orgUnitPath).toBe("/Kiesploeg Epsilon");

    const again = await fakeGoogleFetch("POST", `${directory}/users`, { primaryEmail: "noor@vtk.be" });
    expect(again.status).toBe(409);
  });

  it("houdt de leden van een groep bij", async () => {
    await fakeGoogleFetch("POST", `${directory}/groups`, { email: "epsilon@vtk.be", name: "Kiesploeg Epsilon" });
    await fakeGoogleFetch("POST", `${directory}/groups/epsilon%40vtk.be/members`, { email: "ruben@vtk.be", role: "MEMBER" });
    const list = await fakeGoogleFetch("GET", `${directory}/groups/epsilon%40vtk.be/members?maxResults=200`, undefined);
    expect((await list.json()).members.map((m: { email: string }) => m.email)).toEqual(["ruben@vtk.be"]);
    const gone = await fakeGoogleFetch("DELETE", `${directory}/groups/epsilon%40vtk.be/members/ruben%40vtk.be`, undefined);
    expect(gone.status).toBe(204);
  });
});

describe("googleFakeEnabled", () => {
  const local = "postgresql://vtk:vtk@127.0.0.1:5433/vtk";
  it("staat aan in next dev en in een productiebuild tegen een lokale database", () => {
    expect(googleFakeEnabled({ GOOGLE_FAKE: "1", NODE_ENV: "development" })).toBe(true);
    expect(googleFakeEnabled({ GOOGLE_FAKE: "1", NODE_ENV: "production", DATABASE_URL: local })).toBe(true);
  });
  it("staat uit op een server, wat de .env ook zegt", () => {
    expect(googleFakeEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(
      googleFakeEnabled({ GOOGLE_FAKE: "1", NODE_ENV: "production", DATABASE_URL: "postgresql://vtk:x@postgres:5432/vtk" }),
    ).toBe(false);
    expect(
      googleFakeEnabled({ GOOGLE_FAKE: "1", NODE_ENV: "development", BETTER_AUTH_URL: "https://vtk.be" }),
    ).toBe(false);
  });
});
