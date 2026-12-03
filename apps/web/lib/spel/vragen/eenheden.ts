import { grid, nearby, num, numText, product, same, vraag, type Categorie } from "./types";

/** De SI-voorvoegsels, van klein naar groot. Ronna en quetta zijn er sinds 2022. */
const PREFIXEN: [string, string, number][] = [
  ["quecto", "q", -30], ["ronto", "r", -27], ["yocto", "y", -24], ["zepto", "z", -21],
  ["atto", "a", -18], ["femto", "f", -15], ["pico", "p", -12], ["nano", "n", -9],
  ["micro", "µ", -6], ["milli", "m", -3], ["centi", "c", -2], ["deci", "d", -1],
  ["deca", "da", 1], ["hecto", "h", 2], ["kilo", "k", 3], ["mega", "M", 6],
  ["giga", "G", 9], ["tera", "T", 12], ["peta", "P", 15], ["exa", "E", 18],
  ["zetta", "Z", 21], ["yotta", "Y", 24], ["ronna", "R", 27], ["quetta", "Q", 30],
];

const SUPER: Record<string, string> = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
const power = (exponent: number) => `10${String(exponent).replace(/./g, (char) => SUPER[char] ?? char)}`;

/** "Hoeveel is 1 giga?" en "Welk voorvoegsel is 10⁻⁹?" */
export const prefixen: Categorie = {
  key: "prefix",
  size: PREFIXEN.length * 2,
  get(index) {
    const [name, symbol, exponent] = PREFIXEN[index % PREFIXEN.length];
    const near = PREFIXEN.filter(([, , other]) => other !== exponent).sort(
      (a, b) => Math.abs(a[2] - exponent) - Math.abs(b[2] - exponent),
    );
    if (index < PREFIXEN.length) {
      return vraag(
        "prefix",
        index,
        "fysica",
        { nl: `Voor hoeveel staat ${name} (${symbol})?`, en: `What does ${name} (${symbol}) stand for?` },
        same(power(exponent)),
        [power(-exponent), ...near.map(([, , other]) => power(other))].map(same),
      );
    }
    return vraag(
      "prefix",
      index,
      "fysica",
      { nl: `Welk voorvoegsel is ${power(exponent)}?`, en: `Which prefix is ${power(exponent)}?` },
      same(`${name} (${symbol})`),
      near.map(([other, otherSymbol]) => same(`${other} (${otherSymbol})`)),
    );
  },
};

/** Grootheid, SI-eenheid, en de eenheid in basiseenheden. */
const EENHEDEN: [string, string, string, string][] = [
  ["kracht", "force", "newton (N)", "kg·m/s²"],
  ["energie", "energy", "joule (J)", "kg·m²/s²"],
  ["vermogen", "power", "watt (W)", "kg·m²/s³"],
  ["druk", "pressure", "pascal (Pa)", "kg/(m·s²)"],
  ["frequentie", "frequency", "hertz (Hz)", "1/s"],
  ["elektrische lading", "electric charge", "coulomb (C)", "A·s"],
  ["elektrische spanning", "voltage", "volt (V)", "kg·m²/(s³·A)"],
  ["elektrische weerstand", "electrical resistance", "ohm (Ω)", "kg·m²/(s³·A²)"],
  ["capaciteit", "capacitance", "farad (F)", "s⁴·A²/(kg·m²)"],
  ["inductantie", "inductance", "henry (H)", "kg·m²/(s²·A²)"],
  ["magnetische flux", "magnetic flux", "weber (Wb)", "kg·m²/(s²·A)"],
  ["magnetische fluxdichtheid", "magnetic flux density", "tesla (T)", "kg/(s²·A)"],
  ["geleidbaarheid", "conductance", "siemens (S)", "s³·A²/(kg·m²)"],
  ["temperatuur", "temperature", "kelvin (K)", "K"],
  ["stofhoeveelheid", "amount of substance", "mol (mol)", "mol"],
  ["lichtsterkte", "luminous intensity", "candela (cd)", "cd"],
  ["lichtstroom", "luminous flux", "lumen (lm)", "cd·sr"],
  ["verlichtingssterkte", "illuminance", "lux (lx)", "cd·sr/m²"],
  ["radioactiviteit", "radioactivity", "becquerel (Bq)", "1/s"],
  ["geabsorbeerde dosis", "absorbed dose", "gray (Gy)", "m²/s²"],
  ["equivalente dosis", "equivalent dose", "sievert (Sv)", "m²/s²"],
  ["stroomsterkte", "electric current", "ampère (A)", "A"],
  ["massa", "mass", "kilogram (kg)", "kg"],
  ["tijd", "time", "seconde (s)", "s"],
  ["lengte", "length", "meter (m)", "m"],
  ["vlakke hoek", "plane angle", "radiaal (rad)", "m/m"],
  ["katalytische activiteit", "catalytic activity", "katal (kat)", "mol/s"],
];

