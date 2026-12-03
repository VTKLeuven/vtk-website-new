import { grid, numText, product, same, vraag, type Categorie } from "./types";

const STROOM = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
const WEERSTAND = [2, 4, 5, 6, 8, 10, 12, 15, 20, 22, 24, 25, 30, 33, 40, 47, 50, 60, 75, 100];

/** U = R·I, in de drie richtingen. */
export const ohm: Categorie = {
  key: "ohm",
  size: product([3, STROOM.length, WEERSTAND.length]),
  get(index) {
    const [kind, i0, r0] = grid(index, [3, STROOM.length, WEERSTAND.length]);
    const current = STROOM[i0];
    const resistance = WEERSTAND[r0];
    const voltage = Math.round(current * resistance * 100) / 100;
    const round = (value: number) => Math.round(value * 1000) / 1000;
    if (kind === 0) {
      return vraag(
        "ohm",
        index,
        "elektro",
        { nl: `Door ${resistance} Ω loopt ${numText(current).nl} A. Hoeveel spanning staat erover?`, en: `${numText(current).en} A flows through ${resistance} Ω. What's the voltage across it?` },
        numText(voltage, " V"),
        [resistance / current, current / resistance, voltage * 2, voltage + resistance, current + resistance].map((value) => numText(round(value), " V")),
      );
    }
    if (kind === 1) {
      return vraag(
        "ohm",
        index,
        "elektro",
        { nl: `Over ${resistance} Ω staat ${numText(voltage).nl} V. Hoeveel stroom loopt erdoor?`, en: `There's ${numText(voltage).en} V across ${resistance} Ω. How much current flows?` },
        numText(current, " A"),
        [voltage * resistance, resistance / voltage, current * 2, current / 2, current + 1].map((value) => numText(round(value), " A")),
      );
    }
    return vraag(
      "ohm",
      index,
      "elektro",
      { nl: `${numText(voltage).nl} V jaagt ${numText(current).nl} A door een weerstand. Hoe groot is die?`, en: `${numText(voltage).en} V drives ${numText(current).en} A through a resistor. How big is it?` },
      numText(resistance, " Ω"),
      [voltage * current, current / voltage, resistance * 2, resistance / 2, resistance + 10].map((value) => numText(round(value), " Ω")),
    );
  },
};

const SPANNING = [5, 9, 12, 24, 48, 110, 230, 400];
const STROMEN = [0.1, 0.2, 0.25, 0.5, 1, 2, 3, 4, 5, 10, 16];

/** Vermogen P = U·I. */
export const vermogen: Categorie = {
  key: "vermogen",
  size: product([SPANNING.length, STROMEN.length]),
  get(index) {
    const [u0, i0] = grid(index, [SPANNING.length, STROMEN.length]);
    const voltage = SPANNING[u0];
    const current = STROMEN[i0];
    const power = Math.round(voltage * current * 100) / 100;
    return vraag(
      "vermogen",
      index,
      "elektro",
      { nl: `Een toestel trekt ${numText(current).nl} A op ${voltage} V. Hoeveel vermogen is dat?`, en: `A device draws ${numText(current).en} A at ${voltage} V. How much power is that?` },
      numText(power, " W"),
      [voltage / current, power * 2, power / 2, voltage + current, power * 10].map((value) => numText(Math.round(value * 100) / 100, " W")),
    );
  },
};

/** Twee weerstanden in serie of parallel, enkel paren waar parallel een geheel getal geeft. */
const PAREN: [number, number][] = (() => {
  const pairs: [number, number][] = [];
  for (let a = 2; a <= 120; a += 1) {
    for (let b = a; b <= 120; b += 1) {
      if ((a * b) % (a + b) === 0) pairs.push([a, b]);
    }
  }
  return pairs;
})();

export const serieParallel: Categorie = {
  key: "serie-par",
  size: PAREN.length * 2,
  get(index) {
    const [a, b] = PAREN[index % PAREN.length];
    const parallel = (a * b) / (a + b);
    if (index < PAREN.length) {
      return vraag(
        "serie-par",
        index,
        "elektro",
        { nl: `${a} Ω en ${b} Ω staan parallel. Wat is de vervangweerstand?`, en: `${a} Ω and ${b} Ω are in parallel. What's the equivalent resistance?` },
        numText(parallel, " Ω"),
        [a + b, (a + b) / 2, Math.abs(b - a) || a * 2, parallel + 1, parallel * 2, parallel + 3, a * b, parallel + 5, a + b + 2].map((value) => numText(value, " Ω")),
        { nl: "R₁·R₂ / (R₁ + R₂), en altijd kleiner dan de kleinste.", en: "R₁·R₂ / (R₁ + R₂), always smaller than the smallest." },
      );
    }
    return vraag(
      "serie-par",
      index,
      "elektro",
      { nl: `${a} Ω en ${b} Ω staan in serie. Wat is de vervangweerstand?`, en: `${a} Ω and ${b} Ω are in series. What's the equivalent resistance?` },
      numText(a + b, " Ω"),
      [parallel, a * b, (a + b) / 2, a + b + 10, Math.max(a, b)].map((value) => numText(value, " Ω")),
    );
  },
};

