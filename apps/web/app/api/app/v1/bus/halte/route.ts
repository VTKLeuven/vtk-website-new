import { corsPreflight } from "@/lib/cors";
import { isStopKey } from "@/lib/delijn";
import { stopDepartures } from "@/lib/delijn/map";
import { APP_ERROR } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Wat er aan een halte (`?key=3_307055`) vertrekt, met realtime. Zonder login. */
export async function GET(request: Request) {
  try {
    const key = new URL(request.url).searchParams.get("key") ?? "";
    if (!isStopKey(key)) return appError(request, APP_ERROR.invalidRequest, 400, { message: "Geef een halte." });
    return appJson(request, await stopDepartures(key));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
