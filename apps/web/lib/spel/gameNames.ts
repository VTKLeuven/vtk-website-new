import type { AppGameKey } from "@/lib/app-api/contract";

/**
 * De namen van de spelletjes, voor de admin. De app heeft haar eigen namen
 * (`src/spel/games.ts` in vtk-app); deze moeten enkel herkenbaar zijn voor wie de
 * rotatie instelt. Een `Record` over alle sleutels: een nieuw spel in het
 * contract zonder naam hier, faalt de typecheck.
 */
export const GAME_NAMES: Record<AppGameKey, { nl: string; en: string }> = {
  rekenen: { nl: "Hoofdrekenen", en: "Mental maths" },
  eenheden: { nl: "Eenheden", en: "Units" },
  poorten: { nl: "Logica", en: "Logic" },
  binair: { nl: "Binair", en: "Binary" },
  elementen: { nl: "Elementen", en: "Elements" },
  grafiek: { nl: "Grafieken", en: "Graphs" },
  tandwielen: { nl: "Tandwielen", en: "Gears" },
  hefboom: { nl: "Hefboom", en: "Lever" },
  kraan: { nl: "Torenkraan", en: "Tower crane" },
  sorteerband: { nl: "Sorteerband", en: "Conveyor" },
  schatten: { nl: "Hoger of lager", en: "Higher or lower" },
  relais: { nl: "Relais", en: "Relay" },
  leidingen: { nl: "Leidingen", en: "Pipes" },
  zekeringen: { nl: "Zekeringkast", en: "Fuse box" },
  magazijn: { nl: "Magazijn", en: "Warehouse" },
  netwerk: { nl: "Vervangweerstand", en: "Equivalent resistance" },
  afgeleiden: { nl: "Afgeleiden", en: "Derivatives" },
  matrix: { nl: "Determinant", en: "Determinant" },
  complex: { nl: "Complexe getallen", en: "Complex numbers" },
  reeksen: { nl: "Wat komt erna?", en: "What comes next?" },
  reacties: { nl: "Reacties", en: "Reactions" },
  katrol: { nl: "Takel", en: "Pulleys" },
  draaien: { nl: "Draaien", en: "Rotations" },
  geheugen: { nl: "Geheugenchip", en: "Memory chip" },
  blijde: { nl: "Blijde", en: "Trebuchet" },
  binairo: { nl: "Binaire puzzel", en: "Binary puzzle" },
  laser: { nl: "Laser", en: "Laser" },
  robot: { nl: "Robot", en: "Robot" },
  si: { nl: "SI-eenheden", en: "SI units" },
  stopwatch: { nl: "Stopwatch", en: "Stopwatch" },
  robotica: { nl: "Robotdokter", en: "Robot doctor" },
};
