import { numText, same, vraag, type Categorie } from "./types";

/** Atoommassa's, afgerond zoals op het periodiek systeem in de les. */
const MASSA: Record<string, number> = {
  H: 1.008, C: 12.011, N: 14.007, O: 15.999, Na: 22.99, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974,
  S: 32.06, Cl: 35.45, K: 39.098, Ca: 40.078, Fe: 55.845, Cu: 63.546, Zn: 65.38, Ag: 107.87,
};

/** Stoffen: formule als [element, aantal], gewone naam in beide talen. */
const STOFFEN: [string, [string, number][], string, string][] = [
  ["H₂O", [["H", 2], ["O", 1]], "water", "water"],
  ["CO₂", [["C", 1], ["O", 2]], "koolstofdioxide", "carbon dioxide"],
  ["NaCl", [["Na", 1], ["Cl", 1]], "keukenzout", "table salt"],
  ["NH₃", [["N", 1], ["H", 3]], "ammoniak", "ammonia"],
  ["CH₄", [["C", 1], ["H", 4]], "methaan", "methane"],
  ["C₂H₅OH", [["C", 2], ["H", 6], ["O", 1]], "ethanol (ja, die van je pint)", "ethanol (yes, the one in your beer)"],
  ["H₂SO₄", [["H", 2], ["S", 1], ["O", 4]], "zwavelzuur", "sulfuric acid"],
  ["HCl", [["H", 1], ["Cl", 1]], "zoutzuur", "hydrochloric acid"],
  ["NaOH", [["Na", 1], ["O", 1], ["H", 1]], "natriumhydroxide", "sodium hydroxide"],
  ["CaCO₃", [["Ca", 1], ["C", 1], ["O", 3]], "kalk", "limestone"],
  ["C₆H₁₂O₆", [["C", 6], ["H", 12], ["O", 6]], "glucose", "glucose"],
  ["O₂", [["O", 2]], "zuurstofgas", "oxygen gas"],
  ["N₂", [["N", 2]], "stikstofgas", "nitrogen gas"],
  ["CO", [["C", 1], ["O", 1]], "koolstofmonoxide", "carbon monoxide"],
  ["H₂O₂", [["H", 2], ["O", 2]], "waterstofperoxide", "hydrogen peroxide"],
  ["HNO₃", [["H", 1], ["N", 1], ["O", 3]], "salpeterzuur", "nitric acid"],
  ["NaHCO₃", [["Na", 1], ["H", 1], ["C", 1], ["O", 3]], "bakpoeder (natriumbicarbonaat)", "baking soda"],
  ["Fe₂O₃", [["Fe", 2], ["O", 3]], "roest (ijzer(III)oxide)", "rust (iron(III) oxide)"],
  ["C₃H₈", [["C", 3], ["H", 8]], "propaan", "propane"],
  ["C₈H₁₈", [["C", 8], ["H", 18]], "octaan", "octane"],
  ["SiO₂", [["Si", 1], ["O", 2]], "kwarts (zand)", "quartz (sand)"],
  ["Al₂O₃", [["Al", 2], ["O", 3]], "aluminiumoxide", "aluminium oxide"],
  ["CaO", [["Ca", 1], ["O", 1]], "ongebluste kalk", "quicklime"],
  ["KCl", [["K", 1], ["Cl", 1]], "kaliumchloride", "potassium chloride"],
  ["CH₃COOH", [["C", 2], ["H", 4], ["O", 2]], "azijnzuur", "acetic acid"],
  ["C₁₂H₂₂O₁₁", [["C", 12], ["H", 22], ["O", 11]], "suiker (sacharose)", "sugar (sucrose)"],
  ["MgO", [["Mg", 1], ["O", 1]], "magnesiumoxide", "magnesium oxide"],
  ["CuSO₄", [["Cu", 1], ["S", 1], ["O", 4]], "kopersulfaat", "copper sulfate"],
  ["AgNO₃", [["Ag", 1], ["N", 1], ["O", 3]], "zilvernitraat", "silver nitrate"],
  ["ZnO", [["Zn", 1], ["O", 1]], "zinkoxide (in je zonnecrème)", "zinc oxide (in your sunscreen)"],
  ["H₃PO₄", [["H", 3], ["P", 1], ["O", 4]], "fosforzuur (in cola)", "phosphoric acid (in cola)"],
  ["O₃", [["O", 3]], "ozon", "ozone"],
  ["SO₂", [["S", 1], ["O", 2]], "zwaveldioxide", "sulfur dioxide"],
  ["NO₂", [["N", 1], ["O", 2]], "stikstofdioxide", "nitrogen dioxide"],
  ["C₂H₄", [["C", 2], ["H", 4]], "etheen", "ethylene"],
  ["CH₃OH", [["C", 1], ["H", 4], ["O", 1]], "methanol", "methanol"],
];

