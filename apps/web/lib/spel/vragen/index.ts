import { QUIZVRAGEN } from "../quizvragen";
import { hashString, seededRandom, shuffled } from "../random";
import { formules, molaireMassa, ph } from "./chemie";
import {
  druk,
  eenheden,
  kelvin,
  kwh,
  naamgevers,
  prefixen,
  snelheid,
  tijd,
  volume,
} from "./eenheden";
import { elementNaam, elementNummer, elementSymbool } from "./elementen";
import { binDec, decBin, decHex, hexDec, kleurcode, ohm, poorten, serieParallel, vermogen } from "./elektro";
import { cilinder, cirkel, grieks, procent } from "./meetkunde";
import { energie, gemiddeld, hydrostatisch, kinetisch, moment, tandwielen, vrijeVal } from "./mechanica";
import type { Categorie, Vraag } from "./types";
import {
  afgeleideKetting,
  afgeleideMacht,
  combinaties,
  determinant,
  goniometrie,
  integraal,
  logaritme,
  machtI,
  modulus,
  somGauss,
} from "./wiskunde";

export type { Vraag } from "./types";

/**
 * De handgeschreven vragen als één categorie. Hun id is die uit de bank (`q001`),
 * niet `g:hand:0`, zodat een vraag haar id houdt als de bank ooit herschikt wordt.
 */
const hand: Categorie = {
  key: "hand",
  size: QUIZVRAGEN.length,
  get: (index) => QUIZVRAGEN[index],
};

/**
 * Alle categorieën. **Enkel achteraan toevoegen**: de volgorde bepaalt mee welke
 * categorie een groep op een dag krijgt, en een quiz die al liep, moet hetzelfde
 * blijven (die bewaart wel zijn id's, maar de rest van de dagen schuift anders).
 */
export const CATEGORIEEN: Categorie[] = [
  hand,
  elementSymbool,
  elementNaam,
  elementNummer,
  prefixen,
  eenheden,
  naamgevers,
  snelheid,
  kelvin,
  kwh,
  druk,
  volume,
  tijd,
  afgeleideMacht,
  afgeleideKetting,
  integraal,
  logaritme,
  goniometrie,
  determinant,
  combinaties,
  modulus,
  machtI,
  somGauss,
  ohm,
  vermogen,
  serieParallel,
  kleurcode,
  poorten,
  binDec,
  decBin,
  hexDec,
  decHex,
  tandwielen,
  moment,
  kinetisch,
  energie,
  hydrostatisch,
  vrijeVal,
  gemiddeld,
  molaireMassa,
  formules,
  ph,
  cirkel,
  cilinder,
  grieks,
  procent,
];

const byKey = new Map(CATEGORIEEN.map((categorie) => [categorie.key, categorie]));
const handById = new Map(QUIZVRAGEN.map((vraag) => [vraag.id, vraag]));

/** Alle vragen samen: zoveel dagen kan een groep spelen zonder dat er een terugkomt, maal tien. */
export function poolSize(): number {
  return CATEGORIEEN.reduce((total, categorie) => total + categorie.size, 0);
}

/** Een vraag uit haar id, of `null` als ze niet (meer) bestaat. */
export function vraagById(id: string): Vraag | null {
  if (!id.startsWith("g:")) return handById.get(id) ?? null;
  const [, key, rawIndex] = id.split(":");
  const categorie = byKey.get(key);
  const index = Number(rawIndex);
  if (!categorie || !Number.isInteger(index) || index < 0 || index >= categorie.size) return null;
  return categorie.get(index);
}

/**
 * De vragen van een dag voor een reeks (sinds december 2026 één voor iedereen,
 * `QUIZ_SERIES`).
 *
 * Elke reeks heeft haar eigen toeval (`groupKey`). Per categorie liggen de
 * vragen in een vaste, geschudde volgorde; elke dag kiest de groep `size`
 * verschillende categorieën, gewogen naar hoeveel vragen er nog over zijn, en
 * neemt uit elk de volgende (gewogen naar het kwadraat, zie onder). Zo komen er tien verschillende soorten vragen per
 * dag, en komt een vraag pas terug als alles op is. Pas dan begint een nieuwe
 * ronde, met een nieuwe volgorde.
 *
 * Het rekent elke keer van `EPOCH` tot vandaag, maar werkt enkel de vragen van
 * vandaag uit. Alle dagen uitwerken kostte 1,7 ms per dag, en dat zou de server na
 * een jaar bij elke quiz een halve seconde ophouden.
 */
export function vragenVoor(groupKey: string, day: number, epochDay: number, size = 10): Vraag[] {
  let current = Math.min(day, epochDay);
  for (const picked of dagKeuzes(groupKey, current, size)) {
    if (current === day) return picked();
    current += 1;
  }
  return [];
}

/**
 * De vragen van elke dag na elkaar, vanaf `startDay`, voor altijd. De test gebruikt
 * het om twee jaar in één keer af te lopen.
 */
export function* dagReeks(groupKey: string, startDay: number, size = 10): Generator<Vraag[]> {
  for (const picked of dagKeuzes(groupKey, startDay, size)) yield picked();
}

/** Per dag een functie die de vragen uitwerkt; overslaan kost dan bijna niets. */
function* dagKeuzes(groupKey: string, startDay: number, size: number): Generator<() => Vraag[]> {
  const seed = hashString(`quiz:${groupKey}`);
  const total = poolSize();
  const used = new Map<string, number>();
  let round = 0;
  let usedTotal = 0;

  for (let current = startDay; ; current += 1) {
    const live = CATEGORIEEN.filter((categorie) => categorie.size - (used.get(categorie.key) ?? 0) > 0);
    // Een nieuwe ronde als er niet genoeg meer over is voor een volle dag.
    if (live.length < size || total - usedTotal < size) {
      used.clear();
      usedTotal = 0;
      round += 1;
    }
    const random = seededRandom(hashString(`${seed}:${current}`));
    const candidates = CATEGORIEEN.filter((categorie) => categorie.size - (used.get(categorie.key) ?? 0) > 0);
    const picked: Categorie[] = [];
    while (picked.length < size && candidates.length > 0) {
      // Het kwadraat van wat er nog over is: een grote categorie raakt anders niet
      // op tijd leeg, want ze kan maar één vraag per dag leveren.
      const weights = candidates.map((categorie) => (categorie.size - (used.get(categorie.key) ?? 0)) ** 2);
      let roll = random() * weights.reduce((sum, weight) => sum + weight, 0);
      let choice = 0;
      while (roll >= weights[choice] && choice < weights.length - 1) {
        roll -= weights[choice];
        choice += 1;
      }
      picked.push(candidates[choice]);
      candidates.splice(choice, 1);
    }

    const chosen = picked.map((categorie) => ({ categorie, position: used.get(categorie.key) ?? 0 }));
    const currentRound = round;
    yield () =>
      chosen.map(({ categorie, position }) => {
        const order = shuffled(categorie.size, hashString(`${seed}:${currentRound}:${categorie.key}`));
        return categorie.get(order[position]);
      });
    for (const categorie of picked) {
      used.set(categorie.key, (used.get(categorie.key) ?? 0) + 1);
      usedTotal += 1;
    }
  }
}
