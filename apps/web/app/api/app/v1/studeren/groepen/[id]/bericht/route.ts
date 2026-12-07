import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyNudgeSchema } from "@/lib/app-api/schemas";
import { StudyGroupError } from "@/lib/app-api/studyGroups";
import { StudyNudgeError, sendStudyNudge } from "@/lib/app-api/studyNudges";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Samen pauze voorstellen, iemand aanmoedigen, of vragen of hij niet moet studeren. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    const input = appStudyNudgeSchema.parse(await readAppJson(request));
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await sendStudyNudge(session.user.id, id, input, locale));
  } catch (error) {
    if (error instanceof StudyNudgeError) return appError(request, error.code, 400);
    if (error instanceof StudyGroupError) return appError(request, error.code, 404);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
