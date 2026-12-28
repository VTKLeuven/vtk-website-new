import { describe, expect, it } from "vitest";

import { senderName } from "@/lib/app-api/memberNames";

describe("senderName", () => {
  it("zet de initialen van de achternaam achter de voornaam", () => {
    expect(senderName("Noa Van Huele", "Iemand")).toBe("Noa VH");
    expect(senderName("Stan Peeters", "Iemand")).toBe("Stan P");
    expect(senderName("  Emma   van den Berg ", "Iemand")).toBe("Emma VDB");
    expect(senderName("Anne-Sophie D'hondt", "Iemand")).toBe("Anne-Sophie D");
  });

  it("houdt een naam zonder achternaam, en valt terug zonder naam", () => {
    expect(senderName("Lotte", "Iemand")).toBe("Lotte");
    expect(senderName("Lotte (vtk)", "Iemand")).toBe("Lotte V");
    expect(senderName(" ", "Iemand")).toBe("Iemand");
    expect(senderName(null, "Iemand uit je groep")).toBe("Iemand uit je groep");
  });
});
