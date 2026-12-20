import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import { QUIZ_SIZE } from "@/lib/spel/daily";
import { QUIZVRAGEN } from "@/lib/spel/quizvragen";
import { topicName } from "@/lib/spel/topics";
import { CATEGORIEEN, handPerDag, poolSize, UIT_DE_QUIZ, type Vraag } from "@/lib/spel/vragen";
import { SpelFilter, matches, topicFrom } from "../SpelFilter";

/** Zoveel voorbeelden per gegenereerde categorie. */
const SAMPLES = 3;

/**
 * De vragen van de quiz van de dag: de handgeschreven bank volledig, en van elke
 * gegenereerde categorie een paar voorbeelden (die zijn er per honderden, uit een
 * tabel of een formule). Welke tien er op een dag komen, rekent
 * `vragenVoor` in `lib/spel/vragen/index.ts`.
 */
export default async function AdminAppQuizvragen({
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
  const keep = (vraag: Vraag) => (!topic || vraag.topic === topic) && matches(q, ...vraag.nl, ...vraag.en, vraag.id);

  const hand = QUIZVRAGEN.filter(keep);
  const generated = CATEGORIEEN.filter((categorie) => categorie.key !== "hand" && !UIT_DE_QUIZ.has(categorie.key))
    .map((categorie) => {
      const step = Math.max(1, Math.floor(categorie.size / SAMPLES));
      const samples = Array.from({ length: Math.min(SAMPLES, categorie.size) }, (_, index) => categorie.get(index * step));
      return { key: categorie.key, size: categorie.size, samples: samples.filter(keep) };
    })
    .filter((categorie) => categorie.samples.length > 0);
  const total = poolSize();

  return (
    <section className="max-w-4xl space-y-4" aria-labelledby="app-quizvragen">
      <div>
        <h2 id="app-quizvragen" className="text-lg font-semibold">
          {t("Quizvragen", "Quiz questions")}
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          {t(
            `Elke dag ${QUIZ_SIZE} vragen, voor iedereen dezelfde: ${handPerDag(QUIZ_SIZE)} met de hand geschreven, en ${QUIZ_SIZE - handPerDag(QUIZ_SIZE)} uit even veel gegenereerde categorieën, die elk dezelfde kans hebben. Een vraag komt pas terug als haar bank of categorie op is. Er zijn er ${total.toLocaleString("nl-BE")}: ${QUIZVRAGEN.length} met de hand geschreven en de rest gegenereerd. De app schudt de mogelijkheden; hieronder staat het juiste antwoord altijd eerst.`,
            `Every day ${QUIZ_SIZE} questions, the same for everyone: ${handPerDag(QUIZ_SIZE)} written by hand, and ${QUIZ_SIZE - handPerDag(QUIZ_SIZE)} from as many generated categories, each with the same chance. A question only returns once its bank or category is used up. There are ${total.toLocaleString("en-GB")}: ${QUIZVRAGEN.length} written by hand and the rest generated. The app shuffles the options; below the right answer always comes first.`,
          )}
        </p>
      </div>
      <SpelFilter locale={lang} topic={topic} query={q} count={hand.length} total={QUIZVRAGEN.length} />

      <h3 className="pt-2 text-base font-semibold">{t("Met de hand geschreven", "Written by hand")}</h3>
      <ol className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-white">
        {hand.map((vraag) => (
          <QuestionRow key={vraag.id} vraag={vraag} lang={lang} />
        ))}
        {hand.length === 0 ? <li className="px-4 py-3 text-sm text-zinc-500">{t("Geen vragen gevonden.", "No questions found.")}</li> : null}
      </ol>

      <h3 className="pt-2 text-base font-semibold">{t("Gegenereerd, per categorie", "Generated, per category")}</h3>
      <div className="space-y-3">
        {generated.map((categorie) => (
          <div key={categorie.key} className="rounded-2xl border border-zinc-200 bg-white">
            <div className="flex items-baseline justify-between border-b border-zinc-100 px-4 py-2">
              <code className="text-sm font-semibold">{categorie.key}</code>
              <span className="text-xs text-zinc-500">{t(`${categorie.size} vragen`, `${categorie.size} questions`)}</span>
            </div>
            <ol className="divide-y divide-zinc-100">
              {categorie.samples.map((vraag) => (
                <QuestionRow key={vraag.id} vraag={vraag} lang={lang} />
              ))}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}

function QuestionRow({ vraag, lang }: { vraag: Vraag; lang: "nl" | "en" }) {
  const [question, right, ...wrong] = vraag[lang];
  return (
    <li className="space-y-1 px-4 py-3 text-sm">
      <div className="text-xs text-zinc-500">
        {topicName(vraag.topic, lang)} · <code>{vraag.id}</code>
      </div>
      <p className="font-medium">{question}</p>
      <ul className="flex flex-wrap gap-1.5">
        <li className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-900">{right}</li>
        {wrong.map((option, index) => (
          <li key={index} className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-zinc-600">
            {option}
          </li>
        ))}
      </ul>
      {vraag.why ? <p className="text-xs text-zinc-500">{vraag.why[lang]}</p> : null}
    </li>
  );
}
