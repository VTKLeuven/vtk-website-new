import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appDuelPlaySchema } from "@/lib/app-api/schemas";
import { playDuel } from "@/lib/spel/duels";
import { spelErrorResponse } from "@/lib/spel/overview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Je speelde de uitdaging van een vriend. Dat kan maar één keer. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession();
    const { score } = appDuelPlaySchema.parse(await readAppJson(request));
    return appJson(request, await playDuel(session.user.id, (await context.params).id, score));
  } catch (error) {
    return spelErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