const molar = (formula: [string, number][]) => formula.reduce((total, [element, count]) => total + MASSA[element] * count, 0);

/** "Wat is de molaire massa van CO₂?" en "Wat is de formule van ammoniak?" */
export const molaireMassa: Categorie = {
  key: "molair",
  size: STOFFEN.length,
  get(index) {
    const [formula, parts] = STOFFEN[index];
    const right = Math.round(molar(parts));
    return vraag(
      "molair",
      index,
      "chemie",
      { nl: `Wat is de molaire massa van ${formula}, ongeveer?`, en: `Roughly what's the molar mass of ${formula}?` },
      numText(right, " g/mol", 0),
      [right + 2, right - 2, right + 16, right - 16, right * 2, right + 12].filter((value) => value > 0).map((value) => numText(value, " g/mol", 0)),
    );
  },
};

export const formules: Categorie = {
  key: "formule",
  size: STOFFEN.length * 2,
  get(index) {
    const row = index % STOFFEN.length;
    const [formula, , nl, en] = STOFFEN[row];
    const rest = [...STOFFEN.slice(row + 1), ...STOFFEN.slice(0, row)];
    if (index < STOFFEN.length) {
      return vraag(
        "formule",
        index,
        "chemie",
        { nl: `Wat is de formule van ${nl}?`, en: `What's the formula of ${en}?` },
        same(formula),
        rest.map(([other]) => same(other)),
      );
    }
    const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
    return vraag(
      "formule",
      index,
      "chemie",
      { nl: `Wat is ${formula}?`, en: `What is ${formula}?` },
      { nl: cap(nl), en: cap(en) },
      rest.map(([, , otherNl, otherEn]) => ({ nl: cap(otherNl), en: cap(otherEn) })),
    );
  },
};

/** pH uit de concentratie H⁺, en sterk zuur verdunnen. */
export const ph: Categorie = {
  key: "ph",
  size: 26,
  get(index) {
    const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻" };
    const p = (index % 13) + 1;
    const power = `10${String(-p).replace(/./g, (char) => SUP[char] ?? char)}`;
    if (index < 13) {
      return vraag(
        "ph",
        index,
        "chemie",
        { nl: `[H⁺] = ${power} mol/l. Wat is de pH?`, en: `[H⁺] = ${power} mol/l. What's the pH?` },
        same(String(p)),
        [-p, 14 - p, p + 1, p - 1, 10 * p].filter((value) => value !== p).map((value) => same(String(value).replace("-", "−"))),
      );
    }
    return vraag(
      "ph",
      index,
      "chemie",
      { nl: `Een oplossing heeft pH ${p}. Wat is de pOH bij 25 °C?`, en: `A solution has pH ${p}. What's the pOH at 25 °C?` },
      same(String(14 - p)),
      [p, 7 - p, 14 + p, 13 - p, 15 - p].filter((value) => value !== 14 - p).map((value) => same(String(value).replace("-", "−"))),
    );
  },
};
