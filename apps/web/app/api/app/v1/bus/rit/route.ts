import { corsPreflight } from "@/lib/cors";
import { isRideRef, rideDetail } from "@/lib/delijn/map";
import { APP_ERROR } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Eén rit met al haar haltes en de weg van de bus (`?ref=` uit een rit). Zonder login; zie `lib/delijn/map.ts`. */
export async function GET(request: Request) {
  try {
    const ref = new URL(request.url).searchParams.get("ref") ?? "";
    if (!isRideRef(ref)) return appError(request, APP_ERROR.invalidRequest, 400, { message: "Geef een rit." });
    const detail = await rideDetail(ref);
    if (!detail) return appError(request, APP_ERROR.notFound, 404, { message: "Deze rit is niet gevonden." });
    return appJson(request, detail);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
