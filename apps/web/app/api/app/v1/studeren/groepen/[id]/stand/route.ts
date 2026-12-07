import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { appStudyBoardSchema } from "@/lib/app-api/schemas";
import { StudyGroupError } from "@/lib/app-api/studyGroups";
import { studyGroupBoard } from "@/lib/app-api/studyStats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** De ranglijst van een groep: `?periode=week|maand&terug=1` is de vorige week of maand. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    const params = new URL(request.url).searchParams;
    const { periode, terug } = appStudyBoardSchema.parse({ periode: "week", terug: 0, ...Object.fromEntries(params) });
    return appJson(request, await studyGroupBoard(session.user.id, id, periode, terug, appLocaleFrom(params.get("locale"))));
  } catch (error) {
    if (error instanceof StudyGroupError) return appError(request, error.code, 404);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
