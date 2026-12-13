import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { StudyPauseError, studyPause } from "@/lib/app-api/studyNudges";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Een vraag om pauze en wie eraan komt, voor wie in die groep zit. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await studyPause(session.user.id, id, locale));
  } catch (error) {
    if (error instanceof StudyPauseError) return appError(request, error.code, 404);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
