import { corsPreflight } from "@/lib/cors";
import { requireStudyMember } from "@/lib/burgieclan/member";
import { appErrorResponse, appJson } from "@/lib/app-api/respond";
import { appStudyCitySchema } from "@/lib/app-api/schemas";
import { studyCity } from "@/lib/app-api/studyCity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Je eiland: `?periode=dag|week|maand|jaar&terug=0` geeft de lopende periode, 1 de vorige. */
export async function GET(request: Request) {
  try {
    const session = await requireStudyMember(request);
    const query = Object.fromEntries(new URL(request.url).searchParams);
    const { periode, terug } = appStudyCitySchema.parse({ periode: "week", terug: 0, ...query });
    return appJson(request, await studyCity(session.user.id, periode, terug, new Date(), request));
  } catch (error) {
    return appErrorResponse(request, error);
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, "GET, OPTIONS");
}