const en = (unit: string) => unit.replace("ampère", "ampere").replace("seconde", "second").replace("radiaal", "radian");

/** "In welke eenheid meet je druk?" en "Welke grootheid meet je in tesla?" */
export const eenheden: Categorie = {
  key: "eenheid",
  size: EENHEDEN.length * 2,
  get(index) {
    const row = index % EENHEDEN.length;
    const [nl, english, unit] = EENHEDEN[row];
    const rest = EENHEDEN.filter((_, other) => other !== row);
    const shift = (list: typeof EENHEDEN) => [...list.slice(row % list.length), ...list.slice(0, row % list.length)];
    if (index < EENHEDEN.length) {
      return vraag(
        "eenheid",
        index,
        "fysica",
        { nl: `Wat is de SI-eenheid van ${nl}?`, en: `What's the SI unit of ${english}?` },
        { nl: unit, en: en(unit) },
        shift(rest).map(([, , other]) => ({ nl: other, en: en(other) })),
      );
    }
    return vraag(
      "eenheid",
      index,
      "fysica",
      { nl: `Wat meet je in ${unit.split(" ")[0]}?`, en: `What do you measure in ${en(unit).split(" ")[0]}?` },
      { nl: nl.charAt(0).toUpperCase() + nl.slice(1), en: english.charAt(0).toUpperCase() + english.slice(1) },
      shift(rest).map(([otherNl, otherEn]) => ({
        nl: otherNl.charAt(0).toUpperCase() + otherNl.slice(1),
        en: otherEn.charAt(0).toUpperCase() + otherEn.slice(1),
      })),
    );
  },
};

/** Eenheden die naar iemand genoemd zijn. */
const NAAMGEVERS: [string, string][] = [
  ["newton", "Isaac Newton"], ["pascal", "Blaise Pascal"], ["watt", "James Watt"], ["joule", "James Prescott Joule"],
  ["hertz", "Heinrich Hertz"], ["coulomb", "Charles-Augustin de Coulomb"], ["volt", "Alessandro Volta"],
  ["ohm", "Georg Ohm"], ["farad", "Michael Faraday"], ["henry", "Joseph Henry"], ["weber", "Wilhelm Weber"],
  ["tesla", "Nikola Tesla"], ["siemens", "Werner von Siemens"], ["kelvin", "Lord Kelvin"],
  ["ampère", "André-Marie Ampère"], ["becquerel", "Henri Becquerel"], ["gray", "Louis Harold Gray"],
  ["sievert", "Rolf Sievert"], ["celsius", "Anders Celsius"],
];

export const naamgevers: Categorie = {
  key: "naamgever",
  size: NAAMGEVERS.length,
  get(index) {
    const [unit, person] = NAAMGEVERS[index];
    const rest = [...NAAMGEVERS.slice(index + 1), ...NAAMGEVERS.slice(0, index)];
    return vraag(
      "naamgever",
      index,
      "geschiedenis",
      { nl: `Naar wie is de ${unit} genoemd?`, en: `Who is the ${en(unit)} named after?` },
      same(person),
      rest.map(([, other]) => same(other)),
    );
  },
};

