import { BOUWKUNDE } from "./bouwkunde";
import { CHEMIE } from "./chemie";
import { ELEKTRO } from "./elektro";
import { FYSICA } from "./fysica";
import { GESCHIEDENIS } from "./geschiedenis";
import { INFORMATICA } from "./informatica";
import { LEUVEN } from "./leuven";
import { MATERIALEN } from "./materialen";
import { WERKTUIGKUNDE } from "./werktuigkunde";
import { WISKUNDE } from "./wiskunde";

export type { Weetje } from "./types";

/**
 * De weetjes van de dag (Spelen in de app). Elke dag één, voor iedereen
 * hetzelfde, in een vaste maar door elkaar geschudde volgorde (`daily.ts`): wie
 * elke dag kijkt, ziet ze allemaal voor er een terugkomt. Er zijn er genoeg voor
 * meer dan twee jaar (`spelQuiz.test.ts` bewaakt dat).
 *
 * **De toon**: zoals een student het aan de toog vertelt, of in het Bakske zou
 * zetten. Kort, een beetje los, een kwinkslag mag. Maar **enkel wat klopt**: een
 * ingenieur zoekt het op. Twijfel je aan een getal, laat het dan weg of zeg
 * "ongeveer".
 */
export const WEETJES = [
  ...WISKUNDE,
  ...FYSICA,
  ...CHEMIE,
  ...INFORMATICA,
  ...ELEKTRO,
  ...BOUWKUNDE,
  ...WERKTUIGKUNDE,
  ...MATERIALEN,
  ...GESCHIEDENIS,
  ...LEUVEN,
];
