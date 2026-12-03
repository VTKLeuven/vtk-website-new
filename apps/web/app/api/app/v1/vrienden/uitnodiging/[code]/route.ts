import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { FriendCodeError, friendInvite } from "@/lib/burgieclan/friends";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Van wie een vriendenlink is, voor de vraag in de app. Bevestigen is `POST /vrienden`. */
export async function GET(request: Request, context: { params: Promise<{ code: string }> }) {
  try {
    const session = await requireSession();
    const { code } = await context.params;
    return appJson(request, await friendInvite(session.user.id, code));
  } catch (error) {
    if (error instanceof FriendCodeError) return appError(request, error.code, 400);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
