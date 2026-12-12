import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { spelErrorResponse } from "@/lib/spel/overview";
import { gameBoard } from "@/lib/spel/scores";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** De ranglijst van een minispel: jij en je vrienden, in deze periode (zie `boardPeriod`). */
export async function GET(request: Request, context: { params: Promise<{ spel: string }> }) {
  try {
    const session = await requireSession();
    return appJson(request, await gameBoard(session.user.id, (await context.params).spel));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
