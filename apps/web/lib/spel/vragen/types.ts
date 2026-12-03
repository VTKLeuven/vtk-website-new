import type { SpelTopic } from "../topics";

/**
 * Eén quizvraag. Per taal: eerst de vraag, dan het juiste antwoord, dan drie
 * foute. De server schudt de mogelijkheden per dag (`daily.ts`).
 */
export type Vraag = {
  id: string;
  topic: SpelTopic;
  nl: [string, string, string, string, string];
  en: [string, string, string, string, string];
  why?: { nl: string; en: string };
};

/**
 * Een categorie vragen: een handgeschreven bank, of een generator die uit een
 * tabel of een formule vragen maakt. `get(i)` geeft voor dezelfde `i` altijd
 * dezelfde vraag, met id `g:<key>:<i>`, zodat een quiz die loopt zijn vragen kan
 * terugvinden. **Een generator verandert daarom nooit nog van volgorde**: een
 * nieuwe rij komt achteraan in de tabel, een nieuwe vorm wordt een nieuwe
 * categorie.
 */
export type Categorie = {
  key: string;
  size: number;
  get: (index: number) => Vraag;
};

type Texts = { nl: string; en: string };

/** Een getal zoals het in elke taal geschreven wordt: 2,5 en 2.5, 10 000 en 10,000. */
export function num(value: number, locale: "nl" | "en", digits = 3): string {
  const rounded = Number(value.toPrecision(12));
  return new Intl.NumberFormat(locale === "nl" ? "nl-BE" : "en-GB", {
    maximumFractionDigits: digits,
    useGrouping: Math.abs(rounded) >= 10_000,
  }).format(rounded);
}

/**
 * Maakt een generatorvraag. `answer` en `wrong` zijn per taal; van `wrong` worden
 * de eerste drie genomen die verschillen van het antwoord en van elkaar. Er
 * moeten er dus genoeg zijn: een generator die er te weinig geeft, is een fout,
 * en de test (`spelQuiz.test.ts`) loopt alle vragen af.
 */
export function vraag(
  key: string,
  index: number,
  topic: SpelTopic,
  question: Texts,
  answer: Texts,
  wrong: Texts[],
  why?: Texts,
): Vraag {
  const pick = (lang: "nl" | "en") => {
    const seen = new Set([answer[lang]]);
    const out: string[] = [];
    for (const option of wrong) {
      const text = option[lang];
      if (seen.has(text)) continue;
      seen.add(text);
      out.push(text);
      if (out.length === 3) break;
    }
    if (out.length < 3) throw new Error(`Te weinig foute antwoorden in g:${key}:${index}`);
    return out;
  };
  const [n1, n2, n3] = pick("nl");
  const [e1, e2, e3] = pick("en");
  return {
    id: `g:${key}:${index}`,
    topic,
    nl: [question.nl, answer.nl, n1, n2, n3],
    en: [question.en, answer.en, e1, e2, e3],
    ...(why ? { why } : {}),
  };
}

/** Dezelfde tekst in beide talen. */
export const same = (text: string): Texts => ({ nl: text, en: text });

/** Een getal als antwoord, in beide talen geschreven, met een eenheid erachter. */
export const numText = (value: number, unit = "", digits = 3): Texts => ({
  nl: `${num(value, "nl", digits)}${unit}`,
  en: `${num(value, "en", digits)}${unit}`,
});

/**
 * Foute getallen dicht bij het juiste: de fouten die je maakt als je een factor
 * of een teken vergeet. Gefilterd en uniek gemaakt door `vraag`.
 */
export function nearby(value: number, steps: number[]): number[] {
  return steps.map((step) => value + step).filter((candidate) => candidate !== value);
}

/** Splitst een index over een raster van dimensies: `grid(17, [3, 4])` = `[1, 1]`. */
export function grid(index: number, sizes: number[]): number[] {
  const out: number[] = [];
  let rest = index;
  for (let position = sizes.length - 1; position >= 0; position -= 1) {
    out[position] = rest % sizes[position];
    rest = Math.floor(rest / sizes[position]);
  }
  return out;
}

export function product(sizes: number[]): number {
  return sizes.reduce((total, size) => total * size, 1);
}
