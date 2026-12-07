import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appError, appErrorResponse, appJson, readAppJson } from "@/lib/app-api/respond";
import { appStudyFreeDaySchema } from "@/lib/app-api/schemas";
import { StudyShopError, buyFreeDay } from "@/lib/app-api/studyCity";
import { studyOverview } from "@/lib/app-api/studyGroups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Een vrije dag kopen met muntjes: ze breekt je reeks niet. Gisteren tot veertien dagen vooruit. */
export async function POST(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const { date } = appStudyFreeDaySchema.parse(await readAppJson(request));
    await buyFreeDay(session.user.id, date);
    return appJson(request, await studyOverview(request, session.user.id));
  } catch (error) {
    if (error instanceof StudyShopError) return appError(request, error.code, 400);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
