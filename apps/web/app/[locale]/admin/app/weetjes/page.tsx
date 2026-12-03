import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import { dayNumber, spelDate } from "@/lib/spel/daily";
import { hashString, shuffled } from "@/lib/spel/random";
import { topicName } from "@/lib/spel/topics";
import { WEETJES } from "@/lib/spel/weetjes";
import { SpelFilter, matches, topicFrom } from "../SpelFilter";

/**
 * Alle weetjes van Spelen, in de volgorde waarin ze verschijnen: vandaag eerst,
 * dan elke dag de volgende, tot ze allemaal geweest zijn. Dezelfde rekensom als
 * `factFor` in `lib/spel/daily.ts`. Om er een toe te voegen of te verbeteren: zie
 * `lib/spel/weetjes/` (enkel achteraan toevoegen).
 */
export default async function AdminAppWeetjes({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ onderwerp?: string; q?: string }>;
}) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  await requirePermission("home.edit");
  const nl = locale === "nl";
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  const lang = locale === "en" ? "en" : "nl";
  const { onderwerp, q = "" } = await searchParams;
  const topic = topicFrom(onderwerp);

  const today = spelDate(new Date());
  const first = dayNumber(today);
  const order = shuffled(WEETJES.length, hashString("weetjes"));
  const days = Array.from({ length: WEETJES.length }, (_, offset) => {
    const day = first + offset;
    const weetje = WEETJES[order[((day % WEETJES.length) + WEETJES.length) % WEETJES.length]];
    return { date: new Date(day * 86_400_000 + 43_200_000), weetje, today: offset === 0 };
  });
  const shown = days.filter(({ weetje }) => (!topic || weetje.topic === topic) && matches(q, weetje.nl, weetje.en, weetje.id));
  const dateText = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  return (
    <section className="max-w-4xl space-y-4" aria-labelledby="app-weetjes">
      <div>
        <h2 id="app-weetjes" className="text-lg font-semibold">
          {t("Weetjes", "Facts")}
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          {t(
            `Elke dag één, voor iedereen hetzelfde. Er zijn er ${WEETJES.length}, dus pas na ${WEETJES.length} dagen komt er een terug. Hieronder in de volgorde waarin ze verschijnen, vanaf vandaag.`,
            `One a day, the same for everyone. There are ${WEETJES.length}, so one only comes back after ${WEETJES.length} days. Below in the order they appear, starting today.`,
          )}
        </p>
      </div>
      <SpelFilter locale={lang} topic={topic} query={q} count={shown.length} total={WEETJES.length} />
      <ol className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-white">
        {shown.map(({ date, weetje, today: isToday }) => (
          <li key={weetje.id} className={`grid gap-1 px-4 py-3 sm:grid-cols-[9rem_1fr] ${isToday ? "bg-amber-50" : ""}`}>
            <div className="text-xs text-zinc-500">
              <div className="font-medium text-zinc-700">{isToday ? t("Vandaag", "Today") : dateText.format(date)}</div>
              <div>
                {topicName(weetje.topic, lang)} · <code>{weetje.id}</code>
              </div>
            </div>
            <div className="space-y-1 text-sm">
              <p>{nl ? weetje.nl : weetje.en}</p>
              <p className="text-zinc-500">{nl ? weetje.en : weetje.nl}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
