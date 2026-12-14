import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyExamWishSchema } from "@/lib/app-api/schemas";
import { StudyExamError, wishLuck } from "@/lib/app-api/studyExams";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Een groepsgenoot succes wensen voor een examen, met of zonder eigen berichtje. */
export async function POST(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const input = appStudyExamWishSchema.parse(await readAppJson(request));
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await wishLuck(session.user.id, input, locale));
  } catch (error) {
    if (error instanceof StudyExamError) return appError(request, error.code, error.code === "NOT_FOUND" ? 404 : 400);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
