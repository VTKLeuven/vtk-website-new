import { seededRandom, hashString } from "../random";
import { same, vraag, type Categorie } from "./types";

/**
 * Het periodiek systeem, tot radon plus de bekende zware. Het atoomnummer is de
 * plaats in deze lijst plus één, behalve voor de vier achteraan (die hebben het
 * zelf). Nooit iets tussenvoegen: de index is de id van de vraag.
 */
const BASIS: [string, string, string][] = [
  ["H", "waterstof", "hydrogen"], ["He", "helium", "helium"], ["Li", "lithium", "lithium"],
  ["Be", "beryllium", "beryllium"], ["B", "boor", "boron"], ["C", "koolstof", "carbon"],
  ["N", "stikstof", "nitrogen"], ["O", "zuurstof", "oxygen"], ["F", "fluor", "fluorine"],
  ["Ne", "neon", "neon"], ["Na", "natrium", "sodium"], ["Mg", "magnesium", "magnesium"],
  ["Al", "aluminium", "aluminium"], ["Si", "silicium", "silicon"], ["P", "fosfor", "phosphorus"],
  ["S", "zwavel", "sulfur"], ["Cl", "chloor", "chlorine"], ["Ar", "argon", "argon"],
  ["K", "kalium", "potassium"], ["Ca", "calcium", "calcium"], ["Sc", "scandium", "scandium"],
  ["Ti", "titaan", "titanium"], ["V", "vanadium", "vanadium"], ["Cr", "chroom", "chromium"],
  ["Mn", "mangaan", "manganese"], ["Fe", "ijzer", "iron"], ["Co", "kobalt", "cobalt"],
  ["Ni", "nikkel", "nickel"], ["Cu", "koper", "copper"], ["Zn", "zink", "zinc"],
  ["Ga", "gallium", "gallium"], ["Ge", "germanium", "germanium"], ["As", "arseen", "arsenic"],
  ["Se", "seleen", "selenium"], ["Br", "broom", "bromine"], ["Kr", "krypton", "krypton"],
  ["Rb", "rubidium", "rubidium"], ["Sr", "strontium", "strontium"], ["Y", "yttrium", "yttrium"],
  ["Zr", "zirkonium", "zirconium"], ["Nb", "niobium", "niobium"], ["Mo", "molybdeen", "molybdenum"],
  ["Tc", "technetium", "technetium"], ["Ru", "ruthenium", "ruthenium"], ["Rh", "rodium", "rhodium"],
  ["Pd", "palladium", "palladium"], ["Ag", "zilver", "silver"], ["Cd", "cadmium", "cadmium"],
  ["In", "indium", "indium"], ["Sn", "tin", "tin"], ["Sb", "antimoon", "antimony"],
  ["Te", "telluur", "tellurium"], ["I", "jood", "iodine"], ["Xe", "xenon", "xenon"],
  ["Cs", "cesium", "caesium"], ["Ba", "barium", "barium"], ["La", "lanthaan", "lanthanum"],
  ["Ce", "cerium", "cerium"], ["Pr", "praseodymium", "praseodymium"], ["Nd", "neodymium", "neodymium"],
  ["Pm", "promethium", "promethium"], ["Sm", "samarium", "samarium"], ["Eu", "europium", "europium"],
  ["Gd", "gadolinium", "gadolinium"], ["Tb", "terbium", "terbium"], ["Dy", "dysprosium", "dysprosium"],
  ["Ho", "holmium", "holmium"], ["Er", "erbium", "erbium"], ["Tm", "thulium", "thulium"],
  ["Yb", "ytterbium", "ytterbium"], ["Lu", "lutetium", "lutetium"], ["Hf", "hafnium", "hafnium"],
  ["Ta", "tantaal", "tantalum"], ["W", "wolfraam", "tungsten"], ["Re", "renium", "rhenium"],
  ["Os", "osmium", "osmium"], ["Ir", "iridium", "iridium"], ["Pt", "platina", "platinum"],
  ["Au", "goud", "gold"], ["Hg", "kwik", "mercury"], ["Tl", "thallium", "thallium"],
  ["Pb", "lood", "lead"], ["Bi", "bismut", "bismuth"], ["Po", "polonium", "polonium"],
  ["At", "astaat", "astatine"], ["Rn", "radon", "radon"],
];

