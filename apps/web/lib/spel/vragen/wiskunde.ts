import { grid, nearby, num, numText, product, same, vraag, type Categorie } from "./types";

const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻" };
const sup = (value: number) => String(value).replace(/./g, (char) => SUP[char] ?? char);
/** `3x⁴`, `x`, `5`: een term zoals je hem op papier schrijft. */
function term(coefficient: number, exponent: number): string {
  const c = coefficient === 1 && exponent !== 0 ? "" : String(coefficient);
  if (exponent === 0) return String(coefficient);
  if (exponent === 1) return `${c}x`;
  return `${c}x${sup(exponent)}`;
}

/** Afgeleide van a·xⁿ. */
export const afgeleideMacht: Categorie = {
  key: "afg-macht",
  size: product([8, 9]),
  get(index) {
    const [a0, n0] = grid(index, [8, 9]);
    const a = a0 + 2;
    const n = n0 + 2;
    return vraag(
      "afg-macht",
      index,
      "wiskunde",
      same(`d/dx (${term(a, n)}) = ?`),
      same(term(a * n, n - 1)),
      [term(a * n, n), term(a, n - 1), term(a * (n - 1), n - 1), term(a * n, n - 2), term(n, n - 1)].map(same),
    );
  },
};

/** Afgeleide van a·sin(bx), a·cos(bx) en a·e^(bx): de kettingregel. */
export const afgeleideKetting: Categorie = {
  key: "afg-ketting",
  size: product([3, 6, 8]),
  get(index) {
    const [kind, a0, b0] = grid(index, [3, 6, 8]);
    const a = a0 + 1;
    const b = b0 + 2;
    const pre = (value: number) => (value === 1 ? "" : value === -1 ? "−" : String(value).replace("-", "−"));
    const f = (name: string, c: number) => `${pre(c)}${name}(${b}x)`;
    const exp = (c: number, k = b) => `${pre(c)}e^(${k}x)`;
    const cases = [
      { q: f("sin", a), right: f("cos", a * b), wrong: [f("cos", a), f("cos", -a * b), f("sin", a * b), f("cos", b)] },
      { q: f("cos", a), right: f("sin", -a * b), wrong: [f("sin", a * b), f("sin", -a), f("cos", -a * b), f("sin", -b)] },
      { q: exp(a), right: exp(a * b), wrong: [exp(a), exp(b), `${pre(a * b)}x·e^(${b}x)`, exp(a * b, b - 1)] },
    ];
    const pick = cases[kind];
    return vraag("afg-ketting", index, "wiskunde", same(`d/dx (${pick.q}) = ?`), same(pick.right), pick.wrong.map(same), {
      nl: "Kettingregel: de afgeleide van de binnenkant komt ervoor.",
      en: "Chain rule: the derivative of the inside goes in front.",
    });
  },
};

/** Onbepaalde integraal van a·xⁿ, met coëfficiënten die mooi uitkomen. */
export const integraal: Categorie = {
  key: "integraal",
  size: product([8, 8]),
  get(index) {
    const [k0, n0] = grid(index, [8, 8]);
    const n = n0 + 1;
    const k = k0 + 1;
    const a = k * (n + 1);
    return vraag(
      "integraal",
      index,
      "wiskunde",
      same(`∫ ${term(a, n)} dx = ?`),
      same(`${term(k, n + 1)} + C`),
      [`${term(a * n, n - 1)} + C`, `${term(a, n + 1)} + C`, `${term(k, n)} + C`, `${term(a * (n + 1), n + 1)} + C`].map(same),
    );
  },
};

/** Logaritmen die mooi uitkomen. */
export const logaritme: Categorie = {
  key: "log",
  size: 60,
  get(index) {
    const [base, exponent] = index < 30 ? [2, index + 1] : index < 45 ? [10, index - 29] : [3, index - 44];
    const value = base ** exponent;
    return vraag(
      "log",
      index,
      "wiskunde",
      { nl: `Hoeveel is log${base === 10 ? "₁₀" : base === 2 ? "₂" : "₃"}(${num(value, "nl", 0)})?`, en: `What's log${base === 10 ? "₁₀" : base === 2 ? "₂" : "₃"}(${num(value, "en", 0)})?` },
      same(String(exponent)),
      nearby(exponent, [1, -1, 2, exponent, -2, 3, 5]).filter((candidate) => candidate > 0).map((candidate) => same(String(candidate))),
    );
  },
};

/** Sinus, cosinus en tangens van de hoeken die je vanbuiten moet kennen. */
const HOEKEN: [number, string, string, string][] = [
  [0, "0", "1", "0"], [30, "1/2", "√3/2", "√3/3"], [45, "√2/2", "√2/2", "1"], [60, "√3/2", "1/2", "√3"],
  [90, "1", "0", "∞"], [120, "√3/2", "−1/2", "−√3"], [135, "√2/2", "−√2/2", "−1"], [150, "1/2", "−√3/2", "−√3/3"],
  [180, "0", "−1", "0"], [210, "−1/2", "−√3/2", "√3/3"], [270, "−1", "0", "∞"], [300, "−√3/2", "1/2", "−√3"],
];
const WAARDEN = ["0", "1/2", "√2/2", "√3/2", "1", "−1/2", "−√2/2", "−√3/2", "−1", "√3", "√3/3", "−√3"];

