import { rateAlmaDish } from "@/lib/alma/ratings";
import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appAlmaRatingSchema } from "@/lib/app-api/schemas";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Een Alma-gerecht scoren, 1 tot 5; 0 wist je score. Opnieuw scoren vervangt wat
 * er stond. Geeft de nieuwe stand van het gerecht terug (`AppAlmaRating`). Wat te
 * scoren valt en tot wanneer, beslist `lib/alma/ratings.ts`.
 */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const input = appAlmaRatingSchema.parse(await readAppJson(request));
    const result = await rateAlmaDish(session.user.id, input);
    if (result === "NOT_FOUND") return appError(request, result, 404);
    if (result === "RATING_CLOSED") return appError(request, result, 409);
    return appJson(request, result);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