/** Achteraan, met hun eigen atoomnummer. */
const ZWAAR: [string, string, string, number][] = [
  ["Ra", "radium", "radium", 88],
  ["Th", "thorium", "thorium", 90],
  ["U", "uraan", "uranium", 92],
  ["Pu", "plutonium", "plutonium", 94],
];

export type Element = { symbol: string; nl: string; en: string; z: number };

export const ELEMENTEN: Element[] = [
  ...BASIS.map(([symbol, nl, en], index) => ({ symbol, nl, en, z: index + 1 })),
  ...ZWAAR.map(([symbol, nl, en, z]) => ({ symbol, nl, en, z })),
];

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Andere elementen als foute antwoorden: eerst die met dezelfde beginletter, dan willekeurig. */
function others(element: Element, seed: string): Element[] {
  const random = seededRandom(hashString(seed));
  const alike = ELEMENTEN.filter((other) => other !== element && other.symbol[0] === element.symbol[0]);
  const rest = ELEMENTEN.filter((other) => other !== element && !alike.includes(other));
  const mix = (list: Element[]) => [...list].sort(() => random() - 0.5);
  return [...mix(alike), ...mix(rest)];
}

/** "Wat is het symbool van ijzer?" */
export const elementSymbool: Categorie = {
  key: "el-symbool",
  size: ELEMENTEN.length,
  get(index) {
    const element = ELEMENTEN[index];
    // Ook symbolen die niet bestaan maar logisch klinken: "Ij" voor ijzer.
    const fake = [
      cap(element.nl.slice(0, 2)),
      cap(element.en.slice(0, 2)),
      element.nl.charAt(0).toUpperCase() + element.nl.charAt(element.nl.length - 1),
    ].filter((candidate) => !ELEMENTEN.some((other) => other.symbol === candidate && other === element));
    const wrong = [...fake, ...others(element, `sym${index}`).map((other) => other.symbol)].map(same);
    return vraag(
      "el-symbool",
      index,
      "chemie",
      { nl: `Wat is het symbool van ${element.nl}?`, en: `What's the symbol for ${element.en}?` },
      same(element.symbol),
      wrong,
    );
  },
};

/** "Welk element is Fe?" */
export const elementNaam: Categorie = {
  key: "el-naam",
  size: ELEMENTEN.length,
  get(index) {
    const element = ELEMENTEN[index];
    const wrong = others(element, `naam${index}`).map((other) => ({ nl: cap(other.nl), en: cap(other.en) }));
    return vraag(
      "el-naam",
      index,
      "chemie",
      { nl: `Welk element heeft symbool ${element.symbol}?`, en: `Which element has the symbol ${element.symbol}?` },
      { nl: cap(element.nl), en: cap(element.en) },
      wrong,
    );
  },
};

/** "Welk atoomnummer heeft zuurstof?" */
export const elementNummer: Categorie = {
  key: "el-nummer",
  size: ELEMENTEN.length,
  get(index) {
    const element = ELEMENTEN[index];
    const steps = [1, -1, 2, -2, 10, -10, 3];
    const wrong = steps
      .map((step) => element.z + step)
      .filter((z) => z > 0)
      .map((z) => same(String(z)));
    return vraag(
      "el-nummer",
      index,
      "chemie",
      { nl: `Welk atoomnummer heeft ${element.nl}?`, en: `What's the atomic number of ${element.en}?` },
      same(String(element.z)),
      wrong,
    );
  },
};
