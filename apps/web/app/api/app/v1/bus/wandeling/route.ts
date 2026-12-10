import { corsPreflight } from "@/lib/cors";
import { walkRoute } from "@/lib/delijn/map";
import { APP_ERROR, type AppWalkRouteResult } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POINT = /^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/;

function pointOf(value: string | null) {
  const match = POINT.exec(value ?? "");
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  return lat < 49.4 || lat > 51.6 || lon < 2.4 || lon > 6.5 ? null : { lat, lon };
}

/** Te voet van `van` naar `naar` (`50.86867,4.68748`), langs de straat. Enkel in België; zonder login. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const from = pointOf(params.get("van"));
    const to = pointOf(params.get("naar"));
    if (!from || !to) return appError(request, APP_ERROR.invalidRequest, 400, { message: "Geef twee plekken." });
    const body: AppWalkRouteResult = { route: await walkRoute(from, to) };
    return appJson(request, body);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
