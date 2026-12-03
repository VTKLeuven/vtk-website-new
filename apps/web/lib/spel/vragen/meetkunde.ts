import { grid, numText, product, same, vraag, type Categorie } from "./types";

/** Cirkels en bollen, met π afgerond tot op twee decimalen in het antwoord. */
export const cirkel: Categorie = {
  key: "cirkel",
  size: product([4, 60]),
  get(index) {
    const [kind, r0] = grid(index, [4, 60]);
    const r = r0 + 1;
    const round = (value: number) => Math.round(value * 100) / 100;
    if (kind === 0) {
      const right = round(Math.PI * r * r);
      return vraag(
        "cirkel",
        index,
        "wiskunde",
        { nl: `Een pizza heeft een straal van ${r} cm. Hoeveel cm² pizza is dat?`, en: `A pizza has a radius of ${r} cm. How many cm² of pizza is that?` },
        numText(right, " cm²", 2),
        [2 * Math.PI * r, Math.PI * r, Math.PI * 4 * r * r, right + 10, Math.PI * (r + 1) ** 2].map((value) => numText(round(value), " cm²", 2)),
        { nl: "π·r². Pizza is wiskunde.", en: "π·r². Pizza is maths." },
      );
    }
    if (kind === 1) {
      const right = round(2 * Math.PI * r);
      return vraag(
        "cirkel",
        index,
        "wiskunde",
        { nl: `Wat is de omtrek van een cirkel met straal ${r}?`, en: `What's the circumference of a circle with radius ${r}?` },
        numText(right, "", 2),
        [Math.PI * r * r, Math.PI * r, 4 * Math.PI * r, right + 1, 2 * Math.PI * (r + 1)].map((value) => numText(round(value), "", 2)),
      );
    }
    if (kind === 2) {
      const right = round((4 / 3) * Math.PI * r ** 3);
      return vraag(
        "cirkel",
        index,
        "wiskunde",
        { nl: `Wat is het volume van een bol met straal ${r}?`, en: `What's the volume of a sphere with radius ${r}?` },
        numText(right, "", 2),
        [4 * Math.PI * r * r, Math.PI * r ** 3, (2 / 3) * Math.PI * r ** 3, (4 / 3) * Math.PI * r * r, right * 2].map((value) => numText(round(value), "", 2)),
        { nl: "4/3·π·r³.", en: "4/3·π·r³." },
      );
    }
    const right = round(4 * Math.PI * r * r);
    return vraag(
      "cirkel",
      index,
      "wiskunde",
      { nl: `Wat is de oppervlakte van een bol met straal ${r}?`, en: `What's the surface area of a sphere with radius ${r}?` },
      numText(right, "", 2),
      [Math.PI * r * r, 2 * Math.PI * r * r, (4 / 3) * Math.PI * r ** 3, 4 * Math.PI * r, right + 4].map((value) => numText(round(value), "", 2)),
    );
  },
};

/** Een cilinder: een blik, een vat, een glas. Volume in liter. */
const VATEN: [string, string][] = [
  ["een blik", "a can"],
  ["een pot", "a jar"],
  ["een emmer", "a bucket"],
  ["een regenton", "a rain barrel"],
  ["een vat", "a keg"],
];

export const cilinder: Categorie = {
  key: "cilinder",
  size: product([VATEN.length, 6, 6]),
  get(index) {
    const [v0, r0, h0] = grid(index, [VATEN.length, 6, 6]);
    const [nl, en] = VATEN[v0];
    const r = [3, 5, 10, 15, 20, 25][r0];
    const h = [10, 12, 20, 30, 40, 50][h0];
    const liters = (value: number) => Math.round(value / 10) / 100;
    const right = liters(Math.PI * r * r * h);
    return vraag(
      "cilinder",
      index,
      "wiskunde",
      {
        nl: `Hoeveel liter past er in ${nl} met een straal van ${r} cm en een hoogte van ${h} cm?`,
        en: `How many litres fit in ${en} with a radius of ${r} cm and a height of ${h} cm?`,
      },
      numText(right, " l", 2),
      [2 * Math.PI * r * h, Math.PI * r * h, Math.PI * (2 * r) ** 2 * h, Math.PI * r * r * h * 10, Math.PI * r * r * h / 10].map((value) => numText(liters(value), " l", 2)),
      { nl: "π·r²·h in cm³, en 1000 cm³ is een liter.", en: "π·r²·h in cm³, and 1000 cm³ is a litre." },
    );
  },
};

