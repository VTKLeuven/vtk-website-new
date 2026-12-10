import { loadAlma } from "@/lib/alma";
import { withAlmaRatings } from "@/lib/alma/ratings";
import { corsPreflight } from "@/lib/cors";
import { getCurrentSession } from "@/lib/session";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * De Alma's: open of niet, de uren van de week en het menu van een dag
 * (`?datum=YYYY-MM-DD`, standaard vandaag). Standaard de vier op campus
 * Arenberg; met `?alle=1` ook Alma 1, Alma 2 en Gasthuisberg. Zonder login,
 * zoals alma.be zelf. De pagina's van Alma zitten een half uur in de cache; zie
 * `lib/alma`.
 *
 * Elk gerecht dat wisselt, draagt zijn score (`lib/alma/ratings.ts`), en met een
 * login ook de jouwe. Die komt telkens vers uit de databank. In het Engels vraagt
 * dit ook het Nederlandse menu op (uit dezelfde cache), want een gerecht wordt
 * herkend aan zijn Nederlandse naam.
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const locale = appLocaleFrom(params.get("locale"));
    const all = params.get("alle") === "1";
    const now = new Date();
    const [alma, session] = await Promise.all([loadAlma(locale, params.get("datum"), now, { all }), getCurrentSession()]);
    const nl = locale === "nl" ? alma : await loadAlma("nl", alma.date, now, { all });
    return appJson(request, await withAlmaRatings(alma, nl, session?.user.id ?? null, now));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
