import { notFound } from "next/navigation";
import type { Locale } from "@vtk/i18n";
import { STUDY_BUILDINGS } from "@/lib/app-api/contract";
import { getBuildingLocks } from "@/lib/app-api/studyLocks";
import { MAX_LOCK_PRICE } from "@/lib/app-api/studyLockRules";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import { SaveForm } from "@/components/ui/SaveForm";
import { saveBuildingLocksAction } from "../actions";

/**
 * Welke gebouwen van Blokken je eerst moet ontgrendelen met bakstenen. Standaard is alles
 * open. Een timer op een vergrendeld gebouw kan pas na het ontgrendelen beginnen, en een
 * stopwatch slaat het over. De regels staan in `lib/app-api/studyLocks.ts`.
 */
export default async function AdminAppGebouwen({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  await requirePermission("home.edit");
  const nl = locale === "nl";
  const t = (dutch: string, english: string) => (nl ? dutch : english);
  const locks = await getBuildingLocks();

  return (
    <section className="max-w-2xl space-y-3" aria-labelledby="app-gebouwen">
      <div>
        <h2 id="app-gebouwen" className="text-lg font-semibold">
          {t("Gebouwen", "Buildings")}
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          {t(
            "Zet een prijs in bakstenen bij een gebouw om het te vergrendelen: wie het wil bouwen, ontgrendelt het eerst in de app. Leeg laten is open, en standaard is alles open. Wie een gebouw al ontgrendelde, houdt het, ook als de prijs later verandert.",
            "Set a price in bricks on a building to lock it: whoever wants to build it unlocks it first in the app. Leave it empty to keep it open; by default everything is open. Anyone who already unlocked a building keeps it, even if the price changes later.",
          )}
        </p>
      </div>

      <SaveForm
        action={saveBuildingLocksAction}
        submitLabel={t("Opslaan", "Save")}
        savingLabel={t("Bezig met opslaan", "Saving")}
        savedMessage={t("De gebouwen zijn opgeslagen.", "The buildings are saved.")}
        errorMessages={{
          INVALID_PRICE: t("Een prijs is een heel getal, of leeg.", "A price is a whole number, or empty."),
        }}
        fallbackErrorMessage={t("Opslaan lukte niet.", "Saving failed.")}
        resetOnSuccess={false}
        className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5"
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-zinc-500">
              <th className="pb-2 font-medium">{t("Gebouw", "Building")}</th>
              <th className="pb-2 font-medium">{t("Studietijd", "Study time")}</th>
              <th className="pb-2 font-medium">{t("Prijs in bakstenen", "Price in bricks")}</th>
            </tr>
          </thead>
          <tbody>
            {STUDY_BUILDINGS.map(({ key, minutes }) => (
              <tr key={key} className="border-t border-zinc-100">
                <td className="py-2 font-mono">{key}</td>
                <td className="py-2 text-zinc-500">
                  {minutes >= 60 ? `${Math.floor(minutes / 60)}u${minutes % 60 ? String(minutes % 60).padStart(2, "0") : ""}` : `${minutes} min`}
                </td>
                <td className="py-2">
                  <input
                    name={`price:${key}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={MAX_LOCK_PRICE}
                    step={1}
                    defaultValue={locks[key] ?? ""}
                    placeholder={t("open", "open")}
                    aria-label={t(`Prijs voor ${key}`, `Price for ${key}`)}
                    className="w-28 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </SaveForm>
    </section>
  );
}
