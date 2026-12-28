import { notFound } from "next/navigation";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import { listStudyCouples, listStudyKringSashes, STUDY_KRING_SASH_KEYS } from "@/lib/app-api/studyEasterEggs";
import { listStudySecretBuildings } from "@/lib/app-api/studySecretBuildings";
import { CoupleForm, RemoveButton, SecretBuildingForm } from "./EasterEggForms";
import { KringSashCard } from "./KringSashCard";

/** Hoe een kringlint in de admin heet: de kring zelf. */
const KRING_NAMES: Record<string, string> = {
  "extras.lint_farmaceutica": "Farmaceutica",
  "extras.lint_lbk": "LBK",
  "extras.lint_industria": "Industria",
  "extras.lint_apolloon": "Apolloon",
};
const kringName = (key: string) => KRING_NAMES[key] ?? key.replace(/^extras\.lint_/, "");

/**
 * De easter eggs van Blokken die bij een persoon horen (december 2026): koppels die op de
 * groepsfoto van de praesidiumgroep hand in hand vooraan staan, het lint van een andere kring,
 * en wie buiten het praesidium het Triflexkot ziet. Ze staan hier en niet in de code, zodat er
 * geen namen in GitHub staan. Je zoekt mensen op naam, dus naast `home.edit` ook `users.search`.
 *
 * Alles onder elkaar en als lijst, niet als tabel: naast elkaar was een kaart smaller dan haar
 * tabel, en stak die er rechts uit.
 */
export default async function AdminAppEasterEggs({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(locale)) notFound();
  const session = await requirePermission("home.edit");
  if (!session.user.isSuperAdmin && !session.permissions.includes("users.search")) notFound();
  const nl = locale === "nl";
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  const dateFormat = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Brussels" });
  const [couples, sashes, secrets] = await Promise.all([listStudyCouples(), listStudyKringSashes(), listStudySecretBuildings()]);
  const triflex = secrets.filter((row) => row.key === "triflexkot");
  const wearers = Object.fromEntries(sashes.map((sash) => [sash.user.id, kringName(sash.key)]));

  return (
    <div className="max-w-4xl space-y-10">
      <section className="space-y-3" aria-labelledby="easter-koppels">
        <div>
          <h2 id="easter-koppels" className="text-lg font-semibold">
            {t("Koppels", "Couples")}
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            {t(
              "Twee mensen die op de groepsfoto van de praesidiumgroep in Blokken vooraan naast elkaar staan en elkaars hand vasthouden, met af en toe een hartje. Enkel wanneer ze allebei in die groep zitten en een figuur hebben. Verwijder je een koppel, dan staan ze de volgende keer gewoon los.",
              "Two people who stand next to each other in the front row of the praesidium group photo in Blokken, holding hands, with a heart now and then. Only when both are in that group and have a figure. Remove a couple and they stand apart again next time.",
            )}
          </p>
        </div>
        <div className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5">
          {couples.length > 0 ? (
            <ul className="divide-y divide-zinc-100 text-sm">
              {couples.map((couple) => (
                <li key={couple.a.id} className="flex items-center justify-between gap-4 py-2.5">
                  <span className="min-w-0">
                    <span className="block font-medium">
                      {couple.a.name} {t("en", "and")} {couple.b.name}
                    </span>
                    <span className="block text-xs text-zinc-500">{t(`sinds ${dateFormat.format(couple.createdAt)}`, `since ${dateFormat.format(couple.createdAt)}`)}</span>
                  </span>
                  <RemoveButton kind="couple" userId={couple.a.id} nl={nl} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-500">{t("Nog geen koppels.", "No couples yet.")}</p>
          )}
          <div className="border-t border-zinc-100 pt-4">
            <CoupleForm nl={nl} />
          </div>
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="easter-linten">
        <div>
          <h2 id="easter-linten" className="text-lg font-semibold">
            {t("Kringlinten", "Faculty sashes")}
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            {t(
              "Wie je bij een kring zet, krijgt het lint van die kring voor zijn figuur, gratis in de winkel van Blokken. Iemand heeft hoogstens één kringlint. Haal je iemand weg, dan kan die het lint niet meer opnieuw aandoen; wie het al draagt, houdt het tot hij zijn figuur bewaart.",
              "Whoever you add to a faculty gets its sash for their figure, free in the Blokken shop. Someone has at most one faculty sash. Remove someone and they can no longer put the sash on; whoever wears it keeps it until they save their figure.",
            )}
          </p>
        </div>
        <div className="grid items-start gap-4 md:grid-cols-2">
          {STUDY_KRING_SASH_KEYS.map((key) => (
            <KringSashCard
              key={key}
              nl={nl}
              sash={key}
              kring={kringName(key)}
              people={sashes.filter((sash) => sash.key === key).map((sash) => ({ ...sash.user, wearing: sash.wearing }))}
              wearers={wearers}
            />
          ))}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="easter-triflexkot">
        <div>
          <h2 id="easter-triflexkot" className="text-lg font-semibold">
            Triflexkot
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            {t(
              "Een gebouw van 67 minuten dat niet iedereen in Blokken ziet. Het huidige praesidium heeft het vanzelf; duid hier aan wie het nog krijgt. Een ander ziet het nergens: op het eiland van een groepsgenoot staat er dan een gewoon gebouw. Haal je iemand weg, dan kan die er geen nieuw meer bouwen; wat al op zijn eiland staat, blijft.",
              "A 67 minute building that not everyone sees in Blokken. The current praesidium has it automatically; choose here who else gets it. Nobody else sees it: on a group member's island they see an ordinary building instead. Remove someone and they can no longer build a new one; what is already on their island stays.",
            )}
          </p>
        </div>
        <div className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5">
          {triflex.length > 0 ? (
            <ul className="divide-y divide-zinc-100 text-sm">
              {triflex.map((row) => (
                <li key={row.user.id} className="flex items-center justify-between gap-4 py-2.5">
                  <span className="min-w-0">
                    <span className="block font-medium">{row.user.name}</span>
                    <span className="block text-xs text-zinc-500">{t(`sinds ${dateFormat.format(row.createdAt)}`, `since ${dateFormat.format(row.createdAt)}`)}</span>
                  </span>
                  <RemoveButton kind="building" userId={row.user.id} building={row.key} nl={nl} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-500">{t("Nog niemand buiten het praesidium.", "Nobody outside the praesidium yet.")}</p>
          )}
          <div className="border-t border-zinc-100 pt-4">
            <SecretBuildingForm nl={nl} building="triflexkot" />
          </div>
        </div>
      </section>
    </div>
  );
}
