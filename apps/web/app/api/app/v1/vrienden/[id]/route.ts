import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { friendsPayload, removeFriend } from "@/lib/burgieclan/friends";
import { planningErrorResponse } from "@/lib/burgieclan/planning";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Geen vrienden meer, in beide richtingen. */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession();
    await removeFriend(session.user.id, (await context.params).id);
    return appJson(request, await friendsPayload(session.user.id));
  } catch (error) {
    return planningErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "DELETE, OPTIONS");
}
