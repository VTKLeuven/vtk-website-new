import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import type { AppFriendTimetable } from "@/lib/app-api/contract";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { burgieclanConfig } from "@/lib/burgieclan/client";
import { friendTimetable } from "@/lib/burgieclan/friends";
import { loadTimetable, planningErrorResponse } from "@/lib/burgieclan/planning";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Het lessenrooster van een vriend, zonder de lessen die hij verborg. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession();
    const { id } = await context.params;
    const config = burgieclanConfig();
    const payload: AppFriendTimetable = config
      ? await friendTimetable(session.user.id, id, (userId) => loadTimetable(config, userId))
      : { id, subscribed: false, sessions: [] };
    return appJson(request, payload);
  } catch (error) {
    return planningErrorResponse(request, error) ?? appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
