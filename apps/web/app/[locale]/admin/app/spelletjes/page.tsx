import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import { spelDate } from "@/lib/spel/daily";
import { getFeaturedGame } from "@/lib/spel/featuredSetting";
import { getSpelLineup } from "@/lib/spel/lineupSetting";
import { FeaturedGameForm } from "./FeaturedGameForm";
import { SpelLineupForm } from "./SpelLineupForm";

/**
 * Welke spelletjes de app toont onder Spelen en op Home: alles tegelijk, of een
 * rotatie. Het weetje en de quiz van de dag staan er altijd; dit gaat enkel over
 * de spelletjes. De regels staan in `lib/spel/lineup.ts`. Daarboven het uitgelichte spel:
 * één kaart voor een spel op een eigen adres (`lib/spel/featured.ts`).
 */
export default async function AdminAppSpelletjes({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  await requirePermission("home.edit");
  const nl = locale === "nl";
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  const [config, featured] = await Promise.all([getSpelLineup(), getFeaturedGame()]);
  const formLocale = locale === "en" ? "en" : "nl";

  return (
    <div className="max-w-2xl space-y-10">
      <section className="space-y-3" aria-labelledby="app-uitgelicht">
        <div>
          <h2 id="app-uitgelicht" className="text-lg font-semibold">
            {t("Uitgelicht spel", "Featured game")}
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            {t(
              "Een kaart onder Almadle, op Home en onder Spelen, voor een spel met een eigen adres. De app opent het in de browser. Er staat er één tegelijk: vul een ander spel in om het te vervangen.",
              "A card below Almadle, on Home and under Games, for a game with its own address. The app opens it in the browser. There is one at a time: fill in another game to replace it.",
            )}
          </p>
        </div>
        <FeaturedGameForm initial={featured} locale={formLocale} />
      </section>

      <section className="space-y-3" aria-labelledby="app-spelletjes">
        <div>
          <h2 id="app-spelletjes" className="text-lg font-semibold">
            {t("Spelletjes", "Games")}
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            {t(
              "Welke spelletjes de app toont onder Spelen en op Home. Het weetje en de quiz van de dag staan er altijd. Een score of uitdaging voor een spelletje dat net uit de rotatie viel, telt nog: dit bepaalt wat er staat, niet wat er mag.",
              "Which games the app shows under Games and on Home. The fact and the daily quiz are always there. A score or challenge for a game that just left the rotation still counts: this decides what is shown, not what is allowed.",
            )}
          </p>
        </div>
        <SpelLineupForm initial={config} today={spelDate(new Date())} locale={formLocale} />
      </section>
    </div>
  );
}
