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

/**
 * Uit de quiz gehaald (16 december 2026): hexadecimaal en de kleurcode van een
 * weerstand kent niemand vanbuiten. Ze blijven in `CATEGORIEEN`, zodat een quiz
 * die ze al had, zijn vragen nog terugvindt, maar ze worden niet meer gekozen.
 */
export const UIT_DE_QUIZ: ReadonlySet<string> = new Set(["hex-dec", "dec-hex", "kleurcode"]);

/** De gegenereerde categorieën waaruit de quiz nog kiest. */
export const GEGENEREERD: Categorie[] = CATEGORIEEN.filter((categorie) => categorie !== hand && !UIT_DE_QUIZ.has(categorie.key));

/** Hoeveel van de vragen van een dag met de hand geschreven zijn: de helft. */
export function handPerDag(size: number): number {
  return Math.floor(size / 2);
}

/** Alle vragen waaruit de quiz kiest. */
export function poolSize(): number {
  return GEGENEREERD.reduce((total, categorie) => total + categorie.size, hand.size);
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
 * **De helft is met de hand geschreven** (16 december 2026): die zijn het
 * boeiendst, dus elke dag vijf van de tien. Ze komen in een geschudde volgorde
 * en pas terug als de hele bank geweest is; dan begint een nieuwe ronde met een
 * nieuwe volgorde.
 *
 * **De andere helft komt uit even veel verschillende gegenereerde categorieën,
 * elk met dezelfde kans**, hoeveel vragen ze ook heeft: een tabel van zevenhonderd
 * determinanten mag niet elke dag terugkomen omdat ze groot is. Uit een gekozen
 * categorie komt de volgende vraag in haar eigen geschudde volgorde, en is die
 * op, dan begint ze opnieuw in een andere volgorde.
 *
 * De tien worden per dag door elkaar gezet, zodat de handgeschreven niet altijd
 * eerst staan.
 *
 * Het rekent elke keer van `EPOCH` tot vandaag (welke categorieën elke dag
 * kreeg), maar werkt enkel de vragen van vandaag uit.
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

/** De `count`-ste vraag uit een categorie: haar volgorde wordt per ronde opnieuw geschud. */
function nth(seed: number, categorie: Categorie, count: number): Vraag {
  const round = Math.floor(count / categorie.size);
  const order = shuffled(categorie.size, hashString(`${seed}:${round}:${categorie.key}`));
  return categorie.get(order[count % categorie.size]);
}

/** Per dag een functie die de vragen uitwerkt; overslaan kost dan bijna niets. */
function* dagKeuzes(groupKey: string, startDay: number, size: number): Generator<() => Vraag[]> {
  const seed = hashString(`quiz:${groupKey}`);
  const handCount = Math.min(handPerDag(size), hand.size);
  const genCount = Math.min(size - handCount, GEGENEREERD.length);
  // Zoveel volle dagen haalt de bank in één ronde; wat overschiet, komt in een
  // volgende ronde, zodat een dag nooit twee rondes mengt (en dan dubbel kan zijn).
  const handDays = handCount > 0 ? Math.floor(hand.size / handCount) : 1;
  const used = new Map<string, number>();

  for (let current = startDay, index = 0; ; current += 1, index += 1) {
    const random = seededRandom(hashString(`${seed}:${current}`));
    const candidates = [...GEGENEREERD];
    const picked: Categorie[] = [];
    while (picked.length < genCount) {
      picked.push(candidates.splice(Math.floor(random() * candidates.length), 1)[0]);
    }

    const handRound = Math.floor(index / handDays);
    const handFrom = (index % handDays) * handCount;
    const chosen = picked.map((categorie) => ({ categorie, count: used.get(categorie.key) ?? 0 }));
    const mix = hashString(`${seed}:${current}:volgorde`);
    yield () => {
      const handOrder = shuffled(hand.size, hashString(`${seed}:${handRound}:hand`));
      const vragen = [
        ...Array.from({ length: handCount }, (_, offset) => hand.get(handOrder[handFrom + offset])),
        ...chosen.map(({ categorie, count }) => nth(seed, categorie, count)),
      ];
      return shuffled(vragen.length, mix).map((position) => vragen[position]);
    };
    for (const categorie of picked) used.set(categorie.key, (used.get(categorie.key) ?? 0) + 1);
  }
}
