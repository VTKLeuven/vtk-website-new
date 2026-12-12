import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appGameScoreSchema } from "@/lib/app-api/schemas";
import { spelErrorResponse } from "@/lib/spel/overview";
import { submitScore } from "@/lib/spel/scores";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Een gespeelde ronde van een minispel. Enkel je beste van de periode blijft staan. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const { game, score } = appGameScoreSchema.parse(await readAppJson(request));
    return appJson(request, await submitScore(session.user.id, game, score));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
