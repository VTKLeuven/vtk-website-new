import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appFriendRequestSchema } from "@/lib/app-api/schemas";
import { FriendCodeError, friendsPayload, sendFriendRequest } from "@/lib/burgieclan/friends";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Een verzoek sturen aan wie je vond bij het zoeken (`ref` uit `GET /vrienden/zoek`).
 * Vroeg die jou al, dan zijn jullie meteen vrienden en staat die in `added`.
 */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const { ref } = appFriendRequestSchema.parse(await readAppJson(request));
    const added = await sendFriendRequest(session.user.id, ref);
    return appJson(request, await friendsPayload(session.user.id, added ?? undefined));
  } catch (error) {
    if (error instanceof FriendCodeError) return appError(request, error.code, 400);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
