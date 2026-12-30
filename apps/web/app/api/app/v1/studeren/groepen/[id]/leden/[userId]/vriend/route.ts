import { corsPreflight } from "@/lib/cors";
import { requireSession } from "@/lib/session";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { askGroupMember } from "@/lib/app-api/studyFriends";
import { StudyGroupError } from "@/lib/app-api/studyGroups";
import { FriendCodeError } from "@/lib/burgieclan/friends";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Een groepsgenoot een vriendschapsverzoek sturen, of het zijne aanvaarden. */
export async function POST(request: Request, context: { params: Promise<{ id: string; userId: string }> }) {
  try {
    const session = await requireSession();
    const { id, userId } = await context.params;
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await askGroupMember(session.user.id, id, userId, locale));
  } catch (error) {
    if (error instanceof StudyGroupError) return appError(request, error.code, 404);
    if (error instanceof FriendCodeError) return appError(request, error.code, 400);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