/** km/h naar m/s en terug: altijd veelvouden van 3,6 zodat het mooi uitkomt. */
export const snelheid: Categorie = {
  key: "kmh",
  size: 80,
  get(index) {
    const ms = (index % 40) + 1;
    const kmh = Math.round(ms * 3.6 * 10) / 10;
    if (index < 40) {
      return vraag(
        "kmh",
        index,
        "fysica",
        { nl: `Hoeveel m/s is ${num(kmh, "nl")} km/h?`, en: `How many m/s is ${num(kmh, "en")} km/h?` },
        numText(ms, " m/s"),
        [ms * 3.6, ms / 2, ms * 2, ms + 1, ms * 10].map((value) => numText(Math.round(value * 10) / 10, " m/s")),
        { nl: "Delen door 3,6. Altijd.", en: "Divide by 3.6. Always." },
      );
    }
    return vraag(
      "kmh",
      index,
      "fysica",
      { nl: `Hoeveel km/h is ${ms} m/s?`, en: `How many km/h is ${ms} m/s?` },
      numText(kmh, " km/h"),
      [ms / 3.6, kmh * 2, ms * 3, kmh + 3.6, ms * 60].map((value) => numText(Math.round(value * 10) / 10, " km/h")),
      { nl: "Maal 3,6.", en: "Times 3.6." },
    );
  },
};

/** Celsius naar kelvin en terug, per 5 graden van −100 °C tot 300 °C. */
export const kelvin: Categorie = {
  key: "kelvin",
  size: 162,
  get(index) {
    const celsius = -100 + (index % 81) * 5;
    const k = Math.round((celsius + 273.15) * 100) / 100;
    if (index < 81) {
      return vraag(
        "kelvin",
        index,
        "fysica",
        { nl: `Hoeveel kelvin is ${num(celsius, "nl")} °C?`, en: `How many kelvin is ${num(celsius, "en")} °C?` },
        numText(k, " K", 2),
        [celsius - 273.15, k + 100, k - 10, celsius + 237.15, celsius + 373.15].map((value) => numText(Math.round(value * 100) / 100, " K", 2)),
      );
    }
    return vraag(
      "kelvin",
      index,
      "fysica",
      { nl: `Hoeveel °C is ${num(k, "nl", 2)} K?`, en: `How many °C is ${num(k, "en", 2)} K?` },
      numText(celsius, " °C"),
      [k + 273.15, celsius + 10, celsius - 10, celsius + 100, -celsius - 1].map((value) => numText(Math.round(value * 100) / 100, " °C", 2)),
    );
  },
};

/** Energie: kWh naar MJ en terug. */
export const kwh: Categorie = {
  key: "kwh",
  size: 100,
  get(index) {
    const kwhValue = (index % 50) + 1;
    const mj = Math.round(kwhValue * 3.6 * 10) / 10;
    if (index < 50) {
      return vraag(
        "kwh",
        index,
        "fysica",
        { nl: `Hoeveel MJ is ${kwhValue} kWh?`, en: `How many MJ is ${kwhValue} kWh?` },
        numText(mj, " MJ"),
        [kwhValue * 3.6 * 1000, kwhValue / 3.6, kwhValue * 36, kwhValue * 1, kwhValue * 60].map((value) => numText(Math.round(value * 10) / 10, " MJ")),
        { nl: "1 kWh = 1000 W × 3600 s = 3,6 MJ.", en: "1 kWh = 1000 W × 3600 s = 3.6 MJ." },
      );
    }
    return vraag(
      "kwh",
      index,
      "fysica",
      { nl: `Hoeveel kWh is ${num(mj, "nl")} MJ?`, en: `How many kWh is ${num(mj, "en")} MJ?` },
      numText(kwhValue, " kWh"),
      [mj * 3.6, kwhValue * 10, kwhValue + 1, kwhValue * 2, kwhValue / 2].map((value) => numText(Math.round(value * 10) / 10, " kWh")),
    );
  },
};

