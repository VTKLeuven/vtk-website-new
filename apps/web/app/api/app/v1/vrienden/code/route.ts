import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import type { AppFriendCode } from "@/lib/app-api/contract";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { createFriendToken, FRIEND_TTL_SECONDS } from "@/lib/app-api/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Je eigen vriendencode, voor in de QR. Vijf minuten geldig; de app haalt op tijd een nieuwe. */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const expiresAt = new Date(Date.now() + FRIEND_TTL_SECONDS * 1000);
    const payload: AppFriendCode = {
      code: createFriendToken(session.user.id, expiresAt),
      expiresAt: expiresAt.toISOString(),
    };
    return appJson(request, payload);
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
