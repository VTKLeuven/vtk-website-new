import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyLandmarkSchema } from "@/lib/app-api/schemas";
import { chooseLandmark } from "@/lib/app-api/study";
import { studyOverview } from "@/lib/app-api/studyGroups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `{ landmark }`: het grote bouwwerk waar je vanaf nu naartoe studeert; `null` is geen. */
export async function POST(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const { landmark } = appStudyLandmarkSchema.parse(await readAppJson(request));
    await chooseLandmark(session.user.id, landmark);
    return appJson(request, await studyOverview(request, session.user.id));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
