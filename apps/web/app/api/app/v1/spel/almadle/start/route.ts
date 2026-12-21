import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import type { AppAlmadleStart } from "@/lib/app-api/contract";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { startAlmadle } from "@/lib/spel/almadle";
import { SpelError } from "@/lib/spel/friends";
import { spelErrorResponse } from "@/lib/spel/overview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Het spel van die dag geopend. De klok loopt vanaf de eerste keer; nog eens doet niets. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const body = (await request.json().catch(() => null)) as Partial<AppAlmadleStart> | null;
    if (!body || typeof body.date !== "string") throw new SpelError("ALMADLE_CLOSED");
    return appJson(request, await startAlmadle(session.user.id, body.date));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
