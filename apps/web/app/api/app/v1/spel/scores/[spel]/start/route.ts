import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { spelErrorResponse } from "@/lib/spel/overview";
import { startAttempt } from "@/lib/spel/scores";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** De volgende poging van een minispel: voor iedereen dezelfde puzzel op dezelfde plaats in de reeks. */
export async function POST(request: Request, context: { params: Promise<{ spel: string }> }) {
  try {
    const session = await requireSession();
    return appJson(request, await startAttempt(session.user.id, (await context.params).spel));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
