import { corsPreflight } from "@/lib/cors";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { canManageLogistics, logisticsAdmin } from "@/lib/app-api/logisticsAdmin";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { requireSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Het beheer van de uitleendienst in de app (`AppLogisticsAdmin`): wat er te
 * beslissen is, wat er vandaag gebeurt en de onderdelen van de zijbalk op
 * logistiek.vtk.be/beheer. Enkel met `logistiek.manage`.
 */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    if (!canManageLogistics(session)) throw new Error("FORBIDDEN");
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await logisticsAdmin(session, locale));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