export const goniometrie: Categorie = {
  key: "gonio",
  size: HOEKEN.length * 2,
  get(index) {
    const [degrees, sin, cos] = HOEKEN[index % HOEKEN.length];
    const isSin = index < HOEKEN.length;
    const right = isSin ? sin : cos;
    const offset = index % WAARDEN.length;
    const wrong = [isSin ? cos : sin, ...WAARDEN.slice(offset), ...WAARDEN.slice(0, offset)];
    return vraag(
      "gonio",
      index,
      "wiskunde",
      same(`${isSin ? "sin" : "cos"}(${degrees}°) = ?`),
      same(right),
      wrong.map(same),
    );
  },
};

/** Determinant van een 2×2-matrix met kleine gehele getallen. */
export const determinant: Categorie = {
  key: "det",
  size: 700,
  get(index) {
    // Een vast, verspreid deel van alle matrices met getallen van −3 tot 6.
    const [a, b, c, d] = grid((index * 7919) % 10_000, [10, 10, 10, 10]).map((value) => value - 3);
    const det = a * d - b * c;
    const show = (value: number) => String(value).replace("-", "−");
    return vraag(
      "det",
      index,
      "wiskunde",
      { nl: `det [[${show(a)}, ${show(b)}], [${show(c)}, ${show(d)}]] = ?`, en: `det [[${show(a)}, ${show(b)}], [${show(c)}, ${show(d)}]] = ?` },
      same(show(det)),
      [a * d + b * c, b * c - a * d, a * b - c * d, a * c - b * d, det + 1, det - 2, det + 3, det - 1].map((value) => same(show(value))),
      { nl: `${show(a)}·${show(d)} − ${show(b)}·${show(c)}`, en: `${show(a)}·${show(d)} − ${show(b)}·${show(c)}` },
    );
  },
};

function factorial(n: number): number {
  return n <= 1 ? 1 : n * factorial(n - 1);
}
function choose(n: number, k: number): number {
  return factorial(n) / (factorial(k) * factorial(n - k));
}

/** Combinaties: "op hoeveel manieren kies je k uit n?" */
export const combinaties: Categorie = {
  key: "comb",
  size: product([10, 4]),
  get(index) {
    const [n0, k0] = grid(index, [10, 4]);
    const n = n0 + 6;
    const k = k0 + 2;
    const right = choose(n, k);
    return vraag(
      "comb",
      index,
      "wiskunde",
      {
        nl: `Je kot telt ${n} mensen en ${k} mogen mee naar de cantus. Hoeveel groepjes zijn er mogelijk?`,
        en: `Your student house has ${n} people and ${k} can go to the cantus. How many groups are possible?`,
      },
      numText(right, "", 0),
      [right * factorial(k), n * k, choose(n, k + 1), choose(n - 1, k), n ** k].map((value) => numText(value, "", 0)),
      { nl: `C(${n}, ${k}): de volgorde maakt niet uit.`, en: `C(${n}, ${k}): order doesn't matter.` },
    );
  },
};

/** Modulus van een complex getal, met Pythagorese drietallen. */
const DRIETALLEN = [[3, 4, 5], [5, 12, 13], [8, 15, 17], [7, 24, 25], [20, 21, 29], [9, 40, 41]];
export const modulus: Categorie = {
  key: "modulus",
  size: product([6, 5, 2]),
  get(index) {
    const [t, k0, flip] = grid(index, [6, 5, 2]);
    const k = k0 + 1;
    const [p, q, r] = DRIETALLEN[t].map((value) => value * k);
    const [re, im] = flip ? [q, p] : [p, q];
    return vraag(
      "modulus",
      index,
      "wiskunde",
      same(`|${re} + ${im}i| = ?`),
      same(String(r)),
      [re + im, r + k, r - k, Math.abs(re - im), r * 2].map((value) => same(String(value))),
    );
  },
};

/** Machten van i. */
export const machtI: Categorie = {
  key: "macht-i",
  size: 40,
  get(index) {
    const n = index + 5;
    const answers = ["1", "i", "−1", "−i"];
    return vraag(
      "macht-i",
      index,
      "wiskunde",
      same(`i${sup(n)} = ?`),
      same(answers[n % 4]),
      [answers[(n + 1) % 4], answers[(n + 2) % 4], answers[(n + 3) % 4]].map(same),
      { nl: `${n} gedeeld door 4 geeft rest ${n % 4}.`, en: `${n} divided by 4 leaves ${n % 4}.` },
    );
  },
};

/** De som 1 + 2 + … + n, de truc van Gauss. */
export const somGauss: Categorie = {
  key: "gauss",
  size: 40,
  get(index) {
    const n = (index + 1) * 10;
    const right = (n * (n + 1)) / 2;
    return vraag(
      "gauss",
      index,
      "wiskunde",
      { nl: `Hoeveel is 1 + 2 + 3 + … + ${n}?`, en: `What's 1 + 2 + 3 + … + ${n}?` },
      numText(right, "", 0),
      [(n * n) / 2, (n * (n - 1)) / 2, n * (n + 1), right + n].map((value) => numText(value, "", 0)),
      { nl: "n(n + 1)/2, Gauss kende die al als kleine gast.", en: "n(n + 1)/2, Gauss knew it as a kid." },
    );
  },
};
