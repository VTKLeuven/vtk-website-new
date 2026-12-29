import { describe, expect, it } from "vitest";

import { shortNameAmong } from "@/lib/app-api/memberNames";

const person = (id: string, name: string | null) => ({ id, name });

describe("shortNameAmong", () => {
  const stan = person("stan", "Stan Peeters");

  it("geeft enkel de voornaam als niemand anders zo heet", () => {
    expect(shortNameAmong(stan, [stan, person("emma", "Emma Maes")], "Iemand")).toBe("Stan");
    expect(shortNameAmong(stan, [], "Iemand")).toBe("Stan");
  });

  it("zet de initialen van de achternaam erbij als er nog iemand zo heet", () => {
    const others = [stan, person("stan2", "stan Maes"), person("noa", "Noa Janssens"), person("anne", "Anne-Sophie Claes")];
    expect(shortNameAmong(stan, others, "Iemand")).toBe("Stan P");
    expect(shortNameAmong(person("noa2", "Noa  Van Huele "), others, "Iemand")).toBe("Noa VH");
    expect(shortNameAmong(person("anne2", "Anne-Sophie D'hondt"), others, "Iemand")).toBe("Anne-Sophie D");
    // Anne is geen Anne-Sophie.
    expect(shortNameAmong(person("anne3", "Anne Maes"), others, "Iemand")).toBe("Anne");
  });

  it("geeft de volledige naam als ook de initialen gelijk zijn", () => {
    expect(shortNameAmong(stan, [person("stan2", "Stan Pauwels")], "Iemand")).toBe("Stan Peeters");
  });

  it("houdt een naam zonder achternaam, en valt terug zonder naam", () => {
    expect(shortNameAmong(person("lotte", "Lotte"), [person("lotte2", "Lotte Maes")], "Iemand")).toBe("Lotte");
    expect(shortNameAmong(person("x", " "), [person("y", null)], "Iemand")).toBe("Iemand");
    expect(shortNameAmong(person("x", null), [], "Iemand uit je groep")).toBe("Iemand uit je groep");
  });
});
