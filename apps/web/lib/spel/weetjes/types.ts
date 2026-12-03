import type { SpelTopic } from "../topics";

/**
 * Eén weetje. Geschreven zoals een student het zou vertellen aan de toog, niet
 * zoals een encyclopedie: kort, een beetje los, en **altijd juist**. Twijfel je
 * aan een getal, laat het dan weg of zeg "ongeveer".
 */
export type Weetje = { id: string; topic: SpelTopic; nl: string; en: string };

/**
 * Een reeks weetjes van één onderwerp. De id volgt uit de plaats in de lijst
 * (`fy-001`), dus **enkel achteraan toevoegen** en nooit een weetje schrappen:
 * vervang het dan door een ander op dezelfde plek.
 */
export function reeks(topic: SpelTopic, prefix: string, rows: [string, string][]): Weetje[] {
  return rows.map(([nl, en], index) => ({ id: `${prefix}-${String(index + 1).padStart(3, "0")}`, topic, nl, en }));
}
