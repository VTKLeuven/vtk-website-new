import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { StudyGroupError } from "@/lib/app-api/studyGroups";
import { takeRuinCart } from "@/lib/app-api/studyRuins";
import { StudyShopError } from "@/lib/app-api/studyShopError";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Een kar puin nemen van de ruïne van een groepsgenoot of vriend. */
export async function POST(request: Request, context: { params: Promise<{ id: string; userId: string; buildId: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id, userId, buildId } = await context.params;
    const locale = appLocaleFrom(new URL(request.url).searchParams.get("locale"));
    return appJson(request, await takeRuinCart(request, session.user.id, id, userId, buildId, locale));
  } catch (error) {
    if (error instanceof StudyShopError) return appError(request, error.code, error.code === "NOT_A_RUIN" ? 404 : 400);
    if (error instanceof StudyGroupError) return appError(request, error.code, 404);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "POST, OPTIONS");
}