const KLEUREN: [string, string][] = [
  ["zwart", "black"], ["bruin", "brown"], ["rood", "red"], ["oranje", "orange"], ["geel", "yellow"],
  ["groen", "green"], ["blauw", "blue"], ["paars", "violet"], ["grijs", "grey"], ["wit", "white"],
];

function ohmText(value: number): { nl: string; en: string } {
  if (value >= 1_000_000) return numText(value / 1_000_000, " MΩ");
  if (value >= 1000) return numText(value / 1000, " kΩ");
  return numText(value, " Ω");
}

/** Kleurcode van een weerstand met vier banden (de vierde, de tolerantie, laten we weg). */
export const kleurcode: Categorie = {
  key: "kleurcode",
  size: product([9, 10, 6]),
  get(index) {
    const [first0, second, multiplier] = grid(index, [9, 10, 6]);
    const first = first0 + 1;
    const value = (first * 10 + second) * 10 ** multiplier;
    const bands = [first, second, multiplier];
    return vraag(
      "kleurcode",
      index,
      "elektro",
      {
        nl: `Een weerstand met de banden ${bands.map((band) => KLEUREN[band][0]).join(", ")}. Hoeveel is dat?`,
        en: `A resistor with the bands ${bands.map((band) => KLEUREN[band][1]).join(", ")}. What's its value?`,
      },
      ohmText(value),
      [value * 10, value / 10, (second * 10 + first) * 10 ** multiplier, (first * 100 + second * 10 + multiplier), value * 100].map(ohmText),
      { nl: "Twee cijfers, dan het aantal nullen.", en: "Two digits, then the number of zeros." },
    );
  },
};

const POORTEN: [string, (a: number, b: number) => number][] = [
  ["AND", (a, b) => a & b],
  ["OR", (a, b) => a | b],
  ["XOR", (a, b) => a ^ b],
  ["NAND", (a, b) => 1 - (a & b)],
  ["NOR", (a, b) => 1 - (a | b)],
  ["XNOR", (a, b) => 1 - (a ^ b)],
];

/** Logische poorten, met twee of drie ingangen. */
export const poorten: Categorie = {
  key: "poort",
  size: product([6, 6, 8]),
  get(index) {
    const [g1, g2, bits] = grid(index, [6, 6, 8]);
    const [a, b, c] = [(bits >> 2) & 1, (bits >> 1) & 1, bits & 1];
    const [name1, op1] = POORTEN[g1];
    const [name2, op2] = POORTEN[g2];
    const right = op2(op1(a, b), c);
    return vraag(
      "poort",
      index,
      "elektro",
      same(`(${a} ${name1} ${b}) ${name2} ${c} = ?`),
      same(String(right)),
      [String(1 - right), "2", right ? "11" : "10", "X"].map(same),
    );
  },
};

const bin = (value: number) => value.toString(2);
const hex = (value: number) => value.toString(16).toUpperCase();

const TALSTELSELS = ["bin-dec", "dec-bin", "hex-dec", "dec-hex"] as const;

/** Binair, decimaal en hexadecimaal: vier soorten, elk een eigen categorie, zodat ze niet elke dag terugkomen. */
function talstelsel(kind: number): Categorie {
  const key = TALSTELSELS[kind];
  return {
    key,
    size: 250,
    get(index) {
      const value = index + 6;
      const near = [value + 1, value - 1, value + 2, value * 2, value + 8, value - 4].filter((candidate) => candidate > 0);
      if (kind === 0) {
        return vraag(key, index, "informatica", { nl: `Hoeveel is ${bin(value)}₂ in het decimaal?`, en: `What's ${bin(value)}₂ in decimal?` }, same(String(value)), near.map((candidate) => same(String(candidate))));
      }
      if (kind === 1) {
        return vraag(key, index, "informatica", { nl: `Hoe schrijf je ${value} binair?`, en: `How do you write ${value} in binary?` }, same(bin(value)), near.map((candidate) => same(bin(candidate))));
      }
      if (kind === 2) {
        return vraag(key, index, "informatica", { nl: `Hoeveel is 0x${hex(value)} in het decimaal?`, en: `What's 0x${hex(value)} in decimal?` }, same(String(value)), [...near, Number.parseInt(hex(value), 10)].filter((candidate) => Number.isFinite(candidate)).map((candidate) => same(String(candidate))));
      }
      return vraag(key, index, "informatica", { nl: `Hoe schrijf je ${value} hexadecimaal?`, en: `How do you write ${value} in hex?` }, same(`0x${hex(value)}`), near.map((candidate) => same(`0x${hex(candidate)}`)));
    },
  };
}

export const binDec = talstelsel(0);
export const decBin = talstelsel(1);
export const hexDec = talstelsel(2);
export const decHex = talstelsel(3);
