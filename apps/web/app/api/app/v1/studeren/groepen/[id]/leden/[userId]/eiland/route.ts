import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { StudyGroupError } from "@/lib/app-api/studyGroups";
import { StudyNoteError, studyMemberIsland } from "@/lib/app-api/studyNotes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Het eiland van een groepsgenoot, zoals je het op bezoek ziet. */
export async function GET(request: Request, context: { params: Promise<{ id: string; userId: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id, userId } = await context.params;
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await studyMemberIsland(request, session.user.id, id, userId, locale));
  } catch (error) {
    if (error instanceof StudyNoteError || error instanceof StudyGroupError) return appError(request, error.code, 404);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
