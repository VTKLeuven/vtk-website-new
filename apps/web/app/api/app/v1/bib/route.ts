import { loadLibraries } from "@/lib/bib";
import { corsPreflight } from "@/lib/cors";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * De bibliotheken van KU Leuven: hoe vol ze nu zitten, of ze open zijn, en de
 * link naar elk van hen in KURT. Zonder login, zoals bib.kuleuven.be zelf. De
 * bron zit een minuut in de cache; zie `lib/bib`.
 */
export async function GET(request: Request) {
  try {
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await loadLibraries(locale));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
