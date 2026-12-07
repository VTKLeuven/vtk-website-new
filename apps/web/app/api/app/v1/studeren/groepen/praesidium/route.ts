import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { StudyGroupError, rejoinPraesidiumGroup, studyOverview } from "@/lib/app-api/studyGroups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Terug in de praesidiumgroep van Blokken, na eruit gestapt te zijn. Enkel wie
 * op een post van het huidige praesidium staat. Uitstappen gaat zoals bij elke
 * groep, met `DELETE /studeren/groepen/<id>`.
 */
export async function POST(request: Request) {
  try {
    const session = await requireStudyMember(request);
    await rejoinPraesidiumGroup(session.user.id);
    return appJson(request, await studyOverview(request, session.user.id));
  } catch (error) {
    if (error instanceof StudyGroupError) return appError(request, error.code, 403);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
