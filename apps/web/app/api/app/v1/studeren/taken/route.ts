import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyTasksSchema } from "@/lib/app-api/schemas";
import { setStudyTasks } from "@/lib/app-api/study";
import { studyOverview } from "@/lib/app-api/studyGroups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** De taken van een sessie: de hele lijst in één keer, ook om er een af te vinken. */
export async function PUT(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const { buildId, tasks } = appStudyTasksSchema.parse(await readAppJson(request));
    await setStudyTasks(session.user.id, buildId, tasks);
    return appJson(request, await studyOverview(request, session.user.id));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "PUT, OPTIONS");
}