const GRIEKS: [string, string, string][] = [
  ["α", "alfa", "alpha"], ["β", "bèta", "beta"], ["γ", "gamma", "gamma"], ["δ", "delta", "delta"],
  ["ε", "epsilon", "epsilon"], ["ζ", "zèta", "zeta"], ["η", "èta", "eta"], ["θ", "thèta", "theta"],
  ["ι", "jota", "iota"], ["κ", "kappa", "kappa"], ["λ", "lambda", "lambda"], ["μ", "mu", "mu"],
  ["ν", "nu", "nu"], ["ξ", "ksi", "xi"], ["ο", "omikron", "omicron"], ["π", "pi", "pi"],
  ["ρ", "rho", "rho"], ["σ", "sigma", "sigma"], ["τ", "tau", "tau"], ["υ", "upsilon", "upsilon"],
  ["φ", "phi", "phi"], ["χ", "chi", "chi"], ["ψ", "psi", "psi"], ["ω", "omega", "omega"],
];

/** Griekse letters: elk vak gebruikt ze, niemand leert ze apart. */
export const grieks: Categorie = {
  key: "grieks",
  size: GRIEKS.length * 2,
  get(index) {
    const row = index % GRIEKS.length;
    const [symbol, nl, en] = GRIEKS[row];
    // Drie buren in het alfabet als foute antwoorden: die lijken het meest op elkaar.
    const others = [7, 3, 11, 17, 5].map((step) => GRIEKS[(row + step) % GRIEKS.length]);
    if (index < GRIEKS.length) {
      return vraag(
        "grieks",
        index,
        "wiskunde",
        { nl: `Hoe heet de letter ${symbol}?`, en: `What's the letter ${symbol} called?` },
        { nl, en },
        others.map(([, otherNl, otherEn]) => ({ nl: otherNl, en: otherEn })),
      );
    }
    return vraag(
      "grieks",
      index,
      "wiskunde",
      { nl: `Welk symbool is de ${nl}?`, en: `Which symbol is ${en}?` },
      same(symbol),
      others.map(([other]) => same(other)),
    );
  },
};

/** Procenten, in situaties van op kot en op café. */
const PRIJZEN = [2.5, 3, 4, 8, 12, 15, 20, 25, 40, 60, 80, 120, 250, 400, 600];
const KORTING = [5, 10, 15, 20, 25, 30, 40, 50, 75];

export const procent: Categorie = {
  key: "procent",
  size: product([2, PRIJZEN.length, KORTING.length]),
  get(index) {
    const [kind, p0, k0] = grid(index, [2, PRIJZEN.length, KORTING.length]);
    const price = PRIJZEN[p0];
    const pct = KORTING[k0];
    const euro = (value: number) => numText(Math.round(value * 100) / 100, " euro", 2);
    if (kind === 0) {
      const right = price * (1 - pct / 100);
      return vraag(
        "procent",
        index,
        "wiskunde",
        { nl: `Iets van ${euro(price).nl} krijgt ${pct}% korting. Wat betaal je nog?`, en: `Something costing ${euro(price).en} gets ${pct}% off. What do you pay?` },
        euro(right),
        [price * (pct / 100), price - pct, price * (1 + pct / 100), right - 1, right + price / 10].filter((value) => value > 0).map(euro),
      );
    }
    const right = price * (1 + pct / 100);
    return vraag(
      "procent",
      index,
      "wiskunde",
      { nl: `Je huur van ${euro(price * 10).nl} stijgt met ${pct}%. Hoeveel betaal je nu?`, en: `Your ${euro(price * 10).en} rent goes up ${pct}%. What do you pay now?` },
      euro(right * 10),
      [price * 10 + pct, price * 10 * (pct / 100), price * 10 * (1 - pct / 100), right * 10 + 10, price * 10 * (1 + pct / 10)].map(euro),
    );
  },
};
