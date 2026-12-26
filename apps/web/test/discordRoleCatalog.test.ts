import { describe, expect, it } from "vitest";
import { cleanRoleChoice, rolePayload, suggestedRoles, VERIFIED_ROLE_NAME, mergeRoleChoice } from "@/lib/discord/roleCatalog";

describe("rollen op de studentendiscord", () => {
  it("stelt jaar en richting voor, zonder dubbels en zonder richting die geen rol heeft", () => {
    expect(
      suggestedRoles({ studyYears: ["MASTER_1", "MASTER_2"], studyProgrammes: ["COMPUTER_SCIENCE", "URBANISM"] }),
    ).toEqual(["MASTER", "CW"]);
  });
  it("weigert onbekende codes en houdt één kleur over", () => {
    expect(cleanRoleChoice(["CW", "Technician", "toString", "ROZE", "CW", "LICHTBLAUW"])).toEqual(["CW", "ROZE"]);
  });
  it("laat meerdere keuzepakketten toe", () => {
    expect(rolePayload(true, cleanRoleChoice(["ELT", "PAKKET_C", "PAKKET_H"])).add).toEqual([VERIFIED_ROLE_NAME, "ELT", "Keuzepakket C", "Keuzepakket H"]);
  });
  it("neemt alles van de site weg bij wie niet geverifieerd is", () => {
    const off = rolePayload(false, ["CW"]);
    expect(off.add).toEqual([]);
    expect(off.remove).toContain(VERIFIED_ROLE_NAME);
    expect(off.remove).toContain("CW");
  });
  it("raakt nooit een moderatorrol", () => {
    const { add, remove } = rolePayload(true, ["CW"]);
    expect(add).toEqual([VERIFIED_ROLE_NAME, "CW"]);
    for (const name of ["VTK", "Technician", "Helper", "Muted"]) expect([...add, ...remove]).not.toContain(name);
  });
});

describe("rollen bewaren", () => {
  it("houdt wat na het laden van de pagina bijkwam, en laat weg wat het lid uitvinkte", () => {
    expect(mergeRoleChoice(["BA3"], ["BA3", "CW", "ALLES"], ["BA3", "CW"])).toEqual(["BA3", "ALLES"]);
    expect(mergeRoleChoice(["ROZE"], ["LICHTROOD"], [])).toEqual(["ROZE"]);
  });
});
