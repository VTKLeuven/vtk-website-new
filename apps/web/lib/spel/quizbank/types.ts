import type { SpelTopic } from "../topics";

/** Vier mogelijkheden, de eerste is juist. */
export type Vier = [string, string, string, string];

/**
 * Een handgeschreven quizvraag: onderwerp, de vraag in het Nederlands en in het
 * Engels, de vier mogelijkheden (de eerste is juist), de vier in het Engels als
 * die anders zijn (anders `null`), en eventueel een korte uitleg. Zie
 * `quizvragen.ts` voor de toon en de regels.
 */
export type Rij = [SpelTopic, string, string, Vier, (Vier | null)?, [string, string]?];
