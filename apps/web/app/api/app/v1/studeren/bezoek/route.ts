import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { studyKeepsakes } from "@/lib/app-api/studyNotes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Alles wat je ooit op je eiland kreeg, voor je plakboek en je boeket. */
export async function GET(request: Request) {
  try {
    const session = await requireStudyMember(request);
    return appJson(request, await studyKeepsakes(request, session.user.id));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
