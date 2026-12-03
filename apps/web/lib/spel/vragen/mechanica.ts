import { grid, numText, product, vraag, type Categorie } from "./types";

const TANDEN = [10, 12, 15, 16, 20, 24, 25, 30, 32, 36, 40, 45, 48, 50, 60, 64, 72, 80, 90, 96, 100, 120];
const TOEREN = [60, 120, 240, 300, 600, 900, 1200, 1500, 1800, 2400, 3000, 3600];

/** Tandwielen: enkel combinaties waar het toerental een geheel getal blijft. */
const OVERBRENGINGEN: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  for (const driver of TANDEN) {
    for (const driven of TANDEN) {
      if (driver === driven) continue;
      for (const rpm of TOEREN) {
        if ((rpm * driver) % driven === 0) out.push([driver, driven, rpm]);
      }
    }
  }
  return out;
})();

/** Een vaste, verspreide greep: anders zou dit ene soort vraag elke dag terugkomen. */
const TANDWIEL_AANTAL = 700;
const TANDWIEL_STAP = Math.max(1, Math.floor(OVERBRENGINGEN.length / TANDWIEL_AANTAL));

export const tandwielen: Categorie = {
  key: "tandwiel",
  size: Math.min(TANDWIEL_AANTAL, OVERBRENGINGEN.length),
  get(index) {
    const [driver, driven, rpm] = OVERBRENGINGEN[index * TANDWIEL_STAP];
    const out = (rpm * driver) / driven;
    return vraag(
      "tandwiel",
      index,
      "werktuigkunde",
      {
        nl: `Een tandwiel met ${driver} tanden draait ${rpm} tpm en drijft er een met ${driven} tanden aan. Hoe snel draait dat?`,
        en: `A ${driver}-tooth gear turns at ${rpm} rpm and drives a ${driven}-tooth gear. How fast does that one turn?`,
      },
      numText(out, " tpm", 1),
      [(rpm * driven) / driver, rpm, out * 2, out / 2, rpm - out].map((value) => numText(Math.round(value * 10) / 10, " tpm", 1)),
      { nl: "Minder tanden aan de uitgang, sneller draaien.", en: "Fewer teeth on the output means faster." },
    );
  },
};

/** Moment = kracht × arm. */
export const moment: Categorie = {
  key: "moment",
  size: product([20, 15]),
  get(index) {
    const [f0, r0] = grid(index, [20, 15]);
    const force = (f0 + 1) * 10;
    const arm = Math.round((r0 + 1) * 0.1 * 100) / 100;
    const right = Math.round(force * arm * 100) / 100;
    return vraag(
      "moment",
      index,
      "werktuigkunde",
      {
        nl: `Je hangt met ${force} N aan een moersleutel van ${numText(arm).nl} m. Welk moment zet je?`,
        en: `You pull with ${force} N on a ${numText(arm).en} m wrench. What torque is that?`,
      },
      numText(right, " N·m"),
      [force / arm, force + arm, right * 10, right / 10, right * 2].map((value) => numText(Math.round(value * 100) / 100, " N·m")),
    );
  },
};

/** Kinetische energie ½mv². */
export const kinetisch: Categorie = {
  key: "kinetisch",
  size: product([20, 20]),
  get(index) {
    const [m0, v0] = grid(index, [20, 20]);
    const mass = (m0 + 1) * 2;
    const speed = v0 + 1;
    const right = (mass * speed * speed) / 2;
    return vraag(
      "kinetisch",
      index,
      "fysica",
      { nl: `Hoeveel kinetische energie heeft ${mass} kg aan ${speed} m/s?`, en: `How much kinetic energy does ${mass} kg at ${speed} m/s have?` },
      numText(right, " J"),
      [mass * speed * speed, mass * speed, (mass * speed) / 2, right + mass, right * 4].map((value) => numText(value, " J")),
      { nl: "½·m·v², vergeet het halfje niet.", en: "½·m·v², don't forget the half." },
    );
  },
};

const TOESTELLEN: [string, string, number][] = [
  ["een waterkoker", "a kettle", 2000],
  ["een laptop", "a laptop", 60],
  ["een gamepc", "a gaming PC", 500],
  ["een microgolfoven", "a microwave", 800],
  ["een föhn", "a hair dryer", 1800],
  ["een koelkast", "a fridge", 150],
  ["een elektrisch vuurtje", "an electric heater", 2500],
  ["een strijkijzer", "an iron", 2200],
  ["een tv", "a TV", 100],
  ["een ledlamp", "an LED bulb", 10],
  ["een wasmachine", "a washing machine", 1000],
  ["een stofzuiger", "a vacuum cleaner", 700],
];

