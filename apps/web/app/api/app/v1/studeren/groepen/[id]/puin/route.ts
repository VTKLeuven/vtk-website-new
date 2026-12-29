import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { StudyGroupError } from "@/lib/app-api/studyGroups";
import { studyGroupRuins } from "@/lib/app-api/studyRuins";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Bij wie in de groep je nu een kar puin kan nemen. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await studyGroupRuins(session.user.id, id, locale));
  } catch (error) {
    if (error instanceof StudyGroupError) return appError(request, error.code, 404);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
