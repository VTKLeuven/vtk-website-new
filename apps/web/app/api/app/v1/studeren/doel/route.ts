import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyGoalSchema } from "@/lib/app-api/schemas";
import { setStudyGoals } from "@/lib/app-api/study";
import { studyOverview } from "@/lib/app-api/studyGroups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Je dagdoel en je weekdoel. Het dagdoel bepaalt wat de reeks telt en wanneer de dag "gehaald" is. */
export async function PATCH(request: Request) {
  try {
    const session = await requireStudyMember(request);
    await setStudyGoals(session.user.id, appStudyGoalSchema.parse(await readAppJson(request)));
    return appJson(request, await studyOverview(request, session.user.id));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "PATCH, OPTIONS");
}