/** Energie van een toestel: vermogen × tijd, in kWh. */
export const energie: Categorie = {
  key: "energie",
  size: product([TOESTELLEN.length, 16]),
  get(index) {
    const [t0, h0] = grid(index, [TOESTELLEN.length, 16]);
    const [nl, en, watt] = TOESTELLEN[t0];
    const hours = (h0 + 1) * 0.5;
    const right = Math.round(((watt * hours) / 1000) * 1000) / 1000;
    return vraag(
      "energie",
      index,
      "elektro",
      {
        nl: `Op kot staat ${nl} van ${watt} W ${numText(hours).nl} uur aan. Hoeveel kWh is dat?`,
        en: `Back at your student house, ${en} of ${watt} W runs for ${numText(hours).en} hours. How many kWh is that?`,
      },
      numText(right, " kWh"),
      [watt * hours, right * 10, right / 10, watt / hours / 1000, right * 60].map((value) => numText(Math.round(value * 1000) / 1000, " kWh")),
    );
  },
};

/** Hydrostatische druk ρ·g·h in water, met g = 9,81. */
export const hydrostatisch: Categorie = {
  key: "hydro",
  size: 100,
  get(index) {
    const depth = index + 1;
    const right = Math.round(1000 * 9.81 * depth) / 1000;
    return vraag(
      "hydro",
      index,
      "werktuigkunde",
      {
        nl: `Hoeveel overdruk voel je ${depth} m onder water? Neem ρ = 1000 kg/m³ en g = 9,81 m/s².`,
        en: `How much gauge pressure do you feel ${depth} m under water? Take ρ = 1000 kg/m³ and g = 9.81 m/s².`,
      },
      numText(right, " kPa", 2),
      [right * 10, right / 10, depth * 1000, right + 101.325, depth].map((value) => numText(Math.round(value * 100) / 100, " kPa", 2)),
    );
  },
};

/** Vrije val: snelheid en afgelegde weg, met g = 10 voor het hoofdrekenen. */
export const vrijeVal: Categorie = {
  key: "val",
  size: product([2, 12]),
  get(index) {
    const [kind, t0] = grid(index, [2, 12]);
    const time = t0 + 1;
    if (kind === 0) {
      return vraag(
        "val",
        index,
        "fysica",
        { nl: `Je laat je gsm vallen uit stilstand. Hoe snel gaat hij na ${time} s? (g = 10 m/s², geen lucht)`, en: `You drop your phone from rest. How fast is it after ${time} s? (g = 10 m/s², no air)` },
        numText(10 * time, " m/s"),
        [5 * time, 5 * time * time, 10 * time * time, 10 * time + 10, 10 * time + 5, 20 * time].map((value) => numText(value, " m/s")),
      );
    }
    return vraag(
      "val",
      index,
      "fysica",
      { nl: `Een steen valt ${time} s uit stilstand. Hoe ver is hij gevallen? (g = 10 m/s², geen lucht)`, en: `A stone falls for ${time} s from rest. How far has it fallen? (g = 10 m/s², no air)` },
      numText(5 * time * time, " m"),
      [10 * time, 10 * time * time, 5 * time, 5 * time * time + 5, 5 * time * time + 10, 20 * time * time].map((value) => numText(value, " m")),
      { nl: "s = ½·g·t².", en: "s = ½·g·t²." },
    );
  },
};

/** Gemiddelde snelheid: afstand en tijd, op de fiets naar campus. */
export const gemiddeld: Categorie = {
  key: "gemiddeld",
  size: product([10, 8]),
  get(index) {
    const [d0, t0] = grid(index, [10, 8]);
    const km = (d0 + 1) * 3;
    const minutes = [10, 12, 15, 20, 30, 36, 45, 60][t0];
    const kmh = Math.round(((km * 60) / minutes) * 10) / 10;
    return vraag(
      "gemiddeld",
      index,
      "fysica",
      { nl: `Je fietst ${km} km in ${minutes} minuten. Hoe snel ging je gemiddeld?`, en: `You cycle ${km} km in ${minutes} minutes. What was your average speed?` },
      numText(kmh, " km/h", 1),
      [km / minutes, (km * minutes) / 60, kmh * 2, kmh / 2, kmh + 5].map((value) => numText(Math.round(value * 10) / 10, " km/h", 1)),
    );
  },
};
