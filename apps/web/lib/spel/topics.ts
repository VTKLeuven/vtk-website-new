import type { AppLocale } from "@/lib/app-api/contract";

/** De vakgebieden van de weetjes en de quizvragen, met hun naam in beide talen. */
export const SPEL_TOPICS = {
  wiskunde: { nl: "Wiskunde", en: "Mathematics" },
  fysica: { nl: "Fysica", en: "Physics" },
  chemie: { nl: "Chemie", en: "Chemistry" },
  informatica: { nl: "Informatica", en: "Computer science" },
  elektro: { nl: "Elektrotechniek", en: "Electrical engineering" },
  bouwkunde: { nl: "Bouwkunde", en: "Civil engineering" },
  werktuigkunde: { nl: "Werktuigkunde", en: "Mechanical engineering" },
  materialen: { nl: "Materialen", en: "Materials" },
  geschiedenis: { nl: "Geschiedenis", en: "History" },
  leuven: { nl: "Leuven", en: "Leuven" },
} as const;

export type SpelTopic = keyof typeof SPEL_TOPICS;

export function topicName(topic: SpelTopic, locale: AppLocale): string {
  return SPEL_TOPICS[topic][locale];
}