/** Druk: bar, kPa en atmosfeer door elkaar. */
export const druk: Categorie = {
  key: "druk",
  size: 120,
  get(index) {
    const [kind, step] = grid(index, [3, 40]);
    const bar = Math.round((step + 1) * 0.5 * 10) / 10;
    if (kind === 0) {
      return vraag(
        "druk",
        index,
        "fysica",
        { nl: `Hoeveel kPa is ${num(bar, "nl")} bar?`, en: `How many kPa is ${num(bar, "en")} bar?` },
        numText(bar * 100, " kPa"),
        [bar * 10, bar * 1000, bar * 101.325, bar * 100 + 10, bar * 1].map((value) => numText(Math.round(value * 10) / 10, " kPa")),
        { nl: "1 bar = 100 kPa, net iets minder dan 1 atmosfeer.", en: "1 bar = 100 kPa, just under 1 atmosphere." },
      );
    }
    if (kind === 1) {
      return vraag(
        "druk",
        index,
        "fysica",
        { nl: `Hoeveel bar is ${num(bar * 100, "nl")} kPa?`, en: `How many bar is ${num(bar * 100, "en")} kPa?` },
        numText(bar, " bar"),
        [bar * 10, bar / 10, bar * 100, bar + 1, bar * 2].map((value) => numText(Math.round(value * 100) / 100, " bar", 2)),
      );
    }
    return vraag(
      "druk",
      index,
      "fysica",
      { nl: `Hoeveel Pa is ${num(bar, "nl")} bar?`, en: `How many Pa is ${num(bar, "en")} bar?` },
      numText(bar * 100_000, " Pa"),
      [bar * 10_000, bar * 1_000_000, bar * 1000, bar * 101_325].map((value) => numText(Math.round(value), " Pa", 0)),
    );
  },
};

/** Volume: liter, m³ en cm³. */
export const volume: Categorie = {
  key: "volume",
  size: 150,
  get(index) {
    const [kind, step] = grid(index, [3, 50]);
    const liter = (step + 1) * 2;
    if (kind === 0) {
      return vraag(
        "volume",
        index,
        "fysica",
        { nl: `Hoeveel cm³ is ${liter} liter?`, en: `How many cm³ is ${liter} litres?` },
        numText(liter * 1000, " cm³"),
        [liter * 100, liter * 10, liter * 1_000_000, liter * 10_000].map((value) => numText(value, " cm³", 0)),
      );
    }
    if (kind === 1) {
      return vraag(
        "volume",
        index,
        "fysica",
        { nl: `Hoeveel m³ is ${liter * 100} liter?`, en: `How many m³ is ${liter * 100} litres?` },
        numText(liter / 10, " m³"),
        [liter * 100, liter, liter / 100, liter * 10].map((value) => numText(value, " m³")),
        { nl: "1 m³ = 1000 liter.", en: "1 m³ = 1000 litres." },
      );
    }
    return vraag(
      "volume",
      index,
      "fysica",
      { nl: `Hoeveel liter is ${liter} dm³?`, en: `How many litres is ${liter} dm³?` },
      numText(liter, " l"),
      [liter * 10, liter / 10, liter * 1000, liter / 1000].map((value) => numText(value, " l")),
      { nl: "Een liter is precies een kubieke decimeter.", en: "A litre is exactly one cubic decimetre." },
    );
  },
};

/** Tijd in seconden: rekenen met uren, dagen en weken van de blok. */
export const tijd: Categorie = {
  key: "tijd",
  size: product([2, 48]),
  get(index) {
    const [kind, step] = grid(index, [2, 48]);
    const hours = step + 1;
    if (kind === 0) {
      return vraag(
        "tijd",
        index,
        "fysica",
        { nl: `Hoeveel seconden zitten er in ${hours} uur?`, en: `How many seconds are there in ${hours} hours?` },
        numText(hours * 3600, " s", 0),
        [hours * 60, hours * 360, hours * 3000, hours * 36_000].map((value) => numText(value, " s", 0)),
      );
    }
    return vraag(
      "tijd",
      index,
      "fysica",
      { nl: `Je blokt ${hours} kwartiertjes. Hoeveel minuten is dat?`, en: `You study for ${hours} quarter hours. How many minutes is that?` },
      numText(hours * 15, " min", 0),
      nearby(hours * 15, [15, -15, hours * 10, 30]).map((value) => numText(value, " min", 0)),
    );
  },
};
