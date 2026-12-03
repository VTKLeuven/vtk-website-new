import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import { spelDate } from "@/lib/spel/daily";
import { getSpelLineup } from "@/lib/spel/lineupSetting";
import { SpelLineupForm } from "./SpelLineupForm";

/**
 * Welke spelletjes de app toont onder Spelen en op Home: alles tegelijk, of een
 * rotatie. Het weetje en de quiz van de dag staan er altijd; dit gaat enkel over
 * de spelletjes. De regels staan in `lib/spel/lineup.ts`.
 */
export default async function AdminAppSpelletjes({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  await requirePermission("home.edit");
  const nl = locale === "nl";
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  const config = await getSpelLineup();

  return (
    <section className="max-w-2xl space-y-3" aria-labelledby="app-spelletjes">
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
      <SpelLineupForm initial={config} today={spelDate(new Date())} locale={locale === "en" ? "en" : "nl"} />
    </section>
  );
}
