import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appDuelCreateSchema } from "@/lib/app-api/schemas";
import { createDuel } from "@/lib/spel/duels";
import { spelErrorResponse } from "@/lib/spel/overview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Een vriend uitdagen om hetzelfde spel te spelen. Je eigen score staat al vast. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const input = appDuelCreateSchema.parse(await readAppJson(request));
    return appJson(request, await createDuel(session.user.id, input));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
