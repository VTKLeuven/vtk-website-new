import { corsPreflight } from "@/lib/cors";
import { stopsNear } from "@/lib/delijn/map";
import { APP_ERROR } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** De haltes rond `lat`,`lon`, met hun lijnen en de wandeltijd. Enkel in België; zonder login. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const lat = Number(params.get("lat"));
    const lon = Number(params.get("lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 49.4 || lat > 51.6 || lon < 2.4 || lon > 6.5) {
      return appError(request, APP_ERROR.invalidRequest, 400, { message: "Geef een plek in België." });
    }
    return appJson(request, await stopsNear(lat, lon));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
