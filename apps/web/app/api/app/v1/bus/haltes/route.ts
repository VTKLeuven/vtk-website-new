import { corsPreflight } from "@/lib/cors";
import { searchBusStops } from "@/lib/delijn";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import type { AppBusStops } from "@/lib/app-api/contract";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Haltes van De Lijn zoeken op naam (`?q=kantineplein`), voor de bus bij
 * "Naar huis". Zonder login; zie `lib/delijn`.
 */
export async function GET(request: Request) {
  try {
    const q = new URL(request.url).searchParams.get("q") ?? "";
    const body: AppBusStops = { stops: await searchBusStops(q) };
    return appJson(request, body);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
