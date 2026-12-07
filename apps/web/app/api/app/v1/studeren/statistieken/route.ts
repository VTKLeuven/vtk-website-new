import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { appStudyCitySchema } from "@/lib/app-api/schemas";
import { studyStats } from "@/lib/app-api/studyStats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Je eigen cijfers, enkel voor jou: `?periode=week|maand|jaar&terug=0`. */
export async function GET(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const query = Object.fromEntries(new URL(request.url).searchParams);
    const { periode, terug } = appStudyCitySchema.parse({ periode: "week", terug: 0, ...query });
    return appJson(request, await studyStats(session.user.id, periode, terug));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
