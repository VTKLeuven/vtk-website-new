import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { rejoinFriendsGroup, studyOverview } from "@/lib/app-api/studyGroups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Terug in de groep met al je vrienden, na eruit gestapt te zijn. Uitstappen gaat zoals bij
 * elke groep, met `DELETE /studeren/groepen/vrienden`.
 */
export async function POST(request: Request) {
  try {
    const session = await requireStudyMember(request);
    await rejoinFriendsGroup(session.user.id);
    return appJson(request, await studyOverview(request, session.user.id));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
