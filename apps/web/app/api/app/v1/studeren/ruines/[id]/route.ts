import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { StudyShopError, clearStudyRuin } from "@/lib/app-api/studyCity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Een ruïne van je eiland laten ruimen, voor `STUDY_RUIN_CLEAR_PRICE` bakstenen. */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    return appJson(request, await clearStudyRuin(session.user.id, id));
  } catch (error) {
    if (error instanceof StudyShopError) return appError(request, error.code, error.code === "NOT_A_RUIN" ? 404 : 400);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "DELETE, OPTIONS");
}
