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
 * **De toon**: zoals studenten in het Bakske schrijven. Gewone woorden, "je",
 * een vraag aan de lezer mag; geen boekentaal ("octrooieerde", "formuleerde"),
 * geen opsomming van namen en jaartallen, en geen grapje achteraan geplakt.
 * **Welke feiten**: wat een burgie of een prof verrast, het liefst iets dat
 * aansluit bij wat je kent (je vakken, je gsm, je laptop, de campus, Leuven).
 * Geen schoolboekfeitjes zoals g = 9,81. En **enkel wat klopt**: een ingenieur
 * zoekt het op. Twijfel je aan een getal, laat het dan weg of zeg "ongeveer".
 *
 * Herschrijven mag op dezelfde plek: de id van een weetje wordt nergens bewaard.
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
