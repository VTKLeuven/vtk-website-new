import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appLocaleFrom } from "@/lib/app-api/contract";
import { appError, appErrorResponse, appJson } from "@/lib/app-api/respond";
import { appStudyGroupCitySchema } from "@/lib/app-api/schemas";
import { StudyGroupError } from "@/lib/app-api/studyGroups";
import { studyGroupCity } from "@/lib/app-api/studyStats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Wat de groep bouwde: `?periode=dag|week|maand|periode&terug=1` is de vorige dag, week of maand.
 * `&alle=1` stuurt elk gebouw (tot `STUDY_GROUP_CITY_ALL`), voor de archipel.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireStudyMember(request);
    const { id } = await context.params;
    const params = new URL(request.url).searchParams;
    const { periode, terug, alle } = appStudyGroupCitySchema.parse({ periode: "dag", terug: 0, ...Object.fromEntries(params) });
    return appJson(
      request,
      await studyGroupCity(session.user.id, id, periode, terug, appLocaleFrom(params.get("locale")), new Date(), alle === "1"),
    );
  } catch (error) {
    if (error instanceof StudyGroupError) return appError(request, error.code, 404);
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
