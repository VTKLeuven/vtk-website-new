import "server-only";
import { after } from "next/server";
import { loadAppUsageStats } from "@/lib/app-usage-stats";
import { loadStudyStats } from "@/lib/study-stats";
import { loadAppUsers, type AppUserPopulation } from "@/lib/app-users";
import { periodStart, type Period } from "@/app/[locale]/admin/app/StatsParts";
import { staleCache } from "@/lib/staleCache";

/**
 * De drie zware tabbladen van Admin › App (Statistieken, Blokken, Wie heeft de
 * app) rekenen elk seconden: ze lezen elke studiesessie of installatie van de
 * periode en tellen in JS. Tussen die tabbladen wisselen betaalde dat telkens
 * opnieuw. Nu bewaart het proces het antwoord (lib/staleCache.ts): een minuut
 * vers, tot tien minuten oud getoond terwijl een nieuw berekend wordt, en de
 * pagina zegt hoe oud wat ze toont is.
 *
 * Elk tabblad rekent na zijn eigen render de twee andere voor (`warmAppAdmin`),
 * zodat de eerste klik naar een ander tabblad ook al uit het geheugen komt.
 */
const OPTIONS = { freshMs: 60_000, staleMs: 10 * 60_000 };

export const appUsageStatsCache = staleCache(
  (period: Period) => period,
  (period: Period) => {
    const now = new Date();
    return loadAppUsageStats({ from: periodStart(period, now), to: now }, now);
  },
  OPTIONS,
);

export const studyStatsCache = staleCache(
  (period: Period) => period,
  (period: Period) => {
    const now = new Date();
    return loadStudyStats({ from: periodStart(period, now), to: now }, now);
  },
  OPTIONS,
);

export const appUsersCache = staleCache(
  (population: AppUserPopulation, locale: "nl" | "en") => `${population}:${locale}`,
  (population: AppUserPopulation, locale: "nl" | "en") => loadAppUsers(population, locale),
  OPTIONS,
);

/**
 * Rekent na het antwoord de andere tabbladen voor, in dezelfde periode en met de
 * standaardgroep van "Wie heeft de app". Enkel geheugen: wat erin staat, toont
 * pas een pagina die zelf de rechten controleert.
 */
export function warmAppAdmin(current: "stats" | "study" | "users", period: Period, locale: "nl" | "en") {
  after(() => {
    if (current !== "stats") appUsageStatsCache.warm(period);
    if (current !== "study") studyStatsCache.warm(period);
    if (current !== "users") appUsersCache.warm("praesidium", locale);
  });
}
