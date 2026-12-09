import { corsPreflight } from "@/lib/cors";
import { APP_ERROR } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { trainConnections, trainQuery } from "@/lib/irail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * De treinen van `van` naar `naar` (id's van iRail, `BE.NMBS.008833001`), vanaf nu of
 * vanaf `datum` (`DDMMYY`) en `tijd` (`HHMM`), op vertrek of met `op=aankomst` op
 * aankomst. Zonder login; zie `lib/irail.ts`.
 */
export async function GET(request: Request) {
  try {
    const query = trainQuery(new URL(request.url).searchParams);
    if (!query) return appError(request, APP_ERROR.invalidRequest, 400, { message: "Geef twee stations van de NMBS." });
    const body = await trainConnections(query);
    if (!body) return appError(request, APP_ERROR.serverError, 502, { message: "iRail antwoordt niet." });
    return appJson(request, body);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
